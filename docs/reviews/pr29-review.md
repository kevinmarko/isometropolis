# PR #29 review: Gameplay Wave 3 (Neighborhood Evolution, Cascading Disasters, Macro Finance 2.0, Envoy Charters)

Reviewed at merge commit `612054a` (PR merged onto main `80412fe`), read-only. The PR is not merged into main yet.

## Verdict

Not ready to merge as is. The code is tidy, deterministic (no `Math.random`; every roll uses `ctx.rng`), cheap per tick (well under 1 ms per city-systems pass on the showcase), and its new fields save, load and default correctly for old saves. The `disasters` crisis switch is already in the crisis panel, and the master switch covers it. The problems are balance and wiring. Urban blight runs away on the showcase city: both districts reach 95 to 100% blight by tick 30, and population falls 11% by tick 60. Sanitation coverage, the Eco district policy and the 55-gold Renewal Grant don't stop it. The Sovereign Reserve pays 2% per tick, compounding and risk-free. Once a split tax policy exists, the existing tax slider and the dilemma tax cuts stop changing income. Several advertised effects are never applied: quarantine ridership, flood output loss, material-cost cycles, tax faction reactions and garrison deterrence. Storm surge can only happen under the player's own Tornado miracle, because nothing ever spawns `storm` weather. The building-age system is keyed to the visible `year`, so it will break when the calendar changes (see the last section).

Counts: 1 blocking, 9 should-fix, 8 nice-to-have.

## Findings

### 1. Blight runs away on the showcase, and none of the advertised remedies work
- **Severity:** blocking. **Category:** bug (balance).
- **Where:** `src/sim/neighborhoods.ts:378-399`. The thresholds feed the status at `:261` and `laborStaffingMult = 0.86` at `:284`. That value multiplies staffing at `src/sim/citySystems.ts:3536`.
- **What goes wrong:** every tick a building's `blightLevel` rises by 12 if pollution ≥ 58, crime ≥ 60 or waste ≥ 60. It falls by 10 only when none of those hold, so sanitation or police coverage never offsets a tile that is over a threshold. In a dense city that is most tiles. I stepped `createShowcaseMetropolis()`:
  - With the PR, the districts go `g0 g0` at tick 0, `b100 b98` at tick 30 and `b87 b84` at tick 60. 221 to 230 of about 590 buildings sit at blight ≥ 35. Civ labor goes from 1.05 to 0.86, and population goes 3943 → 3712 → 3496.
  - With `disasters` off: 0% blight, and population grows to 4130.
  - On base main: population stays at 3943.
  - At tick 30, 225 buildings were over a threshold, 194 of them from waste ≥ 60. 189 of those 225 already had sanitation or safety coverage.
  - The Renewal Grant (2 × 55 gold) took both districts to 0. They were 'blighted' again 3 ticks later and at 72% after 6. Turning on Eco-Scrubber in both districts left them at 100% and 96% ten ticks later.
  - `epidemicRiskPct` is pinned at 100% on the showcase, and plague tiles run about 3× base (27 to 33 vs 9 to 11).
- **Confidence:** confirmed (measured).
- **Fix:** let coverage win over the thresholds, for example "if covered, -10; else if over a threshold, +4". Tune the thresholds against the showcase's actual waste distribution. Slow the rate so blight takes tens of ticks, not 3.

### 2. The Sovereign Reserve is a risk-free money printer
- **Severity:** should-fix. **Category:** bug (balance).
- **Where:** `src/sim/macroFinance.ts:424-425`, `:495-504`. UI at `src/ui/modals.ts:1065-1070`.
- **What goes wrong:** the reserve earns 2% per tick, compounding, capped at 18 gold per tick, with no balance cap, no lock-up and no withdrawal fee. 100 gold doubles in about 35 ticks. 900 gold pays +18 per tick forever, which is more than a typical early-game city's income, and it can be withdrawn at any time. A balance of 960 also adds +12 to the credit score (`finance.ts:56`). Nothing ever draws the reserve down automatically, so "rainy-day" has no meaning.
- **Confidence:** confirmed (code traced).
- **Fix:** use a much lower rate (for example 0.1% per tick), add an early-withdrawal fee or a cooldown, or make the fund pay out automatically on a deficit, which is what "rainy-day" implies.

