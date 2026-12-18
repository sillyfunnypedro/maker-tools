/**
 * @vitest-environment happy-dom
 *
 * The working record: edits follow you, the library does not move on its own.
 */

import { beforeEach, describe, expect, it } from "vitest";
import { MemoryStore } from "./store.js";
import type { DesignRecord, WorkingRecord } from "./store.js";
import { CURRENT } from "./store.js";
import { START, grabWorking, openingState } from "./ui.js";
import { Spine } from "./spine.js";

const fields = `
  <input id="height" value="200" /><input id="width" value="40" />
  <input id="rotation" value="540*h/H" /><input id="offset" value="0" />
  <input id="rows" value="160" /><input id="cols" value="14" />
  <input id="alpha" value="0.55" />`;

beforeEach(() => { document.body.innerHTML = fields; });

describe("what the page is showing", () => {
  it("captures the fields, the spine and the view settings", () => {
    const state = { ...START, spine: Spine.even(200, 5).grow(1, 20) };
    const w = grabWorking(state);
    expect(w.name).toBe(CURRENT);
    expect(w.rotation).toBe("540*h/H");
    expect(w.alpha).toBe("0.55");
    expect(Spine.from(200, w.spine).boundaries())
      .toEqual(state.spine.boundaries());
  });

  it("round-trips through the store, spine widths included", async () => {
    const store = new MemoryStore();
    const state = {
      ...START,
      spine: Spine.even(200, 7).grow(3, 18).setWidth(2, 0.21),
      picked: 4,
    };
    await store.collection<WorkingRecord>("working").save(grabWorking(state));
    const back = await openingState(store);
    expect(back.spine.boundaries()).toEqual(state.spine.boundaries());
    expect(back.spine.width(2)).toBeCloseTo(0.21, 9);
    expect(back.picked).toBe(4);
  });
});

describe("opening", () => {
  it("falls back to the defaults when nothing has been worked on", async () => {
    const back = await openingState(new MemoryStore());
    expect(back.rotation).toBe(START.rotation);
    expect(back.spine.count).toBe(START.spine.count);
  });

  it("uses the stored height when rebuilding the spine", async () => {
    const store = new MemoryStore();
    document.body.innerHTML = fields;
    (document.getElementById("height") as HTMLInputElement).value = "320";
    await store.collection<WorkingRecord>("working")
      .save(grabWorking({ ...START, spine: Spine.even(320, 4) }));
    const back = await openingState(store);
    expect(back.height).toBe("320");
    expect(back.spine.boundaries()[back.spine.count]).toBe(320);
  });

  it("survives a stored record whose picked index is now out of range", async () => {
    const store = new MemoryStore();
    await store.collection<WorkingRecord>("working").save({
      ...grabWorking({ ...START, spine: Spine.even(200, 3) }), picked: 99,
    });
    const back = await openingState(store);
    expect(back.picked).toBeGreaterThanOrEqual(0);
  });
});

describe("the library does not move on its own", () => {
  it("working is its own collection, untouched by saving a design", async () => {
    const store = new MemoryStore();
    await store.collection<WorkingRecord>("working")
      .save(grabWorking({ ...START, spine: Spine.even(200, 6) }));
    await store.collection<DesignRecord>("designs").save({
      name: "mine", saved: 1, height: "200", width: "40", rotation: "0",
      offset: "0", spine: Spine.even(200, 2).toJSON(),
    });
    // Saving a design leaves the working record alone, and vice versa.
    expect((await store.collection("working").list()).length).toBe(1);
    expect((await store.collection("designs").list()).length).toBe(1);
    const w = await store.collection<WorkingRecord>("working").load(CURRENT);
    expect(Spine.from(200, w!.spine).count).toBe(6);
  });

  it("stores exactly one working record, however many edits", async () => {
    const store = new MemoryStore();
    const shelf = store.collection<WorkingRecord>("working");
    for (let i = 1; i <= 5; i++) {
      await shelf.save(grabWorking({ ...START, spine: Spine.even(200, i) }));
    }
    expect((await shelf.list()).length).toBe(1);
    expect(Spine.from(200, (await shelf.load(CURRENT))!.spine).count).toBe(5);
  });
});
