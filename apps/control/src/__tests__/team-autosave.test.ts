import { describe, expect, test } from "bun:test";
import { existsSync } from "node:fs";
import { chmod, readFile, rm, truncate, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import {
	assertAutosaveBranch,
	autosaveBase,
	isSafeBranch,
} from "../team-save/names";
import { type Harness, MAIN_FILE, REPO, sh, withTeam } from "./team-harness";

const backup = (h: Harness) => h.call("/backup", {});
const local = (h: Harness, file = MAIN_FILE) =>
	readFile(join(h.project, file), "utf8");

describe("autosave", () => {
	test("copies unsaved work to its own branch and leaves the student's Git alone", async () => {
		await withTeam(async (h) => {
			await h.edit("// half typed\n");
			await h.edit("new\n", "Arm.java");
			await h.edit("staged\n", "staged.txt");
			await sh(h.project, "git", "add", "staged.txt");
			const before = await sh(
				h.project,
				"git",
				"status",
				"--porcelain=v2",
				"-b",
			);
			await backup(h);
			expect(await sh(h.project, "git", "status", "--porcelain=v2", "-b")).toBe(
				before,
			);
			expect(await h.branches()).toEqual(["autosave/AdaL/_main", "main"]);
			expect(await h.show("autosave/AdaL/_main", MAIN_FILE)).toContain("half");
			expect(await h.show("autosave/AdaL/_main", "Arm.java")).toBe("new");
			expect(await h.status()).toMatchObject({
				unsaved: true,
				lastAutosavedAt: expect.any(String),
				warning: null,
			});
		});
	});

	test("does nothing without changes, and stacks snapshots when there are", async () => {
		await withTeam(async (h) => {
			const count = () =>
				sh(h.remote, "git", "rev-list", "--count", "main..autosave/AdaL/_main");
			await backup(h);
			expect(await h.branches()).toEqual(["main"]);
			await h.edit("// 1\n");
			await backup(h);
			await backup(h);
			expect(await count()).toBe("1");
			await h.edit("// 2\n");
			await backup(h);
			expect(await count()).toBe("2");
		});
	});

	test("a Save replaces the autosave", async () => {
		await withTeam(async (h) => {
			await h.edit("// 1\n");
			await backup(h);
			await h.saved({ topic: "arm" });
			expect(await h.branches()).toEqual(["main", "work/AdaL/arm"]);
			expect(await h.status()).toMatchObject({
				unsaved: false,
				lastAutosavedAt: null,
			});
			await h.edit("// 2\n");
			await backup(h);
			expect(await h.branches()).toContain("autosave/AdaL/arm");
		});
	});

	test("never replaces an autosave it doesn't know about", async () => {
		await withTeam(async (h) => {
			await h.edit("// precious\n");
			await backup(h);
			await h.loseServer();
			await h.edit("// something else\n");
			await backup(h);
			expect(await h.show("autosave/AdaL/_main", MAIN_FILE)).toContain(
				"precious",
			);
			expect(await h.show("autosave/AdaL/_main-2", MAIN_FILE)).toContain(
				"something else",
			);
			// The Save covers only the second one.
			await h.saved({ topic: "arm" });
			expect(await h.branches()).toEqual([
				"autosave/AdaL/_main",
				"main",
				"work/AdaL/arm",
			]);
		});
	});

	test("backs up commits made in the editor", async () => {
		await withTeam(async (h) => {
			await h.edit("// by hand\n");
			await sh(h.project, "git", "commit", "-qam", "By hand");
			await backup(h);
			await h.loseServer();
			const [project] = await h.projects();
			expect(project).toMatchObject({ branch: "main", autosave: { files: 1 } });
			await h.call("/open", {
				repo: REPO,
				branch: "main",
				autosave: project!.autosave!.id,
			});
			expect(await sh(h.project, "git", "log", "-1", "--format=%s")).toBe(
				"By hand",
			);
			const { branch } = await h.saved({ topic: "hand" });
			expect(
				await sh(h.remote, "git", "log", "--format=%s", `main..${branch}`),
			).toBe("By hand");
		});
	});

	test("leaves out a file that is too big, and says so", async () => {
		await withTeam(async (h) => {
			await h.edit("// 1\n");
			await h.edit("x", "big [1].bin");
			await truncate(join(h.project, "big [1].bin"), 51 * 1024 * 1024);
			expect(await h.refused("/backup", {})).toContain("big [1].bin");
			expect(await h.show("autosave/AdaL/_main", MAIN_FILE)).toContain("// 1");
			expect(await h.status()).toMatchObject({
				warning: expect.stringContaining("big [1].bin"),
			});
		});
	});

	test("GitHub down: warns, keeps the snapshot, and catches up", async () => {
		await withTeam(async (h) => {
			await h.edit("// 1\n");
			await backup(h);
			await sh(dirname(h.remote), "mv", h.remote, `${h.remote}.off`);
			await h.edit("// 2\n");
			expect(await h.refused("/backup", {})).toContain("GitHub");
			expect(await h.status()).toMatchObject({
				warning: expect.stringContaining("GitHub"),
			});
			await sh(dirname(h.remote), "mv", `${h.remote}.off`, h.remote);
			await backup(h);
			expect(await h.show("autosave/AdaL/_main", MAIN_FILE)).toContain("// 2");
			expect(await h.status()).toMatchObject({ warning: null });
		});
	});

	test("runs by itself for running workspaces", async () => {
		await withTeam(
			async (h) => {
				const { id } =
					h.app.storage.listAllWorkspacesWithLeases()[0]!.workspace;
				h.app.storage.upsertCodeContainerLease({
					workspaceId: id,
					containerName: "test",
					simPort: null,
					vscodePort: null,
					halsimPort: null,
					state: "running",
				});
				await h.edit("// 1\n");
				for (let n = 0; n < 20 && (await h.branches()).length < 2; n += 1) {
					await Bun.sleep(200);
				}
				expect(await h.branches()).toContain("autosave/AdaL/_main");
			},
			{ config: { teamAutosaveSeconds: 1 } },
		);
	});

	test("skips students when only admins have Save", async () => {
		await withTeam(
			async (h) => {
				await h.edit("// 1\n");
				expect(await h.refused("/backup", {})).toContain("isn't turned on");
				for (const action of ["/projects", "/history"]) {
					expect(await h.refused(action)).toContain("isn't turned on");
				}
			},
			{ role: "student" },
		);
	});

	test("lessons are reported as not backed up rather than failing", async () => {
		await withTeam(async (h) => {
			await rm(join(h.project, ".git"), { recursive: true });
			expect(await h.call("/backup", {})).toMatchObject({
				result: "unavailable",
			});
		});
	});
});

describe("continuing earlier work", () => {
	test("after losing the server, unsaved work comes back as unsaved changes", async () => {
		await withTeam(async (h) => {
			await h.edit("// saved\n");
			const { branch } = await h.saved({ topic: "arm" });
			await h.edit("// not saved\n");
			await h.edit("new\n", "New.java");
			await rm(join(h.project, ".gitignore"));
			await backup(h);
			const wanted = await local(h);

			await h.loseServer();
			expect(await local(h)).not.toContain("saved");
			const projects = await h.projects();
			expect(projects).toEqual([
				{
					repo: REPO,
					branch: branch!,
					savedAt: expect.any(String),
					autosave: {
						id: expect.any(String),
						at: expect.any(String),
						files: 3,
					},
					guide: null,
				},
			]);
			await h.call("/open", {
				repo: REPO,
				branch,
				autosave: projects[0]!.autosave!.id,
			});
			expect(await local(h)).toBe(wanted);
			expect(await local(h, "New.java")).toBe("new\n");
			expect(existsSync(join(h.project, ".gitignore"))).toBe(false);
			expect(await h.status()).toMatchObject({
				branch,
				needsBranch: false,
				unsaved: true,
			});
			// It carries on as the same autosave, and a Save finishes it.
			await h.edit("// more\n");
			await backup(h);
			expect(await h.branches()).toContain("autosave/AdaL/arm");
			expect(await h.branches()).not.toContain("autosave/AdaL/arm-2");
			expect(await h.saved()).toMatchObject({ branch });
			expect(await h.branches()).toEqual(["main", branch!]);
			expect(await h.show(branch!, MAIN_FILE)).toContain("// more");
		});
	});

	test("choosing the last Save keeps the autosave", async () => {
		await withTeam(async (h) => {
			await h.edit("// saved\n");
			const { branch } = await h.saved({ topic: "arm" });
			await h.edit("// experiment\n");
			await backup(h);
			await h.reimport();
			await h.call("/open", { repo: REPO, branch, autosave: null });
			expect(await local(h)).toContain("// saved");
			expect(await local(h)).not.toContain("experiment");
			expect(await h.status()).toMatchObject({ branch, unsaved: false });
			const autosave = (await h.history()).find((i) => i.kind === "autosave");
			await h.call("/restore", { id: autosave!.id });
			expect(await local(h)).toContain("experiment");
		});
	});

	test("restoring work from main doesn't undo what teammates added since", async () => {
		await withTeam(async (h) => {
			await h.edit("// mine\n");
			await backup(h);
			await h.pushFromLaptop("main", "teammate.txt", "theirs\n");
			await h.loseServer();
			const [project] = await h.projects();
			expect(project!.autosave!.files).toBe(1);
			await h.call("/open", {
				repo: REPO,
				branch: "main",
				autosave: project!.autosave!.id,
			});
			const { branch } = await h.saved({ topic: "arm" });
			expect(
				await sh(h.remote, "git", "diff", "--name-only", `main...${branch}`),
			).toBe(MAIN_FILE);
			await sh(h.remote, "git", "merge-tree", "--write-tree", "main", branch!);
		});
	});

	test("lists only unfinished work of this student", async () => {
		await withTeam(async (h) => {
			await sh(h.remote, "git", "branch", "work/Grace/arm", "main");
			await h.edit("// done\n");
			const { branch } = await h.saved({ topic: "done" });
			expect((await h.projects()).map((p) => p.branch)).toEqual([branch!]);
			await sh(h.remote, "git", "branch", "-f", "main", branch!);
			expect(await h.projects()).toEqual([]);
			// Undone changes aren't work to continue either.
			await h.edit("// oops\n");
			await backup(h);
			expect(await h.projects()).toHaveLength(1);
			await sh(h.project, "git", "checkout", "-q", "--", ".");
			await backup(h);
			expect(await h.projects()).toEqual([]);
		});
	});

	test("won't overwrite unsaved changes or open what isn't listed", async () => {
		await withTeam(async (h) => {
			await sh(h.remote, "git", "branch", "work/Grace/arm", "main");
			const open = (branch: string, autosave: string | null = null) =>
				h.refused("/open", { repo: REPO, branch, autosave });
			expect(await open("work/Grace/arm")).toContain("has changed");
			expect(await open("main", "0".repeat(40))).toContain("has changed");
			expect(await open("main", "--upload-pack=x")).toContain("Invalid");
			await h.edit("// 1\n");
			expect(await open("main")).toContain("unsaved changes");
		});
	});

	test("ignores autosave messages with a forged branch or base", async () => {
		await withTeam(async (h) => {
			const main = await sh(h.remote, "git", "rev-parse", "main");
			for (const [n, branch, base] of [
				["a", "--force", main],
				["b", "../../x", main],
				["c", "main", "0".repeat(40)],
			]) {
				const commit = await sh(
					h.remote,
					...[
						"git",
						"commit-tree",
						"main^{tree}",
						"-p",
						"main",
						"-m",
						"Autosave",
					],
					...["-m", `CodeRunner-Branch: ${branch}\nCodeRunner-Base: ${base}`],
				);
				await sh(h.remote, "git", "branch", `autosave/AdaL/${n}`, commit);
			}
			expect(await h.projects()).toEqual([]);
			expect(await h.history()).toEqual([]);
		});
	});
});

describe("history", () => {
	test("goes back to any version, and back again", async () => {
		await withTeam(async (h) => {
			await h.edit("// one\n");
			await h.saved({ topic: "arm", note: "First" });
			await h.edit("// two\n");
			await backup(h);
			await h.edit("// three\n");
			await h.edit("extra\n", "Extra.java");

			const items = await h.history();
			expect(items.map((i) => [i.kind, i.note, i.files])).toEqual([
				["autosave", "", ["Robot.java"]],
				["save", "First", ["Robot.java"]],
			]);
			await h.call("/restore", { id: items[1]!.id });
			expect(await local(h)).toContain("one");
			expect(await local(h)).not.toContain("two");
			expect(existsSync(join(h.project, "Extra.java"))).toBe(false);

			// What was there a moment ago was snapshotted first.
			const newest = (await h.history())[0]!;
			expect(newest.files.sort()).toEqual(["Extra.java", "Robot.java"]);
			await h.call("/restore", { id: newest.id });
			expect(await local(h)).toContain("three");
			expect(await local(h, "Extra.java")).toBe("extra\n");
			expect(await h.status()).toMatchObject({ branch: "work/AdaL/arm" });
		});
	});

	test("keeps autosaves after a Save, and works with GitHub down", async () => {
		await withTeam(async (h) => {
			await h.edit("// attempt one\n");
			await backup(h);
			await sh(h.project, "git", "checkout", "-q", "--", ".");
			await h.edit("// attempt two\n");
			await h.saved({ topic: "arm" });
			await sh(dirname(h.remote), "mv", h.remote, `${h.remote}.off`);
			await h.edit("// typing\n");
			const old = (await h.history()).filter((i) => i.kind === "autosave");
			expect(old).toHaveLength(1);
			await h.call("/restore", { id: old[0]!.id });
			expect(await local(h)).toContain("attempt one");
			const [undo] = await h.history();
			await h.call("/restore", { id: undo!.id });
			expect(await local(h)).toContain("typing");
		});
	});

	test("leaves ignored and oversized files alone, and runs no student hooks", async () => {
		await withTeam(async (h) => {
			await h.edit("// 1\n");
			await h.saved({ topic: "arm" });
			await h.edit("jar", "build/out.jar");
			await h.edit("x", "big.bin");
			await truncate(join(h.project, "big.bin"), 51 * 1024 * 1024);
			for (const name of ["post-checkout", "post-index-change"]) {
				const hook = join(h.project, ".git/hooks", name);
				await writeFile(hook, `#!/bin/sh\ntouch ${h.root}/hooked\n`);
				await chmod(hook, 0o755);
			}
			const [save] = await h.history();
			await h.call("/restore", { id: save!.id });
			expect(existsSync(join(h.project, "build/out.jar"))).toBe(true);
			expect(existsSync(join(h.project, "big.bin"))).toBe(true);
			expect(existsSync(join(h.root, "hooked"))).toBe(false);
		});
	});

	test("refuses versions outside the student's history", async () => {
		await withTeam(async (h) => {
			await h.edit("// 1\n");
			await h.saved({ topic: "arm" });
			const main = await sh(h.remote, "git", "rev-parse", "main");
			expect(await h.refused("/restore", { id: main })).toContain("history");
		});
	});
});

test("only own autosave branches can be replaced or deleted", () => {
	expect(autosaveBase("work/AdaL/arm", "AdaL")).toBe("autosave/AdaL/arm");
	expect(autosaveBase("main", "AdaL")).toBe("autosave/AdaL/_main");
	expect(autosaveBase("work/Grace/arm", "AdaL")).toBe(
		"autosave/AdaL/_work-grace-arm",
	);
	assertAutosaveBranch("autosave/AdaL/_main-2", "AdaL");
	for (const branch of [
		"main",
		"work/AdaL/arm",
		"autosave/Grace/arm",
		"autosave/AdaL/a/b",
		"autosave/AdaL/",
	]) {
		expect(() => assertAutosaveBranch(branch, "AdaL")).toThrow("Refusing");
	}
	for (const bad of ["-x", "a..b", "a//b", "a/.b", "a.lock", "a/", "a b", ""]) {
		expect(isSafeBranch(bad)).toBe(false);
	}
	expect(isSafeBranch("fix/pathplanner-2025.2.7")).toBe(true);
});
