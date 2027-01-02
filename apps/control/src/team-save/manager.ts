import type {
	TeamBackupResponse,
	TeamBranchesResponse,
	TeamCode,
	TeamHistoryItem,
	TeamOpenRequest,
	TeamProjectsResponse,
	TeamSaveRequest,
	TeamSaveResponse,
	TeamSaveStatus,
	WorkspaceId,
} from "@frc-coderunner/contracts";
import type { TeamRepo } from "../config";
import { getLogger } from "../logging";
import type { AppStorage, AuthContext } from "../storage";
import { Autosaver } from "./autosave";
import { listBranches } from "./branches";
import {
	type Author,
	repoSlug,
	type Subject,
	type TeamContext,
} from "./context";
import { NotTeamProjectError, TeamSaveError } from "./errors";
import type { RepoMirror } from "./mirror";
import {
	assertPushable,
	defaultTopic,
	freeWorkBranch,
	isOwnWorkBranch,
	type RepoRef,
	slugifyTopic,
} from "./names";
import { type GuideReader, Recovery } from "./recovery";
import {
	COMMIT_SCRIPT,
	FINISH_SCRIPT,
	MERGE_SCRIPT,
	RENAME_SCRIPT,
} from "./scripts";
import { MAX_FILE_BYTES, type Project } from "./workspace";

const log = getLogger("team-save");
const DEFAULT_NOTE = "Save from CodeRunner";

export type TeamSaveAudience = "admin" | "all";

export class TeamSave {
	private readonly saving = new Set<WorkspaceId>();
	private readonly autosaver: Autosaver;
	private readonly recovery: Recovery;
	private sweeping = false;

	constructor(
		private readonly ctx: TeamContext,
		private readonly audience: TeamSaveAudience,
		private readonly teamRepo: TeamRepo | null = null,
	) {
		this.autosaver = new Autosaver(ctx);
		this.recovery = new Recovery(ctx, this.autosaver);
	}

	isEnabledFor(user: { role: string }): boolean {
		return this.audience === "all" || user.role === "admin";
	}

	/** What the Save control shows. Never starts a stopped container. */
	async status(auth: AuthContext): Promise<TeamSaveStatus> {
		if (!this.isEnabledFor(auth.user)) return { state: "hidden" };
		const { id } = auth.workspace;
		if (!this.ctx.signsInWithGitHub(auth.user.id)) {
			return {
				state: "unavailable",
				reason: "Sign in with GitHub to save your work there.",
			};
		}
		if (this.ctx.isImporting(id) || !(await this.ctx.git.isRunning(id))) {
			return { state: "unavailable", reason: "Your workspace is starting." };
		}
		try {
			const project = await this.ctx.git.inspect(id);
			await this.assertInstalled(project.repo);
			const last = this.ctx.store.lastSave(id);
			const current =
				last?.repo === repoSlug(project.repo) && last.branch === project.branch;
			const autosave = this.autosaver.known(
				id,
				project,
				project.branch ?? "detached",
			);
			return {
				state: "ready",
				repo: repoSlug(project.repo),
				branch: project.branch,
				needsBranch: !(await this.onOwnBranch(auth, project)),
				unsaved: project.unsaved,
				lastSavedAt: current ? last.savedAt : null,
				lastAutosavedAt: autosave?.pushedAt ?? null,
				warning: project.unsaved ? this.autosaver.warning(id) : null,
			};
		} catch (error) {
			if (error instanceof TeamSaveError) {
				return { state: "unavailable", reason: error.message };
			}
			throw error;
		}
	}

	async save(
		auth: AuthContext,
		request: TeamSaveRequest,
	): Promise<TeamSaveResponse> {
		const subject = this.subject(auth);
		const { id } = subject.workspace;
		if (this.saving.has(id)) {
			throw new TeamSaveError("A save is already running.");
		}
		this.saving.add(id);
		try {
			return await this.exclusive(subject, () =>
				this.runSave(subject, request),
			);
		} finally {
			this.saving.delete(id);
		}
	}

	/** Get everything onto GitHub before the project is replaced. */
	async backup(auth: AuthContext): Promise<Omit<TeamBackupResponse, "ok">> {
		const subject = this.subject(auth);
		return this.exclusive(subject, async () => {
			try {
				const project = await this.ctx.git.inspect(subject.workspace.id);
				await this.assertInstalled(project.repo);
			} catch (error) {
				if (error instanceof NotTeamProjectError) {
					return { result: "unavailable", reason: error.message };
				}
				throw error;
			}
			await this.autosaver.run(subject);
			const skipped = this.autosaver.warning(subject.workspace.id);
			if (skipped) throw new TeamSaveError(skipped);
			return { result: "safe", reason: null };
		});
	}

