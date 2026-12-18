import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { TWIST_SOURCE, WIDTH_SOURCE } from "./ui.js";
import { PROFILES, Ribbon, TWISTS } from "./ribbon.js";
import { compile } from "./expr.js";

const html = readFileSync(new URL("../index.html", import.meta.url), "utf8");
const ui = readFileSync(new URL("./ui.ts", import.meta.url), "utf8");

/**
 * The seam between controller and view is a set of string ids, and a typo in
 * one is silent: the field simply never does anything. Nothing else checks
 * it -- the build passes, the types pass, the page loads.
 */
describe("the controller and the page agree", () => {
  const ids = [...ui.matchAll(/getElementById\("([a-z0-9-]+)"\)/g)]
    .map((m) => m[1]!)
    .concat([...ui.matchAll(/field\("([a-z]+)"\)/g)].map((m) => m[1]!))
    .concat([...ui.matchAll(/`\$\{id\}-note`/g)].length
      ? ["width-note", "rotation-note", "offset-note"] : []);

  it.each([...new Set(ids)])("index.html has #%s", (id) => {
    expect(html).toContain(`id="${id}"`);
  });

  it("every preset button names a shape that exists", () => {
    const used = [...html.matchAll(/data-preset="([wt]):([a-z]+)"/g)];
    expect(used.length).toBeGreaterThan(0);
    for (const [, kind, name] of used) {
      const table = kind === "w" ? PROFILES : TWISTS;
      const source = kind === "w" ? WIDTH_SOURCE : TWIST_SOURCE;
      expect(table[name!], `${kind}:${name}`).toBeDefined();
      expect(source[name!], `source for ${kind}:${name}`).toBeDefined();
    }
  });
});

/**
 * A preset is only a shortcut for typing, so the text it types must give the
 * same shape as the named function it stands for. Written out twice -- once
 * as a function, once as a string -- they are exactly the pair that drifts.
 */
describe("a preset types what it means", () => {
  const H = 200;
  it.each(Object.keys(WIDTH_SOURCE))("width %s", (name) => {
    const typed = compile(WIDTH_SOURCE[name]!, H).fn;
    const named = PROFILES[name]!(40, H);
    for (let i = 0; i <= 20; i++) {
      const h = (H * i) / 20;
      expect(typed(h)).toBeCloseTo(named(h), 6);
    }
  });

  it.each(Object.keys(TWIST_SOURCE))("rotation %s", (name) => {
    const typed = compile(TWIST_SOURCE[name]!, H).fn;
    const total = { none: 0, linear: 540, ease: 540, accel: 720, late: 900 }[name]!;
    const named = TWISTS[name]!(total, H);
    for (let i = 0; i <= 20; i++) {
      const h = (H * i) / 20;
      expect(typed(h)).toBeCloseTo(named(h), 6);
    }
  });

  it("the starting fields draw something", () => {
    const r = new Ribbon({
      height: 200,
      width: compile(WIDTH_SOURCE.leaf!, 200).fn,
      rotation: compile(TWIST_SOURCE.linear!, 200).fn,
    });
    const m = r.measure();
    expect(m.area).toBeGreaterThan(0);
    expect(m.developable).toBe(false);
  });
});
