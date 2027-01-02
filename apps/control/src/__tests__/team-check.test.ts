import { describe, expect, test } from "bun:test";
import { existsSync } from "node:fs";
import { chmod, mkdir, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type {
	TeamCheckResult,
	TeamCheckStatus,
	WorkspaceId,
} from "@frc-coderunner/contracts";
import { couldNotCheck, readOutput } from "../team-check/output";
import { TeamCheck } from "../team-check/service";
import { cookieFrom, login } from "./helpers";
import { type Harness, withTeam } from "./team-harness";

const LINE = "=".repeat(74);

/** A stand-in `./check` that behaves as its body says. */
async function installCheck(h: Harness, body: string): Promise<void> {
	await mkdir(join(h.project, "tools"), { recursive: true });
	await writeFile(join(h.project, "tools/RobotCheck.java"), "class X {}\n");
	await writeFile(join(h.project, "check"), `#!/bin/bash\n${body}\n`);
	await chmod(join(h.project, "check"), 0o755);
}

function writesResult(result: object, code: number): string {
	return `mkdir -p build/check\ncat > build/check/result.json <<'E'\n${JSON.stringify(result)}\nE\nexit ${code}`;
}

const PASS = writesResult(
	{
		version: 1,
		result: "pass",
		file: null,
		line: null,
		summary: "RESULT: PASS\n[ok]   Build: the code compiles.",
	},
	0,
);

async function client(h: Harness, name = "Ada", role: "admin" | null = null) {
	const cookie = cookieFrom(
		await login(h.app, name, role ? { role } : undefined),
	);
	const send = (method: string, action = "") =>
		h.app.fetch(
			new Request(
				`http://localhost:4000/u/${name.toLowerCase()}/api/check${action}`,
				{ method, headers: { cookie } },
			),
		);
	const status = async () =>
		(await (await send("GET")).json()) as TeamCheckStatus;
	return {
		cookie,
		send,
		status,
		async finished(): Promise<TeamCheckResult> {
			for (let n = 0; n < 200; n += 1) {
				const now = await status();
				if (now.state === "ready" && !now.running && now.last) return now.last;
				await Bun.sleep(25);
			}
			throw new Error("check never finished");
		},
		async until(phase: string) {
			for (let n = 0; n < 200; n += 1) {
				const now = await status();
				if (now.state === "ready" && now.running?.phase === phase) {
					return now.running;
				}
				await Bun.sleep(25);
			}
			throw new Error(`never reached ${phase}`);
		},
	};
}

describe("who sees Check", () => {
	test("hidden until the project has the script", async () => {
		await withTeam(async (h) => {
			const c = await client(h, "Ada", "admin");
			expect(await c.status()).toEqual({ state: "hidden" });
			await installCheck(h, PASS);
			expect(await c.status()).toEqual({
				state: "ready",
				running: null,
				last: null,
			});
		});
	});

	test("admins only by default, students with TEAM_CHECK=all, nobody when off", async () => {
		for (const [teamCheck, role, state, post] of [
			[undefined, "student", "hidden", 403],
			["all", "student", "ready", 200],
			["off", "admin", "hidden", 404],
		] as const) {
			await withTeam(
				async (h) => {
					await installCheck(h, PASS);
					const c = await client(h);
					expect(await c.status()).toMatchObject({ state });
					expect((await c.send("POST")).status).toBe(post);
				},
				{ role, ...(teamCheck ? { config: { teamCheck } } : {}) },
			);
		}
	});
});

describe("running a check", () => {
	test("reports a pass until the code changes", async () => {
		await withTeam(async (h) => {
			await installCheck(h, PASS);
			const c = await client(h);
			await c.send("POST");
			expect(await c.finished()).toMatchObject({
				result: "pass",
				summary: "[ok]   Build: the code compiles.",
				current: true,
			});
			// Files the build or CodeRunner rewrites don't count as a change.
			await h.edit("x\n", "src/main/java/frc/robot/BuildConstants.java");
			await h.edit("x\n", "build/out.txt");
			expect(await c.finished()).toMatchObject({ current: true });
			await h.edit("// new\n");
			expect(await c.finished()).toMatchObject({
				result: "pass",
				current: false,
			});
		});
	});

	test("an edit while it runs makes the result out of date", async () => {
		await withTeam(async (h) => {
			await installCheck(h, `sleep 0.5\n${PASS}`);
			const c = await client(h);
			await c.send("POST");
			await Bun.sleep(250);
			await h.edit("// mid-check\n");
			expect(await c.finished()).toMatchObject({ current: false });
		});
	});

	test("reports a problem with its file and line", async () => {
		await withTeam(async (h) => {
			await installCheck(
				h,
				writesResult(
					{
						result: "fail",
						file: "src/main/java/frc/robot/Arm.java",
						line: 7,
						summary: "RESULT: FAIL\n[FAIL] Build",
					},
					1,
				),
			);
			const c = await client(h);
			await c.send("POST");
			expect(await c.finished()).toMatchObject({
				result: "fail",
				file: "src/main/java/frc/robot/Arm.java",
				line: 7,
			});
		});
	});

	test("a leftover result file is never mistaken for this run's", async () => {
		await withTeam(async (h) => {
			await installCheck(h, PASS);
			const c = await client(h);
			await c.send("POST");
			await c.finished();
			await installCheck(h, "exit 0");
			await c.send("POST");
			expect(await c.finished()).toMatchObject({ result: "could-not-check" });
		});
	});

	test("shows the phase, and starting twice runs it once", async () => {
		await withTeam(async (h) => {
			await installCheck(
				h,
				`echo x >> runs.log\necho "Building and testing. Wait."\nsleep 0.4\necho "Starting the robot program in simulation."\nsleep 0.4\n${PASS}`,
			);
			const c = await client(h);
			await Promise.all([c.send("POST"), c.send("POST")]);
			await c.until("building");
			await c.until("simulating");
			await c.finished();
			expect(await Bun.file(join(h.project, "runs.log")).text()).toBe("x\n");
		});
	});
});

describe("stopping a check", () => {
	const SLOW = `trap 'echo cleaned > cleaned; exit 2' TERM\nsleep 300 & echo $! > child.pid\necho "Building and testing."\nwait`;

	async function childGone(h: Harness): Promise<boolean> {
		const pid = (await Bun.file(join(h.project, "child.pid")).text()).trim();
		for (let n = 0; n < 40; n += 1) {
			if (!existsSync(`/proc/${pid}`)) return true;
			const stat = await Bun.file(`/proc/${pid}/stat`)
				.text()
				.catch(() => "");
			if (!stat || stat.includes(") Z ")) return true;
			await Bun.sleep(50);
		}
		return false;
	}

	test("cancel lets it clean up and leaves nothing running", async () => {
		await withTeam(async (h) => {
			await installCheck(h, SLOW);
			const c = await client(h);
			await c.send("POST");
			await c.until("building");
			expect(await (await c.send("POST", "/cancel")).json()).toEqual({
				state: "ready",
				running: null,
				last: null,
			});
			expect(existsSync(join(h.project, "cleaned"))).toBe(true);
			expect(await childGone(h)).toBe(true);
		});
	});

	test("cancel right after starting still stops it", async () => {
		await withTeam(async (h) => {
			await installCheck(h, SLOW);
			const c = await client(h);
			for (const wait of [0, 20, 60, 120]) {
				await c.send("POST");
				await Bun.sleep(wait);
				expect(await (await c.send("POST", "/cancel")).json()).toMatchObject({
					running: null,
				});
				if (existsSync(join(h.project, "child.pid"))) {
					expect(await childGone(h)).toBe(true);
					await rm(join(h.project, "child.pid"));
				}
			}
		});
	});

	test("starting the simulation cancels it, with no false crash", async () => {
		await withTeam(async (h) => {
			await installCheck(h, SLOW);
			const c = await client(h);
			await c.send("POST");
			await c.until("building");
			await h.app.fetch(
				new Request("http://localhost:4000/u/ada/api/run", {
					method: "POST",
					headers: { cookie: c.cookie },
				}),
			);
			for (let n = 0; n < 100; n += 1) {
				const now = await c.status();
				if (now.state === "ready" && !now.running) break;
				await Bun.sleep(25);
			}
			expect(existsSync(join(h.project, "cleaned"))).toBe(true);
			expect(await c.status()).toMatchObject({ running: null, last: null });
			// Let the simulation's own start finish before the server closes.
			await Bun.sleep(300);
		});
	});
});

describe("sharing the server", () => {
	function setup(timeoutMs = 60_000) {
		const ends = new Map<string, () => void>();
		const started: string[] = [];
		const stopped: string[] = [];
		const check = new TeamCheck({
			audience: "all",
			timeoutMs,
			isImporting: () => false,
			stopSimulation: () => false,
			runtimeProvider: {
				getWorkspaceStatus: async () => ({ state: "running" }),
				ensureWorkspaceRunning: async () => ({ state: "running" }),
				exec: async (id: string, command: string[]) => {
					if (command[4]?.includes("kill -TERM")) {
						stopped.push(id);
						ends.get(id)?.();
					}
					return { exitCode: 0, stdout: "abc", stderr: "" };
				},
				execStream: (id: string) => {
					started.push(id);
					const { promise, resolve } = Promise.withResolvers<{
						code: number;
						signal: null;
					}>();
					ends.set(id, () => resolve({ code: 2, signal: null }));
					return { stdout: null, stderr: null, exited: promise, kill() {} };
				},
			} as never,
		});
		const auth = (id: string) =>
			({ workspace: { id }, user: { role: "student" } }) as never;
		const phase = async (id: string) => {
			const status = await check.status(auth(id));
			return status.state === "ready" ? status.running : null;
		};
		return { check, auth, phase, ends, started, stopped };
	}

	test("runs two at once, in order, and a canceled wait frees no extra slot", async () => {
		const s = setup();
		for (const id of ["a", "b", "c", "d", "e"]) await s.check.start(s.auth(id));
		await Bun.sleep(10);
		expect(s.started).toEqual(["a", "b"]);
		expect(await s.phase("c")).toMatchObject({ phase: "waiting", ahead: 0 });
		expect(await s.phase("e")).toMatchObject({ phase: "waiting", ahead: 2 });
		await s.check.cancel("c" as WorkspaceId);
		await Bun.sleep(10);
		expect(s.started).toEqual(["a", "b"]);
		s.ends.get("a")?.();
		await Bun.sleep(10);
		expect(s.started).toEqual(["a", "b", "d"]);
		s.ends.get("b")?.();
		await Bun.sleep(10);
		expect(s.started).toEqual(["a", "b", "d", "e"]);
		s.ends.get("d")?.();
		s.ends.get("e")?.();
		await Bun.sleep(10);
		await s.check.start(s.auth("a"));
		await s.check.start(s.auth("b"));
		await s.check.start(s.auth("c"));
		await Bun.sleep(10);
		expect(s.started).toHaveLength(6);
	});

	test("stops a check that takes too long", async () => {
		const s = setup(30);
		await s.check.start(s.auth("a"));
		await Bun.sleep(80);
		expect(s.stopped).toEqual(["a"]);
		expect(await s.check.status(s.auth("a"))).toMatchObject({
			last: {
				result: "could-not-check",
				summary: expect.stringContaining("took longer than"),
			},
		});
	});
});

describe("reading the output", () => {
	test("older checks without a result file still give the summary", () => {
		const printed = `Building and testing.\n\n${LINE}\nRESULT: FAIL\n[FAIL] Build: no.\n${LINE}\n`;
		expect(readOutput(1, "", printed)).toEqual({
			result: "fail",
			file: null,
			line: null,
			summary: "[FAIL] Build: no.",
		});
	});

	test("an unexpected end is never a pass or the student's fault", () => {
		const claims = JSON.stringify({
			result: "pass",
			file: null,
			line: null,
			summary: "RESULT: PASS",
		});
		for (const code of [null, 2, 130, 137, 143]) {
			expect(readOutput(code, claims, "").result).toBe("could-not-check");
		}
		expect(readOutput(0, "{broken", "")).toEqual(
			couldNotCheck(
				"The check stopped before it finished.",
				"Run it again. If it repeats, show this to a mentor.",
			),
		);
	});
});

test("opening the problem passes the place to the editor as data", async () => {
	await withTeam(async (h) => {
		const file = 'src/$(touch pwned)/"x.java';
		await installCheck(
			h,
			writesResult(
				{ result: "fail", file, line: 3, summary: "RESULT: FAIL" },
				1,
			),
		);
		const c = await client(h);
		await c.send("POST");
		await c.finished();
		expect(await (await c.send("POST", "/open")).json()).toEqual({
			ok: true,
			opened: false,
		});
		expect(existsSync(join(h.project, "pwned"))).toBe(false);
	});
});
