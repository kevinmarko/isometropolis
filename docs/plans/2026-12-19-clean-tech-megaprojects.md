# Clean-Tech Megaprojects, Late-Game Verticality & Adaptive Reuse Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add offshore wind, heliostat solar towers and grid battery parks; skybridges and eco-arcologies; adaptive reuse of old warehouses; and two themed challenge scenarios, built by 6 parallel agents.

**Architecture:** One lead-owned "contract" commit (Wave 0) lands every shared edit up front: new ids in `types.ts`, `STRUCTURE_DEFS`, append-only `PACKED_STRUCTURES`, tool→type maps, toolbar buttons, registry routes, and call sites into stub modules under `src/sim/cleanTech/` and `src/render3d/buildings/cleanTech/`. Each agent then fills in only the stub files it owns, so no two agents touch the same file. The lead integrates, runs the full check and playtests (Wave 2).

**Tech Stack:** TypeScript, Vite, three@0.170 (merged vertex-colour batches), vitest. No backend.

**Spec:** the feature brief pasted in the 2026-12-19 session (items 8, 9 and "Adaptive Reuse & Historic District Challenges"). Repo rules: `CLAUDE.md`, `docs/HANDOFF.md`, skills `add-building`, `add-save-field`, `add-crisis-or-event`, `playtest`, `art-review`, `land-change`.

## Global Constraints

- `PACKED_STRUCTURES` (engine.ts): **append at the end only**. Never reorder.
- Eras are `EraId = 1 | 2 | 3`; every new structure is `minEra: 3` except adaptive-reuse buildings (`minEra: 2`).
- Per-frame work only in `stepRealtime`; macro-tick work scans slices, not all 65k tiles. Tick rules count `ctx.totalTicks`; years use `paceYear` (`calendarClockGuard.test.ts`).
- New random hazards gate on `isCrisisEnabled(ctx, ...)`.
- No `Math.random` in builders or sim; builders take randomness from the lot (`lot.r(salt)`); sim uses saved state or `ctx` rng.
- Rendering: merged vertex-colour batches, `detail()` / `farOnly()` LODs, ≤ 12,000 triangles per building, no per-object meshes. Emissive bands from `materials3d.ts`: windows `0.12..0.88`, neon `0.90..2.0`, steady accents `2.5+`. Unpowered / abandoned / damaged lots emit nothing.
- A road keeps its type (`roadTypeStays.test.ts`): skybridges and challenges never convert roads.
- Player text is plain language: say what is wrong and what to build.
- Agents never start dev servers, never run the full suite, never run `git checkout/reset/stash`, never commit. Run `npx vitest run --maxWorkers=1 <your files>` and `npx tsc --noEmit` only. The lead commits.
- A test file over ~8 s goes in `HEAVY_TESTS` (`vitest.config.ts`). Commit messages say what the player sees change.

## Review Focus

Failure modes the spec implies that no feature task would otherwise test (each is pinned in the owning task):

1. Battery with 0 or full charge, zero yards after a bulldoze, or an empty grid: no NaN, no negative charge, no free energy (A1).
2. Offshore turbine footprint partly on land, on a canal, or bulldozed: water tiles restored, placement refused with a plain reason (A1).
3. Skybridge endpoint demolished, abandoned, rebuilt as a smaller lot, or the avenue below becomes a highway; and a save loaded with a dangling link (A3).
4. Warehouse converted while a supply chain still routes freight to it, or while it is `historic`; and conversion of a lot with 0 free housing capacity (A5).
5. Old save without any new field loads with defaults; `crisis` toggle for power off does not break storage or scenarios (A1, A6).

## Roster and file ownership

