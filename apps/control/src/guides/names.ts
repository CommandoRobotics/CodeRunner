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
	words: Record<string, string>,
): GuideVars {
	const vars: GuideVars = {
		title: name
			.trim()
			.toLowerCase()
			.replace(/[-_\s]+/gu, " "),
		Class: cls,
		package: cls.toLowerCase(),
		name: `m_${cls.charAt(0).toLowerCase()}${cls.slice(1)}`,
		...words,
	};
	// Words from a choice may use other words, such as how many motors.
	return Object.fromEntries(
		Object.entries(vars).map(([key, value]) => [key, fill(value, vars)]),
	);
}

export function fill(text: string, vars: GuideVars): string {
	return text.replace(/\{\{(\w+)\}\}/gu, (_, key: string) => {
		const value = vars[key];
		if (value === undefined) throw new Error(`Unknown guide word: ${key}`);
		return value;
	});
}
