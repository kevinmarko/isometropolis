# Calendar pacing review (branch `worktree-agent-a10b73aa60acf585e`, not merged)

Reviewed: the five feature commits (86ff56b..92b6331), plus two commits that landed on the branch while this review
was running: the merge of main / PR #29 (b249f4b) and "Put PR #29's year-based rules on the pace clock" (9190903).
Line numbers refer to 9190903. `npx tsc --noEmit` is clean and `calendarPacing.test.ts` passes (16/16) at that commit.

## Verdict

The two-clock design is sound and the implementation is careful. Calendar maths is integer-only and deterministic,
both save formats round-trip, old saves migrate correctly, and undo, redo and scenario start keep the setting. At
9190903 the audit is complete: I found no elapsed-time rule still reading `year` or `month`, and no seasonal rule
moved to the pace clock by mistake. I found no blocking issues. Three things should be fixed before merge:

1. **A render side effect.** The removed every-3-tick season flip was also the only thing that reset the renderer's
   dirty-tile list. Without it, 3D chunks go stale, and once the list fills up the 3D renderer does a full chunk scan
   every tick.
2. **A test blind spot.** The test calendar (`yearLengthTicks = 12`) makes `year` and `paceYear` identical, so no
   test can catch a rule that reads the wrong clock. PR #29 has already shown this in practice: its year-based aging
   passed CI and was only caught by hand.
3. **PR #29's year rules.** These were moved to the pace clock in 9190903, which I verified.

The Winter balance concern is real but smaller than feared: the grid never blacks out, and famine was already
present in other seasons.

Counts: 0 blocking, 3 should-fix (1 already resolved), 6 nice-to-have.

## Findings

### 1. The dirty-tile list now resets only on a season change: chunks go stale, then the renderer full-scans every tick
- **Severity:** should-fix
- **Category:** efficiency and bug
- **Confidence:** confirmed (measured)
- **Where:** `src/sim/engine.ts:1965-1980` (`markTileDirty` / `markAllRenderDirty`), `engine.ts:2484` (the season
  change is the caller), `src/render3d/renderer3d.ts:550-557`, `src/render/chunkCache.ts:111`.

**The mechanism.** `dirtyTileCoords` is cleared in one place only: `markAllRenderDirty()`. Before this branch, the
season changed every 3 ticks and called it. Now that happens every 999 ticks (about 22 minutes). Two effects follow,
both measured on the showcase at the real 3996-tick year:

- **The list saturates, so the 3D renderer full-scans every tick.** The list reaches its 512-entry cap after 48
  ticks (about 65 s at 1×) and stays full until the next season change. From then on,
  `collectChunksToEnqueueOnDirty` sees `overflowed` and computes all 256 chunk signatures on every dirty bump. That
  is about one full scan per tick, at 9.3 ms per scan in Node, where the classic calendar did one every 3 ticks.
  - Classic 12: 30 full scans in 90 ticks.
  - 3996: 42 full scans in 90 ticks, and every tick once saturated.
- **Before saturation, stale chunks last up to 47 ticks instead of 2.** Some tile changes never call
  `markTileDirty`. I diffed `tileSig` across 40 showcase ticks and found these unmarked changes:
  - `structureEra` re-stamps on roads, bridges, parks and towers (258 road tiles);
  - `powered` flips on empty lots (206 tiles);
  - `missingUtility = 'job'` on housing;
  - territory `ownerCivId` growth;
  - plague on and off.

  The 3-tick full scan used to hide these.
  - Classic 12: worst staleness 2 ticks.
  - 3996: worst staleness 47 ticks (about 1 min at 1×) in a 90-tick run.

  These were existing sim bugs that the old full scan masked.
- **The 2D chunk cache is also affected.** On every version bump it re-dirties all of the up-to-512 accumulated tiles,
  and that list is now up to 22 minutes old. This is still cheaper than the old full 2D re-raster every 3 ticks, so
  2D is not a net regression.

**Suggested fix.** Make the dirty list a sequence that consumers read from their last position, for example a total
push count plus a 512-entry ring. A consumer that has fallen behind then takes the full path once, and the list
never needs clearing. Separately, add the missing `markTileDirty` calls, or keep a cheap 3D signature sweep every
few ticks that does not depend on the calendar.

