import { rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { htmlResponse, redirect } from "../app/responses";
import { isAllowedWebSocketOrigin } from "../auth/middleware";
import { workspaceHomePath } from "../containers/metadata";
import { getLogger } from "../logging";
import type { WorkspaceRuntimeProvider } from "../runtime";
import type { AppStorage, AuthContext } from "../storage";

/**
 * Admin-only trial (decision 106): does the token from "Sign in with GitHub"
 * work for Copilot? Plain HTML with no script, so it is easy to remove again.
 */
const log = getLogger("team-ai");

const TIMEOUT_MS = 120_000;

/**
 * Starts as root, because only root can read the token file. Copilot itself
 * runs as the student, in an empty folder, and may not run commands or edit.
 */
export const TEST_SCRIPT = `
set -eu
token=$(cat "$1")
rm -f "$1"
command -v copilot >/dev/null || { echo "NOT_INSTALLED" >&2; exit 97; }
work=$(mktemp -d /tmp/ai-test.XXXXXX)
trap 'rm -rf "$work"' EXIT
mkdir "$work/empty"
chown -R abc "$work"
export COPILOT_GITHUB_TOKEN="$token" COPILOT_HOME="$work/home" COPILOT_CACHE_HOME="$work/cache" TMPDIR="$work"
timeout 100 /command/s6-setuidgid abc copilot -C "$work/empty" \\
  -p "Reply with exactly one word: READY" \\
  --model auto --max-ai-credits 30 --output-format json \\
  --no-auto-update --no-custom-instructions --disable-builtin-mcps \\
  --deny-tool shell --deny-tool write --log-level none
`;

export type TestResult = {
	passed: boolean;
	title: string;
	details: Array<[string, string]>;
};
type TestState = { running: true } | { running: false; result: TestResult };

export type CopilotOutput = {
	reply: string | null;
	model: string | null;
	credits: number | null;
};

/** Reads Copilot's output, one JSON object per line. */
export function readCopilotOutput(stdout: string): CopilotOutput {
	const output: CopilotOutput = { reply: null, model: null, credits: null };
	for (const line of stdout.split("\n")) {
		let event: { type?: string; data?: Record<string, unknown> };
		try {
			event = JSON.parse(line);
		} catch {
			continue;
		}
		const data = event?.data;
		if (event?.type === "assistant.message") {
			if (typeof data?.content === "string") output.reply = data.content;
			if (typeof data?.model === "string") output.model = data.model;
		}
		if (
			event?.type === "session.usage_checkpoint" &&
			typeof data?.totalNanoAiu === "number"
		) {
			output.credits = data.totalNanoAiu / 1e9;
		}
	}
	return output;
}

export class AiSigninTest {
	private readonly states = new Map<string, TestState>();

	constructor(
		private readonly storage: AppStorage,
		private readonly runtimeProvider: WorkspaceRuntimeProvider,
	) {}

	async response(auth: AuthContext, request: Request): Promise<Response> {
		if (auth.user.role !== "admin") {
			return new Response("Admins only.", { status: 403 });
		}
		const userId = auth.user.id;
		if (request.method === "GET") {
			return htmlResponse(page(this.states.get(userId)), {
				headers: { "cache-control": "no-store" },
			});
		}
		if (request.method !== "POST") {
			return new Response("Method not allowed.", { status: 405 });
		}
		if (!isAllowedWebSocketOrigin(request, this.storage.config.baseUrl)) {
			return new Response("Origin is not allowed.", { status: 403 });
		}
		if (!this.states.get(userId)?.running) {
			this.states.set(userId, { running: true });
			// Longer than the server keeps a request open, so the page reloads.
			void this.run(auth)
				.catch((err): TestResult => {
					log.error("ai sign-in test failed", { err });
					return {
						passed: false,
						title: "The test itself failed",
						details: [
							["Error", err instanceof Error ? err.message : "Unknown"],
						],
					};
				})
				.then((result) => this.states.set(userId, { running: false, result }));
		}
		return redirect(new URL(request.url).pathname);
	}

	private async run(auth: AuthContext): Promise<TestResult> {
		const account = this.storage.db
			.query<{ id: string }, [string]>(
				"SELECT id FROM account WHERE userId = ? AND providerId = 'github'",
			)
			.get(auth.user.id);
		if (!account) {
			return {
				passed: false,
				title: "You aren't signed in with GitHub",
				details: [["What to do", "Sign out, then sign in with GitHub."]],
			};
		}

		let token: string;
		const details: TestResult["details"] = [];
		try {
			// Renews the token by itself when it has expired.
			const tokens = await this.storage.auth.api.getAccessToken({
				body: { accountId: account.id, userId: auth.user.id },
			});
			if (!tokens.accessToken) throw new Error("empty token");
			token = tokens.accessToken;
			const kind = /^gh[a-z]_/u.exec(token)?.[0] ?? "unknown";
			details.push(["GitHub token", `found, type ${kind}`]);
			details.push([
				"Token expires",
				tokens.accessTokenExpiresAt
					? new Date(tokens.accessTokenExpiresAt).toISOString()
					: "never",
			]);
		} catch (err) {
			log.warn("ai sign-in test: no usable token", { err });
			return {
				passed: false,
				title: "CodeRunner has no usable GitHub token for you",
				details: [["What to do", "Sign out, sign in again, and repeat this."]],
			};
		}

		const { id } = auth.workspace;
		const runtime = await this.runtimeProvider.ensureWorkspaceRunning(id);
		if (runtime.state !== "running") {
			return {
				passed: false,
				title: "Your workspace isn't running",
				details: [["What to do", "Open your workspace, then repeat this."]],
			};
		}

		const name = `.coderunner-${crypto.randomUUID()}`;
		const path = join(workspaceHomePath(auth.workspace), name);
		const started = Date.now();
		try {
			await writeFile(path, token, { flag: "wx", mode: 0o600 });
			const { stdout, stderr, exitCode } = await this.runtimeProvider.exec(
				id,
				["bash", "-c", TEST_SCRIPT, "ai-test", `/config/${name}`],
				{ timeoutMs: TIMEOUT_MS },
			);
			const seconds = ((Date.now() - started) / 1000).toFixed(1);
			details.push(["Time", `${seconds} s`]);
			if (exitCode === 97) {
				return {
					passed: false,
					title: "This workspace doesn't have Copilot yet",
					details: [
						...details,
						[
							"What to do",
							"Your workspace is from before the update. In Admin, stop your workspace. Open it again, then repeat this.",
						],
					],
				};
			}
			const { reply, model, credits } = readCopilotOutput(stdout);
			const passed = exitCode === 0 && reply !== null;
			if (model) details.push(["Model Copilot picked", model]);
			if (credits !== null) {
				details.push(["Credits used", credits.toFixed(3)]);
			}
			if (reply !== null) details.push(["Reply", reply.slice(0, 200)]);
			if (!passed) {
				const error = stderr.replaceAll(token, "[token]").trim();
				details.push(["Exit code", String(exitCode)]);
				details.push(["Copilot said", error.slice(0, 2000) || "nothing"]);
			}
			log.info("ai sign-in test done", { passed, exitCode, model, credits });
			return {
				passed,
				title: passed
					? "It works. Copilot accepted your CodeRunner sign-in."
					: "Copilot did not accept the request",
				details,
			};
		} finally {
			await rm(path, { force: true });
		}
	}
}

function escapeHtml(text: string): string {
	return text
		.replaceAll("&", "&amp;")
		.replaceAll("<", "&lt;")
		.replaceAll(">", "&gt;")
		.replaceAll('"', "&quot;");
}

function page(state: TestState | undefined): string {
	const running = state?.running === true;
	const result = state?.running === false ? state.result : null;
	const rows = (result?.details ?? [])
		.map(
			([label, value]) =>
				`<tr><th>${escapeHtml(label)}</th><td>${escapeHtml(value)}</td></tr>`,
		)
		.join("");
	return `<!doctype html>
<html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
${running ? '<meta http-equiv="refresh" content="3">' : ""}
<title>Copilot sign-in test</title>
<style>
body{font:16px/1.5 system-ui,sans-serif;max-width:44rem;margin:2rem auto;padding:0 1rem;color:#1b1b1f;background:#fff}
button{font:inherit;font-weight:600;padding:.5rem 1rem;border:0;border-radius:.4rem;background:#6d28d9;color:#fff}
table{border-collapse:collapse;margin-top:1rem}th,td{text-align:left;vertical-align:top;padding:.3rem .8rem .3rem 0;white-space:pre-wrap;overflow-wrap:anywhere}
th{white-space:nowrap}
</style></head><body>
<h1>Copilot sign-in test</h1>
<p>Sends one tiny request to Copilot with the GitHub sign-in you used for CodeRunner. It uses a little of your own Copilot allowance and doesn't touch your code.</p>
${
	running
		? '<p role="status"><strong>Testing. This can take two minutes.</strong></p>'
		: `<form method="post"><button>${result ? "Run it again" : "Run the test"}</button></form>`
}
${result ? `<h2>${result.passed ? "PASSED" : "FAILED"}: ${escapeHtml(result.title)}</h2><table>${rows}</table>` : ""}
</body></html>`;
}
