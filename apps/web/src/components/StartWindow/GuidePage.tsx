import { useId, useState } from "react";
import type { GuidesApi } from "@/components/Guides/useGuides";
import { Button } from "@/components/ui/button";
import type { TeamBranch } from "@/lib/contracts";
import { BranchSelect } from "./BranchSelect";
import { optionStyle } from "./options";
import { Problem } from "./Problem";
import type { TeamBranches } from "./useTeamBranches";

/**
 * "Create from a guide": which guide, and which code to add it to. The guide's
 * own questions come next, once that code is open.
 */
export function GuidePage({
	guides,
	team,
	openNow,
	busy,
	onStart,
	onOpened,
}: {
	guides: GuidesApi;
	team: TeamBranches;
	openNow: string | null;
	/** Still looking up the student's own work, which decides how to open it. */
	busy: boolean;
	/** `branch` is null for the open project. */
	onStart: (guide: string, branch: TeamBranch | null) => void;
	onOpened: () => void;
}) {
	const id = useId();
	const [guideId, setGuideId] = useState<string | null>(null);
	const [picked, setPicked] = useState<string | null>(null);
	const [error, setError] = useState<string | null>(null);
	const { status } = guides;
	if (status.state === "hidden") return null;

	const guide =
		status.guides.find((each) => each.id === guideId) ?? status.guides[0];
	// The open project is a choice only if a guide can be added to it.
	const open = openNow && !status.blocked ? openNow : null;
	const value = picked ?? team.base ?? "";
	const branch = team.branches.find(({ name }) => name === value) ?? null;
	const canStart = guide && (branch !== null || open !== null);
	const label = "text-[15px] font-semibold";

	async function resume(key: string) {
		const problem = await guides.open(key);
		if (problem) setError(problem);
		else onOpened();
	}

	return (
		<div className="flex flex-col gap-5 px-6 py-5">
			{status.started.length > 0 && (
				<section aria-label="Guides you have started">
					<p className={label}>Started in your open project</p>
					<ul className="mt-2 flex flex-col gap-2">
						{status.started.map((each) => (
							<li
								key={each.key}
								className="flex items-center gap-3 rounded-md border border-border px-3 py-2"
							>
								<div className="min-w-0 flex-1">
									<p className="truncate text-[13px] font-medium">
										{each.name}
									</p>
									<p className="text-[12px] text-muted-foreground">
										{each.title} guide, step {each.index + 1} of {each.total}
									</p>
								</div>
								<Button
									type="button"
									variant="outline"
									size="sm"
									aria-label={`Continue the ${each.name} guide`}
									disabled={guides.busy}
									onClick={() => void resume(each.key)}
								>
									Continue
								</Button>
							</li>
						))}
					</ul>
				</section>
			)}
			{error && <Problem>{error}</Problem>}
			<section>
				<label htmlFor={`${id}-guide`} className={label}>
					What do you want to add to the robot?
				</label>
				<select
					id={`${id}-guide`}
					value={guide?.id ?? ""}
					onChange={(event) => setGuideId(event.target.value)}
					className="mt-2 h-10 w-full rounded-md border border-input bg-background px-2.5 text-[13.5px] outline-none focus-visible:ring-2 focus-visible:ring-ring"
				>
					{status.guides.map((each) => (
						<option key={each.id} value={each.id}>
							{each.title}
						</option>
					))}
				</select>
				{guide && (
					<p className="mt-2 text-[12.5px] text-muted-foreground">
						{guide.description}
					</p>
				)}
			</section>
			<section>
				<label htmlFor={`${id}-base`} className={label}>
					Which code should it be added to?
				</label>
				{team.loading || !team.code ? (
					<p className="mt-2 text-[13px] text-muted-foreground">
						Looking at GitHub…
					</p>
				) : (
					<>
						{team.error && (
							<div className="mt-2">
								<Problem>{team.error}</Problem>
							</div>
						)}
						{team.branches.length > 0 || open ? (
							<div className="mt-2">
								<BranchSelect
									id={`${id}-base`}
									branches={team.branches}
									base={team.base}
									value={value}
									onChange={setPicked}
									openNow={open}
								/>
							</div>
						) : (
							!team.error && (
								<p className="mt-2 text-[13px] text-muted-foreground">
									{status.blocked}
								</p>
							)
						)}
						{canStart && (
							<p className="mt-2 text-[12.5px] text-muted-foreground">
								{branch && !branch.mine
									? "You get your own copy of it, so you can't break anyone else's code."
									: "The new part goes in with the work you already have there."}
							</p>
						)}
					</>
				)}
			</section>
			<div className="flex flex-wrap items-center justify-between gap-3 border-t border-border pt-4">
				<p className="text-[12.5px] text-muted-foreground">
					{guide?.asksName
						? "Next: name it and answer a few questions."
						: "Next: answer a few questions."}
				</p>
				<button
					type="button"
					disabled={!canStart || busy || team.loading || guides.busy}
					onClick={() => guide && onStart(guide.id, branch)}
					style={optionStyle("guide")}
					className="h-10 rounded-lg px-7 text-[14px] font-bold outline-none hover:brightness-110 focus-visible:ring-3 focus-visible:ring-ring disabled:opacity-60"
				>
					Start
				</button>
			</div>
		</div>
	);
}
