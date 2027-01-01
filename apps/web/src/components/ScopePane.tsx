import { Loader2 } from "lucide-react";
import {
	forwardRef,
	useCallback,
	useLayoutEffect,
	useRef,
	useState,
} from "react";

/** AdvantageScope shows only "Not enough space" in a frame smaller than this. */
const MIN_WIDTH = 800;
const MIN_HEIGHT = 400;

/** How much to shrink AdvantageScope so that it always gets its minimum size. */
export function scopeScale(width: number, height: number): number {
	if (width <= 0 || height <= 0) return 1;
	return Math.min(1, width / MIN_WIDTH, height / MIN_HEIGHT);
}

export const ScopePane = forwardRef<HTMLIFrameElement>(
	function ScopePane(_props, ref) {
		const [iframeLoaded, setIframeLoaded] = useState(false);
		const handleLoad = useCallback(() => setIframeLoaded(true), []);
		const pane = useRef<HTMLElement>(null);
		const [scale, setScale] = useState(1);

		useLayoutEffect(() => {
			const element = pane.current;
			if (!element || typeof ResizeObserver === "undefined") return;
			const measure = () => {
				// A hidden pane measures 0. Keep the last scale until it's back.
				if (element.clientWidth > 0 && element.clientHeight > 0) {
					setScale(scopeScale(element.clientWidth, element.clientHeight));
				}
			};
			measure();
			const observer = new ResizeObserver(measure);
			observer.observe(element);
			return () => observer.disconnect();
		}, []);

		return (
			<aside
				ref={pane}
				className="relative h-full min-h-0 min-w-0 overflow-hidden border-l border-border bg-card"
			>
				<iframe
					ref={ref}
					title="AdvantageScope Lite"
					data-pane="scope"
					src="/scope/?frcEndpoint=postMessage"
					className="absolute left-0 top-0 origin-top-left border-0 bg-white"
					style={{
						// Rounded up, or a fraction of a pixel leaves it just too small.
						width: scale < 1 ? `calc(${100 / scale}% + 1px)` : "100%",
						height: scale < 1 ? `calc(${100 / scale}% + 1px)` : "100%",
						transform: scale < 1 ? `scale(${scale})` : undefined,
					}}
					onLoad={handleLoad}
				/>
				{!iframeLoaded && (
					<div className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-card">
						<Loader2 className="size-8 animate-spin text-muted-foreground" />
						<span className="font-mono text-sm text-muted-foreground">
							Loading AdvantageScope…
						</span>
					</div>
				)}
			</aside>
		);
	},
);
