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

/**
 * Commits GitHub doesn't have on a real branch. Autosave branches don't count:
 * they are deleted after a Save, so work that is only there isn't saved.
 */
const NOT_ON_GITHUB = `--not '--exclude=origin/autosave/*' --remotes=origin`;

/** Every git call skips the student's hooks: a failing one mustn't block a Save. */
const PRELUDE = `
set -u
export LC_ALL=C GIT_TERMINAL_PROMPT=0
git() { command git -c core.hooksPath=/dev/null -c core.fsmonitor=false -c commit.gpgSign=false "$@"; }
cd "$1" 2>/dev/null || { echo repo=0; exit 0; }
`;

/** Prints the first file a commit can't take, as `nested=` or `toobig=`. */
const PROBLEMS = `
problems() {
  git ls-files -m -o --exclude-standard -z -- ${PATHS} | while IFS= read -r -d '' f; do
    if [ -d "$f" ] && [ -e "$f/.git" ]; then printf 'nested=%s\\n' "$f"
    elif [ -f "$f" ] && [ "$(stat -c %s -- "$f")" -gt "$max" ]; then printf 'toobig=%s\\n' "$f"
    fi
  done
}
`;

/** Fills \`skip\` with pathspecs for those files, so the rest can go ahead. */
const SKIP_PROBLEMS = `${PROBLEMS}
skip=()
while IFS= read -r line; do
  [ -n "$line" ] || continue
  path=\${line#*=}
  skip+=(":(exclude,top,literal)\${path%/}")
  printf '%s\\n' "$line"
done < <(problems)
`;

/** Makes the project's files match a tree, leaving them as unsaved changes. */
const CHECKOUT_TREE = `
checkout_tree() {
  git add -A -- ${PATHS} "\${skip[@]}"
  git read-tree -u --reset "$1"
  git reset -q
}
`;

export const INSPECT_SCRIPT = `${PRELUDE}
export GIT_OPTIONAL_LOCKS=0
[ "$(git rev-parse --show-toplevel 2>/dev/null)" = "$(pwd -P)" ] || { echo repo=0; exit 0; }
echo repo=1
echo "origin=$(git config --get remote.origin.url)"
echo "head=$(git rev-parse -q --verify HEAD)"
echo "branch=$(git branch --show-current)"
echo "autosave=$(git rev-parse -q --verify refs/coderunner/autosave)"
d=$(git rev-parse --git-dir)
for f in MERGE_HEAD CHERRY_PICK_HEAD REVERT_HEAD rebase-merge rebase-apply; do
  [ -e "$d/$f" ] && echo busy=1
done
[ -n "$(git status --porcelain -- ${PATHS} | head -c 1)" ] && echo dirty=1
echo "ahead=$(git rev-list --count HEAD ${NOT_ON_GITHUB} 2>/dev/null)"
git for-each-ref --format='local=%(refname:short)' refs/heads/work
exit 0
`;

/** $2 branch, $3 author name, $4 author email, $5 message, $6 max file bytes. */
export const COMMIT_SCRIPT = `${PRELUDE}${PROBLEMS}
set -e
max=$6
problem=$(problems | head -n 1)
if [ -n "$problem" ]; then printf '%s\\n' "$problem"; exit 0; fi
# So commits made from the editor don't publish a real email address either.
git config user.name >/dev/null || git config user.name "$3"
git config user.email >/dev/null || git config user.email "$4"
export GIT_AUTHOR_NAME="$3" GIT_AUTHOR_EMAIL="$4" GIT_COMMITTER_NAME="$3" GIT_COMMITTER_EMAIL="$4"
[ "$(git branch --show-current)" = "$2" ] || git switch -q -c "$2"
git add -A -- ${PATHS}
git diff --cached --quiet || git commit -q --no-verify -m "$5"
`;

/** $2 ref. Writes a git bundle of commits GitHub doesn't have to stdout. */
export const BUNDLE_SCRIPT = `${PRELUDE}
known=()
if [ "$2" = refs/coderunner/pending ]; then
  prev=$(git rev-parse -q --verify refs/coderunner/autosave) && known=("$prev")
fi
exec git bundle create -q - "$2" ${NOT_ON_GITHUB} "\${known[@]}"
`;

/** $2 branch, $3 name, $4 email. Merges newer work that GitHub has. */
export const MERGE_SCRIPT = `${PRELUDE}
export GIT_AUTHOR_NAME="$3" GIT_AUTHOR_EMAIL="$4" GIT_COMMITTER_NAME="$3" GIT_COMMITTER_EMAIL="$4"
if git fetch -q origin "refs/heads/$2" && git merge -q --no-verify -m "Merge newer work from GitHub" FETCH_HEAD >&2; then
  echo merged=1
else
  git merge --abort 2>/dev/null
  echo merged=0
fi
exit 0
`;

