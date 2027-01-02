import { afterEach, describe, expect, test } from "bun:test";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import type { ControlApp } from "../app";
import type { ExecResult, WorkspaceRuntime } from "../runtime";
import { readCopilotOutput } from "../team-ai/signin-test";
import {
	cookieFrom,
	login,
	MockWorkspaceRuntimeProvider,
	withApp,
	workspaceBySlug,
} from "./helpers";

const GOOD = [
	{ type: "assistant.message", data: { content: "READY", model: "gpt-x" } },
	{ type: "session.usage_checkpoint", data: { totalNanoAiu: 250_000_000 } },
	{ type: "result", exitCode: 0 },
]
	.map((event) => JSON.stringify(event))
	.join("\n");

/** Reads the lent token the way the container's script does. */
class CopilotProvider extends MockWorkspaceRuntimeProvider {
	home = "";
	token = "";
	command: string[] = [];
	result: ExecResult = { stdout: GOOD, stderr: "", exitCode: 0 };

	override async exec(_id: never, command: string[]): Promise<ExecResult> {
		this.command = command;
		const path = (command.at(-1) ?? "").replace("/config", this.home);
		this.token = await readFile(path, "utf8");
		return this.result;
	}
}

const realFetch = globalThis.fetch;
afterEach(() => {
	globalThis.fetch = realFetch;
});

async function withTest(
	fn: (h: {
		app: ControlApp;
		provider: CopilotProvider;
		get(): Promise<Response>;
		post(headers?: Record<string, string>): Promise<Response>;
		run(): Promise<string>;
	}) => Promise<void>,
	options: {
		role?: "student" | "admin";
		token?: string | null;
		expiresAt?: Date;
	} = {},
) {
	const provider = new CopilotProvider();
	await withApp(
		async (app, root) => {
			const response = await login(app, "Ada", {
				role: options.role ?? "admin",
			});
			const cookie = cookieFrom(response);
			const workspace = workspaceBySlug(app, "ada");
			provider.home = join(root, "data", "users", workspace.id, "home");
			provider.setRuntime({
				workspaceId: workspace.id,
				state: "running",
				error: null,
			} as WorkspaceRuntime);
			if (options.token !== null) {
				const now = new Date().toISOString();
				app.storage.db
					.query(
						`INSERT INTO account (id, accountId, providerId, userId, accessToken, refreshToken, accessTokenExpiresAt, createdAt, updatedAt)
						 VALUES ('acc1', '4242', 'github', ?, ?, 'ghr_refresh', ?, ?, ?)`,
					)
					.run(
						workspace.user_id,
						options.token ?? "gho_secret",
						(
							options.expiresAt ?? new Date(Date.now() + 3_600_000)
						).toISOString(),
						now,
						now,
					);
			}
			const url = "http://localhost:4000/u/ada/ai-test";
			const get = () => app.fetch(new Request(url, { headers: { cookie } }));
			const post = (headers = { origin: "http://localhost:4000" }) =>
				app.fetch(
					new Request(url, { method: "POST", headers: { cookie, ...headers } }),
				);
			const run = async () => {
				expect((await post()).status).toBe(303);
				let html = "";
				for (let n = 0; n < 200 && !html.includes("Run it again"); n += 1) {
					await Bun.sleep(10);
					html = await (await get()).text();
				}
				return html;
			};
			await fn({ app, provider, get, post, run });
		},
		{
			runtimeProvider: provider,
			githubClientId: "id",
			githubClientSecret: "secret",
		},
	);
}

describe("Copilot sign-in test", () => {
	test("sends the sign-in token and reports model and credits", async () => {
		await withTest(async ({ provider, run }) => {
			const html = await run();
			expect(html).toContain("PASSED");
			expect(html).toContain("gpt-x");
			expect(html).toContain("0.250");
			expect(provider.token).toBe("gho_secret");
			expect(provider.command.join(" ")).not.toContain("gho_secret");
			expect(html).not.toContain("gho_secret");
			expect(await Bun.file(join(provider.home, "x")).exists()).toBe(false);
		});
	});

	test("renews an expired token first", async () => {
		await withTest(
			async ({ provider, run }) => {
				globalThis.fetch = (async () =>
					Response.json({
						access_token: "gho_renewed",
						refresh_token: "ghr_next",
						expires_in: 28_800,
						token_type: "bearer",
					})) as unknown as typeof fetch;
				expect(await run()).toContain("PASSED");
				expect(provider.token).toBe("gho_renewed");
			},
			{ expiresAt: new Date(Date.now() - 1000) },
		);
	});

	test("shows GitHub's error without the token", async () => {
		await withTest(async ({ provider, run }) => {
			provider.result = {
				stdout: "",
				stderr: "Error: <b>gho_secret</b> has no Copilot plan",
				exitCode: 1,
			};
			const html = await run();
			expect(html).toContain("FAILED");
			expect(html).toContain("&lt;b&gt;[token]&lt;/b&gt; has no Copilot plan");
		});
	});

	test("explains an old workspace, and a sign-in without GitHub", async () => {
		await withTest(async ({ provider, run }) => {
			provider.result = { stdout: "", stderr: "NOT_INSTALLED", exitCode: 97 };
			expect(await run()).toContain("from before the update");
		});
		await withTest(
			async ({ run }) => {
				expect(await run()).toContain("signed in with GitHub");
			},
			{ token: null },
		);
	});

	test("is closed to students and to other sites", async () => {
		await withTest(
			async ({ get, post }) => {
				expect((await get()).status).toBe(403);
				expect((await post()).status).toBe(403);
			},
			{ role: "student" },
		);
		await withTest(async ({ post, provider }) => {
			expect((await post({ origin: "https://evil.example" })).status).toBe(403);
			expect(provider.command).toEqual([]);
		});
	});

	test("ignores lines that aren't JSON", () => {
		expect(readCopilotOutput(`note\n${GOOD}\nnull`)).toEqual({
			reply: "READY",
			model: "gpt-x",
			credits: 0.25,
		});
	});
});
