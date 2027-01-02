import * as vscode from "vscode";

/** How long after opening a project WPILib may start its own first build. */
const STARTUP_MS = 60_000;

/**
 * Hides panels that open by themselves and leave little room for code on a small
 * screen. Each is hidden only at startup, so one that the student opens stays.
 */
export function hideStartupPanels(context: vscode.ExtensionContext): void {
	const opened = Date.now();
	const hide = (panel: "AuxiliaryBar" | "Panel") =>
		vscode.commands.executeCommand(`workbench.action.close${panel}`);

	// The empty chat panel, and the bottom panel if an earlier visit left it open.
	if (!context.globalState.get("hidStartupPanels")) {
		void Promise.all([hide("AuxiliaryBar"), hide("Panel")]).then(() =>
			context.globalState.update("hidStartupPanels", true),
		);
	}

	// WPILib builds a project the first time it's opened, which shows the bottom
	// panel. The build goes on without it. Its result isn't lost: Start in the
	// Driver Station builds again and shows any errors.
	const isBuild = ({ task }: vscode.TaskExecution) =>
		task.definition.type === "wpilibgradle";
	if (vscode.tasks.taskExecutions.some(isBuild)) void hide("Panel");
	context.subscriptions.push(
		vscode.tasks.onDidStartTask(({ execution }) => {
			if (isBuild(execution) && Date.now() - opened < STARTUP_MS) {
				void hide("Panel");
			}
		}),
	);
}