| Agent | Owns (create/modify) | Never touches |
|---|---|---|
| **Lead (Wave 0 + 2)** | `types.ts`, `constants.ts`, `engine.ts`, `index.html`, `registry.ts`, `smartTools.ts`, `blueprints.ts`, stub files, `vitest.config.ts` | feature bodies |
| **A1 Grid & storage sim** | `src/sim/cleanTech/rules.ts`, `src/sim/cleanTech/storage.ts`, `src/sim/utilities/power.ts` | renderer, UI |
| **A2 Plant visuals** | `src/render3d/buildings/cleanTech/plants.ts`, `src/render3d/dynamic/kineticInfra.ts` (offshore spin) | sim |
| **A3 Skybridges** | `src/sim/cleanTech/skybridge.ts`, `src/render3d/buildings/cleanTech/skybridge3d.ts`, `src/sim/pedestrianNet.ts`, skybridge block in `main.ts` | other tools |
| **A4 Eco-arcology** | `src/sim/cleanTech/ecoArcology.ts`, `src/render3d/buildings/cleanTech/ecoArcology.ts` | power.ts (it exports yield; A1 calls it) |
| **A5 Adaptive reuse** | `src/sim/cleanTech/adaptiveReuse.ts`, `src/render3d/buildings/cleanTech/reuse.ts` | civAi.ts (hook lives in the lead's call site) |
| **A6 Challenges, UI, docs** | `src/sim/scenarios.ts`, `src/sim/scenarioSeeds.ts`, `src/ui/hud.ts`, `src/ui/modals.ts`, `docs/features/clean-tech-megaprojects.md`, `docs/HANDOFF.md` Status log | sim feature files |

Interfaces between agents are fixed by Wave 0 stubs (below). If an agent needs a signature change, it stops and tells the lead; the lead edits the stub and re-broadcasts.

---

## Wave 0 (lead, sequential): the contract commit

### Task 0: Shared ids, defs, hooks and stubs

**Files:**
- Modify: `src/types.ts`, `src/sim/constants.ts`, `src/sim/engine.ts`, `src/sim/smartTools.ts`, `src/sim/blueprints.ts`, `src/render3d/buildings/registry.ts`, `index.html`
- Create: `src/sim/cleanTech/{rules,storage,skybridge,ecoArcology,adaptiveReuse}.ts`, `src/render3d/buildings/cleanTech/{plants,skybridge3d,ecoArcology,reuse}.ts`
- Test: `src/__tests__/cleanTechContract.test.ts`

**Interfaces (Produces, exact):**

```ts
// types.ts: StructureType += 'offshore_wind' | 'heliostat_tower' | 'battery_park'
//   | 'eco_arcology' | 'loft_apartments' | 'gallery_loft' | 'craft_market'
// Tool ids += 'civ_offshore_wind' | 'civ_heliostat_tower' | 'civ_battery_park'
//   | 'civ_skybridge' | 'civ_eco_arcology' | 'civ_adapt_reuse'
// ScenarioId += 'canal_venice_zero_car' | 'delta_renewable_megaport'
// Tile.skybridgeTo?: { x: number; y: number }   // (saved, extra key 'sb') on the lower-index endpoint's primary tile
// Tile.adaptedFrom?: StructureType              // (saved, extra key 'ar') set on a converted warehouse tile
// Civilization.gridStorageMwh?: number          // (saved with civs) stored energy, 0 when undefined

// src/sim/cleanTech/rules.ts
export type PlaceCheck = { ok: true } | { ok: false; reason: string };
export function canPlaceCleanTech(ctx: WorldContext, type: StructureType, x: number, y: number): PlaceCheck;
// src/sim/cleanTech/storage.ts
export function storageCapacityMwh(ctx: WorldContext, civ: Civilization): number;
export function stepGridStorage(ctx: WorldContext, civ: Civilization, supplyMw: number, demandMw: number): { servedMw: number; storedMwh: number };
// src/sim/cleanTech/skybridge.ts
export interface SkybridgeLink { ax: number; ay: number; bx: number; by: number; axis: 'NS' | 'EW'; span: number }
export function canLinkSkybridge(ctx: WorldContext, civId: string, a: { x: number; y: number }, b: { x: number; y: number }): ({ ok: true; span: number; cost: number } | { ok: false; reason: string });
export function linkSkybridge(ctx: WorldContext, civ: Civilization, a: { x: number; y: number }, b: { x: number; y: number }): boolean;
export function removeSkybridgesAt(ctx: WorldContext, x: number, y: number): void;
export function skybridgeLinks(ctx: WorldContext): SkybridgeLink[];
export function tickSkybridges(ctx: WorldContext): void;
// src/sim/cleanTech/ecoArcology.ts
export function ecoArcologyYield(ctx: WorldContext, t: Tile): { housing: number; jobs: number; foodUnits: number; powerMw: number };
export function tickEcoArcologies(ctx: WorldContext): void;
// src/sim/cleanTech/adaptiveReuse.ts
export function reuseTargetFor(ctx: WorldContext, t: Tile): StructureType | null;
export function convertToReuse(ctx: WorldContext, t: Tile, target: StructureType): boolean;
export function tickAdaptiveReuse(ctx: WorldContext): void;
// src/render3d/buildings/cleanTech/*: build<Name>(lot: Lot): void, same signature as existing builders in registry.ts
```

Stubs return the safe default (`{ ok: true }`, `0`, `[]`, `null`, `false`, no-op, empty builder).

- [ ] **Step 1: Write `cleanTechContract.test.ts` (failing).** Assertions: every new `StructureType` has a `STRUCTURE_DEFS` entry with `minEra` 3 (reuse types 2); `PACKED_STRUCTURES` ends with the 7 new ids in the order listed above and its first 566-era prefix is unchanged (snapshot the previous last id); every `civ_*` tool above maps to its type in `engine.ts` and `smartTools.ts`; each new type is in `registry.ts` routing; `index.html` contains `data-tool="civ_<name>"` for all six tools (static `?raw` import, see add-building §2b.6); an old-format save (key `sb`/`ar` deleted) deserializes.
- [ ] **Step 2: Run it to see it fail** (`npx vitest run src/__tests__/cleanTechContract.test.ts`; expect missing ids).
- [ ] **Step 3: Add the type ids and `STRUCTURE_DEFS` numbers** (final balance values in the table at the end of this plan) in `types.ts` / `constants.ts`; footprints in `getFixedMultiTileDims`: `offshore_wind` 2x2, `heliostat_tower` 4x4, `battery_park` 3x2, `eco_arcology` 4x4; reuse types keep the footprint of the converted lot.
- [ ] **Step 4: Wire the shared lists** following `add-building` §1: append to `PACKED_STRUCTURES`; tool→type maps in `engine.ts` and `smartTools.ts`; toolbar buttons in `index.html` (Power group: three plants; Civic/Build group: arcology, skybridge, "Adapt old building"); `blueprints.ts` labels; `registry.ts` routes to the stub builders; damage lists in `disasters.ts`; census/minimap colours (`minimap.ts`, `utilityOverlay.ts` for the three plants).
- [ ] **Step 5: Wire the persistence fields** per `add-save-field`: `Tile.skybridgeTo` (`sb`) and `Tile.adaptedFrom` (`ar`) in `serialize` / `decodePackedTiles` / `tileShape.ts` / chunk `tileSig`; clear both on bulldoze; `Civilization.gridStorageMwh` clamped to `>= 0` on restore.
- [ ] **Step 6: Add call sites** (one line each, guarded by the stubs being cheap): `canPlaceCleanTech` in the engine placement validator; `tickSkybridges`, `tickEcoArcologies`, `tickAdaptiveReuse` in `stepWorldTick`; `stepGridStorage` in the power pass of `citySystems.ts`; `ecoArcologyYield` read in `powerSourceCapacityMw`'s caller and the housing/jobs totals; `removeSkybridgesAt` in the demolish path.
- [ ] **Step 7: Create the stub files** with the signatures above.
- [ ] **Step 8: Run** `npx tsc --noEmit` and `npx vitest run src/__tests__/cleanTechContract.test.ts src/__tests__/snapshotV7Migration.test.ts src/__tests__/saveSlots.test.ts src/__tests__/calendarClockGuard.test.ts`; expect PASS. Bump the type counts in `render3d_e2e_matrix.test.ts` and `graphicsMeshAndCache.test.ts`.
- [ ] **Step 9: Commit** ("Add clean-tech, skybridge, arcology and reuse placeholders to the build menu"). Then start Wave 1.

### Wave 0 result (landed; read before starting Wave 1)

Committed on this branch. Differences from the task text above that agents must know:

- **Offshore placement needs an engine edit.** `canPlaceMultiTileAt` (engine.ts) rejects water tiles (`base.elevation <= 0`, `canOverwriteCellWithDecree`), so `canPlaceCleanTech` alone cannot place `offshore_wind`. **A1 may edit `canPlaceMultiTileAt` and the multi-tile write path in `engine.ts`**, limited to an `offshore_wind` branch (and bulldoze restoring water).
- **A4 may edit `citySystems.ts` and `supplyChain.ts`**, limited to the lines that total housing/jobs and that list food suppliers, to read `ecoArcologyYield`. Arcology power is already wired: `powerSourceCapacityMw` has a `case 'eco_arcology'` calling `ecoArcologyYield(...).powerMw`; `eco_arcology` is in `POWER_SOURCE_TYPES`.
- **`stepGridStorage` is called from `citySystems.ts` every evaluation**, which can run several times in one macro tick (placement, load). It must be idempotent per `ctx.totalTicks`: Wave 0 added saved `Civilization.gridStorageTick` and `gridStorageBaseMwh`; a repeat call in the same tick redoes the step from `gridStorageBaseMwh`.
- Tile fields `skybridgeTo` (`sb`) and `adaptedFrom` (`ar`) are saved, cleared on bulldoze, and in `tileShape.ts`. **A3 still adds `skybridgeTo` to the chunk signature (`tileSig` in `renderer3d.ts`)** when it implements the 3D span; A5 does the same for `adaptedFrom` only if its look depends on it.
- `loft_apartments` has `housing: 24` in `STRUCTURE_DEFS` so the generic housing count works; A5 tunes it.
- Placeholder looks: plants reuse the solar farm look, arcology the apartment, reuse buildings the warehouse. Placeholder scenarios `canal_venice_zero_car` and `delta_renewable_megaport` exist in `SCENARIO_DEFS` / `SCENARIO_ORDER` with an unreachable goal; **A6 replaces them**.
- Test counts bumped by the lead: tools 206 to 212, structures 162 to 169, scenarios 9 to 11, builders 148 to 155. Agents adding no new ids must not change them again.
- `civ_skybridge` and `civ_adapt_reuse` have no structure mapping (not placeable like a building): A3 and A5 handle their clicks (`main.ts` for the skybridge; A5 adds the `civ_adapt_reuse` click handler in the tool dispatch, the one `engine.ts` edit it is allowed, in `applyToolToTiles`).

---

## Wave 1 (6 agents in parallel, after Task 0)

### Task A1: Grid, offshore wind, heliostat, battery storage (sim)

**Files:** Modify `src/sim/utilities/power.ts`, `src/sim/cleanTech/rules.ts`, `src/sim/cleanTech/storage.ts`. Test: `src/__tests__/cleanTechPower.test.ts`.

**Interfaces:** Consumes the Task 0 stubs. Produces real values for `canPlaceCleanTech` (offshore, heliostat, battery), `storageCapacityMwh`, `stepGridStorage`, and `powerSourceCapacityMw` cases `'offshore_wind'`, `'heliostat_tower'`.

Rules and numbers:
- `offshore_wind` (2x2): every footprint tile is water (not canal), and a grid-connected substation or plant tile lies within 8 tiles; reason strings: "Offshore turbines must sit fully in open water." / "Connect this to the grid: build a substation within 8 tiles of the shore." Output `OFFSHORE_MW = 100` × steadier wind (gust amplitude halved vs `windGust`), Winter ×1.15, Summer ×0.9. With the disasters crisis on, a storm weather cell over it damages HP (gate with `isCrisisEnabled`).
- `heliostat_tower` (4x4): land only, never on water or steep hills. `HELIO_MW = 1,400` by day × climate factor (arid 1.25, tropical/mediterranean 1.0, temperate 0.8, nordic 0.55) × Winter 0.7; molten-salt storage holds `HELIO_NIGHT_FRAC = 0.55` at night (`solar_farm` stays 0.35). Land value −4 within r3 (glare).
- `battery_park` (3x2): `BATTERY_YARD_MWH = 600`, `BATTERY_MAX_MW = 300` each, round-trip efficiency 0.85. `stepGridStorage` charges from surplus (`supplyMw - demandMw > 0`) and discharges into deficit up to the yards' MW and stored energy; returns `servedMw` (extra MW delivered) and the new `storedMwh`, which is written to `civ.gridStorageMwh`. No yards means capacity 0 and stored energy clamps to 0.

- [ ] **Step 1: Write failing tests** in `cleanTechPower.test.ts`: `battery charges from surplus and discharges at night` (surplus 200 MW for 3 ticks raises `gridStorageMwh`; then a −250 MW deficit is served until empty, `servedMw <= 300` and never exceeds stored energy × efficiency); `battery with zero yards stays at zero` and `full battery refuses extra charge`; `offshore wind refuses a footprint with one land tile` and `... a canal tile`; `offshore wind needs a grid link within 8 tiles`; `heliostat output follows climate`: arid > temperate > nordic; `heliostat at night is 55% of day, solar farm 35%`; `bulldozing an offshore turbine restores water`; `old save without gridStorageMwh loads as 0`; `power crisis toggle off still serves everyone` (storage ignored).
- [ ] **Step 2: Run to confirm failure.**
- [ ] **Step 3: Implement** `canPlaceCleanTech` cases, the two `powerSourceCapacityMw` cases (constants beside `WIND_MW`/`SOLAR_MW`), and `stepGridStorage` (pure function of its arguments plus `storageCapacityMwh`; no rng).
- [ ] **Step 4: Run** `npx vitest run --maxWorkers=1 src/__tests__/cleanTechPower.test.ts src/__tests__/utilPower.test.ts src/__tests__/powerVariety.test.ts src/__tests__/r3PowerWasteBalance.test.ts` then `npx tsc --noEmit`; expect PASS. Report; do not commit.

### Task A2: Clean-tech plant visuals

**Files:** Modify `src/render3d/buildings/cleanTech/plants.ts`, `src/render3d/dynamic/kineticInfra.ts`. Test: `src/__tests__/cleanTechRender.test.ts`.

**Interfaces:** Produces `buildOffshoreWind(lot)`, `buildHeliostatTower(lot)`, `buildBatteryPark(lot)`; kinetic spin for `offshore_wind` rotors.

Looks: **offshore wind** — 2x2 water lot, monopile transition pieces with yellow collar, 1–2 large 3-blade rotors (static rotor in the chunk; spinning instanced rotor in `kineticInfra.ts`, speed from `weatherCells` like the land turbine), red aviation beacon on the nacelle (`e >= 1`, outside `detail()`), small service platform. **Heliostat** — 4x4: central receiver tower (~1.6 tall) with a glowing receiver cap (steady accent band `2.5+`, brighter by day sun via `lot.lit`), concentric rings of 40–60 mirror tiles as `detail()` with `farOnly()` ring bands, a thin lit beam line (`lightBeam`) from rings to the cap, salt-tank cylinders at the base. **Battery park** — 3x2: rows of container cabinets, inverter skids, transformer, perimeter fence, a status-light row that is the only emissive part (windows band).

- [ ] **Step 1: Write failing tests** (model on `nightlife.test.ts`): per design, `emits geometry`, `is finite`, `stays inside the lot`, `has no overlapping coplanar faces`, `is dark when unpowered or abandoned`, `glows when powered`, `triangle count < 12,000`, `differs in triangle count from the other two`; `offshore rotor instance count is 0 when idle/cullR 0`.
- [ ] **Step 2: Run to confirm failure.**
- [ ] **Step 3: Implement the three builders** from `kit.ts` helpers (`rbox`, `glowBox`, `lightBeam`, `fence`, `lampPost`, `detail`, `farOnly`); sink glow slabs 0.01–0.02 under neighbouring tops (z-fight guard); take all variation from `lot.r(salt)`.
- [ ] **Step 4: Implement offshore spin** in `kineticInfra.ts` by extending the existing wind-turbine instanced pool (no new draw call, zero per-frame allocation, frozen when damaged).
- [ ] **Step 5: Run** `npx vitest run --maxWorkers=1 src/__tests__/cleanTechRender.test.ts src/__tests__/render3d_tier5_adversarial.test.ts src/__tests__/render3d_e2e_matrix.test.ts` (HEAVY files: ask the lead to run these), `npx tsc --noEmit`; expect PASS. Report; do not commit.

### Task A3: Skybridges

**Files:** Modify `src/sim/cleanTech/skybridge.ts`, `src/render3d/buildings/cleanTech/skybridge3d.ts`, `src/sim/pedestrianNet.ts`, the `civ_skybridge` block in `src/main.ts` (two-click tool with ghost preview). Test: `src/__tests__/skybridge.test.ts`.

**Interfaces:** Produces the real `canLinkSkybridge`, `linkSkybridge`, `removeSkybridgesAt`, `skybridgeLinks`, `tickSkybridges`. Pure span geometry: `buildSkybridgeSpan(f: Frame, span: number, axis: 'NS' | 'EW', lit: number): void`.

Rules: both endpoints are finished, owned, powered **high-density (D3) buildings**; same axis (same x or same y); gap `span` between 2 and 6 tiles; every tile between is a `road` (not highway overpass, not rail/water); at most 3 bridges per building; no crossing an existing bridge. Cost `60 × span` gold. Effects each macro tick (`tickSkybridges` scans only linked pairs): +4 land value on both lots, and both lots' foot-traffic/commute-time bonus read from `pedestrianNet` (a linked pair counts as walkable-adjacent). Link stored on the lower-index endpoint's primary tile as `skybridgeTo`. Removed when either endpoint is demolished, abandoned for 48+ ticks, or the road below changes to a highway.

3D: glass tube with mullioned panes (`emitWindowedBand`), steel truss underside, end collars, warm window glow on the 0.23–0.88 band when lit, 1–3 tiny pedestrians as `detail()` silhouettes. Geometry is emitted from the owner tile's builder and may cross a chunk border: linking and unlinking must invalidate both chunks (chunk signature already includes `skybridgeTo` from Task 0; the other endpoint's chunk must also redraw).

