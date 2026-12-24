> Area spec for the plan in `../2026-12-23-sim-depth-and-player-tools.md`. It was written from a read-only check of
> `main` at 684caa3 on 2026-12-23. Line numbers move; search for the named function if one looks wrong.
> The throwaway probe scripts it mentions were not kept.

# Audit and plan: Mayor politics, and Pantheon miracles and spectacles

Checked against `origin/main` at 684caa3, 2026-12-23. All line numbers are from that commit.

## Bottom line

**Every item in both requests is already built.** It landed in "Wave 3" (commit 82a1804, 2026-12-22) and was polished the same week. Nothing here needs building from scratch.

The work left is making it matter:

- Two of the four election pledges are already won before you pick them.
- Hosting spectacles makes money and lifts approval for free, although the code comment says it is "not a gold loop".
- One mandate perk does almost nothing.
- The hover price of a miracle can be wrong, and one Patron's rain turns painted beaches into grass.
- Election pledges are easy to never see.

The four existing test files for these areas pass (13 of 13): `mayorElections`, `mayorCoalitionPolitics`, `factionsCouncil`, `pantheonMiraclesSpectacles`.

Probe scripts are saved in a throwaway probe folder. To rerun one, copy it into a folder inside the repo and use `npx vite-node`.

---

# Area 1: Mayor elections and coalition politics

## 1. What exists

**Verdict: Built.**

| Request item | Verdict | Evidence |
|---|---|---|
| Campaign planks that reuse `CivicDilemma` | Built | 4 planks, `sim/mayor.ts:55-90`; offered at `:376`, applied at `:425`; engine `engine.ts:5824-5842` |
| Tracked term promises | Built | progress tracked in `evaluateMayorApproval` (`mayor.ts:493`); "kept" or "broken" settled at `mayor.ts:693` |
| Named opposition challengers | Built | 12 names, `mayor.ts:219`; spawned on a broken promise, an off-track promise or an unhappy faction (`:558`) |
| Selectable Mandate Perks | Built | 4 perks, `mayor.ts:109`; picked in a dialog (`:456`) and in City Hall |
| Faction-concession confidence vote | Built | `mayor.ts:164`, `:847` |
| "instead of a flat 50 gold reroll" | **Out of date** | No such reroll exists any more. |
| "Turn the 4-year pass/fail check into..." | **Out of date** | Already done. |

**What the player can see and click**

- City Hall, Civic & Social tab, "Mayor's Office" card (`ui/modals.ts:3379`): approval, promise and whether it is on track, challenger, perk buttons, confidence vote buttons.
- The planks and the perk choice use the dilemma dialog. It **never opens by itself** (`maybeOpenPendingDilemma` at `main.ts:1969` does nothing, on purpose). The player reaches it from the Oracles dialog (`modals.ts:4964`) or the City Hall council banner (`modals.ts:3703`).
- Approval also shows on the HUD appeal line and the citizen feed.

## 2. Problems

Ordered by how much the player would feel them.

**P1. Two pledges are free wins.** *Reproduced, sure.*
"Keep tax at or below 10%" is already true at the default 9% (`mapGen.ts:936`). "Keep smog at or below 28" was already true in a passive city from year 2 (27, falling to 1) and in the showcase city (5). A kept pledge gives +7% of the vote and +8 faction approval. So the right pick is obvious and costs nothing.
Probe: a passive auto-building city over 8 pace years. It lost the year-4 ballot at 49%, then won year 8 at 62% after "keeping" the smog pledge it never worked on.
The other two planks are real targets: transit 55% (passive city 0 to 7%, showcase 92%) and happiness 74% (passive 41 to 59%, showcase 69%).

**P2. Civic Efficiency (-14% upkeep) barely does anything.** *Sure, by reading the code; showcase confirms the base is 0.*
`upkeepMult` is applied only to ordinance upkeep (`citySystems.ts:7439`). It never touches the city running costs (commit c6965c9). With no ordinances on, the perk saves 0 gold and is just +2% tax. The showcase city has ordinance upkeep 0.

