import {
	ChevronDown,
	ChevronRight,
	Cpu,
	Folder,
	RotateCcw,
	Terminal,
} from "lucide-react";
import {
	type CSSProperties,
	useCallback,
	useEffect,
	useMemo,
	useRef,
	useState,
} from "react";
import { GuideList } from "@/components/Guides/GuideList";
import type { GuidesApi } from "@/components/Guides/useGuides";
import {
	branchName,
	GuidePage,
	JumpInPage,
	optionStyle,
	Problem,
	START_OPTIONS,
	StartHome,
	type StartOptionId,
	useTeamBranches,
} from "@/components/StartWindow";
import { clock, errorText, fileCount } from "@/components/TeamSave/api";
import { ContinueWork, projectName } from "@/components/TeamSave/ContinueWork";
import {
	type BackupState,
	isOpenNow,
	useSwitchSafety,
} from "@/components/TeamSave/useSwitchSafety";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
} from "@/components/ui/dialog";
import { ScrollArea } from "@/components/ui/scroll-area";
import { useLessons } from "@/hooks/useLessons";
import { type ProjectSwapKind, useProjectSwap } from "@/hooks/useProjectSwap";
import type {
	LessonCatalogEntry,
	LessonModule,
	TeamBranch,
	TeamProject,
} from "@/lib/contracts";
import { cn } from "@/lib/utils";
import {
	catalogContainsModule,
	countCatalogModules,
	findCatalogModule,
	folderPathKey,
	groupCatalogBlocks,
} from "./module-groups";

interface SwitchProjectDialogProps {
	open: boolean;
	onOpenChange: (open: boolean) => void;
	workspaceSlug: string | null;
	currentModule: string | null;
	/** An empty workspace has nothing to discard, so loads skip the confirm step. */
	projectEmpty: boolean;
	/** Called after a project swap finishes successfully. */
	onSwapComplete: () => void;
	/** Leaves the Guides section out when missing. */
	guides?: GuidesApi | undefined;
}

type Pending =
	| { kind: "lesson"; module: LessonModule }
	| { kind: "reset"; module: LessonModule }
	| { kind: "import"; url: string }
	| { kind: "continue"; project: TeamProject };

function KindTag({ kind }: { kind: LessonModule["kind"] }) {
	const isRobot = kind === "robot";
	return (
		<Badge
			variant="outline"
			className="gap-1 border-border/70 px-1.5 py-0 text-[10px] font-medium uppercase tracking-wide text-muted-foreground"
		>
			{isRobot ? <Cpu className="size-3" /> : <Terminal className="size-3" />}
			{isRobot ? "Robot" : "Console"}
		</Badge>
	);
}

interface ModuleCardProps {
	module: LessonModule;
	/** Position shown before the title; omitted when the list is unnumbered. */
	number: number | null;
	isCurrent: boolean;
	onChoose: (module: LessonModule) => void;
	onReset: (module: LessonModule) => void;
}

function ModuleCard({
	module,
	number,
	isCurrent,
	onChoose,
	onReset,
}: ModuleCardProps) {
	return (
		<div
			className={cn(
				"group relative flex flex-col rounded-lg border bg-card/40 p-3 transition-colors",
				isCurrent
					? "border-primary/60 ring-1 ring-primary/40"
					: "border-border hover:border-border/80 hover:bg-accent/40",
			)}
		>
			<div className="mb-1 flex items-start justify-between gap-2">
				<h4 className="text-[13px] font-semibold leading-tight text-foreground">
					{number !== null && `${number}. `}
					{module.title}
				</h4>
				<KindTag kind={module.kind} />
			</div>
			<p className="mb-3 line-clamp-2 flex-1 text-[11.5px] leading-snug text-muted-foreground">
				{module.description}
			</p>
			<div className="flex items-center justify-between">
				{isCurrent ? (
					<span className="text-[10.5px] font-medium uppercase tracking-wide text-primary">
						Current
					</span>
				) : (
					<span />
				)}
				{isCurrent ? (
					<Button
						type="button"
						variant="ghost"
						size="sm"
						className="h-7 gap-1.5 px-2 text-[12px]"
						onClick={() => onReset(module)}
					>
						<RotateCcw className="size-3.5" />
						Reset
					</Button>
				) : (
					<Button
						type="button"
						size="sm"
						className="h-7 px-3 text-[12px]"
						style={optionStyle("lessons")}
						onClick={() => onChoose(module)}
					>
						Load
					</Button>
				)}
			</div>
		</div>
	);
}

