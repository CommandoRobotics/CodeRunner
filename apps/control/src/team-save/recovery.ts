import type {
	TeamHistoryItem,
	TeamOpenRequest,
	TeamProject,
	TeamProjectsResponse,
} from "@frc-coderunner/contracts";
import { getLogger } from "../logging";
import type { Autosaver } from "./autosave";
import { repoSlug, type Subject, type TeamContext } from "./context";
import { TeamSaveError } from "./errors";
import type { CommitInfo, RepoMirror } from "./mirror";
import {
	isOwnAutosaveBranch,
	isOwnWorkBranch,
	isSafeBranch,
	type RepoRef,
} from "./names";
import { OPEN_SCRIPT, RESTORE_SCRIPT } from "./scripts";
import { MAX_FILE_BYTES } from "./workspace";

const log = getLogger("team-save");
const MAX_PROJECTS = 20;
const MAX_HISTORY = 40;

/** Finds the guide in progress among a project's `.guides` files. */
export type GuideReader = (
	files: Map<string, string>,
) => NonNullable<TeamProject["guide"]> | null;

/** A project plus what it takes to open it. */
type Found = TeamProject & {
	autosaveBranch: string | null;
	base: string | null;
};

type Snapshot = CommitInfo & {
	remote: string;
	branch: string;
	base: string;
};

/** Finding a student's earlier work and putting it back. */
export class Recovery {
	guideIn: GuideReader = () => null;

	constructor(
		private readonly ctx: TeamContext,
		private readonly autosaver: Autosaver,
	) {}

	/** Unfinished work in every team repo, newest first. */
	async projects(subject: Subject): Promise<Omit<TeamProjectsResponse, "ok">> {
		const unreachable: string[] = [];
		const found = await Promise.all(
			(await this.ctx.app.installedRepos()).map(async (repo) => {
				try {
					return await this.projectsIn(subject, repo);
				} catch (error) {
					log.warn("could not list projects", {
						repo: repoSlug(repo),
						err: error,
					});
					unreachable.push(repoSlug(repo));
					return [];
				}
			}),
		);
		const newest = (project: Found) =>
			[project.savedAt, project.autosave?.at ?? null]
				.filter((at) => at !== null)
				.sort()
				.at(-1) ?? "";
		return {
			projects: found
				.flat()
				.sort((a, b) => newest(b).localeCompare(newest(a)))
				.slice(0, MAX_PROJECTS)
				.map(({ repo, branch, savedAt, autosave, guide }) => ({
					repo,
					branch,
					savedAt,
					autosave,
					guide,
				})),
			unreachable,
		};
	}

	/**
	 * Continue earlier work in a freshly imported copy of its repository. An
	 * autosave comes back as unsaved changes.
	 */
	async open(subject: Subject, request: TeamOpenRequest): Promise<string> {
		const { ctx } = this;
		const { id } = subject.workspace;
		const project = await ctx.git.inspect(id);
		if (repoSlug(project.repo).toLowerCase() !== request.repo.toLowerCase()) {
			throw new TeamSaveError(`Load ${request.repo} first.`);
		}
		if (project.unsaved || project.busy) {
			throw new TeamSaveError(
				"This workspace has unsaved changes. Save them, then try again.",
			);
		}
		// Look it up again: the request only says which of the student's own
		// entries they picked.
		const found = (await this.projectsIn(subject, project.repo)).find(
			(entry) =>
				entry.branch === request.branch &&
				(request.autosave === null || entry.autosave?.id === request.autosave),
		);
		if (!found || (!request.autosave && !found.savedAt)) {
			throw new TeamSaveError(
				"That work has changed on GitHub. Open the list again.",
			);
		}
		const { autosave, autosaveBranch, base } = found;
		const restoring =
			request.autosave && autosave && autosaveBranch && base
				? { id: autosave.id, branch: autosaveBranch, base }
				: null;
		await ctx.git.run(id, "open", OPEN_SCRIPT, [
			found.branch,
			restoring?.branch ?? "",
			restoring?.id ?? "",
			restoring?.base ?? "",
			String(MAX_FILE_BYTES),
		]);
		if (!restoring || !autosave) return `Opened ${found.branch}.`;

		// From here on this workspace continues that autosave, rather than leaving
		// it behind and starting another.
		const mirror = ctx.mirror(project.repo);
		const chain = String(ctx.now().getTime());
		await mirror.exclusive(() =>
			mirror.keep(mirror.chainRef(id, chain), restoring.id),
		);
		ctx.store.recordAutosave(id, {
			repo: repoSlug(project.repo),
			branch: found.branch,
			base: restoring.base,
			commit: restoring.id,
			chain,
			remoteBranch: restoring.branch,
			pushed: restoring.id,
			pushedAt: autosave.at,
		});
		return "Restored your autosaved work. Look it over, then press Save.";
	}

	/** Saves on this branch, and autosaves this workspace or branch has made. */
	async history(
		subject: Subject,
		options: { refresh: boolean } = { refresh: true },
	): Promise<TeamHistoryItem[]> {
		const { ctx } = this;
		const { id } = subject.workspace;
		const { repo, branch } = await ctx.git.inspect(id);
		const { login } = await ctx.author(subject.userId, repo);
		const mirror = ctx.mirror(repo);
		return mirror.exclusive(async () => {
			await mirror.create();
			if (options.refresh) await mirror.refreshIfPossible();
			const branches = await mirror.branches();
			const saves =
				branch && isOwnWorkBranch(branch, login) && branches.has(branch)
					? await mirror.log([
							"--max-count=30",
							branches.get(branch)!,
							...notMerged(branches),
						])
					: [];
			const heads = await mirror.chains(id);
			for (const snapshot of await this.snapshots(mirror, branches, login)) {
				if (snapshot.branch === (branch ?? "detached")) heads.push(snapshot.id);
			}
			const autosaves =
				heads.length > 0
					? (await mirror.log(["--max-count=200", ...heads])).filter(
							(commit) => commit.branch !== null,
						)
					: [];
			return [
				...saves.map((commit) => item("save", commit)),
				...autosaves.map((commit) => item("autosave", commit)),
			]
				.sort((a, b) => b.at.localeCompare(a.at))
				.slice(0, MAX_HISTORY);
		});
	}

