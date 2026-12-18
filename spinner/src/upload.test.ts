import { describe, expect, it } from "vitest";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { Ribbon } from "./ribbon.js";
import { Spine } from "./spine.js";
import { facetsFor, linkKey } from "./facets.js";
import { allFacets, designFile, FORMAT, VERSION } from "./export.js";
import { asRecord, DesignFileError, parseDesign } from "./upload.js";
import { compile } from "./expr.js";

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

function design(layers = 2) {
  const spine = Spine.even(H, 9);
  const links = new Set<string>();
  for (let layer = 1; layer <= layers; layer++) {
    for (let at = 0; at < spine.count - layer; at++) {
      links.add(linkKey(layer, at));
    }
  }
  const moved = new Map([["1:2:a", { x: 3.5, y: -1.25 }]]);
  const quads = facetsFor(spine, r, links, moved);
  return { spine, links, moved,
           doc: designFile("test spinner", src, spine, r, quads, links,
                           moved) };
}

describe("upload", () => {
  it("reads back what download wrote", () => {
    const { doc } = design();
    const got = parseDesign(JSON.stringify(doc));
    expect(got.name).toBe("test spinner");
    expect(got.ribbon.height).toBe(H);
    expect(got.ribbon.width).toBe(src.width);
    expect(got.ribbon.rotation).toBe(src.rotation);
    expect(got.spine.cuts).toEqual(doc.spine.cuts);
    expect([...got.links].sort()).toEqual([...doc.links].sort());
    expect(got.moved).toEqual(doc.moved);
  });

  it("rebuilds every facet corner for corner from the design half alone", () => {
    // The reason `parseDesign` throws the file's own facets away: they are
    // derived, and keeping both copies is how they come to disagree. That is
    // only safe if this holds, so it is asserted rather than assumed.
    const { doc } = design();
    const got = parseDesign(JSON.stringify(doc));
    const rec = asRecord(got);
    const spine = Spine.from(Number(rec.height), rec.spine);
    const h = Number(rec.height);
    const ribbon = new Ribbon({
      height: h,
      width: compile(rec.width, h).fn,
      rotation: compile(rec.rotation, h).fn,
      offset: compile(rec.offset, h).fn,
    });
    const links = new Set(rec.links as readonly string[]);
    const moved = new Map(Object.entries(rec.moved ?? {}));
    const again = allFacets(spine, ribbon,
                            facetsFor(spine, ribbon, links, moved));
    expect(again).toHaveLength(doc.facets.length);
    for (let i = 0; i < again.length; i++) {
      expect(again[i]!.name).toBe(doc.facets[i]!.name);
      expect(again[i]!.kind).toBe(doc.facets[i]!.kind);
      for (let c = 0; c < 4; c++) {
        for (let k = 0; k < 3; k++) {
          expect(again[i]!.corners[c]![k]!)
            .toBeCloseTo(doc.facets[i]!.corners[c]![k]!, 6);
        }
      }
    }
  });

  it("turns a file into a shelf record, height as text", () => {
    // The ribbon's four fields are the text that was typed, because three of
    // them are expressions; the file narrows only the height to a number.
    const rec = asRecord(parseDesign(JSON.stringify(design().doc)), 1234);
    expect(rec.height).toBe(String(H));
    expect(typeof rec.height).toBe("string");
    expect(rec.saved).toBe(1234);
    expect(rec.name).toBe("test spinner");
  });

  it("refuses a file from a newer version rather than half-reading it", () => {
    const doc = { ...design().doc, version: VERSION + 1 };
    expect(() => parseDesign(JSON.stringify(doc)))
      .toThrow(/newer version/);
  });

  it("says which field is wrong, not just that something is", () => {
    const { doc } = design();
    const cases: [unknown, RegExp][] = [
      ["not json at all", /not JSON/],
      [{ ...doc, format: "something-else" }, /not a boxjoint-spinner file/],
      [{ ...doc, ribbon: { ...doc.ribbon, height: 0 } }, /height is 0/],
      [{ ...doc, ribbon: { ...doc.ribbon, width: 42 } }, /width is missing/],
      [{ ...doc, spine: { cuts: [] } }, /no cuts/],
      [{ ...doc, spine: undefined }, /no spine/],
    ];
    for (const [body, want] of cases) {
      const text = typeof body === "string" ? body : JSON.stringify(body);
      expect(() => parseDesign(text), String(want)).toThrow(want);
      expect(() => parseDesign(text)).toThrow(DesignFileError);
    }
  });

  // The designs live with the cutting side, which is not in this repo: set
  // SPINNER_DESIGNS to a folder of `.spinner.json` files to run this.
  const designs = process.env.SPINNER_DESIGNS ?? "";
  it.skipIf(!designs || !existsSync(designs))("reads every design the owner has actually exported", () => {
    // The oracle test: these are the files that went to the Python side and
    // got cut, including `big-8-540` at 540 degrees over three layers. A
    // parser that only reads what this suite makes up is a parser that has
    // not met a real file.
    const dir = designs;
    const files = readdirSync(dir).filter((f) => f.endsWith(".spinner.json"));
    expect(files.length).toBeGreaterThan(4);
    for (const f of files) {
      const doc = parseDesign(readFileSync(join(dir, f), "utf8"));
      const rec = asRecord(doc);
      expect(Number(rec.height), f).toBeGreaterThan(0);
      expect(rec.spine.cuts.length, f).toBeGreaterThan(0);
      // the name survives, because loading sets the save-back name from it
      expect(rec.name, f).toBeTruthy();
      // and the spine rebuilds, which is what `restore` does first
      expect(Spine.from(Number(rec.height), rec.spine).count, f)
        .toBeGreaterThan(0);
    }
  });

  it("takes a design with nothing dragged and no links", () => {
    // The empty cases are real: a fresh design carries neither, and
    // `moved` and `links` are both absent-meaning-empty on the shelf.
    const { doc } = design(0);
    const got = parseDesign(JSON.stringify({ ...doc, moved: undefined,
                                             links: undefined }));
    expect(got.links).toEqual([]);
    expect(got.moved).toEqual({});
    expect(got.format).toBe(FORMAT);
  });
});
