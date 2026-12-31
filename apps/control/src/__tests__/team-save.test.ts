import { describe, expect, test } from "bun:test";
import { createVerify } from "node:crypto";
import { existsSync } from "node:fs";
import { chmod, mkdir, readFile, truncate, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { appJwt } from "../team-save/github-app";
import {
	assertPushable,
	freeWorkBranch,
	parseOrigin,
	slugifyTopic,
} from "../team-save/names";
import {
	MAIN_FILE,
	privateKey,
	publicKey,
	REPO,
	sh,
	withTeam,
} from "./team-harness";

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
