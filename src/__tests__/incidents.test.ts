import { describe, expect, it } from 'vitest';
import { STRUCTURE_DEFS, getStructureDensityTier, getStructureZoneCategory } from '../sim/constants.ts';
import { WorldState } from '../sim/engine.ts';
import {
  ARREST_HOLD_SEC,
  INCIDENT_RESOLVED_LINGER_SEC,
  crimeStartChance,
  distanceToFootprint,
  fireStartChance,
  incidentCategory,
  protectionStatus,
  resetIncidentRuntime,
  startIncident,
  stepIncidentsRealtime,
  stepIncidentsTick,
} from '../sim/incidents.ts';
import { MAP_SIZE, StructureType } from '../types.ts';

function place(world: WorldState, civId: number, x: number, y: number, st: StructureType): void {
  const def = STRUCTURE_DEFS[st];
  const t = world.tiles[y][x];
  t.ownerCivId = civId;
  t.elevation = 1;
  t.terrain = 'grass';
  t.structure = st;
  t.structureEra = 3;
  t.level = 2;
  t.zone = getStructureZoneCategory(st);
  t.zoneDensity = getStructureDensityTier(st);
  t.maxHp = def.maxHp;
  t.hp = def.maxHp;
  t.buildProgress = 100;
  t.powered = true;
  t.watered = true;
  t.roadConnected = true;
  t.multiTileOrigin = null;
  t.multiTileSize = null;
}

/** A tiny walled-off district: a street along y = 70 with a fire station, a precinct, a factory and a market on it. */
function makeTown(opts: { fireStation: boolean; police: boolean }): { world: WorldState; civId: number } {
  const world = new WorldState('living_pantheon', 2026);
  const civ = world.getChosenCiv();
  civ.era = 3;
  for (let y = 0; y < MAP_SIZE; y++) {
    for (let x = 0; x < MAP_SIZE; x++) {
      const t = world.tiles[y][x];
      if (t.ownerCivId === civ.id) {
        t.structure = 'none';
        t.zone = 'none';
        t.multiTileOrigin = null;
        t.multiTileSize = null;
      }
    }
  }
  world.units = [];
  for (let y = 62; y <= 78; y++) {
    for (let x = 50; x <= 90; x++) {
      const t = world.tiles[y][x];
      t.elevation = 1;
      t.terrain = 'grass';
      t.ownerCivId = civ.id;
      t.structure = 'none';
      t.buildProgress = 100;
      t.onFire = 0;
    }
  }
  for (let x = 52; x <= 88; x++) place(world, civ.id, x, 70, 'road');
  place(world, civ.id, 70, 69, 'factory');
  place(world, civ.id, 74, 69, 'market');
  if (opts.fireStation) place(world, civ.id, 60, 69, 'fire_station');
  if (opts.police) place(world, civ.id, 62, 69, 'police_station');
  return { world, civId: civ.id };
}

function runRealtime(world: WorldState, seconds: number, step = 0.1): void {
  for (let t = 0; t < seconds; t += step) world.stepRealtime(step);
}

