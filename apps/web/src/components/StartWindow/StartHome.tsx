import { projectName, projectTimes } from "@/components/TeamSave/ContinueWork";
import { Button } from "@/components/ui/button";
import type { TeamProject } from "@/lib/contracts";
import { optionStyle, START_OPTIONS, type StartOptionId } from "./options";
import { Problem } from "./Problem";

const TEXT: Record<Exclude<StartOptionId, "continue">, string> = {
	code: "Open the robot's code, or a teammate's, and start changing it.",
	guide: "Add a part to the robot, such as an arm, one step at a time.",
	lessons:
		"Practice on your own. It never touches the robot's code, and it isn't saved to GitHub.",
};

function Tile({ id, onClick }: { id: keyof typeof TEXT; onClick: () => void }) {
	const { title, icon: Icon } = START_OPTIONS[id];
	return (
		<button
			type="button"
			onClick={onClick}
			style={optionStyle(id)}
			className="flex min-w-0 flex-1 basis-[200px] flex-col items-start gap-2 rounded-xl p-5 text-left outline-none transition-[filter] hover:brightness-110 focus-visible:ring-3 focus-visible:ring-foreground focus-visible:ring-offset-2 focus-visible:ring-offset-background sm:min-h-44"
		>
			<Icon className="size-8" aria-hidden="true" />
			<span className="text-[18px] font-bold leading-tight">{title}</span>
			<span className="text-[13.5px] leading-snug">{TEXT[id]}</span>
		</button>
	);
}

function workLine({ guide, ...project }: TeamProject): string {
	return guide
		? `${guide.name}: ${guide.title} guide, step ${guide.index + 1} of ${guide.total}`
		: `${projectName(project)} in ${project.repo.split("/")[1]}`;
}

/** The first page: what do you want to do? */
export function StartHome({
	projects,
	loading,
	error,
	showGuides,
	openNow,
	onContinue,
	onPick,
	onClose,
}: {
	projects: TeamProject[];
	loading: boolean;
	error: string | null;
	showGuides: boolean;
	/** Name of the open project, or null when the workspace is empty. */
	openNow: string | null;
	onContinue: (project: TeamProject) => void;
	onPick: (id: StartOptionId) => void;
	onClose: () => void;
}) {
	const { title, icon: Icon } = START_OPTIONS.continue;
	const latest = projects[0];
	const dark = { color: optionStyle("continue").color };
	return (
		<div className="flex flex-col gap-4 px-6 pt-5 pb-5">
			<section
				aria-label={title}
				style={optionStyle("continue")}
				className="flex flex-wrap items-center gap-x-4 gap-y-3 rounded-xl px-5 py-4"
			>
				<Icon className="size-8 shrink-0" aria-hidden="true" />
				<div className="min-w-0 flex-1 basis-60">
					<h3 className="text-[18px] font-bold leading-tight">{title}</h3>
					{latest ? (
						<>
							<p className="mt-1 truncate text-[13.5px] font-medium">
								{workLine(latest)}
							</p>
							<p className="text-[12.5px]">{projectTimes(latest)}</p>
						</>
					) : (
						<p className="mt-1 text-[13.5px]">
							{loading
								? "Looking for your work on GitHub…"
								: "Nothing yet. Work you save shows up here."}
						</p>
					)}
				</div>
				{latest && (
					<div className="flex flex-wrap gap-2">
						{projects.length > 1 && (
							<button
								type="button"
								onClick={() => onPick("continue")}
								style={dark}
								className="h-10 rounded-lg border-2 border-current px-3.5 text-[13.5px] font-semibold outline-none hover:bg-black/10 focus-visible:ring-3 focus-visible:ring-black/50"
							>
								All my work ({projects.length})
							</button>
						)}
						<button
							type="button"
							onClick={() => onContinue(latest)}
							aria-label={`Continue ${projectName(latest)}`}
							className="h-10 rounded-lg bg-[#1f1800] px-5 text-[13.5px] font-semibold text-[#ffe27a] outline-none hover:bg-black focus-visible:ring-3 focus-visible:ring-black/50"
						>
							Continue
						</button>
					</div>
				)}
			</section>
			{error && <Problem>{error}</Problem>}
			<div className="flex flex-wrap gap-4">
				<Tile id="code" onClick={() => onPick("code")} />
				{showGuides && <Tile id="guide" onClick={() => onPick("guide")} />}
				<Tile id="lessons" onClick={() => onPick("lessons")} />
			</div>
			{openNow && (
				<div className="flex flex-wrap items-center justify-between gap-3 border-t border-border pt-4">
					<p className="min-w-0 truncate text-[13px] text-muted-foreground">
						Open now:{" "}
						<strong className="font-semibold text-foreground">{openNow}</strong>
					</p>
					<Button type="button" variant="outline" size="sm" onClick={onClose}>
						Close and go back to it
					</Button>
				</div>
			)}
		</div>
	);
}
