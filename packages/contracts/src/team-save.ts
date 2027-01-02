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
		/** Latest autosave on GitHub that covers work not saved yet. */
		lastAutosavedAt: z.string().nullable(),
		/** Why some or all work isn't being autosaved, to show the student. */
		warning: z.string().nullable(),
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

/** `POST /api/save/backup`: autosave now, before a project is replaced. */
export const teamBackupResponseSchema = z.object({
	ok: z.literal(true),
	/** `unavailable`: this project can't go to GitHub, so replacing it loses it. */
	result: z.enum(["safe", "unavailable"]),
	reason: z.string().nullable(),
});
export type TeamBackupResponse = z.infer<typeof teamBackupResponseSchema>;

const commitIdSchema = z.string().regex(/^[0-9a-f]{40}$/u);

/** Work a student can pick up again. */
export const teamProjectSchema = z.object({
	repo: z.string(),
	/** Branch the work belongs to: one of the student's, or e.g. `main`. */
	branch: z.string(),
	/** Last Save, or null when the work was only ever autosaved. */
	savedAt: z.string().nullable(),
	/** Present only when it holds work the last Save doesn't. */
	autosave: z
		.object({ id: commitIdSchema, at: z.string(), files: z.number().int() })
		.nullable(),
	/** A guide begun in this project and not finished. */
	guide: z
		.object({
			title: z.string(),
			name: z.string(),
			index: z.number().int(),
			total: z.number().int(),
		})
		.nullish(),
});
export type TeamProject = z.infer<typeof teamProjectSchema>;
export const teamProjectsResponseSchema = z.object({
	ok: z.literal(true),
	projects: z.array(teamProjectSchema),
	/** Repositories that couldn't be read, so a missing entry isn't a mystery. */
	unreachable: z.array(z.string()),
});
export type TeamProjectsResponse = z.infer<typeof teamProjectsResponseSchema>;

/** `GET /api/save/team-code`: this season's robot code (decision 104). */
export const teamCodeSchema = z.discriminatedUnion("state", [
	/** Not set up, or not for this user. Any public repository can be imported. */
	z.object({ state: z.literal("off") }),
	z.object({
		state: z.literal("ready"),
		repo: z.string(),
		/** Whether to offer other teams' repositories too. */
		canImport: z.boolean(),
	}),
]);
export type TeamCode = z.infer<typeof teamCodeSchema>;

export const teamBranchSchema = z.object({
	name: z.string(),
	author: z.string(),
	at: z.string(),
	/** One of the signed-in student's own branches. */
	mine: z.boolean(),
});
export type TeamBranch = z.infer<typeof teamBranchSchema>;

/** `GET /api/save/branches`: the starting branch first, then newest first. */
export const teamBranchesResponseSchema = z.object({
	ok: z.literal(true),
	/** Branch everyone starts from, or null if the repository has none. */
	base: z.string().nullable(),
	branches: z.array(teamBranchSchema),
});
export type TeamBranchesResponse = z.infer<typeof teamBranchesResponseSchema>;

/** `POST /api/save/open`, after importing the repository. */
export const teamOpenRequestSchema = z.object({
	repo: z.string().max(200),
	branch: z.string().max(250),
	autosave: commitIdSchema.nullable(),
});
export type TeamOpenRequest = z.infer<typeof teamOpenRequestSchema>;

export const teamHistoryItemSchema = z.object({
	id: commitIdSchema,
	kind: z.enum(["save", "autosave"]),
	at: z.string(),
	note: z.string(),
	/** Up to five changed files, by name. */
	files: z.array(z.string()),
	fileCount: z.number().int(),
});
export type TeamHistoryItem = z.infer<typeof teamHistoryItemSchema>;
export const teamHistoryResponseSchema = z.object({
	ok: z.literal(true),
	items: z.array(teamHistoryItemSchema),
});
export type TeamHistoryResponse = z.infer<typeof teamHistoryResponseSchema>;

export const teamRestoreRequestSchema = z.object({ id: commitIdSchema });
export const teamMessageResponseSchema = z.object({
	ok: z.literal(true),
	message: z.string(),
});
export type TeamMessageResponse = z.infer<typeof teamMessageResponseSchema>;
