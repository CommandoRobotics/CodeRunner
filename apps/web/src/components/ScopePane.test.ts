import { expect, test } from "vitest";
import { scopeScale } from "./ScopePane";

test("AdvantageScope never gets less than 800 by 400", () => {
	expect(scopeScale(1200, 700)).toBe(1);
	expect(scopeScale(600, 700)).toBe(0.75);
	expect(scopeScale(900, 200)).toBe(0.5);
	expect(scopeScale(0, 0)).toBe(1);
});
