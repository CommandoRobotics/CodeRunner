/** Just enough Java reading to check a student's step without compiling. */

/** Blanks out comments, keeping every line where it was. Strings are left alone. */
export function stripComments(source: string): string {
	return source.replace(
		/"(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'|\/\/[^\n]*|\/\*[\s\S]*?\*\//gu,
		(token) => (token.startsWith("/") ? token.replace(/[^\n]/gu, " ") : token),
	);
}

/** Ignores spacing, so a student's layout never fails a check. */
export function squash(code: string): string {
	return code.replace(/\s+/gu, "");
}

/** The expression a constant is set to, or null if it isn't there. */
export function constantExpression(
	source: string,
	name: string,
): string | null {
	const match = new RegExp(`\\b${name}\\s*=\\s*([^;{}]*);`, "u").exec(
		stripComments(source),
	);
	return match?.[1]?.trim() ?? null;
}

type Value = { value: number; whole: boolean };
export type Evaluated =
	| { ok: true; value: number; dropsRemainder: boolean }
	| { ok: false };

/** Works out simple arithmetic the way Java would, whole-number division included. */
export function evaluate(
	source: string,
	expression: string,
	depth = 0,
): Evaluated {
	const tokens =
		expression.match(/\d+(?:\.\d*)?|\.\d+|[A-Za-z_][\w.]*|[-+*/()]|\S/gu) ?? [];
	let position = 0;
	let dropsRemainder = false;
	const fail = (): never => {
		throw new SyntaxError("not simple arithmetic");
	};

	const atom = (): Value => {
		const token = tokens[position++];
		if (token === undefined) return fail();
		if (token === "-" || token === "+") {
			const inner = atom();
			return token === "-" ? { ...inner, value: -inner.value } : inner;
		}
		if (token === "(") {
			const inner = sum();
			if (tokens[position++] !== ")") fail();
			return inner;
		}
		if (/^[\d.]/u.test(token)) {
			return { value: Number(token), whole: /^\d+$/u.test(token) };
		}
		if (/^k[A-Z]\w*$/u.test(token) && depth < 5) {
			const referenced = constantExpression(source, token);
			const result =
				referenced === null
					? ({ ok: false } as const)
					: evaluate(source, referenced, depth + 1);
			if (!result.ok) return fail();
			const type = new RegExp(`\\bint\\s+${token}\\b`, "u").test(source);
			return { value: result.value, whole: type };
		}
		return fail();
	};
	const product = (): Value => {
		let left = atom();
		while (tokens[position] === "*" || tokens[position] === "/") {
			const operator = tokens[position++];
			const right = atom();
			const whole = left.whole && right.whole;
			if (operator === "*") {
				left = { value: left.value * right.value, whole };
			} else if (whole) {
				if (right.value === 0) fail();
				if (left.value % right.value !== 0) dropsRemainder = true;
				left = { value: Math.trunc(left.value / right.value), whole };
			} else {
				left = { value: left.value / right.value, whole };
			}
		}
		return left;
	};
	const sum = (): Value => {
		let left = product();
		while (tokens[position] === "+" || tokens[position] === "-") {
			const operator = tokens[position++];
			const right = product();
			left = {
				value: left.value + (operator === "+" ? right.value : -right.value),
				whole: left.whole && right.whole,
			};
		}
		return left;
	};

	try {
		const { value } = sum();
		if (position !== tokens.length || !Number.isFinite(value)) fail();
		return { ok: true, value, dropsRemainder };
	} catch {
		return { ok: false };
	}
}
