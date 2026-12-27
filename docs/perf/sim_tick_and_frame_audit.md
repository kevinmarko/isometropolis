# Sim tick and per-frame audit (2026-12-06)

A `/code-review high` pass aimed at bottlenecks, backed by CPU profiles of the showcase city. Tools:
`tools/perf/simTickBench.ts` (macro tick and per-frame step, with tail percentiles),
`tools/perf/cpuprofTop.mjs` (self / inclusive time) and the new `tools/perf/cpuprofSubtree.mjs` (self time counted
only under one function, e.g. `stepWorldTick`, so the per-frame samples do not dilute it).

```bash
node --cpu-prof --cpu-prof-dir=captures/perf node_modules/vite-node/vite-node.mjs tools/perf/simTickBench.ts
node tools/perf/cpuprofSubtree.mjs "$(ls -t captures/perf/*.cpuprofile | head -1)" stepWorldTick 25
```

## The two costs, and which one the player feels

| Phase | When it runs | Cost on the showcase city | What it feels like |
|---|---|---|---|
| `stepRealtime` | every frame | median 1.8-2.2 ms, p99 ~7 ms | a slice of every frame's budget |
| `stepWorldTick` | every 1.35 s at 1x (0.37 s at 3.6x) | median 132-156 ms, p90 ~210 ms, **p99 ~330 ms** | **a frozen main thread**: 8-20 frames in one go, on a steady beat |

The tick is the bigger problem for smoothness, because 150 ms in one frame is a visible stutter, while 2 ms per frame
is invisible. The per-frame step is the one that grows with army size.

## What the profile said

**Per frame** (`stepRealtime` inclusive): `stepMilitaryUnit` 55%, and inside it `findNearestFoe` 38%,
`findNearestTile` 24% (+10% via `resolveTargetStructure`). `stepServiceVehicles` 20%, of which `findNearestTile` is 66%.
Cause: every soldier scanned *all units* every frame (`findNearestFoe`), and fire engines / medic carts / soldiers in
assault stance scanned 3,000-9,400 tiles every frame looking for a fire, plague or hostile building, and nearly always
found none. `findNearestTile` only prunes after its first hit, so a miss walks the whole search square.

**Per tick** (`stepWorldTick` inclusive): `stepCivilizationsTick` 89%, `evaluateCitySystems` 66% (called exactly twice a
tick: once before the AI step and once after, `civAi.ts` ~6132). The remainder is flat: no function is above 9% self
time (`seedEmittersPass` 9%, `trafficAndFieldsPass` 6%, `computeFarStrength` 5%, `recalculateTerritories` 5%,
`stepElementsTick` 3%, ...). The earlier perf rounds already took the single large wins.

## Changed