### 3. A split tax policy silently disconnects the tax slider, the dilemma tax cuts and AI tax moves
- **Severity:** should-fix. **Category:** bug.
- **Where:** `src/sim/citySystems.ts:3645-3656` uses `civ.taxPolicy` whenever it exists. These write only `civ.taxRate`: `engine.ts:1157` (`setTaxRate`, which the City Hall slider at `modals.ts:256` calls), `factions.ts:1149` and `:1159` (the `cut_tax_free_trade` and `merchant_rebates` choices), and `diplomacy.ts:740-742` (AI tax competition, inert until an AI has a policy).
- **What goes wrong:** after the player presses any R/C/I/LVT button once, moving the old slider, or taking a "cut taxes" dilemma choice, changes `taxRate` but not tax gold. The dilemma's cost disappears while its happiness relief stays. The next split-tax click then re-syncs `taxRate` from the policy and overwrites the slider value.
- **Confidence:** confirmed (code traced).
- **Fix:** have `setTaxRate` and the dilemma choices shift all three sector rates through `setTaxPolicy`, or drop the old slider once a policy exists.

### 4. Sanctions can outlive their target forever, and they also buff the sanctioned rival
- **Severity:** should-fix. **Category:** bug (balance).
- **Where:** `src/sim/envoysAndCharters.ts:394` (a toggle needs `targetCiv.isAlive`), `:438-461` (`getActiveSanctionEffects` counts every standing), `:419-423`, and `diplomacy.ts:676-689`, which mirror `sanctionActive` onto the target's own standing.
- **What goes wrong:**
  - If the sanctioned civ dies, the standing toward it is never cleared, because nothing deletes `diplomacyStandings`. The player keeps the effect permanently: +6% industry, a -7% seaport multiplier and +5 diplomatic friction in world tension. "Lift Sanction" then fails with "Select a living foreign realm".
  - The target's standing also gets `sanctionActive`, so the sanctioned AI receives +6% domestic industry too.
  - There is no expiry and no AI counter-sanction, so a sanction only ends if the player toggles it off.
- **Confidence:** confirmed (code traced).
- **Fix:** count only standings toward living civs, or clear them on death. Apply the industry and export effects to the actor only. Consider an expiry, or a per-tick trust bleed that pushes toward a resolution.

### 5. Emergency modes keep their protection when unpaid, and two bills can push the treasury negative
- **Severity:** should-fix. **Category:** bug (balance).
- **Where:** `src/sim/civAi.ts:2191-2197`. Mode checks at `disasters.ts:330`, `:482`, `:526` and `:585`.
- **What goes wrong:** if `civ.gold < mobilizationUpkeepGold`, the bill is simply skipped, but every mode effect still applies: half flood chance, contagion blocked, fire cascade blocked. A broke player gets free emergency services. Separately, the peaking-fuel bill and the mobilization bill are each checked against `civ.gold` on their own and then both subtracted, so with 20 gold, an 15-gold fuel bill and an 18-gold upkeep bill the treasury ends near -13. `civ.gold += yields.gold` (`civAi.ts:4033`) has no floor.
- **Confidence:** the free protection is confirmed (traced). The negative treasury is plausible (traced, not reproduced).
- **Fix:** when upkeep can't be paid, drop the civ to standby with a chronicle note. Check both bills against the treasury together.

### 6. Advertised effects that are never applied, and a hazard path that can't fire
- **Severity:** should-fix. **Category:** bug.
- **Where and what:** each of these was found by grepping `src/` outside the tests.
  - `getQuarantineRidershipMult` (`disasters.ts:110`) is never called. Quarantine's "-20% ridership" doesn't happen, so the mode has no downside beyond upkeep.
  - `getFloodTileOutputMult` (`disasters.ts:106`) is never called. Flooded tiles lose no output. A flood only does -6 HP per tick and adds a headline.
  - `MacroCycleState.buildMaterialCostMult` is never read. The "+22% / +8% / -8% construction material cost" claims of Materials Shortage, Credit Crunch and Harvest Bounty do nothing.
  - `getTaxFactionDeltas` (`macroFinance.ts:375`) is never called. Tax levels, including a 6% LVT, cause no faction reaction, so LVT is pure upside.
  - `evaluateColonyChartersTick`'s returned `deterrenceBonus` is discarded (`engine.ts:2514`). Frontier Garrison's "+Garrison Deterrence" does nothing.
  - Storm surge: the `storm` branch at `disasters.ts:454` is dead, because no code ever pushes `type: 'storm'` weather (only rain, solar_blessing and the Tornado miracle at `elements.ts:713`). Flooding therefore only happens under the player's own Tornado. The `disasters` summary says "your miracles still work", yet those floods are switched off with it.
