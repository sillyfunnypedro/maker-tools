import { describe, expect, it } from "vitest";
import { MemoryStore, openStore } from "./store.js";
import type { DesignRecord, RibbonRecord, Store, Stored } from "./store.js";
import { Spine } from "./spine.js";

const ribbon = (name: string, saved: number): RibbonRecord => ({
  name, saved,
  height: "200", width: "40*sin(pi*h/H)**0.6", rotation: "540*h/H",
  offset: "0",
});

const design = (name: string, saved: number): DesignRecord => ({
  ...ribbon(name, saved),
  spine: Spine.even(200, 6).grow(2, 14).setWidth(1, 0.2).toJSON(),
});

/**
 * The contract, run against every implementation. Written once so a server
 * store, when there is one, is held to the same four promises -- and run on
 * two different collections, because the point of the generic store is that
 * a collection knows nothing about what is in it.
 */
function contract(label: string, make: () => Promise<Store>): void {
  describe(label, () => {
    it("saves and loads a record whole", async () => {
      const c = (await make()).collection<DesignRecord>("designs");
      const d = design("leafy", 1000);
      await c.save(d);
      expect(await c.load("leafy")).toEqual(d);
    });

    it("returns null for a name it has not got", async () => {
      expect(await (await make()).collection("designs").load("nope")).toBeNull();
    });

    it("lists newest first", async () => {
      const c = (await make()).collection<DesignRecord>("designs");
      await c.save(design("old", 100));
      await c.save(design("new", 900));
      await c.save(design("mid", 500));
      expect((await c.list()).map((d) => d.name)).toEqual(["new", "mid", "old"]);
    });

    it("overwrites by name, because the name is the key", async () => {
      const c = (await make()).collection<DesignRecord>("designs");
      await c.save(design("one", 100));
      await c.save({ ...design("one", 200), rotation: "90*h/H" });
      expect((await c.list()).length).toBe(1);
      expect((await c.load("one"))!.rotation).toBe("90*h/H");
    });

    it("removes, and removing what is not there is not an error", async () => {
      const c = (await make()).collection<DesignRecord>("designs");
      await c.save(design("x", 1));
      await c.remove("x");
      await c.remove("x");
      expect(await c.list()).toEqual([]);
    });

    it("keeps a spine's boundaries and widths exactly", async () => {
      const c = (await make()).collection<DesignRecord>("designs");
      const d = design("spiny", 1);
      await c.save(d);
      const back = Spine.from(200, (await c.load("spiny"))!.spine);
      const want = Spine.from(200, d.spine);
      expect(back.boundaries()).toEqual(want.boundaries());
      expect(back.width(1)).toBeCloseTo(want.width(1), 9);
    });

    it("keeps collections apart", async () => {
      const s = await make();
      await s.collection<RibbonRecord>("ribbons").save(ribbon("shared", 1));
      await s.collection<DesignRecord>("designs").save(design("shared", 1));
      expect((await s.collection("ribbons").list()).length).toBe(1);
      expect((await s.collection("designs").list()).length).toBe(1);
      // Same key, two collections, two different shapes.
      const r = await s.collection<RibbonRecord>("ribbons").load("shared");
      const d = await s.collection<DesignRecord>("designs").load("shared");
      expect("spine" in (r as object)).toBe(false);
      expect("spine" in (d as object)).toBe(true);
    });

    it("makes a collection nobody has heard of yet", async () => {
      // The whole reason the store is generic: facets come next and this
      // file must not have to change for them.
      interface FacetRecord extends Stored { readonly corners: number[][] }
      const f = (await make()).collection<FacetRecord>("facets");
      await f.save({ name: "d01", saved: 1, corners: [[0, 0, 0], [1, 2, 3]] });
      expect((await f.load("d01"))!.corners[1]).toEqual([1, 2, 3]);
    });

    it("can open several new collections in one tick without racing", async () => {
      // Each new collection means a version upgrade; two at once used to be
      // the way that breaks.
      const s = await make();
      await Promise.all(["a", "b", "c"].map((n, i) =>
        s.collection<Stored>(n).save({ name: "x", saved: i })));
      for (const n of ["a", "b", "c"]) {
        expect((await s.collection(n).load("x"))!.name).toBe("x");
      }
    });
  });
}

