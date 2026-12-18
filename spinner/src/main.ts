import "./style.css";
import { START, wire } from "./ui.js";
import { Viewer } from "./viewer.js";
import type { Look } from "./viewer.js";
import { SHELVES, openStore } from "./store.js";

const dark = (): boolean => {
  const set = document.documentElement.dataset.theme;
  if (set === "dark") return true;
  if (set === "light") return false;
  return matchMedia("(prefers-color-scheme: dark)").matches;
};

const LOOKS: Record<"light" | "dark", Look> = {
  light: { spine: 0xb07a2e, picked: 0x1f6f3f, mate: 0x2f9f6f, facet: 0x8a6fb0, handle: 0x1a4fbf, held: 0xb03020, face: 0xc9b183, left: 0xb03020, right: 0x1a4fbf, grid: 0xd6cfc0, axis: 0x9a9183, bg: 0xf4f1ea },
  dark: { spine: 0xd49a5c, picked: 0x7fd6a0, mate: 0x4fae80, facet: 0xa98fd0, handle: 0x6f9dff, held: 0xe0674f, face: 0xb89a6a, left: 0xe0674f, right: 0x6f9dff, grid: 0x33312c, axis: 0x5c564c, bg: 0x16150f },
};

const canvas = document.getElementById("scene");
if (!(canvas instanceof HTMLCanvasElement)) throw new Error("no canvas");

const viewer = new Viewer(canvas, LOOKS[dark() ? "dark" : "light"]);

/**
 * Draw now; hydrate when the database answers.
 *
 * The store is handed over as a **promise**, so the fields, the sliders and
 * the 3D view are all up before IndexedDB has been asked anything. Saved
 * designs are not touched here either way -- they move only when a button is
 * pressed.
 */
const rebuild = wire(viewer, { ...START, spine: START.spine },
                     openStore(SHELVES));
rebuild();

addEventListener("resize", () => viewer.resize());
matchMedia("(prefers-color-scheme: dark)").addEventListener("change", () => {
  viewer.setLook(LOOKS[dark() ? "dark" : "light"]);
});
