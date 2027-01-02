import { optionStyle } from "@/components/StartWindow/options";
import { Button } from "@/components/ui/button";
import type { TeamProject } from "@/lib/contracts";
import { clock } from "./api";

export function projectName({ branch, savedAt }: TeamProject): string {
	return savedAt
		? branch.split("/").slice(2).join("/").replaceAll("-", " ")
		: `Unsaved work on ${branch}`;
}

export function projectTimes({ savedAt, autosave }: TeamProject): string {
	return [
		savedAt && `Saved ${clock(savedAt)}`,
		autosave && `Autosaved ${clock(autosave.at)}`,
	]
		.filter(Boolean)
		.join(" · ");
}

/** Every piece of unfinished work, in the start window. */
export function ContinueWork({
	projects,
	loading,
	error,
	onContinue,
}: {
	projects: TeamProject[];
	loading: boolean;
	error: string | null;
	onContinue: (project: TeamProject) => void;
}) {
	if (!loading && !error && projects.length === 0) return null;
	return (
		<section aria-label="Continue your work">
			{loading && (
				<p className="py-2 text-[12.5px] text-muted-foreground">
					Looking for your work on GitHub…
				</p>
			)}
			{error && (
				<p role="alert" className="py-1 text-[12.5px] text-destructive">
					{error}
				</p>
			)}
			<ul className="flex flex-col gap-2">
				{projects.map((project) => (
					<li
						key={`${project.repo} ${project.branch}`}
						className="flex items-center gap-3 rounded-md border border-border px-3 py-2"
					>
						<div className="min-w-0 flex-1">
							<p className="truncate text-[13px] font-medium">
								{projectName(project)}
							</p>
							<p className="truncate text-[11.5px] text-muted-foreground">
								{project.repo.split("/")[1]} · {projectTimes(project)}
								{project.guide &&
									` · ${project.guide.title} guide, step ${project.guide.index + 1} of ${project.guide.total}`}
							</p>
						</div>
						<Button
							type="button"
							size="sm"
							className="h-7 px-2.5 text-[12px]"
							style={optionStyle("continue")}
							aria-label={`Continue ${projectName(project)}`}
							onClick={() => onContinue(project)}
						>
							Continue
						</Button>
					</li>
				))}
			</ul>
		</section>
	);
}
