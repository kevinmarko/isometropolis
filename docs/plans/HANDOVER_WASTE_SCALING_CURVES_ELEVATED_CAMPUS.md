# Handover Document — Waste Lifecycle, Lot Scaling & Lv 4, Curved Transit, Adaptive Elevated Stations + Beaches, Library & College Campus

**Branch:** `gameplay/waste-scaling-curves-elevated-stations`  
**Base Commit:** `7abb21e` (`main`, includes merged PR #97)  
**Master Plan:** [waste-scaling-curves-elevated-beaches-campus.md](./waste-scaling-curves-elevated-beaches-campus.md)  
**Date:** 2026-12-04

---

## 1. Executive Summary & Current Status

This branch implements **Phase A (Components 1–4)** of the master plan end-to-end across simulation, 3D/2D rendering, HUD/UI, input handling, binary save/load, and tests, and documents **Phase B (Components 5–7)** for immediate continuation:

| Phase / Component | Scope | Status |
|---|---|---|
| **Phase A — Component 1** | Natural landfill biodegradation, 3-tier waste waterfall, active incinerator/plasma landfill mining, drag-zoneable `1×1..6×6` landfills, Age I `compost_yard`, Age III `plasma_gasifier` (180 MW WTE), `zero_waste` ordinance | **Implemented & verified** |
| **Phase A — Component 2** | Automatic `1×1..4×4` footprint capacity & coverage/walk-radius scaling for civic + transit buildings, bounding-box coverage, **Level 4** (`Lv 1→4`) upgrades for civic buildings, transit hubs, roads/bus-tram lanes, rail/el-rail/subway corridors, and `TransitLine.capacityLevel` (`MAX_TRANSIT_FLEET = 12`) | **Implemented & verified** |
| **Phase A — Component 3** | Explicit `〰️ Curve` & `↻ Rotate (R)` controls in `#flyout-transit`, popover auto-close, curved & 8-connected diagonal `civ_el_rail` viaducts and `civ_subway` underground bores/X-ray/3D overlay | **Implemented & verified** |
| **Phase A — Component 4** | Unblocked `R` rotation hotkey, context-aware Auto-Orientation + manual 4-way rotation, axis-locked 3D through-tracks, **automatic elevated adaptation (`HIGHWAY_DECK_H = 0.58`)** for `train_station`, `grand_central`, `freight_depot`, `transit_portal`, skybridges, and direct in-line placement onto `el_rail` viaducts | **Implemented & verified** |
| **Phase B — Component 5** | **Beaches Redesign:** `terra_beach` coastal beach sculpting tool, wider golden beach sand rendering, beachfront boardwalks, umbrellas, lifeguard towers, volleyball courts, pleasure piers & tourism | **Planned (ready to implement)** |
| **Phase B — Component 6** | **Public Library (`library` / `civ_library`):** dedicated `1×1..4×4` sizable, `Lv 1→4` upgradeable Beaux-Arts & Modern library boosting Education, Lore & Land Value | **Planned (ready to implement)** |
| **Phase B — Component 7** | **Detailed College Building & Buildable College Campus:** upgraded high-detail `university` (cloisters, clock tower, ivy, `3×3`/`4×4` multi-hall quad) + modular `campus_dorm`, `science_hall`, `campus_quad`, `campus_field`, visual plaza stitching & Tier 1–3 Campus Cluster Synergy | **Planned (ready to implement)** |

### Phase A Local Verification Results (100% Green)
- `npx tsc --noEmit`: **0 errors**
- `npm run build`: **Passed** (clean production bundle)
- Vitest `fast` suite: **126 / 126 files passed (1,014 / 1,014 tests)**
- Vitest `heavy` suite: **58 / 58 files passed (1,112 / 1,112 tests)** — including `render3d_tier5_adversarial.test.ts`, `perfBudget.test.ts`, `viaductPlacement.test.ts` (19/19), `e2e_wave4_tier4.test.ts` (6/6), and all `*.showcase.test.ts`
- **Total:** **184 / 184 test files, 2,126 / 2,126 tests passing** (including 3 new Phase A suites: `wasteLifecycleAndZoning.test.ts`, `lotScalingAndLevel4.test.ts`, `curvedTransitAndStationAlign.test.ts`)

---

## 2. Phase A — Complete File Inventory (Already Implemented)

### Shared Schema, Constants & Undo/Save
- `src/types.ts`: Added `'compost_yard' | 'plasma_gasifier'`, `'civ_compost' | 'civ_plasma_waste'`, `'zero_waste'`, `Tile.level: 1 | 2 | 3 | 4`, `ElevatedDeckState.{curveGeom, diagEdges, level}`, `Tile.{subwayCurveGeom, subwayDiagEdges, subwayLevel, subwayStationRot}`, `TransitLine.capacityLevel`, `getElRailCurveGeom`, `getSubwayCurveGeom`.
- `src/sim/tileShape.ts` & `src/sim/editHistory.ts`: Registered all new `Tile` and nested `ElevatedDeckState` fields in `withCanonicalTileShape` and undo/redo patch diffing.
- `src/sim/constants.ts`: Added `STRUCTURE_DEFS` / `TOOL_DEFS` for `compost_yard` & `plasma_gasifier`, `LANDFILL_MAX_LOT_DIM = 6`, `MAX_UPGRADE_LEVEL = 4`, `isSizableLandfillTool`, `isMultiTile2x1Base`, `getAiDefaultMultiTileDims`, `lotBaseArea`, `lotAreaRatio`, `lotCapacityMult`, `lotRadiusMult`, `distSqToFootprint`, `withinFootprintRadius`, and `getStructureServiceRadius(st, civ, level, lotW, lotH)`.
- `src/sim/mapGen.ts`: Initialized `zero_waste: false` in default civ ordinances.

### Component 1 — Sustainable Waste & `1×1..6×6` Landfills
- `src/sim/utilities/waste.ts`, `common.ts`, `power.ts`, `ledger.ts`, `src/sim/deals.ts`:
  - `LANDFILL_TONS_PER_TILE = 270_000`, `LANDFILL_INTAKE_PER_TILE = 90`, `LANDFILL_DECAY_PCT_PER_TICK = 0.001` (`0.002` with `zero_waste`).
  - 3-stage `settleWaste`: 3-tier priority waterfall (`compost_yard`/`recycling_center`/`plasma_gasifier` → `incinerator` → overflow-only `landfill`), natural biodegradation (paused on 100%-choked landfills still facing unmitigated overflow unless `zero_waste` is active), and active landfill mining by spare `incinerator` (`65%`) & `plasma_gasifier` (`100%`) capacity.
  - `plasma_gasifier` generates `180 MW × lotCapacityMult × levelMult` clean power in `power.ts`.
- `src/render3d/buildings/utilityPlants.ts`, `registry.ts`, `src/render3d/terrain3d.ts`, `src/render/minimap.ts`, `src/render/utilityOverlay.ts`, `src/sim/smartTools.ts`:
  - Rectangular `1×1..6×6` terraced `buildLandfill`, `buildCompostYard`, and `buildPlasmaGasifier`.

### Component 2 — Lot Scaling & Level 4 Upgrades
- `src/sim/serviceCapacity.ts`: `SERVICE_MAX_LEVEL = 4`, footprint-scaled `serviceCapacityOf` & `serviceUpgradeCost`, bounding-box `withinFootprintRadius` coverage, `multiTileOrigin` normalization in `getStationLoad`, `isUpgradeableTransitBuilding`, `transitBuildingUpgradeCost`, `corridorUpgradeCost`.
- `src/sim/roadSpec.ts`: Level `1..4` capacity (`+25%/level`) & Lv 4 `+12%` speed; `'bus_tram'` added alongside `'bus_lane'` in `TRANSIT_PRIORITY_STYLES`.
- `src/sim/transitEconomics.ts`: `MAX_TRANSIT_FLEET = 12`, `MAX_TRANSIT_CAPACITY_LEVEL = 4`, `getTransitCapacityLevelMult`, `transitLineUpgradeCost`, `getLineStationTerminalMult`, `getLineCorridorSpeedMult`, `getEffectiveLineVehicleCapacity`.
- `src/sim/trafficSolver.ts`, `src/sim/citySystems.ts`, `src/sim/civAi.ts`, `src/sim/factions.ts`, `src/sim/units.ts`, `src/render/serviceOverlay.ts`, `src/ui/modals.ts`:
  - Multi-tile station walk-field seeding across all `mw × mh` cells at distance `0` with scaled walk radius.
  - Footprint-scaled civic field stamps, yields, and `zero_waste` ordinance support.
  - Transit Lines modal: `Cap Lv 1→4` upgrade button & fleet up to `12`.

### Component 3 — Curved Rail, Elevated Rail & Subway
- `src/sim/elRailPlacement.ts` & `src/sim/roadPlanner.ts`: `EL_RAIL_INLINE_STOPS`, `stampElRailDeckTile`, `planSubwayDrag`, `stampSubwayTunnelTile`, curve + 45° diagonal corridor planning for `'civ_el_rail'` & `'civ_subway'`.
- `src/render3d/curvePreview3d.ts`: Elevation-aware `'surface' | 'viaduct' | 'subway'` curve previews (with `depthTest: false` cyan X-ray ghost pass for surface subway drawing).
- `src/render3d/roads/elRailProfile.ts` & `src/render3d/roads/elevated.ts`: 8-connected curved & diagonal 3D elevated rail viaduct extrusion, parapets, piers, and double track.
- `src/render/undergroundRenderer.ts` & `src/render3d/transitOverlay3d.ts`: Curved Bezier subway bore rendering, animated curved 3-car metro trains, and curved 3D transit ribbons.

### Component 4 — Station Rotation, Through-Tracks & Auto-Elevated Hubs
- `src/sim/stationAlignment.ts` (NEW): `resolveBuildingPlacementRot`, `usesAutoAlignmentRot`, `stationAcceptsRailFromDir`, `stationAcceptsElRailStep`, `resolveStationElevationMode` (`'ground' | 'elevated' | 'dual'`), `elRailWorldSides`, `elevatedRoadWorldSides`.
- `src/sim/elRailRamps.ts` & `src/sim/railRouting.ts`: Preserves curved/diagonal deck fields, keeps `el_rail` viaducts level into elevated stations/freight/portals (ramping only on grade-transition joins to ground track), supports 8-connected diagonal `el_rail` routing.
- `src/render3d/roads/splines.ts` & `surfaceRoads.ts`: Widened `roadWidthSpec` to `level: 1 | 2 | 3 | 4`, axis-locked rail sockets via `stationAcceptsRailStep`, rotatable sidewalk `metro_station` entrances (`t.subwayStationRot`).
- `src/render3d/buildings3d.ts`, `civic.ts`, `civicVariants.ts`, `industrial.ts`, `logisticsVariants.ts`, `landmarks.ts`, `modular.ts`: Ground/elevated/dual 3D through-tracks (`0.062` / `0.58`), elevated `train_station` & `grand_central` platforms/canopies, `buildElevatedFreightViaduct` (`freight_depot`), elevated `transit_portal` viaduct abutment, skybridge links, and `lot.level === 3` deco silhouette preservation.
- `src/render3d/dynamic/paths.ts`, `transitService.ts`, `src/render3d/renderer3d.ts`: Trains stay at `tileBaseY + HIGHWAY_DECK_H` across elevated stations (`'dual'` ground trains stay under-deck); `tileSig` hashes `elevatedDeck.{diagEdges, curveGeom, level}` and `subwayStationRot`.

### Wave 2 Coordinator Integration & Tests
- `index.html`, `src/sim/engine.ts`, `src/ui/hud.ts`, `src/main.ts`, `src/render/sprites.ts`: Full wiring of toolbar controls, popover auto-close, unblocked `R` key rotation + Auto-Align (`activeDecreeRotationManual`), direct station placement onto `el_rail` viaducts, `1×1..6×6` landfills, Lv 4 Living Inspector upgrades (`upgradeServiceBuilding`, `upgradeTransitBuilding`, `upgradeCorridorCapacity`, `upgradeTransitLineCapacity`), binary save/load (`PACKED_STRUCTURES` indices 93–94, `lv 1..4` in `b8 & 0x03`, `scg`/`sde`/`slv`/`ssr`), dynamic lot-scaled coverage preview rings, and curved 2D surface subway X-ray.
- New test suites:
  - `src/__tests__/wasteLifecycleAndZoning.test.ts`
  - `src/__tests__/lotScalingAndLevel4.test.ts`
  - `src/__tests__/curvedTransitAndStationAlign.test.ts`

---

## 3. Next Steps for the Taking-Over Agent

### Step 1 — Verify / Polish Phase A Live in Browser (Optional Quick Check)
- Start dev server if not running: `npx vite --port 5190 --strictPort` (never use port `5189` or `/Users/kevinlee/Isometropolis` unless the user asks).
- Visually inspect using `window.__isoDebug` (see `isometropolis-playtest` skill):
  - Drag `2×5` landfill + Compost + Plasma Gasifier
  - Curved `el_rail` & `civ_subway` lines
  - Rotated (`R`) `train_station`, `freight_depot`, `grand_central`, and `transit_portal` placed directly onto `el_rail` viaducts (verify elevated deck alignment at `0.58` and zero z-fighting)

### Step 2 — Implement Phase B (Components 5–7)
Follow the detailed architecture in [waste-scaling-curves-elevated-beaches-campus.md](./waste-scaling-curves-elevated-beaches-campus.md) (Phase B):

1. **Component 5 — Coastal Beaches & Boardwalks:**
   - Add `terra_beach` terraform tool (`src/types.ts`, `src/sim/constants.ts`, `src/sim/elements.ts`, `src/sim/engine.ts`, `src/sim/smartTools.ts`, `index.html`).
   - Widen sunlit beach sand rendering for player-sculpted `terrain === 'sand'` lowland tiles in `src/render3d/terrain3d.ts` (preserve existing Showcase City coast visuals).
   - Add `beach_boardwalk` (`ParkStyle` in `parkStyles.ts`) and/or coastal `beach_pavilion` (`1×1..4×4` drag-sizable on sand/shore tiles) with raised timber boardwalk, striped umbrellas, sun loungers, lifeguard tower, volleyball court, pleasure pier toward `waterWorldSides`, and Tourism/Land Value/Happiness bonuses in `citySystems.ts` & `tourism.ts`.
2. **Component 6 — Public Library (`library` / `civ_library`):**
   - Append `'library'` to `StructureType` and `PACKED_STRUCTURES` (index **95**), `'civ_library'` to `ToolId`, `SIZABLE_DECREE_TOOLS`, `ROTATABLE_BUILDING_TOOLS`.
   - Wire education service capacity (`1,100` base, `Lv 1..4`, lot-scaled radius & capacity in `serviceCapacity.ts`, `constants.ts`, `citySystems.ts`, `civAi.ts`).
   - Implement `buildLibrary` in `src/render3d/buildings/civic.ts` (Age I–II Beaux-Arts Classical stone colonnade + pediment + domed/lantern reading room; Age III–IV Modern limestone/glass cantilevered atrium), register in `registry.ts` & `render3d_e2e_matrix.test.ts`.
3. **Component 7 — Detailed College Building & Buildable College Campus:**
   - Upgrade `buildUniversity` & `universityGothic` in `src/render3d/buildings/civic.ts` with cloistered courtyard arcades, stepped columned portico, quoins, dormers, chimneys, ivy trellises, taller four-faced clock/bell tower, statue/fountain quad, and authentic multi-hall quadrangle composition on `3×3` / `4×4` lots.
   - Append modular campus structures to `StructureType` & `PACKED_STRUCTURES` (indices **96–99**): `campus_dorm`, `science_hall`, `campus_quad` (or `parkStyle: 'campus_quad'`), `campus_field`, each drag-sizable and `Lv 1..4` upgradeable, placed inside an **Education & Campus** `<details class="smart-subpalette">` in `#flyout-civic`.
   - Implement cohesive collegiate brick/limestone plaza skirts in `terrain3d.ts`/`civic.ts`, add `'university_campus'` specialization to `src/sim/districts.ts`, and implement `evaluateCampusSynergy` (Tiers 1–3) in `src/sim/citySystems.ts` + Campus Tier readout in `src/ui/hud.ts`.
4. **Tests & Verification for Phase B:**
   - Add `src/__tests__/beachesLibraryCampus.test.ts`.
   - Update structure/tool counts in `smartToolbar.test.ts`, `graphicsMeshAndCache.test.ts`, and `render3d_e2e_matrix.test.ts`.
   - Run full verification before marking PR ready for review:
     ```bash
     npx tsc --noEmit && npm run build && npx vitest run --maxWorkers=2
     ```

---

## 4. Critical Guardrails (Do Not Break)

1. **`PACKED_STRUCTURES` (`src/sim/engine.ts`) is strictly append-only:** `compost_yard` = `93`, `plasma_gasifier` = `94`. Any new Phase B structures MUST be appended starting at index `95`.
2. **Tile shape & undo parity:** Register every new `Tile` field in `src/sim/tileShape.ts`, `src/sim/editHistory.ts`, and `src/sim/engine.ts` (`serialize` / `decodePackedTiles`).
3. **Toolbar primary cap (`smartToolbar.test.ts`):** Upfront primary buttons outside `<details class="smart-subpalette">` MUST remain `<= 37`. Put new campus/library/beach sub-tools inside `.smart-subpalette` drawers.
4. **3D renderer guards (`graphicsMeshAndCache.test.ts`, `render3d_tier5_adversarial.test.ts`, `utilVisual.test.ts`):**
   - Zero emissive vertices when `lit === 0` or `boarded === true`.
   - Zero coplanar same-normal overlaps within `2e-5` (always offset trims/pads/plaques by `>= 0.002`).
   - Keep geometry within lot bounds (`±0.02` X/Z, except intentional coastal piers toward `waterWorldSides`).
   - Keep `lot.level === 3` (NOT `>= 3`) in `src/render3d/buildings/modular.ts` so pinned Lv 3 `brick_art_deco` vertex counts remain unchanged.
5. **Local testing is authoritative (`docs/HANDOFF.md`):** Ignore GitHub Actions CI status (billing/infra issue). Run `npx tsc --noEmit && npm run build && npx vitest run --maxWorkers=2` locally and include results in the PR.
