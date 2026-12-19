# maker-tools

The workshop's **public** browser tools, served by GitHub Pages at
https://sillyfunnypedro.github.io/maker-tools/. Everything runs in the
visitor's browser and nothing is uploaded. The box-joint library, the cutting
scripts and the machines live in the private repo `sillyfunnypedro/Boxes`
(`~/CNC/Boxes`), which has its own `CLAUDE.md`.

## Pushing is publishing

- **A push to `main` deploys the live site** (`.github/workflows/deploy.yml`).
  Unlike Boxes, where a push is only a backup, here it is outward-facing:
  commit freely, but **ask the owner before pushing**, and watch the deploy
  run to green afterwards (`gh run list -R sillyfunnypedro/maker-tools -L 1`).
- **Fetch before starting work.** This repo is also worked on from other
  machines. On 2026-12-17 this checkout was twelve commits behind and the
  push was refused. `git fetch && git status -sb` first.
- **Nothing private goes in.** `.gitignore` refuses images on purpose (users'
  drawings stay local) and keeps out `do-not-publish/` and `debug-dumps/`.
  The untracked `documents/`, `qr-preview/` scratch files and
  `semantic-review/` are the owner's working files: never `git add -A` here;
  stage explicit paths. No names, emails, machine names or home paths in
  shipped code.

## What is where

| path | what |
|---|---|
| `src/` | the React app: a start screen (`StartScreen.tsx`) and one page per tool |
| `src/svg.ts` | traces a drawing into millimetre Bezier paths (centrelines or area outlines) |
| `src/export.ts` | the cut files a trace downloads as: Shaper SVG, LightBurn `.lbrn2`, plain SVG |
| `src/qrframe/` | the printed SketchFrame: generate, detect, rectify |
| `src/joinery/` | finger joints with corner relief |
| `spinner/` | **the spinner designer**: its own page (`./spinner/`), plain TypeScript and Three.js, its own stricter `tsconfig.json`; moved from Boxes on 2026-12-18/19, and **this is the only copy**. `spinner/README.md` |
| `qr-preview/` | offline Node runners for the pipelines (`npm run areas`, `npm run fingers`) |

## Commands

```bash
npm run dev            # http://localhost:5173/ ; the spinner at /spinner/
npm test               # vitest, everything, spinner included
npm run build          # tsc (app) + tsc -p spinner + vite build of both pages
npx vite preview       # serve the built dist/ to check it before pushing
SPINNER_DESIGNS=~/CNC/Boxes/projects/spinner/designs npx vitest run spinner
                       # ...adds the check against every real exported design
```

A first visit shows a cookie splash over the start screen; a scripted browser
check has to click `button.cookie-btn` first. Playwright's own browsers are not
installed: launch with `{ channel: "chrome" }`.

## The cut files follow the Boxes contract

`src/export.ts` writes for the same machines Boxes does, so the same rules
hold. The detail is in Boxes' `docs/shop/shaper.md` and `docs/shop/laser.md`:

- **Shaper**: colour is the contract, and `shaper:cutType` is what Origin
  reads. Write both and never let them disagree (grey stroke `online`, black
  fill `outside`, white fill with black stroke `inside`, blue `guide`).
- **LightBurn**: `.lbrn2` only, `<speed>` in **mm/sec**, y up. A drawing
  knows nothing of the stock, so speed and power are placeholders and the
  file says so.
- Neither file has been confirmed at a machine yet (Boxes
  `docs/next-steps.md`).

## The spinner designer

- **This is the only copy.** Boxes' `spinner/` was deleted on 2026-12-19;
  Boxes keeps the Python side (`boxjoint/spinner/`, `projects/spinner/`), and
  only the `.spinner.json` files the designer downloads cross between them.
- Changing the `.spinner.json` format changes what Boxes reads: its
  `boxjoint/spinner/design.py` and `tests/test_design.py` must agree, and
  `tests/fixtures/layered.spinner.json` there is a frozen sample of this
  side's output.
- Its geometry is checked against Boxes' Python (`spinner/src/oracle.test.ts`).
  If that test fails, this side moved: find out which is right before touching
  the numbers.
- Its "copy CLI" button prints a Boxes command (`projects/spinner/ribbon.py`),
  which only works for someone with that repo.
