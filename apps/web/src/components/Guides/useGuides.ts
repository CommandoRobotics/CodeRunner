import { useCallback, useEffect, useRef, useState } from "react";
import { errorText } from "@/components/TeamSave/api";
import type { GuideResponse, GuidesStatus } from "@/lib/contracts";
import { guideResponseSchema, guidesStatusSchema } from "@/lib/contracts";

/** The container may still be starting; look again until it answers. */
const RETRY_MS = 5_000;
/** While the code window loads, it can't react yet. That's not a problem. */
const EDITOR_LOAD_MS = 45_000;

async function request<T>(
	slug: string,
	action: string,
	schema: { parse(input: unknown): T },
	body?: object,
): Promise<T> {
	let response: Response;
	try {
		response = await fetch(`/u/${slug}/api/guides${action}`, {
			credentials: "same-origin",
			...(body
				? {
						method: "POST",
						headers: { "content-type": "application/json" },
						body: JSON.stringify(body),
					}
				: {}),
		});
	} catch {
		throw new Error("Can't reach CodeRunner. Check your connection.");
	}
	const json = (await response.json().catch(() => null)) as {
		error?: unknown;
	} | null;
	if (!response.ok) {
		throw new Error(
			typeof json?.error === "string"
				? json.error
				: "That didn't work. Try again.",
		);
	}
	return schema.parse(json);
}

export type GuidesApi = {
	status: GuidesStatus;
	busy: boolean;
	problems: string[];
	refresh(): Promise<void>;
	/** Each resolves to an error to show, or null. */
	start(
		guide: string,
		name: string,
		options: Record<string, string>,
	): Promise<string | null>;
	open(key: string): Promise<string | null>;
	next(skip?: boolean): Promise<void>;
	back(): Promise<void>;
	/** Points at the step's code again. */
	locate(): Promise<void>;
	close(): Promise<void>;
	finish(): Promise<void>;
	notice: string | null;
	/** The code window didn't react to the last step. */
	editorLost: boolean;
	/** Call after loading the code window again. */
	editorReloaded(): void;
};

export function useGuides(
	workspaceSlug: string | null,
	reloadNonce: number,
): GuidesApi {
	const [status, setStatus] = useState<GuidesStatus>({ state: "hidden" });
	const [busy, setBusy] = useState(false);
	const [problems, setProblems] = useState<string[]>([]);
	const [notice, setNotice] = useState<string | null>(null);
	const [editorLost, setEditorLost] = useState(false);
	const reloadedAt = useRef(0);
	// A status that was on its way before a click must not undo the click.
	const generation = useRef(0);

	const refresh = useCallback(async () => {
		if (!workspaceSlug) return;
		const started = generation.current;
		const next = await request(workspaceSlug, "", guidesStatusSchema);
		if (started === generation.current) setStatus(next);
	}, [workspaceSlug]);

	const starting =
		status.state === "ready" &&
		status.blocked === "Your workspace is starting.";
	// biome-ignore lint/correctness/useExhaustiveDependencies: reloadNonce means another project was opened.
	useEffect(() => {
		reloadedAt.current = Date.now();
		generation.current += 1;
		setProblems([]);
		setNotice(null);
		refresh().catch(() => {});
	}, [refresh, reloadNonce]);
	useEffect(() => {
		if (!starting) return;
		const timer = window.setInterval(
			() => void refresh().catch(() => {}),
			RETRY_MS,
		);
		return () => window.clearInterval(timer);
	}, [starting, refresh]);

	const send = useCallback(
		async (action: string, body: object): Promise<string | null> => {
			if (!workspaceSlug) return "No workspace is open.";
			setBusy(true);
			generation.current += 1;
			try {
				const result: GuideResponse = await request(
					workspaceSlug,
					action,
					guideResponseSchema,
					body,
				);
				setProblems(result.problems);
				setNotice(result.notice);
				setEditorLost(
					result.editorLost && Date.now() - reloadedAt.current > EDITOR_LOAD_MS,
				);
				setStatus((previous) =>
					previous.state === "ready"
						? { ...previous, active: result.active }
						: previous,
				);
				return null;
			} catch (cause) {
				return errorText(cause);
			} finally {
				generation.current += 1;
				setBusy(false);
			}
		},
		[workspaceSlug],
	);

	const key = status.state === "ready" ? status.active?.key : undefined;
	const act = async (action: string, body: object = {}) => {
		if (!key) return;
		const error = await send(action, { key, ...body });
		if (error) {
			setProblems([error]);
			// A workspace that went to sleep wakes up with the code window.
			setEditorLost(true);
		}
	};

	return {
		status,
		busy,
		problems,
		notice,
		refresh,
		editorLost,
		editorReloaded: () => {
			reloadedAt.current = Date.now();
			setEditorLost(false);
			// Shown as soon as the window is ready.
			void act("/go", { to: "here" });
		},
		start: (guide, name, options) => send("/start", { guide, name, options }),
		open: (opened) => send("/go", { key: opened, to: "here" }),
		next: (skip = false) => act("/go", { to: "next", skip }),
		back: () => act("/go", { to: "back" }),
		locate: () => act("/go", { to: "here" }),
		close: () => act("/close"),
		finish: () => act("/finish"),
	};
}
