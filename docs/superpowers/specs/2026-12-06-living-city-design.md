# A living city: supply-driven industry, decline and renewal, moving people, event banner, save/load road fix

Status: approved by the player in conversation (2026-12-06) on the basis of the audit and advisor findings below.
Calls the player has not answered are marked **(my call)** and can be overruled.

## Intent (the why)

The player wants the city to feel alive and to respond to itself:

1. Zoning industrial should "just make" the buildings the supply chain needs (granaries, supply warehouses, buildings
   that use the resources in the area) instead of a random mix.
2. Businesses that have no demand should go out of business, and new businesses that fill the unmet demand should take
   their place. Buildings should change with demand.
3. People should move. When an area becomes less desirable people leave and it decays into a slum; when it becomes nicer,
   better buildings replace the old poor ones.
4. The event notification is in the way: it should be dismissible and live in the top-right corner.
5. Bug: after saving and loading, some roads turn into highways. Roads must never change on a save/load round trip.

## Goals, non-goals, anti-goals

Goals: all five above, visible in the real game, deterministic and saved correctly, no frame-time regression.

Non-goals: per-person simulation, a per-tile occupancy array, new meshes per building, new music, changing the
macro-tick rate, rewriting the supply-chain solver.

Anti-goals (would make it a failure even if it "works"): buildings that flicker between types every tick; a granary
carpet from one drag; the whole city looking abandoned when unemployment is high; decline that cannot be recovered
from; a new full-map scan on the macro tick; saves that differ between a fresh run and a load.

## What exists today (audited from the code, line numbers approximate)

- Industrial picker: `pickArchetypeForZone` in `src/sim/civAi.ts` (~542-667). Terrain overrides, then weights from
  desirability inputs. Warehouse is a small minority; granary only in an `agri_food` district. Validity pool per tier:
  `isArchetypeValidForZoneTier` (~674). A building not valid for its zone/tier goes to redevelopment
  (~1254-1264), so validity must stay **static**.
- The supply-chain report has no per-commodity shortage; its causes are about road links and are empty with supply
  crises off (`supplyChain.ts:1753`). Real signals: net food (`civ.food` / `yields.netFood`, granary +2.5, warehouse
  +1.2, `civAi.ts` ~2897) and goods produced vs demanded (`citySystems.ts` ~5567). The game already requires a
  granary / market / warehouse within ~4.5 tiles to upgrade farms and other buildings
  (`evaluateTileUpgradeFactors`, `civAi.ts` ~3151-3176).
- Tier moves: up via `upgradeTarget` margin 8 (`densityDemand.ts`), down via `shouldDecline` / `shouldDensityDecline`,
  one 8% roll per civ per tick (`civAi.ts` ~1248-1277, 1639-1642). Tier I never declines. No in-tier type swaps.
- Blight: `blightLevel` in `neighborhoods.ts` (rises with pollution / crime / waste and no coverage; gated by the
  `disasters` crisis toggle). Nothing in `src/render3d` reads it. The `abandoned` building look (boarded, weathered,
  unlit) exists in ~200 archetypes but is set only by missing road / job or plague (`buildings3d.ts` ~239), and the
  `job` flag is city-wide (`citySystems.ts` ~5495-5506).
- Population is a civ-wide scalar (`engine.ts` ~3444-3501). No per-home occupancy.
- Event banner: `eventBannerHtml` (`src/ui/eventsView.ts`), `updateEventBanner` (`src/ui/hud.ts` ~1091), CSS
  `.event-banner-host` (`src/style.css` ~3726), fixed top-centre, no close button.

## Approaches considered

Industrial needs.
- A. Tilt weights from the supply-chain report. Rejected: the report has no commodity shortage and is empty with supply
  crises off.
