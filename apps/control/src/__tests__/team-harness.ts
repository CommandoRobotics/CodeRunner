import { Database } from "bun:sqlite";
import { expect } from "bun:test";
import { generateKeyPairSync } from "node:crypto";
import { appendFile, mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import type {
	TeamHistoryItem,
	TeamProject,
	TeamSaveResponse,
	TeamSaveStatus,
	WorkspaceId,
} from "@frc-coderunner/contracts";
import type { ControlApp, ControlAppOptions } from "../app";
import type { ExecResult, WorkspaceRuntimeCommand } from "../runtime";
import { PREPARE_SCRIPT } from "../team-check/scripts";
import {
	cookieFrom,
	login,
	MockWorkspaceRuntimeProvider,
	withApp,
	workspaceBySlug,
} from "./helpers";

export const REPO = "CommandoRobotics/Robot";
export const MAIN_FILE = "src/main/java/frc/robot/Robot.java";
export const { privateKey, publicKey } = generateKeyPairSync("rsa", {
	modulusLength: 2048,
	privateKeyEncoding: { type: "pkcs8", format: "pem" },
	publicKeyEncoding: { type: "spki", format: "pem" },
});

export async function sh(cwd: string, ...args: string[]): Promise<string> {
	const subprocess = Bun.spawn(args, {
		cwd,
		stdout: "pipe",
		stderr: "pipe",
		env: {
			...(Bun.env as Record<string, string>),
			GIT_AUTHOR_NAME: "Mentor",
			GIT_AUTHOR_EMAIL: "mentor@example.com",
			GIT_COMMITTER_NAME: "Mentor",
			GIT_COMMITTER_EMAIL: "mentor@example.com",
			GIT_CONFIG_GLOBAL: "/dev/null",
		},
	});
	const [out, err, code] = await Promise.all([
		new Response(subprocess.stdout).text(),
		new Response(subprocess.stderr).text(),
		subprocess.exited,
	]);
	if (code !== 0) throw new Error(`${args.join(" ")}: ${err}`);
	return out.trim();
}

/** Runs the container scripts on the host against the workspace's real files. */
class HostExecProvider extends MockWorkspaceRuntimeProvider {
	projectPath = "";
	remoteBase = "";
	/** Commit times are a minute apart, so tests needn't wait for the clock. */
	private minute = 0;

	private spawn(command: string[]) {
		// Only CodeRunner's own fixed scripts may run as root.
		const asRoot = command[2] === PREPARE_SCRIPT;
		if (!asRoot) {
			expect(command.slice(0, 2)).toEqual(["/command/s6-setuidgid", "abc"]);
		}
		const home = join(dirname(this.projectPath), "home");
		this.minute += 1;
		const date = `${Math.floor(Date.now() / 1000) + this.minute * 60} +0000`;
		return Bun.spawn(
			command
				.slice(asRoot ? 0 : 2)
				.map((arg) =>
					arg === "/workspace/project"
						? this.projectPath
						: arg.replace(/^\/config\//u, `${home}/`),
				),
			{
				stdout: "pipe",
				stderr: "pipe",
				env: {
					PATH: Bun.env.PATH ?? "",
					HOME: "/nonexistent",
					GIT_AUTHOR_DATE: date,
					GIT_COMMITTER_DATE: date,
					// The student's remote is github.com; send it to the fake one.
					GIT_CONFIG_COUNT: "1",
					GIT_CONFIG_KEY_0: `url.${this.remoteBase}/.insteadOf`,
					GIT_CONFIG_VALUE_0: "https://github.com/",
				},
			},
		);
	}

	override async exec(
		_id: WorkspaceId,
		command: string[],
	): Promise<ExecResult> {
		const subprocess = this.spawn(command);
		const [stdout, stderr, exitCode] = await Promise.all([
			new Response(subprocess.stdout).text(),
			new Response(subprocess.stderr).text(),
			subprocess.exited,
		]);
		return { stdout, stderr, exitCode };
	}

	override execStream(
		_id: WorkspaceId,
		command: string[],
	): WorkspaceRuntimeCommand {
		const subprocess = this.spawn(command);
		return {
			stdout: subprocess.stdout,
			stderr: subprocess.stderr,
			exited: subprocess.exited.then((code) => ({ code, signal: null })),
			kill: () => subprocess.kill(),
		};
	}
}

export type Harness = {
	app: ControlApp;
	root: string;
	project: string;
	remote: string;
	provider: HostExecProvider;
	github: { offline: boolean; calls: Array<{ url: string; body: string }> };
	status(): Promise<TeamSaveStatus>;
	save(body?: object): Promise<Response>;
	saved(body?: object): Promise<TeamSaveResponse>;
	/** Any other `/api/save` route; fails the test unless it succeeds. */
	call<T = { message: string }>(action: string, body?: object): Promise<T>;
	refused(action: string, body?: object): Promise<string>;
	projects(): Promise<TeamProject[]>;
	history(): Promise<TeamHistoryItem[]>;
	/** What Switch project does: throw the files away and clone afresh. */
	reimport(): Promise<void>;
	/** The server is gone: nothing survives except GitHub. */
	loseServer(): Promise<void>;
	edit(text: string, file?: string): Promise<void>;
	/** Someone else pushes `file` to `branch` from a laptop. */
	pushFromLaptop(branch: string, file: string, text: string): Promise<void>;
	show(branch: string, file: string): Promise<string>;
	branches(): Promise<string[]>;
};

export async function withTeam(
	fn: (h: Harness) => Promise<void>,
	options: {
		role?: "student" | "admin";
		config?: Partial<ControlAppOptions>;
		githubAccount?: boolean;
	} = {},
): Promise<void> {
	const provider = new HostExecProvider();
	const github: Harness["github"] = { offline: false, calls: [] };
	const githubFetch = async (url: string, init?: RequestInit) => {
		github.calls.push({ url, body: String(init?.body ?? "") });
		if (github.offline) throw new Error("offline");
		if (url.includes("/app/installations?")) return Response.json([{ id: 7 }]);
		if (url.includes("/installation/repositories?")) {
			const [owner, name] = REPO.split("/");
			return Response.json({
				repositories: [{ name, owner: { login: owner } }],
			});
		}
		if (url.endsWith("/installation")) {
			return url.includes(`/repos/${REPO}/`)
				? Response.json({ id: 7 })
				: new Response("{}", { status: 404 });
		}
		if (url.endsWith("/access_tokens")) {
			return Response.json({
				token: "ghs_secret",
				expires_at: new Date(Date.now() + 3_600_000).toISOString(),
			});
		}
		if (url.endsWith("/user/4242")) return Response.json({ login: "AdaL" });
		return new Response("{}", { status: 500 });
	};
	const hub = await mkdtemp(join(tmpdir(), "fake-github-"));
	const remoteBase = `file://${hub}`;
	provider.remoteBase = remoteBase;
	const remote = join(hub, `${REPO}.git`);
	const seed = join(hub, "seed");
	try {
		await mkdir(join(seed, dirname(MAIN_FILE)), { recursive: true });
		await mkdir(join(seed, ".vscode"));
		await writeFile(join(seed, MAIN_FILE), "class Robot {\n}\n");
		await writeFile(
			join(seed, "src/main/java/frc/robot/BuildConstants.java"),
			"v1\n",
		);
		await writeFile(join(seed, ".vscode/settings.json"), "{}\n");
		await writeFile(join(seed, ".gitignore"), "build/\n");
		await sh(seed, "git", "init", "-q", "-b", "main");
		await sh(seed, "git", "add", "-A");
		await sh(seed, "git", "commit", "-qm", "one");
		await sh(seed, "git", "commit", "-q", "--allow-empty", "-m", "two");
		await mkdir(dirname(remote), { recursive: true });
		await sh(hub, "git", "clone", "-q", "--bare", seed, remote);

		await writeFile(join(hub, "key.pem"), privateKey);

		await withApp(
			async (app, root) => {
				const cookie = cookieFrom(
					await login(app, "Ada", { role: options.role ?? "admin" }),
				);
				const workspace = workspaceBySlug(app, "ada");
				if (options.githubAccount !== false) {
					const now = new Date().toISOString();
					app.storage.db
						.query(
							"INSERT INTO account (id, accountId, providerId, userId, createdAt, updatedAt) VALUES (?, ?, ?, ?, ?, ?)",
						)
						.run("acc", "4242", "github", workspace.user_id, now, now);
				}
				const project = workspace.project_path;
				provider.projectPath = project;
				provider.setRuntime({
					workspaceId: workspace.id,
					state: "running",
					image: "test",
					runtimeName: "test",
					ports: { nt4: null, vscode: null, halsim: null },
					endpoints: { vscode: null, nt4: null, halsim: null },
					lastUsedAt: null,
					error: null,
				});
				await mkdir(join(dirname(project), "home"), { recursive: true });
				// Same clone as a CodeRunner import.
				const reimport = async () => {
					await rm(project, { recursive: true, force: true });
					await sh(
						root,
						...["git", "clone", "-q", "--no-single-branch", "--depth", "1"],
						`${remoteBase}/${REPO}.git`,
						project,
					);
					await sh(
						project,
						...["git", "remote", "set-url", "origin"],
						`https://github.com/${REPO}.git`,
					);
				};
				await reimport();
				const url = "http://localhost:4000/u/ada/api/save";
				const save = (body: object = {}) =>
					app.fetch(
						new Request(url, {
							method: "POST",
							headers: { cookie, "content-type": "application/json" },
							body: JSON.stringify(body),
						}),
					);
				const send = (action: string, body?: object) =>
					app.fetch(
						new Request(`${url}${action}`, {
							method: body ? "POST" : "GET",
							headers: { cookie, "content-type": "application/json" },
							...(body ? { body: JSON.stringify(body) } : {}),
						}),
					);
				const call = async <T>(action: string, body?: object): Promise<T> => {
					const json = await (await send(action, body)).json();
					expect(json).toMatchObject({ ok: true });
					return json as T;
				};
				await fn({
					call,
					refused: async (action, body) => {
						const response = await send(action, body);
						expect(response.ok).toBe(false);
						return ((await response.json()) as { error: string }).error;
					},
					projects: async () =>
						(await call<{ projects: TeamProject[] }>("/projects")).projects,
					history: async () =>
						(await call<{ items: TeamHistoryItem[] }>("/history")).items,
					reimport,
					loseServer: async () => {
						const db = new Database(join(root, "data/team.db"));
						db.exec("DELETE FROM saves; DELETE FROM autosaves;");
						db.close();
						await rm(join(root, "data/team-git"), {
							recursive: true,
							force: true,
						});
						await reimport();
					},
					app,
					root,
					project,
					remote,
					provider,
					github,
					save,
					status: async () =>
						(await (
							await app.fetch(new Request(url, { headers: { cookie } }))
						).json()) as TeamSaveStatus,
					saved: async (body) => {
						const response = await save(body);
						const json = await response.json();
						expect(json).toMatchObject({ ok: true });
						return json as TeamSaveResponse;
					},
					edit: async (text, file = MAIN_FILE) => {
						await mkdir(dirname(join(project, file)), { recursive: true });
						await appendFile(join(project, file), text);
					},
					pushFromLaptop: async (branch, file, text) => {
						const laptop = await mkdtemp(join(hub, "laptop-"));
						await sh(laptop, "git", "clone", "-q", "-b", branch, remote, ".");
						await writeFile(join(laptop, file), text);
						await sh(laptop, "git", "add", "-A");
						await sh(laptop, "git", "commit", "-qm", "from laptop");
						await sh(laptop, "git", "push", "-q", "origin", branch);
					},
					show: (branch, file) =>
						sh(remote, "git", "show", `${branch}:${file}`),
					branches: async () =>
						(
							await sh(
								remote,
								...["git", "for-each-ref", "--format=%(refname:short)"],
								"refs/heads",
							)
						).split("\n"),
				});
			},
			{
				runtimeProvider: provider,
				teamGithubAppId: "123",
				teamGithubAppKeyFile: join(hub, "key.pem"),
				teamSave: "admin",
				// Tests autosave when they mean to.
				teamAutosaveSeconds: 0,
				teamSaveOverrides: { githubFetch, remoteBase },
				...options.config,
			},
		);
	} finally {
		await rm(hub, { recursive: true, force: true });
	}
}
