/**
 * Copy a stored working record into the live state and the page's fields.
 *
 * Separate from reading it so the two can be tested apart, and so the read
 * can happen *after* the page is already drawn -- see `wire`.
 */
export function applyWorking(state: State, row: WorkingRecord): void {
  const height = Number(row.height) || 200;
  state.height = row.height;
  state.width = row.width;
  state.rotation = row.rotation;
  state.offset = row.offset;
  state.alpha = row.alpha;
  state.spine = Spine.from(height, row.spine);
  state.picked = Math.max(0, Math.min(state.spine.count - 1, row.picked | 0));
  state.mark = state.mate = null;
  state.quad = state.quadMate = null;
  state.links = readLinks(row.links);
  state.moved = new Map(Object.entries(row.moved ?? {}));
  state.held = null;
  state.editing = row.editing ?? false;
  state.symmetric = row.symmetric ?? true;
  putFields(row);
  setField("alpha", state.alpha);
}

/** What was being worked on, as a whole State. Used by the tests. */
export async function openingState(store: Store): Promise<State> {
  const row = await store.collection<WorkingRecord>("working").load(CURRENT);
  const state: State = { ...START, spine: START.spine };
  if (row) applyWorking(state, row);
  return state;
}

/**
 * The controller: read the fields, build a {@link Ribbon}, hand it to the view.
 *
 * **One way, every time.** There is no binding and no observer: a change to
 * any field runs the same `rebuild()`, which compiles the expressions, makes
 * a new Ribbon, draws it and writes the readout. The whole state is five
 * expressions and three numbers, and a function from that to the screen is
 * easier to be sure of than a model the view can write back into.
 */

import { PROFILES, Ribbon, TWISTS } from "./ribbon.js";
import { FULL_WIDTH, MIN_SPAN, Spine } from "./spine.js";
import { designFile, download, fileName } from "./export.js";
import { asRecord, parseDesign } from "./upload.js";
import {
  adjacent, facetsFor, foldsIn, layerSize, linkKey, maxLayers, parseLink,
  partner, vertexKey,
} from "./facets.js";
import type { Vertex } from "./facets.js";
import { CURRENT } from "./store.js";
import type {
  Collection, DesignRecord, RibbonRecord, Store, Stored, WorkingRecord,
} from "./store.js";
import { tryCompile } from "./expr.js";
import type { Viewer } from "./viewer.js";

export interface State {
  height: string;
  width: string;
  rotation: string;
  offset: string;
  spin: boolean;
  alpha: string;
  /** The spine is a model object, not a string: it is the one piece of state
   *  that is not something typed into a box. */
  spine: Spine;
  picked: number;
  /** The selected quad, and its neighbour when a pair is picked.
   *
   * 👤 *"ok so how do i connect two derived quads?"* -- you could not. The
   * quads were drawn and nothing could select one, so the only way to a
   * second layer was the bulk "add a layer", which is not what was asked for.
   * A quad is identified by its `layer:index` key, the same key its moved
   * vertex is stored under. */
  quad: string | null;
  quadMate: string | null;
  /** The rhomboid deliberately clicked first, as the start of a pair.
   *
   * 🔁 👤 *"you did not beck fill that to the spine rhomboids."* The quads had
   * an unselected state and the rhomboids did not: `picked` starts at 0 and
   * doubles as the *editing* selection, so clicking a rhomboid that happened
   * to neighbour whatever the panel was editing paired it at once -- against
   * a first pick nobody had made. `mark` is the deliberate one, null until
   * something is clicked, which is exactly how a quad behaves. */
  mark: number | null;
  /** The second rhomboid of a selected pair, when there is one.
   *
   * Two selections rather than a modifier key, because the owner works on an
   * iPad and there is no shift there: clicking a **neighbour** of what is
   * already selected makes a pair, and clicking anything else starts over. */
  mate: number | null;
  /** Which pairs have connecting quads, by the lower rhomboid's index. */
  links: Set<string>;
  /** Vertices that have been moved, by `vertexKey`. Absent means at home. */
  moved: Map<string, Vertex>;
  /** Which vertex handle is selected, if any. */
  held: string | null;
  /** Whether the vertex squares are shown and draggable.
   *
   * 👤 *"lets have a edit vertices on off button."* Off by default: the
   * handles are the only thing on screen that is not part of the object, and
   * a spinner you are judging the shape of does not want a dozen blue squares
   * on it. */
  editing: boolean;
  /** Whether moving a vertex moves its mirror with it.
   *
   * 👤 *"what about the vertex editing symetric button so the opposite vertex
   * moves synchorisly."* On by default: links already build both sides
   * together, and a spinner that is not symmetric about its axis is a
   * different object -- one you would have to mean. */
  symmetric: boolean;
}


