import type { WorkspaceId } from "@frc-coderunner/contracts";
import type { WorkspaceRow } from "../storage";
import { TeamSaveError } from "./errors";
import type { GitHubApp } from "./github-app";
import { RepoMirror } from "./mirror";
import type { RepoRef } from "./names";
import type { TeamStore } from "./store";
import type { WorkspaceGit } from "./workspace";

export type Author = { login: string; email: string };

/** A student and their workspace. */
export type Subject = { userId: string; workspace: WorkspaceRow };

export type TeamContextDeps = {
	app: GitHubApp;
	store: TeamStore;
	git: WorkspaceGit;
	/** Directory for the mirrors, on the server only. */
	mirrorRoot: string;
	/** GitHub account id of a user, or null if they don't sign in with GitHub. */
	githubAccountId: (userId: string) => string | null;
	isImporting: (workspaceId: WorkspaceId) => boolean;
	remoteBase?: string | undefined;
	now?: (() => Date) | undefined;
};

/** What Save, autosave, and recovery share. */
export class TeamContext {
	readonly app: GitHubApp;
	readonly store: TeamStore;
	readonly git: WorkspaceGit;
	private readonly mirrors = new Map<string, RepoMirror>();
	private readonly locks = new Map<WorkspaceId, Promise<unknown>>();

	constructor(private readonly deps: TeamContextDeps) {
		this.app = deps.app;
		this.store = deps.store;
		this.git = deps.git;
	}

	now(): Date {
		return this.deps.now?.() ?? new Date();
	}

	signsInWithGitHub(userId: string): boolean {
		return this.deps.githubAccountId(userId) !== null;
	}

	isImporting(id: WorkspaceId): boolean {
		return this.deps.isImporting(id);
	}

	assertNotImporting(id: WorkspaceId): void {
		if (this.isImporting(id)) {
			throw new TeamSaveError("Wait for the project to finish loading.");
		}
	}

	isLocked(id: WorkspaceId): boolean {
		return this.locks.has(id);
	}

	/** One Save, autosave, or restore at a time per workspace. */
	async withLock<T>(id: WorkspaceId, work: () => Promise<T>): Promise<T> {
		const previous = this.locks.get(id) ?? Promise.resolve();
		const next = previous.then(work, work);
		const settled = next.catch(() => {});
		this.locks.set(id, settled);
		try {
			return await next;
		} finally {
			if (this.locks.get(id) === settled) this.locks.delete(id);
		}
	}

	async author(userId: string, repo: RepoRef): Promise<Author> {
		const accountId = this.deps.githubAccountId(userId);
		if (!accountId) {
			throw new TeamSaveError("Sign in with GitHub to save your work there.");
		}
		const login = await this.app.login(accountId, repo);
		return {
			login,
			email: `${accountId}+${login}@users.noreply.github.com`,
		};
	}

	mirror(repo: RepoRef): RepoMirror {
		const key = repoSlug(repo).toLowerCase();
		let mirror = this.mirrors.get(key);
		if (!mirror) {
			mirror = new RepoMirror(
				this.deps.mirrorRoot,
				repo,
				this.deps.remoteBase ?? "https://github.com",
				() => this.app.repoToken(repo),
			);
			this.mirrors.set(key, mirror);
		}
		return mirror;
	}
}

export function repoSlug(repo: RepoRef): string {
	return `${repo.owner}/${repo.repo}`;
}
