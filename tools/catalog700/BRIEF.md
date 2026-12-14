# 700-design catalog wave: builder brief

You are one of 20 builder agents. Each owns **one file** and adds **35 new building designs** to Isometropolis, a
SimCity-style isometric city builder (TypeScript, three.js, merged vertex-colour batches). The repo is
`/home/claude/isometropolis` on branch `feat/catalog-700-designs`. Your file, its pool, its structure types and your
random-salt band are in your own prompt.

## Read first (in this order, skim the long ones)

1. `CLAUDE.md` (project rules).
2. `.claude/skills/add-building/SKILL.md`, sections **2, 2b (point 4-5 pitfalls), 2b-2, 2c, 2d, 3**. This is the
   project's skill for buildings; follow it. You are adding *looks* to existing structure types, so section 1 (wiring a
   new type) is already done for you.
3. `.claude/skills/art-review/SKILL.md`, section **3 "Critique like an art director"**. Art directors will review a
   contact sheet of your 35 designs (day and night) against exactly this checklist, and you will be asked to fix what
   they flag. Build to it from the start.
4. `docs/guides/adding-a-building.md` (the 3D side: kit helpers, LOD, "No shared face planes").
5. The **sibling file** named in your prompt, as the house style for structure, helpers and the entry format.
   `src/render3d/buildings/kit.ts` and `src/render3d/buildings/world/shared.ts` hold the helpers
   (`windowedBlock`, `rbox`, `box`, `pitchedRoof`, `mansard`, `parapet`, `cornice`, `detail`, `farOnly`,
   `emitCurtainRingStack`, `emitWindowedBand`, `dayGlassTint`, `WARM_LIT`, `COOL_LIT`, ...). Grep for a helper's
   signature before using it.

## Hard rules

- **Edit only your file.** No other file, not even to export a helper (copy small helpers into your file instead).
  Do not run `git` (no checkout/stash/commit), do not start a dev server, do not run the full test suite or `tsc`.
- **35 entries**, registered in your file's exported array (already imported by the pool; keep its name and type).
  Every id/name and label must be unique and must not collide with an existing design (grep the pool first).
- **35 genuinely different buildings.** Different massing, silhouette, roof form, materials and signature props, not
  palette swaps of one builder. The test rejects identical geometry; the art directors reject near-clones.
  Shared private helpers are fine (a window bay, a shopfront), shared whole-building builders with a colour parameter
  are not.
- **Deterministic:** all randomness from `lot.r(salt)` with salts inside **your band**, or `hash01(...)` with a
  third argument inside your band. Never `Math.random`. Sub-variants inside one builder use `stratifiedIndex` /
  `stratifiedPick` from `spatialVariety.ts`.
- **Inside the lot:** every vertex within `[-hu + 0.02, hu - 0.02] x [-hv + 0.02, hv - 0.02]` (local u, v), y >= 0.
  Scale with `lot.hu` / `lot.hv` so 1x1, 2x2 and 3x3 lots all work.
- **Batches:** `f.b.s` solid, `f.b.g` glass (both lit and unlit panes), `f.b.m` metal, `f.b.e` emissive only. No
  per-object meshes.
- **Light:** `lot.lit` is > 0 all day on powered lots; night glow is the shader's job. Use
  `const boarded = lot.abandoned || lot.damaged || lot.scorched; const lit = boarded ? 0 : lot.lit;` and emit **zero**
  emissive (`e > 0`) when `lit === 0`. Daytime glass via `dayGlassTint(base, WARM_LIT or COOL_LIT, lit > 0, 0.14..0.16)`,
  never baked yellow windows. Emissive bands: `0.12-0.228` office windows, `0.23-0.88` residential windows,
  `0.90-2.0` neon signs and beacons only (never windows), `2.5+` steady accents (lanterns, clock dials, pools).
  A powered lot must emit something (at least windows or a lamp).
- **No z-fighting:** no two faces in the same plane overlapping. Sink a slab 0.01-0.02 under the roof it sits on,
  pass `clutter: false` to `windowedBlock` when you put your own roof deck, garden or plant on it, keep >= 0.004
  offsets for doors, signs and trim proud of a wall.
- **No degenerate triangles** (zero-size boxes, zero-length struts).
- **LOD:** fine props (railings, mullions, people-scale clutter, small signs) in `detail(...)`; the far LOD (zoom < 0.65)
  must keep the crown/roofline (the test checks the far LOD reaches within 0.09 of the near height) with simple
  `farOnly(...)` stand-ins where needed. Curtain walls: `emitCurtainRingStack` / `emitWindowedBand` (mullions near,
  1-quad ribbons far), never unbroken glass bands.
- **Budget:** under 12,000 triangles per building on its largest footprint; most should be 1,500-6,000.
- **Look:** readable silhouette at the 45-degree iso view; lit vs shaded planes separate (lift very dark materials
  above ~22% luminance, bright trim on dark roofs); articulated 5th facade (parapets, plant, skylights, roof gardens
  framed by a bright parapet so they don't merge with grass); street-level life (doors, shopfronts, awnings, yards,
  loading docks, forecourts) appropriate to the type; service buildings keep their yard markings (fire apron and
  keep-clear lines, police patrol bays, hospital emergency lane) as the existing civic catalog does.
- **Era fit:** `minEra` 1 = Age I (pre-industrial materials, no glass towers), 2-3 = Age II, 4-5 = Age III. Spread your
  35 across ages as your prompt says, so every age gets new looks.
- **Real places:** where a design is modelled on a real building or a real city's vernacular, keep it recognisable at the
  iso angle (lit outline edges, signature props) and put a one-line comment above the builder with the real reference.
  For real-world catalogs (`inspiredBy`), research with WebSearch (standard mode, several queries in one turn) and note
  in the comment what you could not verify.

## Checking your work

```bash
cd /home/claude/isometropolis && tools/catalog700/check.sh <yourGroupKey> <path/to/your/file.ts>
```

Run it with a Bash timeout of 600000 ms. It waits for a free test slot (other agents share 2 CPUs), runs only your
group's tests, then prints the type errors in your file from a shared type-check that refreshes every ~2 minutes
(`noUnusedLocals` / `noUnusedParameters` are errors, so prefix unused parameters with `_` and delete unused imports).
If it prints BUSY, wait a minute and run it again. Write all 35 first, then check; aim for at most 4-5 check runs.
Done means: your group's tests all pass and your file has no type errors.

## Report back (your final message)

1. The check result (tests passed/failed counts) and whether your file has type errors.
2. A table of your 35 designs: id, label, structure(s), minEra, one-line description of the look.
3. Anything you could not verify about a real reference, and your sources (URLs) if you researched.
Keep it compact; the lead merges 20 of these.
