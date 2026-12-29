# Five city systems: modular industry chains, active parking economy, telecom and corrections, disaster preparedness, and Civic Tech Tree

Why: the player asked for five interconnected city-builder systems modeled on CS1 Industries, CS1 Natural Disasters, and CS2 progression, parking, telecom, and corrections, while preserving `ERA_SCHEMA_REVISION = 8` and adding no breaking changes to existing saves.

## What the player sees

### 1. Modular industry supply chains (`src/sim/industryChains.ts`, `src/render3d/industryLinks3d.ts`)
- Three complete raw-extractor to processor to unique mega-factory chains:
  - **Farming & Food:** `farm`, `orchard`, `vineyard`, `vertical_farm`, `fishing_wharf`, or `hunting_lodge` -> `food_plant`, `brewery`, `cannery`, or `fishery_cannery` -> unique `grand_bakery` (3x3).
  - **Forestry & Paper:** `lumber_camp` -> `sawmill` (2x1), `paper_mill` (2x2), or `furniture_mill` -> unique `printing_press_works` (3x3).
  - **Ore, Steel & Tech:** `ore_extractor` (2x2 on stone/ore or hills), `mine`, or `coal_mine` -> `forge`, `steel_mill`, `electronics_plant`, `semiconductor_fab`, or `auto_plant` -> unique `mega_gigafactory` (3x3, Age III).
- Matched extractor -> processor -> mega-factory -> port pairs render as color-coded curved 3D freight-link ribbons (`IndustryLinks3D`) when inspecting an industry building or viewing the `network_gaps` / `resources` overlay.

### 2. Active parking economy (`src/sim/parkingEconomy.ts`, `src/sim/trafficSolver.ts`)
- Curb stalls are derived from non-motorway, non-tunnel roads unless `noStreetParking`, `hasBusLane`, or `hasBikeLane` is set.
- `noStreetParking` on non-motorway roads/bridges reclaims the curb lane (`capacity * 1.18`, `speed * 1.08`).
- District policy `noParkingMinimums` cuts baked-in building stalls by 1 per lot (min 0). District `parkingFeeTier` (`Free`, `Low`, `Standard`, `High`) and per-garage `parkingFee` overrides feed directly into car generalized cost and capped city parking revenue.
- The 3D `Parking Pressure` heatmap lens (`'parking'`) maps a transient 16x16 TAZ pressure grid across non-highway, non-tunnel roads.

### 3. Telecom broadband and prison / rehabilitation (`src/sim/telecom.ts`, `src/sim/corrections.ts`)
- `cell_tower` (1x1, Age II+, hilltop bonus on `elevation >= 2`) and `fiber_hub` (2x1, Age III) join `data_center` and `post_office` to paint a transient `MAP_SIZE * MAP_SIZE` `Uint8Array` signal grid (0..100). Powered broadband boosts commercial/office output up to +18% and high-tech industry up to +22%.
- The 3D `Signal` heatmap lens (`'telecom'`) shows live coverage rings across built areas and open land.
- `prison` (2x2, Age II+, Lv 1-4) and `rehab_center` (2x1, Age III, Lv 1-4) pair with police arrests (`recordCrimeArrest` called from `incidents.ts:resolveIncident`). Overcrowding drives recidivism crime delta and mood penalties; active rehab diverts a share of arrests and rehabilitates inmates. Both appear in the City Hall Justice card and Tile Inspector.