### 2. PR #29's building age ran on the slow calendar (resolved in 9190903)
- **Severity:** should-fix, resolved
- **Category:** bug
- **Confidence:** confirmed, and the fix is verified
- **Where:** `src/sim/neighborhoods.ts:327`, `src/sim/rivalNews.ts`, `src/sim/aiRivalry.ts` (`proposePeaceToPlayer`),
  `src/sim/districts.ts` (Historic Preservation text).

**What went wrong.** The merge b249f4b brought in `evaluateNeighborhoods`, which stamped `builtYear = ctx.year` and
computed `age = year - builtYear`. Historic Preservation (age 10 or more), heritage points and
`avgBuildingAgeYears` would therefore have needed about 15 hours of play at 1× instead of 120 ticks. The
"war has dragged on for N years" headline also divided ticks by 12, so it showed years that did not match the HUD date.

**Status.** 9190903 moved age to `paceYear`, worded the headline with `describeCalendarSpan`, and named the indemnity
per-year term `CLASSIC_YEAR_TICKS`. I checked behaviourally: after 130 showcase ticks, the average building age is
10.5 and the heritage score is 34 at both a 12-tick and a 3996-tick year. This finding stays in the list because it is
the evidence for finding 3: PR #29's own tests passed with the bug in place.

### 3. The test calendar makes the two clocks identical, so year-versus-paceYear mistakes cannot fail a test
- **Severity:** should-fix
- **Category:** improvement (tests)
- **Confidence:** confirmed
- **Where:** `src/test/vitestSetup.ts:35`

**What goes wrong.** With `yearLengthTicks = 12`, `year === paceYear` and `month === paceMonth` on every tick of
every test, unless a test writes one of them directly. Any rule written against the wrong clock is therefore
invisible to the suite. Only `calendarPacing.test.ts` runs at 3996, and it covers the gates it was written for.

**What only shows at 3996:**
- finding 1 (the dirty list never resets);
- finding 4 (rounding when the length changes);
- history samples that all carry the same calendar date;
- the 22-minute seasons (finding 5);
- anything newly written against `ctx.year`.

**What is fine at 3996** (my throwaway tests; see Measurements):
- the integer maths (largest product is 120000 × 12);
- the wrap of `calendarTick`;
- season rolls at exactly 998, 1997, 2996 and 3995;
- `yearFrac` staying in [0, 1);
- no NaN anywhere.

**Suggested fix.** Add a static guard test that fails on `\b(ctx|this|state|world)\.year\b` under `src/sim` outside
a small allowlist of label sites. Those sites are the victory record, `foundYear`, `startedYear`, the regional bid
text and the restore chronicle. Also add a heavy-tier smoke test that steps the showcase about 150 ticks at
`DEFAULT_YEAR_LENGTH_TICKS` across a season boundary.

### 4. Changing the setting near the end of a season can jump to the next season
- **Severity:** nice-to-have
- **Category:** bug
- **Confidence:** confirmed (exhaustive sweep)
- **Where:** `src/sim/engine.ts:2451`, `Math.round(frac * next)`

**What goes wrong.** The doc says the season does not jump, but rounding moves the last part of each season into the
next one. I tried every starting `calendarTick`:

| Change | Positions that jump season | Share |
|---|---|---|
| 3996 → Classic | 498 of 3996 | 12.5% (first at tick 833: the last about 3.7 min of each season) |
| 7992 → Classic | 999 of 7992 | 12.5% |
| 1332 → Classic | 165 of 1332 | 12.5% |
| 3996 → 1332 | 3 | |
| 7992 → 3996 | 3 | |

The year never rolls (the clamp to `next - 1` prevents it), and the month/season invariant holds afterwards.

**Suggested fix.** Use `Math.floor`. When both lengths are multiples of 12 (all presets are),
`floor(floor(k·x)/k) = floor(x)`, so the month, and therefore the season, is preserved exactly.

### 5. Winter now lasts 22 minutes: no blackouts, but famine arrives earlier and no crisis switch covers food
- **Severity:** nice-to-have (balance)
- **Category:** improvement
- **Confidence:** measured; the projection to a full Winter is plausible

I ran the production 3996-tick year and compared Autumn with Winter on the same snapshot (see Measurements).

