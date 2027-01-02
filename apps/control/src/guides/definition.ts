import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { type GuideFile, guideFileSchema } from "@frc-coderunner/contracts";

export type GuideDefinition = GuideFile & {
	templates: Record<string, string>;
};

/**
 * Keeps the lines that match the student's choices: `//? motors=two` up to
 * `//? end`. Blocks don't nest.
 */
export function choose(
	template: string,
	choices: Record<string, string>,
): string {
	// One entry for each block we're inside. Blocks can sit inside other blocks.
	const keep: boolean[] = [];
	const lines: string[] = [];
	for (const line of template.split("\n")) {
		const rule = /^\/\/\? (?:end|(\w+)=([\w-]+))$/u.exec(line);
		if (!rule) {
			if (keep.every(Boolean)) lines.push(line);
		} else if (rule[1]) {
			keep.push(choices[rule[1]] === rule[2]);
		} else {
			keep.pop();
		}
	}
	return lines.join("\n");
}

/** Reads `guides/<id>/guide.json` and its templates. A bad guide throws. */
export function loadGuides(root: string): GuideDefinition[] {
	if (!existsSync(root)) return [];
	return readdirSync(root, { withFileTypes: true })
		.filter(
			(entry) =>
				entry.isDirectory() && existsSync(join(root, entry.name, "guide.json")),
		)
		.map((entry) => {
			const folder = join(root, entry.name);
			const guide = guideFileSchema.parse(
				JSON.parse(readFileSync(join(folder, "guide.json"), "utf8")),
			);
			// A slot's words win, so an answer with the same name would be lost.
			const clash = guide.options.find(({ id }) =>
				guide.slots.some(({ words }) => id in words),
			);
			if (clash) {
				throw new Error(
					`Guide ${guide.id}: "${clash.id}" is a slot's word too`,
				);
			}
			const templates = Object.fromEntries(
				Object.entries(guide.files).map(([key, [template]]) => [
					key,
					readFileSync(join(folder, "files", template), "utf8"),
				]),
			);
			return { ...guide, templates };
		})
		.sort((a, b) => a.title.localeCompare(b.title));
}
