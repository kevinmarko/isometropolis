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
- `npm test` runs the full suite with `--testTimeout=15000`, at most 4 workers and never more than the CPUs (`MAX_WORKERS` in `vitest.config.ts`). It takes about 120–130 s on 4 cores. `npm run test:fast` skips `HEAVY_TESTS` and is what CI runs.
- Heavy tests and timeouts (fixed 2026-11-25; it used to fail intermittently on 4-core machines):
  - Heavy tests get their own timeout instead of a raised global one. `perfBudget.test.ts > measures` builds every showcase chunk (~11 s alone: ~7 s vegetation, ~2 s terrain) and uses `it(..., 90_000)`. Do the same for any new test that takes more than ~5 s alone.
  - `src/test/vitestSetup.ts` (loaded via `test.setupFiles` in `vitest.config.ts`, inherited by both projects) waits for one `setImmediate` after every test. Without it, files full of synchronous tests starve the worker's event loop, and vitest's fixed 60 s worker RPC timeout fires as an unhandled `[vitest-worker]: Timeout calling "onTaskUpdate"` error. `npm test` then exits 1 even though every test passed. Do not remove it.
  - Options that were considered and not used: `teardownTimeout` only affects closing the worker pool, not this RPC. Fewer workers (the `MAX_WORKERS` cap) only makes the error less frequent: it reproduces with one worker on an idle machine. The RPC timeout has no config option.
  - Limit: one synchronous test that runs more than 60 s still trips the RPC timeout. Keep heavy tests well under that, or split them.
