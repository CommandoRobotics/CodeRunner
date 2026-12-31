import { mkdir, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { getLogger } from "../logging";
import { TeamSaveError } from "./errors";
import type { RepoRef } from "./names";

const log = getLogger("team-save");
const NETWORK_TIMEOUT_MS = 60_000;
const LOCAL_TIMEOUT_MS = 30_000;

type GitResult = { exitCode: number; stdout: string; stderr: string };

export type PushOutcome = "pushed" | "diverged";

/**
 * The control plane's own bare copy of a team repo. Student commits arrive as a
 * bundle, which is data only: nothing from a student's repository config, hooks,
 * or filters is ever read here. The GitHub token is used here and nowhere else.
 */
export class RepoMirror {
	private readonly dir: string;
	private queue: Promise<unknown> = Promise.resolve();

	constructor(
		private readonly root: string,
		private readonly repo: RepoRef,
		private readonly remoteBase: string,
		private readonly token: () => Promise<string>,
	) {
		this.dir = join(
			root,
			`${repo.owner}__${repo.repo}.git`.toLocaleLowerCase("en-US"),
		);
	}

	/** Run steps with the mirror to ourselves; git locks refs per repository. */
	exclusive<T>(work: () => Promise<T>): Promise<T> {
		const next = this.queue.then(work, work);
		this.queue = next.catch(() => {});
		return next;
	}

	/** Bring the mirror up to date and return GitHub's branch → commit map. */
	async refresh(): Promise<Map<string, string>> {
		await mkdir(this.root, { recursive: true, mode: 0o700 });
		await this.must(["init", "-q", "--bare", this.dir], { cwd: this.root });
		await this.network([
			"fetch",
			"-q",
			"--prune",
			"--no-tags",
			this.url(),
			"+refs/heads/*:refs/remotes/origin/*",
		]);
		const refs = await this.must([
			"for-each-ref",
			"--format=%(refname:strip=3) %(objectname)",
			"refs/remotes/origin",
		]);
		const branches = new Map<string, string>();
		for (const line of refs.split("\n")) {
			const [name, sha] = line.split(" ");
			if (name && sha) branches.set(name, sha);
		}
		return branches;
	}

	/** Take a student's commits from a bundle; returns the branch's new commit. */
	async receive(
		workspaceId: string,
		branch: string,
		bundle: Uint8Array,
	): Promise<string> {
		const file = join(this.root, `${workspaceId}.bundle`);
		const ref = `refs/coderunner/${workspaceId}/${branch}`;
		try {
			await writeFile(file, bundle, { mode: 0o600 });
			const result = await this.git([
				"-c",
				"transfer.fsckObjects=true",
				"fetch",
				"-q",
				"--no-tags",
				file,
				`+refs/heads/${branch}:${ref}`,
			]);
			if (result.exitCode !== 0) {
				log.error("bundle rejected", { workspaceId, stderr: result.stderr });
				throw new TeamSaveError(
					"Save couldn't read this project's Git history. Your files are still here. Tell a mentor before switching projects.",
					500,
				);
			}
			return await this.must(["rev-parse", "--verify", `${ref}^{commit}`]);
		} finally {
			await rm(file, { force: true });
		}
	}

	/** Whether the mirror already has a commit (nothing to hand over). */
	async has(commit: string): Promise<boolean> {
		const result = await this.git(["cat-file", "-e", `${commit}^{commit}`]);
		return result.exitCode === 0;
	}

	async isAncestor(older: string, newer: string): Promise<boolean> {
		const result = await this.git([
			"merge-base",
			"--is-ancestor",
			older,
			newer,
		]);
		return result.exitCode === 0;
	}

	/** Push one commit to one branch. Never forced. */
	async push(commit: string, branch: string): Promise<PushOutcome> {
		const result = await this.git(
			["push", "--porcelain", this.url(), `${commit}:refs/heads/${branch}`],
			{ timeoutMs: NETWORK_TIMEOUT_MS, token: await this.token() },
		);
		if (result.exitCode === 0) return "pushed";
		const output = `${result.stdout}\n${result.stderr}`;
		if (/\(fetch first\)|\(non-fast-forward\)/u.test(output)) return "diverged";
		log.error("push failed", { branch, output });
		if (/workflows? .*permission|without `workflows?`/iu.test(output)) {
			throw new TeamSaveError(
				"This save changes a file in .github/workflows, which only a mentor can push. Undo that change, or ask a mentor. Nothing is lost.",
			);
		}
		if (
			/GH013|push protection|protected branch|rule violations/iu.test(output)
		) {
			throw new TeamSaveError(
				"GitHub's rules blocked this save, for example because a file contains a password or key. Ask a mentor. Nothing is lost.",
			);
		}
		throw unreachable();
	}

	private url(): string {
		return `${this.remoteBase}/${this.repo.owner}/${this.repo.repo}.git`;
	}

	private async network(args: string[]): Promise<void> {
		const result = await this.git(args, {
			timeoutMs: NETWORK_TIMEOUT_MS,
			token: await this.token(),
		});
		if (result.exitCode !== 0) {
			log.error("fetch failed", { args, stderr: result.stderr });
			throw unreachable();
		}
	}

	private async must(
		args: string[],
		options: { cwd?: string } = {},
	): Promise<string> {
		const result = await this.git(args, options);
		if (result.exitCode !== 0) {
			log.error("git failed", { args, stderr: result.stderr });
			throw new TeamSaveError(
				"Save hit a problem on the server. Your files are still here. Tell a mentor.",
				500,
			);
		}
		return result.stdout.trim();
	}

	private async git(
		args: string[],
		options: { cwd?: string; timeoutMs?: number; token?: string } = {},
	): Promise<GitResult> {
		const config: Array<[string, string]> = [
			// Finish housekeeping before the next command instead of racing it.
			["gc.autoDetach", "false"],
			["maintenance.autoDetach", "false"],
		];
		if (options.token) {
			const basic = Buffer.from(`x-access-token:${options.token}`).toString(
				"base64",
			);
			// Through the environment: argv is visible in process listings.
			config.push([
				`http.${this.remoteBase}/.extraheader`,
				`Authorization: Basic ${basic}`,
			]);
		}
		const env: Record<string, string> = {
			...(Bun.env as Record<string, string>),
			LC_ALL: "C",
			GIT_TERMINAL_PROMPT: "0",
			GIT_CONFIG_NOSYSTEM: "1",
			GIT_CONFIG_GLOBAL: "/dev/null",
			GIT_CONFIG_COUNT: String(config.length),
		};
		config.forEach(([key, value], index) => {
			env[`GIT_CONFIG_KEY_${index}`] = key;
			env[`GIT_CONFIG_VALUE_${index}`] = value;
		});
		const subprocess = Bun.spawn(["git", ...args], {
			cwd: options.cwd ?? this.dir,
			env,
			stdin: "ignore",
			stdout: "pipe",
			stderr: "pipe",
			timeout: options.timeoutMs ?? LOCAL_TIMEOUT_MS,
		});
		const [stdout, stderr, exitCode] = await Promise.all([
			new Response(subprocess.stdout).text(),
			new Response(subprocess.stderr).text(),
			subprocess.exited,
		]);
		return { stdout, stderr: stderr.trim(), exitCode };
	}
}

function unreachable(): TeamSaveError {
	return new TeamSaveError(
		"Couldn't get your work to GitHub. It's still saved here; press Save again in a minute.",
		503,
	);
}
