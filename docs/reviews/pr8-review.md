# PR #8 review: Gameplay overhaul (bug/exploit fixes, context-smart toolbar, living factions & transit economics)

- Head: `dde4e2e` · base: `origin/main` (`4506e1a`) · 20 files, +6258/−396
- Reviewed in a detached worktree. Every finding below was reproduced with a throwaway vitest script (`zz_review_verify.test.ts`, not committed), unless it is marked as a code-reading note.

## Verdict

**Request changes (small).** The PR builds, type-checks and passes the full suite (30 files, 604 tests). Startup and tick cost show no measurable regression. However, the new Municipal Bond arrears logic, which is meant to be an exploit fix, **overcharges the player on every missed or partial payment**. The Council-crisis "funding scale" floor also **reopens a free debt-forgiveness path**. Both are small, local fixes. Everything else is non-blocking.

---

## Blocking bugs

### B1. Missed and partial bond payments are charged twice; partial payments are lost
`src/sim/finance.ts:160-168` (the `else` branch of `tickBondsForCiv`)

When `civ.gold < due`, the shortfall is added to `arrears` (×1.05). But `remainingTicks` is **not** decremented, so the same installment also stays in the schedule. Any gold paid in a partial payment goes toward neither.

Reproduced with a 50🪙 bond (10 × 5🪙, 0% interest):

| Scenario | Total paid | Correct total |
|---|---|---|
| All on time | 50.00 | 50.00 |
| First tick missed (0 gold), then solvent | **55.25** | 50.25 |
| First tick partial (4 of 5 gold), then solvent | **55.05** | 50.05 |

`getTotalBondDebt` shows the same double count: it reports 55 after one miss. `computeCreditRating` adds `arrears * 2` on top of the full principal, so the rating is hit twice as well.

**Fix:** move the missed installment out of the schedule and into arrears:
```ts
} else {
  const actualPaid = Math.max(0, Number(civ.gold.toFixed(2)));
  const shortfall = Math.max(0, due - actualPaid);
  civ.gold = 0;
  paid += actualPaid;
  bond.remainingTicks = Math.max(0, bond.remainingTicks - 1); // installment is now tracked as arrears
  bond.arrears = Number(((bond.arrears ?? 0) + shortfall * 1.05).toFixed(2));
  ...
}
```

### B2. After the term ends, unpaid arrears trigger phantom full installments
`src/sim/finance.ts:169-173` (`bond.remainingTicks = 1` when the term is over but arrears remain)

Forcing `remainingTicks = 1` means that on the next solvent tick the civ pays a full `paymentPerTick` that it does not owe. Only `0.5 × due` then goes to arrears, and the loop repeats until arrears clear.

Reproduced: 9 on-time payments, the last one missed, then solvent. The civ paid **65.25** against 50.25 owed, over 3 extra ticks.

**Fix:** when `remainingTicks === 0`, skip the scheduled payment and service arrears only, for example with `const due = bond.remainingTicks > 0 ? bond.paymentPerTick : 0`. Keep the bond in the list while `arrears > 0.05`, but do not inflate `remainingTicks`. Add a test that asserts the **total repaid** for the on-time, missed, partial and post-term cases. The current test (`gameplayBugfixes.test.ts:92`) only checks that `arrears > 8`.

### B3. A bankrupt city resolves the bond-austerity crisis for free, wiping all arrears
`src/sim/engine.ts:763-779` (`fundingScale` floor `Math.max(0.35, …)`) together with `src/sim/factions.ts:1060` (`clamp(fundingScale, 0.35, 1)`) and `factions.ts:1202-1230`

The `bond_austerity` crisis fires exactly when the city is broke: `missedPayments ≥ 2`, which can only happen at 0 gold. With 0 gold the funding scale floors at 0.35 instead of failing. The arrears wipe is **not scaled**.

Reproduced:
- `emergency_restructuring` (listed at 40🪙) at 0 gold: arrears 60 → 0, `missedPayments` 4 → 0, principal 50 → 47. Gold stays 0.
- `divine_treasury_bailout` (listed at 30⚡) at 0 faith: **+31🪙**, arrears 60 → 0. Faith stays 0.

That restores the "forgive unpaid debt for free" exploit the PR set out to close: borrow, stop paying, take the crisis option, repeat every 18 ticks (the `crisisCooldown`).

The same floor gives free partial rewards on the classic dilemmas. Reproduced: `host_grand_pavilion` at 0 gold still gives +16 knowledge, +9 faith and +1 resident.

