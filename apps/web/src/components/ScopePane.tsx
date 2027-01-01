import { Loader2 } from "lucide-react";
import {
	forwardRef,
	useCallback,
	useLayoutEffect,
	useRef,
	useState,
} from "react";
import { scopeFitScale } from "@/lib/scope-fit";

export const ScopePane = forwardRef<HTMLIFrameElement>(
	function ScopePane(_props, ref) {
		const [iframeLoaded, setIframeLoaded] = useState(false);
		const handleLoad = useCallback(() => setIframeLoaded(true), []);
		const frameRef = useRef<HTMLDivElement>(null);
		const [scale, setScale] = useState(1);

		useLayoutEffect(() => {
			const frame = frameRef.current;
			if (!frame || typeof ResizeObserver === "undefined") return;
			const update = () => {
				const { clientWidth, clientHeight } = frame;
				// A hidden pane measures zero; keep the last scale until it returns.
				if (clientWidth > 0 && clientHeight > 0)
					setScale(scopeFitScale(clientWidth, clientHeight));
			};
			update();
			const observer = new ResizeObserver(update);
			observer.observe(frame);
			return () => observer.disconnect();
		}, []);

		return (
			<aside className="relative flex h-full min-h-0 min-w-0 flex-col border-l border-border bg-card">
				<div
					ref={frameRef}
					className="relative min-h-0 w-full flex-1 overflow-hidden"
				>
					<iframe
						ref={ref}
						title="AdvantageScope Lite"
						data-pane="scope"
						src="/scope/?frcEndpoint=postMessage"
						className="absolute left-0 top-0 max-w-none origin-top-left border-0 bg-white"
						style={{
							width: `${100 / scale}%`,
							height: `${100 / scale}%`,
							transform: scale === 1 ? undefined : `scale(${scale})`,
						}}
						onLoad={handleLoad}
					/>
				</div>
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
