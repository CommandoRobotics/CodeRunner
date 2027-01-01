import { Compass } from "lucide-react";
import { type FormEvent, useEffect, useId, useState } from "react";
import { Button } from "@/components/ui/button";
import type { GuidesApi } from "./useGuides";

const HEADING =
	"text-[11px] font-semibold uppercase tracking-wider text-muted-foreground";

/** "Guides" in the Switch project window. They add to the open project. */
export function GuideList({
	guides,
	onOpened,
}: {
	guides: GuidesApi;
	onOpened: () => void;
}) {
	const { status, busy, refresh } = guides;
	const [picked, setPicked] = useState<string | null>(null);
	const [name, setName] = useState("");
	const [error, setError] = useState<string | null>(null);
	const nameId = useId();

	// The project may have changed since the page loaded.
	// biome-ignore lint/correctness/useExhaustiveDependencies: once per opening.
	useEffect(() => {
		refresh().catch(() => {});
	}, []);

	if (status.state === "hidden") return null;
	const guide = status.guides.find(({ id }) => id === picked);

	async function finish(result: Promise<string | null>) {
		setError(null);
		const problem = await result;
		if (problem) setError(problem);
		else onOpened();
	}
	function submit(event: FormEvent) {
		event.preventDefault();
		if (!guide) return;
		if (!name.trim()) {
			setError("Give it a name first.");
			return;
		}
		void finish(guides.start(guide.id, name.trim()));
	}

	return (
		<section aria-label="Guides" className="mb-5 border-b border-border pb-4">
			<div className="mb-1 flex items-center gap-2">
				<Compass className="size-3.5 text-muted-foreground" />
				<h3 className={HEADING}>Guides</h3>
			</div>
			<p className="mb-2.5 text-[11.5px] leading-snug text-muted-foreground">
				{status.blocked ??
					"Add something to the robot, one step at a time. Your open project stays as it is."}
			</p>
			{status.started.length > 0 && (
				<ul className="mb-2 flex flex-col gap-2">
					{status.started.map((each) => (
						<li
							key={each.key}
							className="flex items-center gap-3 rounded-md border border-border px-3 py-2"
						>
							<div className="min-w-0 flex-1">
								<p className="truncate text-[13px] font-medium">{each.name}</p>
								<p className="text-[11.5px] text-muted-foreground">
									{each.title} guide · step {each.index + 1} of {each.total}
								</p>
							</div>
							<Button
								type="button"
								size="sm"
								className="h-7 px-2.5 text-[12px]"
								aria-label={`Continue the ${each.name} guide`}
								disabled={busy}
								onClick={() => void finish(guides.open(each.key))}
							>
								Continue
							</Button>
						</li>
					))}
				</ul>
			)}
			{!status.blocked && (
				<div className="grid grid-cols-2 gap-2">
					{status.guides.map((each) => (
						<button
							key={each.id}
							type="button"
							aria-pressed={each.id === picked}
							onClick={() => {
								setPicked(each.id);
								setError(null);
							}}
							className="rounded-md border border-border px-3 py-2 text-left hover:bg-accent/40 aria-pressed:border-primary"
						>
							<span className="block text-[13px] font-medium">
								{each.title}
							</span>
							<span className="block text-[11.5px] leading-snug text-muted-foreground">
								{each.description}
							</span>
						</button>
					))}
				</div>
			)}
			{guide && !status.blocked && (
				<form onSubmit={submit} className="mt-3">
					<label htmlFor={nameId} className="text-[12.5px] font-medium">
						What should it be called?
					</label>
					<div className="mt-1 flex gap-2">
						<input
							id={nameId}
							// biome-ignore lint/a11y/noAutofocus: the student just picked this guide.
							autoFocus
							maxLength={40}
							value={name}
							onChange={(event) => setName(event.target.value)}
							placeholder={guide.example}
							className="h-8 min-w-0 flex-1 rounded-md border border-input bg-transparent px-2.5 text-[12.5px] outline-none focus-visible:ring-1 focus-visible:ring-ring"
						/>
						<Button type="submit" size="sm" className="h-8" disabled={busy}>
							{busy ? "Adding files…" : "Start guide"}
						</Button>
					</div>
					<p className="mt-1 text-[11.5px] text-muted-foreground">
						This names your branch and the new code.
					</p>
				</form>
			)}
			{error && (
				<p role="alert" className="mt-2 text-[12.5px] text-destructive">
					{error}
				</p>
			)}
		</section>
	);
}
