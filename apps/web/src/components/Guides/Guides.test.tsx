import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, test, vi } from "vitest";
import type { GuideStep, GuidesStatus } from "@/lib/contracts";
import { GuideBar } from "./GuideBar";
import { GuideList, previewNames } from "./GuideList";
import { useGuides } from "./useGuides";

const step: GuideStep = {
	id: "score",
	section: "Write some code",
	title: "Third position",
	type: "write",
	text: ["Name it `kScoreAngleDeg`."],
	action: "Write the line, then press **Check and go on**.",
	show: "double kScoreAngleDeg = 45.0;",
	hint: "Like the last line.",
	warning: null,
	done: null,
	file: "ArmConstants.java",
	checked: true,
};
const active = {
	key: "arm-arm",
	title: "Arm",
	name: "Arm",
	index: 4,
	total: 9,
	step,
};
const ready: Extract<GuidesStatus, { state: "ready" }> = {
	state: "ready",
	guides: [
		{
			id: "arm",
			title: "Arm",
			description: "Swings.",
			example: "Coral-Arm",
			asksName: true,
			needs: ["The gear ratio"],
			blocked: null,
			options: [
				{
					id: "motor",
					label: "Which motor?",
					help: "Look for a label.",
					when: {},
					choices: [
						{ id: "neo", label: "NEO", note: null },
						{ id: "neo550", label: "NEO 550", note: "Overheats quickly." },
					],
				},
			],
		},
	],
	blocked: null,
	started: [],
	active: null,
};

afterEach(() => {
	vi.unstubAllGlobals();
	vi.restoreAllMocks();
});

function serve(status: GuidesStatus, replies: Record<string, unknown> = {}) {
	const calls: Array<[string, unknown]> = [];
	vi.stubGlobal(
		"fetch",
		vi.fn(async (url: string, init?: RequestInit) => {
			const action = url.split("/api/guides")[1] ?? "";
			if (init?.body) calls.push([action, JSON.parse(String(init.body))]);
			const body = action ? replies[action] : status;
			const failed = typeof body === "object" && body && "error" in body;
			return new Response(JSON.stringify(body), { status: failed ? 409 : 200 });
		}),
	);
	return calls;
}

const reconnect = vi.fn();
function Page({ onOpened = () => {} }: { onOpened?: () => void }) {
	const guides = useGuides("ada", 0);
	return (
		<>
			<GuideBar guides={guides} onReconnectEditor={reconnect} />
			<GuideList guides={guides} onOpened={onOpened} />
		</>
	);
}
const reply = (over: object) => ({
	ok: true,
	active,
	problems: [],
	notice: null,
	editorLost: false,
	...over,
});

