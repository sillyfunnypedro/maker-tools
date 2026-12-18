import { describe, expect, it } from "vitest";
import { PROFILES, Ribbon, TWISTS } from "./ribbon.js";
import { ExprError, compile } from "./expr.js";

const H = 200;
const W = 40;

const flat = (turn: number) =>
  new Ribbon({ height: H, width: PROFILES.flat!(W, H), rotation: TWISTS.linear!(turn, H) });

describe("developability", () => {
  it("is exact when there is no twist", () => {
    const [worst, mean] = new Ribbon({
      height: H, width: PROFILES.flat!(W, H), rotation: TWISTS.none!(0, H),
    }).twistCost();
    expect(worst).toBeCloseTo(0, 9);
    expect(mean).toBeCloseTo(0, 9);
  });

  it("fails for any twist at all -- there is no middle ground", () => {
    expect(flat(5).twistCost()[0]).toBeGreaterThan(0);
  });

  it("goes as the square of the width", () => {
    // det[r', d, d'] = w^2 t', so twice as wide asks four times as much.
    const one = flat(360).twistCost()[0];
    const two = new Ribbon({
      height: H, width: PROFILES.flat!(2 * W, H), rotation: TWISTS.linear!(360, H),
    }).twistCost()[0];
    expect(two / one).toBeCloseTo(4, 3);
  });
});

describe("the edge is a helix", () => {
  // L = H * sqrt(1 + (r * dtheta)^2). The one measurement a strip would
  // actually be cut to, so it is worth having a closed form for.
  it.each([90, 360, 900])("at %i degrees", (turn) => {
    const r = W / 2;
    const want = H * Math.sqrt(1 + ((r * turn * Math.PI) / 180 / H) ** 2);
    const [left, spine, right] = flat(turn).edgeLengths();
    expect(left).toBeCloseTo(want, 2);
    expect(right).toBeCloseTo(want, 2);
    expect(spine).toBeCloseTo(H, 6);
  });
});

describe("measurements", () => {
  it("gives a rectangle's area when untwisted", () => {
    const a = new Ribbon({
      height: H, width: PROFILES.flat!(W, H), rotation: TWISTS.none!(0, H),
    }).area();
    expect(a).toBeCloseTo(W * H, 3);
  });

  it("counts whole turns, signed", () => {
    expect(flat(540).turns()).toBeCloseTo(1.5);
    expect(flat(-360).turns()).toBeCloseTo(-1);
  });

  it("meshes to the asked-for grid", () => {
    const m = flat(360).mesh(11, 5);
    expect(m.points.length).toBe(11 * 5 * 3);
    expect(m.indices.length).toBe(10 * 4 * 6);
  });

  it("sweeps a cylinder when offset", () => {
    const off = new Ribbon({
      height: H, width: PROFILES.flat!(W, H),
      rotation: TWISTS.linear!(360, H), offset: () => 50,
    });
    expect(off.measure().sweptRadius).toBeCloseTo(50 + W / 2, 2);
    expect(flat(360).measure().sweptRadius).toBeCloseTo(W / 2, 2);
  });
});

describe("the named shapes", () => {
  it.each(Object.keys(PROFILES))("%s stays finite and non-negative", (name) => {
    const f = PROFILES[name]!(W, H);
    for (let i = 0; i <= 100; i++) {
      const v = f((H * i) / 100);
      expect(Number.isFinite(v)).toBe(true);
      expect(v).toBeGreaterThanOrEqual(-1e-12);
    }
  });

  it.each(Object.keys(TWISTS))("%s starts at zero and reaches the total", (name) => {
    const f = TWISTS[name]!(540, H);
    expect(f(0)).toBeCloseTo(0, 9);
    expect(f(H)).toBeCloseTo(name === "none" ? 0 : 540, 6);
  });
});

describe("expressions", () => {
  it("speaks the same dialect as the Python side", () => {
    // These two strings are copied verbatim from projects/spinner/ribbon.py's help.
    expect(compile("40*(1-h/H)", H).fn(H / 2)).toBeCloseTo(20);
    expect(compile("720*(h/H)**2", H).fn(H)).toBeCloseTo(720);
  });

  it("knows the bare maths names", () => {
    expect(compile("sin(pi/2)", H).fn(0)).toBeCloseTo(1);
    expect(compile("sqrt(h)", H).fn(100)).toBeCloseTo(10);
  });

  it("refuses an expression that is valid and still useless", () => {
    // `1/h` parses, compiles, and is Infinity at the bottom of the ribbon.
    expect(() => compile("1/h", H)).toThrow(ExprError);
    expect(() => compile("", H)).toThrow(ExprError);
    expect(() => compile("40*(", H)).toThrow(ExprError);
  });

  it("is checked by being run, not by being parsed", () => {
    // Not a sandbox, and not meant to be: this is a local design tool and
    // the thing it guards against is a typo, not an attacker. `Math.sin(1)`
    // works here exactly as it would in any JavaScript. What it does catch
    // is the field that compiles and then yields nothing usable.
    expect(compile("Math.sin(1)", H).fn(0)).toBeCloseTo(Math.sin(1));
    expect(() => compile('"wide"', H)).toThrow(ExprError);
    expect(() => compile("sqrt(-h-1)", H)).toThrow(ExprError);
  });
});
