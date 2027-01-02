import {
	type TeamBackupResponse,
	type TeamBranchesResponse,
	type TeamCode,
	type TeamHistoryResponse,
	type TeamMessageResponse,
	type TeamProjectsResponse,
	type TeamSaveStatus,
	teamOpenRequestSchema,
	teamRestoreRequestSchema,
	teamSaveRequestSchema,
} from "@frc-coderunner/contracts";
import { apiErrorResponse, jsonResponse } from "../app/responses";
import { recordAuditEvent } from "../audit";
import type { AppStorage, AuthContext } from "../storage";
import { TeamSaveError } from "./errors";
import type { TeamSave } from "./manager";

/**
 * Everything under `/u/:slug/api/save`. `action` is the rest of the path:
 *
 * - `GET ""` status, `POST ""` Save
 * - `POST /backup` autosave now
 * - `GET /projects`, `POST /open` continue earlier work
 * - `GET /team-code`, `GET /branches` this season's robot code
 * - `GET /history`, `POST /restore` go back to an earlier version
 */
export async function teamSaveResponse(
	teamSave: TeamSave | null,
	storage: AppStorage,
	auth: AuthContext,
	request: Request,
	action: string,
): Promise<Response> {
	try {
		const route = `${request.method} ${action}`;
		if (!teamSave) {
			if (route === "GET ") {
				return jsonResponse({ state: "hidden" } satisfies TeamSaveStatus);
			}
			if (route === "GET /team-code") {
				return jsonResponse({ state: "off" } satisfies TeamCode);
			}
			throw new TeamSaveError(
				"Saving to GitHub isn't set up on this server.",
				404,
			);
		}
		const audit = (name: string, metadata: Record<string, unknown>) =>
			recordAuditEvent(storage, {
				actor: { userId: auth.user.id, email: auth.user.email },
				action: name,
				target: { kind: "workspace", id: auth.workspace.id },
				metadata,
			});
		switch (route) {
			case "GET ":
				return jsonResponse(await teamSave.status(auth));
			case "POST ": {
				const body = await parse(
					request,
					teamSaveRequestSchema,
					"The note can be up to 200 characters.",
				);
				const response = await teamSave.save(auth, body);
				if (response.result === "saved") {
					audit("team.save", { branch: response.branch });
				}
				return jsonResponse(response);
			}
			case "POST /backup":
				return jsonResponse({
					ok: true,
					...(await teamSave.backup(auth)),
				} satisfies TeamBackupResponse);
			case "GET /team-code":
				return jsonResponse(teamSave.teamCode(auth));
			case "GET /branches":
				return jsonResponse({
					ok: true,
					...(await teamSave.branches(auth)),
				} satisfies TeamBranchesResponse);
			case "GET /projects":
				return jsonResponse({
					ok: true,
					...(await teamSave.projects(auth)),
				} satisfies TeamProjectsResponse);
			case "POST /open": {
				const body = await parse(request, teamOpenRequestSchema);
				const message = await teamSave.open(auth, body);
				audit("team.open", { repo: body.repo, branch: body.branch });
				return jsonResponse({
					ok: true,
					message,
				} satisfies TeamMessageResponse);
			}
			case "GET /history":
				return jsonResponse({
					ok: true,
					items: await teamSave.history(auth),
				} satisfies TeamHistoryResponse);
			case "POST /restore": {
				const { id } = await parse(request, teamRestoreRequestSchema);
				const message = await teamSave.restore(auth, id);
				audit("team.restore", { commit: id });
				return jsonResponse({
					ok: true,
					message,
				} satisfies TeamMessageResponse);
			}
			default:
				throw new TeamSaveError("Not found.", 404);
		}
	} catch (error) {
		return apiErrorResponse(error, "Unable to reach GitHub.");
	}
}

async function parse<T>(
	request: Request,
	schema: {
		safeParse(input: unknown): { success: true; data: T } | { success: false };
	},
	message = "Invalid request.",
): Promise<T> {
	const parsed = schema.safeParse(await request.json().catch(() => null));
	if (!parsed.success) throw new TeamSaveError(message, 400);
	return parsed.data;
}
