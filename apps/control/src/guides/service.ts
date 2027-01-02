import {
	type ActiveGuide,
	askedOptions,
	type GuideResponse,
	type GuidesStatus,
	guideStateSchema,
	type GuideState as State,
	type StepDefinition,
	type WorkspaceId,
} from "@frc-coderunner/contracts";
import { getLogger } from "../logging";
import type { AuthContext } from "../storage";
import type { TeamSave } from "../team-save";
import { runCheck, type SimState } from "./checks";
import { choose, type GuideDefinition } from "./definition";
import { GuideError } from "./errors";
import { className, fill, type GuideVars, guideVars } from "./names";
import { type GuideWorkspace, NEWEST, type ProjectFiles } from "./workspace";

const log = getLogger("guides");
const ROBOT = "src/main/java/frc/robot/RobotContainer.java";
const MARKER_LINE = /^[ \t]*\/\/ GUIDE: [\w-]+[ \t]*\r?\n/gmu;

type Loaded = {
	key: string;
	state: State;
	guide: GuideDefinition;
	steps: StepDefinition[];
	index: number;
};

type Result = Omit<GuideResponse, "ok">;

export type GuidesDeps = {
	guides: GuideDefinition[];
	audience: "off" | "admin" | "all";
	workspace: GuideWorkspace;
	isImporting: (id: WorkspaceId) => boolean;
	/** `startedAt` is in milliseconds. */
	simState: (id: WorkspaceId) => Pick<
		SimState,
		"running" | "enabled" | "controllerPort"
	> & {
		startedAt: number | null;
	};
	teamSave: TeamSave | null;
	/** How many times to look for the editor's answer, 0.2 seconds apart. */
	saveTries?: number | undefined;
	/** The same, for showing a line. */
	showTries?: number | undefined;
};

export class Guides {
	private jumps = 0;
	private readonly busy = new Set<WorkspaceId>();

	constructor(private readonly deps: GuidesDeps) {}

	/** Never starts a stopped container. */
	async status(auth: AuthContext): Promise<GuidesStatus> {
		const { guides, workspace } = this.deps;
		if (!this.isEnabledFor(auth.user) || guides.length === 0) {
			return { state: "hidden" };
		}
		const { id } = auth.workspace;
		const reachable =
			!this.deps.isImporting(id) && (await workspace.isRunning(id));
		const files: ProjectFiles = reachable
			? await workspace.read(id)
			: new Map();
		const ready: Extract<GuidesStatus, { state: "ready" }> = {
			state: "ready",
			guides: guides.map(
				({
					id,
					title,
					description,
					example,
					asksName,
					needs,
					options,
					libraries,
				}) => ({
					id,
					title,
					description,
					example,
					asksName,
					needs,
					blocked: missingLibrary(files, libraries),
					options: options.map((option) => ({
						id: option.id,
						label: option.label,
						help: option.help ?? null,
						when: option.when ?? {},
						choices: option.choices.map(({ id, label, note }) => ({
							id,
							label,
							note: note ?? null,
						})),
					})),
				}),
			),
			blocked: null,
			started: [],
			active: null,
		};
		if (!reachable) {
			return { ...ready, blocked: "Your workspace is starting." };
		}
		const started = this.started(files);
		const open = started.find(({ state }) => state.open);
		return {
			...ready,
			blocked: blockedReason(files),
			started: started.map(({ key, guide, state, steps, index }) => ({
				key,
				title: guide.title,
				name: state.name,
				index,
				total: steps.length,
			})),
			active: open ? view(open) : null,
		};
	}

	/** The guide a project's files are in the middle of: the open one first. */
	inProgress(
		files: ProjectFiles,
	): { title: string; name: string; index: number; total: number } | null {
		const started = this.started(files);
		const found = started.find(({ state }) => state.open) ?? started[0];
		return found
			? {
					title: found.guide.title,
					name: found.state.name,
					index: found.index,
					total: found.steps.length,
				}
			: null;
	}