	/** Put the files back as they were, after snapshotting them as they are. */
	async restore(subject: Subject, commit: string): Promise<string> {
		const { ctx } = this;
		const { id } = subject.workspace;
		const project = await ctx.git.inspect(id);
		if (project.busy) {
			throw new TeamSaveError(
				"A Git merge or rebase is half finished. Finish or cancel it in the editor's Source Control panel first.",
			);
		}
		const items = await this.history(subject, { refresh: false });
		if (!items.some((entry) => entry.id === commit)) {
			throw new TeamSaveError("That version isn't in your history any more.");
		}
		// On the server is enough to undo this restore; GitHub may be down.
		await this.autosaver.snapshot(subject);
		const mirror = ctx.mirror(project.repo);
		const bundle = await mirror.exclusive(() => mirror.filesBundle(id, commit));
		await ctx.git.withFile(subject.workspace, bundle, (path) =>
			ctx.git.run(id, "restore", RESTORE_SCRIPT, [
				path,
				String(MAX_FILE_BYTES),
			]),
		);
		return "Restored. Look it over, then press Save. To undo, open History again.";
	}

	private async projectsIn(subject: Subject, repo: RepoRef): Promise<Found[]> {
		const { login } = await this.ctx.author(subject.userId, repo);
		const mirror = this.ctx.mirror(repo);
		return mirror.exclusive(async () => {
			const branches = await mirror.refresh();
			const main = defaultBranch(branches);
			const newest = new Map<string, Snapshot>();
			for (const snapshot of await this.snapshots(mirror, branches, login)) {
				const other = newest.get(snapshot.branch);
				if (!other || other.at < snapshot.at) {
					newest.set(snapshot.branch, snapshot);
				}
			}

			const found: Found[] = [];
			for (const [branch, tip] of branches) {
				if (!isOwnWorkBranch(branch, login)) continue;
				const [saved] = await mirror.log(["--max-count=1", tip]);
				const snapshot = newest.get(branch);
				newest.delete(branch);
				const ahead =
					snapshot && snapshot.at > saved!.at && snapshot.tree !== saved!.tree
						? snapshot
						: null;
				// Merged and nothing since: finished work, not something to continue.
				if (!ahead && main && (await mirror.isAncestor(tip, main))) continue;
				found.push(
					await this.entry(mirror, repo, branch, saved!.at, ahead, tip),
				);
			}
			// Never saved: work on main, or on a branch that is gone.
			for (const [branch, snapshot] of newest) {
				const tip = branches.get(branch) ?? main;
				const covered =
					tip !== null &&
					(await mirror.isAncestor(snapshot.base, tip)) &&
					(await mirror.changedFiles(snapshot.base, snapshot.id)) === 0;
				if (!covered) {
					found.push(
						await this.entry(mirror, repo, branch, null, snapshot, tip),
					);
				}
			}
			return found;
		});
	}

	private async entry(
		mirror: RepoMirror,
		repo: RepoRef,
		branch: string,
		savedAt: string | null,
		snapshot: Snapshot | null,
		tip: string | null,
	): Promise<Found> {
		const newest = snapshot?.id ?? tip;
		// Count what the student changed, not what others added since.
		const from =
			snapshot && tip ? await mirror.mergeBase(snapshot.id, tip) : null;
		return {
			repo: repoSlug(repo),
			branch,
			savedAt,
			autosave: snapshot && {
				id: snapshot.id,
				at: snapshot.at,
				files: await mirror.changedFiles(from ?? snapshot.base, snapshot.id),
			},
			autosaveBranch: snapshot?.remote ?? null,
			base: snapshot?.base ?? null,
			guide: newest
				? this.guideIn(await mirror.folder(newest, ".guides"))
				: null,
		};
	}

	/** The student's autosave branches on GitHub that we could restore. */
	private async snapshots(
		mirror: RepoMirror,
		branches: Map<string, string>,
		login: string,
	): Promise<Snapshot[]> {
		const snapshots: Snapshot[] = [];
		for (const [remote, tip] of branches) {
			if (!isOwnAutosaveBranch(remote, login)) continue;
			const [commit] = await mirror.log(["--max-count=1", tip]);
			// The message comes from a student's container, so check what it claims.
			if (
				commit?.branch &&
				isSafeBranch(commit.branch) &&
				commit.base &&
				/^[0-9a-f]{40}$/u.test(commit.base) &&
				(await mirror.isAncestor(commit.base, commit.id))
			) {
				snapshots.push({
					...commit,
					remote,
					branch: commit.branch,
					base: commit.base,
				});
			}
		}
		return snapshots;
	}
}

function defaultBranch(branches: Map<string, string>): string | null {
	return branches.get("main") ?? branches.get("master") ?? null;
}

function notMerged(branches: Map<string, string>): string[] {
	const main = defaultBranch(branches);
	return main ? [`^${main}`] : [];
}

function item(
	kind: TeamHistoryItem["kind"],
	commit: CommitInfo,
): TeamHistoryItem {
	return {
		id: commit.id,
		kind,
		at: commit.at,
		note: kind === "autosave" ? "" : commit.subject,
		files: commit.files
			.slice(0, 5)
			.map((file) => file.slice(file.lastIndexOf("/") + 1)),
		fileCount: commit.files.length,
	};
}
