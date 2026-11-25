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
- 2026-11-25, in progress: backlog build-out with 7 parallel agents (everything in IMPROVEMENT_IDEAS.md except the cinematic camera). Each one documents its work in docs/features/<task>.md.
  - weather-sky: rain and snow, wet roads, snow on roofs, fog, cloud shadows, seasonal grade.
  - night-lights: window schedules, headlights, lamp pools, bridge lights, floodlights.
  - water-shore: foam, shallows gradient, reflections.
  - city-life: birds, boats, trains, construction animation, parks.
  - buildings-districts (Opus): districts, new archetypes, rip-rap, boulders, streams, empty lots.
  - perf-internals (Opus): tree and terrain LOD, culling, shadows, instancing, worker design, budget test.
  - ux-tooling: smooth rotation, time slider, 3D overlays, click inspection, onboarding, test:fast, visual regression, building guide.
  - Deferred until all 7 finish: split renderer3d.ts into modules.
- 2026-11-25 (night-lights): per-window light schedules in the emissive/glass shader (`uHour`, `windowOffFraction`), lit suspension cables, landmark floodlights (Grand Central, Opera). See `docs/features/night-lights.md`.
- 2026-11-25 (water-shore): lapping foam band, sand-to-turquoise shallows and fake vertex-colour building reflections in water3d.ts + `render3d/water/shoreReflect.ts`; no new draw calls or triangles. See `docs/features/water-shore.md`.
- 2026-11-25 (city life): gulls, sailboats/kayaks (dynamic/birds.ts, boats.ts), low-rise construction cranes, park paths/playground/picnic; trains already existed. About +5 draw calls, <3k triangles. See `docs/features/city-life.md`.
- 2026-11-25 (weather-sky): rain/snow particles, wet roads, shader snow cover, cloud shadows, dawn fog banks, seasonal grade (fx/weather3d.ts, driven by sim weather + season; debug via window.__wx). See docs/features/weather-sky.md.
- 2026-11-25 checkpoint: the session crashed with 3 agents unfinished.
  - Done: night-lights, water-shore, city-life, weather-sky.
  - Partial (no feature doc yet): buildings-districts (district palettes, archetypes.ts/districtStyle.ts, stadium roof), perf-internals (perf/terrainLod.ts, sceneBudget.ts, perfFlags.ts, vegetation changes, perfBudget.test.ts), ux-tooling (time slider, cameraTween, overlays3d, dynamicPicker, inspectHighlight, ui/tour.ts).
  - Fixed at checkpoint: an undeclared glass batch `g` in buildStadium; birds/boats ignored cullR=0.
  - 574 tests pass.