- **Confidence:** confirmed (grep).
- **Fix:** wire each effect in, or remove it from the summaries and UI. For storms, either spawn natural storms (gated by `disasters`) or describe the feature as tornado flooding.

### 7. Colony charters hand every civ free yields by default, AI included
- **Severity:** should-fix. **Category:** bug (balance).
- **Where:** `src/sim/envoysAndCharters.ts:616-652` and `:716-797`, called for every living civ at `engine.ts:2514`.
- **What goes wrong:** each secondary town and vassal defaults to `balanced_ward`. Per tick it pays 1.5 food, 1.5 wood, 1 stone, 1.5 gold and 1 lore, scaled by `1 + era × 0.35` (×1.5 for a vassal), with no opt-in and no upkeep. An era-5 AI with the 8 to 10 towns the grand-charter AI now builds gets about 37 gold per tick plus resources on top of existing vassal tribute. Frontier Garrison also heals every unit of the civ, anywhere on the map, by 6 × mult HP per tick. The showcase has no colonies, so this doesn't show up in the measurements below.
- **Confidence:** confirmed (traced). The size of the effect is plausible, since it wasn't measured in a normal game.
- **Fix:** add no yields until a charter is chosen, or make the default neutral. Consider giving each charter an upkeep or a trade-off. Limit garrison healing to units in or near owned territory.

### 8. `builtYear` and `blightLevel` survive demolition and rebuilding
- **Severity:** should-fix. **Category:** bug.
- **Where:** `src/sim/neighborhoods.ts:367-369`. No other code writes these fields (grep).
- **What goes wrong:** the age is stamped only when `builtYear === undefined`. A tile that is demolished and rebuilt, or burned to ruins and rebuilt, keeps the old year and the old blight. A brand-new house can count as 40 years old (heritage, auto-historic) or start out blighted. Old saves stamp every existing building with the load year, so their heritage restarts from zero. That is acceptable, but worth knowing.
- **Confidence:** confirmed (grep and trace).
- **Fix:** clear `builtYear` and `blightLevel` wherever a structure is placed, cleared or turned to ruins (`destroyStructureAt` and the placement paths).

### 9. The `disasters` switch now covers far more than its label says
- **Severity:** should-fix. **Category:** improvement.
- **Where:** `src/sim/crisisSettings.ts:49-53`, and the toggle chronicle text at `engine.ts:~1100`.
- **What goes wrong:** the switch is in the UI (it iterates `CRISIS_KINDS`), and master-off covers it, because `isCrisisEnabled` checks `enabled` first. But the label still reads "Plagues & Council Crises". It now also gates floods, blight, transit contagion, substation fire outages and mobilization upkeep. Players looking for a way to turn off blight won't find it.
- **Confidence:** confirmed.
- **Fix:** rename it, for example to "Disasters, Plague & Blight", and list the new hazards in the summary.

### 10. "Withdraw 100" can't empty a reserve below 100
- **Severity:** should-fix. **Category:** bug (UI).
- **Where:** `src/ui/modals.ts:506` and `:1069`, `macroFinance.ts:476`.
- **What goes wrong:** the button is enabled whenever `reserveBal > 0`, but it always asks for 100, and `withdrawReserveFund` refuses when the balance is short. With 102 gold you can withdraw 100, and the remaining 2 can't be reached until interest grows it back past 100.
- **Confidence:** confirmed (traced).
- **Fix:** withdraw `Math.min(100, balance)`.

### 11. The Renewal Grant's +8 land value is thrown away immediately
- **Severity:** nice-to-have. **Category:** bug.
- **Where:** `src/sim/neighborhoods.ts:625`, then `engine.ts:1422-1431`, which re-runs `evaluateCitySystems`. That pass recomputes `t.landValue` from scratch (`citySystems.ts:3003` and `:3029`).
- **Confidence:** confirmed (traced).
- **Fix:** turn it into a timed district land-value bonus fed into the land-value formula, or drop the claim.

