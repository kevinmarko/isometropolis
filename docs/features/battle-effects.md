# Battle effects

Fights now look like fights. Archers loose volleys of arrows, siege engines throw stones and shells, mages cast bolts, warships fire cannonballs, impacts kick up dust, and a building that has taken hits looks battered.

Plan: `docs/superpowers/plans/2026-12-20-war-economy-terrain-combat-battle-fx.md` (Phase 3). Phase 1 is `war-economy.md`, Phase 2 is `terrain-combat.md`.

## What the player sees

- **Shots in flight.** Each shot is a small 3D object that follows an arc from the shooter to the target. Archers and rangers fire a volley of 3 arrows, slightly spread. Siege engines throw a stone (a shell from Age III looks on), mages cast a spell, airships fire bolts and warships fire cannonballs. Arrows and bolts end in a couple of sparks.
- **Impacts.** A stone, shell or cannonball landing kicks up a puff of dust and a ground ring. A spell ends in a purple flash. A melee hit throws three sparks. A shockwave (a sapper blast, a siege landing) draws a ring on the ground.
- **Rifle smoke.** Only Age IV rail-rifle troops leave a pale puff of vapour at the muzzle. Earlier armies have no powder, so they have no smoke.
- **Night glow.** After dark, muzzle flashes and landing shells light a pool of the ground around them. Muzzle flashes last a quarter second. A landing's glow pops up the moment the shot arrives and fades over 0.4 s, so the dust ring is still spreading after the light has gone. Pools that overlap share one brightness budget, so six shells on one spot are as bright as about one and a bit, not a floodlight.
- **Kills land with the shot.** A unit killed by an arrow, shell or spell stays standing, with its bar at the health it had before the blow, until that shot touches down, and then it is gone. It no longer vanishes while the arrow is still in the air. What the kill is worth (a boss's gold, faith, SLAYN! label, chronicle line and relic, a raider's gold) arrives on that same frame, not while the arrow is still flying.
- **Battered buildings.** A building below two thirds health turns browner and darker, and below one third much more so. Repair brings the colour back. A building that is on fire still smokes, as before.
- **Buildings change when the shell lands.** A building hit by a shell, stone or cannonball keeps looking as it did while the shot is in the air. It darkens, catches fire or falls to rubble as the shot touches down, not up to 0.4 s before it. During a long barrage the look is never more than half a second behind.

## How it works

| Piece | File | Rule |
|---|---|---|
| Which effects, and where | `render3d/fx/battleFxLogic.ts` (pure) | Layers draw effects flagged `battle: true`, plus every `projectile`. Newest first, at most 160, only inside the cull radius. A shot's position along its arc is `h = 4 * apex * length * t * (1 - t)`. A shot's life is its flight plus its landing (see "Flight, then landing" below). |
| Shots | `render3d/fx/projectileFx.ts` | One InstancedMesh per kind (arrow, stone, shell, cannonball, bolt, spell), tilted along the arc. They share the vehicle material (acquire/release), so no new shader. |
| Impacts | `render3d/fx/impactFx.ts` | Two batches of billboards and ground rings: alpha (dust, steam, smoke) and additive (sparks, flashes). Ground height comes from the relief-lifted surface, so a hit on a hill does not sink. |
| Night light | `render3d/fx/battleLight.ts` | Up to 64 additive ground pools, brightest first. Impact light ramps up in the last 0.25 s because effects are deleted the moment they expire. |
| Damage tint | `render3d/buildings/damageTint.ts`, `render3d/buildings3d.ts` | The worst damage bucket over a building's footprint tints its vertices. Bucket 1: x0.8 and 25% brown. Bucket 2: x0.6 and 45% brown. Glowing vertices, building sites and ruins are skipped. |
| Rebuild only when it matters | `sim/war/damageBucket.ts`, `render3d/renderer3d.ts` | A chunk's signature includes the bucket, and the sim calls `markTileDirty` only when a hit or a repair crosses a bucket line (above 2/3, 1/3 to 2/3, at most 1/3). Chip damage inside a bucket costs nothing. |
| Where effects come from | `sim/units.ts` | `spawnBattleEffect` flags combat effects. `shotKindFor` picks the kind. `spawnArrowVolley` makes the 3-arrow volley. `damageUnit` returns the hit points it took off, and a ranged shot carries them as `hit` (see "The health bar waits for the shot"). `hurtStructureTile` applies siege damage and marks the tile dirty on a bucket change. A ranged shot at a building carries `structHit` (see "A building changes when the shell lands"). |
| Cap | `sim/engine.ts` | `MAX_VISUAL_EFFECTS = 160` live effects; the oldest is dropped first. |

