# Gradual Construction & Real-Time 3D Building Animations

Buildings no longer pop into existence instantly when zoned, upgraded, or placed in normal play. Every structure now rises smoothly over multiple ticks at a pace driven by its size tier, RCI demand, utilities, materials, workforce, economy, weather, and site hazards — paired with tiered static 3D construction stages and 60 FPS instanced construction machinery.

## Simulation (`src/sim/construction.ts`)

- **Size tiers (`classifyConstructionTier`):** every `StructureType` maps cleanly to `'small'` (1×1 houses, cottages, small shops, rural sites), `'medium'` (townhouses, mid-rise apartments, civic stations, schools, hospitals, factories, warehouses, town halls), or `'large'` (skyscrapers, D3 apartments, department stores, stock exchanges, casinos, stadiums, opera houses, cathedrals, major landmarks, theme park rides, and 3×3+ mega-complexes, flagged via `isMegaConstructionSite`).
- **Instant infrastructure (`isInstantConstructionStructure`):** roads, bridges, rail, canals, quays, walls, gates, aqueducts, substations, parks, campsites, and theme plazas still place at `100%`. Sandbox (`infiniteMana = true`) keeps multi-tile instant stamping compatible with free-build tests while normal play builds monuments, landmarks, and skyscrapers gradually.
- **Gradual starts (`initialConstructionProgress`):**
  - Empty RCI zone growth: `8%` (was instant `100%`)
  - Zone density upgrades / redevelopment: `10%` (was instant `100%`)
  - Closed-lot business replacement (`rebuildClosedLot`): `12%` (was instant `100%`)
  - Player single-tile & normal-mode multi-tile placements: `12%` / `10%`
  - AI autonomous builds (`placeAiStructure`): kept at `15%` (parks `100%`)
- **Demand & city factors (`computeConstructionRate`):** O(1) deterministic per-tick rate (`20 / 14 / 7.5` base pts/tick for small / medium / large; `5.5` for mega 3×3+, scaled by footprint & level) modulated by:
  - **RCI demand** (`getLastCivDemand`: strong demand boosts up to `×1.44`, collapsed demand slows down to `×0.34`; civic/utility sites read department funding in `civ.budget`)
  - **Road access** (`×1.14` connected vs `×0.58` disconnected)
  - **Power & water** (`×1.10` ready vs `×0.80` / `×0.82` missing; producers and frontier `town_hall`s exempt)
  - **Materials & supply chain** (`civ.wood`/`civ.stone` stock, `spatialSupplyMult`, `stockout`)
  - **Workforce staffing**, **desirability / land value & city mood**, **macro cycle** (`maritime_boom`/`tech_renaissance` vs `materials_shortage`/`credit_crunch`), **season & overhead weather** (`storm`/`rain`/`solar_blessing`/`Winter`), **Pantheon & blessings**, and **active hazards** (`onFire`, `floodTimer`, `plagueTimer` halt work at `0`).
- **Realtime builders & dirtying (`units.ts`, `civAi.ts`, `engine.ts`, `structureCensus.ts`):**
  - Builder work scales by tier (`builderProgressPerSecond`: `30 / 20 / 13.5 / 8.5` pts/s).
  - Progress-only dirty updates use `DirtyTileKind = 'progress'` (`markTileDirty(x, y, false, 'progress')`), rebuilding 3D chunks across every 10% bucket crossing without bumping `structureDirtyVersion` or forcing redundant 65k-tile `structureCensus` walks.

## Shared 3D Layout & Static Stages (`constructionLayout.ts`, `constructionSite3d.ts`)

