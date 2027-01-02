import { mkdir, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { getLogger } from "../logging";
import { TeamSaveError } from "./errors";
import type { RepoRef } from "./names";

const log = getLogger("team-save");
const NETWORK_TIMEOUT_MS = 60_000;
const LOCAL_TIMEOUT_MS = 30_000;

type GitResult = { exitCode: number; stdout: string; stderr: string };

export type BranchTip = {
	branch: string;
	commit: string;
	author: string;
	at: string;
};

export type PushOutcome = "pushed" | "diverged";

export type CommitInfo = {
	id: string;
	tree: string;
	at: string;
	subject: string;
	/** From an autosave's message; null on ordinary commits. */
	branch: string | null;
	base: string | null;
	/** Changed from the first parent. */
	files: string[];
};

const LOG_FORMAT =
	"--format=%x1e%H%x1f%T%x1f%cI%x1f%s%x1f%(trailers:key=CodeRunner-Branch,valueonly,separator=%x2C)%x1f%(trailers:key=CodeRunner-Base,valueonly,separator=%x2C)%x1f";
/** Runs of snapshots kept per workspace, for History. */
const MAX_CHAINS = 30;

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

	async create(): Promise<void> {
		await mkdir(this.root, { recursive: true, mode: 0o700 });
		await this.must(["init", "-q", "--bare", this.dir], { cwd: this.root });
	}

	/** Bring the mirror up to date and return GitHub's branch → commit map. */
	async refresh(): Promise<Map<string, string>> {
		await this.create();
		await this.network([
			...["fetch", "-q", "--prune", "--no-tags", this.url()],
			"+refs/heads/*:refs/remotes/origin/*",
		]);
		return this.branches();
	}

	/** GitHub's branches as of the last refresh. */
	async branches(): Promise<Map<string, string>> {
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

	/** Every branch with who changed it last and when, newest first. */
	async branchTips(): Promise<BranchTip[]> {
		const refs = await this.must([
			"for-each-ref",
			"--sort=-committerdate",
			"--format=%(refname:strip=3)%00%(objectname)%00%(authorname)%00%(committerdate:iso-strict)",
			"refs/remotes/origin",
		]);
		return refs
			.split("\n")
			.filter(Boolean)
			.map((line) => {
				const [branch, commit, author, at] = line.split("\0");
				return {
					branch: branch!,
					commit: commit!,
					author: author!,
					at: new Date(at!).toISOString(),
				};
			});
	}

	/** The text files directly in one folder of a commit, by path. */
	async folder(commit: string, folder: string): Promise<Map<string, string>> {
		const names = await this.must([
			...["ls-tree", "--name-only", commit, `${folder}/`],
		]);
		const files = new Map<string, string>();
		for (const path of names.split("\n").filter(Boolean)) {
			files.set(path, await this.must(["show", `${commit}:${path}`]));
		}
		return files;
	}

	/** Point a mirror ref at a commit so it is kept. */
	async keep(ref: string, commit: string): Promise<void> {
		await this.must(["update-ref", ref, commit]);
	}

	/** Whether the mirror has the commits a bundle builds on. */
	async canReceive(workspaceId: string, bundle: Uint8Array): Promise<boolean> {
		return this.withBundle(workspaceId, bundle, async (file) => {
			const result = await this.git(["bundle", "verify", "-q", file]);
			return result.exitCode === 0;
		});
	}

	/** Take a student's commits from a bundle; returns the ref's new commit. */
	async receive(
		workspaceId: string,
		from: string,
		to: string,
		bundle: Uint8Array,
	): Promise<string> {
		return this.withBundle(workspaceId, bundle, async (file) => {
			const result = await this.git([
				...["-c", "transfer.fsckObjects=true", "fetch", "-q", "--no-tags"],
				...[file, `+${from}:${to}`],
			]);
			if (result.exitCode !== 0) {
				log.error("bundle rejected", { workspaceId, stderr: result.stderr });
				throw new TeamSaveError(
					"Couldn't read this project's Git history. Your files are still here. Tell a mentor before switching projects.",
					500,
				);
			}
			return this.must(["rev-parse", "--verify", `${to}^{commit}`]);
		});
	}

	private async withBundle<T>(
		workspaceId: string,
		bundle: Uint8Array,
		use: (file: string) => Promise<T>,
	): Promise<T> {
		const file = join(this.root, `${workspaceId}.bundle`);
		try {
			await writeFile(file, bundle, { mode: 0o600 });
			return await use(file);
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
		throw rejection(output) ?? unreachable();
	}

	/**
	 * Replace an autosave branch, but only if GitHub still has `expected` there
	 * (null: no such branch). Anything else is work we don't know about.
	 */
	async pushAutosave(
		commit: string,
		branch: string,
		expected: string | null,
	): Promise<"pushed" | "stale"> {
		const ref = `refs/heads/${branch}`;
		const result = await this.git(
			[
				...[
					"push",
					"--porcelain",
					`--force-with-lease=${ref}:${expected ?? ""}`,
				],
				...[this.url(), `${commit}:${ref}`],
			],
			{ timeoutMs: NETWORK_TIMEOUT_MS, token: await this.token() },
		);
		if (result.exitCode === 0) return "pushed";
		const output = `${result.stdout}\n${result.stderr}`;
		if (/\(stale info\)|\(fetch first\)|cannot lock ref/u.test(output)) {
			return "stale";
		}
		log.error("autosave push failed", { branch, output });
		throw rejection(output) ?? unreachable();
	}

	/** Delete an autosave branch, only if it still holds `expected`. */
	async deleteAutosave(branch: string, expected: string): Promise<void> {
		const ref = `refs/heads/${branch}`;
		const result = await this.git(
			["push", `--force-with-lease=${ref}:${expected}`, this.url(), `:${ref}`],
			{ timeoutMs: NETWORK_TIMEOUT_MS, token: await this.token() },
		);
		if (result.exitCode !== 0) {
			log.warn("autosave not deleted", { branch, stderr: result.stderr });
		}
	}

	/** Mirror ref for a workspace's run of snapshots. */
	chainRef(workspaceId: string, chain: string): string {
		return `refs/coderunner/autosaves/${workspaceId}/${chain}`;
	}

	/** Chain names sort by age; drop the oldest beyond the limit. */
	async pruneChains(workspaceId: string): Promise<void> {
		const refs = await this.chains(workspaceId);
		for (const ref of refs.slice(0, Math.max(0, refs.length - MAX_CHAINS))) {
			await this.must(["update-ref", "-d", ref]);
		}
	}

	async chains(workspaceId: string): Promise<string[]> {
		const out = await this.must([
			"for-each-ref",
			"--format=%(refname)",
			"--sort=refname",
			`refs/coderunner/autosaves/${workspaceId}`,
		]);
		return out ? out.split("\n") : [];
	}

	/** Newest first along first parents. `args` are revisions, not user text. */
	async log(args: string[]): Promise<CommitInfo[]> {
		const out = await this.must([
			...["-c", "core.quotePath=false", "log", "--first-parent"],
			...["--diff-merges=first-parent", "--name-only", "--date-order"],
			LOG_FORMAT,
			...args,
			"--",
		]);
		return out
			.split("\x1e")
			.slice(1)
			.map((record) => {
				const [id, tree, at, subject, branch, base, names] =
					record.split("\x1f");
				return {
					id: id!,
					tree: tree!,
					at: new Date(at!).toISOString(),
					subject: subject!,
					branch: branch || null,
					base: base || null,
					files: names!.split("\n").filter(Boolean),
				};
			});
	}

	async changedFiles(from: string, to: string): Promise<number> {
		const out = await this.must(["diff", "--name-only", from, to]);
		return out ? out.split("\n").length : 0;
	}

	/** Where two commits' histories split, or null if they share none. */
	async mergeBase(a: string, b: string): Promise<string | null> {
		const result = await this.git(["merge-base", a, b]);
		return result.exitCode === 0 ? result.stdout.trim() : null;
	}

	async refreshIfPossible(): Promise<void> {
		await this.refresh().catch((error) =>
			log.warn("using the last copy from GitHub", { err: error }),
		);
	}

	/**
	 * A bundle of one commit's files with no history, as refs/coderunner/restore.
	 * A workspace is a shallow clone, so it may lack the commits behind it.
	 */
	async filesBundle(workspaceId: string, commit: string): Promise<Uint8Array> {
		const ident = ["-c", "user.name=CodeRunner", "-c", "user.email=noreply"];
		const orphan = await this.must([
			...[...ident, "commit-tree", `${commit}^{tree}`, "-m", "Restore"],
		]);
		const file = join(this.root, `${workspaceId}.restore`);
		const ref = "refs/coderunner/restore";
		try {
			await this.must(["update-ref", ref, orphan]);
			await this.must(["bundle", "create", "-q", file, ref]);
			return await Bun.file(file).bytes();
		} finally {
			await this.must(["update-ref", "-d", ref]);
			await rm(file, { force: true });
		}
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

/** A refusal by GitHub that trying again won't fix. */
function rejection(output: string): TeamSaveError | null {
	if (/workflows? .*permission|without `workflows?`/iu.test(output)) {
		return new TeamSaveError(
			"This save changes a file in .github/workflows, which only a mentor can push. Undo that change, or ask a mentor. Nothing is lost.",
		);
	}
	if (/GH013|push protection|protected branch|rule violations/iu.test(output)) {
		return new TeamSaveError(
			"GitHub's rules blocked this save, for example because a file contains a password or key. Ask a mentor. Nothing is lost.",
		);
	}
	return null;
}

function unreachable(): TeamSaveError {
	return new TeamSaveError(
		"Couldn't get your work to GitHub. It's still saved here; press Save again in a minute.",
		503,
	);
}
