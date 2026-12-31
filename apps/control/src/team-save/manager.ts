import type {
	TeamSaveRequest,
	TeamSaveResponse,
	TeamSaveStatus,
	WorkspaceId,
} from "@frc-coderunner/contracts";
import { getLogger } from "../logging";
import type { ExecResult, WorkspaceRuntimeProvider } from "../runtime";
import type { AuthContext } from "../storage";
import { TeamSaveError } from "./errors";
import type { GitHubApp } from "./github-app";
import { RepoMirror } from "./mirror";
import {
	assertPushable,
	defaultTopic,
	freeWorkBranch,
	isOwnWorkBranch,
	parseOrigin,
	type RepoRef,
	slugifyTopic,
} from "./names";
import {
	BUNDLE_SCRIPT,
	COMMIT_SCRIPT,
	FINISH_SCRIPT,
	INSPECT_SCRIPT,
	MERGE_SCRIPT,
	parseOutput,
	RENAME_SCRIPT,
	type ScriptOutput,
} from "./scripts";
import type { TeamStore } from "./store";

const log = getLogger("team-save");

const DEFAULT_NOTE = "Save from CodeRunner";
const MAX_FILE_BYTES = 50 * 1024 * 1024;
const MAX_BUNDLE_BYTES = 200 * 1024 * 1024;
const EXEC_TIMEOUT_MS = 60_000;

export type TeamSaveAudience = "admin" | "all";

export type TeamSaveDeps = {
	audience: TeamSaveAudience;
	app: GitHubApp;
	store: TeamStore;
	runtimeProvider: WorkspaceRuntimeProvider;
	/** Directory for the mirrors, on the server only. */
	mirrorRoot: string;
	/** GitHub account id of a user, or null if they don't sign in with GitHub. */
	githubAccountId: (userId: string) => string | null;
	isImporting: (workspaceId: WorkspaceId) => boolean;
	remoteBase?: string;
	now?: () => Date;
};

type Project = {
	repo: RepoRef;
	branch: string | null;
	head: string;
	busy: boolean;
	/** Changed files, or commits GitHub doesn't have. */
	unsaved: boolean;
	localWorkBranches: string[];
};

type Author = { login: string; email: string };

export class TeamSave {
	private readonly saving = new Set<WorkspaceId>();
	private readonly mirrors = new Map<string, RepoMirror>();

	constructor(private readonly deps: TeamSaveDeps) {}

	isEnabledFor(user: AuthContext["user"]): boolean {
		return this.deps.audience === "all" || user.role === "admin";
	}

