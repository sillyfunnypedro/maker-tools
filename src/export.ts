// The three cut files a traced drawing can leave as: Shaper Origin, LightBurn,
// and a plain SVG for anything else.
//
// All three take the same input — the per-group path `d` strings that
// `renderStrokeGroups` produces, in millimetres, y down, origin at the top-left
// of the view — so what is cut is exactly what the preview shows, whichever
// machine it goes to. They differ only in how they say what to do with a line:
//
//  - **Shaper**: colour is the contract, and `shaper:cutType` is what Origin
//    actually reads, so both are written and never disagree. A traced line is an
//    on-line cut (grey stroke, `online`). A traced area is a part: its outer
//    boundary is cut outside (black fill, `outside`) and a hole in it inside
//    (white fill, black stroke, `inside`) — decided by how deeply each ring is
//    nested, so a hole in an island in a hole comes out right too. No
//    `cutDepth`: the drawing says nothing about the stock, and Origin asks.
//    The origin marker is a blue guide, which Origin draws and never cuts.
//  - **LightBurn** (`.lbrn2`): one Line layer holding every path, flattened to
//    straight segments, y flipped up so the origin is the frame's bottom-left
//    corner as it is in the SVGs. Speed and power are placeholders and the
//    file's notes say so: a drawing knows nothing about the laser or the stock.
//  - **Plain SVG**: black geometry and nothing else — no marker, no Shaper
//    attributes — for Inkscape, Cricut, a plotter, or any laser software that
//    imports SVG. Areas are one even-odd filled path, so holes stay open.

import { strokesToSvg } from "./svg";

type Pt = [number, number];
export interface Ring { pts: Pt[]; closed: boolean }

const f = (n: number) => n.toFixed(2);

// --------------------------------------------------------------------------- //
// Path flattening: the `d` strings `bezierPath` emits use only absolute M, L, C
// and Z, so that is all this reads.
// --------------------------------------------------------------------------- //

/**
 * Flatten an absolute M/L/C/Z path into polylines, one per subpath.
 *
 * A cubic is split into enough straight pieces that none is longer than
 * `maxStep` along its control polygon (an upper bound on the arc length), so
 * the chord error is far below the drawing's own precision. A closed subpath
 * drops its repeated last point and is marked `closed`.
 */
export function flattenPathD(d: string, maxStep = 0.05): Ring[] {
  const toks = d.match(/[MLCZ]|-?\d+(?:\.\d+)?(?:e-?\d+)?/gi) ?? [];
  const out: Ring[] = [];
  let cur: Pt[] | null = null;
  let pen: Pt = [0, 0];
  const num = (i: number) => Number(toks[i]);
  for (let i = 0; i < toks.length; ) {
    const t = toks[i].toUpperCase();
    if (t === "M") {
      pen = [num(i + 1), num(i + 2)];
      cur = [pen];
      out.push({ pts: cur, closed: false });
      i += 3;
    } else if (t === "L") {
      pen = [num(i + 1), num(i + 2)];
      cur!.push(pen);
      i += 3;
    } else if (t === "C") {
      const c1: Pt = [num(i + 1), num(i + 2)];
      const c2: Pt = [num(i + 3), num(i + 4)];
      const p: Pt = [num(i + 5), num(i + 6)];
      const hull =
        Math.hypot(c1[0] - pen[0], c1[1] - pen[1]) +
        Math.hypot(c2[0] - c1[0], c2[1] - c1[1]) +
        Math.hypot(p[0] - c2[0], p[1] - c2[1]);
      const n = Math.max(1, Math.ceil(hull / maxStep));
      for (let k = 1; k <= n; k++) {
        const s = k / n, r = 1 - s;
        const a = r * r * r, b = 3 * r * r * s, c = 3 * r * s * s, e = s * s * s;
        cur!.push([
          a * pen[0] + b * c1[0] + c * c2[0] + e * p[0],
          a * pen[1] + b * c1[1] + c * c2[1] + e * p[1],
        ]);
      }
      pen = p;
      i += 7;
    } else if (t === "Z") {
      const ring = out[out.length - 1];
      ring.closed = true;
      const [a, b] = [ring.pts[0], ring.pts[ring.pts.length - 1]];
      if (ring.pts.length > 1 && Math.hypot(a[0] - b[0], a[1] - b[1]) < 1e-9) ring.pts.pop();
      pen = ring.pts[0];
      i += 1;
    } else {
      throw new Error(`flattenPathD: unexpected token ${toks[i]}`);
    }
  }
  return out.filter((r) => r.pts.length >= 2);
}

/** Even-odd point-in-polygon. */
function inside(p: Pt, poly: Pt[]): boolean {
  let hit = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i], [xj, yj] = poly[j];
    if ((yi > p[1]) !== (yj > p[1]) && p[0] < ((xj - xi) * (p[1] - yi)) / (yj - yi) + xi) {
      hit = !hit;
    }
  }
  return hit;
}

/**
 * How many other closed rings each closed ring lies inside. Even is a part's
 * outer edge, odd a hole in one. Rings never cross (they are region
 * boundaries), so one vertex is enough to place a ring.
 */
export function nestingDepths(rings: Pt[][]): number[] {
  return rings.map((r, i) =>
    rings.reduce((n, other, j) => (j !== i && other.length >= 3 && inside(r[0], other) ? n + 1 : n), 0));
}

