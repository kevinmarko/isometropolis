import { afterEach, describe, expect, it } from 'vitest';
import { createDefaultServiceFunding } from '../sim/budget.ts';
import { STRUCTURE_DEFS, getStructureDensityTier, getStructureZoneCategory } from '../sim/constants.ts';
import { WorldState } from '../sim/engine.ts';
import { civicHazardHeadlines, dispatchDelaySec, responderEfficiency } from '../sim/emergencyResponse.ts';
import {
  HAZARD_CFG,
  INCIDENT_RESOLVED_LINGER_SEC,
  resetIncidentRuntime,
  responderRoleFor,
  startIncident,
  stepIncidentsTick,
} from '../sim/incidents.ts';
import { planHazardFx, planIncidentFx } from '../render3d/dynamic/incidentFxLogic.ts';
import { incidentMinimapMark } from '../render/minimap.ts';
import { MAP_SIZE, type CityIncident, type IncidentKind, type StructureType } from '../types.ts';

const HAZARD_DEFAULTS = JSON.parse(JSON.stringify(HAZARD_CFG)) as typeof HAZARD_CFG;
afterEach(() => {
  Object.assign(HAZARD_CFG, JSON.parse(JSON.stringify(HAZARD_DEFAULTS)));
});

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
  t.crimeRisk = 0;
  t.multiTileOrigin = null;
  t.multiTileSize = null;
}

/**
 * A walled-off district: a street along y = 70 with a hospital (x 58), a substation repair depot (x 60), houses, a
 * factory and a market, and a strip of water south of the waterside house at (80, 71). Only the chosen civ's own
 * buildings in the district (the rest of the map is cleared).
 */
function makeTown(opts: { hospital?: boolean; depot?: boolean; fireStation?: boolean } = {}): { world: WorldState; civId: number } {
  const world = new WorldState('living_pantheon', 2026);
  const civ = world.getChosenCiv();
  civ.era = 3;
  civ.population = 500;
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
  world.incidents = [];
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
  place(world, civ.id, 76, 69, 'house');
  place(world, civ.id, 80, 71, 'house');
  for (let x = 78; x <= 82; x++) {
    const w = world.tiles[72][x];
    w.terrain = 'water';
    w.structure = 'none';
  }
  if (opts.hospital ?? true) place(world, civ.id, 58, 69, 'hospital');
  if (opts.depot ?? true) place(world, civ.id, 60, 71, 'substation');
  if (opts.fireStation) place(world, civ.id, 62, 69, 'fire_station');
  resetIncidentRuntime(world);
  return { world, civId: civ.id };
}

function runUntilResolved(world: WorldState, inc: CityIncident, maxSec = 120, step = 0.1): number {
  let t = 0;
  while (inc.phase !== 'resolved' && t < maxSec) {
    world.stepRealtime(step);
    t += step;
  }
  return t;
}

describe('every civic hazard is reached by the right responder', () => {
  const cases: Array<{ kind: IncidentKind; x: number; y: number; role: string }> = [
    { kind: 'medical', x: 76, y: 69, role: 'medic_cart' },
    { kind: 'blackout', x: 74, y: 69, role: 'repair_crew' },
    { kind: 'flood', x: 80, y: 71, role: 'repair_crew' },
  ];
  for (const c of cases) {
    it(`${c.kind} -> ${c.role}`, () => {
      const { world, civId } = makeTown();
      expect(responderRoleFor(c.kind)).toBe(c.role);
      const inc = startIncident(world, c.kind, world.tiles[c.y][c.x], 1);
      expect(inc).not.toBeNull();
      expect(inc!.covered).toBe(true);
      // A medical call where the hospital's reach is weak waits out a short dispatch delay (strength x funding).
      for (let i = 0; i < 50 && inc!.responderId === undefined; i++) world.stepRealtime(0.1);
      const unit = world.units.find((u) => u.role === c.role && u.civId === civId);
      expect(unit).toBeDefined();
      expect(inc!.responderId).toBe(unit!.id);
      const secs = runUntilResolved(world, inc!);
      expect(inc!.phase).toBe('resolved');
      expect(secs).toBeLessThan(120);
      expect(world.chronicle.some((e) => /repair crew|ambulance crew/i.test(e.text))).toBe(true);
      // the responder heads home afterwards and the record is dropped after its linger
      for (let i = 0; i < (INCIDENT_RESOLVED_LINGER_SEC + 1) * 10; i++) world.stepRealtime(0.1);
      expect(world.incidents.includes(inc!)).toBe(false);
      expect(unit!.orderTargetId).toBeUndefined();
    });
  }

  it('an ambulance stands by at a serious fire when a hospital is in range', () => {
    const { world, civId } = makeTown({ fireStation: true });
    const inc = startIncident(world, 'fire', world.tiles[69][70], 2);
    world.stepRealtime(0.5);
    const amb = world.units.find((u) => u.role === 'medic_cart' && u.civId === civId);
    expect(amb).toBeDefined();
    expect(inc!.supportId).toBe(amb!.id);
    runUntilResolved(world, inc!);
    expect(inc!.phase).toBe('resolved');
    expect(inc!.supportId).toBeUndefined();
    expect(amb!.orderTargetId).toBeUndefined();
  });

  it('a hazard with no station is uncovered, says what to build, and ends by itself with a penalty', () => {
    const { world } = makeTown({ hospital: false });
    const civ = world.getChosenCiv();
    civ.health = 80;
    const inc = startIncident(world, 'medical', world.tiles[69][76], 2)!;
    expect(inc.covered).toBe(false);
    expect(world.chronicle.some((e) => /build one within reach/i.test(e.text))).toBe(true);
    for (let i = 0; i < HAZARD_CFG.giveUpTicks.medical + 10; i++) {
      world.totalTicks++;
      stepIncidentsTick(world);
    }
    expect(inc.phase).toBe('resolved');
    expect(civ.health).toBeLessThan(80);
  });
});

