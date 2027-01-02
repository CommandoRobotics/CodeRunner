import { describe, expect, test } from "bun:test";
import type { TeamBranchesResponse, TeamCode } from "@frc-coderunner/contracts";
import { loadControlConfig } from "../config";
import { type Harness, REPO, sh, withTeam } from "./team-harness";

const list = (h: Harness) => h.call<TeamBranchesResponse>("/branches");
const branch = (h: Harness, name: string, from = "main") =>
	sh(h.remote, "git", "branch", name, from);

describe("branches of the season's code", () => {
	test("lists the starting branch first, then the newest, without autosaves", async () => {
		await withTeam(
			async (h) => {
				await branch(h, "elevator");
				await h.pushFromLaptop("elevator", "a.txt", "a");
				await branch(h, "event/2027-enid");
				await h.edit("// 1\n");
				await h.saved({ topic: "arm" });
				await h.edit("// 2\n");
				await h.call("/backup", {});
				const { base, branches } = await list(h);
				expect(base).toBe("main");
				expect(branches[0]).toMatchObject({ name: "main", author: "Mentor" });
				expect(branches.map(({ name }) => name).sort()).toEqual([
					"elevator",
					"event/2027-enid",
					"main",
					"work/AdaL/arm",
				]);
				expect(branches.filter(({ mine }) => mine)).toMatchObject([
					{ name: "work/AdaL/arm", author: "AdaL" },
				]);
			},
			{ config: { teamRepo: REPO } },
		);
	}, 60_000);

	test("leaves out merged work, and starts from the branch in the setting", async () => {
		await withTeam(
			async (h) => {
				await branch(h, "work/bob/done");
				await branch(h, "season");
				const { base, branches } = await list(h);
				expect(base).toBe("season");
				expect(branches.map(({ name }) => name)).toEqual(["season", "main"]);
			},
			{ config: { teamRepo: `https://github.com/${REPO}/tree/season` } },
		);
	}, 60_000);

	test("is off without the setting, and only mentors are offered imports", async () => {
		await withTeam(async (h) => {
			expect(await code(h)).toEqual({ state: "off" });
			expect(await h.refused("/branches")).toContain("no team code");
		});
		for (const role of ["admin", "student"] as const) {
			await withTeam(
				async (h) =>
					expect(await code(h)).toEqual({
						state: "ready",
						repo: REPO,
						canImport: role === "admin",
					}),
				{ role, config: { teamRepo: REPO, teamSave: "all" } },
			);
		}
	}, 60_000);
});

const code = (h: Harness) => h.get("/team-code") as Promise<TeamCode>;

test("reads the setting", () => {
	const read = (teamRepo: string) => loadControlConfig({ teamRepo }).teamRepo;
	expect(read("")).toBeNull();
	expect(read("a/b")).toEqual({ owner: "a", repo: "b", branch: null });
	expect(read("https://github.com/a/b.git")).toMatchObject({ repo: "b" });
	expect(read("https://github.com/a/b/tree/x/y")).toMatchObject({
		repo: "b",
		branch: "x/y",
	});
	expect(() => read("not a repo")).toThrow("TEAM_REPO");
});