### 12. Sanction trade-route bookkeeping is module-global and redundant
- **Severity:** nice-to-have. **Category:** improvement.
- **Where:** `src/sim/diplomacy.ts:236-282`.
- **What goes wrong:** `builtSanctionedPairs` (a module `Set`) and `routeSanctionState` (a `WeakMap`) are shared across every `WorldState` (new game, scenario, tests) and are never saved. `rebuildTradeRoutes` already rebuilds every route each tick through `getBilateralTradeMultiplier` (`engine.ts:1783`), which includes the sanction multiplier. After a load, the first `syncSanctionedTradeRoutes` call can treat an already-reduced route as unsanctioned and reduce it again (0.35² ≈ 0.12×). The rebuild at the end of the same tick corrects it, so the effect is mostly harmless.
- **Confidence:** plausible (traced).
- **Fix:** delete the sync and the global state, and call `rebuildTradeRoutes()` from `toggleTradeSanction` and the counter-tariff compact.

### 13. Seaport macro and sanction multipliers are applied twice on the fallback path
- **Severity:** nice-to-have. **Category:** bug (latent).
- **Where:** `src/sim/civAi.ts:2053-2066` and `:2197`.
- **What goes wrong:** when `sys.seaportExport` is undefined, the fallback `computeSeaportExportReport` already includes `macroSeaportMult × exportDragMult`, and `baseNetGold` multiplies by them again. The normal path applies them once, but the City Hall seaport card (`citySystems.ts:3740`) shows gold without them.
- **Confidence:** confirmed (traced). The path isn't hit by normal ticks.
- **Fix:** apply the multipliers in exactly one place, inside the report, so the display matches.

### 14. Envoy buffs stack permanently and cheaply
- **Severity:** nice-to-have. **Category:** improvement (balance).
- **Where:** `src/sim/envoysAndCharters.ts:214` and `:301-303`, `diplomacy.ts:325` and `:606-617`.
- **What goes wrong:** Broker Truce works even when no war exists. Four casts (100 gold and 80 faith) give a permanent +12 target trust from every civ, +12 regional competitiveness and +12 on every regional bid. Counter-Tariff permanently raises `seaportCharterMult` (the first cast jumps it from 1.0 to 1.12), up to 1.4. The 10-tick cooldown is per target, so several rivals multiply the rate.
- **Confidence:** confirmed (traced).
- **Fix:** make prestige decay, or require an actual war to end. Turn the seaport bump into a timed buff.

### 15. Macro cycles flood the chronicle and ignore the crisis switches
- **Severity:** nice-to-have. **Category:** improvement.
- **Where:** `src/sim/macroFinance.ts:207-247`.
- **What goes wrong:** cycles last 12 to 14 ticks and post two chronicle entries each (a forecast and a shift), about 9 entries per 60 ticks. Credit Crunch (+2% bond coupon, -10% seaport gold) is an economic crisis, but relaxed mode can't turn it off.
- **Confidence:** confirmed.
- **Fix:** use longer cycles or post only the shift entry. Consider letting master-off skip the negative cycles.

### 16. Invisible floods still dirty tiles every tick
- **Severity:** nice-to-have. **Category:** efficiency.
- **Where:** `src/sim/elements.ts:986-989`, `disasters.ts:491`.
- **What goes wrong:** every flooded tile calls `markTileDirty` each tick while its timer counts down, but no renderer reads `floodTimer` or `blightLevel` (grep of `src/render*`). That is wasted dirty work, and it means the player never sees floods or blight on the map.
- **Confidence:** confirmed.
- **Fix:** don't mark tiles dirty until a flood or blight visual exists, then mark only on a 0↔>0 transition.

### 17. Dead exports and duplicated definitions
- **Severity:** nice-to-have. **Category:** improvement.
- **What:** `tickEnvoyCooldowns` (`envoysAndCharters.ts:366`; `stepDiplomacyAndCompetitionTick` does the decrementing) and `getInclusionaryTaxMult` (`neighborhoods.ts:647`) are unused. `DISTRICT_POLICY_DEFS` (`districts.ts:99-156`) is used only for one toast label, while the older four policies keep their own UI labels. `refinanceMunicipalBond`, `setTaxPolicy` and `setEmergencyResponseMode` each run a full `evaluateCitySystems` per click (about 58 ms on the showcase). That matches the existing `setTaxRate`, but rapid tax +/- clicking will hitch.
- **Confidence:** confirmed.

### 18. `markAllRenderDirty` removed from `setWarfarePacingMode`
- **Severity:** nice-to-have. **Category:** improvement.
- **Where:** `engine.ts:~1071`.
- **What:** the PR description doesn't mention this. Pacing changes no tile visuals, so removing it is a small win, not a regression. Noted so it isn't mistaken for a bad merge resolution.
- **Confidence:** confirmed.

