# Calendar pacing

The player said seasons and years went by far too fast: one year was 12 macro ticks, about 16 s at 1×, so a
season lasted about 4 s. The seasons were first slowed to a 90 minute and then a 2 hour cycle while the year number
kept moving every 16 s. The player then asked for the current split (2026-11-26, round 3):

- **Seasons:** a whole Spring → Winter cycle in about **1 hour** at 1× (a season every ~15 minutes).
- **Years:** a gameplay year of about **2 minutes** (96 ticks) instead of 16 s.
- **Gameplay speed:** unchanged. Ticks keep their speed, and buildings still go up as soon as there is demand.

The macro tick rate, and everything that runs once per tick (growth, construction, Gold, AI, supply chain, crises),
are untouched.

## Model: two clocks on one tick

`WorldState.stepWorldTick()` still runs every 1.35 s at 1× (0.68 s at 2×, 0.34 s at 4×; `main.ts`). On every tick
it calls `advanceCalendars()`, which moves two clocks:

| Clock | Fields | Rate | Read by |
|---|---|---|---|
| **Season cycle** | `year`, `month`, `season`, `calendarTick` | one cycle per `yearLengthTicks` ticks (default 2664, ~1 h) | everything seasonal. Its own cycle count (`year`) is never shown as a date |
| **Pace (gameplay) clock** | `paceYear`, `paceMonth`, `paceMonthTick` | one year per `paceYearTicks` ticks (96 in production, 8 ticks a month; 12 in scenarios and tests) | the year number players see, and every gameplay rule written in years |

- **One date format everywhere.** The HUD, the City Hall chart and table, the Calendar Pace panel, the chronicle
  (victory, restore), the news and the screenshot caption show the pace year, with the season beside it where a
  season fits: `formatGameDate(paceYear, season)` gives "Year 42 · ❄️ Winter". No label shows the season cycle's own
  count, so two year numbers can never disagree.
