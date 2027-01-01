import { useCallback, useEffect, useState } from "react";
import type { TeamProject } from "@/lib/contracts";
import {
	teamBackupResponseSchema,
	teamMessageResponseSchema,
	teamProjectsResponseSchema,
	teamSaveStatusSchema,
} from "@/lib/contracts";
import { errorText, teamFetch } from "./api";

export type BackupState =
	/** Save is off here, so Switch project behaves as it always has. */
	| { state: "off" }
	| { state: "working" }
	| { state: "safe" }
	/** This kind of project has no home on GitHub, such as a lesson. */
	| { state: "unavailable"; reason: string }
	/** It should have worked. The student decides whether to go on without. */
	| { state: "failed"; reason: string };

/**
 * Backing up the current project before it is replaced, and finding earlier
 * work to continue.
 */
export function useSwitchSafety(workspaceSlug: string | null) {
	const [projects, setProjects] = useState<TeamProject[]>([]);
	const [loading, setLoading] = useState(false);
	const [listError, setListError] = useState<string | null>(null);

	useEffect(() => {
		if (!workspaceSlug) return;
		let cancelled = false;
		void (async () => {
			try {
				const status = await teamFetch(workspaceSlug, "", teamSaveStatusSchema);
				if (cancelled || status.state === "hidden") return;
				setLoading(true);
				const list = await teamFetch(
					workspaceSlug,
					"/projects",
					teamProjectsResponseSchema,
				);
				if (cancelled) return;
				setProjects(list.projects);
				setListError(
					list.unreachable.length > 0
						? `Couldn't check ${list.unreachable.join(", ")}, so some work may be missing from this list.`
						: null,
				);
			} catch {
				if (!cancelled) {
					setListError(
						"Couldn't look up your earlier work. Close this and try again.",
					);
				}
			} finally {
				if (!cancelled) setLoading(false);
			}
		})();
		return () => {
			cancelled = true;
		};
	}, [workspaceSlug]);

	/** Never throws: not knowing whether work is safe is its own answer. */
	const backup = useCallback(async (): Promise<BackupState> => {
		try {
			// Asked every time. Trusting an answer that hasn't arrived yet could
			// skip the backup.
			const status = await teamFetch(workspaceSlug!, "", teamSaveStatusSchema);
			if (status.state === "hidden") return { state: "off" };
			const result = await teamFetch(
				workspaceSlug!,
				"/backup",
				teamBackupResponseSchema,
				{},
			);
			return result.result === "safe"
				? { state: "safe" }
				: { state: "unavailable", reason: result.reason ?? "" };
		} catch (cause) {
			return { state: "failed", reason: errorText(cause) };
		}
	}, [workspaceSlug]);

	const openProject = useCallback(
		async (project: TeamProject, autosave: string | null): Promise<string> => {
			const { message } = await teamFetch(
				workspaceSlug!,
				"/open",
				teamMessageResponseSchema,
				{ repo: project.repo, branch: project.branch, autosave },
			);
			return message;
		},
		[workspaceSlug],
	);

	return { projects, loading, listError, backup, openProject };
}