## Two renderers, one rule

The 2D overlay in `render/sprites.ts` is drawn on top of the 3D scene and already drew flat versions of some of this: streaks for projectiles, discs for sparks and ellipses for shockwaves. It also already draws unit health bars, rank stars, the invasion-leader crown, the supply marker and the selection ring. So:

- When the camera is zoomed in (zoom 0.65 or more, the same switch as `farLod`), the 2D overlay **skips** every projectile and battle-flagged effect, because the 3D layers draw them (`drawnBy3D` in `battleFxLogic.ts`). `battleFxLogic.test.ts` pins the threshold to `BLDG_LOD_ZOOM`.
- Zoomed out, the 3D layers draw nothing and the flat 2D versions return.
- Health bars, rank and selection are left to the 2D overlay. A 3D copy was built and then removed, because the two showed side by side as doubled bars.

## Cost

With 160 live effects at night: 9 draw calls, about 6.7k triangles, about 1 ms of CPU a frame (`perfBudget.test.ts`, "battle effect layers stay inside their budget": ceilings of 14 draws and 10k triangles, or 28k when all 160 are the heaviest kind). With no fighting, each layer returns before touching a GPU buffer.

## Flight, then landing

A projectile is one effect in `state.effects`, and the sim deletes it the moment its timer runs out, so the landing (dust, ring, ground light) has to live inside the shot's own life. The rules are in `sim/war/shotTiming.ts` (pure, so the sim and the renderers share them; sim code never imports the renderer):

- The sim adds `LANDING_SEC[kind]` to the flight time it chose (`spawnBattleEffect` in `sim/units.ts`), so a shot flies exactly as long as before and the landing plays after it arrives: 0.12 s for arrows and bolts, about 0.3 s for spells, 0.5 s for stones, shells and cannonballs.
- `flightEnd(fx)` is the progress through the life at which the shot touches down. `projectileFx.ts` flies the shot over `[0, flightEnd]` and hides it after; `impactFx.ts` and `battleLight.ts` play the landing over `[flightEnd, 1]`.
- An effect whose timer is above its `maxTimer` has not begun yet (`hasStarted`). The siege shockwave is spawned that way so its ring starts when the shell lands instead of while the shell is still in the air. `selectLiveFx` and the 2D overlay both skip an effect that has not begun.

Before this split the landing was the last 35% of the same life, so it started while the shot was still flying and was cut off the moment the shot touched down: a heavy impact lasted about 0.12 s.

## The health bar waits for the shot

The sim takes a hit's hit points off the moment a shot is **fired**, and the shot then flies for 0.26 to 0.42 s. A bar that read `u.hp` directly dropped before the arrow or shell arrived, and the hit looked like it came from nowhere.

The fix is display only. A shot at a unit carries what its hit took: `VisualEffect.hit = { unitId, hp }` (type `ShotHit` in `types.ts`). The sim sets it at every ranged site in `sim/units.ts` from what `damageUnit` returns: archer and ranger volleys, mages, siege engines, airships, warships, raiders, and the citadel, sea fort and arcane tower volleys. On the render side:

