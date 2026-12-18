import { describe, expect, it } from "vitest";
import { FULL_WIDTH, MIN_SPAN, MIN_WIDTH, Spine } from "./spine.js";
import { PROFILES, Ribbon, TWISTS } from "./ribbon.js";

const H = 200;
const r = new Ribbon({
  height: H, width: PROFILES.leaf!(30, H), rotation: TWISTS.linear!(540, H),
});
const sum = (s: Spine) =>
  Array.from({ length: s.count }, (_, i) => s.size(i)).reduce((a, b) => a + b, 0);

describe("a partition, not a list of sizes", () => {
  it("always spans exactly the ribbon", () => {
    for (const n of [1, 2, 5, 16, 40]) {
      expect(sum(Spine.even(H, n))).toBeCloseTo(H, 9);
    }
  });

  it("keeps spanning it after any amount of dragging", () => {
    let s = Spine.even(H, 8);
    for (let k = 0; k < 60; k++) {
      s = s.grow(k % 8, k % 3 === 0 ? 37 : -23);
      expect(sum(s)).toBeCloseTo(H, 9);
      expect(s.boundaries()[0]).toBe(0);
      expect(s.boundaries()[s.count]).toBe(H);
    }
  });

  it("never lets a rhomboid go under the floor", () => {
    let s = Spine.even(H, 10);
    for (let k = 0; k < 40; k++) s = s.grow(4, 50);
    for (let i = 0; i < s.count; i++) {
      expect(s.size(i)).toBeGreaterThanOrEqual(MIN_SPAN - 1e-9);
    }
  });
});

describe("growing one shrinks the others", () => {
  it("takes from both neighbours, evenly", () => {
    const a = Spine.even(H, 6);
    const b = a.grow(2, 12);
    expect(b.size(2)).toBeCloseTo(a.size(2) + 12, 6);
    expect(b.size(1)).toBeCloseTo(a.size(1) - 6, 6);
    expect(b.size(3)).toBeCloseTo(a.size(3) - 6, 6);
    expect(b.size(0)).toBeCloseTo(a.size(0), 9);
  });

  it("does not move the rhomboid while it grows", () => {
    const a = Spine.even(H, 6);
    const mid = (i: number, s: Spine) => (s.span(i)[0] + s.span(i)[1]) / 2;
    expect(mid(2, a.grow(2, 20))).toBeCloseTo(mid(2, a), 6);
  });

  it("grows one way at the ends, so the tips stay put", () => {
    const a = Spine.even(H, 6);
    expect(a.grow(0, 10).span(0)[0]).toBe(0);
    expect(a.grow(5, 10).span(5)[1]).toBe(H);
    expect(a.grow(0, 10).size(0)).toBeCloseTo(a.size(0) + 10, 6);
  });

  it("cascades past a neighbour that is already at the floor", () => {
    // Squeeze 3 to the floor, then keep growing 2: 4 has to give as well.
    let s = Spine.even(H, 6);
    s = s.resize(3, MIN_SPAN);
    const before = s.size(4);
    s = s.grow(2, 30);
    expect(s.size(3)).toBeCloseTo(MIN_SPAN, 6);
    expect(s.size(4)).toBeLessThan(before);
  });
});

describe("every rhomboid on the axis is flat", () => {
  it.each([1, 3, 7, 16, 31])("with %i of them", (n) => {
    const s = Spine.even(H, n);
    for (let i = 0; i < n; i++) {
      expect(s.outOfPlane(r, i)).toBeLessThan(1e-9);
    }
  });

  it("stays flat however the spine is dragged", () => {
    let s = Spine.even(H, 9);
    for (let k = 0; k < 25; k++) s = s.grow(k % 9, k % 2 ? 18 : -14);
    for (let i = 0; i < s.count; i++) {
      expect(s.outOfPlane(r, i)).toBeLessThan(1e-9);
    }
  });
});

