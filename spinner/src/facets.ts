/**
 * Connecting facets: the quads that fill between two spine rhomboids.
 *
 * 👤 *"i want to be able to select two rhomboids and then create connecting
 * rhomboids. three vertices are defined by the adjacent edges then the other
 * vertex is an extension out along the same z plane"*, and then 👤 *"ok they
 * wont be rhomboids, but quads"* -- which is the right word and worth keeping
 * straight. The spine's pieces are rhomboids, by construction: equal sides,
 * because the waist sits at the midpoint height. These are general
 * **quadrilaterals** and nothing makes them otherwise.
 *
 * Two adjacent spine rhomboids share their axis vertex. Taking the edges that
 * meet there gives three points -- the lower rhomboid's side corner, the
 * shared axis vertex, and the upper rhomboid's side corner -- and the fourth
 * completes the parallelogram:
 *
 *     P = low + high - shared
 *
 * There is one of these each side, so connecting a pair makes **two** facets.
 *
 * ## It is exactly planar, and for a duller reason than the spine
 *
 * Three points define a plane, so a quad built as a parallelogram on three of
 * them is planar whatever the three are -- `P - low` and `high - shared` are
 * the same vector by construction. Unlike the spine's diamonds there is no
 * symmetry argument here and none is needed. Measured anyway, because the
 * whole object depends on it.
 *
 * ## The fourth vertex leaves the strip, and that is the design
 *
 * 👤 *"the new vertex will not be on the strip and that is ok."* It sits at
 * about twice the radius of the side corners -- 13.7 mm out where the
 * ribbon's own edge is 8.4 -- so the facets stand proud of the surface the
 * spine was derived from. The ribbon stops being the skin at this point and
 * becomes the armature.
 *
 * ## The fourth vertex sits level with the shared one, and is editable
 *
 * 👤 *"We are going to allow free editing of the vertex for that quad so lets
 * set it to be the z value of the spine vertex."* So the default is the level
 * one: the parallelogram point slid along the facet's own plane until it is
 * at the shared vertex's height. Completing the parallelogram outright puts
 * it at `(h[i] + h[i+2])/2`, which is level only when the two rhomboids are
 * the same height and drifts by as much as 17 mm on a hand-tuned spine.
 *
 * **It is held as two numbers in the facet's own plane, not as a point in
 * space.** That is the whole reason the editing can be free: `x` runs out
 * from the shared vertex along the one in-plane direction that is level, and
 * `y` runs up the plane's slope. Any `(x, y)` is a legal vertex and the quad
 * **cannot** stop being flat, because there is nowhere out of the plane to
 * put it. Storing three loose coordinates instead would let a drag wreck the
 * one property this whole object is built on, and nothing would say so until
 * the part rocked on the bench.
 *
 * `y = 0` is level with the shared vertex, which is the default.
 *
 * ## The same construction, outward, for ever
 *
 * 👤 *"Now i would like to be able to add a quad to two derived quads that
 * are next to each other."* -- and it is the construction already here, one
 * layer out, because **two adjacent quads already share exactly one vertex**:
 * quad `at`'s high corner is quad `at+1`'s low corner, which is the side
 * corner of the rhomboid between them. Their two outward vertices sit either
 * side of it, which is three points, and the fourth extends out as before.
 *
 * So there are no generations in the code, only a **layer** index. Each layer
 * element offers two things to the one outside it:
 *
 *     out  -- its outward vertex, the one a new quad reaches from
 *     fwd  -- the vertex it shares with the next element along
 *
 * The spine is layer 0, where `out` is a rhomboid's side corner and `fwd` is
 * its top axis vertex. Every layer after that is quads, where `out` is the
 * derived vertex and `fwd` the high corner. One rule, and the identity
 * `layer[at].fwd === layer[at+1].corners[0]` holds at every level -- which is
 * what makes the seams real rather than approximate.
 *
 * A layer has one fewer element than the one inside it, so a spine of `n`
 * rhomboids will take `n - 1` layers before it runs out.
 */

import type { Ribbon, Vec3 } from "./ribbon.js";
import type { Spine } from "./spine.js";

export type Side = -1 | 1;

/** Where a facet's fourth vertex sits, **in the facet's own plane**.
 *
 * `x` out from the shared vertex along the level direction, `y` up the
 * plane's slope. See the module docstring for why it is not a point in space.
 */
export interface Vertex {
  readonly x: number;
  readonly y: number;
}

/** A facet's own plane: where it sits and the two directions in it. */
export interface Plane {
  /** The shared vertex -- the origin `(0, 0)` of the vertex's frame. */
  readonly origin: Vec3;
  /** In-plane, horizontal, pointing away from the axis. `x` runs along it. */
  readonly ex: Vec3;
  /** In-plane, up the slope. `y` runs along it. */
  readonly ey: Vec3;
  readonly normal: Vec3;
}

