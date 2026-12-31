import { TeamSaveError } from "./errors";

const LOGIN_RE = /^[A-Za-z0-9][A-Za-z0-9_-]{0,48}$/u;
const TOPIC_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/u;

export type RepoRef = { owner: string; repo: string };

/** `owner/repo` of a GitHub HTTPS remote, or null for anything else. */
export function parseOrigin(origin: string | null): RepoRef | null {
	const match =
		/^https:\/\/github\.com\/([A-Za-z0-9-]+)\/([A-Za-z0-9_.-]+?)(?:\.git)?\/?$/u.exec(
			origin?.trim() ?? "",
		);
	const [, owner, repo] = match ?? [];
	if (!owner || !repo || repo === "." || repo === "..") return null;
	return { owner, repo };
}

/** Free text to a branch-safe topic; empty when nothing usable is left. */
export function slugifyTopic(topic: string): string {
	return topic
		.normalize("NFKD")
		.toLowerCase()
		.replace(/[\u0300-\u036f']/gu, "")
		.replace(/[^a-z0-9]+/gu, "-")
		.slice(0, 40)
		.replace(/^-+|-+$/gu, "");
}

export function defaultTopic(now: Date): string {
	return now.toISOString().slice(0, 10);
}

export function isOwnWorkBranch(branch: string | null, login: string): boolean {
	const prefix = `work/${login}/`;
	return Boolean(
		branch?.startsWith(prefix) && TOPIC_RE.test(branch.slice(prefix.length)),
	);
}

/** First of `<base>`, `<base>-2`, `<base>-3` that isn't taken. */
export function freeBranch(base: string, taken: ReadonlySet<string>): string {
	// GitHub shows branches case-sensitively, but a case-insensitive disk (the
	// team's Macs and Windows laptops) can't hold two that differ only by case.
	const lower = new Set([...taken].map((name) => name.toLowerCase()));
	for (let n = 1; ; n += 1) {
		const name = n === 1 ? base : `${base}-${n}`;
		if (!lower.has(name.toLowerCase())) return name;
	}
}

export function freeWorkBranch(
	login: string,
	topic: string,
	taken: ReadonlySet<string>,
): string {
	return freeBranch(`work/${login}/${topic}`, taken);
}

/**
 * Autosave branch for work on `branch`. Work on anything but the student's own
 * branch, such as main before the first Save, gets a leading underscore, which
 * topics can't have, so the two never share a branch.
 */
export function autosaveBase(branch: string, login: string): string {
	const topic = isOwnWorkBranch(branch, login)
		? branch.slice(`work/${login}/`.length)
		: `_${slugifyTopic(branch) || "work"}`;
	return `autosave/${login}/${topic}`;
}

export function isOwnAutosaveBranch(branch: string, login: string): boolean {
	const prefix = `autosave/${login}/`;
	return (
		branch.startsWith(prefix) &&
		TOPIC_RE.test(branch.slice(prefix.length).replace(/^_/u, ""))
	);
}

/** Autosave branches are the only ones ever replaced or deleted. */
export function assertAutosaveBranch(branch: string, login: string): void {
	if (!LOGIN_RE.test(login) || !isOwnAutosaveBranch(branch, login)) {
		throw new TeamSaveError(`Refusing to autosave to ${branch}.`, 500);
	}
}

/** A branch name safe to hand to git as an argument. */
export function isSafeBranch(branch: string): boolean {
	return (
		/^[A-Za-z0-9][A-Za-z0-9._/-]{0,200}$/u.test(branch) &&
		!/\.\.|\/\/|\/\.|\.lock(?:\/|$)|[./]$/u.test(branch)
	);
}

/**
 * Last check before a push. Save must never reach main or another student's
 * branch, whatever the student's repository or container claims.
 */
export function assertPushable(branch: string, login: string): void {
	if (!LOGIN_RE.test(login) || !isOwnWorkBranch(branch, login)) {
		throw new TeamSaveError(`Refusing to push to ${branch}.`, 500);
	}
}