### 4. Disaster preparedness, early warning, and evacuation (`src/sim/evacuation.ts`, `src/sim/telegraphedDisasters.ts`, `src/render3d/disasterTrack3d.ts`)
- `early_warning_radar` (1x1, Age II+, hilltops allowed) adds +3t warning lead time (capped at +10t combined), `tsunami_buoy` (1x1, Age II+, open water, self-powered in sim) adds +4t lead time, and `emergency_shelter` (2x2, Age II+, Lv 1-4) adds 500 beds per level (`emergency_ops_center` supplies 150 fallback beds).
- Two new telegraphed disasters: `tornado` (6t base warning) and coastal-only `tsunami` (8t base warning).
- An **Evacuate City / All Clear** button in `#disaster-quick-card`, City Hall, and the Command Palette toggles `civ.evacuationActive`. While active, builders and villagers route to the nearest operational shelter, pedestrians leave beaches/parks and sprint, `deathcare.ts` `disasterDrag` drops by up to -85% scaled by coverage, C/I output multiplies by `0.65`, and upkeep costs `8` gold/tick.
- `DisasterTrackOverlay3D` draws an amber/crimson concentric impact ring, a directional incoming arrow ribbon (tornado, hurricane, tsunami), and teal muster rings around operational shelters. Hidden in Photo Mode.

### 5. Civic Tech Tree (`src/sim/techTree.ts`, `src/ui/techTreeView.ts`)
- Opt-in progression system enabled by default for fresh human worlds via New World Setup (`techTree: true`), and left off/neutral on legacy saves, Showcase, Sandbox (`infiniteMana`), and AI civs.
- 5 branches x 3 tiers (15 nodes): `transit`, `clean_tech`, `tourism`, `industry`, and `civic`.
- Development Points (DP) recompute deterministically from saved state: 1 base (when enabled) + 1 per earned milestone + 2 per Age above Age I + 1 per population threshold crossed (`150, 400, 900, 1800, 3500`).
- Reaching a structure's normal `minEra` still unlocks it; unlocking its Tech Tree node grants early rush access across `placementValidation.ts`, `toolApply.ts`, `toolPreview.ts`, and `hud.ts`.
- `#hud-era-badge` is now a button showing a gold `DP` pill when unspent DP > 0 and opening directly to the Civic Tech Tree tab in the Ages modal. Nodes whose buildings are already unlocked by Age show `Unlocked by Age` so players do not spend DP unnecessarily in Age III.

## Rates and limits

| Rule | Value | Source |
|---|---|---|
| Industry cluster / port link radius | `CLUSTER_LINK_RADIUS = 12`, `PORT_LINK_RADIUS = 14` | `src/sim/industryChains.ts` |
| Mega-factory gold cap per tick | `MEGA_FACTORY_GOLD_CAP_PER_TICK = 22` | `src/sim/industryChains.ts` |
| Curb stalls per road tile | 4 (`avenue_4lane` / `tree_avenue`), 3 (other), +1 at Lv 3, 0 if banned/dedicated/tunnel/motorway | `src/sim/parkingEconomy.ts` |
| Building base stalls / garage capacity | com 1, ind 2, res 1 (-1 under `noParkingMinimums`); garage `75 * lotCapacityMult * (1 + (lv - 1) * 0.45)` | `src/sim/parkingEconomy.ts` |
| Parking revenue cap | `MAX_PARKING_GOLD_PER_TICK = 45` | `src/sim/parkingEconomy.ts` |
| `noStreetParking` lane gain | `capacity *= 1.18`, `speed *= 1.08` | `src/sim/roadSpec.ts` |
| Parking search ramp | `1.0 + ratio * 0.8` up to `ratio = 0.9`, capped at `10.0` min | `src/sim/parkingEconomy.ts` |
| Cell tower / Fiber hub radius | `11 + (hill ? 4 : 0) + (lv - 1) * 2` (peak `78 + 12` on elev >= 2); Fiber `15 + (lv - 1) * 2` (peak `100`) | `src/sim/telecom.ts` |
| Telecom output boosts | office up to `+18%`, high-tech up to `+22%` | `src/sim/telecom.ts` |
| Corrections capacity and drag | `CORRECTIONS_MIN_POP = 100`, `PRISON_CAPACITY_PER_LEVEL = 80`, `REHAB_CAPACITY_PER_LEVEL = 40`, `CORRECTIONS_MAX_MOOD_PENALTY = 6` | `src/sim/corrections.ts` |
| Disaster warning base / bonus | `tornado: 6`, `tsunami: 8`; radar `+3t`, buoy `+4t`, combined cap `+10t` | `src/sim/telegraphedDisasters.ts`, `src/sim/evacuation.ts` |
| Evacuation beds and trade-offs | `EMERGENCY_SHELTER_BEDS_PER_LEVEL = 500`, `EMERGENCY_OPS_FALLBACK_BEDS = 150`, `EVAC_OUTPUT_MULT = 0.65`, `EVAC_UPKEEP_GOLD_PER_TICK = 8`, casualty cut up to `-85%` | `src/sim/evacuation.ts` |
| Civic Tech Tree pop thresholds | `[150, 400, 900, 1800, 3500]` | `src/sim/techTree.ts` |