	/** What the Save control shows. Never starts a stopped container. */
	async status(auth: AuthContext): Promise<TeamSaveStatus> {
		if (!this.isEnabledFor(auth.user)) return { state: "hidden" };
		const { id } = auth.workspace;
		if (!this.deps.githubAccountId(auth.user.id)) {
			return {
				state: "unavailable",
				reason: "Sign in with GitHub to save your work there.",
			};
		}
		const runtime = await this.deps.runtimeProvider.getWorkspaceStatus(id);
		if (runtime.state !== "running" || this.deps.isImporting(id)) {
			return { state: "unavailable", reason: "Your workspace is starting." };
		}
		try {
			const project = await this.inspect(id);
			if (!(await this.deps.app.isInstalled(project.repo))) {
				return {
					state: "unavailable",
					reason: `${slug(project.repo)} isn't set up for saving. Ask a mentor to add it to the team's GitHub App.`,
				};
			}
			const last = this.deps.store.lastSave(id);
			const current =
				last?.repo === slug(project.repo) && last.branch === project.branch;
			return {
				state: "ready",
				repo: slug(project.repo),
				branch: project.branch,
				needsBranch: !(await this.onOwnBranch(auth, project)),
				unsaved: project.unsaved,
				lastSavedAt: current ? last.savedAt : null,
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
		if (!this.isEnabledFor(auth.user)) {
			throw new TeamSaveError("Saving isn't turned on for you yet.", 403);
		}
		const { id } = auth.workspace;
		if (this.saving.has(id)) {
			throw new TeamSaveError("A save is already running.");
		}
		if (this.deps.isImporting(id)) {
			throw new TeamSaveError("Wait for the project to finish loading.");
		}
		this.saving.add(id);
		try {
			return await this.run(auth, request);
		} finally {
			this.saving.delete(id);
		}
	}

	private async run(
		auth: AuthContext,
		request: TeamSaveRequest,
	): Promise<TeamSaveResponse> {
		const { id } = auth.workspace;
		const runtime = await this.deps.runtimeProvider.ensureWorkspaceRunning(id);
		if (runtime.state !== "running") {
			throw new TeamSaveError(
				"Your workspace isn't running. Reload the page and try again.",
				503,
			);
		}
		const project = await this.inspect(id);
		if (project.busy) {
			throw new TeamSaveError(
				"A Git merge or rebase is half finished. Finish or cancel it in the editor's Source Control panel, then save.",
			);
		}
		const author = await this.author(auth.user.id, project.repo);
		const reuse = isOwnWorkBranch(project.branch, author.login);
		if (!project.unsaved) {
			const last = this.deps.store.lastSave(id);
			return {
				ok: true,
				result: "nothing-new",
				message: "Nothing new to save.",
				branch: project.branch,
				savedAt:
					last?.repo === slug(project.repo) && last.branch === project.branch
						? last.savedAt
						: null,
				url: reuse ? this.branchUrl(project.repo, project.branch!) : null,
			};
		}

		const mirror = this.mirror(project.repo);
		return mirror.exclusive(async () => {
			// Commit before talking to GitHub, so that an outage still leaves the
			// work committed here. Choosing a free branch name does need GitHub's
			// list, so a brand-new branch is the exception.
			let branch = reuse ? project.branch! : null;
			let branches: Map<string, string> | null = null;
			if (!branch) {
				branches = await mirror.refresh();
				const topic =
					slugifyTopic(request.topic ?? "") ||
					defaultTopic(this.deps.now?.() ?? new Date());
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
				const merged = this.output(
					"merge",
					await this.script(id, MERGE_SCRIPT, [
						branch,
						author.login,
						author.email,
					]),
				);
				if (merged.get("merged") === "1") {
					commit = await this.handOver(id, mirror, branch);
					extra = " Newer work from GitHub was merged in.";
				} else {
					const from = branch;
					branch = await this.moveAside(id, branch, author, branches, project);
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

			const savedAt = (this.deps.now?.() ?? new Date()).toISOString();
			this.deps.store.recordSave(id, {
				repo: slug(project.repo),
				branch,
				commit,
				savedAt,
			});
			// The work is on GitHub now; a failure here only leaves the editor's
			// Source Control panel out of date.
			await this.script(id, FINISH_SCRIPT, [branch, commit]).then((result) => {
				if (result.exitCode !== 0) {
					log.warn("could not record push in workspace", {
						workspaceId: id,
						stderr: result.stderr,
					});
				}
			});
			log.info("saved", { workspaceId: id, branch, commit });
			return {
				ok: true,
				result: "saved",
				message: `Saved to GitHub.${extra}`,
				branch,
				savedAt,
				url: this.branchUrl(project.repo, branch),
			};
		});
	}

	private async commit(
		id: WorkspaceId,
		branch: string,
		author: Author,
		note: string,
	): Promise<void> {
		const args = [
			branch,
			author.login,
			author.email,
			note,
			String(MAX_FILE_BYTES),
		];
		let result = await this.script(id, COMMIT_SCRIPT, args);
		// The editor's own git briefly holds the index lock.
		for (let n = 0; n < 4 && /index\.lock/u.test(result.stderr); n += 1) {
			await Bun.sleep(750);
			result = await this.script(id, COMMIT_SCRIPT, args);
		}
		const output = this.output("commit", result);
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
		const project = await this.inspect(id);
		if (project.branch !== branch) {
			throw new TeamSaveError(
				"The Git branch changed while saving. Press Save again.",
			);
		}
		if (await mirror.has(project.head)) return project.head;
		return mirror.receive(id, branch, await this.bundle(id, branch));
	}

	private async bundle(id: WorkspaceId, branch: string): Promise<Uint8Array> {
		const command = this.deps.runtimeProvider.execStream(
			id,
			this.command(BUNDLE_SCRIPT, [branch]),
			{ timeoutMs: EXEC_TIMEOUT_MS },
		);
		const stderr = command.stderr
			? new Response(command.stderr).text()
			: Promise.resolve("");
		const chunks: Uint8Array[] = [];
		let size = 0;
		for await (const chunk of command.stdout ?? []) {
			size += chunk.byteLength;
			if (size > MAX_BUNDLE_BYTES) {
				command.kill();
				throw new TeamSaveError(
					"This save is over 200 MB, which is too big to send to GitHub. Remove large files, or ask a mentor.",
				);
			}
			chunks.push(chunk);
		}
		const { code } = await command.exited;
		if (code !== 0) {
			log.error("bundle failed", { workspaceId: id, stderr: await stderr });
			throw new TeamSaveError(
				"Save couldn't collect your commits. Your files are still here. Try again, or tell a mentor.",
				500,
			);
		}
		return Buffer.concat(chunks);
	}

	private async moveAside(
		id: WorkspaceId,
		branch: string,
		author: Author,
		branches: Map<string, string>,
		project: Project,
	): Promise<string> {
		const next = freeWorkBranch(
			author.login,
			branch.slice(`work/${author.login}/`.length),
			new Set([...branches.keys(), ...project.localWorkBranches, branch]),
		);
		this.output("switch", await this.script(id, RENAME_SCRIPT, [next]));
		return next;
	}

	private async inspect(id: WorkspaceId): Promise<Project> {
		const output = this.output(
			"inspect",
			await this.script(id, INSPECT_SCRIPT, []),
		);
		const repo = parseOrigin(output.get("origin"));
		const head = output.get("head");
		if (output.get("repo") !== "1" || !repo || !head) {
			throw new TeamSaveError(
				"This project isn't a team repo from GitHub, so it can't be saved there.",
			);
		}
		return {
			repo,
			head,
			branch: output.get("branch"),
			busy: output.get("busy") === "1",
			unsaved:
				output.get("dirty") === "1" || Number(output.get("ahead") ?? 0) > 0,
			localWorkBranches: output.all("local"),
		};
	}

	private async onOwnBranch(
		auth: AuthContext,
		project: Project,
	): Promise<boolean> {
		if (!project.branch?.startsWith("work/")) return false;
		const { login } = await this.author(auth.user.id, project.repo);
		return isOwnWorkBranch(project.branch, login);
	}

	private async author(userId: string, repo: RepoRef): Promise<Author> {
		const accountId = this.deps.githubAccountId(userId);
		if (!accountId) {
			throw new TeamSaveError("Sign in with GitHub to save your work there.");
		}
		const login = await this.deps.app.login(accountId, repo);
		return {
			login,
			email: `${accountId}+${login}@users.noreply.github.com`,
		};
	}

	private mirror(repo: RepoRef): RepoMirror {
		const key = slug(repo).toLowerCase();
		let mirror = this.mirrors.get(key);
		if (!mirror) {
			mirror = new RepoMirror(
				this.deps.mirrorRoot,
				repo,
				this.deps.remoteBase ?? "https://github.com",
				() => this.deps.app.repoToken(repo),
			);
			this.mirrors.set(key, mirror);
		}
		return mirror;
	}

	private branchUrl(repo: RepoRef, branch: string): string {
		return `https://github.com/${slug(repo)}/tree/${branch}`;
	}

	private command(script: string, args: string[]): string[] {
		return [
			// `docker exec` enters as root; run git as the student instead.
			"/command/s6-setuidgid",
			"abc",
			"bash",
			"-c",
			script,
			"team-save",
			"/workspace/project",
			...args,
		];
	}

	private script(
		id: WorkspaceId,
		script: string,
		args: string[],
	): Promise<ExecResult> {
		return this.deps.runtimeProvider.exec(id, this.command(script, args), {
			timeoutMs: EXEC_TIMEOUT_MS,
		});
	}

	private output(step: string, result: ExecResult): ScriptOutput {
		if (result.exitCode !== 0) {
			log.error("workspace git step failed", {
				step,
				exitCode: result.exitCode,
				stderr: result.stderr,
			});
			throw new TeamSaveError(
				`Save hit a Git problem in your workspace (${step}). Your files are still here. Try again, or tell a mentor.`,
				500,
			);
		}
		return parseOutput(result.stdout);
	}
}

function slug(repo: RepoRef): string {
	return `${repo.owner}/${repo.repo}`;
}