describe('incident odds', () => {
  it('fires are rarer where a station covers, and heavy industry burns more than shops', () => {
    expect(fireStartChance('factory', 1)).toBeLessThan(fireStartChance('factory', 0));
    expect(fireStartChance('factory', 0)).toBeGreaterThan(fireStartChance('market', 0));
    expect(fireStartChance('factory', 1)).toBeGreaterThan(0);
  });

  it('crime needs high risk and is held down by police', () => {
    expect(crimeStartChance(39, 0)).toBe(0);
    expect(crimeStartChance(90, 0)).toBeGreaterThan(crimeStartChance(60, 0));
    expect(crimeStartChance(90, 1)).toBeLessThan(crimeStartChance(90, 0));
  });

  it('only commercial and industrial buildings qualify', () => {
    expect(incidentCategory('factory')).toBe('industrial');
    expect(incidentCategory('market')).toBe('commercial');
    expect(incidentCategory('house')).toBeNull();
    expect(incidentCategory('park')).toBeNull();
    expect(protectionStatus({ structure: 'house', fireCoverage: true, safetyCoverage: true })).toBeNull();
    expect(protectionStatus({ structure: 'market', fireCoverage: true, safetyCoverage: false })).toEqual({
      fireOk: true,
      policeOk: false,
      needsFire: true,
      needsPolice: true,
    });
    expect(protectionStatus({ structure: 'factory', fireCoverage: false, safetyCoverage: false })?.needsPolice).toBe(
      false
    );
  });

  it('measures distance to a footprint edge', () => {
    const inc = { x: 10, y: 10, w: 2, h: 2 };
    expect(distanceToFootprint(inc, 11, 11)).toBe(0);
    expect(distanceToFootprint(inc, 8, 11)).toBe(2);
    expect(distanceToFootprint(inc, 13, 14)).toBeCloseTo(Math.hypot(1, 2));
  });
});

describe('fire response', () => {
  it('sends a fire engine from the station that drives out, puts the fire out and goes home', () => {
    const { world, civId } = makeTown({ fireStation: true, police: false });
    const factory = world.tiles[69][70];
    const inc = startIncident(world, 'fire', factory, 2);
    expect(inc).not.toBeNull();
    expect(world.incidents).toHaveLength(1);

    runRealtime(world, 1);
    const engine = world.units.find((u) => u.role === 'fire_engine' && u.civId === civId);
    expect(engine).toBeDefined();
    expect(inc!.responderId).toBe(engine!.id);
    const startX = engine!.x;

    runRealtime(world, 4);
    expect(engine!.x).toBeGreaterThan(startX); // it is driving toward the factory at x = 70

    runRealtime(world, 40);
    expect(inc!.phase).toBe('resolved');
    expect(factory.structure).toBe('factory'); // it survived
    expect(factory.hp).toBeGreaterThan(0);

    runRealtime(world, INCIDENT_RESOLVED_LINGER_SEC + 1);
    expect(world.incidents).toHaveLength(0);
    // [review-fix] P: back at the station. Once home an idle engine patrols the street beside it (2.2 tiles away at the
    // far end), so where a single snapshot lands depends on drive timing: check that it got home, then stays near.
    let closest = Infinity;
    for (let t = 0; t < 30; t += 0.1) {
      world.stepRealtime(0.1);
      closest = Math.min(closest, Math.hypot(engine!.x - 60.5, engine!.y - 69.5));
    }
    expect(closest).toBeLessThan(0.5);
    expect(Math.hypot(engine!.x - 60.5, engine!.y - 69.5)).toBeLessThan(3);
    expect(engine!.orderTargetId).toBeUndefined();
  });

  it('a fire with no Fire Station grows, damages the building and burns it down', () => {
    const { world } = makeTown({ fireStation: false, police: false });
    const factory = world.tiles[69][70];
    const inc = startIncident(world, 'fire', factory, 1)!;
    expect(inc.covered).toBe(false);
    expect(world.chronicle.some((c) => c.severity === 'urgent' && c.text.includes('No Fire Station'))).toBe(true);

    let guard = 0;
    while (inc.phase !== 'resolved' && guard++ < 200) {
      world.totalTicks++;
      stepIncidentsTick(world);
      stepIncidentsRealtime(world, 0.5);
    }
    expect(inc.severity).toBe(3);
    expect(factory.structure).not.toBe('factory'); // destroyStructureAt left ruins or cleared the lot
    expect(world.chronicle.some((c) => c.text.includes('burned to the ground'))).toBe(true);
    expect(world.units.some((u) => u.role === 'fire_engine')).toBe(false);
  });

  it('does not start a second fire on the same building', () => {
    const { world } = makeTown({ fireStation: true, police: false });
    const factory = world.tiles[69][70];
    expect(startIncident(world, 'fire', factory)).not.toBeNull();
    expect(startIncident(world, 'fire', factory)).toBeNull();
  });
});

