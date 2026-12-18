import { describe, expect, it } from "vitest";
import { PROFILES, Ribbon, TWISTS } from "./ribbon.js";
import { Spine } from "./spine.js";
import {
  adjacent, facetName, facetsFor, flatten, layerSize, linkKey, maxLayers,
  parseLink, partner, vertexKey,
} from "./facets.js";
import type { Facet, Vertex } from "./facets.js";

const H = 200, W = 30;
const r = new Ribbon({
  height: H, width: PROFILES.leaf!(W, H), rotation: TWISTS.linear!(540, H),
});
const even = Spine.even(H, 8);
const tuned = Spine.even(H, 6).resize(0, 40).resize(1, 15).resize(3, 55);

const all = (spine: Spine, upto: number, moved?: Map<string, Vertex>) => {
  const links: string[] = [];
  for (let l = 1; l <= upto; l++) {
    for (let i = 0; i < layerSize(spine, l); i++) links.push(linkKey(l, i));
  }
  return facetsFor(spine, r, links, moved);
};
const pick = (fs: Facet[], side: 1 | -1, layer: number, at: number) =>
  fs.find((f) => f.side === side && f.layer === layer && f.at === at)!;
const same = (a: readonly number[], b: readonly number[]) => {
  for (let k = 0; k < 3; k++) expect(a[k]).toBeCloseTo(b[k]!, 9);
};

describe("layer 1, off the spine", () => {
  it("takes its three corners off the two edges that meet at the axis", () => {
    const f = pick(all(even, 1), 1, 1, 3);
    same(f.corners[0]!, even.corners(r, 3)[3]!);   // low rhomboid's side
    same(f.corners[1]!, even.corners(r, 3)[2]!);   // the shared axis vertex
    same(f.corners[1]!, even.corners(r, 4)[0]!);   // which both rhomboids own
    same(f.corners[2]!, even.corners(r, 4)[3]!);   // high rhomboid's side
  });

  it("makes one each side", () => {
    const fs = facetsFor(even, r, [linkKey(1, 2)]);
    expect(fs.map((f) => f.side).sort()).toEqual([-1, 1]);
    expect(fs.map(facetName).sort()).toEqual(["ql101", "qr101"].sort()
      .map((x) => x.replace("101", "103")));
  });
});

describe("the layers above, off the quads", () => {
  it("shares the vertex the two quads below already share", () => {
    // 👤 "add a quad to two derived quads that are next to each other" --
    // quad `at`'s high corner IS quad `at+1`'s low corner.
    const fs = all(even, 3);
    for (const layer of [1, 2]) {
      for (let at = 0; at + 1 < layerSize(even, layer); at++) {
        const a = pick(fs, 1, layer, at);
        const b = pick(fs, 1, layer, at + 1);
        same(a.corners[2]!, b.corners[0]!);
        same(pick(fs, 1, layer + 1, at).corners[1]!, a.corners[2]!);
      }
    }
  });

  it("reaches from the two quads' own outward vertices", () => {
    const fs = all(even, 2);
    const a = pick(fs, 1, 1, 2);
    const b = pick(fs, 1, 1, 3);
    const up = pick(fs, 1, 2, 2);
    same(up.corners[0]!, a.corners[3]!);
    same(up.corners[2]!, b.corners[3]!);
  });

  it("has one fewer quad each layer out, and stops when it runs out", () => {
    expect(maxLayers(even)).toBe(7);
    for (let l = 1; l <= 7; l++) expect(layerSize(even, l)).toBe(8 - l);
    const fs = all(even, 99);
    expect(fs.filter((f) => f.side === 1 && f.layer === 7).length).toBe(1);
    expect(fs.some((f) => f.layer === 8)).toBe(false);
  });

  it("skips a quad whose support was never built", () => {
    // Layer 2 at index 0 needs layer 1 at 0 AND 1. With only one, nothing.
    const fs = facetsFor(even, r, [linkKey(1, 0), linkKey(2, 0)]);
    expect(fs.filter((f) => f.layer === 2).length).toBe(0);
    expect(fs.filter((f) => f.layer === 1).length).toBe(2);
    const ok = facetsFor(even, r,
      [linkKey(1, 0), linkKey(1, 1), linkKey(2, 0)]);
    expect(ok.filter((f) => f.layer === 2).length).toBe(2);
  });

  it("drops what was resting on a quad that is taken away", () => {
    const base = [linkKey(1, 0), linkKey(1, 1), linkKey(1, 2),
                  linkKey(2, 0), linkKey(2, 1), linkKey(3, 0)];
    expect(facetsFor(even, r, base).filter((f) => f.layer === 3).length).toBe(2);
    const gone = base.filter((k) => k !== linkKey(1, 1));
    const fs = facetsFor(even, r, gone);
    expect(fs.filter((f) => f.layer >= 2).length).toBe(0);
  });
});

