/**
 * The view: a Three.js scene that draws whatever {@link Ribbon} returns.
 *
 * It owns the camera, the lights and the controls, and nothing else. It never
 * computes a point of the surface -- it is handed a mesh and puts it on
 * screen. That is the whole of the separation: the model has no idea this
 * file exists, which is why it can be tested in Node and run from a CLI.
 */

import {
  AmbientLight, BufferAttribute, BufferGeometry, Color, DirectionalLight,
  DoubleSide, GridHelper, Group, Line, LineBasicMaterial, Mesh,
  MeshBasicMaterial, MeshStandardMaterial, PerspectiveCamera,
  Plane as ThreePlane, Raycaster, Scene, Vector2, Vector3, WebGLRenderer,
} from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import type { Ribbon, Vec3 } from "./ribbon.js";

/** How big a vertex square is, in millimetres. */
const HANDLE = 5;

/** What a click in the scene landed on. */
export type Picked =
  | { readonly kind: "rhomboid"; readonly index: number }
  | { readonly kind: "quad"; readonly key: string };

/** One editable vertex, as the viewer needs it. */
export interface VertexHandle {
  readonly key: string;
  /** Where the square goes. */
  readonly at: Vec3;
  /** The vertex's frame -- `origin` is `(0,0)`, not `at`. */
  readonly origin: Vec3;
  readonly ex: Vec3;
  readonly ey: Vec3;
  readonly normal: Vec3;
}

export interface Look {
  readonly spine: number;
  readonly picked: number;
  readonly mate: number;
  readonly facet: number;
  readonly handle: number;
  readonly held: number;
  readonly face: number;
  readonly left: number;
  readonly right: number;
  readonly grid: number;
  readonly axis: number;
  readonly bg: number;
}

export class Viewer {
  private readonly renderer: WebGLRenderer;
  private readonly scene = new Scene();
  private readonly camera: PerspectiveCamera;
  private readonly controls: OrbitControls;
  /** Everything that turns when `spin` is on.
   *
   * ❌ The ribbon and the spine were two groups and only the ribbon was
   * rotated, so the rhomboids sat still while the spinner turned under them
   * -- exactly backwards for pieces that are *on* the surface. They hang off
   * one turntable now and the spin is applied once. */
  private readonly turntable = new Group();
  private readonly group = new Group();
  /** The spine's rhomboids, one mesh each so a click can name one. */
  private readonly spine = new Group();
  private readonly facets = new Group();
  /** The draggable vertex squares. Their own group so a raycast can ask for
   *  them alone -- the spine is pickable too and must not be confused. */
  private readonly handles = new Group();
  private onPick: ((hit: Picked) => void) | null = null;
  private readonly grid: GridHelper;
  private look: Look;
  private spinning = false;
  private framed = false;
  private alpha = 1;

  constructor(canvas: HTMLCanvasElement, look: Look) {
    this.look = look;
    this.renderer = new WebGLRenderer({ canvas, antialias: true });
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    this.scene.background = new Color(look.bg);
    this.camera = new PerspectiveCamera(42, 1, 0.5, 20000);
    this.camera.up.set(0, 0, 1);            // z is up: the ribbon rises in z
    this.camera.position.set(420, -520, 330);
    this.controls = new OrbitControls(this.camera, canvas);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.08;
    this.scene.add(new AmbientLight(0xffffff, 1.5));
    const key = new DirectionalLight(0xffffff, 2.2);
    key.position.set(1, -1.4, 1.6);
    this.scene.add(key);
    const fill = new DirectionalLight(0xffffff, 0.7);
    fill.position.set(-1.2, 0.8, -0.4);
    this.scene.add(fill);
    this.grid = new GridHelper(400, 20, look.grid, look.grid);
    this.grid.rotation.x = Math.PI / 2;     // the grid is the z = 0 floor
    this.scene.add(this.grid);
    this.turntable.add(this.group);
    this.turntable.add(this.spine);
    this.turntable.add(this.facets);
    this.turntable.add(this.handles);
    this.scene.add(this.turntable);
    this.resize();
    const loop = (): void => {
      requestAnimationFrame(loop);
      if (this.spinning) this.turntable.rotation.z += 0.012;
      this.controls.update();
      this.renderer.render(this.scene, this.camera);
    };
    loop();
  }

