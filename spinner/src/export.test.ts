import { describe, expect, it } from "vitest";
import { Ribbon } from "./ribbon.js";
import { Spine } from "./spine.js";
import { facetsFor, linkKey } from "./facets.js";
import { allFacets, designFile, fileName, FORMAT } from "./export.js";

const H = 200;
const src = {
  height: String(H),
  width: "30*sin(pi*h/H)**0.6",
  rotation: "540*h/H",
  offset: "0",
};
const r = new Ribbon({
  height: H,
  width: (h) => 30 * Math.sin((Math.PI * h) / H) ** 0.6,
  rotation: (h) => (540 * h) / H,
});

function design(layers: number) {
  const spine = Spine.even(H, 9);
  const links = new Set<string>();
  for (let layer = 1; layer <= layers; layer++) {
    for (let at = 0; at < spine.count - layer; at++) {
      links.add(linkKey(layer, at));
    }
  }
  const quads = facetsFor(spine, r, links, new Map());
  return designFile("test spinner", src, spine, r, quads, links, new Map());
}

describe("export", () => {
  it("carries the spine's rhomboids and every derived quad", () => {
    const d = design(1);
    expect(d.format).toBe(FORMAT);
    // 9 rhomboids, then 8 quads a side on layer 1
    expect(d.facets.filter((f) => f.kind === "diamond")).toHaveLength(9);
    expect(d.facets.filter((f) => f.layer === 1)).toHaveLength(16);
  });

  it("names every facet exactly once", () => {
    const names = design(2).facets.map((f) => f.name);
    expect(new Set(names).size).toBe(names.length);
  });

  it("writes corners as millimetres, not normalised anything", () => {
    const d = design(0);
    const zs = d.facets.flatMap((f) => f.corners.map((c) => c[2]));
    expect(Math.min(...zs)).toBeCloseTo(0, 6);
    expect(Math.max(...zs)).toBeCloseTo(H, 6);
  });

  it("every facet is flat, which is the whole premise", () => {
    for (const f of design(2).facets) {
      const [a, b, c] = f.corners as unknown as readonly [
        readonly number[], readonly number[], readonly number[]];
      const u = [b[0]! - a[0]!, b[1]! - a[1]!, b[2]! - a[2]!];
      const v = [c[0]! - a[0]!, c[1]! - a[1]!, c[2]! - a[2]!];
      const n = [u[1]! * v[2]! - u[2]! * v[1]!,
                 u[2]! * v[0]! - u[0]! * v[2]!,
                 u[0]! * v[1]! - u[1]! * v[0]!];
      const len = Math.hypot(...n) || 1;
      for (const p of f.corners) {
        const d2 = ((p[0] - a[0]!) * n[0]! + (p[1] - a[1]!) * n[1]!
                    + (p[2] - a[2]!) * n[2]!) / len;
        expect(Math.abs(d2)).toBeLessThan(1e-6);
      }
    }
  });

  it("slugs a name into a filename", () => {
    expect(fileName("Test Spinner!")).toBe("test-spinner.spinner.json");
    expect(fileName("")).toBe("spinner.spinner.json");
  });

  // In the original repo this test also wrote `layered.spinner.json` for the
  // Python side to read. That fixture belongs to the cutting side, so only
  // the check came along.
  it("gives one facet per rhomboid on a bare spine", () => {
    expect(allFacets(Spine.even(H, 9), r, []).length).toBe(9);
  });
});