/** How finely the surface itself is drawn.
 *
 * 🔁 These were two text boxes, and the owner had them removed along with the
 * measurements panel. They were a rendering setting wearing a design
 * control's clothes: nothing about the spinner changes when you alter them,
 * only how smooth the translucent surface looks behind the facets. Fixed at
 * what the boxes defaulted to. */
export const MESH_ROWS = 160;
export const MESH_COLS = 14;

export const START: State = {
  height: "200",
  width: "40*sin(pi*h/H)**0.6",
  rotation: "540*h/H",
  offset: "0",
  spin: false,
  alpha: "0.55",
  spine: Spine.even(200, 9),
  picked: 0,
  mark: null,
  mate: null,
  quad: null,
  quadMate: null,
  links: new Set<string>(),
  moved: new Map<string, Vertex>(),
  held: null,
  editing: false,
  symmetric: true,
};

const num = (s: string, fallback: number): number => {
  const v = Number(s);
  return Number.isFinite(v) ? v : fallback;
};

/** Any input, text or range -- both carry `.value` and fire `input`. */
function field(id: string): HTMLInputElement {
  const el = document.getElementById(id);
  if (!(el instanceof HTMLInputElement)) throw new Error(`no field ${id}`);
  return el;
}

function note(id: string, message: string | null): void {
  const el = document.getElementById(`${id}-note`);
  if (!el) return;
  el.textContent = message ?? "";
  el.hidden = !message;
}

function row(label: string, value: string, warn = false): string {
  return `<div class="row${warn ? " warn" : ""}"><dt>${label}</dt>` +
    `<dd>${value}</dd></div>`;
}


/** Build the ribbon from the fields.
 *
 * 🔁 This used to return a count of unreadable fields for a summary badge in
 * the measurements header. Both are gone: `note()` already puts the reason
 * under the field that caused it, which is nearer the problem than a tally
 * at the far end of the panel.
 */
export function build(state: State): { ribbon: Ribbon } {
  const H = num(state.height, 200);
  const w = tryCompile(state.width, H, 0);
  const t = tryCompile(state.rotation, H, 0);
  const o = tryCompile(state.offset, H, 0);
  note("width", w.error);
  note("rotation", t.error);
  note("offset", o.error);
  return {
    ribbon: new Ribbon({ height: H, width: w.fn, rotation: t.fn, offset: o.fn }),
  };
}



export function spineReport(s: Spine, picked: number, r: Ribbon): string {
  const i = Math.min(picked, s.count - 1);
  const [a, b] = s.span(i);
  const sizes = Array.from({ length: s.count }, (_, k) => s.size(k));
  return [
    row("editing", `<b>#${i + 1}</b> of ${s.count} ` +
      `<span class="dim">${a.toFixed(1)} → ${b.toFixed(1)} mm up</span>`),
    row("its height", `${s.size(i).toFixed(1)} mm` +
      (s.size(i) <= MIN_SPAN + 1e-6
        ? ` <span class="dim">at the ${MIN_SPAN} mm floor</span>` : "")),
    row("its width", `${s.widthMM(r, i).toFixed(1)} mm across ` +
      `<span class="dim">${(s.width(i) / FULL_WIDTH * 100).toFixed(0)}% of ` +
      `the ribbon here${s.width(i) < FULL_WIDTH - 1e-9
        ? ", so there is room for facets" : ", edge to edge"}</span>`),
    row("the rest", `${Math.min(...sizes).toFixed(1)} – ` +
      `${Math.max(...sizes).toFixed(1)} mm ` +
      `<span class="dim">smallest to largest</span>`),
    row("flat", s.outOfPlane(r, i) < 1e-9
      ? "<b>yes</b> <span class=\"dim\">on the axis, so exactly</span>"
      : `${s.outOfPlane(r, i).toFixed(4)} mm`),
  ].join("");
}

function when(ms: number): string {
  const mins = Math.round((Date.now() - ms) / 60000);
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.round(mins / 60);
  return hrs < 24 ? `${hrs}h ago` : `${Math.round(hrs / 24)}d ago`;
}