| Change | Where | Effect |
|---|---|---|
| After an empty scan a unit does not repeat the same-or-smaller scan for 0.15-0.24 s of sim time (foe, hostile structure, coastal structure, plague; fire engines have their own 0.5 s `findStrayFire` search from #119). Only misses are held; the hold is under the engine's largest 0.25 s substep, so tests and callers stepping at that size scan every step exactly as before. **Spawning any unit ends every hold** (`noteUnitSpawned`, called from `WorldState.spawnUnit`), so a new dragon, raider or garrison is noticed on the next step. State is in a `WeakMap` keyed by the unit, so nothing is saved, hashed or copied. | `units.ts` "Idle-poll throttle" | `stepRealtime` 2.47 -> 1.18 ms/frame (profiled, -52%); `stepMilitaryUnit` 1.36 -> 0.33 (-76%); `findNearestFoe` 0.51 -> 0.04 (-92%). Median frame 1.8-2.2 -> 0.63-0.93 ms (0.63-0.82 after adding the spawn rule). These numbers were measured before #119 landed, whose fire-engine search throttle overlaps the fire-engine part of this saving. |
| The AI tick finds every museum and cathedral in **one** whole-map pass and hands the short list to each computer civ's curation (`autoCurateArtifactsInWorld(ctx, id, list)`), instead of every civ rescanning all 65,536 tiles. Same answer: the per-civ owner / progress / primary-tile checks still run on the list. | `civAi.ts`, `tourism.ts` (`collectCuratableLandmarkTiles`) | ~2.5 -> ~1.1 ms per tick (with 5-6 civs; more civs, more saved). Below the VM's tick noise. |

Tests: `idlePollThrottle.test.ts` (fast). A mutation check (throttle disabled) fails exactly the three "held" tests; removing the spawn bump fails the spawn test. The throttle first shipped without the spawn rule and broke two heavy `simulation.test.ts` cases (a dragon / fresh cavalry that must act within a 0.1 s step), which is why the rule exists.
Behaviour change to know about: a soldier or medic cart that found nothing notices plague or an
enemy that *walks into range* up to ~0.24 s later at 60 fps (a newly spawned unit is noticed at once). At the engine's 0.25 s step there is no delay.

## Round 2 (four parallel agents, same day)

| Lead | Outcome |
|---|---|
| Skip the post-AI `evaluateCitySystems` pass (lead 1) and skip `recalculateTerritories` when unchanged (lead 3) | **Not shippable as framed.** Measured on the showcase city: in 40 of 40 ticks the AI step writes `structure`, `multiTileOrigin`, `buildProgress`, `hp` (and civ stockpiles) between the two passes, so a "nothing changed" skip never fires, and a content fingerprint of the map (~2.9 ms) costs about as much as it would save. Instead `recalculateTerritories` was made cheaper with identical output (one typed-array copy of owners in the first loop, then the second loop only visits tiles whose owner changed): 6.9 -> 4.2 ms and 3.2 -> 2.0 ms per call in-process. The tick median moves within noise. `territoryRecalcEquivalence.test.ts` (heavy) keeps the original function as the reference and compares hashes tick by tick. The real fix for the tick is slicing it across frames or the Web Worker tick (needs struct-of-arrays first). |
| `stepElementsTick` timer walk (lead 5) | Flagged-tile list (64 KB bitmap per world, rebuilt by a full walk every 6 macro ticks). **Opt-in** (`setElementsIndexEnabled`), switched on in `main.ts`; tests keep the full walk. 1.8 -> 0.3-0.4 ms median, ~3,000 tiles visited instead of 65,536. Two writers in `civAi.ts` (amphitheater blessing, compost fertility) call `noteElementsTile`. |
| `getRealtimeStructureCensus` (lead 8) | Most walks came from the 0.25 s age bound, not from dirty bumps. `setRealtimeCensusMaxAge(TRUSTED_CENSUS_MAX_AGE_S = 4)`, **opt-in**, on in `main.ts`: signalled changes and macro ticks still re-walk at once, an unsignalled structure write is seen within about one macro tick. Walks 252 -> 85 over 3,200 frames. |
| Tick-end whole-map walks (2026-12-20) | The end of every macro tick walked the map three times: the census (blockades), then `rebuildTradeRoutes` for town halls, ports, airports and market buildings, then `evaluateVictories` for holy sites. The one census walk now also lists airports / market buildings (`tradeSites`) and holy sites (`holySites`) with a single per-tile lookup, `rebuildTradeRoutes` reads them and returns the census, and the tick-end `evaluateVictories(true, census)` reuses it. Showcase city, in-process medians: the tick-end pair 2.5-3.2 ms -> 0.7-1.1 ms (about 3.2-3.9x one census walk -> 1.05x), every other `rebuildTradeRoutes()` call 1.5-2.2 -> 0.7-1.1 ms; the census walk itself is unchanged within noise. Output is bit-identical (serialized world, tiles, units, civs hashed after 30 and 150 ticks, before and after). Not done: the one-off paired callers (load, scenario start, tribute, `grantEpiphany`) still walk for victories; they are not hot. `structureCensus.test.ts` pins the lists against a brute-force scan and the trade and victory results against the old behaviour. |
| Per-frame allocations (lead 7) | Done and on for everyone: paladin index rebuilt in place, closure-free `.some` replacements, `for in` war check. |
| Traffic / Gaps overlay rebuilds (lead 4) | Cached per-class tile lists (`overlayTileIndex.ts`) kept current from `dirtyTileCoords`, with skip / recolour / rebuild outcomes and an 8 s whole-map safety net. Switched on by passing the world to `DataOverlays3D.update(..., state)` in `main.ts`. Steady-state traffic 4.7 -> 0.05 ms median, gaps 4.4 -> 0.14-0.23 ms, in a growing city a rebuild is still ~3-3.8 ms (terrain next to roads changes). Geometry is compared bit for bit against the whole-map builders in `overlayIndexedBuild.test.ts`. **A finer per-tile terrain check was investigated and not shipped:** in the real sim (showcase, 60 ticks x 4 frames, traffic only) 60 of 60 due checks rebuilt; 31 were terrain-only, and for those the nearest changed pad tile was 1 tile from a listed road in 21 cases (2 in 7, 3 in 3), so any provable radius (natural-surface smoothing window plus the ~9-12 tile shore field) rebuilds anyway. An exact check would need a recorded read set across `splines.ts` / `terrainField.ts` / `coords3d.ts` (Proxy tracing costs more than the ~1.9 ms traffic / ~0.5 ms gaps rebuild it would save), for about 1 ms per second at best. `overlayTerrainEdits.test.ts` (27 tests) pins the coarse `blockStamp` check as exact for streets, bridges, decks, interchanges, ramps, tunnels and overpasses. The previously open natural-flag gap (`grass <-> park` or `grass <-> zone` on a neighbour flipping `isNaturalTile` without an `isPad` / elevation change) is **fixed in Wave 9 (2026-12-26)**: `overlayTileIndex.ts` adds `isTunnelInteriorRoad`, `isNaturalFlagsTile` (matching `t.elevation === 0`), 3×3 `neighborNaturalKey` in tunnel-interior road fingerprints, and `mask[np] & net` neighbor re-fingerprinting on dirty marks; verified in `overlayTerrainEdits.test.ts` (including the backstop test for unmarked flips). |
| Chunk-build GC share (lead 6) | The buffer pool already existed; the 9.4% GC in the profile came from `chunkBuildBench.ts` not releasing its batches. Fixed there, plus a first-allocation size hint and a leak of `lotScale.ts`'s scratch batches. The remaining boxed-double garbage (`Math.hypot` in `quad` / `dome` / `cylinder`) went later with an exact copy of V8's `hypot` (`hypot3` / `hypot2` in `geoKit.ts`), output hash unchanged. What is left is the terrain / vegetation `emit*` functions and the `toGeometry` Float32 arrays (~560 MB per whole-map pass). |

## Round 3 (2026-12-12): the tick is sliced across frames

The live game now runs one tick phase per frame (`WorldState.stepWorldTickSlice`), cutting at points where tiles are
consistent; `stepWorldTick()` drains the same phases and gives bit-identical results. Longest block median 51-62 ms ->
19-21 ms (showcase, browser-style bundle). Anything that edits or records the world calls `finishWorldTick()` first.
The two `evaluateCitySystems` passes were still whole then: see round 4. Item 1 below predates both.

## Round 4 (2026-12-23): each city pass takes three frames, and depot vehicles rest

- `evaluateCitySystemsSteps` is the city evaluation as a generator with two cuts: `cityFields` (after
  `trafficAndFieldsPass`) and `cityTraffic` (after the traffic solver). `evaluateCitySystems()` drains it, same result.
- **There is no safe cut before `cityFields`.** A probe that compared every tile field at each cut with its value before
  and after the pass found seven fields half-reset after the services passes (`educationAccess` on 6,642 tiles,
  `roadWithin4`, `transitCoverage`, ...). At `cityFields` two were left, and both are handled: `roadWithin4` is now
  cleared by `stampRoadWithin4`, which sets it, and the 'job' shortage shows its old value until the job pass
  (`holdJobIcons`). `trafficLoad` may read a few points off between the cuts. `tickSlicing.test.ts` checks this.
- What follows the civ step is cut into four phases: `civReports`, `council`, `seaAndFeed`, `end`.
- Showcase city, vite-node on the 4-core VM, four alternating runs of old and new, medians: longest block of a tick
  104-116 ms -> 48-67 ms; whole tick 268-309 ms -> 230-298 ms (no slower; the difference is within noise).
- A tick now has about 12 phases, so the frame loop runs up to 4 a frame (was 2) when the next tick is already due, and
  the HUD refreshes at least about once a second even if every frame has tick work.
- Garbage trucks, dump trucks and school buses with no building left searched 97x97 tiles every frame and the trucks
  still earned. They now leave the map after one search, as hearses did. Those three and the hearse also ignored their
  rest timer while idle and searched every frame when there was nothing to do; they now wait it out, so a truck makes
  slightly fewer trips. `depotVehicles.test.ts`.

The longest block is now `cityFields`. To go lower, the flags `seedEmittersPass` resets need a second buffer.

## Round 5 (2026-12-26): double-buffered `cityFields` flags & 5-slice city pass

- `evaluateCitySystemsSteps` now double-buffers the 7 per-tile utility/service booleans (`roadConnected`, `watered`, `powered`, `fireCoverage`, `safetyCoverage`, `sanitationCoverage`, `recycleCoverage`) in `EVAL_UTIL_FLAGS_BUF` / `EVAL_PREV_UTIL_FLAGS_BUF` and the 3 transit-stop/hub booleans (`hasBusStop`, `hasTourBusStop`, `transferHub`) in `EVAL_STOP_FLAGS_BUF` / `EVAL_PREV_STOP_FLAGS_BUF`, gated on `reuseBufs` for re-entrancy safety.
- `seedEmittersPass` no longer clears live `Tile` flags; Pass 1B..2E runs inside a new `utilityConductionAndServicesPass` closure (guarded in `jitBytecodeBudget.test.ts`), committing changed utility bits atomically before post-power stamps and yielding `'cityUtilities'`. `rebuildTransitLinesPass` commits stop bits atomically at the end of the pass, and `trafficAndFieldsPass` clears `missingUtility` / `trafficLoad` synchronously before the `roadLikeTiles` loop.
- Showcase city, `TICKS=25 FRAMES=10` `simTickBench.ts` (Apple M5 Max, back-to-back):
  - `longest phase`: median **28.65 → 15.49 ms (−45.9%)**, p90 **42.19 → 24.15 ms (−42.8%)**.
  - `cityFields` (27.14 med / 42.19 p90 / 82.64 max) split into `cityEmitters` (10.29 / 21.41 / 24.15), `cityUtilities` (6.24 / 9.57 / 14.99), and `cityFields` (8.97 / 15.81 / 36.78).
  - `macro tick total`: median **148.08 → 142.34 ms**.
- `OVERDUE_PHASES_PER_FRAME` bumped `4 → 5` in `src/main.ts`. `tickSlicing.test.ts` asserts zero half-reset tiles across all four mid-pass cuts (`cityEmitters`, `cityUtilities`, `cityFields`, `cityTraffic`) and bit-identical fingerprints.

## Post-Round 5 + Wave 9 profile (2026-12-26)

- **Natural-flag neighbor staleness fixed** (`src/render3d/overlayTileIndex.ts`): `isTunnelInteriorRoad` + `isNaturalFlagsTile` (matching `t.elevation === 0`) hash the 3×3 `neighborNaturalKey` into tunnel-interior road fingerprints and re-fingerprint adjacent `mask[np] & net` tiles on dirty marks; verified in `src/__tests__/overlayTerrainEdits.test.ts` (`grass <-> park` / `grass <-> zone` and unmarked flip caught by backstop).
- **`buildableDeposits` fast path**: `citySystems.ts` collects `bareDepositTiles` during Pass 1 and threads them as `depositCandidates` through `businessEcosystem.ts` → `supplyShortages.ts` (keeping the full-map fallback when omitted). Profiled cost dropped from 55 ms self / 15 ticks (2.2%) to **24 ms inclusive across 25 ticks** (~0.7% of `stepWorldTickSlice`, ~3.7× faster per tick).
- Showcase city, `TICKS=25 FRAMES=10` `simTickBench.ts` (Apple M5 Max, 0 competing jobs):
  - `macro tick total`: median **117.75 ms** (vs 140.95 ms baseline, **−16.5%**), p90 **166.30 ms** (vs 277.40 ms), max 372.75 ms (vs 400.64 ms).
  - `longest phase`: median **12.50 ms** (vs 18.56 ms baseline, **−32.7%**), p90 **19.94 ms** (vs 35.02 ms), max 112.36 ms (vs 118.71 ms).
  - `stepRealtime`: median **0.36 ms** (vs 0.41 ms), p90 **1.77 ms** (vs 2.45 ms).
- Top self-time in `stepWorldTickSlice` (3,252 ms total): `seedEmittersPass` 9.0%, `stepCivilizationsTickSteps` 7.4%, `trafficAndFieldsPass` 6.3%, `evaluateCitySystemsSteps` 6.2%, `get src/types.ts:1` 3.7% (vite-node artifact), `runWorldTickSteps` 3.3%, `utilityConductionAndServicesPass` 3.0%, `stepSeaLevelTick` 2.6%, `trafficSolverPass` 2.6%.
- Test-suite caching: `cachedWorldFromKey` applied to 7 heavy suites (230/230 tests in 77.30 s: `roadBugs_uiAndAi` 20.4 s, `ruinLoss` 24.5 s, `oilDerrick` 25.4 s, `designReroll` 8.1 s with `try/finally` fix, `coalMine` 14.1 s, `pr8Review` 13.8 s, `e2e_update_suite` 71.5 s). Targeted Wave 9 batch passed 19/19 files (187/187 tests) in 43.40 s; full `--maxWorkers=2` verification run separately before commit.

## Wave 10 incremental post-AI pass, bundle trim & fast world clones (2026-12-26)

- **Incremental post-AI `evaluateCitySystems`** (`src/sim/engine.ts`, `src/sim/ai/territoryRecalc.ts`, `src/sim/citySystems.ts`, `src/sim/civAi.ts`): added `roadOrWaterDirtyVersion` (bumped on non-progress topology changes) and `recalculateTerritories` `ownerChanged` return value, letting the post-AI pass reuse owner/land bits and `roadWithin4` when unchanged (`reuseOwnerAndLandBits`, `reuseRoadWithin4`, `setPostAiIncrementalEnabled`), and collecting `outOwnedTiles` so `postStatsByCiv` skips scanning all 65,536 tiles. Verified bit-identical in `src/__tests__/postAiIncrementalEquivalence.test.ts` and `tickSlicing.test.ts`.
- **ABBA apples-to-apples benchmark** (`createShowcaseMetropolis()`, 25 ticks × 4 runs, Apple M5 Max, host load avg `9.62` due to unrelated external processes):
  - `totalMed`: `151.00 / 121.46` (avg **136.23 ms**) OFF → `125.20 / 116.71` (avg **120.95 ms**) ON (**−15.28 ms / −11.2%**)
  - `longestMed`: `15.61 / 11.69` (avg **13.65 ms**) OFF → `11.24 / 10.62` (avg **10.93 ms**) ON (**−2.72 ms / −19.9%**)
  - `cityAfter`: `9.59 / 7.03` (avg **8.31 ms**) OFF → `7.42 / 7.18` (avg **7.30 ms**) ON (**−1.01 ms / −12.2%**)
  - `civReports`: `0.66 / 0.51` (avg **0.58 ms**) OFF → `0.53 / 0.47` (avg **0.50 ms**) ON (**−0.08 ms / −13.8%**, vs **2.64 ms** baseline before `postOwnedTiles`)
- **Bundle & mega-file splits**: `dist/assets/index-*.js` **843.91 kB (262.29 kB gzip) → 769.14 kB (241.86 kB gzip)** (`−74.77 kB / −8.9%`, `−20.43 kB gzip / −7.8%`), zero Vite mixed-import warnings, `sculptMode` lazy chunk `15.41 kB` (`4.88 kB` gzip). Hotspots trimmed `26,204 → 19,522` lines (`civAi.ts` `6,817 → 5,287`, `civic.ts` `6,791 → 4,331`, `engine.ts` `6,627 → 4,600`, `main.ts` `5,969 → 5,304`).
- **Test cloning & full merge gate**: `fastWorldClone.ts` now clones from a cached post-deserialize `base` + compact `metaJson` + `cloneTilesFast` + `seedWaterContamRegistryTick` + `lastWearTickByGrid` (replacing `287.2 ms/clone` `deserialize(json)`); `e2e_expansion.test.ts` dropped **54.20 → 49.01 s** (`52.61 → 46.87 s` tests, 208/208). Full `npm run check` passed **604/604 files, 8,718/8,718 tests** cleanly (`984.06 s` vitest on shared load).

## 2026-12-26 sidecar `TileStore`, Web Worker macro tick & lazy building catalogs

- **Sidecar `TileStore` + Web Worker macro tick** (`src/sim/tileStore.ts`, `src/sim/worker/*`, `src/app/simLoopController.ts`): `SoaTile` prototype getters were benchmarked ABBA and rejected (2.26× slower macro tick, 2.33× slower `stepRealtime`; see `docs/perf/struct_of_arrays.md`). Keeping plain monomorphic `withCanonicalTileShape` tiles + sidecar `TileStore` enables off-thread macro-tick execution with sparse typed-array diffs, `generation` invalidation, and automatic phase-sliced fallback (`globalThis.__simWorker = false` to disable).
- **Clean idle `simTickBench.ts`** (`TICKS=25 FRAMES=10`, Apple M5 Max, 0 competing jobs):
  - `macro tick total`: median **110.17 ms** (p90 **140.10 ms**, p99/max **317.66 ms**; vs 117.75 ms Post-Round 5 + Wave 9)
  - `longest phase`: median **11.35 ms** (p90 **17.88 ms**, p99/max **93.98 ms**; vs 12.50 ms)
  - `stepRealtime`: median **0.35 ms** (p90 **1.74 ms**, p99 **7.00 ms**, max **15.32 ms**)
- **Lazy building catalog split & mega-file trims** (`vite.config.ts` `worker: { format: 'es' }`, `catalogRegistry.ts`, `catalogLoader.ts`, `worldPacks/*`, `prideCore.ts`, zero mixed-import warnings):
  - `engine-core`: **9,319.50 kB (gzip 3,157.31 kB) → 5,455.16 kB (gzip 1,857.01 kB)** (**−41.5% raw, −41.2% gzip**)
  - `chunkWorker`: **5,881.16 kB → 2,003.05 kB** (**−65.9% raw**)
  - `simWorker`: **2,179.99 kB** (sim-only bundle)
  - 5 mega-files trimmed **24,297 → 17,465 lines (−6,832 / −28.1%)**: `main.ts` 5,562 → 4,333, `civAi.ts` 5,292 → 3,388, `engine.ts` 4,665 → 3,890, `modals.ts` 4,572 → 3,386, `hud.ts` 4,206 → 2,468.
- **Test cloning**: `fastWorldClone.ts` switched metadata cloning to `structuredClone` (preserving nested `Map`s such as `civ.tourismTileMetrics`) and rolled out across uncached `HEAVY_TESTS` (~30 files). Full merge gate (`npx tsc --noEmit && npx vite build && npx vitest run --maxWorkers=2`): **616/616 files, 8,758/8,758 tests** in **778.05 s** Vitest (**12:58.50** wall clock), down from `984.06 s` (Wave 10).

## Still open, with the measured cost and the approach

Re-profiled after round 2 (40 macro ticks x 20 frames, showcase city, shared 4-core VM): `stepWorldTick` median
188 ms, p90 288 ms, p99 452 ms; `stepRealtime` median 0.9 ms, p99 12 ms. The per-frame step is no longer the problem.
The macro tick is: it is a hitch of roughly 11 frames at 60 fps once every 1.35 s at 1x.

The tick's profile is flat. Self time under `stepWorldTick`, largest first: `evaluateCitySystems` 9.3%,
`seedEmittersPass` 8.6%, `trafficAndFieldsPass` 7.7%, `stepCivilizationsTick` 4.4%, `stampField` 3.4%,
`computeFarStrength` 2.9%, `scanBorderConnections` 2.9%, `fillOwnerRowsThrough` 2.8%, `runMultiModalTrafficSolver`
2.7%, `recalculateTerritories` 2.7%. No remaining function is a cheap win on its own.

**Do not chase the `get src/types.ts` / `get sim/maritime.ts` rows (4.8% under the tick).** They sit at line 0-1,
column ~100 of the transformed module: they are vite-node's `Object.defineProperty(exports, 'MAP_SIZE', { get() {...} })`
wrappers around exported constants, called from `stampField`, `inBounds` and friends. The production Rollup build
inlines those constants, so the cost exists only in this benchmark.

Shipped since this list was first written (details in the table above): the territory recompute made cheaper (lead 3,
the skip itself is not possible), the traffic / gaps overlay index (4), the elements flagged-tile list (5), the
`Math.hypot` boxing and the chunk-build size hint (6), the allocation-free paladin index (7) and the trusted census age
(8).

1. **The macro tick's two full `evaluateCitySystems` passes (~66% of the tick).** A "nothing changed, reuse the first
   report" skip never fires: the AI step writes `structure`, `multiTileOrigin`, `buildProgress`, `hp` and civ stockpiles
   between the passes in 40 of 40 ticks (measured above). What is left is structural:
   - *Slice the tick across frames.* **Done in Rounds 3–5:** `evaluateCitySystemsSteps` now double-buffers the 7 utility/service bits and 3 transit-stop bits (Round 5) and yields cleanly at `cityEmitters`, `cityUtilities`, `cityFields`, and `cityTraffic` with zero half-reset tiles (`longest phase` median **12.50 ms** in the Post-Round 5 + Wave 9 profile above).
   - *The parked Web Worker tick.* Needs struct-of-arrays first (`struct_of_arrays.md`); tiles are megamorphic
     objects, which is also why every pass here is slow per tile.
2. **`findNearestFoe` is still O(soldiers x units) when a unit has a target or after a hold expires.** A tile-bucketed
   unit grid built once per `stepUnitsRealtime` would make it O(soldiers x nearby). Not done because units move during
   the frame and the current code reads live positions, so a grid changes who is "nearest" in edge cases and needs a
   combat-outcome review. Low priority: the realtime step is 0.9 ms median.

Numbers are from a shared 4-core VM (about +-10% on the tick median). Compare back-to-back runs only.