- [ ] **Step 1: Write failing tests:** `links two D3 towers 4 tiles apart over an avenue and charges 240 gold`; `refuses span 1 and span 7`; `refuses a gap tile that is not a road, a highway overpass, or water`; `refuses a 4th bridge on one building`; `refuses diagonal or unequal-axis endpoints`; `demolishing either endpoint removes the link and clears skybridgeTo`; `an abandoned endpoint drops the link after 48 ticks`; `link survives serialize/deserialize and a dangling link on load is dropped without throwing`; `the road under a bridge keeps its type`; `span geometry is finite, inside its corridor, dark when lit=0`; `linking invalidates both endpoint chunks`.
- [ ] **Step 2: Run to confirm failure.**
- [ ] **Step 3: Implement** `canLinkSkybridge` / `linkSkybridge` / removal / `tickSkybridges` and the `pedestrianNet.ts` hook (`isWalkableLink`-style helper, no change to `isWalkableRoad` semantics).
- [ ] **Step 4: Implement** `buildSkybridgeSpan` and the owner-tile emission; implement the two-click tool with a ghost preview coloured red when `canLinkSkybridge` fails (reason shown in the tooltip).
- [ ] **Step 5: Run** `npx vitest run --maxWorkers=1 src/__tests__/skybridge.test.ts src/__tests__/roadTypeStays.test.ts src/__tests__/saveSlots.test.ts`, `npx tsc --noEmit`; expect PASS. Report; do not commit.