describe("changing how many there are", () => {
  // 🔁 The tests here used to assert that growing re-spaced evenly and that
  // shrinking merged from the top. Both were written from the code rather
  // than from the question, and both described a bug the owner found by
  // dragging the slider. What it must do is keep the proportions.
  const shape = (s: Spine) =>
    Array.from({ length: s.count }, (_, i) => s.size(i) / H);

  it("is the identity at the same count", () => {
    const a = Spine.even(H, 7).grow(2, 30);
    expect(a.setCount(7).boundaries()).toEqual(a.boundaries());
  });

  it("splits each rhomboid down its middle when doubled", () => {
    const a = Spine.even(H, 4).grow(0, 40);
    const b = a.setCount(8);
    expect(b.count).toBe(8);
    for (let i = 0; i < 4; i++) {
      expect(b.size(2 * i)).toBeCloseTo(a.size(i) / 2, 6);
      expect(b.size(2 * i + 1)).toBeCloseTo(a.size(i) / 2, 6);
    }
  });

  it("merges in pairs when halved", () => {
    const a = Spine.even(H, 8).grow(0, 30).grow(5, -12);
    const b = a.setCount(4);
    for (let i = 0; i < 4; i++) {
      expect(b.size(i)).toBeCloseTo(a.size(2 * i) + a.size(2 * i + 1), 6);
    }
  });

  it("keeps a tall rhomboid tall, in both directions", () => {
    // The owner's complaint in one assertion: a layout with a big one at the
    // bottom must still have a proportionally big one at the bottom.
    const a = Spine.even(H, 9).resize(0, 60);
    for (const k of [3, 5, 12, 20]) {
      const b = a.setCount(k);
      expect(shape(b)[0]).toBeGreaterThan(1 / k);      // still over its share
      expect(b.size(0)).toBeGreaterThan(b.size(b.count - 1));
    }
  });

  it("never leaves one rhomboid holding most of the spinner", () => {
    const a = Spine.even(H, 9);
    for (const k of [2, 3, 4, 7]) {
      const b = a.setCount(k);
      expect(Math.max(...shape(b))).toBeLessThan(1.6 / k);
    }
  });

  it("always still spans the ribbon, at any count", () => {
    let s = Spine.even(H, 6).grow(1, 25);
    for (const k of [1, 40, 3, 17, 2, 9]) {
      s = s.setCount(k);
      expect(s.count).toBe(Math.min(k, Spine.maxCount(H)));
      expect(sum(s)).toBeCloseTo(H, 6);
      for (let i = 0; i < s.count; i++) {
        expect(s.size(i)).toBeGreaterThanOrEqual(MIN_SPAN - 1e-9);
      }
    }
  });

  it("caps at what the height will take, rather than making slivers", () => {
    expect(Spine.maxCount(H)).toBe(H / MIN_SPAN);
    expect(Spine.even(H, 4).setCount(9999).count).toBe(Spine.maxCount(H));
  });

  it("survives being set to one, and to a silly number", () => {
    expect(Spine.even(H, 8).setCount(1).count).toBe(1);
    expect(Spine.even(H, 8).setCount(0).count).toBe(1);
    expect(Spine.even(H, 8).setCount(-4).count).toBe(1);
  });
});

describe("round trip", () => {
  it("survives JSON, ends pinned", () => {
    const a = Spine.even(H, 7).grow(3, 22).grow(1, -9);
    const b = Spine.from(H, JSON.parse(JSON.stringify(a.toJSON())));
    expect(b.boundaries()).toEqual(a.boundaries());
  });

  it("repairs a stored spine whose ends drifted", () => {
    const b = Spine.from(H, { cuts: [3, 70, 140, 190] });
    expect(b.boundaries()[0]).toBe(0);
    expect(b.boundaries()[b.count]).toBe(H);
    expect(sum(b)).toBeCloseTo(H, 9);
  });
});

describe("picking", () => {
  it("finds which rhomboid a height is in", () => {
    const s = Spine.even(H, 4);
    expect(s.at(1)).toBe(0);
    expect(s.at(60)).toBe(1);
    expect(s.at(H)).toBe(3);
  });
});

describe("each rhomboid has its own width", () => {
  it("starts at the ribbon's full width", () => {
    const s = Spine.even(H, 6);
    for (let i = 0; i < 6; i++) expect(s.width(i)).toBe(FULL_WIDTH);
  });

  it("stays exactly flat at any width -- the corners are still antipodal", () => {
    let s = Spine.even(H, 7);
    for (const u of [MIN_WIDTH, 0.1, 0.25, 0.37, FULL_WIDTH]) {
      s = s.setAllWidths(u);
      for (let i = 0; i < s.count; i++) {
        expect(s.outOfPlane(r, i)).toBeLessThan(1e-9);
      }
    }
  });

  it("changes only the one it is asked to", () => {
    const a = Spine.even(H, 5);
    const b = a.setWidth(2, 0.2);
    expect(b.width(2)).toBeCloseTo(0.2, 9);
    for (const i of [0, 1, 3, 4]) expect(b.width(i)).toBe(FULL_WIDTH);
  });

  it("clamps to the ribbon and to a floor", () => {
    const a = Spine.even(H, 4);
    expect(a.setWidth(0, 9).width(0)).toBe(FULL_WIDTH);
    expect(a.setWidth(0, -3).width(0)).toBe(MIN_WIDTH);
    expect(a.setWidth(0, NaN).width(0)).toBe(FULL_WIDTH);
  });

  it("reports millimetres at the rhomboid's own waist", () => {
    const s = Spine.even(H, 4).setWidth(1, 0.25);
    const [a, b] = s.span(1);
    expect(s.widthMM(r, 1)).toBeCloseTo(2 * 0.25 * r.width((a + b) / 2), 6);
    // Half the width is half the millimetres, at the same place.
    expect(Spine.even(H, 4).setWidth(1, 0.5).widthMM(r, 1))
      .toBeCloseTo(2 * s.widthMM(r, 1), 6);
  });

  it("does not move when a neighbour is grown", () => {
    const a = Spine.even(H, 6).setWidth(3, 0.15);
    expect(a.grow(2, 20).width(3)).toBeCloseTo(0.15, 9);
  });

  it("keeps widths through a count change", () => {
    const a = Spine.even(H, 6).setAllWidths(0.2);
    expect(a.setCount(3).width(0)).toBeCloseTo(0.2, 9);
    expect(a.setCount(10).width(9)).toBeCloseTo(0.2, 9);
  });

  it("carries a width to whichever new rhomboid covers it", () => {
    const a = Spine.even(H, 4).setWidth(0, 0.1).setWidth(3, 0.45);
    const b = a.setCount(8);
    expect(b.width(0)).toBeCloseTo(0.1, 9);   // the bottom pair came from #0
    expect(b.width(1)).toBeCloseTo(0.1, 9);
    expect(b.width(7)).toBeCloseTo(0.45, 9);  // the top pair from #3
  });
});