/** $2 new branch at the current commit. */
export const RENAME_SCRIPT = `${PRELUDE}
git switch -q -c "$2"
`;

/**
 * $2 branch, $3 pushed commit. Records the push as a normal \`git push\` would,
 * and forgets the autosave that the Save replaced.
 */
export const FINISH_SCRIPT = `${PRELUDE}
git update-ref "refs/remotes/origin/$2" "$3"
git config "branch.$2.remote" origin
git config "branch.$2.merge" "refs/heads/$2"
git update-ref -d refs/coderunner/autosave
git update-ref -d refs/coderunner/pending
exit 0
`;

/**
 * Commits the files as they are to refs/coderunner/pending without touching the
 * student's index, branch, or files.
 *
 * $2 branch label, $3 name, $4 email, $5 previous autosave or "", $6 the commit
 * that one was made on, $7 max file bytes. Prints \`none=1\` when nothing changed.
 */
export const SNAPSHOT_SCRIPT = `${PRELUDE}
max=$7
${SKIP_PROBLEMS}
set -e
# Keep autosave branches out of the editor's branch list.
if ! git config --get-all remote.origin.fetch | grep -qxF '^refs/heads/autosave/*'; then
  git config --add remote.origin.fetch '^refs/heads/autosave/*'
fi
git for-each-ref --format='delete %(refname)' refs/remotes/origin/autosave | git update-ref --stdin
head=$(git rev-parse HEAD)
export GIT_INDEX_FILE="$(git rev-parse --absolute-git-dir)/coderunner-autosave.index"
git read-tree HEAD
git add -A -- ${PATHS} "\${skip[@]}"
tree=$(git write-tree)
echo "base=$head"
parent=$head
if [ -n "$5" ]; then
  if [ "$6" = "$head" ]; then
    [ "$tree" != "$(git rev-parse "$5^{tree}")" ] || { echo none=1; exit 0; }
    parent=$5
  fi
elif [ "$tree" = "$(git rev-parse "HEAD^{tree}")" ] && [ "$(git rev-list --count HEAD ${NOT_ON_GITHUB})" = 0 ]; then
  echo none=1
  exit 0
fi
export GIT_AUTHOR_NAME="$3" GIT_AUTHOR_EMAIL="$4" GIT_COMMITTER_NAME="$3" GIT_COMMITTER_EMAIL="$4"
commit=$(printf 'Autosave\\n\\nCodeRunner-Branch: %s\\nCodeRunner-Base: %s\\n' "$2" "$head" | git commit-tree "$tree" -p "$parent")
git update-ref refs/coderunner/pending "$commit"
`;

/** $2 commit the server now has. */
export const SNAPSHOT_DONE_SCRIPT = `${PRELUDE}
set -e
git update-ref refs/coderunner/autosave "$2"
git update-ref -d refs/coderunner/pending
`;

/** $2 bundle holding refs/coderunner/restore, $3 max file bytes. */
export const RESTORE_SCRIPT = `${PRELUDE}
max=$3
${SKIP_PROBLEMS}${CHECKOUT_TREE}
set -e
git fetch -q --no-tags "$2" +refs/coderunner/restore:refs/coderunner/restore
checkout_tree 'refs/coderunner/restore^{tree}'
git update-ref -d refs/coderunner/restore
`;

/**
 * $2 branch, $3 autosave branch on GitHub or "", $4 autosave commit, $5 the
 * commit it was made on, $6 max file bytes. Starts from \`$5\` rather than the
 * branch's newest commit, or restoring would undo what others added since.
 */
export const OPEN_SCRIPT = `${PRELUDE}
max=$6
${SKIP_PROBLEMS}${CHECKOUT_TREE}
set -e
on_github=0
if git fetch -q origin "+refs/heads/$2:refs/remotes/origin/$2" 2>/dev/null; then on_github=1; fi
if [ -n "$3" ]; then
  # An import has only the newest commit of each branch, so ask for the one
  # underneath by id.
  git cat-file -e "$4^{commit}" 2>/dev/null || git fetch -q origin "refs/heads/$3"
  git cat-file -e "$5^{commit}" 2>/dev/null || git fetch -q origin "$5"
  git checkout -q -f --no-track -B "$2" "$5"
  checkout_tree "$4^{tree}"
  git update-ref refs/coderunner/autosave "$4"
else
  git checkout -q -f --no-track -B "$2" "refs/remotes/origin/$2"
fi
if [ "$on_github" = 1 ]; then
  git config "branch.$2.remote" origin
  git config "branch.$2.merge" "refs/heads/$2"
fi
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