### Task A4: Eco-arcology

**Files:** Modify `src/sim/cleanTech/ecoArcology.ts`, `src/render3d/buildings/cleanTech/ecoArcology.ts`. Test: `src/__tests__/ecoArcology.test.ts`.

**Interfaces:** Produces `ecoArcologyYield(ctx, t)` and `tickEcoArcologies(ctx)`; `buildEcoArcology(lot)`.

Rules: 4x4, needs a road and power, city population ≥ 2,500. Yield when powered: housing 1,200, jobs 300, food 40 units/tick into the supply chain as a grocer-class source (read by `supplyChain.ts` through `ecoArcologyYield`, so no edit there), `powerMw` 40 (solar glass), a transit podium that counts as a bus/subway stop within r6 (calls the existing transit-coverage helper; found by grep, owner of that file not edited), clean-air bonus r6. Anti-clustering: at most one per 24-tile radius (refused with a plain reason). Offline when unpowered: housing 0.

3D: terraced tower, 4 stepped setbacks, green balconies, hydroponic glasshouse bands (`dayGlassTint` so glass stays reflective by day), solar-glass spine, transit podium with lit canopy, rooftop wind spiral; height inside the D3 band `1.15–2.15` with a landmark peak; parapet-framed sky gardens; `clutter: false` on garden roofs; near/far LOD via `emitCurtainRingStack`.

