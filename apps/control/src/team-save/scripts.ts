/**
 * Git steps that run inside the student's container, as the student. They read
 * and change the student's repository, so they must never run on the control
 * plane: repository config, hooks, and filters can execute commands.
 *
 * Each takes the project directory as `$1` and prints `key=value` lines.
 */

/**
 * Left out of saves. CodeRunner rewrites `.vscode/settings.json` at startup, and
 * gversion rewrites `BuildConstants.java` on every build, so committing either
 * makes every merge conflict.
 */
const PATHS = `. ':(exclude).vscode/settings.json' ':(exclude,glob)**/BuildConstants.java'`;

const PRELUDE = `
set -u
export LC_ALL=C GIT_TERMINAL_PROMPT=0
g() { git -c core.hooksPath=/dev/null -c core.fsmonitor=false -c commit.gpgSign=false "$@"; }
cd "$1" 2>/dev/null || { echo repo=0; exit 0; }
`;

export const INSPECT_SCRIPT = `${PRELUDE}
export GIT_OPTIONAL_LOCKS=0
[ "$(git rev-parse --show-toplevel 2>/dev/null)" = "$(pwd -P)" ] || { echo repo=0; exit 0; }
echo repo=1
echo "origin=$(git config --get remote.origin.url)"
echo "head=$(git rev-parse -q --verify HEAD)"
echo "branch=$(git branch --show-current)"
d=$(git rev-parse --git-dir)
for f in MERGE_HEAD CHERRY_PICK_HEAD REVERT_HEAD rebase-merge rebase-apply; do
  [ -e "$d/$f" ] && echo busy=1
done
[ -n "$(g status --porcelain -- ${PATHS} | head -c 1)" ] && echo dirty=1
echo "ahead=$(git rev-list --count HEAD --not --remotes=origin 2>/dev/null)"
git for-each-ref --format='local=%(refname:short)' refs/heads/work
exit 0
`;

/** $2 branch, $3 author name, $4 author email, $5 message, $6 max file bytes. */
export const COMMIT_SCRIPT = `${PRELUDE}
set -e
problem=$(git ls-files -m -o --exclude-standard -z -- ${PATHS} | while IFS= read -r -d '' f; do
  if [ -d "$f" ] && [ -e "$f/.git" ]; then printf 'nested=%s\\n' "$f"; break; fi
  if [ -f "$f" ] && [ "$(stat -c %s -- "$f")" -gt "$6" ]; then printf 'toobig=%s\\n' "$f"; break; fi
done)
if [ -n "$problem" ]; then printf '%s\\n' "$problem"; exit 0; fi
# So commits made from the editor don't publish a real email address either.
git config user.name >/dev/null || git config user.name "$3"
git config user.email >/dev/null || git config user.email "$4"
export GIT_AUTHOR_NAME="$3" GIT_AUTHOR_EMAIL="$4" GIT_COMMITTER_NAME="$3" GIT_COMMITTER_EMAIL="$4"
[ "$(git branch --show-current)" = "$2" ] || g switch -q -c "$2"
g add -A -- ${PATHS}
g diff --cached --quiet || g commit -q --no-verify -m "$5"
echo "head=$(git rev-parse HEAD)"
echo "new=$(git rev-list --count HEAD --not --remotes=origin)"
`;

/** $2 branch. Writes a git bundle of commits GitHub doesn't have to stdout. */
export const BUNDLE_SCRIPT = `${PRELUDE}
exec git bundle create -q - "refs/heads/$2" --not --remotes=origin
`;

/** $2 branch, $3 name, $4 email. Merges newer work that GitHub has. */
export const MERGE_SCRIPT = `${PRELUDE}
export GIT_AUTHOR_NAME="$3" GIT_AUTHOR_EMAIL="$4" GIT_COMMITTER_NAME="$3" GIT_COMMITTER_EMAIL="$4"
if g fetch -q origin "refs/heads/$2" && g merge -q --no-verify -m "Merge newer work from GitHub" FETCH_HEAD >&2; then
  echo merged=1
else
  g merge --abort 2>/dev/null
  echo merged=0
fi
echo "head=$(git rev-parse HEAD)"
exit 0
`;

/** $2 new branch at the current commit. */
export const RENAME_SCRIPT = `${PRELUDE}
g switch -q -c "$2"
`;

/** $2 branch, $3 pushed commit. Records the push as a normal \`git push\` would. */
export const FINISH_SCRIPT = `${PRELUDE}
git update-ref "refs/remotes/origin/$2" "$3"
git config "branch.$2.remote" origin
git config "branch.$2.merge" "refs/heads/$2"
`;

export type ScriptOutput = {
	get(key: string): string | null;
	all(key: string): string[];
};

export function parseOutput(stdout: string): ScriptOutput {
	const values = new Map<string, string[]>();
	for (const line of stdout.split("\n")) {
		const at = line.indexOf("=");
		if (at < 1) continue;
		const key = line.slice(0, at);
		values.set(key, [...(values.get(key) ?? []), line.slice(at + 1)]);
	}
	return {
		get: (key) => values.get(key)?.[0] || null,
		all: (key) => values.get(key) ?? [],
	};
}
