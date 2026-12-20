# Battle effects

Fights now look like fights. Archers loose volleys of arrows, siege engines throw stones and shells, mages cast bolts, warships fire cannonballs, impacts kick up dust, and a building that has taken hits looks battered.

Plan: `docs/superpowers/plans/2026-12-20-war-economy-terrain-combat-battle-fx.md` (Phase 3). Phase 1 is `war-economy.md`, Phase 2 is `terrain-combat.md`.

## What the player sees

- **Shots in flight.** Each shot is a small 3D object that follows an arc from the shooter to the target. Archers and rangers fire a volley of 3 arrows, slightly spread. Siege engines throw a stone (a shell from Age III looks on), mages cast a spell, airships fire bolts and warships fire cannonballs. Arrows and bolts end in a couple of sparks.
- **Impacts.** A stone, shell or cannonball landing kicks up a puff of dust and a ground ring. A spell ends in a purple flash. A melee hit throws three sparks. A shockwave (a sapper blast, a siege landing) draws a ring on the ground.
- **Rifle smoke.** Only Age IV rail-rifle troops leave a pale puff of vapour at the muzzle. Earlier armies have no powder, so they have no smoke.
- **Night glow.** After dark, muzzle flashes and landing shells light a pool of the ground around them. Muzzle flashes last a quarter second. A landing's glow pops up the moment the shot arrives and fades over 0.4 s, so the dust ring is still spreading after the light has gone. Pools that overlap share one brightness budget, so six shells on one spot are as bright as about one and a bit, not a floodlight.
- **Battered buildings.** A building below two thirds health turns browner and darker, and below one third much more so. Repair brings the colour back. A building that is on fire still smokes, as before.

## How it works

| Piece | File | Rule |
|---|---|---|
| Which effects, and where | `render3d/fx/battleFxLogic.ts` (pure) | Layers draw effects flagged `battle: true`, plus every `projectile`. Newest first, at most 160, only inside the cull radius. A shot's position along its arc is `h = 4 * apex * length * t * (1 - t)`. A shot's life is its flight plus its landing (see "Flight, then landing" below). |
| Shots | `render3d/fx/projectileFx.ts` | One InstancedMesh per kind (arrow, stone, shell, cannonball, bolt, spell), tilted along the arc. They share the vehicle material (acquire/release), so no new shader. |
| Impacts | `render3d/fx/impactFx.ts` | Two batches of billboards and ground rings: alpha (dust, steam, smoke) and additive (sparks, flashes). Ground height comes from the relief-lifted surface, so a hit on a hill does not sink. |
| Night light | `render3d/fx/battleLight.ts` | Up to 64 additive ground pools, brightest first. Impact light ramps up in the last 0.25 s because effects are deleted the moment they expire. |
| Damage tint | `render3d/buildings/damageTint.ts`, `render3d/buildings3d.ts` | The worst damage bucket over a building's footprint tints its vertices. Bucket 1: x0.8 and 25% brown. Bucket 2: x0.6 and 45% brown. Glowing vertices, building sites and ruins are skipped. |
| Rebuild only when it matters | `sim/war/damageBucket.ts`, `render3d/renderer3d.ts` | A chunk's signature includes the bucket, and the sim calls `markTileDirty` only when a hit or a repair crosses a bucket line (above 2/3, 1/3 to 2/3, at most 1/3). Chip damage inside a bucket costs nothing. |
| Where effects come from | `sim/units.ts` | `spawnBattleEffect` flags combat effects. `shotKindFor` picks the kind. `spawnArrowVolley` makes the 3-arrow volley. `hurtStructureTile` applies siege damage and marks the tile dirty on a bucket change. |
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

## Tuning knobs

- `PROJECTILE_SCALE` in `projectileFx.ts` makes every shot bigger or smaller.
- `LANDING_SEC` in `sim/war/shotTiming.ts` sets how long each kind of landing lingers (dust, ring and flash all follow it).
- The `spec(strength, radius, ...)` lines at the top of `battleLight.ts` set each flash's brightness and size; `IMPACT_RISE_SEC` and `IMPACT_GLOW_SEC` set how fast a landing's light pops up and fades, and `CROWD_CAP` is the most light one spot can get however many pools overlap.
- The two tint steps in `damageTint.ts`.

## Fixed along the way

- `stepWarRepairs` used to repair only a building's primary tile, so a siege hit on any other footprint tile was never repaired. It now repairs every damaged footprint tile (`warSiegeDamage.test.ts`).

## Tests

`shotTiming` (flight and landing rules), `battleFxLogic`, `projectileFx`, `impactFx`, `battleLight`, `damageTint` (pure maths and batch behaviour), `battleEffectsSim` (what combat spawns and flags), `warSiegeDamage` (repairs and dirty marks) and the battle section of `perfBudget`.

## Still open

- Captures were taken headless (swiftshader), not on a real GPU. Check the look on a real screen.
- Impacts on a building land at ground level inside its footprint, so the base of a tall building can hide them.
- The damage a shot does is still applied when it is fired, so a health bar drops at the moment of firing and the shot lands one flight later (0.42 s for a siege shell). The impact now starts when the shot arrives, which is about 0.15 s later than it did when it started mid-flight, so the gap is slightly more noticeable.
- `CROWD_CAP` and the pool strengths were tuned from headless captures at night only; judge them on a real screen.
