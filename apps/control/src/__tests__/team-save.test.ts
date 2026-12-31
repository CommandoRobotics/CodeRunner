import { describe, expect, test } from "bun:test";
import { createVerify, generateKeyPairSync } from "node:crypto";
import { existsSync } from "node:fs";
import {
	appendFile,
	chmod,
	mkdir,
	readFile,
	truncate,
	writeFile,
} from "node:fs/promises";
import { dirname, join } from "node:path";
import type {
	TeamSaveResponse,
	TeamSaveStatus,
	WorkspaceId,
} from "@frc-coderunner/contracts";
import type { ControlApp, ControlAppOptions } from "../app";
import type { ExecResult, WorkspaceRuntimeCommand } from "../runtime";
import { appJwt } from "../team-save/github-app";
import {
	assertPushable,
	freeWorkBranch,
	parseOrigin,
	slugifyTopic,
} from "../team-save/names";
import {
	cookieFrom,
	login,
	MockWorkspaceRuntimeProvider,
	withApp,
	workspaceBySlug,
} from "./helpers";

const REPO = "CommandoRobotics/Robot";
const MAIN_FILE = "src/main/java/frc/robot/Robot.java";
const { privateKey, publicKey } = generateKeyPairSync("rsa", {
	modulusLength: 2048,
	privateKeyEncoding: { type: "pkcs8", format: "pem" },
	publicKeyEncoding: { type: "spki", format: "pem" },
});

