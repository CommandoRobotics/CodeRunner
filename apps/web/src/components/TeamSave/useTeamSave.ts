import { useCallback, useEffect, useRef, useState } from "react";
import type {
	TeamSaveRequest,
	TeamSaveResponse,
	TeamSaveStatus,
} from "@/lib/contracts";
import { teamSaveResponseSchema, teamSaveStatusSchema } from "@/lib/contracts";

/** Often enough that "Unsaved changes" shows up while the student still cares. */
const POLL_MS = 15_000;

export function useTeamSave(workspaceSlug: string | null) {
	const [status, setStatus] = useState<TeamSaveStatus>({ state: "hidden" });
	const [saving, setSaving] = useState(false);
	const url = workspaceSlug ? `/u/${workspaceSlug}/api/save` : null;
	// A poll that started before a save must not overwrite the save's result.
	const generation = useRef(0);

	const refresh = useCallback(async () => {
		if (!url) return;
		const started = generation.current;
		try {
			const response = await fetch(url, { credentials: "same-origin" });
			if (!response.ok) return;
			const next = teamSaveStatusSchema.parse(await response.json());
			if (started === generation.current) setStatus(next);
		} catch {
			// Keep the last known status; the next poll tries again.
		}
	}, [url]);

	useEffect(() => {
		void refresh();
		const timer = window.setInterval(() => {
			if (document.visibilityState === "visible") void refresh();
		}, POLL_MS);
		return () => window.clearInterval(timer);
	}, [refresh]);

	const save = useCallback(
		async (request: TeamSaveRequest): Promise<TeamSaveResponse> => {
			if (!url) throw new Error("No workspace to save.");
			setSaving(true);
			generation.current += 1;
			try {
				const response = await fetch(url, {
					method: "POST",
					credentials: "same-origin",
					headers: { "content-type": "application/json" },
					body: JSON.stringify(request),
				});
				const body = (await response.json().catch(() => null)) as {
					error?: unknown;
				} | null;
				if (!response.ok) {
					throw new Error(
						typeof body?.error === "string"
							? body.error
							: "Save didn't finish. Your files are still here; try again.",
					);
				}
				return teamSaveResponseSchema.parse(body);
			} finally {
				generation.current += 1;
				setSaving(false);
				void refresh();
			}
		},
		[url, refresh],
	);

	return { status, saving, save };
}