- 2026-11-25 (AD8 military units): soldier/archer/mage/cavalry/siege/warship/dragon/behemoth/kraken rebuilt in new `dynamic/militaryModels.ts` (models.ts only imports + registers), realm colour on surcoats/cloaks/robes/caparisons/sails/flags, trebuchet + oared galley, sail/oar/counterweight/horse-nod animation, arcane emissive band (`aEmis > 4.5`) in dynamic/materials.ts; 288–476 tris per model (was 108–276). See docs/features/military-units.md. 574 tests pass.
- 2026-11-25 (AD5 building variety): new everyday archetypes (Parisian mansard block, mixed-use corner shop-house with turret / old-town portici, mid-rise ribbon office, glass podium + stepped tower), house types (jettied, cross-gable, foursquare), townhouse per-unit roofs / bays / balconies / pastel rows / corner shops, per-unit shopfront colourways, port barrel shed + loft penthouse, and 3D empty lots (gravel / grass, fence, sale board) replacing the 2D zone pad in 3D (one-line change in sprites.ts `drawZonePad`, UX-owned). Mid-rise variants take density <= 2 lots only. Scene triangles flat (near +0.1k, far -2.1k). See docs/features/building-variety.md and docs/art-direction/ad5_building_variety.md.
- 2026-11-25 (ad7 people): civilians get 8 per-instance looks per mesh (skin/hair/look packed into the instance tint, hidden props collapse in the shader + new shadow depth material), new v2 civilian figure (`addHumanoidBase` with `looks`; classic figure kept unchanged and exported for compatibility; AD8's militaryModels.ts no longer uses it), crowds with groups, bench/picnic/quay sitters, shopfront chatters, dog walkers, strollers, playground kids, rain umbrellas; people cull radius trimmed + per-frame budget (dynamic tris +22k..+42k per bookmark). See docs/features/people.md and docs/art-direction/ad7_people.md. 582 tests pass (after merging AD5 + AD8).
- 2026-11-25 (ux-tooling, branch callingallships/compassionate-knuth-mle4bg): verified and fixed the partial features (mid-rotation picking via the swung camera's ray, no first-frame jump, click-to-follow aliasing bug, ambient pools unclickable, overlay rebuild rate-limit); added `npm run test:fast` (vitest fast/heavy projects, ~12 s), `tools/visual-regress.mjs` (+ shared `tools/captureLib.mjs`; capture.mjs now also runs on Linux), `docs/guides/adding-a-building.md` and uxTooling.test.ts. See docs/features/ux-tooling.md. 600 tests pass.
- 2026-11-25 (CI): `.github/workflows/ci.yml` runs `npm ci`, `npm run build` (tsc + vite) and `npm run test:fast` on every PR and on pushes to main (Node 22, ~1 min). The full `npm test` is still run by hand before merging big changes.
- 2026-11-25 (AD6 civic/waterfront): 2–3 designs per civic type (town hall, fire, police, hospital, school, university, library=academy, temple=shrine via `civicVariant`), C1 station glass/ribs, marina docks (leisure waterfronts), continuous rip-rap toe + hill outcrops/scree, 2 traced hill streams with cascades (decoration only, picking exact), V1 lamps/shelters, R2 warm highway deck; 3 whole-map tests got explicit 60 s timeouts (baseline already timed out on 4 cores). See docs/features/civic-waterfront.md. 578 tests pass.
- 2026-11-25 (civic/landmarks/highways): 7 new buildables: courthouse (precinct-grade safety), post office, 2×2 museum, shore-only lighthouse, 2×2 cathedral (faith), Sky Needle, motorway service plaza (Gold from adjacent highway traffic, cap 6); El-Hwy decks at the map edge now open regional motorway links; models in render3d/buildings/civicExpansion.ts. Save list appended (no reorder). See docs/features/civic-landmarks-highways.md.
- 2026-11-25 (AI highways/landmarks, lighthouse beam): AI civs (not the player) build straight elevated expressway bypasses (Age III+ congested, always at IV; 1–2 per civ) with 2 ramps per end and BFS-planned link roads, importing missing stone at 5 Gold (sim/highwayBuild.ts, shared El-Hwy stamping with the player decree). AI now also builds the lighthouse, cathedral, museum, service plaza and Sky Needle (2×2 footprints stamped like the decree). Lit Age II+ lighthouses sweep a rotating beam (render3d/dynamic/lighthouseBeams.ts, 1 draw call). See docs/features/civic-landmarks-highways.md "Round 2".
- 2026-11-25 (AI highway bends/interchanges, beam occlusion): AI bypasses may take one 90° bend (L corridor; the 2×2 corner renders as the swept elbow), Age IV+ AI civs add one 4×4 cloverleaf per bypass where it crosses a street (sim/highwayBuild.ts findInterchangeSite), and lighthouse beams are shortened where terrain rises above the lantern (clearLength). See docs/features/civic-landmarks-highways.md "Round 3".
- 2026-11-25 (AI competition): computer civs grow ~3–4× faster (plan every tick, population-scaled wishlist chooseAiBuild, Gold imports, up to 5 towns, per-civ army caps; world unit cap now counts civ units only; AI_GROWTH_CFG in sim/civAi.ts), build tension and fight real wars (declare, march a field army to your town hall, assault, sue for peace or vassalise; sim/aiRivalry.ts, AI_RIVALRY_CFG), and the chronicle/Gazette reports era/wonder races, overtakes, new towns and standings every 40 ticks (sim/rivalNews.ts). Late tick ~250 ms (was ~174). See docs/features/ai-competition.md.
