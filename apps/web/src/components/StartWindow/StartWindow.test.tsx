import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { useGuides } from "@/components/Guides/useGuides";
import { SwitchProjectDialog } from "@/components/SwitchProjectDialog";
import type {
	GuidesStatus,
	TeamBranch,
	TeamCode,
	TeamProject,
} from "@/lib/contracts";
import { START_OPTIONS } from "./options";
import { forgetStartWindow, useStartOnNewTab } from "./useStartOnNewTab";

const { startSwap, swap } = vi.hoisted(() => ({
	startSwap: vi.fn(),
	swap: { current: {} as Record<string, unknown> },
}));
vi.mock("@/hooks/useLessons", () => ({
	useLessons: () => ({ modules: [], error: null, loading: false }),
}));
vi.mock("@/hooks/useProjectSwap", () => ({
	useProjectSwap: () => ({
		state: swap.current,
		startSwap,
		reset: () => {
			swap.current = idle;
		},
	}),
}));

const idle = {
	status: "idle",
	stage: "",
	detail: "",
	logLines: [],
	success: null,
	message: "",
};
const repo = "CommandoRobotics/Robot";
const at = "2027-01-05T20:00:00.000Z";
const id = "a".repeat(40);
const mine: TeamProject = {
	repo,
	branch: "work/Ada/coral-arm",
	savedAt: at,
	autosave: { id, at: "2027-01-05T21:42:00.000Z", files: 3 },
	guide: { title: "Arm", name: "Coral-Arm", index: 11, total: 62 },
};
const other: TeamProject = {
	repo,
	branch: "work/Ada/intake",
	savedAt: at,
	autosave: null,
};
const branch = (name: string, author: string, own = false): TeamBranch => ({
	name,
	author,
	at,
	mine: own,
});
const save = {
	state: "ready",
	repo,
	branch: "work/Ada/coral-arm",
	needsBranch: false,
	unsaved: true,
	lastSavedAt: at,
	lastAutosavedAt: null,
	warning: null,
};
const arm = {
	id: "arm",
	title: "Arm",
	description: "Swings.",
	example: "Coral-Arm",
	asksName: true,
	needs: [],
	blocked: null,
	options: [],
};
const guidesReady: Extract<GuidesStatus, { state: "ready" }> = {
	state: "ready",
	guides: [arm],
	blocked: null,
	started: [],
	active: null,
};

let code: TeamCode;
let projects: TeamProject[];
let guidesStatus: GuidesStatus;
let calls: string[];
beforeEach(() => {
	swap.current = idle;
	code = { state: "ready", repo, canImport: false };
	projects = [mine, other];
	guidesStatus = guidesReady;
	calls = [];
	sessionStorage.clear();
	vi.stubGlobal(
		"fetch",
		vi.fn(async (url: string, init?: RequestInit) => {
			const path = url.split("/api")[1] ?? "";
			if (init?.method) calls.push(path);
			const bodies: Record<string, unknown> = {
				"/save": save,
				"/save/team-code": code,
				"/save/branches": {
					ok: true,
					base: "main",
					branches: [
						branch("main", "Mentor"),
						branch("work/Bo/elevator-heights", "Bo"),
						branch("work/Ada/coral-arm", "Ada", true),
					],
				},
				"/save/projects": { ok: true, projects, unreachable: [] },
				"/save/backup": { ok: true, result: "safe", reason: null },
				"/guides": guidesStatus,
			};
			return Response.json(bodies[path] ?? { error: path });
		}),
	);
});
afterEach(() => {
	startSwap.mockReset();
	vi.unstubAllGlobals();
});

const onOpenChange = vi.fn();
function Page({ empty = false }: { empty?: boolean }) {
	const guides = useGuides("ada", 0);
	return (
		<SwitchProjectDialog
			open
			onOpenChange={onOpenChange}
			workspaceSlug="ada"
			currentModule={null}
			projectEmpty={empty}
			onSwapComplete={vi.fn()}
			guides={guides}
		/>
	);
}
const click = async (name: string | RegExp) =>
	userEvent.click(await screen.findByRole("button", { name }));

// Changing one of these mid-season undoes what students have learned.
test("the colors stay as they are all season", () => {
	expect(
		Object.fromEntries(
			Object.entries(START_OPTIONS).map(([key, { color }]) => [key, color]),
		),
	).toEqual({
		continue: "#f5c518",
		code: "#c32828",
		guide: "#1d5fcb",
		lessons: "#1c7535",
	});
});

test("every option's text is readable on its color", () => {
	const luminance = (hex: string) => {
		const [r, g, b] = [1, 3, 5].map((start) => {
			const value = Number.parseInt(hex.slice(start, start + 2), 16) / 255;
			return value <= 0.03928
				? value / 12.92
				: ((value + 0.055) / 1.055) ** 2.4;
		});
		return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
	};
	for (const { color, text } of Object.values(START_OPTIONS)) {
		const [dark, light] = [luminance(color), luminance(text)].sort(
			(a, b) => a - b,
		);
		expect((light! + 0.05) / (dark! + 0.05)).toBeGreaterThan(4.5);
	}
});

