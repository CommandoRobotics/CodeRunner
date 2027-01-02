import { unwatchFile, watchFile, writeFile } from "node:fs";
import { join } from "node:path";
import * as vscode from "vscode";
import { readTextFile } from "./debug-marker";
import { isRecent, parseGuideJump, parseSaveRequest } from "./guide-jump";

/** Opens the file a guide step is about and highlights the line. */
export function watchGuideJumps(
	context: vscode.ExtensionContext,
	home: string,
): void {
	const path = join(home, "guide-jump.json");
	const highlight = vscode.window.createTextEditorDecorationType({
		isWholeLine: true,
		backgroundColor: new vscode.ThemeColor(
			"editor.findMatchHighlightBackground",
		),
		overviewRulerColor: new vscode.ThemeColor(
			"editor.findMatchHighlightBackground",
		),
	});
	// A step opened while the editor was still loading counts; an old one doesn't.
	const pending = parseGuideJump(readTextFile(path));
	let handled = pending && !isRecent(pending, Date.now()) ? pending.id : null;

	const check = async () => {
		const jump = parseGuideJump(readTextFile(path));
		const folder = vscode.workspace.workspaceFolders?.[0];
		if (!jump || !folder || jump.id === handled) return;
		handled = jump.id;
		try {
			const document = await vscode.workspace.openTextDocument(
				vscode.Uri.joinPath(folder.uri, jump.file),
			);
			const line = document.lineAt(Math.min(jump.line, document.lineCount - 1));
			const end = line.range.end;
			const editor = await vscode.window.showTextDocument(document, {
				preview: false,
				selection: jump.select
					? new vscode.Range(
							line.lineNumber,
							jump.select[0],
							line.lineNumber,
							jump.select[1],
						)
					: new vscode.Range(end, end),
			});
			editor.revealRange(
				// On a small screen the value can be past the right edge.
				jump.select ? editor.selection : line.range,
				vscode.TextEditorRevealType.InCenterIfOutsideViewport,
			);
			for (const other of vscode.window.visibleTextEditors) {
				other.setDecorations(highlight, other === editor ? [line.range] : []);
			}
		} catch {
			// The file was moved or deleted. The guide still names it.
		}
		// Only a window that someone can see gets this far.
		writeFile(join(home, "guide-shown"), jump.id, () => {});
	};

	// A guide checks the files on disk, so it asks for the latest typing first.
	const savePath = join(home, "guide-save.json");
	let saved = parseSaveRequest(readTextFile(savePath));
	const save = async () => {
		const request = parseSaveRequest(readTextFile(savePath));
		if (!request || request === saved) return;
		saved = request;
		await vscode.workspace.saveAll(false);
		writeFile(join(home, "guide-saved"), request, () => {});
	};

	// The empty chat panel takes a third of the editor on a small screen. Closed
	// once, so a student who wants it can open it again.
	if (!context.globalState.get("closedChatPanel")) {
		void vscode.commands
			.executeCommand("workbench.action.closeAuxiliaryBar")
			.then(() => context.globalState.update("closedChatPanel", true));
	}
	void check();

	watchFile(savePath, { interval: 250 }, () => void save());
	watchFile(path, { interval: 500 }, () => void check());
	context.subscriptions.push(highlight, {
		dispose: () => {
			unwatchFile(path);
			unwatchFile(savePath);
		},
	});
}
