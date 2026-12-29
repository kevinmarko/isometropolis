# Handover - Five major city systems (Waves 1-5)

**Date:** 2026-12-28
**State:** on branch `modular_industry_supply_chains`, merged with `origin/main` (`76eb7957` PR #251/#252, and `f6e20560` PR #254/#255), ready to merge as PR #253.

Read `docs/HANDOFF.md` first for the stack, verify commands and rules; this file only covers the five waves on this branch.

## 1. What shipped

### Wave 1 (`c44b6ceb`) - Full Modular Industry Supply Chains
- Added 6 structures (`sawmill`, `paper_mill`, `ore_extractor`, `grand_bakery`, `printing_press_works`, `mega_gigafactory`), cluster evaluation in `src/sim/industryChains.ts`, 3D builders in `src/render3d/buildings/modularIndustry.ts`, and curved 3D freight-link ribbons in `src/render3d/industryLinks3d.ts`.
- Tests added: `src/__tests__/modularIndustryChains.test.ts`.

### Wave 2 (`38f0d5b6`) - Active Parking Economy
- Added `src/sim/parkingEconomy.ts` (`curbStallsForRoadTile`, `buildingBaseParkingStalls`, `garageCapacityStalls`, `computeParkingSearchMinutes`, `computeParkingPressure01`, `WeakMap` 16x16 TAZ pressure grid).
- Wired into `src/sim/trafficSolver.ts`, `src/sim/roadSpec.ts` (`noStreetParking`: `capacity *= 1.18`, `speed *= 1.08`), `src/sim/districts.ts` (`noParkingMinimums`, `DISTRICT_PARKING_FEE_DEFS`), `src/sim/heatmapMetrics.ts` (`'parking'`), `src/render3d/overlays3d.ts`, `src/render3d/materials3d.ts` (night warm-paint chroma), and district UI (`#city-district-parking-row`).
- Tests added: `src/__tests__/parkingEconomy.test.ts`.

### Wave 3 (`4fcf784a`) - Telecom / Internet and Prison / Rehabilitation
- Added `cell_tower` (1x1 Age II+, hilltop bonus), `fiber_hub` (2x1 Age III), `prison` (2x2 Age II+, Lv 1-4), and `rehab_center` (2x1 Age III, Lv 1-4).
- New modules: `src/sim/telecom.ts` (`WeakMap` `Uint8Array` signal grid, up to +18% office / +22% high-tech boost), `src/sim/corrections.ts` (`recordCrimeArrest` hooked in `src/sim/incidents.ts`), and `src/render3d/buildings/telecomAndJustice.ts`.
- Added the `Signal` 3D lens (`'telecom'`), City Hall Justice card, and Tile Inspector readouts.
- Tests added: `src/__tests__/telecomAndCorrections.test.ts`.

### Wave 4 (`82a25706`) - Disaster Preparedness, Early Warning, and Evacuation
- Added `early_warning_radar` (1x1 Age II+, hilltop allowed), `tsunami_buoy` (1x1 Age II+, open water, self-powered in sim), and `emergency_shelter` (2x2 Age II+, Lv 1-4, 500 beds/lv).
- New modules: `src/sim/evacuation.ts` (`evaluateCivEvacuation`, `evacuationDeathcareMultiplier`, `evacuationEconomyModifiers`, `findNearestEmergencyShelter`, `toggleCityEvacuation`), `src/render3d/disasterTrack3d.ts` (`buildDisasterTrackGeometry`, `DisasterTrackOverlay3D`), and `src/render3d/buildings/disasterPrep.ts`.
- Added `tornado` (6t warning) and coastal-only `tsunami` (8t warning) to `src/sim/telegraphedDisasters.ts`, evacuation citizen routing in `src/sim/units/citizens.ts`, pedestrian sprint cadence in `src/render3d/dynamic/pedestrians.ts`, night ground pools in `src/render3d/core/lampPools.ts`, harbor reflections in `src/render3d/water/shoreReflect.ts`, dynamic top-left lens/pill stacking in `src/ui/heatmapLensBar.ts`, and `#disaster-quick-card` Evacuate / All Clear UI in `src/ui/hud.ts`.
- Updated `docs/features/crisis-toggles.md`.
- Tests added: `src/__tests__/disasterPreparedness.test.ts`.

### Wave 5 (`4e280149`) - Development / Civic Tech Tree
- Added `src/sim/techTree.ts` (5 branches x 3 tiers = 15 nodes; monotonic DP calculation from base + milestones + Ages + pop thresholds; early-rush gating in `isStructureUnlockedForCiv` and `getToolUnlockStatus`).
- Wired into `src/sim/world/placementValidation.ts`, `src/sim/world/toolApply.ts`, `src/sim/world/toolPreview.ts`, `src/sim/city/cityPasses.ts`, `src/sim/world/serialization.ts`, `src/sim/engine.ts`, `src/ui/newWorldSetup.ts`, `src/ui/techTreeView.ts`, `src/ui/modals.ts` (Ages modal tab), `src/ui/hud.ts` (`#hud-era-badge` clickable gold DP pill), `src/app/commandPaletteWiring.ts`, and `src/app/debugBridge.ts`.
- Tests added: `src/__tests__/techTree.test.ts`.

### Merge & post-merge compatibility (`76eb7957`, `51bc6ef8`)
- Merged `origin/main` cleanly preserving PR #251 (`shophouse`, `mixed_block`, `mixed_tower`, `decodedZone`) and PR #252 (`maskedTiles` in `placementValidation.ts`, applied to both `canPlaceHydroDamAt` and `isValidOreExtractorSite`).
- Fixed 3 post-merge heavy test failures: `this.eraBadge.querySelector?.(...)` guard in `src/ui/hud.ts` (`T5-22`), `gold_ore` site in `src/__tests__/toolCost.test.ts` (`civ_ore_extractor`), and `c.autoBuild = true` in `src/__tests__/utilPowerAiSim.test.ts` (missed by PR #250).

### Follow-ups (`481d4db8` + `f6e20560` merge + visual-regress determinism fixes)
- Expanded `PACKED_STRUCTURES` inline wire encoding in `src/sim/world/packedTiles.ts` from 8-bit (255) to 12-bit (`PACKED_STRUCTURE_MAX_INLINE = 4094`, **3,848 free slots** after PR #254/#255) while keeping `PACKED_TILE_BYTES = 11` and `ERA_SCHEMA_REVISION = 8`. Spare bits: `b7` bit 7 (`sHi` bit 0), `b8` bits 6..7 (`sHi` bits 1..2), `b10` bit 7 (`sHi` bit 3). Wire `255` stays reserved for overflow / legacy `'none'`; indices `0..254` keep `sHi === 0` (byte-identical to legacy saves). Exported `encodePackedStructureWire` and `decodePackedStructureIdx`.
- Self-powered finished offshore `tsunami_buoy` tiles directly in `src/sim/citySystems.ts` (`if (st === 'tsunami_buoy' && bp >= 80) { utilFlags[idx] |= UTIL_POWER; }` right after `isPowerSourceType(st)` without seeding `powerRoadQueue` or `powerSeedList`), so buoys glow and cast harbor reflections at night while `graphicsMeshAndCache.test.ts`'s `lit=0` zero-emissive invariant remains intact with zero exceptions.
- Merged `origin/main` (`f6e20560`, PR #254 Service Extensions +8 structures and PR #255 Multi-Modal Transit Hubs +2 structures) cleanly, keeping PR #254/#255 entries before our 13 appended entries in `PACKED_STRUCTURES` and updating pinned counts to `246` / `232` / `298` (`299` HTML `data-tool`).
- Fixed all 3 root causes behind `visual-regress.mjs`'s `1.18-2.02%` self-diff on identical Metal WebGL2 builds:
  1. Overrode `SharedDepthGTAOPass.generateNoise()` in `src/render3d/postfx/sharedDepthGtao.ts` with a seeded mulberry32 `SimplexNoise` RNG (Three.js `GTAOPass` defaulted to unseeded `Math.random()`).
  2. Added `CANONICAL_PACK_ORDER` and `orderedPackValues()` in `src/render3d/buildings/catalogRegistry.ts` across all 5 pack rebuild loops so parallel dynamic `import(...)` completion order never swaps building picks.
  3. Added `(this.chunkWorkerPool?.inFlightCount() ?? 0) + (this.chunkWorkerPool?.completedCount() ?? 0)` to `stats3D().pendingChunks` in `src/render3d/renderer3d.ts`.
- Tests added/extended: 12-bit round-trip and adjacent-bit isolation test in `src/__tests__/snapshotV7Migration.test.ts`; isolated offshore buoy self-power / non-propagation test in `src/__tests__/disasterPreparedness.test.ts`; deterministic `generateNoise` check in `src/__tests__/edgeAccent.test.ts`; canonical pack ordering check in `src/__tests__/catalogLazyLoad.test.ts`.

## 2. Gotchas learned (save yourself the hunt)

- **`PACKED_STRUCTURES` 12-bit headroom:** Originally `b6` held indices `0..254`. Follow-up `481d4db8` widened encoding to 12 bits (`PACKED_STRUCTURE_MAX_INLINE = 4094`, **3,848 free slots** after PR #254/#255 bring total to `246`) using 4 spare bits across `b7`, `b8`, and `b10` while keeping `PACKED_TILE_BYTES = 11` and `sHi === 0` byte-identity for `0..254`.
- **`visual-regress.mjs` flag syntax:** Requires `--flag=value` (e.g., `--ref=<dir>`), not space-separated `--ref <dir>`. Passing `--ref <dir>` parses `ref` as boolean `true` and writes PNGs to `true/`.
- **Three hidden sources of cross-launch render drift:** `GTAOPass.generateNoise()` used unseeded `Math.random()`, `catalogRegistry.ts` iterated packs in async `Map` insertion order (literally swapping buildings on `wide`!), and `stats3D().pendingChunks` missed worker-pool in-flight/completed counts. All three are now fixed.
- **`gradeCol` recolors pale neutrals unless wrapped in `keepColours`:** Without `keepColours(...)` in `disasterPrep.ts`, city color grading turned Lv 3 shelter roofs terracotta, Lv 1 slate-blue, and the white Doppler radome beige.
- **`Frame.box` / `GeoBatch.box` anchor at bottom `y0`, not center `y`:** Passing `base + h * 0.5` floats props and drives buttresses through roofs.
- **Primary tiles of multi-tile buildings set `multiTileOrigin` to themselves:** `getMultiTileSize(t)` returns `{ w: 1, h: 1 }` when `t.multiTileOrigin` is falsy. Always use `isMultiTilePrimary(t)` instead of `!t.multiTileOrigin`.
- **Every new 3D overlay in `DataOverlays3D` needs 3 `src/main.ts` spots:** clear flag, assign `dataOverlayFlags.<id> = Boolean(ux.flags.<id>)`, and `overlayFocusActive`.
- **`topBarLayout.test.ts` pins `#btn-menu-city` markup and `#btn-ages` inside `#menu-city`:** Surface top-bar progress badges on `#hud-era-badge` instead.
- **Dark-lot zero-emissive invariant (`graphicsMeshAndCache.test.ts`):** Every building type must emit `maxEmis === 0` when `lot.lit === 0`.

## 3. Guardrails (do not break)

- Preserve `PACKED_STRUCTURES` order: `hydro_dam`, `shophouse`, `mixed_block`, `mixed_tower`, `hospital_ambulance_bay`..`landfill_sorting_plant` (PR #254), `transit_hub`, `ferry_transit_hub` (PR #255), then our 13 structures (`sawmill`..`emergency_shelter`). Never reorder.
- Keep `ERA_SCHEMA_REVISION = 8`. All new saved civ fields are optional.
- Pinned counts after PR #254/#255 merge: **246** `StructureType` (**245** non-none), **232** `'building'` builders, **298** `TOOL_DEFS` (**299** HTML `data-tool`, `smite_clear` appears twice).
- Gate all new disaster events and `evacuationActive` strictly behind `isCrisisEnabled(ctx, 'disasters')` using deterministic hashes (never `ctx.rng()`).
- Keep `civ.techTreeEnabled` off/undefined on `new WorldState()` defaults so existing unit tests, Showcase, Sandbox, and legacy saves stay neutral.

## 4. Verification

- Final pre-merge verification (after `f6e20560` merge + 3 determinism fixes):
  - `npm run build` (`tsc --noEmit && vite build`): PASS.
  - Targeted Vitest run (9 files: `edgeAccent`, `catalogLazyLoad`, `graphicsMeshAndCache`, `newBuildingPacks`, `render3d_e2e_matrix`, `smartToolbar`, `toolDeselect`, `disasterPreparedness`, `snapshotV7Migration`, `--maxWorkers=2`): **9/9 files, 375/375 tests PASS** (`61.09s`).
  - Full merge gate (`npx vitest run --maxWorkers=2`): **637/637 test files, 8,885/8,885 tests PASS** (`1046.88s`).
  - `node tools/visual-regress.mjs --self-test`: PASS (8 cases).
  - `tools/visual-regress.mjs` (`--serve --no-build` with scratch `--ref` baseline, Metal WebGL2, `freezeTime: 1000`, 7 default bookmarks): **7/7 shots PASS, 0 page errors**: `coast` `0.024%` (`meanAbs 0.0156`, down from `1.290%` / `1.5651`), `downtown` `0.052%` (`0.0322`, from `1.223%` / `1.7331`), `bridges` `0.081%` (`0.0518`, from `1.178%` / `1.4461`), `closeup` `0.032%` (`0.0197`, from `0.671%` / `1.2961`), `people` `0.021%` (`0.0140`, from `0.580%` / `1.2444`), `wide` `0.025%` (`0.0152`, from `2.019%` / `1.7460`), `night` `0.017%` (`0.0172`, from `0.190%` / `0.7705`).
- Earlier follow-up verification (`481d4db8`):
  - Live night buoy verification on `:5190` (Chrome Metal WebGL2): placed `tsunami_buoy` at `(113,132)` with `powered = false`, ran `stepWorldTick()` -> `powered: true`, `missingUtility: 'none'`, `errors: []`; beacon and harbor reflection rendered at night. (Isolated non-propagation checked in `disasterPreparedness.test.ts` since Showcase tile `(114,132)` is near the city grid.)
  - Real-GPU `perf:bench` (`tools/perfbench.mjs --port 5190 --tier high --frames 180 --warmup 40 --no-ab`, headed Google Chrome, **ANGLE Metal Renderer: Apple M5 Max**, `1440x900 @2x`, `high` `msaa/4`, vsync off, GPU timer query available): **all 5 acceptance checks PASS** (real GPU, `msaa/4`, no MSAA fallback, 0 console warnings, 0 page errors). Static medians: `closeup` `3.00 ms` (p95 `4.20`, `128` calls, `659,491` tris), `downtown` `3.30 ms` (`4.60`, `140`, `748,620`), `coast` `3.70 ms` (`4.90`, `151`, `731,067`), `night` `3.90 ms` (`5.41`, `158`, `719,955`), `wide` `4.90 ms` (`6.60`, `188`, `398,165`), `wide04` `6.20 ms` (`7.61`, `243`, `488,673`). Day cycle medians: `2.90-6.30 ms`.
- Browser verification (Waves 1-5): headless Chrome against `dist/` on port `5190`, with 3 parallel Art Director reviews and `_after` re-captures per wave.
- **Not checked:** manual play of a full multi-Age game with Civic Tech Tree enabled from Year 1.

## 5. Open follow-ups (none started unless stated)

1. Commit a shared `captures/reference/` visual-regression baseline on `main` if CI/release visual gating is desired (now deterministic at `0.017-0.081%` on Metal WebGL2).
2. Play through a full multi-Age game from Year 1 with Civic Tech Tree enabled for balance tuning.

## 6. How to run it

- Start a new game in New World Setup (Civic Tech Tree pill enabled by default) to test DP progression and early rush unlocks via the clickable `#hud-era-badge` pill.
- Use the `Parking Pressure` and `Signal` 3D lens chips for Waves 2 and 3, inspect any modular industry building for Wave 1 curved freight links, and trigger a `tornado` / `tsunami` or click Evacuate in City Hall for Wave 4.
- Feature doc: `docs/features/five-city-systems.md`.
