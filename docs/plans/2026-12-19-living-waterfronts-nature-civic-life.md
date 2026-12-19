# Living Waterfronts, Nature & Civic Life Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add (5) a modular Nature Reserve, (6) triggerable/seasonal Civic Spectacles and (7) a player-built Beach, Boardwalk, Pier and Marina waterfront, split across 6 parallel agents.

**Architecture:** Mirror the proven modular-complex pattern (`sim/seaport.ts` + `buildings/seaportBuildings.ts`): pieces are ordinary `StructureType`s, a pure sim module groups linked pieces into a "complex" with a tier, and the 3D side is merged-batch builders. Spectacles extend the existing city-event system (`sim/events.ts`, `render3d/dynamic/eventFx.ts`), not a new one. The lead lands a **stub-first contract** (Phase 0) so the six agents edit disjoint files.

**Tech Stack:** TypeScript, Vite, three@0.170 (WebGL2), vitest.

**Spec:** the user's brief, items 5-7 ("Living Waterfronts, Nature & Civic Life"), reproduced in `## What already exists` below. Long-form context: `docs/HANDOFF.md`, `docs/guides/adding-a-building.md`, `docs/features/city-events.md`, `docs/features/civic-waterfront.md`.

## Global Constraints

- Keep the vertex-colour merged-batch/instancing renderer: no per-building, per-person, per-boat or per-drone `THREE.Mesh`. Respect `detail()` / `farOnly()` LODs and `perfBudget.test.ts`.
- Anything measured in years uses `paceYear`, never `ctx.year` (`calendarClockGuard.test.ts`). Tick rules count `ctx.totalTicks`.
- Per-tick work scans slices, not all 65k tiles. Per-frame work lives in `stepRealtime`, not `stepWorldTick`.
- Roads keep the type they were built as (`roadTypeStays.test.ts`). Nothing here may retype a road.
- Player-visible text is plain language: what is wrong and what to build.
- No music. New tests assert behaviour; a file over ~8 s goes in `HEAVY_TESTS` (`vitest.config.ts`).
- New state that must survive save/load goes through the `add-save-field` skill. Complex summaries are derived each pass (like `CivSeaportSummary`); events are transient (like parades).
- Port 5189 is the player's. Agents never start dev servers and never run the full suite; the lead does both. Agents never commit, checkout, reset or stash.
- Commit messages say what the player sees change.

## What already exists (do not rebuild)

| Brief item | Already in the repo | Real gap |
|---|---|---|
| 5 Reserves | `botanical_dome` (2x2), `observation_tower`, `zoo` (4x4) as standalone buildings; waterfalls (`Tile.hasWaterfall`, streams, plunge spray), reefs (`water3d` `reefBoost`), geothermal vents (`terrain3d`) as render decor; modular pattern in `sim/seaport.ts`, `sim/aviation.ts` | No snap-together reserve complex; setpieces are not sim-visible anchors; no lodge, trail, enclosure, aquarium; domes can't be placed on rough terrain |
| 6 Spectacles | `parade` event + `parade_float` units on road routes (`events.ts`); `harbor_fireworks` event (`spectacleOnly`, New Year/milestones, `findBayFireworkPoint`); ambient summer regatta boats (`boats.ts`, `regattaSailboats`); `startCityEvent` debug hook | Nothing is player-triggerable; no regatta *event* (course, race, winner); no drone show; parades are road-only (no plazas); no seasonal schedule beyond New Year |
| 7 Waterfront | `sculpt_beach` brush (Pantheon toolbar, `terraformBrushes.ts`); `beach_boardwalk` park style; `beach_resort`; `beachWellbeing`; dock->marina auto look (`civic.ts buildMarina`) | No normal-toolbar beach paint; no boardwalk strip, pier with arcade/rides, or placeable marina berths/club; no leisure-economy tie |

## Review Focus

Failure modes the brief implies but no single task would otherwise pin (each is tested in the owning task):