describe('crime response', () => {
  it('sends a police car that makes the arrest', () => {
    const { world, civId } = makeTown({ fireStation: false, police: true });
    const market = world.tiles[69][74];
    const goldBefore = world.getChosenCiv().gold;
    const inc = startIncident(world, 'crime', market, 2)!;
    runRealtime(world, 1);
    const car = world.units.find((u) => u.role === 'police_car' && u.civId === civId);
    expect(car).toBeDefined();
    expect(inc.responderId).toBe(car!.id);
    runRealtime(world, 40);
    expect(inc.phase).toBe('resolved');
    expect(world.getChosenCiv().gold).toBeGreaterThanOrEqual(goldBefore);
    expect(world.chronicle.some((c) => c.text.includes('arrested'))).toBe(true);
  });

  it('an unanswered crime costs gold and stock, then the culprits escape', () => {
    const { world } = makeTown({ fireStation: false, police: false });
    const market = world.tiles[69][74];
    market.retailStock = 90;
    const gold = (world.getChosenCiv().gold = 500);
    const inc = startIncident(world, 'crime', market, 2)!;
    let guard = 0;
    while (inc.phase !== 'resolved' && guard++ < 100) {
      world.totalTicks++;
      stepIncidentsTick(world);
    }
    expect(inc.phase).toBe('resolved');
    expect(world.getChosenCiv().gold).toBeLessThan(gold);
    expect(market.retailStock ?? 0).toBeLessThan(90);
    expect(world.chronicle.some((c) => c.text.includes('got away'))).toBe(true);
  });
});

describe('arrest hold, escapes, reset and spread', () => {
  it('keeps the police car parked after an arrest, then releases it after ARREST_HOLD_SEC', () => {
    const { world, civId } = makeTown({ fireStation: false, police: true });
    const inc = startIncident(world, 'crime', world.tiles[69][74], 1)!;
    let guard = 0;
    while (inc.phase !== 'resolved' && guard++ < 1000) runRealtime(world, 0.1);
    expect(inc.phase).toBe('resolved');
    const car = world.units.find((u) => u.role === 'police_car' && u.civId === civId)!;
    expect(inc.holdingResponderId).toBe(car.id);
    const x = car.x;
    const y = car.y;
    runRealtime(world, ARREST_HOLD_SEC - 0.5);
    expect(car.x).toBe(x);
    expect(car.y).toBe(y);
    expect(car.state).toBe('work');
    expect(inc.holdingResponderId).toBe(car.id);
    runRealtime(world, 0.8);
    expect(inc.holdingResponderId).toBeUndefined();
    expect(car.state).not.toBe('work');
  });

  it('marks crimes the culprits got away from as escaped, and not arrests', () => {
    const { world } = makeTown({ fireStation: false, police: false });
    const inc = startIncident(world, 'crime', world.tiles[69][74], 2)!;
    let guard = 0;
    while (inc.phase !== 'resolved' && guard++ < 100) {
      world.totalTicks++;
      stepIncidentsTick(world);
    }
    expect(inc.escaped).toBe(true);
  });

  it('resetIncidentRuntime clears the spawn cooldowns', () => {
    const { world } = makeTown({ fireStation: false, police: false });
    world.getChosenCiv().era = 3;
    world.rng = () => 0;
    world.totalTicks = 100;
    const fires = () => (world.incidents ?? []).filter((i) => i.kind === 'fire').length;
    const fullScan = MAP_SIZE / 16 + 1;
    let guard = 0;
    while (fires() === 0 && guard++ < fullScan * 2) {
      world.totalTicks++;
      stepIncidentsTick(world);
    }
    expect(fires()).toBeGreaterThan(0);
    world.incidents = [];
    for (let i = 0; i < fullScan; i++) {
      world.totalTicks++;
      stepIncidentsTick(world);
    }
    expect(fires()).toBe(0); // cooldown armed
    resetIncidentRuntime(world);
    for (let i = 0; i < fullScan; i++) {
      world.totalTicks++;
      stepIncidentsTick(world);
    }
    expect(fires()).toBeGreaterThan(0);
  });

  it('does not leave a held police car stuck when its incident disappears', () => {
    const { world, civId } = makeTown({ fireStation: false, police: true });
    const inc = startIncident(world, 'crime', world.tiles[69][74], 1)!;
    let guard = 0;
    while (inc.phase !== 'resolved' && guard++ < 1000) runRealtime(world, 0.1);
    const car = world.units.find((u) => u.role === 'police_car' && u.civId === civId)!;
    expect(inc.holdingResponderId).toBe(car.id);
    world.incidents = [];
    runRealtime(world, 2);
    expect(['idle', 'patrol', 'return', 'move']).toContain(car.state);
    expect(car.state).not.toBe('work');
  });

  it('a spreading fire posts a single chronicle line', () => {
    const { world } = makeTown({ fireStation: false, police: false });
    place(world, world.getChosenCiv().id, 72, 66, 'market');
    place(world, world.getChosenCiv().id, 72, 67, 'market');
    place(world, world.getChosenCiv().id, 68, 67, 'market');
    const inc = startIncident(world, 'fire', world.tiles[69][70], 3)!;
    world.chronicle.splice(0, world.chronicle.length);
    inc.severity = 3;
    let guard = 0;
    while ((world.incidents ?? []).filter((i) => i.kind === 'fire').length < 2 && guard++ < 3000) {
      world.totalTicks++;
      stepIncidentsTick(world);
      if (inc.phase === 'resolved') break;
    }
    const spread = world.chronicle.filter((c) => c.text.includes('blaze spread'));
    const fires = world.chronicle.filter((c) => c.text.startsWith('🔥 Fire at'));
    expect((world.incidents ?? []).filter((i) => i.kind === 'fire').length).toBeGreaterThanOrEqual(2);
    expect(spread.length).toBe(1);
    expect(fires.length).toBe(0);
  });

  it('startIncident with quiet posts no chronicle line', () => {
    const { world } = makeTown({ fireStation: true, police: false });
    const before = world.chronicle.length;
    const quiet = startIncident(world, 'fire', world.tiles[69][74], 1, { quiet: true });
    expect(quiet).not.toBeNull();
    expect(world.chronicle.length).toBe(before);
  });
});

