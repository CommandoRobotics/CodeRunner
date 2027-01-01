import { describe, expect, it } from "vitest";
import { scopeFitScale } from "./scope-fit";

describe("scopeFitScale", () => {
	it("leaves a large enough pane alone", () => {
		expect(scopeFitScale(959, 754)).toBe(1);
		expect(scopeFitScale(801, 401)).toBe(1);
	});

	it.each([
		[682, 520],
		[639, 420],
		[799, 694],
		[900, 300],
	])("gives AdvantageScope at least 800 x 400 in a %i x %i pane", (w, h) => {
		const scale = scopeFitScale(w, h);
		expect(scale).toBeLessThan(1);
		expect(w / scale).toBeGreaterThanOrEqual(800);
		expect(h / scale).toBeGreaterThanOrEqual(400);
	});

	it("gives up when the text would be too small to read", () => {
		expect(scopeFitScale(350, 520)).toBe(1);
	});
});
