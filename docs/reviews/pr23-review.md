# PR #23 post-merge review: AI competition follow-ups

Diff reviewed: `git diff 73f6a3f c87f4c0` (merge 5831829 plus the later commit dce4b3d). Read-only review; nothing under src/ was touched.

## Verdict

Sound. I found no blocking bugs. The money paths cannot push a treasury below zero. Naval invasions cannot leave a unit on the water, and their pathing stays on the map, including at the edges. Peace offers can be refused and survive a save and load. The canonical tile shape is applied on every path that creates a tile. The findings below are small: three efficiency leaks, a few UX and design rough edges, and one doc mismatch. Grain imports cost nothing per tick. The one real cost of the tile-shape change is memory, about +25 MB on a full map.

## Findings (most severe first)

### 1. Repeated land-route BFS for the second and later war candidates
- Severity: should-fix (low)
- Category: efficiency
- Location: `src/sim/aiRivalry.ts:1008-1020` (the new `seaSearched` branch in `considerDeclaration`)
- What goes wrong: for each candidate the loop builds a land route field (about 3-4 ms) before it learns the target is unreachable. The first unreachable candidate gets its `unreachableUntil` entry. The second and later ones hit `if (seaSearched) continue;` without caching, so their BFS is rebuilt on every evaluation. Evaluations run every `evalInterval` (5) ticks, and each civ passes the `declareChance` roll (0.5) first. Before this PR every unreachable candidate was cached for 50 ticks.
- Confidence: confirmed (code trace).
- Fix: set `campaigns.unreachableUntil` for candidates skipped because of `seaSearched`, with a shorter retry such as 10 ticks. Alternatively, test reachability for all candidates before the sea search.

### 2. `restoreFromSnapshot` allocates every tile twice
- Severity: nice-to-have
- Category: loading
- Location: `src/sim/engine.ts:5516-5592` (the `withCanonicalTileShape({...t, ...})` call) and `src/sim/tileShape.ts:18-96`
- What goes wrong: the restore map already builds a fresh object with `{...t, structure, ...}`. `withCanonicalTileShape` then copies it again field by field, and runs a `for (const k in src)` pass with an `in` check over about 73 keys. The extra copy is 65,536 transient objects per load.
- Measured: one canonical pass over a 256x256 map takes about 62 ms (script `rev-pr23/shape.ts`, vite-node). That cost is paid on every load, plus the same pass at map creation.
- Confidence: confirmed (measured).
- Fix: pass the overrides into one canonical constructor, or make restore build the canonical literal directly. A second option is to skip the `for...in` leftovers pass unless the source object has more keys than the canonical one.

### 3. Canonical tiles are about 2.6 times larger in memory
- Severity: nice-to-have
- Category: efficiency
- Location: `src/sim/tileShape.ts`
- What goes wrong: every tile now carries all 73 fields, with `undefined` for unset ones. I measured 617 B per tile (about 40 MB for 65,536 tiles), against 239 B for a tile with 25 fields (`rev-pr23/mem2.ts`, node with `--expose-gc`). That is roughly +25 MB of heap on a full map. The PR traded this for a faster late-game tick (the doc says about 27%, which I did not re-measure). Save size is unaffected, because JSON drops `undefined`. I checked that `JSON.stringify` output is identical for the same tile.
- Confidence: confirmed (measured). Whether it is worth it is a judgement call.
- Fix: none needed. Record the memory cost next to the speed number in `docs/features/perf-internals.md`. If memory ever matters, the rarely read optional fields could move to a side table.

### 4. No test pins the one-shape guarantee
- Severity: nice-to-have
- Category: improvement
- Location: `src/sim/tileShape.ts` has no test file.
- What goes wrong: `satisfies Record<keyof Tile, unknown>` guards new fields at compile time. Nothing guards a new code path that creates tiles, for example a future map-expansion path. The snapshot path (`restoreFromSnapshot`) and `createWorldMap` are the only two creators today; the `engine.ts:6101` compact decoder feeds `restoreFromSnapshot`, which re-wraps its output. I grepped for other tile literals and spreads in src/ and found none.
- Confidence: confirmed (grep). Whether it matters is judgement.
- Fix: add a small test that all tiles of a new map and a restored map have identical `Object.keys(tile).join()`.

### 5. A shipsById Map is built every frame while troops are embarked
- Severity: nice-to-have
- Category: efficiency
- Location: `src/sim/units.ts:800-820` (the new `embarkedOn` branch in `stepUnitsRealtime`)
- What goes wrong: the first embarked troop in each realtime step makes the loop build a `Map` of all units. This costs about 1,000 to 2,000 set calls per frame for the length of a voyage.
- Confidence: plausible (read only, not profiled).
- Fix: keep a per-world cache keyed on `ctx.units` identity and length, or find the ship with an `ctx.units` scan limited to units where `role === 'warship'`.