async function sh(cwd: string, ...args: string[]): Promise<string> {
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

	private spawn(command: string[]) {
		expect(command.slice(0, 2)).toEqual(["/command/s6-setuidgid", "abc"]);
		return Bun.spawn(
			command
				.slice(2)
				.map((arg) => (arg === "/workspace/project" ? this.projectPath : arg)),
			{
				stdout: "pipe",
				stderr: "pipe",
				env: {
					PATH: Bun.env.PATH ?? "",
					HOME: "/nonexistent",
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

type Harness = {
	app: ControlApp;
	root: string;
	project: string;
	remote: string;
	provider: HostExecProvider;
	github: { offline: boolean; calls: Array<{ url: string; body: string }> };
	status(): Promise<TeamSaveStatus>;
	save(body?: object): Promise<Response>;
	saved(body?: object): Promise<TeamSaveResponse>;
	edit(text: string, file?: string): Promise<void>;
	/** Someone else pushes `file` to `branch` from a laptop. */
	pushFromLaptop(branch: string, file: string, text: string): Promise<void>;
	show(branch: string, file: string): Promise<string>;
	branches(): Promise<string[]>;
};

async function withTeam(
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
	const { mkdtemp, rm } = await import("node:fs/promises");
	const { tmpdir } = await import("node:os");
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
				// Same clone as a CodeRunner import.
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
				const url = "http://localhost:4000/u/ada/api/save";
				const save = (body: object = {}) =>
					app.fetch(
						new Request(url, {
							method: "POST",
							headers: { cookie, "content-type": "application/json" },
							body: JSON.stringify(body),
						}),
					);
				await fn({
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
				teamSaveOverrides: { githubFetch, remoteBase },
				...options.config,
			},
		);
	} finally {
		await rm(hub, { recursive: true, force: true });
	}
}

describe("saving", () => {
	test("first save from main starts a work branch and leaves main alone", async () => {
		await withTeam(async (h) => {
			const main = await sh(h.remote, "git", "rev-parse", "main");
			expect(await h.status()).toMatchObject({
				state: "ready",
				branch: "main",
				needsBranch: true,
				unsaved: false,
				lastSavedAt: null,
			});
			await h.edit("// arm\n");
			await h.edit("new\n", "src/main/java/frc/robot/Arm.java");
			expect(await h.status()).toMatchObject({ unsaved: true });

			const result = await h.saved({ topic: "Faster Arm!", note: "Tune arm" });
			expect(result).toMatchObject({
				result: "saved",
				branch: "work/AdaL/faster-arm",
				url: `https://github.com/${REPO}/tree/work/AdaL/faster-arm`,
			});
			expect(await h.show("work/AdaL/faster-arm", MAIN_FILE)).toContain(
				"// arm",
			);
			expect(await sh(h.remote, "git", "rev-parse", "main")).toBe(main);
			expect(
				await sh(
					h.remote,
					...["git", "log", "-1", "--format=%s|%an|%ae|%cn|%ce"],
					"work/AdaL/faster-arm",
				),
			).toBe(
				"Tune arm|AdaL|4242+AdaL@users.noreply.github.com|AdaL|4242+AdaL@users.noreply.github.com",
			);
			expect(await h.status()).toMatchObject({
				branch: "work/AdaL/faster-arm",
				needsBranch: false,
				unsaved: false,
				lastSavedAt: result.savedAt,
			});
		});
	});

	test("later saves add commits to the same branch, with a default note", async () => {
		await withTeam(async (h) => {
			await h.edit("// 1\n");
			const { branch } = await h.saved({ topic: "arm" });
			await h.edit("// 2\n");
			expect(await h.saved({ note: "  " })).toMatchObject({ branch });
			expect(
				await sh(h.remote, "git", "log", "--format=%s", `main..${branch}`),
			).toBe("Save from CodeRunner\nSave from CodeRunner");
			expect(await h.saved()).toMatchObject({ result: "nothing-new", branch });
		});
	});

	test("notes are data, not shell or git options", async () => {
		await withTeam(async (h) => {
			await h.edit("// 1\n");
			const note = `--amend "$(touch ${h.root}/pwned)" '; #`;
			const { branch } = await h.saved({ note, topic: "../../main" });
			expect(branch).toBe("work/AdaL/main");
			expect(existsSync(join(h.root, "pwned"))).toBe(false);
			expect(
				await sh(h.remote, "git", "log", "-1", "--format=%s", branch!),
			).toBe(note);
		});
	});

	test("leaves out files CodeRunner and the build rewrite", async () => {
		await withTeam(async (h) => {
			const constants = "src/main/java/frc/robot/BuildConstants.java";
			await h.edit("v2\n", constants);
			await h.edit("// x\n", ".vscode/settings.json");
			await h.edit("jar", "build/out.jar");
			expect(await h.status()).toMatchObject({ unsaved: false });
			expect(await h.saved()).toMatchObject({ result: "nothing-new" });
			await h.edit("// real\n");
			const { branch } = await h.saved({ topic: "a" });
			expect(await h.show(branch!, constants)).toBe("v1");
			expect(
				await sh(h.remote, "git", "diff", "--name-only", "main", branch!),
			).toBe(MAIN_FILE);
			expect(await readFile(join(h.project, constants), "utf8")).toBe(
				"v1\nv2\n",
			);
		});
	});

	test("also pushes commits made in the editor's Source Control panel", async () => {
		await withTeam(async (h) => {
			await h.edit("// by hand\n");
			await sh(h.project, "git", "commit", "-qam", "By hand");
			expect(await h.status()).toMatchObject({ unsaved: true });
			const { branch } = await h.saved({ topic: "hand" });
			expect(
				await sh(h.remote, "git", "log", "--format=%s", `main..${branch}`),
			).toBe("By hand");
		});
	});

	test("never saves onto another student's branch", async () => {
		await withTeam(async (h) => {
			await sh(h.remote, "git", "branch", "work/Grace/arm", "main");
			await sh(h.project, "git", "switch", "-qc", "work/Grace/arm");
			await h.edit("// mine\n");
			expect(await h.status()).toMatchObject({ needsBranch: true });
			expect(await h.saved({ topic: "arm" })).toMatchObject({
				branch: "work/AdaL/arm",
			});
			expect(await h.show("work/Grace/arm", MAIN_FILE)).not.toContain("mine");
		});
	});

	test("a topic already used on GitHub gets a number", async () => {
		await withTeam(async (h) => {
			await sh(h.remote, "git", "branch", "work/AdaL/arm", "main");
			await h.edit("// 1\n");
			expect(await h.saved({ topic: "arm" })).toMatchObject({
				branch: "work/AdaL/arm-2",
			});
		});
	});
});

describe("when GitHub has other changes", () => {
	test("merges them when they don't overlap", async () => {
		await withTeam(async (h) => {
			await h.edit("// 1\n");
			const branch = (await h.saved({ topic: "arm" })).branch!;
			await h.pushFromLaptop(branch, "notes.txt", "laptop\n");
			await h.edit("// 2\n");
			const result = await h.saved();
			expect(result.branch).toBe(branch);
			expect(result.message).toContain("merged");
			expect(await h.show(branch, "notes.txt")).toBe("laptop");
			expect(await h.show(branch, MAIN_FILE)).toContain("// 2");
			expect(existsSync(join(h.project, "notes.txt"))).toBe(true);
		});
	});

	test("a conflict goes to a new branch and overwrites nothing", async () => {
		await withTeam(async (h) => {
			await h.edit("// 1\n");
			const branch = (await h.saved({ topic: "arm" })).branch!;
			await h.pushFromLaptop(branch, MAIN_FILE, "laptop version\n");
			await h.edit("// 2\n");
			const result = await h.saved();
			expect(result.branch).toBe(`${branch}-2`);
			expect(result.message).toContain("new branch");
			expect(await h.show(branch, MAIN_FILE)).toBe("laptop version");
			expect(await h.show(`${branch}-2`, MAIN_FILE)).toContain("// 2");
			const local = await readFile(join(h.project, MAIN_FILE), "utf8");
			expect(local).toContain("// 2");
			expect(local).not.toContain("<<<<");
		});
	});

	test("keeps saving after the branch is merged and deleted on GitHub", async () => {
		await withTeam(async (h) => {
			await h.edit("// 1\n");
			const branch = (await h.saved({ topic: "arm" })).branch!;
			await sh(h.remote, "git", "branch", "-D", branch);
			await h.edit("// 2\n");
			expect(await h.saved()).toMatchObject({ branch });
			expect(await h.show(branch, MAIN_FILE)).toContain("// 2");
		});
	});
});

describe("failures keep the student's work", () => {
	test("GitHub down: committed here, shown as unsaved, next save sends it", async () => {
		await withTeam(async (h) => {
			await h.edit("// 1\n");
			const branch = (await h.saved({ topic: "arm" })).branch!;
			await sh(dirname(h.remote), "mv", h.remote, `${h.remote}.off`);
			await h.edit("// 2\n");
			const response = await h.save();
			expect(response.status).toBe(503);
			expect(((await response.json()) as { error: string }).error).toContain(
				"still saved here",
			);
			expect(await h.status()).toMatchObject({ unsaved: true });
			await sh(dirname(h.remote), "mv", `${h.remote}.off`, h.remote);
			expect(await h.saved()).toMatchObject({ result: "saved", branch });
			expect(await h.show(branch, MAIN_FILE)).toContain("// 2");
		});
	});

	test("refuses oversized files, nested repos, and half-finished merges", async () => {
		await withTeam(async (h) => {
			const error = async () =>
				((await (await h.save({ topic: "a" })).json()) as { error: string })
					.error;
			await h.edit("x", "big.bin");
			await truncate(join(h.project, "big.bin"), 51 * 1024 * 1024);
			expect(await error()).toContain("big.bin is over 50 MB");
			await truncate(join(h.project, "big.bin"), 10);

			const nested = join(h.project, "copy");
			await mkdir(nested);
			await sh(nested, "git", "init", "-q");
			await sh(nested, "git", "commit", "-q", "--allow-empty", "-m", "x");
			expect(await error()).toContain("separate Git project");
			await sh(h.project, "rm", "-rf", "copy");

			await writeFile(join(h.project, ".git/MERGE_HEAD"), "");
			expect(await error()).toContain("half finished");
			await sh(h.project, "rm", ".git/MERGE_HEAD");
			expect(await h.branches()).toEqual(["main"]);
			expect(await h.saved({ topic: "a" })).toMatchObject({ result: "saved" });
		});
	});

	test("lessons and repos without the app say why", async () => {
		await withTeam(async (h) => {
			await sh(
				h.project,
				...["git", "remote", "set-url", "origin"],
				"https://github.com/Other/Repo",
			);
			expect(await h.status()).toMatchObject({
				state: "unavailable",
				reason: expect.stringContaining("Other/Repo isn't set up"),
			});
			await sh(h.project, "rm", "-rf", ".git");
			expect(await h.status()).toMatchObject({
				state: "unavailable",
				reason: expect.stringContaining("isn't a team repo"),
			});
		});
	});
});

describe("security", () => {
	test("student hooks and config never run on the server, and no token reaches the workspace", async () => {
		await withTeam(async (h) => {
			const hook = join(h.project, ".git/hooks/pre-commit");
			await writeFile(hook, `#!/bin/sh\ntouch ${h.root}/hooked\nexit 1\n`);
			await chmod(hook, 0o755);
			await h.edit("// 1\n");
			const { branch } = await h.saved({ topic: "arm" });
			expect(existsSync(join(h.root, "hooked"))).toBe(false);
			expect(branch).toBe("work/AdaL/arm");
			const everything = await sh(
				h.root,
				...["bash", "-c"],
				"grep -rl ghs_secret . || true",
			);
			expect(everything).toBe("");
		});
	});

	test("asks GitHub for a token limited to this repo's contents", async () => {
		await withTeam(async (h) => {
			await h.edit("// 1\n");
			await h.saved({ topic: "arm" });
			const call = h.github.calls.find((c) => c.url.endsWith("access_tokens"));
			expect(JSON.parse(call!.body)).toEqual({
				repositories: ["Robot"],
				permissions: { contents: "write" },
			});
		});
	});

	test("admin-only mode hides Save from students and refuses their requests", async () => {
		await withTeam(
			async (h) => {
				await h.edit("// 1\n");
				expect(await h.status()).toEqual({ state: "hidden" });
				expect((await h.save()).status).toBe(403);
				expect(await h.branches()).toEqual(["main"]);
			},
			{ role: "student" },
		);
		await withTeam(
			async (h) => {
				expect(await h.status()).toMatchObject({ state: "ready" });
			},
			{ role: "student", config: { teamSave: "all" } },
		);
	});

	test("hidden when not configured, explained without a GitHub sign-in", async () => {
		await withTeam(
			async (h) => {
				expect(await h.status()).toEqual({ state: "hidden" });
				expect((await h.save()).status).toBe(404);
				expect(existsSync(join(h.root, "data/team.db"))).toBe(false);
			},
			{ config: { teamSave: "off" } },
		);
		await withTeam(
			async (h) => {
				expect(await h.status()).toMatchObject({
					state: "unavailable",
					reason: expect.stringContaining("Sign in with GitHub"),
				});
			},
			{ githubAccount: false },
		);
	});

	test("adds no migration, so older versions still start", async () => {
		await withTeam(async (h) => {
			await h.edit("// 1\n");
			await h.saved({ topic: "arm" });
			const tables = h.app.storage.db
				.query("SELECT name FROM sqlite_master WHERE name LIKE '%save%'")
				.all();
			expect(tables).toEqual([]);
		});
	});
});

describe("names", () => {
	test("only own work branches can be pushed", () => {
		assertPushable("work/AdaL/arm-2", "AdaL");
		for (const branch of [
			"main",
			"work/Grace/arm",
			"work/AdaL/",
			"work/AdaL/a/b",
			"work/AdaL/..",
			"work/AdaL/a:main",
			"autosave/AdaL/arm",
		]) {
			expect(() => assertPushable(branch, "AdaL")).toThrow("Refusing");
		}
		expect(() => assertPushable("work/../main", "..")).toThrow();
	});

	test("topics, free names, and origins", () => {
		expect(slugifyTopic("  Élan's 2nd Try!! ")).toBe("elans-2nd-try");
		expect(slugifyTopic("!!!")).toBe("");
		expect(freeWorkBranch("a", "x", new Set(["work/A/x", "work/a/x-2"]))).toBe(
			"work/a/x-3",
		);
		expect(parseOrigin("https://github.com/o/r.git")).toEqual({
			owner: "o",
			repo: "r",
		});
		for (const origin of [
			null,
			"git@github.com:o/r.git",
			"https://evil.com/o/r",
			"https://x@github.com/o/r",
			"https://github.com/o/..",
			"file:///etc",
		]) {
			expect(parseOrigin(origin)).toBeNull();
		}
	});

	test("the app JWT is signed and short-lived", () => {
		const now = Date.parse("2027-01-05T00:00:00Z");
		const [header, payload, signature] = appJwt("123", privateKey, now).split(
			".",
		);
		const claims = JSON.parse(Buffer.from(payload!, "base64url").toString());
		expect(claims.iss).toBe("123");
		expect(claims.exp - now / 1000).toBeLessThanOrEqual(600);
		expect(
			createVerify("RSA-SHA256")
				.update(`${header}.${payload}`)
				.verify(publicKey, Buffer.from(signature!, "base64url")),
		).toBe(true);
	});
});
