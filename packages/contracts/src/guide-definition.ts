import { z } from "zod";
import { guideStepTypeSchema } from "./guides";

/** The format of `guides/<id>/guide.json`. Server only. */
const checkSchema = z.discriminatedUnion("kind", [
	/** A constant set to a sensible number. */
	z.strictObject({
		kind: z.literal("number"),
		file: z.string(),
		name: z.string(),
		min: z.number(),
		max: z.number(),
		above: z.string().optional(),
		atLeast: z.string().optional(),
		atMost: z.string().optional(),
		differs: z.string().optional(),
	}),
	/** A SPARK CAN ID that no other SPARK in the project uses. */
	z.strictObject({
		kind: z.literal("canId"),
		file: z.string(),
		name: z.string(),
	}),
	/** One of these pieces of code is present, whatever the spacing. */
	z.strictObject({
		kind: z.literal("has"),
		file: z.string(),
		any: z.array(z.string()).min(1),
		message: z.string(),
	}),
	z.strictObject({
		kind: z.literal("matches"),
		file: z.string(),
		pattern: z.string(),
		message: z.string(),
	}),
	/** A placeholder comment the student deletes, for values where 0 may be right. */
	z.strictObject({
		kind: z.literal("gone"),
		file: z.string(),
		pattern: z.string(),
		message: z.string(),
	}),
	/** The simulation is running. */
	z.strictObject({ kind: z.literal("running") }),
]);
export type GuideCheck = z.infer<typeof checkSchema>;

const stepSchema = z.strictObject({
	id: z.string(),
	/** Starts a new section; later steps stay in it. */
	section: z.string().optional(),
	title: z.string(),
	type: guideStepTypeSchema,
	text: z.array(z.string()).min(1),
	show: z.string().optional(),
	hint: z.string().optional(),
	warning: z.string().optional(),
	done: z.string().optional(),
	/** A key of `files`, or `robot` for RobotContainer. */
	file: z.string().optional(),
	/** Where to jump: a `// GUIDE: name` comment, and optionally text below it. */
	marker: z.string().optional(),
	line: z.string().optional(),
	/** Or a pattern, for files the guide didn't write. */
	find: z.string().optional(),
	when: z.literal("noController").optional(),
	checks: z.array(checkSchema).default([]),
	/** How the tests solve the step. Never sent to the browser. */
	answer: z.record(z.string(), z.string()).optional(),
});
export type StepDefinition = z.infer<typeof stepSchema>;

export const guideFileSchema = z.strictObject({
	id: z.string().regex(/^[a-z0-9-]{1,30}$/u),
	title: z.string(),
	description: z.string(),
	example: z.string(),
	/** key -> [template in files/, name in the subsystem's package]. */
	files: z.record(z.string(), z.tuple([z.string(), z.string()])),
	steps: z.array(stepSchema).min(1),
});
export type GuideFile = z.infer<typeof guideFileSchema>;

/** Kept in the project, so a guide follows the student's branch. */
export const guideStateSchema = z.object({
	guide: z.string(),
	name: z.string(),
	step: z.string(),
	open: z.boolean(),
	vars: z.record(z.string(), z.string()),
});
export type GuideState = z.infer<typeof guideStateSchema>;
