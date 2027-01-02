import type { TeamBranchesResponse } from "@frc-coderunner/contracts";
import type { TeamRepo } from "../config";
import type { TeamContext } from "./context";
import { isOwnWorkBranch, isSafeBranch } from "./names";

/** Branches of the season's repository that a student can open. */
export async function listBranches(
	ctx: TeamContext,
	userId: string,
	team: TeamRepo,
): Promise<Omit<TeamBranchesResponse, "ok">> {
	const { login } = await ctx.author(userId, team);
	const mirror = ctx.mirror(team);
	return mirror.exclusive(async () => {
		await mirror.refresh();
		const tips = await mirror.branchTips();
		const base =
			[team.branch, "main", "master"]
				.map((name) => tips.find(({ branch }) => branch === name))
				.find((tip) => tip !== undefined) ?? null;
		const shown = base ? [base] : [];
		for (const tip of tips) {
			if (tip === base || !isSafeBranch(tip.branch)) continue;
			if (tip.branch.startsWith("autosave/")) continue;
			// Work that has been merged is in the starting branch already. Other
			// branches stay, such as an event branch nobody has changed yet.
			if (
				base &&
				tip.branch.startsWith("work/") &&
				(await mirror.isAncestor(tip.commit, base.commit))
			) {
				continue;
			}
			shown.push(tip);
		}
		return {
			base: base?.branch ?? null,
			branches: shown.map(({ branch, author, at }) => ({
				name: branch,
				author,
				at,
				mine: isOwnWorkBranch(branch, login),
			})),
		};
	});
}