describe("designs saved before widths existed", () => {
  it("come back at full width, which is how they looked", () => {
    // The store is full of records with no `widths` key at all.
    const old = Spine.from(H, { cuts: [0, 50, 120, H] });
    expect(old.count).toBe(3);
    for (let i = 0; i < 3; i++) expect(old.width(i)).toBe(FULL_WIDTH);
  });

  it("fills in a short widths array rather than leaving holes", () => {
    const s = Spine.from(H, { cuts: [0, 50, 120, H], widths: [0.2] });
    expect(s.width(0)).toBeCloseTo(0.2, 9);
    expect(s.width(1)).toBe(FULL_WIDTH);
    expect(s.width(2)).toBe(FULL_WIDTH);
  });

  it("round-trips widths once it has them", () => {
    const a = Spine.even(H, 5).setWidth(1, 0.18).setWidth(3, 0.42);
    const b = Spine.from(H, JSON.parse(JSON.stringify(a.toJSON())));
    for (let i = 0; i < 5; i++) expect(b.width(i)).toBeCloseTo(a.width(i), 9);
  });
});

describe("the whole-spine width control", () => {
  it("reports the widest, which is what the slider shows", () => {
    const s = Spine.even(H, 5).setWidth(2, 0.3).setWidth(4, 0.12);
    expect(s.maxWidth()).toBeCloseTo(FULL_WIDTH, 9);
    expect(s.setAllWidths(0.2).setWidth(1, 0.33).maxWidth())
      .toBeCloseTo(0.33, 9);
  });

  it("knows whether anything has been tuned by hand", () => {
    expect(Spine.even(H, 6).evenWidths()).toBe(true);
    expect(Spine.even(H, 6).setAllWidths(0.2).evenWidths()).toBe(true);
    expect(Spine.even(H, 6).setWidth(3, 0.2).evenWidths()).toBe(false);
  });

  it("scales without flattening what was set by hand", () => {
    // The owner's complaint: tune one, then move the whole-spine control.
    const a = Spine.even(H, 5).setAllWidths(0.4).setWidth(2, 0.1);
    const b = a.scaleWidths(0.5);
    expect(b.width(0)).toBeCloseTo(0.2, 9);
    expect(b.width(2)).toBeCloseTo(0.05, 9);
    // The ratio is what survives, which is the point.
    expect(b.width(2) / b.width(0)).toBeCloseTo(a.width(2) / a.width(0), 6);
  });

  it("clamps at the ribbon's edge and at the floor", () => {
    const a = Spine.even(H, 4).setAllWidths(0.4).scaleWidths(10);
    for (let i = 0; i < 4; i++) expect(a.width(i)).toBe(FULL_WIDTH);
    const b = Spine.even(H, 4).setAllWidths(0.4).scaleWidths(0.0001);
    for (let i = 0; i < 4; i++) expect(b.width(i)).toBe(MIN_WIDTH);
  });

  it("ignores a nonsense factor rather than wrecking the spine", () => {
    const a = Spine.even(H, 4).setAllWidths(0.3);
    for (const k of [0, -1, NaN, Infinity]) {
      expect(a.scaleWidths(k).width(0)).toBeCloseTo(0.3, 9);
    }
  });

  it("is still exactly flat after scaling", () => {
    const s = Spine.even(H, 7).setWidth(3, 0.12).scaleWidths(0.6);
    for (let i = 0; i < s.count; i++) {
      expect(s.outOfPlane(r, i)).toBeLessThan(1e-9);
    }
  });
});