	/** Lets "Continue your work" say which guide a project is in the middle of. */
	readGuidesWith(reader: GuideReader): void {
		this.recovery.guideIn = reader;
	}

	/** Where this season's code is. Quick: it doesn't ask GitHub. */
	teamCode(auth: AuthContext): TeamCode {
		const { teamRepo } = this;
		return teamRepo &&
			this.isEnabledFor(auth.user) &&
			this.ctx.signsInWithGitHub(auth.user.id)
			? {
					state: "ready",
					repo: repoSlug(teamRepo),
					canImport: auth.user.role === "admin",
				}
			: { state: "off" };
	}

	branches(auth: AuthContext): Promise<Omit<TeamBranchesResponse, "ok">> {
		const { userId } = this.subject(auth);
		if (!this.teamRepo) {
			throw new TeamSaveError("This server has no team code set up.", 404);
		}
		return listBranches(this.ctx, userId, this.teamRepo);
	}

	projects(auth: AuthContext): Promise<Omit<TeamProjectsResponse, "ok">> {
		return this.recovery.projects(this.subject(auth));
	}

	open(auth: AuthContext, request: TeamOpenRequest): Promise<string> {
		const subject = this.subject(auth);
		return this.exclusive(subject, () => this.recovery.open(subject, request));
	}

	history(auth: AuthContext): Promise<TeamHistoryItem[]> {
		const subject = this.subject(auth);
		return this.exclusive(subject, () => this.recovery.history(subject));
	}

	restore(auth: AuthContext, commit: string): Promise<string> {
		const subject = this.subject(auth);
		return this.exclusive(subject, () =>
			this.recovery.restore(subject, commit),
		);
	}

	/** Autosave every running workspace that has unsaved work. */
	async sweep(storage: AppStorage): Promise<void> {
		// A slow push must not let sweeps pile up.
		if (this.sweeping) return;
		this.sweeping = true;
		try {
			await Promise.all(
				storage
					.listAllWorkspacesWithLeases()
					.filter(
						({ workspace, user, lease }) =>
							lease?.code_state === "running" &&
							this.isEnabledFor(user) &&
							this.ctx.signsInWithGitHub(user.id) &&
							!this.ctx.isLocked(workspace.id) &&
							!this.ctx.isImporting(workspace.id),
					)
					.map(({ workspace, user }) =>
						this.autosave({ userId: user.id, workspace }),
					),
			);
		} finally {
			this.sweeping = false;
		}
	}

	private async autosave(subject: Subject): Promise<void> {
		const { id } = subject.workspace;
		try {
			await this.ctx.withLock(id, async () => {
				if (!(await this.ctx.git.isRunning(id))) return;
				const project = await this.ctx.git.inspect(id);
				if (!(await this.ctx.app.isInstalled(project.repo))) return;
				await this.autosaver.run(subject);
			});
		} catch (error) {
			if (error instanceof NotTeamProjectError) return;
			log.warn("autosave failed", { workspaceId: id, err: error });
		}
	}

	private subject(auth: AuthContext): Subject {
		if (!this.isEnabledFor(auth.user)) {
			throw new TeamSaveError("Saving isn't turned on for you yet.", 403);
		}
		return { userId: auth.user.id, workspace: auth.workspace };
	}

	private exclusive<T>(subject: Subject, work: () => Promise<T>): Promise<T> {
		const { id } = subject.workspace;
		return this.ctx.withLock(id, async () => {
			this.ctx.assertNotImporting(id);
			await this.ctx.git.ensureRunning(id);
			return work();
		});
	}

	private async assertInstalled(repo: RepoRef): Promise<void> {
		if (!(await this.ctx.app.isInstalled(repo))) {
			throw new NotTeamProjectError(
				`${repoSlug(repo)} isn't set up for saving. Ask a mentor to add it to the team's GitHub App.`,
			);
		}
	}

