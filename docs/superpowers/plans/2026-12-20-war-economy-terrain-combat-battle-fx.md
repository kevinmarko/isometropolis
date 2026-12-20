# War Economy, Terrain Combat and Battle Effects Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make war matter to the city (it costs workers, supplies and happiness, and leaves damage to repair), make the land matter in battle (high ground, forests, bridges, chokepoints), and make battles visible in the 3D view (projectiles, impacts, damaged buildings, health bars and rank badges).

**Architecture:** Three phases, run one after another. Each phase has the same shape:
1. **Contract (lead).** The lead adds the shared types to `src/types.ts`, a config file of balance numbers, and empty stub modules with their final signatures. Then the six agents all build against one contract (CLAUDE.md: "Put shared type changes in `src/types.ts` first").
2. **Six agents in parallel.** Each agent owns a disjoint set of files, named in its task. Agents write a pure module plus its vitest file. At most one agent touches any existing file. Agents never commit, never run `git checkout/reset/stash`, never start a dev server and never run the full suite.
3. **Wiring and landing (lead).** The lead connects the modules to the hot shared files (`engine.ts`, `units.ts`, `types.ts`), runs `npm run check`, playtests on port 5190, and lands the phase with the `land-change` skill.

**Tech Stack:** TypeScript, three@0.170 (WebGL2), vitest, Vite.

**Spec:** No separate spec exists. The design came out of the brainstorm in this session. The **Design** section of each phase is the spec, and its numbers are the values to use.

## Global Constraints

- `npx tsc --noEmit` must pass. `noUnusedLocals` and `noUnusedParameters` count as errors.
- New sim logic gets a test in `src/__tests__/`. A test file that runs longer than about 8 s goes into `HEAVY_TESTS` in `vitest.config.ts`. Keep every synchronous test well under 60 s.
- Tests build worlds with `new WorldState('living_pantheon', <seed>)`. The player's civ is `w.getChosenCiv()`. Save round trips use `WorldState.deserialize(w.serialize())`.
- Macro-tick work goes in `stepWorldTick()` (1.35 s at 1x). Per-frame work goes in `stepRealtime(dt)` only if it has to animate. Tick-based rules count `ctx.totalTicks`.
- New random hazards are gated with `isCrisisEnabled(ctx, 'raids')` (`src/sim/crisisSettings.ts`).
- Rendering keeps the vertex-colour, merged-batch and instancing approach. **No per-object mesh** per projectile, unit badge or particle. Respect `detail()` / `farOnly()` LOD ranges and the perf budget test (`src/__tests__/perfBudget.test.ts`).
- Player-visible text is plain language. Say what is wrong and what to build (for example "Your army takes 40 workers from shops and factories. Disband idle units or build housing."). Never show a variable name.
- Every rule applies to AI civs the same way it applies to the player, unless a task says otherwise.
- Do not reintroduce music.
- Commit messages describe what the player sees change.
- Agents use port **5190**. Port 5189 belongs to the player.
- New state that must survive a save goes through the `add-save-field` skill. It is optional on load, so old saves still open.
- File ownership is exclusive inside a phase. If an agent needs a change in a file it does not own, it writes the request into its report, and the lead makes the change during wiring.

## Review Focus

The inputs most likely to break for a player, though no single task's happy path covers them. Each one has a test in the task named.

1. **Old saves** with no `warEconomy` on a civ load, and play with zero weariness and full supply (Task 1.7).
2. **A civ with zero working-age people** (a fresh colony, or one gutted by war) must not divide by zero in the conscription maths (Task 1.1).
3. **Crisis toggle 'raids' off:** siege hits start no fires, and weariness still works (Task 1.4).
4. **Terraforming during a battle:** cached chokepoint scores must not go stale after the land changes (Task 2.3).
5. **More effects than the cap:** a big battle with more effects than `MAX_BATTLE_FX` drops the oldest effects and must not throw or grow memory (Task 3.1). Projectile arcs must point the right way after a 90° camera rotation (Task 3.2).

---

## Phase 1: War Economy

### Design (values to use)

- **Conscription.** Each living combat unit of a civ draws workers from that civ's workforce. Weights: soldier, archer, ranger, mage and sapper 4 each; cavalry and paladin 6; siege 8; warship and airship 10. Monsters (dragon, behemoth, kraken) and invasion raiders draw nothing.
  - `outputMult = clamp(1 - draw / activeWorkforce, 0.5, 1)`. It is 1 when `activeWorkforce <= 0` and the draw is 0, and 0.5 when `activeWorkforce <= 0` and the draw is above 0.
  - The multiplier scales the civ's job-filling and production where the workforce is evaluated.
