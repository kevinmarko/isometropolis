# Post-merge review: PR #13 "AI highways and landmarks, lighthouse beam, and competitive AI (growth, wars, rival news)"

Merge commit cd177e4 (diff `cd177e4^1..cd177e4`: +4415/-141, 17 files), plus the follow-up commit 02ba6e2 "AI growth: full towns found new ones at once; farms follow hunger" (+83/-3). Line numbers are at 02ba6e2. I measured in my own detached worktrees at 02ba6e2 (PR) and 9b78340 (= `cd177e4^1`, base) with headless node scripts (vite-node), one process at a time. Tests: `aiRivalry` (15), `aiHighwaysLandmarks` (14) and `rivalNews` (8) pass in 3.7 s; `aiGrowth` (12) passes in 14.4 s; `tsc --noEmit` is clean.

## Verdict

The sim side is deterministic: the same seed gives a byte-identical saved world across separate processes, and every new random choice goes through `ctx.rng`. The new modules are well bounded, with no unbounded flood fills, no growing news arrays, and the rivalry code costs about 0.3 ms per tick. The lighthouse beam is cheap (1 draw call, at most 768 triangles) and is disposed correctly. AI growth, wars and bypasses all happen in a 300-tick run. Nothing is blocking, but five problems should be fixed:

1. The landmark picks went into the wishlist that the player's own auto-build shares, and auto-build is on by default. In an A/B run from the same seed, the player's auto-built city stalls: 1 town instead of 2, no wonder, no barracks, and 2,350 people instead of 3,385. The showcase shows the same stall.
2. The "one of each" landmark guards ignore buildings still under construction. AI civs end up with 2-3 Sky Needles, cathedrals, museums, lighthouses and service plazas.
3. A 30-Gold diplomatic gift ends any AI-declared war at once and starts a 60-tick truce, so the headline war feature costs the player nothing to switch off.
4. The world tick is 60-70% slower. Most of the increase is the AI site search, which is 8x more expensive (2.2 to 17.4 ms per tick).
5. On the default first-run showcase, Sylvan declares war at tick 45 (about 60 s of play) and marches 9 units to the downtown town hall.

There are also several smaller gaps (nice-to-have):
- The AI plaza site check ignores who owns the highway and the 3-tile spacing rule.
- The bypass planner retries every 12 ticks with no back-off, at 40-50 ms per try.
- `rivalNews` is not written to save files.
- A few untested paths.

Counts: 0 blocking, 5 should-fix, 7 nice-to-have.

## Findings (most severe first)

