# Spinner

A ribbon is two functions of its height. Type them in, turn it round, read
what it costs.

Part of maker-tools: its own page at `./spinner/`, built and tested with the
rest of the site from the repo root.

```bash
npm run dev        # then open /spinner/
npm test           # the spinner's tests run with everything else
npm run build      # type-checks spinner/ with its own tsconfig, then builds both pages
SPINNER_DESIGNS=/path/to/designs npx vitest run spinner   # include the real-designs check
```

## What it is

At every height `h` from 0 to `H` there is one straight segment of length
`width(h)`, lying flat, turned `rotation(h)` degrees about the z axis and
centred on it (or `offset(h)` off it).

```
S(h, u) = ( r cos t, r sin t, h )    r = offset(h) + u·width(h)
                                     t = rotation(h), in degrees
                                     u ∈ [-½, ½]
```

That is the whole definition. A constant width with a linear twist is a
helicoid; a width tapering to nothing is a blade; one that swells in the
middle is a leaf.

## How it is put together

One way, every time: **fields → spec → `Ribbon` → mesh → scene.** No binding,
no observers, nothing the view can write back into.

| file | what it is |
|---|---|
| `src/ribbon.ts` | the surface: geometry and measurements. **Imports nothing** — no Three.js, no DOM — which is why it runs under Node, can be driven from a CLI, and is checked against Python |
| `src/spine.ts` | the row of rhomboids up the axis, held as a **partition of the height** |
| `src/store.ts` | saved designs in IndexedDB, behind a four-method interface |
| `src/expr.ts` | the text fields: an expression in `h` and `H`, compiled and then *run* before it is accepted |
| `src/viewer.ts` | the Three.js scene. Owns camera, lights, controls; never computes a point of the surface |
| `src/ui.ts` | reads the fields, builds a `Ribbon`, draws it, writes the readout |

## The spine is a partition, which is why growing one shrinks the others

`n` rhomboids are held as `n + 1` boundary heights with the two ends pinned,
and rhomboid `i` is the interval between boundary `i` and boundary `i + 1`.
So "grow one and the neighbours shrink" is not a rule that had to be written —
it is what sharing a boundary means, and the total cannot drift because the
ends are nailed down. Holding sizes and renormalising afterwards would draw
the same picture and lose the ends to rounding.

Push hard and it **cascades**: a neighbour already squeezed to `MIN_SPAN`
passes the squeeze on rather than stopping the drag. Click a rhomboid in the
3D view to edit it; each is its own mesh precisely so a click can name one.

Changing the count **resamples the partition** rather than re-spacing evenly:
the identity at the same count, splitting down the middle when doubled,
merging in pairs when halved. A tall rhomboid at the bottom stays
proportionally tall whichever way the slider goes.

Each rhomboid has its own width, and the whole-spine control **scales** rather
than levels — so tuning one by hand is not undone the moment you reach for
it.

Every rhomboid on the axis is coplanar to machine precision, so nothing in
`spine.ts` checks, repairs or compromises. The off-axis case — where the error
grows as the square of the size — is written out in `boxjoint/facets.py`.

## Working state and the library are two different things

**The working record follows every edit**; the library moves only when you
press a button. Close the tab and you come back to what you were doing;
nothing lands in `saved designs` until you name it and save it, and nothing
is loaded until you click a row.

Loading a design puts its name in the box, so pressing save again overwrites
the one you loaded rather than asking you to retype it.

A design is the whole thing — ribbon *and* spine. There was briefly a second
shelf for ribbons on their own; two save buttons turned out to be two
questions about which one you meant.

The page **draws before the database answers**. The store arrives as a
promise, the fields and the 3D view come up from the defaults at once, and the
working record is applied when it lands — unless you have already started
typing, in which case your edit wins.

## Saved designs

A design is its three expressions plus the spine's boundaries and widths:
everything needed to put a layout back exactly. IndexedDB rather than
`localStorage`, because a design store is going to grow and `localStorage` is
a synchronous 5 MB string bucket that cannot be queried.

The interface matters more than the implementation. `DesignStore` is four
methods with no IndexedDB in their types, so the same app runs on
`MemoryStore` — which the tests use and which a browser with blocked storage
falls back to, saying so rather than forgetting quietly. A server store would
be a third implementation and nothing above it changes.

`store-check.html` opens the same checks against a real browser's IndexedDB.
It is not part of the app; the Node tests (via `fake-indexeddb`) are the ones
that have to pass.

