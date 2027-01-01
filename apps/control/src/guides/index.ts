import type { WorkspaceId } from "@frc-coderunner/contracts";
import { getLogger } from "../logging";
import type { WorkspaceRuntimeProvider } from "../runtime";
import type { AppStorage } from "../storage";
import type { TeamSave } from "../team-save";
import { type GuideDefinition, loadGuides } from "./definition";
import { Guides, type GuidesDeps } from "./service";
import { GuideWorkspace } from "./workspace";

export { guidesResponse } from "./routes";
export type { Guides };

const log = getLogger("guides");

export function createGuides(options: {
	storage: AppStorage;
	runtimeProvider: WorkspaceRuntimeProvider;
	isImporting: (id: WorkspaceId) => boolean;
	simState: GuidesDeps["simState"];
	teamSave: TeamSave | null;
	saveTries?: number | undefined;
	showTries?: number | undefined;
}): Guides {
	const { storage, runtimeProvider, ...rest } = options;
	const { guides: audience, guidesDir } = storage.config;
	let guides: GuideDefinition[] = [];
	try {
		if (audience !== "off") guides = loadGuides(guidesDir);
	} catch (err) {
		// A typo in a guide must not stop the server for everyone.
		log.error("guides are turned off: one of them can't be read", { err });
	}
	return new Guides({
		guides,
		audience,
		workspace: new GuideWorkspace(runtimeProvider),
		...rest,
	});
}