describe('funding scales the response', () => {
  it('higher Health funding resolves the same medical call faster (two otherwise identical worlds)', () => {
    const times: number[] = [];
    for (const pct of [30, 150]) {
      const { world } = makeTown();
      world.getChosenCiv().serviceFunding = { ...createDefaultServiceFunding(), health: pct };
      const inc = startIncident(world, 'medical', world.tiles[69][76], 1)!;
      times.push(runUntilResolved(world, inc));
      expect(inc.phase).toBe('resolved');
    }
    expect(times[1]).toBeLessThan(times[0]);
    expect(times[0] - times[1]).toBeGreaterThan(2);
  });

  it('higher Water & Power budget gets the repair crew there faster', () => {
    const times: number[] = [];
    for (const pct of [50, 150]) {
      const { world } = makeTown();
      world.setDepartmentBudget(world.chosenCivId, 'utilities', pct);
      const inc = startIncident(world, 'blackout', world.tiles[69][74], 1)!;
      times.push(runUntilResolved(world, inc));
    }
    expect(times[1]).toBeLessThan(times[0]);
  });

  it('a low police budget slows crime response; default funding responds exactly as before', () => {
    const civ = { serviceFunding: { ...createDefaultServiceFunding(), police: 20 } };
    expect(responderEfficiency(civ, 'police_car')).toBeLessThan(0.6);
    expect(dispatchDelaySec(responderEfficiency(civ, 'police_car'))).toBeGreaterThan(3);
    expect(responderEfficiency({}, 'police_car')).toBe(1);
    expect(responderEfficiency({ serviceFunding: createDefaultServiceFunding() }, 'fire_engine')).toBe(1);
    expect(dispatchDelaySec(1)).toBe(0);
  });
});