test("starts a guide with a name and shows its first step", async () => {
	const onOpened = vi.fn();
	const calls = serve(ready, {
		"/start": reply({ notice: "Saved on your branch work/Ada/arm." }),
	});
	render(<Page onOpened={onOpened} />);
	await userEvent.click(await screen.findByRole("button", { name: /Swings/ }));
	await userEvent.click(screen.getByRole("button", { name: "Start guide" }));
	expect(screen.getByRole("alert").textContent).toContain("name first");
	expect(screen.getByText("The gear ratio")).toBeTruthy();
	const name = screen.getByLabelText(/be called/);
	await userEvent.type(name, "2nd arm!");
	expect(screen.getByText(/That name won't work/)).toBeTruthy();
	await userEvent.clear(name);
	await userEvent.type(name, "coral-arm");
	expect(screen.getByText(/it will be called "CoralArm"/)).toBeTruthy();
	await userEvent.click(screen.getByRole("button", { name: "Start guide" }));
	expect(screen.getByRole("alert").textContent).toContain("Which motor?");
	await userEvent.selectOptions(
		screen.getByLabelText("Which motor?"),
		"NEO 550",
	);
	expect(screen.getByText("Overheats quickly.")).toBeTruthy();
	await userEvent.click(screen.getByRole("button", { name: "Start guide" }));
	await screen.findByRole("heading", { name: "Third position" });
	expect(calls).toEqual([
		[
			"/start",
			{ guide: "arm", name: "coral-arm", options: { motor: "neo550" } },
		],
	]);
	expect(onOpened).toHaveBeenCalled();
	expect(screen.getByText(/work\/Ada\/arm/)).toBeTruthy();
});

test("asks a question only when an earlier answer makes it matter", async () => {
	const calls = serve(
		{
			...ready,
			guides: ready.guides.map((guide) => ({
				...guide,
				options: [
					{
						id: "deploy",
						label: "How does it move?",
						help: null,
						when: {},
						choices: [
							{ id: "fixed", label: "Fixed", note: null },
							{ id: "arm", label: "An arm", note: null },
						],
					},
					...guide.options.map((each) => ({
						...each,
						when: { deploy: "arm" },
					})),
				],
			})),
		},
		{ "/start": reply({}) },
	);
	render(<Page />);
	await userEvent.click(await screen.findByRole("button", { name: /Swings/ }));
	await userEvent.type(screen.getByLabelText(/be called/), "intake");
	expect(screen.queryByLabelText("Which motor?")).toBeNull();
	const how = screen.getByLabelText("How does it move?");
	await userEvent.selectOptions(how, "An arm");
	await userEvent.selectOptions(screen.getByLabelText("Which motor?"), "NEO");
	await userEvent.selectOptions(how, "Fixed");
	expect(screen.queryByLabelText("Which motor?")).toBeNull();
	await userEvent.click(screen.getByRole("button", { name: "Start guide" }));
	await screen.findByRole("heading", { name: "Third position" });
	expect(calls[0]?.[1]).toMatchObject({ options: { deploy: "fixed" } });
	expect(JSON.stringify(calls)).not.toContain("neo");
});

test("says why one guide can't be started here", async () => {
	serve({
		...ready,
		guides: ready.guides.map((guide) => ({
			...guide,
			blocked: "This guide needs the photonlib library.",
		})),
	});
	render(<Page />);
	await userEvent.click(await screen.findByRole("button", { name: /Swings/ }));
	expect(screen.getByText(/needs the photonlib/)).toBeTruthy();
	expect(screen.queryByRole("button", { name: "Start guide" })).toBeNull();
});

test("a write step keeps the code behind Show me", async () => {
	serve({ ...ready, active });
	render(<Page />);
	await screen.findByText("Third position");
	expect(screen.queryByText(/45\.0/)).toBeNull();
	await userEvent.click(screen.getByRole("button", { name: "Hint" }));
	expect(screen.getByText("Like the last line.")).toBeTruthy();
	await userEvent.click(screen.getByRole("button", { name: "Show me" }));
	expect(screen.getByText(/45\.0/)).toBeTruthy();
});

test("stays on the step and says what's wrong, and can skip", async () => {
	const calls = serve(
		{ ...ready, active },
		{ "/go": reply({ problems: ["`kScoreAngleDeg` is still 0."] }) },
	);
	render(<Page />);
	await userEvent.click(
		await screen.findByRole("button", { name: /Check and go on/ }),
	);
	await waitFor(() =>
		expect(screen.getByRole("alert").textContent).toContain("is still 0."),
	);
	await userEvent.click(screen.getByRole("button", { name: "Skip" }));
	expect(calls).toEqual([
		["/go", { key: "arm-arm", to: "next", skip: false }],
		["/go", { key: "arm-arm", to: "next", skip: true }],
	]);
});

test("says why guides can't be used, and shows server errors", async () => {
	serve({ ...ready, blocked: "Open your team's robot project first." });
	const { unmount } = render(<Page />);
	await screen.findByText(/robot project first/);
	expect(screen.queryByRole("button", { name: /Swings/ })).toBeNull();
	unmount();
	serve({ ...ready, active }, { "/go": { error: "Still working on that." } });
	render(<Page />);
	await userEvent.click(await screen.findByRole("button", { name: "Back" }));
	await screen.findByText("Still working on that.");
});

test("shows nothing when guides are off", async () => {
	serve({ state: "hidden" });
	const { container } = render(<Page />);
	await waitFor(() => expect(fetch).toHaveBeenCalled());
	expect(container.innerHTML).toBe("");
});

test("offers to reconnect a code window that stopped listening", async () => {
	const calls = serve(
		{ ...ready, active },
		{ "/go": reply({ editorLost: true }) },
	);
	render(<Page />);
	expect(await screen.findByText(/Write the line, then press/)).toBeTruthy();
	// Well after the page loaded, when the code window should be listening.
	const now = Date.now();
	vi.spyOn(Date, "now").mockReturnValue(now + 600_000);
	await userEvent.click(screen.getByRole("button", { name: /Find it in/ }));
	await userEvent.click(
		await screen.findByRole("button", { name: /Reconnect the code window/ }),
	);
	expect(reconnect).toHaveBeenCalled();
	expect(screen.queryByText(/stopped listening/)).toBeNull();
	// Points at the code again once the window is back.
	await waitFor(() => expect(calls).toHaveLength(2));
});

test("names only what Java and git both accept", () => {
	expect(previewNames("Coral Arm")).toEqual({
		branch: "coral-arm",
		code: "CoralArm",
	});
	for (const bad of ["", "2nd", "arm!", "a"]) {
		expect(previewNames(bad)).toBeNull();
	}
});
