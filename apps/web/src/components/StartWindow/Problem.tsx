import { TriangleAlert } from "lucide-react";
import type { ReactNode } from "react";

/** An error that stands out by its icon, since one option's color is red. */
export function Problem({ children }: { children: ReactNode }) {
	return (
		<p
			role="alert"
			className="flex items-start gap-2 rounded-md border border-foreground/40 bg-muted/50 px-3 py-2 text-[12.5px] text-foreground"
		>
			<TriangleAlert className="mt-px size-4 shrink-0" aria-hidden="true" />
			<span>{children}</span>
		</p>
	);
}
