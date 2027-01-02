import { useEffect, useState } from "react";
import { errorText, teamFetch } from "@/components/TeamSave/api";
import type { TeamBranch, TeamCode } from "@/lib/contracts";
import { teamBranchesResponseSchema, teamCodeSchema } from "@/lib/contracts";

export type TeamBranches = {
	/** Null until the server has answered. */
	code: TeamCode | null;
	base: string | null;
	branches: TeamBranch[];
	loading: boolean;
	error: string | null;
};

const NONE: TeamBranches = {
	code: null,
	base: null,
	branches: [],
	loading: false,
	error: null,
};

export function fetchTeamCode(workspaceSlug: string): Promise<TeamCode> {
	return teamFetch(workspaceSlug, "/team-code", teamCodeSchema);
}

/** This season's robot code and its branches, looked up once per opening. */
export function useTeamBranches(workspaceSlug: string | null): TeamBranches {
	const [state, setState] = useState(NONE);

	useEffect(() => {
		if (!workspaceSlug) return;
		let cancelled = false;
		const update = (next: Partial<TeamBranches>) => {
			if (!cancelled) setState((previous) => ({ ...previous, ...next }));
		};
		setState(NONE);
		void (async () => {
			const code = await fetchTeamCode(workspaceSlug).catch(
				(): TeamCode => ({ state: "off" }),
			);
			update({ code, loading: code.state === "ready" });
			if (code.state !== "ready") return;
			try {
				const { base, branches } = await teamFetch(
					workspaceSlug,
					"/branches",
					teamBranchesResponseSchema,
				);
				update({ base, branches });
			} catch (cause) {
				update({ error: errorText(cause) });
			} finally {
				update({ loading: false });
			}
		})();
		return () => {
			cancelled = true;
		};
	}, [workspaceSlug]);

	return state;
}
