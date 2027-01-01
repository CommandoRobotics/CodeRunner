/**
 * AdvantageScope Lite covers itself with "Not enough space" when its window is
 * under 800 x 400. Half of a 1366-pixel Chromebook screen is 683, so the pane
 * gives it a window of at least this size and shrinks the result to fit. The
 * extra pixel absorbs rounding.
 */
const MIN_WIDTH = 801;
const MIN_HEIGHT = 401;
/** Below this the text is unreadable; AdvantageScope's own message is better. */
const MIN_SCALE = 0.5;

/** How much to shrink AdvantageScope for a pane of this size; 1 means not at all. */
export function scopeFitScale(width: number, height: number): number {
	const scale = Math.min(1, width / MIN_WIDTH, height / MIN_HEIGHT);
	return scale < MIN_SCALE ? 1 : scale;
}
