import type {
	TeamCheckRunning,
	TeamCheckStatus,
	WorkspaceId,
} from "@frc-coderunner/contracts";
import { getLogger } from "../logging";
import type {
	WorkspaceRuntimeCommand,
	WorkspaceRuntimeProvider,
} from "../runtime";
import type { AuthContext } from "../storage";
import { type CheckOutput, couldNotCheck, readOutput } from "./output";
import {
	FINGERPRINT_SCRIPT,
	OPEN_SCRIPT,
	PREPARE_SCRIPT,
	RESULT_SCRIPT,
	RUN_SCRIPT,
	STOP_SCRIPT,
} from "./scripts";

const log = getLogger("team-check");

/** One build needs most of two cores, so more at once only makes all slower. */
const MAX_AT_ONCE = 2;
const MAX_OUTPUT = 65_536;
const PROJECT = "/workspace/project";
const PID_FILE = "/config/team-check.pid";

export class TeamCheckError extends Error {
	constructor(
		message: string,
		readonly status = 409,
	) {
		super(message);
		this.name = "TeamCheckError";
	}
}

export type TeamCheckDeps = {
	runtimeProvider: WorkspaceRuntimeProvider;
	audience: "admin" | "all";
	timeoutMs: number;
	isImporting(id: WorkspaceId): boolean;
	/** Stops a running simulation. True if there was one. */
	stopSimulation(id: WorkspaceId): boolean;
};

type Job = {
	id: WorkspaceId;
	phase: TeamCheckRunning["phase"];
	startedAt: string;
	stoppedSimulation: boolean;
	canceled: boolean;
	command: WorkspaceRuntimeCommand | null;
	/** Set once stopping has begun, so that it happens once. */
	stopping: Promise<void> | null;
	done: Promise<void>;
};

type Finished = CheckOutput & { finishedAt: string; fingerprint: string };

export class TeamCheck {
	private readonly jobs = new Map<WorkspaceId, Job>();
	private readonly finished = new Map<WorkspaceId, Finished>();
	private readonly waiting: Array<{ job: Job; go: () => void }> = [];
	private active = 0;

	constructor(private readonly deps: TeamCheckDeps) {}

	isEnabledFor(user: { role: string }): boolean {
		return this.deps.audience === "all" || user.role === "admin";
	}

	/** What the Check button shows. Never starts a stopped container. */
	async status(auth: AuthContext): Promise<TeamCheckStatus> {
		const { id } = auth.workspace;
		if (!this.isEnabledFor(auth.user) || this.deps.isImporting(id)) {
			return { state: "hidden" };
		}
		const job = this.jobs.get(id);
		if (job) {
			return {
				state: "ready",
				running: {
					phase: job.phase,
					ahead: Math.max(
						0,
						this.waiting.findIndex((entry) => entry.job === job),
					),
					startedAt: job.startedAt,
					stoppedSimulation: job.stoppedSimulation,
				},
				last: null,
			};
		}
		const runtime = await this.deps.runtimeProvider.getWorkspaceStatus(id);
		if (runtime.state !== "running") return { state: "hidden" };
		const fingerprint = await this.fingerprint(id);
		if (!fingerprint) return { state: "hidden" };
		const last = this.finished.get(id);
		if (!last) return { state: "ready", running: null, last: null };
		const { fingerprint: checked, ...result } = last;
		return {
			state: "ready",
			running: null,
			last: { ...result, current: checked === fingerprint },
		};
	}

	async start(auth: AuthContext): Promise<void> {
		const { id } = auth.workspace;
		if (!this.isEnabledFor(auth.user)) {
			throw new TeamCheckError("Check isn't turned on for you yet.", 403);
		}
		if (this.deps.isImporting(id)) {
			throw new TeamCheckError(
				"Your project is still loading. Try again when it's open.",
			);
		}
		if (this.jobs.has(id)) return;
		const stoppedSimulation = this.deps.stopSimulation(id);
		const { promise, resolve } = Promise.withResolvers<void>();
		const job: Job = {
			id,
			phase: "waiting",
			startedAt: new Date().toISOString(),
			stoppedSimulation,
			canceled: false,
			command: null,
			stopping: null,
			done: promise,
		};
		this.jobs.set(id, job);
		this.finished.delete(id);
		void this.run(job)
			.catch((err) => {
				log.error("check threw", { workspaceId: id, err });
				return couldNotCheck(
					"CodeRunner couldn't run the check.",
					"Run it again. If it repeats, show this to a mentor.",
				);
			})
			.then((output) => {
				if (output && !job.canceled) {
					this.finished.set(id, {
						fingerprint: "",
						...output,
						finishedAt: new Date().toISOString(),
					});
					log.info("check finished", {
						workspaceId: id,
						result: output.result,
					});
				}
				this.jobs.delete(id);
				resolve();
			});
	}