**The power grid is not a problem.**
- Showcase, player city: Winter's +32% demand puts static load at 131% (Autumn 107%). In the 150-tick dynamic run it
  was in `peaking_strain` for 109 ticks, which carries no penalty, and in brownout for 1. Autumn: 0 strain, 1
  brownout. Blackouts: 0 in both.
- Showcase, AI civs: 7 blackout ticks in both seasons, so the cause is not seasonal.
- Organic world: the grid was nominal in every run. The AI grid rescue from PR #29 (Era 3+, 82% or more load) keeps
  the AIs out of brownout.
- With `powerGrid` switched off, strain and brownouts drop to 0, so the crisis switch does neutralise the grid side.

**Food is the real effect, and no switch touches it.**
- `harvestMult` 0.78 is applied in `computeRawYields` whatever `crisisSettings` says.
- Showcase player city: −29.8 food per tick in every season, because it has no farms and the harvest multiplier has
  nothing to scale. It hits the food floor within about 50 ticks in Autumn as well, so this is an existing showcase
  imbalance, not a Winter one.
- Organic player city (seed 2026, all civs auto-build, 200 Spring ticks of growth first, then 500 ticks):
  - In Winter, food reaches the floor (`civ.food = max(8, …)`, `civAi.ts:4030`) at about tick 300 (6.7 min).
    Population then stalls at 4675 for the rest of the run.
  - In Autumn, the floor arrives at about tick 400 and population stalls at 5732.
  - So Winter brings the famine forward by about 100 ticks and caps population about 18% lower.
  - Over a full 999-tick Winter, that is about 700 ticks (about 16 min) at the food floor.
  - Health stayed at 100 for the player in both cases.
- AI civs: population growth over 150 Winter ticks was 17% lower for one AI and roughly unchanged for the other. No
  AI went hungry.

**Suggestion.** Either let Relaxed Mode (or a new "Seasons" switch) flatten `harvestMult` and `growthMult` toward 1.0,
or have the advisor warn before Winter with the food runway in ticks. Separately, the showcase player city needs
farms or a food import; that is outside this PR.

### 6. Naming makes the wrong clock the easy choice for future code
- **Severity:** nice-to-have
- **Category:** improvement (design and integration risk)
- **Confidence:** plausible
- **Where:** `src/types.ts` (`WorldContext.year` / `paceYear`)

**What goes wrong.** `year` is the obvious name and now means the slow calendar. A new rule that reads it compiles,
passes every test (finding 3) and breaks pacing in production by a factor of 333. PR #29 is the first instance.

**Suggested fix.** Invert the names. Keep `year` and `month` as the gameplay clock, and give the visible calendar new
names such as `calendarYear` and `calendarMonth`. Unconverted code then keeps its old pace, and the worst case is a
wrong label. This is a bigger diff. If it is not taken, finding 3's guard test is the minimum.

### 7. `getYearFraction()` and `getSeasonProgress()` change state from the render path
- **Severity:** nice-to-have
- **Category:** improvement
- **Confidence:** confirmed by reading the code
- **Where:** `src/sim/engine.ts:2428`, which calls `syncCalendarTickFromMonth`

**What goes wrong.** The renderer calls `getYearFraction()` every frame. Today it is harmless: it is a no-op unless
`month` was written directly. But a getter that rewrites `calendarTick` is surprising, and it differs from the sim
path.

**Suggested fix.** Make the getters pure: compute from `calendarTick` when it agrees with `month`, and otherwise from
`calendarTickForMonthStart(month)`, without assigning anything.

### 8. City Hall trends can never show a seasonal cycle
- **Severity:** nice-to-have
- **Category:** improvement
- **Confidence:** confirmed
- **Where:** `src/ui/modals.ts:1681` (`slice(-24)`), `engine.ts:5563` (cap of 60)

**What goes wrong.** Samples are still taken every 12 ticks, so the chart covers about 6.5 minutes and the stored
history about 16 minutes. In my showcase run, 12 consecutive samples read `42/12` and `43/1`. The new "… ago" labels
handle this well. However, the chart can never span even one season, and Winter is now the thing worth watching.

**Suggested fix.** Optionally keep a second, sparser series, such as one sample per calendar month (333 ticks), for a
"this year" view.