  /** How see-through the ribbon is, 0 to 1.
   *
   * Below 1 the surface stops writing depth, so the rhomboid laid on it is
   * visible through the far side instead of being swallowed by it. That is
   * the whole reason to have the control. */
  setAlpha(a: number, r: Ribbon, rows: number, cols: number): void {
    this.alpha = Math.max(0, Math.min(1, a));
    this.show(r, rows, cols);
  }

  setSpinning(on: boolean): void {
    this.spinning = on;
    if (!on) this.turntable.rotation.z = 0;
  }

  setLook(look: Look): void {
    this.look = look;
    this.scene.background = new Color(look.bg);
    this.grid.material.color = new Color(look.grid);
  }

  resize(): void {
    const c = this.renderer.domElement;
    const w = c.clientWidth || 1;
    const h = c.clientHeight || 1;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  /** Replace what is on screen. Called on every edit; cheap enough to. */
  show(r: Ribbon, rows: number, cols: number): void {
    for (const child of [...this.group.children]) {
      this.group.remove(child);
      const any = child as Mesh | Line;
      any.geometry.dispose();
    }
    const m = r.mesh(rows, cols);
    const geom = new BufferGeometry();
    geom.setAttribute("position", new BufferAttribute(m.points, 3));
    geom.setIndex(new BufferAttribute(m.indices, 1));
    geom.computeVertexNormals();
    this.group.add(new Mesh(geom, new MeshStandardMaterial({
      color: this.look.face, side: DoubleSide, roughness: 0.55,
      metalness: 0.05, flatShading: false,
      transparent: this.alpha < 1, opacity: this.alpha,
      depthWrite: this.alpha >= 1,
    })));
    for (const [u, colour] of [[-0.5, this.look.left], [0.5, this.look.right]] as const) {
      const pts = r.edge(u, 400).map((p) => new Vector3(p[0], p[1], p[2]));
      this.group.add(new Line(
        new BufferGeometry().setFromPoints(pts),
        new LineBasicMaterial({ color: colour }),
      ));
    }
    this.group.add(new Line(
      new BufferGeometry().setFromPoints(
        [new Vector3(0, 0, 0), new Vector3(0, 0, r.height)]),
      new LineBasicMaterial({ color: this.look.axis }),
    ));
    if (!this.framed) {
      this.frame(r);
      this.framed = true;
    }
  }

  /**
   * Draw the spine: one mesh per rhomboid, so a click can identify one.
   *
   * **A mesh each, not one merged geometry.** Merging would draw the same
   * picture in one call and make picking impossible -- the raycaster reports
   * the object it hit, so the object has to *be* the rhomboid. Each carries
   * its index in `userData`, which is the only place the link between a
   * pixel and a model index lives.
   */
  /**
   * A small square at every editable vertex, lying **in that vertex's own
   * plane**.
   *
   * In the plane and not facing the camera, deliberately: the square is the
   * only thing on screen that says which way this vertex is allowed to move,
   * and a billboard would say the opposite. It is drawn double-sided so it is
   * still there, and still clickable, when seen from behind.
   */
  showHandles(hs: readonly VertexHandle[], picked: string | null): void {
    for (const child of [...this.handles.children]) {
      this.handles.remove(child);
      (child as Mesh | Line).geometry.dispose();
    }
    for (const h of hs) {
      const o = new Vector3(...h.at);
      const ex = new Vector3(...h.ex).multiplyScalar(HANDLE / 2);
      const ey = new Vector3(...h.ey).multiplyScalar(HANDLE / 2);
      const c = [
        o.clone().sub(ex).sub(ey), o.clone().add(ex).sub(ey),
        o.clone().add(ex).add(ey), o.clone().sub(ex).add(ey),
      ];
      const geom = new BufferGeometry().setFromPoints(
        [c[0]!, c[1]!, c[2]!, c[0]!, c[2]!, c[3]!]);
      const mesh = new Mesh(geom, new MeshBasicMaterial({
        color: h.key === picked ? this.look.held : this.look.handle,
        side: DoubleSide, transparent: true,
        opacity: h.key === picked ? 0.95 : 0.6,
      }));
      mesh.userData.handle = h.key;
      mesh.renderOrder = 2;
      this.handles.add(mesh);
      this.handles.add(new Line(
        new BufferGeometry().setFromPoints([...c, c[0]!]),
        new LineBasicMaterial({
          color: h.key === picked ? this.look.held : this.look.handle,
        })));
    }
  }

  /**
   * Click a handle to select it, drag it to move it in its plane.
   *
   * The pointer's ray is intersected with the vertex's **own plane**, so what
   * comes back is always a legal `(x, y)` -- there is no projection to
   * correct and no way to drag the vertex off the plane, however the model is
   * turned. Orbit is switched off for the duration or a drag would spin the
   * scene instead.
   */
  onDragVertex(pick: (key: string | null) => void,
               move: (key: string, x: number, y: number) => void): void {
    const canvas = this.renderer.domElement;
    const ray = new Raycaster();
    const plane = new ThreePlane();
    const hit = new Vector3();
    let dragging: VertexHandle | null = null;
    let moved = false;

    const aim = (e: PointerEvent): void => {
      const box = canvas.getBoundingClientRect();
      ray.setFromCamera(new Vector2(
        ((e.clientX - box.left) / box.width) * 2 - 1,
        -((e.clientY - box.top) / box.height) * 2 + 1), this.camera);
    };

    canvas.addEventListener("pointerdown", (e) => {
      aim(e);
      const found = ray.intersectObjects(this.handles.children, false)
        .find((h) => (h.object as Mesh).userData.handle !== undefined);
      if (!found) return;
      const key = (found.object as Mesh).userData.handle as string;
      dragging = this.known.get(key) ?? null;
      moved = false;
      if (dragging) {
        this.grabbed = true;
        this.controls.enabled = false;
        canvas.setPointerCapture(e.pointerId);
        pick(key);
      }
    });

    canvas.addEventListener("pointermove", (e) => {
      if (!dragging) return;
      aim(e);
      // The turntable may be rotated, so the plane has to be expressed in the
      // same world the ray is in.
      const n = new Vector3(...dragging.normal)
        .applyQuaternion(this.turntable.quaternion);
      const o = new Vector3(...dragging.at)
        .applyQuaternion(this.turntable.quaternion);
      plane.setFromNormalAndCoplanarPoint(n, o);
      if (!ray.ray.intersectPlane(plane, hit)) return;
      hit.applyQuaternion(this.turntable.quaternion.clone().invert());
      const d = hit.clone().sub(new Vector3(...dragging.origin));
      moved = true;
      move(dragging.key,
        d.dot(new Vector3(...dragging.ex)),
        d.dot(new Vector3(...dragging.ey)));
    });

    const stop = (e: PointerEvent): void => {
      if (!dragging) return;
      if (canvas.hasPointerCapture(e.pointerId)) {
        canvas.releasePointerCapture(e.pointerId);
      }
      dragging = null;
      this.controls.enabled = true;
      // Cleared a beat later: the rhomboid picker's own `pointerup` runs
      // first (it was registered first), and it is the one that has to see
      // this still set.
      setTimeout(() => { this.grabbed = false; }, 0);
      void moved;
    };
    canvas.addEventListener("pointerup", stop);
    canvas.addEventListener("pointercancel", stop);
  }

  /** What `onDragVertex` needs to know about the handles now on screen. */
  private known = new Map<string, VertexHandle>();

  /** True from grabbing a handle until the pointer is let go.
   *
   * ❌ Both the rhomboid picker and the vertex dragger listen on the same
   * canvas, so a click on a handle also reached the picker and selected
   * whatever rhomboid happened to be behind it -- grabbing a vertex quietly
   * moved the thing being edited in the panel. The picker checks this and
   * stands down; the handles are drawn in front, so a hit on one is never
   * meant for the spine. */
  private grabbed = false;

  rememberHandles(hs: readonly VertexHandle[]): void {
    this.known = new Map(hs.map((h) => [h.key, h]));
  }

  /** The connecting quads. Drawn after the spine so they read as added. */
  showFacets(quads: readonly { key: string; corners: Vec3[]; lit: boolean }[]): void {
    for (const child of [...this.facets.children]) {
      this.facets.remove(child);
      (child as Mesh | Line).geometry.dispose();
    }
    for (const q of quads) {
      const p = q.corners.map((c) => new Vector3(c[0], c[1], c[2]));
      const geom = new BufferGeometry().setFromPoints(
        [p[0]!, p[1]!, p[2]!, p[0]!, p[2]!, p[3]!]);
      geom.computeVertexNormals();
      const mesh = new Mesh(geom, new MeshStandardMaterial({
        color: q.lit ? this.look.mate : this.look.facet, side: DoubleSide,
        roughness: 0.5, metalness: 0.05,
      }));
      // ❌ The quads carried no identity at all, so nothing could select one
      // -- the owner asked to connect two of them and got a bulk "add a
      // layer" because that was all the picking allowed.
      mesh.userData.facet = q.key;
      this.facets.add(mesh);
      this.facets.add(new Line(
        new BufferGeometry().setFromPoints([...p, p[0]!]),
        new LineBasicMaterial({
          color: q.lit ? this.look.mate : this.look.axis,
        })));
    }
  }

  /**
   * @param picked which rhomboid the panel is editing
   * @param lit which are marked as a pair -- now that deliberately marking
   *   one and editing one are different things, the pair has to light up on
   *   its own account or the first of it looks unselected.
   */
  showSpine(quads: Vec3[][], picked: number,
            lit: readonly number[]): void {
    for (const child of [...this.spine.children]) {
      this.spine.remove(child);
      (child as Mesh | Line).geometry.dispose();
    }
    quads.forEach((q, i) => {
      const v = q.map((p) => new Vector3(p[0], p[1], p[2]));
      const geom = new BufferGeometry().setFromPoints(
        [v[0]!, v[1]!, v[2]!, v[0]!, v[2]!, v[3]!]);
      geom.computeVertexNormals();
      const colour = lit.includes(i) ? this.look.mate
        : i === picked ? this.look.picked : this.look.spine;
      const mesh = new Mesh(geom, new MeshStandardMaterial({
        color: colour, side: DoubleSide, roughness: 0.4, metalness: 0.08,
      }));
      mesh.userData.index = i;
      this.spine.add(mesh);
      this.spine.add(new Line(
        new BufferGeometry().setFromPoints([...v, v[0]!]),
        new LineBasicMaterial({
          color: lit.includes(i) || i === picked ? colour : this.look.axis,
        })));
    });
  }

  /**
   * Call `fn` with the index of the rhomboid under a click.
   *
   * Pointer **up** within a few pixels of the down, not click: the canvas is
   * also an orbit control, so a drag that ends over a rhomboid must not
   * select it. Without that, turning the model to look at the far side
   * reselects whatever you let go over.
   */
  onPickRhomboid(fn: (hit: Picked) => void): void {
    this.onPick = fn;
    const canvas = this.renderer.domElement;
    const ray = new Raycaster();
    let from: { x: number; y: number } | null = null;
    canvas.addEventListener("pointerdown", (e) => {
      from = { x: e.clientX, y: e.clientY };
    });
    canvas.addEventListener("pointerup", (e) => {
      if (this.grabbed || !from
          || Math.hypot(e.clientX - from.x, e.clientY - from.y) > 4) {
        from = null;
        return;
      }
      from = null;
      const box = canvas.getBoundingClientRect();
      ray.setFromCamera(new Vector2(
        ((e.clientX - box.left) / box.width) * 2 - 1,
        -((e.clientY - box.top) / box.height) * 2 + 1), this.camera);
      // The spine and the quads together, nearest first, so clicking a quad
      // that covers a rhomboid selects the quad -- which is what you were
      // pointing at.
      const hit = ray.intersectObjects(
        [...this.spine.children, ...this.facets.children], false)
        .find((h) => {
          const u = (h.object as Mesh).userData;
          return u.index !== undefined || u.facet !== undefined;
        });
      if (!hit) return;
      const u = (hit.object as Mesh).userData;
      this.onPick?.(u.facet !== undefined
        ? { kind: "quad", key: u.facet as string }
        : { kind: "rhomboid", index: u.index as number });
    });
  }

  /** Put the whole ribbon in view. Only on the first draw, and on request --
   *  re-framing on every keystroke makes the thing jump while you type. */
  frame(r: Ribbon): void {
    const { lo, hi } = r.bounds();
    const mid = new Vector3((lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2, (lo[2] + hi[2]) / 2);
    const span = Math.max(hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2], 1);
    this.controls.target.copy(mid);
    const dir = new Vector3(0.75, -0.95, 0.45).normalize();
    this.camera.position.copy(mid).addScaledVector(dir, span * 1.7);
    this.camera.near = span / 200;
    this.camera.far = span * 60;
    this.camera.updateProjectionMatrix();
    this.controls.update();
    const g = Math.max(100, Math.ceil(span / 50) * 50 * 2);
    this.grid.scale.setScalar(g / 400);
  }
}
