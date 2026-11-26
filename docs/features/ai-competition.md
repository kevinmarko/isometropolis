# AI competition: growth, rivalry and war, rival news

Before this round the computer civs were pleasant neighbours and nothing more:

- they built at most one thing every two ticks, and over half of those builds were apartments;
- they sat on 57–98k unused Gold;
- they never grew past two towns;
- they almost never went to war (only the conquest doctrine rolled for it, and even then no units moved);
- the game never told you how you were doing against them.

This round fixes all of that in three parts, built in parallel and merged on this branch.

| Part | Module | Tuning table | Tests |
|---|---|---|---|
| Growth | `src/sim/civAi.ts` (planning and recruitment) | `AI_GROWTH_CFG` | `aiGrowth.test.ts` (12) |
| Rivalry and war | `src/sim/aiRivalry.ts` (new) | `AI_RIVALRY_CFG` | `aiRivalry.test.ts` (15) |
| Rival news | `src/sim/rivalNews.ts` (new) | constants at the top | `rivalNews.test.ts` (8) |

None of it acts for the player's civ, apart from news written *to* the player.

## 1. Growth (computer civs only)

- **Cadence:**
  - Computer civs plan every tick instead of every second tick.
  - Their blueprint cap is 2 + 1 per 350 pop, up to 5.
  - With 1500+ Gold a civ may start a second build in the same tick, and a third at 6000.
- **A wishlist that scales.**
  - `chooseAiBuild()` replaced the old "one of each" chain.
  - Service and economy targets are `1 + floor(pop / N)` with a cap. For example: a school per 250 pop (max 8), a market per 200 (max 10), a hospital per 400 (max 6), barracks per 500 (max 6).
  - Housing is skipped on 1 plan in 3, so it can't crowd out services.
- **Imports.** A civ short only of wood or stone pays the gap in Gold (5 per unit, keeping 200 in reserve). This uses the same `payWithImports` as the highway bypasses. When the first wish can't be paid for or sited, the next one is tried in the same tick.
- **More towns.** Town-hall cap is `2 + floor(pop / 900)`, up to 5. A site is tried every 6th tick, and at once when the town is full (below).
- **Full towns found new ones.** When an ordinary building finds no site, the build loop marks the plan `crowded` and the next wish is a new town hall, on any tick.
  - Before this, a full town kept wishing for houses, markets and schools it had no room for. Those five failures used up the loop's tries (`maxBuilds + 2`) before it reached the town hall, about 30 places down the list, so the civ never grew again.
  - Seen on seed 2026 after `main` was merged in: Azurea froze at pop 2,009 and 1 town from tick ~85, with 14k Gold and a free town-hall site. With the fix it has 5 towns and ~13k pop by tick 300.
- **Farms follow hunger.** Farms are capped at 10 while food is plentiful. Once the reserve covers fewer than 80 ticks of eating (`foodRunwayTicks`), the cap becomes `10 + pop / 250`, up to 70.
  - People eat 0.045 food per tick each, so a 14k city eats ~630 per tick, far more than 10 farms grow. Big civs used to run dry around tick 320.
  - Now Sylvan's reserve falls ~90 per tick at 15k pop instead of ~340, and Azurea's holds steady.
- **Bigger armies, and a fixed unit cap.**
  - Per-civ army cap is `34 + 8×era + pop/80 (≤ 40) + 2 per barracks`, hard-capped at 80.
  - The world cap of 240 now counts only civ-owned, non-vehicle units. The old check counted ~80 wildlife and traffic vehicles, so it was full by tick ~30 and no civ could ever replace a loss. That is also why wars never had consequences.
- **The player's auto-build is unchanged.** It still plans every second tick, wants one of each, and never imports.

Result over 300 ticks, per computer civ:

| | Pop | Structures | Towns | Units |
|---|---|---|---|---|
| Before | 2.2k–3.1k | ~175 | 1–2 | 56–60 |
| After | ~10k–12k | ~560–600 | 5 | 81 |

The player's auto-built control city stays at ~3k.

## 2. Rivalry and war (`aiRivalry.ts`)

Each computer civ keeps a **tension** score (0–100) toward every other civ and re-scores it every 5 ticks. The hook is one call, `stepAiRivalryForCiv`, at the top of the diplomacy loop in `civAi.ts`.