	private async runSave(
		subject: Subject,
		request: TeamSaveRequest,
	): Promise<TeamSaveResponse> {
		const { ctx } = this;
		const { id } = subject.workspace;
		const project = await ctx.git.inspect(id);
		if (project.busy) {
			throw new TeamSaveError(
				"A Git merge or rebase is half finished. Finish or cancel it in the editor's Source Control panel, then save.",
			);
		}
		const author = await ctx.author(subject.userId, project.repo);
		const reuse = isOwnWorkBranch(project.branch, author.login);
		if (!project.unsaved) {
			const last = ctx.store.lastSave(id);
			return {
				ok: true,
				result: "nothing-new",
				message: "Nothing new to save.",
				branch: project.branch,
				savedAt:
					last?.repo === repoSlug(project.repo) &&
					last.branch === project.branch
						? last.savedAt
						: null,
				url: reuse ? branchUrl(project.repo, project.branch!) : null,
			};
		}

		const mirror = ctx.mirror(project.repo);
		return mirror.exclusive(async () => {
			// Commit before talking to GitHub, so that an outage still leaves the
			// work committed here. Choosing a free branch name does need GitHub's
			// list, so a brand-new branch is the exception.
			let branch = reuse ? project.branch! : null;
			let branches: Map<string, string> | null = null;
			if (!branch) {
				branches = await mirror.refresh();
				const topic =
					slugifyTopic(request.topic ?? "") || defaultTopic(ctx.now());
				branch = freeWorkBranch(
					author.login,
					topic,
					new Set([...branches.keys(), ...project.localWorkBranches]),
				);
			}
			await this.commit(id, branch, author, request.note || DEFAULT_NOTE);
			branches ??= await mirror.refresh();

			let extra = "";
			let commit = await this.handOver(id, mirror, branch);
			const theirs = branches.get(branch);
			if (theirs && !(await mirror.isAncestor(theirs, commit))) {
				// Someone pushed to this branch from elsewhere, such as a laptop.
				const merged = await ctx.git.run(id, "merge", MERGE_SCRIPT, [
					branch,
					author.login,
					author.email,
				]);
				if (merged.get("merged") === "1") {
					commit = await this.handOver(id, mirror, branch);
					extra = " Newer work from GitHub was merged in.";
				} else {
					const from = branch;
					branch = freeWorkBranch(
						author.login,
						from.slice(`work/${author.login}/`.length),
						new Set([...branches.keys(), ...project.localWorkBranches, from]),
					);
					await ctx.git.run(id, "switch", RENAME_SCRIPT, [branch]);
					commit = await this.handOver(id, mirror, branch);
					extra = ` GitHub has different changes on ${from}, so yours went to a new branch. Ask a mentor to help combine them.`;
				}
			}
			assertPushable(branch, author.login);
			if ((await mirror.push(commit, branch)) === "diverged") {
				throw new TeamSaveError(
					"Someone else pushed to this branch at the same moment. Press Save again.",
				);
			}

			const savedAt = ctx.now().toISOString();
			ctx.store.recordSave(id, {
				repo: repoSlug(project.repo),
				branch,
				commit,
				savedAt,
			});
			// The work is on GitHub now. Failing to tidy up must not look like a
			// failed Save.
			try {
				await ctx.git.run(id, "finish", FINISH_SCRIPT, [branch, commit]);
				await this.autosaver.replacedBySave(id, project, author.login);
			} catch (error) {
				log.warn("tidying up after a save failed", {
					workspaceId: id,
					err: error,
				});
			}
			log.info("saved", { workspaceId: id, branch, commit });
			return {
				ok: true,
				result: "saved",
				message: `Saved to GitHub.${extra}`,
				branch,
				savedAt,
				url: branchUrl(project.repo, branch),
			};
		});
	}

	private async commit(
		id: WorkspaceId,
		branch: string,
		author: Author,
		note: string,
	): Promise<void> {
		const output = await this.ctx.git.run(id, "commit", COMMIT_SCRIPT, [
			branch,
			author.login,
			author.email,
			note,
			String(MAX_FILE_BYTES),
		]);
		const tooBig = output.get("toobig");
		if (tooBig) {
			throw new TeamSaveError(
				`${tooBig} is over 50 MB, which is too big for GitHub. Delete or move it, then save.`,
			);
		}
		const nested = output.get("nested");
		if (nested) {
			throw new TeamSaveError(
				`${nested} is a separate Git project inside yours, so it wouldn't be saved. Move it out, or delete its .git folder.`,
			);
		}
	}

	/** Copy the branch's new commits from the container into the mirror. */
	private async handOver(
		id: WorkspaceId,
		mirror: RepoMirror,
		branch: string,
	): Promise<string> {
		const project = await this.ctx.git.inspect(id);
		if (project.branch !== branch) {
			throw new TeamSaveError(
				"The Git branch changed while saving. Press Save again.",
			);
		}
		if (await mirror.has(project.head)) return project.head;
		const ref = `refs/heads/${branch}`;
		return mirror.receive(
			id,
			ref,
			`refs/coderunner/saves/${id}/${branch}`,
			await this.ctx.git.bundle(id, ref),
		);
	}

	private async onOwnBranch(
		auth: AuthContext,
		project: Project,
	): Promise<boolean> {
		if (!project.branch?.startsWith("work/")) return false;
		const { login } = await this.ctx.author(auth.user.id, project.repo);
		return isOwnWorkBranch(project.branch, login);
	}
}

function branchUrl(repo: RepoRef, branch: string): string {
	return `https://github.com/${repoSlug(repo)}/tree/${branch}`;
}
