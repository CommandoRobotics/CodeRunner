import { useEffect, useRef } from "react";
import { fetchTeamCode } from "./useTeamBranches";

const KEY = "coderunner.start-window-shown";

/**
 * Opens the start window once per browser tab, so every visit begins with it but
 * a refresh, or coming back after a break, doesn't get in the way. Only where the
 * season's code is set up.
 */
export function useStartOnNewTab(
	workspaceSlug: string | null,
	open: () => void,
): void {
	const openRef = useRef(open);
	openRef.current = open;
	useEffect(() => {
		if (!workspaceSlug || sessionStorage.getItem(KEY)) return;
		let cancelled = false;
		fetchTeamCode(workspaceSlug)
			.then(({ state }) => {
				if (cancelled || state !== "ready") return;
				sessionStorage.setItem(KEY, "1");
				openRef.current();
			})
			.catch(() => {});
		return () => {
			cancelled = true;
		};
	}, [workspaceSlug]);
}

/** The next person to sign in on this computer starts at the window again. */
export function forgetStartWindow(): void {
	sessionStorage.removeItem(KEY);
}
