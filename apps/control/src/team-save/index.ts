import { join } from "node:path";
import { getLogger } from "../logging";
import type { WorkspaceRuntimeProvider } from "../runtime";
import type { AppStorage } from "../storage";
import { TeamContext, type TeamContextDeps } from "./context";
import { GitHubApp, type GitHubFetch } from "./github-app";
import { TeamSave } from "./manager";
import { TeamStore } from "./store";
import { WorkspaceGit } from "./workspace";

export { teamSaveResponse } from "./routes";
export type { TeamSave };

const log = getLogger("team-save");

/** Test seams; production passes none of these. */
export type TeamSaveOverrides = Partial<
	Pick<TeamContextDeps, "remoteBase" | "now">
> & { githubFetch?: GitHubFetch };

/** Null when Save isn't configured, which hides it everywhere. */
export function createTeamSave(options: {
	storage: AppStorage;
	runtimeProvider: WorkspaceRuntimeProvider;
	isImporting: TeamContextDeps["isImporting"];
	overrides?: TeamSaveOverrides | undefined;
}): { teamSave: TeamSave; close(): void } | null {
	const { storage, runtimeProvider, isImporting } = options;
	const { config } = storage;
	const { githubFetch, ...overrides } = options.overrides ?? {};
	if (config.demo || !config.teamGithubAppId || config.teamSave === "off") {
		return null;
	}
	const store = new TeamStore(join(config.dataDir, "team.db"));
	const teamSave = new TeamSave(
		new TeamContext({
			app: new GitHubApp(
				config.teamGithubAppId,
				config.teamGithubAppKeyFile,
				githubFetch,
			),
			store,
			git: new WorkspaceGit(runtimeProvider),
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
		config.teamSave,
		config.teamRepo,
	);
	const seconds = config.teamAutosaveSeconds;
	const timer =
		seconds > 0
			? setInterval(() => {
					teamSave
						.sweep(storage)
						.catch((err) => log.error("autosave sweep failed", { err }));
				}, seconds * 1000)
			: null;
	log.info("team save enabled", {
		audience: config.teamSave,
		autosaveSeconds: seconds,
	});
	return {
		teamSave,
		close: () => {
			if (timer) clearInterval(timer);
			store.close();
		},
	};
}
