---
name: art-review
description: Capture and critique Isometropolis' 3D look, and show before/after comparisons of a visual change. Use when asked to improve or review the graphics, art direction, lighting, water, trees, buildings or night look, when a change affects what the 3D view looks like, or when the user wants screenshots. Builds and serves production bundles (immune to hot reload), captures the standard bookmarks, and writes side-by-side base | head images with triangle and draw-call counts.
---

# /art-review: see it, change it, show before and after

## 1. Get context first

- Art-direction history and the reasoning behind current looks: `docs/art-direction/*.md` (AD1-AD9, the round-3 review),
  `docs/features/*.md` (night-lights, water-shore, weather-sky, city-life, ...). Earlier rounds judged some things
  "good, unchanged" on purpose: read why before redoing them.
- Bookmarks (name:x,y,zoom,day,rot): `DEFAULT_SHOTS` in `tools/captureLib.mjs` = coast, downtown, bridges, closeup,
  people, wide (zoom 0.55, far LOD), night (day 0.92). Zoom above about 1.4 clamps. Far LOD switches below zoom 0.75 (trees,
  terrain) and 0.65 (buildings), so check `wide` for anything that has a far LOD.

## 2. Capture

```bash
node tools/artReview.mjs --shots wide,night --base origin/main --crop 330,300,800,460
```

- Without `--base` it captures only the working tree (a review of the current look). With `--base` it also captures
  that ref and writes `<shot>_compare.png` (left = base, right = working tree) plus a triangle table.
- `--shots` takes bookmark names or a full spec `"forest:150,98,1.0,0.38,0;..."` for a custom view.
- `--freeze` pins the animation clock so only your change differs (cars, water and people stand still).
- Output: `captures/art-review/<timestamp>/` (git-ignored). Look at the PNGs with the Read tool, and send the
  compare images to the user (SendUserFile) when presenting a change.
- Takes about 30-90 s per shot per side on the cloud VM (SwiftShader). Run it in the background and keep working:
  it captures a **production build** made at the start, so editing source while it runs cannot spoil the shots.
  Two ways it *can* be spoiled: (1) `git stash` / checkout during the first minute, while the head bundle is still
  building from the working tree; (2) `--base HEAD` followed by a commit before the base worktree is made, which
  makes base == head. Pass the base as a **commit hash** (`--base 05f9a77`), and if the report's triangle counts
  are identical for base and head, suspect this before concluding the change is invisible.
  (Capturing from the Vite dev server instead hot-reloads on every save; a reload mid-shot captured an unstyled,
  half-loaded page on 2026-11-30.)
- For a quick single capture from a running dev server, `tools/capture.mjs` still works (HANDOFF "Visual capture").
- Don't run it at the same time as `npm test` or `/perf-profile` timings: they fight for the same CPUs.

## 3. Critique like an art director

Judge in this order, at the zoom a player actually sees the thing:
1. **Readability:** do massing, roads and districts read at a glance? Is the silhouette clear?
2. **Value structure:** lit vs shaded faces, darks vs lights. Flat midday light and blown-out additive effects
   are the usual failures.
3. **Frequency:** variation should come at several scales. Per-object randomness alone turns into speckle at
   wide zoom (5 px trees); add low-frequency per-area variation (see `forestStand` in vegetation3d.ts).
4. **Colour:** saturation clipping, palette harmony, night temperature mix (warm sodium vs cool LED). Check that powered buildings do **not** show baked yellow/cream "lit" windows in broad daylight (`dayGlassTint` / `mix <= 0.16` in `f.b.g`), and verify skyscraper windows sit inside `materials3d.ts`'s real window schedule bands (`0.12–0.228` office, `0.23–0.88` residential) rather than the `0.90–2.0` neon-flicker band.
5. **Life and detail** only after the above — including the 5th facade (rooftops, penthouses, framed green roofs that don't camouflage into grass) and clean D1 → D2 → D3 density height separation.

Night-shot check: always confirm the HUD clock reads true night (**22:00–02:00**, `uNight = 1.0`), not dusk (`~17:30`), before signing off on night lighting, window temperature mix, or focal hierarchy.
Wide-shot check: inspect `wide` (`zoom 0.55–0.60`) specifically for curtain-wall stipple/moiré and confirm towers simplify cleanly into `lodFar`.

Caveat to state when reporting: SwiftShader renders the look faithfully but flatter and slower than a real GPU.
Frame time comes from `npm run perf:bench` on the user's Mac (see /perf-profile), not from these captures.

## 4. Implement within the architecture

- Keep the merged vertex-colour chunk batches; no per-object meshes (HANDOFF "Rules for agents"). Prefer
  shader-constant or vertex-colour changes; new geometry needs `detail()` / `farOnly()` LOD thinking (docs/perf/building_lod.md).
- Report the triangle and draw-call change (the artReview table, or `node tools/perf/abCompare.mjs` for whole-map
  vertex counts) and run `npx tsc --noEmit && npm run build && npm test`. Watch the tests HANDOFF lists
  (people scale `animatedMinY`, dark-lot emissive, picking).
- Record the change and its reasoning in the matching `docs/art-direction/` or `docs/features/` note and in the
  HANDOFF Status log.