## Determinism and saves

- `ERA_SCHEMA_REVISION` stays `8`.
- All 13 new structures are appended after `origin/main`'s `shophouse`, `mixed_block`, `mixed_tower`, PR #254 service extensions (`hospital_ambulance_bay`..`landfill_sorting_plant`), and PR #255 transit hubs (`transit_hub`, `ferry_transit_hub`) in `PACKED_STRUCTURES` (`src/sim/world/packedTiles.ts`), total `246` `StructureType` values. Inline encoding now spans 12 bits (`PACKED_STRUCTURE_MAX_INLINE = 4094`, **3,848 free slots**, wire `255` reserved for overflow / legacy `'none'`) using 4 spare high bits across `b7` bit 7, `b8` bits 6..7, and `b10` bit 7 while keeping `PACKED_TILE_BYTES = 11` and byte-identical `sHi === 0` codes for indices `0..254`.
- Finished `tsunami_buoy` tiles (`buildProgress >= 80`) self-power directly in `src/sim/citySystems.ts` (`utilFlags[idx] |= UTIL_POWER` without seeding `powerRoadQueue` or `powerSeedList`), so real offshore buoys light up at night and cast water reflections while keeping `graphicsMeshAndCache.test.ts`'s `lit=0` zero-emissive invariant intact.
- Transient spatial grids (`WORLD_PARKING_PRESSURE`, `WORLD_TELECOM_GRID`) live in `WeakMap<WorldContext, ...>` with zero per-tile memory cost.
- New saved civilization fields are optional and default cleanly on older saves: `evacuationActive`, `techTreeEnabled`, `devPointsEarned`, `devPointsSpent`, `unlockedTechIds`, plus existing Wave 3 custody counters (`inmateCount`, `rehabCount`, `totalArrests`, `rehabilitatedTotal`).
- `tornado`, `tsunami`, and `evacuationActive` are gated behind `isCrisisEnabled(ctx, 'disasters')` using deterministic hashes (never `ctx.rng()`). Turning `disasters` off stands down active evacuations immediately (`docs/features/crisis-toggles.md`).

## Rendering

- New 3D building packs: `src/render3d/buildings/modularIndustry.ts`, `telecomAndJustice.ts`, `disasterPrep.ts`.
- `DISASTER_PREP_BUILDERS` wraps all three builders in `keepColours(...)` so city `gradeCol` does not tint concrete roofs terracotta/slate or white Doppler domes beige.
- `lampPools.ts` adds night pools for `early_warning_radar` and `emergency_shelter`; `shoreReflect.ts` adds harbor reflections for `tsunami_buoy`.
- New 3D overlays: `src/render3d/industryLinks3d.ts` and `src/render3d/disasterTrack3d.ts` (depth-tested, `polygonOffset`, hidden in Photo Mode).

## Tests

- New fast test files:
  - `src/__tests__/modularIndustryChains.test.ts`
  - `src/__tests__/parkingEconomy.test.ts`
  - `src/__tests__/telecomAndCorrections.test.ts`
  - `src/__tests__/disasterPreparedness.test.ts`
  - `src/__tests__/techTree.test.ts`
