import { CloudUpload, Loader2 } from "lucide-react";
import { type FormEvent, useId, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
} from "@/components/ui/dialog";
import type { TeamSaveStatus } from "@/lib/contracts";
import { useTeamSave } from "./useTeamSave";

const FIELD =
	"h-9 w-full rounded-md border border-border bg-background px-3 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring";

export function statusText(status: TeamSaveStatus): string {
	if (status.state === "hidden") return "";
	if (status.state === "unavailable") return "Not on GitHub";
	if (status.unsaved) return "Unsaved changes";
	if (status.lastSavedAt) {
		const saved = new Date(status.lastSavedAt);
		const today = saved.toDateString() === new Date().toDateString();
		return `Saved to GitHub ${saved.toLocaleString([], {
			...(today ? {} : { month: "short", day: "numeric" }),
			hour: "numeric",
			minute: "2-digit",
		})}`;
	}
	return "No changes yet";
}

/** A branch-friendly default such as "jan-5" for students who skip the field. */
function todayTopic(): string {
	return new Date()
		.toLocaleDateString("en-US", { month: "short", day: "numeric" })
		.replace(" ", "-")
		.toLowerCase();
}

export function SaveControl({
	workspaceSlug,
}: {
	workspaceSlug: string | null;
}) {
	const { status, saving, save } = useTeamSave(workspaceSlug);
	const [open, setOpen] = useState(false);
	const [note, setNote] = useState("");
	const [topic, setTopic] = useState("");
	const [error, setError] = useState<string | null>(null);
	const topicId = useId();
	const noteId = useId();

	if (status.state === "hidden") return null;
	const ready = status.state === "ready";
	const needsBranch = ready && status.needsBranch;

	async function submit(event: FormEvent) {
		event.preventDefault();
		setError(null);
		try {
			const result = await save({
				note,
				...(needsBranch ? { topic: topic.trim() || todayTopic() } : {}),
			});
			setOpen(false);
			setNote("");
			setTopic("");
			const { url } = result;
			toast.success(result.message, {
				description: result.branch ?? undefined,
				...(url
					? {
							action: {
								label: "View",
								onClick: () => window.open(url, "_blank", "noopener"),
							},
						}
					: {}),
			});
		} catch (cause) {
			setError(cause instanceof Error ? cause.message : "Save didn't finish.");
		}
	}

	return (
		<div className="flex items-center gap-2">
			<span
				role="status"
				className={`whitespace-nowrap text-[12px] ${
					ready && status.unsaved ? "text-foreground" : "text-muted-foreground"
				}`}
				title={ready ? (status.branch ?? undefined) : status.reason}
			>
				{statusText(status)}
			</span>
			<Button
				type="button"
				variant="outline"
				size="sm"
				className="h-8 gap-1.5 px-2.5 text-[12.5px]"
				onClick={() => {
					setError(null);
					setOpen(true);
				}}
				disabled={saving}
			>
				{saving ? (
					<Loader2 className="size-[15px] animate-spin text-muted-foreground" />
				) : (
					<CloudUpload className="size-[15px] text-muted-foreground" />
				)}
				Save
			</Button>
			{/* Stays open while saving so a failure is read where it happened. */}
			<Dialog open={open} onOpenChange={(next) => !saving && setOpen(next)}>
				<DialogContent className="sm:max-w-md">
					<DialogHeader>
						<DialogTitle>
							{ready ? "Save to GitHub" : "This project can't be saved"}
						</DialogTitle>
						<DialogDescription>
							{!ready
								? status.reason
								: needsBranch
									? "Your work goes on its own branch, so it can't break anyone else's code. Anyone can see it on GitHub."
									: `Saves to ${status.branch}. Anyone can see it on GitHub.`}
						</DialogDescription>
					</DialogHeader>
					{ready && (
						<form onSubmit={submit} className="flex flex-col gap-4">
							{needsBranch && (
								<label
									htmlFor={topicId}
									className="flex flex-col gap-1.5 text-sm"
								>
									What are you working on? (optional)
									<input
										id={topicId}
										className={FIELD}
										value={topic}
										onChange={(event) => setTopic(event.target.value)}
										placeholder="faster arm"
										maxLength={80}
										disabled={saving}
									/>
								</label>
							)}
							<label htmlFor={noteId} className="flex flex-col gap-1.5 text-sm">
								What changed? (optional)
								<input
									id={noteId}
									className={FIELD}
									value={note}
									onChange={(event) => setNote(event.target.value)}
									placeholder="Arm stops at the right height"
									maxLength={200}
									disabled={saving}
								/>
							</label>
							{error && (
								<p role="alert" className="text-sm text-destructive">
									{error}
								</p>
							)}
							<DialogFooter>
								<Button type="submit" disabled={saving}>
									{saving ? "Saving…" : "Save"}
								</Button>
							</DialogFooter>
						</form>
					)}
				</DialogContent>
			</Dialog>
		</div>
	);
}
