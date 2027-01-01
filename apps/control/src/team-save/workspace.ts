import { rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { WorkspaceId } from "@frc-coderunner/contracts";
import { workspaceHomePath } from "../containers/metadata";
import { getLogger } from "../logging";
import type { ExecResult, WorkspaceRuntimeProvider } from "../runtime";
import type { WorkspaceRow } from "../storage";
import { NotTeamProjectError, TeamSaveError } from "./errors";
import { parseOrigin, type RepoRef } from "./names";
import {
	BUNDLE_SCRIPT,
	INSPECT_SCRIPT,
	parseOutput,
	type ScriptOutput,
} from "./scripts";

const log = getLogger("team-save");

export const MAX_FILE_BYTES = 50 * 1024 * 1024;
const MAX_BUNDLE_BYTES = 200 * 1024 * 1024;
const EXEC_TIMEOUT_MS = 60_000;

export type Project = {
	repo: RepoRef;
	branch: string | null;
	head: string;
	busy: boolean;
	/** Changed files, or commits GitHub doesn't have. */
	unsaved: boolean;
	localWorkBranches: string[];
	/** Snapshot this repository was last known to hold. */
	autosave: string | null;
};

/** Git in a student's container: runs the scripts and reads their answers. */
export class WorkspaceGit {
	constructor(private readonly runtimeProvider: WorkspaceRuntimeProvider) {}

	async ensureRunning(id: WorkspaceId): Promise<void> {
		const runtime = await this.runtimeProvider.ensureWorkspaceRunning(id);
		if (runtime.state !== "running") {
			throw new TeamSaveError(
				"Your workspace isn't running. Reload the page and try again.",
				503,
			);
		}
	}

	async isRunning(id: WorkspaceId): Promise<boolean> {
		return (
			(await this.runtimeProvider.getWorkspaceStatus(id)).state === "running"
		);
	}

	async inspect(id: WorkspaceId): Promise<Project> {
		const output = await this.run(id, "inspect", INSPECT_SCRIPT, []);
		const repo = parseOrigin(output.get("origin"));
		const head = output.get("head");
		if (output.get("repo") !== "1" || !repo || !head) {
			throw new NotTeamProjectError(
				"This project isn't a team repo from GitHub, so it can't be saved there.",
			);
		}
		return {
			repo,
			head,
			branch: output.get("branch"),
			busy: output.get("busy") === "1",
			unsaved:
				output.get("dirty") === "1" || Number(output.get("ahead") ?? 0) > 0,
			localWorkBranches: output.all("local"),
			autosave: output.get("autosave"),
		};
	}

	/** Run a step, retrying while the editor's own git holds the index. */
	async run(
		id: WorkspaceId,
		step: string,
		script: string,
		args: string[],
	): Promise<ScriptOutput> {
		let result = await this.exec(id, script, args);
		for (let n = 0; n < 4 && /index\.lock/u.test(result.stderr); n += 1) {
			await Bun.sleep(750);
			result = await this.exec(id, script, args);
		}
		if (result.exitCode !== 0) {
			log.error("workspace git step failed", {
				workspaceId: id,
				step,
				exitCode: result.exitCode,
				stderr: result.stderr,
			});
			throw new TeamSaveError(
				`Hit a Git problem in your workspace (${step}). Your files are still here. Try again, or tell a mentor.`,
				500,
			);
		}
		return parseOutput(result.stdout);
	}

	/** New commits on a ref, as a git bundle. */
	async bundle(id: WorkspaceId, ref: string): Promise<Uint8Array> {
		const command = this.runtimeProvider.execStream(
			id,
			this.command(BUNDLE_SCRIPT, [ref]),
			{ timeoutMs: EXEC_TIMEOUT_MS },
		);
		const stderr = command.stderr
			? new Response(command.stderr).text()
			: Promise.resolve("");
		const chunks: Uint8Array[] = [];
		let size = 0;
		for await (const chunk of command.stdout ?? []) {
			size += chunk.byteLength;
			if (size > MAX_BUNDLE_BYTES) {
				command.kill();
				throw new TeamSaveError(
					"Your changes are over 200 MB, which is too big to send to GitHub. Remove large files, or ask a mentor.",
				);
			}
			chunks.push(chunk);
		}
		const { code } = await command.exited;
		if (code !== 0) {
			log.error("bundle failed", { workspaceId: id, stderr: await stderr });
			throw new TeamSaveError(
				"Couldn't collect your changes. Your files are still here. Try again, or tell a mentor.",
				500,
			);
		}
		return Buffer.concat(chunks);
	}

	/** Lend the container a file for one step. */
	async withFile<T>(
		workspace: WorkspaceRow,
		contents: Uint8Array,
		use: (containerPath: string) => Promise<T>,
	): Promise<T> {
		const name = `.coderunner-${crypto.randomUUID()}`;
		// The student can write to this directory. A fresh name plus `wx` means a
		// planted link is never followed.
		const path = join(workspaceHomePath(workspace), name);
		await writeFile(path, contents, { flag: "wx", mode: 0o644 });
		try {
			return await use(`/config/${name}`);
		} finally {
			await rm(path, { force: true });
		}
	}

	private exec(
		id: WorkspaceId,
		script: string,
		args: string[],
	): Promise<ExecResult> {
		return this.runtimeProvider.exec(id, this.command(script, args), {
			timeoutMs: EXEC_TIMEOUT_MS,
		});
	}

	private command(script: string, args: string[]): string[] {
		return [
			// `docker exec` enters as root; run git as the student instead.
			"/command/s6-setuidgid",
			"abc",
			"bash",
			"-c",
			script,
			"team-save",
			"/workspace/project",
			...args,
		];
	}
}