- Updated pinned counts after merging `origin/main` (PR #251/#252/#254/#255): `render3d_e2e_matrix.test.ts` (`246` / `245`), `graphicsMeshAndCache.test.ts` (`246` / `232`), `newBuildingPacks.test.ts` (`246`), `smartToolbar.test.ts` (`298` defs / `299` HTML `data-tool`), `toolDeselect.test.ts` (`298`).
- Added determinism tests in `edgeAccent.test.ts` (`SharedDepthGTAOPass.generateNoise`) and `catalogLazyLoad.test.ts` (`orderedPackValues` / `CANONICAL_PACK_ORDER`).
- Updated existing tests: `hurricaneLandfall.test.ts` (inland pool now includes `tornado`, still excludes `hurricane` and `tsunami`), `neighborhoodEvolution.test.ts` (12 policies), `tripPurposes.test.ts`, `toolCost.test.ts` (`gold_ore` site for `civ_ore_extractor`), `utilPowerAiSim.test.ts` (`c.autoBuild = true` matching PR #250).

## Playtest (headless Chrome on port 5190, `dist/` builds)

- Every wave was captured against `dist/` on port `5190` and reviewed by 3 parallel Art Director subagents before polishing and re-capturing `*_after.png`:
  - **Wave 2:** caught flat parking heatmap in Showcase due to surplus lot/curb stalls; tightened supply/demand math and preserved warm-paint night chroma in `materials3d.ts`.
  - **Wave 3:** caught blank `Signal` lens caused by `NaN` on grass tiles in `tileTelecomSignalScore` and missing `dataOverlayFlags.telecom` in 3 spots of `src/main.ts`; fixed and verified (`6,106` live Signal ring tris).
  - **Wave 4:** caught `#heatmap-lens-bar` overlapping `#disaster-alert-pill`, `gradeCol` recoloring shelters and radome, bottom-`y0` `f.box` offsets floating berms/blast door/buttresses/fence, trailing buoy pod clipping skirt, tornado arrow shaft overshooting tip, and buried 2x2 shelter inner rings. All fixed and re-verified (`574,078 -> 575,627` day tris with 0 extra draw calls; `912,155 -> 914,172` evac track tris, `+2` calls; `446,194 -> 445,816` wide LOD tris).
  - **Wave 5:** caught `#btn-ages` DP badge hidden inside the collapsed `City` popover, emerald vs warm-gold `hudArt.css` clash, `clean_tech` `#4ade80` clashing with emerald unlocked borders, `opacity: 0.72` locked-card contrast failure (3.82:1), asymmetric T3 card width, missing `Subway Line` chip, and unimplemented perk strings. All fixed and re-verified across Age II and Age III modal states.

## Known limits

- `visual-regress.mjs` determinism fixes (`SharedDepthGTAOPass.generateNoise` seeded `SimplexNoise` + mulberry32, `CANONICAL_PACK_ORDER` in `catalogRegistry.ts`, and worker-pool counts in `stats3D().pendingChunks`) brought identical-build Metal WebGL2 self-diffs from `1.18-2.02%` down to `0.017-0.081%` (`meanAbs` `0.0140-0.0518`, **7/7 PASS**, `0` page errors). No shared `captures/reference` baseline is committed yet.
- Real-GPU `perf:bench` (`tools/perfbench.mjs --port 5190 --tier high --frames 180 --warmup 40 --no-ab`, **ANGLE Metal Renderer: Apple M5 Max**, `1440x900 @2x`, `msaa/4`, vsync off) passed all 5 acceptance checks (`3.00-6.20 ms` static medians, `2.90-6.30 ms` day cycle, 0 warnings/errors/fallbacks).
- Full merge gate (`npm run build && npx vitest run --maxWorkers=2`) passed after merging `f6e20560` and the 3 determinism fixes: **637/637 test files, 8,885/8,885 tests** (`1046.88s`). Manual full multi-Age Civic Tech Tree playthrough has not been run.
