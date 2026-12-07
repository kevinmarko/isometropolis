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
1. **Readability:** do massing, roads and districts read at a glance? Is the silhouette clear across every building family (RCI modular blocks, all 8 world architectural styles, real-world looks in `realWorld/`, nightlife/casinos, commercial & industrial parks in `businesses.ts` / `commercialIndustrialVariants.ts`, and parks/zoo/theme parks in `parksAndAttractions.ts`)?
2. **Value structure:** lit vs shaded faces, darks vs lights. Flat midday light and blown-out additive effects are the usual failures. Lift very dark obsidian/charcoal/bronze facades above ~22% luminance (with bright eave/trim accents on dark timber roofs) so lit and shaded planes separate clearly.
3. **Frequency & anti-clustering:** variation should come at several scales. Per-object randomness alone turns into speckle at wide zoom (5 px trees); add low-frequency per-area variation (see `forestStand` in `vegetation3d.ts`). Conversely, **check for repeat-building clustering**: neighboring lots in residential blocks, commercial strips, industrial parks, and painted world-style districts should not show identical building silhouettes side-by-side (`spatialVariety.ts` stratified lattice picking + `civAi.ts` neighbor diversity damping). Confirm the full 500+ building catalog actually reaches organic (`auto_era`) zones instead of letting one or two variants monopolize a zone.
4. **Colour & shader emissive bands:** saturation clipping, palette harmony, night temperature mix (warm sodium vs cool LED).
   - Powered lots keep `lot.lit > 0` 24/7; night glow is driven by `uNight` in the shader. Check that powered buildings do **not** show baked yellow/cream "lit" windows in broad daylight (`dayGlassTint` / `mix <= 0.16` in `f.b.g`, both lit and unlit glass panes in `f.b.g`).
   - Verify windows and props sit inside `materials3d.ts`'s real emissive bands: **`0.12–0.228`** = Office window schedule (cool LED + warm neutral), **`0.23–0.88`** = Residential window schedule (warm sodium), **`0.90–2.0`** = **Neon signs & beacons ONLY** (7 Hz flicker + dropouts; never tag building windows here), **`2.5+`** = steady architectural accents / clock dials / park lanterns / fountain basins (no flicker).
   - Unpowered, road-cut, abandoned, or boarded lots must emit **zero** emissive.
5. **Life, ground treatment & 5th facade** only after the above:
   - Articulate the 5th facade (rooftops, parapets, mechanical penthouses, HVAC, skylights, sawtooth monitors, framed green roofs with crisp bright parapets that don't camouflage into grass) and clean D1 (`~0.22–0.42`) → D2 (`~0.45–0.74`) → D3 (`~1.15–2.15`) density height separation.
   - Check ground & yard fidelity: later-era service buildings (including their `realWorld/` looks) keep yard markings (fire apron & keep-clear lines, police patrol bays, hospital emergency lane); commercial & industrial parks show loading docks, canopies, forecourts, tanks, containers, or landscaped campuses rather than bare pads.
   - Check nightlife, casinos & weather: casino spotlights read as soft beams (`f.b.beam`), GPU LED walls use `lcdEmisTag(row, col)`, snow and rain settle cleanly on floodlit buildings, and roof/trim faces have zero coplanar z-fighting (`coplanarProbe.ts`).

Night-shot check: always confirm the HUD clock reads true night (**22:00–02:00**, `uNight = 1.0`), not dusk (`~17:30`), before signing off on night lighting, window temperature mix, or focal hierarchy.
Wide-shot check: inspect `wide` (`zoom 0.55–0.60`) specifically for curtain-wall stipple/moiré and confirm towers and detailed park/industrial props simplify cleanly into `lodFar` (gridded curtain-wall mullions in `lodNear`, 1-quad ribbons in `lodFar`).

Caveat to state when reporting: SwiftShader renders the look faithfully but flatter and slower than a real GPU.
Frame time comes from `npm run perf:bench` on the user's Mac (see /perf-profile), not from these captures.

## 4. Implement within the architecture

- Keep the merged vertex-colour chunk batches; no per-object meshes (HANDOFF "Rules for agents"). Prefer shader-constant or vertex-colour changes; new geometry needs `detail()` / `farOnly()` LOD thinking (`docs/perf/building_lod.md`) and `clutter: false` on `windowedBlock` whenever adding custom rooftop decks/gardens.
- Keep all building randomness deterministic from `lot.r(salt)` / `spatialVariety.ts` (`stratifiedIndex`) — never `Math.random()`, and keep renderer/inspector descriptors (`describeRealWorldBuilding`, `describeExplicitWorldStyleBuilding`) 100% aligned.
- Report the triangle and draw-call change (the artReview table, or `node tools/perf/abCompare.mjs` for whole-map vertex counts) and run `npx tsc --noEmit && npm run build && npm test` (at most `--maxWorkers=2`). Watch the tests HANDOFF lists (people scale `animatedMinY`, dark-lot emissive, z-fight guards T5-01/T5-25, `coplanarProbe.ts`, picking).
- Record the change and its reasoning in the matching `docs/art-direction/` or `docs/features/` note and in the HANDOFF Status log.
