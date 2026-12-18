/**
 * A ribbon in space: a straight segment that widens and turns as it rises.
 *
 * The surface is **ruled**, and that is the whole of its definition. At every
 * height `h` from 0 to `height` there is one straight segment of length
 * `width(h)`, lying in the horizontal plane at that height, turned
 * `rotation(h)` degrees about z and centred on the axis:
 *
 *     S(h, u) = ( r cos t,  r sin t,  h )    r = offset(h) + u * width(h)
 *                                            t = rotation(h) in radians
 *                                            u in [-1/2, 1/2]
 *
 * Two functions of one variable, and every spinner falls out of them: a
 * constant width with a linear twist is a helicoid, a width tapering to
 * nothing is a blade, one that swells in the middle is a leaf.
 *
 * **Nothing here imports Three.js or touches the DOM.** This module is the
 * one place the geometry is defined; the viewer draws what it returns and the
 * cut-file side consumes what it samples. Two implementations of one surface
 * is how a drawing and a part stop agreeing.
 *
 * ## A twisted ribbon is not developable, and the proof is one line
 *
 * A ruled surface flattens without stretching -- it is *developable* --
 * exactly when its three generating vectors are coplanar,
 * `det[r', d, d'] = 0`, where `r(h)` is the spine and `d(h)` the ruling. Here
 * `r' = (0,0,1)` and `d = w (cos t, sin t, 0)`, so
 *
 *     d x d' = (0, 0, w^2 t')      and      det[r', d, d'] = w^2 t'
 *
 * which is zero only where the width is zero or **the twist rate is zero**.
 * Any ribbon that actually turns cannot be cut flat and bent into shape: it
 * has to stretch, and {@link twistCost} says by how much. The cost goes as the
 * **square** of the width, so doubling the width of a twisted ribbon asks four
 * times as much of the material.
 */

export type Vec3 = readonly [number, number, number];
export type Profile = (h: number) => number;

export interface RibbonSpec {
  readonly height: number;
  readonly width: Profile;
  readonly rotation: Profile;
  readonly offset?: Profile;
}

export interface Mesh {
  /** Flat xyz triples, row-major: rows up, cols across. */
  readonly points: Float32Array;
  readonly rows: number;
  readonly cols: number;
  /** Triangle indices into `points`. A quad on a twisted ribbon is not
   *  planar, so whoever splits it should be us and not the renderer. */
  readonly indices: Uint32Array;
}

export interface Measurements {
  readonly turns: number;
  readonly degrees: number;
  readonly widthAt: readonly [number, number, number];
  readonly size: Vec3;
  readonly sweptRadius: number;
  readonly edgeLeft: number;
  readonly edgeSpine: number;
  readonly edgeRight: number;
  readonly area: number;
  readonly twistWorst: number;
  readonly twistMean: number;
  readonly developable: boolean;
}

const ZERO: Profile = () => 0;

export class Ribbon {
  readonly height: number;
  readonly width: Profile;
  readonly rotation: Profile;
  readonly offset: Profile;

  constructor(spec: RibbonSpec) {
    this.height = spec.height;
    this.width = spec.width;
    this.rotation = spec.rotation;
    this.offset = spec.offset ?? ZERO;
  }

  /** One point of the surface. `u` runs -1/2 to 1/2 across the ribbon. */
  point(h: number, u: number): Vec3 {
    const t = (this.rotation(h) * Math.PI) / 180;
    const r = this.offset(h) + u * this.width(h);
    return [r * Math.cos(t), r * Math.sin(t), h];
  }

  /** One boundary curve of the ribbon, as a polyline. */
  edge(u: number, rows = 400): Vec3[] {
    const out: Vec3[] = [];
    for (let i = 0; i < rows; i++) {
      out.push(this.point((this.height * i) / (rows - 1), u));
    }
    return out;
  }

  mesh(rows = 160, cols = 12): Mesh {
    const points = new Float32Array(rows * cols * 3);
    for (let i = 0; i < rows; i++) {
      const h = (this.height * i) / (rows - 1);
      for (let j = 0; j < cols; j++) {
        const u = j / (cols - 1) - 0.5;
        const p = this.point(h, u);
        const k = (i * cols + j) * 3;
        points[k] = p[0];
        points[k + 1] = p[1];
        points[k + 2] = p[2];
      }
    }
    const indices = new Uint32Array((rows - 1) * (cols - 1) * 6);
    let n = 0;
    for (let i = 0; i < rows - 1; i++) {
      for (let j = 0; j < cols - 1; j++) {
        const a = i * cols + j;
        const b = a + 1;
        const c = a + cols + 1;
        const d = a + cols;
        indices[n++] = a; indices[n++] = b; indices[n++] = c;
        indices[n++] = a; indices[n++] = c; indices[n++] = d;
      }
    }
    return { points, rows, cols, indices };
  }

  /** A central difference, clamped to the ribbon's own ends. */
  private slope(f: Profile, h: number, eps = 1e-5): number {
    const a = Math.max(0, Math.min(this.height, h - eps));
    const b = Math.max(0, Math.min(this.height, h + eps));
    return b > a ? (f(b) - f(a)) / (b - a) : 0;
  }

