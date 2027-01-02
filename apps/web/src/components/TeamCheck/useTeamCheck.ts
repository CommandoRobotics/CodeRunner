import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { errorText, teamRequest } from "@/components/TeamSave/api";
import type { TeamCheckResult, TeamCheckStatus } from "@/lib/contracts";
import {
	teamCheckOpenResponseSchema,
	teamCheckStatusSchema,
} from "@/lib/contracts";

/** Often enough to notice that the code changed since the last check. */
const IDLE_POLL_MS = 15_000;
const RUNNING_POLL_MS = 1_000;

export const HEADINGS: Record<TeamCheckResult["result"], string> = {
	pass: "Passed",
	fail: "Found a problem",
	"could-not-check": "Couldn't check",
};

export type TeamCheckState = ReturnType<typeof useTeamCheck>;

export function useTeamCheck(
	workspaceSlug: string | null,
	reloadNonce: number,
) {
	const [status, setStatus] = useState<TeamCheckStatus>({ state: "hidden" });
	const [open, setOpen] = useState(false);
	/** A simulation start that waits for the student to give up the check. */
	const [blocked, setBlocked] = useState<(() => unknown) | null>(null);
	// A poll that started before a command must not overwrite its result.
	const generation = useRef(0);
	const openRef = useRef(open);
	openRef.current = open;

	const running = status.state === "ready" && status.running !== null;
	const wasRunning = useRef(false);

	const refresh = useCallback(async () => {
		if (!workspaceSlug) return;
		const started = generation.current;
		try {
			const next = await teamRequest(
				workspaceSlug,
				"check",
				teamCheckStatusSchema,
			);
			if (started === generation.current) setStatus(next);
		} catch {
			// Keep the last known status; the next poll tries again.
		}
	}, [workspaceSlug]);

	// biome-ignore lint/correctness/useExhaustiveDependencies: a new project starts over
	useEffect(() => {
		generation.current += 1;
		setStatus({ state: "hidden" });
		setOpen(false);
		setBlocked(null);
		void refresh();
	}, [refresh, reloadNonce]);

	useEffect(() => {
		const timer = window.setInterval(
			() => {
				// Keep going in a hidden tab, so its result is there on return.
				if (running || document.visibilityState === "visible") void refresh();
			},
			running ? RUNNING_POLL_MS : IDLE_POLL_MS,
		);
		return () => window.clearInterval(timer);
	}, [refresh, running]);

	// The window may be closed while the student types. Don't take the keyboard
	// away from them: say it's done and let them open it.
	useEffect(() => {
		const last = status.state === "ready" ? status.last : null;
		if (wasRunning.current && !running && last && !openRef.current) {
			const show = { label: "See result", onClick: () => setOpen(true) };
			const text = `Check: ${HEADINGS[last.result].toLowerCase()}`;
			if (last.result === "pass") toast.success(text, { action: show });
			else toast.warning(text, { action: show, duration: 15_000 });
		}
		// Ended without a result, such as by another tab's Cancel.
		if (wasRunning.current && !running && !last) setOpen(false);
		wasRunning.current = running;
	}, [running, status]);

	const command = useCallback(
		async (action: "" | "/cancel") => {
			if (!workspaceSlug) return;
			generation.current += 1;
			try {
				const next = await teamRequest(
					workspaceSlug,
					`check${action}`,
					teamCheckStatusSchema,
					{},
				);
				generation.current += 1;
				setStatus(next);
			} catch (cause) {
				generation.current += 1;
				toast.error(errorText(cause));
				throw cause;
			}
		},
		[workspaceSlug],
	);

	const start = useCallback(() => {
		setOpen(true);
		command("").catch(() => setOpen(false));
	}, [command]);

	const cancel = useCallback(async () => {
		setOpen(false);
		await command("/cancel").catch(() => {});
	}, [command]);

	/** Show the first problem in the editor. */
	const showProblem = useCallback(
		async (where: string) => {
			if (!workspaceSlug) return;
			setOpen(false);
			const { opened } = await teamRequest(
				workspaceSlug,
				"check/open",
				teamCheckOpenResponseSchema,
				{},
			).catch(() => ({ opened: false }));
			if (!opened) toast.info(`Open ${where} in the editor.`);
		},
		[workspaceSlug],
	);

	/** They can't run together, so ask before a simulation ends the check. */
	const beforeSimulation = useCallback(
		async (begin: () => unknown) => {
			if (running) setBlocked(() => begin);
			else await begin();
		},
		[running],
	);

	return {
		status,
		open,
		setOpen,
		start,
		cancel,
		showProblem,
		beforeSimulation,
		blocked,
		setBlocked,
	};
}
