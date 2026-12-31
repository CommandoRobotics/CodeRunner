import {
	type TeamSaveStatus,
	teamSaveRequestSchema,
} from "@frc-coderunner/contracts";
import { apiErrorResponse, jsonResponse } from "../app/responses";
import { recordAuditEvent } from "../audit";
import type { AppStorage, AuthContext } from "../storage";
import type { TeamSave } from "./manager";

/** `GET /u/:slug/api/save` and `POST /u/:slug/api/save`. */
export async function teamSaveResponse(
	teamSave: TeamSave | null,
	storage: AppStorage,
	auth: AuthContext,
	request: Request,
): Promise<Response> {
	try {
		if (request.method === "GET") {
			return jsonResponse(
				teamSave
					? await teamSave.status(auth)
					: ({ state: "hidden" } satisfies TeamSaveStatus),
			);
		}
		if (request.method !== "POST") {
			return jsonResponse({ error: "Method not allowed." }, { status: 405 });
		}
		if (!teamSave) {
			return jsonResponse(
				{ error: "Saving to GitHub isn't set up on this server." },
				{ status: 404 },
			);
		}
		const parsed = teamSaveRequestSchema.safeParse(
			await request.json().catch(() => null),
		);
		if (!parsed.success) {
			return jsonResponse(
				{ error: "The note can be up to 200 characters." },
				{ status: 400 },
			);
		}
		const response = await teamSave.save(auth, parsed.data);
		if (response.result === "saved") {
			recordAuditEvent(storage, {
				actor: { userId: auth.user.id, email: auth.user.email },
				action: "team.save",
				target: { kind: "workspace", id: auth.workspace.id },
				metadata: { branch: response.branch },
			});
		}
		return jsonResponse(response);
	} catch (error) {
		return apiErrorResponse(error, "Unable to save to GitHub.");
	}
}