## Measurements

Method: Node 26 with `vite-node`, running `git archive` copies of base `80412fe` and PR `612054a` in `scratchpad/rev-pr29/{base,pr}`, one process at a time under `nice`. The system load average was 9 to 10 because the PR's test suite was running in parallel, so absolute times are inflated and noisy.

**Per-tick cost:** `createShowcaseMetropolis()`, 5 warm-up ticks, then 60 timed `stepWorldTick()` calls.

| Run | base mean / median | PR mean / median |
|---|---|---|
| 1 | 155.6 / 151.1 ms | 140.9 / 130.3 ms |
| 2 | 119.3 / 118.2 ms | 134.1 / 138.6 ms |

The two builds are within noise of each other; I could not measure a difference.

**Isolated cost of the new systems** (showcase, 3 living civs, 1,773 owned tiles):
- `evaluateNeighborhoods` for all civs: 0.20 ms. `evaluateHazardResilience` for all civs: 0.14 ms. Both run inside every `evaluateCitySystems`, which takes about 58 ms in full, so they add under 1%.
- `stepCascadingDisastersTick`: 0.01 ms without weather, 0.05 ms with a radius-8 storm parked on the coast.
- Colony charters: about 0 ms.

**Balance runs:** see finding 1 for the blight and population numbers. With a storm parked over unprotected coast for 40 ticks, 11 tiles flooded and no buildings were destroyed.

**Bundle size:** not measured. The PR adds about 300 UI lines and four sim modules of 500 to 800 lines each.

## Save/load, determinism and gating checklist

- **Determinism:** no `Math.random`, `Date.now` or `performance.now` in the added sim code. Macro shifts, flood rolls and contagion all use `ctx.rng`, in a fixed order. Macro shifts draw on the main world RNG stream, so seeded runs diverge from main after the first shift. That is expected, but tests with fixed seeds may need new golden values. The later T4-02 test fix is one example.
- **Saves:**
  - Civ fields (`taxPolicy`, `reserveFundGold`, `emergencyMode`, `substationOutageTicks`, `envoyPrestigeCount`, `colonyCharters`, the reports) are written in `toSnapshot` and `serialize` (which saves the civs as-is), then normalized in `restoreFromSnapshot`.
  - `macroCycle` is saved and restored, falling back to `createInitialMacroCycle()`.
  - The tile fields `builtYear`, `blightLevel` and `floodTimer` are saved as the packed extras `by`, `blt` and `flt`, restored, and registered in `tileShape`.
  - `sanctionActive` and `envoyCooldown` are cloned with validation.
  - Old saves: every new field defaults safely.
  - The one exception is the module-global sanction bookkeeping (finding 12), which isn't saved.
- **Gating:** every new hazard checks `isCrisisEnabled(ctx, 'disasters')`: floods, contagion, the fire → substation outage (which also requires `powerGrid` for the capacity penalty), blight and mobilization upkeep. Master-off covers all of them. Relaxed mode clears flood timers, blight and outage ticks on the next tick. Not gated: macro cycles, sanctions and charters (finding 15).

## Calendar-sensitive uses

The PR times one system by the visible calendar: building age and heritage use `ctx.year`, which today advances one year every 12 ticks (`engine.ts:2438-2441`). At 3,996 ticks per year, "10+ year" historic status would take about 40,000 ticks and would never happen in practice. All of these need converting to `paceYear`. Better still, store a calendar-independent build tick (`builtTick = totalTicks`) and derive the age from it:

