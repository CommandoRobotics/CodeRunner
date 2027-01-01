import { join } from "node:path";
import { getLogger } from "../logging";
import type { WorkspaceRuntimeProvider } from "../runtime";
import type { AppStorage } from "../storage";
import { GitHubApp, type GitHubFetch } from "./github-app";
import { TeamSave, type TeamSaveDeps } from "./manager";
import { TeamStore } from "./store";

export { teamSaveResponse } from "./routes";
export type { TeamSave };

const log = getLogger("team-save");

/** Test seams; production passes none of these. */
export type TeamSaveOverrides = Partial<
	Pick<TeamSaveDeps, "remoteBase" | "now">
> & { githubFetch?: GitHubFetch };

/** Null when Save isn't configured, which hides it everywhere. */
export function createTeamSave(options: {
	storage: AppStorage;
	runtimeProvider: WorkspaceRuntimeProvider;
	isImporting: TeamSaveDeps["isImporting"];
	overrides?: TeamSaveOverrides | undefined;
}): { teamSave: TeamSave; close(): void } | null {
	const { storage, runtimeProvider, isImporting } = options;
	const { config } = storage;
	const { githubFetch, ...overrides } = options.overrides ?? {};
	if (config.demo || !config.teamGithubAppId || config.teamSave === "off") {
		return null;
	}
	const store = new TeamStore(join(config.dataDir, "team.db"));
	log.info("team save enabled", { audience: config.teamSave });
	return {
		teamSave: new TeamSave({
			audience: config.teamSave,
			app: new GitHubApp(
				config.teamGithubAppId,
				config.teamGithubAppKeyFile,
				githubFetch,
			),
			store,
			runtimeProvider,
			mirrorRoot: join(config.dataDir, "team-git"),
			isImporting,
			githubAccountId: (userId) =>
				storage.db
					.query<{ accountId: string }, [string]>(
						"SELECT accountId FROM account WHERE userId = ? AND providerId = 'github'",
					)
					.get(userId)?.accountId ?? null,
			...overrides,
		}),
		close: () => store.close(),
	};
}
