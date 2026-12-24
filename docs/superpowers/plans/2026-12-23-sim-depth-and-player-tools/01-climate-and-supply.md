> Area spec for the plan in `../2026-12-23-sim-depth-and-player-tools.md`. It was written from a read-only check of
> `main` at 684caa3 on 2026-12-23. Line numbers move; search for the named function if one looks wrong.
> The throwaway probe scripts it mentions were not kept.

# Audit 1: Climate and sea level; supply chains and coal/oil

Base: origin/main 684caa3, 2026-12-23. Read-only audit. Probe scripts are in a throwaway probe folder (a.ts to d.ts; copy them into a folder inside the repo to run them with `npx vite-node`).

**Confidence labels.** *Reproduced* = a probe ran the real code and showed it. *Read* = seen in the code, not run.
**Timings** were taken on a 4-core machine shared with 4 other agents (load 5 to 9), so treat them as upper bounds; the ratios are more reliable than the milliseconds.

## Short version

Both requests are already built (the "Wave 3" and "Wave 3.5" commits, 82a1804, 195d76c, e0c08ee). The headline claims in the request are out of date. What remains is that several of the built parts are wrong, unbalanced or invisible:

1. **The sea can reach its maximum in about 8 minutes of play** (two of three rival worlds tested; the third peaked at 142 of 150 cm) and the player can barely affect it.
2. **Hurricanes are centred on the capital, not the coast**, so an inland city gets a "storm surge" with no water. The warning lasts 4 seconds.
3. **Goods still teleport**: a mill on an island with no bridge is "linked" to a farm on the mainland, and three warehouses with no road raise city-wide retail.
4. **Reserved coal is burned by things that should not use it**: each city re-evaluation takes a ton, including ones caused by building something or loading a save.
5. **Rivals never use climate diplomacy**, and the Carbon Tariff has three different formulas.

---

# Area 1: Sea level, storm surge, climate diplomacy

## 1.1 What exists

| Request item | Verdict | Evidence |
|---|---|---|
| Separate zero-carbon generators from sequestration | **Built** | `seaLevel.ts:38` `ZERO_CARBON_GENERATORS`, `:49` `ACTIVE_SEQUESTRATION_SINKS`; tests in `climateSurgeDiplomacy.test.ts` |
| Amplify hurricane surge when the sea is high | **Built, badly aimed** | `getSeaLevelSurgeProfile` (`seaLevel.ts:68`), used in `disasters.ts:573-635` and `telegraphedDisasters.ts:545` |
| Track per-civ emissions | **Built, crude** | `SeaLevelReport.byCiv`, filled in `stepSeaLevelTick` |
| Climate Accord | **Built, player only** | `diplomacy.ts:385`, button in `modals.ts` (~4150) |
| Carbon Tariff | **Built, inconsistent** | `diplomacy.ts:451`, payouts in `civAi.ts:5164` and `:8371` |

**Wrong in the request:** "currently wind/solar drain sea levels backward" is false. A city with only wind and solar holds the level steady (existing test, passes).

Also present: king tides from 60 cm, building damage from 100 cm, seawall / flood dam / quay / forest shielding, a 3D water lift, inspector rows, news lines, save/load of `seaLevelCm`, and the `disasters` crisis toggle. The four related test files pass (14 tests).

## 1.2 Problems

**C-a. The sea rises far too fast. (Reproduced. High impact.)**
`seaLevel.ts` adds `min(0.55, net * 0.12)` cm per tick. Starter worlds left to run, no player input:

| World | 60 cm (king tide) | 100 cm (damage) | 150 cm (maximum) |
|---|---|---|---|
| living_pantheon, seed 1 | before tick 150 | about tick 200 | peaked at 142 around tick 300, then fell to 110 by tick 400 |
| archipelago_realms, seed 7 | soon after tick 150 (56 cm) | before tick 250 | by tick 350 |
| twin_continents, seed 7 | before tick 200 | soon after tick 250 (95 cm) | by tick 350 |
| living_pantheon, no rivals | tick 150 | before tick 300 | by tick 400 |

