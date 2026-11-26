# Calendar pacing review, round 2 (post-merge, main at 452fc9e)

Scope: the calendar-pacing commits on main (86ff56b, e7429dd, bc85351, e6a482d, 9190903, ac5870d, 358f005) as they
stand after PR #32 (evaluateCitySystems split) and transit r2 (17a5f5a, 95b2881, 6388793). Line numbers refer to
452fc9e. Round-1 findings and their Resolution are in `calendar-pacing-review.md` and are not repeated here.

## Verdict

The round-1 fixes held. The dirty-tile stream is correct for the 3D renderer in every case I traced or scripted:
mode switch, map load, overflow, `markAllRenderDirty`, the `dirtyTileSeqBase` skips and trimming. The list cannot
grow without bound: it is capped at 512 entries with an overflow flag, and the sim stops ticking when the tab is
hidden. At the 3996-tick year, a tileSig diff of every tile on every tick found no unmarked change, either in 150
showcase ticks across Summer → Autumn or in 200 organic ticks across Autumn → Winter. That check is exact per tile,
not only within a 1-tile halo. Transit r2 did not break it. I found no clock mistakes: every `year` / `month` read in
src/ (sim, UI, main, render3d) is a label, a seasonal rule or calendar plumbing. Nothing is blocking. There are two
should-fix items:

1. The per-tile before/after code comparison costs about 15% of an evaluateCitySystems run after PR #32.
2. The "viewing preference" changes seasonal gameplay. The clearest case: on the default 90 min year, every scenario
   is played entirely in Early Spring.

The rest are small: robustness on junk input, gaps in the guard test, and a 2D chunk cache that is synced every frame
but never drawn from.

Counts: 0 blocking, 2 should-fix, 6 nice-to-have.

## Did each round-1 fix hold?

| # | Fix | Held? | Notes |
|---|---|---|---|
| 1 | Dirty list as a stream (`dirtyTileSeqBase`, `trimRenderDirtyTiles`), missing `markTileDirty` calls added | **Yes, for 3D** | Details below. The 2D reader is correct but drives nothing (finding 3). |
| 2 | PR #29 rules on the pace clock | Yes | Still on `paceYear` (`neighborhoods.ts:408`, `rivalNews.ts:226`, `aiRivalry.ts:847`). |
| 3 | `calendarClockGuard.test.ts` + `calendar3996.showcase.test.ts` | Yes | The guard passes, and src/sim is clean. It has blind spots (finding 6). I also grepped the code outside its scope (src/ui, main.ts, render3d): every read there is a label. |
| 4 | `rescaleCalendarTick` floors and clamps | Yes | Month and season never jump. Repeated switches lose position inside the month: 3996 → 12 → 3996 snaps to the month start (−67 ticks in my run). This is inherent to a 12-tick year, not a bug. |
| 5 | Winter food | Skipped by design | Winter was later softened in 3ca8bc3 (harvest −8%, growth −3%). |
| 6 | Naming | Docs only, as stated | — |
| 7 | Pure getters | Yes | `effectiveCalendarTick` only reads, and costs a few operations per frame. |
| 8 | City Hall caption | Yes | — |
| 9 | localStorage preference | Yes, works as documented | Parsing accepts non-preset values (finding 5). The doc's "safe, never gameplay" claim does not hold (finding 2). |