- For targeted runs, `npx vitest run <file>` uses the same setup file. Add `--testTimeout=60000` if other heavy tests time out on a slow machine.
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
- 2026-11-25 (AD5 round 2): more homes (bungalow, Mediterranean, semi-detached duplex, modern box-stack and shed-roof), shops (high-street shop row, corner cafe/pub with terrace) and offices (Streamline Moderne rounded corner, terracotta-fin office); townhouse palettes chosen per street block. Scene triangles near +0.1% vs main. 578/578 tests pass with --testTimeout=60000. See docs/features/building-variety.md.
- 2026-11-25 (AD5 round 3): civic/landmark alternatives in new `buildings/civicVariants.ts`, routed per lot in registry.ts (civic.ts/landmarks.ts untouched so AD6 PR #5 merges cleanly): football ground, Beaux-Arts opera, geodesic biomes, Tudor manor, glass metro pavilion, bus garage, bandshell. ~50% of lots keep the original design. 579/579 tests pass with --testTimeout=60000; triangles flat vs main. See docs/features/building-variety.md.
- 2026-11-25 (AD5 round 4): homes (Queen Anne, gambrel, A-frame, crow-stepped townhouse gables), first villa variants (Prairie, Modernist + pool), shops (chrome diner, strip mall, iron-and-glass market hall = first market variant), offices (Art Deco setback, Brutalist, Chicago school with ghost sign). New kit helpers gambrelRoof / steppedGable / gardenPool. 680/680 tests pass with plain `npm test` after merging main (#8, #10); whole-map triangles flat. PR #7 merged before this round was pushed, so it ships in its own PR. See docs/features/building-variety.md.
- 2026-11-25 (AD5 round 5): industrial and port alternatives in new `buildings/industrialVariants.ts`, routed per lot in registry.ts (industrial.ts only exports `isOpenWaterSide` / `mooredBoat`): brick textile mill and concrete daylight factory (factory), distribution centre, bonded dock warehouse and tank farm (warehouse), Quonset hut workshop, maltings (granary), working quay with transit shed, rail spur and crane (port quay). Each type keeps its base design on part of its lots. Scene triangles flat (near +0.1k, far +0.3k). New heavy test `industrialVariety.test.ts`. 682/682 tests pass. See docs/features/building-variety.md.
- 2026-11-25 (CI): `.github/workflows/ci.yml` runs `npm ci`, `npm run build` (tsc + vite) and `npm run test:fast` on every PR and on pushes to main (Node 22, ~1 min). The full `npm test` is still run by hand before merging big changes.
- 2026-11-25 (AD6 civic/waterfront): 2–3 designs per civic type (town hall, fire, police, hospital, school, university, library=academy, temple=shrine via `civicVariant`), C1 station glass/ribs, marina docks (leisure waterfronts), continuous rip-rap toe + hill outcrops/scree, 2 traced hill streams with cascades (decoration only, picking exact), V1 lamps/shelters, R2 warm highway deck; 3 whole-map tests got explicit 60 s timeouts (baseline already timed out on 4 cores). See docs/features/civic-waterfront.md. 578 tests pass.
- 2026-11-25 (civic/landmarks/highways): 7 new buildables: courthouse (precinct-grade safety), post office, 2×2 museum, shore-only lighthouse, 2×2 cathedral (faith), Sky Needle, motorway service plaza (Gold from adjacent highway traffic, cap 6); El-Hwy decks at the map edge now open regional motorway links; models in render3d/buildings/civicExpansion.ts. Save list appended (no reorder). See docs/features/civic-landmarks-highways.md.
- 2026-11-25 (test-suite stability): `npm test` intermittently exited 1 with "[vitest-worker]: Timeout calling onTaskUpdate" even when every test passed. Cause: between tests vitest only yields microtasks, so long files of synchronous tests never let the worker read RPC replies (e2e_expansion blocked its worker 108 s straight, render3d_e2e_matrix 59 s, vs a 60 s RPC timeout). Fix: global setup `src/__tests__/support/yieldBetweenTests.ts` yields one real event-loop turn after every test (longest blocked stretch now ~15 s, total time unchanged). Also the three whole-map chunk builds (perfBudget, render3d_e2e_matrix Tier 4, render3d tier-5 T5-07; 12-15.6 s under load vs the 15 s limit) use `WHOLE_MAP_BUILD_TIMEOUT_MS` = 60 s (`support/timeouts.ts`; AD6 had given the same three tests 60 s literals in parallel, now one shared constant). 609 tests pass, `npm test` exit 0 twice in a row.
- 2026-11-25 (CI full suite): `.github/workflows/ci.yml` gains a parallel "Full test suite" job running `npm test` (all tests incl. HEAVY_TESTS, ~8-10 min on the 2-vCPU runner) next to "Build and fast tests". The default per-test timeout moved from the `--testTimeout=15000` flag in package.json into vitest.config.ts (`TEST_TIMEOUT_MS` env, default 15 s, so local `npm test` is unchanged); the CI full job sets 45 s because the runner is ~2.2x slower per test. Explicit per-test timeouts are not scaled by it, so T5-01 (whole-showcase mesh, ~5 s local, ~12 s on CI vs a hard 15 s) moved to `WHOLE_MAP_BUILD_TIMEOUT_MS`. 677 tests pass locally (default) and pinned to 2 CPUs with TEST_TIMEOUT_MS=45000 (3m56). Also consolidates the two parallel RPC-starvation fixes (PR #10 `src/test/vitestSetup.ts`, PR #12 `support/yieldBetweenTests.ts`): main had two `setupFiles` keys in one object literal (the second silently won; vitest.config.ts is outside tsc's `include`), so the hook is now only `src/test/vitestSetup.ts`, with a second setImmediate hop and the native setImmediate captured at load (a test leaving `vi.useFakeTimers()` on made the old hook time out after 10 s).
- 2026-11-25 (AD8 round 2): role and era unit models. Musketeer, rifleman, cannon and steam ironclad from Age IV; dedicated sapper, ranger (hawk), paladin (white horse, holy standard) and raider (horned barbarian) via `resolveUnitArch()` in dynamic/pedestrians.ts. 8 new ArchetypeIds (43 total), 246–516 tris each. See docs/features/military-units.md. 613 tests pass.
- 2026-11-25 (AD8 round 3): Ages I–II unit kits via the `ERA_KIT` table in dynamic/pedestrians.ts. Age I: tribesman, hunter (wolf hood), chariot, ram, outrigger canoe. Age II: hoplite, bowman (Phrygian cap), chariot, ballista, trireme. Age III keeps the medieval models. 9 new ArchetypeIds (52 total), 324–660 tris. `addHorse()` was extracted from the knight builder; all 43 older models are byte-identical (hash check). See docs/features/military-units.md. 635 tests pass.
- 2026-11-25 (AD8 round 4): Age IV hussar completes the gunpowder kit; Age V gets its own ASTRAL_KIT (celestial with halo, starbow with a bow of light, pegasus, hover solar cannon, star dreadnought with solar fins), matching the game's Age V unit names and marble/gold/violet palette. 6 new ArchetypeIds (58 total), 266–544 tris; the 52 older models are byte-identical. See docs/features/military-units.md. 682 tests pass.
- 2026-11-25 (AD8 round 5): Age IV redesigned as near-future to match the game's own names (Aegis Vanguard, Pulse Artillery, Aegis Cruiser): vanguard (aegis shield), marksman (rail rifle), interceptor (hover bike), pulse_artillery (tracked), aegis_cruiser (helipad, radar dome). The musket kit and hussar are retired (in git history: bf21956, e60ac09). Still 58 ArchetypeIds; the 48 kept models are byte-identical. See docs/features/military-units.md. 683 tests pass.
- 2026-11-25 (AD8 round 6): dedicated Age I cavalry `tribal_rider` (bareback rider on a dun pony; realm chevrons painted on the horse, long realm blanket). The chariot is now Age II only. 59 ArchetypeIds; the 58 earlier models are byte-identical. 683 tests pass.
- 2026-11-25 (CI actions on Node 24): `.github/workflows/ci.yml` uses `actions/checkout@v7` and `actions/setup-node@v7` (were v4, Node 20 runtime, deprecated by GitHub: runs showed "Node.js 20 is deprecated ... forced to run on Node.js 24"). v5+ run on node24 (checked each tag's action.yml). Breaking changes v5-v7 checked against this workflow: none apply (explicit `cache: npm` kept; no `pull_request_target`, `registry-url` or `always-auth`).
- 2026-11-25 (CI full suite skips drafts): the "Full test suite" job now has `if: github.event_name != 'pull_request' || !github.event.pull_request.draft` and `pull_request` also triggers on `ready_for_review`, so draft PRs get only "Build and fast tests" (~2.5 min) and the full suite runs on non-draft PRs, when a draft is marked ready, on pushes to main and on manual runs. Saves ~7.5 runner-minutes per push to a draft.
- 2026-11-25 (ux-tooling review fixes): 9 code-review findings fixed (see docs/features/ux-tooling.md, "second review pass"): mid-swing picks use the drawn frame's camera (were up to 5 tiles off), panning no longer starves the tint build, no stale tint on re-enable, wheel/key input snaps the swing, follow cam uses the previous frame's dt, tint heights cached across rebuilds (land value 56 -> 10 ms; new `TerrainMeshCache.geoVersion`), memoised ray pick, step clamp, visual-regress refuses unfrozen builds. 701 tests pass.
- 2026-11-25 (AD8 round 7): monster era variants. One palette-driven body per monster; Ages I–II primal (wyrm, earth titan with a tree, leviathan), Age IV machine (sky drake, iron colossus, abyssal kraken), Age V astral (star wyrm, crystal titan, void kraken). God-power monsters now take the summoner's era instead of a hardcoded Age IV (display-only; sim/elements.ts). 68 ArchetypeIds; the 59 earlier models are byte-identical. See docs/features/military-units.md. 696 tests pass.
- 2026-11-25 (AI highways/landmarks, lighthouse beam): AI civs (not the player) build straight elevated expressway bypasses (Age III+ congested, always at IV; 1–2 per civ) with 2 ramps per end and BFS-planned link roads, importing missing stone at 5 Gold (sim/highwayBuild.ts, shared El-Hwy stamping with the player decree). AI now also builds the lighthouse, cathedral, museum, service plaza and Sky Needle (2×2 footprints stamped like the decree). Lit Age II+ lighthouses sweep a rotating beam (render3d/dynamic/lighthouseBeams.ts, 1 draw call). See docs/features/civic-landmarks-highways.md "Round 2".
- 2026-11-25 (AI highway bends/interchanges, beam occlusion): AI bypasses may take one 90° bend (L corridor; the 2×2 corner renders as the swept elbow), Age IV+ AI civs add one 4×4 cloverleaf per bypass where it crosses a street (sim/highwayBuild.ts findInterchangeSite), and lighthouse beams are shortened where terrain rises above the lantern (clearLength). See docs/features/civic-landmarks-highways.md "Round 3".
- 2026-11-25 (AI competition): computer civs grow ~3–4× faster (plan every tick, population-scaled wishlist chooseAiBuild, Gold imports, up to 5 towns, per-civ army caps; world unit cap now counts civ units only; AI_GROWTH_CFG in sim/civAi.ts), build tension and fight real wars (declare, march a field army to your town hall, assault, sue for peace or vassalise; sim/aiRivalry.ts, AI_RIVALRY_CFG), and the chronicle/Gazette reports era/wonder races, overtakes, new towns and standings every 40 ticks (sim/rivalNews.ts). Late tick ~250 ms (was ~174). See docs/features/ai-competition.md.
