# Handover - Architecture Catalog, Pin/Reroll, 3 District Themes & Seasonal Living World

**Date:** 2026-12-11
**State:** Verified and merged to `main` as PR #144 (on top of PR #143 `8bdf9b1` and PR #142 `0250b8f`). Local `main` resynced cleanly.

Read `docs/HANDOFF.md` first for the stack, verify commands, and rules; this file covers this wave of work.

## 1. What shipped

### Architecture Catalog & Lot Pin / Reroll Tool (`eac9294`, `76047f3`, `f844d44`)
- Per-lot saved architecture seed (`Tile.designSeed`, `Tile.designSeedSt` in `src/types.ts`, `src/sim/designSeed.ts`, `src/sim/tileShape.ts`, `src/render3d/buildings/designSeed.ts`, compact keys `dsd`/`dst` in `src/sim/engine.ts`, folded into `tileSig` in `src/render3d/renderer3d.ts`). Seed 0 is byte-identical to the original hash; automatically ignored if the lot is rebuilt as a different structure; `effectiveDesignSeed` null-guards synthetic test lots without `t`.
- `WorldState.setLotDesignSeed(x, y, seed?)` (`src/sim/engine.ts`): costs `LOT_DESIGN_COST = 5` gold (free with Infinite Mana), rejects non-finite seeds and `NON_REDESIGNABLE_STRUCTURES`, undoable via `pushEditHistory`.
- **Living Inspector & Floating Building Card:** `hud.ts`, `src/ui/lotDesignPicker.ts`, `src/ui/uxTooling.ts`, and `src/main.ts` expose `🎲 Reroll`, `📋 Pick…`, and `↺ Original` gated by `canLotRedesign` (`designCatalog.ts`, keeping controls visible whenever ≥ 2 designs exist or a seed is pinned so rerolling never strands a lot). Wired `seededXY`/`seededR` consistently across world styles, real-world landmarks, RCI expansions (`residentialExpansion.ts`, `commercialIndustrialVariants.ts`), and `CIVIC_STYLE_TYPES` (`civicStyleCatalog.ts` keeps real `(tx, ty)` for `resolveStationElevationMode` so elevated train stations never lose viaduct alignment). `lotDesignPicker.ts` matches by label, disables the active design, tags unseen variants `✨ New`, and shows dynamic cost (`Free` vs `5🪙`).
- **Architecture Catalog (`📚 Catalog` button in `index.html`):** `src/render3d/buildings/designCatalog.ts` and `src/ui/architectureCatalog.ts` enumerate named designs across all 6 groups (`Real-world landmarks`, `Homes & housing`, `Shops & offices`, `Industry & works`, `City styles`, `Civic & transit`), classify `COMMERCIAL_INDUSTRIAL_VARIANTS` via `getStructureZoneCategory`, cache seen scans by `(state, tiles, version, civId)` with O(1) district-theme lookup, update only `#ac-grid` while typing (preserving focus/IME), and cycle through all instances on multi-instance seen cards via click-to-fly (`scanSeenDesignCoords` + `onJump`).
- Tests: `src/__tests__/designReroll.test.ts` (12 tests).

### Three New District Architectural Themes — 60 New 3D Buildings (`1f20c65`, `76047f3`, `f844d44`)
- Extended `DistrictArchTheme`, `DISTRICT_THEME_DEFS`, `WORLD_STYLE_THEMES`, `WORLD_STYLE_BUILDERS`, `resolveStyle`, and City Hall district theme selector (`src/types.ts`, `src/sim/districts.ts`, `src/render3d/buildings/kit.ts`, `src/render3d/buildings/worldStyles.ts`, `index.html`):
  - **London Victorian** (`src/render3d/buildings/world/londonVictorianBuildings.ts`, 20 buildings: 4 D1, 6 D2, 10 D3) — punched brick/stone masonry (`masonry = true` in `world/shared.ts` for heritage buildings; `masonry = false` for the 5 glass icons Gherkin/Shard/Cheesegrater/WalkieTalkie/Canary), projecting mansard dormers & paired clay chimney pots, warm steady `e = 2.85` clock/pub lamps.
  - **Venetian Waterfront** (`src/render3d/buildings/world/venetianWaterfrontBuildings.ts`, 20 buildings: 4 D1, 6 D2, 10 D3) — punched stucco/Istrian masonry (`masonry = false` for `MuranoGlassTower`), overhanging ridged terracotta hip roofs over Istrian cornices, candy-striped waterfront mooring poles (*pali da casada*), copper Byzantine domes reserved for `SanMarcoArcade` and `DoganaDomeTower`.
  - **Cyberpunk / Neo-Seoul** (`src/render3d/buildings/world/neoSeoulBuildings.ts`, 20 buildings: 4 D1, 6 D2, 10 D3) — hanok neon courtyards, dark-bezel media blocks, twin skybridge, tapering cyber spires, rooftop helipad detail, dark `GRAPHITE_TRIM` mechanical crowns with steady true-hue `e = 3.65..3.80` neon collars.
- All 368 `WORLD_STYLE_BUILDERS` passed `nycSubwayBridgesStyles.test.ts` (7/7 tests: zero coplanar overlaps, zero degenerate tris, strict lot bounds, LOD crown retention, zero dark-lot emissives).

