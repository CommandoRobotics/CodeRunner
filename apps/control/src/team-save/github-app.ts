import { createSign } from "node:crypto";
import { readFile } from "node:fs/promises";
import { TeamSaveError } from "./errors";
import type { RepoRef } from "./names";

export type GitHubFetch = (
	input: string,
	init?: RequestInit,
) => Promise<Response>;

const API = "https://api.github.com";
const TIMEOUT_MS = 15_000;
const INSTALLED_TTL_MS = 10 * 60_000;
const NOT_INSTALLED_TTL_MS = 60_000;

const base64url = (value: string | Buffer) =>
	Buffer.from(value).toString("base64url");

/** Short-lived JWT that authenticates as the app itself (GitHub allows 10 min). */
export function appJwt(appId: string, privateKey: string, now: number): string {
	const seconds = Math.floor(now / 1000);
	const body = [
		base64url(JSON.stringify({ alg: "RS256", typ: "JWT" })),
		// Backdated a minute for clock drift, as GitHub's docs advise.
		base64url(
			JSON.stringify({ iat: seconds - 60, exp: seconds + 540, iss: appId }),
		),
	].join(".");
	const signature = createSign("RSA-SHA256").update(body).sign(privateKey);
	return `${body}.${base64url(signature)}`;
}

/**
 * The team's GitHub App. It pushes on behalf of students, so no student needs a
 * token and none ever enters a workspace container.
 */
export class GitHubApp {
	private readonly installations = new Map<
		string,
		{ id: number | null; until: number }
	>();
	private readonly tokens = new Map<string, { token: string; until: number }>();
	private readonly logins = new Map<string, string>();
	private repos: { list: RepoRef[]; until: number } | null = null;

	constructor(
		private readonly appId: string,
		private readonly keyFile: string,
		private readonly fetchImpl: GitHubFetch = globalThis.fetch,
		private readonly now: () => number = Date.now,
	) {}

	/** Whether the app is installed on the repo, i.e. whether it can be saved. */
	async isInstalled(repo: RepoRef): Promise<boolean> {
		return (await this.installationId(repo)) !== null;
	}

	/** Every repo the app is installed on: where a student's work can be. */
	async installedRepos(): Promise<RepoRef[]> {
		if (this.repos && this.repos.until > this.now()) return this.repos.list;
		const jwt = await this.jwt();
		const response = await this.request("/app/installations?per_page=100", jwt);
		if (!response.ok) throw await this.failure(response);
		const list: RepoRef[] = [];
		for (const { id } of (await response.json()) as Array<{ id: number }>) {
			const token = await this.request(
				`/app/installations/${id}/access_tokens`,
				jwt,
				{
					method: "POST",
					body: JSON.stringify({ permissions: { metadata: "read" } }),
				},
			);
			if (!token.ok) throw await this.failure(token);
			const repos = await this.request(
				"/installation/repositories?per_page=100",
				((await token.json()) as { token: string }).token,
			);
			if (!repos.ok) throw await this.failure(repos);
			const { repositories } = (await repos.json()) as {
				repositories: Array<{ name: string; owner: { login: string } }>;
			};
			for (const { name, owner } of repositories) {
				list.push({ owner: owner.login, repo: name });
			}
		}
		this.repos = { list, until: this.now() + NOT_INSTALLED_TTL_MS };
		return list;
	}

	/** Token for this one repo that can only read and write its contents. */
	async repoToken(repo: RepoRef): Promise<string> {
		const key = `${repo.owner}/${repo.repo}`.toLowerCase();
		const cached = this.tokens.get(key);
		if (cached && cached.until > this.now()) return cached.token;
		const id = await this.installationId(repo);
		if (id === null) {
			throw new TeamSaveError(
				`${repo.owner}/${repo.repo} isn't set up for saving. Ask a mentor to add it to the team's GitHub App.`,
			);
		}
		const response = await this.request(
			`/app/installations/${id}/access_tokens`,
			await this.jwt(),
			{
				method: "POST",
				body: JSON.stringify({
					repositories: [repo.repo],
					permissions: { contents: "write" },
				}),
			},
		);
		if (!response.ok) throw await this.failure(response);
		const body = (await response.json()) as {
			token: string;
			expires_at: string;
		};
		this.tokens.set(key, {
			token: body.token,
			until: Date.parse(body.expires_at) - 5 * 60_000,
		});
		return body.token;
	}

	/** Current GitHub username for a numeric account id. */
	async login(accountId: string, repo: RepoRef): Promise<string> {
		const cached = this.logins.get(accountId);
		if (cached) return cached;
		const response = await this.request(
			`/user/${encodeURIComponent(accountId)}`,
			await this.repoToken(repo),
		);
		if (!response.ok) throw await this.failure(response);
		const { login } = (await response.json()) as { login: string };
		this.logins.set(accountId, login);
		return login;
	}

	private async installationId(repo: RepoRef): Promise<number | null> {
		const key = `${repo.owner}/${repo.repo}`.toLowerCase();
		const cached = this.installations.get(key);
		if (cached && cached.until > this.now()) return cached.id;
		const response = await this.request(
			`/repos/${repo.owner}/${repo.repo}/installation`,
			await this.jwt(),
		);
		if (!response.ok && response.status !== 404) {
			throw await this.failure(response);
		}
		const id = response.ok
			? ((await response.json()) as { id: number }).id
			: null;
		this.installations.set(key, {
			id,
			until:
				this.now() + (id === null ? NOT_INSTALLED_TTL_MS : INSTALLED_TTL_MS),
		});
		return id;
	}

	private async jwt(): Promise<string> {
		let key: string;
		try {
			key = await readFile(this.keyFile, "utf8");
		} catch {
			throw new TeamSaveError(
				"Saving isn't set up: the server can't read the GitHub App key file. Tell a mentor.",
				503,
			);
		}
		try {
			return appJwt(this.appId, key, this.now());
		} catch {
			throw new TeamSaveError(
				"Saving isn't set up: the GitHub App key file isn't a valid private key. Tell a mentor.",
				503,
			);
		}
	}

	private async request(
		path: string,
		token: string,
		init: RequestInit = {},
	): Promise<Response> {
		try {
			return await this.fetchImpl(`${API}${path}`, {
				...init,
				signal: AbortSignal.timeout(TIMEOUT_MS),
				headers: {
					accept: "application/vnd.github+json",
					authorization: `Bearer ${token}`,
					"user-agent": "coderunner-team-save",
					"x-github-api-version": "2022-11-28",
				},
			});
		} catch {
			throw new TeamSaveError(
				"Can't reach GitHub right now. Your work is still here; try Save again in a minute.",
				503,
			);
		}
	}

	private async failure(response: Response): Promise<TeamSaveError> {
		const body = (await response.json().catch(() => null)) as {
			message?: unknown;
		} | null;
		const detail = typeof body?.message === "string" ? `: ${body.message}` : "";
		return new TeamSaveError(
			response.status === 401
				? "GitHub rejected the team's GitHub App. Tell a mentor to check the App ID and key."
				: `GitHub answered ${response.status}${detail}. Your work is still here; try again, or tell a mentor.`,
			503,
		);
	}
}
