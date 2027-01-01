import { stripComments } from "./java";

/** Free controller buttons, and the key that presses each in CodeRunner. */
const BUTTONS = [
	["leftBumper", "E"],
	["rightBumper", "U"],
	["povUp", "Z"],
	["povDown", "X"],
	["povLeft", "C"],
	["povRight", "V"],
	["back", "R"],
	["start", "Y"],
	["a", "K"],
	["b", "L"],
	["x", "J"],
	["y", "I"],
] as const;

export type GuideVars = Record<string, string>;

/** `coral arm 2` to `CoralArm2`, or null if it can't name a Java class. */
export function className(name: string): string | null {
	const words = name
		.normalize("NFKD")
		.replace(/[\u0300-\u036f']/gu, "")
		.split(/[^A-Za-z0-9]+/u)
		.filter(Boolean);
	const joined = words
		.map((word) => word.charAt(0).toUpperCase() + word.slice(1))
		.join("");
	return /^[A-Z][A-Za-z0-9]{1,39}$/u.test(joined) ? joined : null;
}

export function guideVars(
	name: string,
	cls: string,
	robotContainer: string,
): GuideVars {
	const code = stripComments(robotContainer);
	// CodeRunner's keyboard and gamepad are always controller 0.
	const controller =
		/\b(\w+)\s*=\s*new\s+[\w.]*CommandXboxController\(\s*0\s*\)/u.exec(
			code,
		)?.[1] ?? null;
	const used = (button: string) =>
		new RegExp(`\\b${controller}\\s*\\.\\s*${button}\\(`, "u").test(code);
	const free = BUTTONS.filter(
		([button]) => controller === null || !used(button),
	);
	// With nothing free the student reuses one, and sees the clash in the code.
	const buttons = [...free, ...BUTTONS].slice(0, 3);
	return {
		title: name.toLowerCase(),
		Class: cls,
		package: cls.toLowerCase(),
		name: cls.charAt(0).toLowerCase() + cls.slice(1),
		controller: controller ?? "controller",
		noController: controller === null ? "1" : "",
		...Object.fromEntries(
			buttons.flatMap(([button, key], index) => [
				[`button${index + 1}`, button],
				[`key${index + 1}`, key],
			]),
		),
	};
}

export function fill(text: string, vars: GuideVars): string {
	return text.replace(/\{\{(\w+)\}\}/gu, (_, key: string) => {
		const value = vars[key];
		if (value === undefined) throw new Error(`Unknown guide word: ${key}`);
		return value;
	});
}
