import {
	type TeamCheckOutcome,
	teamCheckFileSchema,
} from "@frc-coderunner/contracts";

export type CheckOutput = {
	result: TeamCheckOutcome;
	file: string | null;
	line: number | null;
	summary: string;
};

const BY_EXIT_CODE: Record<number, TeamCheckOutcome> = {
	0: "pass",
	1: "fail",
	2: "could-not-check",
};

export function couldNotCheck(reason: string, whatToDo: string): CheckOutput {
	return {
		result: "could-not-check",
		file: null,
		line: null,
		summary: `${reason}\nWhat to do: ${whatToDo}`,
	};
}

/**
 * The exit code decides the outcome; the rest is for reading. Branches cut
 * before the check wrote a result file still print the same summary.
 */
export function readOutput(
	exitCode: number | null,
	resultFile: string,
	printed: string,
): CheckOutput {
	const result = BY_EXIT_CODE[exitCode ?? -1];
	if (result) {
		const file = parse(resultFile);
		if (file?.result === result) {
			return { ...file, summary: withoutHeading(file.summary) };
		}
		const summary = /^={20,}\n(RESULT: [\s\S]*?)\n={20,}$/mu.exec(printed)?.[1];
		if (summary) {
			return {
				result,
				file: null,
				line: null,
				summary: withoutHeading(summary),
			};
		}
	}
	return couldNotCheck(
		"The check stopped before it finished.",
		"Run it again. If it repeats, show this to a mentor.",
	);
}

function parse(text: string): CheckOutput | null {
	try {
		const parsed = teamCheckFileSchema.safeParse(JSON.parse(text));
		return parsed.success ? parsed.data : null;
	} catch {
		return null;
	}
}

/** The page has its own heading. */
function withoutHeading(summary: string): string {
	return summary.replace(/^RESULT: .*\n/u, "").trim();
}
