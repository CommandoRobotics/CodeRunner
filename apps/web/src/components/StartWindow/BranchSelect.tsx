import { clock } from "@/components/TeamSave/api";
import type { TeamBranch } from "@/lib/contracts";

/** "elevator heights" for work/ada/elevator-heights; other names stay as is. */
export function branchName(branch: string): string {
	return branch.startsWith("work/")
		? branch.split("/").slice(2).join("/").replaceAll("-", " ")
		: branch;
}

export function branchLabel(branch: TeamBranch, base: string | null): string {
	if (branch.name === base) return `${branch.name}: the newest team code`;
	const who = branch.mine ? "yours" : branch.author;
	return `${branchName(branch.name)}: ${who}, ${clock(branch.at)}`;
}

/** The one branch picker, for every option that needs a branch. */
export function BranchSelect({
	id,
	branches,
	base,
	value,
	onChange,
	openNow,
}: {
	id: string;
	branches: TeamBranch[];
	base: string | null;
	value: string;
	onChange: (value: string) => void;
	/** Adds the open project as a choice, with the value `""`. */
	openNow?: string | null | undefined;
}) {
	return (
		<select
			id={id}
			value={value}
			onChange={(event) => onChange(event.target.value)}
			className="h-10 w-full min-w-0 rounded-md border border-input bg-background px-2.5 text-[13.5px] outline-none focus-visible:ring-2 focus-visible:ring-ring"
		>
			{openNow && <option value="">What I have open now: {openNow}</option>}
			{branches.map((branch) => (
				<option key={branch.name} value={branch.name}>
					{branchLabel(branch, base)}
				</option>
			))}
		</select>
	);
}