### 9. The pace preference belongs to the world, not the player
- **Severity:** nice-to-have
- **Category:** improvement
- **Confidence:** confirmed
- **Where:** `restoreFromSnapshot`, `main.ts:291`

**What goes wrong.** These paths take the save's or the default length instead of the player's choice:
- loading a save;
- loading an old save (always 3996);
- the first-run showcase;
- the `loadShowcase` debug hook.

The doc describes this, but a player who picks Classic and then loads a browser save gets 90 minutes back.

**Suggested fix.** If that is not intended, store the choice in `localStorage`, as the renderer choice is, and apply
it after load.

## Audit check (task item 1)

I grepped 9190903 for every `.year`, `.month`, `.season`, `paceYear`, `paceMonth` and `/ 12` use outside tests, and
followed `Pick<WorldContext,'year'>` uses and "N years" text.

- **Elapsed-time gates, all on the pace clock:**
  - raids from Year 6 and titan sieges from Year 8;
  - deal cooldowns and their stamps;
  - scenario deadline and medal;
  - neighborhood age, after 9190903;
  - indemnity per year;
  - id stamps.
- **Seasonal rules, all on `season`:**
  - power and water demand;
  - the Summer water crisis;
  - harvest and growth;
  - the city-systems cache key;
  - HUD and advisor text;
  - the 2D art and the 3D grade.
- **Calendar labels only:**
  - victory year;
  - the restore chronicle;
  - the regional bid text;
  - relic `foundYear`;
  - `startedYear`, which is never read;
  - screenshot captions.

None were misclassified.

## Save, load and setting change (task item 2)

All traced in code, and the first two also checked with a throwaway test:

- **Both formats.** `serialize`/`deserialize` round-trips the date, `calendarTick`, both pace fields and
  `yearLengthTicks` exactly. `toSnapshot`/`restoreFromSnapshot` carries the same four fields. Both load paths go
  through `restoreFromSnapshot`.
- **Old saves.** The saved year and month become the pace clock. The calendar starts at the beginning of the saved
  month on the 3996-tick year. Junk values are normalised. 9190903 adds a test for a Wave 3 save.
- **Undo and redo.** Both rescale a snapshot taken at another length through `setYearLengthTicks`, so the month and
  season come out right. Changing the setting does not add an undo entry, which is correct.
- **Scenario start.** Keeps the length in both paths (`startScenario` and the World modal).
- **Changing the setting mid-year.** The invariants hold, except for the rounding edge in finding 4.

## Integration with main (task item 5)

PR #29 is now on main and merged into the branch, and 9190903 fixed its year uses. The risk that remains is
structural rather than in any one line:

- Findings 3 and 6 mean the next PR to add a rule written in years will repeat PR #29's mistake silently.
- `WorldContext` fixtures built as object literals, as in PR #29's tests, now need four more required fields.
- `toSnapshot`, `serialize` and `restoreFromSnapshot` are the three places where both PRs added fields, so later
  snapshot changes will conflict there.
- The Winter grid balance in finding 5 now relies on PR #29's AI grid rescue.

## Measurements

Throwaway vitest files are in
`/private/tmp/claude-501/-Users-kevinlee--gemini-antigravity-scratch-isometropolis/f2043cba-57ae-4820-b8fa-aed616f4bb07/scratchpad/rev-calendar/`
(`diag/*.test.ts`, `balanceLib.ts`). They ran with no setup file, so `CALENDAR_DEFAULTS` is the production 3996, on a
single worker, in Node.

**Calendar at 3996**
- **Bare-calendar check.** Two years of `advanceCalendars` (7992 calls):
  - 8 season changes, at ticks 998, 1997, 2996, 3995 and so on;
  - year 1 → 3 and `paceYear` 667;
  - exactly 8 `markAllRenderDirty` calls from season changes;
  - `calendarTick` always in [0, 3996), `getYearFraction()` always in [0, 1), all 12 months seen, no NaN.
- **Showcase run.** The showcase stepped 150 ticks from 60 ticks before the Winter → Spring year roll:
  - exactly one season change, year 42 → 43, pace clock 42/4 → 54/10;
  - no NaN in the calendar, food, gold or population;
  - `serialize`/`deserialize` round trip is identical;
  - cost: 150–158 ms per tick.