### Seasonal Living World & City Festivals (`d12fcc1`, `76047f3`, `f844d44`, `a336730`)
- **Live 3D season threading (`src/render3d/renderer3d.ts`):** `render()` passes `const season: Season = opts.seasonOverride ?? state.season;` into `syncChunks` so every seasonal 3D chunk feature renders live in game.
- **Seasonal foliage (`src/render3d/vegetation3d.ts`, `src/render3d/roads/surfaceRoads.ts`, `src/render3d/buildings/parkStyles.ts`, `src/render3d/buildings/kit.ts`):** exported `seasonalLeafCol(base, season, snowyWinter, h)` and wired it across wild forests, park lawns, all boulevard/avenue street trees (`emitSeasonalRoadTree`), park planters/shade trees, and building/green-roof `Frame.tree()` canopies (Spring cherry blossoms, Autumn golden-amber-crimson, Winter frost; Summer returns `base` unchanged).
- **Spring drifting petals (`src/render3d/fx/weather3d.ts`):** `PETAL_FLAKES = 550`, `blossom = 0.42`, wind `(2.4, 0.9)`, rotated oval `PETAL_FRAG` shader (`fract(vA * 17.3) * 6.28318`), `uAlpha = 0.62`, zero per-frame tuple allocations, and gentler night snow sizing/alpha.
- **Seasonal props (`src/render3d/buildings/seasonProps.ts`, `src/render3d/buildings3d.ts`, `src/render3d/buildings/parkStyles.ts`, `src/render3d/roads/surfaceRoads.ts`, `src/render3d/dynamic/boats.ts`, `src/render3d/dynamic3d.ts`):**
  - Spring: commercial street café umbrellas (`r = 0.044` at `v = hv - 0.048`, strictly inside lot bounds).
  - Summer: expanded sailboat regattas in `BoatFleet` (`BOAT_CFG.regattaSailboats = 14`, `kayaks = 5`) + beach parasols, towels, sunbathers & occasional surfboards on owned unbuilt coastal sand tiles (`vegetation3d.ts`, zero array allocations in `isSummerBeachTile`).
  - Autumn: pitched-gable harvest market stalls, warm under-eave lanterns, pumpkins & apple crates in clear quadrant 0 (`-hu * 0.44, -hv * 0.44`) of `classic`/`town_square` parks (`vegetation3d.ts` keeps quadrant 0 clear of trees).
  - Winter: park ice-skating rinks (`hasWinterIceRink(lot)` scoped to `classic`/`town_square` parks, cleanly skipping central fountains/gazebos/inner benches/lamps, `e = 3.18` ice sheen, `e = 2.85` lamps + fairy bulbs, strict `!lot.scorched` guard) and festive overhead street lights in `surfaceRoads.ts` (mutually guarded against toll gantries from PR #143).
- **Festivals & Harbor/Civic Fireworks (`src/sim/events.ts`, `src/sim/civAi.ts`, `src/sim/happiness.ts`, `src/render3d/dynamic/eventFxLogic.ts`):** added `harbor_fireworks`, Era advance celebrations honoring `opts.force` (`MAX_BIG_EVENTS + 2`), queued `pendingHolidaySeason` transitions (`HOLIDAY_MIN_GAP_TICKS = 48`), dedicated fireworks finish score (`0.85`), celebration parade pickpocket exemption, inland `Civic Fireworks` title, and city-wide `reachShare >= 0.75` mood lift in `happiness.ts`.
- Tests: `src/__tests__/seasonProps.test.ts` (8 tests); updated legacy assertions in `render3d_core.test.ts`, `cityLife.test.ts`, and `render3d_e2e_matrix.test.ts`.

## 2. Verification
- `npx tsc --noEmit` — pass (0 errors).
- `npm run build` — pass (`dist/assets/index-ixxc-FYX.js`, 4.35s).
- Full merge-gate suite `npx vitest run --maxWorkers=2`: **266/271 files (3,495/3,500 tests)** passed on the full run, followed by fixes and green re-runs for all 3 branch-specific failures (`extractionVariety.test.ts` 7/7, `render3d_core.test.ts` 16/16, `cityLife.test.ts` 4/4, `designReroll.test.ts` 12/12, `seasonProps.test.ts` 8/8 — 5/5 files, 47/47 tests passed). The remaining 2 failures (`simulation.test.ts:1009` and `simBalanceOverhaul.test.ts:599`) were verified as pre-existing on clean `origin/main` (`0250b8f`).
- `nycSubwayBridgesStyles.test.ts` (all 368 style buildings across 1×1, 2×2, 3×3 lots) — 7/7 passed.

## 3. Open follow-ups (optional P2)
1. `src/render3d/buildings/designCatalog.ts`: organic world-style buildings in `auto_era` districts could also be matched in `describeLotDesign` so they count as seen in the Catalog.
2. `src/ui/architectureCatalog.ts`: offscreen miniature 3D thumbnail previews for catalog cards.
3. Pre-existing `main` failures (`simulation.test.ts:1009` and `simBalanceOverhaul.test.ts:599`) remain unrelated and untouched.
