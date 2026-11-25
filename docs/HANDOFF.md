# Isometropolis — Agent Handoff

Read this first. It covers how the project works, what has been done and what is open. Update the **Status log** at the bottom when you finish a piece of work.

## Stack
- TypeScript, Vite and three@0.170 (WebGL2). Tests run on vitest.
- The 2D simulation is in `src/sim/`. The 3D renderer is in `src/render3d/`, and the old 2D sprite overlays are in `src/render/`.
- The map is 256x256 (`MAP_SIZE` in `src/types.ts`; it was 288 until 2026-11-25). The showcase city is 128 tiles, centred at `SHOWCASE_OFFSET` = 64 (chunk-aligned). Keep MAP_SIZE so that `(MAP_SIZE-128)/2` is a multiple of 16, or chunk borders cut through buildings. Older saves up to 288² are centre-cropped on load (`LEGACY_MAX_MAP_SIZE`). The showcase city is built by `src/sim/showcaseCity.ts`, which includes `shapeSurroundings()` for the bay, lakes, islets and hills.

## Renderer architecture (src/render3d/)
- **Chunk batches:** the world is split into 16x16-tile chunks. Each chunk builds merged, vertex-coloured `GeoBatch`es (see `geoKit.ts` and `chunkTypes.ts`): ground, solid, emissive, glass, metal, water, treeNear and treeFar.
- **Build pipeline:** chunk meshes are built over several frames in a staged "meshStage" pipeline in `renderer3d.ts`, around lines 1100–1400.
- **Builders:**
  - Terrain: `terrain3d.ts` and `terrainField.ts`. Hills are lifted with `HILL_GAIN=1.5` via `liftRelief`.
  - Buildings: `buildings3d.ts`, which routes to `buildings/registry.ts`, `kit.ts`, `modular.ts`, `industrial.ts`, `civic.ts`, `landmarks.ts` and `wonders.ts`.
  - Roads and bridges: `roads/`.
  - Water: `water3d.ts`. Trees: `vegetation3d.ts`.
  - Moving things: `dynamic/` holds traffic, pedestrians, ships and their materials.
- **Post-FX** (`renderer3d.ts` ~line 940): GTAO at half resolution, then bloom, ACES tone mapping and a custom GradeShader (night tint and golden hour).
- **Triangle counts:** GTAO re-renders the scene, so the `stats3D` triangle count is about 2x the real geometry.
- **Tree LOD:** chunks carry `treeNear` and `treeFar` meshes. Far trees show when `cam.zoom < TREE_LOD_ZOOM (0.75)` (renderer3d ~line 1572). Use this as the pattern for any new LOD.
- **Picking:** `pickTileAtScreen()` in `main.ts` uses `surfaceViewTileCorners()`. Overlays follow the lifted terrain via `overlaySurfaceTransform()` in `src/render/sprites.ts`.

## Verify (must pass before any commit)
```
npx tsc --noEmit && npm run build && npm test
```
- The full suite is 19 files / 552 tests and takes about 100–130 s.
- For targeted runs, add `--testTimeout=60000`, since heavy tests time out under load.
- Tests to watch: `animatedMinY` in the people/models tests (it caps people scale at 1.18), the dark-lot emissive test (nothing may be emissive on unlit lots), and the render3d_core picking test.

## Visual capture
- Start the dev server with preview config `isometropolis-dev` (http://127.0.0.1:5189).
- Capture with `SHOTS="name:x,y,zoom,day,rot;..." node tools/capture.mjs <outDir> <label>`. The tool prints a `stats3D` line with triangle and draw-call counts.
- Default bookmarks:

  | Shot     | x,y     | zoom | day  |
  |----------|---------|------|------|
  | coast    | 116,126 | 1.2  | 0.38 |
  | downtown | 120,120 | 1.65 | 0.38 |
  | bridges  | 132,120 | 1.15 | 0.38 |
  | closeup  | 118,125 | 2.6  | 0.40 |
  | people   | 116,126 | 2.75 | 0.40 |
  | wide     | 128,124 | 0.55 | 0.38 |
  | night    | 116,124 | 1.5  | 0.92 |

  Zoom above about 1.4 clamps.
- Reference art lives in `/Users/kevinlee/.gemini/antigravity/brain/05180532-de0c-4012-bdc7-f00afa1289ba/refs/`.
- Art-direction notes are in `docs/art-direction/`.

## Rules for agents
- Several agents may run at once. Edit only the files your brief owns. Do not run `git checkout`, `reset` or `stash`; revert by hand. Do not commit; the lead commits.
- Put captures in `captures/<your-task>/`. Report before/after `stats3D` numbers.
- Do not reintroduce music (it was removed on purpose).
- Keep the vertex-colour, merged-batch approach. Don't add per-object meshes.

## Status log
- c1e2f9a: Gemini import (288 map, pedestrians, waterfront).
- 44cbe95 / 5e11e5c: graphics rounds 3–4 (buildings, landmarks, water, night, golden dusk, z-fight fixes). Art-director review: `docs/art-direction/ad_round3_review.md`.
- 8490ddd: suspension bridge approach, hero towers, triangle cuts, hill reshaping. All 550 tests pass on it.
- **2026-11-25, in progress:** perf round. One agent works on the GTAO/post-FX cost and another on building LOD. See `docs/perf/` for their notes.
- 2026-11-25 (GTAO perf): GTAO now reuses the main pass depth (`postfx/sharedDepthGtao.ts`), so stats3D triangles/draw calls halved (no scene re-render, ~1 ms AO cost); see `docs/perf/gtao.md`. `r3d().gtaoForce = 'on'|'off'` for A/B.
- 2026-11-25 (building LOD): building detail is split into near-only/far-only ranges packed into the same chunk meshes (`detail()`/`farOnly()` in kit.ts, `BLDG_LOD_ZOOM = 0.65`, no extra draw calls). Far building triangles fall by 48% (210k to 109k); wide stats3D falls 12.7% (781k to 682k) with near views unchanged. See `docs/perf/building_lod.md`. `window.__bldgLod = false` turns it off for A/B. 551 tests pass.
- Improvement backlog: `docs/IMPROVEMENT_IDEAS.md`.
- 2026-11-25: map shrunk from 288² to 256² (about 21% less area, city chunk-aligned). 288² saves are centre-cropped, with a test in bughunt.test.ts. The capture bookmarks moved by −16. All 552 tests pass.