describe("Continue your work", () => {
	test("says what was being done, and just closes when it is still open", async () => {
		render(<Page />);
		expect(
			await screen.findByText("Coral-Arm: Arm guide, step 12 of 62"),
		).toBeInTheDocument();
		expect(screen.getByText("coral arm")).toBeInTheDocument();
		await click("Continue coral arm");
		expect(onOpenChange).toHaveBeenCalledWith(false);
		expect(startSwap).not.toHaveBeenCalled();
	});

	test("lists everything else", async () => {
		render(<Page empty />);
		await click("All my work (2)");
		await click("Continue intake");
		expect(startSwap).toHaveBeenCalledWith({
			kind: "import",
			url: `https://github.com/${repo}`,
		});
	});
});

describe("Jump in to code", () => {
	test("starts at the newest team code and can open a teammate's", async () => {
		render(<Page empty />);
		await click(/^Jump in to code/);
		const picker = await screen.findByLabelText(/Which code/);
		expect(picker).toHaveValue("main");
		await userEvent.selectOptions(picker, "work/Bo/elevator-heights");
		expect(
			within(picker).getByRole("option", { name: /^elevator heights: Bo, / }),
		).toBeInTheDocument();
		await click("Open");
		expect(startSwap).toHaveBeenCalledWith({
			kind: "import",
			url: `https://github.com/${repo}/tree/work/Bo/elevator-heights`,
		});
	});

	test("the student's own branch offers its newer autosave", async () => {
		render(<Page empty />);
		await click(/^Jump in to code/);
		await userEvent.selectOptions(
			await screen.findByLabelText(/Which code/),
			"work/Ada/coral-arm",
		);
		await click("Open");
		expect(
			await screen.findByRole("button", { name: "Restore autosave" }),
		).toBeInTheDocument();
		expect(startSwap).not.toHaveBeenCalled();
	});

	test("backs up what is open first", async () => {
		render(<Page />);
		await click(/^Jump in to code/);
		await click("Open");
		expect(await screen.findByText(/safe on GitHub/)).toBeInTheDocument();
		expect(screen.getByText(`main from ${repo}`)).toBeInTheDocument();
		expect(calls).toEqual(["/save/backup"]);
	});

	test("only offers imports to mentors, or without a season's repo", async () => {
		const { unmount } = render(<Page empty />);
		await click(/^Jump in to code/);
		await screen.findByLabelText(/Which code/);
		expect(screen.queryByText("Import from GitHub")).toBeNull();
		unmount();
		for (const next of [
			{ state: "ready", repo, canImport: true },
			{ state: "off" },
		] as const) {
			code = next;
			const view = render(<Page empty />);
			await click(/^Jump in to code/);
			expect(await screen.findByText("Import from GitHub")).toBeInTheDocument();
			view.unmount();
		}
	});
});

describe("Create from a guide", () => {
	test("opens the picked code first, then asks the guide's questions", async () => {
		const view = render(<Page empty />);
		await click(/^Create from a guide/);
		await waitFor(() =>
			expect(screen.getByLabelText(/Which code/)).toHaveValue("main"),
		);
		await click("Start");
		expect(startSwap).toHaveBeenCalledWith({
			kind: "import",
			url: `https://github.com/${repo}/tree/main`,
		});
		swap.current = { ...idle, status: "done", success: true };
		view.rerender(<Page />);
		expect(await screen.findByLabelText(/be called/)).toBeInTheDocument();
		expect(
			screen.getByRole("button", { name: "Start guide" }),
		).toBeInTheDocument();
	});

	test("goes straight to the questions for the open project", async () => {
		render(<Page />);
		await click(/^Create from a guide/);
		await userEvent.selectOptions(
			await screen.findByLabelText(/Which code/),
			"What I have open now: coral arm",
		);
		await click("Start");
		expect(await screen.findByLabelText(/be called/)).toBeInTheDocument();
		expect(startSwap).not.toHaveBeenCalled();
	});

	test("leaves the option out when guides are off", async () => {
		guidesStatus = { state: "hidden" };
		render(<Page />);
		await screen.findByRole("button", { name: /^Jump in/ });
		expect(
			screen.queryByRole("button", { name: /^Create from a guide/ }),
		).toBeNull();
	});
});

function Tab({ open }: { open: () => void }) {
	useStartOnNewTab("ada", open);
	return null;
}
describe("opening by itself", () => {
	test("once per tab, and again after signing out", async () => {
		const open = vi.fn();
		const first = render(<Tab open={open} />);
		await waitFor(() => expect(open).toHaveBeenCalledOnce());
		first.unmount();
		const refreshed = render(<Tab open={open} />);
		refreshed.unmount();
		expect(open).toHaveBeenCalledOnce();
		forgetStartWindow();
		render(<Tab open={open} />);
		await waitFor(() => expect(open).toHaveBeenCalledTimes(2));
	});

	test("not without a season's repo", async () => {
		code = { state: "off" };
		const open = vi.fn();
		render(<Tab open={open} />);
		await waitFor(() => expect(fetch).toHaveBeenCalled());
		expect(open).not.toHaveBeenCalled();
	});
});
