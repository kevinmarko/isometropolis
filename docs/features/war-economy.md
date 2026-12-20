# War Economy

War now costs the city something you can see. Soldiers leave their jobs, a long war wears people down, barracks need supplies to fight well, siege hits can set buildings on fire, and damaged buildings heal once the fighting moves on. A War Memorial helps the city recover.

Plan: `docs/superpowers/plans/2026-12-20-war-economy-terrain-combat-battle-fx.md` (Phase 1). Every balance number is in `src/sim/war/warEconomyConfig.ts`.

## What the player sees

- **Pantheon dialog (top bar "Pantheon"), under your civ:** a War card. It shows at war or at peace, workers lost to the army (beyond a free garrison), job output %, a weariness bar (0–100) and armory supply %. Up to three plain-language advice lines follow, for example: "Your army takes 40 workers from shops and factories. Disband idle units or build more housing." With no advice to give, it says how many mood points weariness is costing, or that the war is not hurting the city.
- **Happiness:** a "Peace" want appears while weariness costs mood. It can be up to 20 points.
- **News ticker:**
  - war declared;
  - a named veteran falls ("Captain Mara Venn fell defending Eastgate.");
  - siege fires, combined into one line when three or more start in one tick;
  - a "People are tired of war" line once weariness reaches 60.
- **Peace offers:** a war-weary city (weariness 60 or more) signs an unanswered peace offer in half the usual time (20 ticks instead of 40). The dialog's countdown shows the shorter time.
- **War Memorial (Age II, 180 gold, civic toolbar):** raises mood for homes within 10 tiles by up to 6 points, and makes weariness fade twice as fast in peace. The AI does not build it.

## How it works

| Piece | File | Rule |
|---|---|---|
| Conscription | `sim/war/conscription.ts`, `sim/workforce.ts`, `sim/citySystems.ts` | Each living combat unit draws workers: 1 for infantry, archers, rangers, mages and sappers; 1.5 for cavalry and paladins; 2 for siege; 2.5 for warships and airships. The first 5% of the active workforce is a free garrison (`CONSCRIPT_FREE_SHARE`), so a starting army of ~17 units costs almost nothing (output ≈ 96%). `conscripts = max(0, draw - 5% of activeWorkforce)` and `outputMult = clamp(1 - conscripts / activeWorkforce, 0.5, 1)`. City job-filling uses `getCivEmployedWorkforce` (active workforce × outputMult), so fewer jobs are filled and production drops. The headcounts themselves are unchanged: conscripts still live in the city. |
| Weariness | `sim/war/warWeariness.ts`, `sim/happiness.ts`, `sim/peaceOffers.ts` | +0.6 per tick at war, +1.5 per own combat unit lost. −1.2 per tick in peace, or −2.4 with a War Memorial. Clamped to 0..100. Mood penalty = round(weariness × 0.2). |
| Armory supply | `sim/war/armorySupply.ts` | The share of your barracks, forges and citadels with a working stage-2 processor or logistics buffer within 12 tiles. The supplier must be your own or unowned, and not in stockout or under blockade. Attack × (0.7 + 0.3 × supply). |
| Siege fires | `sim/war/siegeDamage.ts`, hooked into `sim/units.ts` | After each of the six combat hits on a standing building (not walls or gates), roll for fire: siege 25%, mage 15%, dragon 40%, others 3%. Gated by the **Raids** crisis toggle. The roll is a hash of tick, tile and unit, so it is deterministic. |
| War repairs | `sim/war/siegeDamage.ts` | Each tick a damaged building with no enemy within 6 tiles regains 4% of max hp near one of your repair depots (14 tiles), or 1% elsewhere. |
| News | `sim/war/warNews.ts`, `sim/newsTicker.ts` | `ctx.pendingWarNews` (transient) is filled by the tick and read by `generateCityHeadlines`. |
| Tick | `sim/war/warEconomyTick.ts` | Runs in `stepWorldTick` before `stepHappinessTick`, once per living civ. Losses are **measured**: it compares this tick's living combat units with last tick's, so every way of dying counts without hooking each death site. A disbanded unit counts as a loss too. |

## Saving

- `Civilization.warEconomy` is saved. In the browser save, civs are written whole. The undo snapshot copies it explicitly, so undo cannot share the live object. On load, `normalizeWarEconomy` clamps every number.
- Old saves have no `warEconomy`. They load as peace with full output, and the first tick fills it in.
- `pendingWarNews` and the tick's unit snapshot are transient. After a load, the first tick takes a fresh snapshot, so no losses are reported for the load itself.

## Tests

- Pure pieces: `warConscription`, `warWeariness`, `warArmorySupply`, `warSiegeDamage`, `warNewsHeadlines`, `warMemorial` and `warEconomyPanel`.
- Wired behaviour: `warEconomyIntegration` (heavy). It covers an old save, a save round trip and the snapshot copy, clamping of bad values, a 40-tick war and recovery in peace, a fallen Captain in the news, and a siege engine setting a building on fire through real combat.

## Known limits

- A siege engine shoots enemy units before buildings (existing behaviour), so fires only start once the defenders near it are gone.
- Siege fires spread only to commercial and industrial neighbours (existing fire rules).
- The War card's "at war" check counts any war relation, even with a civ that has just died. The tick's check (`isCivAtWar`) ignores dead civs.
- Not yet seen in a browser: this was built in a cloud session with no game window. See the PR for what still needs a playtest.
