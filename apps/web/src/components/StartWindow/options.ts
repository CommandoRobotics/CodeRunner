import {
	BookOpen,
	CodeXml,
	Compass,
	History,
	type LucideIcon,
} from "lucide-react";

export type StartOptionId = "continue" | "code" | "guide" | "lessons";

export type StartOption = {
	title: string;
	icon: LucideIcon;
	/** Background of the option's tile, page header, and main button. */
	color: string;
	/** Readable on `color`: at least 4.5 to 1. */
	text: string;
};

/**
 * Each option of the start window and its color (decision 104).
 *
 * Students find their way by these colors. They belong to the option, not to its
 * place in the window, and stay the same all season. A new option gets a color
 * none of these has; a removed one's color isn't reused until the next season.
 */
export const START_OPTIONS: Record<StartOptionId, StartOption> = {
	continue: {
		title: "Continue your work",
		icon: History,
		color: "#f5c518",
		text: "#1f1800",
	},
	code: {
		title: "Jump in to code",
		icon: CodeXml,
		color: "#c32828",
		text: "#ffffff",
	},
	guide: {
		title: "Create from a guide",
		icon: Compass,
		color: "#1d5fcb",
		text: "#ffffff",
	},
	lessons: {
		title: "Sandboxed lessons",
		icon: BookOpen,
		color: "#1c7535",
		text: "#ffffff",
	},
};

/** Inline style, because the colors must not depend on the theme. */
export function optionStyle(id: StartOptionId) {
	const { color, text } = START_OPTIONS[id];
	return { backgroundColor: color, color: text };
}