	/**
	 * Cancels a check and resolves once nothing of it is left running. The
	 * simulation calls this too: its stop script would kill the check's robot
	 * program, and that would look like a crash in the student's code.
	 */
	async cancel(id: WorkspaceId): Promise<void> {
		const job = this.jobs.get(id);
		if (!job) return;
		job.canceled = true;
		const queued = this.waiting.findIndex((entry) => entry.job === job);
		if (queued >= 0) this.waiting.splice(queued, 1)[0]?.go();
		await this.stop(job);
		await job.done;
	}

	/** Shows the last result's first problem in the student's editor. */
	async open(auth: AuthContext): Promise<boolean> {
		const last = this.finished.get(auth.workspace.id);
		if (!this.isEnabledFor(auth.user) || !last?.file || !last.line) {
			return false;
		}
		const result = await this.exec(auth.workspace.id, OPEN_SCRIPT, [
			last.file,
			String(last.line),
		]);
		return result.exitCode === 0;
	}

	private async run(
		job: Job,
	): Promise<(CheckOutput & { fingerprint: string }) | null> {
		if (!(await this.takeSlot(job))) return null;
		try {
			if (job.canceled) return null;
			job.phase = "starting";
			const runtime = await this.deps.runtimeProvider.ensureWorkspaceRunning(
				job.id,
			);
			if (runtime.state !== "running") {
				throw new Error(runtime.error ?? "Workspace is not running.");
			}
			// Before the check, so that an edit during it makes the result stale.
			const fingerprint = await this.fingerprint(job.id);
			if (!fingerprint) {
				return {
					...couldNotCheck(
						"This project has no robot check.",
						"Ask a mentor to add the check script to it.",
					),
					fingerprint: "",
				};
			}
			await this.deps.runtimeProvider.exec(
				job.id,
				["bash", "-c", PREPARE_SCRIPT, "team-check", PROJECT],
				{ timeoutMs: 30_000 },
			);
			if (job.canceled) return null;
			return { ...(await this.runScript(job)), fingerprint };
		} finally {
			this.releaseSlot();
		}
	}

	private async runScript(job: Job): Promise<CheckOutput> {
		const command = this.deps.runtimeProvider.execStream(
			job.id,
			asStudent(RUN_SCRIPT, [PID_FILE]),
		);
		job.command = command;
		let timedOut = false;
		const timer = setTimeout(() => {
			timedOut = true;
			void this.stop(job);
		}, this.deps.timeoutMs);
		try {
			const [stdout, , exit] = await Promise.all([
				collect(command.stdout, (text) => {
					if (text.includes("Starting the robot program")) {
						job.phase = "simulating";
					} else if (text.includes("Building and testing")) {
						job.phase = "building";
					}
				}),
				collect(command.stderr, () => {}),
				command.exited,
			]);
			if (timedOut) {
				return couldNotCheck(
					`The check took longer than ${Math.round(this.deps.timeoutMs / 60_000)} minutes, so it was stopped.`,
					"Run it again. If it repeats, show this to a mentor.",
				);
			}
			const file = await this.exec(job.id, RESULT_SCRIPT, [PID_FILE]);
			return readOutput(exit.code, file.stdout, stdout);
		} finally {
			clearTimeout(timer);
			job.command = null;
		}
	}

	private stop(job: Job): Promise<void> {
		if (!job.command) return Promise.resolve();
		const { command } = job;
		job.stopping ??= this.exec(job.id, STOP_SCRIPT, [PID_FILE], 30_000)
			.then(() => {})
			.catch((err) =>
				log.warn("stopping a check failed", { workspaceId: job.id, err }),
			)
			.finally(() => command.kill("SIGTERM"));
		return job.stopping;
	}

	/** False when the check was canceled while it waited. */
	private async takeSlot(job: Job): Promise<boolean> {
		if (this.active < MAX_AT_ONCE) {
			this.active += 1;
			return true;
		}
		await new Promise<void>((go) => this.waiting.push({ job, go }));
		return !job.canceled;
	}

	/** Hands the slot straight to the next in line, so nobody can jump in. */
	private releaseSlot(): void {
		const next = this.waiting.shift();
		if (next) next.go();
		else this.active -= 1;
	}

	private async fingerprint(id: WorkspaceId): Promise<string> {
		return (await this.exec(id, FINGERPRINT_SCRIPT, [])).stdout.trim();
	}

	private exec(
		id: WorkspaceId,
		script: string,
		args: string[],
		timeoutMs = 20_000,
	) {
		return this.deps.runtimeProvider.exec(id, asStudent(script, args), {
			timeoutMs,
		});
	}
}

/** `docker exec` enters as root; act as the student instead. */
function asStudent(script: string, args: string[]): string[] {
	return [
		"/command/s6-setuidgid",
		"abc",
		"bash",
		"-c",
		script,
		"team-check",
		PROJECT,
		...args,
	];
}

async function collect(
	stream: ReadableStream<Uint8Array> | null,
	onText: (soFar: string) => void,
): Promise<string> {
	let text = "";
	if (!stream) return text;
	const decoder = new TextDecoder();
	for await (const chunk of stream) {
		if (text.length > MAX_OUTPUT) continue; // Keep draining, or it blocks.
		text += decoder.decode(chunk, { stream: true });
		onText(text);
	}
	return text;
}