- B. **Chosen (advisor's design):** a pure `computeIndustrialNeeds(ctx, civ, sys)` returns a per-pass **budget**
  (granaries from net food, goods makers from goods gap, a warehouse where freight is jammed). The picker also does a
  cheap local scan (radius ~4): farms / industry with no granary, market or warehouse within 4.5 tiles pull a granary or
  warehouse. Each pick spends the budget (in-pass reservation, so a 12-lot drag cannot all pick the same thing).
  Weights only; the `ctx.rng()` call sequence is unchanged (determinism). The validity pool stays static (add `granary`
  to the tier 1-2 industrial pool unconditionally; not warehouse at tier 1).
- C. Make granaries a dedicated zone or tool. Rejected: the player asked for automatic.

Decline, vacancy and renewal. **Chosen:** reuse the zone pass and candidate lists in `processZonesForCiv`; add a
reversible vacant state (reusing a saved field where possible), blight and desirability feed the existing `abandoned`
look, in-tier type re-rolls behind a hysteresis margin and the grace period, and renewal budget raised in
gentrifying districts. No new map scan; piggyback on passes that already walk the zoned list.

People moving. **Chosen:** keep occupancy **derived**, not stored: a home's fill is the civ occupancy scaled by that tile's
desirability and blight, computed from the `des` the zone pass already has; store or draw only on transitions. Optional
slow net emigration when the whole city's desirability is poor.

Event banner. **Chosen:** move to top-right, add a dismiss button.

## Design

### 1. Industrial zoning builds what the city needs (strong tilt)
- `computeIndustrialNeeds` (new file `src/sim/industrialNeeds.ts`, exported, pure) and a local-support scan.
- The tilt is **strong** (player: "pretty tilted"). Target: when a need or an unsupplied cluster exists, roughly half
  or more of new industrial lots in that pass go to the needed building, capped by the budget (granaries ≤ 2 per pass,
  warehouses ≤ 1) so one drag cannot flood. Terrain resource overrides (forest, hill, ore) still win.
- **(my call)** Applies with supply crises off too: it uses food and goods signals that exist regardless, and is help, not
  a hazard. AI civs get it as well (balance to be checked by a test over a seeded run).

### 2. Business turnover from demand
- A commercial or industrial building with sustained low demand (low customer access, a stockout that lasts N ticks, or
  score far below its tier minimum) becomes **vacant** (closed). Reversible. A vacant lot is re-picked by the zone pass,
  and the picker favours what the unmet demand needs (so a failed shop is replaced by the business that fills the gap).
- One roll per civ per tick throttle stays. Historic buildings and the 1-year grace period are exempt.
- In-tier type swaps happen only through vacancy / redevelopment (the validity pool stays static, so no churn).

### 3. Decline made visible
- Extend the `abandoned` flag with blight and low desirability; add the relevant state to the per-tile render hash;
  mark tiles dirty only when a threshold is crossed. Fix the city-wide `job` flag to pick the worst-off homes, not all.
- **(my call)** The soft part (desirability-driven vacancy and the abandoned look) always runs; blight spreading itself
  still follows the `disasters` crisis toggle.

### 4. Renewal / gentrification
- Gentrifying districts raise the per-tick upgrade budget; a vacant or poor building is replaced when land value rises;
  blight is cleared and `builtYear` stamped on rebuild. Respect `canRedevelopTile` and Historic Preservation.

### 5. People moving
- Derived per-home occupancy from desirability and blight; vacant / blighted homes empty, nicer ones fill. Feed the same
  score into the lit-window / abandoned look, jobs and tax. Optional slow civ-level emigration when desirability is poor.
  Player-visible text: a ticker line ("Residents are leaving X") and an inspector line, in plain language.

### 6. Event banner
- Moves to the top-right corner and gets a **×**. **(my call)** Dismissing hides that event only; the next event shows
  its banner again. A dismissed id is cleared when the world is replaced (as `dismissedInvasionId` already is).

### 7. Roads turning into highways after load
- Investigation result: the save/load round trip itself is clean (fuzzed all 65k tiles and all road styles; showcase and
  AI worlds compared before and after, zero road differences). Not reproduced as a pure save/load bug.
- The only runtime code that rewrites a road's style is traffic auto-widening in `civAi.ts` (~5258-5306, checked by hand):
  a road with `trafficLoad` >= 82 (level 2) or >= 88 (level 3) is upgraded, to `highway` at load >= 88 / 92, one tile per
  civ per tick. It has no `autoBuild` check, so it rebuilds the **player's** roads too, and it spends the civ's stone
  and gold. Loading resets the smoothed traffic volumes (`engine.ts` ~9215-9218), so the first ticks after a load see
  spiky unsmoothed loads: a plausible trigger, not proven.
- Second, smaller suspect: `linkDisconnectedRoadIslands` on load (`engine.ts` ~10245-10256) adds link roads that copy a
  neighbouring highway's style.
- Fix (the player said roads must not change): the player's civ never gets automatic road style changes; AI civs keep
  them. Never auto-assign `highway`; link roads added on load never copy `highway` / `highway_elevated`. Regression
  tests: a round trip leaves every road tile's structure, style and level unchanged; with heavy traffic forced onto
  the player's roads, ticking changes no road style; load-time linking creates no highway tiles. This goes in first,
  and is confirmed in the real game by loading a saved city and watching roads for a while.
- If the player still sees highways after this, the road style is being changed somewhere not found yet, and the
  investigation reopens with a copy of their save (the packed save is the thing to diff).

## Constraints
- CLAUDE.md rules: keep merged-batch rendering, no per-object meshes, LOD ranges, no music, tests assert behaviour,
  heavy files in `HEAVY_TESTS`, tick-based rules count `ctx.totalTicks`, years use the pace clock, new text in plain
  language, commit messages describe what the player sees.
- Shared type or save-field changes go in `src/types.ts` / `tileShape.ts` / the packed save first, before work is split.
- Macro tick must not gain a whole-map scan.

## Left to the builder
Exact thresholds and rates (tuned by a seeded multi-year test), which existing saved field carries the vacant state,
the render-hash bits, and the test layout. Each new sim rule gets a deterministic test in `src/__tests__/`.

## Verification
`npx tsc --noEmit`, `npm run build`, the new tests, the existing suites (main session runs the full suite), and a
playtest in the real game on port 5190 (event banner, a zoned industrial strip, a decaying district) using the
`playtest` skill.

## Advisor review (Fable, read-only) and what changed

The review checked the code behind this design. These corrections override anything above that disagrees with them.

**Vacancy state.** No existing saved field can carry "vacant" (`missingUtility`, `stockout` and `blightLevel` are all rewritten
every pass, and `buildProgress < 100` wipes `builtYear`). Add one optional tile field, `vacantSince?: number`, a
`ctx.totalTicks` stamp following the `falloutUntil` pattern in the packed save extras (`engine.ts` ~9773 / 10005), and list
it in `tileShape.ts` (the compile fails until it is listed). Undefined means occupied, so old saves load unchanged and
packed and full saves stay identical. "Nothing stored" is therefore wrong: one stamp is stored, the rest is derived.

**Throttle.** Do not reuse the 8% per-civ roll (`civAi.ts` ~1602): it is only drawn when candidates exist, so adding
candidates shifts the rng stream of every seeded test, and one event per ~12 ticks is invisible in a big city. Use a hashed
roll like `tileTierRoll` (~1622) and a separate closure budget of about `ceil(zoneBuildings / 150)` per tick, with the vacant
share capped near 8% per zone (counts from `tallyTierMix`). That cap guards the "whole city abandoned" anti-goal.

**Flicker control.** Close when the score is below the tier minimum minus 12 (reuse the `shouldDecline` margin). Reopen only
above the tier minimum and only after about 48 ticks vacant. Reopening stamps `builtYear`, so the existing one-year grace
protects it. Vacant lots keep their structure, so they need their own candidate list in the zone pass.

**Replacement.** One per-civ needs object per tick (net food, goods produced vs demanded, RCI demand), passed into the picker as
weights only, never into validity. A vacant lot may be replaced by a different building type that fills the unmet demand
(the player said new businesses should fill the demand). The tier-1 commercial pool is only tavern or market, so there is
little to swap to there; reopening as the same type is allowed.

**Industrial picker.** `granary` must be added to the general tier 1-2 industrial pool (today only `agri_food` tier 2 allows it).
The picker keeps its `ctx.rng()` draws exactly (one at the top, one more for tier 3). The budget is per tick (a pass builds
8-12 lots per tick), and the need is recomputed each tick, so it closes itself as buildings complete.

**People.** Do not sum per-home fills (they will not match the civ scalar, `civ.population = floor(civ.residents)`). A vacant
home contributes zero in `tileHousingCapacity` (`serviceCapacity.ts` ~276); the cap drops and the existing rule sheds residents
(0.6 per tick, `civAi.ts` ~3428). A vacant shop or factory contributes zero jobs (`citySystems.ts` ~5392). Per-home fill for the
inspector and window lights is computed on demand and never fed back. Watch for the AI housing-build logic reacting to a
cap drop together with the exodus (it could collapse AI civs): test over a seeded multi-year run.

**Render.** The abandoned look is computed in several places (`buildings3d.ts` 239, `civicExpansion.ts` 367, `renderer3d.ts` 709
and 123, `pedestrians.ts` 775): add one shared `isAbandonedLook(tile)` helper. Key the look on `vacantSince` and
`missingUtility` only; do not put raw blight in the render hash (it drifts every tick and would thrash chunk rebuilds). Fix the
city-wide `job` flag with a 101-bucket land-value histogram over the existing job-check list, not a sort.

**Performance.** Piggyback on the zone pass (`des` is already computed per zoned lot), the job-check loop and the existing civ tick.
Do not add another `recalculatePopAndCap` call (full map), a sort, or any `WeakMap` strain counter (a save would differ from a
fresh run; keep state on the tile).

**Player decisions still open (my defaults, overrule any):**
1. Relaxed mode (crises off) promises no blight. Default: boarded-up buildings can still appear there from low desirability
   alone, because that is the economy, not a hazard; blight itself stays off.
2. Replacement of a failed business by a different type: allowed (player asked for it).
3. Emigration: on. The player asked for people to leave areas that decline; a city with poor desirability shrinks slowly.

**Build order and ownership.**
0. Road fix (first; touches `civAi.ts` auto-widening and `engine.ts` link-on-load).
1. Contract by the lead: `vacantSince` in `types.ts`, `tileShape.ts`, `engine.ts` pack/unpack, `IndustrialNeeds` type, shared
   `isAbandonedLook`, and a save round-trip test.
2. Then in parallel with disjoint files: **A sim** (`civAi.ts`, new `industrialNeeds.ts`, `desirability.ts`, `densityDemand.ts`:
   needs-driven picker, then vacancy lists, then the renewal budget, in that order); **B city systems** (`citySystems.ts`,
   `serviceCapacity.ts`, `neighborhoods.ts`: jobs and housing from vacancy, `job` flag fix); **C render** (`buildings3d.ts`,
   `civicExpansion.ts`, `renderer3d.ts`, `pedestrians.ts`: abandoned look); **D UI** (`eventsView.ts`, `hud.ts`, `style.css`,
   `newsTicker.ts`: event banner and ticker text).
Risks, ranked: feedback spiral (vacancy lowers jobs and customers, lowering desirability); rng stream shifts breaking seeded
suites; chunk-rebuild thrash; AI civ collapse from the cap drop; save differing from a fresh run.