export function wire(viewer: Viewer, state: State,
                     opening: Promise<Store>): () => void {
  const ids = ["height", "width", "rotation", "offset", "alpha"] as const;


  const sout = document.getElementById("spine-report");

  const drawSpine = (r: Ribbon): void => {
    if (state.spine.height !== r.height) {
      state.spine = Spine.from(r.height, state.spine.toJSON());
    }
    state.picked = Math.min(state.picked, state.spine.count - 1);
    state.links = new Set([...state.links].filter((k) => {
      const p = parseLink(k);
      return p !== null && p.layer <= maxLayers(state.spine)
        && p.at < layerSize(state.spine, p.layer);
    }));
    if (state.mark !== null && state.mark >= state.spine.count) {
      state.mark = state.mate = null;
    }
    if (state.mate !== null && state.mark !== null
        && (state.mate >= state.spine.count
            || !adjacent(state.mark, state.mate))) {
      state.mate = null;
    }
    viewer.showSpine(
      Array.from({ length: state.spine.count },
        (_, i) => state.spine.corners(r, i)), state.picked,
      [state.mark, state.mate].filter((x): x is number => x !== null));
    const fs = facetsFor(state.spine, r, state.links, state.moved);
    const live = new Set(fs.map((f) => f.key));
    if (state.quad && !live.has(state.quad)) state.quad = null;
    if (state.quadMate && !live.has(state.quadMate)) state.quadMate = null;
    viewer.showFacets(fs.map((f) => ({
      key: f.key, corners: f.corners,
      lit: f.key === state.quad || f.key === state.quadMate,
    })));
    // Only the quads' fourth vertex is derived; everything else comes
    // straight off the spine's own numbers and is edited there.
    const hs = fs.map((f) => ({
      key: f.key,
      at: f.corners[3]!,
      origin: f.plane.origin,
      ex: f.plane.ex, ey: f.plane.ey, normal: f.plane.normal,
    }));
    if (state.held && !hs.some((h) => h.key === state.held)) state.held = null;
    // Handing the viewer an empty list is what turns dragging off as well as
    // drawing: there is nothing for a raycast to find, so no second code path
    // and nothing that can disagree about whether editing is on.
    viewer.rememberHandles(state.editing ? hs : []);
    viewer.showHandles(state.editing ? hs : [], state.held);
    if (sout) sout.innerHTML = spineReport(state.spine, state.picked, r);
    // The sliders follow the model, not the other way round: the spine
    // clamps what it is asked for, so a slider left showing the request
    // instead of the result would fight the next drag.
    const c = document.getElementById("count");
    if (c instanceof HTMLInputElement) {
      c.max = String(Spine.maxCount(r.height));
      c.value = String(state.spine.count);
    }
    const cn = document.getElementById("count-n");
    if (cn instanceof HTMLInputElement && cn !== document.activeElement) {
      cn.value = String(state.spine.count);
    }
    const g = document.getElementById("grow");
    if (g instanceof HTMLInputElement) {
      g.value = String(state.spine.size(state.picked));
    }
    const w = document.getElementById("pwidth");
    if (w instanceof HTMLInputElement) {
      w.value = String(state.spine.width(state.picked));
    }
    const all = document.getElementById("allwidth");
    if (all instanceof HTMLInputElement) {
      all.value = String(state.spine.maxWidth());
    }
    const mixed = document.getElementById("mixed");
    if (mixed) mixed.hidden = state.spine.evenWidths();
    const go = document.getElementById("connect");
    if (go instanceof HTMLButtonElement) {
      const pair = selectedPair(state);
      go.disabled = pair === null;
      go.textContent = pair === null
        ? "pick a neighbour to connect"
        : pair.layer === 0
        ? `connect rhomboids #${pair.at + 1} and #${pair.at + 2}`
        : `connect quads ${pair.at + 1} and ${pair.at + 2} ` +
          `of layer ${pair.layer}`;
    }
    const reset = document.getElementById("vertex-home");
    if (reset instanceof HTMLButtonElement) {
      reset.disabled = !state.editing || state.held === null
        || !state.moved.has(state.held);
    }
    const edit = document.getElementById("edit-vertices");
    if (edit instanceof HTMLInputElement) edit.checked = state.editing;
    const sym = document.getElementById("symmetric");
    if (sym instanceof HTMLInputElement) sym.checked = state.symmetric;
    const fout = document.getElementById("facet-report");
    if (fout) {
      fout.innerHTML = fs.length === 0
        ? row("quads", "<span class=\"dim\">none yet — select a rhomboid, " +
            "then its neighbour</span>")
        : [row("quads", `${fs.length} on ${state.links.size} of ` +
            `${Math.max(0, state.spine.count - 1)} joins`),
           row("reach", `${Math.min(...fs.map((f) => f.reach)).toFixed(1)} – ` +
             `${Math.max(...fs.map((f) => f.reach)).toFixed(1)} mm ` +
             `<span class="dim">out from the axis; the ribbon stops here</span>`),
           row("flat", `<b>yes</b> <span class="dim">` +
             `${Math.max(...fs.map((f) => f.outOfPlane)).toExponential(0)} mm` +
             `, and no vertex can change that</span>`),
           ...(foldsIn(fs).length
             ? [row("folding in", `layer${foldsIn(fs).length > 1 ? "s" : ""} ` +
                 `${foldsIn(fs).join(", ")} reach <b>less</b> far than the one ` +
                 `inside — the planes have turned until "out" is no longer ` +
                 `radial, so these fold back toward the axis`, true)]
             : []),
           !state.editing
             ? row("vertex", `<span class="dim">${state.moved.size} moved — ` +
                 `turn on <b>edit vertices</b> to change them</span>`)
             : state.held === null
             ? row("vertex", "<span class=\"dim\">drag a blue square to " +
                 "move a vertex in its own plane</span>")
             : (() => {
                 const f = fs.find((g) => g.key === state.held)!;
                 return row("vertex", `<b>${state.held}</b> ` +
                   `<span class="dim">x ${f.vertex.x.toFixed(1)}, ` +
                   `y ${f.vertex.y.toFixed(1)} — out and up its plane` +
                   `${Math.abs(f.vertex.y) < 1e-9 ? ", level" : ""}</span>`);
               })(),
          ].join("");
    }
  };


  // 👤 "edits in browser should be saved to current working design." The
  // library moves only when a button is pressed; this follows every edit.
  //
  // ❌ The store was awaited *before* anything was drawn, so for a moment --
  // and for ever, if storage is slow or blocked -- the whole interface was
  // empty fields and a bare grid. The 3D view must not wait on a database.
  // The page draws from `START` at once and the stored record is applied when
  // it arrives, which it does in a millisecond or two locally.
  let working: Collection<WorkingRecord> | null = null;
  let touched = false;
  const keep = debounce(400, () => {
    if (working) void working.save(grabWorking(state));
  });

  const rebuild = (): void => {
    for (const id of ids) state[id] = field(id).value;
    const { ribbon } = build(state);
    viewer.setAlpha(num(state.alpha, 1), ribbon, MESH_ROWS, MESH_COLS);
    drawSpine(ribbon);
    keep();
  };

  for (const id of ids) {
    const el = field(id);
    el.value = state[id];
    el.addEventListener("input", () => { touched = true; rebuild(); });
  }

  // The slider and the box are two views of one number, and the model is the
  // authority: `setCount` clamps to what the height will take, so both are
  // written back from the spine afterwards rather than from the input that
  // was touched. Otherwise typing 500 leaves the box reading 500 next to a
  // spine of 50.
  const countEl = document.getElementById("count");
  const countNum = document.getElementById("count-n");
  const setCount = (n: number): void => {
    const was = state.spine.count;
    state.spine = state.spine.setCount(n);
    // A moved vertex is stored by layer and index, and a new count renumbers
    // the rhomboids under it -- so an edit made on one quad landed on
    // whichever quad now has its number. 👤: *"another example is when i
    // change the number of divisions."* Every edit goes; the layers stay,
    // at their default shape.
    if (state.spine.count !== was) {
      state.moved.clear();
      state.held = null;
    }
    drawSpine(build(state).ribbon);
  };
  if (countEl instanceof HTMLInputElement) {
    countEl.max = String(Spine.maxCount(num(state.height, 200)));
    countEl.addEventListener("input", () => {
      touched = true;
      setCount(Number(countEl.value));
    });
  }
  if (countNum instanceof HTMLInputElement) {
    countNum.addEventListener("input", () => {
      const n = Number(countNum.value);
      if (Number.isFinite(n) && n >= 1) setCount(n);
    });
    // Typing is forgiving while you type and strict when you leave: an empty
    // box or "1e9" is a half-finished thought, not a spine of one.
    countNum.addEventListener("blur", () => {
      countNum.value = String(state.spine.count);
    });
  }

  const growEl = document.getElementById("grow");
  if (growEl instanceof HTMLInputElement) {
    growEl.addEventListener("input", () => {
      touched = true;
      // `resize`, not `grow`: the slider says what height this rhomboid
      // should be, and the spine works out what the neighbours give up. A
      // grow-by-delta slider would fight itself, since the value it shows is
      // clamped by the cascade and the next drag would start from the clamp.
      state.spine = state.spine.resize(state.picked, Number(growEl.value));
      drawSpine(build(state).ribbon);
    });
  }

  const widthEl = document.getElementById("pwidth");
  if (widthEl instanceof HTMLInputElement) {
    widthEl.addEventListener("input", () => {
      state.spine = state.spine.setWidth(state.picked, Number(widthEl.value));
      touched = true;
      drawSpine(build(state).ribbon);
    });
  }

  const allEl = document.getElementById("allwidth");
  if (allEl instanceof HTMLInputElement) {
    allEl.addEventListener("input", () => {
      // Scale to put the widest rhomboid at the asked-for width; everything
      // else follows in proportion. Dragging this never undoes a width set by
      // hand, and it is in step with the spine because `drawSpine` writes it
      // back from the model.
      const target = Number(allEl.value);
      const now = state.spine.maxWidth();
      state.spine = state.spine.scaleWidths(target / (now || FULL_WIDTH));
      touched = true;
      drawSpine(build(state).ribbon);
    });
  }

  /**
   * One click, two kinds of thing.
   *
   * Clicking a rhomboid pairs with the rhomboid next to it; clicking a quad
   * pairs with the quad next to it **in the same layer and on the same
   * side**, which is the only pairing that carries another quad. Picking one
   * kind clears the other, because a rhomboid and a quad are never a pair.
   */
  viewer.onPickRhomboid((hit) => {
    touched = true;
    if (hit.kind === "rhomboid") {
      state.quad = state.quadMate = null;
      const i = hit.index;
      state.picked = i;                 // always edits what you clicked
      if (state.mark === null || i === state.mark || state.mate !== null
          || !adjacent(state.mark, i)) {
        state.mark = i;
        state.mate = null;
      } else {
        state.mate = i;
      }
    } else {
      state.mark = state.mate = null;
      const a = parseVertexKey(state.quad);
      const b = parseVertexKey(hit.key);
      if (state.quad === hit.key || state.quadMate !== null || !a || !b
          || a.side !== b.side || a.layer !== b.layer
          || !adjacent(a.at, b.at)) {
        state.quad = hit.key;
        state.quadMate = null;
      } else {
        state.quadMate = hit.key;
      }
    }
    drawSpine(build(state).ribbon);
  });

  document.getElementById("connect")?.addEventListener("click", () => {
    const pair = selectedPair(state);
    if (!pair) return;
    state.links.add(linkKey(pair.layer + 1, pair.at));
    state.mark = state.mate = null;
    state.quadMate = null;
    touched = true;
    drawSpine(build(state).ribbon);
  });

  document.getElementById("disconnect")?.addEventListener("click", () => {
    if (state.quad) {
      const q = parseVertexKey(state.quad);
      if (q) state.links.delete(linkKey(q.layer, q.at));
    } else {
      const at = state.mate === null || state.mark === null
        ? state.picked : Math.min(state.mark, state.mate);
      state.links.delete(linkKey(1, at));
      if (state.mate === null) state.links.delete(linkKey(1, state.picked - 1));
    }
    touched = true;
    drawSpine(build(state).ribbon);
  });

  viewer.onDragVertex(
    (key) => {
      state.held = key;
      touched = true;
      drawSpine(build(state).ribbon);
    },
    (key, x, y) => {
      state.moved.set(key, { x, y });
      // The same (x, y) in the mirror's own plane *is* the mirrored vertex --
      // see `partner`. So symmetry is one assignment and needs no second
      // geometry path that could drift from the first.
      const other = state.symmetric ? partner(key) : null;
      if (other) state.moved.set(other, { x, y });
      touched = true;
      drawSpine(build(state).ribbon);
    });

  const editBox = document.getElementById("edit-vertices");
  if (editBox instanceof HTMLInputElement) {
    editBox.checked = START.editing;
    editBox.addEventListener("change", () => {
      state.editing = editBox.checked;
      if (!state.editing) state.held = null;
      touched = true;
      drawSpine(build(state).ribbon);
    });
  }

  document.getElementById("vertex-home")?.addEventListener("click", () => {
    if (state.held === null) return;
    state.moved.delete(state.held);
    const other = state.symmetric ? partner(state.held) : null;
    if (other) state.moved.delete(other);
    touched = true;
    drawSpine(build(state).ribbon);
  });

  const symBox = document.getElementById("symmetric");
  if (symBox instanceof HTMLInputElement) {
    symBox.checked = START.symmetric;
    symBox.addEventListener("change", () => {
      state.symmetric = symBox.checked;
      // Turning it on brings the two sides back into step at once, rather
      // than waiting for the next drag -- otherwise the box says symmetric
      // and the thing on screen is not.
      if (state.symmetric) {
        for (const [key, v] of [...state.moved]) {
          const other = partner(key);
          if (other && key.startsWith("r")) state.moved.set(other, v);
        }
      }
      touched = true;
      drawSpine(build(state).ribbon);
    });
  }

  /**
   * Add the next layer out, wherever there are two neighbours to carry it.
   *
   * 👤 *"add a quad to two derived quads that are next to each other"* -- and
   * two neighbours at layer `k` carry one at `k + 1`, which is the same rule
   * that built layer 1 out of two rhomboids. So this adds every quad the
   * current outermost layer will support, and has nothing to do once that
   * layer is down to a single quad.
   */
  document.getElementById("connect-all")?.addEventListener("click", () => {
    const r = build(state).ribbon;
    const have = facetsFor(state.spine, r, state.links, state.moved);
    const top = have.reduce((m, f) => Math.max(m, f.layer), 0);
    if (top === 0) {
      for (let i = 0; i < layerSize(state.spine, 1); i++) {
        state.links.add(linkKey(1, i));
      }
    } else {
      const at = new Set(have.filter((f) => f.layer === top && f.side === 1)
        .map((f) => f.at));
      for (const i of at) if (at.has(i + 1)) state.links.add(linkKey(top + 1, i));
    }
    // A layer comes in at its default shape. 👤: *"when i peel a layer then
    // add a layer back the vertices are in the same position than the ones
    // i edited. I would like to have things reset."* `peel` now forgets
    // them too; this is the other half, so an edit stored for a slot by
    // anything -- an older session, an upload -- cannot ride back in on it.
    const added = top === 0 ? 1 : top + 1;
    for (let i = 0; i < layerSize(state.spine, added); i++) {
      for (const side of [1, -1] as const) {
        state.moved.delete(vertexKey(side, added, i));
      }
    }
    state.mark = state.mate = null;
    touched = true;
    drawSpine(r);
  });

  /** Take the outermost layer off again. */
  document.getElementById("peel")?.addEventListener("click", () => {
    const r = build(state).ribbon;
    const have = facetsFor(state.spine, r, state.links, state.moved);
    const top = have.reduce((m, f) => Math.max(m, f.layer), 0);
    if (top === 0) return;
    for (const f of have) {
      if (f.layer === top) {
        state.links.delete(linkKey(f.layer, f.at));
        // ...and its edits with it. ❌ They were kept, so the next "add a
        // layer" brought the same quads back with the old vertices on.
        state.moved.delete(vertexKey(f.side, f.layer, f.at));
        if (state.held === vertexKey(f.side, f.layer, f.at)) state.held = null;
      }
    }
    touched = true;
    drawSpine(r);
  });

  void opening.then(async (store) => {
    working = store.collection<WorkingRecord>("working");
    // Only hydrate if nobody has started typing: coming back to your own
    // work is the point, but overwriting an edit someone made in the first
    // half-second would be worse than not restoring at all.
    const row = await working.load(CURRENT);
    if (row && !touched) {
      applyWorking(state, row);
      rebuild();
    }
    await wireShelves(store, state, () => rebuild());
  });


  const spin = document.getElementById("spin");
  if (spin instanceof HTMLInputElement) {
    spin.checked = state.spin;
    spin.addEventListener("change", () => viewer.setSpinning(spin.checked));
  }

  document.getElementById("refit")?.addEventListener("click", () => {
    viewer.frame(build(state).ribbon);
  });

  // Presets write into the two fields and then go through the same rebuild,
  // so a preset is only ever a shortcut for typing -- it can do nothing the
  // fields cannot, and what it typed stays visible and editable.
  for (const el of document.querySelectorAll<HTMLButtonElement>("[data-preset]")) {
    el.addEventListener("click", () => {
      const [kind, name] = (el.dataset.preset ?? "").split(":");
      const H = num(state.height, 200);
      if (kind === "w" && name && PROFILES[name]) {
        field("width").value = WIDTH_SOURCE[name] ?? "40";
      } else if (kind === "t" && name && TWISTS[name]) {
        field("rotation").value = TWIST_SOURCE[name] ?? "0";
      }
      void H;
      rebuild();
    });
  }

  document.getElementById("download")?.addEventListener("click", () => {
    const { ribbon: r } = build(state);
    const quads = facetsFor(state.spine, r, state.links, state.moved);
    const doc = designFile(
      (document.getElementById("design-name") as HTMLInputElement | null)
        ?.value ?? "", state, state.spine, r, quads, state.links,
      state.moved);
    download(doc);
    flash(`downloaded ${fileName(doc.name)} -- ${doc.facets.length} facets`);
  });

  document.getElementById("copy")?.addEventListener("click", async () => {
    const cmd = `python projects/spinner/ribbon.py --height ${state.height} ` +
      `--width "${state.width}" --rotation "${state.rotation}"` +
      (state.offset.trim() && state.offset.trim() !== "0"
        ? ` --offset "${state.offset}"` : "");
    try {
      await navigator.clipboard.writeText(cmd);
      flash("copied the command line");
    } catch {
      flash(cmd);
    }
  });

  return rebuild;
}