	start(
		auth: AuthContext,
		guideId: string,
		asked: string,
		choices: Record<string, string> = {},
	): Promise<Result> {
		return this.exclusive(auth, async (id) => {
			const guide = this.deps.guides.find((each) => each.id === guideId);
			if (!guide) throw new GuideError("That guide doesn't exist.", 404);
			const name = guide.asksName ? asked : guide.example;
			const cls = className(name);
			if (!cls) {
				throw new GuideError(
					"Start the name with a letter, and use only letters, numbers, and dashes.",
					400,
				);
			}
			const files = await this.deps.workspace.read(id);
			const blocked =
				blockedReason(files) ?? missingLibrary(files, guide.libraries);
			if (blocked) throw new GuideError(blocked);
			const vars = guideVars(name, cls, {
				...chosenWords(guide, choices),
				...freeSlot(guide, files.get(ROBOT) ?? ""),
			});
			const folder = `src/main/java/frc/robot/subsystems/${vars.package}/`;
			const taken = [...files.keys()].some(
				(path) =>
					path.toLowerCase().startsWith(folder) ||
					path.endsWith(`/${cls}.java`),
			);
			if (taken) {
				throw new GuideError(
					guide.asksName
						? `This project already has a ${cls}. Pick another name.`
						: `This project already has a ${cls}, and a robot only needs one.`,
				);
			}
			const steps = stepsFor(guide, vars);
			const key = `${guide.id}-${vars.package}`;
			const state: State = {
				guide: guide.id,
				name,
				step: steps[0]?.id ?? "",
				open: true,
				vars,
			};
			const added: ProjectFiles = new Map([
				...Object.entries(guide.files).map(
					([file, [, target]]): [string, string] => [
						folder + fill(target, vars),
						fill(choose(guide.templates[file] ?? "", vars), vars),
					],
				),
				[statePath(key), serialize(state)],
			]);
			const clash = await this.deps.workspace.add(id, added);
			if (clash) throw new GuideError(`\`${clash}\` is already there.`);
			await this.closeOthers(id, files, key);
			const notice = await this.saveBranch(auth, name);
			const loaded = { key, state, guide, steps, index: 0 };
			const shown = await this.jump(id, loaded, new Map([...files, ...added]));
			return { ...result(loaded), notice, editorLost: !shown };
		});
	}

	/** Moves a guide on, back, or (`here`) opens it and points at its code again. */
	go(
		auth: AuthContext,
		key: string,
		to: "next" | "back" | "here",
		skip = false,
	): Promise<Result> {
		return this.exclusive(auth, async (id) => {
			let files = await this.deps.workspace.read(id);
			const current = this.find(files, key);
			if (to === "next" && !skip) {
				let problems = this.problems(id, current, files);
				// The editor may not have written the latest typing to disk yet. Ask
				// twice, because one busy with an earlier save can answer too soon.
				for (let asked = 0; asked < 2 && problems.length > 0; asked += 1) {
					await this.deps.workspace.saveEditor(id, this.deps.saveTries ?? 25);
					files = await this.deps.workspace.read(id);
					problems = this.problems(id, current, files);
				}
				if (problems.length > 0) {
					return { ...result(current), problems };
				}
			}
			const last = current.steps.length - 1;
			const offset = to === "next" ? 1 : to === "back" ? -1 : 0;
			const index = Math.min(Math.max(current.index + offset, 0), last);
			const moved = this.at(current, index);
			if (moved.state.step !== current.state.step || !current.state.open) {
				await this.deps.workspace.replace(
					id,
					new Map([[statePath(key), serialize(moved.state)]]),
				);
				await this.closeOthers(id, files, key);
			}
			const shown = await this.jump(id, moved, files);
			return { ...result(moved), editorLost: !shown };
		});
	}

	/** Puts the guide away; it can be picked up again from the first window. */
	close(auth: AuthContext, key: string): Promise<Result> {
		return this.exclusive(auth, async (id) => {
			const { state } = this.find(await this.deps.workspace.read(id), key);
			await this.deps.workspace.replace(
				id,
				new Map([[statePath(key), serialize({ ...state, open: false })]]),
			);
			return CLOSED;
		});
	}

