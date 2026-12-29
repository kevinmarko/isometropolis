# Handover - Five major city systems (Waves 1-5)

**Date:** 2026-12-28
**State:** on branch `modular_industry_supply_chains`, merged with `origin/main` (`76eb7957`, including PR #251 Mixed-Use Zoning and PR #252 Relocate Building), PR #TBD open against `main` (not merged yet).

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

## 2. Gotchas learned (save yourself the hunt)

- **`PACKED_STRUCTURES` uint8 limit:** `b6` in `src/sim/world/packedTiles.ts` is a byte (`0..254`, `255` = `'none'`). After merging `origin/main` (`shophouse`, `mixed_block`, `mixed_tower`) and appending our 13 structures, count is **236** (19 slots left before uint8 overflows).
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

- `npm run build` (`tsc --noEmit && vite build`): PASS (post-merge clean).
- `npx vitest run --project heavy --maxWorkers=2`: **118/121 files, 3,635/3,638 tests** on initial run; after fixing the 3 failures in `51bc6ef8`, re-ran `render3d_tier5_adversarial.test.ts` (**25/25**), `toolCost.test.ts` (**16/16**), and `utilPowerAiSim.test.ts` (**1/1**) -> **121/121 heavy files, 3,638/3,638 tests PASS**.
- `npm run test:fast` (post-merge, after `51bc6ef8`): **514/514 files, 5,222/5,222 tests PASS** (432.09s).
- Combined post-merge total: **635/635 test files, 8,860/8,860 tests PASS**.
- Browser verification: headless Chrome against `dist/` on port `5190` across all 5 waves, with 3 parallel Art Director reviews and `_after` re-captures per wave.
- **Not checked:** `npm run test:visual` multi-season regression suite, real-GPU `perf:bench`, and manual play of a full multi-Age game with Civic Tech Tree enabled from Year 1.

## 5. Open follow-ups (none started unless stated)

1. Decide whether to carve out an exception for `tsunami_buoy` in `graphicsMeshAndCache.test.ts` (or in `buildings3d.ts` `lit` calculation) so unpowered offshore buoys remain visibly lit at night in 3D just as they count as self-powered in `src/sim/evacuation.ts`.
2. Consider expanding `src/sim/world/packedTiles.ts` structure encoding beyond uint8 (`b6`) before adding more than 19 additional `StructureType` values.
3. Run `npm run test:visual` and real-GPU `perf:bench` if updating visual baselines before release.
4. Keep `~/Isometropolis` and unrelated worktrees untouched until the PR is reviewed and merged.

## 6. How to run it

- Start a new game in New World Setup (Civic Tech Tree pill enabled by default) to test DP progression and early rush unlocks via the clickable `#hud-era-badge` pill.
- Use the `Parking Pressure` and `Signal` 3D lens chips for Waves 2 and 3, inspect any modular industry building for Wave 1 curved freight links, and trigger a `tornado` / `tsunami` or click Evacuate in City Hall for Wave 4.
- Feature doc: `docs/features/five-city-systems.md`.
