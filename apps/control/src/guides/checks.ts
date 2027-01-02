import type { GuideCheck } from "@frc-coderunner/contracts";
import { constantExpression, evaluate, squash, stripComments } from "./java";

export type CheckContext = {
	/** Every Java file in the project, by path. */
	files: ReadonlyMap<string, string>;
	/** A guide file key to its path. */
	pathOf: (key: string) => string;
	sim: SimState;
};

export type SimState = {
	running: boolean;
	/** The run was started before the newest code change. */
	outdated: boolean;
	enabled: boolean;
	/** Driver Station slot the keyboard or gamepad is standing in for. */
	controllerPort: number | null;
	/** The slot this guide's buttons are on. */
	wantedPort: number;
};

/** What is wrong, in words a student can act on, or null. */
export function runCheck(check: GuideCheck, ctx: CheckContext): string | null {
	if (check.kind === "running") {
		if (!ctx.sim.running) {
			return "The pretend robot isn't running yet. Press **Start** (or **Restart**), then wait until the **Robot Code** light is green. If the Console says `BUILD FAILED`, look there for the first line with `error:`.";
		}
		return ctx.sim.outdated
			? "The pretend robot is still running your old code. Press **Restart**, then wait until the **Robot Code** light is green again."
			: null;
	}
	if (check.kind === "enabled") {
		return ctx.sim.enabled
			? null
			: "The robot isn't enabled. Pick **Teleop**, then press **Enable**. Every Restart turns it off again.";
	}
	if (check.kind === "controls") {
		if (ctx.sim.controllerPort === null) {
			return "No controller is chosen yet. In the **Controls** tab, click **Keyboard**.";
		}
		return ctx.sim.controllerPort === ctx.sim.wantedPort
			? null
			: `The keyboard is standing in for the other controller. In the **Controls** tab, change it to **${ctx.sim.wantedPort === 0 ? "Driver" : "Operator"}**.`;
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
		case "digitalPort":
			return checkDigitalPort(check.name, path, source, ctx.files);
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
		return `\`${name}\` is ${round(value)}, which is below the lowest ${check.what} allowed, ${round(atLeast)}.`;
	}
	const atMost = other(check.atMost);
	if (atMost !== null && value > atMost) {
		return `\`${name}\` is ${round(value)}, which is above the highest ${check.what} allowed, ${round(atMost)}.`;
	}
	const differs = other(check.differs);
	if (differs !== null && value === differs) {
		return `\`${name}\` is the same as \`${check.differs}\`. Give it its own ${check.what}.`;
	}
	return null;
}

function round(value: number): number {
	return Number(value.toPrecision(6));
}

const ID_CONSTANT = /\b(\w*CanId)\s*=\s*(\d+)\s*;/giu;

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
	const kind = deviceKind(name);
	if (id < 1 || id > 62) {
		return id === 0
			? `\`${name}\` is still 0, which is what a new ${kind} has before it's given a number.`
			: "CAN IDs go from 1 to 62.";
	}
	const inThisFile = [...stripComments(source).matchAll(ID_CONSTANT)].some(
		([, otherName = "", value]) =>
			otherName !== name &&
			deviceKind(otherName) === kind &&
			Number(value) === id,
	);
	if (inThisFile) {
		return `You've already used ID ${id} in this file. Every ${kind} needs its own number.`;
	}
	for (const [other, text] of files) {
		if (other !== path && usedIds(text, kind).has(id)) {
			return `\`${other.split("/").at(-1)}\` already uses ID ${id}. Every ${kind} needs its own number.`;
		}
	}
	return null;
}

/** What a CAN ID constant belongs to, going by its name. */
function deviceKind(constant: string): string {
	if (/coder/iu.test(constant)) return "CANcoder";
	if (/pigeon|gyro|imu/iu.test(constant)) return "gyro";
	if (/talon|canivore/iu.test(constant)) return "Talon";
	return "motor controller";
}

/**
 * IDs a file gives to one kind of device. Different kinds may share a number,
 * because the CAN bus also looks at the kind.
 */
function usedIds(source: string, kind: string): Set<number> {
	const code = stripComments(source);
	const ids = new Set<number>();
	if (kind === "motor controller") {
		for (const match of code.matchAll(
			/\bnew\s+Spark(?:Max|Flex)\(\s*(\d+)\s*,/gu,
		)) {
			ids.add(Number(match[1]));
		}
	}
	for (const match of code.matchAll(ID_CONSTANT)) {
		if (deviceKind(match[1] ?? "") === kind) ids.add(Number(match[2]));
	}
	return ids;
}

/** Guides name these constants `...DigitalPort`. */
const PORT_CONSTANT = /\b(\w*DigitalPort)\s*=\s*(\d+)\s*;/giu;

function checkDigitalPort(
	name: string,
	path: string,
	source: string,
	files: ReadonlyMap<string, string>,
): string | null {
	const result = read(source, name);
	if (!result?.ok || !Number.isInteger(result.value)) {
		return `\`${name}\` needs to be a whole number.`;
	}
	const port = result.value;
	if (port < 0 || port > 9) {
		return "The digital input ports on the robot controller go from 0 to 9.";
	}
	for (const [other, text] of files) {
		if (digitalPorts(text, other === path ? name : null).has(port)) {
			return `\`${other.split("/").at(-1)}\` already uses digital input ${port}. Only one sensor can be plugged into each port.`;
		}
	}
	return null;
}

/** Ports a file uses, besides the constant being checked. */
function digitalPorts(source: string, except: string | null): Set<number> {
	const code = stripComments(source);
	const ports = new Set<number>();
	for (const [, port] of code.matchAll(
		/\bnew\s+(?:DigitalInput|DigitalOutput|DutyCycleEncoder)\(\s*(\d+)\s*[,)]/gu,
	)) {
		ports.add(Number(port));
	}
	// An encoder wired straight to the robot controller takes two.
	for (const [, first, second] of code.matchAll(
		/\bnew\s+Encoder\(\s*(\d+)\s*,\s*(\d+)\s*[,)]/gu,
	)) {
		ports.add(Number(first)).add(Number(second));
	}
	for (const [, name, port] of code.matchAll(PORT_CONSTANT)) {
		if (name !== except) ports.add(Number(port));
	}
	return ports;
}