	/** Takes the guide's marker comments and its own file out of the project. */
	finish(auth: AuthContext, key: string): Promise<Result> {
		return this.exclusive(auth, async (id) => {
			const files = await this.deps.workspace.read(id);
			const { guide, state } = this.find(files, key);
			const cleaned: ProjectFiles = new Map();
			for (const file of Object.keys(guide.files)) {
				const path = pathOf(guide, state.vars, file);
				const text = files.get(path);
				const without = text?.replace(MARKER_LINE, "");
				if (without !== undefined && without !== text)
					cleaned.set(path, without);
			}
			if (cleaned.size > 0) await this.deps.workspace.replace(id, cleaned);
			await this.deps.workspace.remove(id, statePath(key));
			return CLOSED;
		});
	}

	private isEnabledFor(user: { role: string }): boolean {
		const { audience } = this.deps;
		return (
			audience === "all" || (audience === "admin" && user.role === "admin")
		);
	}

	private async exclusive(
		auth: AuthContext,
		work: (id: WorkspaceId) => Promise<Result>,
	): Promise<Result> {
		if (!this.isEnabledFor(auth.user)) {
			throw new GuideError("Guides aren't turned on for you yet.", 403);
		}
		const { id } = auth.workspace;
		if (this.deps.isImporting(id)) {
			throw new GuideError("Wait for the project to finish loading.");
		}
		if (!(await this.deps.workspace.isRunning(id))) {
			throw new GuideError("Your workspace is still starting. Try again.", 503);
		}
		if (this.busy.has(id)) throw new GuideError("Still working on that.");
		this.busy.add(id);
		try {
			return await work(id);
		} finally {
			this.busy.delete(id);
		}
	}

	private problems(
		id: WorkspaceId,
		{ guide, state, steps, index }: Loaded,
		files: ProjectFiles,
	): string[] {
		const checks = steps[index]?.checks ?? [];
		const { startedAt, ...state_ } = this.deps.simState(id);
		const newest = Number(files.get(NEWEST) ?? 0) * 1_000;
		const sim: SimState = {
			...state_,
			outdated: startedAt !== null && newest > startedAt,
			wantedPort: Number(state.vars.port ?? 0),
		};
		return checks.flatMap(
			(check) =>
				runCheck(check, {
					files,
					pathOf: (file) => pathOf(guide, state.vars, file),
					sim,
				}) ?? [],
		);
	}

	private started(files: ProjectFiles): Loaded[] {
		const found: Loaded[] = [];
		for (const [path, text] of files) {
			const key = /^\.guides\/([a-z0-9-]{1,80})\.json$/u.exec(path)?.[1];
			if (!key) continue;
			try {
				const state = guideStateSchema.parse(JSON.parse(text));
				const guide = this.deps.guides.find(({ id }) => id === state.guide);
				if (!guide) continue;
				const steps = stepsFor(guide, state.vars);
				const index = Math.max(
					steps.findIndex(({ id }) => id === state.step),
					0,
				);
				found.push({ key, state, guide, steps, index });
			} catch {
				// Edited by hand, or from another version. Leave it alone.
			}
		}
		return found;
	}

	private find(files: ProjectFiles, key: string): Loaded {
		const found = this.started(files).find((each) => each.key === key);
		if (!found) {
			throw new GuideError("That guide isn't in this project any more.", 404);
		}
		return found;
	}

	private at(loaded: Loaded, index: number): Loaded {
		const step = loaded.steps[index]?.id ?? loaded.state.step;
		return { ...loaded, index, state: { ...loaded.state, step, open: true } };
	}

	private async closeOthers(
		id: WorkspaceId,
		files: ProjectFiles,
		key: string,
	): Promise<void> {
		const others = this.started(files).filter(
			(each) => each.key !== key && each.state.open,
		);
		if (others.length === 0) return;
		await this.deps.workspace.replace(
			id,
			new Map(
				others.map((each) => [
					statePath(each.key),
					serialize({ ...each.state, open: false }),
				]),
			),
		);
	}

