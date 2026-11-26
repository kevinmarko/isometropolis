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
| Growth | `src/sim/civAi.ts` (planning and recruitment) | `AI_GROWTH_CFG` | `aiGrowth.test.ts` (19) |
| Rivalry and war | `src/sim/aiRivalry.ts` (new) | `AI_RIVALRY_CFG` | `aiRivalry.test.ts` (15) |
| Naval invasions | `src/sim/aiNaval.ts` (new) | `AI_NAVAL_CFG` | `aiNaval.test.ts` (24) |
| Rival news | `src/sim/rivalNews.ts` (new) | constants at the top | `rivalNews.test.ts` (8), `warNews.test.ts` (12, with peace offers) |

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
- **Town charters (a Gold sink).** Once a civ has its 5 free towns, it can buy up to 2 more with a royal charter: 25,000 Gold for the 6th and 50,000 for the 7th, on top of the town hall's own cost (`aiTownCharterFee`).
  - The town must still be justified by population (`2 + pop / 900` must exceed the towns it has), and the civ keeps 5,000 Gold in reserve after paying.
  - A chronicle line reports it: "Azurea bought a royal charter for a new town (25,000 Gold)."
  - Effect on seed 2026: big civs reach ~17–18k pop by tick 400 instead of levelling off at ~13–15k.
  - **Grand charters.** Past those 7, a very rich civ can buy up to 3 more towns (8th to 10th) for 100,000, 200,000 and 300,000 Gold. Population must still justify each one (a 10th town needs ~7,200 pop).
    - The reserve is bigger too: after paying, the civ must still hold its whole comfortable treasury (`aiCharterReserve`, below), not just 5,000. So a grand charter only ever spends surplus Gold that the budget governor and festivals were not using anyway.
    - Effect with grain imports, at tick 650: Sylvan buys an 8th town on seeds 7 and 99 and grows to 19.8k and 20.5k (from 17.6k and 18.3k), with its Gold down from 216k to 122k and from 186k to 91k. By tick 400 the new town is too new to show in population.
  - **Saving for a town (`aiTownSavingGoal`).** A full civ whose next town needs a charter holds the fee back from the budget governor and grand festivals, which then only count `gold − fee`. "Full" means an ordinary building found no lot in the last 30 ticks (`markAiTownsCrowded`, set by the build loop). It saves only while a town-hall site exists (checked every 20 ticks), or the Gold would just sit there.
    - The bug it fixes: seed 99 Azurea stopped at exactly 14,103 pop from tick ~360, with 7 full towns and 90–140k Gold. A grand charter needed 100k + its 48k treasury = 148k. But a grand festival fires at 2.5× the treasury (~120k) and costs ~64k, and its 60-tick cooldown ended just as the pile climbed back. So the festival always spent the money first, and the civ never grew again. Seed 2026 Azurea had the same stall at 20,771 from tick ~500.
    - The pattern: a small, frequent spender with a lower trigger always beats a big, rare purchase that needs the money to pile up. The cure is to earmark the big purchase's money while it is wanted.
    - Effect at tick 650: every computer civ on seeds 2026, 7 and 99 reaches 9 towns. Seed 99 Azurea 14.1k → 20.2k, Sylvan 20.5k → 24.6k; seed 7 Azurea 17.8k → 21.5k, Sylvan 19.8k → 22.0k; seed 2026 Azurea 20.8k → 23.1k. Tick cost unchanged.
    - The trade: a civ saving for its 9th or 10th town (200k or 300k plus the treasury) holds a bigger pile meanwhile: up to ~260k, or ~300k after the Wave 3 finance changes (seed 99 at tick 650). Once it has all 10 towns, it has nothing to save for and the sinks take the surplus again.
- **Mercenaries (a Gold sink).** A computer civ at war, with more than 8,000 Gold, hires up to 2 soldiers, archers or cavalry per tick at its capital (`hireAiMercenaries`). Each costs 350 × era Gold.
  - They count against the same army cap and world unit cap as recruits, so they replace losses rather than growing armies without limit.
  - At most one "Azurea is hiring mercenaries for its war with Sylvan." line every 40 ticks.
  - Never for the player's civ, never at peace.