function flash(message: string): void {
  const el = document.getElementById("flash");
  if (!el) return;
  el.textContent = message;
  el.hidden = false;
  window.setTimeout(() => { el.hidden = true; }, 2600);
}

/**
 * The named shapes, **as the text you would have typed**.
 *
 * A preset that set a hidden function would be a shape you cannot edit and
 * cannot carry to the Python side. These are source strings in the shared
 * dialect, so pressing `leaf` fills the field in and everything downstream --
 * editing it, copying the command line -- works exactly as if it were typed.
 */
export const WIDTH_SOURCE: Record<string, string> = {
  flat: "40",
  taper: "40*(1-0.9*h/H)",
  blade: "40*max(0, 1-h/H)",
  leaf: "40*sin(pi*h/H)**0.6",
  barrel: "40*(0.45+0.55*sin(pi*h/H))",
  waist: "40*(1-0.6*sin(pi*h/H))",
};

export const TWIST_SOURCE: Record<string, string> = {
  none: "0",
  linear: "540*h/H",
  ease: "540*(1-cos(pi*h/H))/2",
  accel: "720*(h/H)**2",
  late: "900*(h/H)**3",
};


/**
 * One saved-things panel: name it, save it, click to open it, × to drop it.
 *
 * Ribbons, designs and -- next -- facets all want exactly this, so it takes
 * the collection and two functions: what to **capture** from the page now,
 * and what to **restore** when a row is clicked. Nothing about the shape of
 * the record appears here, which is the whole point of the store being
 * generic: adding facets is one more call, not one more panel.
 */