A tick is 1.35 s and a gameplay year is 96 ticks, so king tides arrive in year 2 (3 to 4 minutes) and the scale can top out in year 4 (about 8 minutes). After that it mostly stays there for the rest of a session that is meant to last hours.

**C-b. The player has little influence. (Reproduced.)** On twin_continents at tick 200 the player's net was 0.06 of a world total of 2.18; at tick 400, 14.3 of 45.2. The world total drives everything and rivals never cut emissions.

**C-c. Emissions ignore building size. (Reproduced.)** A 1x1 level-1 factory and a 4x4 level-4 factory both emit 0.55. Sinks have the same flaw: each 1x1 park removes 0.14, so 13 small parks cancel a coal plant (1.8). Emissions also ignore whether the plant is running (Read).

**C-d. Hurricanes hit the capital, not the shore. (Reproduced.)** `telegraphedDisasters.ts:575` uses `civ.capital`; `pickSeasonDisasterKind` never checks for a coast. On twin_continents the capital is 18 to 46 tiles from water: "Hurricane landfall!" floods **0** tiles at both 0 cm and 120 cm. On living_pantheon (5 tiles from water) flooded tiles go 21 to 80 and city HP lost 48 to 715, so the amplifier itself works. Ordinary storms already pick a real shoreline (`stepNaturalStormsTick`, `disasters.ts:453`), which can be reused.

**C-e. The warning is 4 seconds. (Read.)** `DISASTER_WARNING_TICKS = 3`, at 1.35 s a tick; 1 second at top speed. I found no automatic pause or slow-down in `main.ts`. The player must read three options with costs in that time.

**C-f. Three different tariff formulas. (Display values reproduced; tick value computed from the code at `civAi.ts:8366-8383`.)** Example on a 10-gold route:

| My net / their net | Button promises | Economy panel shows | Tick pays |
|---|---|---|---|
| 0 / 5.4 | +14% (1.4) | +1.6 | +1.6 |
| 5.4 / 5.4 | 0 | **+1.6** | 0 |
| 10.8 / 5.4 | 0 | **+1.6** | 0 |
| 0 / 21.6 | +25% (2.5) | +2.0 | +2.5 |

The economy panel also never shows the loss when a rival tariffs *you*.

**C-g. Rivals never act on climate. (Reproduced + Read.)** 0 accords and 0 tariffs over 250 ticks; no AI code calls either toggle. An accord is accepted instantly at 42 trust, asks nothing of either side, and gives a full -15% from the first one, so later accords cut no more carbon. A tariff costs a little trust, has no retaliation, and can be levied during a war.

**C-h. King tides at 60 to 99 cm do almost nothing. (Read.)** `floodTimer` there pauses construction and trims desirability (-4). HP damage begins at 100 cm.

**C-i. Small things. (Read.)**
- `ActiveDisasterModifiers.surgeMultiplier` is computed and read only by a test. `getBilateralTradeMultiplier` takes `ctx` and discards it (`void ctx?.seaLevelReport`).
- The mayor's "green steward" bonus uses the *world* net carbon (`mayor.ts:533`), so rivals' factories take away your approval bonus.

**Performance: not a problem.** `stepSeaLevelTick` walks the whole map every tick (against the project rule) but costs 2.1 to 3.0 ms of a 214 to 342 ms tick, about 1%. The border-smog scan is 0.5 to 1.1 ms. I do not recommend a caching task; it adds risk for no visible gain.

## 1.3 Improvements, ranked

1. Slow the sea to a long-game threat (C-a). Highest value, small change.
2. Hurricanes that make landfall on your real shore, with time to respond (C-d, C-e).
3. Emissions that scale with building size, and a panel that says what is causing the rise (C-b, C-c).
4. One tariff rule used everywhere (C-f). Small and safe.
5. Rivals that sign, refuse, break and retaliate (C-g).

## 1.4 Tasks

Order: CL1, then CL2 (tune the pace on the corrected emissions), then CL4 before CL5. CL3 is independent.

