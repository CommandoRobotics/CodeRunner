import { readdir } from "node:fs/promises";
import { join } from "node:path";
import * as vscode from "vscode";

const FOLDER = "build/generated/sources/annotationProcessor/java/main";
const KNOWN = "coderunner.generatedCode";
const EVERY_MS = 4_000;

/**
 * AdvantageKit writes some classes during a build, such as
 * `ArmReadingsAutoLogged`. The Java extension doesn't notice new ones, so a part
 * that was just added stays full of errors. Reloads the project once for each
 * new class. Reloading is slow, so later builds of the same classes don't count.
 */
export function watchGeneratedCode(context: vscode.ExtensionContext): void {
	const root = vscode.workspace.workspaceFolders?.[0]?.uri;
	if (!root) return;
	const folder = join(root.fsPath, FOLDER);
	let previous = "";
	let busy = false;

	const look = async () => {
		if (busy) return;
		busy = true;
		try {
			const files = (await readdir(folder, { recursive: true }))
				.filter((file) => file.endsWith(".java"))
				.sort();
			const now = files.join("\n");
			const known = new Set(context.workspaceState.get<string[]>(KNOWN, []));
			const added = files.some((file) => !known.has(file));
			// Wait until two looks agree, so the build has finished writing.
			if (added && now === previous) {
				await vscode.commands.executeCommand(
					"java.projectConfiguration.update",
					root,
				);
				await context.workspaceState.update(KNOWN, [...known, ...files]);
			}
			previous = now;
		} catch {
			// Nothing built yet, or Java isn't ready. Look again later.
		} finally {
			busy = false;
		}
	};
	const timer = setInterval(() => void look(), EVERY_MS);
	context.subscriptions.push({ dispose: () => clearInterval(timer) });
}