export async function wireShelf<T extends Stored>(
  store: Store,
  collection: string,
  ids: { name: string; save: string; list: string; kind?: string },
  capture: (name: string) => T,
  restore: (row: T) => void,
  describe: (row: T) => string,
): Promise<() => Promise<void>> {
  const shelf = store.collection<T>(collection);
  const list = document.getElementById(ids.list);
  if (ids.kind) {
    const el = document.getElementById(ids.kind);
    if (el) {
      el.textContent = store.kind === "indexeddb"
        ? "in this browser" : "not saved — storage is blocked";
    }
  }

  const refresh = async (): Promise<void> => {
    if (!list) return;
    const rows = await shelf.list();
    list.innerHTML = "";
    if (!rows.length) {
      const li = document.createElement("li");
      li.className = "empty";
      li.textContent = "nothing saved yet";
      list.append(li);
      return;
    }
    for (const row of rows) {
      const li = document.createElement("li");
      const open = document.createElement("button");
      open.type = "button";
      open.className = "open";
      open.textContent = describe(row);
      open.addEventListener("click", () => restore(row));
      const age = document.createElement("span");
      age.className = "when";
      age.textContent = when(row.saved);
      const drop = document.createElement("button");
      drop.type = "button";
      drop.className = "drop";
      drop.textContent = "×";
      drop.title = `delete ${row.name}`;
      drop.addEventListener("click", async () => {
        await shelf.remove(row.name);
        await refresh();
      });
      li.append(open, age, drop);
      list.append(li);
    }
  };

  document.getElementById(ids.save)?.addEventListener("click", async () => {
    const nameEl = document.getElementById(ids.name);
    const name = nameEl instanceof HTMLInputElement ? nameEl.value.trim() : "";
    if (!name) {
      if (nameEl instanceof HTMLInputElement) nameEl.focus();
      return;
    }
    await shelf.save(capture(name));
    await refresh();
  });

  await refresh();
  // Handed back so an uploaded design can appear in the list without this
  // function having to know about file inputs: the shelf knows how to draw
  // itself and nothing else needs to.
  return refresh;
}