### CL1. Emissions scale with building size, and the climate panel names the causes
- **Files:** modify `src/sim/seaLevel.ts`, `src/types.ts`, `src/ui/modals.ts` (climate block ~3478-3500), `src/sim/mayor.ts`; create `src/__tests__/climateEmissionsScale.test.ts`; check `seaLevelRise.test.ts`, `climateSurgeDiplomacy.test.ts`.
- **Interfaces:** `export function emissionOf(t: Tile): number`; `export function sequestrationOf(t: Tile): number` (both use the existing `lotAreaRatio` and level). `CivEmissionsSummary` gains `topEmitters: { structure: StructureType; count: number; carbon: number }[]` (max 4). Mayor bonus reads `byCiv[civ.id]`. No save field.
- **Tests:** "a 4x4 factory emits more than a 1x1 and no more than its area ratio"; "a 1x1 building emits exactly what it did before"; "top emitters are sorted and capped at 4"; "a rival's emissions do not remove the player's green bonus".
- **Size** M. **Risk:** world totals rise, so CL2 must follow in the same release. No #212/#213 conflict beyond nearby `types.ts` lines. **Model:** Sonnet.

### CL2. The sea rises over decades, not minutes
- **Files:** modify `src/sim/seaLevel.ts`, `src/sim/engine.ts` (save/load), `src/types.ts`; create `src/__tests__/seaLevelPace.test.ts` (add to `HEAVY_TESTS` if over 8 s).
- **Interfaces:** `export const SEA_RISE_MAX_CM_PER_TICK`, `SEA_FALL_MAX_CM_PER_TICK`, `SEA_CM_PER_NET_CARBON`; `export function seaLevelDeltaPerTick(net: number): number`. `SeaLevelReport` gains `cmPerPaceYear: number` and `yearsToNextStage?: number`. New saved field `WorldSnapshot.climatePace?: 2`; absent means an old save, whose level is capped at 30 cm once on load (see decision D1).
- **Watch:** the level is rounded to 2 decimals every tick, which would erase the new small steps. Store at least 4.
- **Tests:** "net carbon of 10 reaches 60 cm no earlier than pace year 15"; "small net carbon still moves the sea (not rounded away)"; "an old save at 150 cm loads at 30, once only"; "saving and loading a new-pace world keeps the level"; "falls when net is negative".
- **Size** M. **Risk:** save format (follow `add-save-field`, including `serialize()`); tests that assume quick rises. **Model:** Sonnet.