describe("flatness, at every layer", () => {
  it("is exact however deep and however tuned", () => {
    for (const spine of [even, tuned]) {
      for (const f of all(spine, maxLayers(spine))) {
        expect(f.outOfPlane).toBeLessThan(1e-9);
      }
    }
  });

  it("survives any vertex being dragged anywhere", () => {
    const moved = new Map<string, Vertex>();
    for (const f of all(even, 4)) moved.set(f.key, { x: 120, y: -70 });
    for (const f of all(even, 4, moved)) {
      expect(f.outOfPlane).toBeLessThan(1e-9);
      expect(f.vertex).toEqual({ x: 120, y: -70 });
    }
  });

  it("keeps the seams exact when an inner vertex moves", () => {
    // Moving a layer-1 vertex moves the layer-2 quad resting on it; the two
    // must still meet corner for corner.
    const moved = new Map([[vertexKey(1, 1, 2), { x: 40, y: 12 }]]);
    const fs = all(even, 2, moved);
    const a = pick(fs, 1, 1, 2);
    const up = pick(fs, 1, 2, 2);
    same(up.corners[0]!, a.corners[3]!);
    expect(up.outOfPlane).toBeLessThan(1e-9);
  });
});

describe("the fourth vertex", () => {
  it("is level with the shared corner at every layer", () => {
    for (const spine of [even, tuned]) {
      for (const f of all(spine, maxLayers(spine))) {
        expect(f.drift).toBeCloseTo(0, 9);
      }
    }
  });

  it("reaches further out at layer 2 -- and then stops doing so", () => {
    // ❌ I asserted that reach grows with every layer. It does not, and the
    // test is how I found out. On a 540-degree spine the widest reach goes
    // 24.7 at layer 1, 25.7 at layer 2, then **back in**: 19.4, 9.3, 1.3. The
    // level direction is taken from each facet's own plane, and as the layers
    // build those planes turn until "out" is no longer radial at all. Layer 5
    // is folded almost onto the axis.
    //
    // So this is a property of the construction and not a bug to fix, but it
    // *is* a thing the drawing must say -- `foldsIn` is the check, and the
    // panel reports it. Pinned here so nobody later "fixes" the collapse by
    // changing the geometry.
    const fs = all(even, maxLayers(even));
    const widest = (l: number) => Math.max(
      ...fs.filter((f) => f.layer === l && f.side === 1).map((f) => f.reach));
    expect(widest(2)).toBeGreaterThan(widest(1));
    expect(widest(4)).toBeLessThan(widest(2));
    expect(widest(5)).toBeLessThan(widest(4));
  });

  it("leaves the three it was built from alone when moved", () => {
    const a = pick(all(even, 1), 1, 1, 2);
    const moved = new Map([[vertexKey(1, 1, 2), { x: 55, y: 20 }]]);
    const b = pick(all(even, 1, moved), 1, 1, 2);
    for (let k = 0; k < 3; k++) same(b.corners[k]!, a.corners[k]!);
  });
});