export interface Facet {
  /** `r2:3` -- side, layer, index. Also the key a moved vertex is stored at. */
  readonly key: string;
  /** 1 for the quads that touch the spine, 2 for those on them, and so on. */
  readonly layer: number;
  /** Index along the layer inside this one. */
  readonly at: number;
  readonly side: Side;
  /** Low outward corner, shared corner, high outward corner, the extension. */
  readonly corners: Vec3[];
  /** The fourth vertex's own plane coordinates -- what an editor moves. */
  readonly vertex: Vertex;
  /** The frame those coordinates are in. */
  readonly plane: Plane;
  /** Where the default would have put it, for a "reset" that means something. */
  readonly home: Vertex;
  /** How far from flat. Zero by construction; measured, not assumed. */
  readonly outOfPlane: number;
  /** `P.z - shared.z`. Zero while `vertex.y` is. */
  readonly drift: number;
  /** How far the fourth vertex stands out from the axis. */
  readonly reach: number;
}

/** What one layer element offers the layer outside it. */
interface Rung {
  /** The outward vertex a new quad reaches from. */
  readonly out: Vec3;
  /** The vertex shared with the next element along this layer. */
  readonly fwd: Vec3;
}

/** A link: build the quad at this layer and index, on both sides. */
export function linkKey(layer: number, at: number): string {
  return `${layer}:${at}`;
}

export function parseLink(key: string): { layer: number; at: number } | null {
  const [a, b] = key.split(":");
  const layer = Number(a);
  const at = Number(b);
  return Number.isFinite(layer) && Number.isFinite(at) && layer >= 1
    ? { layer, at } : null;
}

/**
 * The same facet on the other side of the spine.
 *
 * Links build both sides together, so every quad has exactly one mirror, and
 * **the same `(x, y)` in each one's own plane gives mirrored vertices** --
 * measured, not assumed, because the two planes are reflections and `ey`
 * could easily have come out flipped. It does not: `ey` is itself mirrored,
 * so the same `y` is the same change in height on both sides. That is the
 * whole of what the symmetric toggle needs, and `partner` is how it finds the
 * other one.
 */
export function partner(key: string): string | null {
  const m = /^([rl])(\d+:\d+)$/.exec(key);
  return m ? `${m[1] === "r" ? "l" : "r"}${m[2]}` : null;
}

/** The key a facet's moved vertex is stored under. */
export function vertexKey(side: Side, layer: number, at: number): string {
  return `${side > 0 ? "r" : "l"}${layer}:${at}`;
}

const sub = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const add = (a: Vec3, b: Vec3): Vec3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const cross = (a: Vec3, b: Vec3): Vec3 => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
const dot = (a: Vec3, b: Vec3): number =>
  a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const unit = (a: Vec3): Vec3 => {
  const n = Math.hypot(a[0], a[1], a[2]) || 1;
  return [a[0] / n, a[1] / n, a[2] / n];
};
const mid2 = (a: Vec3, b: Vec3): Vec3 =>
  [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2];

/** True when two selected rhomboids sit next to each other. */
export function adjacent(a: number, b: number): boolean {
  return Math.abs(a - b) === 1;
}

/** The spine as layer 0: what the first ring of quads is built from. */
function spineRung(spine: Spine, r: Ribbon, side: Side, i: number): Rung {
  const c = spine.corners(r, i);
  return { out: c[side > 0 ? 3 : 1]!, fwd: c[2]! };
}

/**
 * One quad, from the layer inside it.
 *
 * `low` and `high` are the outward vertices of the two neighbouring elements;
 * `shared` is the vertex between them, which both already own.
 */
function quad(low: Vec3, shared: Vec3, high: Vec3, side: Side, layer: number,
              at: number, vertex?: Vertex): Facet {
  const n = unit(cross(sub(shared, low), sub(high, low)));
  // The one in-plane direction that is level: the plane crossed with z-up.
  // Where the plane is itself horizontal there is no such direction, so fall
  // back to straight out from the axis -- an untwisted ribbon's facets.
  let ex = unit(cross(n, [0, 0, 1]));
  if (!Number.isFinite(ex[0]) || Math.hypot(...ex) < 0.5) {
    ex = unit(sub(mid2(low, high), shared));
  }
  if (dot(ex, sub(mid2(low, high), shared)) < 0) ex = [-ex[0], -ex[1], -ex[2]];
  const ey = unit(cross(n, ex));

  // The parallelogram point, as the honest measure of "out" -- then dropped
  // to the shared vertex's level by taking only its component along `ex`.
  const par = sub(add(low, high), shared);
  const home: Vertex = { x: dot(sub(par, shared), ex), y: 0 };
  const v = vertex ?? home;
  const out: Vec3 = [
    shared[0] + v.x * ex[0] + v.y * ey[0],
    shared[1] + v.x * ex[1] + v.y * ey[1],
    shared[2] + v.x * ex[2] + v.y * ey[2],
  ];
  const corners: Vec3[] = [low, shared, high, out];
  let worst = 0;
  for (const p of corners) worst = Math.max(worst, Math.abs(dot(sub(p, low), n)));

  return {
    key: vertexKey(side, layer, at),
    layer, at, side, corners, vertex: v, home,
    plane: { origin: shared, ex, ey, normal: n },
    outOfPlane: worst,
    drift: out[2] - shared[2],
    reach: Math.hypot(out[0], out[1]),
  };
}

