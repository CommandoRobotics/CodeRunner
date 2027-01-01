import type { GuideCheck } from "@frc-coderunner/contracts";
import { constantExpression, evaluate, squash, stripComments } from "./java";

export type CheckContext = {
	/** Every Java file in the project, by path. */
	files: ReadonlyMap<string, string>;
	/** A guide file key to its path. */
	pathOf: (key: string) => string;
	running: boolean;
};

/** What is wrong, in words a student can act on, or null. */
export function runCheck(check: GuideCheck, ctx: CheckContext): string | null {
	if (check.kind === "running") {
		return ctx.running
			? null
			: "The simulation isn't running yet. Press Start, then wait for Robot Code to turn green.";
	}
	const path = ctx.pathOf(check.file);
	const source = ctx.files.get(path);
	const fileName = path.split("/").at(-1);
	if (source === undefined) {
		return `\`${fileName}\` is missing. Use History beside Save to get it back.`;
	}
	switch (check.kind) {
		case "has": {
			const code = squash(stripComments(source));
			return check.any.some((wanted) => code.includes(squash(wanted)))
				? null
				: check.message;
		}
		case "matches":
			return new RegExp(check.pattern, "mu").test(stripComments(source))
				? null
				: check.message;
		case "gone":
			return new RegExp(check.pattern, "mu").test(source)
				? check.message
				: null;
		case "canId":
			return checkCanId(check.name, path, source, ctx.files);
		case "number":
			return checkNumber(check, source);
	}
}

function read(source: string, name: string) {
	const expression = constantExpression(source, name);
	return expression === null ? null : evaluate(source, expression);
}

function checkNumber(
	check: Extract<GuideCheck, { kind: "number" }>,
	source: string,
): string | null {
	const { name } = check;
	const result = read(source, name);
	if (!result) {
		return `Can't find \`${name}\`. Check the spelling, and that the line ends with \`;\`.`;
	}
	if (!result.ok) return `\`${name}\` needs to be a number.`;
	if (result.dropsRemainder) {
		return `\`${name}\` divides whole numbers, so Java drops the remainder and gets ${result.value}. Add \`.0\` to the numbers.`;
	}
	const { value } = result;
	if (value < check.min || value > check.max) {
		return value === 0
			? `\`${name}\` is still 0.`
			: `\`${name}\` is ${round(value)}, but it should be between ${check.min} and ${check.max}.`;
	}
	const other = (key: string | undefined) => {
		const found = key ? read(source, key) : null;
		return found?.ok ? found.value : null;
	};
	const above = other(check.above);
	if (above !== null && value <= above) {
		return `\`${name}\` has to be higher than \`${check.above}\`, which is ${round(above)}.`;
	}
	const atLeast = other(check.atLeast);
	if (atLeast !== null && value < atLeast) {
		return `\`${name}\` is ${round(value)}, which is below the lowest angle allowed, ${round(atLeast)}.`;
	}
	const atMost = other(check.atMost);
	if (atMost !== null && value > atMost) {
		return `\`${name}\` is ${round(value)}, which is above the highest angle allowed, ${round(atMost)}.`;
	}
	const differs = other(check.differs);
	if (differs !== null && value === differs) {
		return `\`${name}\` is the same as \`${check.differs}\`. Give it its own angle.`;
	}
	return null;
}

function round(value: number): number {
	return Number(value.toPrecision(6));
}

function checkCanId(
	name: string,
	path: string,
	source: string,
	files: ReadonlyMap<string, string>,
): string | null {
	const result = read(source, name);
	if (!result?.ok || !Number.isInteger(result.value)) {
		return `\`${name}\` needs to be a whole number.`;
	}
	const id = result.value;
	if (id < 1 || id > 62) {
		return id === 0
			? `\`${name}\` is still 0, which is what a new SPARK MAX has before it's given an ID.`
			: "CAN IDs go from 1 to 62.";
	}
	for (const [other, text] of files) {
		if (other !== path && sparkIds(text).has(id)) {
			return `\`${other.split("/").at(-1)}\` already uses ID ${id}. Two SPARKs can't share one.`;
		}
	}
	return null;
}

/**
 * SPARK IDs a file mentions. Other kinds of device may share a number with a
 * SPARK, so constants that name a sensor don't count.
 */
function sparkIds(source: string): Set<number> {
	const code = stripComments(source);
	const ids = new Set<number>();
	for (const match of code.matchAll(
		/\bnew\s+Spark(?:Max|Flex)\(\s*(\d+)\s*,/gu,
	)) {
		ids.add(Number(match[1]));
	}
	for (const match of code.matchAll(/\b(\w*CanId)\s*=\s*(\d+)\s*;/giu)) {
		if (
			!/coder|encoder|pigeon|gyro|imu|talon|canivore/iu.test(match[1] ?? "")
		) {
			ids.add(Number(match[2]));
		}
	}
	return ids;
}
