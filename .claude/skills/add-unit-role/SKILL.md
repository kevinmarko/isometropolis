---
name: add-unit-role
description: Add a new moving unit or vehicle type (a new `UnitRole`) to Isometropolis so it is spawned, moves, is drawn in 3D, shows on the minimap, can be followed, saves and loads, and is tested. Use whenever the user asks to add or redesign a vehicle, bus, tram, train, ship, ferry, aircraft, truck, emergency responder, parade float, fleet or any other moving unit, even if they only describe how it looks or what it does.
---

# Add a unit role (vehicle / moving unit)

A `UnitRole` touches about 30 files in five areas: type and balance, spawning, per-frame behaviour, rendering, and tests. A role that moves in the sim but is missing from one render list is invisible, or counts as a citizen, or can be shot at. Pick the closest sibling and grep it everywhere (the grep is the source of truth; lists change):

```bash
grep -rn "'tour_bus'" src --include=*.ts | grep -v __tests__     # a line-bound road vehicle (tourism)
grep -rn "'fire_engine'" src --include=*.ts | grep -v __tests__  # a station-bound responder
grep -rn "'cruise_ship'" src --include=*.ts | grep -v __tests__  # a water vehicle with its own render pool
```

Siblings: bus / tram / tour_bus follow a `TransitLine`; fire_engine / police_car are dispatched by `sim/incidents.ts`; medic_cart / sanitation_truck / delivery_van patrol from a home building; cruise_ship / cargo_ship / ferry sail on water.

## 1. Type and classification (sim)

1. `src/types.ts` `UnitRole` union: add the id. Units are saved as plain objects, so a new role needs no save-format change; new per-unit fields go on `UnitAgent` as optional so old saves load.
2. `src/sim/constants.ts`: put a road service vehicle in `isMunicipalVehicleRole` (it feeds the citizen census in `engine.ts` ~4323, the "ignore for combat" scans in `units.ts` ~1402 and the plaza rule at `units.ts` ~411/470). Ships, trains and floats are not municipal, so list them explicitly instead.
3. `src/sim/civAi.ts` `isVehicleUnitRole`: add it, or it counts toward the villager cap and starves real citizens.
4. Make sure it is never a combat unit: do not add it to `isCombatUnitRole` (constants.ts). Check the explicit lists next to `isMunicipalVehicleRole` in `engine.ts` (agent census, ~4315) and `units.ts` (foe scan ~1400, sea-fort heal ~1890, drawbridge ~1530): water roles must be added by hand.

## 2. Spawn

Pick the sibling's pattern, all in `src/sim/civAi.ts` (inside the per-civ fleet step):
- **Home-building fleet**: `spawnFleetVehicle(role, homePred, cap)` (~7073). Cap it low. AI civs run it too: gate player-only things like `police_car` does.
- **Line-bound**: add the mode to `lineRoleForMode` (~7113); `fleetSize` comes from the `TransitLine`.
- **Special site** (cruise terminal, airport): a dedicated block like the `cruise_ship` spawn (~7335), found by `civStructTiles`, using `stat.<count>`. Put new counts in `citySystems.ts` stats / `tourism.ts` when the economy reads them.
- Hard unit cap is **260** (`ctx.units.length`); every spawn site must check it.
- Gate random hazards on `isCrisisEnabled(ctx, ...)` (`docs/features/crisis-toggles.md`).

## 3. Per-frame behaviour

`src/sim/units.ts` (`stepUnitsRealtime`, runs every frame; keep it allocation-free and throttle scans like `findStrayFire`):
- Add a branch in `stepServiceVehicles` (bus / tram / tour_bus ~2655) or a dedicated `step<Role>Unit` called near ~3046 (cruise ship, cargo ship, parade float, police, fire).
- Reuse `moveUnit(ctx, u, dt, speed, 'land' | 'water')` for pathing; road speed comes from the road style table, do not invent one.
- Emergency responders: add the role to `EmergencyRole` and `responderRoleFor` in `src/sim/incidents.ts` and use `stepEmergencyResponder`.
- Routing and load: `src/sim/trafficSolver.ts` (line mode switch ~1063, `streetRunning` ~1344) only if it is a new `TransitLine` mode. Economy and fares: `src/sim/transitEconomics.ts`. Tourism effects: `src/sim/tourism.ts`.
- Macro-tick rules (`stepWorldTick`) must stay cheap: scan slices of the map, not 65k tiles.
- Persistence: `engine.ts` serialises `this.units` wholesale and snapshots copy `{...u}`. Transient state (waypoint index, timers) is fine as optional fields. Do not rely on object identity.

## 4. Rendering (3D)

Keep the vertex-colour, instanced approach: **one shared geometry per archetype, no per-unit meshes**.