	/** The first Save makes the student's branch, named after the subsystem. */
	private async saveBranch(
		auth: AuthContext,
		name: string,
	): Promise<string | null> {
		const { teamSave } = this.deps;
		const status = (await teamSave?.status(auth)) ?? { state: "hidden" };
		if (!teamSave || status.state !== "ready") {
			return "Your files were added, but this project isn't saved to GitHub.";
		}
		try {
			const saved = await teamSave.save(auth, {
				topic: name,
				note: `Start the ${name} guide`,
			});
			return saved.branch ? `Saved on your branch ${saved.branch}.` : null;
		} catch (error) {
			const reason = error instanceof Error ? error.message : "";
			return `Your files were added, but saving didn't work. ${reason} Press Save to try again.`;
		}
	}

	/** False if the code window didn't react. */
	private async jump(
		id: WorkspaceId,
		{ guide, state, steps, index }: Loaded,
		files: ProjectFiles,
	): Promise<boolean> {
		const step = steps[index];
		if (!step?.file) return true;
		const path = pathOf(guide, state.vars, step.file);
		this.jumps += 1;
		try {
			return await this.deps.workspace.jump(
				id,
				`${Date.now()}-${this.jumps}`,
				{ file: path, ...jumpTarget(step, files.get(path) ?? "") },
				this.deps.showTries ?? 20,
			);
		} catch (err) {
			// The panel still names the file, so the student can open it.
			log.warn("guide jump failed", { workspaceId: id, err });
			return false;
		}
	}
}

const CLOSED: Result = {
	active: null,
	problems: [],
	notice: null,
	editorLost: false,
};

function result(loaded: Loaded): Result {
	return { ...CLOSED, active: view(loaded) };
}

/** The words of each choice on the setup form, and the choices themselves. */
function chosenWords(
	guide: GuideDefinition,
	choices: Record<string, string>,
): Record<string, string> {
	const words: Record<string, string> = {};
	for (const option of askedOptions(guide.options, choices)) {
		const picked = option.choices.find(({ id }) => id === choices[option.id]);
		if (!picked) {
			throw new GuideError(`Choose an answer for "${option.label}".`, 400);
		}
		Object.assign(words, picked.words, { [option.id]: picked.id });
	}
	return words;
}

/** The first of the guide's places in RobotContainer with nothing in it yet. */
function freeSlot(
	guide: GuideDefinition,
	robot: string,
): Record<string, string> {
	const lines = robot.split("\n").map((line) => line.trim());
	for (const { id, words } of guide.slots) {
		const at = lines.indexOf(`// SLOT: ${id} subsystem`);
		const next = lines.slice(at + 1).find((line) => line !== "") ?? "";
		if (at >= 0 && /^(?:\/\/|\/\*|public RobotContainer)/u.test(next)) {
			return { ...words, slot: id };
		}
	}
	throw new GuideError(
		`There's no free place left for another ${guide.title.toLowerCase()} in RobotContainer. Ask a mentor to add one.`,
	);
}

/**
 * Where to point. A step that asks for a value selects the old one, so typing
 * replaces it even when it's off the side of a narrow editor.
 */
export function jumpTarget(
	step: StepDefinition,
	source: string,
): { line: number; select?: [number, number] } {
	const check = step.checks[0];
	if (
		(step.type === "fill" || step.type === "tune") &&
		(check?.kind === "number" ||
			check?.kind === "canId" ||
			check?.kind === "digitalPort")
	) {
		const pattern = new RegExp(`\\b${check.name}\\s*=\\s*([^;]*);`, "u");
		for (const [line, text] of source.split("\n").entries()) {
			const match = pattern.exec(text);
			if (!match?.[1]) continue;
			const end = match.index + match[0].length - 1;
			return { line, select: [end - match[1].length, end] };
		}
	}
	return { line: targetLine(step, source) };
}