### CL3. Hurricanes land on your coast, with time to choose
- **Files:** modify `src/sim/telegraphedDisasters.ts`, `src/sim/disasters.ts` (export the shoreline search), `src/ui/hud.ts` (quick card), `src/types.ts`; create `src/__tests__/hurricaneLandfall.test.ts`; check `telegraphedDisasters.test.ts`, `climateSurgeDiplomacy.test.ts`.
- **Interfaces:** `export function pickHurricaneLandfall(ctx: WorldContext, civId: number, tick: number): Coord | null` (deterministic hash, bounded search around the civ's cities, prefers built-up exposed shore); `pickSeasonDisasterKind` never returns `hurricane` when it is null; `export function hurricaneExposure(ctx: WorldContext, d: TelegraphedDisaster): { exposed: number; shielded: number }`; `DISASTER_WARNING_TICKS_BY_KIND: Record<TelegraphedDisasterKind, number>`. `warningTicksTotal` is already saved, so there is no new field. Remove the unread `surgeMultiplier` (and its assertion in `wave35Polish.test.ts:398`).
- **Tests:** "landfall is a lowland tile within reach of water"; "a city with no shore never gets a hurricane"; "same tick and world give the same landfall, also after save/load"; "high sea floods more than low sea at a natural landfall"; "the card shows exposed and shielded counts".
- **Size** M. **Risk:** changes which disaster appears in seeded runs, so expect test updates. #212 changes one unrelated line each in `disasters.ts` and `hud.ts`. **Model:** Sonnet.

### CL4. One Carbon Tariff rule, shown honestly
- **Files:** modify `src/sim/diplomacy.ts`, `src/sim/civAi.ts` (two sites), `src/ui/modals.ts`; create `src/__tests__/carbonTariffRule.test.ts`.
- **Interfaces:** `export function carbonTariffEffect(imposerNet: number, targetNet: number): { imposerBonusPct: number; targetCutPct: number }`; `export function tradeRouteGoldFor(ctx: Pick<WorldContext, 'getCiv' | 'seaLevelReport'>, route: TradeRoute, civId: number): number`, used by both the tick and `computeEconomyBreakdown`. Drop the unused `ctx` argument of `getBilateralTradeMultiplier`. Refuse a new tariff during war.
- **Tests:** "economy panel trade gold equals what the tick pays" across the four rows in C-f; "a tariffed city sees its loss"; "no bonus when you emit more than the rival"; "no tariff during war".
- **Size** S. **Risk:** low; no save change. **Model:** Sonnet.

### CL5. Rivals take part in climate diplomacy
- **Files:** create `src/sim/climateDiplomacy.ts`, `src/__tests__/climateDiplomacyAi.test.ts`; modify `src/sim/engine.ts` (one call next to `stepDiplomacyAndCompetitionTick`), `src/sim/diplomacy.ts`, `src/types.ts`, `src/ui/modals.ts`.
- **Interfaces:** `export function stepClimateDiplomacyTick(ctx: WorldContext): void` (one civ pair per tick, by `totalTicks`); `export function willAcceptClimateAccord(ctx: WorldContext, from: Civilization, to: Civilization): { accept: boolean; reason: string }`. `BilateralStanding` gains saved optional `climateAccordSinceTick?: number`, `climateAccordBaseline?: number`. An accord has a target (cut below the baseline); a side that rises well above it is warned, then loses the accord and trust. A rival hit by a tariff may answer in kind. A rival's offer to the player uses the existing petition/dilemma card and never signs by itself.
- **Tests:** "a green peaceful rival offers an accord to a trusted neighbour"; "a heavy polluter refuses and gives a reason"; "breaking the target ends the accord after one warning"; "a tariffed rival may retaliate, never twice in the cooldown"; "standings survive save/load and old saves load"; "no rivals, no work".
- **Size** L. **Risk:** both standing-rebuild blocks in `diplomacy.ts` (~1000-1040) list every field by hand, so a new field is silently dropped every tick unless added there (the clone function copies unknown fields, but add the number clamps there). Determinism: use a tick hash, not `ctx.rng()`. **Model:** Sonnet (follows existing patterns).

---

# Area 2: Spatial supply chains, coal and oil

## 2.1 What exists

Two systems run side by side:

- **Freight network** (`supplyChain.ts`): a real shortest-path search over streets, rail, canals and elevated highways, with traffic jams, blockades and stockouts. Good quality, with cause and fix text.
- **Commodity matching** (`businessEcosystem.ts`): who buys what from whom. It has direct range (24 / 22 tiles), hub reach (warehouse 18, depot 24, transfer yard 30, logistics hub 34), hub capacity and supplier capacity.

| Request item | Verdict | Evidence |
|---|---|---|
| Hub reach instead of map-wide supply | **Partly built** | `businessEcosystem.ts:525`; but distance is straight-line and ignores roads and water |
| Supplier capacity | **Built, unfair order** | `supplierDefaultCap` (`:462`), `matchSpatialSupply` (`:636`) |
| Coal/Oil Reserve vs Export | **Built; coal is buggy, oil half-wired** | `coalSaleForPolicy` `constants.ts:212`, buttons in `supplyChainView.ts:115` |

**Wrong in the request:** "single-warehouse map-wide supply teleportation" no longer describes commodity matching. It still describes two other places (S-a and S-b).

## 2.2 Problems

**S-a. Goods cross water and gaps with no road. (Reproduced. High impact.)** Farm on one side of a 5-tile channel, food plant on the other, no bridge. Business panel: "B2B Linked: receives Grain (+16% output)". Freight network, same city, same moment: 0% of factories reached, problem `raw_cut_off`. The two halves of one panel contradict each other, and bridges, rail and ports are not needed for the bonus.

**S-b. Unconnected warehouses still boost the whole city. (Reproduced.)** Three warehouses with no road, 160 tiles away: bonus 0% to 18%, retail multiplier 1.00 to 1.08. `supplyChain.ts:1400-1403` counts every buffer hub, although the function works out later which are connected (`activeBufferHubs`).

**S-c. Reserved coal is consumed by re-evaluation. (Reproduced.)** `evaluateBusinessEcosystem` subtracts 1 ton (`businessEcosystem.ts:797`) and runs inside `evaluateCitySystems`, which has about 80 call sites in `engine.ts` (placing, zoning, budgets, loading).
- 5 evaluations in one paused tick: 50, 49, 48, 47, 46, 45.
- Save with 50 tons, load: 49. Load again: 48. This also breaks "save/load is deterministic".
- In live play it burns **2** tons a tick, because the tick evaluates twice.
- The top-bar rate (`coalDisplay.ts:36`) does not include this use.

Power has the right pattern already: the saved guard `powerBilledTick` (`utilities/power.ts`).

**S-d. Reserved oil does not feed the refinery. (Reproduced.)** With 200 t of reserved oil and no derrick, the refinery says "Needs upstream Crude Oil supplier". Reserved coal does feed a steel mill. Oil Reserve does have one real effect, 25% more value per ton in gas plants (`power.ts:244`, `:378`), which the policy buttons do not mention.

**S-e. Capacity goes to whoever is furthest north. (Reproduced.)** Buyers are served in map order. A farm with 4 units: two shops 20+ tiles north were stocked while 4 of the 6 shops beside the farm went without.

**S-f. Export contracts need no port. (Reproduced for the function; caller Read.)** Any truck trip inside the city counts as an export (`units.ts:1997`). With no port, a food contract completed for +77 gold. Missing a deadline costs nothing, and accepting has no downside.

**S-g. Unserved buyers are only a count. (Read.)** The panel says "Out of Reach 7 · Cap Shortfall 3" with no list, no jump button and no advice. It also shows "+N×4 goods", but the real bonus is calculated differently (`citySystems.ts:7180-7192`).

**S-h. Truck relief from rail depots ignores the rail. (Read only, medium confidence.)** `trafficSolver.ts:3431` sets the offload from the *number* of depots (32% + 14% each), whether or not a depot is on a line. The effect is limited to 7 tiles from a depot. Not planned below; S3 would make it easy to fix.

**Performance: fine.** Showcase city (1,150 player tiles): commodity matching 1.4 ms, freight network 3.3 ms, of a 223 ms tick. Three young cities at tick 400: under 0.2 ms each. Any new work should stay under about 1 ms per city per tick.

## 2.3 Improvements, ranked

1. Fix the coal drain (S-c). A true bug with a tiny fix.
2. Make deliveries follow the network (S-a, S-b). This is the heart of the original request.
3. Serve the nearest buyers first (S-e).
4. A list of unserved businesses with jump and fix (S-g).
5. Make Reserve oil and export contracts mean something (S-d, S-f).

## 2.4 Tasks

Order: S1 and S2 any time. S3, then S4, then S5 (same file). S6 and S7 after S1.

### S1. Reserved coal is used once per tick, and the top bar shows it
- **Files:** modify `src/sim/businessEcosystem.ts`, `src/sim/citySystems.ts` (~7178), `src/types.ts`, `src/ui/coalDisplay.ts`, `src/sim/engine.ts` (clamp on load); create `src/__tests__/coalReserveFeed.test.ts`; check `resourceSupplyChain.test.ts`, `coalHud.test.ts`, `coalSave.test.ts`.
- **Interfaces:** `evaluateBusinessEcosystem` stops changing the civ and reports `coalFeedTons: number`. New `export function billReserveFeed(ctx: Pick<WorldContext, 'totalTicks'>, civ: Civilization, report: BusinessEcosystemReport): void`. Saved optional `Civilization.reserveFeedBilledTick?: number`. `coalNetPerTick` subtracts the feed.
- **Tests:** "ten evaluations in one tick use at most 1 ton"; "a live tick uses exactly 1 ton"; "save and load does not change the stockpile"; "an old save without the guard loads"; "the top-bar rate matches the real change".
- **Size** S. **Risk:** small save field; follow `add-save-field`. **Model:** Sonnet.

### S2. Only connected warehouses give the warehouse bonus
- **Files:** modify `src/sim/supplyChain.ts`, `src/__tests__/support/supplyChainOracle.ts`, `src/ui/supplyChainView.ts`; test in `spatialSupplyChain.test.ts`.
- **Interfaces:** `SpatialSupplyChainReport` gains `connectedHubCount: number`; `logisticsHubBonusPct` uses it.
- **Tests:** "warehouses with no road give 0%"; "one joined warehouse gives 6%"; "the panel says how many are not connected".
- **Watch:** `spatialSupplyChainOracle.test.ts` compares every call with a reference copy. Change both together, or it fails.
- **Size** S. **Risk:** some cities lose up to 18%; mention it in the release note. **Model:** Sonnet.

### S3. Goods only travel where freight can go
- **Files:** create `src/sim/freightComponents.ts`, `src/__tests__/freightComponents.test.ts`; modify `src/sim/supplyChain.ts`, `src/sim/businessEcosystem.ts`, `src/sim/citySystems.ts`; update `supplyArchaeologyAerialDepth.test.ts` and `tickPerfEquivalence.test.ts` (both build disconnected roads and expect a link).
- **Interfaces:** `export interface FreightComponents { groupsOf(t: Tile): readonly number[]; connected(a: Tile, b: Tile): boolean }`; `export function buildFreightComponents(tiles: Tile[][], civ: Pick<Civilization, 'id'>, ownedTiles: readonly Tile[], unownedRail: readonly Tile[]): FreightComponents`. It labels connected groups across street, rail, canal/sea and highway layers using the same access rules as the freight search. `evaluateBusinessEcosystem(tiles, civ, ownedTiles?, freight?: FreightComponents)`; `matchSpatialSupply` gains the result `'not_connected'`; the report gains `notConnectedCount`. Not saved: rebuilt each full evaluation, and also when `reuseSupplyChain` is set.
- **Tests:** "no link across water without a bridge; link once the bridge is built"; "rail alone, or two ports, also link"; "a hub relays only if joined to both sides"; "adjacent buildings link with no road"; "agrees with the freight search on 50 seeded random layouts"; "same result after save/load"; "under 1 ms on the showcase city" (as a perf note, not a hard assertion).
- **Size** L. **Risk:** tick cost; balance (many current links vanish); one-way streets (treat groups as two-way and leave direction to the freight search). #212 adds one line to `businessEcosystem.ts` and a few to `citySystems.ts`, so rebase after it. **Model:** **Opus**, because it must match five movement layers and their access rules exactly without slowing the tick or disagreeing with the existing search.

### S4. Nearest buyers are served first
- **Files:** modify `src/sim/businessEcosystem.ts`; create `src/__tests__/supplyFairness.test.ts`.
- **Interfaces:** internal only: collect candidate links (direct before hub, then distance, then tile index as a fixed tie-break), then allocate. Processors keep priority over shops, and refineries run first.
- **Tests:** "shops beside the farm are stocked before shops 20 tiles away" (the S-e layout); "result does not depend on the order of owned tiles"; "total links never exceed supplier or hub capacity"; "never fewer total links than before on the showcase city".
- **Size** M. **Risk:** sort cost in large cities; measure on the showcase and on a hub-heavy city (commit 983ea54 fixed a slowdown there). **Model:** Sonnet.

### S5. "Who is waiting for goods?" list
- **Files:** modify `src/sim/businessEcosystem.ts`, `src/types.ts`, `src/ui/supplyChainView.ts`, `src/ui/modals.ts` (jump handler); create `src/__tests__/supplyShortageList.test.ts`.
- **Interfaces:** `export interface SupplyShortage { x: number; y: number; structure: StructureType; commodity: CommodityKind; reason: 'not_connected' | 'too_far' | 'supplier_full' | 'no_supplier'; fix: string }`; report gains `shortages: SupplyShortage[]` (max 8, grouped, worst first). Replace the "+N×4 goods" text with the real bonus.
- **Tests:** "each reason gives its own fix text"; "list is capped and ordered the same every time"; "text has no internal names"; "the goods number shown equals the goods number used".
- **Size** M. **Risk:** low. **Model:** Sonnet.

### S6. Reserve oil feeds the refinery, and the buttons say what they do
- **Files:** modify `src/sim/businessEcosystem.ts`, `src/sim/utilities/power.ts` (share the 1.25 constant), `src/ui/supplyChainView.ts`, `src/ui/oilDisplay.ts`; create `src/__tests__/oilReserveFeed.test.ts`; check `oilGasPlants.test.ts`.
- **Interfaces:** report gains `oilFeedTons: number`, billed by S1's `billReserveFeed`; `export const RESERVE_OIL_VALUE_MULT = 1.25`; `export function reservePolicyText(res: 'coal' | 'oil', p: ResourceTradePolicy): string`.
- **Tests:** "a refinery runs from reserved oil with no derrick"; "it stops when the reserve is empty"; "one ton per tick at most, once"; "Export policy never feeds the refinery from stock"; "each button explains its effect".
- **Size** S. **Risk:** low; needs S1. **Model:** Sonnet.

### S7. Export contracts need a port and carry a risk
- **Files:** modify `src/sim/exportContracts.ts`, `src/sim/units.ts` (~1997), `src/sim/citySystems.ts` (~7332), `src/ui/supplyChainView.ts`, `src/types.ts`; create `src/__tests__/exportContractsPort.test.ts`.
- **Interfaces:** `recordFreightDeliveryProfit(civ, chain, goldValue, units, opts?: { export?: boolean })`: city trips still earn their normal gold, but only port-bound ones fill a contract. `ExportContract` gains saved optional `penaltyGold?: number` (missed deadline; absent = 0, so running contracts in old saves keep their terms). Add coal and crude oil contracts that draw from the stockpile, so holding a reserve has a payoff. The accept button is disabled, with a reason, when there is no working port.
- **Tests:** "a city trip does not fill an export contract"; "no port, no progress"; "a missed deadline costs the stated amount, once"; "an oil contract takes oil from the stockpile and never below 0"; "old contracts load with no penalty".
- **Size** M. **Risk:** economy balance next to the running costs added in PR #208; save field. **Model:** Sonnet.

---

# Overlap with the open PRs

- **#212** adds two building types. In this area it touches `businessEcosystem.ts` (+1 line), `disasters.ts` (+1), `citySystems.ts` (+10/-1), `civAi.ts` (+3/-1), `engine.ts` (appends to `PACKED_STRUCTURES`), `types.ts`. No logic conflict. Land it first, then rebase. Its new `gay_bar` is registered as a nightlife venue, so it already buys goods.
- **#213** changes `water3d.ts` around `uSeaRise` but not the sea-level formula. CL2 changes only the number fed in. After both land, look at the shore at 0, 60 and 150 cm.

# Open decisions for the owner

- **D1. How fast should the sea rise?** Today: maximum in about 8 minutes. *Recommendation:* an unmanaged world reaches king tides around year 20 (about 40 minutes at normal speed) and damage around year 35. Old saves already above 30 cm restart at 30, so nobody loads into a flood they cannot reverse.
- **D2. How long should a disaster warning be?** Today: 4 seconds. *Recommendation:* 12 ticks (about 16 seconds) for hurricanes, no forced pause. An automatic pause is the alternative, but it interrupts.
- **D3. Should goods need a real connection?** This will cut bonuses in existing cities with gaps. *Recommendation:* yes; it is the point of the request, and S5 tells players exactly what to join up. Ship S3 and S5 in the same release.

# Suggested order

1. S1, S2, CL4 (small, safe fixes).
2. CL1 with CL2, and CL3.
3. S3, S4, S5 together.
4. S6, S7, CL5.

Totals: 12 tasks: 11 Sonnet, 1 Opus (S3).