### F1. The player's auto-build now chases the new landmarks and stalls before barracks, a second town and the wonder (should-fix, bug, confirmed by A/B run and site probe)
`src/sim/civAi.ts:3148` (lighthouse), `:3197-3200` (cathedral, museum, service plaza, Sky Needle) sit in the wishlist that the player also uses, with no `cpu` gate and no resource gate. `:4066` (the player gets `maxBuilds` 1, so 3 attempts per plan). `:3216-3217` (the player's second town hall and wonder are at the end of the list).
- `chooseAiBuild` is shared with the player's auto-build, and `mapGen.ts:374` turns auto-build on by default. Round 2 (b6a04f5) inserted the five landmarks ahead of forge, barracks, town hall and wonder for everyone. The AI-competition doc says "The player's auto-build is unchanged", and the HANDOFF line says "AI now also builds…".
- The player cannot import, and the 2x2 cathedral and museum often have no footprint in a built-up player town. Each failed pick is skipped but uses up one of the player's 3 attempts per plan. With 2-3 failing landmarks (plus a site-less metro station) ahead of them, the later wishes are never reached. The 02ba6e2 "crowded, so found a town first" rescue is computer-only (`tallTowns` needs `cpu`).
- A/B on `living_pantheon`, seed 2026, 300 ticks, auto-build on (the default):
  - Base: the player has 2 town halls, 1 wonder, 1 barracks and 3,385 people.
  - PR: 1 town hall, no wonder, no barracks and 2,350 people.
  - Showcase, 150 ticks: base has 2 town halls and a wonder; PR has 1 town hall and no wonder, but a cathedral, a Sky Needle and 2 lighthouses.
- Probe on the PR world at tick 300: `findBuildSiteForCiv` finds no site for the player's cathedral, museum or Sky Needle. It does find a site for barracks, town hall and wonder, and all three are affordable, yet none was ever built.
- Fix: gate the five landmark picks on `cpu`, as the doc intends. If the player should get them, add resource gates like the old factory/emporium/town-hall rules and put them after the player's town hall and wonder. Add a test that the player's wishlist never offers them, or offers them only after the town hall.

### F2. "One of each" landmarks are built 2-3 times (should-fix, bug, confirmed in the 300- and 150-tick runs)
`src/sim/civAi.ts:3148-3150, 3197-3200` (`stat.lighthouses < 1`, `stat.cathedrals < 1`, `stat.museums < 1`, `stat.servicePlazas < 1`, `stat.skyNeedles < 1`). `:3305-3308` (an unfinished building only counts as a blueprint, never toward `stat.<kind>`).
- These guards use neither `have()` (this tick's pending builds) nor any count of buildings under construction. A landmark stays wished for every tick from placement (`buildProgress` 15) until it finishes. A rich AI also places up to 3 builds a tick (`siteCache.clear()` after each placement makes the next pick find a fresh site).
- Observed:
  - Organic run, tick 300: Sylvan has 2 Sky Needles, 2 museums and 2 cathedrals.
  - Showcase, tick 150: Sylvan has 3 Sky Needles, 3 service plazas and 2 lighthouses; Azurea has 2 lighthouses; the player's own auto-build built 2 lighthouses (base: none).
- The scaled services (`have(k, stat.x) < tgt(k)`) overshoot the same way, but only temporarily (by up to the blueprint cap). The landmark copies are permanent.
- Fix: count unfinished tiles per kind in `CivStructureCounts` (for example `stat.pendingByKind`) and use `have(kind, stat.x + stat.pending[kind])` in every guard, landmarks included. Add a regression test: step a rich Age IV AI for 20 ticks and assert at most one of each landmark.

### F3. A 30-Gold gift ends any AI-declared war on the spot, with a truce (should-fix, balance/exploit, confirmed with a script)
`src/sim/engine.ts:1354-1369` (gift: `cur === 'war'` gives `'neutral'`, with no consent check). `src/sim/aiRivalry.ts:736-746` (`syncWarRecords` drops the war and sets `truceUntil = tick + 60`).
- Script: Sylvan declares war on the player at tick 45 (field campaign set up). At tick 46 the player sends a gift for 30 Gold. After one tick, the relation is neutral, the war record is gone, the campaign is disbanded and the truce runs to tick 107.
- The Cultural Envoy (faith) does the same. So the war system the PR adds, with tension, gates, a march and exhaustion, can be cancelled at will for 30 Gold per declaration. The doc's rule "the AI never ends a war the player started" is asymmetric with this: the player can always end the AI's war.
- The reverse also happens, as the doc notes: when an aggressor AI sues for peace (`aiRivalry.ts:803-805`), the player's war is ended without the player agreeing. That happened at tick 265 in the organic run.
- Fix: while `civ.aiRivalry.wars[player]` is active, an AI should refuse gift or envoy peace unless it is losing (for example `exhaustion >= 60`, or `myStr < enStr * 0.8`, or `age >= minWarTicks`). Gifts should still raise trust. Consider letting the player refuse an AI's peace offer.

### F4. World tick +60-70%: the AI site search is 8x more expensive, and failing searches repeat every tick (should-fix, efficiency, confirmed by profile)
`src/sim/civAi.ts:4059-4100` (plan every tick, up to `maxBuilds + 2` = 5 attempts, a `findBuildSiteForCiv` per distinct kind with the cache cleared after each placement). `:3145, 3148, 3199` (dock, lighthouse and plaza probes run again every tick when there is no site). `:3130` and `:4088` (02ba6e2: any failed site sets `crowded`, which tries a radius-22 town-hall scan every tick, bypassing `townHallTryEvery`).
- Clean timings (no profiler, back to back), `living_pantheon` seed 2026, ms per `stepWorldTick` averaged over 50-tick windows:
  - Base: 69 / 58 / 55 / 49 / 58 / 49.
  - PR: 78 / 95 / 95 / 96 / 102 / 79.
  - The worst tick went from 144 ms to 234 ms.
- Showcase, 150 ticks: base 102 / 94 / 77, PR 110 / 128 / 130; max 201 ms to 268 ms.
- Profile, 300 ticks: `stepWorldTick` 55.6 to 98.9 ms per tick, `findBuildSiteForCiv` 2.2 to 17.4 ms per tick, `evaluateCitySystems` 24.4 to 36.2 ms per tick (the larger AI cities). The new rivalry and news code is about 0.3 ms per tick.
- The macro tick runs on the main thread every 1.35 s, so this shows as a 5-15 frame hitch at 1x and is worse at 3x.
- The `crowded` flag is also set when only a 2x2 museum or cathedral footprint is missing. A town that still has 1x1 lots then runs the town-hall scan every tick, and may found towns earlier than intended.
- Fix:
  - Memoise "no site for kind K" per civ until its territory or tile version changes, or for N ticks.
  - Set `crowded` only for 1x1 kinds.
  - Better still, scan the territory once per plan and score every wished kind against that one candidate list.

### F5. The default first-run showcase is attacked about 60 s in (should-fix, gameplay/UX, confirmed with a script)
`src/main.ts:286` (the showcase is the world a fresh install starts in). `src/sim/aiRivalry.ts:42` (`minWarTick: 40`).
- Showcase script, 150 ticks:
  - PR: Sylvan declares war on Simtropolis at tick 45. Up to 9 enemy units come within 12 tiles of the capital (116,126), the downtown hero area. The town hall drops to 66% HP, and the war ends by treaty at tick 135.
  - Base: no war.
- The showcase player has 26 combat units against the AI's 81, so the strength gate passes at once.
- Fix: this is a product decision. If the showcase is meant to be a calm sandbox, give it a starting truce (`truceUntil[chosen] = 300` for each AI in `createShowcaseMetropolis`) or start its AIs on the peaceful doctrine. Otherwise make `minWarTick` scale with the player's era or army.

### F6. The AI places its service plaza beside any civ's highway and ignores the 3-tile spacing (nice-to-have, bug, site pick confirmed in an arena; effect traced)
`src/sim/civAi.ts:1304-1311` (`touchesHighway`: any owner), `:1409`. Compare `engine.ts` `canPlaceDecreeAt` for `service_plaza` (spacing) and `citySystems.ts` (the road link needs a highway tile with the same owner).
- AI highway building does not create plazas; only the wishlist does.
- Arena: an AI civ beside a player-owned El-Hwy. `findBuildSiteForCiv(ai, 'service_plaza')` picks (55,50), which touches 3 foreign deck tiles and 0 of its own. The 46d4bfa road-connection rule then never connects it (owner mismatch), so it is closed and earns nothing forever.
- The site check also skips the player's no-plaza-within-2-tiles rule. Within one civ, F2's duplicates are the bigger risk. The 46d4bfa income sharing keeps that from paying, but the builds are wasted.
- Fix: in `touchesHighway`, require `n.ownerCivId === civ.id` (or null), and apply the same 5x5 spacing test as `canPlaceDecreeAt`.

### F7. The bypass planner has no failure back-off, and a lost ramp makes the AI build a whole new bypass (nice-to-have, efficiency/exploit, measured / confirmed by code trace)
`src/sim/highwayBuild.ts:546-564` (runs every 12 ticks while `ramps < maxBypasses*4`), `:550` (`countCivRamps`), `:245-252` (candidate list sorted every 300 pushes, with each candidate allocating its section arrays).
- `planElevatedBypass` took 50 and 40 ms on the two tick-300 AI cities when it found no plan. A civ that can never site one (crowded, island, every strip touching an existing deck) pays that every 12 ticks forever. In my runs both AIs reached the 2-bypass cap by tick 137, so it stopped.
- Bypasses are counted as ramps / 4. If one ramp is destroyed (by war, a god power, or a territory flip), 7 < 8, so the AI lays another full 6-14-span bypass and keeps the damaged one. Each lost ramp costs it a new bypass, which is a cheap way to make it waste Gold and map space.
- Fix:
  - After a null plan, wait (for example 60 ticks, or until the civ's territory changes).
  - Count bypasses by connected deck groups, or repair a missing ramp in place.
  - Pre-filter cheaply before allocating `sections` (keep only the score and the shape parameters, and build the arrays for the top 40).

### F8. `rivalNews` is not written to save files; only undo snapshots carry it (nice-to-have, bug/docs, confirmed)
`src/sim/engine.ts:5642-5866` (`serialize()` lists the world fields by hand, and `rivalNews` is missing; `toSnapshot` has it at `:5304`).
- Saving the tick-300 world: the JSON has no `rivalNews` key. After `WorldState.deserialize` it is `undefined`, and the next tick runs a silent re-seed.
- No stale news is replayed, so the effect is small. The overtake cooldowns and the standings clock reset on load. The doc ("saved as the optional `WorldState.rivalNews`") and the test (which round-trips `toSnapshot`, not `serialize`) overstate it.
- Fix: add `rivalNews: this.rivalNews` to the `serialize()` payload, and test through `serialize()` / `deserialize()`.

### F9. War-ending edge cases (nice-to-have, gameplay, confirmed by code trace; frequency plausible)
`src/sim/aiRivalry.ts:781` (`civ.vassalOf != null` skips all negotiation). `src/sim/warfare.ts:401-408` (`subjugateVassal` pulls a vassal into all of its suzerain's wars).
- A vassal dragged into its suzerain's war with the player never sues for peace and never reaches an exhaustion treaty. The war lasts until the player acts.
- Separately, `taken`/`lost` compare city counts with the count at war start. A city lost to a third party or a disaster during an AI-AI war counts as a decisive defeat and makes the civ a vassal.
- Fix: let vassals follow their suzerain's peace (end the vassal's war when the suzerain's ends), and count only cities captured by the enemy.

### F10. Faster AI building makes stream re-traces more frequent (nice-to-have, loading/efficiency, plausible)
`src/render3d/terrain3d.ts:401-406` (`streamable` rejects any structure, zone or `elevatedDeck`). `src/sim/highwayBuild.ts:164-170` (`canCarryDeck` allows open land).
- Every AI tile write calls `markDirty`: decks, ramps, link roads, interchanges, and all four cells of a 2x2 landmark (`placeAiStructure`). So AI edits take the same 07328c0 invalidation path as the player's, and I found no way around it.
- The AI now builds 3-4x as often, on elevations 1-2, so an AI town growing across a hill stream triggers a whole-map re-trace (~0.1 s, per the terrain3d comment) inside a chunk build more often. I did not measure this in the renderer.
- Fix (if it shows up in a frame trace): rate-limit re-traces, for example keep the old streams until the edit settles, or re-trace at most once every few seconds.

### F11. Lighthouse beam: small per-frame allocation and a duplicated lit rule (nice-to-have, efficiency/improvement, confirmed)
`src/render3d/dynamic/lighthouseBeams.ts:159` (`for (const half of [0, Math.PI])` allocates an array per lighthouse per frame). `src/render3d/buildings/civicExpansion.ts:361-364` copies `buildings3d.ts:209-211`.
- The rest is fine:
  - 1 draw call, at most 64 instances x 12 triangles.
  - It marches at most ~40 terrain samples per lighthouse per frame, only at night and in range.
  - The instance upload is 4 KB and happens only while visible.
  - The whole-map rescan runs at most once a second, and only after tile edits.
  - `dispose()` releases the mesh, geometry and material.
- Fix: hoist a `const HALVES = [0, Math.PI]` and export one `lotLitState(t)` helper that both the model and the beam use, so the two lit rules cannot drift apart.

### F12. Test gaps for the risky paths (nice-to-have, improvement)
- The bend test only checks that ramps reach streets over the ground. Nothing drives a car from the start ramps over the deck and through the 2x2 elbow to the end ramps under `isStepAllowedByOneWay`.
- Nothing asserts "at most one landmark of each kind" (F2), that the player's wishlist leaves out the landmarks (F1), or that the AI refuses cheap peace (F3).
- `rivalNews` persistence is tested through `toSnapshot`, not `serialize` (F8).

## Interaction with the recent fixes

- **Service plaza (46d4bfa):** see F6 and F2.
  - AI bypasses never create plazas.
  - `findBuildSiteForCiv` correctly refuses tiles under a deck.
  - The plaza wish has no owner check and no spacing check, so the AI can site a closed plaza beside a foreign highway.
  - Duplicate plazas (3 in one Sylvan run) waste builds. The 46d4bfa income sharing stops them from stacking Gold: Sylvan's 3 plazas were 3+ tiles apart in that run.
- **Stream re-trace (07328c0):** see F10. All AI writes mark tiles dirty, so the fix covers them. The only risk is how often re-traces happen.

## Balance and exploits

- **Growth:** AI growth snowballs as designed. At tick 300 each AI has 10,961 / 11,848 people (base 2,152 / 2,737), 5 towns each (base 1), 81 units each (base 57-60) and 172k-250k Gold unspent. The player's auto-built city meanwhile has 2,350 people (see F1).
- **Wars:** wars cannot soft-lock the player, because exhaustion ends any war within at most 500 ticks (about 170 at the base rate). Wars do recur: a 60-tick truce, then tension refills in 2-4 evaluations, and Sylvan's tension was back at 35.75 by tick 300.
- **Exploits:** the main one is F3 (gift peace). The ramp-count rebuild in F7 is a minor one.
- **Unit cap:** the world cap of 240 civ units equals 3 x 80. Civs are served in id order, so with all three near the cap the first-iterated civ refills first in a war of attrition (plausible, minor).

## Measurements

All runs are single-process node via vite-node (one worker), started back to back on the 10-core dev machine (load average 5-11 from other agents). A macro tick is `stepWorldTick()` followed by `stepRealtime(1.35)`, which is one tick of game time at 1x. "Base" is 9b78340 (`cd177e4^1`); "PR" is 02ba6e2.

| | Base | PR |
|---|---|---|
| Organic `living_pantheon` 2026, `stepWorldTick` ms per 50-tick window | 69 / 58 / 55 / 49 / 58 / 49 | 78 / 95 / 95 / 96 / 102 / 79 |
| ... worst tick | 144 ms | 234 ms |
| ... `stepRealtime(1.35 s)`, last window | 47.9 ms | 52.8 ms |
| Showcase, 150 ticks, ms per 50-tick window | 102 / 94 / 77 (max 201) | 110 / 128 / 130 (max 268) |
| Profile, 300 ticks: `stepWorldTick` per tick | 55.6 ms | 98.9 ms |
| ... `findBuildSiteForCiv` per tick | 2.2 ms | 17.4 ms |
| ... `evaluateCitySystems` per tick | 24.4 ms | 36.2 ms |
| ... `stepRealtime` per 1.35 s | 41.8 ms | 57.9 ms |
| ... `stepAiRivalryForCiv` / `aiBuildElevatedHighway` / `stepRivalNews` per tick | – | 0.32 / 2.7 (avg) / 0.06 ms |
| Units at tick 300 (all / civ-owned) | 261 / 177 | 318 / 237 |
| Bundle `index-*.js` | 2,529.73 kB (gzip 767.62) | 2,541.74 kB (gzip 771.65), +12 kB / +4 kB gzip |

- **One-off costs on the tick-300 PR world, per AI civ:**
  - `planElevatedBypass`: 50.4 / 39.7 ms (no plan found).
  - `findBuildSiteForCiv('town_hall')`: 4.6 / 1.6 ms.
  - `findBuildSiteForCiv('museum')`: 5.7 / 4.1 ms.
  - `buildRouteField`: 8.3 / 3.9 ms (allocates 576 KB per call; it runs at most every 25 ticks per campaign).
- **Determinism:**
  - Three separate PR processes on the organic world for 300 ticks gave the same `serialize()` SHA-1 (`2bf490f712c78e96`).
  - Two showcase runs gave the same hash (`35c69e7bb6f9f90a`); base did the same (`90cf66802e34c5d0`, `b63a5bfe389cd48e`).
  - The diff adds no `Math.random`, `Date.now` or `performance.now` to the sim.
  - The transient campaign state (a WeakMap per world) only depends on world state. Save-then-load is not replay-identical, but that predates this PR: `deserialize` re-seeds the RNG with seed 1. The campaign is also rebuilt from scratch after a load.
- **Save/load:**
  - `Civilization.aiRivalry` is written by `serialize()` (inside `civs`), restored through `cloneAiRivalryState`, and absent on old saves and the player's civ.
  - A tick-300 save reloads and steps 45 more ticks normally. Sylvan's truce (`truceUntil[1] = 325`) survives the reload.
  - `rivalNews` does not survive a reload (F8).
- **Scripts** are in my scratch dir `rev-pr13/bench/` (`bench.ts`, `giftpeace.ts`, `plazasite.ts`, `playerprobe.ts`, `showcasewar.ts`, `loadcheck.ts`, `prof.mjs`).

## Resolution (F3, F5)

- **F3 fixed.** `aiAcceptsPeaceOffer` (aiRivalry.ts) gates gift and envoy peace when the AI started the war: it accepts only if the war is at least `minWarTicks` old and the AI is exhausted (>= 60) or outmatched (strength < 0.8x the player's), or if the offered gold is >= max(300, 25% of its treasury). Wars the player started stay freely endable. `executeDiplomacyAction` (engine.ts, small hook) calls it for gift and envoy; a refused gift still transfers gold and raises trust.
- **F5 fixed.** `AI_RIVALRY_CFG.newGamePlayerGraceTick = 180`: no AI declares on the player before world tick 180 (showcase and organic starts both begin at tick 0). AI-vs-AI wars are unchanged. There is no existing warfare pacing setting in the tree, so there is no conflict; the constant is local so a pacing PR can replace it.
- Tests added in aiRivalry.test.ts (grace, 120-tick showcase, token gift refused, exhausted/outmatched accept, tribute price, player-started war).

## Resolution (F1, F2, F4)

Branch `worktree-agent-a15ada559538424b6`, commit 8360955. Edits are in civAi.ts and highwayBuild.ts.

- **F1 fixed.**
  - The five landmark wishes are gated on `cpu` again, so the player's wishlist matches pre-#13.
  - That alone was not enough. With the landmarks gone, a full player town still used up its 3 tries on site-less metro stations and factories (seed 7). The player's one build per plan now walks the whole wishlist. Skipped picks join `skip` and site misses are memoised, so the walk is cheap.
  - Showcase over 150 ticks: 2 town halls and a wonder again.
  - Organic seed 2026 over 300 ticks with realtime: 1 town and 3,538 people (base: 2 towns, 3,385). The player is housing-capped on every plan and every pick succeeds, so this is trajectory, not a stall. Without realtime it reaches 2 towns and a wonder.
  - Across seeds 2026/7/42/99 the player ends with 6 town halls and an average of 3,363 people, against base's 6 and 3,333.
- **F2 fixed.**
  - `CivStructureCounts.unfinished` counts buildings under construction, one per footprint.
  - The guards for dock, the five landmarks, mage tower, airdock and wonder use `own()`: built + this tick's pending + unfinished.
- **F4 partly fixed.**
  - `findBuildSiteForCiv` computes each tile's anchor-independent score once per call. This changes no results: the world hash is identical.
  - A "no site" result is memoised for 6 ticks per civ and kind.
  - `crowded` is set only when a 1x1 kind has no site.
  - The bypass planner waits 60 ticks after a null plan (from F7).
  - Profile results: site search went from 17.4 to about 7-10 ms per tick and the highway step from 2.7 to about 1.5 ms per tick. In back-to-back runs, organic ticks average 55 ms for base, 85 for the PR and 79 for the fix.
  - The ~15% target is not met. Most of what remains is `evaluateCitySystems` and the per-tile tally scaling with the AI cities, which are 4-5x larger by design. Neither is in civAi.ts's planner.
- **Test:**
  - `aiGrowth.test.ts` runs seed 2026 for 300 ticks without realtime. It asserts the player reaches 2 towns, a wonder and barracks, and that no civ ever has more than 1 of each unique landmark.
  - This test depends on the trajectory. F5's war grace will change it after the merge, so re-check it then.
- **Follow-up after merging main (commit 47840a4).** On 97acbd4, seed 2026 no longer reaches a second player town by tick 300. This is (b), a trajectory change.
  - In the trace, every one of the player's 150 plans places a building. No plan fails for lack of a site and the town is never crowded.
  - The player is at its housing cap on every plan: 3,610 people for a cap of 3,623.
  - The test no longer asserts the exact trajectory. It now checks two things:
    - Arena test: a full player town still founds a new town hall in its next plan. This fails under the old 3-try plan.
    - Seed-2026 run: the player builds on 90% or more of its plans, and its population stays within 15% of the pre-#13 baseline.
  - The landmark gate stays covered by the wishlist test in aiLandmarkGuards.test.ts. On merged main the landmark picks no longer stall seed 2026 even without the gate.