**P3. Pledges are easy to never get.** *Sure, by reading the code.*
A pledge is only offered when no other dilemma is waiting (`engine.ts:5824`), and dialogs never open by themselves. A player who ignores one older question gets no pledge at all. A lost ballot is only a chronicle line. A win queues the perk dialog quietly.

**P4. A challenger never stands down.** *Sure, by reading the code.*
It is cleared only by keeping a pledge for the same faction, winning a ballot, or winning a confidence vote. If the angry faction recovers, or the pledge gets back on track, the challenger stays (-2 approval, -5 to -10 votes). The card does not say how to get rid of them.

**P5. Smaller items.** *Sure, by reading the code.*

- A won confidence vote adds to "Elections Won" (`mayor.ts:927`).
- Choosing a perk in the dialog does not set the mid-term lock, so City Hall allows one more free change. The lock is only set by the City Hall button (`engine.ts:2598`).
- Rival cities also raise challengers, although they never hold elections (`mayor.ts:558` does not check for the player's city).
- `'confidence_vote'` in the dilemma type (`types.ts:1255`) is never used.
- Scenarios use 12-tick years (`calendar.ts:40`), so a ballot comes about every 65 seconds at 1x. Not played; worth a look.

**Performance:** no problem found. Approval is worked out from the city's own tiles. The full-map fallbacks run only when no city report exists.

`factions.ts` itself showed no bug in the parts this request touches. Its crisis and lobbying code already has tests.

---

# Area 2: Patron miracles and spectacles

## 1. What exists

**Verdict: Built.**

| Request item | Verdict | Evidence |
|---|---|---|
| Patron changes miracles | Built | `getAspectMiracleBonus`, `sim/pantheon.ts:218`, used by `castDivinePower`, `sim/elements.ts:365`. Each of the 4 Patrons changes 4 miracles. Dragon and Behemoth have none. |
| Real Tier III feats instead of population 65 | Built | `evaluateDeityPerkTier`, `pantheon.ts:94`. A favored wonder also unlocks it. |
| Spectacles give tourism, happiness and approval | Built | `SPECTACLE_PAYOFFS`, `sim/spectacles.ts:79`; read by `tourism.ts:2239`, `happiness.ts:690`, `mayor.ts` |
| "before an election" | Built | approval x1.5 in the last two years of a cycle |
| Files "elements.ts, engine.ts, spectacles.ts" | Incomplete | The logic also lives in `pantheon.ts` and `events.ts`. |

**What the player can see and click:** the HUD Patron chip opens the Pantheon dialog (Patron cards, perks, feat progress, festival button, `modals.ts:4258`). The miracles dialog and toolbar show discounted prices. City Hall, Civic & Social, has "Host a spectacle" with a reason when a button is off (`ui/eventsView.ts:102`).

## 2. Problems

**S1. Hosting spectacles is a money and approval machine.** *Reproduced, sure for a large city.*
Probe: showcase city (pop 3,792), 96 ticks (one pace year), two identical runs. One hosts every spectacle whenever it is ready (21 shows).

| | No hosting | Hosting |
|---|---|---|
| Gold gained | 105,804 | 111,673 (+5,869 after fees) |
| Mayor approval | 65 | 89 |
| Visitors | 1,182 | 1,642 |

Why: the fee is flat (150 to 400), but the tourism boost is a percentage that grows with the city and stacks to +50%. Afterglows (12 to 16 ticks) outlast the 12-tick cooldown, so they never lapse. `events.ts:1087-1090` caps the direct payout below the fee but not the tourism gold. In a small city the fee should still be more than the takings (not measured).

**G1. The hover price is wrong for discounted miracles.** *Reproduced.*
A Sun Architect sees 22 faith on hover for Solar Inspiration and is charged 18. With 19 faith it says 22 and the cast still works. Cause: `previewToolDetails` (`engine.ts:6685`) ignores the discount that `engine.ts:11026` applies.

**G2. Verdant Shepherd's rain removes beaches.** *Reproduced: 5 of 5 sand tiles turned to grass.*
At Tier II and up, Rain Cloud turns every sand tile it covers into grass (`elements.ts:418-419`), including beaches the player paid to paint.

**G3. Miracles have no cooldown, and Solar Inspiration pays gold and lore.** *Reproduced.*
One full faith bar at the start of a game is 27 casts: +1,890 lore and +405 gold (starting gold is 40; Age III needs 400 lore). The starting 320 faith allows 17. Later it stops mattering: the same probe earned 6,300 lore passively in 100 ticks and faith sat at its 500 cap. So it is an early-game shortcut, and late-game faith has little to do. The miracle discounts hardly matter once faith is capped.

**G4. Some Patron text does not match the code.** *Sure.*

- "+25% / +45% Smog Scrub" removes no smog. It only softens smog's harm to health (`civAi.ts:8490`).
- Verdant population growth is listed at Tier II, but +14% applies from Tier I and Tier II gives +20% (`pantheon.ts:459`).
- The -20% wonder discount is listed at Tier II but applies from Tier I.
- "Radiant Festival surges" (Sun, Tier III) has no matching rule.

**G5. Reaching Tier II or III is silent.** *Sure.* No chronicle line or banner; it only shows in the chip and dialog.

**G6. The Tier III check scans the whole map twice a tick.** *Measured: 0.8 ms a call, so about 1.6 ms a tick.*
It runs at `engine.ts:5706` and again at `civAi.ts:8475`, even after Tier III is reached. Small next to a whole tick, but against the project's "never all 65k tiles each tick" rule, and easy to fix.

**Smaller:** the spectacle cooldown is not saved, so reloading clears it (`spectacles.ts:477`, `:545`). `getActiveSpectacleEffects().happinessBonus` is read only by tests.

---

# Improvements, ranked

| Rank | Task | Player value | Effort | Risk |
|---|---|---|---|---|
| 1 | M1 Honest miracle price and safe rain | Fixes two visible bugs | S | Low |
| 2 | M2 Pledges that must be earned | Elections become a real choice | M | Low |
| 3 | M3 Elections you notice and can answer | The feature gets seen | M | Medium (save, dilemma queue) |
| 4 | M4 Spectacles stop printing money | Fixes the biggest balance hole | M | Medium (save, after #212) |
| 5 | M5 Mandate perks do what they say | Fixes a dead choice | S | Low |
| 6 | M6 Challengers you can see off | More agency | S | Low |
| 7 | M7 Patron text, tier-up moment, cheaper check | Clarity | S | Low |
| 8 | M8 Miracle cooldowns (needs owner's yes) | Closes the early shortcut | S | Changes feel |

# Plan tasks

**All tasks are Sonnet.** None needs Opus: each is a bounded rule change with a clear test.

**Order:** merge #212 first. It edits `engine.ts`, `civAi.ts`, `citySystems.ts`, `types.ts`, `main.ts`, `hud.ts`, `constants.ts`, `spectacles.ts`, `events.ts`, `eventsView.ts`, `tourism.ts` and `happiness.ts`. #213 is render-only and does not overlap. Tasks that share `mayor.ts` should run one after another: M2, then M3, then M5 and M6.

## M1. Honest miracle price and safe rain (S, Sonnet)

**Files**
- Modify: `src/sim/pantheon.ts`, `src/sim/engine.ts`, `src/sim/elements.ts`, `src/sim/waterfront.ts`, `src/ui/hud.ts`, `src/ui/modals.ts`
- Test: `src/__tests__/pantheonMiraclesSpectacles.test.ts`

**Interfaces**
- New in `pantheon.ts`: `export function miracleFaithCost(civ: Pick<Civilization, 'deityAspect' | 'deityPerkTier'>, tool: ToolId): number`. Used by the cast, the hover preview, the toolbar and the miracles dialog.
- New in `waterfront.ts`: `export function isShoreSand(tiles: Tile[][], x: number, y: number): boolean` (sand within Paint Beach's reach of water). Verdant rain skips those tiles.
- No save fields.

**Tests**
- `the hover price is the price charged`: for each discounted miracle, `previewToolDetails(...).totalFaith` equals the `faithSpent` of the cast.
- `Verdant rain leaves a painted beach as sand`: shore sand stays sand; scorched ground and inland sand still turn to grass.

**Risk:** no save or tick cost. `engine.ts` overlaps #212.

## M2. Pledges that must be earned (M, Sonnet)

**Files**
- Modify: `src/sim/mayor.ts`, `src/sim/engine.ts` (pass the target through `resolveCivicDilemma`), `src/types.ts`
- Test: `src/__tests__/mayorCoalitionPolitics.test.ts`

**Interfaces**
- New: `export function campaignPlankTarget(plankId: CampaignPlankId, currentValue: number): number | null`. `null` means the capped target is already met, and the plank is not offered. If nothing is left, there is no pledge that term. Suggested rules: tax = current minus 2, within 5 to 10 (none at 5 or below); smog = 20% below now (at least 2 lower), within 3 to 28 (none at 3 or below); transit = now plus 12, within 35 to 95 (none at 95 or above); happiness = now plus 6, within 65 to 90 (none at 90 or above).
- `CivicDilemmaChoice.pledgeTarget?: number`. The target shown is the one you are held to, even if tax changes before you answer.
- `applyCampaignPlankChoice(ctx, civ, choiceId, pledgeTarget?: number): boolean`
- `evaluateElectionCampaignDilemma` needs the extra context that `evaluatePromiseProgress` reads (`tiles`, `civs`, `districts`, `transitLines`, `events`, `totalTicks`).
- The choice text shows "now X, pledge Y".

**Tests**
- `no offered pledge is already met`
- `a 9% tax city is asked to reach 7%`
- `smog pledge is not offered when the city has almost none`
- `the target shown is the target kept after tax changes and a save round-trip`
- Update the existing assertion that the target equals the fixed definition.

**Risk:** old saves with a waiting plank fall back to the fixed target. No tick cost: it runs only when the offer is built.

## M3. Elections you notice and can answer (M, Sonnet)

**Files**
- Modify: `src/sim/mayor.ts`, `src/sim/engine.ts` (near `:5824` and save clean-up), `src/types.ts`, `src/ui/modals.ts`, `src/main.ts`
- Test: `src/__tests__/mayorElections.test.ts`

**Interfaces**
- New saved field: `Civilization.lastElectionBreakdown?: { paceYear: number; approval: number; incumbent: number; promise: number; spectacle: number; challenger: number; total: number }` (follow the `add-save-field` skill).
- A pledge is queued even when another dilemma is waiting (only one pledge at a time). Check for a waiting pledge before working out targets, so nothing is recomputed each tick. An unanswered pledge is withdrawn at the ballot.
- Mayor card: a button `data-mayor-action="open-dilemma"` when a pledge or perk choice is waiting, and a line "Last ballot: 49% = approval 55, challenger -5".
- `main.ts`: `hud.showToast` once when a pledge is queued and once with the result. No dialog opens by itself.

**Tests**
- `a pledge is offered while another question is still waiting`
- `an unanswered pledge is withdrawn at the ballot`
- `the breakdown parts add up to the vote before clamping`
- `the breakdown survives both save formats and loads as absent from old saves`

**Risk:** save format (new optional field); dilemma queue order. No tick cost.

## M4. Spectacles stop printing money (M, Sonnet, after #212)

Design assumes the owner accepts recommendation 1 below.

**Files**
- Modify: `src/sim/spectacles.ts`, `src/sim/events.ts`, `src/types.ts`, `src/sim/engine.ts` (load), `src/ui/eventsView.ts`
- Test: `src/__tests__/spectacles.test.ts` (already heavy)

**Interfaces**
- New: `export function spectacleCost(civ: Pick<Civilization, 'tourism'>, kind: SpectacleKind): number`. The larger of today's fee and about 110% of the extra tourism gold the afterglow will bring.
- `CityEvent.paidGold?: number`, used by the refund and the payout cap.
- New saved field: `Civilization.spectacleHostedTick?: Partial<Record<SpectacleKindId, number>>`, replacing the unsaved runtime cooldown.
- Approval from afterglows takes the strongest one, not the sum. Election-year x1.5 stays.

**Tests**
- `hosting everything for a pace year never earns more than it costs` (same world run with and without, on a city already at its population cap so growth does not blur the result)
- `a small town still pays the base fee`
- `four afterglows give no more approval than the best one`
- `the cooldown survives save and load`
- `a refund returns what was actually paid`

**Risk:** save format. #212 adds a Pride parade to the same tables and changes these functions to use a spectacle id, so build on its version. Deterministic (no random numbers). No tick cost.

## M5. Mandate perks do what they say (S, Sonnet)

**Files**
- Modify: `src/sim/runningCosts.ts`, `src/sim/civAi.ts` (`:4791`), `src/sim/mayor.ts`, `src/sim/engine.ts` (`:1722`)
- Test: `src/__tests__/mayorCoalitionPolitics.test.ts`

**Interfaces**
- `runningCostsNow(tally, ramp, upkeepMult = 1)`
- `applyMandatePerkChoice(civ, perkId, paceYear?: number): boolean` sets the mid-term lock.

**Tests**
- `Civic Efficiency lowers the city's running bill by 14%`
- `changing a perk picked in the dialog costs 60 gold mid-term`

**Risk:** balance (the perk gets much stronger; if too strong, lower it to -8%). `civAi.ts` overlaps #212.

## M6. Challengers you can see off (S, Sonnet)

**Files**
- Modify: `src/sim/mayor.ts`, `src/types.ts`, `src/sim/engine.ts` (load), `src/ui/modals.ts`
- Test: `src/__tests__/mayorCoalitionPolitics.test.ts`

**Interfaces**
- `MayorChallenger.cause?: 'promise' | 'faction'` (saved; missing means `'faction'`).
- A challenger stands down, with a chronicle line, when the faction is back to 55 or the pledge is back on track. Only the player's city raises one.
- The card says what would send them home.

**Tests**
- `a challenger stands down when the angry faction recovers`
- `rival cities never raise challengers`
- `the cause survives a save round-trip`

**Risk:** small save addition. Elections get slightly easier to win.

## M7. Patron text, a tier-up moment, a cheaper check (S, Sonnet)

**Files**
- Modify: `src/sim/constants.ts` (perk text), `src/sim/pantheon.ts`, `src/sim/engine.ts`, `src/sim/civAi.ts`
- Test: `src/__tests__/pantheonMiraclesSpectacles.test.ts`

**Interfaces**
- `evaluateDeityPerkTier(ctx, civ, opts?: { skipScanIfUnlocked?: boolean })`; only one of the two per-tick callers remains.
- One chronicle line and banner pulse when the tier rises.
- Perk text corrected (G4). Do not make the Patron remove smog; say "smog harms health less".

**Tests**
- `reaching Tier III announces it once`
- `perk percentages match getDeityModifiers` (table test)
- `a Tier III city is not rescanned each tick`

**Risk:** none for saves. `engine.ts`, `civAi.ts`, `constants.ts` overlap #212.

## M8. Miracle cooldowns (S, Sonnet, only if the owner says yes)

**Files**
- Modify: `src/sim/pantheon.ts`, `src/sim/engine.ts`, `src/types.ts`, `src/ui/hud.ts`, `src/ui/modals.ts`
- Test: new `src/__tests__/miracleCooldown.test.ts`

**Interfaces**
- `miracleCooldownTicks(tool: ToolId): number`
- Saved `Civilization.miracleReadyTick?: Partial<Record<ToolId, number>>`
- Refusal in plain words. Infinite Mana ignores cooldowns. Uses `ctx.totalTicks`.

**Tests**
- `a second Solar Inspiration waits`
- `Infinite Mana has no wait`
- `the wait survives save and load`

**Risk:** changes game feel; save format.

---

# Decisions for the owner

1. **Should hosting a spectacle ever make money?** Recommend **no**. The fee grows with the city, so you host for mood, visitors and approval. (M4)
2. **Should blessings have a cooldown?** Recommend **a short one on Solar Inspiration only** (about 8 ticks, 11 seconds), the one that pays gold and lore. Leave the chaos miracles free to play with. (M8)
3. **Should pledges demand real improvement?** It makes elections harder to win. Recommend **yes**; a lost ballot is only -5% tax and can be undone by a confidence vote. (M2)
4. **How loudly should elections speak?** Recommend **a toast and a button, never a dialog that opens by itself**, keeping the current rule. (M3)