**Fix (any of these):**
- (a) Disable choices the player can't afford in `openDilemma`, and reject them in `resolveCivicDilemma`. Every crisis already has a 0-cost option, so the player is never stuck.
- (b) Scale the arrears wipe by `scale`, for example `b.arrears *= 1 - scale`.
- (c) Use `fundingScale = gold / cost` with no 0.35 floor.

---

## Non-blocking issues

1. **Rush Express strictly dominates All-Day** (`transitEconomics.ts:115-122`, `:368-377`, `:432-433`). `headwayMult 0.7`, `fareYieldMult 1.25`, `upkeepMult 0.9` and the long-commute bonus (0.32 off-peak) all apply at every hour. The only downside is a ×0.96 rider multiplier off-peak. Verified at midday, night and morning rush: Express has higher fare revenue, lower cost, a shorter headway and higher utility every time (for example, midday: fare 16.5 vs 13.2, cost 3.6 vs 4.0, utility −0.19 vs −0.37). The tooltip says "−30% *peak* headway". Apply the headway, fare and express bonuses only when `peakRush` is true, and add an off-peak penalty such as skipped stops or a longer headway.
2. **Unlimited lobbying.** `engine.ts:699` (`lobbyFaction`) has no cooldown. Four clicks in one tick moved the Merchants from 62 to 100 (Exalted, +12% commercial and tax gold) for 140🪙. That lets the player buy out of any revolt or crisis trigger instantly. Add a per-faction cooldown, or diminishing returns per tick or year.
3. **Dead code:**
   - `computeActiveDealsEffects().delayPenaltySec` is computed (`deals.ts:144`) and never read.
   - `getNightOwlCommercialMultiplier` (`transitEconomics.ts:450`) is exported but unused. `civAi.ts:1912` re-implements it inline; call the helper there instead.
4. **Duplicated logic:**
   - The `tariffExportMult` contract mapping is copy-pasted in `engine.ts:2119` and `citySystems.ts:3403`. Move it into `evaluateNeighborContracts`.
   - `SPECIAL_TOOL_MIN_ERA` (`smartTools.ts:347`) hard-codes era gates that also live as literals in `engine.ts` (`era < 3` for subway and highway, `< 2` for tram stops, `< 4` for airdock) and in `hud.ts` `maritimeBtns`. These will drift apart; derive them from a single table.
5. **Inconsistent faction defaults.** A new world seeds factions at 62 (`engine.ts:485`). A legacy save without factions gets 60 (`engine.ts:5362`), and `cloneFactionsRecord` uses 60 as well. Pick one constant.
6. **Health bonus counted three times.** The Eco Wardens `healthRecoveryBonus` is added as `×3` to `rawHealth` (`civAi.ts`, `stepCivilizationsTick`), then again as `+1` after smoothing, then as `×2` in `computeCityAttractiveness`, even though `civ.health` already includes it. This looks unintentional; worth one consistent application.
7. **Deal transit boost counted twice.** The boost goes into tile `transitCoverage` (`citySystems.ts:2833-2839`), which feeds the TAZ `transitScore` and `transitQuality`. It is then added again as `dealTransitU` in the logit (`trafficSolver.ts`).
8. **Toolbar search: Enter can pick a locked tool.** Enter activates the first hit (`hud.ts:196`), but unlocked tools only get +4 to their score. At Era 1, the top hit for `highway`, `subway`, `rail` and `wonder` is a locked tool. Either sort unlocked hits first or skip locked ones on Enter. Code-reading note: locked tools are tagged with `data-era-locked` rather than disabled, so the click goes through.
9. **Policy toggles do a synchronous full re-evaluation.** `setDistrictCongestionTier`, `toggleRushHourSurgeTolls` and `cycleTransitLineSchedule` each run `evaluateCitySystems` (about 25–35 ms) on every click. That is acceptable, but rapid clicking will hitch. Consider marking systems dirty and letting the next tick re-evaluate.
10. **Missing tests:**
    - Total bond repayment (B1, B2).
    - A crisis option at 0 gold or faith, checked against its listed cost (B3).
    - Schedule balance off-peak (issue 1).
    - A lobby cooldown (issue 2).

## Improvements

