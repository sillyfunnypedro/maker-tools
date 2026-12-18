/**
 * A row of rhomboids up the spinner's axis.
 *
 * **The spine is a partition of the height, not a list of sizes.** `n`
 * rhomboids are held as `n + 1` boundary heights on the axis, the first
 * pinned at 0 and the last at the ribbon's height, and rhomboid `i` is the
 * interval between boundary `i` and boundary `i + 1`.
 *
 * That one choice is the whole design. 👤 *"if i grow one the ones around it
 * shrink"* -- which is not a rule to implement but what sharing a boundary
 * already means: move the line between two rhomboids and both change, and
 * the total cannot drift because the two ends are nailed down. Holding sizes
 * instead and renormalising afterwards would give the same picture and a
 * spine that slowly loses its ends to rounding.
 *
 * Every rhomboid here sits **on** the axis, so by the argument in
 * `boxjoint/facets.py` all four of its corners are coplanar to machine
 * precision whatever you do to it -- which is why nothing in this module has
 * to check, repair or compromise. The off-axis case, where that stops being
 * true and the error grows as the square of the size, is written out in that
 * same docstring; it had an interactive demonstration here for a day and it
 * has done its work.
 */

import type { Ribbon, Vec3 } from "./ribbon.js";

/** The least height a rhomboid may be squeezed to, in millimetres.
 *
 * A facet thinner than this is not a part: it cannot be picked up, it cannot
 * be scored with its own name, and it cannot be glued to two neighbours. The
 * cascade in {@link Spine.setBoundary} respects it rather than letting a
 * drag flatten a neighbour to nothing. */
export const MIN_SPAN = 4;

/** The least half-width a rhomboid may be pinched to, as a fraction. */
export const MIN_WIDTH = 0.04;

/** Full width: the rhomboid reaches the ribbon's own two edges. */
export const FULL_WIDTH = 0.5;

export interface SpineJSON {
  readonly cuts: readonly number[];
  /** Half-width of each rhomboid, as a fraction of the ribbon's width.
   *  Absent in designs saved before widths existed -- see {@link Spine.from}. */
  readonly widths?: readonly number[];
}

export class Spine {
  /** Boundary heights, ascending, `cuts[0] = 0` and the last `= height`. */
  private cuts: number[];
  /** Each rhomboid's half-width, as a fraction of the ribbon's own width.
   *
   * **Width is free.** The coplanarity argument needs the two side corners at
   * one *height*; it says nothing about how far out they are, because they
   * are antipodal at any radius. So a rhomboid can be pinched to a sliver or
   * run to the ribbon's edge and stays flat to machine precision either way
   * -- which is also what leaves room between the spine and the edge for the
   * facets that come next. */
  private widths: number[];

  private constructor(readonly height: number, cuts: number[],
                      widths: number[]) {
    this.cuts = cuts;
    this.widths = widths;
  }

  /** `n` rhomboids, evenly spaced, each the ribbon's full width. */
  static even(height: number, n: number): Spine {
    const k = Math.max(1, Math.floor(n));
    return new Spine(height,
      Array.from({ length: k + 1 }, (_, i) => (height * i) / k),
      Array.from({ length: k }, () => FULL_WIDTH));
  }

  /**
   * Rebuild from a stored record, repairing anything that drifted.
   *
   * **A design saved before widths existed has none**, and the store is full
   * of them, so a missing or short `widths` is filled with `FULL_WIDTH` --
   * which is exactly what those designs looked like when they were saved. A
   * schema version would be the heavier answer; defaulting the one new field
   * to the old behaviour is the honest one while there is only one.
   */
  static from(height: number, json: SpineJSON): Spine {
    const cuts = [...json.cuts];
    if (cuts.length < 2) return Spine.even(height, 1);
    cuts[0] = 0;
    cuts[cuts.length - 1] = height;
    const widths = Array.from({ length: cuts.length - 1 }, (_, i) =>
      clampWidth(json.widths?.[i] ?? FULL_WIDTH));
    return new Spine(height, cuts, widths);
  }

  toJSON(): SpineJSON {
    return { cuts: [...this.cuts], widths: [...this.widths] };
  }

  /** Rhomboid `i`'s half-width, as a fraction of the ribbon. */
  width(i: number): number {
    return this.widths[i] ?? FULL_WIDTH;
  }

  /** The same, in millimetres across, measured at the rhomboid's own waist. */
  widthMM(r: Ribbon, i: number): number {
    const [a, b] = this.span(i);
    return 2 * this.width(i) * r.width((a + b) / 2);
  }

