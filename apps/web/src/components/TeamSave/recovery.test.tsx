import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, test, vi } from "vitest";
import { SwitchProjectDialog } from "@/components/SwitchProjectDialog";
import type { TeamProject } from "@/lib/contracts";
import { HistoryDialog } from "./HistoryDialog";
import { statusText } from "./SaveControl";

const { startSwap, swap } = vi.hoisted(() => ({
	startSwap: vi.fn(),
	swap: {
		current: {
			status: "idle",
			stage: "",
			detail: "",
			logLines: [] as string[],
			success: null as boolean | null,
			message: "",
		},
	},
}));
vi.mock("@/hooks/useLessons", () => ({
	useLessons: () => ({ modules: [], error: null, loading: false }),
}));
vi.mock("@/hooks/useProjectSwap", () => ({
	useProjectSwap: () => ({ state: swap.current, startSwap, reset: vi.fn() }),
}));

const idle = swap.current;
afterEach(() => {
	swap.current = idle;
	startSwap.mockReset();
	vi.unstubAllGlobals();
});

const id = "a".repeat(40);
const project: TeamProject = {
	repo: "CommandoRobotics/Robot",
	branch: "work/Ada/faster-arm",
	savedAt: "2027-01-05T20:00:00.000Z",
	autosave: { id, at: "2027-01-05T21:42:00.000Z", files: 3 },
};
const ready = {
	state: "ready",
	repo: "CommandoRobotics/Robot",
	branch: "main",
	needsBranch: true,
	unsaved: true,
	lastSavedAt: null,
	lastAutosavedAt: null,
	warning: null,
} as const;

/** Answers `/api/save…` by the rest of its path; functions run per call. */
function serve(routes: Record<string, unknown>) {
	const calls: Array<[string, unknown]> = [];
	vi.stubGlobal(
		"fetch",
		vi.fn(async (url: string, init?: RequestInit) => {
			const action = url.split("/api/save")[1] ?? "";
			if (init?.method) calls.push([action, JSON.parse(String(init.body))]);
			const route = routes[action];
			return typeof route === "function" ? route() : Response.json(route);
		}),
	);
	return calls;
}

const dialog = (projectEmpty: boolean, onSwapComplete = vi.fn()) => (
	<SwitchProjectDialog
		open
		onOpenChange={vi.fn()}
		workspaceSlug="ada"
		currentModule={null}
		projectEmpty={projectEmpty}
		onSwapComplete={onSwapComplete}
	/>
);

async function importRepo() {
	await userEvent.click(
		screen.getByRole("button", { name: /^Jump in to code/ }),
	);
	await userEvent.type(
		await screen.findByPlaceholderText(/team1234/),
		"https://github.com/CommandoRobotics/Robot{Enter}",
	);
}

describe("Switch project", () => {
	test("backs up first, then switches without a warning about losing work", async () => {
		const calls = serve({
			"": ready,
			"/projects": { ok: true, projects: [], unreachable: [] },
			"/backup": { ok: true, result: "safe", reason: null },
		});
		render(dialog(false));
		await importRepo();
		expect(await screen.findByText(/safe on GitHub/)).toBeInTheDocument();
		expect(screen.queryByText(/will be lost/)).toBeNull();
		expect(calls).toEqual([["/backup", {}]]);
		await userEvent.click(screen.getByRole("button", { name: "Continue" }));
		expect(startSwap).toHaveBeenCalledOnce();
	});

	test("a failed backup stops, and discarding is a separate choice", async () => {
		let up = false;
		serve({
			"": ready,
			"/projects": { ok: true, projects: [], unreachable: [] },
			"/backup": () =>
				up
					? Response.json({ ok: true, result: "safe", reason: null })
					: Response.json({ error: "Can't reach GitHub." }, { status: 503 }),
		});
		render(dialog(false));
		await importRepo();
		expect(await screen.findByRole("alert")).toHaveTextContent(
			"Can't reach GitHub.",
		);
		expect(screen.queryByRole("button", { name: "Continue" })).toBeNull();
		expect(
			screen.getByRole("button", { name: "Discard my work" }),
		).toBeEnabled();
		expect(startSwap).not.toHaveBeenCalled();
		up = true;
		await userEvent.click(screen.getByRole("button", { name: "Try again" }));
		expect(await screen.findByText(/safe on GitHub/)).toBeInTheDocument();
	});

	test("lessons still warn that changes will be lost", async () => {
		serve({
			"": { state: "unavailable", reason: "Not a team repo." },
			"/projects": { ok: true, projects: [], unreachable: [] },
			"/backup": {
				ok: true,
				result: "unavailable",
				reason: "Not a team repo.",
			},
		});
		render(dialog(false));
		await importRepo();
		expect(await screen.findByText(/will be lost/)).toBeInTheDocument();
		expect(screen.getByText("Not a team repo.")).toBeInTheDocument();
	});
});