- **Fold the faction tile scan into `evaluateCitySystems`.** `scanCivTilesForFactions` scans all 65,536 tiles **per living civ per tick**, and `evaluateReactiveCouncilCrisis` scans again. The per-civ accumulator in `evaluateCitySystems` already visits every owned tile; add `parks`, `shrines`, `ports` and `potholes` counters to `CitySystemsReport` and drop the extra scans.
- **Hoist `computeActiveDealsEffects` out of tile loops.** It is called once per tile in `citySystems.ts:2833` and once per building in `civAi.ts:2902`, and allocates a fresh object and array each time. Compute it once per civ before the loop. Cost: 2.5 ms per 65k calls with 3 deals active; negligible with none.
- **Simplify the per-mode utility loop in `trafficSolver.ts`.** It keeps 15 hand-unrolled `xxxBaseU`/`xxxExpressU`/`xxxCnt` locals. A `Record<'bus'|'tram'|'metro'|'rail'|'ferry', {base, express, count}>` would roughly halve the code and remove the `-99` sentinels.
- **Stop mutating persisted lines from the solver.** The solver writes the result of `evaluateTransitLineEconomics` back into persisted `TransitLine` fields (`headwayMin`, `overcrowded`, `stationTransferBonus`), and these are then serialized. They are derived values; keeping them in a per-tick map or `commuteStats` would shrink saves and avoid stale data after load.
- **Gate the crisis choice buttons by affordability in the UI.** This pairs with the B3 fix.
- **Move inline styles into `style.css`.** `modals.ts` renders the crisis severity badges and faction delta pills with long inline `style=` strings.

---

## Loading speed

The harness was a vitest file in each worktree (main at `4506e1a`, PR at `dde4e2e`). It ran 3 interleaved runs × 5 iterations per branch. The first iteration of each run was dropped as warm-up, and the table shows the median of the remaining 12. The machine was shared with another active session, so the noise is about ±20%.

| Metric (ms, median) | main | PR #8 | Δ |
|---|---|---|---|
| `createShowcaseMetropolis()` | 624 | 577 | within noise |
| `new WorldState('living_pantheon')` | 77 | 60 | within noise |
| First `stepWorldTick()` | 140 | 138 | ≈0 |
| `stepWorldTick()`, ticks 2–10 (avg) | 146 | 138 | ≈0 |
| `evaluateCitySystems` (reuseBorders) | 37 | 38 | ≈0 |
| `stepRealtime(1/60)` per frame | 16.2 | 14.4 | ≈0 |
| `serialize()` | 50 | 46 | ≈0 |
| `WorldState.deserialize()` (showcase save) | 257 | 244 | ≈0 |
| `runMultiModalTrafficSolver` (3 paired runs) | 7.9 / 8.2 / 10.5 | 8.8 / 10.3 / 10.6 | +0–25%, about +1 ms |
| Save size | 1382 KB | 1387 KB | +0.4% |

In isolation, the new per-tick work on the PR (showcase world, 3 living civs, ~100 ms tick) measures:
- `evaluateCivilizationFactions` for all civs: **3.6 ms/tick**, about 3.5% of the tick. It scales linearly with the number of civs because of the full-map scan per civ.
- `evaluateReactiveCouncilCrisis`: 0.12 ms.
- `generateCityHeadlines`: 0.02 ms. It now runs every tick and after each Council action.

**Bundle (`npm run build`):**

| Asset | main | PR #8 | Δ |
|---|---|---|---|
| `index-*.js` | 2,286.04 kB (gzip 686.37) | 2,353.92 kB (gzip 707.70) | +67.9 kB (+21.3 kB gzip, +3.1%) |
| `index-*.css` | 43.05 kB (gzip 8.68) | 46.09 kB (gzip 9.06) | +3.0 kB |
| `index.html` | 90.01 kB (gzip 16.50) | 92.33 kB (gzip 16.88) | +2.3 kB |

**Hot spots:**
1. `scanCivTilesForFactions`: a full 256² scan per civ per tick (see Improvements). This is the only new O(map × civs) per-tick loop.
2. `computeActiveDealsEffects` inside the 65k-tile pass-3 loop and the per-building crime loop: an allocation per call.
3. The crisis resolutions (`emergency_fare_grant`, `green_scrubber_charter`, `clean_air_compromise`, `repaving_blitz`, `boost_roads_budget`) each loop over the full map. They are one-off, so acceptable.
4. Policy toggles run a synchronous `evaluateCitySystems` of about 30 ms each (issue 9).
5. The traffic solver is not O(N²) over the map: the OD loop is over TAZ pairs (16×16 cells). The added cordon lookups are O(path) Map lookups, and the new parking-garage fallback is O(garages × lines). No regression beyond about 1 ms.

The PR adds no eager startup work beyond `createInitialFactions` (trivial) and one `generateCityHeadlines` call. Startup cost is unchanged.

---

## Test results (PR head `dde4e2e`)

