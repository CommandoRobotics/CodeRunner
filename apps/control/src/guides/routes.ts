import {
	type GuideResponse,
	guideGoRequestSchema,
	guideKeyRequestSchema,
	guideStartRequestSchema,
} from "@frc-coderunner/contracts";
import { apiErrorResponse, jsonResponse } from "../app/responses";
import type { AuthContext } from "../storage";
import { GuideError } from "./errors";
import type { Guides } from "./service";

/**
 * Everything under `/u/:slug/api/guides`: `GET ""`, `POST /start`, `POST /go`,
 * `POST /close`, and `POST /finish`.
 */
export async function guidesResponse(
	guides: Guides,
	auth: AuthContext,
	request: Request,
	action: string,
): Promise<Response> {
	try {
		switch (`${request.method} ${action}`) {
			case "GET ":
				return jsonResponse(await guides.status(auth));
			case "POST /start": {
				const { guide, name, options } = await parse(
					request,
					guideStartRequestSchema,
					"Give it a name of up to 40 letters.",
				);
				return reply(await guides.start(auth, guide, name, options));
			}
			case "POST /go": {
				const body = await parse(request, guideGoRequestSchema);
				return reply(await guides.go(auth, body.key, body.to, body.skip));
			}
			case "POST /close": {
				const { key } = await parse(request, guideKeyRequestSchema);
				return reply(await guides.close(auth, key));
			}
			case "POST /finish": {
				const { key } = await parse(request, guideKeyRequestSchema);
				return reply(await guides.finish(auth, key));
			}
			default:
				throw new GuideError("Not found.", 404);
		}
	} catch (error) {
		return apiErrorResponse(error, "The guide hit a problem.");
	}
}

function reply(result: Omit<GuideResponse, "ok">): Response {
	return jsonResponse({ ok: true, ...result } satisfies GuideResponse);
}

async function parse<T>(
	request: Request,
	schema: {
		safeParse(input: unknown): { success: true; data: T } | { success: false };
	},
	message = "Invalid request.",
): Promise<T> {
	const parsed = schema.safeParse(await request.json().catch(() => null));
	if (!parsed.success) throw new GuideError(message, 400);
	return parsed.data;
}