**Rendering**

| Measure | Classic 12 | 3996 |
|---|---|---|
| Full chunk-signature scans in 90 ticks | 30 | 42 (one per tick after saturation) |
| Worst chunk staleness | 2 ticks | 47 ticks |

- The dirty list hits its 512-entry cap at tick 48 after the reset and stays there.
- One full chunk-signature scan (256 chunks) takes 9.25 ms.
- The sim makes 14.3 dirty bumps per tick.

**Balance**
- **Static load by season**, showcase player city, Spring / Summer / Autumn / Winter:
  - power load 99 / 111 / 107 / 131%;
  - net food −29.8 per tick in every season.
- **Organic world** (seed 2026, all civs auto-build, 200 Spring ticks, then 500 ticks in each season):

  | | Winter | Autumn |
  |---|---|---|
  | Player city hits the food floor | about tick 300 | about tick 400 |
  | Player population stalls at | 4675 | 5732 |
  | Grid status | nominal | nominal |

- **Neighborhood age after 130 showcase ticks:** average age 10.5 and heritage score 34 at both 12 and 3996. This
  confirms the 9190903 fix.

## Resolution

Fixed on branch `worktree-agent-ab94ebbafb3298c8a`, commit ac5870d.

- **#1 dirty list (fixed).** The list is now a window onto a stream: `dirtyTileSeqBase` is the position of entry 0. The
  active renderer reads past its last position and calls `WorldState.trimRenderDirtyTiles()` every frame (3D in
  `Renderer3D.syncChunks`, 2D after `GroundChunkCache.syncState` in `sprites.ts`). A renderer that missed entries
  (the other renderer trimmed, `markAllRenderDirty`, overflow) takes its full path once. Nothing depends on the
  season. The unmarked changes are now marked: `evaluateCitySystems` compares a per-tile code for power, shortage,
  bus stop and tram mask before and after its pass; `checkAndAdvanceEra` re-stamps and HP resets; territory in
  `recalculateTerritories`; plague on and off (outbreak, spread, decay, hospital, medic, crisis toggle); road
  upgrades; contractor progress; the heal miracle. Re-running the reviewer's `tileSig` diff for 150 showcase ticks
  now finds no unmarked change. Tests: `renderDirtyList.test.ts` (5) and the showcase run below (no stale chunk).
  Outside the owned files: `render/chunkCache.ts`, `render/sprites.ts` (the 2D reader), and one-line
  `markTileDirty` calls in `civAi.ts`, `citySystems.ts`, `units.ts` and `elements.ts`.
- **#2 (already resolved in 9190903).**
- **#3 test blind spot (fixed).** `calendarClockGuard.test.ts` scans `src/sim` for `.year` / `.month` reads on
  `ctx|this|state|world|w`, destructuring and `Pick<…, 'year'|'month'>`, with an allowlist of label and plumbing
  sites. It found two unlisted sites, both legitimate: the old-save migration and neighborhoods' fixture fallback.
  `calendar3996.showcase.test.ts` (added to HEAVY_TESTS) steps the showcase 150 ticks at 3996 across
  Summer → Autumn, checking no NaN, one season change on the boundary tick, the pace-year gate and history cadence,
  and no stale chunks.
- **#4 pace switch (fixed).** `rescaleCalendarTick` floors and clamps into the current month. The test sweeps every
  start tick for every pair of presets plus 13, 1000 and 4001.
- **#5 Winter food (skipped).** Balance is the user's call.
- **#6 naming (partly fixed).** Fields are not renamed. Doc comments are on `WorldContext.year`, `month` and
  `paceYear`, and on `WorldState`; HANDOFF.md has a pointer. The guard test is the safety net.
- **#7 pure getters (fixed).** Both getters now use `effectiveCalendarTick()` and no longer write state.
- **#8 trends (fixed, label).** The City Hall caption says how long the chart covers when that is less than a season.
  I did not add a second series.
- **#9 pace preference (fixed).** The player's choice wins. It is stored in localStorage and applies to new games,
  the showcase, saves and old saves. Without a stored choice, the save's length applies. This is documented in
  `calendar.ts` and `calendar-pacing.md`.
