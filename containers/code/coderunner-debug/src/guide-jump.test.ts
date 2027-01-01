import { expect, test } from "bun:test";
import { isRecent, parseGuideJump, parseSaveRequest } from "./guide-jump";

test("reads a jump, and nothing that isn't one", () => {
	const jump = { id: "1", file: "src/Arm.java", line: 4 };
	expect(parseGuideJump(JSON.stringify(jump))).toEqual(jump);
	const selecting = { ...jump, select: [3, 6] };
	expect(parseGuideJump(JSON.stringify(selecting))).toEqual(selecting as never);
	expect(parseGuideJump(JSON.stringify({ ...jump, select: "x" }))).toEqual(
		jump,
	);
	for (const bad of [
		null,
		"",
		"{",
		"null",
		JSON.stringify({ ...jump, line: -1 }),
		JSON.stringify({ ...jump, file: "../secret" }),
		JSON.stringify({ ...jump, file: "/etc/passwd" }),
		JSON.stringify({ file: "a", line: 1 }),
	]) {
		expect(parseGuideJump(bad)).toBeNull();
	}
});

test("reads a save request, and nothing that isn't one", () => {
	expect(parseSaveRequest('{"save":"a-1"}')).toBe("a-1");
	for (const bad of [null, "", "{", "{}", '{"save":1}', '{"save":""}']) {
		expect(parseSaveRequest(bad)).toBeNull();
	}
});

test("only a jump from the last two minutes counts at startup", () => {
	const jump = { id: "1000000-3", file: "a", line: 1 };
	expect(isRecent(jump, 1_060_000)).toBe(true);
	expect(isRecent(jump, 1_200_000)).toBe(false);
	expect(isRecent({ ...jump, id: "x" }, 1_000_000)).toBe(false);
});