/**
 * Write the working record, a beat after the last edit.
 *
 * Every keystroke and every slider tick calls `rebuild`, so writing on each
 * one would put a thousand transactions through the database to describe one
 * drag. A short trailing debounce collapses them: the record is always the
 * last thing you did, and nothing is written while you are still doing it.
 */
function debounce(ms: number, fn: () => void): () => void {
  let timer: ReturnType<typeof setTimeout> | undefined;
  return () => {
    if (timer !== undefined) clearTimeout(timer);
    timer = setTimeout(fn, ms);
  };
}

const fieldValue = (id: string): string => {
  const el = document.getElementById(id);
  return el instanceof HTMLInputElement ? el.value : "";
};

const putFields = (r: RibbonRecord): void => {
  for (const [id, v] of [["height", r.height], ["width", r.width],
    ["rotation", r.rotation], ["offset", r.offset]] as const) {
    const el = document.getElementById(id);
    if (el instanceof HTMLInputElement) el.value = v;
  }
};

const grabRibbon = (name: string): RibbonRecord => ({
  name, saved: Date.now(),
  height: fieldValue("height"), width: fieldValue("width"),
  rotation: fieldValue("rotation"), offset: fieldValue("offset"),
});

/**
 * The one shelf this app has.
 *
 * 🔁 👤 *"and we only need save designs. the ribon is stored in the design"* --
 * there was a separate shelf for ribbons on the argument that one surface
 * carries many layouts, and with both on screen the owner read it as what it
 * was: two places to press save and a question about which one you meant.
 * `RibbonRecord` stays as the type of a design's ribbon half, because that
 * part of the argument was sound; the second shelf was not.
 */
