import { askedOptions } from "@frc-coderunner/contracts";
import { Compass } from "lucide-react";
import { type FormEvent, useEffect, useId, useState } from "react";
import { optionStyle } from "@/components/StartWindow/options";
import { Button } from "@/components/ui/button";
import type { GuidesApi } from "./useGuides";

const HEADING =
	"text-[11px] font-semibold uppercase tracking-wider text-muted-foreground";

/** What the server makes of a name; it checks again. */
export function previewNames(
	name: string,
): { branch: string; code: string } | null {
	const words = name.split(/[\s-]+/u).filter(Boolean);
	const code = words
		.map((word) => word.charAt(0).toUpperCase() + word.slice(1))
		.join("");
	if (!/^[A-Z][A-Za-z0-9]+$/u.test(code)) return null;
	return { branch: words.join("-").toLowerCase(), code };
}

/** "Guides" in the Switch project window. They add to the open project. */
export function GuideList({
	guides,
	onOpened,
	only = null,
}: {
	guides: GuidesApi;
	onOpened: () => void;
	/** Shows just this guide's questions; it was picked on the page before. */
	only?: string | null;
}) {
	const { status, busy, refresh } = guides;
	const [picked, setPicked] = useState<string | null>(only);
	const [name, setName] = useState("");
	const [options, setOptions] = useState<Record<string, string>>({});
	const [error, setError] = useState<string | null>(null);
	const nameId = useId();

	// The project may have changed since the page loaded.
	// biome-ignore lint/correctness/useExhaustiveDependencies: once per opening.
	useEffect(() => {
		refresh().catch(() => {});
	}, []);

	if (status.state === "hidden") return null;
	const guide = status.guides.find(({ id }) => id === picked);

	const preview = previewNames(name);

	async function finish(result: Promise<string | null>) {
		setError(null);
		const problem = await result;
		if (problem) setError(problem);
		else onOpened();
	}
	function submit(event: FormEvent) {
		event.preventDefault();
		if (!guide) return;
		if (guide.asksName && !name.trim()) {
			setError("Give it a name first.");
			return;
		}
		if (guide.asksName && !preview) {
			setError(
				"Start the name with a letter. Use only letters, numbers, and dashes.",
			);
			return;
		}
		const asked = askedOptions(guide.options, options);
		const unanswered = asked.find(({ id }) => !options[id]);
		if (unanswered) {
			setError(`Choose an answer for "${unanswered.label}".`);
			return;
		}
		const answers = Object.fromEntries(
			asked.map(({ id }) => [id, options[id] ?? ""]),
		);
		void finish(
			guides.start(
				guide.id,
				guide.asksName ? name.trim() : guide.example,
				answers,
			),
		);
	}

	return (
		<section
			aria-label="Guides"
			className={only ? undefined : "mb-5 border-b border-border pb-4"}
		>
			{!only && (
				<div className="mb-1 flex items-center gap-2">
					<Compass className="size-3.5 text-muted-foreground" />
					<h3 className={HEADING}>Guides</h3>
				</div>
			)}
			{(!only || status.blocked) && (
				<p className="mb-2.5 text-[11.5px] leading-snug text-muted-foreground">
					{status.blocked ??
						"Add something to the robot, one step at a time. Your open project stays as it is."}
				</p>
			)}
			{!only && status.started.length > 0 && (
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
			{!only && !status.blocked && (
				<div className="grid grid-cols-2 gap-2">
					{status.guides.map((each) => (
						<button
							key={each.id}
							type="button"
							aria-pressed={each.id === picked}
							onClick={() => {
								setPicked(each.id);
								setOptions({});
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
			{guide?.blocked && !status.blocked && (
				<p className="mt-3 text-[12.5px]">{guide.blocked}</p>
			)}
			{guide && !guide.blocked && !status.blocked && (
				<form onSubmit={submit} className="mt-3">
					{guide.asksName && (
						<>
							<label htmlFor={nameId} className="text-[12.5px] font-medium">
								What should it be called?
							</label>
							<div className="mt-1 flex">
								<input
									id={nameId}
									// biome-ignore lint/a11y/noAutofocus: the student just picked this guide.
									autoFocus
									maxLength={40}
									value={name}
									onChange={(event) => setName(event.target.value)}
									aria-describedby={`${nameId}-help`}
									placeholder={guide.example}
									className="h-8 min-w-0 flex-1 rounded-md border border-input bg-transparent px-2.5 text-[12.5px] outline-none focus-visible:ring-1 focus-visible:ring-ring"
								/>
							</div>
							<p
								id={`${nameId}-help`}
								className="mt-1 text-[11.5px] text-muted-foreground"
							>
								Use letters, numbers, and dashes, such as <b>{guide.example}</b>
								. No spaces.{" "}
								{preview
									? `In the code, it will be called "${preview.code}".`
									: name.trim()
										? "That name won't work. Start with a letter, and leave out other symbols."
										: null}
							</p>
						</>
					)}
					{askedOptions(guide.options, options).map((option) => {
						const picked = option.choices.find(
							({ id }) => id === options[option.id],
						);
						return (
							<div key={option.id} className="mt-3">
								<label
									htmlFor={`${nameId}-${option.id}`}
									className="text-[12.5px] font-medium"
								>
									{option.label}
								</label>
								<select
									id={`${nameId}-${option.id}`}
									value={options[option.id] ?? ""}
									onChange={(event) =>
										setOptions({ ...options, [option.id]: event.target.value })
									}
									className="mt-1 h-8 w-full rounded-md border border-input bg-background px-2 text-[12.5px] outline-none focus-visible:ring-1 focus-visible:ring-ring"
								>
									<option value="">Choose…</option>
									{option.choices.map((choice) => (
										<option key={choice.id} value={choice.id}>
											{choice.label}
										</option>
									))}
								</select>
								{(picked?.note ?? option.help) && (
									<p className="mt-1 text-[11.5px] leading-snug text-muted-foreground">
										{picked?.note ?? option.help}
									</p>
								)}
							</div>
						);
					})}
					{guide.needs.length > 0 && (
						<div className="mt-3 rounded-md border border-border px-3 py-2 text-[12px]">
							<p className="font-medium">Have these ready</p>
							<ul className="mt-1 list-disc pl-4 leading-relaxed text-muted-foreground">
								{guide.needs.map((need) => (
									<li key={need}>{need}</li>
								))}
							</ul>
						</div>
					)}
					<Button
						type="submit"
						size="sm"
						className="mt-3 h-8"
						style={only ? optionStyle("guide") : undefined}
						disabled={busy}
					>
						{busy ? "Adding files…" : "Start guide"}
					</Button>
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
