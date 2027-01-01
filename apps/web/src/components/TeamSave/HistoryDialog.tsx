import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogHeader,
	DialogTitle,
} from "@/components/ui/dialog";
import type { TeamHistoryItem } from "@/lib/contracts";
import {
	teamHistoryResponseSchema,
	teamMessageResponseSchema,
} from "@/lib/contracts";
import { clock, errorText, teamFetch } from "./api";

function describeFiles({ files, fileCount }: TeamHistoryItem): string {
	const more = fileCount - files.length;
	return files.join(", ") + (more > 0 ? ` and ${more} more` : "");
}

/** Earlier versions of the project, each of which can be put back. */
export function HistoryDialog({
	workspaceSlug,
	open,
	onOpenChange,
	onRestored,
}: {
	workspaceSlug: string;
	open: boolean;
	onOpenChange: (open: boolean) => void;
	onRestored: () => void;
}) {
	const [items, setItems] = useState<TeamHistoryItem[] | null>(null);
	const [error, setError] = useState<string | null>(null);
	const [restoring, setRestoring] = useState<string | null>(null);

	const load = useCallback(async () => {
		setItems(null);
		setError(null);
		try {
			const history = await teamFetch(
				workspaceSlug,
				"/history",
				teamHistoryResponseSchema,
			);
			setItems(history.items);
		} catch (cause) {
			setError(errorText(cause));
		}
	}, [workspaceSlug]);

	useEffect(() => {
		if (open) void load();
	}, [open, load]);

	async function restore(id: string) {
		setRestoring(id);
		setError(null);
		try {
			const { message } = await teamFetch(
				workspaceSlug,
				"/restore",
				teamMessageResponseSchema,
				{ id },
			);
			toast.success(message);
			onOpenChange(false);
			onRestored();
		} catch (cause) {
			setError(errorText(cause));
		} finally {
			setRestoring(null);
		}
	}

	return (
		<Dialog
			open={open}
			onOpenChange={(next) => !restoring && onOpenChange(next)}
		>
			<DialogContent className="gap-3 sm:max-w-lg">
				<DialogHeader>
					<DialogTitle>History</DialogTitle>
					<DialogDescription>
						Go back to an earlier version. What you have now is kept here too,
						so you can always return to it.
					</DialogDescription>
				</DialogHeader>
				{error && (
					<p role="alert" className="text-sm text-destructive">
						{error}
					</p>
				)}
				{!items && !error && (
					<p className="py-6 text-center text-sm text-muted-foreground">
						Loading…
					</p>
				)}
				{items?.length === 0 && (
					<p className="py-6 text-center text-sm text-muted-foreground">
						Nothing yet. Versions show up here after your first change.
					</p>
				)}
				{items && items.length > 0 && (
					<div className="max-h-[50vh] min-w-0 overflow-y-auto">
						<ul className="flex flex-col pr-3">
							{items.map((item) => (
								<li
									key={item.id}
									className="flex items-center gap-3 border-t border-border py-2.5 first:border-t-0"
								>
									<div className="min-w-0 flex-1">
										<p className="truncate text-sm">
											<span className="font-medium">{clock(item.at)}</span>{" "}
											{item.kind === "save" ? item.note : "Autosave"}
										</p>
										<p className="truncate text-[12px] text-muted-foreground">
											{describeFiles(item)}
										</p>
									</div>
									<Button
										type="button"
										variant="outline"
										size="sm"
										disabled={restoring !== null}
										onClick={() => void restore(item.id)}
									>
										{restoring === item.id ? "Restoring…" : "Restore"}
									</Button>
								</li>
							))}
						</ul>
					</div>
				)}
			</DialogContent>
		</Dialog>
	);
}
