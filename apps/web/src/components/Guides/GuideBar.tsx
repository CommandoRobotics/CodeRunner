import {
	ArrowLeft,
	ArrowRight,
	ChevronDown,
	ChevronUp,
	Copy,
	LocateFixed,
	RefreshCw,
	TriangleAlert,
	X,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import type { GuideStep } from "@/lib/contracts";
import { GuideText } from "./GuideText";
import type { GuidesApi } from "./useGuides";

function nextLabel(step: GuideStep, busy: boolean): string {
	if (busy) return step.checked ? "Checking…" : "Next";
	if (step.checked) return "Check and go on";
	return step.done ?? "Next";
}

function CodeToCopy({ code }: { code: string }) {
	const [copied, setCopied] = useState(false);
	return (
		<figure className="rounded-md border border-sky-400/40 bg-slate-950 px-3 py-1.5">
			<figcaption className="mb-1 flex items-center justify-between text-[11px] font-semibold uppercase tracking-wider text-sky-200">
				Code to write
				<button
					type="button"
					onClick={() => {
						navigator.clipboard.writeText(code).then(
							() => setCopied(true),
							() => {},
						);
					}}
					className="flex shrink-0 items-center gap-1 rounded px-1 py-0.5 text-[11.5px] normal-case text-sky-200 hover:text-white"
				>
					<Copy className="size-3.5" />
					{copied ? "Copied" : "Copy"}
				</button>
			</figcaption>
			<pre className="overflow-x-auto font-mono text-[12.5px] leading-relaxed">
				{code}
			</pre>
		</figure>
	);
}

function Step({ guides, step }: { guides: GuidesApi; step: GuideStep }) {
	const [hint, setHint] = useState(false);
	const [shown, setShown] = useState(step.type !== "write");
	const heading = useRef<HTMLHeadingElement>(null);
	// So a screen reader, and the Tab key, start at the new step.
	useEffect(() => heading.current?.focus({ preventScroll: true }), []);

	return (
		<>
			<div className="grid gap-x-6 gap-y-2 md:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
				<div className="min-w-0">
					<h2
						ref={heading}
						tabIndex={-1}
						className="text-[14px] font-semibold outline-none"
					>
						{step.title}
					</h2>
					{step.text.map((paragraph) => (
						<p key={paragraph} className="mt-1 text-[13px] leading-relaxed">
							<GuideText text={paragraph} />
						</p>
					))}
					{step.warning && (
						<p className="mt-2 flex gap-2 rounded-md border border-amber-400 bg-amber-400/15 px-2.5 py-1.5 text-[13px]">
							<TriangleAlert className="mt-0.5 size-4 shrink-0 text-amber-300" />
							<span>
								<GuideText text={step.warning} />
							</span>
						</p>
					)}
				</div>
				<div className="flex min-w-0 flex-col gap-2">
					{step.show && shown && <CodeToCopy code={step.show} />}
					{hint && step.hint && (
						<p className="text-[12.5px] leading-relaxed text-sky-200/80">
							<GuideText text={step.hint} />
						</p>
					)}
					<div className="flex flex-wrap gap-x-3 gap-y-1 text-[12.5px]">
						{step.hint && !hint && (
							<button
								type="button"
								className="underline underline-offset-2"
								onClick={() => setHint(true)}
							>
								Hint
							</button>
						)}
						{step.show && !shown && (
							<button
								type="button"
								className="underline underline-offset-2"
								onClick={() => setShown(true)}
							>
								Show me
							</button>
						)}
						{step.file && (
							<button
								type="button"
								className="flex items-center gap-1 text-sky-200/80 hover:text-white"
								onClick={() => void guides.locate()}
							>
								<LocateFixed className="size-3.5" />
								Find it in {step.file}
							</button>
						)}
					</div>
				</div>
			</div>
			<p className="mt-2 flex items-start gap-1.5 border-t border-sky-400/30 pt-2 text-[14px] font-bold">
				<ArrowRight className="mt-0.5 size-4 shrink-0 text-sky-300" />
				<span>
					<GuideText text={step.action} />
				</span>
			</p>
		</>
	);
}

/** The open guide, across the full width above the editor and AdvantageScope. */
export function GuideBar({
	guides,
	onReconnectEditor,
}: {
	guides: GuidesApi;
	onReconnectEditor: () => void;
}) {
	const [small, setSmall] = useState(false);
	const { status, busy, problems, notice, editorLost } = guides;
	const active = status.state === "ready" ? status.active : null;
	if (!active) return null;
	const { step, index, total } = active;
	const last = index === total - 1;

	return (
		<section
			aria-label={`${active.name} guide`}
			className="max-h-[50vh] shrink-0 overflow-y-auto border border-sky-400 bg-[#0b2447] px-4 py-2.5 text-white"
		>
			<div className="mb-1 flex flex-wrap items-center gap-2 text-[12px]">
				<span className="font-semibold">{active.name} guide</span>
				<span className="text-sky-200/80">
					{step.section} · step {index + 1} of {total}
				</span>
				{small && (
					<span className="min-w-0 truncate font-medium">{step.title}</span>
				)}
				<div className="ml-auto flex items-center gap-1.5">
					{index > 0 && (
						<Button
							type="button"
							variant="outline"
							size="sm"
							className="h-7 gap-1 border-sky-400/50 bg-transparent px-2 text-[12px] text-white hover:bg-white/15 hover:text-white"
							disabled={busy}
							onClick={() => void guides.back()}
						>
							<ArrowLeft className="size-3.5" />
							Back
						</Button>
					)}
					{step.checked && (
						<Button
							type="button"
							variant="ghost"
							size="sm"
							className="h-7 px-2 text-[12px] text-sky-100 hover:bg-white/15 hover:text-white"
							disabled={busy}
							onClick={() => void guides.next(true)}
						>
							Skip
						</Button>
					)}
					<Button
						type="button"
						size="sm"
						className="h-7 gap-1 bg-sky-400 px-3 text-[12px] font-semibold text-slate-950 hover:bg-sky-300"
						disabled={busy}
						onClick={() => void (last ? guides.finish() : guides.next())}
					>
						{last ? "Finish" : nextLabel(step, busy)}
						{!last && <ArrowRight className="size-3.5" />}
					</Button>
					<button
						type="button"
						aria-label={small ? "Show the step" : "Shrink the guide"}
						title={small ? "Show the step" : "Shrink the guide"}
						className="rounded p-1 hover:bg-white/15"
						onClick={() => setSmall(!small)}
					>
						{small ? (
							<ChevronDown className="size-4" />
						) : (
							<ChevronUp className="size-4" />
						)}
					</button>
					<button
						type="button"
						aria-label="Close the guide"
						title="Close. Pick it up again from Switch project."
						className="rounded p-1 hover:bg-white/15"
						onClick={() => void guides.close()}
					>
						<X className="size-4" />
					</button>
				</div>
			</div>
			<div role="alert">
				{problems.map((problem) => (
					<p
						key={problem}
						className="mb-1 text-[13px] font-medium text-red-300"
					>
						<GuideText text={problem} />
					</p>
				))}
			</div>
			{editorLost && (
				<div className="mb-1.5 flex flex-wrap items-center gap-2 text-[13px]">
					<span>
						The code window stopped listening. That happens when the computer
						sleeps. Your work is safe.
					</span>
					<Button
						type="button"
						variant="secondary"
						size="sm"
						className="h-7 gap-1 px-2.5 text-[12px]"
						onClick={() => {
							onReconnectEditor();
							guides.editorReloaded();
						}}
					>
						<RefreshCw className="size-3.5" />
						Reconnect the code window
					</Button>
				</div>
			)}
			{notice && (
				<p role="status" className="mb-1 text-[12px] text-sky-200/80">
					{notice}
				</p>
			)}
			{!small && <Step key={step.id} guides={guides} step={step} />}
		</section>
	);
}
