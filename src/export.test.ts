// The three cut files: what each says about a line has to match its machine.
import { describe, expect, it } from "vitest";
import {
  flattenPathD, nestingDepths, strokesToLbrn2, strokesToPlainSvg, strokesToShaperSvg,
} from "./export";

// A 40 mm square with a 10 mm square hole, as the areas mode would trace it.
const outer = "M 10.00,10.00 L 50.00,10.00 L 50.00,50.00 L 10.00,50.00 Z";
const hole = "M 25.00,25.00 L 35.00,25.00 L 35.00,35.00 L 25.00,35.00 Z";
// An open curve, as the lines mode would trace it.
const curve = "M 0.00,0.00 C 10.00,0.00 20.00,10.00 20.00,20.00";

describe("flattenPathD", () => {
  it("keeps straight segments exact and marks closed rings", () => {
    const [r] = flattenPathD(outer);
    expect(r.closed).toBe(true);
    expect(r.pts).toEqual([[10, 10], [50, 10], [50, 50], [10, 50]]);
  });

  it("follows a cubic to its end within the step", () => {
    const [r] = flattenPathD(curve, 0.05);
    expect(r.closed).toBe(false);
    expect(r.pts[0]).toEqual([0, 0]);
    const end = r.pts[r.pts.length - 1];
    expect(end[0]).toBeCloseTo(20, 9);
    expect(end[1]).toBeCloseTo(20, 9);
    for (let i = 1; i < r.pts.length; i++) {
      const [a, b] = [r.pts[i - 1], r.pts[i]];
      expect(Math.hypot(b[0] - a[0], b[1] - a[1])).toBeLessThanOrEqual(0.05);
    }
  });
});

describe("nestingDepths", () => {
  it("counts how deep each ring sits", () => {
    const rings = [outer, hole].map((d) => flattenPathD(d)[0].pts);
    expect(nestingDepths(rings)).toEqual([0, 1]);
  });
});

describe("Shaper SVG", () => {
  it("cuts an area's outline outside and its hole inside, colour and cutType agreeing", () => {
    const svg = strokesToShaperSvg(60, 60, [[outer], [hole]], true);
    expect(svg).toContain('xmlns:shaper="http://www.shapertools.com/namespaces/shaper"');
    expect(svg).toMatch(/d="M 10\.00[^"]*" fill="rgb\(0,0,0\)"[^>]*shaper:cutType="outside"/);
    expect(svg).toMatch(/d="M 25\.00[^"]*" fill="rgb\(255,255,255\)" stroke="rgb\(0,0,0\)"[^>]*shaper:cutType="inside"/);
  });

  it("cuts a traced line on the line, in grey", () => {
    const svg = strokesToShaperSvg(30, 30, [[curve]], false);
    expect(svg).toMatch(/fill="none" stroke="rgb\(127,127,127\)"[^>]*shaper:cutType="online"/);
  });

  it("draws the origin as a blue guide, never a cut", () => {
    const svg = strokesToShaperSvg(30, 30, [[curve]], false);
    expect(svg).toMatch(/<polygon[^>]*stroke="rgb\(0,102,255\)"[^>]*shaper:cutType="guide"/);
    expect(svg).not.toContain("red");
    expect(svg).toContain('width="30.00mm"');
  });
});

describe("plain SVG", () => {
  it("carries no Shaper attributes and no marker", () => {
    for (const areas of [true, false]) {
      const svg = strokesToPlainSvg(60, 60, [[outer], [hole]], areas);
      expect(svg).not.toContain("shaper");
      expect(svg).not.toContain("<polygon");
      expect(svg).toContain('width="60.00mm"');
    }
  });

  it("keeps an area's hole open", () => {
    expect(strokesToPlainSvg(60, 60, [[outer], [hole]], true)).toContain('fill-rule="evenodd"');
  });
});

describe("LightBurn", () => {
  const lb = strokesToLbrn2(60, 60, [[outer], [hole], [curve]], "test");

  it("writes one shape per subpath, closed rings as LineClosed", () => {
    expect(lb.match(/<Shape /g)).toHaveLength(3);
    expect(lb.match(/<PrimList>LineClosed<\/PrimList>/g)).toHaveLength(2);
    expect(lb).toMatch(/<PrimList>L0 1L1 2/);
  });

  it("flips y up, so the origin is the bottom-left corner", () => {
    // The outer square's first corner is (10, 10) from the top: 50 from the bottom.
    expect(lb).toContain("<VertList>V10 50c0x1c1x1V50 50c0x1c1x1V50 10c0x1c1x1V10 10c0x1c1x1</VertList>");
  });

  it("is well-formed XML with one Line layer", () => {
    expect(lb.startsWith('<?xml version="1.0" encoding="UTF-8"?>\n<LightBurnProject ')).toBe(true);
    expect(lb.match(/<CutSetting type="Cut">/g)).toHaveLength(1);
    expect(lb.trimEnd().endsWith("</LightBurnProject>")).toBe(true);
  });
});