  setWidth(i: number, u: number): Spine {
    const widths = [...this.widths];
    widths[i] = clampWidth(u);
    return new Spine(this.height, [...this.cuts], widths);
  }

  /** Set every rhomboid's width to the same thing. */
  setAllWidths(u: number): Spine {
    return new Spine(this.height, [...this.cuts],
      this.widths.map(() => clampWidth(u)));
  }

  /** The widest rhomboid's half-width. What a whole-spine control shows. */
  maxWidth(): number {
    return this.widths.reduce((a, b) => Math.max(a, b), MIN_WIDTH);
  }

  /** True when every rhomboid is the same width -- nothing hand-tuned yet. */
  evenWidths(): boolean {
    return this.widths.every((w) => Math.abs(w - this.widths[0]!) < 1e-9);
  }

  /**
   * Scale every width by the same factor, keeping their ratios.
   *
   * 🔁 👤 *"If i edt a single rhomboid width then teh all of them is now not
   * avaliable."* The whole-spine control **set** every width to one number,
   * which is fine until a single rhomboid has been tuned by hand and is then
   * the one thing that control can do: throw that work away. It was also
   * never synced after the first draw, so it sat reading 0.5 beside a spine
   * that was nothing of the sort.
   *
   * Scaling is the version that stays useful: pull the whole spine narrower
   * or wider and whatever you set by hand keeps its proportion. `setAllWidths`
   * is still here for when flattening them really is what you want.
   */
  scaleWidths(by: number): Spine {
    const k = Number.isFinite(by) && by > 0 ? by : 1;
    return new Spine(this.height, [...this.cuts],
      this.widths.map((w) => clampWidth(w * k)));
  }

  get count(): number {
    return this.cuts.length - 1;
  }

  boundaries(): readonly number[] {
    return [...this.cuts];
  }

  /** `[bottom, top]` of rhomboid `i`. */
  span(i: number): readonly [number, number] {
    return [this.cuts[i]!, this.cuts[i + 1]!];
  }

  size(i: number): number {
    return this.cuts[i + 1]! - this.cuts[i]!;
  }

  /** The four corners of rhomboid `i`: axis, side, axis, side. */
  corners(r: Ribbon, i: number): Vec3[] {
    const [a, b] = this.span(i);
    const m = (a + b) / 2;
    const u = this.width(i);
    return [r.point(a, 0), r.point(m, -u), r.point(b, 0), r.point(m, u)];
  }

  /** How far from flat rhomboid `i` is. Zero, by construction -- measured. */
  outOfPlane(r: Ribbon, i: number): number {
    const P = this.corners(r, i);
    const n = cross(sub(P[2]!, P[0]!), sub(P[3]!, P[1]!));
    const len = Math.hypot(...n) || 1;
    const c: Vec3 = [
      (P[0]![0] + P[1]![0] + P[2]![0] + P[3]![0]) / 4,
      (P[0]![1] + P[1]![1] + P[2]![1] + P[3]![1]) / 4,
      (P[0]![2] + P[1]![2] + P[2]![2] + P[3]![2]) / 4,
    ];
    let worst = 0;
    for (const p of P) {
      worst = Math.max(worst, Math.abs(
        ((p[0] - c[0]) * n[0] + (p[1] - c[1]) * n[1] + (p[2] - c[2]) * n[2])
        / len));
    }
    return worst;
  }

  /**
   * Move one boundary, letting the rest of the chain get out of the way.
   *
   * The boundary goes where it is asked for; then every boundary beyond it,
   * in that direction, is pushed just far enough to keep its own rhomboid at
   * `MIN_SPAN`. So a hard drag does not flatten its neighbour and stop -- it
   * **cascades**, which is what "the ones around it shrink" looks like when
   * you push it far. The two ends never move.
   *
   * Returns a new Spine; this one is untouched.
   */
  setBoundary(k: number, to: number): Spine {
    const n = this.count;
    if (k <= 0 || k >= n) return this;
    const cuts = [...this.cuts];
    // There has to be room for the rhomboids below and above, whatever is
    // asked for, so the request is clamped before the cascade runs.
    cuts[k] = Math.max(MIN_SPAN * k,
      Math.min(this.height - MIN_SPAN * (n - k), to));
    for (let j = k - 1; j >= 1; j--) {
      cuts[j] = Math.min(cuts[j]!, cuts[j + 1]! - MIN_SPAN);
    }
    for (let j = k + 1; j <= n - 1; j++) {
      cuts[j] = Math.max(cuts[j]!, cuts[j - 1]! + MIN_SPAN);
    }
    return new Spine(this.height, cuts, [...this.widths]);
  }