### 6. Peace-offer UX gaps (persistence is fine)
- Severity: nice-to-have
- Category: improvement
- Location: `src/ui/modals.ts:575-615`, `src/sim/newsTicker.ts:22-31`, `src/sim/peaceOffers.ts:52`
- What goes wrong:
  - The only affordance is one headline in a rotating ticker, plus an urgent chronicle line. With a 40-tick expiry, a player who misses it gets the peace signed silently.
  - The dialog text converts ticks to seconds with a fixed 1.35 s per tick, so it is wrong at other game speeds.
  - If the offer expires while the dialog is open, the buttons still show. They close the dialog, and the call returns `false`.
  - If another dialog is open, `openPeaceOffer` returns with no feedback.
- Persistence: confirmed fine. `pendingPeaceOffer` is saved and restored (`engine.ts` snapshot and restore, with tests in `warNews.test.ts`). `expiresTick` is absolute. `stepPeaceOffer` drops an offer whose war has ended. `acceptPeaceOffer` re-clamps the indemnity to `floor(ai.gold)`, so the AI treasury cannot go negative through it.
- Confidence: confirmed (code), UX severity is a judgement.
- Fix: pause the clock or count down in real time. Show the same hint in the chronicle line. Close the dialog from `stepPeaceOffer`.

### 7. Refusing a peace offer three times is strictly better than accepting
- Severity: nice-to-have (design note)
- Category: improvement
- Location: `src/sim/aiRivalry.ts:812-830`, `src/sim/peaceOffers.ts:57-72`
- What goes wrong: a 'sues' AI that has been refused `maxPeaceRefusals` times and is still losing submits as the player's vassal, with no indemnity paid. The indemnity grows 50% per refusal but is only ever paid on acceptance. A player who is winning is therefore pushed to refuse three times. Refusal counters live on the war record, so they reset if `syncWarRecords` recreates it.
- Confidence: plausible (design intent unclear; the HANDOFF note describes the behaviour as intended).
- Fix: if refusal should not dominate, pay a reduced indemnity with the vassalage, or cap the refusals to two.

### 8. Grain imports can starve the charter reserve
- Severity: nice-to-have
- Category: improvement
- Location: `src/sim/civAi.ts:3098-3101` (`grainReserveGold: 10000`) against the charter rules (`charterReserveGold: 5000`, fee 25k-50k)
- What goes wrong: a civ with a permanent food deficit spends gold down to 10,000 on grain every tick. A charter needs the fee plus 5,000 (25,000 plus 5,000 for the first), so a hungry civ may never accumulate enough. This is an interaction, not a loop: nothing ever goes negative.
- Tick cost: `buyAiGrain` is O(1) per civ per tick plus a WeakMap read and at most one chronicle line per 60 ticks. I did not measure it, since it is a handful of arithmetic operations. Any tick growth comes from the larger cities, not from the purchase.
- Confidence: plausible.
- Fix: none required. If wanted, skip grain purchases while a charter is the pending purchase.

### 9. Doc says a failed sea search retries after 50 ticks; the code uses 20
- Severity: nice-to-have
- Category: improvement
- Location: `docs/features/ai-competition.md` (naval "Cost" bullets) against `AI_NAVAL_CFG.replanCooldownTicks = 20` in `src/sim/aiNaval.ts`
- What goes wrong: only the declaration path uses the 50-tick `unreachableRetryTicks`. An at-war civ retries every 20 ticks, with a spike of up to about 30 ms per search.
- Confidence: confirmed.
- Fix: correct the doc, or raise `replanCooldownTicks`.

## Checked and fine

- **Negative treasury.**
  - Mercenaries: `civ.gold - price >= mercReserveGold` is checked before each hire.
  - Grain: `affordable = floor((gold - reserve) / price)`.
  - Festival: `gold - price >= treasury`.
  - Charter: `civ.gold >= cost.gold`. The wood and stone shortfall goes through `importGoldNeeded`, which keeps its own reserve.
  - Transports: `levy <= floor(gold / 250)`.
  - Budget upkeep: `computeRawYields` floors net income at +0.2, so the governor cannot drain a treasury.
- **Spend loops.**
  - Mercenaries: the loop is bounded at 2 per tick by the per-civ unit cap, the world cap and the 8,000 reserve. It only runs at war.
  - Festival: the cooldown is decremented for every civ (`engine.ts:2365`).
  - Governor: it raises at gold above 2x the treasury and lowers below 1x, so it has hysteresis and cannot oscillate.