  /**
   * `[worst, mean]` of `|w^2 t'|` -- how far from flattenable it is.
   *
   * Zero everywhere means the ribbon can be cut from flat stock and rolled
   * into shape. Anything else is stretch the material has to find.
   */
  twistCost(samples = 400): readonly [number, number] {
    let worst = 0;
    let total = 0;
    for (let i = 0; i < samples; i++) {
      const h = (this.height * i) / (samples - 1);
      const w = this.width(h);
      const c = Math.abs(w * w * (this.slope(this.rotation, h) * Math.PI) / 180);
      worst = Math.max(worst, c);
      total += c;
    }
    return [worst, total / samples];
  }

  /**
   * `[left, spine, right]` run, in millimetres.
   *
   * A twisted ribbon's edges are **longer than its spine** -- they spiral
   * while the middle goes straight up. Two edge numbers that differ say the
   * strip cannot be cut as a rectangle.
   */
  edgeLengths(rows = 2000): readonly [number, number, number] {
    const run = (u: number): number => {
      const p = this.edge(u, rows);
      let total = 0;
      for (let i = 1; i < p.length; i++) {
        const a = p[i - 1]!;
        const b = p[i]!;
        total += Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
      }
      return total;
    };
    return [run(-0.5), run(0), run(0.5)];
  }

  /** Surface area, by triangles -- what it costs in material. */
  area(rows = 300, cols = 24): number {
    const m = this.mesh(rows, cols);
    const p = m.points;
    let total = 0;
    for (let i = 0; i < m.indices.length; i += 3) {
      const a = m.indices[i]! * 3;
      const b = m.indices[i + 1]! * 3;
      const c = m.indices[i + 2]! * 3;
      const ux = p[b]! - p[a]!;
      const uy = p[b + 1]! - p[a + 1]!;
      const uz = p[b + 2]! - p[a + 2]!;
      const vx = p[c]! - p[a]!;
      const vy = p[c + 1]! - p[a + 1]!;
      const vz = p[c + 2]! - p[a + 2]!;
      total += 0.5 * Math.hypot(
        uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx);
    }
    return total;
  }

  bounds(rows = 300, cols = 24): { lo: Vec3; hi: Vec3 } {
    const p = this.mesh(rows, cols).points;
    const lo: [number, number, number] = [Infinity, Infinity, Infinity];
    const hi: [number, number, number] = [-Infinity, -Infinity, -Infinity];
    for (let i = 0; i < p.length; i += 3) {
      for (let k = 0; k < 3; k++) {
        lo[k] = Math.min(lo[k]!, p[i + k]!);
        hi[k] = Math.max(hi[k]!, p[i + k]!);
      }
    }
    return { lo, hi };
  }

  /** How many whole turns the ribbon makes, end to end. */
  turns(): number {
    return (this.rotation(this.height) - this.rotation(0)) / 360;
  }

  measure(): Measurements {
    const { lo, hi } = this.bounds();
    const [edgeLeft, edgeSpine, edgeRight] = this.edgeLengths();
    const [twistWorst, twistMean] = this.twistCost();
    const H = this.height;
    let swept = 0;
    const m = this.mesh(200, 16);
    for (let i = 0; i < m.points.length; i += 3) {
      swept = Math.max(swept, Math.hypot(m.points[i]!, m.points[i + 1]!));
    }
    return {
      turns: this.turns(),
      degrees: this.rotation(H) - this.rotation(0),
      widthAt: [this.width(0), this.width(H / 2), this.width(H)],
      size: [hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]],
      sweptRadius: swept,
      edgeLeft, edgeSpine, edgeRight,
      area: this.area(),
      twistWorst, twistMean,
      developable: twistWorst < 1e-9,
    };
  }
}

/** Named `width(h)` shapes, each built from a nominal width and the height. */
export const PROFILES: Record<string, (w: number, H: number) => Profile> = {
  flat: (w) => () => w,
  taper: (w, H) => (h) => w * (1 - 0.9 * (h / H)),
  blade: (w, H) => (h) => w * Math.max(0, 1 - h / H),
  leaf: (w, H) => (h) => w * Math.pow(Math.sin((Math.PI * h) / H), 0.6),
  barrel: (w, H) => (h) => w * (0.45 + 0.55 * Math.sin((Math.PI * h) / H)),
  waist: (w, H) => (h) => w * (1 - 0.6 * Math.sin((Math.PI * h) / H)),
};

/** Named `rotation(h)` shapes, in degrees over the whole height. */
export const TWISTS: Record<string, (deg: number, H: number) => Profile> = {
  none: () => () => 0,
  linear: (deg, H) => (h) => (deg * h) / H,
  ease: (deg, H) => (h) => (deg * (1 - Math.cos((Math.PI * h) / H))) / 2,
  accel: (deg, H) => (h) => deg * Math.pow(h / H, 2),
  late: (deg, H) => (h) => deg * Math.pow(h / H, 3),
};
