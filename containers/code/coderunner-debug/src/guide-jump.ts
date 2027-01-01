/** Written by the control plane when a guide step points at code (decision 102). */
export type GuideJump = {
	id: string;
	file: string;
	line: number;
	/** Columns of a value to select on that line. */
	select?: [number, number];
};

export function parseGuideJump(text: string | null): GuideJump | null {
	if (!text) return null;
	try {
		const value = JSON.parse(text) as Partial<Record<keyof GuideJump, unknown>>;
		const { id, file, line, select } = value;
		if (
			typeof id === "string" &&
			typeof file === "string" &&
			!file.startsWith("/") &&
			!file.split("/").includes("..") &&
			typeof line === "number" &&
			Number.isInteger(line) &&
			line >= 0
		) {
			const columns =
				Array.isArray(select) &&
				select.length === 2 &&
				select.every((each) => Number.isInteger(each) && each >= 0);
			return columns
				? { id, file, line, select: [select[0], select[1]] }
				: { id, file, line };
		}
	} catch {
		// Half written. The next poll reads it again.
	}
	return null;
}

/** The id of a request to save every open file, or null. */
export function parseSaveRequest(text: string | null): string | null {
	if (!text) return null;
	try {
		const { save } = JSON.parse(text) as { save?: unknown };
		return typeof save === "string" && save ? save : null;
	} catch {
		return null;
	}
}

/** Ids start with the time they were made. */
export function isRecent(jump: GuideJump, now: number): boolean {
	const made = Number.parseInt(jump.id, 10);
	return Number.isFinite(made) && now - made < 120_000;
}