- [ ] **Step 1: Write failing tests:** `yield is full when powered and zero when unpowered`; `refuses placement below population 2,500 and within 24 tiles of another arcology`; `adds housing, jobs and food to city totals once`; `cleans air in r6`; `builder is finite, inside lot, no coplanar overlaps, dark unpowered, < 12,000 triangles, window emissive < 0.90`; `save round trip keeps the structure`.
- [ ] **Step 2: Run to confirm failure.**
- [ ] **Step 3: Implement** yield and tick (slice scan of arcology tiles only), then the builder.
- [ ] **Step 4: Run** `npx vitest run --maxWorkers=1 src/__tests__/ecoArcology.test.ts src/__tests__/towerSilhouetteSpacing.test.ts`, `npx tsc --noEmit`; expect PASS. Report; do not commit.

### Task A5: Adaptive reuse

**Files:** Modify `src/sim/cleanTech/adaptiveReuse.ts`, `src/render3d/buildings/cleanTech/reuse.ts`. Test: `src/__tests__/adaptiveReuse.test.ts`.

**Interfaces:** Produces `reuseTargetFor`, `convertToReuse`, `tickAdaptiveReuse`; `buildLoftApartments`, `buildGalleryLoft`, `buildCraftMarket`.

Rules: eligible sources are finished warehouse-class industrial buildings (agent greps the industrial ids in `constants.ts`; the converted lot keeps its footprint). Auto-conversion in `tickAdaptiveReuse` (slice of the map per tick, ≤ 1 conversion per ~150 industrial lots per tick, like `CLOSURE_BUDGET_DIVISOR`): city era ≥ 2, the lot is vacant or the surrounding 5x5 is ≥ 50% residential/commercial, and ≥ 200 ticks old. Target choice from neighbourhood: next to a `historic` tile → `gallery_loft`; within 3 tiles of water or canal → `craft_market`; otherwise `loft_apartments`. The player tool `civ_adapt_reuse` converts a clicked warehouse for a fee. Effects: loft = housing for the lot (mid income), gallery = tourism and culture score, market = shop jobs + tourism. `historic` stays set and keeps its +6 land-value bonus. Sets `adaptedFrom`. Never converts while freight is in transit to that tile (checks the supply-chain stop list, else waits).

