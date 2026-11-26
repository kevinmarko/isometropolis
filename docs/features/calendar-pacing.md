# Calendar pacing

The player said seasons and years went by far too fast: one year was 12 macro ticks, about 16 s at 1×, so a
season lasted about 4 s. They asked for a full year (Spring → Summer → Autumn → Winter) in about an hour and a half; the default was later set to 2 hours so that a season lasts about 30 minutes.

The calendar is now slower, and the gameplay pace is unchanged. At 1× one year takes about 2 hours by default,
so a season lasts about 30 minutes. The macro tick rate, and everything that runs once per tick (growth, Gold,
AI, supply chain, crises), are untouched.

## Model: two clocks on one tick

`WorldState.stepWorldTick()` still runs every 1.35 s at 1× (0.68 s at 2×, 0.34 s at 4×; `main.ts`). On every tick
it now calls `advanceCalendars()`, which moves two clocks:

| Clock | Fields | Rate | Read by |
|---|---|---|---|
| **Visible calendar** | `year`, `month`, `season`, `calendarTick` | one year per `yearLengthTicks` ticks (default 5328) | everything seasonal, plus date labels |
| **Pace clock** | `paceYear`, `paceMonth` | one month per tick, one year per 12 ticks (`CLASSIC_YEAR_TICKS`), the same as the old calendar | every gameplay rule written in years, plus the history sample cadence |

- `calendarTick` is the tick offset within the calendar year (0 to `yearLengthTicks - 1`). `month` is
  `1 + floor(calendarTick * 12 / yearLengthTicks)`, and `season` follows from `month` as before (`seasonForMonth`).
- All of this is integer arithmetic, so the sim stays deterministic.
- A season change still calls `markAllRenderDirty()`. That now happens 4 times a year (about every 30 minutes), not
  every 4 s, so nothing may rely on it to redraw tiles. The render dirty-tile list is consumed and trimmed by the
  active renderer every frame (`WorldState.trimRenderDirtyTiles`, read by sequence position via `dirtyTileSeqBase`;
  the 3D renderer is the only reader, and the 2D renderer, which draws tiles directly, just trims),
  and the tile changes the old 3-tick full redraw used to hide (power / shortage / tram flags rebuilt by
  `evaluateCitySystems`, era re-stamps, territory, plague, road upgrades, the heal miracle) now call `markTileDirty`.
  Tests: `renderDirtyList.test.ts`, `calendar5328.showcase.test.ts`.
- Writing `world.month` directly, as older tests and tooling do, still works. The next tick (or
  `setYearLengthTicks`) moves `calendarTick` to the start of that month; `getYearFraction` / `getSeasonProgress` are
  pure and only report that position (the renderer calls them every frame). A month below 1 means
  "just before month 1", which matches the old `month++`.
- Helpers live in `src/sim/calendar.ts`:
  - `monthForCalendarTick`, `seasonProgress`, `yearFraction`.
  - `formatCalendarDate` gives "Yr 3 · Mid Summer".
  - `formatTicksAsRealTime` gives "3 min 14 s" (real time at 1×).
  - `describeCalendarSpan` gives "4 months" or "3 years".
  - `ticksUntilPaceYear`.
- `WorldState.getSeasonProgress()` and `getYearFraction()` expose fractional progress for visuals.
  `setCalendarDate(year, month)` puts the calendar at the start of a month without moving the pace clock (the
  showcase uses it).

### Setting

- **World → 📅 Calendar Pace** (`renderWorld` in `src/ui/modals.ts`) offers five presets (`YEAR_LENGTH_PRESETS`).
  Each is a multiple of 12 ticks, so all months are the same length.

  | Preset | Ticks per year | Year at 1× | Season at 1× |
  |---|---|---|---|
  | Classic (16 s) | 12 | 16 s | 4 s |
  | 30 min | 1332 | ~30 min | ~7.5 min |
  | 90 min | 3996 | ~89.9 min | ~22.5 min |
  | 2 h (default) | 5328 | ~2 h | ~30 min |
  | 3 h | 7992 | ~3 h | ~45 min |

- `WorldState.setYearLengthTicks(n)` keeps the position in the year as a fraction, rounded down and kept inside the
  current month (`rescaleCalendarTick`), so the month and season never jump. It doesn't touch the pace clock or any
  gameplay timer.
- **The player's choice wins over the save's.** Picking a preset stores it in localStorage
  (`YEAR_LENGTH_PREFERENCE_KEY`, loaded into `CALENDAR_DEFAULTS.playerYearLengthTicks`), and from then on every world
  the player gets runs on it: new games, the showcase, browser saves, imported saves and old saves. **It does change
  gameplay.** Season drives power and water demand, harvest and growth, so a longer year makes each season's effects
  last longer (a Spring-bonus or Summer-crisis stretch of 30 minutes instead of 4 seconds). It does not change the
  pace clock, so raid gates, deal cooldowns and AI timing are the same. A player who never picked one gets the save's
  length (or the default). A stored value is accepted only if it matches a preset; anything else is ignored and the key
  removed.