## Connecting quads

Click a rhomboid, then a **neighbour**, and connect. Three corners come from
the two edges that meet at the axis; the fourth extends outward, level with
that shared corner, and leaves the strip — which is the point. One quad each
side, so a pair makes two.

The fourth vertex is held as **two numbers in the facet's own plane** — `x`
out along the one in-plane direction that is level, `y` up the plane's slope.
That is what lets it be edited freely without the quad ever ceasing to be
flat: there is nowhere out of the plane to put it.

**Only the fourth corner is editable** — it is the only derived one; the
other three come straight off the spine's own numbers and are edited there. It
carries a small square, drawn **in its own plane** rather than facing the
camera, because that square is the only thing on screen saying which way the
vertex may move. Drag it and the pointer's ray is intersected with that same
plane, so what comes back is always a legal `(x, y)`: there is no way to drag
a quad out of flat, however the model is turned. **vertex home** puts it back.

## Layers, because it is the same construction all the way out

**Click a quad, then the quad next to it** — same layer, same side — and
connect, exactly as you would two rhomboids. Both pairings need a *deliberate*
first pick: clicking one thing marks it, clicking its neighbour pairs them,
clicking anything else starts over. Nothing pairs against whatever the panel
happened to be editing.

Two adjacent quads already share exactly one vertex — quad `at`'s high corner
is quad `at+1`'s low corner — and their outward vertices sit either side of
it. Three points, same as before, so **add a layer** builds the next ring out
of the one inside it. There are no generations in the code, only a layer
index; each element offers `out` (its outward vertex) and `fwd` (the vertex it
shares with the next along), and the spine is layer 0.

A layer has one fewer quad than the one inside it, so a spine of `n` takes
`n − 1` layers before it runs out. Delete an inner quad and whatever rested on
it goes too.

**The reach does not keep growing.** On a 540° spine the widest reach goes 24.7
at layer 1, 25.7 at layer 2, and then *back in* — 19.4, 9.3, 1.3. The level
direction is taken from each facet's own plane, and as the layers build those
planes turn until "out" is no longer radial. By layer 5 the quads are folded
almost onto the axis. That is arithmetic, not a bug, so `foldsIn` names the
layers it has happened to and the panel says so.

**symmetric** (on by default) moves a vertex's mirror with it. The two sides'
planes are reflections, so the same `(x, y)` in each one's *own* plane gives
mirrored vertices — `ey` is itself mirrored, so the same `y` is the same
change in height on both. That is measured and pinned by a test, because
change the plane basis and symmetry would break silently.

`links` stores **which quads exist**, as `layer:index` keys, not their
corners. A quad is derived
from the two rhomboids it spans, so storing its corners would be storing the
same thing twice.

## The expression dialect is shared with the Python side

`h` is the height, `H` the full height, the maths names are bare (`sin`, `pi`,
`sqrt`), and `**` is the power operator in both languages. So

```
40*(1-h/H)        720*(h/H)**2
```

mean the same thing typed into a field here or passed to
`python projects/spinner/ribbon.py --width`. **copy CLI** hands the current shape to the
Python side, which is where cut files come from.

It is not a sandbox and is not meant to be — this is a local design tool, and
what it guards against is a typo. What `compile` does instead is run the
expression at both ends and the middle before accepting it, because `1/h` is
perfectly valid JavaScript and draws nothing.

## A twisted ribbon does not flatten

A ruled surface flattens without stretching exactly when `det[r′, d, d′] = 0`.
Here `r′ = (0,0,1)` and `d = w(cos t, sin t, 0)`, so

```
d × d′ = (0, 0, w²t′)        det[r′, d, d′] = w²t′
```

which is zero only where the width is zero or the twist rate is. **Any ribbon
that actually turns has to stretch to take its shape**, and the cost goes as
the *square* of the width — doubling the width of a twisted ribbon asks four
times as much of the material. The readout says so, and `twistCost()` is the
number.

Not a reason to avoid twist. A reason to know before cutting a flat strip and
expecting it to lie down.

## Python is the oracle

`boxjoint/surface.py` holds the same geometry and has held it longer.
`src/oracle.test.ts` checks this side against numbers generated from it,
across five profile/twist combinations — the same arrangement
`tests/test_reference.py` has with `reference/systainer/`. One side is the
authority; the other is checked against it. If an oracle test fails after a
change here, this side moved and Python did not.