3D: loft — brick shell with big steel windows, rooftop terraces and sawtooth roof kept; gallery — glazed ground-floor box and sculptures in a courtyard; craft market — open timber stalls, bunting, string lights (emissive window band only). All share `stratifiedPick` for stalls/awnings.

- [ ] **Step 1: Write failing tests:** `old vacant warehouse in a residential block becomes lofts`; `target is gallery beside a historic tile and market beside a canal`; `historic flag and bonus survive conversion`; `adaptedFrom is saved and restored`; `does not convert while freight is routed to the tile`; `does not exceed the per-tick conversion budget`; `player tool converts, charges gold, refuses non-warehouses`; `converted lot is not re-picked by closure or redevelopment logic (redevelopmentStability stays green)`; `builders: finite, inside lot, dark unpowered, differ in triangle count`.
- [ ] **Step 2: Run to confirm failure.**
- [ ] **Step 3: Implement** the sim functions, then the three builders.
- [ ] **Step 4: Run** `npx vitest run --maxWorkers=1 src/__tests__/adaptiveReuse.test.ts src/__tests__/redevelopmentStability.test.ts src/__tests__/civAiRuinsRedevelop.test.ts src/__tests__/vacancyTurnover.test.ts`, `npx tsc --noEmit`; expect PASS. Report; do not commit.

