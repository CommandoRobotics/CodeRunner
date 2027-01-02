/** Calls `/u/:slug/api/save…`, turning error bodies into readable errors. */
export function teamFetch<T>(
	workspaceSlug: string,
	action: string,
	schema: { parse(input: unknown): T },
	body?: object,
): Promise<T> {
	return teamRequest(workspaceSlug, `save${action}`, schema, body);
}

export async function teamRequest<T>(
	workspaceSlug: string,
	path: string,
	schema: { parse(input: unknown): T },
	body?: object,
): Promise<T> {
	let response: Response;
	try {
		response = await fetch(`/u/${workspaceSlug}/api/${path}`, {
			credentials: "same-origin",
			...(body
				? {
						method: "POST",
						headers: { "content-type": "application/json" },
						body: JSON.stringify(body),
					}
				: {}),
		});
	} catch {
		throw new Error("Can't reach CodeRunner. Check your connection.");
	}
	const json = (await response.json().catch(() => null)) as {
		error?: unknown;
	} | null;
	if (!response.ok) {
		throw new Error(
			typeof json?.error === "string"
				? json.error
				: "That didn't finish. Your files are still here; try again.",
		);
	}
	return schema.parse(json);
}

export function errorText(cause: unknown): string {
	return cause instanceof Error ? cause.message : "Something went wrong.";
}

/** "3:42 PM", or "Jan 5, 3:42 PM" when it wasn't today. */
export function clock(at: string): string {
	const date = new Date(at);
	const today = date.toDateString() === new Date().toDateString();
	return date.toLocaleString([], {
		...(today ? {} : { month: "short", day: "numeric" }),
		hour: "numeric",
		minute: "2-digit",
	});
}

export function fileCount(count: number): string {
	return `${count} ${count === 1 ? "file" : "files"} changed`;
}