- `pendingHitHp(effects)` (in `sim/war/hitHold.ts`, re-exported by `battleFxLogic.ts`) adds up, per unit, the hits whose shot has not touched down yet. "Touched down" is `flightEnd(fx)` from `shotTiming.ts`, so the bar drops on the same frame `projectileFx` stops drawing the shot and `impactFx` starts its landing.
- `shownHp(hp, maxHp, held)` is the unit's hit points plus what is held back, never above `maxHp`.
- `drawUnitCombatHud` in `render/sprites.ts` draws `shownHp`, and uses it to decide whether a bar shows at all and where the rank star sits, so a full-health soldier gets its bar the moment the arrow lands.

Things worth knowing before you change it:

- Nothing in the sim reads `hit`. Damage, kills, XP and balance are exactly what they were; only the bar is late.
- An arrow volley has three arrows but one hit, so only the first arrow carries it. Otherwise the bar would be held back three times.
- A melee hit has no flight, so it carries nothing and its bar drops with the spark.
- The record is the damage dealt, not the change in hit points. Combat units also regenerate 1.4 hp/s, so the two differ by a fraction of a point (`battleEffectsSim.test.ts` rounds for that).
- If the 160-effect cap drops a shot that is still in the air, its hit shows early. That is the old behaviour, so it only degrades, never breaks.

## A unit killed by a shot stays until the shot lands

The same lead, worse: the sim removes a unit with no hit points left in the same step it fires the lethal shot (`ctx.units = alive` at the end of `stepUnitsRealtime`), so a killed unit vanished up to 0.42 s before the arrow or shell reached it.

The fix keeps the sim exactly as it was and adds a display-only list. `WorldState.dyingUnits` (optional `WorldContext.dyingUnits`, never saved, cleared on load) holds units the sim has already removed:

- In the removal step of `stepUnitsRealtime`, a dead unit joins `dyingUnits` when `stillDying(u, pendingHitHp(effects))` is true: it has no hit points, and the shots still in the air at it would have taken some (`shownHp > 0`). Its `state` is set to `idle` so it does not walk in place while the shot arrives. Each step the list drops units whose shot has landed.
- It is out of `ctx.units` at once, so nothing targets it, it counts for no population (`recalculatePopAndCap` runs as before), and its pay-out (gold, faith, relic drop, boss bounty) waits for the body to go (see "What a kill is worth waits for the body" below). Combat, XP and balance did not change.
- A unit a sword blow finished is not dying: with 20 hp, a 10 point arrow in the air and then a 60 point blow, `shownHp` is still below 0, so it goes at once. The unit stays only while the shots in the air are what killed it.
- The renderers draw `state.units` and then `state.dyingUnits`, asking the same `stillDying` each frame, so a stale entry never shows after touchdown: `render3d/dynamic/pedestrians.ts` for every unit it owns (soldiers, archers, cavalry, mages, siege, warships, monsters, civilians), `render3d/dynamic/transit.ts` for airships and other vehicles, and `render/sprites.ts` for the health bar (`shownHp`, so it shows the health from before the blow).

Things worth knowing before you change it:

- Nothing in the sim reads `dyingUnits` back, which is what keeps this safe. The old idea, keeping the corpse in `ctx.units`, would have meant every scan of `ctx.units` (targeting, pop counts, supply, patrols) learning about a unit that is dead but still there.
- The end of the hold is the same frame the shot's landing starts, so the body disappears as the dust, sparks or ring appear.
- The 160-effect cap can drop a shot that is still in the air. Then `stillDying` is false and the unit goes early, which is the old behaviour, so it only degrades.
- The `minimap`, `followCam` and the other `state.units` readers do not see a dying unit. That is deliberate: it is gone for every purpose except the picture of it falling.

## What a kill is worth waits for the body

The unit hold above kept the body on screen until the shot landed, but the bounty was still paid in the step the shot was fired. A mythic boss's gold, lore and faith, its SLAYN! label, its "was vanquished" chronicle line and its champion relic all arrived while the dragon was still standing and the arrow was still in the air. The same went for an invasion leader's reward and a raider's 8 gold and 4 faith.

