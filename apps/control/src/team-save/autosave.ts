import type { WorkspaceId } from "@frc-coderunner/contracts";
import { getLogger } from "../logging";
import { repoSlug, type Subject, type TeamContext } from "./context";
import { NotTeamProjectError, TeamSaveError } from "./errors";
import { assertAutosaveBranch, autosaveBase, freeBranch } from "./names";
import { SNAPSHOT_DONE_SCRIPT, SNAPSHOT_SCRIPT } from "./scripts";
import type { AutosaveRecord } from "./store";
import { MAX_FILE_BYTES, type Project } from "./workspace";

const log = getLogger("team-save");

/**
 * Copies unsaved work to `autosave/<login>/…` on GitHub, for recovery only. The
 * branch exists while there is work a Save doesn't cover, and goes away with the
 * next Save. A snapshot reaches the server first and GitHub second, so History
 * and Restore still work while GitHub is down.
 */
export class Autosaver {
	/** Why the latest autosave is incomplete, by workspace. */
	private readonly warnings = new Map<WorkspaceId, string>();

	constructor(private readonly ctx: TeamContext) {}

	warning(id: WorkspaceId): string | null {
		return this.warnings.get(id) ?? null;
	}

	/** Snapshot and push. Call with the workspace lock held. */
	async run(subject: Subject): Promise<void> {
		const { id } = subject.workspace;
		try {
			const skipped = await this.snapshot(subject);
			await this.publish(subject);
			if (skipped) this.warnings.set(id, skipped);
			else this.warnings.delete(id);
		} catch (error) {
			if (error instanceof NotTeamProjectError) this.warnings.delete(id);
			else {
				this.warnings.set(
					id,
					error instanceof TeamSaveError
						? error.message
						: "Autosave isn't working. Tell a mentor.",
				);
			}
			throw error;
		}
	}

	/**
	 * Copy the files as they are to the server's mirror. Returns a warning when
	 * a file had to be left out.
	 */
	async snapshot(subject: Subject): Promise<string | null> {
		const { ctx } = this;
		const { id } = subject.workspace;
		const project = await ctx.git.inspect(id);
		const label = project.branch ?? "detached";
		const known = this.known(id, project, label);
		if (!project.unsaved && !known) return null;

		const author = await ctx.author(subject.userId, project.repo);
		const output = await ctx.git.run(id, "autosave", SNAPSHOT_SCRIPT, [
			label,
			author.login,
			author.email,
			known?.commit ?? "",
			known?.base ?? "",
			String(MAX_FILE_BYTES),
		]);
		// An import may have begun deleting files while they were being read.
		ctx.assertNotImporting(id);
		const skipped = [...output.all("toobig"), ...output.all("nested")];
		if (output.get("none") !== "1") {
			const mirror = ctx.mirror(project.repo);
			const chain = known?.chain ?? String(ctx.now().getTime());
			const bundle = await ctx.git.bundle(id, "refs/coderunner/pending");
			const commit = await mirror.exclusive(async () => {
				await mirror.create();
				// The bundle builds on commits the student got from GitHub, which a
				// new or outdated mirror may not have yet.
				if (!(await mirror.canReceive(id, bundle))) await mirror.refresh();
				return mirror.receive(
					id,
					"refs/coderunner/pending",
					mirror.chainRef(id, chain),
					bundle,
				);
			});
			await ctx.git.run(id, "autosave", SNAPSHOT_DONE_SCRIPT, [commit]);
			ctx.store.recordAutosave(id, {
				repo: repoSlug(project.repo),
				branch: label,
				base: output.get("base")!,
				commit,
				chain,
				remoteBranch: known?.remoteBranch ?? null,
				pushed: known?.pushed ?? null,
				pushedAt: known?.pushedAt ?? null,
			});
		}
		return skipped.length > 0
			? `Not autosaved: ${skipped.join(", ")}. It's too big for GitHub, or a separate Git project.`
			: null;
	}

	/** Forget and delete the autosave a Save has just replaced. */
	async replacedBySave(
		id: WorkspaceId,
		project: Project,
		login: string,
	): Promise<void> {
		const record = this.ctx.store.autosave(id);
		this.ctx.store.clearAutosave(id);
		this.warnings.delete(id);
		// Without the matching ref, this repository isn't where it came from, so
		// the Save doesn't cover it.
		if (!record?.remoteBranch || !record.pushed) return;
		if (project.autosave !== record.commit) return;
		assertAutosaveBranch(record.remoteBranch, login);
		await this.ctx
			.mirror(project.repo)
			.deleteAutosave(record.remoteBranch, record.pushed);
	}

	/** The record, if this repository still holds the snapshot it describes. */
	known(
		id: WorkspaceId,
		project: Project,
		label: string,
	): AutosaveRecord | null {
		const record = this.ctx.store.autosave(id);
		return record &&
			record.repo === repoSlug(project.repo) &&
			record.branch === label &&
			record.commit === project.autosave
			? record
			: null;
	}

	/** Send the latest snapshot to GitHub if it isn't there yet. */
	private async publish(subject: Subject): Promise<void> {
		const { ctx } = this;
		const { id } = subject.workspace;
		const project = await ctx.git.inspect(id);
		const record = this.known(id, project, project.branch ?? "detached");
		if (!record || record.pushed === record.commit) return;
		const { login } = await ctx.author(subject.userId, project.repo);
		const mirror = ctx.mirror(project.repo);
		const pushed = await mirror.exclusive(async () => {
			let branch = record.remoteBranch;
			let expected = record.pushed;
			// The second try is for a branch that appeared or moved meanwhile. It
			// holds work we don't know, so go beside it rather than over it.
			for (let attempt = 0; attempt < 2; attempt += 1) {
				if (!branch) {
					const taken = new Set((await mirror.refresh()).keys());
					branch = freeBranch(autosaveBase(record.branch, login), taken);
					expected = null;
				}
				assertAutosaveBranch(branch, login);
				const outcome = await mirror.pushAutosave(
					record.commit,
					branch,
					expected,
				);
				if (outcome === "pushed") return branch;
				branch = null;
			}
			throw new TeamSaveError("Autosave will try again shortly.", 503);
		});
		ctx.store.recordAutosave(id, {
			...record,
			remoteBranch: pushed,
			pushed: record.commit,
			pushedAt: ctx.now().toISOString(),
		});
		await mirror.exclusive(() => mirror.pruneChains(id));
		log.info("autosaved", { workspaceId: id, branch: pushed });
	}
}
