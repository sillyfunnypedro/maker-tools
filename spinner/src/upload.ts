/**
 * Read a `.spinner.json` back in.
 *
 * 👤 *"i need to be able to upload a saved spinner."* `download` has been
 * one-way since it was written: a design leaves as a file and the only way
 * back was to still have it on the shelf in this browser. That is one
 * cleared cache, or one other machine, away from gone.
 *
 * ## The facets are thrown away
 *
 * A `DesignFile` carries `facets` -- every corner in millimetres -- and this
 * **ignores them**. They are derived: the spine, the links and the moved
 * vertices are the design, and the facets are what `allFacets` works out
 * from them for the Python side to cut. Reading them back would be keeping
 * the same thing twice and letting the copies disagree, which is the failure
 * `DesignRecord`'s own comment is about and the one this log keeps recording.
 *
 * So a round trip is only sound if the app rebuilds identical facets from the
 * design half alone -- `upload.test.ts` asserts exactly that, corner for
 * corner, rather than trusting it.
 *
 * ## It is a parser, so it does not trust anything
 *
 * Every field is checked and the error says which one. A file that is nearly
 * right -- a design from a later version, a hand-edited expression, a spine
 * with no cuts -- is the case worth a message, because the alternative is an
 * app that comes up empty with nothing in the console.
 */

import { FORMAT, VERSION, type DesignFile } from "./export.js";
import type { DesignRecord } from "./store.js";

/** Why a file could not be read, in words for the page. */
export class DesignFileError extends Error {}

const str = (v: unknown): v is string => typeof v === "string";

function field(o: Record<string, unknown>, k: string, what: string): string {
  const v = o[k];
  if (!str(v)) {
    throw new DesignFileError(`${what} is missing or not text`);
  }
  return v;
}

/**
 * A `DesignFile` from the text of one, or a `DesignFileError` saying why not.
 *
 * `version` is compared with `<=`, not `===`: this version can read what it
 * wrote, and refusing a *newer* file is honest where silently half-reading it
 * is not. An older one is the case `readLinks` and `Spine.from` already
 * handle, and they handle it for the shelf too.
 */
export function parseDesign(text: string): DesignFile {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch (e) {
    throw new DesignFileError(
      `that is not JSON (${(e as Error).message})`);
  }
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    throw new DesignFileError("that file is not a design");
  }
  const o = raw as Record<string, unknown>;
  if (o.format !== FORMAT) {
    throw new DesignFileError(
      `not a ${FORMAT} file (found ${JSON.stringify(o.format ?? null)})`);
  }
  const v = o.version;
  if (typeof v !== "number" || !Number.isFinite(v)) {
    throw new DesignFileError("the file carries no version");
  }
  if (v > VERSION) {
    throw new DesignFileError(
      `that design was saved by a newer version (${v}; this reads ${VERSION})`);
  }
  const ribbon = o.ribbon;
  if (!ribbon || typeof ribbon !== "object") {
    throw new DesignFileError("the file carries no ribbon");
  }
  const rb = ribbon as Record<string, unknown>;
  const height = Number(rb.height);
  if (!Number.isFinite(height) || height <= 0) {
    throw new DesignFileError(
      `the ribbon's height is ${JSON.stringify(rb.height ?? null)}`);
  }
  const spine = o.spine;
  if (!spine || typeof spine !== "object") {
    throw new DesignFileError("the file carries no spine");
  }
  const cuts = (spine as Record<string, unknown>).cuts;
  if (!Array.isArray(cuts) || !cuts.length) {
    throw new DesignFileError("the spine has no cuts in it");
  }
  return {
    format: FORMAT,
    version: VERSION,
    name: str(o.name) && o.name ? o.name : "spinner",
    ribbon: {
      height,
      width: field(rb, "width", "the ribbon's width"),
      rotation: field(rb, "rotation", "the ribbon's rotation"),
      offset: str(rb.offset) ? rb.offset : "0",
    },
    spine: spine as DesignFile["spine"],
    links: Array.isArray(o.links) ? o.links.filter(str) : [],
    moved: (o.moved && typeof o.moved === "object"
      ? o.moved : {}) as DesignFile["moved"],
    facets: [],
  };
}

/**
 * The shelf record a design file becomes.
 *
 * The one conversion that matters is `height`: the file holds it as a
 * **number** -- it is a length, and the Python side reads it as one -- while
 * every record on the shelf holds the ribbon's four fields as the **text that
 * was typed**, because `width`, `rotation` and `offset` are expressions and
 * only one of the four could be narrowed. Keeping them all as text is what
 * makes a loaded design editable rather than merely viewable.
 */
export function asRecord(doc: DesignFile, saved = Date.now()): DesignRecord {
  return {
    name: doc.name,
    saved,
    height: String(doc.ribbon.height),
    width: doc.ribbon.width,
    rotation: doc.ribbon.rotation,
    offset: doc.ribbon.offset,
    spine: doc.spine,
    links: [...doc.links],
    moved: doc.moved,
  };
}