interface ModuleGridProps {
	modules: LessonModule[];
	/** Number of the grid's first module, or null to leave the grid unnumbered. */
	firstNumber: number | null;
	currentModule: string | null;
	onChoose: (module: LessonModule) => void;
	onReset: (module: LessonModule) => void;
}

function ModuleGrid({
	modules,
	firstNumber,
	currentModule,
	onChoose,
	onReset,
}: ModuleGridProps) {
	return (
		<div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
			{modules.map((module, index) => (
				<ModuleCard
					key={module.id}
					module={module}
					number={firstNumber === null ? null : firstNumber + index}
					isCurrent={module.id === currentModule}
					onChoose={onChoose}
					onReset={onReset}
				/>
			))}
		</div>
	);
}

interface CatalogTreeProps {
	entries: LessonCatalogEntry[];
	path: string[];
	depth: number;
	currentModule: string | null;
	collapsedFolders: Set<string>;
	onToggleFolder: (key: string) => void;
	onChoose: (module: LessonModule) => void;
	onReset: (module: LessonModule) => void;
}

function CatalogTree({
	entries,
	path,
	depth,
	currentModule,
	collapsedFolders,
	onToggleFolder,
	onChoose,
	onReset,
}: CatalogTreeProps) {
	const blocks = groupCatalogBlocks(entries);
	// Number lessons only in a list with no (visible) folders, so a number never
	// jumps across a folder. A flat catalog counts 1, 2, 3; a folder holding only
	// lessons counts its own from 1.
	const numbered = blocks.every((block) => block.type === "modules");
	let nextNumber = 1;

	return (
		<div className={cn(depth > 0 && "ml-3 border-l border-border/60 pl-3")}>
			{blocks.map((block, index) => {
				if (block.type === "modules") {
					const firstNumber = numbered ? nextNumber : null;
					nextNumber += block.modules.length;
					return (
						<div
							key={`modules-${block.modules[0]?.id}`}
							className={cn(index > 0 && "mt-3")}
						>
							<ModuleGrid
								modules={block.modules}
								firstNumber={firstNumber}
								currentModule={currentModule}
								onChoose={onChoose}
								onReset={onReset}
							/>
						</div>
					);
				}

				const folderPath = [...path, block.folder.folder];
				const folderKey = folderPathKey(folderPath);
				const expanded = !collapsedFolders.has(folderKey);
				const contentId = `lesson-folder-${encodeURIComponent(folderPath.join("/"))}`;
				const hasCurrent = catalogContainsModule(
					block.folder.modules,
					currentModule,
				);
				return (
					<section
						key={`folder-${folderKey}`}
						className={cn(index > 0 && "mt-3")}
					>
						<button
							type="button"
							aria-expanded={expanded}
							aria-controls={contentId}
							onClick={() => onToggleFolder(folderKey)}
							className="-mx-1 mb-2 flex w-[calc(100%+0.5rem)] items-center gap-1.5 rounded-md px-1 py-1 text-left transition-colors hover:bg-accent/40"
						>
							{expanded ? (
								<ChevronDown className="size-3.5 shrink-0 text-muted-foreground" />
							) : (
								<ChevronRight className="size-3.5 shrink-0 text-muted-foreground" />
							)}
							<Folder className="size-3.5 shrink-0 text-muted-foreground" />
							<span className="min-w-0 flex-1">
								<span className="block truncate text-[12px] font-semibold text-foreground">
									{block.folder.folder}
								</span>
								{block.folder.description && (
									<span className="block truncate text-[11px] font-normal text-muted-foreground">
										{block.folder.description}
									</span>
								)}
							</span>
							<span className="shrink-0 text-[10.5px] tabular-nums text-muted-foreground">
								{countCatalogModules(block.folder.modules)}
							</span>
							{hasCurrent && (
								<span className="shrink-0 text-[10px] font-medium uppercase tracking-wide text-primary">
									Current
								</span>
							)}
						</button>
						{expanded && (
							<div id={contentId}>
								<CatalogTree
									entries={block.folder.modules}
									path={folderPath}
									depth={depth + 1}
									currentModule={currentModule}
									collapsedFolders={collapsedFolders}
									onToggleFolder={onToggleFolder}
									onChoose={onChoose}
									onReset={onReset}
								/>
							</div>
						)}
					</section>
				);
			})}
		</div>
	);
}