- **Peacetime spending (two Gold sinks, `stepAiPeacetimeSpending`).** Both measure against a "comfortable treasury" of `20,000 + 2 × pop` Gold (`aiComfortableTreasury`), about 54k for a 17k city. Never for the player's civ.
  - **Budget governor.** Every 10 ticks, a civ at peace holding more than twice that treasury raises all four department budgets by 10, up to 150%. At war, or below the treasury, it lowers them by 10 back to 100% (never lower), so wartime Gold goes to mercenaries.
    - What the money buys: the same as the player's budget sliders. Hospital, fire, police and school radii grow up to 1.5×, along with education lore, road capacity and power.
    - What it costs: citySystems already bills budgets above 100% as upkeep, `(sum of % over 100) / 100 × (1.4 + pop / 40)` Gold a tick. At 150% everywhere that is about 860 Gold a tick for a 17k city, roughly half its peacetime income.
  - **Grand festivals.** A civ at peace, holding more than 2.5× the treasury, with no festival running or cooling down, pays `8,000 + 4 × pop` Gold (`aiFestivalGold`, ~76k at 17k) for an 18-tick street festival: faster growth and building, and fireworks over its capital. The cooldown is 60 ticks after the festival ends. The player's festival costs Faith instead.
    - Still a net sink: the festival's own Gold bonus pays back about 920 × 18 ≈ 17k of the 76k.
    - Chronicle: "Azurea threw a grand festival in its streets (76,000 Gold)."
  - Effect on seed 2026, tick 400 (no wars late in the run): Azurea 263k → 157k Gold, Sylvan 220k → 133k.
  - Population: unchanged or a little higher across 3 seeds (computer civs' total at tick 350: seed 7 29.6k → 29.6k, seed 99 29.5k → 30.5k).
    - One run stalled: seed 2026 Azurea at 13.6k instead of 16.7k. It wasn't the budget itself (site finding never reads it). Different Gold timing made Azurea buy both charter towns before tick 300, on cramped sites, and it ran out of building land. The 7-town limit (see Follow-ups) is the real ceiling.
- **Grain imports (`buyAiGrain`).** When a computer civ's food covers fewer than 60 ticks of eating, it buys food for 3 Gold each, at most one tick's eating per tick, keeping 10,000 Gold in reserve. This runs in peace and war.
  - Why: a 17k city eats ~770 food a tick. Farms follow hunger (above), but they take time to build. Grain imports cover that gap, and they are a sink for a full civ's banked Gold: topping up a 17k city's whole deficit costs up to ~2,300 Gold a tick.
  - At most one "Azurea is importing grain to feed its cities." chronicle line every 60 ticks. Never for the player's civ.
  - Effect: on seed 7 without it, Sylvan's food fell to 3k by tick 650 (one bad harvest from starving); with it, 54k. Seed 99 Azurea: 13k → 38k. Tick cost unchanged (median 405–435 ms at tick 600–650 in both).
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
  - It needs 4+ land units, 0.9× the target's strength (0.75× for conquest) and a real land route, or a sea route (see *Naval invasions* below).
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
  - When the AI that started a war with the **player** sues for peace or hits exhaustion, the player gets a peace offer instead of an automatic treaty (section 2b).
- **Cost:** about 0.85 ms per tick while a war is on, including the route search.
- **Removed:** the old "conquest civs randomly declare" roll. It also fired for the player's own civ when you picked the conquest doctrine, which was a bug.

In 400-tick runs on `living_pantheon`, Sylvan declared war on the player around ticks 145–265. Its army reached within 3–6 tiles of the player's town hall and was beaten back, and the war ended in a treaty ~9 years later. Before naval invasions, `archipelago_realms` and `twin_continents` usually had no war, because there was no land route or the land army was too small.

### Naval invasions (`aiNaval.ts`)

When no land route links a computer civ to its target, `considerDeclaration` asks `planSeaInvasion` for a sea route.

- **What a sea war needs** (on top of the land rules above):
  - at least one port (dock, cargo seaport or sea fort);
  - `minWarshipsToDeclare` warships (0 by default, since transports can be bought);
  - `minGoldToDeclare` Gold (600);
  - 1.15× the usual strength ratio.
- **The route.**
  - The fleet launches from one of the civ's ports. AI civs often have a single dock on a lake, so it can also launch from a stretch of the civ's own coast that faces other water, or from unowned coast within 24 tiles of its towns (`coastLaunchRadius`). A port is still required.
    - Without the unowned coast, Sylvan's only dock on `twin_continents` seed 2026 sits on a 322-tile lake and no sea war was possible at all.
  - It sails along a water route of at most 340 tiles.
  - It lands on a free land tile within 44 tiles of the enemy's nearest town hall, and at most 48 land-route tiles from it.
  - The chronicle names the crossing: "Sylvan declared war on Solaris, citing an old rivalry, and is launching a fleet across the sea!" (or "across the strait" for routes up to 45 tiles).
- **The four phases**, saved as the optional `AiRivalryState.naval`:
  1. **Muster.** The field army marches to the launch site (`musterShare`: 90% of it for a conquest doctrine, 85% balanced, 70% peaceful) and the civ's warships gather on the water beside it.
     - **Marines.** AI rosters are mostly villagers, so field armies are small (Sylvan at tick 250: 5 combat units in 80 slots). While mustering, the civ hires marines at the port: 100 Gold per era each, 2,000 kept in reserve, up to 3 a tick and 18 a voyage, until it has 20 field troops. The world unit cap gets 18 units of slack for them.
     - The fleet needs `minLandingForce` (8) troops to sail. Troops board once 90% of the army is there, or after 30 ticks with the minimum. A muster that never reaches the minimum is cancelled after `musterMaxTicks` (90).
  2. **Sailing.**
     - Each ship carries 5 troops. If the navy is too small, the civ buys up to 8 transports at 250 Gold each. If its seats plus the transports it can afford would fall short of the minimum force, it does not sail, and spends nothing.
     - Transports bought for a voyage (`boughtShipIds`) are scrapped once they carry nobody: when they get home, when the voyage ends, or at once if they were not needed at boarding. The civ's own ships stay. Riders are always put ashore first.
     - Carriers that reach the landing wait offshore and land together, waiting at most `assembleTicks` (12) for stragglers, so the force does not arrive one ship at a time.
     - A boarded unit rides its ship (`UnitAgent.embarkedOn`) and drowns if the ship sinks.
     - Escorts break off to fight enemy units within 8 tiles.
     - You get one urgent warning when an enemy fleet is 25 water tiles from your coast: "Sylvan's invasion fleet is nearing your coast at (x, y)!".
  3. **Ashore.** The landed troops become an ordinary field army. The same land-campaign code (`driveFieldArmy`) marches them on the nearest town hall, and the ships sail home.
  4. **Returning.** Ships sail home and put anyone still aboard ashore at the port.
- **Failure modes.** None of these leaves a unit on the water:
  - **Fleet sunk:** its troops drown with it, and the chronicle reports the loss.
  - **No landing site before the war:** no war is declared. The civ tries that target again after `unreachableRetryTicks` (50).
  - **No landing site during a war:** the army waits at home, and the civ searches again every `replanCooldownTicks` (20).
  - **Port lost during the muster:** the muster is cancelled.
  - **Voyage too long** (`max(120, 0.6 × route tiles)` ticks): the fleet turns back.
  - **Stuck fleet:** after 18 ticks it lands its troops on the nearest shore that leads to the target.
  - **Peace mid-voyage:** the fleet turns back. Troops already ashore are shipped home at once.
  - **The civ falls, or the player takes it over:** everyone aboard is put ashore.
- **Results over 400 ticks:**
  - `twin_continents`, seed 2026: Sylvan declares war on Solaris by sea at tick 229, hires 15 marines and sails at 238 with 4 ships and 16 troops. The coast warning comes at 322 and the whole force lands together at 330. It is wiped out at 347: all 16 took the same damage at once from tick 341, so probably the player's defences.
    - Before these changes, on the same base, no sea war happened: the route searches at ticks 219, 299 and 349 all failed. The earlier "1 ship, 3 troops" run no longer reproduces after the main merges.
  - `twin_continents`, seeds 7 and 42: no war. `findSeaRoute` finds no route from Sylvan to Solaris.
  - `archipelago_realms`, seed 2026: a land war (declared 194, peace 354), no sea war. Sylvan reaches Solaris over bridges.
  - `living_pantheon`, seeds 2026 and 7: land wars as before (declared at ticks 144 and 149).
- **Cost:**
  - On average 0.3–0.5 ms per tick on the island maps, against a 190–230 ms world tick.
  - The route search is a resumable job (`seaRouteJob`): 2 distance fields per call (`fieldsPerSlice`), so a search takes a few ticks, at ~9 ms for the first call and ~4.5 ms for later ones. A one-shot search cost ~20 ms median and 31–40 ms worst (`twin_continents` 2026, tick 222, Sylvan to Solaris). One field is ~3.8 ms.
  - Answers, including "no route", are cached per civ, target and launch site for `routeCacheTicks` (40). The cache is dropped early when the civ's ports or the target's towns change, or the cached route no longer holds (town hall gone, landing built over, launch site lost). The muster keeps the route warm, so boarding normally finds it ready.
  - A civ searches for at most one sea route per evaluation, and `considerDeclaration` waits for a pending search instead of marking the target unreachable.

### 2b. Peace offers: accept or refuse (`peaceOffers.ts`)

Only for wars an AI started against the player. AI-vs-AI peace and vassalage are unchanged.

- **Offer:** `aiRivalry.ts` calls `proposePeaceToPlayer` instead of `makeAiPeace`. It leaves a `PeaceOffer` on `WorldState.pendingPeaceOffer` (saved as an optional field) and writes an urgent chronicle line ("Sylvan begs for peace, offering 630 Gold. Accept or refuse?"). One offer at a time.
  - `sues` (AI below 35% of your strength): the AI pays an indemnity of `indemnityBase + indemnityPerYear × years of war` (150 + 60/yr), at most half its Gold.
  - `exhausted` (exhaustion 100): white peace, no payment.
- **Accept** (`WorldState.acceptPeaceOffer()`): indemnity moves to you, treaty signed, 60-tick truce, chronicle lines for the treaty and the payment.
- **Refuse** (`refusePeaceOffer()`): the war goes on and the chronicle says so. On the war record the AI stores `peaceRefusals` and `peaceRefusedUntil`, so it will not offer again for `peaceRefuseCooldown` (25 ticks). Its exhaustion drops to `peaceRefusedExhaustion` (60). Each refusal adds 50% to the next indemnity.
- **Refusal outcome, bounded:** after `maxPeaceRefusals` (3) refusals a still-losing AI submits as your vassal instead of asking again. An exhausted-only AI keeps offering a white peace every cooldown, so you can always end the war.
- **Expiry:** an unanswered offer is accepted automatically after `peaceOfferExpiryTicks` (40 ticks, ~55 s at normal speed). That is the old automatic behaviour, so ignoring the prompt costs nothing. An offer is dropped if the war ended some other way.
- **UI:** a ticker headline ("Sylvan asks for peace, click to accept or refuse") opens a modal with **Accept peace** and **Refuse, fight on**. It never opens by itself.
- Wars the player started never produce offers.

## 3. Rival news (`rivalNews.ts`)

`stepRivalNews(world)` runs once per world tick, after scenario progress. It writes to the chronicle, which the Gazette ticker already shows.

- **Races:** "Azurea reached Age IV before you." and "Azurea completed its Pantheon Wonder first…". Each fires once per era or wonder, only when the rival is ahead.
- **Overtakes:** fires in population or territory, either direction, once one side leads by more than 5% (and at least 25 people or 1 town). An 8-tick cooldown per rival and metric stops two close civs swapping headlines every tick.
- **New towns:** "Azurea founded a new town (4 in all)."
- **War headlines** (needs `getAiCampaignInfo`, via `WorldState.campaignInfo`). Declarations, treaties, vassalage and the 25-tile alert are already written by the rivalry module and are not repeated.
  - "Sylvan's army (14 units) is marching on Solaris." Needs 3+ units on a found land route. Warn for you, info for AI-vs-AI. Cooldown `ARMY_NEWS_COOLDOWN` (40 ticks) per army.
  - "Sylvan's army was driven back from Azurea." When a march that lasted `ARMY_MIN_MARCH_TICKS` (6) ends while the war goes on. Not said when peace ended it. Same cooldown.
  - "Your war with Sylvan has dragged on for 6 years." One line per war every `WAR_DRAG_INTERVAL` (72 ticks).
  - State is the optional `armies` and `warMark` in `RivalNewsState`. The first run only records a baseline.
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
| After pass split (vite-node) | 100–116 ms | 172–281 ms |
| After pass split (bundled) | 63–73 ms | 114–117 ms |

On a heavily loaded machine, with both versions run back to back, the median dropped from 199–206 ms to 151–157 ms.

The pass-split rows were measured again on the later code (after the Wave 3 merge), before and after the split, run alternately: vite-node 197–199 → 100–116 ms median, bundled 167–168 → 63–73 ms. That later "before" is higher than the 171 / 135 ms above because Wave 3 added work.

Where a late tick goes now (vite-node):

| Part | Before | After tile shape | After pass split |
|---|---|---|---|
| `evaluateCitySystems`, before civ growth | ~77 ms | ~64 ms | ~30 ms |
| `evaluateCitySystems`, after civ growth | ~75 ms | ~65 ms | ~29 ms |
| AI site planning | ~30 ms | ~17 ms | unchanged |
| Territory and population | ~10 ms | ~8 ms | unchanged |

**Second fix: stay under V8's size limit.** V8 never optimizes a function whose bytecode is over 60 KiB (`--max-optimized-bytecode-size`, 61,440 bytes). `evaluateCitySystems` had grown to ~70 KB, so both runs per tick stayed in the slow tiers. Its three largest passes (emitters, transit lines, traffic and fields) are now closures, defined and called in place, each optimized on its own. They share the same variables and run in the same order, so seed 2026 at tick 340 and `archipelago_realms` seed 7 at tick 220 are bit-identical (sha256 over every tile, civ, unit, the chronicle and the RNG tail). `jitBytecodeBudget.test.ts` bundles the sim, reads the bytecode sizes from `node --print-bytecode`, and fails if any of the four goes over the limit again.

**Third fix: the per-unit step.** `stepUnitsRealtime` (`units.ts`) runs every realtime step and was ~73 KB of bytecode: one `for (const u of ctx.units)` loop body held every unit role. That body is now four closures: `stepUnit` (supply, hazards, healing, wildlife, bosses, raiders), `stepCitizenRoles` (avatar, builder, villager, priest, scholar), `stepServiceVehicles` (bus to boat) and `stepMilitaryUnit`. The loop's 65 `continue`s became `return` (prelude, military) or `return true` (the role groups, so the caller stops). The loop had no `break` or `return`, so the move is exact. The largest closure is ~15 KB and the outer function ~4 KB. One function this big also needs wide register operands everywhere, so the parts add up to ~43 KB, much less than the 73 KB they came from. Seed 2026 at tick 340, `archipelago_realms` seed 7 at tick 220 and `twin_continents` seed 2026 at tick 340 (naval landings, embarked troops) are bit-identical. The realtime step (4× 0.25 s per tick, second half of each run) went from a median of 36.8 to 31.0 ms, 28.5 to 22.8 ms and 36.5 to 31.3 ms (single runs, so about 15–25%). The rest of the realtime step (traffic, effects, other systems) did not change. The budget test now steps the world, because V8 compiles a function only when it is first called, and it guards all five functions.

**Fourth fix: fewer whole-map passes.** With every hot function optimizable, the next costs were algorithmic. All three changes are bit-identical on the same three scenes (sha256 of every tile, civ, unit, the chronicle, the world and the RNG tail).
- **Realtime structure scans (`structureScan.ts`).** `stepUnitsRealtime` used to scan all 65k tiles three times per step: naval blockades, supply hubs and aura buildings. It now reads one cached list of tiles whose structure is in `SCAN_STRUCTURES`. The list is kept per `tiles` array and rebuilt when a revision counter moves. Only `structure` decides who is in the list. Owner, build progress, `blockaded` and `structure` itself are re-read live, so only code that *adds* a scanned structure outside `stepWorldTick` must call `bumpStructureRevision()` (`stepWorldTick` bumps at its start and end). A test that writes such a structure directly between realtime steps must call it too. `structureScanCache.test.ts` checks the cache against a copy of the old full scans.
- **`evaluateCitySystems`.** This function is memory-bound: each whole-map pass reads ~25 MB of Tile objects, and every field read is a megamorphic lookup. It now reads each tile field once per pass. Owner and elevation/lava bits live in typed arrays (`ownerGrid`, `terrFlags`) for neighbour tests, filled a few rows ahead of `seedEmittersPass`. (Render-dirty marking uses main's inline compare in `trafficAndFieldsPass`; B's separate render-code buffer was dropped when main landed that.) About 10% faster per call (same-process A/B, range 2–14%).
- **Smaller hot spots.**
  - `findNearestTile` searches outward from the origin. It stops once a row or column alone is farther than the best hit, because `Math.hypot` is never below either leg. It calls its pure predicate only on tiles that could still win, and returns the same tile as the old row-major scan, ties included (300k-case fuzz against the old scan).
  - `recalculatePopAndCap` skips empty and unowned tiles early. Its agents-and-residents half is now `recalculatePopulation()`, which `stepCivilizationsTick` uses after zone move-ins, since only `civ.residents` changes there (~2.4× faster per call).
  - The AI build-site search answers its "within 3 tiles of a street" test from a per-call memo (`findBuildSiteForCiv` ~2× faster).

Result on seed 2026 at 340 ticks, three interleaved runs against main: the realtime step (4× 0.25 s, median of the second half) went from 39.4 / 33.1 / 31.9 ms to 18.4 / 17.0 / 18.7 ms, and its total from 10.3–12.1 s to 4.9–5.1 s, about 2.2× faster. The game runs ~80 realtime steps per tick, against the harness's 4, so the in-game saving is larger. World-tick total went from 24.1–26.2 s to 21.4–24.1 s (noisy). Tick 309 is the slowest tick in every build, and it swings ±100 ms between identical runs (main 212 and 295 ms), so its max is not a usable comparison.

The war code adds under 1 ms.

The game runs one world tick every 1.35 s at 1×, 0.68 s at 2× and 0.34 s at 3×, so a ~135–170 ms tick fits inside the 3× interval. The slowest ticks can still be noticed now and then.

## Knobs

- **AI food:** `foodRunwayTicks`, `popPerHungryFarm` and `maxHungryFarms` in `AI_GROWTH_CFG`.
- **Gold sinks:** `charterTowns`, `charterGold` and `charterReserveGold` (town charters); `grandCharterTowns` and `grandCharterGold` (grand charters); `grainRunwayTicks`, `grainGoldPerFood`, `grainReserveGold` and `grainNewsEvery` (grain imports); `savingCrowdedTicks` and `savingSiteCheckTicks` (saving for a town); `mercPerTick`, `mercGoldPerEra`, `mercReserveGold` and `mercNewsEvery` (mercenaries), all in `AI_GROWTH_CFG`.
- **Peacetime spending:** `treasuryBaseGold` and `treasuryGoldPerPop` (the comfortable treasury); `budgetEvery`, `budgetStep`, `budgetMax` and `budgetRaiseMult` (the governor); `festivalTriggerMult`, `festivalGoldBase`, `festivalGoldPerPop` and `festivalCooldownTicks` (grand festivals), all in `AI_GROWTH_CFG`.
- **AI too strong or too weak:** the `scale` table and `popPer*` values in `AI_GROWTH_CFG` (bigger numbers mean fewer services per person, so less growth), and `doubleBuildGold` / `tripleBuildGold`.
- **More or fewer wars:** `declareThreshold`, `declareChance`, `rivalFocusGain`, and `doctrineGainMult` in `AI_RIVALRY_CFG`.
- **Naval invasions:** `enabled` switches them off. `minWarshipsToDeclare`, `minGoldToDeclare` and `strengthRatioMult` set how hard a sea war is to start. `maxSeaRouteTiles`, `landingSearchRadius` and `maxLandingRouteDist` set how far a fleet reaches. `troopsPerShip`, `maxTransports` and `transportGoldCost` set fleet size. `musterShare`, `minLandingForce`, `musterMaxTicks`, `marineTarget`, `maxMarines`, `marineGoldPerEra`, `marineReserveGold` and `assembleTicks` set the landing force. `fieldsPerSlice`, `routeCacheTicks` and `coastLaunchRadius` set the route search. All are in `AI_NAVAL_CFG`.
- **Shorter or longer wars:** `exhaustionBase` and `exhaustionCasualtyMult`, `sueForPeaceStrengthRatio`, and `truceTicks`.
- **News volume:** `STANDINGS_INTERVAL`, the overtake margin and cooldown, the per-tick cap, `ARMY_NEWS_COOLDOWN`, `ARMY_MIN_UNITS` and `WAR_DRAG_INTERVAL` in `rivalNews.ts`.
- **Peace offers:** `peaceOfferExpiryTicks`, `peaceRefuseCooldown`, `peaceRefusedExhaustion`, `indemnityBase`, `indemnityPerYear`, `indemnityMaxPurseShare` and `maxPeaceRefusals` in `AI_RIVALRY_CFG`.

## Follow-ups

- Naval: `twin_continents` seeds 7 and 42 still find no sea route from Sylvan to Solaris. Check `landingSearchRadius` and `maxLandingRouteDist`, and whether inland targets need a longer land leg.
- Naval: the 16-troop landing on `twin_continents` 2026 still dies within ~17 ticks of landing, to something that hurts all of them at once. Look at the landing spot, and at siege or support units.
- Naval: buy extra escort warships for a voyage, if enemy fleets ever matter.
- Tick cost: `evaluateCitySystems` still runs twice per tick (~2×30 ms now). Skipping the second run never fires (growth changes 26–86 tiles and every civ's stocks each late tick), and narrowing it changes the final, hashed state. Next options: an incremental pass (hard to keep bit-identical, since the Float32 grid sums depend on order) or moving the macro tick to a worker. `stepUnitsRealtime` is now under the V8 limit too (see Performance). The remaining larger functions (`stepCivilizationsTick` ~29 KB, `evaluateCitySystems` ~35 KB) are optimizable, so the next wins are algorithmic, not size. The first algorithmic round is done (see Performance, fourth fix). What is left is mostly memory traffic: a struct-of-arrays layout for the hot tile fields, or the macro tick in a Web Worker (which wants that layout anyway, for `SharedArrayBuffer`). Both are architectural changes. `findNearestTile` still spends most of its time on searches that find nothing and must check the whole square (heavy-fort and defender searches).
- Population now reaches ~20–25k with 9 towns by tick 650 (it was ~17–18k with 7). Letting towns build taller would lift the ceiling further; tried "redevelop small homes into apartments" and "modernise old buildings", but neither changed anything (few small homes are left, and modernisation already happens for free).
- A hungry civ's farm cap still jumps from 10 to `10 + pop / 250` at once, but the burst it caused (seed 99 Azurea: 58 farms in 20 ticks) is gone on current main: on seeds 2026, 7 and 99 to tick 650 the most farms any computer civ builds in 20 ticks is 9 to 18, and food never runs low (lowest reserve 5.8k to 6.9k). A gentler ramp (one more farm per 3 hungry ticks) was tried on 2026-11-26: it halved those bursts to 8 or 9, but total computer population at tick 650 fell from 125.2k to 115.1k (single runs; per-civ swings of +3k to -8k), so it was reverted. Farms preferring the edge of town is still untried.
- Gold: between town purchases, a civ saving for its next grand-charter town holds up to ~360k (300k fee plus its comfortable treasury). Towns 11 and 12 were added on 2026-11-26 (`grandCharterTowns` 3 -> 5) with the price capped at 300k (`maxGrandCharterSteps`): at 400k/500k no civ afforded town 11 by tick 900 and saving for it only grew the piles. With the cap, on seeds 2026/7/99 at tick 900, 2 of 6 computer civs have 11 towns (their Gold falls to 86-96k), the others are saving (191-334k), and total computer population is +3% (139.7k -> 144.2k). An overseas colony was considered instead and dropped: on living_pantheon there is no other island worth settling (one shared continent, ~32k unclaimed tiles at tick 450), and on twin_continents it would mean AI towns on the player's home continent.
