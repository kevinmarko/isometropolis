# HANDOVER — M8 3D Graphics Overhaul (Isometropolis)

> Read this first if you are picking up this work. It is kept up to date as work proceeds.
> Last updated: 2026-11-24T20:12:00Z (M8.1–M8.6 & 192×192 map expansion complete).

## User decisions (approved)
- **Option A**: build a real 3D renderer (Three.js, WebGL2) that matches the 4 reference images in `refs/` (`ref1_coastal_city.jpg`, `ref2_road_tiles.jpg`, `ref3_highways_bridges.jpg`, `ref4_night_station.jpg`).
- ~~Keep the classic Canvas2D renderer as a selectable fallback~~ — **superseded**: the classic 2D city renderer and its toggle were removed; the city is 3D only, and without WebGL2 the page says so instead of drawing.
- **Keep underground cutaway on the classic 2D renderer** (`\`, hiding `#city-canvas-3d` and rendering via `renderUndergroundView`).
- **Seasons disabled (Summer-only lock)**: `Renderer3D` hard-codes `season = 'Summer'` (`src/render3d/renderer3d.ts`), and the 2D overlay skips seasonal motes while leaving simulation season state untouched.
- **Reshape & center the showcase starting city** (`src/sim/showcaseCity.ts`, *New Simtropolis Bay*, shifted by `SHOWCASE_OFFSET = 32` inside the expanded `192×192` world, capital `{ x: 84, y: 94 }`) to mirror `ref1_coastal_city.jpg`: terraced cliffs top-left, a curved elevated highway sweeping down to a suspension bridge, a port on the right, and a brick downtown with a domed City Hall on the coast.
- **Startup dilemma popup suppression (Feature #16)**: pre-seed `resolvedDilemmaIds` (`'worlds_fair'`, `'grand_festival'`, `'merchant_armada'`) in `createShowcaseMetropolis()`, bump `STORAGE_KEY` to `'isometropolis_autosave_v9'`, and keep `maybeOpenPendingDilemma()` non-blocking so dilemmas wait quietly under the `Oracles` badge/dialog instead of auto-opening modal popups at startup.
- **50% larger maps (`192×192`)**: increased `MAP_SIZE` from `128` to `192` (`36,864` tiles, `12×12 = 144` chunks of `16×16`), lowered `MIN_ZOOM` to `0.20` for full-island overview, scaled `mapGen`/`scenarios`/`transit` A* cap, and preserved automatic centered migration of legacy `84×84` and `128×128` saves.
- Full plan: `graphics_overhaul_plan.md` (same folder).

## Project facts
- Project: `/Users/kevinlee/.gemini/antigravity/scratch/isometropolis` (not a git repo; `rg` is not installed, use `grep -rnE`).
- Dev server: `npm run dev` → **http://127.0.0.1:5189/** only (enforced by automated tests).
- Verify with `npx tsc --noEmit && npm run build && npm test`. Stop any running Vite/Chromium on `5189` first so Vitest workers do not contend for resources (`package.json` runs `vitest run --maxWorkers=4 --testTimeout=15000`).
- Final test suite: **14 test files, 514 tests passing** — including `render3d_core.test.ts`, `render3d_e2e_matrix.test.ts`, `render3d_tier5_adversarial.test.ts`, `snapshotV7Migration.test.ts`, plus the 10 existing simulation, expansion, road, and graphics suites (including `128×128 -> 192×192` save expansion).
- `three@0.170.0` and `@types/three@0.170.0` are installed.
- Map is 192×192 (12×12 = 144 chunks of 16×16 tiles, 36,864 total tiles). Tile struct: `src/types.ts` (`Tile`, `StructureType` with 74 values, `RoadStyle` with 10 values, `BridgeKind` with 6 values, `elevatedDeck`, `tunnelTube`, `multiTileOrigin`/`multiTileSize`). `isMultiTilePrimary`, `getMultiTileSize` are in `src/sim/constants.ts`.
- Main loop: `src/main.ts` `tick()` calls `Renderer3D.render3D(...)` and `renderWorld(ctx, state, cam, vw, vh, interaction)` (the 2D overlay layer) from `src/render/sprites.ts`.
- Debug hooks: `window.__isoDebug` (`getState`, `cam`, `focusTile`, `setDayTime`, `setUnderground`, `setRenderer3D` (now a no-op), `setQuality3D`, `stats3D`, `r3d`, `shotMode`, `loadShowcase`).

## Core architecture decision (IMPORTANT)
**The 3D orthographic camera reproduces the existing 2:1 isometric projection pixel-for-pixel.** All existing input code therefore keeps working unchanged: `screenToTileElevated` picking, drag tools, minimap, follow-cam, and `cam {x,y,zoom,rotation}`. The 2D canvas stays layered **on top** as a transparent overlay for UI: hover, previews, ghosts, tooltips, overlay tints, labels and effects.

Math:
- World axes: `X = tile x`, `Z = tile y` (tile `(tx,ty)` occupies `[tx,tx+1]×[ty,ty+1]`), `Y` = up.
- Pixel scale `S = 24·√2 ≈ 33.94 px` per world unit at zoom 1. Vertical: 1 unit → `cos30°·S ≈ 29.39 px`, so **1 elevation level (10 px) = 0.3402 units** (`ELEV_UNIT`).
- Camera: yaw 45°, pitch 30° down (exact 2:1 dimetric). For rotation r, the "toward camera" ground direction in world (dX,dZ) is r0 (1,1), r1 (1,-1), r2 (-1,-1), r3 (-1,1). Up vector is (0,1,0).
- Screen center → look target: `a = cam.x/24`, `b = cam.y/12`, `rx = (a+b)/2`, `ry = (b-a)/2` (continuous view-grid coords at Y=0). Unrotate continuous coords with M = MAP_SIZE: r0 `X=rx, Z=ry`; r1 `X=ry, Z=M-rx`; r2 `X=M-rx, Z=M-ry`; r3 `X=M-ry, Z=rx`.
- Ortho frustum half-width = `vw/2/(zoom·S)`, half-height = `vh/2/(zoom·S)`.

## Implemented file layout

### `src/render3d/` (WebGL2 Three.js Renderer)
| File / Directory | Purpose | Status |
|---|---|---|
| `coords3d.ts` | Shared constants (`ELEV_UNIT`, `FLOOR_H`, `ROAD_LIFT`, `HIGHWAY_DECK_H`, `BRIDGE_DECK_Y`, `WATER_Y`) and `groundHeightAt` / `tileBaseY` helpers | Complete |
| `geoKit.ts` | `GeoBatch` flat-shaded vertex-colour batcher (`aEmis` night glow channel, `ribbon`, `wallAlong`, primitives) | Complete |
| `materials3d.ts` | Shared PBR/terrain/emissive/glass/metal materials, `uNight` & `uTime` uniforms (`setMaterialsNightFactor`, `setMaterialsTime`) | Complete |
| `chunkTypes.ts` | Chunk builder contract (`ChunkBatches`: `solid`, `emissive`, `glass`, `metal`, `ground`, `water`) | Complete |
| `isoCamera.ts` | Exact 2:1 orthographic camera sync (`syncIsoCamera`, `towardCameraDir`, `viewGridToWorld`, `worldToViewGrid`, `cameraLookTarget`) | Complete |
| `renderer3d.ts` | `Renderer3D`: WebGL2 context, texel-snapped directional sun/hemisphere lights, GTAO + `UnrealBloomPass` + ACES post-FX, quality tiers (`low`/`medium`/`high`), `tileSig`/`computeChunkSignature` dirty tracking w/ 1-tile halo, time-sliced `stepPendingJob`, Summer-only lock (`season = 'Summer'`) | Complete |
| `terrain3d.ts` | Terraced heightfield, stratified limestone cliffs, beaches, seawalls, diorama edge skirts (`EDGE_BOTTOM = -1.1`) | Complete |
| `water3d.ts` | Depth-banded water shader (`WATER_Y = -0.02`) with shoreline depth bands & animated ripples | Complete |
| `vegetation3d.ts` | Broadleaf/conifer trees, forest clusters, and park foliage | Complete |
| `roads3d.ts` + `src/render3d/roads/` | `bridges.ts`, `elevated.ts`, `splines.ts`, `surfaceRoads.ts`, `tunnelsRail.ts`: all 10 `RoadStyle` spline roads, `roundabout`, `toll_booth`, `pedestrian_street`, `canal`, 6 `BridgeKind`s + `rail_bridge`, 2-wide elevated highways/ramps, 4×4 cloverleaf (`highway_interchange`), twin-bore cliff tunnel portals, `rail_track` & `el_rail` viaducts | Complete |
| `buildings3d.ts` + `src/render3d/buildings/` | `kit.ts`, `modular.ts`, `civic.ts`, `industrial.ts`, `landmarks.ts`, `wonders.ts`, `registry.ts`: district/era/density modular kits, construction & abandoned variants, ~12+ hero landmarks (`town_hall`, `grand_central`, `cargo_seaport`, `ferry_terminal`, `stadium`, `opera_house`, `botanical_dome`, `power_plant`, `mayors_manor`, 4 Mega-Wonders), full 74 `StructureType` coverage (0 box stubs) | Complete |
| `dynamic3d.ts` + `src/render3d/dynamic/` | `materials.ts`, `models.ts`, `paths.ts`, `traffic.ts`, `trails.ts`, `transit.ts`, `types.ts`, `wakes.ts`: instanced vehicles, buses, trams, 3-car trains, ferries, cargo ships, sailboats, V-wakes, night headlights/taillights & golden-amber light trails | Complete |

### `src/render/` (2D Overlay, Minimap, Camera, Fallback & Underground)
| File | Role in 3D / Fallback Architecture | Status |
|---|---|---|
| `sprites.ts` | `overlayOnly` (`oo`) mode: transparent UI overlay (`zone pads`, previews, ghosts, hover, tooltips, badges, labels), `drawUnitAgent` gating when 3D active, seasonal snow mote suppression under `overlayOnly`, plus full classic Canvas2D fallback | Complete |
| `minimap.ts` | 13 `OverlayMode`s with tick-aware sim-overlay pixel cache (`traffic`, `utilities`, `land_value`, `noise`, `threats`, `civic`) and pointer click/drag wired to 3D `cam` | Complete |
| `followCam.ts` | `FollowCamController` smoothly tracking moving trains/ships/units synced to 3D camera (`Shift+F`) | Complete |
| `terrainMesh.ts` | `TerrainMeshCache` with selective `tileGeoKey`/`tileWaterKey` invalidation and `screenToTileElevated` elevation lookup | Complete |
| `undergroundRenderer.ts` | Classic 2D underground cutaway (`\`), rendering subway/pipes/tunnels while `#city-canvas-3d` is hidden | Complete |

## Progress log
- [x] Plan approved; Three.js (`three@0.170.0`) installed; handover initialized.
- [x] M8.1 foundation (camera, renderer, `overlayOnly` mode, `Shift+G` toggle, classic 2D fallback).
- [x] M8.2 terrain/water/cliffs/trees & texel-snapped shadow tuning (Summer-only lock).
- [x] M8.3 roads/bridges/highways/cloverleaf/tunnels/rail (`roads3d.ts` + `roads/`) & dynamic instanced vehicles/transit/vessels (`dynamic3d.ts` + `dynamic/`).
- [x] M8.4 procedural buildings/landmarks (`buildings3d.ts` + `buildings/`) & park trees (`vegetation3d.ts`), all 74 `StructureType` values covered with 0 box stubs.
- [x] M8.5 day/night lighting, random warm-amber emissive windows, street-lamp pools, vehicle light trails, GTAO + UnrealBloom + ACES tonemapping.
- [x] M8.6 overlays, classic 2D underground cutaway (`\`), Minimap, Follow-Cam (`Shift+F`), Photo Mode (`Shift+C`), selective `TerrainMeshCache`, time-sliced chunk rebuilds, and 60 fps across Low/Medium/High.
- [x] Showcase city reshape (`src/sim/showcaseCity.ts`, *New Simtropolis Bay*).
- [x] E2E Tier 1–5 automated test suites (`render3d_core.test.ts`, `render3d_e2e_matrix.test.ts`, `render3d_tier5_adversarial.test.ts`, `snapshotV7Migration.test.ts`).
- [x] Feature #16 startup dilemma popup suppression (`isometropolis_autosave_v9`, pre-seeded `resolvedDilemmaIds`, non-blocking `maybeOpenPendingDilemma()` preserving Oracles workflow).
- [x] `192×192` map expansion (+50% per side, `36,864` tiles, `12×12 = 144` chunks, `SHOWCASE_OFFSET = 32`, `MIN_ZOOM = 0.20`).
- [x] Final Verification: clean build + full Vitest suite (`14/14` files, `514/514` tests), live `1440×900` 60 fps benchmarks (`62.0 fps` default zoom / `60.1 fps` zoomed out to `0.25`), interactive checks, and 4 bookmark parity screenshots vs `refs/` + `m8_map192_overview.png`.

## Final Verification Summary

### Automated Build & Test Suite
- **Commands**: `npx tsc --noEmit && npm run build && npm test` (and static legacy-port grep returning `0` matches).
- **Coverage**: **14 test files, 514 tests passing**, including:
  - `src/__tests__/render3d_core.test.ts`
  - `src/__tests__/render3d_e2e_matrix.test.ts`
  - `src/__tests__/render3d_tier5_adversarial.test.ts`
  - `src/__tests__/snapshotV7Migration.test.ts`
  - Plus the 10 existing simulation, expansion, road, and graphics suites (including `84×84 -> 192×192` and `128×128 -> 192×192` save migration).

### Live `1440×900` 60 FPS Benchmarks (`http://127.0.0.1:5189/`)
Verified by Chromium Challenger (`challenger_m5_p2_r5_2_v2`) at `focusTile(60, 58, 1.38)`, `dayTime = 0.38`, `cam.rotation = 0`:
- `shotMode(true)` **`low`**: **60.16 fps** (`avgMs: 16.62`, `64` calls, `373,418` triangles)
- `shotMode(true)` **`medium`**: **60.10 fps** (`avgMs: 16.64`, `65` calls, `373,419` triangles)
- `shotMode(true)` **`high`**: **60.12 fps** (`avgMs: 16.63`, `133` calls, `746,841` triangles)
- `shotMode(false)` **`high`**: **59.45–60.12 fps** (`avgMs: 16.63–16.82`, `133–192` calls, `747,257–1,073,699` triangles), `gl.getError() === 0`, `0` console errors, `0` startup `<dialog open>` modals.

### Final Bookmark Parity Screenshots (`/Users/kevinlee/.gemini/antigravity/brain/05180532-de0c-4012-bdc7-f00afa1289ba/`)
- `m8_final_bm1_coast.png` — Coastal panorama (`(64, 61, 1.38)`, `dayTime = 0.38`) vs `refs/ref1_coastal_city.jpg`
- `m8_final_bm2_roads.png` — Road styles & roundabout (`(57, 57, 1.65)`, `dayTime = 0.38`) vs `refs/ref2_road_tiles.jpg`
- `m8_final_bm3_cloverleaf.png` — Cloverleaf, twin tunnel portals & bridges (`(70, 52, 1.2)`, `dayTime = 0.38`) vs `refs/ref3_highways_bridges.jpg`
- `m8_final_bm4_night_station.png` — Night Grand Central & viaducts (`(58, 61, 1.5)`, `dayTime = 0.92`) vs `refs/ref4_night_station.jpg`