describe("Continue your work", () => {
	const routes = {
		"": ready,
		"/projects": { ok: true, projects: [project], unreachable: [] },
	};

	test("offers the newer autosave, then opens it after the import", async () => {
		const calls = serve({
			...routes,
			"/open": { ok: true, message: "Restored your autosaved work." },
		});
		const done = vi.fn();
		const view = render(dialog(true, done));
		await userEvent.click(
			await screen.findByRole("button", { name: "Continue faster arm" }),
		);
		expect(screen.getByText(/3 files changed/)).toBeInTheDocument();
		await userEvent.click(
			screen.getByRole("button", { name: "Restore autosave" }),
		);
		expect(startSwap).toHaveBeenCalledWith({
			kind: "import",
			url: "https://github.com/CommandoRobotics/Robot",
		});
		expect(done).not.toHaveBeenCalled();

		swap.current = { ...idle, status: "done", success: true };
		view.rerender(dialog(true, done));
		expect(
			await screen.findByText("Restored your autosaved work."),
		).toBeInTheDocument();
		expect(calls).toEqual([
			["/open", { repo: project.repo, branch: project.branch, autosave: id }],
		]);
		expect(done).toHaveBeenCalled();
	});

	test("the last Save can be used instead, and a failure can be retried", async () => {
		let up = false;
		const calls = serve({
			...routes,
			"/open": () =>
				up
					? Response.json({ ok: true, message: "Opened." })
					: Response.json({ error: "Can't reach GitHub." }, { status: 503 }),
		});
		const view = render(dialog(true));
		await userEvent.click(
			await screen.findByRole("button", { name: "Continue faster arm" }),
		);
		await userEvent.click(
			screen.getByRole("button", { name: "Use last Save" }),
		);
		swap.current = { ...idle, status: "done", success: true };
		view.rerender(dialog(true));
		expect(await screen.findByText(/still on GitHub/)).toBeInTheDocument();
		up = true;
		await userEvent.click(screen.getByRole("button", { name: "Try again" }));
		expect(await screen.findByText("Opened.")).toBeInTheDocument();
		expect(calls.at(-1)).toEqual([
			"/open",
			{ repo: project.repo, branch: project.branch, autosave: null },
		]);
	});
});

test("History lists versions and restores one", async () => {
	const calls = serve({
		"/history": {
			ok: true,
			items: [
				{
					id,
					kind: "autosave",
					at: project.savedAt,
					note: "",
					files: ["A", "B", "C", "D", "E"],
					fileCount: 7,
				},
			],
		},
		"/restore": { ok: true, message: "Restored." },
	});
	const onRestored = vi.fn();
	render(
		<HistoryDialog
			workspaceSlug="ada"
			open
			onOpenChange={vi.fn()}
			onRestored={onRestored}
		/>,
	);
	expect(
		await screen.findByText("A, B, C, D, E and 2 more"),
	).toBeInTheDocument();
	await userEvent.click(screen.getByRole("button", { name: "Restore" }));
	await waitFor(() => expect(onRestored).toHaveBeenCalled());
	expect(calls).toEqual([["/restore", { id }]]);
});

test("the status says how safe the work is", () => {
	expect(statusText(ready)).toBe("Unsaved changes");
	expect(
		statusText({ ...ready, lastAutosavedAt: new Date().toISOString() }),
	).toMatch(/^Autosaved \d/);
	expect(statusText({ ...ready, warning: "GitHub is down" })).toBe(
		"Not backed up",
	);
});