/** How many layers of quads a spine can carry before it runs out. */
export function maxLayers(spine: Spine): number {
  return Math.max(0, spine.count - 1);
}

/** How many quads a given layer would have, per side. */
export function layerSize(spine: Spine, layer: number): number {
  return Math.max(0, spine.count - layer);
}

/**
 * Every facet the links ask for, innermost layer first.
 *
 * A link at layer `k` needs both its neighbours at layer `k - 1` to exist, so
 * the layers are walked in order and a link whose support is missing is
 * simply skipped -- deleting an inner quad takes the ones resting on it with
 * it, which is what anybody would expect of the thing it was resting on.
 */
export function facetsFor(spine: Spine, r: Ribbon, links: Iterable<string>,
                          moved?: ReadonlyMap<string, Vertex>): Facet[] {
  const want = new Set<string>();
  for (const k of links) {
    const p = parseLink(k);
    if (p) want.add(linkKey(p.layer, p.at));
  }
  const out: Facet[] = [];
  for (const side of [-1, 1] as const) {
    // `inner[i]` is the rung at index `i` of the layer we are building on;
    // `undefined` where that element was never made.
    let inner: (Rung | undefined)[] = Array.from(
      { length: spine.count }, (_, i) => spineRung(spine, r, side, i));
    for (let layer = 1; layer <= maxLayers(spine); layer++) {
      const next: (Rung | undefined)[] = [];
      for (let at = 0; at < layerSize(spine, layer); at++) {
        const a = inner[at];
        const b = inner[at + 1];
        if (!a || !b || !want.has(linkKey(layer, at))) {
          next.push(undefined);
          continue;
        }
        const f = quad(a.out, a.fwd, b.out, side, layer, at,
                       moved?.get(vertexKey(side, layer, at)));
        out.push(f);
        next.push({ out: f.corners[3]!, fwd: f.corners[2]! });
      }
      inner = next;
      if (inner.every((x) => x === undefined)) break;
    }
  }
  return out.sort((a, b) => a.layer - b.layer || a.at - b.at
    || a.side - b.side);
}

/**
 * Which layers have folded back toward the axis instead of reaching out.
 *
 * ❌ I assumed each layer reaches further than the one inside it, and wrote a
 * test saying so. It does not: on a 540 degree spine the widest reach goes
 * 24.7 at layer 1 and 25.7 at layer 2, then **back in** -- 19.4, 9.3, 1.3. The
 * level direction comes from each facet's own plane, and as the layers build
 * those planes turn until "out" is no longer radial at all. By layer 5 the
 * quads are folded almost onto the axis.
 *
 * That is a property of the construction, not a fault to repair -- but it is
 * one the drawing has to say out loud, because a layer that has folded in
 * looks like a mistake and is in fact arithmetic. Returns the layers whose
 * widest reach is less than the layer inside them.
 */
export function foldsIn(fs: readonly Facet[]): number[] {
  const widest = new Map<number, number>();
  for (const f of fs) {
    widest.set(f.layer, Math.max(widest.get(f.layer) ?? 0, f.reach));
  }
  const out: number[] = [];
  for (const [layer, w] of [...widest].sort((a, b) => a[0] - b[0])) {
    const inner = widest.get(layer - 1);
    if (inner !== undefined && w < inner) out.push(layer);
  }
  return out;
}

/** A facet's name, which is also its key in the cut files later. */
export function facetName(f: Facet): string {
  return `q${f.side > 0 ? "r" : "l"}${f.layer}${String(f.at + 1).padStart(2, "0")}`;
}

/** The true shape, in its own plane, long axis along x -- what gets cut. */
export function flatten(f: Facet): [number, number][] {
  const [a, b, , d] = f.corners as [Vec3, Vec3, Vec3, Vec3];
  const n = cross(sub(b, a), sub(d, a));
  const nl = Math.hypot(...n) || 1;
  const un: Vec3 = [n[0] / nl, n[1] / nl, n[2] / nl];
  let ex = sub(b, a);
  const dot = ex[0] * un[0] + ex[1] * un[1] + ex[2] * un[2];
  ex = [ex[0] - dot * un[0], ex[1] - dot * un[1], ex[2] - dot * un[2]];
  const el = Math.hypot(...ex) || 1;
  const ux: Vec3 = [ex[0] / el, ex[1] / el, ex[2] / el];
  const uy = cross(un, ux);
  const flat = f.corners.map((p): [number, number] => {
    const v = sub(p, a);
    return [v[0] * ux[0] + v[1] * ux[1] + v[2] * ux[2],
            v[0] * uy[0] + v[1] * uy[1] + v[2] * uy[2]];
  });
  const minX = Math.min(...flat.map((p) => p[0]));
  const minY = Math.min(...flat.map((p) => p[1]));
  return flat.map(([x, y]): [number, number] => [x - minX, y - minY]);
}