async function wireShelves(store: Store, state: State,
                           redraw: () => void): Promise<void> {
  // Named, because **uploading opens a design too** -- 👤 *"i need to be
  // able to upload a saved spinner."* A file dropped in and a row clicked
  // have to land on exactly the same state, so there is one function for it
  // rather than two that drift.
  const restore = (d: DesignRecord): void => {
    putFields(d);
    // 👤 "when we load a design we should update the design name so we can
    // save back to that without haveint to type the name"
    setField("design-name", d.name);
    state.spine = Spine.from(Number(d.height) || 200, d.spine);
    state.picked = 0;
    state.mark = state.mate = null;
    state.quad = state.quadMate = null;
    state.links = readLinks(d.links);
    state.moved = new Map(Object.entries(d.moved ?? {}));
    state.held = null;
    redraw();
  };
  const refresh = await wireShelf<DesignRecord>(store, "designs",
    { name: "design-name", save: "design-save", list: "design-list",
      kind: "store-kind" },
    (name) => ({ ...grabRibbon(name), spine: state.spine.toJSON(),
                 links: [...state.links].sort(),
                 moved: Object.fromEntries(state.moved) }),
    restore,
    (d) => `${d.name} · ${Spine.from(Number(d.height) || 200,
      d.spine).count} rhomboids, ${readLinks(d.links).size * 2} quads`);
  wireUpload(store, restore, refresh);
}

