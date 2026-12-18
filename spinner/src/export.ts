/**
 * Getting a design out of the browser and into the cutting tools.
 *
 * 👤 *"so i can download a spinner with more facets for our next test."*
 *
 * The app is where a spinner is designed -- the spine dragged about, quads
 * added layer by layer, vertices moved -- and `boxjoint` is where it is cut.
 * This is the one file that crosses between them.
 *
 * ## It exports the facets, not the recipe
 *
 * The obvious thing is to write out the spine and the links and let Python
 * rebuild the quads. That would be a **second implementation** of the
 * layering in `facets.ts`, and the two would drift: the repo already keeps
 * `ribbon.ts` honest against `boxjoint.surface` with an oracle test, and
 * that is worth doing once, not twice.
 *
 * So the file carries the corners of every facet, already computed, in
 * millimetres. Python needs no geometry at all to read it -- a facet is four
 * points and a name -- and the two sides cannot disagree about a shape
 * because only one of them ever works it out.
 *
 * The recipe goes in as well (`spine`, `links`, `moved`), but as the record
 * of how the shape was arrived at, so a design can be loaded back into the
 * app. Nothing downstream reads it.
 */

import type { Ribbon, Vec3 } from "./ribbon.js";
import type { Spine, SpineJSON } from "./spine.js";
import { facetName, type Facet, type Vertex } from "./facets.js";

export const FORMAT = "boxjoint-spinner";
export const VERSION = 1;

export interface FacetOut {
  readonly name: string;
  /** `diamond` for a spine rhomboid, `quad` for a derived one. */
  readonly kind: string;
  /** Which ring out from the spine it sits on; 0 is the spine itself. */
  readonly layer: number;
  readonly corners: readonly (readonly [number, number, number])[];
}

export interface DesignFile {
  readonly format: typeof FORMAT;
  readonly version: typeof VERSION;
  readonly name: string;
  readonly ribbon: {
    readonly height: number;
    readonly width: string;
    readonly rotation: string;
    readonly offset: string;
  };
  readonly spine: SpineJSON;
  readonly links: readonly string[];
  readonly moved: Readonly<Record<string, Vertex>>;
  readonly facets: readonly FacetOut[];
}

const trio = (p: Vec3): [number, number, number] =>
  [round(p[0]), round(p[1]), round(p[2])];

/** Six decimals is a nanometre; past that it is float noise in a text file. */
const round = (x: number): number => Math.round(x * 1e6) / 1e6;

/**
 * Every facet in the design: the spine's rhomboids first, then each layer.
 *
 * The spine is layer 0 and its pieces are genuine rhomboids -- equal sides,
 * because the waist is at the midpoint height -- so they keep the name
 * `diamond` that `boxjoint.facets` already uses for them. Everything built
 * outward is a general quadrilateral and says so.
 */
export function allFacets(spine: Spine, r: Ribbon,
                          quads: readonly Facet[]): FacetOut[] {
  const out: FacetOut[] = [];
  for (let i = 0; i < spine.count; i++) {
    out.push({
      name: `d${String(i + 1).padStart(2, "0")}`,
      kind: "diamond",
      layer: 0,
      corners: spine.corners(r, i).map(trio),
    });
  }
  for (const f of quads) {
    out.push({
      name: facetName(f),
      kind: "quad",
      layer: f.layer,
      corners: f.corners.map(trio),
    });
  }
  return out;
}

export function designFile(name: string, src: {
  height: string; width: string; rotation: string; offset: string;
}, spine: Spine, r: Ribbon, quads: readonly Facet[],
  links: Iterable<string>, moved: ReadonlyMap<string, Vertex>): DesignFile {
  const m: Record<string, Vertex> = {};
  for (const [k, v] of moved) m[k] = v;
  return {
    format: FORMAT,
    version: VERSION,
    name: name || "spinner",
    ribbon: {
      height: Number(src.height) || r.height,
      width: src.width,
      rotation: src.rotation,
      offset: src.offset,
    },
    spine: spine.toJSON(),
    links: [...links].sort(),
    moved: m,
    facets: allFacets(spine, r, quads),
  };
}

/** A filename that sorts and does not need quoting. */
export function fileName(name: string): string {
  const slug = (name || "spinner").toLowerCase()
    .replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "") || "spinner";
  return `${slug}.spinner.json`;
}

/**
 * Hand the file to the browser.
 *
 * Kept apart from `designFile` so the shape of the file can be tested
 * without a DOM, which is the same split every other module here has.
 */
export function download(doc: DesignFile): void {
  const blob = new Blob([JSON.stringify(doc, null, 2)],
                        { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = fileName(doc.name);
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
