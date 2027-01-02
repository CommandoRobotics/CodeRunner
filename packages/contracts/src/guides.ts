import { z } from "zod";

/** Step-by-step guides that add a subsystem to the open project (decision 103). */
export const guideStepTypeSchema = z.enum([
	"read",
	"fill",
	"uncomment",
	"repeat",
	"type",
	"write",
	"tune",
	"do",
]);
export type GuideStepType = z.infer<typeof guideStepTypeSchema>;

export const guideStepSchema = z.object({
	id: z.string(),
	section: z.string(),
	title: z.string(),
	type: guideStepTypeSchema,
	/** Paragraphs. `code` and **bold** are the only formatting. */
	text: z.array(z.string()),
	/** The one thing to do, shown last and in bold. */
	action: z.string(),
	/** Code to copy. For `write` steps the panel hides it behind Show me. */
	show: z.string().nullable(),
	hint: z.string().nullable(),
	warning: z.string().nullable(),
	/** Button text for a step only the student can judge. */
	done: z.string().nullable(),
	/** File name the step is about, when it has one. */
	file: z.string().nullable(),
	checked: z.boolean(),
});
export type GuideStep = z.infer<typeof guideStepSchema>;

export const activeGuideSchema = z.object({
	key: z.string(),
	title: z.string(),
	name: z.string(),
	index: z.number().int(),
	total: z.number().int(),
	step: guideStepSchema,
});
export type ActiveGuide = z.infer<typeof activeGuideSchema>;

export const guidesStatusSchema = z.discriminatedUnion("state", [
	z.object({ state: z.literal("hidden") }),
	z.object({
		state: z.literal("ready"),
		guides: z.array(
			z.object({
				id: z.string(),
				title: z.string(),
				description: z.string(),
				example: z.string(),
				/** False if it's always called `example`. */
				asksName: z.boolean(),
				needs: z.array(z.string()),
				/** Why this one can't be started in the open project, or null. */
				blocked: z.string().nullable(),
				options: z.array(
					z.object({
						id: z.string(),
						label: z.string(),
						help: z.string().nullable(),
						/** Only asked after these answers to earlier questions. */
						when: z.record(z.string(), z.string()),
						choices: z.array(
							z.object({
								id: z.string(),
								label: z.string(),
								note: z.string().nullable(),
							}),
						),
					}),
				),
			}),
		),
		/** Why a guide can't be started in the open project, or null. */
		blocked: z.string().nullable(),
		/** Guides begun in this project and not finished. */
		started: z.array(
			z.object({
				key: z.string(),
				title: z.string(),
				name: z.string(),
				index: z.number().int(),
				total: z.number().int(),
			}),
		),
		active: activeGuideSchema.nullable(),
	}),
]);
export type GuidesStatus = z.infer<typeof guidesStatusSchema>;

/** The questions that matter, given the answers so far. */
export function askedOptions<
	T extends { id: string; when?: Record<string, string> | undefined },
>(options: readonly T[], answers: Readonly<Record<string, string>>): T[] {
	const asked: T[] = [];
	for (const option of options) {
		const applies = Object.entries(option.when ?? {}).every(
			([id, choice]) =>
				answers[id] === choice && asked.some((each) => each.id === id),
		);
		if (applies) asked.push(option);
	}
	return asked;
}

export const guideStartRequestSchema = z.object({
	guide: z.string().max(40),
	name: z.string().trim().min(1).max(40),
	options: z.record(z.string(), z.string()).default({}),
});
export const guideKeyRequestSchema = z.object({
	key: z.string().regex(/^[a-z0-9-]{1,80}$/u),
});
export const guideGoRequestSchema = guideKeyRequestSchema.extend({
	to: z.enum(["next", "back", "here"]),
	/** Next without checking. */
	skip: z.boolean().optional(),
});

export const guideResponseSchema = z.object({
	ok: z.literal(true),
	/** Null once the guide is closed or finished. */
	active: activeGuideSchema.nullable(),
	/** What still needs fixing; the guide stays on the step. */
	problems: z.array(z.string()),
	/** Something the student should know that didn't stop the guide. */
	notice: z.string().nullable(),
	/** The code window didn't react; it needs to be loaded again. */
	editorLost: z.boolean(),
});
export type GuideResponse = z.infer<typeof guideResponseSchema>;
