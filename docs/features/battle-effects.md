# Battle effects

Fights now look like fights. Archers loose volleys of arrows, siege engines throw stones and shells, mages cast bolts, warships fire cannonballs, impacts kick up dust, and a building that has taken hits looks battered.

Plan: `docs/superpowers/plans/2026-12-20-war-economy-terrain-combat-battle-fx.md` (Phase 3). Phase 1 is `war-economy.md`, Phase 2 is `terrain-combat.md`.

## What the player sees

- **Shots in flight.** Each shot is a small 3D object that follows an arc from the shooter to the target. Archers and rangers fire a volley of 3 arrows, slightly spread. Siege engines throw a stone (a shell from Age III looks on), mages cast a spell, airships fire bolts and warships fire cannonballs. Arrows and bolts end in a couple of sparks.
- **Impacts.** A stone, shell or cannonball landing kicks up a puff of dust and a ground ring. A spell ends in a purple flash. A melee hit throws three sparks. A shockwave (a sapper blast, a siege landing) draws a ring on the ground.
- **Rifle smoke.** Only Age IV rail-rifle troops leave a pale puff of vapour at the muzzle. Earlier armies have no powder, so they have no smoke.
- **Night glow.** After dark, muzzle flashes and landing shells light a pool of the ground around them. Muzzle flashes last a quarter second; an impact's glow builds just before the shot lands.
- **Battered buildings.** A building below two thirds health turns browner and darker, and below one third much more so. Repair brings the colour back. A building that is on fire still smokes, as before.

## How it works

| Piece | File | Rule |
|---|---|---|
| Which effects, and where | `render3d/fx/battleFxLogic.ts` (pure) | Layers draw effects flagged `battle: true`, plus every `projectile`. Newest first, at most 160, only inside the cull radius. A shot's position along its arc is `h = 4 * apex * length * t * (1 - t)`. Impacts show in the last 35% of the effect's life. |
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

## Tuning knobs

- `PROJECTILE_SCALE` in `projectileFx.ts` makes every shot bigger or smaller.
- `IMPACT_LIFE_FRACTION` in `battleFxLogic.ts` sets how long an impact lingers.
- The `spec(strength, radius, ...)` lines at the top of `battleLight.ts` set each flash's brightness and size.
- The two tint steps in `damageTint.ts`.

## Fixed along the way

- `stepWarRepairs` used to repair only a building's primary tile, so a siege hit on any other footprint tile was never repaired. It now repairs every damaged footprint tile (`warSiegeDamage.test.ts`).

## Tests

`battleFxLogic`, `projectileFx`, `impactFx`, `battleLight`, `damageTint` (pure maths and batch behaviour), `battleEffectsSim` (what combat spawns and flags), `warSiegeDamage` (repairs and dirty marks) and the battle section of `perfBudget`.

## Still open

- Captures were taken headless (swiftshader), not on a real GPU. Check the look on a real screen.
- Impacts on a building land at ground level inside its footprint, so the base of a tall building can hide them.
- Night glow adds up. Six shells landing at once look like a floodlight; real sieges land one or two at a time, but it is the first number to turn down.
- An impact is visible for about 0.12 to 0.15 s, a short blink at 1x speed.
