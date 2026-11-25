# City life: birds, boats, trains, construction, parks

## What was built
- **Gulls** (`src/render3d/dynamic/birds.ts`): up to 7 flocks of 4-8 birds circle coastal water (flock centres are water tiles near land, picked once per tiles array). Three InstancedMeshes (wings up / glide / wings down) with no shader work, so the cost is 3 draw calls. Birds roost (hide) at night (`roostNight` 0.62).
- **Sailboats and kayaks** (`dynamic/boats.ts`): 6 sailboats in open water and 5 kayaks near shore wander slowly. Each steers away from non-navigable water using `isNavigableWaterForVessel`, which is now exported from `transit.ts`. They respawn if they end up on invalid water. Each boat emits a small wake through the shared WakePool. 2 draw calls.
- **Shared helper** `dynamic/lifeGeo.ts`: a small vertex-coloured geometry builder, a Lambert material, and an RNG. Nothing is emissive.
- **Trains**: no new code. The showcase already runs el_rail trains (3 locos + 6 coaches) through `transit.ts`. Freight appears only when a freight line or unit exists.
- **Construction**: `constructionSite()` (kit.ts) already draws scaffolding, a frame, cladding by progress, and a tower crane for tall targets. buildings3d.ts now adds a small tower crane to low-rise sites too. The finished building appears when the chunk rebuilds.
- **Parks** (`buildings3d.ts` `buildParkFurniture`): a perimeter loop path joins the cross walkways. Every park gets a playground (sandpit, swing set, slide, bucket) and a flower bed with a picnic table. The four centrepiece variants stay (fountain, bandstand, pond, obelisk), with benches and lamps. Small props use `detail()`, so they drop out at far zoom.

## Tuning
- `BIRD_CFG` in birds.ts: flock count, birds per flock, altitude, radius, scale, roost threshold.
- `BOAT_CFG` in boats.ts: boat counts, speeds, `scale`, and the spawn centre and radius (`centreX`, `centreZ`, `nearCentre`).
- Wake size and intensity are set inline in `BoatFleet.update`.

## Files
birds.ts, boats.ts, lifeGeo.ts (new), transit.ts (one export), dynamic3d.ts (hook lines), buildings3d.ts (park and construction paths), `src/__tests__/cityLife.test.ts`.

## Cost
stats3D draw calls rise by about 5 (3 gull poses, 2 boat types). Triangles rise by under 3k (about 45 gulls and 11 boats). Wakes add up to 11 entries to the existing pool (128 cap).

## Known gaps
- Boats do not avoid ferries or each other.
- Gulls ignore the terrain beneath them and fly fixed circles around drifting centres.
- The boat spawn area is biased toward the showcase bay; other maps use the same centre.
- Sailboat sails do not follow the wind.
- Construction is not animated per frame. It shows stages as `buildProgress` rises and the chunk rebuilds.
