import { z } from "zod";

/** Team Check: runs the project's own `./check` and shows the result (decision 103). */
export const teamCheckOutcomeSchema = z.enum([
	"pass",
	"fail",
	"could-not-check",
]);
export type TeamCheckOutcome = z.infer<typeof teamCheckOutcomeSchema>;

/** `build/check/result.json`, written by the robot repo's `tools/RobotCheck.java`. */
export const teamCheckFileSchema = z.object({
	result: teamCheckOutcomeSchema,
	file: z.string().max(500).nullable(),
	line: z.number().int().positive().nullable(),
	summary: z.string(),
});

export const teamCheckResultSchema = z.object({
	result: teamCheckOutcomeSchema,
	finishedAt: z.string(),
	/** First place to look, relative to the project. */
	file: z.string().nullable(),
	line: z.number().int().positive().nullable(),
	/** The check's own plain-English summary. */
	summary: z.string(),
	/** The project's files are still exactly the ones that were checked. */
	current: z.boolean(),
});
export type TeamCheckResult = z.infer<typeof teamCheckResultSchema>;

export const teamCheckRunningSchema = z.object({
	phase: z.enum(["waiting", "starting", "building", "simulating"]),
	/** Checks that go first while `phase` is "waiting". */
	ahead: z.number().int().nonnegative(),
	startedAt: z.string(),
	/** A simulation was running and had to be stopped. */
	stoppedSimulation: z.boolean(),
});
export type TeamCheckRunning = z.infer<typeof teamCheckRunningSchema>;

export const teamCheckStatusSchema = z.discriminatedUnion("state", [
	/** Feature off, not for this user, or the project has no check. No button. */
	z.object({ state: z.literal("hidden") }),
	z.object({
		state: z.literal("ready"),
		running: teamCheckRunningSchema.nullable(),
		last: teamCheckResultSchema.nullable(),
	}),
]);
export type TeamCheckStatus = z.infer<typeof teamCheckStatusSchema>;

export const teamCheckOpenResponseSchema = z.object({
	ok: z.literal(true),
	/** False when no editor was there to open the file. */
	opened: z.boolean(),
});
export type TeamCheckOpenResponse = z.infer<typeof teamCheckOpenResponseSchema>;
