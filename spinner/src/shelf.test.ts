/**
 * @vitest-environment happy-dom
 *
 * The saved-things panel, tested without a browser.
 *
 * ❌ This was being checked by screenshotting headless Chrome, and it could
 * not settle the question: the ribbons shelf rendered and the designs shelf
 * did not, with no console error and correct markup. `--virtual-time-budget`
 * is *virtual* -- IndexedDB work proceeds in real time, so raising it does
 * not buy the page another millisecond of actual scheduling, and a shelf that
 * is merely late looks exactly like a shelf that is broken.
 *
 * A DOM in Node answers it in two milliseconds instead.
 */

import { beforeEach, describe, expect, it } from "vitest";
import { MemoryStore, openStore } from "./store.js";
import type { RibbonRecord, Stored } from "./store.js";
import { wireShelf } from "./ui.js";

const ids = (tag: string) => ({
  name: `${tag}-name`, save: `${tag}-save`, list: `${tag}-list`,
});

function page(tags: string[]): void {
  document.body.innerHTML = tags.map((t) => `
    <section>
      <input id="${t}-name" type="text" />
      <button id="${t}-save" type="button"></button>
      <ul id="${t}-list"></ul>
    </section>`).join("");
}

const rows = (tag: string): string[] =>
  [...document.querySelectorAll(`#${tag}-list li`)].map((li) => li.textContent ?? "");

const row = (name: string): RibbonRecord => ({
  name, saved: Date.now(), height: "200", width: "40", rotation: "540*h/H",
  offset: "0",
});

describe("a shelf panel", () => {
  beforeEach(() => page(["ribbon", "design"]));

  it("says so when there is nothing saved", async () => {
    const store = new MemoryStore();
    await wireShelf<RibbonRecord>(store, "ribbons", ids("ribbon"),
      row, () => undefined, (r) => r.name);
    expect(rows("ribbon")).toEqual(["nothing saved yet"]);
  });

  it("fills in BOTH shelves, which is the bug the pictures could not settle", async () => {
    const store = new MemoryStore();
    await wireShelf<RibbonRecord>(store, "ribbons", ids("ribbon"),
      row, () => undefined, (r) => r.name);
    await wireShelf<RibbonRecord>(store, "designs", ids("design"),
      row, () => undefined, (r) => r.name);
    expect(rows("ribbon")).toEqual(["nothing saved yet"]);
    expect(rows("design")).toEqual(["nothing saved yet"]);
  });

  it("does the same against the real IndexedDB, both shelves", async () => {
    const { IDBFactory } = await import("fake-indexeddb");
    (globalThis as { indexedDB?: IDBFactory }).indexedDB = new IDBFactory();
    const store = await openStore(["ribbons", "designs"]);
    expect(store.kind).toBe("indexeddb");
    await wireShelf<RibbonRecord>(store, "ribbons", ids("ribbon"),
      row, () => undefined, (r) => r.name);
    await wireShelf<RibbonRecord>(store, "designs", ids("design"),
      row, () => undefined, (r) => r.name);
    expect(rows("ribbon")).toEqual(["nothing saved yet"]);
    expect(rows("design")).toEqual(["nothing saved yet"]);
  });

  it("saves what the name box holds, and lists it", async () => {
    const store = new MemoryStore();
    let restored: string | null = null;
    await wireShelf<RibbonRecord>(store, "ribbons", ids("ribbon"),
      row, (r) => { restored = r.name; }, (r) => `${r.name} · ${r.rotation}`);
    (document.getElementById("ribbon-name") as HTMLInputElement).value = " leafy ";
    document.getElementById("ribbon-save")!.dispatchEvent(new Event("click"));
    await new Promise((r) => setTimeout(r, 0));
    expect(rows("ribbon")[0]).toContain("leafy · 540*h/H");
    expect((await store.collection<RibbonRecord>("ribbons").list()).length).toBe(1);

    document.querySelector<HTMLButtonElement>("#ribbon-list .open")!
      .dispatchEvent(new Event("click"));
    expect(restored).toBe("leafy");
  });

  it("will not save an unnamed thing", async () => {
    const store = new MemoryStore();
    await wireShelf<RibbonRecord>(store, "ribbons", ids("ribbon"),
      row, () => undefined, (r) => r.name);
    (document.getElementById("ribbon-name") as HTMLInputElement).value = "   ";
    document.getElementById("ribbon-save")!.dispatchEvent(new Event("click"));
    await new Promise((r) => setTimeout(r, 0));
    expect(rows("ribbon")).toEqual(["nothing saved yet"]);
  });

  it("drops a row when × is clicked", async () => {
    const store = new MemoryStore();
    await store.collection<Stored>("ribbons").save(row("gone"));
    await wireShelf<RibbonRecord>(store, "ribbons", ids("ribbon"),
      row, () => undefined, (r) => r.name);
    expect(rows("ribbon")[0]).toContain("gone");
    document.querySelector<HTMLButtonElement>("#ribbon-list .drop")!
      .dispatchEvent(new Event("click"));
    await new Promise((r) => setTimeout(r, 0));
    expect(rows("ribbon")).toEqual(["nothing saved yet"]);
  });
});