- **Yearly rules vs real-time cadences.** A rule written in years (raid gates, deal cooldowns, building age, "N years of
  war", scenario deadlines) reads the pace clock and so follows the 2-minute year. A cadence that must keep its
  real-time rate (history samples, growth, construction, AI loops, UI refresh) counts ticks and never reads it. See
  the round 3 audit below.
- `calendarTick` is the tick offset within the season cycle (0 to `yearLengthTicks - 1`). `month` is
  `1 + floor(calendarTick * 12 / yearLengthTicks)`, and `season` follows from `month` (`seasonForMonth`).
- `paceMonthTick` counts ticks inside the pace month (0..7 on the 96-tick year, always 0 on a 12-tick year). The pace
  month rolls when it reaches `paceYearTicks / 12`, the pace year after month 12.
- A history sample is taken whenever the pace clock is a multiple of `HISTORY_SAMPLE_TICKS` (12) ticks into its year:
  every 12 ticks, as before. On a 12-tick pace year that is exactly the year roll, so the suite sees no change.
- All of this is integer arithmetic, so the sim stays deterministic.
- A season change still calls `markAllRenderDirty()`. That now happens 4 times a cycle (about every 15 minutes), so
  nothing may rely on it to redraw tiles. The render dirty-tile list is consumed and trimmed by the
  active renderer every frame (`WorldState.trimRenderDirtyTiles`, read by sequence position via `dirtyTileSeqBase`;
  the 3D renderer is the only reader, and the 2D renderer, which draws tiles directly, just trims),
  and the tile changes the old 3-tick full redraw used to hide (power / shortage / tram flags rebuilt by
  `evaluateCitySystems`, era re-stamps, territory, plague, road upgrades, the heal miracle) now call `markTileDirty`.
  Tests: `renderDirtyList.test.ts`, `calendarDefault.showcase.test.ts`.
- Writing `world.month` directly, as older tests and tooling do, still works. The next tick (or
  `setYearLengthTicks`) moves `calendarTick` to the start of that month; `getYearFraction` / `getSeasonProgress` are
  pure and only report that position (the renderer calls them every frame). A month below 1 means
  "just before month 1", which matches the old `month++`.
- Helpers live in `src/sim/calendar.ts`:
  - `monthForCalendarTick`, `seasonProgress`, `yearFraction`.
  - `formatGameDate` gives "Year 42 · ❄️ Winter" (it replaced `formatCalendarDate`'s "Yr 3 · Early Spring").
  - `formatTicksAsRealTime` gives "3 min 14 s" (real time at 1×).
  - `describeCalendarSpan(ticks, paceYearTicks)` gives "4 months" or "3 years" in pace years.
  - `ticksUntilPaceYear`, `paceTicksIntoYear`, `paceMonthTicks`, `normalizePaceYearTicks`.
- `WorldState.getSeasonProgress()` and `getYearFraction()` expose fractional progress for visuals.
  `setCalendarDate(year, month)` puts the season cycle at the start of a month without moving the pace clock (the
  showcase uses it). `setPaceYearTicks(n)` changes the pace year length, keeping the pace year and month and
  clamping the sub-month counter (scenarios use it).

### Setting

- **World → 📅 Calendar Pace** (`renderWorld` in `src/ui/modals.ts`) sets the season cycle. It offers five presets
  (`YEAR_LENGTH_PRESETS`). Each is a multiple of 12 ticks, so all months are the same length.

  | Preset | Ticks per cycle | Cycle at 1× | Season at 1× |
  |---|---|---|---|
  | Classic (16 s) | 12 | 16 s | 4 s |
  | 30 min | 1332 | ~30 min | ~7.5 min |
  | 1 h (default) | 2664 | ~59.9 min | ~15 min |
  | 2 h | 5328 | ~2 h | ~30 min |
  | 3 h | 7992 | ~3 h | ~45 min |

  The 90 min preset (3996) was removed in round 3. A stored preference of 3996 no longer matches a preset, so the
  existing rule ignores it and clears the key; that player gets the new 1 h default.
- **The pace year is not a player setting.** `CALENDAR_DEFAULTS.paceYearTicks` (`PACE_YEAR_TICKS` = 96) applies to
  every non-scenario world; scenario worlds get `SCENARIO_PACE_YEAR_TICKS` (12). It is not saved: `restoreFromSnapshot`
  derives it from `activeScenario`.
- `WorldState.setYearLengthTicks(n)` keeps the position in the cycle as a fraction, rounded down and kept inside the
  current month (`rescaleCalendarTick`), so the month and season never jump. It doesn't touch the pace clock or any
  gameplay timer.
- **The player's choice wins over the save's.** Picking a preset stores it in localStorage
  (`YEAR_LENGTH_PREFERENCE_KEY`, loaded into `CALENDAR_DEFAULTS.playerYearLengthTicks`), and from then on every world
  the player gets runs on it: new games, the showcase, browser saves, imported saves and old saves. **It does change
  gameplay.** Season drives power and water demand, harvest and growth, so a longer cycle makes each season's effects
  last longer. It does not change the pace clock, so raid gates, deal cooldowns and AI timing are the same. A player
  who never picked one gets the save's length (or the default). A stored value is accepted only if it matches a
  preset; anything else is ignored and the key removed.
- **Scenarios ignore the setting and keep their real-time length.** Every scenario world runs on the Classic 12-tick
  season cycle (`SCENARIO_YEAR_LENGTH_TICKS`) and a 12-tick pace year (`SCENARIO_PACE_YEAR_TICKS`). Their deadlines and
  medals are written in pace years (`durationYears` 12–16, medals by years left), so a 12-year scenario still lasts
  144 ticks (~3 min 14 s) and is as hard as before. `startScenario` sets both, and `restoreFromSnapshot` keeps them for
  any save with an `activeScenario` (the player's choice is not applied to it). The World modal locks the presets while
  a scenario is active.
- **Saved** in both snapshot formats as `yearLengthTicks`, `calendarTick`, `paceYear`, `paceMonth` and
  `paceMonthTick`. Undo and redo keep the current season-cycle setting, like the crisis switches; `startScenario` does
  not: it always uses Classic.
- **Old saves.** Saves without `paceMonthTick` (from before round 3) resume at the start of their pace month. Their
  `paceYear` carries over unchanged and from then on advances every 96 ticks; every year stamp in them (deal
  `cancelledYear`, `builtYear`, scenario `deadlineYear`) is a pace year, so it still compares correctly. Saves from
  before calendar pacing have none of the pacing fields: they load on the default cycle, with the season cycle at the
  start of the saved month and the saved `year` / `month` as the pace clock (the old calendar *was* the pace clock).
- **New worlds** use `CALENDAR_DEFAULTS.yearLengthTicks` (2664) and `CALENDAR_DEFAULTS.paceYearTicks` (96) in
  production. This covers the constructor, the showcase and old saves. New worlds started from the World modal (map
  presets, the showcase button) use the player's cycle; scenarios use Classic.
- **Tests**: `src/test/vitestSetup.ts` sets `CALENDAR_DEFAULTS.yearLengthTicks = 12` and
  `CALENDAR_DEFAULTS.paceYearTicks = 12` for the whole suite. The existing tests were written against the
  one-month-per-tick calendar; on it the sim behaves as before. `calendarPacing.test.ts`,
  `calendarDefault.showcase.test.ts` and `paceYearConstruction.test.ts` set the real defaults for their production
  checks. To test the real defaults anywhere else, set both fields and restore them afterwards.

### Day and night

Unchanged: `dayTime += 0.014` per real second at 1×, about 71 s per day, so there are about 50 days in a 1 hour
season cycle and about 2 in a gameplay year. The day/night cycle and the calendar were never linked, so nothing
needed to change.

## Audit

### Round 3: the 96-tick gameplay year (2026-11-26)

Started from `grep -rnE "paceYear|paceMonth|CLASSIC_YEAR_TICKS|ticksUntilPaceYear|describeCalendarSpan"` and every
`/ 12`, `% 12`, `* 12` in src/sim, src/ui and main.ts (none of the bare 12s means "a year in ticks": they are radii,
power formulas, map offsets and a minimap frame counter), plus every year label. Groups:

- **(a) Yearly rule.** Follows the new ~2 minute gameplay year, so it happens about 8× less often in real time. The
  player accepted this.
- **(b) Real-time responsiveness.** Keeps today's real-time rate: converted to a tick count equal to today's, or
  checked to count ticks already.
- **(label)** A year shown to the player. All now show the pace year (the one-date rule).

| Use | Where | Group | Now |
|---|---|---|---|
| Periodic raids from pace Year 6 | `worldTension.ts` `stepScoutAndTensionTick` | a | Tick 480 (~10.8 min) on a new world, was tick 60. **Flagged**: a long first-raid grace. The showcase starts at pace Year 42, so it is open there |
| Titan sieges join the raid pool from pace Year 8 | `worldTension.ts` | a | Tick 672 (~15 min), was 84. **Flagged** with the raid gate |
| Repealed deal can't be re-chartered for 2 years (petition filter) | `deals.ts` `generateAdvisorPetition` | a | 192 ticks (~4.3 min), was 24 |
| Same cooldown when accepting, "for another 4 min 19 s" | `deals.ts` `acceptBusinessDeal` | a | Via `ticksUntilPaceYear`, which now counts the sub-month counter |
| `acceptedYear` / `cancelledYear` stamps | `deals.ts` | a | Pace years, unchanged |
| Building age `paceYear - builtYear`; `builtYear` stamp | `neighborhoods.ts` `evaluateNeighborhoods` | a | Ages one year per 96 ticks |
| Historic Preservation designates buildings aged 10+ years | `neighborhoods.ts` | a | 960 ticks (~22 min), was 120. **Flagged**: the charter does nothing visible for its first ~22 min |
| Heritage points grow with age | `neighborhoods.ts` `computeBuildingHeritagePoints` | a | Follow the pace-year age, 8× slower |
| Historic Preservation description | `districts.ts` | a (label) | "buildings standing 10+ years (~22 min at 1×)" |
| Peace indemnity "60 Gold per year of war" | `aiRivalry.ts` peace offers | a | Divides war ticks by `paceYearTicks` (was 12). **Flagged**: the per-year part of a suing AI's indemnity is now ~8× smaller (a 200-tick war pays 150 + 60×2 instead of 150 + 60×17) |
| AI peace line "after N years of war" | `aiRivalry.ts` `makeAiPeace` | a (label) | `describeCalendarSpan(ticks, paceYearTicks)`: pace years, matching the HUD (was the season cycle) |
| "The war has dragged on for N years" headline | `rivalNews.ts` `collectWarNews` | a (label) | Same, pace years. The 72-tick cadence is unchanged |
| Scenario `startYear` / `deadlineYear`, medal by years left, deadline failure | `scenarios.ts` | a | Scenario worlds run a 12-tick pace year, so a 12–16 year scenario still lasts 144–192 ticks and medals are as hard as before |
| Scenario time limit label "3 min 14 s" | `scenarios.ts` `scenarioDurationLabel` | a (label) | `durationYears * SCENARIO_PACE_YEAR_TICKS` |
| HUD / news scenario time left | `scenarios.ts` `scenarioTicksLeft` (hud, newsTicker) | a | Reads the world's own pace year length and sub-month counter |
| Year-stamped ids `pet-`, `crisis-`, `rbid-`, `bond-`, `fest-` | `deals.ts`, `factions.ts`, `diplomacy.ts`, `finance.ts`, `newsTicker.ts` | a | Unchanged. Spacing does not matter: the first four also carry `totalTicks` or `nextId()`, and news headline ids are not used to de-duplicate (`fest-` only shows while a festival runs) |
| HUD date | `hud.ts` | label | `formatGameDate(paceYear, season)`: "Year 42 · ❄️ Winter" (was the season cycle's "Yr 1 · Early Spring") |
| City Hall history sample label | `engine.ts` `recordHistorySample`, `modals.ts` `historyDateLabel` | label | Samples store `year: paceYear` and `season`; older samples with a `month` get the season from it |
| City Hall live chart point | `modals.ts` `renderHistoryChart` | label | `year: paceYear`, `season` |
| Calendar Pace panel "Today" | `modals.ts` `renderWorld` | label | `formatGameDate`; the panel now says it sets the season cycle and gives the gameplay year's length |
| Victory record year and chronicle "in Year N" | `engine.ts`, Pantheon modal "Yr N" | label | Pace year |
| "Restored … (Year N)" chronicle | `engine.ts` `deserialize` | label | Pace year |
| World's Fair dilemma "In Year N" | `regional.ts` `evaluateMilestoneDilemma` | label | Pace year (`Pick<WorldContext, 'paceYear' \| 'tiles'>`) |
| Relic "Unlocked Yr N" (`foundYear`) | `warfare.ts` | label | Pace year |
| Invasion / regional bid `startedYear` | `warfare.ts`, `diplomacy.ts` | label | Pace year (never read) |
| Screenshot caption and file name "Year N" | `main.ts` | label | Pace year |
| Showcase date | `showcaseCity.ts` | a | Pace Year 42, month 4, counter 0; season cycle Summer of cycle 42. Unchanged |
| History sample cadence | `engine.ts` `advanceCalendars` | b | Every `HISTORY_SAMPLE_TICKS` (12) ticks of the pace year, ~16 s, as before. It used to fire on the pace-year roll, which would have become every 96 ticks |
| City Hall chart's synthetic previous point | `modals.ts` `renderHistoryChart` | b | `totalTicks - HISTORY_SAMPLE_TICKS` (was `CLASSIC_YEAR_TICKS`) |
| City Hall "covers X of play; one season lasts Y" note | `modals.ts` | b | Already ticks; Y is now ~15 min |
| Growth, zoning, construction progress, AI build and growth planning, supply chain, districts | `civAi.ts`, `citySystems.ts`, `units.ts`, … | b | Checked: none reads the pace clock. `paceYearConstruction.test.ts`: seed 2026, 192 ticks, 923 buildings completed on a 12-tick and on a 96-tick pace year (identical, and the same 15,840 population) |
| HUD / UI refresh | `hud.ts` metrics key on `totalTicks` | b | Checked: ticks, not years |
| Tick-based timers (raid cadences, cooldowns, truces, bonds, festivals, macro cycles, …) | see "Already tick-based" below | b | Checked, unchanged |

Counts: 16 yearly-rule rows in group (a) (5 of them labels of a yearly rule), 10 label rows, and 6 rows in group (b),
2 of them converted (history cadence and the chart's synthetic point) and 4 checked. Flagged: the raid and titan
gates, Historic Preservation and the peace indemnity. No balance was changed to compensate.

The tables below are the earlier audits (rounds 1 and 2). Where they say "12 ticks a year" for the pace clock, read
`paceYearTicks` (96 in production); where they list a label on the slow calendar, round 3 moved it to the pace year.

### Rounds 1 and 2: categories

The audit started from `grep -rnE "\.(year|month|season)\b" src` (204 hits in 28 non-test files) and then followed
destructured and `Pick<WorldContext, 'year'>` uses, year-stamped ids, "per year" wording and month arithmetic.
Categories:

- **(a)** Purely calendrical. It follows the slow calendar.
- **(b)** An elapsed-time gameplay gate written in years. It moved to the pace clock, so it keeps the same tick
  count as before (1 year = 12 ticks).
- **(label)** Display text or metadata only.

Most of the 204 grep hits are season arguments threaded through the 2D sprite renderer (`src/render/`, 151 hits).
Those rows are grouped below.

### Clock core

| Use | Where | Cat. | What changed |
|---|---|---|---|
| `month++` / year roll / season derivation | `engine.ts` `stepWorldTick` → `advanceCalendars`, `applyCalendarTick` | a | Calendar advances by `calendarTick`; season from month as before |
| History sample on year roll | `engine.ts` `advanceCalendars` → `recordHistorySample` | b | Fires on the pace-year roll (every 12 ticks, as before). Samples now also carry `month` and `tick` |
| Snapshot `year` / `month` | `toSnapshot`, `serialize`, `restoreFromSnapshot` | a | Plus `yearLengthTicks`, `calendarTick`, `paceYear`, `paceMonth`; old saves migrate as above |
| Showcase `year = 42; month = 4; season = 'Summer'` | `showcaseCity.ts` | a + b | `setCalendarDate(42, 4)` on the world's calendar, plus pace clock 42/4, so the showcase's year-gated gameplay (raids, titans) is open at once, as before |
| `getSeasonForMonth` | `engine.ts` | a | Delegates to `seasonForMonth` (calendar.ts) |

### Gameplay gates converted to the pace clock (category b)

| Use | Where | What changed |
|---|---|---|
| Periodic raids only from Year 6 (`year >= 6`) | `worldTension.ts` `stepScoutAndTensionTick` | `paceYear >= 6`: tick 60, as before |
| Titan sieges join the raid pool from Year 8 | `worldTension.ts` | `paceYear >= 8`: tick 84 |
| Repealed deal can't be re-chartered for 2 years (petition filter) | `deals.ts` `generateAdvisorPetition` | `paceYear - cancelledYear < 2` (`DEAL_RECHARTER_COOLDOWN_YEARS`) |
| Same cooldown when accepting, with a message "until Year N" | `deals.ts` `acceptBusinessDeal` | Pace clock; message is now "for another 23 s" (`formatTicksAsRealTime`) |
| `acceptedYear` / `cancelledYear` stamps | `deals.ts` | Store `paceYear` (field names kept for saves) |
| Scenario `startYear` / `deadlineYear` | `scenarios.ts` `initScenarioOnWorld` | `paceYear` + `durationYears` (12–16 pace years = 144–192 ticks) |
| Scenario medal by years left; deadline failure | `scenarios.ts` `evaluateScenarioProgress` | Pace clock |
| Scenario start chronicle "Deadline Year N" | `scenarios.ts` | "time limit 3 min 14 s" (`scenarioDurationLabel`) |
| HUD scenario badge "⏳ Yr 5/13" | `hud.ts` | "⏳ 2 min 40 s left" (`scenarioTimeLeftLabel`) |
| News headline "(Year 5/13)" | `newsTicker.ts` | Time left, or "deadline passed" |
| Scenario card "12 Years" | `modals.ts` World modal | "3 min 14 s limit (at 1×)" |
| Ids stamped with the year: petition `pet-…`, council crisis `crisis-…`, regional bid `rbid-…`, bond `bond-…`, festival headline `fest-…` | `deals.ts`, `factions.ts`, `diplomacy.ts`, `finance.ts`, `newsTicker.ts` | `paceYear`, so ids read as before. The festival headline id would otherwise repeat for every festival in a slow year |
| City Hall chart live point "already sampled this year?" | `modals.ts` `renderHistoryChart` | Compares the sample `tick` (old samples: their year against `paceYear`) |

### Calendrical uses (category a): they follow the slow calendar

| Use | Where | What changed |
|---|---|---|
| Seasonal power demand ×1.00–1.32 | `citySystems.ts` (peak power, `seasonPowerMult`) | Nothing. A season now lasts ~30 min (see "Risks") |
| Season in the city-systems cache key | `citySystems.ts` `getCachedCitySystems` | Nothing |
| Seasonal water demand; Summer water crisis | `gridCrises.ts` `evaluateUtilityPeakCrises` | Nothing |
| Harvest multiplier on food | `civAi.ts` (economy), `units.ts` (gatherers) | Nothing |
| Growth multiplier | `civAi.ts` (two growth paths) | Nothing |
| Advisor weather line names the season | `advisors.ts` | Nothing |
| HUD season pill and atmosphere readout | `hud.ts` `syncEnvironmentReadouts` | Nothing |
| HUD date "Yr 1 · Spring" | `hud.ts` | `formatCalendarDate`: "Yr 1 · Early Spring", so there is visible progress inside a 30 min season |
| Season multipliers in City Hall / utilities panels | `modals.ts` | Nothing |
| 3D seasonal colour grade, snow cover, winter flurries | `render3d/fx/weather3d.ts` | Grade and snow cover blend across the year via `seasonLookAt(season, yearFrac)`. Autumn colour creeps in over the last third of Summer; snow builds over late Autumn and melts in the first quarter of Spring. Rain vs snow and flurries stay on the sim season. Cost: a few multiplies per frame; no chunk work |
| Renderer passes the season to weather | `render3d/renderer3d.ts` | Also passes `state.getYearFraction()` (not when `seasonOverride` is set) |
| 3D terrain, trees, rural variants take a `season` | `terrain3d.ts`, `buildings3d.ts`, `buildings/ruralVariants.ts`, `perf/sceneBudget.ts` | Nothing. The renderer always passes 'Summer' (seasons were switched off for the 3D chunks at the user's request), so no chunk rebuilds depend on the calendar |
| 2D sprite renderer seasonal art (trees, foliage, snow, roofs) | `render/sprites.ts`, `urbanFabric.ts`, `architecture/*.ts`, `buildingCache.ts`, `buildingDetails.ts` (151 hits) | Nothing. Discrete per season; the full re-render on a season change is now rare. No per-month art steps exist, so there are no flat stretches followed by a jump other than the season change itself |
| `markAllRenderDirty()` on a season change | `engine.ts` | Kept; now 4 times per year |
| Screenshot caption / file name "Year N" | `main.ts` | Nothing (calendar year) |
| Victory record year and chronicle | `engine.ts`, Pantheon modal | Nothing (calendar label) |
| "Restored … (Year N)" chronicle | `engine.ts` `deserialize` | Nothing |
| Regional bid text "In Year N" | `regional.ts` | Nothing |
| Relic "Unlocked Yr N" (`foundYear`) | `warfare.ts`, Pantheon modal | Nothing |
| Invasion / regional bid `startedYear` | `warfare.ts`, `diplomacy.ts` | Nothing (never read; calendar stamp) |
| AI peace line "after N years of war" | `aiRivalry.ts` `makeAiPeace` | `describeCalendarSpan`: "after 3 years of war" on the classic calendar, "after 2 months of war" on the 90 min year (it used to divide ticks by 12) |
| City Hall trends chart labels "Yr N" | `modals.ts` | Each sample is labelled with its calendar date and how long ago it was taken ("5 min 12 s ago"), because 24 samples span ~6.5 min and would otherwise all read "Yr 1" |

### Already tick-based (checked, no change)

None of these read the calendar:

- `TENSION_RAID_GRACE_TICKS`, scout and invasion cooldowns, the 54- and 18-tick raid cadences.
- Bond payments per tick (`finance.ts`), deal Gold per tick.
- The deity switch, festival, crisis, lobby, tribute and charter cooldowns (per tick in `stepWorldTick`).
- AI rivalry `minWarTicks` / `truceTicks`.
- The rival news standings cadence, the petition every 10 ticks, regional bid `remainingTicks`.
- Council crises from tick 8.
- AI growth planning per tick.
- The supply chain and districts (no calendar use at all).
- Tour steps: `tourDayOverrideFor` only overrides `dayTime`.
- The minimap (no season use).

### PR #29 (Gameplay Wave 3), audited after merging main

#29 added `neighborhoods.ts`, `disasters.ts`, `macroFinance.ts`, `envoysAndCharters.ts`, `aiNaval.ts` and
`peaceOffers.ts`, and changed the engine, finance, diplomacy, districts, rival news and modals. Its calendar uses:

| Use | Where | Cat. | What changed |
|---|---|---|---|
| Building age `paceYear - builtYear`; `builtYear` stamped on first evaluation | `neighborhoods.ts` `evaluateNeighborhoods` | b | Reads `paceYear` (was `ctx.year`). Age is elapsed time: on the 90 min calendar the old code would have aged a building one year per ~90 min |
| Historic Preservation designates buildings aged 10+ years | `neighborhoods.ts` | b | 10 pace years = 120 ticks, as on main |
| Heritage points grow with age | `neighborhoods.ts` `computeBuildingHeritagePoints` (via age) | b | Follows the pace-clock age |
| Historic Preservation description "10+ year buildings" | `districts.ts` | b (label) | "buildings standing 120+ ticks (~2.7 min at 1×)"; round 3: "10+ years (~22 min at 1×)" |
| `builtYear` tile extra (`by`) in saves | `engine.ts` serialize / deserialize, `tileShape.ts` | b | Unchanged format. Saves from main before this merge stamped the old calendar year, which is the pace clock, so ages carry over |
| Peace indemnity "per year of war" (`ticks / 12`) | `aiRivalry.ts` peace offers | b | Already tick-based; now divides by `CLASSIC_YEAR_TICKS` to say so |
| "The war has dragged on for N years" headline (`ticks / 12`) | `rivalNews.ts` `collectWarNews` | a (label) | `describeCalendarSpan` with the world's year length ("6 years" on classic, "3 months" at 90 min). The 72-tick cadence (`WAR_DRAG_INTERVAL`) is unchanged |
| Macro cycles (`durationTicks` 12–14, 3-tick forecast) | `macroFinance.ts` | tick | No change: already ticks |
| Envoy cooldown, envoy and summit buffs (10–14t), truces (+60 ticks) | `envoysAndCharters.ts` | tick | No change |
| Substation outage ticks, flood timers, emergency modes | `disasters.ts` | tick | No change |
| Bond refinancing, effective coupon, reserve fund | `finance.ts`, `macroFinance.ts` | tick | No change: payments are per tick and no rule reads the year |
| AI mercenaries, grain imports, festivals, budget governor, naval invasions | `civAi.ts`, `aiNaval.ts` | tick | No change |

No #29 code reads `season` or `month`. Its new saved fields (macro cycle, tax policy, reserve fund, emergency mode,
envoy and colony state, `builtYear`, `blightLevel`, `floodTimer`) sit beside the pacing fields and load as before.
`wave3Polish.test.ts` round-trips them, and `calendarPacing.test.ts` loads a Wave 3 save without pacing fields.

### Counts

- 5 clock-core rows (the calendar itself, the history cadence, saves, the showcase date).
- 13 rows of category (b), converted to the pace clock, plus 6 (b) rows from PR #29 (building age, Historic Preservation, heritage, its description, the `builtYear` save stamp, the peace indemnity).
- 22 category (a) rows, grouped, plus 1 from PR #29 (the war-length headline). This includes the label rows; the 151 hits in the 2D sprite renderer are one row.
- About 20 timers in the last list were checked and are already tick-based.

## Risks and what to watch

- **Yearly rules are ~8× slower in real time.** Accepted by the player, but four feel noticeably different on a new
  (non-showcase) world: the first periodic raid can't come before ~10.8 min and titan sieges before ~15 min; Historic
  Preservation needs ~22 min of building age; a suing AI's indemnity grows by 60 Gold per ~2 min of war instead of
  per 16 s. None was rebalanced; tune them in `worldTension.ts`, `neighborhoods.ts` and `AI_RIVALRY_CFG` if needed.
- **Seasonal balance is sustained, and the season-cycle setting is part of it.** The seasonal multipliers average out
  the same over a cycle, but each season now lasts ~15 min. Winter has −22% harvest, −8% growth and +32% power demand
  for 15 minutes; Summer has +22% water demand (the Summer water crisis) for 15 minutes. A city that was fine on the
  4 s average can hit a real Winter brownout or a Summer water shortage. It affects AI civs equally. Because the
  Calendar Pace choice changes how long these stretches last, it is a gameplay setting (scenarios are exempt).
- **One gameplay year ≈ 1/28 of a season cycle.** A season spans about 7 gameplay years, so the HUD reads "Year 42 ·
  ❄️ Winter" for several years in a row. That is the intended split: the year number counts gameplay, the season
  shows the weather.
- **History samples saved before round 3** (they have a `month` and no `season`) stored the season cycle's own year.
  The City Hall chart labels them with that number until they scroll out (60 samples, ~13 min of play).
- **2D renderer** (classic mode): seasons still switch in one step at the boundary, now every ~15 min.
- **The clocks drift apart.** On a production world `year` and `paceYear` differ. Any new rule that means "N years
  have passed" must use `paceYear` (or `totalTicks`), and any new real-time cadence must count ticks (not pace months).
  Any new year label uses `formatGameDate(paceYear, season)`. Use `year`, `month` and `season` only for seasonal
  effects.

## Tests

- `src/__tests__/calendarPacing.test.ts` (fast, ~20 s, 24 tests). It covers:
  - season-cycle maths (222 ticks a month, 666 a season, presets with `hr1` the default and no `min90`, formatting,
    normalisation);
  - pace maths at 96 (8-tick months, `paceTicksIntoYear`, `ticksUntilPaceYear`, `normalizePaceYearTicks`);
  - a world stepping 100 ticks: pace month every 8 ticks, year at tick 96, history every 12 ticks labelled with the
    pace year;
  - the sub-month counter through both save formats, a save without it (resumes at the start of the month) and junk;
  - scenario worlds on a 12-tick pace year, also after save and load; `setPaceYearTicks`;
  - one date: the restore chronicle, history samples and `formatGameDate` all name the pace year;
  - the production defaults on new worlds and the showcase (Summer of Year 42), season and year rolls with exactly one
    re-render per season change, changing the cycle mid-year, old-save migration, undo keeping the setting;
  - the raid gate (tick 480 on 96, 60 on 12), the 192-tick deal cooldown, scenario ticks left, determinism and the
    continuous season blend.
- `src/__tests__/calendarDefault.showcase.test.ts` (heavy; was `calendar5328.showcase.test.ts`): the showcase for 200
  ticks across Summer → Autumn on both production defaults (one season change, pace year every 96 ticks, history every
  12 labelled with the pace year and season, one-year HUD date, no NaN, dirty list kept up), and a new world for 680
  ticks (seasons change at ticks 10 and 676, pace year every 96 ticks).
- `src/__tests__/paceYearConstruction.test.ts` (heavy): same seed for 192 ticks on a 12-tick and a 96-tick pace year;
  buildings completed must agree within 10% (they are identical: 923 and 923).
- `src/__tests__/calendarClockGuard.test.ts`: no label reads the season cycle any more, so its sim allowlist is only
  calendar plumbing and saves.
- Updated: `neighborhoodEvolution.test.ts` and `expansion_core.test.ts` fixtures (pace fields, `paceYear` for the
  World's Fair text). Earlier rounds updated `gameplayBugfixes.test.ts`, `factionsCouncil.test.ts` and
  `worldTensionPacing.showcase.test.ts` to set `paceYear` to open year-gated gameplay.
- On the 12-tick test calendar and pace year the sim behaves as before, with two exceptions:
  - A test that writes `world.month` directly no longer moves the history sample, which follows the pace clock.
  - AI peace lines for wars under one pace year say "N months".
