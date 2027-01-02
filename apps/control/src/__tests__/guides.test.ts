import { describe, expect, test } from "bun:test";
import { mkdir, readFile, rm, utimes, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import {
	askedOptions,
	type GuideResponse,
	type GuidesStatus,
} from "@frc-coderunner/contracts";
import type { ControlAppOptions } from "../app";
import { runCheck } from "../guides/checks";
import { choose, loadGuides } from "../guides/definition";
import { constantExpression, evaluate, stripComments } from "../guides/java";
import { className, fill, guideVars } from "../guides/names";
import { missingLibrary } from "../guides/service";
import { GuideWorkspace, NEWEST } from "../guides/workspace";
import { cookieFrom, login } from "./helpers";
import { type Harness, withTeam } from "./team-harness";

const ROBOT = "src/main/java/frc/robot/RobotContainer.java";
const guides = loadGuides(resolve(import.meta.dir, "../../../../guides"));
const slots = [
	...new Set(guides.flatMap((guide) => guide.slots.map(({ id }) => id))),
];
/** The parts of the team's starting project that guides look at. */
const ROBOT_CODE = `package frc.robot;

${slots.map((slot) => `// SLOT: ${slot} import`).join("\n\n")}

public class RobotContainer {
  private final CommandXboxController m_driverController = null;
  private final CommandXboxController m_operatorController = null;

${slots.map((slot) => `  // SLOT: ${slot} subsystem`).join("\n\n")}

  /** Sets up the robot. */
  public RobotContainer() {
${slots.map((slot) => `    // SLOT: ${slot} buttons (some of them)`).join("\n\n")}
  }
}
`;

type GuideHarness = Harness & {
	guides(): Promise<Extract<GuidesStatus, { state: "ready" }>>;
	post(action: string, body: object): Promise<Response>;
	ok(action: string, body: object): Promise<GuideResponse>;
	text(path: string): Promise<string>;
	write(path: string, text: string): Promise<void>;
	jump(): Promise<{
		file: string;
		line: number;
		select?: [number, number];
	}>;
};

async function withGuides(
	fn: (h: GuideHarness) => Promise<void>,
	options: { config?: Partial<ControlAppOptions>; robot?: string } = {},
) {
	await withTeam(
		async (h) => {
			const cookie = cookieFrom(await login(h.app, "Ada", { role: "admin" }));
			const url = "http://localhost:4000/u/ada/api/guides";
			const headers = { cookie, "content-type": "application/json" };
			const post = (action: string, body: object) =>
				h.app.fetch(
					new Request(`${url}${action}`, {
						method: "POST",
						headers,
						body: JSON.stringify(body),
					}),
				);
			const write = async (path: string, text: string) => {
				await mkdir(dirname(join(h.project, path)), { recursive: true });
				await writeFile(join(h.project, path), text);
			};
			await write(ROBOT, options.robot ?? ROBOT_CODE);
			await write("vendordeps/REVLib.json", "{}");
			await write("vendordeps/AdvantageKit.json", "{}");
			await write("vendordeps/Phoenix6.json", "{}");
			await write("vendordeps/Studica.json", "{}");
			await fn({
				...h,
				post,
				write,
				guides: async () =>
					(
						await h.app.fetch(new Request(url, { headers: { cookie } }))
					).json() as never,
				ok: async (action, body) => {
					const json = (await (await post(action, body)).json()) as never;
					expect(json).toMatchObject({ ok: true });
					return json;
				},
				text: (path) => readFile(join(h.project, path), "utf8"),
				jump: async () =>
					JSON.parse(
						await readFile(
							join(dirname(h.project), "home/guide-jump.json"),
							"utf8",
						),
					),
			});
		},
		{ config: { guideSaveTries: 1, ...options.config } },
	);
}

const ARM = "src/main/java/frc/robot/subsystems/coralarm";
const options = {
	motor: "neo",
	spark: "max",
	motors: "one",
	encoder: "absolute",
};
const start = { guide: "arm", name: "Coral-Arm", options };
const key = "arm-coralarm";

/** Does what a student would, from the step's answer in guide.json. */
export function solve(
	source: string,
	answer: Record<string, string>,
	words: (text: string) => string,
): string {
	const { insert, after, uncomment, remove, ...numbers } = answer;
	let text = source;
	if (insert && after) {
		const match = new RegExp(words(after), "u").exec(text);
		if (!match) throw new Error(`No place for ${insert}`);
		const end = match.index + match[0].length;
		text = `${text.slice(0, end)}\n${words(insert)}${text.slice(end)}`;
	}
	if (uncomment) text = text.replace(`// ${uncomment}`, uncomment);
	for (const [name, value] of Object.entries(numbers)) {
		const line = new RegExp(`(\\b${name} = )[^;]*;`, "u");
		if (!line.test(text)) throw new Error(`No ${name}`);
		text = text.replace(line, `$1${words(value)};`);
	}
	if (remove) text = text.replace(new RegExp(remove, "u"), "");
	return text;
}