### Task A6: Challenge scenarios, UI panels, docs

**Files:** Modify `src/sim/scenarios.ts`, `src/sim/scenarioSeeds.ts`, `src/ui/hud.ts`, `src/ui/modals.ts`; create `docs/features/clean-tech-megaprojects.md`. Test: `src/__tests__/cleanTechScenarios.test.ts`.

**Interfaces:** Consumes A1–A5 stubs (read-only). Adds to `ScenarioMetrics`: `renewablePct: number`, `fossilPlants: number`, `canalTiles: number`, `adaptedBuildings: number`, `storageYards: number`, `offshoreWind: number`, `heliostats: number`, `portTeu: number` (port throughput, from `seaport.ts`).

Scenarios (added to `SCENARIO_DEFS` and appended to `SCENARIO_ORDER`; the modal list is generated from `SCENARIO_ORDER`):
- **`canal_venice_zero_car`** "Zero-Car Canal Venice": preset `atoll_lagoon`, seed 4417, 15 pace years, +380 gold. Setup seeds an old canal town with ~12 warehouses and ~20 Historic tiles. Goals: transit+walk/bike share ≥ 90% (once ≥ 30 commuters), canal tiles ≥ 60, Historic tiles kept ≥ 20, population ≥ 600, avg smog ≤ 15; bonus: ≥ 4 adapted buildings.
- **`delta_renewable_megaport`** "100% Renewable Delta Megaport": preset `river_delta`, seed 5521, 18 pace years, +450 gold. Goals (must hold `sustainYears: 2`): fossil plants = 0 (`power_plant`, `gas_plant`, `nuclear_plant`, `plasma_gasifier`), powered share ≥ 95%, port throughput ≥ target tuned by test, population ≥ 1,500, ≥ 2 battery yards; bonus: ≥ 2 offshore wind and ≥ 1 heliostat tower.

