import { FolderClock } from "lucide-react";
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

/** "Continue your work" in the Switch project dialog. */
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
		<section className="mb-5 border-b border-border pb-4">
			<div className="mb-2.5 flex items-center gap-2">
				<FolderClock className="size-3.5 text-muted-foreground" />
				<h3 className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
					Continue your work
				</h3>
			</div>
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
							</p>
						</div>
						<Button
							type="button"
							size="sm"
							className="h-7 px-2.5 text-[12px]"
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
