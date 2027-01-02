import {
	CircleAlert,
	CircleCheck,
	CircleHelp,
	ClipboardCheck,
	Copy,
	Loader2,
} from "lucide-react";
import { toast } from "sonner";
import { clock } from "@/components/TeamSave/api";
import { Button } from "@/components/ui/button";
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
} from "@/components/ui/dialog";
import type { TeamCheckResult, TeamCheckRunning } from "@/lib/contracts";
import { HEADINGS, type TeamCheckState } from "./useTeamCheck";

const ICONS = {
	pass: CircleCheck,
	fail: CircleAlert,
	"could-not-check": CircleHelp,
};
const COLORS = {
	pass: "text-emerald-400",
	fail: "text-red-400",
	"could-not-check": "text-amber-400",
};

const INTRO: Record<TeamCheckResult["result"], string> = {
	pass: "The code builds and runs in simulation. Still test it on the robot.",
	fail: "Start with the first problem. The rest often go away with it.",
	"could-not-check": "This doesn't mean anything is wrong with your code.",
};

export function phaseText(running: TeamCheckRunning): string {
	switch (running.phase) {
		case "waiting":
			return running.ahead > 0
				? `Waiting for ${running.ahead + 1} other checks to finish…`
				: "Waiting for another check to finish…";
		case "starting":
			return "Getting ready…";
		case "building":
			return "Building the code and running its tests…";
		case "simulating":
			return "Running auto and teleop in simulation…";
	}
}

function statusText(result: TeamCheckResult): string {
	if (!result.current) return "Changed since last check";
	return `${HEADINGS[result.result]} ${clock(result.finishedAt)}`;
}

export function CheckControl({ check }: { check: TeamCheckState }) {
	const { status, open, setOpen, start, cancel, blocked, setBlocked } = check;
	if (status.state === "hidden") return null;
	const { running, last } = status;
	const Icon = last?.current ? ICONS[last.result] : ClipboardCheck;
	const where =
		last?.file && last.line ? `${last.file}, line ${last.line}` : "";

	return (
		<div className="flex items-center gap-2">
			{last && (
				<button
					type="button"
					className="whitespace-nowrap text-[12px] text-muted-foreground underline-offset-2 hover:underline"
					onClick={() => setOpen(true)}
				>
					{statusText(last)}
				</button>
			)}
			<Button
				type="button"
				variant="outline"
				size="sm"
				className="h-8 gap-1.5 px-2.5 text-[12.5px]"
				title="Build the code and try it in simulation"
				onClick={() => {
					// Nothing changed, so the answer would be the same.
					if (running || last?.current) setOpen(true);
					else start();
				}}
			>
				{running ? (
					<Loader2 className="size-[15px] animate-spin text-muted-foreground" />
				) : (
					<Icon
						className={`size-[15px] ${last?.current ? COLORS[last.result] : "text-muted-foreground"}`}
					/>
				)}
				{running ? "Checking…" : "Check"}
			</Button>

			<Dialog open={open} onOpenChange={setOpen}>
				<DialogContent className="sm:max-w-2xl">
					{last ? (
						<>
							<DialogHeader>
								<DialogTitle className="flex items-center gap-2">
									<ResultIcon result={last.result} />
									{HEADINGS[last.result]}
								</DialogTitle>
								<DialogDescription>
									{last.current
										? INTRO[last.result]
										: "Your code has changed since this check, so check again."}
								</DialogDescription>
							</DialogHeader>
							{where && (
								<Button
									type="button"
									variant="secondary"
									className="h-auto justify-start whitespace-normal break-all text-left"
									onClick={() => void check.showProblem(where)}
								>
									Show me: {where}
								</Button>
							)}
							<pre className="max-h-[45vh] overflow-auto whitespace-pre-wrap break-words rounded-md border border-border bg-muted/40 p-3 font-mono text-[12.5px] leading-relaxed">
								{last.summary}
							</pre>
							<DialogFooter>
								{last.result !== "pass" && (
									<Button
										type="button"
										variant="outline"
										onClick={() => void copyForAi(last)}
									>
										<Copy className="size-4" />
										Copy for AI
									</Button>
								)}
								<Button type="button" onClick={start}>
									Check again
								</Button>
							</DialogFooter>
						</>
					) : (
						<>
							<DialogHeader>
								<DialogTitle>Checking your code</DialogTitle>
								<DialogDescription>
									Usually under a minute. The first time takes longer. You can
									close this and keep working.
								</DialogDescription>
							</DialogHeader>
							<p role="status" className="flex items-center gap-2 text-sm">
								<Loader2 className="size-4 shrink-0 animate-spin text-muted-foreground" />
								{running ? phaseText(running) : "Starting…"}
							</p>
							{running?.stoppedSimulation && (
								<p className="text-sm text-muted-foreground">
									Your simulation was stopped, because the two can't run
									together. Press Start when the check is done.
								</p>
							)}
							<DialogFooter>
								<Button
									type="button"
									variant="outline"
									onClick={() => void cancel()}
								>
									Cancel check
								</Button>
								<Button type="button" onClick={() => setOpen(false)}>
									Keep working
								</Button>
							</DialogFooter>
						</>
					)}
				</DialogContent>
			</Dialog>

			<Dialog
				open={blocked !== null && running !== null}
				onOpenChange={(next) => !next && setBlocked(null)}
			>
				<DialogContent className="sm:max-w-md">
					<DialogHeader>
						<DialogTitle>A check is running</DialogTitle>
						<DialogDescription>
							The simulation can't run until it's done. Wait for it, or cancel
							the check and start now.
						</DialogDescription>
					</DialogHeader>
					<DialogFooter>
						<Button
							type="button"
							variant="outline"
							onClick={() => {
								const begin = blocked;
								setBlocked(null);
								void cancel().then(() => begin?.());
							}}
						>
							Cancel check and start
						</Button>
						<Button type="button" onClick={() => setBlocked(null)}>
							Wait for the check
						</Button>
					</DialogFooter>
				</DialogContent>
			</Dialog>
		</div>
	);
}

function ResultIcon({ result }: { result: TeamCheckResult["result"] }) {
	const Icon = ICONS[result];
	return <Icon className={`size-5 shrink-0 ${COLORS[result]}`} />;
}

async function copyForAi(result: TeamCheckResult): Promise<void> {
	const text = [
		"I'm working on FRC robot code in Java (WPILib). Our robot check said:",
		"",
		HEADINGS[result.result],
		result.summary,
		"",
		"Explain the first problem in plain words and show me how to fix it.",
	].join("\n");
	try {
		await navigator.clipboard.writeText(text);
		toast.success("Copied. Paste it into your AI assistant.");
	} catch {
		toast.error("Couldn't copy. Select the text and copy it instead.");
	}
}