const SHAPER_NS = "http://www.shapertools.com/namespaces/shaper";
const ONLINE_STROKE = "rgb(127,127,127)";
const GUIDE = "rgb(0,102,255)";

function svgDoc(viewW: number, viewH: number, body: string, ns = ""): string {
  return (
    `<?xml version="1.0" encoding="UTF-8"?>\n` +
    `<svg xmlns="http://www.w3.org/2000/svg"${ns} width="${f(viewW)}mm" height="${f(viewH)}mm" ` +
    `viewBox="0 0 ${f(viewW)} ${f(viewH)}">\n${body}\n</svg>\n`
  );
}

/** Split joined `d` strings into their subpaths, keeping the original curves. */
function subpathsOf(ds: string[]): string[] {
  return ds.flatMap((d) => d.split(/(?=M)/).map((s) => s.trim()).filter(Boolean));
}

/**
 * The Shaper Origin file. `areas` says the strokes are region outlines (the
 * "areas" detect mode) rather than centrelines.
 */
export function strokesToShaperSvg(
  viewW: number, viewH: number, strokes: string[][], areas: boolean,
): string {
  const subs = subpathsOf(strokes.flat());
  let body: string;
  if (areas) {
    const rings = subs.map((d) => flattenPathD(d, 0.25)[0]?.pts ?? []);
    const depth = nestingDepths(rings);
    body = subs
      .map((d, i) =>
        depth[i] % 2 === 0
          ? `  <path d="${d}" fill="rgb(0,0,0)" stroke="none" ` +
            `shaper:pathType="exterior" shaper:cutType="outside"/>`
          : `  <path d="${d}" fill="rgb(255,255,255)" stroke="rgb(0,0,0)" stroke-width="0.1" ` +
            `shaper:pathType="interior" shaper:cutType="inside"/>`)
      .join("\n");
  } else {
    body = subs
      .map((d) =>
        `  <path d="${d}" fill="none" stroke="${ONLINE_STROKE}" stroke-width="0.3" ` +
        `stroke-linecap="round" stroke-linejoin="round" shaper:cutType="online"/>`)
      .join("\n");
  }
  const origin =
    `  <polygon points="0,${f(viewH)} 3,${f(viewH)} 0,${f(viewH - 6)}" fill="none" ` +
    `stroke="${GUIDE}" stroke-width="0.2" shaper:cutType="guide"/>`;
  return svgDoc(viewW, viewH, (body ? body + "\n" : "") + origin, ` xmlns:shaper="${SHAPER_NS}"`);
}

/** The plain SVG: black geometry only. */
export function strokesToPlainSvg(
  viewW: number, viewH: number, strokes: string[][], areas: boolean,
): string {
  const d = strokes.flat().join(" ");
  if (areas) {
    return svgDoc(viewW, viewH,
      `  <path fill="#000000" fill-rule="evenodd" stroke="none" d="${d}"/>`);
  }
  return strokesToSvg(viewW, viewH, strokes, 0.3);
}

/** A coordinate as LightBurn saves one: plain decimals, no exponent. */
function num(v: number): string {
  const t = v.toFixed(4).replace(/0+$/, "").replace(/\.$/, "");
  return t === "-0" || t === "" ? "0" : t;
}

const xmlAttr = (s: string) =>
  `"${s.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;")}"`;

/**
 * The LightBurn project (`.lbrn2`), laid out as LightBurn 2.2 saves one: a
 * `<VertList>` of `V<x> <y>c0x1c1x1` and a `<PrimList>` of `L<i> <j>`, or
 * `LineClosed` for a closed ring. `<speed>` is mm/**sec** in the file whatever
 * the display unit.
 */
export function strokesToLbrn2(
  viewW: number, viewH: number, strokes: string[][], name = "drawing",
): string {
  const rings = strokes.flat().flatMap((d) => flattenPathD(d, 0.05));
  const shapes = rings.map((r, i) => {
    const verts = r.pts.map(([x, y]) => `V${num(x)} ${num(viewH - y)}c0x1c1x1`).join("");
    const prims = r.closed
      ? "LineClosed"
      : r.pts.slice(1).map((_, k) => `L${k} ${k + 1}`).join("");
    return [
      `    <Shape Type="Path" CutIndex="0" VertID="${i}" PrimID="${i}">`,
      "        <XForm>1 0 0 1 0 0</XForm>",
      `        <VertList>${verts}</VertList>`,
      `        <PrimList>${prims}</PrimList>`,
      "    </Shape>",
    ].join("\n");
  });
  const notes =
    `${name}: ${f(viewW)} x ${f(viewH)} mm, traced by maker-tools. ` +
    "Speed and power are placeholders: set them for your laser and stock before cutting.";
  return (
    '<?xml version="1.0" encoding="UTF-8"?>\n' +
    '<LightBurnProject AppVersion="2.2.01" FormatVersion="1" MaterialHeight="0" ' +
    'MirrorX="False" MirrorY="False">\n' +
    '    <CutSetting type="Cut">\n' +
    '        <index Value="0"/>\n' +
    '        <name Value="Drawing"/>\n' +
    '        <minPower Value="0"/>\n' +
    '        <maxPower Value="20"/>\n' +
    '        <speed Value="10"/>\n' +
    '        <priority Value="0"/>\n' +
    "    </CutSetting>\n" +
    (shapes.length ? shapes.join("\n") + "\n" : "") +
    `    <Notes ShowOnLoad="1" Notes=${xmlAttr(notes)}/>\n` +
    "</LightBurnProject>\n"
  );
}
