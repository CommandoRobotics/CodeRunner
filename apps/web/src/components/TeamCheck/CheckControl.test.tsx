import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { toast } from "sonner";
import { afterEach, describe, expect, test, vi } from "vitest";
import type { TeamCheckResult, TeamCheckStatus } from "@/lib/contracts";
import { CheckControl } from "./CheckControl";
import { useTeamCheck } from "./useTeamCheck";

vi.mock("sonner", () => ({
	toast: {
		success: vi.fn(),
		warning: vi.fn(),
		info: vi.fn(),
		error: vi.fn(),
	},
}));

afterEach(() => {
	vi.useRealTimers();
	vi.unstubAllGlobals();
	vi.clearAllMocks();
});

const idle: TeamCheckStatus = { state: "ready", running: null, last: null };
const running: TeamCheckStatus = {
	state: "ready",
	running: {
		phase: "building",
		ahead: 0,
		startedAt: new Date().toISOString(),
		stoppedSimulation: true,
	},
	last: null,
};
const failed: TeamCheckResult = {
	result: "fail",
	finishedAt: new Date().toISOString(),
	file: "src/main/java/frc/robot/Arm.java",
	line: 7,
	summary: "[FAIL] Build: the code does not compile.",
	current: true,
};
const done = (last: Partial<TeamCheckResult> = {}): TeamCheckStatus => ({
	state: "ready",
	running: null,
	last: { ...failed, ...last },
});

/** `now` is what the server says; posts change it. */
function serve(now: TeamCheckStatus, onPost: Record<string, object> = {}) {
	const server = { now, posts: [] as string[] };
	vi.stubGlobal(
		"fetch",
		vi.fn(async (url: string, init?: RequestInit) => {
			if (init?.method !== "POST") return Response.json(server.now);
			const action = url.split("/api/check")[1] ?? "";
			server.posts.push(action);
			const reply = onPost[action];
			if (!reply) return Response.json({ error: "No." }, { status: 409 });
			if ("state" in reply) server.now = reply as TeamCheckStatus;
			return Response.json(reply);
		}),
	);
	return server;
}

const begin = vi.fn();
function Page() {
	const check = useTeamCheck("ada", 0);
	return (
		<>
			<CheckControl check={check} />
			<button type="button" onClick={() => void check.beforeSimulation(begin)}>
				Start
			</button>
		</>
	);
}

describe("CheckControl", () => {
	test("no button when Check is hidden", async () => {
		serve({ state: "hidden" });
		render(<Page />);
		await waitFor(() => expect(fetch).toHaveBeenCalled());
		expect(screen.queryByRole("button", { name: "Check" })).toBeNull();
	});

	test("shows progress, says the simulation stopped, then the result", async () => {
		vi.useFakeTimers({ shouldAdvanceTime: true });
		const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
		const server = serve(idle, { "": running });
		render(<Page />);
		await user.click(await screen.findByRole("button", { name: "Check" }));
		expect(await screen.findByText(/Building the code/)).toBeInTheDocument();
		expect(screen.getByText(/simulation was stopped/)).toBeInTheDocument();
		server.now = done();
		await act(() => vi.advanceTimersByTimeAsync(1_100));
		expect(
			await screen.findByRole("heading", { name: "Found a problem" }),
		).toBeInTheDocument();
		expect(screen.getByText(/does not compile/)).toBeInTheDocument();
		expect(toast.warning).not.toHaveBeenCalled();
	});

	test("with the window closed, the result is announced and not forced open", async () => {
		vi.useFakeTimers({ shouldAdvanceTime: true });
		const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
		const server = serve(idle, { "": running });
		render(<Page />);
		await user.click(await screen.findByRole("button", { name: "Check" }));
		await user.click(
			await screen.findByRole("button", { name: "Keep working" }),
		);
		server.now = done({ result: "pass", file: null, line: null });
		await act(() => vi.advanceTimersByTimeAsync(1_100));
		await waitFor(() => expect(toast.success).toHaveBeenCalledTimes(1));
		expect(screen.queryByRole("dialog")).toBeNull();
	});

	test("checks again only when the code changed", async () => {
		const user = userEvent.setup();
		const server = serve(done(), { "": running });
		const first = render(<Page />);
		await user.click(await screen.findByRole("button", { name: "Check" }));
		expect(await screen.findByRole("dialog")).toBeInTheDocument();
		expect(server.posts).toEqual([]);
		first.unmount();

		server.now = done({ current: false });
		render(<Page />);
		expect(
			await screen.findByText("Changed since last check"),
		).toBeInTheDocument();
		await user.click(screen.getByRole("button", { name: "Check" }));
		await waitFor(() => expect(server.posts).toEqual([""]));
	});

	test("shows the problem in the editor, or says where it is", async () => {
		const user = userEvent.setup();
		const server = serve(done(), { "/open": { ok: true, opened: false } });
		render(<Page />);
		await user.click(await screen.findByRole("button", { name: "Check" }));
		await user.click(await screen.findByRole("button", { name: /Show me/ }));
		await waitFor(() =>
			expect(toast.info).toHaveBeenCalledWith(
				"Open src/main/java/frc/robot/Arm.java, line 7 in the editor.",
			),
		);
		expect(server.posts).toEqual(["/open"]);
	});

	test("starting the simulation asks first, then cancels the check", async () => {
		const user = userEvent.setup();
		const server = serve(running, { "/cancel": idle });
		render(<Page />);
		await screen.findByText("Checking…");
		await user.click(screen.getByRole("button", { name: "Start" }));
		expect(begin).not.toHaveBeenCalled();
		await user.click(
			await screen.findByRole("button", { name: "Cancel check and start" }),
		);
		await waitFor(() => expect(begin).toHaveBeenCalledTimes(1));
		expect(server.posts).toEqual(["/cancel"]);
	});

	test("a check that can't start says why", async () => {
		const user = userEvent.setup();
		serve(idle);
		render(<Page />);
		await user.click(await screen.findByRole("button", { name: "Check" }));
		await waitFor(() => expect(toast.error).toHaveBeenCalledWith("No."));
		await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
	});
});