  /**
   * Grow or shrink rhomboid `i`, taking from its neighbours either side.
   *
   * Symmetric where it can be: half the change on each boundary, so the
   * rhomboid grows about its own waist and does not crawl up the spinner
   * while you drag. At the two ends there is only one boundary to move, so it
   * grows one way -- which is right, because the spinner's tip is a fixed
   * point of the design and not something a slider should push around.
   */
  grow(i: number, by: number): Spine {
    const half = by / 2;
    let s: Spine = this;
    const low = i > 0;
    const high = i < this.count - 1;
    if (low) s = s.setBoundary(i, this.cuts[i]! - (high ? half : by));
    if (high) s = s.setBoundary(i + 1, s.cuts[i + 1]! + (low ? half : by));
    return s;
  }

  /** Set rhomboid `i` to a given height exactly, as far as the chain allows. */
  resize(i: number, to: number): Spine {
    return this.grow(i, Math.max(MIN_SPAN, to) - this.size(i));
  }

  /** The most rhomboids this height will take at the `MIN_SPAN` floor. */
  static maxCount(height: number): number {
    return Math.max(1, Math.floor(height / MIN_SPAN));
  }

  /** Where boundary `t` falls, for a fractional `t` in `0..count`. */
  private boundaryAt(t: number): number {
    const n = this.count;
    const x = Math.max(0, Math.min(n, t));
    const i = Math.min(n - 1, Math.floor(x));
    const f = x - i;
    return this.cuts[i]! + f * (this.cuts[i + 1]! - this.cuts[i]!);
  }

  /**
   * Change how many rhomboids there are, **keeping the proportions**.
   *
   * 🔁 👤 *"when i scroll the number down it does not recompute the rhomboids
   * correctly but when i do increase i get a uniform split."* Both halves were
   * wrong and in opposite directions: growing called `Spine.even` and threw
   * the whole layout away, and shrinking kept the first `k` boundaries and
   * jumped the last one to the top -- so dropping nine rhomboids to three
   * gave two small ones and a 155 mm monster. I had called that "merging from
   * the top, so the work at the bottom survives" and **written a test that
   * asserted it**, which is how a wrong behaviour gets a green tick: the test
   * was written from the code instead of from the question.
   *
   * The partition is a piecewise-linear map from rhomboid index `0..n` to
   * height, so resampling it at `j * n / k` is the whole answer. At `k = n` it
   * is the identity; doubling splits every rhomboid down its own middle;
   * halving merges them in pairs. A layout with a tall one at the bottom
   * keeps a proportionally tall one at the bottom, whichever way the slider
   * goes.
   */
  setCount(n: number): Spine {
    const k = Math.max(1, Math.min(Spine.maxCount(this.height), Math.floor(n)));
    if (k === this.count) return this;
    const old = this.count;
    const cuts = Array.from({ length: k + 1 },
      (_, j) => this.boundaryAt((j * old) / k));
    cuts[0] = 0;
    cuts[k] = this.height;
    // A width follows the rhomboid it covered: take it from whichever old
    // rhomboid the new one's middle lands in.
    const widths = Array.from({ length: k }, (_, j) =>
      this.width(Math.min(old - 1,
        Math.floor(((j + 0.5) * old) / k))));
    let s = new Spine(this.height, cuts, widths);
    // Resampling can land two boundaries closer than the floor when k is
    // large; the cascade is what puts that right, and it only ever has to
    // push outward from the bottom.
    for (let j = 1; j < k; j++) s = s.setBoundary(j, s.cuts[j]!);
    return s;
  }

  /** Which rhomboid contains a height. */
  at(h: number): number {
    for (let i = 0; i < this.count; i++) {
      if (h <= this.cuts[i + 1]!) return i;
    }
    return this.count - 1;
  }
}

function sub(a: Vec3, b: Vec3): Vec3 {
  return [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
}

function cross(a: Vec3, b: Vec3): Vec3 {
  return [a[1] * b[2] - a[2] * b[1],
          a[2] * b[0] - a[0] * b[2],
          a[0] * b[1] - a[1] * b[0]];
}

function clampWidth(u: number): number {
  return Number.isFinite(u)
    ? Math.max(MIN_WIDTH, Math.min(FULL_WIDTH, u))
    : FULL_WIDTH;
}
