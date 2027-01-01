import { describe, expect, test } from "bun:test";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import type { GuideResponse, GuidesStatus } from "@frc-coderunner/contracts";
import type { ControlAppOptions } from "../app";
import { runCheck } from "../guides/checks";
import { loadGuides } from "../guides/definition";
import { constantExpression, evaluate, stripComments } from "../guides/java";
import { className, guideVars } from "../guides/names";
import { cookieFrom, login } from "./helpers";
import { type Harness, withTeam } from "./team-harness";

const ROBOT = "src/main/java/frc/robot/RobotContainer.java";
const ROBOT_CODE = `package frc.robot;

import edu.wpi.first.wpilibj2.command.button.CommandXboxController;

public class RobotContainer {
  private final CommandXboxController controller = new CommandXboxController(0);
  // leftBumper is taken; controller.rightBumper() in a comment isn't.

  public RobotContainer() {
    controller.leftBumper().onTrue(null);
  }
}
`;
const guides = loadGuides(resolve(import.meta.dir, "../../../../guides"));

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
			await write("vendordeps/AdvantageKit.json", "{}");
			await write("vendordeps/REVLib.json", "{}");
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
const start = { guide: "arm", name: "Coral Arm" };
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
		const before = text;
		text = text.replace(
			new RegExp(`(\\b${name} = )[^;]*;`, "u"),
			`$1${value};`,
		);
		if (before === text) throw new Error(`No ${name}`);
	}
	if (remove) text = text.replace(new RegExp(remove, "u"), "");
	return text;
}

for (const guide of guides) {
	describe(`the ${guide.title} guide`, () => {
		for (const robot of [
			ROBOT_CODE,
			ROBOT_CODE.replace(/.*CommandXboxController controller.*\n/u, "").replace(
				/.*leftBumper.*\n/gu,
				"",
			),
		]) {
			const kind = robot === ROBOT_CODE ? "with" : "without";
			test(`can be finished by following it, ${kind} a controller`, async () => {
				await withGuides(
					async (h) => {
						let { active } = await h.ok("/start", {
							guide: guide.id,
							name: guide.example,
						});
						const cls = className(guide.example) ?? "";
						const vars = guideVars(guide.example, cls, robot);
						const words = (text: string) =>
							text.replace(/\{\{(\w+)\}\}/gu, (_, word) => vars[word] ?? "");
						const key = active?.key;
						const seen: string[] = [];
						while (active && active.index < active.total - 1) {
							const id = active.step.id;
							seen.push(id);
							const step = guide.steps.find((each) => each.id === id);
							if (step?.file && (step.marker || step.find)) {
								const { file, line, select } = await h.jump();
								const shown = (await h.text(file)).split("\n")[line] ?? "";
								if (select) {
									const [first] = step.checks;
									expect(shown).toContain((first as { name: string }).name);
									expect(shown.slice(...select)).toMatch(/^[\d.]+$/u);
								} else if (step.find)
									expect(shown).toMatch(new RegExp(words(step.find), "u"));
								else if (step.line) expect(shown).toContain(words(step.line));
								else expect(shown).toContain(`// GUIDE: ${step.marker}`);
							}
							const needsRun = step?.checks.some(
								({ kind }) => kind === "running",
							);
							if (step?.answer && step.file) {
								// Untouched, the step must not pass (kD may stay 0).
								if (id !== "tune-d") {
									const { problems } = await h.ok("/go", { key, to: "next" });
									expect(problems.length, id).toBeGreaterThan(0);
								}
								const folder = `src/main/java/frc/robot/subsystems/${vars.package}/`;
								const path =
									step.file === "robot"
										? ROBOT
										: folder + words(guide.files[step.file]?.[1] ?? "");
								await h.write(
									path,
									solve(await h.text(path), step.answer, words),
								);
							}
							const moved = await h.ok("/go", {
								key,
								to: "next",
								skip: needsRun,
							});
							expect(moved.problems, id).toEqual([]);
							active = moved.active;
						}
						expect(seen.includes("add-controller")).toBe(kind === "without");
						await h.ok("/finish", { key });
						for (const [, name] of Object.values(guide.files)) {
							expect(
								await h.text(
									`src/main/java/frc/robot/subsystems/${vars.package}/${words(name)}`,
								),
							).not.toContain("GUIDE");
						}
						expect((await h.guides()).started).toEqual([]);
						// For trying the finished code in a real build.
						const out = Bun.env.GUIDE_TEST_OUTPUT;
						if (out && kind === "with") {
							for (const [, name] of Object.values(guide.files)) {
								const path = `src/main/java/frc/robot/subsystems/${vars.package}/${words(name)}`;
								await mkdir(dirname(join(out, path)), { recursive: true });
								await writeFile(join(out, path), await h.text(path));
							}
						}
					},
					{ robot },
				);
				// Dozens of steps, each running scripts.
			}, 60_000);
		}
	});
}

describe("guides", () => {
	test("starting one adds its files on a new branch on GitHub", async () => {
		await withGuides(async (h) => {
			const { active, notice } = await h.ok("/start", start);
			expect(active).toMatchObject({ key, name: "Coral Arm", index: 0 });
			expect(notice).toContain("work/AdaL/coral-arm");
			expect(await h.branches()).toContain("work/AdaL/coral-arm");
			expect(
				await h.show("work/AdaL/coral-arm", `${ARM}/CoralArmConstants.java`),
			).toContain("package frc.robot.subsystems.coralarm;");
			expect(JSON.stringify(active)).not.toContain("answer");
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
			expect((await h.guides()).active?.name).toBe("Coral Arm");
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
				expect((await h.post("/start", { guide: "arm", name })).status).toBe(
					400,
				);
			}
			await rm(join(h.project, "vendordeps"), { recursive: true });
			expect((await h.guides()).blocked).toContain("AdvantageKit");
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
	const number = (source: string, extra = {}) =>
		runCheck(
			{ kind: "number", file: "f", name: "kX", min: 1, max: 100, ...extra },
			{ files: new Map([["f", source]]), pathOf: (f) => f, running: false },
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
				running: false,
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
		expect(canId("31", "// new SparkMax(31, x)")).toBeNull();
		expect(canId("0", "")).toContain("still 0");
		expect(canId("63", "")).toContain("1 to 62");
	});

	test("comments don't count, and strings aren't comments", () => {
		expect(stripComments('a("//b"); // c')).toContain('a("//b");');
		expect(constantExpression('x = "k"; /* kX = 1; */ kX = 2;', "kX")).toBe(
			"2",
		);
	});
});