HUD: inspector line for battery parks ("Stored 420 / 1,200 MWh"), offshore/heliostat output and weather effect, arcology yield, skybridge endpoints, and "Converted from warehouse" for adapted lots; city power panel shows the storage bar. All plain-language.

- [ ] **Step 1: Write failing tests:** `both scenarios are in SCENARIO_ORDER and SCENARIO_DEFS with the stated preset, seed, duration`; `setup builds the warehouses and historic tiles`; `objectives are unmet at start (no free win)`; `renewable objective fails while a coal plant stands, passes after bulldozing it with enough renewables`; `Venice share objective ignores the city until 30 commuters`; `scenario state survives save/load`.
- [ ] **Step 2: Run to confirm failure.**
- [ ] **Step 3: Implement** metrics in `computeScenarioMetrics`, the two defs and their seeds, and the HUD/modal strings.
- [ ] **Step 4: Run** `npx vitest run --maxWorkers=1 src/__tests__/cleanTechScenarios.test.ts src/__tests__/scenariosNew.test.ts`, `npx tsc --noEmit`; expect PASS. Report; do not commit. Write the feature doc last, after the lead confirms Wave 1 merged.

---

## Wave 2 (lead, sequential): integrate and land

### Task 7: Integration, playtest, perf, ship

**Files:** `vitest.config.ts` (HEAVY_TESTS if needed), `docs/HANDOFF.md` Status log.

- [ ] **Step 1:** Review each agent's diff against its ownership row; reject any edit outside it.
- [ ] **Step 2:** Run `npx tsc --noEmit`, then `npm run check` (build + full suite). Fix by sending the failure to the owning agent via `SendMessage`.
- [ ] **Step 3:** Playtest with the `playtest` skill on port 5190: place each of the six tools, view day and night from two rotations, run a winter night with batteries, link a skybridge, watch a warehouse convert, launch both scenarios. Keep `__isoDebug.freezeTime` for screenshots.
- [ ] **Step 4:** `art-review` captures (before/after) for the plants, skybridge and arcology; `perf-profile` check that the perf-budget test and far-zoom draw calls did not regress.
- [ ] **Step 5:** Add the Status log line and finish `docs/features/clean-tech-megaprojects.md` (balance table, save keys `sb`/`ar`, one-way notes: none, all fields optional).
- [ ] **Step 6:** `land-change`: branch, PR, merge, resync.

## Balance table (Task 0 `STRUCTURE_DEFS`)

| Type | Size | Era | Wood / Stone / Gold | maxHp | Notes |
|---|---|---|---|---|---|
| `offshore_wind` | 2x2 water | 3 | 10 / 30 / 120 | 160 | ~100 MW |
| `heliostat_tower` | 4x4 | 3 | 20 / 80 / 260 | 220 | 1,400 MW day, 55% night |
| `battery_park` | 3x2 | 3 | 8 / 40 / 150 | 140 | 600 MWh, 300 MW |
| `eco_arcology` | 4x4 | 3 | 60 / 120 / 900 | 400 | 1,200 housing, 300 jobs |
| `loft_apartments` | keeps lot | 2 | conversion fee 40 gold | 120 | housing |
| `gallery_loft` | keeps lot | 2 | conversion fee 60 gold | 120 | culture, tourism |
| `craft_market` | keeps lot | 2 | conversion fee 50 gold | 120 | shops, tourism |

## Self-review

- **Spec coverage:** offshore wind, heliostat, battery (A1/A2); skybridges (A3); eco-arcology with residential, hydroponics, solar glass, transit podium (A4); adaptive reuse to lofts, galleries, craft markets (A5); Zero-Car Canal Venice and 100% Renewable Delta Megaport (A6). "Spinning" arrays: A2 kinetic rotors. "Survive winter/night surges": A1 storage and night fractions.
- **Disjointness:** shared-file edits are all in Task 0; each Wave 1 task lists its own files only. `power.ts` is A1 only; A4's power and A5's housing flow through the Task 0 call sites.
- **Open decisions flagged for you:** heliostat is placeable in any climate with an output multiplier (not arid-only); offshore wind needs a substation within 8 tiles instead of a new cable tool; skybridge stores its link on a tile field, not a structure type.