Two routes:
- **Shared pool (road vehicle, normal size)**: `src/render3d/dynamic/types.ts` add to `ArchetypeId`, `ARCHETYPE_IDS` and `POOL_CAPS`; `models.ts` write `build<Name>()` with `VehicleGeoBuilder`, register it in `createRawGeometries` and in `ARCHETYPE_SCALE`; `transit.ts` add to `ARCH_MAP`, `is3DRenderedUnitRole` (~656), the lane-offset list (~1300) and the night-trail list (~1340). Headlights/brake lights: `vehicleLights.ts` table. Emergency strobe bands: `materials.ts` header comment (2.85..4.5).
- **Own pool (big or special: ships, aircraft, tour bus)**: copy `src/render3d/dynamic/tourismVehicles.ts` (own `InstancedMesh`, `*_CAPS`, `emit*` method, `mesh.count = 0; visible = false` when idle) and wire it in `src/render3d/dynamic3d.ts` (construct, `update`, `invalidate`, `dispose`). `ARCHETYPE_IDS.length` is asserted (83) by `tourismVehiclesAndOverlays.test.ts`, so a custom pool keeps it unchanged. If you add an archetype, bump that assertion on purpose.
- Respect LOD: fine props in `detail()`, thin far stand-ins in `farOnly()` (`src/render3d/buildings/kit.ts`) when the vehicle is built from kit parts; cull by `cullR` as the existing pools do. Take all randomness from the unit (`id`, `animPhase`), never `Math.random`.
- Water vehicles: validate hull in navigable water (`isNavigableWaterForVessel`, `transit.ts`) and emit wakes only while moving.
- Line-bound vehicles: the line overlay colour/ribbon is `src/render3d/transitOverlay3d.ts`; stop service is `dynamic/transitService.ts`.

## 5. Other readers of the role (easy to forget)

| File | What |
|---|---|
| `src/render/minimap.ts` (~440-465) | a coloured dot per role; without a branch the unit is invisible on the minimap |
| `src/render/followCam.ts` `PRIORITY_ROLES` | follow-cam preference order; add if the player should be able to ride it |
| `src/ui/hud.ts` (~2312-2360), `src/ui/modals.ts` | inspector and panel counts ("N cruise ships"); text in plain language: say what to build, not the variable |
| `src/render3d/dynamic/incidentFx.ts` | only for fire / police responders |
| `index.html`, `src/main.ts` | only if a new tool or line builder mode opens it (tour bus is the example) |
| `docs/features/` | add a line to the matching doc (`transit.md`, `traffic-trips.md`, `military-units.md`) |

## 6. Tests

- Sim: add `src/__tests__/<name>.test.ts` (spawns under the cap, moves, returns home, respects crisis toggle, save/load round trip of a unit with the new role). Model it on `incidents.test.ts` (responders), `tourismTransport.test.ts` (line-bound / ships) or `multiModalTraffic.test.ts` (`stepUnitsRealtime`).
- Render: extend `tourismVehiclesAndOverlays.test.ts` (geometry bounds, idle `count = 0`, pool caps) or `transitAd9.test.ts` / `vehicleLights.test.ts` for shared archetypes.
- Update hard-coded counts: `render3d_e2e_matrix.test.ts` if a structure was added, `ARCHETYPE_IDS` assertions if an archetype was added.
- A file that runs over ~8 s goes in `HEAVY_TESTS` in `vitest.config.ts`.

## 7. Verify

```bash
npx tsc --noEmit    # noUnused* are errors; catches a missing union member in Record<...> tables
npx vitest run --maxWorkers=1 src/__tests__/<new>.test.ts src/__tests__/tourismVehiclesAndOverlays.test.ts src/__tests__/transitAd9.test.ts src/__tests__/vehicleLights.test.ts src/__tests__/incidents.test.ts src/__tests__/perfBudget.test.ts --testTimeout=60000
```

Subagents never run the full suite or a dev server; the main session runs `npm test` and the `playtest` skill: `loadShowcase()`, `focusTile` on the home building, check the vehicle at zoom near and far, day and night, on the minimap, via follow-cam, and after a save and reload. Then `land-change`.

## Common mistakes

- Role added to the union but missing from `is3DRenderedUnitRole` / `ARCH_MAP` / a `Record<ArchetypeId, ...>`: sim runs, nothing draws.
- Not in `isVehicleUnitRole` or the `engine.ts` agent census: vehicles are counted as citizens and block growth or get attacked.
- Spawn site ignores the 260 unit cap, or AI civs spawn a player-only unit forever (the police_car lesson).
- A per-frame full-map scan in the unit step; throttle it.
- Per-unit meshes or `Math.random` in the builder.
- Forgetting the minimap dot and the follow-cam entry.
- Reordering `UnitRole` / `ArchetypeId` is harmless, but renaming a role breaks saves: add, never rename.
