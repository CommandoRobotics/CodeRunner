/**
 * Steps that run inside the student's container. Each takes the project
 * directory as `$1`. All but PREPARE_SCRIPT run as the student.
 */

/** Files CodeRunner and the build rewrite by themselves, as in Team Save. */
const PATHS = `. ':(exclude).vscode/settings.json' ':(exclude,glob)**/BuildConstants.java'`;

/**
 * Prints a fingerprint of the project's files, or nothing when the project has
 * no check. Two equal fingerprints mean the same code.
 */
export const FINGERPRINT_SCRIPT = `
export LC_ALL=C GIT_OPTIONAL_LOCKS=0
cd "$1" 2>/dev/null && [ -x check ] && [ -f tools/RobotCheck.java ] || exit 0
[ "$(git rev-parse --show-toplevel 2>/dev/null)" = "$(pwd -P)" ] || exit 0
git -c core.fsmonitor=false ls-files -z -co --exclude-standard -- ${PATHS} |
  sort -zu | xargs -0r sha1sum -- 2>/dev/null | sha1sum | cut -d' ' -f1
`;

/**
 * Runs as root, as simulations do. Stops one that is running, because the two
 * can't share NetworkTables' port, and gives the student the build files it
 * left: Gradle can't replace them otherwise.
 */
export const PREPARE_SCRIPT = `
/usr/local/bin/stop-sim.sh >/dev/null 2>&1
cd "$1" && find build -xdev ! -user abc -exec chown -h abc:abc {} + 2>/dev/null
exit 0
`;

/** $2 pid file. Becomes the check's Java process, so the pid stays right. */
export const RUN_SCRIPT = `
echo $$ > "$2"
cd "$1" || exit 2
rm -f build/check/result.json
exec ./check </dev/null 2>&1
`;

/** $2 pid file, now out of date. Prints the result file, if there is one. */
export const RESULT_SCRIPT = `rm -f "$2"; head -c 65536 "$1/build/check/result.json" 2>/dev/null; exit 0`;

/**
 * $2 pid file. Closing \`docker exec\` leaves its processes running, so ask the
 * check itself to stop: it then ends the build and the robot program it
 * started, and puts back what it changed.
 */
export const STOP_SCRIPT = `
# It may have been asked to stop in the moment before it wrote the file.
for _ in $(seq 20); do [ -s "$2" ] && break; sleep 0.25; done
pid=$(cat "$2" 2>/dev/null)
rm -f "$2"
[ -n "$pid" ] && grep -qai check "/proc/$pid/cmdline" || exit 0
tree() { echo "$1"; for c in $(ps -o pid= --ppid "$1"); do tree "$c"; done; }
all=$(tree "$pid")
kill -TERM "$pid" 2>/dev/null
for _ in $(seq 60); do
  kill -0 "$pid" 2>/dev/null || break
  sleep 0.25
done
kill -KILL $all 2>/dev/null
exit 0
`;

/**
 * $2 file, $3 line. VS Code's own command line opens the file, through the
 * socket each open editor keeps. The newest editor is tried first.
 */
export const OPEN_SCRIPT = `
cd "$1" && [ -f "$2" ] || exit 1
cli=/app/vscodium-web/bin/remote-cli/codium
for socket in $(ls -t /tmp/vscode-ipc-*.sock 2>/dev/null); do
  VSCODE_IPC_HOOK_CLI="$socket" timeout 4 "$cli" --reuse-window --goto "$1/$2:$3" >/dev/null 2>&1 && exit 0
done
exit 1
`;