/**
 * The upload button: read a `.spinner.json`, shelve it, open it.
 *
 * 👤 *"i need to be able to upload a saved spinner."* `download` has been
 * one-way since it was written, so a design that left as a file could only
 * come back if this browser still had it -- one cleared cache, or one other
 * machine, away from gone.
 *
 * It **saves and then opens**, in that order, because both of the things a
 * person means by uploading are true: the design is on the shelf now, and it
 * is what is on screen. Opening without saving would lose it again on the
 * next reload.
 *
 * The reading is `upload.ts`'s and is tested without a DOM; what is here is
 * the file input and where the error goes. A bad file says why **on the
 * page** -- a newer version, a hand-edited expression, a spine with no cuts
 * -- because the alternative is a window that comes up empty with the reason
 * in a console nobody has open.
 */
function wireUpload(store: Store, restore: (d: DesignRecord) => void,
                    refresh: () => Promise<void>): void {
  const input = document.getElementById("upload");
  const button = document.getElementById("upload-go");
  const say = document.getElementById("upload-note");
  if (!(input instanceof HTMLInputElement)) return;
  button?.addEventListener("click", () => input.click());
  input.addEventListener("change", async () => {
    const file = input.files?.[0];
    if (!file) return;
    if (say) { say.textContent = ""; say.className = "sub"; }
    try {
      const rec = asRecord(parseDesign(await file.text()));
      await store.collection<DesignRecord>("designs").save(rec);
      await refresh();
      restore(rec);
      if (say) say.textContent = `loaded ${rec.name} from ${file.name}`;
    } catch (e) {
      if (say) {
        say.textContent = `${file.name}: ${(e as Error).message}`;
        say.className = "sub bad";
      }
    } finally {
      // So the same file can be picked twice running: `change` does not fire
      // for an unchanged value, which reads as the button being dead.
      input.value = "";
    }
  });
}

/**
 * Stored links, from either shape of record.
 *
 * 🔁 They were plain numbers when there was only one layer of quads, so a
 * design saved then carries `[0, 3, 4]` and means layer 1. Converting on the
 * way in costs a line and means nothing already saved has to be rewritten --
 * the same bargain the spine's missing `widths` got.
 */
export function readLinks(
  stored: readonly (number | string)[] | undefined,
): Set<string> {
  const out = new Set<string>();
  for (const k of stored ?? []) {
    if (typeof k === "number") out.add(linkKey(1, k));
    else if (parseLink(k)) out.add(k);
  }
  return out;
}

/** `r2:3` back into its parts. */
export function parseVertexKey(
  key: string | null,
): { side: 1 | -1; layer: number; at: number } | null {
  if (!key) return null;
  const m = /^([rl])(\d+):(\d+)$/.exec(key);
  if (!m) return null;
  return { side: m[1] === "r" ? 1 : -1, layer: Number(m[2]), at: Number(m[3]) };
}

/**
 * The pair currently selected, as `layer` and `at` of the **inner** one.
 *
 * Layer 0 means two rhomboids, so the quad it carries is layer 1. Two quads
 * of layer `k` carry one at `k + 1`. One rule, which is why `connect` has one
 * body.
 */
export function selectedPair(
  state: Pick<State, "mark" | "mate" | "quad" | "quadMate">,
): { layer: number; at: number } | null {
  if (state.quad && state.quadMate) {
    const a = parseVertexKey(state.quad);
    const b = parseVertexKey(state.quadMate);
    if (a && b && a.layer === b.layer && a.side === b.side
        && adjacent(a.at, b.at)) {
      return { layer: a.layer, at: Math.min(a.at, b.at) };
    }
    return null;
  }
  if (state.mark !== null && state.mate !== null
      && adjacent(state.mark, state.mate)) {
    return { layer: 0, at: Math.min(state.mark, state.mate) };
  }
  return null;
}

const setField = (id: string, v: string): void => {
  const el = document.getElementById(id);
  if (el instanceof HTMLInputElement) el.value = v;
};

/** Everything the page is showing, as a record. */
export function grabWorking(state: State): WorkingRecord {
  return {
    ...grabRibbon(CURRENT),
    spine: state.spine.toJSON(),
    alpha: fieldValue("alpha"), picked: state.picked,
    editing: state.editing,
    symmetric: state.symmetric,
    links: [...state.links].sort(),
    moved: Object.fromEntries(state.moved),
  };
}