`payOutKill` (in `sim/units.ts`) now holds all of it for the body. The removal step asks `deathLandIn(u, effects)` (in `sim/war/hitHold.ts`) how long until `stillDying` turns false, and queues the pay-out with `WorldState.runLater(landIn, ...)`, the same deferred queue the capture and chronicle delays use. It counts down on the clock that counts the shots' own timers (inside `stepRealtime` while running, `stepVisualEffectsRealtime` while paused), so the pay-out arrives on the same step the body goes, never a step after.

- **The body goes when the hit that takes the last hit point lands, not when the last shot does.** Two arrows fired together at a unit the nearer one kills see the body go with the nearer one, so the bounty comes then. `deathLandIn` walks the shots in order of arrival and stops when the shown hit points reach zero, exactly as `stillDying` does.
- **The `1e-9` allowance is deliberate.** `pendingHitHp` counts a shot as landed when it is within `1e-9` of its touchdown. The wait carries the same allowance, because without it floating-point rounding makes the pay-out arrive one step after the body at some frame rates (a test fails if it is removed).
- **A kill with no shot in the air pays at once.** A sword blow, a shot that already landed, and a context without `runLater` all give 0 seconds, so they behave exactly as before.
- **A unit is collected once.** It leaves `ctx.units` in the same step, so a second shot cannot pay it twice. A boss that burned to death (lava, plague) has no shot in the air: its "perished in natural hazards" line is written at once and no spoils are paid.
- **The avatar's slot is cleared at once.** That is bookkeeping nobody sees, and a new avatar must not wait for a shell.
- **A save never loses it.** `serialize()` flushes the queue first, so a save during the fraction of a second a bounty waits still pays it, and the loaded world does not pay it again.
- **Order.** The queue delivers in the order things were queued. Two kills in one step with different flight times (a shell and an arrow) are paid in that order, so the quicker one can wait up to 0.42 s behind the slower. It is never early.