describe('crisis switches', () => {
  /** Boosts the odds so every qualifying building in the scanned rows would start a hazard. */
  function boost(): void {
    HAZARD_CFG.warmupTicks = 0;
    HAZARD_CFG.baseChance = { blackout: 1, flood: 1, medical: 1 };
    HAZARD_CFG.minPopulation = { blackout: 0, flood: 0, medical: 0 };
  }

  function scanAll(world: WorldState): void {
    // The existing fire / crime scan stays in its warm-up (totalTicks < 90), so only civic hazards can roll.
    for (let i = 0; i < MAP_SIZE / HAZARD_CFG.scanRowsPerTick; i++) {
      world.totalTicks = 10 + i;
      stepIncidentsTick(world);
    }
  }

  it('with everything on, the scan starts each kind, and draws nothing from the random stream', () => {
    boost();
    const a = makeTown().world;
    const b = makeTown().world;
    scanAll(a);
    HAZARD_CFG.enabled = false;
    scanAll(b);
    const kinds = new Set(a.incidents.map((i) => i.kind));
    expect(kinds.has('medical')).toBe(true);
    expect(kinds.has('blackout')).toBe(true);
    expect(kinds.has('flood')).toBe(true);
    expect(b.incidents).toHaveLength(0);
    expect(a.rng()).toBe(b.rng());
    // and the Gazette names them in plain words
    const lines = civicHazardHeadlines(a).map((h) => h.text).join(' | ');
    expect(lines).toMatch(/Power cut/);
    expect(lines).toMatch(/Flooding/);
    expect(lines).toMatch(/Medical emergency/);
  });

  it('with disasters off no new hazard ever starts and the world matches one without the hazard code', () => {
    boost();
    const a = makeTown().world;
    const b = makeTown().world;
    a.setCrisisSettings({ disasters: false });
    b.setCrisisSettings({ disasters: false });
    scanAll(a);
    HAZARD_CFG.enabled = false;
    scanAll(b);
    expect(a.incidents.filter((i) => i.kind !== 'fire' && i.kind !== 'crime')).toHaveLength(0);
    expect(a.rng()).toBe(b.rng());
    expect(a.serialize()).toBe(b.serialize());
  });

  it('power grid off stops blackouts only; switching disasters off stands live hazards down', () => {
    boost();
    const { world } = makeTown();
    world.setCrisisSettings({ powerGrid: false });
    scanAll(world);
    expect(world.incidents.some((i) => i.kind === 'blackout')).toBe(false);
    expect(world.incidents.some((i) => i.kind === 'medical' && i.phase !== 'resolved')).toBe(true);
    world.setCrisisSettings({ disasters: false });
    expect(world.incidents.filter((i) => i.kind !== 'fire' && i.kind !== 'crime' && i.phase !== 'resolved')).toHaveLength(0);
    expect(civicHazardHeadlines(world)).toHaveLength(0);
  });

  it('respects warm-up, the per-kind cap and the cooldown', () => {
    boost();
    HAZARD_CFG.warmupTicks = 500;
    const early = makeTown().world;
    scanAll(early);
    expect(early.incidents).toHaveLength(0);
    HAZARD_CFG.warmupTicks = 0;
    const { world } = makeTown();
    scanAll(world);
    scanAll(world);
    const live = (k: IncidentKind) => world.incidents.filter((i) => i.kind === k && i.phase !== 'resolved').length;
    expect(live('medical')).toBeLessThanOrEqual(HAZARD_CFG.maxActive.medical);
    expect(live('flood')).toBeLessThanOrEqual(HAZARD_CFG.maxActive.flood);
    expect(live('blackout')).toBeLessThanOrEqual(HAZARD_CFG.maxActive.blackout);
    // the cooldown spaces them: two starts of one kind are at least the cooldown apart
    const starts = world.incidents.filter((i) => i.kind === 'medical').map((i) => i.startedAtTick).sort((p, q) => p - q);
    for (let i = 1; i < starts.length; i++) expect(starts[i] - starts[i - 1]).toBeGreaterThanOrEqual(HAZARD_CFG.cooldownTicks.medical);
  });
});

describe('hazard visuals (pure plans)', () => {
  const base = { id: 7, x: 10, y: 10, w: 1, h: 1, severity: 2 as const, progress: 0 };
  it('flood draws a water patch with ripples, blackout a dark patch with sparks, medical a marker; none draw fire or a suspect', () => {
    const flood = planHazardFx({ ...base, kind: 'flood', phase: 'active' })!;
    expect(flood.patch).toBe(true);
    expect(flood.ripples).toBeGreaterThan(0);
    const dark = planHazardFx({ ...base, kind: 'blackout', phase: 'active' })!;
    expect(dark.patch).toBe(true);
    expect(dark.sparks).toBeGreaterThan(0);
    const med = planHazardFx({ ...base, kind: 'medical', phase: 'active' })!;
    expect(med.marker).toBe(true);
    for (const kind of ['flood', 'blackout', 'medical'] as const) {
      const p = planIncidentFx({ ...base, kind, phase: 'active' });
      expect(p.flames).toBe(0);
      expect(p.suspect).toBe('none');
      expect(p.tape).toBe(false);
    }
    expect(planHazardFx({ ...base, kind: 'fire', phase: 'active' })).toBeNull();
    // the crew shrinks it as it works, and it fades out once resolved
    const working = planHazardFx({ ...base, kind: 'flood', phase: 'on_scene', progress: 0.8 })!;
    expect(working.intensity).toBeLessThan(flood.intensity);
    const done = planHazardFx({ ...base, kind: 'flood', phase: 'resolved', progress: 1, resolvedSec: 5 })!;
    expect(done.intensity).toBe(0);
  });

  it('the minimap gives each kind its own colour', () => {
    const c = (kind: IncidentKind) => incidentMinimapMark({ kind, phase: 'active', severity: 1 }, 0)!.color;
    expect(new Set([c('blackout'), c('flood'), c('fire')]).size).toBe(3);
  });
});
