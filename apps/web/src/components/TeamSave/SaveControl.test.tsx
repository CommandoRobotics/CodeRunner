import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, test, vi } from "vitest";
import type { TeamSaveStatus } from "@/lib/contracts";
import { SaveControl } from "./SaveControl";

afterEach(() => vi.unstubAllGlobals());

const ready: TeamSaveStatus = {
	state: "ready",
	repo: "CommandoRobotics/Robot",
	branch: "main",
	needsBranch: true,
	unsaved: true,
	lastSavedAt: null,
	lastAutosavedAt: null,
	warning: null,
};

function serve(status: TeamSaveStatus, post?: () => Response) {
	const posts: unknown[] = [];
	vi.stubGlobal(
		"fetch",
		vi.fn(async (_url: string, init?: RequestInit) => {
			if (init?.method !== "POST") return Response.json(status);
			posts.push(JSON.parse(String(init.body)));
			return post?.() ?? new Response("{}", { status: 500 });
		}),
	);
	return posts;
}

describe("SaveControl", () => {
	test("renders nothing when Save is off", async () => {
		serve({ state: "hidden" });
		const { container } = render(<SaveControl workspaceSlug="ada" />);
		await waitFor(() => expect(fetch).toHaveBeenCalled());
		expect(container).toBeEmptyDOMElement();
	});

	test("first save asks for a topic and sends the note", async () => {
		const user = userEvent.setup();
		const posts = serve(ready, () =>
			Response.json({
				ok: true,
				result: "saved",
				message: "Saved to GitHub.",
				branch: "work/Ada/arm",
				savedAt: new Date().toISOString(),
				url: null,
			}),
		);
		render(<SaveControl workspaceSlug="ada" />);
		expect(await screen.findByText("Unsaved changes")).toBeInTheDocument();
		await user.click(screen.getByRole("button", { name: "Save" }));
		await user.type(screen.getByLabelText(/working on/), "arm");
		await user.type(screen.getByLabelText(/What changed/), "Tune it{Enter}");
		await waitFor(() =>
			expect(posts).toEqual([{ note: "Tune it", topic: "arm" }]),
		);
		await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
	});

	test("a failed save stays open with the reason and keeps the note", async () => {
		const user = userEvent.setup();
		serve({ ...ready, needsBranch: false, branch: "work/Ada/arm" }, () =>
			Response.json(
				{ error: "Couldn't get your work to GitHub." },
				{ status: 503 },
			),
		);
		render(<SaveControl workspaceSlug="ada" />);
		await user.click(await screen.findByRole("button", { name: "Save" }));
		expect(screen.queryByLabelText(/working on/)).toBeNull();
		await user.type(screen.getByLabelText(/What changed/), "Tune it{Enter}");
		expect(await screen.findByRole("alert")).toHaveTextContent(
			"Couldn't get your work to GitHub.",
		);
		expect(screen.getByLabelText(/What changed/)).toHaveValue("Tune it");
	});

	test("explains why a project can't be saved", async () => {
		const user = userEvent.setup();
		serve({ state: "unavailable", reason: "This project isn't a team repo." });
		render(<SaveControl workspaceSlug="ada" />);
		expect(await screen.findByText("Not on GitHub")).toBeInTheDocument();
		await user.click(screen.getByRole("button", { name: "Save" }));
		expect(
			await screen.findByText("This project isn't a team repo."),
		).toBeInTheDocument();
	});
});