- **What raises tension:**
  - being its main rival (the top-scoring civ it isn't allied with);
  - shared borders;
  - nearby cities;
  - the other civ leading in score;
  - the other civ's army being weak.
- **What scales it:** doctrine (conquest ×1.5, balanced ×1, peaceful ×0.3) and relation (trade and alliance damp it and decay it faster).
- **Declaring war:**
  - Tension must reach 60 (80 for a trade partner). Allies are never attacked; peaceful civs never declare.
  - Not before tick 40 or Age II, not during a truce, one war at a time.
  - It needs 4+ land units, 0.9× the target's strength (0.75× for conquest) and a real land route.
  - Then there is a 50% roll per evaluation.
  - The chronicle names the reason, e.g. "Sylvan declared war on Solaris, citing an old rivalry!".
- **Campaigns:**
  - 70% of the land army (80% for conquest) marches; at least 2 units stay home.
  - The march follows waypoints along a route field to the enemy's nearest town hall. Stragglers regroup, units engage enemies within 8 tiles, and within 10 tiles they assault the hall, or a wall if one blocks them.
  - You get one urgent warning when an army is 25 tiles out.
- **Ending wars:**
  - Exhaustion builds each evaluation and with losses. At 100 both sides sign a treaty.
  - An AI below 35% of its enemy's strength sues for peace.
  - Between two AIs, a decisive win makes the loser a vassal (existing `subjugateVassal`).
  - Every treaty starts a 60-tick truce.
  - The AI never ends a war the player started.
- **Cost:** about 0.85 ms per tick while a war is on, including the route search.
- **Removed:** the old "conquest civs randomly declare" roll. It also fired for the player's own civ when you picked the conquest doctrine, which was a bug.

In 400-tick runs on `living_pantheon`, Sylvan declared war on the player around ticks 145–265. Its army reached within 3–6 tiles of the player's town hall and was beaten back, and the war ended in a treaty ~9 years later. On `archipelago_realms` and `twin_continents` there is usually no war: there's no land route, or the land army is too small. Naval invasions are a follow-up.

## 3. Rival news (`rivalNews.ts`)

`stepRivalNews(world)` runs once per world tick, after scenario progress. It writes to the chronicle, which the Gazette ticker already shows.

- **Races:** "Azurea reached Age IV before you." and "Azurea completed its Pantheon Wonder first…". Each fires once per era or wonder, only when the rival is ahead.
- **Overtakes:** fires in population or territory, either direction, once one side leads by more than 5% (and at least 25 people or 1 town). An 8-tick cooldown per rival and metric stops two close civs swapping headlines every tick.
- **New towns:** "Azurea founded a new town (4 in all)."
- **Standings** every 40 ticks (~54 s at normal speed), e.g. "Standings: 1. Azurea 46,877 · 2. Sylvan 43,364 · 3. You 16,868". It was 12 ticks at first, but then it was a third of all chronicle lines and buried the war news.
- **Score:** `rivalScore` = pop + 400×(era−1) + 0.25×knowledge + 120×towns + 500 for a wonder.
- At most 2 items per tick.
- The first run after loading only records a baseline, so old milestones are not replayed.
- The announced state is saved as the optional `WorldState.rivalNews`, so old saves still load.

## Performance

With ~600 structures per AI civ, a late-game world tick went from ~174 ms to ~250–265 ms (Node, busy container). Most of that was not the work itself but slow property access on tiles.

**The fix: one shape for every tile.** The sim adds optional tile fields (`wasteLoad`, `roadStyle`, `districtId`, ...) lazily and in different orders. By the late game the map had ~24 V8 hidden classes, so every property read in the whole-map loops was megamorphic. `withCanonicalTileShape()` (`src/sim/tileShape.ts`) now declares all `Tile` fields up front. It is used for new maps (`createWorldMap`) and for tiles loaded from a save (`restoreFromSnapshot`), so every tile shares one shape. The fields the whole-map passes read come first, which keeps a pass on a few cache lines per tile.

This does not change behaviour. A field that has not been set is `undefined`, exactly as when it was missing. Seed 2026 gives bit-identical worlds at ticks 300 and 340 (same tiles, civ resources, units and RNG state).

Late tick, `living_pantheon` seed 2026, ticks 300–340:

| Run | Median | Max |
|---|---|---|
| Before (vite-node) | 234 ms | 331 ms |
| After (vite-node) | 171 ms | 260 ms |
| After (bundled, plain Node, closer to the browser build) | 135 ms | 232 ms |

On a heavily loaded machine, with both versions run back to back, the median dropped from 199–206 ms to 151–157 ms.

Where a late tick goes now (vite-node):

| Part | Before | After |
|---|---|---|
| `evaluateCitySystems`, before civ growth | ~77 ms | ~64 ms |
| `evaluateCitySystems`, after civ growth | ~75 ms | ~65 ms |
| AI site planning | ~30 ms | ~17 ms |
| Territory and population | ~10 ms | ~8 ms |

The war code adds under 1 ms.

The game runs one world tick every 1.35 s at 1×, 0.68 s at 2× and 0.34 s at 3×, so a ~135–170 ms tick fits inside the 3× interval. The slowest ticks can still be noticed now and then.

## Knobs

- **AI food:** `foodRunwayTicks`, `popPerHungryFarm` and `maxHungryFarms` in `AI_GROWTH_CFG`.
- **AI too strong or too weak:** the `scale` table and `popPer*` values in `AI_GROWTH_CFG` (bigger numbers mean fewer services per person, so less growth), and `doubleBuildGold` / `tripleBuildGold`.
- **More or fewer wars:** `declareThreshold`, `declareChance`, `rivalFocusGain`, and `doctrineGainMult` in `AI_RIVALRY_CFG`.
- **Shorter or longer wars:** `exhaustionBase` and `exhaustionCasualtyMult`, `sueForPeaceStrengthRatio`, and `truceTicks`.
- **News volume:** `STANDINGS_INTERVAL`, the overtake margin and cooldown, and the per-tick cap in `rivalNews.ts`.

## Follow-ups

- Tick cost: `evaluateCitySystems` still runs twice per tick, once before and once after civ growth (~2×60 ms), and its first full-map pass is the largest part. Next options, in order: skip or narrow the second run when growth changed no tiles, make the pass incremental, or move the macro tick to a worker if 3× speed needs more headroom.
- Naval invasions, so island maps get wars too.
- Population levels off at ~13–15k once a civ has 5 full towns. Raising `maxTownHalls`, or letting towns build taller, would lift that ceiling.
- Gold still piles up (130–150k by tick 300). Add a sink: AI wonders, mercenaries, or bribes for peace.
- Rival news could report wars and armies on the march using `getAiCampaignInfo()`.
- When an AI that started a war sues for peace or reaches exhaustion, the player's relation also returns to neutral. The player can re-declare. Consider a "refuse peace" choice.