- `computeConstructionLayout` computes deterministic world-space anchors shared by both the chunk builder and the dynamic animator, keeping animated crane jibs flush on static masts and climbing hoist cages locked to static rails across every rotation, elevation, and footprint.
- **Small tier (no tower crane):** sandy earth pad, near-only wooden stake fence → dark footing border & slab → warm pine timber stud framing & exposed roof trusses → style-matched rising walls & exposed rafters → half-shingled finishing roof with dim interior work-light (when powered) & finishing ladder/blue tarp.
- **Medium tier:** gravel yard, painted hoarding with yellow cap, 1 compact open-lattice crane mast (no static jib) → deep dark-earth excavation pit with contrasting concrete footings, rebar mat, spoil mound & site trailer → open-top active construction deck (golden plywood formwork + exposed dark-steel joists + concrete columns + scaffolding/safety mesh) → style-matched cladding & glazing → parapet & rooftop HVAC finishing.
- **Large & Mega tier:** heavy apron, tall hoarding & Jersey barriers, 1–2 staggered opposing heavy lattice crane masts + exterior hoist rail mast → deep stepped shoring pit, dark excavated soil, concrete pile caps with rebar cages & double-stacked containers → iconic slip-formed central concrete elevator core leading 1.5–2.5 floors ahead of an open structural steel I-beam skyscraper skeleton + cantilevered climbing protection screens → curtain-wall / masonry cladding with subtle office-band work glow when powered → setback penthouse & exposed steel crown/spire topping-out.
- Zero `COPLANAR_STRICT` overlaps, strict dark-lot zero emissive, and full `detail()` LOD reduction.

## Real-Time 60 FPS Animations (`src/render3d/dynamic/constructionAnim.ts`)

Hooked into `DynamicLayer3D` (`dynamic3d.ts`) with **0 draw calls and 0 triangles when idle** (finished showcase city):
- **7 shared-material `InstancedMesh` pools** (max 9 draw calls including particles, `aInstLit` dark-lot gating, `markUsedRange`, `castShadow = true`):
  - Slewing crane upper assembly (`dyn-crane-jibs`: 4-phase pickup/loaded-slew/drop-off/return cycle)
  - Sliding red trolley (`dyn-crane-trolleys`), pendulum hoist cable (`dyn-crane-cables`), tier-tinted slung girder payload (`dyn-crane-payloads`)
  - Climbing exterior rack-and-pinion hoist cage (`dyn-hoist-cages`)
  - Vertex-shader spinning concrete mixer drum (`dyn-concrete-mixers`)
  - Hierarchical vertex-shader digging tracked excavator (`dyn-excavators`)
- **2 billboard particle batches** (`dyn-construction-dust`, `dyn-construction-sparks`): digging/mixer/site dust puffs, crackling blue-white & golden welding sparks, and a `1.5 s` completion unveil dust ring + golden glint when a site finishes at `100%`.
- **Zero-extra-draw-call crew & lighting:** patrolling/hammering hard-hat workers in the shared `worker` pool (capped at 40 closest sites) plus strictly `lit`-gated red aviation crane beacons, amber perimeter blinkers, night halogen site work lamps, and welding arc flashes via `LightDotPool`.

## UI Readout (`src/ui/hud.ts`, `src/ui/uxTooling.ts`)

- Tile Inspector displays `🏗️ Construction` with percentage, stage, size tier, pace, estimated ticks left, and top plain-language boost/penalty hints (e.g., `Strong Demand`, `No Water — Lay a water pipe or pump`).
- Floating 3D building card displays `Build: <pct>% · <stage>` while under construction.

## Verification

- `src/__tests__/constructionSim.test.ts` (9 tests): tier classification, gradual zone/upgrade/placement pacing, demand & all city factors, multi-tile dirtying, builder tier scaling, determinism, and `paceYearTicks` invariance.
- `src/__tests__/constructionRender.test.ts` (5 tests, `HEAVY_TESTS`): all 3 tiers × 4 stages × lit/dark × 4 rotations × 5 themes, strict coplanar zero-overlap, dark-lot zero emissive, LOD parity, and 141-structure coverage.
- `src/__tests__/constructionAnim.test.ts` (9 tests): showcase zero-cost idle, Small/Medium/Large/Mega animation pools, real-time motion, `cullR = 0`, dark-lot gating, completion burst lifecycle, and `dispose()`.
- Live Chrome Metal WebGL2 playtest confirmed `0` idle sites/cranes on finished showcase (`93` calls, `2.4 ms`), `14` active sites (`8` cranes, `6` hoists, `8` mixers, `2` excavators) at `1.3–1.7 ms/frame`, day & night visuals with dark-lot zero glow, live completion bursts, live inspector readout, and `0` console errors.
