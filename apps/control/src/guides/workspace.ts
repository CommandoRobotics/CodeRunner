import type { WorkspaceId } from "@frc-coderunner/contracts";
import type { WorkspaceRuntimeProvider } from "../runtime";
import { GuideError } from "./errors";

/** Not a path: when the newest code file was changed, in seconds. */
export const NEWEST = "#newest";

/**
 * Prints each Java file, guide state file, and the libraries a guide needs. Every
 * build writes BuildConstants.java, so its time says nothing about the student's code.
 */
const READ_SCRIPT = `
cd "$1" 2>/dev/null || exit 0
emit() { printf '%s\\t' "$1"; base64 -w0 < "$1"; printf '\\n'; }
{ find src/main/java -name '*.java' -type f -size -512k 2>/dev/null | sort | head -n 500
  find .guides -maxdepth 1 -name '*.json' -type f -size -16k 2>/dev/null | sort
  for f in vendordeps/REVLib*.json vendordeps/AdvantageKit*.json; do [ -f "$f" ] && printf '%s\\n' "$f"; done
} | while IFS= read -r f; do emit "$f"; done
printf '${NEWEST}\\t'
find src/main build.gradle vendordeps -type f ! -name BuildConstants.java -printf '%T@\\n' 2>/dev/null | sort -n | tail -n 1 | base64 -w0
printf '\\n'
exit 0
`;

/**
 * \`new\` or \`set\`, then path and base64 pairs. \`new\` checks every path first,
 * so a guide is added whole or not at all.
 */
const WRITE_SCRIPT = `
set -e
cd "$1"; mode=$2; shift 2
if [ "$mode" = new ]; then
  for ((i = 1; i <= $#; i += 2)); do
    if [ -e "\${!i}" ]; then printf 'exists=%s\\n' "\${!i}"; exit 0; fi
  done
fi
while [ $# -gt 0 ]; do
  mkdir -p "$(dirname "$1")"
  printf %s "$2" | base64 -d > "$1.guide-tmp"
  mv -f "$1.guide-tmp" "$1"
  shift 2
done
`;

/** $2 what to show, $3 its id, $4 tries. Prints `shown` if the editor did it. */
const JUMP_SCRIPT = `
printf %s "$2" > "$5.tmp" && mv -f "$5.tmp" "$5"
for ((i = 0; i < $4; i++)); do
  [ "$(cat "$6" 2>/dev/null)" = "$3" ] && { echo shown; exit 0; }
  sleep 0.2
done
exit 0
`;

const REMOVE_SCRIPT = `
cd "$1" && rm -f -- "$2" && { rmdir .guides 2>/dev/null || true; }
`;

/**
 * $2 request id, $3 tries. Asks the editor extension to save every open file and
 * waits for its answer. Without one, such as with no editor open, goes ahead.
 */
const SAVE_SCRIPT = `
printf '{"save":"%s"}' "$2" > "$4.tmp" && mv -f "$4.tmp" "$4"
for ((i = 0; i < $3; i++)); do
  [ "$(cat "$5" 2>/dev/null)" = "$2" ] && exit 0
  sleep 0.2
done
exit 0
`;
const SAVE_REQUEST_FILE = "/config/guide-save.json";
const SAVED_FILE = "/config/guide-saved";

/** Read by the editor extension, which opens the file and highlights the line. */
const JUMP_FILE = "/config/guide-jump.json";
/** The extension puts the id here once the line is on screen. */
const SHOWN_FILE = "/config/guide-shown";

export type ProjectFiles = Map<string, string>;

/** Reads and writes the student's files as the student, inside their container. */
export class GuideWorkspace {
	constructor(private readonly runtimeProvider: WorkspaceRuntimeProvider) {}

	async isRunning(id: WorkspaceId): Promise<boolean> {
		return (
			(await this.runtimeProvider.getWorkspaceStatus(id)).state === "running"
		);
	}

	async read(id: WorkspaceId): Promise<ProjectFiles> {
		const files: ProjectFiles = new Map();
		for (const line of (await this.run(id, READ_SCRIPT, [])).split("\n")) {
			const tab = line.indexOf("\t");
			if (tab < 0) continue;
			files.set(
				line.slice(0, tab),
				Buffer.from(line.slice(tab + 1), "base64").toString("utf8"),
			);
		}
		return files;
	}

	/** Adds files, or returns the first that is already there without adding any. */
	async add(id: WorkspaceId, files: ProjectFiles): Promise<string | null> {
		const output = await this.write(id, "new", files);
		return /^exists=(.*)$/mu.exec(output)?.[1] ?? null;
	}

	async replace(id: WorkspaceId, files: ProjectFiles): Promise<void> {
		await this.write(id, "set", files);
	}

	/** Points the editor at a line. False if it didn't react in time. */
	async jump(
		id: WorkspaceId,
		jumpId: string,
		target: { file: string; line: number; select?: [number, number] },
		tries: number,
	): Promise<boolean> {
		const output = await this.run(id, JUMP_SCRIPT, [
			JSON.stringify({ id: jumpId, ...target }),
			jumpId,
			String(tries),
			JUMP_FILE,
			SHOWN_FILE,
		]);
		return output.includes("shown");
	}

	/** Gets what the student just typed onto disk. */
	async saveEditor(id: WorkspaceId, tries: number): Promise<void> {
		await this.run(id, SAVE_SCRIPT, [
			crypto.randomUUID(),
			String(tries),
			SAVE_REQUEST_FILE,
			SAVED_FILE,
		]);
	}

	async remove(id: WorkspaceId, path: string): Promise<void> {
		await this.run(id, REMOVE_SCRIPT, [path]);
	}

	private write(
		id: WorkspaceId,
		mode: "new" | "set",
		files: ProjectFiles,
	): Promise<string> {
		return this.run(id, WRITE_SCRIPT, [
			mode,
			...[...files].flatMap(([path, text]) => [
				path,
				Buffer.from(text, "utf8").toString("base64"),
			]),
		]);
	}

	private async run(
		id: WorkspaceId,
		script: string,
		args: string[],
	): Promise<string> {
		const result = await this.runtimeProvider.exec(
			id,
			[
				// `docker exec` enters as root; act as the student instead.
				"/command/s6-setuidgid",
				"abc",
				"bash",
				"-c",
				script,
				"guides",
				"/workspace/project",
				...args,
			],
			{ timeoutMs: 20_000 },
		);
		if (result.exitCode !== 0) {
			throw new GuideError(
				"Couldn't reach your files. They're still there; try again.",
				500,
			);
		}
		return result.stdout;
	}
}