- **Scenarios ignore the setting.** Every scenario world runs on the Classic 12-tick year
  (`SCENARIO_YEAR_LENGTH_TICKS`), so seasons cycle as they did before calendar pacing and medals do not depend on a
  stored preference. `startScenario` sets it, and `restoreFromSnapshot` keeps it for any save with an
  `activeScenario` (the player's choice is not applied to it). The World modal locks the presets while a scenario is
  active. On the 2 h default a 144-tick scenario would otherwise sit entirely in Early Spring.
- **Saved** in both snapshot formats as `yearLengthTicks`, `calendarTick`, `paceYear` and `paceMonth`. Undo and redo
  keep the current setting, like the crisis switches; `startScenario` does not: it always uses Classic.
- **Old saves** have none of these fields. They load on the default 2 hour year, with the calendar at the start
  of the saved month. The saved `year` and `month` become the pace clock. Before this change the calendar *was* the
  pace clock, so every year stamp in an old save (deal `cancelledYear`, scenario `deadlineYear`) still compares
  correctly.
- **New worlds** use `CALENDAR_DEFAULTS.yearLengthTicks`, which is 5328 in production. This covers the constructor,
  the showcase and old saves. New worlds started from the World modal (map presets, the showcase button)
  use the player's pace; scenarios use Classic.
- **Tests**: `src/test/vitestSetup.ts` sets `CALENDAR_DEFAULTS.yearLengthTicks = 12` (classic) for the whole suite.
  The existing tests were written against the one-month-per-tick calendar; on it the sim behaves as before, apart
  from the exceptions listed under "Tests". `calendarPacing.test.ts` resets the default to 5328 for its production
  checks. To test the real default anywhere else, set `CALENDAR_DEFAULTS.yearLengthTicks = DEFAULT_YEAR_LENGTH_TICKS`
  and restore it afterwards.

### Day and night

Unchanged: `dayTime += 0.014` per real second at 1×, about 71 s per day, so there are about 100 days in a 2 hour
year. It still reads well, because the day/night cycle and the calendar were never linked, so nothing needed to
change.

## Audit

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
| Historic Preservation description "10+ year buildings" | `districts.ts` | b (label) | "buildings standing 120+ ticks (~2.7 min at 1×)" |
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

- **Seasonal balance is now sustained, and the pace setting is part of it.** The seasonal multipliers average out the same over a year, but each now
  lasts ~30 min instead of ~4 s. Winter has −22% harvest, −8% growth and +32% power demand for 30 minutes. Summer
  has +22% water demand (the Summer water crisis) for 30 minutes. A city that was fine on the 4 s average can now
  hit a real Winter brownout or a Summer water shortage. That is the point of seasons, but watch food stocks and
  grid headroom. It affects AI civs equally. Because the Calendar Pace choice changes how long these stretches last, it is a gameplay setting, not a cosmetic one (scenarios are exempt: they run on Classic).
- **Scenario texts are no longer in years.** A "12 year" scenario always lasted 144 ticks (~3 min). It now says
  that, instead of showing years that no longer match the HUD calendar.
- **2D renderer** (classic mode): seasons still switch in one step at the boundary, now every ~30 min.
- **Calendar and pace drift apart.** On a non-classic calendar, `year` and `paceYear` differ. Any new rule that
  means "N years have passed" must use `paceYear` (or `totalTicks`). Use `year`, `month` and `season` only for
  seasonal effects and labels.

## Tests

- New: `src/__tests__/calendarPacing.test.ts` (fast set, ~8–14 s, 16 tests). It covers:
  - calendar maths (444 ticks a month, 1332 a season, presets, formatting, normalisation);
  - the production default on new worlds and the showcase (2 h, Summer of Year 42, pace clock 42);
  - season and year rolls with exactly one re-render per season change;
  - changing the length mid-year;
  - save and load round trips, old-save migration (including a Wave 3 save with `builtYear` and reserves) and junk values;
  - undo keeping the setting;
  - the raid gate (pace Year 6, calendar still Year 1) and the 24-tick deal cooldown;
  - scenario ticks left, determinism and the continuous season blend.
- Updated: `gameplayBugfixes.test.ts`, `factionsCouncil.test.ts`, `worldTensionPacing.showcase.test.ts` and (after merging #29) `neighborhoodEvolution.test.ts` set
  `paceYear` instead of `year` to open year-gated gameplay.
- On the classic test calendar the sim behaves as before, with two exceptions:
  - A test that writes `world.month` directly no longer moves the history sample, which follows `paceMonth`.
  - AI peace lines for wars under 12 ticks now say "N months".