1. Terraforming erases the waterfall/reef a reserve was built beside: tier is recomputed, nothing throws, the lodge keeps tier 1 (A1).
2. Triggering a regatta with no navigable water, a drone show by day or with no landmark: refused with a plain reason, **no gold deducted** (A5).
3. A pier or marina berth that would cut the only navigable channel to a seaport/dock is refused with a plain reason (A3).
4. Old saves without the new fields load; save/load mid-spectacle does not leave stale `eventSurgeLoad` on route tiles (A5).
5. Painting beach never touches roads, buildings, wonders or deep water (A3).

---

## Phase 0: Contract (lead only, one commit, before any agent starts)

Agents build against this; nothing else edits these shared files during Wave 1.

- [ ] **P0.1 `src/types.ts`:** add `StructureType` members `'reserve_lodge' | 'nature_boardwalk' | 'wildlife_enclosure' | 'coastal_aquarium' | 'shore_boardwalk' | 'arcade_pier' | 'marina_berth' | 'yacht_club'`; `ToolId` members `civ_<each of those>` and `paint_beach`; `CityEventKind` += `'regatta' | 'drone_show'`; `CityEvent` += `course?: Coord[]` (regatta waypoints, tile coords), `trigger?: 'auto' | 'player' | 'season'`, `winner?: number` (regatta boat index); `CivNatureReserveSummary { complexes: number; bestTier: 0|1|2|3; arrivalWeight: number; wellbeing: number }` and `CivWaterfrontSummary { leisureScore: number; arcadeIncome: number; berths: number; wellbeing: number }` as optional `Civilization.natureReserve?` / `.waterfront?`.
- [ ] **P0.2 `src/sim/constants.ts`:** `STRUCTURE_DEFS` and `TOOL_DEFS` entries for each new type (copy `cargo_quay` / `civ_cargo_quay`), `getMultiTileSize` sizes: lodge 2x1, enclosure 2x2, aquarium 3x2, arcade_pier 2x1, marina_berth 2x1, yacht_club 2x1, boardwalks 1x1 (`dragLine: true`). Costs are placeholders the owning agent tunes. `paint_beach`: brush tool (gold per tile) wrapping `beachBrush`.
- [ ] **P0.3 `render3d/buildings/registry.ts`:** `STRUCTURE_COVERAGE` entries (`'building'`) and stub builders (one `slab` each) exported from `natureReserveBuildings.ts` and `waterfrontBuildings.ts` (both created empty-but-valid here).
- [ ] **P0.4 Hook stubs, one call site each in shared files:** `engine.ts` placement path calls `reservePlacementVeto(st, x, y, tiles)` (new `sim/natureReserve.ts`) and `waterfrontPlacementVeto(st, x, y, tiles)` (new `sim/waterfront.ts`), both returning `string | null` (plain-language refusal) and both stubbed to `null`; `citySystems.ts` calls `refreshCivNatureReserve(ctx, civ)` and `refreshCivWaterfront(ctx, civ)` (stubs set the summary to zeros); `tourism.ts` adds `civ.natureReserve?.arrivalWeight ?? 0` to arrival weight; `happiness.ts` adds `natureReserve?.wellbeing` and `waterfront?.wellbeing`; `smartTools.ts` search keywords for each tool; `engine.ts` tool->structure mapping beside line ~5643. Stubs add zero behaviour change.
- [ ] **P0.5 `main.ts` `__isoDebug`:** add `triggerSpectacle(kind, x, y)` (calls A5's function once it exists; stub returns `null`) and `setStructure(type, x, y)` convenience if absent, so render agents can look at their work without sim finished.
- [ ] **P0.6 Verify:** `npx tsc --noEmit` clean; `npx vitest run src/__tests__/structureCensus.test.ts src/__tests__/modularSeaport.test.ts` still pass. Commit "Prepare shared hooks for nature reserve, spectacles and waterfront".

## File ownership (disjoint during Wave 1)

| Agent | Owns (create/modify) |
|---|---|
| **A1** Reserve sim + UI | `sim/natureReserve.ts`, `ui/reserveInspector.ts`, `__tests__/natureReserve.test.ts` |
| **A2** Reserve 3D | `render3d/buildings/natureReserveBuildings.ts`, `__tests__/natureReserveBuildings3d.test.ts` |
| **A3** Waterfront sim + UI | `sim/waterfront.ts`, `ui/waterfrontInspector.ts`, `__tests__/waterfront.test.ts` |
| **A4** Waterfront 3D | `render3d/buildings/waterfrontBuildings.ts`, `render3d/buildings/beachLife.ts`, `__tests__/waterfrontBuildings3d.test.ts` |
| **A5** Spectacles sim + UI | `sim/events.ts`, `sim/spectacles.ts`, `ui/eventsView.ts`, parade-float spawn in `sim/units.ts`, `__tests__/spectacles.test.ts` |
| **A6** Spectacles 3D | `render3d/dynamic/eventFx.ts`, `eventFxLogic.ts`, `boats.ts`, `__tests__/spectacleFx.test.ts` |

An agent needing a change outside its list stops and reports to the lead.

---

## A1: Nature Reserve sim, placement, tiers, inspector

### Task A1.1: Setpiece anchors and placement

**Files:** Modify `src/sim/natureReserve.ts`; Test `src/__tests__/natureReserve.test.ts`

**Interfaces:**
- Produces: `type SetpieceKind = 'waterfall' | 'reef' | 'canyon' | 'geothermal'`; `findNaturalSetpieces(tiles: Tile[][], x0: number, y0: number, x1: number, y1: number): Array<{ kind: SetpieceKind; x: number; y: number }>`; `reservePlacementVeto(st: StructureType, x: number, y: number, tiles: Tile[][]): string | null`; `RESERVE_PIECES` (lodge, trail, enclosure, aquarium, plus existing `botanical_dome`, `observation_tower`); `isReservePiece(st)`.
- Consumes: `Tile.hasWaterfall`, `Tile.terrain`/`elevation`, climate from `sim/climates.ts`.

- [ ] **Step 1: Failing tests**: `finds a waterfall setpiece where hasWaterfall is set` (expect one `waterfall` at that tile); `finds a canyon where a river tile has cliffs >= 2 elevation on both sides`; `reef = >= 12 shallow water tiles within radius 3 of the query tile on tropical/atoll climates only`; `a dome beside a setpiece may sit on a 1-elevation slope and on trees without clearing them` (placement veto null, tile elevation and tree resource unchanged after placement); `the same dome 20 tiles from any setpiece keeps the old flat-dry-land rule` (veto non-null, message names "flat dry land"); `coastal_aquarium needs a shore tile`; `reserve_lodge placed on deep water is refused with a plain reason`.
- [ ] **Step 2:** `npx vitest run src/__tests__/natureReserve.test.ts` -> FAIL.
- [ ] **Step 3:** Implement the functions above. Setpiece scan is chunk-sliced (caller passes bounds) and memoised by `renderDirtyVersion`. Placement near a setpiece (radius 6) relaxes slope/tree checks but never overwrites terrain.
- [ ] **Step 4:** Run -> PASS. Keep this file's own `tsc` errors at zero.

### Task A1.2: Complexes, tiers, effects

**Interfaces:** Produces `collectReserveComplexes(tiles, civId): ReserveComplex[]`, `reserveTier(c: { lodges: number; trails: number; enclosures: number; domes: number; towers: number; aquariums: number; setpoints: number }): 0|1|2|3`, `refreshCivNatureReserve(ctx, civ): void` (fills `CivNatureReserveSummary`), `RESERVE_LINK_GAP = 2`. Tiers: 1 Trailhead = lodge + >= 2 trail segments; 2 Nature Reserve = tier 1 + (>= 1 enclosure or dome) + a setpiece within 6 tiles; 3 World Heritage Reserve = tier 2 + dome + enclosure + tower + (aquarium or >= 6 trail segments). Arrival weight per tier 20 / 55 / 110, stacked with diminishing returns via `SEAPORT_STACK_FACTORS`-style factors.

- [ ] **Step 1: Failing tests**: `pieces within the link gap form one complex, a gap of 3 makes two`; `tier 1/2/3 thresholds exactly as above` (table-driven); `no setpiece nearby caps the complex at tier 1`; `terraforming the waterfall away drops the complex from 2 to 1 without throwing` (Review Focus 1); `arrivalWeight feeds evaluateCivTourism` (tourism report rises when a tier-2 complex is added); `wellbeing raises civ happiness by a bounded amount (<= +6)`; `a complex owned by another civ is not counted`.
- [ ] **Step 2-4:** Run fail, implement, run pass. Per-tick cost: group via flood fill over pieces only (list from the structure census, not a full-map scan).

### Task A1.3: Inspector and player text

**Interfaces:** Produces `reserveInspectorHtml(complex: ReserveComplex): string`, mirroring `seaportInspectorHtml`.
- [ ] **Step 1: Failing test**: `inspector names the tier, lists missing pieces in plain words ("Add a Wildlife Enclosure to reach Nature Reserve") and the setpiece found`.
- [ ] **Step 2-4:** fail, implement, pass. Wire into the inspect panel via the one existing seaport-inspector hook point that P0.4 left (if none, report to lead).

---

## A2: Nature Reserve 3D

### Task A2.1: Piece builders

**Files:** Modify `src/render3d/buildings/natureReserveBuildings.ts`; Test `src/__tests__/natureReserveBuildings3d.test.ts`

**Interfaces:** Produces `buildReserveLodge`, `buildNatureBoardwalk`, `buildWildlifeEnclosure`, `buildCoastalAquarium` as `(lot: Lot) => void`, registered through P0.3 stubs. Existing `botanical_dome` / `observation_tower` builders are **not** edited here (see Task A2.2).
- Look: lodge = timber-and-stone gabled hall with a wraparound veranda and lantern glow at night; trail = raised plank boardwalk that auto-orients and links to neighbouring trail/lodge (use `localSides` like `railWorldSides`); enclosure = rock-and-glass habitat with a pond or savanna patch and 2-3 instanced-style animal silhouettes as `detail()`; aquarium = curved glass wave-roof hall with a lit blue interior (`e` glow only when `lit`) and an outdoor tide-pool deck.

- [ ] **Step 1: Failing tests** (follow `aviationBuildings3d.test.ts`): `each reserve type emits >0 triangles and is deterministic (two builds identical)`; `no builder emits NaN positions`; `lit adds emissive vertices, unlit adds none`; `detail props vanish in the far LOD (far triangles <= 60% of near)`; `triangle count of each piece is within +-25% of civic design A median` (perf guard).
- [ ] **Step 2-4:** fail, implement with `kit.ts` helpers and `lot.r(salt)` for variety, pass.

### Task A2.2: Dome and tower snap-in looks

- [ ] **Step 1: Failing test**: `a botanical_dome adjacent to a reserve_lodge uses the snap variant (boardwalk stub on the shared edge, still the same footprint)`. Implement as a `districtVariant`-style swap in **this file only** (export `reserveDomeVariant(lot)`); the one-line registry hook is added by the lead in Wave 2 (listed in Integration).
- [ ] **Step 2-4:** fail, implement, pass.

---

## A3: Waterfront sim (beach paint, boardwalk, pier, marina), economy, inspector

### Task A3.1: Beach paint and boardwalk

**Files:** Modify `src/sim/waterfront.ts`; Test `src/__tests__/waterfront.test.ts`

**Interfaces:** Produces `paintBeach(tiles, centre: Coord, radius: number, strength: number): { touched: Coord[]; skipped: number }` (thin wrapper over `terraformBrushes.beachBrush`, exported there only as a function reference the lead adds in P0; if not exported, A3 asks lead), `waterfrontPlacementVeto`, `isWaterfrontPiece(st)`.

- [ ] **Step 1: Failing tests**: `paint_beach turns land within 3 tiles of water into sand and never changes a road, building, wonder or deep-water tile` (Review Focus 5; assert structure + terrain unchanged on a seeded mixed strip); `painting costs gold per touched tile and refuses at 0 gold`; `shore_boardwalk needs a land tile within 2 tiles of water and is drag-placeable as a line`; `a boardwalk on a wholly inland tile is refused with "Build boardwalks within 2 tiles of the water"`.
- [ ] **Step 2-4:** fail, implement, pass.

### Task A3.2: Pier, marina berths, club, leisure economy

**Interfaces:** Produces `collectWaterfrontComplexes(tiles, civId)`, `waterfrontLeisureScore(c: { sandTiles: number; boardwalks: number; piers: number; berths: number; clubs: number }): number`, `refreshCivWaterfront(ctx, civ)` filling `CivWaterfrontSummary`. Arcade income per tick = `1.5 * piers * min(1, sandTiles / 12)` gold; wellbeing `min(6, leisureScore / 10)`. Berths count only with a `yacht_club` within `WATERFRONT_LINK_GAP = 2` and are exported as `listBerthTiles(tiles, civId): Coord[]` for A5's regatta start line.

- [ ] **Step 1: Failing tests**: `arcade_pier must have >= 1 tile over water and touch a boardwalk or road`; `a pier or berth that would cut the only navigable channel to a dock/seaport is refused with a plain reason` (Review Focus 3, use `isNavigableWater`); `income scales with sand tiles and caps at 12`; `marina_berth without a yacht_club contributes 0 berths`; `existing dock->marina auto look still resolves (civic.ts untouched)`; `beachWellbeing from beach_boardwalk park style is unchanged by the new summary` (no double counting); `listBerthTiles returns only operating berths`.
- [ ] **Step 2-4:** fail, implement, pass.

### Task A3.3: Inspector

- [ ] **Step 1: Failing test**: `inspector lists leisure score, arcade income and what to build next in plain words`. Steps 2-4 as above.

---

## A4: Waterfront 3D

### Task A4.1: Boardwalk, pier, berth, club builders

**Files:** Modify `waterfrontBuildings.ts`; Test `waterfrontBuildings3d.test.ts`
**Interfaces:** Produces `buildShoreBoardwalk`, `buildArcadePier`, `buildMarinaBerth`, `buildYachtClub` as `(lot: Lot) => void`.
- Look: boardwalk = cedar planks, rail posts, bollard lamps, connects to neighbours; pier = timber deck on pilings with arcade hall (neon `e` glow at night), Ferris wheel and a small coaster hoop as `detail()`, seaward lamp; berth = floating pontoon with finger slips and 1-3 moored craft (reuse `marinaReach`/`smallBoat` from `civicKit.ts`, do not copy them); club = white clapboard hall with a signal mast and burgee flag.
- [ ] **Step 1: Failing tests**: deterministic and non-empty for each type; `pier geometry reaches over water tiles only (no triangles over land beyond the apron)`; `arcade emissive only when lit`; `Ferris wheel is detail() (absent in far LOD)`; `triangles per piece <= the marina's (civic.ts) median + 25%`.
- [ ] **Step 2-4:** fail, implement, pass.

### Task A4.2: Beach life

**Files:** `beachLife.ts`. **Interfaces:** Produces `emitBeachLife(f: Frame, lot: Lot, sandTiles: number): void`, called by the boardwalk and club builders (own call sites).
- [ ] **Step 1: Failing tests**: `summer emits umbrellas, towels and lifeguard stand props; winter emits none`; `prop count scales with sand tiles and is capped at 24 per lot`; `all props are detail()`.
- [ ] **Step 2-4:** fail, implement via `lot.season` flags, pass.

---

## A5: Spectacles sim + UI

### Task A5.1: Regatta, drone show, plaza parades

**Files:** Modify `sim/events.ts` (kinds, `EVENT_KIND_INFO`, `buildParadeRoute` plaza support), create `sim/spectacles.ts`; Test `__tests__/spectacles.test.ts`

**Interfaces:** Produces `buildRegattaCourse(tiles, start: Coord): Coord[] | null` (4-6 navigable water waypoints looping back, from the nearest berth via A3's `listBerthTiles` if present else any dock/shore), `findDroneShowAnchor(ctx, civId): { x: number; y: number; venue: StructureType } | null` (landmark: town_hall, opera_house, stadium, wonders, observation_tower), `isNight(ctx): boolean` (reuse the sim's existing day/night field; find it with `rg dayTime src/sim/engine.ts`).

- [ ] **Step 1: Failing tests**: `regatta course has 4-6 waypoints, all navigable water`; `no water -> buildRegattaCourse returns null`; `drone show anchors on a landmark and returns null with none`; `a parade that starts beside a town_square park includes >= 1 plaza tile in route and still has 12..30 tiles`; `regatta event has a deterministic winner index from the event id hash (no ctx.rng)`; `spectacleOnly events skip gold payout and happiness (existing rule) but regatta/drone_show from a player trigger pay a small gold bonus`.
- [ ] **Step 2-4:** fail, implement, pass. Extend `EVENT_KIND_INFO` with icons/labels, `eventDurations` as `harbor_fireworks`.

### Task A5.2: Triggering, costs, seasons

**Interfaces:** Produces `triggerSpectacle(ctx: WorldContext, civId: number, kind: 'parade' | 'regatta' | 'harbor_fireworks' | 'drone_show', x: number, y: number): { ok: true; event: CityEvent } | { ok: false; reason: string }`; `SPECTACLE_COST = { parade: 150, regatta: 200, harbor_fireworks: 250, drone_show: 400 }`; `SPECTACLE_COOLDOWN_TICKS = 12` per kind; seasonal rule: one auto regatta per `paceYear` in Summer when >= 2 berths exist; New Year / milestone fireworks stay as they are.

- [ ] **Step 1: Failing tests**: `trigger deducts the cost and starts the event with trigger 'player'`; `no water -> refused "Build a Marina Berth or Dock on open water first", gold unchanged` (Review Focus 2); `drone show by day -> refused "Drone shows start after dark", gold unchanged`; `cooldown refuses a second trigger within 12 ticks`; `insufficient gold -> refused`; `summer auto regatta starts once per paceYear with 2 berths and not with 1`; `save/load mid-parade leaves no stale eventSurgeLoad after the next tick` (Review Focus 4: clear route loads on load, fixing the known gap in `docs/features/city-events.md`).
- [ ] **Step 2-4:** fail, implement, pass. Spawn/steer `parade_float` units in `units.ts` along the (plaza-inclusive) route.

### Task A5.3: UI

- [ ] **Step 1: Failing test** (`eventsView` string test): `City Hall > Events shows a "Host a spectacle" row with the four buttons, their cost, and a disabled reason in plain words`.
- [ ] **Step 2-4:** fail, implement in `ui/eventsView.ts` calling `triggerSpectacle`; pass.

---

## A6: Spectacles 3D

### Task A6.1: Regatta rendering

**Files:** Modify `eventFx.ts`, `eventFxLogic.ts`, `boats.ts`; Test `__tests__/spectacleFx.test.ts`
**Interfaces:** Consumes `CityEvent.course`, `.winner`, `.phaseProgress`. Produces pure `regattaBoatPose(course: Coord[], boat: number, progress: number, winner: number): { x: number; z: number; heading: number; heel: number }` and `REGATTA_FLEET = 8`.
- [ ] **Step 1: Failing tests**: `all boats start at course[0] at progress 0 and finish at course[0] at 1`; `the winner is first at progress 1`; `poses are on the course polyline +- 0.3 tile`; `heel is bounded to 0.35 rad`; `no new meshes: the scene's dynamic child count is identical with and without a regatta` (instanced via `boats.ts` sail geometry); `buoys use the event-fx point sprites`.
- [ ] **Step 2-4:** fail, implement, pass.

### Task A6.2: Drone show and synced harbor fireworks

**Interfaces:** Produces `droneFormationAt(t: number, index: number, count: number, anchor: { x: number; y: number }): { x: number; y: number; z: number; colour: number }` (formations cycle: ring -> ship -> heart -> city-name arc every 6 s) and `DRONE_COUNT = 240`.
- [ ] **Step 1: Failing tests**: `drones stay within 6 tiles of the anchor and above roof height`; `formation changes every 6 s deterministically`; `count never exceeds DRONE_COUNT and point sprites stay within the existing event-fx capacity`; `drone show draws nothing by day (nightFactor < 0.3)`; `harbor_fireworks started by a player renders the same as the New Year one (reuses findBayFireworkPoint)`.
- [ ] **Step 2-4:** fail, implement with `this.add.add(...)` sprites; pass.

### Task A6.3: Parade floats on plazas

- [ ] **Step 1: Failing test**: `float poses follow a route that includes plaza tiles without snapping to road centrelines on them`. Steps 2-4: fail, implement (render-side only), pass.

---

## Wave 2: Integration (lead, after all six report)

- [ ] Review each agent's diff (read the files, not the summary); fix cross-file mismatches. One-line hooks: registry hook for `reserveDomeVariant`; `marina` auto look vs. `marina_berth` precedence; `listBerthTiles` consumed by regatta.
- [ ] `npx tsc --noEmit`; new test files that run > 8 s go into `HEAVY_TESTS`; `npm run check` (build + full suite).
- [ ] Playtest skill on port 5190: paint a beach, build boardwalk + pier + marina, trigger regatta at day, drone show at night, build a reserve beside the showcase waterfall at (142,107). Capture night shots (`art-review`) and check triangle/draw-call deltas against `perfBudget.test.ts`.
- [ ] `perf-profile` skill: drone show + regatta + parade running together stay within the event-fx point budget.
- [ ] Docs: `docs/features/nature-reserves.md`, `docs/features/civic-spectacles.md`, `docs/features/beach-pier-marina.md`; update `docs/features/city-events.md` (new kinds, closed parade-save gap); `write-handover` Status log line in `docs/HANDOFF.md`.
- [ ] `land-change` skill: branch, PR, merge.

## Dependency map

```
Phase 0 (lead) ──┬─> A1 ──┐
                 ├─> A2   │
                 ├─> A3 ──┼─> Wave 2
                 ├─> A4   │   (A5 uses A3.listBerthTiles; falls back to docks until then)
                 ├─> A5 ──┤
                 └─> A6 ──┘   (A6 tests on synthetic CityEvents; does not wait for A5)
```

Wave 1 runs all six at once. The only soft coupling is `listBerthTiles` (A3 -> A5), covered by the dock fallback.

## Self-review notes

- Spec coverage: 5 -> A1/A2 (snap-together domes, boardwalk trails, enclosures, towers, lodge, aquarium, no terrain bulldozing); 6 -> A5/A6 (parade floats on plazas, regatta, harbor fireworks, drone shows, trigger + seasonal); 7 -> A3/A4 (paintable beach, boardwalk, pier with arcade/rides, marina). No gaps.
- Names are consistent across tasks: `listBerthTiles`, `triggerSpectacle`, `findNaturalSetpieces`, `refreshCivNatureReserve`, `refreshCivWaterfront`.
- Numbers (tier weights, costs, income, drone count) are starting values; owning agents may tune them but must keep the tests' structure.