**Dirty-stream checks (fix #1):**

- **Off-by-one at `dirtyTileSeqBase`.** I traced `markAllRenderDirty` (`engine.ts:2020-2027`, skip `len + 1`), the
  trim (`engine.ts:2034-2039`, skip `+1` only after an overflow) and the 3D reader (`renderer3d.ts:556`, then
  `1614-1616`, which stores the base after the trim). A caught-up reader always sees the skip. The 3D reader never
  sees its own trim as a miss. A script confirms the 3D `fullScan` sequence is `[mark, overflow, mark, mark,
  after-2D-trims, mark]` → `[false, true, false, false, true, false]`, so each event costs exactly one full scan.
- **2D ↔ 3D switch.** Only the active renderer trims. In 3D mode the 2D pass runs with `overlayOnly` and skips
  sync and trim (`sprites.ts:9793`). The underground view goes through the 2D path, and the 3D renderer takes one
  full scan when it comes back. No entry that another renderer needs is dropped.
- **Map load and world replacement.** 3D resets on `state` / `tiles` identity (`renderer3d.ts:1533-1551`). In the
  first build frame it trims (`renderer3d.ts:1588-1596`), which is safe because every chunk rebuilds.
- **Unbounded growth.** None. When no renderer reads (tests, headless, a hidden tab), the list stops at 512 and
  sets `dirtyTileOverflow`. `tick()` returns early when `document.hidden` (`main.ts:1985`), so no ticks run then.
- **Coverage after PR #32 and transit r2.** `renderUtilityCode` (`citySystems.ts:445`) is captured in
  `seedEmittersPass` before the first reset of power, shortage and bus stop (`citySystems.ts:1560`). It is compared
  after the last writer (`citySystems.ts:3922-3929`, before the cache is stored). Tram masks mark themselves in
  `stampTramRouteMasks`. Ramp changes mark through `syncElRailRamps`. No transit r2 tile writer skips a mark. Every
  tileSig field that evaluateCitySystems rewrites is in the code or marked elsewhere. `missingUtility = 'water'` is
  in the code but not in tileSig, so it enqueues a chunk whose signature check then skips the rebuild. That costs
  about 36 µs.

## New findings

### 1. The after-pass render-code comparison costs ~15% of evaluateCitySystems
- **Severity:** should-fix
- **Category:** efficiency
- **Where:** `src/sim/citySystems.ts:3922-3929` (compare loop); `445-452` (`renderUtilityCode`); `1560` (capture)
- **What goes wrong:** On every evaluateCitySystems run, the compare loop calls `renderUtilityCode` on all 65,536
  tiles. That function looks up a string-keyed record and does three more field reads per tile. The loop sits in the
  body of `evaluateCitySystems`, not in one of PR #32's optimised closures. Measured in place on the showcase:
  17.6–18.3 ms with the loop, 15.2–15.6 ms without it, so the loop costs 2.4–2.75 ms (~15%) per run. There are about
  2.16 runs per tick (233 in 108 ticks), so that is ~5–6 ms per world tick (~7% of an ~80 ms showcase tick). PR #32
  saved about 45 ms per run; this gives back about 6% of that.
- **Confidence:** confirmed (measured; see Measurements)
- **Fix:** Move the compare into one of the closures, or fold it into the last pass that already visits every tile.
  Compare the four fields directly, or use a `switch` for the shortage code, instead of building and looking up a
  code. Another option is to capture codes only for tiles whose fields can change, such as non-empty lots and roads.

### 2. The Calendar Pace "viewing preference" changes seasonal gameplay; scenarios at 90 min never leave Early Spring
- **Severity:** should-fix
- **Category:** improvement (balance, and an inaccurate doc claim)
- **Where:**
  - `src/sim/calendar.ts:50-58` (the `CALENDAR_DEFAULTS` doc: "never the gameplay pace … so applying it to someone
    else's save is safe");
  - `docs/features/calendar-pacing.md` ("Setting");
  - `src/sim/engine.ts:1520-1525` (`startScenario`: fresh world, month 1, `calendarTick` 0, keeps the player's length);
  - `src/sim/engine.ts:5846` (pref applied on every load);
  - `src/sim/seasons.ts` (multipliers).
- **What goes wrong:**
  - **Scenarios.** Season drives power demand (×1.00–1.32), harvest (×0.92–1.35), growth (×0.97–1.14), water
    demand and the Summer water crisis. A scenario lasts 144–192 ticks and starts at month 1. On the default 3996-tick
    year a month is 333 ticks, so the whole scenario runs in Early Spring. That means +14% growth and +10% harvest,
    baseline power, no Summer water crisis and no Winter. On Classic the same scenario cycles through 12–16 full
    years (average growth ~×1.045, power ~×1.13). So medals and scenario difficulty depend on a stored UI
    preference.
  - **Loaded saves.** Loading a save made at 3996 in Winter with Classic stored puts the city through a full year
    every 16 s instead of sitting in Winter for ~22 min. Two players loading the same save get different outcomes.
  - Each world is still deterministic for a given preference (checked).
- **Confidence:** confirmed by tracing the code (scenario start month and length versus a 333-tick month). The
  balance effect is reasoned, not measured.
- **Fix:** Decide whether the pace may change balance. If it may not, give scenarios a fixed season source (for
  example, sample the season from the pace clock, or run scenarios on Classic) and stop applying the stored pace to
  other people's saves. If it may, correct the calendar.ts and feature-doc wording, and say in the World modal that a
  longer year means longer seasonal effects.

### 3. The 2D `GroundChunkCache` is synced every frame but nothing draws from it
- **Severity:** nice-to-have
- **Category:** improvement (dead code)
- **Where:** `src/render/chunkCache.ts:101-140` (`syncState`); `src/render/sprites.ts:9795-9804`;
  `chunkCache.ts:165` (`acquireChunk` has no caller in src/); `sprites.ts:110` (`resetRenderCaches` has no caller)
- **What goes wrong:** Round 1's "2D reader" and the 2D test in `renderDirtyList.test.ts` protect a cache that
  never produces pixels. The 2D renderer draws tiles directly every frame, so 2D correctness never depended on the
  stream. Two latent defects would matter if the cache were ever wired in:
  - After an overflow, `syncState` stores the pre-trim base and length. The trim then skips one more position, so
    the next frame takes a second full redraw (script: overflow frame → 1 full, next frame → 2).
  - It has no world-identity check. On `replaceState` it relies on the new world's stream position not matching the
    old one by chance.
- **Confidence:** confirmed (grep; script for the double redraw)
- **Fix:** Delete `GroundChunkCache` and its sync, and keep only `state.trimRenderDirtyTiles()` in the 2D path. If
  you keep it, store the post-trim position as the 3D reader does, and reset it on a tiles-identity change.

### 4. A non-numeric `month` in a save makes the calendar NaN for good (season stuck at Winter)
- **Severity:** nice-to-have
- **Category:** bug (loading robustness)
- **Where:** `src/sim/engine.ts:5832` (`this.month = snap.month ?? 1`); `src/sim/calendar.ts:131-134`
  (`calendarTickForMonthStart`: `Math.floor(NaN)` passes through the clamp)
- **What goes wrong:** If a save has `month: "abc"` (a corrupt or hand-edited browser save or import), the calendar
  breaks permanently:
  - `calendarTickForMonthStart` returns NaN, so `calendarTick` is NaN and `month` is NaN;
  - `seasonForMonth(NaN)` returns 'Winter';
  - `syncCalendarTickFromMonth` cannot recover, because it resets the tick to 0 and then back to
    `calendarTickForMonthStart(NaN)`.

  Reproduced: after load and after a tick, `ct NaN y/m 1/NaN Winter`. A JSON `NaN` would arrive as `null` and become
  1, so only non-number junk triggers this. `calendarPacing.test.ts` "normalises junk" covers the year length, not
  the month.
- **Confidence:** confirmed (script)
- **Fix:** In `restoreFromSnapshot`, take `month` only if `Number.isFinite`, otherwise 1. Make
  `calendarTickForMonthStart` use `Math.floor(month) || 1`, as `formatCalendarDate` already does.

### 5. The stored Calendar Pace accepts any number, not only a preset
- **Severity:** nice-to-have
- **Category:** loading (robustness)
- **Where:** `src/sim/calendar.ts:78-90` (`loadYearLengthPreference` → `normalizeYearLengthTicks`)
- **What goes wrong:** The stored value is coerced rather than validated. Garbage in localStorage becomes a "Custom"
  pace whose months are not equal length, or silently becomes Classic:
  - `" "` → 12 and `"0"` / `"-5"` → 12 (Classic);
  - `"13"` → 13, `"1e3"` → 1000, `"0x10"` → 16, `"1332.6"` → 1333;
  - `"999999"` → 120000 (a ~45 h year).

  The World modal then shows "Custom: one year every …". A throwing `localStorage` getter, `getItem` or `setItem` is
  handled correctly: the preference stays null, or holds for the session only.
- **Confidence:** confirmed (script)
- **Fix:** Accept a stored value only if `presetForYearLength(n)` matches. Otherwise ignore it, or remove the key.

### 6. Blind spots in the clock guard
- **Severity:** nice-to-have
- **Category:** improvement (tests)
- **Where:** `src/__tests__/calendarClockGuard.test.ts:58-66` (patterns), `25-55` (allowlist), `86` (src/sim only)
- **What goes wrong:**
  - **Patterns it misses** (the scan is line-based):
    - `ctx?.year`, `(ctx as WorldContext).year` and `world!.year`;
    - receivers other than `ctx|this|state|world|w`, such as `s`, `snap`, `game` and `getState().year`;
    - multi-line destructuring (`const {\n tiles,\n year\n} = ctx`);
    - `ctx['year']`.
  - **Allowlist matching.** Entries are a per-file substring with no count. For example, `year: this.year,` in
    engine.ts passes today's three snapshot and record sites, and would also pass a new
    `this.raidGate = { year: this.year, … }`.
  - **Scope.** UI and render code are not scanned. Today they hold only labels: I checked `main.ts:515/524`,
    `hud.ts:865`, `modals.ts:93/1683/1703/1820/2852` and `renderer3d.ts:1864`.

  I found no mistake hidden by the current allowlist.
- **Confidence:** confirmed (by reading the regexes and grepping the tree)
- **Fix:** Pin each allowlist entry to an expected count per file. Add `\??\.`, `!\.` and `\)\.` receiver forms,
  plus a multi-line destructuring scan. Extend the scan to `src/ui` with a labels-only allowlist.

### 7. Duplicate marks fill the 512-entry list; one showcase tick overflows
- **Severity:** nice-to-have
- **Category:** efficiency
- **Where:** `src/sim/engine.ts:2009-2018` (`markTileDirty` pushes every call)
- **What goes wrong:** Over 120 showcase ticks there were 7942 marks, of which 6535 were unique within their tick,
  so 18% were duplicates. The biggest sources are civAi growth paths and the citySystems compare. One tick had 1422
  marks for 717 tiles, overflowed, and forced a 256-chunk signature scan (~9 ms). Without the duplicates it would
  have fit in 512. The organic world peaked at 378 marks with no overflow.
- **Confidence:** confirmed (measured)
- **Fix:** Skip a push when the tile was already pushed at or after the current base. A per-tile `Int32Array` holding
  the stream position of its last push makes this an O(1) check. Alternatively, raise the cap to 1024.

### 8. The citySystems marks reopen the el-rail ramp gate inside the same tick
- **Severity:** nice-to-have
- **Category:** efficiency
- **Where:** `src/sim/engine.ts:2012` (`touchesElRail` bumps `railTopologyVersion`); `src/sim/elRailRamps.ts:322-344`;
  `src/sim/citySystems.ts:3927`
- **What goes wrong:** `syncElRailRamps` records `railTopologyVersion` at the start of evaluateCitySystems. The
  render-code marks at the end of the same run bump that version whenever a power, shortage or bus-stop change lies
  within 2 tiles of a viaduct, so the next run (≈2 per tick) recomputes `ensureElRailRamps`. On the showcase (13
  el-rail tiles), `railTopologyVersion` moved during 33 of 108 ticks. `ensureElRailRamps` costs ~0.9 ms warm, so
  this is small now but grows with viaduct length.
- **Confidence:** plausible. The version bumps are measured; that they cause the recompute is reasoned from the gate.
- **Fix:** Let citySystems' utility-code marks skip the topology bump (for example, an internal
  `markTileDirty(x, y, { topology: false })`), because power, shortage and bus-stop flags never change rail topology.

## Other checks (no finding)

- **Clock audit (focus 3).** Every `.year` / `.month` read in src/ outside tests falls into one of three groups:
  - calendar plumbing in engine.ts;
  - labels (victory, restore chronicle, World's Fair text, relic `foundYear`, `startedYear`, screenshot caption,
    HUD date, City Hall samples);
  - the neighborhoods fixture fallback.

  Every elapsed-time rule reads `paceYear`: deals, scenarios, raids and titans, ids, building age, and the old-sample
  check in City Hall. Nothing restarts on a season or month change (no "every Spring" cadences). No `getYear()`-style
  helper or computed key exists.
- **Saves (focus 4).**
  - Calendar fields round-trip exactly.
  - The same save loaded with the same preference gives identical serialized state after 30 ticks.
  - 3996 → load with pref 1332 → re-save → load with 3996 keeps month and season, with ≤1 tick drift.
  - Old saves migrate as documented.
  - Unrelated to this feature: `serialize → deserialize → serialize` is not byte-identical even at tick 0 (a
    `packedTiles` flag bit, civ default fields such as `vassalOf` / `emergencyMode`, and `crossCivLabor.sharedLaborPool`
    after re-evaluation). Round 1's "identical" must have compared the calendar fields only.
- **Efficiency (focus 5).**
  - `seasonLookAt` (`weather3d.ts:82-89`) costs a few `smooth` calls and two small object allocations per frame.
  - `getYearFraction` costs a handful of integer operations per frame.
  - `advanceCalendars` is O(1).
  - The 3D incremental path only enqueues chunks, and the queue skips any chunk whose signature is unchanged
    (`renderer3d.ts:1658`).

  None of this is material.
- **Tests.** I ran three targeted files (`renderDirtyList.test.ts`, `jitBytecodeBudget.test.ts` and
  `calendarClockGuard.test.ts`, maxWorkers=1); all 8 tests pass. evaluateCitySystems stays under V8's bytecode limit
  with the compare loop.

## Measurements

The throwaway vitest files are in
`/private/tmp/claude-501/-Users-kevinlee--gemini-antigravity-scratch-isometropolis/f2043cba-57ae-4820-b8fa-aed616f4bb07/scratchpad/rev-calendar2/`.
They ran with `--root` there, with no setup file (so production `CALENDAR_DEFAULTS` = 3996), on a single worker, in
Node, on main 452fc9e.

| What | Result |
|---|---|
| Unmarked tileSig changes, showcase, 150 ticks, Summer → Autumn at 3996 (`dirtyCover.test.ts`) | 0 exact-tile, 0 within halo 1. 1 full-redraw tick, 2 overflow ticks, avg list 59.4/tick |
| Unmarked tileSig changes, organic seed 2026 with auto-build, 200 ticks, Autumn → Winter (`dirtyCoverOrganic.test.ts`) | 0 / 0. Max list 378, avg 114/tick, no overflow |
| Marks per tick, showcase, 120 ticks (`dirtyDup.test.ts`) | 7942 total, 6535 unique per tick (18% duplicates); worst tick 1422 marks / 717 tiles |
| evaluateCitySystems with vs without the compare loop, in place, alternating, 60–80 pairs (`evalAB.test.ts`) | 17.60 vs 15.24 ms and 18.30 vs 15.55 ms (median): **+2.4–2.75 ms** |
| evaluateCitySystems runs per tick (`rampGate.test.ts`) | 233 in 108 ticks (2.16), 23.9 ms avg including warm-up |
| Showcase `stepWorldTick` (`evalCost.test.ts`) | median 79.5 ms |
| `ensureElRailRamps`, showcase | 1.8 ms cold, 0.94 ms warm. `railTopologyVersion` moved during 33/108 ticks |
| Stream readers (`stream2d.test.ts`) | 3D full scans exactly once per overflow / missed trim. 2D: 2 full redraws after one overflow, 1 after `markAllRenderDirty` |
| localStorage parsing (`savePref.test.ts`) | `" "`→12, `"0"`→12, `"13"`→13, `"1e3"`→1000, `"0x10"`→16, `"999999"`→120000; a throwing storage gives null |
| Junk `month: "abc"` save (`savePref.test.ts`) | `calendarTick` NaN, `month` NaN, season Winter, still so after a tick |

## Resolution

- **#3 (fix agent C):** fixed by deletion. Grep confirmed no caller of `acquireChunk` or `resetRenderCaches` outside the cache itself, and nothing in main.ts or the UI. `GroundChunkCache`, `getGroundChunkCache` and the per-frame `syncState` call are gone. `chunkCache.ts` now holds only `getZoomLodTier` (used by `buildingCache.ts`). The 2D path keeps `state.trimRenderDirtyTiles()` so the stream cannot overflow. The 2D test in `renderDirtyList.test.ts` now checks that 600 trim-only frames never overflow and that a switch to 3D takes its full path once. `graphicsMeshAndCache.test.ts` (outside my list) lost its `GroundChunkCache` lines. The feature doc says the 3D renderer is the only reader.
- **#6 (fix agent C):** fixed. `calendarClockGuard.test.ts` pins every allowlist entry to an exact per-file line count (two counts were wrong in my first guess and are now set: `calendarTickForMonthStart(this.month, len)` is 2 and `year: this.year,` is 4). It matches `.year` / `.month` on any receiver (covers `?.`, `!.`, `).`, `s`, `snap`, `game`, `getState()`), `['year']`, multi-line destructuring (also `for (const { month } of …)`) and multi-line `Pick<…>`. It scans src/ui, src/render, src/render3d and main.ts against a labels-only list. Self-checks cover each form and the count pin. It found no wrong-clock read. One site deserves a look: `modals.ts` `lastRaw.year === state.paceYear` compares an old sample's `year` with the pace clock. It only applies to samples with no `tick` (old saves, where `year` was the pace year), so it is allowed with that reason. Not caught: aliased keys (`ctx[k]`) and destructured function parameters (`({ year }) =>`). If a merge shifts the modals.ts counts (Calendar Pace UI), adjust the `LABELS` list.
- **#2 (fix agent B):** fixed, by decision of the user that scenarios must not depend on the Calendar Pace. Scenario worlds run on the Classic 12-tick year (`SCENARIO_YEAR_LENGTH_TICKS` in `calendar.ts`). `startScenario` sets it instead of keeping the current length, and `restoreFromSnapshot` keeps it for any save with an `activeScenario` (the stored player choice is not applied to it, so saving and loading a scenario cannot change its seasons). Ordinary saves and new games still use the player's choice. The World modal locks the pace presets while a scenario is active, and new scenarios, maps and the showcase take the stored preference (not the current world's length). The "never gameplay / safe" wording in the `CALENDAR_DEFAULTS` doc and `docs/features/calendar-pacing.md` is corrected, and the World → Calendar Pace text now says a longer year makes each season's effects last longer. Test: "scenarios run on the Classic year whatever the stored pace is".
- **#4 (fix agent B):** fixed. `restoreFromSnapshot` takes `month` only when it is a finite number (else 1), and `calendarTickForMonthStart` uses `Math.floor(month) || 1`. Test: "a non-numeric month in a save falls back to month 1". The guard allowlist line in `calendarClockGuard.test.ts` was updated to the new `this.month = typeof snap.month ...` text.
- **#5 (fix agent B):** fixed. `loadYearLengthPreference` accepts a stored value only if `presetForYearLength` matches; anything else is ignored and the key removed. Tests use a fake `window.localStorage` and cover every preset and the junk values from the review.
- **#1 (fix agent A):** fixed. The extra 65,536-tile compare loop is gone. Pass 3 (`trafficAndFieldsPass`), which already visits every tile, compares power, shortage and bus stop against the Pass-1 capture and marks changes. Tiles whose shortage is written after Pass 3 (multi-tile footprints from the re-sync, job-check tiles from the job pass) get a flag bit in the capture and are compared once at the end, after the last writer. `renderUtilityCode` uses a `switch` instead of the string-keyed record, and drops the tram mask, which `stampTramRouteMasks` already marks. Measured in place on the showcase with the review's `evalAB` method (machine busier than in the review, so absolute times are higher): before, 23.3 vs 20.2 ms and 23.7 vs 20.2 ms with and without the marks (+3.2–3.5 ms); after, 19.8 vs 19.8 ms and 19.0 vs 19.3 ms (no measurable cost). The review's tileSig diff still finds 0 unmarked changes, both exact and within halo 1: showcase 150 ticks (avg list 59.4 → 52.8) and organic 200 ticks. Tests in `src/__tests__/dirtyStreamR2.test.ts` check that every power, shortage and bus-stop change is marked with no extra marks, including multi-tile cells and the job pass. A mutant that skips the late compare fails them.
- **#7 (fix agent A):** fixed. `markTileDirty` skips a tile that is already in `dirtyTileCoords`. Each tile's slot (`Uint16Array`, sized to the map, allocated lazily) is only a hint: the mark is skipped only if that entry of the current list still holds the tile. So trims, `markAllRenderDirty`, restores and replaced lists never need a reset. `renderDirtyVersion` still bumps on every call. The engine doc now says a reader must trim in the frame it reads, and the renderer does. One correction to the review: the showcase overflow tick (tick 1) has 717 unique tiles, so it still overflows with dedup, and the showcase still shows 2 overflow ticks in 150. Raising the cap would mean changing `renderer3d.ts`, which is outside my files, so I left it.
- **#8 (fix agent A):** fixed. `markTileDirty(x, y, topology = true)`: with `false` it skips the `railTopologyVersion` bump. `WorldContext.markTileDirty` in `types.ts` gained the optional parameter (a one-line change outside my files). The utility marks and `stampTramRouteMasks` pass `false`, because `ensureElRailRamps` reads only structure, deck, tunnel, crossing and terrain fields. Every other caller keeps the bump. Measured on the showcase: citySystems' own bumps went from 13 in 120 ticks to 0. But the "moved during 33 ticks" figure does not change: those bumps come from `civAi.ts` era re-stamps (lines 1227/1261/3805/3892) and `elements.ts:1096`, which are outside my files. Only 1 of 225 evaluateCitySystems runs had reopened the gate itself. So this saves less than the review implied.

### Extra requests

- **Season length 30 minutes (fix agent B):** added preset `hr2` ('2 h', 5328 ticks, 5328 x 1.35 s = 119.9 min, a season ~30 min) with summary "A season every ~30 minutes (default).", and made it `DEFAULT_YEAR_LENGTH_TICKS`. `min90` stays but loses "(default)". Updated the module header, `docs/features/calendar-pacing.md`, `docs/HANDOFF.md`, `calendarPacing.test.ts` (month 444, season 1332) and renamed `calendar3996.showcase.test.ts` to `calendar5328.showcase.test.ts` (also in `HEAVY_TESTS`). Saves from before the setting get the new default.
- **Not every winter is snowy (fix agent D):** done, visual only (`SEASONAL_MODIFIERS` untouched). `isSnowyWinter(seed, winterYear)` in `sim/seasons.ts` hashes the world seed and year (about 55% snowy; 40-70% over 200 winters, tested on three seeds). Winter is months 10-12 of one visible year, so it never straddles a year boundary: the key is that year, and `winterYearAt(year, yearFrac)` gives the Autumn build-up to this year's winter and the early-Spring melt to the previous year's, so one winter has one answer. `WorldState.getSnowyWinter()` is the single read point; it needed a new `worldSeed` field on the engine. It changes only at the Summer to Autumn boundary, i.e. with a season change. Mild winter: `weather3d` gives zero snow targets (`precipitationTargets`), rain plus a light drizzle instead, no `uWinter` snow cover, and a frosty muted grade (`frost`, via `uWinterG`). 2D: snow caps (`isWinter` in `sprites.ts`), `terrainMesh.ts` ground colours and the snow grain pattern are off in a mild winter. `terrain3d.ts` reads the flag from `ctx.state`, and `renderer3d.ts` also rebuilds chunks on a flag change (3D chunks are pinned to Summer today, so that tint is dormant). `window.__wx` with `season` forced still shows snow. Limits: `worldSeed` is not in snapshots, so a loaded save uses the default seed 2026 and may show a different winter pattern. `urbanFabric.ts`, `landmarksArch.ts`, `commercialArch.ts` and others still test `season === 'Winter'` for white 2D details (outside my files), so a 2D mild winter keeps some pale details there. Tests: `src/__tests__/snowyWinter.test.ts`.

- **Merge follow-ups (lead).** Snapshots now save `worldSeed`, so a loaded game keeps its pattern of snowy winters (test in `snowyWinter.test.ts`). The clock guard allows the snow pick, which reads the visible year on purpose. Stale "~90 min" comments now say ~2 h. The 2D bare-tree and muted Winter colours stay in mild winters; only snow is gated. Full suite: 1192/1192.