- **War weariness**, 0..100, per civ.
  - At war: +0.6 per tick, plus 1.5 for each of the civ's own combat units lost that tick.
  - At peace: −1.2 per tick, or −2.4 per tick if the civ has a War Memorial.
  - Happiness penalty = `round(weariness * 0.2)`, which is 0..20 points.
  - A peace offer becomes acceptable sooner: when weariness is 60 or more, `stepPeaceOffer` treats the player as willing (it raises the offer's chance by ×2).
- **Armory supply**, 0..1, per civ. It is the share of the civ's military structures (`barracks`, `forge`, `citadel`) that have, within 12 tiles, a stage-2 processor or logistics buffer (`isStage2Processor` / `isStage2LogisticsBuffer` in `supplyChain.ts`) that is not `stockout` and not `blockaded`. A civ with no military structures has supply 1.
  - `attackMult = 0.7 + 0.3 * supply`.
- **Siege fires.** When a combat hit lands on a structure that is not a wall or gate, it starts a fire `startIncident(ctx, 'fire', tile, severity)` with this chance: siege 0.25, mage 0.15, dragon 0.40, everything else 0.03. Severity is 2 for siege and dragon, 1 otherwise.
  - Gated by `isCrisisEnabled(ctx, 'raids')`.
  - The roll uses `ctx.rng` if the world has one, otherwise a seeded hash of `(totalTicks, x, y)`. It never uses `Math.random`, so tests stay deterministic.
- **War repairs.** Each tick, a damaged structure (`hp < maxHp`) with no hostile combat unit within 6 tiles regains hp:
  - 4% of `maxHp` if it is within 14 tiles of a repair depot (`isRepairDepot` in `incidents.ts`);
  - 1% of `maxHp` otherwise;
  - never above `maxHp`.
- **Veteran names and news.** A unit of rank 1 or more gets a deterministic name from its id. When a named veteran of the player falls, a headline runs: "Sergeant Mara Venn fell defending Eastgate." Other headlines: war declared, weariness at 60 or more ("People are tired of war. Consider the next peace offer."), and three or more fires from siege hits in one tick ("Siege fire in <district>. Fire stations are responding.").
- **War Memorial.** A new 1×1 civic building, Age II, costs 180 gold. It gives +6 happiness within 10 tiles and doubles weariness decay for its owner (see the weariness numbers above).
- **City Hall War card.** Shows conscripts, output %, weariness, armory supply and up to three advice lines.

### Task 1.0 (lead): Contract

**Files:**
- Modify: `src/types.ts` (add `WarEconomyState` and `WarNewsEvents`; add `warEconomy?: WarEconomyState` to `Civilization`; add `pendingWarNews?: WarNewsEvents` to `WorldContext`, transient and not saved)
- Create: `src/sim/war/warEconomyConfig.ts` (every number in the Design above, as named `export const`s)
- Create: stub files with final signatures that throw `new Error('not implemented')`: `src/sim/war/conscription.ts`, `src/sim/war/warWeariness.ts`, `src/sim/war/armorySupply.ts`, `src/sim/war/siegeDamage.ts`, `src/sim/war/warNews.ts`, `src/ui/warEconomyPanel.ts`

**Interfaces:**
- Produces:

```ts
export interface WarEconomyState {
  weariness: number;      // 0..100
  conscripts: number;     // last computed draw, in workers
  outputMult: number;     // 0.5..1
  armorySupply: number;   // 0..1
  lossesThisTick: number; // own combat units lost since the last tick; reset by the tick
}
```

- [ ] **Step 1:** Add the type and the config constants. Stub every signature listed in Tasks 1.1 to 1.6.
- [ ] **Step 2:** Run `npx tsc --noEmit`. Expected: PASS. (Prefix unused stub parameters with `_`.)
- [ ] **Step 3:** Commit: `git commit -m "War economy: shared types and balance numbers (no behaviour yet)"`

### Task 1.1 (Agent A): Conscription

**Files:**
- Modify: `src/sim/war/conscription.ts`, `src/sim/workforce.ts` (the only Phase 1 agent that touches it)
- Test: `src/__tests__/warConscription.test.ts`

**Interfaces:**
- Consumes: `CONSCRIPT_WEIGHT` from `warEconomyConfig.ts`; `getCivActiveWorkforce(civ)` from `workforce.ts`.
- Produces:
  - `conscriptDraw(units: readonly UnitAgent[], civId: number): number`
  - `conscriptionOutputMult(activeWorkforce: number, draw: number): number`
  - In `workforce.ts`: `evaluateCivWorkforceAndDemographics` reads `civ.warEconomy?.outputMult ?? 1` and scales jobs filled by it.

- [ ] **Step 1: Write the failing tests**

```ts
it('counts living combat units by weight and ignores monsters and raiders', () => {
  const units = [u('soldier', 1), u('cavalry', 1), u('siege', 1), u('dragon', 1), u('soldier', 2),
                 { ...u('soldier', 1), hp: 0 }, { ...u('archer', 1), isRaider: true }];
  expect(conscriptDraw(units, 1)).toBe(4 + 6 + 8);
});
it('clamps output between 0.5 and 1 and survives an empty workforce', () => {
  expect(conscriptionOutputMult(200, 0)).toBe(1);
  expect(conscriptionOutputMult(200, 40)).toBeCloseTo(0.8);
  expect(conscriptionOutputMult(200, 400)).toBe(0.5);
  expect(conscriptionOutputMult(0, 0)).toBe(1);
  expect(conscriptionOutputMult(0, 12)).toBe(0.5);
});
it('a civ with outputMult 0.6 fills fewer jobs than the same civ at 1', () => {
  // two worlds with the same seed; set chosen.warEconomy.outputMult = 0.6 on one, run 3 ticks,
  // and expect that world's employed workers (the field evaluateCivWorkforceAndDemographics writes) to be lower
});
```

(`u(role, civId)` is a local helper that returns a minimal `UnitAgent` with `hp: 10`.)

- [ ] **Step 2:** Run `npx vitest run src/__tests__/warConscription.test.ts`. Expected: FAIL with "not implemented".
- [ ] **Step 3:** Implement both functions, then apply `outputMult` in `evaluateCivWorkforceAndDemographics` at the point where jobs are filled.
- [ ] **Step 4:** Run the test. Expected: PASS. Also run `npx vitest run src/__tests__ -t workforce`. Expected: still PASS.
- [ ] **Step 5:** Report the changed files to the lead. Do not commit.

### Task 1.2 (Agent B): War weariness, happiness and peace pressure

**Files:**
- Modify: `src/sim/war/warWeariness.ts`, `src/sim/happiness.ts`, `src/sim/peaceOffers.ts`
- Test: `src/__tests__/warWeariness.test.ts`

**Interfaces:**
- Produces:
  - `stepWeariness(prev: number, atWar: boolean, lossesThisTick: number, hasMemorial: boolean): number` (clamped 0..100)
  - `wearinessHappinessPenalty(weariness: number): number`
  - `isCivAtWar(ctx: WorldContext, civ: Civilization): boolean` (any `civ.relations[id] === 'war'` with a living civ)
  - `happiness.ts`: `computeHappiness` subtracts the penalty as a need labelled "Peace", with the hint "People are tired of war."
  - `peaceOffers.ts`: when the chosen civ's weariness is 60 or more, the offer chance in `stepPeaceOffer` is multiplied by 2.

- [ ] **Step 1: Write the failing tests**

```ts
it('rises at war, more with losses, and is clamped', () => {
  expect(stepWeariness(10, true, 0, false)).toBeCloseTo(10.6);
  expect(stepWeariness(10, true, 2, false)).toBeCloseTo(13.6);
  expect(stepWeariness(99.9, true, 5, false)).toBe(100);
});
it('decays in peace, twice as fast with a memorial, never below 0', () => {
  expect(stepWeariness(10, false, 0, false)).toBeCloseTo(8.8);
  expect(stepWeariness(10, false, 0, true)).toBeCloseTo(7.6);
  expect(stepWeariness(0.5, false, 0, false)).toBe(0);
});
it('turns weariness into a 0..20 happiness penalty', () => {
  expect(wearinessHappinessPenalty(0)).toBe(0);
  expect(wearinessHappinessPenalty(55)).toBe(11);
  expect(wearinessHappinessPenalty(100)).toBe(20);
});
it('a weary city shows a Peace need with a lower mood', () => {
  // world A vs world B (same seed); B has chosen.warEconomy.weariness = 80;
  // expect computeHappiness(B).score < computeHappiness(A).score
  // and expect B's needs to include one labelled 'Peace'
});
```

- [ ] **Step 2:** Run `npx vitest run src/__tests__/warWeariness.test.ts`. Expected: FAIL.
- [ ] **Step 3:** Implement the functions, the happiness need and the peace-offer multiplier.
- [ ] **Step 4:** Run the test, then `npx vitest run src/__tests__ -t "happiness|peace"`. Expected: PASS.
- [ ] **Step 5:** Report to the lead.

### Task 1.3 (Agent C): Armory supply

**Files:**
- Modify: `src/sim/war/armorySupply.ts`
- Test: `src/__tests__/warArmorySupply.test.ts`

**Interfaces:**
- Consumes: `isStage2Processor`, `isStage2LogisticsBuffer` from `supplyChain.ts`; `ARMORY_SUPPLY_RADIUS = 12`.
- Produces:
  - `computeArmorySupply(tiles: Tile[][], civId: number): number`
  - `armoryAttackMult(supply: number): number`

- [ ] **Step 1: Write the failing tests.** Hand-build small `Tile[][]` grids with a helper. Do not build a WorldState.

```ts
it('is 1 when the civ has no military buildings', () => { expect(computeArmorySupply(grid([]), 1)).toBe(1); });
it('counts barracks with a working processor within 12 tiles', () => {
  const g = grid([b('barracks', 2, 2, 1), b('barracks', 40, 40, 1), b('forge', 6, 6, 1)]);
  // the forge itself is military; its own processor check uses the same rule
  expect(computeArmorySupply(g, 1)).toBeCloseTo(/* barracks@2,2 ok, barracks@40,40 not, forge per rule */ 2 / 3);
});
it('a processor in stockout or under blockade does not count', () => { /* same grid, processor.stockout = true -> lower */ });
it('maps supply to an attack multiplier', () => {
  expect(armoryAttackMult(0)).toBeCloseTo(0.7);
  expect(armoryAttackMult(1)).toBe(1);
});
```

Pick the processor structure from whatever `isStage2Processor` accepts (for example `'factory'`), and write the exact expected fraction into the test once the grid is fixed.

- [ ] **Step 2:** Run it. Expected: FAIL.
- [ ] **Step 3:** Implement. Scan only military tiles, then check the square window around each. Do not scan all 65k tiles per military tile.
- [ ] **Step 4:** Run it. Expected: PASS.
- [ ] **Step 5:** Report to the lead.

### Task 1.4 (Agent D): Siege fires and war repairs

**Files:**
- Modify: `src/sim/war/siegeDamage.ts`
- Test: `src/__tests__/warSiegeDamage.test.ts`

**Interfaces:**
- Consumes: `startIncident` and `isRepairDepot` from `incidents.ts`; `isCrisisEnabled` from `crisisSettings.ts`.
- Produces:
  - `maybeStartSiegeFire(ctx: WorldContext, tile: Tile, attackerRole: UnitRole, roll01: number): CityIncident | null`. The caller passes the roll, so the function itself is deterministic.
  - `siegeRoll(totalTicks: number, x: number, y: number, unitId: number): number`, a hash that returns a value in [0, 1).
  - `stepWarRepairs(ctx: WorldContext, civId: number): number` (returns how many tiles were repaired)

- [ ] **Step 1: Write the failing tests**

```ts
it('siege hits start a fire when the roll is under 0.25, walls never burn', () => {
  const w = new WorldState('living_pantheon', 501);
  const shop = /* any commercial tile owned by a civ */;
  expect(maybeStartSiegeFire(w, shop, 'siege', 0.2)?.kind).toBe('fire');
  expect(maybeStartSiegeFire(w, shop2, 'siege', 0.3)).toBeNull();
  expect(maybeStartSiegeFire(w, wallTile, 'siege', 0.0)).toBeNull();
});
it('starts no fire with the raids crisis turned off', () => {
  // set w.crisisSettings to turn 'raids' off (as the other crisis tests do); expect null at roll 0
});
it('repairs 4% near a depot, 1% away from one, never past maxHp, never with enemies close', () => { ... });
it('siegeRoll is deterministic and in range', () => {
  expect(siegeRoll(10, 3, 4, 7)).toBe(siegeRoll(10, 3, 4, 7));
  expect(siegeRoll(10, 3, 4, 7)).toBeGreaterThanOrEqual(0);
  expect(siegeRoll(10, 3, 4, 7)).toBeLessThan(1);
});
```

- [ ] **Step 2:** Run it. Expected: FAIL.
- [ ] **Step 3:** Implement. For repairs, loop over the civ's damaged structure tiles only. Find the depots once per call.
- [ ] **Step 4:** Run it. Expected: PASS. If it takes more than 8 s, tell the lead to add it to `HEAVY_TESTS`.
- [ ] **Step 5:** Report to the lead.

### Task 1.5 (Agent E): Veteran names, war news and the War Memorial

**Files:**
- Modify: `src/sim/war/warNews.ts`, `src/sim/newsTicker.ts`
- Building (via the `add-building` skill): `src/sim/constants.ts` (structure def `war_memorial`), the matching building builder under `src/render3d/buildings/`, and any registry the skill's checklist names
- Test: `src/__tests__/warNews.test.ts`, plus whatever tests the `add-building` checklist requires

**Interfaces:**
- Produces:
  - `veteranName(unitId: number): string` (deterministic, format "<Rank> <First> <Last>"; rank word from the veterancy rank: 1 → "Sergeant", 2 → "Captain")
  - `warHeadlines(ctx: WorldContext, events: WarNewsEvents): NewsHeadline[]`
  - `WarNewsEvents` (defined in `src/types.ts` by Task 1.0): `{ warDeclaredOn?: string; fallenVeterans: Array<{ unitId: number; place: string }>; weariness: number; siegeFires: Array<{ place: string }> }`
  - `generateCityHeadlines` in `newsTicker.ts` appends `warHeadlines(...)` when `ctx.pendingWarNews` is set. The lead fills that field during wiring.
  - The structure type `'war_memorial'`: Age II, 180 gold, happiness +6 within 10 tiles, through the same path other civic happiness buildings use.

- [ ] **Step 1: Write the failing tests**

```ts
it('names are stable and use the rank word', () => {
  expect(veteranName(42)).toBe(veteranName(42));
  expect(veteranName(42)).not.toBe(veteranName(43));
});
it('a fallen veteran makes a plain-language headline', () => {
  const h = warHeadlines(w, { fallenVeterans: [{ unitId: 42, place: 'Eastgate' }], weariness: 0, siegeFires: [] });
  expect(h[0].text).toMatch(/fell defending Eastgate\./);
});
it('weariness of 60 or more adds the peace advice line, under 60 does not', () => { ... });
it('three siege fires in one tick make one combined headline, not three', () => { ... });
```

- [ ] **Step 2:** Run `npx vitest run src/__tests__/warNews.test.ts`. Expected: FAIL.
- [ ] **Step 3:** Implement the news. Then follow the `add-building` skill for `war_memorial`. Art: a stone plinth with an obelisk and a realm-coloured banner, vertex colours only.
- [ ] **Step 4:** Run the new tests and the tests the skill lists. Expected: PASS.
- [ ] **Step 5:** Report to the lead, including the skill's checklist with each item ticked.

### Task 1.6 (Agent F): City Hall War card

**Files:**
- Modify: `src/ui/warEconomyPanel.ts`, `src/ui/modals.ts` (one call site in the City Hall dialog, next to the existing "Forces" line around `modals.ts:3305`)
- Test: `src/__tests__/warEconomyPanel.test.ts`

**Interfaces:**
- Consumes: `WarEconomyState`.
- Produces:
  - `warEconomyAdvice(s: WarEconomyState, atWar: boolean): string[]` (at most 3 lines, most urgent first)
  - `renderWarEconomyCard(s: WarEconomyState | undefined, atWar: boolean): string` (HTML string, the same style as the cards around it)

- [ ] **Step 1: Write the failing tests**

```ts
it('advises in plain words, most urgent first', () => {
  const s = { weariness: 70, conscripts: 40, outputMult: 0.7, armorySupply: 0.4, lossesThisTick: 0 };
  const a = warEconomyAdvice(s, true);
  expect(a.length).toBeLessThanOrEqual(3);
  expect(a[0]).toMatch(/tired of war/i);
  expect(a.join(' ')).toMatch(/40 workers/);
  expect(a.join(' ')).toMatch(/forge|factory|warehouse/i);
  expect(a.join(' ')).not.toMatch(/outputMult|armorySupply|weariness/);
});
it('says all is well in peace with no draw', () => {
  expect(warEconomyAdvice({ weariness: 0, conscripts: 0, outputMult: 1, armorySupply: 1, lossesThisTick: 0 }, false)).toEqual([]);
});
it('renders an old save (undefined state) without throwing', () => {
  expect(renderWarEconomyCard(undefined, false)).toContain('War');
});
```

- [ ] **Step 2:** Run it. Expected: FAIL.
- [ ] **Step 3:** Implement and add the one call in `modals.ts`.
- [ ] **Step 4:** Run it. Expected: PASS.
- [ ] **Step 5:** Report to the lead.

### Task 1.7 (lead): Wiring, save field, verification and landing

**Files:**
- Modify: `src/sim/engine.ts` (`stepWorldTick` and `WorldState` fields), `src/sim/units.ts` (combatMult, unit death, structure hits)
- Create: `src/sim/war/warEconomyTick.ts` with `stepWarEconomyTick(ctx: WorldContext): void`
- Test: `src/__tests__/warEconomyIntegration.test.ts` (likely heavy: add it to `HEAVY_TESTS`)

- [ ] **Step 1: Write the failing integration tests**

```ts
it('an old save with no warEconomy loads and plays at full output', () => {
  const w = new WorldState('living_pantheon', 777);
  delete (w.getChosenCiv() as { warEconomy?: unknown }).warEconomy;
  const r = WorldState.deserialize(w.serialize());
  r.stepWorldTick();
  expect(r.getChosenCiv().warEconomy?.outputMult).toBe(1);
});
it('warEconomy survives a save round trip', () => { /* set weariness 42, round trip, expect 42 */ });
it('a long war raises weariness and lowers mood; peace brings it back down', () => {
  // set chosen at war with a rival, run 40 ticks, expect weariness > 20, then peace 40 ticks, expect lower
});
it('a siege unit hitting a shop can set it on fire through the real combat path', () => {
  // place an enemy siege unit next to a player shop, force the roll (or find a seed), run realtime steps
  // until it attacks, expect w.incidents to contain a fire at that tile
});
```

- [ ] **Step 2:** Run it. Expected: FAIL.
- [ ] **Step 3: Wire it**
  - `stepWarEconomyTick` runs once per macro tick for each living civ. It fills `civ.warEconomy` using conscription, armory supply and weariness, calls `stepWarRepairs`, then resets `lossesThisTick`.
  - In `units.ts`:
    - multiply `combatMult` (`units.ts:4120`) by `armoryAttackMult(civ.warEconomy?.armorySupply ?? 1)`;
    - increment `lossesThisTick` where a combat unit's hp reaches 0;
    - after each structure hit in `tryAssaultHostileStructure`, call `maybeStartSiegeFire` with `siegeRoll(...)`;
    - push fallen veterans and siege fires into `ctx.pendingWarNews`.
  - Follow the `add-save-field` skill for `Civilization.warEconomy` and `pendingWarNews` (the latter is transient and not saved).
- [ ] **Step 4:** Run `npx vitest run src/__tests__/warEconomyIntegration.test.ts --testTimeout=60000`. Expected: PASS.
- [ ] **Step 5:** Run `npm run check`. Expected: the build and the full suite PASS.
- [ ] **Step 6:** Playtest with the `playtest` skill on port 5190. Use `window.__isoDebug` to trigger a warband. Confirm that the War card fills in, a siege hit can light a fire, fire engines respond, and hp climbs back after the battle.
- [ ] **Step 7:** Write `docs/features/war-economy.md`. Land with the `land-change` skill. Commit message: "War now costs the city: soldiers leave jobs, long wars wear people down, sieges start fires, and a War Memorial helps the city heal".

---

## Phase 2: Terrain Combat

### Design (values to use)

- **High ground.** `diff = attacker.elevation - target.elevation` (`Tile.elevation` is 0..4).
  - Ranged roles (archer, ranger, mage, siege, warship, airship) get `+min(diff, 2)` tiles of range when `diff > 0`.
  - Every role gets `attackMult *= 1 + 0.15 * min(diff, 2)` when `diff > 0`, and `attackMult *= 0.85` when `diff < 0` (attacking uphill).
- **Forest cover.** A defender on a `forest` tile takes ×0.75 damage from ranged roles.
- **Bridges.** A defender standing on a tile with `bridgeKind` set takes ×1.25 damage. Bridges are exposed.
- **Chokepoints.** For a land tile, `chokepointScore = 1 - (passable land neighbours of 8) / 8`. A defender under a `hold` order on a tile with a score of 0.6 or more takes ×0.8 damage. Scores are cached per 16×16 chunk (`BRUSH_CHUNK_TILES`). The terraform brush's dirty chunks (`dirtyChunksOf`) invalidate the cache, and so does any structure placed or removed.
- **Movement.**
  - Cavalry and paladin in forest: ×0.6. Siege in forest: ×0.5.
  - Any land unit stepping up one elevation level: ×0.85.
  - Siege on a road: ×1.15.
- **AI.** AI defenders pick the best tile within 4 tiles of their muster point. Score = `0.5*elevationRank + 0.3*chokepoint + 0.2*forestIfRanged`. AI cavalry routes avoid forest when a path at most 30% longer exists. Invasions pick the edge whose approach has the lowest summed defensive score.
- **Player-facing.** A "Defense" data overlay tints the player's land: high ground green, forest teal, chokepoints amber. The unit inspector and hover tooltip list the active bonuses ("On high ground: +30% attack, +2 range").

### Task 2.0 (lead): Contract

- Modify `src/types.ts`: add `export interface TerrainCombatMods { attackMult: number; damageTakenMult: number; rangeBonus: number }`.
- Create `src/sim/war/terrainCombatConfig.ts` with every number in the Design.
- Create stubs with final signatures in `src/sim/war/terrainCombat.ts`, `terrainMovement.ts`, `chokepoints.ts`, `aiTerrainTactics.ts`, `src/render3d/defenseOverlay3d.ts` and `src/ui/terrainCombatTips.ts`.
- `npx tsc --noEmit` must pass. Commit: "Terrain combat: shared types and balance numbers (no behaviour yet)".

### Task 2.1 (Agent A): Combat modifiers

**Files:** `src/sim/war/terrainCombat.ts`; test `src/__tests__/terrainCombat.test.ts`

**Interfaces — Produces:**
- `terrainCombatMods(attackerRole: UnitRole, attackerTile: Tile, defenderTile: Tile, defenderHolding: boolean, chokeScore: number): TerrainCombatMods`
- `isRangedRole(role: UnitRole): boolean`

- [ ] **Step 1: Failing tests** (hand-built tiles):

```ts
expect(terrainCombatMods('archer', t({ elevation: 3 }), t({ elevation: 1 }), false, 0))
  .toEqual({ attackMult: 1.3, damageTakenMult: 1, rangeBonus: 2 });
expect(terrainCombatMods('soldier', t({ elevation: 0 }), t({ elevation: 2 }), false, 0).attackMult).toBeCloseTo(0.85);
expect(terrainCombatMods('soldier', t({ elevation: 2 }), t({ elevation: 0 }), false, 0).rangeBonus).toBe(0); // melee gets no range
expect(terrainCombatMods('archer', t({}), t({ terrain: 'forest' }), false, 0).damageTakenMult).toBeCloseTo(0.75);
expect(terrainCombatMods('soldier', t({}), t({ terrain: 'forest' }), false, 0).damageTakenMult).toBe(1); // forest stops arrows, not swords
expect(terrainCombatMods('soldier', t({}), t({ bridgeKind: anyBridge }), false, 0).damageTakenMult).toBeCloseTo(1.25);
expect(terrainCombatMods('soldier', t({}), t({}), true, 0.75).damageTakenMult).toBeCloseTo(0.8);
expect(terrainCombatMods('soldier', t({}), t({}), false, 0.75).damageTakenMult).toBe(1); // only when holding
```

- [ ] **Step 2:** Run it. Expected: FAIL. **Step 3:** Implement. Multiply the modifiers together: forest × bridge × chokepoint. **Step 4:** Run it. Expected: PASS. **Step 5:** Report to the lead.

### Task 2.2 (Agent B): Terrain movement

**Files:** `src/sim/war/terrainMovement.ts`; test `src/__tests__/terrainMovement.test.ts`

**Interfaces — Produces:** `terrainSpeedMult(role: UnitRole, from: Tile, to: Tile): number`

- [ ] **Step 1: Failing tests:**
  - cavalry into forest 0.6;
  - siege into forest 0.5;
  - soldier into forest 1;
  - soldier stepping from elevation 1 to 2: 0.85;
  - stepping down: 1;
  - siege onto a road tile: 1.15;
  - cavalry into forest uphill: 0.6 × 0.85;
  - warship: always 1 (water units are unaffected).
- [ ] **Steps 2–5:** Run it (FAIL), implement, run it (PASS), report. For the road check, use the same road predicate `units.ts` uses (`isRoadPassable` from `maritime.ts`).

### Task 2.3 (Agent C): Chokepoints with cache invalidation

**Files:** `src/sim/war/chokepoints.ts`; test `src/__tests__/chokepoints.test.ts`

**Interfaces — Produces:**
- `chokepointScore(ctx: WorldContext, x: number, y: number): number` (cached)
- `invalidateChokepoints(ctx: WorldContext, dirtyChunks: readonly number[] | 'all'): void`
- `findChokepoints(ctx: WorldContext, civId: number, minScore = 0.6): Coord[]` (only tiles the civ owns)

- [ ] **Step 1: Failing tests:**
  - open grass scores 0;
  - a 1-wide pass between water tiles scores 0.75;
  - map-edge tiles count off-map neighbours as impassable;
  - **Review Focus 4:** after `applySculptBrush` turns the pass's flanking water to land and `invalidateChokepoints(ctx, dirtyChunksOf(result.dirty))` runs, the score falls to 0. Without the invalidation the cached value stays, which proves the cache is real.
- [ ] **Steps 2–5:** Run it (FAIL), implement, run it (PASS), report. Store the cache in a `WeakMap<WorldContext, Float32Array>` with a per-chunk validity bitmap. Do not store it on `WorldState`, so it is never saved.

### Task 2.4 (Agent D): AI terrain tactics

**Files:** `src/sim/war/aiTerrainTactics.ts`, `src/sim/civAi.ts` (defender muster), `src/sim/warfare.ts` (`findEdgeSpawnForInvasion` only); test `src/__tests__/aiTerrainTactics.test.ts`

**Interfaces:**
- Consumes: `chokepointScore` (Task 2.3), `isRangedRole` (Task 2.1).
- Produces:
  - `pickDefensivePosition(ctx: WorldContext, near: Coord, role: UnitRole, radius = 4): Coord`
  - `defensiveApproachCost(ctx: WorldContext, edgePoint: Coord, target: Coord): number`

- [ ] **Step 1: Failing tests:**
  - on a hand-made height field, the picked position is the highest reachable tile within 4 tiles;
  - with equal heights, a ranged role prefers forest and a melee role does not;
  - the returned tile is never water or a structure;
  - `findEdgeSpawnForInvasion` chooses the edge with the lowest `defensiveApproachCost` when two edges are otherwise equal.
- [ ] **Steps 2–5:** Run it (FAIL), implement and hook the two call sites, run the new test plus `npx vitest run src/__tests__/warfarePacingFixes.test.ts` (PASS), report.

### Task 2.5 (Agent E): Defense overlay in 3D

**Files:** `src/render3d/defenseOverlay3d.ts`, the overlay registration the `add-3d-overlay` skill names; test `src/__tests__/defenseOverlay.test.ts`

**Interfaces:**
- Consumes: `findChokepoints`.
- Produces:
  - `defenseOverlayColor(tile: Tile, choke: number): [r, g, b, a] | null` (pure, tested)
  - the overlay itself, registered under the label "Defense".

- [ ] **Step 1: Failing tests** for the colour rules:
  - elevation 2 or more on player land → green;
  - forest → teal;
  - choke 0.6 or more → amber, which wins over the other two;
  - tiles of other civs → null.
- [ ] **Steps 2–5:** Run it (FAIL), follow the `add-3d-overlay` skill, run it (PASS), report with a capture.

### Task 2.6 (Agent F): Tooltips and docs

**Files:** `src/ui/terrainCombatTips.ts`, one call site in the unit inspector (`src/ui/modals.ts` or `hud.ts`, whichever renders the unit card; that file belongs to this agent alone in Phase 2), `docs/features/terrain-combat.md`; test `src/__tests__/terrainCombatTips.test.ts`

**Interfaces — Produces:** `describeTerrainCombat(mods: TerrainCombatMods, speedMult: number): string[]`

- [ ] **Step 1: Failing tests:**
  - `{1.3, 1, 2}` gives "On high ground: +30% attack, +2 range";
  - a damage-taken multiplier of 0.75 gives "In cover: takes 25% less damage";
  - 1.25 gives "Exposed on a bridge: takes 25% more damage";
  - a speed of 0.6 gives "Slowed by forest";
  - all-neutral mods give `[]`;
  - no line contains "Mult".
- [ ] **Steps 2–5:** Run it (FAIL), implement plus the call site plus the feature doc, run it (PASS), report.

### Task 2.7 (lead): Wiring, verification and landing

- [ ] **Step 1: Failing integration test** in `src/__tests__/terrainCombatIntegration.test.ts`. Two identical archer duels, one with the attacker on elevation 3 and one on elevation 0. Expect the high-ground archer to kill its target in fewer realtime seconds.
- [ ] **Step 2: Wire `units.ts`**
  - Apply `terrainCombatMods` at every `damageUnit` call made by a combat unit.
  - Add `rangeBonus` to the attack range checks (for example `bestD <= 5.0` for warships, and the archer, ranger and siege equivalents).
  - Multiply the speed inside `moveUnit` by `terrainSpeedMult` for land moves.
  - Call `invalidateChokepoints` from the terraform and structure place/remove paths in `engine.ts`.
- [ ] **Step 3:** Run it. Expected: PASS. Then run `npm run check`. Expected: PASS.
- [ ] **Step 4:** Run the `perf-profile` skill on a big battle (`triggerTrialInvasion(w, 'titan_siege')`). Sim cost per frame must not rise more than 5% from the Phase 1 baseline.
- [ ] **Step 5:** Playtest on port 5190: raise a hill with the terraform brush, put archers on it, trigger a warband, and check the tooltip and the Defense overlay. Then land with the `land-change` skill. Commit message: "The land now matters in battle: high ground, forests, bridges and narrow passes change who wins, with a Defense map to plan by".

---

## Phase 3: Battle Effects in 3D

### Design (values to use)

- **Finding to confirm first.** Combat effects (`ctx.effects`, `EffectType` 'projectile', 'spark', 'shockwave', 'banner_pulse', 'fire_breath', 'steam') appear to be drawn only by the legacy 2D `src/render/sprites.ts:2478`. No file under `src/render3d/` reads `state.effects`. So the 3D game likely shows no combat effects at all. Task 3.0 confirms this in the browser before any work.
- **Projectile kinds.** Add `projectileKind?: 'arrow' | 'bolt' | 'stone' | 'shell' | 'spell' | 'cannonball'` to `VisualEffect`. Archer and ranger use arrow; siege uses stone, or shell in Age III; warship uses cannonball; mage uses spell; airship uses bolt.
  - Arc apex as a fraction of the shot's length: arrow 0.25, stone 0.45, shell 0.35, cannonball 0.15, bolt 0, spell 0.1.
  - Archers fire volleys of 3 arrows with ±0.25-tile spread.
- **Impacts.**
  - stone, shell and cannonball: a dust burst of 10 particles and a ground ring;
  - arrow: 2 small sparks;
  - spell: a violet flash in the arcane emissive band (`aEmis > 4.5`, `materials.ts`);
  - musketeer and rifleman shots (Age II and later, look by id): a white smoke puff at the shooter that lasts 1.2 s.
- **Budget.** At most `MAX_BATTLE_FX = 160` live effects in the renderer. The oldest are dropped first. The sim's effects cap at `engine.ts:2746` rises from 90 to 160.
  - All primitives come from a fixed pool of instanced meshes (one InstancedMesh per primitive kind, with a fixed max count). That means no per-effect allocation.
  - Effects past `farOnly()` range are skipped.
- **Building damage.** Hp buckets: 0 means above 66%, 1 means 33–66%, 2 means below 33%.
  - Bucket 1: vertex colours ×0.8 with a scorch tint `#3a2a20` at 25%.
  - Bucket 2: ×0.6 with scorch at 45%, plus a thin smoke column made with the existing smoke system (`src/render3d/smoke.ts`).
  - A chunk rebuilds only when a tile changes bucket, never on every hp change.
- **Unit badges** for combat units only, camera-facing and instanced:
  - a health bar, shown only when `hp < maxHp` or the unit is selected (green above 60%, amber 30–60%, red below 30%);
  - rank chevrons, 1 or 2, from `getUnitVeterancyRank(u.xp)`;
  - a selection ring on the ground under each selected unit.
- **Night.** At night, muzzle flashes, spell flashes and siege impacts add short ground light pools (0.25 s), the way `headlightPools.ts` does.

### Task 3.0 (lead): Confirm the gap, then write the contract

- [ ] **Step 1:** Playtest on port 5190. Run `__isoDebug.loadShowcase()`, then trigger a warband invasion. Look at a battle. Record whether any projectile, spark or shockwave is drawn in 3D. If effects *are* drawn somewhere this plan missed, stop and revise Phase 3 with the user.
- [ ] **Step 2:** In `src/types.ts`, add `export type ProjectileKind = 'arrow' | 'bolt' | 'stone' | 'shell' | 'spell' | 'cannonball';` and `projectileKind?: ProjectileKind` on `VisualEffect`.
- [ ] **Step 3:** Create `src/render3d/fx/battleLayers.ts`:

```ts
export interface BattleFxLayer {
  update(state: WorldStateView, timeSec: number, nightFactor: number, camX: number, camZ: number, cullR: number): void;
  invalidate(): void;
  dispose(): void;
}
export function createBattleLayers(root: THREE.Object3D, scene: THREE.Scene): BattleFxLayer[]; // imports the four stubs below
```

- [ ] **Step 4:** Register the layers in `src/render3d/dynamic3d.ts` next to `IncidentFx`: create them at line ~174, update at ~362, invalidate at ~319 and dispose at ~424. (`WorldStateView` is whatever type `IncidentFx.update` already takes.)
- [ ] **Step 5:** Create stub classes that do nothing: `ProjectileFx` (`fx/projectileFx.ts`), `ImpactFx` (`fx/impactFx.ts`), `UnitBadges` (`dynamic/unitBadges.ts`), `BattleLight` (`fx/battleLight.ts`). Create the empty pure module `fx/battleFxLogic.ts`.
- [ ] **Step 6:** `npx tsc --noEmit` must pass. Commit: "Battle effects: renderer hooks (nothing drawn yet)".

### Task 3.1 (Agent A): Effect logic (pure)

**Files:** `src/render3d/fx/battleFxLogic.ts`; test `src/__tests__/battleFxLogic.test.ts`

**Interfaces — Produces:**
- `MAX_BATTLE_FX = 160`
- `ARC_APEX: Record<ProjectileKind, number>`
- `projectilePoint(fx: VisualEffect, t01: number): { x: number; y: number; h: number }` (tile coordinates plus height in tiles)
- `selectLiveFx(effects: readonly VisualEffect[], camX: number, camY: number, cullR: number): VisualEffect[]` (newest first, at most `MAX_BATTLE_FX`, culled by distance)
- `impactSpec(fx: VisualEffect): { dust: number; sparks: number; ring: boolean; flash: 'none' | 'arcane' | 'muzzle' }`

- [ ] **Step 1: Failing tests:**
  - `projectilePoint` at t = 0 is the start, at t = 1 is `(x2, y2)` with h = 0, and at t = 0.5 has `h = ARC_APEX.stone * length` for a stone;
  - a bolt is flat (h = 0 throughout);
  - **Review Focus 5:** 400 effects give 160 back, the newest are kept, and calling it 1000 times allocates no growing arrays (reuse one scratch array; assert the same array identity across calls);
  - effects beyond `cullR` are dropped;
  - an effect with no `projectileKind` is treated as an arrow when it has `x2` and is impact-only otherwise.
- [ ] **Steps 2–5:** Run it (FAIL), implement, run it (PASS), report.

### Task 3.2 (Agent B): Projectiles in flight

**Files:** `src/render3d/fx/projectileFx.ts`; test `src/__tests__/projectileFx.test.ts`

**Interfaces:**
- Consumes: `projectilePoint` and `selectLiveFx` (Task 3.1), `BattleFxLayer`.
- Produces: `class ProjectileFx implements BattleFxLayer`, and `projectileYaw(fx: VisualEffect, t01: number): number` (pure; the heading along the arc, in world space).

- [ ] **Step 1: Failing tests:**
  - **Review Focus 5:** the yaw of a shot from (0,0) to (5,0) points along +x in world space, and stays correct for a camera rotated 90° (the sim→world mapping comes from `coords3d.ts`, so the yaw must not depend on the camera);
  - after `update()` with 3 effects, the instanced mesh count is 3;
  - after `dispose()`, the geometries are disposed.
- [ ] **Step 2:** Implement with one `InstancedMesh` per kind:
  - arrow: a thin shaft and a fletch, about 0.3 tiles long;
  - stone: a rough sphere;
  - cannonball and shell: small spheres;
  - bolt: a stretched shaft;
  - spell: a glowing octahedron in the arcane emissive band.

  Fixed capacity: `MAX_BATTLE_FX` per kind. Vertex colours only.
- [ ] **Steps 3–5:** Run it (PASS), report.

### Task 3.3 (Agent C): Impacts and smoke puffs

**Files:** `src/render3d/fx/impactFx.ts`; test `src/__tests__/impactFx.test.ts`

**Interfaces:**
- Consumes: `impactSpec` and `selectLiveFx` (Task 3.1).
- Produces: `class ImpactFx implements BattleFxLayer`. It draws:
  - dust and sparks at `(x2, y2)` (or `(x, y)` when the effect has no `x2`) during the last 35% of an effect's life;
  - an expanding ground ring for 'shockwave', and for stone, shell and cannonball impacts;
  - a rising banner glow for 'banner_pulse';
  - a fire cone for 'fire_breath';
  - steam puffs for 'steam';
  - muzzle smoke puffs.

- [ ] **Step 1: Failing tests:**
  - instance counts match `impactSpec` totals for a stone, an arrow and a spell;
  - a shockwave ring's scale grows monotonically with t;
  - particles are placed deterministically from `fxHash(id, slot)` (reuse the one in `incidentFxLogic.ts`);
  - nothing is drawn when the effect list is empty.
- [ ] **Steps 2–5:** Run it (FAIL), implement, run it (PASS), report.

### Task 3.4 (Agent D): Damaged buildings

**Files:** `src/render3d/buildings/damageTint.ts`, `src/render3d/buildings3d.ts` (the only Phase 3 agent touching it); test `src/__tests__/damageTint.test.ts`

**Interfaces — Produces:**
- `damageBucket(hp: number, maxHp: number): 0 | 1 | 2` (when `maxHp` is 0 or less, returns 0)
- `applyDamageTint(rgb: [number, number, number], bucket: 0 | 1 | 2): [number, number, number]`
- `buildings3d.ts` keeps a per-chunk signature of buckets and rebuilds a chunk only when a bucket changes. Multi-tile buildings use the primary tile's bucket for every tile they cover.

- [ ] **Step 1: Failing tests:**
  - the buckets at 100%, 50% and 10% are 0, 1 and 2;
  - `maxHp` 0 gives 0;
  - bucket 0 leaves the colour untouched;
  - bucket 2 is darker than bucket 1;
  - lowering a building's hp within one bucket marks no chunk dirty, and crossing a bucket marks exactly that building's chunk dirty;
  - a 2×2 building tints all four tiles the same.
- [ ] **Step 2:** Implement. For bucket 2, register a smoke column with `smoke.ts`, the same way burning buildings do.
- [ ] **Steps 3–5:** Run it plus `npx vitest run src/__tests__/perfBudget.test.ts` (PASS), report.

### Task 3.5 (Agent E): Health bars, rank chevrons and selection rings

**Files:** `src/render3d/dynamic/unitBadges.ts`; test `src/__tests__/unitBadges.test.ts`

**Interfaces:**
- Consumes: `getUnitVeterancyRank` (`constants.ts:8066`), `isCombatUnitRole`, and the current selection (the same source the squad-order UI uses: look it up in `src/ui/`).
- Produces:
  - `class UnitBadges implements BattleFxLayer`
  - `badgeFor(u: UnitAgent, selected: boolean): { bar: number | null; barColor: 'green' | 'amber' | 'red'; chevrons: 0 | 1 | 2; ring: boolean } | null`

- [ ] **Step 1: Failing tests:**
  - a civilian role gives null;
  - a full-hp, unselected soldier has `bar: null`;
  - at 50% hp the bar is amber;
  - at 20% it is red;
  - selected shows the ring and the bar even at full hp;
  - xp 120 gives 2 chevrons;
  - a dead unit (hp 0) gives null.
- [ ] **Step 2:** Implement. Draw the bar and the chevrons as camera-facing instanced quads above the head (pedestrians are 1.18×, troops about 1.45×, so place them at about 0.06 tiles over the model top). Draw the ring as a flat instanced disc on the ground. Use `detail()` range so badges vanish when zoomed far out.
- [ ] **Steps 3–5:** Run it (PASS), report with a capture.

### Task 3.6 (Agent F): Night battle light and the perf guard

**Files:** `src/render3d/fx/battleLight.ts`, `src/__tests__/perfBudget.test.ts` (adds a battle scenario); test `src/__tests__/battleLight.test.ts`

**Interfaces — Produces:** `class BattleLight implements BattleFxLayer`, and `flashIntensity(fx: VisualEffect, nightFactor: number, t01: number): number` (0 by day, peaks at the shot's start or impact, gone after 0.25 s).

- [ ] **Step 1: Failing tests:**
  - `flashIntensity` is 0 when `nightFactor` is 0;
  - it is above 0 at night right after the shot;
  - it is 0 after 0.25 s;
  - arrows give no flash.
  - In the perf budget, a scene with 160 live effects plus 60 badged units stays inside the existing triangle and draw-call budget.
- [ ] **Steps 2–5:** Run it (FAIL), implement pooled ground light quads in the same style as `headlightPools.ts`, run both tests (PASS), report.

### Task 3.7 (lead): Wiring, verification and landing

- [ ] **Step 1: Wire `units.ts`**
  - At each `spawnEffect({ type: 'projectile', ... })`, set `projectileKind` from the shooter's role and age (see the Design).
  - Make archers and rangers spawn 3 effects with ±0.25-tile spread.
  - Add a muzzle-smoke impact effect for musketeer and rifleman looks.
  - Raise the effects cap at `engine.ts:2746` to 160.
- [ ] **Step 2:** `npm run check`. Expected: PASS.
- [ ] **Step 3:** Run the `art-review` skill: captures of a day battle, a night battle, a siege on a burning district, and a selected squad. Run the `perf-profile` skill on a `titan_siege` trial: frame time within 5% of the Phase 2 baseline.
- [ ] **Step 4:** Land with the `land-change` skill. Commit message: "Battles are now visible: arrows and stones fly, impacts kick up dust, damaged buildings darken and smoke, and units show health and rank". Then run the `write-handover` skill to close the wave.

---

## Agent roster at a glance

| Phase | A | B | C | D | E | F |
|---|---|---|---|---|---|---|
| 1 War economy | Conscription (`workforce.ts`) | Weariness (`happiness.ts`, `peaceOffers.ts`) | Armory supply | Siege fires and repairs | News and War Memorial (`constants.ts`, `newsTicker.ts`) | City Hall War card (`modals.ts`) |
| 2 Terrain combat | Combat modifiers | Movement | Chokepoints and cache | AI tactics (`civAi.ts`, `warfare.ts`) | Defense overlay | Tooltips and docs (unit card file) |
| 3 Battle effects | Effect logic | Projectiles | Impacts | Damaged buildings (`buildings3d.ts`) | Health bars, chevrons and rings | Night light and perf guard (`perfBudget.test.ts`) |

The lead alone touches `src/types.ts`, `src/sim/engine.ts`, `src/sim/units.ts` and `src/render3d/dynamic3d.ts`, and makes every commit.