/** The option a page belongs to, in its color, so it's clear what comes next. */
function PageHeader({
	page,
	heading,
	onBack,
}: {
	page: StartOptionId;
	/** Whether this is the window's title, or only says where you are. */
	heading: boolean;
	onBack: (() => void) | null;
}) {
	const { title, icon: Icon } = START_OPTIONS[page];
	return (
		<div
			style={optionStyle(page)}
			className="flex min-h-14 items-center gap-3 px-5 py-2.5 pr-12"
		>
			{onBack && (
				<button
					type="button"
					onClick={onBack}
					className="h-9 rounded-lg border-2 border-current px-3 text-[13px] font-semibold outline-none hover:bg-black/10 focus-visible:ring-3 focus-visible:ring-current"
				>
					Back
				</button>
			)}
			<Icon className="size-6 shrink-0" aria-hidden="true" />
			{heading ? (
				<DialogTitle className="text-[17px] font-bold">{title}</DialogTitle>
			) : (
				<p className="text-[17px] font-bold">{title}</p>
			)}
		</div>
	);
}

function ContinueSummary({ project }: { project: TeamProject }) {
	const { autosave, savedAt, repo } = project;
	return (
		<>
			This opens your work in{" "}
			<strong className="text-foreground">{repo.split("/")[1]}</strong>.
			{autosave &&
				(savedAt
					? ` You have autosaved work from ${clock(autosave.at)}, newer than your last Save at ${clock(savedAt)}. ${fileCount(autosave.files)}.`
					: ` It was autosaved at ${clock(autosave.at)} and never saved. ${fileCount(autosave.files)}.`)}
		</>
	);
}

function BackupNotice({ backup }: { backup: BackupState }) {
	if (backup.state === "off") return null;
	if (backup.state === "failed") {
		return (
			<div className="mt-3">
				<Problem>
					Your current work isn't backed up. {backup.reason} Switching now would
					lose it.
				</Problem>
			</div>
		);
	}
	return (
		<p role="status" className="mt-3 text-[12.5px] text-muted-foreground">
			{backup.state === "working"
				? "Backing up your current work to GitHub…"
				: backup.state === "safe"
					? "Your current work is safe on GitHub. Find it later under Continue your work."
					: backup.reason}
		</p>
	);
}