| Location | Use |
|---|---|
| `src/sim/neighborhoods.ts:324` | `currentYear = ctx.year` drives the whole age model |
| `src/sim/neighborhoods.ts:367-368` | stamps `t.builtYear = currentYear` |
| `src/sim/neighborhoods.ts:371` | `age = currentYear - builtYear` (in years) |
| `src/sim/neighborhoods.ts:373` | Historic Preservation auto-marks at `age >= 10` years |
| `src/sim/neighborhoods.ts:140-142` | heritage points need age ≥ 10 (or historic); `ageBonus = (age - 10) × 0.85`, capped at 26, so it maxes at about 40 years |
| `src/sim/neighborhoods.ts:165-166` | copies `builtYear` across multi-tile footprints |
| `src/sim/neighborhoods.ts:213`, `:506` | `avgBuildingAgeYears` in the reports |
| `src/types.ts:473` | `Tile.builtYear` |
| `src/types.ts:720`, `:731` | `avgBuildingAgeYears` on the district and civ reports |
| `src/sim/engine.ts:6150`, `:6352` | `builtYear` saved and loaded as the tile extra `by`. Existing saves will hold visible-calendar years, so a migration or reinterpretation is needed |
| `src/sim/tileShape.ts:90` | canonical shape entry for `builtYear` |
| `src/sim/districts.ts:147` | UI text: "Auto-designates 10+ year buildings as Historic" |
| `src/__tests__/neighborhoodEvolution.test.ts:115-116`, `:227-257`, `:480-486` | fixtures with `year: 100` / `month: 1`, then `ctx.year = 118` and `115` to age buildings 18 and 15 years |
| `src/__tests__/wave3Polish.test.ts:189-221` | `capTile.builtYear = 2` round-trip in the save test |

No new code uses `month`, "per year" or "multi-year" wording. Everything else in the PR counts in ticks (macro cycles 12 to 14t, envoy cooldown 10t, charter buffs 10 to 14t, flood 3t, plague 4t, outage 3t, truce `totalTicks + 60`, reserve 2%/t), so the calendar change doesn't affect it. Today one tick reads as one month, so "2%/t" is effectively 27% a year, which is part of why finding 2 is so generous.

## Resolution

