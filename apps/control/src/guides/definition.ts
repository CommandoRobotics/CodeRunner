import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { type GuideFile, guideFileSchema } from "@frc-coderunner/contracts";

export type GuideDefinition = GuideFile & {
	templates: Record<string, string>;
};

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