describe('world tick integration', () => {
  it('the scan starts fires at unprotected industry and crimes at risky shops, and respects the crisis toggle', () => {
    const { world } = makeTown({ fireStation: false, police: false });
    world.tiles[69][74].crimeRisk = 95;
    (world as unknown as { rng: () => number }).rng = () => 0; // every roll succeeds
    world.totalTicks = 200;
    for (let i = 0; i < 16; i++) {
      world.totalTicks++;
      stepIncidentsTick(world);
    }
    expect(world.incidents.some((i) => i.kind === 'fire' && i.structure === 'factory')).toBe(true);
    expect(world.incidents.some((i) => i.kind === 'crime' && i.structure === 'market')).toBe(true);

    const calm = makeTown({ fireStation: false, police: false });
    (calm.world as unknown as { rng: () => number }).rng = () => 0;
    calm.world.setCrisisSettings({ disasters: false });
    calm.world.totalTicks = 200;
    for (let i = 0; i < 16; i++) {
      calm.world.totalTicks++;
      stepIncidentsTick(calm.world);
    }
    expect(calm.world.incidents.some((i) => i.kind === 'fire')).toBe(false);
  });

  it('survives real world ticks with stations present', () => {
    const { world } = makeTown({ fireStation: true, police: true });
    for (let i = 0; i < 6; i++) {
      world.stepWorldTick();
      world.stepRealtime(1.35);
    }
    for (const inc of world.incidents) {
      expect(['active', 'on_scene', 'resolved']).toContain(inc.phase);
      expect(inc.progress).toBeGreaterThanOrEqual(0);
      expect(inc.progress).toBeLessThanOrEqual(1);
    }
  });
});
