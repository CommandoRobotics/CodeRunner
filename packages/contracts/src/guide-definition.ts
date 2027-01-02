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
		/** What the number is, for the messages about the four above. */
		what: z.enum(["angle", "height", "number"]).default("angle"),
	}),
	/** A CAN ID that no other device of the same kind in the project uses. */
	z.strictObject({
		kind: z.literal("canId"),
		file: z.string(),
		name: z.string(),
	}),
	/** A digital input port that no other sensor in the project uses. */
	z.strictObject({
		kind: z.literal("digitalPort"),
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
	/** The simulation is running, and was started after the last code change. */
	z.strictObject({ kind: z.literal("running") }),
	/** The robot is enabled in Teleop. */
	z.strictObject({ kind: z.literal("enabled") }),
	/** The keyboard or gamepad is standing in for the controller this guide uses. */
	z.strictObject({ kind: z.literal("controls") }),
]);
export type GuideCheck = z.infer<typeof checkSchema>;

const stepSchema = z.strictObject({
	id: z.string(),
	/** Starts a new section; later steps stay in it. */
	section: z.string().optional(),
	title: z.string(),
	type: guideStepTypeSchema,
	text: z.array(z.string()).min(1),
	/** The one thing to do, shown last and in bold. */
	action: z.string(),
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
	/** Only for these choices on the setup form, such as `{"motors": "two"}`. */
	when: z.record(z.string(), z.string()).optional(),
	/** Already fine untouched, so the tests don't expect it to fail. */
	optional: z.boolean().optional(),
	checks: z.array(checkSchema).default([]),
	/** How the tests solve the step. Never sent to the browser. */
	answer: z.record(z.string(), z.string()).optional(),
});

const wordsSchema = z.record(z.string(), z.string());
export type StepDefinition = z.infer<typeof stepSchema>;

export const guideFileSchema = z.strictObject({
	id: z.string().regex(/^[a-z0-9-]{1,30}$/u),
	title: z.string(),
	description: z.string(),
	/** A name like one a student might pick, or the name itself. */
	example: z.string(),
	/** False for a part a robot has only one of. It's always called `example`. */
	asksName: z.boolean().default(true),
	/** Libraries the project must have, besides the ones every guide needs. */
	libraries: z
		.array(z.strictObject({ file: z.string(), name: z.string() }))
		.default([]),
	/** What to have ready, listed on the setup form. */
	needs: z.array(z.string()).default([]),
	/** Questions on the setup form. Every choice may fill in words. */
	options: z
		.array(
			z.strictObject({
				id: z.string().regex(/^[a-z][a-z0-9]*$/u),
				label: z.string(),
				help: z.string().optional(),
				/** Only asked after these answers to earlier questions. */
				when: z.record(z.string(), z.string()).optional(),
				choices: z
					.array(
						z.strictObject({
							id: z.string().regex(/^[a-z0-9-]+$/u),
							label: z.string(),
							/** Shown once this is picked. */
							note: z.string().optional(),
							words: wordsSchema.default({}),
						}),
					)
					.min(2),
			}),
		)
		.default([]),
	/** Places in RobotContainer this may use, best first, with their words. */
	slots: z.array(z.strictObject({ id: z.string(), words: wordsSchema })).min(1),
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
