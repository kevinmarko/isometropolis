# Handover - Five major city systems (Waves 1-5)

**Date:** 2026-12-28
**State:** on branch `modular_industry_supply_chains`, merged with `origin/main` (`76eb7957`, including PR #251 Mixed-Use Zoning and PR #252 Relocate Building), PR #253 open against `main` (not merged yet).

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

### Follow-ups (12-bit packed structures, self-powered buoys, visual & GPU bench)
- Expanded `PACKED_STRUCTURES` inline wire encoding in `src/sim/world/packedTiles.ts` from 8-bit (255) to 12-bit (`PACKED_STRUCTURE_MAX_INLINE = 4094`, 3,858 free slots) while keeping `PACKED_TILE_BYTES = 11` and `ERA_SCHEMA_REVISION = 8`. Spare bits: `b7` bit 7 (`sHi` bit 0), `b8` bits 6..7 (`sHi` bits 1..2), `b10` bit 7 (`sHi` bit 3). Wire `255` stays reserved for overflow / legacy `'none'`; indices `0..254` keep `sHi === 0` (byte-identical to legacy saves). Exported `encodePackedStructureWire` and `decodePackedStructureIdx`.
- Self-powered finished offshore `tsunami_buoy` tiles directly in `src/sim/citySystems.ts` (`if (st === 'tsunami_buoy' && bp >= 80) { utilFlags[idx] |= UTIL_POWER; }` right after `isPowerSourceType(st)` without seeding `powerRoadQueue` or `powerSeedList`), so buoys glow and cast harbor reflections at night while `graphicsMeshAndCache.test.ts`'s `lit=0` zero-emissive invariant remains intact with zero exceptions.
- Tests added: 12-bit round-trip and adjacent-bit isolation test in `src/__tests__/snapshotV7Migration.test.ts`; isolated offshore buoy self-power / non-propagation test in `src/__tests__/disasterPreparedness.test.ts`.

## 2. Gotchas learned (save yourself the hunt)

- **`PACKED_STRUCTURES` 12-bit headroom:** Originally `b6` held indices `0..254`, leaving only 19 free slots after merging `origin/main` (`236` total). The follow-up widened encoding to 12 bits (`PACKED_STRUCTURE_MAX_INLINE = 4094`, **3,858 free slots**) using 4 spare bits across `b7`, `b8`, and `b10` while keeping `PACKED_TILE_BYTES = 11` and `sHi === 0` byte-identity for `0..254`.
- **`visual-regress.mjs` flag syntax:** Requires `--flag=value` (e.g., `--ref=<dir>`), not space-separated `--ref <dir>`. Passing `--ref <dir>` parses `ref` as boolean `true` and writes PNGs to `true/`.
- **`gradeCol` recolors pale neutrals unless wrapped in `keepColours`:** Without `keepColours(...)` in `disasterPrep.ts`, city color grading turned Lv 3 shelter roofs terracotta, Lv 1 slate-blue, and the white Doppler radome beige.
- **`Frame.box` / `GeoBatch.box` anchor at bottom `y0`, not center `y`:** Passing `base + h * 0.5` floats props and drives buttresses through roofs.
- **Primary tiles of multi-tile buildings set `multiTileOrigin` to themselves:** `getMultiTileSize(t)` returns `{ w: 1, h: 1 }` when `t.multiTileOrigin` is falsy. Always use `isMultiTilePrimary(t)` instead of `!t.multiTileOrigin`.
- **Every new 3D overlay in `DataOverlays3D` needs 3 `src/main.ts` spots:** clear flag, assign `dataOverlayFlags.<id> = Boolean(ux.flags.<id>)`, and `overlayFocusActive`.
- **`topBarLayout.test.ts` pins `#btn-menu-city` markup and `#btn-ages` inside `#menu-city`:** Surface top-bar progress badges on `#hud-era-badge` instead.
- **Dark-lot zero-emissive invariant (`graphicsMeshAndCache.test.ts`):** Every building type must emit `maxEmis === 0` when `lot.lit === 0`.

## 3. Guardrails (do not break)

- Preserve `PACKED_STRUCTURES` order: `hydro_dam`, `shophouse`, `mixed_block`, `mixed_tower`, then our 13 structures (`sawmill` .. `emergency_shelter`). Never reorder.
- Keep `ERA_SCHEMA_REVISION = 8`. All new saved civ fields are optional.
- Pinned counts after merge: **236** `StructureType` (`235` non-none), **222** `'building'` builders, **288** `TOOL_DEFS` (**289** HTML `data-tool`, `smite_clear` appears twice).
- Gate all new disaster events and `evacuationActive` strictly behind `isCrisisEnabled(ctx, 'disasters')` using deterministic hashes (never `ctx.rng()`).
- Keep `civ.techTreeEnabled` off/undefined on `new WorldState()` defaults so existing unit tests, Showcase, Sandbox, and legacy saves stay neutral.

## 4. Verification

- Post-merge baseline (`51bc6ef8`):
  - `npm run build` (`tsc --noEmit && vite build`): PASS.
  - `npx vitest run --project heavy --maxWorkers=2`: **118/121 files, 3,635/3,638 tests** on initial run; after fixing the 3 failures in `51bc6ef8`, re-ran `render3d_tier5_adversarial.test.ts` (**25/25**), `toolCost.test.ts` (**16/16**), and `utilPowerAiSim.test.ts` (**1/1**) -> **121/121 heavy files, 3,638/3,638 tests PASS**.
  - `npm run test:fast` (post-merge, after `51bc6ef8`): **514/514 files, 5,222/5,222 tests PASS** (432.09s).
  - Combined post-merge total: **635/635 test files, 8,860/8,860 tests PASS**.
- Follow-up verification (12-bit packing + self-powered `tsunami_buoy`):
  - `npm run build` (`tsc --noEmit && vite build`): PASS.
  - Targeted Vitest run (`disasterPreparedness`, `graphicsMeshAndCache`, `engineSplitSaveEquiv`, `snapshotV7Migration`, `oilSave`, `coalSave`, `fishSave`, `huntingLodge`, `phase3Buildings`, `--maxWorkers=2`): **9/9 files, 97/97 tests PASS** (18.49s).
  - Live night buoy verification on `:5190` (Chrome Metal WebGL2): placed `tsunami_buoy` at `(113,132)` with `powered = false`, ran `stepWorldTick()` -> `powered: true`, `missingUtility: 'none'`, `errors: []`; beacon and harbor reflection rendered at night. (Isolated non-propagation checked in `disasterPreparedness.test.ts` since Showcase tile `(114,132)` is near the city grid.)
  - `node tools/visual-regress.mjs --self-test`: PASS (8 cases).
  - `tools/visual-regress.mjs` (`--serve --no-build` with scratch `--ref` baseline, Metal WebGL2, `freezeTime: 1000`, 7 default bookmarks): **0 page errors**, `meanAbs` **0.77-1.75** (all under limit `3`). `closeup` (`0.671%`), `people` (`0.580%`), `night` (`0.190%`) passed; `coast` (`1.290%`), `downtown` (`1.223%`), `bridges` (`1.178%`), and `wide` (`2.019%`) exceeded the `1.00%` pixel threshold on an identical build (foliage canopy edge jitter and two moving bright spots in `wide_diff.png`).
  - Real-GPU `perf:bench` (`tools/perfbench.mjs --port 5190 --tier high --frames 180 --warmup 40 --no-ab`, headed Google Chrome, **ANGLE Metal Renderer: Apple M5 Max**, `1440x900 @2x`, `high` `msaa/4`, vsync off, GPU timer query available): **all 5 acceptance checks PASS** (real GPU, `msaa/4`, no MSAA fallback, 0 console warnings, 0 page errors). Static medians: `closeup` `3.00 ms` (p95 `4.20`, `128` calls, `659,491` tris), `downtown` `3.30 ms` (`4.60`, `140`, `748,620`), `coast` `3.70 ms` (`4.90`, `151`, `731,067`), `night` `3.90 ms` (`5.41`, `158`, `719,955`), `wide` `4.90 ms` (`6.60`, `188`, `398,165`), `wide04` `6.20 ms` (`7.61`, `243`, `488,673`). Day cycle medians: `2.90-6.30 ms`.
- Browser verification (Waves 1-5): headless Chrome against `dist/` on port `5190`, with 3 parallel Art Director reviews and `_after` re-captures per wave.
- **Not checked:** full 635-file suite was not re-run after the two small follow-up edits; manual play of a full multi-Age game with Civic Tech Tree enabled from Year 1.

## 5. Open follow-ups (none started unless stated)

1. Investigate why `visual-regress.mjs` produces `1.18-2.02%` pixel diff against an identical build on Metal WebGL2 (foliage canopy edge jitter and two moving bright spots in `wide_diff.png`) before committing a shared `captures/reference` baseline.
2. Keep `~/Isometropolis` and unrelated worktrees untouched until PR #253 is reviewed and merged.

## 6. How to run it

- Start a new game in New World Setup (Civic Tech Tree pill enabled by default) to test DP progression and early rush unlocks via the clickable `#hud-era-badge` pill.
- Use the `Parking Pressure` and `Signal` 3D lens chips for Waves 2 and 3, inspect any modular industry building for Wave 1 curved freight links, and trigger a `tornado` / `tsunami` or click Evacuate in City Hall for Wave 4.
- Feature doc: `docs/features/five-city-systems.md`.
