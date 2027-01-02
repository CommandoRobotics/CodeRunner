import type { TeamCheckStatus } from "@frc-coderunner/contracts";
import { apiErrorResponse, jsonResponse } from "../app/responses";
import { getLogger } from "../logging";
import type { AppStorage, AuthContext } from "../storage";
import { TeamCheck, type TeamCheckDeps, TeamCheckError } from "./service";

export type { TeamCheck };

/** Long enough for a first build that downloads every library. */
const TIMEOUT_MS = 10 * 60_000;

/** Null when Check is off, which hides it everywhere. */
export function createTeamCheck(
	storage: AppStorage,
	deps: Omit<TeamCheckDeps, "audience" | "timeoutMs">,
): TeamCheck | null {
	const { teamCheck: audience } = storage.config;
	if (audience === "off") return null;
	getLogger("team-check").info("team check enabled", { audience });
	return new TeamCheck({ timeoutMs: TIMEOUT_MS, ...deps, audience });
}

/**
 * Everything under `/u/:slug/api/check`: `GET ""` status, `POST ""` start,
 * `POST /cancel`, and `POST /open` to show the problem in the editor.
 */
export async function teamCheckResponse(
	teamCheck: TeamCheck | null,
	auth: AuthContext,
	request: Request,
	action: string,
): Promise<Response> {
	try {
		const route = `${request.method} ${action}`;
		if (!teamCheck) {
			if (route === "GET ") {
				return jsonResponse({ state: "hidden" } satisfies TeamCheckStatus);
			}
			throw new TeamCheckError("Check isn't set up on this server.", 404);
		}
		switch (route) {
			case "GET ":
				return jsonResponse(await teamCheck.status(auth));
			case "POST ":
				await teamCheck.start(auth);
				return jsonResponse(await teamCheck.status(auth));
			case "POST /cancel":
				await teamCheck.cancel(auth.workspace.id);
				return jsonResponse(await teamCheck.status(auth));
			case "POST /open":
				return jsonResponse({ ok: true, opened: await teamCheck.open(auth) });
			default:
				throw new TeamCheckError("Not found.", 404);
		}
	} catch (error) {
		return apiErrorResponse(error, "Unable to reach your workspace.");
	}
}