contract("MemoryStore", async () => new MemoryStore());

/**
 * ❌ This path was going to be checked by screenshotting a probe page in
 * headless Chrome, and it cannot be: `--virtual-time-budget` fast-forwards
 * timers, and an IndexedDB transaction does not complete on a timer, so the
 * page sat for ever at its first `await`. A check that cannot run is not a
 * check. `fake-indexeddb` is a spec-compliant IndexedDB for Node, so the
 * branch the browser takes runs here every time.
 */
contract("IndexedDBStore (via fake-indexeddb)", async () => {
  const { IDBFactory } = await import("fake-indexeddb");
  (globalThis as { indexedDB?: IDBFactory }).indexedDB = new IDBFactory();
  const s = await openStore();
  if (s.kind !== "indexeddb") throw new Error(`got ${s.kind}, not indexeddb`);
  return s;
});

describe("a fresh database", () => {
  const fresh = async () => {
    const { IDBFactory } = await import("fake-indexeddb");
    (globalThis as { indexedDB?: IDBFactory }).indexedDB = new IDBFactory();
  };

  it("builds every named collection in ONE upgrade", async () => {
    // ❌ Lazily creating each collection meant an upgrade apiece on a fresh
    // database -- v1 empty, v2 for ribbons, v3 for designs -- and the second
    // shelf never filled in. Naming them up front is one upgrade, so the
    // version lands at 2 and not at 3.
    await fresh();
    const s = await openStore(["ribbons", "designs"]);
    for (const n of ["ribbons", "designs"]) {
      await s.collection<Stored>(n).save({ name: "x", saved: 1 });
      expect((await s.collection(n).load("x"))!.name).toBe("x");
    }
    const db = await new Promise<IDBDatabase>((res) => {
      const r = indexedDB.open("spinner");
      r.onsuccess = () => res(r.result);
    });
    expect(db.version).toBe(2);
    expect([...db.objectStoreNames].sort()).toEqual(["designs", "ribbons"]);
  });

  it("still makes an unnamed collection later, for facets", async () => {
    await fresh();
    const s = await openStore(["ribbons", "designs"]);
    await s.collection<Stored>("facets").save({ name: "d01", saved: 1 });
    expect((await s.collection("facets").load("d01"))!.name).toBe("d01");
  });

  it("asks for no upgrade at all when everything is already there", async () => {
    await fresh();
    await openStore(["ribbons", "designs"]);
    const again = await openStore(["ribbons", "designs"]);
    await again.collection<Stored>("ribbons").save({ name: "y", saved: 2 });
    const db = await new Promise<IDBDatabase>((res) => {
      const r = indexedDB.open("spinner");
      r.onsuccess = () => res(r.result);
    });
    expect(db.version).toBe(2);
  });
});

describe("openStore", () => {
  it("falls back to memory where there is no IndexedDB", async () => {
    const had = (globalThis as { indexedDB?: unknown }).indexedDB;
    delete (globalThis as { indexedDB?: unknown }).indexedDB;
    try {
      expect((await openStore()).kind).toBe("memory");
    } finally {
      if (had) (globalThis as { indexedDB?: unknown }).indexedDB = had;
    }
  });

  it("falls back to memory rather than throwing when opening fails", async () => {
    const had = (globalThis as { indexedDB?: unknown }).indexedDB;
    (globalThis as { indexedDB?: unknown }).indexedDB = {
      open() { throw new Error("blocked"); },
    };
    try {
      expect((await openStore()).kind).toBe("memory");
    } finally {
      (globalThis as { indexedDB?: unknown }).indexedDB = had;
    }
  });
});
