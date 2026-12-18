/**
 * The text fields: an expression in `h` and `H`, compiled to a function.
 *
 * **The dialect is deliberately the same as the Python side's.** `h` is the
 * height, `H` the full height, the maths names are bare (`sin`, `pi`,
 * `sqrt`), and `**` is the power operator in both languages. So
 * `40*(1-h/H)` and `720*(h/H)**2` mean the same thing typed into this field
 * or passed to `projects/spinner/ribbon.py --width`, and a shape found here can be
 * handed to the cut-file side without translation. That is the only reason
 * the names are bare rather than `Math.sin`.
 *
 * **This is not a sandbox and is not meant to be.** It is a local design tool
 * whose fields the owner types into; the thing worth guarding against is a
 * typo, not an attacker. What `compile` does instead is **run** the
 * expression before accepting it -- see there.
 */

export interface Compiled {
  readonly fn: (h: number) => number;
  readonly source: string;
}

export class ExprError extends Error {}

const NAMES = [
  "sin", "cos", "tan", "asin", "acos", "atan", "atan2", "exp", "log",
  "sqrt", "abs", "floor", "ceil", "min", "max", "round", "hypot", "sign",
  "pow", "cbrt", "sinh", "cosh", "tanh",
] as const;

const CONSTS: Record<string, number> = { pi: Math.PI, e: Math.E, tau: Math.PI * 2 };

/**
 * Compile `src` into `h => number`.
 *
 * It is checked by being **run**, at both ends of the range and at the
 * middle, rather than by being parsed. A field that compiles and then returns
 * `NaN` at h = 0 is a field that draws nothing and says why nowhere, which is
 * the failure this is really guarding against -- `1/h` is valid JavaScript.
 */
export function compile(src: string, height: number): Compiled {
  const body = src.trim();
  if (!body) throw new ExprError("empty");
  const args = [...NAMES, ...Object.keys(CONSTS), "h", "H"];
  const vals: unknown[] = [
    ...NAMES.map((n) => (Math as unknown as Record<string, unknown>)[n]),
    ...Object.values(CONSTS),
  ];
  let make: (...a: unknown[]) => unknown;
  try {
    // eslint-disable-next-line no-new-func
    make = new Function(...args, `"use strict"; return (${body});`) as never;
  } catch (err) {
    throw new ExprError((err as Error).message);
  }
  const fn = (h: number): number => {
    const v = make(...vals, h, height);
    if (typeof v !== "number" || !Number.isFinite(v)) {
      throw new ExprError(
        `gives ${typeof v === "number" ? v : typeof v} at h = ${h.toFixed(2)}`,
      );
    }
    return v;
  };
  for (const h of [0, height / 2, height]) fn(h);
  return { fn, source: body };
}

/** Compile, or fall back to a constant and report why. */
export function tryCompile(
  src: string,
  height: number,
  fallback: number,
): { fn: (h: number) => number; error: string | null } {
  try {
    return { fn: compile(src, height).fn, error: null };
  } catch (err) {
    return { fn: () => fallback, error: (err as Error).message };
  }
}
