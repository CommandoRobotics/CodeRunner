import { useCallback, useEffect, useRef, useState } from "react";
import type {
	TeamSaveRequest,
	TeamSaveResponse,
	TeamSaveStatus,
} from "@/lib/contracts";
import { teamSaveResponseSchema, teamSaveStatusSchema } from "@/lib/contracts";
import { teamFetch } from "./api";

/** Often enough that "Unsaved changes" shows up while the student still cares. */
const POLL_MS = 15_000;

export function useTeamSave(workspaceSlug: string | null) {
	const [status, setStatus] = useState<TeamSaveStatus>({ state: "hidden" });
	const [saving, setSaving] = useState(false);
	// A poll that started before a save must not overwrite the save's result.
	const generation = useRef(0);

	const refresh = useCallback(async () => {
		if (!workspaceSlug) return;
		const started = generation.current;
		try {
			const next = await teamFetch(workspaceSlug, "", teamSaveStatusSchema);
			if (started === generation.current) setStatus(next);
		} catch {
			// Keep the last known status; the next poll tries again.
		}
	}, [workspaceSlug]);

	useEffect(() => {
		void refresh();
		const timer = window.setInterval(() => {
			if (document.visibilityState === "visible") void refresh();
		}, POLL_MS);
		return () => window.clearInterval(timer);
	}, [refresh]);

	const save = useCallback(
		async (request: TeamSaveRequest): Promise<TeamSaveResponse> => {
			if (!workspaceSlug) throw new Error("No workspace to save.");
			setSaving(true);
			generation.current += 1;
			try {
				return await teamFetch(
					workspaceSlug,
					"",
					teamSaveResponseSchema,
					request,
				);
			} finally {
				generation.current += 1;
				setSaving(false);
				void refresh();
			}
		},
		[workspaceSlug, refresh],
	);

	return { status, saving, save, refresh };
}
