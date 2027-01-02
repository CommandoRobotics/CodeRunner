import { Fragment } from "react";

/** Guide text with its only two kinds of formatting: `code` and **bold**. */
export function GuideText({ text }: { text: string }) {
	const parts = text.split(/(`[^`]+`|\*\*[^*]+\*\*)/u);
	return (
		<>
			{parts.map((part, index) => {
				const key = `${index}-${part}`;
				if (part.startsWith("`")) {
					return (
						<code
							key={key}
							className="rounded bg-white/15 px-1 py-0.5 font-mono text-[0.92em]"
						>
							{part.slice(1, -1)}
						</code>
					);
				}
				if (part.startsWith("**")) {
					return (
						<strong key={key} className="font-semibold">
							{part.slice(2, -2)}
						</strong>
					);
				}
				return <Fragment key={key}>{part}</Fragment>;
			})}
		</>
	);
}
