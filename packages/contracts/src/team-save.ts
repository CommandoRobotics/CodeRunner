import { z } from "zod";

/** Team Save: commits a student's project and pushes it to GitHub (decision 100). */
export const teamSaveStatusSchema = z.discriminatedUnion("state", [
	/** Feature off, or not enabled for this user. The UI renders nothing. */
	z.object({ state: z.literal("hidden") }),
	/** This project can't be saved to GitHub; `reason` is shown to the student. */
	z.object({ state: z.literal("unavailable"), reason: z.string() }),
	z.object({
		state: z.literal("ready"),
		repo: z.string(),
		branch: z.string().nullable(),
		/** True when the next save starts a new branch, so the UI asks for a topic. */
		needsBranch: z.boolean(),
		/** Changes, or local commits, that are not on GitHub. */
		unsaved: z.boolean(),
		/** Last save of this branch from this workspace. */
		lastSavedAt: z.string().nullable(),
	}),
]);
export type TeamSaveStatus = z.infer<typeof teamSaveStatusSchema>;

export const teamSaveRequestSchema = z.object({
	note: z.string().trim().max(200).optional(),
	topic: z.string().trim().max(80).optional(),
});
export type TeamSaveRequest = z.infer<typeof teamSaveRequestSchema>;

export const teamSaveResponseSchema = z.object({
	ok: z.literal(true),
	result: z.enum(["saved", "nothing-new"]),
	message: z.string(),
	branch: z.string().nullable(),
	savedAt: z.string().nullable(),
	/** GitHub page for the branch. */
	url: z.string().nullable(),
});
export type TeamSaveResponse = z.infer<typeof teamSaveResponseSchema>;