- **Town cap overflow.**
  - `aiTownCharterFee` returns Infinity at 10 towns (`bought >= charterTowns + grandCharterTowns`).
  - It also returns Infinity unless `2 + pop/900 > halls`.
  - A civ that captured towns can pass the ladder; its next fee is computed from `halls`, so captured towns count towards the fee ladder (design note).
  - The purchase loop counts pending town halls, so two purchases in one tick price correctly.
- **Naval pathing.**
  - Water and land fields are 4-connected BFS fields, with bounds checks in `buildRouteField` and `pickRouteWaypoint`.
  - `findLanding` loops over `1..MAP_SIZE-2`, so `(y+dy)*MAP_SIZE+(x+dx)` is always in range. The side effect is that landings never use the outermost ring.
  - `waterBeside` and `coastSites` use `tiles[y]?.[x]`; `landSpotsNear` uses `inBounds`; `cloneCoord` clamps saved coordinates.
  - Ships follow waypoints and the existing 'water' move mode in `units.ts`, so corner-cutting at a bend is handled by the movement code, not by this module.
  - Every exit path (peace, lost port, timeout, sunk ship, civ fall, no enemy town on the landmass) ends with troops on land through `putAshore`, and `rescueStrays` mops up any leftover rider.
  - Unit save and load works because units are copied with `{...u}`, so `embarkedOn` round-trips.
- **Determinism.** `aiNaval.ts` and the new `civAi.ts` code use no `Math.random`. Sorting is stable with id tie-breaks. The only random draws come from `ctx.rng()` in `hireAiMercenaries` (animPhase), so seeded runs stay reproducible.
- **Tile shape.** The only two tile creators are `createWorldMap` and `restoreFromSnapshot`, both canonical. There are no `in` or `hasOwnProperty` checks on tiles, and no `delete tile.x`, so `undefined`-valued keys change no behaviour. Tile literals in `render/sprites.ts` are ghost previews for drawing only.

## Measurements

| What | How | Result |
|---|---|---|
| Canonical tile pass over 65,536 tiles | `rev-pr23/shape.ts` via `vite-node --root /`, 3 passes | about 62 ms per pass |
| `createWorldMap('twin_continents')` | same script, one run | 40 ms in total, including its canonical pass |
| Fields per canonical tile | `Object.keys` | 73 |
| Memory per tile | `rev-pr23/mem2.ts`, `node --expose-gc`, 65,536 tiles | 617 B canonical against 239 B for a 25-field tile |
| `JSON.stringify` of a tile, before and after canonicalisation | one tile, string equality | identical |
| Sea route search | not measured; the PR doc quotes 25-35 ms per search, and `findPorts` and `coastSites` each add a 65k-tile scan | n/a |
| Grain import per-tick cost | read from code: O(1) per civ | not measured |

Scratch scripts are in `/private/tmp/claude-501/-Users-kevinlee--gemini-antigravity-scratch-isometropolis/f2043cba-57ae-4820-b8fa-aed616f4bb07/scratchpad/rev-pr23/`.

## Resolution

- #1 fixed (branch worktree-agent-a64cc07443a6d6677). `considerDeclaration` now caches a per-candidate "no land route" verdict (`landUnreachableUntil`, same 50-tick window as `unreachableUntil`). A candidate with a cached verdict skips the BFS, and the sea search still runs for the first eligible candidate, so the war target and sea route are unchanged. Test `src/__tests__/aiRivalryLandRouteCache.test.ts` checks the BFS count (via `aiRivalryPerf.landRouteFields`) and the unchanged target/route.
- #2-#6 not touched (nice-to-have).
- #9 obsolete (branch callingallships/ecstatic-planck-dj9htn, naval follow-ups). The one-shot sea search is now a resumable job, 2 distance fields per call (~9 ms worst), and its answer, including "no route", is cached per civ, target and launch site for 40 ticks. An at-war civ still replans every 20 ticks (`replanCooldownTicks`), but each replan reads the cache. The doc's 50-tick sentence was removed. See the naval "Cost" bullets in `docs/features/ai-competition.md`.
- #8 left as is, now noted against the new saving rule. On the same branch, a full computer civ holds a grand charter's fee back from the budget governor and grand festivals (`aiTownSavingGoal`), but not from grain, on purpose: buying food beats starving to save for a town. Seed 99 Azurea, the hungriest civ measured, still reached 9 towns by tick 650. If a run shows a hungry civ that never saves up, skip grain while `aiTownSavingGoal` is above 0 and food stocks cover `grainRunwayTicks`.
