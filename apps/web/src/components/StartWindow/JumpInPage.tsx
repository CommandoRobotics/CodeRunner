import { useId, useState } from "react";
import type { TeamBranch } from "@/lib/contracts";
import { BranchSelect } from "./BranchSelect";
import { optionStyle } from "./options";
import { Problem } from "./Problem";
import type { TeamBranches } from "./useTeamBranches";

/** Why an address can't be imported, or null. */
export function urlProblem(value: string): string | null {
	const trimmed = value.trim();
	if (!trimmed) return "Enter a GitHub repository URL.";
	if (/^git@/i.test(trimmed)) {
		return "SSH URLs are not supported. Use an HTTPS GitHub URL.";
	}
	try {
		return new URL(trimmed).hostname === "github.com"
			? null
			: "Only github.com URLs are supported.";
	} catch {
		return "That doesn't look like a valid URL.";
	}
}

/** "Jump in to code": a branch of this season's robot, or an import. */
export function JumpInPage({
	team,
	busy,
	onOpen,
	onImport,
}: {
	team: TeamBranches;
	/** Still looking up the student's own work, which decides how to open it. */
	busy: boolean;
	onOpen: (branch: TeamBranch) => void;
	onImport: (url: string) => void;
}) {
	const id = useId();
	const [picked, setPicked] = useState<string | null>(null);
	const [url, setUrl] = useState("");
	const [urlError, setUrlError] = useState<string | null>(null);
	const { code, branches, base } = team;
	const branch =
		branches.find(({ name }) => name === (picked ?? base)) ?? branches[0];
	const ready = code?.state === "ready" ? code : null;

	function submitUrl() {
		const problem = urlProblem(url);
		setUrlError(problem);
		if (!problem) onImport(url.trim());
	}

	return (
		<div className="flex flex-col gap-6 px-6 py-5">
			{!code && <p className="text-[13px] text-muted-foreground">Loading…</p>}
			{ready && (
				<section>
					<label htmlFor={`${id}-branch`} className="text-[15px] font-semibold">
						Which code do you want to open?
					</label>
					{team.loading ? (
						<p className="mt-2 text-[13px] text-muted-foreground">
							Looking at GitHub…
						</p>
					) : team.error ? (
						<div className="mt-2">
							<Problem>{team.error}</Problem>
						</div>
					) : (
						<form
							className="mt-2 flex flex-wrap gap-2.5"
							onSubmit={(event) => {
								event.preventDefault();
								if (branch) onOpen(branch);
							}}
						>
							<div className="min-w-0 flex-1 basis-72">
								<BranchSelect
									id={`${id}-branch`}
									branches={branches}
									base={base}
									value={branch?.name ?? ""}
									onChange={setPicked}
								/>
							</div>
							<button
								type="submit"
								disabled={!branch || busy}
								style={optionStyle("code")}
								className="h-10 rounded-lg px-6 text-[14px] font-bold outline-none hover:brightness-110 focus-visible:ring-3 focus-visible:ring-ring disabled:opacity-60"
							>
								Open
							</button>
						</form>
					)}
					<p className="mt-2 text-[12.5px] leading-snug text-muted-foreground">
						Your first Save makes your own copy, so you can't break anyone
						else's code.
					</p>
					<p className="mt-2 text-[12.5px] leading-snug text-muted-foreground">
						Want to look at an older robot?{" "}
						<a
							href={`https://github.com/orgs/${ready.repo.split("/")[0]}/repositories`}
							target="_blank"
							rel="noreferrer"
							className="font-medium text-foreground underline underline-offset-2"
						>
							Read its code on GitHub
						</a>
						. This project stays open here.
					</p>
				</section>
			)}
			{code && (!ready || ready.canImport) && (
				<section className={ready ? "border-t border-border pt-5" : undefined}>
					<label htmlFor={`${id}-url`} className="text-[15px] font-semibold">
						Import from GitHub
					</label>
					<form
						className="mt-2 flex flex-wrap gap-2.5"
						noValidate
						onSubmit={(event) => {
							event.preventDefault();
							submitUrl();
						}}
					>
						<input
							id={`${id}-url`}
							type="url"
							className="h-10 min-w-0 flex-1 basis-72 rounded-md border border-input bg-transparent px-2.5 text-[13.5px] outline-none placeholder:text-muted-foreground focus-visible:ring-2 focus-visible:ring-ring"
							placeholder="https://github.com/team1234/robot-2026"
							value={url}
							onChange={(event) => {
								setUrl(event.target.value);
								setUrlError(null);
							}}
						/>
						<button
							type="submit"
							style={ready ? undefined : optionStyle("code")}
							className="h-10 rounded-lg border border-foreground/40 px-5 text-[14px] font-semibold outline-none hover:brightness-110 focus-visible:ring-3 focus-visible:ring-ring"
						>
							Import
						</button>
					</form>
					{urlError && (
						<div className="mt-2">
							<Problem>{urlError}</Problem>
						</div>
					)}
					<p className="mt-2 text-[12.5px] leading-snug text-muted-foreground">
						{ready
							? "Only mentors see this. Another team's code can't be saved to GitHub from here."
							: "Load a public team repo. Keeps git history so you can push from the editor terminal once you sign in."}
					</p>
				</section>
			)}
		</div>
	);
}