**The killer's experience waits too.** What a blow is worth to the unit that struck it (combat XP, and the rank-up it can bring: gold stars, 15% more hit points, a quarter of them healed, a harder hit) used to be taken in the step the shot was fired. `grantCombatXp` in `sim/units/combat.ts` now takes the shot's landing delay (`spawnBattleEffect` returns it; `spawnArrowVolley` returns the first arrow's) and applies the XP then, so the stars and the bigger health bar arrive with the hit, on the step the body goes or the building changes. A sword blow or a shockwave hits at once and still pays at once; so does a context with no `runLater`. What a blow is worth (35 for a kill, 15 for a hit, ...) is fixed when it is struck; only its arrival waits. A shooter that dies while its arrow is in the air is not promoted (healing it would bring a dead unit back). Two details that each have a test:

- **A hair of allowance.** The wait is the shot's flight minus `1e-9`, like `deathLandIn`: a shot counts as landed a hair before its timer runs out, and a delay that rounds to 1e-17 above zero would promote the shooter one step late.
- **Its own lane.** The deferred queue is strictly first-in-first-out, so a slow siege shell's XP at the head would hold back the bounty of an arrow that lands sooner (the bounty would arrive after the body went). XP goes in a second lane, `runLater(delay, run, { independent: true })`: it neither waits for nor holds back the other results. Both lanes are flushed on save and cleared on load.

The unit's population count is still taken at once (`recalculatePopAndCap`), on purpose, so that nothing else in the sim sees a unit that is already dead. Tests: `unitDeathPayoutTiming`, `killerXpTiming`.

## A building changes when the shell lands

The same lead for buildings, with more to show for it. When a shell is fired the sim rewrites the tile at once: hit points (and so the damage tint), maybe a fire (`maybeStartSiegeFire` starts a `CityIncident`), and for a lethal hit the tile becomes ruins and a chronicle line is written. A building is not drawn per frame like a unit. It is baked into a merged chunk mesh that is rebuilt when a tile is marked dirty, so the old "show the hp from before" trick does not work (a ruined tile has no hp to show). The fix keeps the picture that is already on screen instead.

- **The shot says what it hits.** Every ranged shot at a building carries `VisualEffect.structHit = { x, y, ox, oy }` (type `ShotAtBuilding`): the tile hit and the origin tile the building is drawn from, because a siege engine hits the nearest footprint tile and a big building can span chunks. It is set at the five ranged sites in `sim/units.ts` (`shotAtBuilding`). A sapper blast or a melee hit has no flight, so it carries nothing and the building changes with the blast.
- **`pendingBuildingHits(effects)`** (in `sim/war/hitHold.ts`) lists the tiles that have a shot in the air, both the tile hit and the origin. "Landed" is the same `flightEnd` test the unit bars use, so the building changes on the frame the impact starts.
- **The chunk keeps its old picture.** `ChunkShotHold` (same file, pure bookkeeping) freezes the signature a chunk was built with while a shot is in the air at one of its buildings. `computeChunkSignature` in `render3d/renderer3d.ts` returns that frozen signature for a held chunk (`setHeldChunkSigs`), so the dirty-tile scan, the round-robin scan and the rebuild queue all see "no change" and leave the meshes alone. `Renderer3D.stepShotHolds` runs once a frame at the start of `syncChunks`; when a shot lands the chunk goes to the front of the rebuild queue, so the new look appears a frame or two after the impact starts, under the dust.
- **A barrage is never frozen.** A hold lasts at most `MAX_BUILDING_HOLD_SEC` (0.5 s) even with more shots still flying, and the chunk cannot be held again for `BUILDING_REHOLD_GAP_SEC` (0.5 s). A siege train firing every few tenths of a second would otherwise keep a building looking untouched until the guns stopped, which would be worse than the bug. In a barrage the look is at most half a second behind and still moves.
- **Flames wait too.** `FreshFireHold` (same file) is used by `IncidentFx`: a fire incident first seen while a shot is in the air at its building is hidden until the shot lands (or 0.5 s). A fire that was already burning is not hidden when another shell arrives.
- **Rubble smoke and the collapse burst wait.** `DecayFx` skips a ruin whose building has a shot in the air, and leaves a burning building's "just collapsed" record for after the landing.

Things worth knowing before you change it:

- Nothing in the sim reads `structHit`. Damage, fires, repairs, XP and the chronicle are exactly what they were, and the news line "Fire at ..." still appears at fire time.
- A chunk that is rebuilt for another reason (a forced rebuild, a new world) is released first, so a hold never swallows that rebuild.
- The hold keeps whatever else was waiting in that chunk for the same fraction of a second. That is the price of holding by chunk, and the 0.5 s cap bounds it.
- If the 160-effect cap drops a shot that is still in the air, its building changes early. That is the old behaviour, so it only degrades.
- The hold timer uses the render clock (`opts.timeSec`), so a paused sim with a shell frozen in the air releases the chunk after 0.5 s.


### The BREACH! ring waits for the shell too

A wall or gate hit by a ranged shot falls in the sim at the moment the shot is fired, so the "BREACH!" ring and label used to start while the shell was still flying. `handleStructureDefeatedInCombat` now takes `landIn`, the seconds until the shot touches down (`flightSecOf` in `sim/war/shotTiming.ts`; `spawnBattleEffect` returns it), and spawns the ring with a timer that many seconds above its `maxTimer`, the same "not begun yet" trick the siege shockwave uses (`hasStarted`). A sapper's blast or a monster's blow has no flight (0), so its ring starts at once.

The chronicle line waits too, and so does the faith a capture earns. `WorldState.addChronicleLater(delaySec, text, severity, focusTile)` and `addFaithLater(delaySec, amount)` queue a result, and `stepDeferredResults(dt)` delivers it, on the same clock that counts effect timers down (inside `stepRealtime` while running, `stepVisualEffectsRealtime` while paused), so a line and its faith arrive on the frame their ring begins. Results come out in the order they were queued. The three results a shot can cause in `handleStructureDefeatedInCombat` use it (wall or gate breached, city captured with its `ANNEXED!` label and +25 faith, wonder captured with its `WONDER CAPTURED!` label and +20 faith), and so does the vassalage the last capital's fall forces (`subjugateVassal(..., landIn)`: its `VASSAL!` label, line and +20 faith). `WorldContext.addChronicleLater` / `addFaithLater` are optional: a context without them acts at once, so a result is never lost. The queue is not saved, but `serialize()` flushes it first (`flushDeferredResults`), so a save during the half second a reward waits still pays it, and a line is not lost either. Faith still only goes to the player (a rival's capture earns nothing, now or later). The siege-fire news line is built once per macro tick and is left as it was. Territory ownership waits too, for a city or wonder taken by a ranged shot. `holdCaptureUntilLanding` (in `sim/warfare.ts`) is the one place the sim holds back a real result and not just a picture or a number: when a shell has decided that a town hall or wonder falls, the whole capture (the new owner, the neighbourhood, the civ's city lists, a capitulation or an elimination) replays through `WorldState.runLater(landIn, ...)` as if the shot had just landed, so the border and the owner colours change on the frame the shell touches down, never while it is in the air. Melee, sapper and monster captures have no flight and still happen at once, and a context without `runLater` captures at once too. Holding a result back needs four guards, each pinned by its own test: the tile is put back to positive hit points while it waits (otherwise the next macro tick sees a dead building), a second shot at a tile that is already waiting adds nothing, at landing the tile must still be the same structure under the same owner (a third civ may have taken it, or it may be razed), and `serialize()` flushes the queue first so a save mid-flight completes the conquest instead of losing it. The label, line and faith delays above remain as the fallback for a context that cannot defer. Not done: walls and gates have no owner change, so their ring and line are all there is to hold. Test: `breachRingTiming`.

## Tuning knobs

- `PROJECTILE_SCALE` in `projectileFx.ts` makes every shot bigger or smaller.
- `LANDING_SEC` in `sim/war/shotTiming.ts` sets how long each kind of landing lingers (dust, ring and flash all follow it).
- The `spec(strength, radius, ...)` lines at the top of `battleLight.ts` set each flash's brightness and size; `IMPACT_RISE_SEC` and `IMPACT_GLOW_SEC` set how fast a landing's light pops up and fades, and `CROWD_CAP` is the most light one spot can get however many pools overlap.
- The two tint steps in `damageTint.ts`.

## Fixed along the way

- `stepWarRepairs` used to repair only a building's primary tile, so a siege hit on any other footprint tile was never repaired. It now repairs every damaged footprint tile (`warSiegeDamage.test.ts`).

## Tests

`shotTiming` (flight and landing rules), `battleFxLogic` (including `pendingHitHp`, `shownHp` and `stillDying`), `projectileFx`, `impactFx`, `battleLight`, `damageTint` (pure maths and batch behaviour), `battleEffectsSim` (what combat spawns and flags, the hit each ranged shot carries, and a killed unit staying until its shot lands), `dyingUnitsRender` (the people and vehicle layers draw a casualty until touchdown and never a dead unit from `state.units`), `buildingShotHold` (a ranged shot names its building and the origin of a big one, a sapper blast names none, `pendingBuildingHits`, `ChunkShotHold` including the cap and the gap, `FreshFireHold`, and `computeChunkSignature` showing the old picture while held and the damage or ruins once released), `warSiegeDamage` (repairs and dirty marks) and the battle section of `perfBudget`.

## Still open

- Captures were taken headless (swiftshader), not on a real GPU. Check the look on a real screen.
- Impacts on a building land at ground level inside its footprint, so the base of a tall building can hide them.
- The hold is by chunk, so every building in a held chunk waits with the one that was hit, for at most half a second. Holding by building would need a per-tile override in the chunk builder.
- `CROWD_CAP` and the pool strengths were tuned from headless captures at night only; judge them on a real screen.