describe("keys", () => {
  it("round-trip", () => {
    expect(parseLink(linkKey(3, 5))).toEqual({ layer: 3, at: 5 });
    expect(parseLink("0:2")).toBeNull();
    expect(parseLink("rubbish")).toBeNull();
    expect(vertexKey(1, 2, 3)).toBe("r2:3");
    expect(vertexKey(-1, 2, 3)).toBe("l2:3");
  });

  it("names a facet by side, layer and index", () => {
    expect(facetName(pick(all(even, 2), -1, 2, 0))).toBe("ql201");
  });

  it("knows which rhomboids are a pair", () => {
    expect(adjacent(2, 3)).toBe(true);
    expect(adjacent(2, 4)).toBe(false);
    expect(adjacent(2, 2)).toBe(false);
  });
});

describe("the flat pattern", () => {
  it("keeps every edge length, at any layer", () => {
    for (const f of all(tuned, 3)) {
      const p = flatten(f);
      for (let i = 0; i < 4; i++) {
        const a = f.corners[i]!;
        const b = f.corners[(i + 1) % 4]!;
        expect(Math.hypot(p[(i + 1) % 4]![0] - p[i]![0],
                          p[(i + 1) % 4]![1] - p[i]![1]))
          .toBeCloseTo(Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]), 6);
      }
    }
  });

  it("sits in the positive quadrant, ready to nest", () => {
    for (const p of flatten(pick(all(even, 2), -1, 2, 1))) {
      expect(p[0]).toBeGreaterThanOrEqual(-1e-9);
      expect(p[1]).toBeGreaterThanOrEqual(-1e-9);
    }
  });
});

describe("an untwisted ribbon, where the plane is horizontal", () => {
  const flatRibbon = new Ribbon({
    height: H, width: PROFILES.flat!(W, H), rotation: TWISTS.none!(0, H),
  });

  it("still finds an outward direction rather than dividing by zero", () => {
    const links: string[] = [];
    for (let l = 1; l <= 3; l++) {
      for (let i = 0; i < layerSize(even, l); i++) links.push(linkKey(l, i));
    }
    const fs = facetsFor(even, flatRibbon, links);
    expect(fs.length).toBeGreaterThan(0);
    for (const f of fs) {
      expect(Number.isFinite(f.reach)).toBe(true);
      expect(f.reach).toBeGreaterThan(0);
      expect(f.outOfPlane).toBeLessThan(1e-9);
    }
  });
});

describe("the two sides are mirrors", () => {
  it("pairs a facet with the one opposite", () => {
    expect(partner(vertexKey(1, 2, 3))).toBe(vertexKey(-1, 2, 3));
    expect(partner(vertexKey(-1, 2, 3))).toBe(vertexKey(1, 2, 3));
    expect(partner("nonsense")).toBeNull();
  });

  it("gives mirrored vertices for the same (x, y) -- the symmetric toggle", () => {
    // The two planes are reflections, so `ey` could have come out flipped and
    // the same `y` would have sent one vertex up and the other down. It does
    // not, and this is the test that keeps it so: change the plane basis and
    // symmetry breaks silently otherwise.
    for (const y of [0, 9, -14]) {
      for (const at of [0, 2, 5]) {
        const moved = new Map([
          [vertexKey(1, 1, at), { x: 25, y }],
          [vertexKey(-1, 1, at), { x: 25, y }],
        ]);
        const fs = facetsFor(even, r, [linkKey(1, at)], moved);
        const R = fs.find((f) => f.side === 1)!.corners[3]!;
        const L = fs.find((f) => f.side === -1)!.corners[3]!;
        expect(L[0]).toBeCloseTo(-R[0], 9);
        expect(L[1]).toBeCloseTo(-R[1], 9);
        expect(L[2]).toBeCloseTo(R[2], 9);
      }
    }
  });

  it("mirrors at the layers above too", () => {
    const moved = new Map([
      [vertexKey(1, 2, 2), { x: 30, y: 12 }],
      [vertexKey(-1, 2, 2), { x: 30, y: 12 }],
    ]);
    const fs = all(even, 2, moved);
    const R = pick(fs, 1, 2, 2).corners[3]!;
    const L = pick(fs, -1, 2, 2).corners[3]!;
    expect(L[0]).toBeCloseTo(-R[0], 9);
    expect(L[1]).toBeCloseTo(-R[1], 9);
    expect(L[2]).toBeCloseTo(R[2], 9);
  });
});