/** Enough mixes of answers to try every choice, the ones asked only sometimes too. */
function mixes(guide: (typeof guides)[number]): Record<string, string>[] {
	const found: Record<string, string>[] = [];
	const unseen = new Set(
		guide.options.flatMap(({ id, choices }) =>
			choices.map((choice) => `${id}=${choice.id}`),
		),
	);
	for (let walk = 0; walk < 500 && unseen.size > 0; walk += 1) {
		const all = Object.fromEntries(
			guide.options.map(({ id, choices }, index) => [
				id,
				// The last part breaks the pattern for a mix that never comes up.
				choices[
					(walk + (walk >> 1) * index + (walk >> 4) * index * index) %
						choices.length
				]?.id ?? "",
			]),
		);
		const picked = Object.fromEntries(
			askedOptions(guide.options, all).map(({ id }) => [id, all[id] ?? ""]),
		);
		const fresh = Object.entries(picked).filter(([id, choice]) =>
			unseen.delete(`${id}=${choice}`),
		);
		if (fresh.length > 0) found.push(picked);
	}
	if (unseen.size > 0) throw new Error(`Never tried ${[...unseen].join(", ")}`);
	return found.length > 0 ? found : [{}];
}

for (const guide of guides) {
	// Following every step is slow, so only until every kind of step is seen.
	const unseen = new Set(
		guide.steps.map((step) => JSON.stringify(step.when ?? {})),
	);
	for (const [walk, picked] of mixes(guide).entries()) {
		const asked = askedOptions(guide.options, picked);
		let follow = false;
		for (const when of unseen) {
			const shown = Object.entries(JSON.parse(when)).every(
				([id, choice]) => picked[id] === choice,
			);
			if (shown) follow = unseen.delete(when);
		}
		const label = Object.values(picked).join(", ");
		test(`the ${guide.title} guide works by following it (${label})`, async () => {
			await withGuides(async (h) => {
				let { active } = await h.ok("/start", {
					guide: guide.id,
					name: guide.example,
					options: picked,
				});
				const cls = className(guide.example) ?? "";
				const chosen = asked.map(
					({ id, choices }) =>
						choices.find((choice) => choice.id === picked[id])?.words ?? {},
				);
				const slot = guide.slots[0];
				const vars = guideVars(
					guide.example,
					cls,
					Object.assign({}, ...chosen, slot?.words, { slot: slot?.id }),
				);
				const words = (text: string) => fill(text, vars);
				const folder = `src/main/java/frc/robot/subsystems/${vars.package}/`;
				const pathOf = (key: string) =>
					key === "robot" ? ROBOT : folder + words(guide.files[key]?.[1] ?? "");
				for (const key of Object.keys(guide.files)) {
					expect(await h.text(pathOf(key))).not.toMatch(/\{\{|\/\/\?/u);
				}
				if (!follow && !Bun.env.GUIDE_TEST_OUTPUT) return;
				const key = active?.key;
				while (active && active.index < active.total - 1) {
					const { id } = active.step;
					const step = guide.steps.find((each) => each.id === id);
					expect(JSON.stringify(active)).not.toContain("{{");
					if (step?.file) {
						const { file, line, select } = await h.jump();
						const shown = (await h.text(file)).split("\n")[line] ?? "";
						if (select) {
							const [first] = step.checks;
							expect(shown).toContain((first as { name: string }).name);
							expect(shown.slice(...select)).toMatch(/^[\w.]+$/u);
						} else if (step.find) {
							expect(shown).toMatch(new RegExp(words(step.find), "u"));
						} else if (step.line) {
							expect(shown).toContain(words(step.line));
						} else {
							expect(shown).toContain(`// GUIDE: ${step.marker}`);
						}
					}
					const needsRobot = step?.checks.some(({ kind }) =>
						["running", "enabled", "controls"].includes(kind),
					);
					if (step?.answer && step.file) {
						if (!step.optional) {
							const { problems } = await h.ok("/go", { key, to: "next" });
							expect(problems.length, id).toBeGreaterThan(0);
						}
						const path = pathOf(step.file);
						await h.write(path, solve(await h.text(path), step.answer, words));
					}
					const moved = await h.ok("/go", {
						key,
						to: "next",
						skip: needsRobot,
					});
					expect(moved.problems, id).toEqual([]);
					active = moved.active;
				}
				await h.ok("/finish", { key });
				for (const file of Object.keys(guide.files)) {
					expect(await h.text(pathOf(file))).not.toContain("GUIDE");
				}
				expect((await h.guides()).started).toEqual([]);
				// For trying the finished code in a real build.
				const out = Bun.env.GUIDE_TEST_OUTPUT;
				if (!out) return;
				for (const file of [...Object.keys(guide.files), "robot"]) {
					const target = join(out, `${guide.id}-${walk}`, pathOf(file));
					await mkdir(dirname(target), { recursive: true });
					await writeFile(target, await h.text(pathOf(file)));
				}
			});
			// Dozens of steps, each running scripts.
		}, 120_000);
	}
}

describe("guides", () => {
	test("starting one adds its files on a new branch on GitHub", async () => {
		await withGuides(async (h) => {
			const { active, notice } = await h.ok("/start", start);
			expect(active).toMatchObject({ key, name: "Coral-Arm", index: 0 });
			expect(notice).toContain("work/AdaL/coral-arm");
			expect(await h.branches()).toContain("work/AdaL/coral-arm");
			expect(
				await h.show("work/AdaL/coral-arm", `${ARM}/CoralArmConstants.java`),
			).toContain("package frc.robot.subsystems.coralarm;");
			expect(JSON.stringify(active)).not.toContain("answer");
			// Without this a SPARK MAX can't read the encoder on the pivot.
			expect(await h.text(`${ARM}/CoralArmHardwareReal.java`)).toContain(
				"setSparkMaxDataPortConfig",
			);
		});
	});

	test("the place in a guide comes back with the branch", async () => {
		await withGuides(async (h) => {
			await h.ok("/start", start);
			await h.ok("/go", { key, to: "next" });
			expect((await h.guides()).active).toMatchObject({ index: 1 });
			await h.ok("/close", { key });
			expect(await h.guides()).toMatchObject({
				active: null,
				started: [{ key, index: 1 }],
			});
			const { active } = await h.ok("/go", { key, to: "here" });
			expect(active).toMatchObject({ index: 1 });
			expect((await h.guides()).active).toMatchObject({ index: 1 });
			const back = await h.ok("/go", { key, to: "back" });
			expect(back.active?.index).toBe(0);
			expect((await h.ok("/go", { key, to: "back" })).active?.index).toBe(0);
		});
	});

	test("opening a second guide puts the first away", async () => {
		await withGuides(async (h) => {
			await h.ok("/start", start);
			await h.ok("/start", { ...start, name: "Algae arm" });
			const status = await h.guides();
			expect(status.active?.name).toBe("Algae arm");
			expect(status.started).toHaveLength(2);
			await h.ok("/go", { key, to: "here" });
			expect((await h.guides()).active?.name).toBe("Coral-Arm");
		});
	});

	test("never overwrites code that's already there", async () => {
		await withGuides(async (h) => {
			await h.write(`${ARM}/Mine.java`, "class Mine {}");
			const response = await h.post("/start", start);
			expect(response.status).toBe(409);
			expect(await h.text(`${ARM}/Mine.java`)).toBe("class Mine {}");
			await h.write("src/main/java/frc/robot/Lift.java", "class Lift {}");
			expect((await h.post("/start", { ...start, name: "lift" })).status).toBe(
				409,
			);
			expect((await h.guides()).started).toEqual([]);
		});
	});

	test("refuses names that can't be a class, and projects that don't fit", async () => {
		await withGuides(async (h) => {
			for (const name of ["5 arm", "../x", "a", "é", "$()"]) {
				expect((await h.post("/start", { ...start, name })).status).toBe(400);
			}
			await rm(join(h.project, "vendordeps/AdvantageKit.json"));
			expect((await h.guides()).blocked).toContain("AdvantageKit");
			await rm(join(h.project, "vendordeps"), { recursive: true });
			expect((await h.guides()).blocked).toContain("REVLib");
			expect((await h.post("/start", start)).status).toBe(409);
			await rm(join(h.project, ROBOT));
			expect((await h.guides()).blocked).toContain("robot project");
		});
	});

	test("a damaged or unknown guide file doesn't break the page", async () => {
		await withGuides(async (h) => {
			await h.write(".guides/arm-x.json", "{");
			await h.write(
				".guides/old-x.json",
				JSON.stringify({
					guide: "gone",
					name: "x",
					step: "",
					open: true,
					vars: {},
				}),
			);
			expect(await h.guides()).toMatchObject({ active: null, started: [] });
			expect((await h.post("/go", { key: "arm-x", to: "here" })).status).toBe(
				404,
			);
			expect((await h.post("/go", { key: "../../x", to: "here" })).status).toBe(
				400,
			);
		});
	});

	test("still works when GitHub is down", async () => {
		await withGuides(async (h) => {
			h.github.offline = true;
			const { active, notice } = await h.ok("/start", start);
			expect(active?.index).toBe(0);
			expect(notice).toContain("files were added");
		});
	});

	test("needs every answer, and a starting project with slots", async () => {
		await withGuides(async (h) => {
			const { motor: _, ...missing } = options;
			for (const bad of [missing, { ...options, motor: "nope" }]) {
				const response = await h.post("/start", { ...start, options: bad });
				expect(response.status).toBe(400);
			}
			await h.write(ROBOT, "class RobotContainer {}");
			expect((await h.guides()).blocked).toContain("SLOT");
		});
	});

	test("a second arm gets its own place and buttons, a third is refused", async () => {
		await withGuides(async (h) => {
			await h.ok("/start", start);
			await h.write(
				ROBOT,
				ROBOT_CODE.replace(
					"// SLOT: arm subsystem",
					"// SLOT: arm subsystem\n  private final CoralArm m_coralArm = new CoralArm();",
				),
			);
			await h.ok("/start", { ...start, name: "Hook" });
			const state = JSON.parse(await h.text(".guides/arm-hook.json"));
			expect(state.vars).toMatchObject({
				slot: "minor-arm",
				controller: "m_driverController",
			});
			await h.write(
				ROBOT,
				ROBOT_CODE.replace(/subsystem\n/gu, "subsystem\n  private int x;\n"),
			);
			const third = await h.post("/start", { ...start, name: "Third" });
			expect(await third.text()).toContain("no free place");
		});
	});

	test("a part there's only one of gets its own name, and needs its libraries", async () => {
		await withGuides(async (h) => {
			const swerve = {
				guide: "swerve",
				name: "Something else",
				options: {
					gears: "l2",
					drivemotor: "neo",
					drivecontroller: "max",
					steermotor: "neo",
					steercontroller: "flex",
					gyro: "navx",
				},
			};
			await rm(join(h.project, "vendordeps/Phoenix6.json"));
			const refused = await h.post("/start", swerve);
			expect(await refused.text()).toContain("Phoenix 6");
			await h.write("vendordeps/Phoenix6.json", "{}");
			expect((await h.ok("/start", swerve)).active?.name).toBe("Drive");
			const module = await h.text(
				"src/main/java/frc/robot/subsystems/drive/ModuleIOSpark.java",
			);
			expect(module.match(/^import .*SparkFlex;$/gmu)).toHaveLength(1);
			expect(module.match(/^import .*SparkMax;$/gmu)).toHaveLength(1);
			const again = await h.post("/start", swerve);
			expect(again.status).toBe(409);
		});
	});

	test("says when the code window doesn't react", async () => {
		await withGuides(async (h) => {
			// The first step shows no code, so there's nothing to react to.
			expect((await h.ok("/start", start)).editorLost).toBe(false);
			expect((await h.ok("/go", { key, to: "next" })).editorLost).toBe(true);
		});
	});

	test("is hidden from students until it's turned on", async () => {
		await withTeam(
			async (h) => {
				const cookie = cookieFrom(
					await login(h.app, "Ada", { role: "student" }),
				);
				const url = "http://localhost:4000/u/ada/api/guides";
				const status = await h.app.fetch(
					new Request(url, { headers: { cookie } }),
				);
				expect(await status.json()).toEqual({ state: "hidden" });
				const refused = await h.app.fetch(
					new Request(`${url}/start`, {
						method: "POST",
						headers: { cookie, "content-type": "application/json" },
						body: JSON.stringify(start),
					}),
				);
				expect(refused.status).toBe(403);
			},
			{ role: "student" },
		);
	});
});

describe("checks", () => {
	const sim = {
		running: true,
		outdated: false,
		enabled: true,
		controllerPort: 1,
		wantedPort: 1,
	};
	const robot = (
		kind: "running" | "enabled" | "controls",
		state: Partial<typeof sim> | { controllerPort: null },
	) =>
		runCheck(
			{ kind },
			{ files: new Map(), pathOf: (f) => f, sim: { ...sim, ...state } },
		);

	test("notices when the pretend robot isn't ready", () => {
		expect(robot("running", {})).toBeNull();
		expect(robot("running", { running: false })).toContain("**Start**");
		expect(robot("running", { outdated: true })).toContain("old code");
		expect(robot("enabled", {})).toBeNull();
		expect(robot("enabled", { enabled: false })).toContain("**Enable**");
		expect(robot("controls", {})).toBeNull();
		expect(robot("controls", { controllerPort: null })).toContain("Keyboard");
		expect(robot("controls", { controllerPort: 0 })).toContain("Operator");
	});

	test("a file that every build writes doesn't count as a code change", async () => {
		await withGuides(async (h) => {
			const workspace = new GuideWorkspace(h.provider);
			const newest = async () =>
				Number((await workspace.read("ws" as never)).get(NEWEST));
			const before = await newest();
			const later = new Date(Date.now() + 60_000);
			const touch = async (file: string) => {
				const path = `src/main/java/frc/robot/${file}.java`;
				await h.write(path, "");
				await utimes(join(h.project, path), later, later);
			};
			await touch("BuildConstants");
			expect(await newest()).toBe(before);
			await touch("Arm");
			expect(await newest()).toBeGreaterThan(before);
		});
	});

	test("templates keep only the chosen lines", () => {
		const text = "a\n//? n=two\nb\n//? end\n//? n=one\nc\n//? end\nd";
		expect(choose(text, { n: "two" })).toBe("a\nb\nd");
		expect(choose(text, { n: "one" })).toBe("a\nc\nd");
		const inside = "//? a=1\n//? b=1\nx\n//? end\ny\n//? end\nz";
		expect(choose(inside, { a: "1", b: "2" })).toBe("y\nz");
		expect(choose(inside, { a: "2", b: "1" })).toBe("z");
	});

	const number = (source: string, extra = {}) =>
		runCheck(
			{
				kind: "number",
				file: "f",
				name: "kX",
				min: 1,
				max: 100,
				what: "height",
				...extra,
			},
			{ files: new Map([["f", source]]), pathOf: (f) => f, sim },
		);
	const canId = (mine: string, other: string) =>
		runCheck(
			{ kind: "canId", file: "a/Me.java", name: "kMotorCanId" },
			{
				files: new Map([
					["a/Me.java", `int kMotorCanId = ${mine};`],
					["a/Other.java", other],
				]),
				pathOf: (f) => f,
				sim,
			},
		);

	test("arithmetic works the way Java does it", () => {
		const value = (text: string) => evaluate("double kY = 2.0;", text);
		expect(value("150 / 7")).toMatchObject({ value: 21, dropsRemainder: true });
		expect(value("150.0 / 7.0")).toMatchObject({ dropsRemainder: false });
		expect(value("-(1 + 2) * 3.5")).toMatchObject({ value: -10.5 });
		expect(value("kY * 4")).toMatchObject({ value: 8 });
		for (const bad of ["", "1 +", "foo()", "1 / 0", "kMissing", "(1", "1 2"]) {
			expect(value(bad).ok, bad).toBe(false);
		}
		expect(evaluate("double kY = kY;", "kY").ok).toBe(false);
	});

	test("explains what's wrong with a number", () => {
		expect(number("double kX = 50.0;")).toBeNull();
		expect(number("double kX=5*4*(60.0/18.0);")).toBeNull();
		expect(number("double kX = 0.0;")).toContain("still 0");
		expect(number("double kX = 150 / 7;")).toContain(".0");
		expect(number("double kX = 500;")).toContain("between 1 and 100");
		expect(number("// double kX = 50;")).toContain("Can't find");
		expect(
			number("double kX = 5; double kLow = 9;", { above: "kLow" }),
		).toContain("higher");
		expect(
			number("double kX = 5; double kLow = 9;", { atLeast: "kLow" }),
		).toContain("lowest height");
	});

	test("spots a CAN ID another SPARK uses, but not a sensor's", () => {
		expect(
			canId("12", "new SparkMax(31, x); int pigeonCanId = 12;"),
		).toBeNull();
		expect(canId("31", "new SparkMax(31, MotorType.kBrushless);")).toContain(
			"Other.java",
		);
		expect(canId("7", "int frontLeftDriveCanId = 7;")).toContain("Other.java");
		expect(canId("12", "int frontLeftCANCoderCanId = 12;")).toBeNull();
		expect(canId("7; int kLeftCancoderCanId = 7", "")).toBeNull();
		expect(canId("31", "// new SparkMax(31, x)")).toBeNull();
		expect(canId("0", "")).toContain("still 0");
		expect(canId("63", "")).toContain("1 to 62");
	});

	test("spots a digital port another sensor uses", () => {
		const port = (mine: string, other = "", rest = "") =>
			runCheck(
				{ kind: "digitalPort", file: "a/Me.java", name: "kBeamDigitalPort" },
				{
					files: new Map([
						["a/Me.java", `int kBeamDigitalPort = ${mine}; ${rest}`],
						["a/Other.java", other],
					]),
					pathOf: (f) => f,
					sim,
				},
			);
		expect(port("0")).toBeNull();
		expect(port("10")).toContain("0 to 9");
		expect(port("x")).toContain("whole number");
		expect(port("3", "new DigitalInput(3);")).toContain("Other.java");
		expect(port("3", "// new DigitalInput(3);")).toBeNull();
		expect(port("3", "int kSwitchDigitalPort = 3;")).toContain("Other.java");
		expect(port("0", "new Encoder(4, 0);")).toContain("Other.java");
		expect(port("3", "int kMotorCanId = 3;")).toBeNull();
		expect(port("3", "", "int kBackDigitalPort = 3;")).toContain("Me.java");
	});

	test("names a library the project doesn't have", () => {
		const files = new Map([["vendordeps/Phoenix6-26.1.0.json", "{}"]]);
		expect(missingLibrary(files, [])).toBeNull();
		const phoenix = { file: "Phoenix6", name: "Phoenix 6" };
		const photon = { file: "photonlib", name: "PhotonLib" };
		expect(missingLibrary(files, [phoenix])).toBeNull();
		expect(missingLibrary(files, [phoenix, photon])).toContain("PhotonLib");
	});

	test("asks only the questions that matter", () => {
		const ask = (answers: Record<string, string>) =>
			askedOptions(
				[
					{ id: "deploy" },
					{ id: "motor", when: { deploy: "arm" } },
					{ id: "gear", when: { motor: "neo" } },
				],
				answers,
			).map(({ id }) => id);
		expect(ask({})).toEqual(["deploy"]);
		expect(ask({ deploy: "arm" })).toEqual(["deploy", "motor"]);
		// An answer left over from before the first one changed.
		expect(ask({ deploy: "fixed", motor: "neo" })).toEqual(["deploy"]);
	});

	test("comments don't count, and strings aren't comments", () => {
		expect(stripComments('a("//b"); // c')).toContain('a("//b");');
		expect(constantExpression('x = "k"; /* kX = 1; */ kX = 2;', "kX")).toBe(
			"2",
		);
	});
});

test("Continue your work says which guide a project is in the middle of", async () => {
	await withGuides(async (h) => {
		expect((await h.post("/start", start)).ok).toBe(true);
		const [project] = await h.projects();
		expect(project?.guide).toMatchObject({
			title: "Arm",
			name: "Coral-Arm",
			index: 0,
		});
	});
}, 60_000);