| Check | Result |
|---|---|
| `npx tsc --noEmit` | pass (exit 0) |
| `npm run build` | pass. The only warning is the existing >500 kB chunk warning. |
| `npx vitest run --maxWorkers=2 --testTimeout=120000` | **30 files, 604 tests passed**, 163 s |
| Review verification scripts (not committed) | reproduced B1, B2 and B3, issues 1, 2 and 8, and the timings above |

---

## Resolution (fixes pushed to `gameplay/overhaul` as `453d763`)

Commits: `7a04467` (blocking), `ff9c11a` (non-blocking), `453d763` (performance). Regression tests are in `src/__tests__/pr8Review.test.ts`. The bond and crisis tests fail on the pre-fix code. Verification: `tsc` clean, `npm run build` passes, vitest 33 files / 656 tests pass.

**Blocking**
- **B1/B2:** `tickBondsForCiv` rewritten. A missed or partial installment advances `remainingTicks` and moves only the shortfall (+5% late penalty) into arrears. Partial gold counts toward the installment. After the term only arrears are paid down, at up to one installment per tick, and there is no more `remainingTicks = 1` hack. Total repaid = principal + interest + 5% of shortfalls (tested for on-time, miss, partial, last-installment-missed and multi-miss cases). `getTotalBondDebt` is no longer inflated.
- **B3:** approach (a). `isDilemmaChoiceAffordable` is checked in `resolveCivicDilemma` (unaffordable choice returns false with no state change, all-or-nothing costs, no 0.35 floor). The dialog disables unaffordable buttons. Classic dilemma costs became explicit `goldCost` fields (35 / 20 / 25), and legacy saves are backfilled on load. Every crisis and classic dilemma has a free option, so the player is never stuck. The only caller of `resolveCivicDilemma` is the modal UI, since the AI never resolves dilemmas. The engine guard covers any future caller.

**Non-blocking**
- 1 (Rush Express): peak-only benefits. Peak: 0.7x headway, 1.25x fares, +0.36 long-commute utility, 1.12x riders. Off-peak: 1.15x headway, 1.0x fares, no express bonus, 0.96x riders. Upkeep is 1.15x always (was 0.9x). Tested at midday and night (All-Day wins on net revenue) and at both peaks (Express wins).
- 2 (lobbying): 10-tick per-faction cooldown (`LOBBY_COOLDOWN_TICKS`, `civ.lobbyCooldowns`, persisted). A rejected attempt costs nothing.
- 3 (dead code): `delayPenaltySec` removed. `civAi` now uses `getNightOwlCommercialMultiplier`.
- 4 (duplication): the tariff multiplier is applied inside `evaluateNeighborContracts`. Engine tool gates and the HUD maritime buttons use `getToolMinEra` (one table in `smartTools.ts`).
- 5: `DEFAULT_FACTION_APPROVAL = 62` for new worlds, `cloneFactionsRecord`, legacy saves and all fallbacks.
- 6: the Eco Wardens bonus is applied once, as `rawHealth + 3 * bonus` (steady state +3 health). It is no longer re-added after smoothing or in `computeCityAttractiveness`.
- 7: the deal transit boost is applied once, through tile `transitCoverage`. The extra `dealTransitU` in the logit is removed.
- 8: `searchTools` ranks unlocked tools first, and Enter ignores `data-era-locked` hits. Clicking a locked hit still works.
- 10: tests added for the bond totals, crisis options at 0 gold/faith, schedule balance, lobbying cooldown (including save/load), toolbar ordering and faction defaults.
- Not tested in isolation: items 6 and 7 are verified only by the full suite and code review.

**Performance**
- The faction tile census is accumulated in `evaluateCitySystems`' existing owned-tile loop (`CitySystemsReport.factionScan`). `evaluateCivilizationFactions` and `evaluateReactiveCouncilCrisis` use it. The full-map fallback remains only for callers without a report. Tests check that it equals an independent scan and that standings are identical either way.
- `computeActiveDealsEffects` is hoisted to once per civ in the pass-3 tile loop, the crime loop and the traffic solver.
- Showcase world, 3 civs, median of 4x6 `stepWorldTick` runs after warm-up (single worker, noisy shared machine): before 81.0 / 80.0 ms, after 78.8 / 76.3 ms. Faction evaluation for all civs: 2.1 ms before, 0.01 ms after. `evaluateCitySystems` is unchanged at about 23 ms.

**Deliberately left alone:** item 9 (policy toggles still re-evaluate synchronously, about 30 ms per click, which is acceptable); the solver utility-loop refactor; stopping the solver from writing derived fields into persisted lines; moving inline styles into `style.css` (only a `:disabled` rule was added); the charter `healthBonus` also being added twice (once in `rawHealth`, once in the appeal `effHealth`; not flagged, so not changed).