export function SwitchProjectDialog({
	open,
	onOpenChange,
	workspaceSlug,
	currentModule,
	projectEmpty,
	onSwapComplete,
	guides,
}: SwitchProjectDialogProps) {
	const { modules, error, loading } = useLessons(open ? workspaceSlug : null);
	const { state, startSwap, reset } = useProjectSwap(workspaceSlug);
	const safety = useSwitchSafety(open ? workspaceSlug : null);
	const team = useTeamBranches(open ? workspaceSlug : null);
	/** The option being used, or null on the first page. */
	const [page, setPage] = useState<StartOptionId | null>(null);
	/** A picked guide. Its questions come once the code it goes into is open. */
	const [guide, setGuide] = useState<{ id: string; ready: boolean } | null>(
		null,
	);
	const titleRef = useRef<HTMLHeadingElement>(null);
	const [branchError, setBranchError] = useState<string | null>(null);
	const [backup, setBackup] = useState<BackupState>({ state: "off" });
	/** The work to open once its repository has been imported. */
	const [opening, setOpening] = useState<{
		project: TeamProject;
		autosave: string | null;
	} | null>(null);
	const [openResult, setOpenResult] = useState<{
		ok: boolean;
		message: string;
	} | null>(null);

	const [pending, setPending] = useState<Pending | null>(null);
	const [collapsedFolders, setCollapsedFolders] = useState<Set<string>>(
		new Set(),
	);

	const imported = state.status === "done" && state.success === true;
	const openingWork = imported && opening !== null && openResult === null;
	const running =
		state.status === "connecting" || state.status === "running" || openingWork;
	const finished =
		(state.status === "done" || state.status === "error") && !openingWork;
	const succeeded = imported && openResult?.ok !== false;

	// Earlier work needs its branch opened after the import; the editor reloads
	// once, when everything is in place.
	const { openProject } = safety;
	useEffect(() => {
		if (!openingWork || !opening) return;
		let cancelled = false;
		openProject(opening.project, opening.autosave)
			.then((message) => ({ ok: true, message }))
			.catch((cause) => ({
				ok: false,
				message: `${errorText(cause)} Your work is still on GitHub.`,
			}))
			.then((result) => {
				if (!cancelled) setOpenResult(result);
			});
		return () => {
			cancelled = true;
		};
	}, [openingWork, opening, openProject]);

	// Notify the parent once a swap lands successfully.
	useEffect(() => {
		if (imported && !openingWork) {
			onSwapComplete();
		}
	}, [imported, openingWork, onSwapComplete]);

	// With the code in place, a picked guide goes on to its questions.
	useEffect(() => {
		if (!succeeded || openingWork || !guide || guide.ready) return;
		setGuide({ ...guide, ready: true });
		setPending(null);
		setOpening(null);
		setOpenResult(null);
		reset();
	}, [succeeded, openingWork, guide, reset]);

	const resetAll = useCallback(() => {
		setPending(null);
		setOpening(null);
		setOpenResult(null);
		setPage(null);
		setGuide(null);
		setBranchError(null);
		setCollapsedFolders(new Set());
		reset();
	}, [reset]);

	const handleClose = useCallback(() => {
		if (running) return; // never close mid-swap
		resetAll();
		onOpenChange(false);
	}, [running, resetAll, onOpenChange]);

	const run = useCallback(
		(next: Pending, autosave: string | null = null) => {
			setOpening(
				next.kind === "continue" ? { project: next.project, autosave } : null,
			);
			setOpenResult(null);
			const target: ProjectSwapKind =
				next.kind === "import"
					? { kind: "import", url: next.url }
					: next.kind === "continue"
						? {
								kind: "import",
								url: `https://github.com/${next.project.repo}`,
							}
						: { kind: "lesson", moduleId: next.module.id };
			startSwap(target);
		},
		[startSwap],
	);

	const { backup: backUp } = safety;
	const startBackup = useCallback(async () => {
		setBackup({ state: "working" });
		setBackup(await backUp());
	}, [backUp]);

	const choose = useCallback(
		(next: Pending) => {
			const autosave = next.kind === "continue" && next.project.autosave;
			if (projectEmpty && !autosave) {
				run(next);
				return;
			}
			setPending(next);
			if (projectEmpty) setBackup({ state: "safe" });
			else void startBackup();
		},
		[projectEmpty, run, startBackup],
	);

	const openBranch = useCallback(
		(branch: TeamBranch) => {
			if (team.code?.state !== "ready") return;
			const { repo } = team.code;
			setBranchError(null);
			if (branch.mine) {
				// The student's own branch may have an autosave newer than what is on
				// it, so open it the way Continue your work does.
				const project = safety.projects.find(
					(each) => each.repo === repo && each.branch === branch.name,
				);
				if (project) {
					choose({ kind: "continue", project });
					return;
				}
				if (safety.listError) {
					setBranchError(safety.listError);
					return;
				}
			}
			choose({
				kind: "import",
				url: `https://github.com/${repo}/tree/${branch.name}`,
			});
		},
		[team.code, safety.projects, safety.listError, choose],
	);

	const goBack = useCallback(() => {
		setBranchError(null);
		if (guide) setGuide(null);
		else setPage(null);
	}, [guide]);

	const chooseModule = useCallback(
		(module: LessonModule) => choose({ kind: "lesson", module }),
		[choose],
	);

	const resetModule = useCallback(
		(module: LessonModule) => {
			setPending({ kind: "reset", module });
			void startBackup();
		},
		[startBackup],
	);

	const toggleFolder = useCallback((folder: string) => {
		setCollapsedFolders((previous) => {
			const next = new Set(previous);
			if (next.has(folder)) next.delete(folder);
			else next.add(folder);
			return next;
		});
	}, []);

	const importName = useMemo(() => {
		if (pending?.kind !== "import") return "";
		const match = /github\.com\/([^/]+\/[^/]+)(?:\/tree\/(.+))?/i.exec(
			pending.url,
		);
		const repo = match?.[1]?.replace(/\.git$/, "");
		if (!repo) return pending.url;
		return match?.[2] ? `${match[2]} from ${repo}` : repo;
	}, [pending]);

	const openNow = useMemo(() => {
		if (projectEmpty) return null;
		const { current } = safety;
		if (current?.branch?.startsWith("work/")) {
			return branchName(current.branch);
		}
		if (current?.branch) {
			return `${current.branch} in ${current.repo.split("/")[1]}`;
		}
		return findCatalogModule(modules, currentModule)?.title ?? "your project";
	}, [projectEmpty, safety, modules, currentModule]);

	const losesWork = backup.state !== "working" && backup.state !== "safe";
	const showConfirm = pending !== null && state.status === "idle";
	const showProgress = running || finished;

	return (
		<Dialog
			open={open}
			onOpenChange={(v) => {
				if (!v) handleClose();
			}}
		>
			<DialogContent
				className={cn(
					"gap-0 overflow-hidden p-0",
					page &&
						"[&_[data-slot=dialog-close]]:top-3.5 [&_[data-slot=dialog-close]]:text-(--on-header) [&_[data-slot=dialog-close]]:hover:bg-black/10",
					showProgress || showConfirm
						? "sm:max-w-md"
						: page
							? "sm:max-w-2xl"
							: "sm:max-w-3xl",
				)}
				// A highlighted option would look like the recommended one.
				initialFocus={titleRef}
				style={
					page
						? ({
								boxShadow: `0 0 0 2px ${START_OPTIONS[page].color}`,
								"--on-header": START_OPTIONS[page].text,
							} as CSSProperties)
						: undefined
				}
				showCloseButton={!running}
			>
				{page && (
					<PageHeader
						page={page}
						heading={!showConfirm && !showProgress}
						onBack={showConfirm || showProgress ? null : goBack}
					/>
				)}

				{/* ── First page ─────────────────────────────────────────── */}
				{!page && (
					<>
						<DialogHeader className="px-6 pt-5">
							<DialogTitle
								ref={titleRef}
								tabIndex={-1}
								className="text-[20px] font-semibold outline-none"
							>
								What do you want to do?
							</DialogTitle>
						</DialogHeader>
						<div className="max-h-[80vh] overflow-y-auto">
							<StartHome
								projects={safety.projects}
								loading={safety.loading}
								error={safety.listError}
								showGuides={guides?.status.state === "ready"}
								openNow={openNow}
								onContinue={(project) => {
									if (!projectEmpty && isOpenNow(project, safety.current)) {
										handleClose();
										return;
									}
									setPage("continue");
									choose({ kind: "continue", project });
								}}
								onPick={setPage}
								onClose={handleClose}
							/>
						</div>
					</>
				)}

				{/* ── The picked option ──────────────────────────────────── */}
				{page && !showConfirm && !showProgress && (
					<div className="max-h-[70vh] overflow-y-auto">
						{branchError && (
							<div className="px-6 pt-5">
								<Problem>{branchError}</Problem>
							</div>
						)}
						{page === "continue" && (
							<div className="px-6 py-5">
								<ContinueWork
									projects={safety.projects}
									loading={safety.loading}
									error={safety.listError}
									onContinue={(project) =>
										choose({ kind: "continue", project })
									}
								/>
							</div>
						)}
						{page === "code" && (
							<JumpInPage
								team={team}
								busy={safety.loading}
								onOpen={openBranch}
								onImport={(url) => choose({ kind: "import", url })}
							/>
						)}
						{page === "guide" &&
							guides &&
							(guide?.ready ? (
								<div className="px-6 py-5">
									<GuideList
										guides={guides}
										only={guide.id}
										onOpened={handleClose}
									/>
								</div>
							) : (
								<GuidePage
									guides={guides}
									team={team}
									openNow={openNow}
									busy={safety.loading}
									onStart={(id, branch) => {
										setGuide({ id, ready: branch === null });
										if (branch) openBranch(branch);
									}}
									onOpened={handleClose}
								/>
							))}
						{page === "lessons" && (
							<div className="px-6 py-5">
								<p className="mb-3 text-[12.5px] text-muted-foreground">
									Lessons aren't saved to GitHub. Opening something else loses
									the changes you made in one.
								</p>
								{error && (
									<div className="mb-3">
										<Problem>{error}</Problem>
									</div>
								)}
								{loading && modules.length === 0 && (
									<p className="py-6 text-center text-[12.5px] text-muted-foreground">
										Loading lessons…
									</p>
								)}
								{!loading && countCatalogModules(modules) === 0 && !error && (
									<p className="py-6 text-center text-[12.5px] text-muted-foreground">
										No lessons are available yet.
									</p>
								)}

								<CatalogTree
									entries={modules}
									path={[]}
									depth={0}
									currentModule={currentModule}
									collapsedFolders={collapsedFolders}
									onToggleFolder={toggleFolder}
									onChoose={chooseModule}
									onReset={resetModule}
								/>
							</div>
						)}
					</div>
				)}

				{/* ── Confirm ────────────────────────────────────────────── */}
				{showConfirm && pending && (
					<div className="p-5">
						<DialogHeader>
							<DialogTitle className="text-[15px]">
								{pending.kind === "reset"
									? "Reset this lesson?"
									: pending.kind === "continue"
										? projectName(pending.project)
										: losesWork
											? "Discard current work?"
											: "Switch project?"}
							</DialogTitle>
							<DialogDescription className="text-[12.5px]">
								{pending.kind === "import" ? (
									<>
										This replaces your workspace with{" "}
										<strong className="text-foreground">{importName}</strong>.
									</>
								) : pending.kind === "continue" ? (
									<ContinueSummary project={pending.project} />
								) : pending.kind === "reset" ? (
									<>
										This reloads{" "}
										<strong className="text-foreground">
											{pending.module.title}
										</strong>{" "}
										from scratch (latest version).
									</>
								) : (
									<>
										This loads{" "}
										<strong className="text-foreground">
											{pending.module.title}
										</strong>
										.
									</>
								)}
								{(backup.state === "off" || backup.state === "unavailable") &&
									" Any changes in your current workspace will be lost."}
							</DialogDescription>
						</DialogHeader>
						{!projectEmpty && <BackupNotice backup={backup} />}
						<DialogFooter className="mt-5">
							<Button
								type="button"
								variant="outline"
								onClick={() => {
									setPending(null);
									setGuide(null);
								}}
							>
								Back
							</Button>
							{backup.state === "failed" && (
								<Button
									type="button"
									variant="outline"
									onClick={() => void startBackup()}
								>
									Try again
								</Button>
							)}
							{pending.kind === "continue" && pending.project.autosave ? (
								<>
									{pending.project.savedAt && (
										<Button
											type="button"
											variant="outline"
											disabled={backup.state === "working"}
											onClick={() => run(pending)}
										>
											Use last Save
										</Button>
									)}
									<Button
										type="button"
										style={page ? optionStyle(page) : undefined}
										disabled={backup.state === "working"}
										onClick={() =>
											run(pending, pending.project.autosave?.id ?? null)
										}
									>
										Restore autosave
									</Button>
								</>
							) : (
								<Button
									type="button"
									variant={backup.state === "failed" ? "outline" : "default"}
									style={
										page && backup.state !== "failed"
											? optionStyle(page)
											: undefined
									}
									disabled={backup.state === "working"}
									onClick={() => run(pending)}
								>
									{backup.state === "failed"
										? "Discard my work"
										: pending.kind === "reset"
											? "Reset"
											: "Continue"}
								</Button>
							)}
						</DialogFooter>
					</div>
				)}

				{/* ── Progress ───────────────────────────────────────────── */}
				{showProgress && (
					<div className="p-5">
						<DialogHeader>
							<DialogTitle className="text-[15px]">
								{state.status === "done" && !openingWork
									? succeeded
										? "Project ready"
										: "Something went wrong"
									: state.status === "error"
										? "Something went wrong"
										: "Loading project…"}
							</DialogTitle>
							{(openingWork || state.detail) && (
								<DialogDescription className="text-[12.5px]">
									{openingWork ? "Opening your work…" : state.detail}
								</DialogDescription>
							)}
						</DialogHeader>

						{running && (
							<div className="mt-4 h-1.5 w-full overflow-hidden rounded-full bg-muted">
								<div
									style={page ? optionStyle(page) : undefined}
									className="h-full w-3/5 animate-pulse rounded-full bg-primary"
								/>
							</div>
						)}

						{state.logLines.length > 0 && (
							<ScrollArea className="mt-3 max-h-32 rounded-md border border-border bg-muted/30 p-2">
								<div className="space-y-0.5 font-mono text-[11px] text-muted-foreground">
									{state.logLines.map((line, i) => (
										// biome-ignore lint/suspicious/noArrayIndexKey: append-only log output
										<p key={i}>{line}</p>
									))}
								</div>
							</ScrollArea>
						)}

						{finished && (openResult?.message || state.message) && (
							<p
								className={cn(
									"mt-3 text-[12.5px]",
									succeeded ? "text-foreground" : "font-medium text-foreground",
								)}
							>
								{openResult?.message ?? state.message}
							</p>
						)}

						{finished && (
							<DialogFooter className="mt-5">
								{openResult?.ok === false && (
									<Button
										type="button"
										variant="outline"
										onClick={() => setOpenResult(null)}
									>
										Try again
									</Button>
								)}
								{!state.success && (
									<Button type="button" variant="outline" onClick={resetAll}>
										Back
									</Button>
								)}
								<Button type="button" onClick={handleClose}>
									{succeeded ? "Done" : "Close"}
								</Button>
							</DialogFooter>
						)}
					</div>
				)}
			</DialogContent>
		</Dialog>
	);
}