Fixed on branch `worktree-agent-ad70ffbca7d703e73` (fix agent, after #29 merged). The blocking finding and all nine should-fix findings are addressed. The nice-to-haves (#11-#18) were left alone.

- **#1 Blight runaway (fixed).** `neighborhoods.ts` now uses `computeBlightTickDelta`. Any real service wins over a threshold breach: sanitation, police, a park within 3 tiles, an Eco-Scrubber district or an active Renewal Grant. Such a building recovers (-4 per tick while breaching, -6 when clean, +4 extra under Eco-Scrubber). Only an unserviced breach adds blight, at +2 per breached threshold per tick (at most +6), so one breach takes about 18 ticks to reach the 35% line. The Renewal Grant now sets `district.renewalUntilTick` (calendar-independent) and shields the district for 40 ticks. Eco-Scrubber now counts as service and speeds recovery. Showcase, 60 ticks:
  - Before: districts at `b100 b98` by t30 and `b94 b77` at t60. Labor 0.86. Population 3943 → 3623.
  - After: districts at `g1 g3` at t60 (average 1-3% throughout). Labor 1.03-1.05.
  - Population still falls to 3665 by t60. This is plague, not blight: 27 of the last 28 chronicle entries are transit-contagion spreads, and `epidemicRiskPct` stays at 100. That plague balance was not in scope and is still open.
  - New tests: `blightBalance.showcase.test.ts` (added to HEAVY_TESTS, about 6 s) plus unit tests for coverage, unserviced pollution, the grant's duration and Eco-Scrubber.
- **#2 Sovereign Reserve (fixed).** The yield is 0.2% per tick on at most 1,000 gold (+2 per tick at most). Voluntary withdrawals pay a 10% fee, so parking gold breaks even only after about 50 ticks. The reserve covers a negative treasury automatically and fee-free. UI text updated.
- **#3 Split tax (fixed).** New `applyFlatTaxRate` moves R, C and I together when a policy exists. It is used by `setTaxRate` (the slider), both "cut taxes" dilemma choices and the AI tax competition.
- **#4 Sanctions (fixed).** `sanctionActive` is now one-sided (the imposer only), so the target gets no industry boost. Sanctions toward a dead civ lapse on the next diplomacy tick, and Lift still works on a dead target. No expiry was added.
- **#5 Emergency upkeep (fixed).** `standDownUnpaidEmergencyModes` runs before hazards roll. It drops to Standby, with a chronicle note, any mode the treasury can't pay together with peaking fuel. civAi now checks both bills together.
- **#6 Advertised effects (fixed).**
  - Quarantine's ridership claim was removed, along with the unused ridership and flood-output helpers.
  - The material-cost claims were removed and their multipliers set to 1.0.
  - `getTaxFactionDeltas` is now applied in factions when a split policy exists.
  - Charter deterrence now feeds World Tension.
  - Natural coastal storms now form: after a 36-tick grace period, about 1 per 60 ticks, near a town with a vulnerable shore. They are gated by `disasters`, expire by tick (`expiresAtTick`) and use a tick-hash roll rather than `ctx.rng`, so seeded streams are unchanged.
- **#7 Colony charters (fixed).** Unchartered colonies yield nothing, and that is the default for AI civs too. The UI shows "No charter". Garrison healing now applies only to units on the civ's own tiles.
- **#8 Rebuilt buildings (fixed).** `destroyStructureAt` clears `builtYear` and `blightLevel`. `evaluateNeighborhoods` also clears both on lots that are under construction, ruined or cleared, so the finished building is re-stamped. `builtYear` keeps its year semantics, as agreed with the calendar branch.
- **#9 Crisis label (fixed).** The label is now "☣️ Disasters, Plague & Blight", and the summary lists every hazard it covers. The key stays `disasters`. The relaxed-mode chronicle text was updated too.
- **#10 Withdraw (fixed).** The Withdraw button uses `getReserveWithdrawStepAmount`, which is min(100, balance).
- **Outside the #29 files:** small edits to `engine.ts` (setTaxRate, destroyStructureAt, chronicle text), `factions.ts` (dilemma tax cuts, tax faction deltas), `civAi.ts` (combined bill check), `worldTension.ts` (charter deterrence), `types.ts` (`CityDistrict.renewalUntilTick`, `WeatherCell.expiresAtTick`) and `vitest.config.ts` (HEAVY_TESTS entry).

## Resolution: transit-contagion runaway (follow-up)

Fixed on branch `fix-contagion`. It is based on `mergefix-wave3` (5629721 = origin/main with calendar pacing, plus the fix commit a7d74a4), because origin/main did not have that merge yet.

**Why it ran away.** These were measured on the showcase over 60 ticks:
- **Overcrowding threshold:** "overcrowded or peak ≥ 85%" matched 33-38 of the 43 lines.
- **Spread rate:** each matching line rolled 42% per tick at each endpoint, with up to one spread per line per tick, so a civ could take dozens of spreads in a tick.
- **Hospitals barely contained it:** the check covered only within 5 tiles of the destination, and the showcase has one hospital. None of the 40 victims were within 5 of it, and 25 were within 10.
- **Quarantine Protocol works:** it blocks contagion completely.
- **The same tiles were reinfected:** with nothing to end an outbreak, 35 of the 40 victims were reinfected, up to 7 times each, as the plague ping-ponged between line endpoints.
- **The population fall had a second cause.** `civAi` took 8 health per plagued tile no matter how big the city is. About 24 plagued lots in a city of roughly 600 buildings cost -192 health, health crashed below 25, and residents left.

**The fix.**
- **disasters.ts:**
  - Contagion is now an outbreak with a size limit: one spread per civ per tick and at most 2 per outbreak.
  - The outbreak burns out when the cap is hit or the civ's plague clears. No new one can start for 48 ticks (`contagionOutbreakSpreads` and `contagionCooldownTicks` on the civ, both saved and loaded).
  - The spread chance is 12% (5% with Free Clinics).
  - The crowded threshold is "overcrowded or ≥ 95%".
  - A hospital within 8 tiles of either station contains it.
  - Each outbreak gets one chronicle headline.
  - Epidemic risk counts at most 3 crowded lines.
  - Contagion stays gated by `disasters`, and relaxed mode clears the outbreak state.
- **civAi.ts:** a new `plagueHealthPenalty`. A town of up to 40 homes is unchanged at 8 health per tile. Beyond that, the penalty scales down by city size and is capped at 40.

**Showcase, 60 ticks**

| | Population at t60 | Contagion spreads | Spread chronicle lines | All chronicle lines |
|---|---|---|---|---|
| Before | 3720 (falling from 3984 after t40) | 126 | 126 | 156 |
| After | 3984 (flat from t10, health stays ≥ 25) | 2 (one outbreak) | 1 | 30 |

**Tests.**
- `wave3Balance.showcase.test.ts` (renamed from `blightBalance.showcase.test.ts`) now runs one 60-tick showcase run shared by two checks: the blight check, and a new contagion check asserting ≤ 4 spreads, one headline per outbreak, no population fall after t10 and health ≥ 25.
- `cascadingDisasters.test.ts` adds two tests:
  - An overcrowded line with no hospital still spreads, up to the cap. It posts one headline, burns out, cools down and can then start again. A hospital near the origin station contains it, and relaxed mode resets the state.
  - `plagueHealthPenalty` scaling.