/** Zero-based line to show, or 0 if the student has removed the place. */
export function targetLine(step: StepDefinition, source: string): number {
	const lines = source.split("\n");
	if (step.find) {
		const pattern = new RegExp(step.find, "u");
		return Math.max(
			lines.findIndex((line) => pattern.test(line)),
			0,
		);
	}
	const marker = lines.findIndex(
		(line) => line.trim() === `// GUIDE: ${step.marker}`,
	);
	if (!step.line) return Math.max(marker, 0);
	const wanted = step.line;
	const below = lines.findIndex(
		(line, index) => index > marker && line.includes(wanted),
	);
	return Math.max(below, marker, 0);
}

function blockedReason(files: ProjectFiles): string | null {
	if (!files.has(ROBOT)) {
		return "Open your team's robot project first. Guides add to it.";
	}
	if (!files.get(ROBOT)?.includes("// SLOT: ")) {
		return "Guides need a project made from the team's 2026 starting project. Its RobotContainer has SLOT lines that say where each part goes.";
	}
	return missingLibrary(
		files,
		["REVLib", "AdvantageKit"].map((name) => ({ name, file: name })),
		"Guides need",
	);
}

/** The first library the project lacks, as a sentence. */
export function missingLibrary(
	files: ProjectFiles,
	libraries: GuideDefinition["libraries"],
	who = "This guide needs",
): string | null {
	const missing = libraries.find(({ file }) => !hasLibrary(files, file));
	return missing
		? `${who} the ${missing.name} library, which this project doesn't have. Ask a mentor for the newest starting project.`
		: null;
}

function hasLibrary(files: ProjectFiles, library: string): boolean {
	return [...files.keys()].some((path) =>
		path.startsWith(`vendordeps/${library}`),
	);
}

function stepsFor(guide: GuideDefinition, vars: GuideVars): StepDefinition[] {
	let section = "";
	return guide.steps
		.map((step) => {
			section = step.section ?? section;
			return { ...step, section };
		})
		.filter((step) =>
			Object.entries(step.when ?? {}).every(
				([option, choice]) => vars[option] === choice,
			),
		)
		.map((step) => fillStep(step, vars));
}

/** Fills the `{{words}}` in every piece of text in a step. */
function fillStep(step: StepDefinition, vars: GuideVars): StepDefinition {
	const deep = (value: unknown): unknown =>
		typeof value === "string"
			? fill(value, vars)
			: Array.isArray(value)
				? value.map(deep)
				: value && typeof value === "object"
					? Object.fromEntries(
							Object.entries(value).map(([key, each]) => [key, deep(each)]),
						)
					: value;
	return deep(step) as StepDefinition;
}

function pathOf(guide: GuideDefinition, vars: GuideVars, file: string): string {
	if (file === "robot") return ROBOT;
	const target = guide.files[file]?.[1];
	if (!target) throw new Error(`Guide ${guide.id} has no file ${file}`);
	return `src/main/java/frc/robot/subsystems/${vars.package}/${fill(target, vars)}`;
}

function statePath(key: string): string {
	return `.guides/${key}.json`;
}

function serialize(state: State): string {
	return `${JSON.stringify(state, null, 2)}\n`;
}

function view({ key, state, guide, steps, index }: Loaded): ActiveGuide {
	const step = steps[index];
	if (!step) throw new GuideError("This guide has no steps.", 500);
	return {
		key,
		title: guide.title,
		name: state.name,
		index,
		total: steps.length,
		step: {
			id: step.id,
			section: step.section ?? "",
			title: step.title,
			type: step.type,
			text: step.text,
			action: step.action,
			show: step.show ?? null,
			hint: step.hint ?? null,
			warning: step.warning ?? null,
			done: step.done ?? null,
			file: step.file
				? (pathOf(guide, state.vars, step.file).split("/").at(-1) ?? null)
				: null,
			checked: step.checks.length > 0,
		},
	};
}
