// [review-fix] S2: responder caps, blocked streets, airport overlap and stacking, noise, district specialties, hazards.
import { afterEach, describe, expect, it } from 'vitest';
import { yieldToEventLoop } from './support/eventLoop.ts';
import { BUSY_WORLD_SIM_TIMEOUT_MS } from './support/timeouts.ts';
import { STRUCTURE_DEFS, getStructureDensityTier, getStructureZoneCategory } from '../sim/constants.ts';
import { evaluateCitySystems } from '../sim/citySystems.ts';
import { WorldState } from '../sim/engine.ts';
import {
  AIRPORT_NOISE,
  AIRPORT_STACK_FACTORS,
  AIRPORT_TOURISM_WEIGHT,
  airportPieceOverlap,
  aviationIntlArrivalWeight,
  aviationNoisePenalty,
} from '../sim/aviation.ts';
import { stampAirportDemo } from '../sim/aviationDemo.ts';
import {
  HEALTH_DRAIN_MAX,
  MUNICIPAL_UNIT_CAP,
  UNIT_SOFT_CAP,
  addHealthDrain,
  peekHealthDrain,
  responderEfficiency,
  takeHealthDrain,
} from '../sim/emergencyResponse.ts';
import { countNonWildlifeUnits } from '../sim/hunting.ts';
import { HAZARD_CFG, resetIncidentRuntime, startIncident, stepIncidentsTick } from '../sim/incidents.ts';
import { identityMoodDeltas, identityNightlifeBonus, identityStructureGold } from '../sim/districtIdentity.ts';
import { createShowcaseMetropolis } from '../sim/showcaseCity.ts';
import { MAP_SIZE, type CityIncident, type StructureType } from '../types.ts';
import { addPowerPlant, makeFlatAviationWorld } from './helpers/aviationWorld.ts';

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

/** A cleared district with a street along y = 70, a hospital, a substation depot, a market and a house. */
function makeTown(): { world: WorldState; civId: number } {
  const world = new WorldState('living_pantheon', 2026);
  const civ = world.getChosenCiv();
  civ.era = 3;
  civ.population = 500;
  civ.gold = 5000;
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
  for (let y = 62; y <= 90; y++) {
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
  place(world, civ.id, 74, 69, 'market');
  place(world, civ.id, 76, 69, 'house');
  place(world, civ.id, 58, 69, 'hospital');
  place(world, civ.id, 60, 71, 'substation');
  resetIncidentRuntime(world);
  return { world, civId: civ.id };
}

function runUntilResolved(world: WorldState, inc: CityIncident, maxSec: number, step = 0.1): number {
  let t = 0;
  while (inc.phase !== 'resolved' && t < maxSec) {
    world.stepRealtime(step);
    t += step;
  }
  return t;
}

describe('responders ignore the ambient unit cap', () => {
  for (const filler of [UNIT_SOFT_CAP + 11, MUNICIPAL_UNIT_CAP + 20]) {
    it(`a blackout and a medical call are answered with ${filler} units in the world`, () => {
      const { world, civId } = makeTown();
      for (let i = 0; i < filler; i++) {
        world.spawnUnit({
          role: 'villager',
          civId,
          x: 56.5 + (i % 20),
          y: 64.5 + (i % 3),
          tx: 56.5,
          ty: 64.5,
          state: 'idle',
          homeX: 56,
          homeY: 64,
          carryType: 'none',
          carryAmount: 0,
          hp: 40,
          maxHp: 40,
          attack: 0,
          cooldown: 0,
          era: 3,
          animPhase: 0,
          stateTimer: 99,
        });
      }
      expect(world.units.length).toBeGreaterThanOrEqual(UNIT_SOFT_CAP);
      const medical = startIncident(world, 'medical', world.tiles[69][76], 1)!;
      const blackout = startIncident(world, 'blackout', world.tiles[69][74], 1)!;
      expect(medical.covered && blackout.covered).toBe(true);
      for (let i = 0; i < 200 && (medical.phase !== 'resolved' || blackout.phase !== 'resolved'); i++) world.stepRealtime(0.1);
      expect(blackout.phase).toBe('resolved');
      expect(medical.phase).toBe('resolved');
      // answered, not given up: the chronicle says the crew came
      expect(world.chronicle.some((e) => /repair crew restored/i.test(e.text))).toBe(true);
      expect(world.chronicle.some((e) => /ambulance crew treated/i.test(e.text))).toBe(true);
      expect(world.units.length).toBeLessThanOrEqual(Math.max(filler, MUNICIPAL_UNIT_CAP) + 1);
    });
  }
});

describe('a responder that parks at a dead end is re-routed along the streets', () => {
  it('reaches a house whose street is only reachable the long way round', () => {
    const { world, civId } = makeTown();
    // A channel of water (rows 71-75) cuts off the south street y = 76; the only link is the street at x = 52.
    for (let x = 53; x <= 88; x++) {
      for (let y = 71; y <= 75; y++) {
        const w = world.tiles[y][x];
        w.terrain = 'water';
        w.elevation = 0;
        w.structure = 'none';
      }
    }
    for (let y = 71; y <= 76; y++) place(world, civId, 52, y, 'road');
    for (let x = 52; x <= 88; x++) place(world, civId, x, 76, 'road');
    place(world, civId, 80, 77, 'house'); // the patient, south of the south street
    resetIncidentRuntime(world);
    const inc = startIncident(world, 'medical', world.tiles[77][80], 1)!;
    expect(inc.covered).toBe(true);
    const secs = runUntilResolved(world, inc, 90, 0.05);
    expect(inc.phase).toBe('resolved');
    expect(secs).toBeLessThan(90);
    expect(world.chronicle.some((e) => /ambulance crew treated/i.test(e.text))).toBe(true);
  });
});

describe('Water & Power funding matters across the slider', () => {
  it('repair crews are slower at 50 % than at 75 % than at 100 %, and exactly 1 at 100 %', () => {
    const at = (pct: number): number => responderEfficiency({ budget: { roadsTransit: 100, firePolice: 100, educationHealth: 100, utilities: pct } }, 'repair_crew');
    expect(at(100)).toBe(1);
    expect(at(50)).toBeCloseTo(0.4, 6);
    expect(at(50)).toBeLessThan(at(75));
    expect(at(75)).toBeLessThan(at(100));
    expect(at(150)).toBeGreaterThan(1);
  });
});

describe('unanswered hazards bite', () => {
  it('the hazard odds are about twice the old ones', () => {
    expect(HAZARD_CFG.baseChance.blackout).toBeGreaterThanOrEqual(0.00002);
    expect(HAZARD_CFG.baseChance.medical).toBeGreaterThanOrEqual(0.00006);
  });

  it('an unanswered blackout costs a few hundred gold when it gives up', () => {
    const { world } = makeTown();
    world.tiles[71][60].structure = 'none'; // no depot: nobody can come
    resetIncidentRuntime(world);
    const civ = world.getChosenCiv();
    civ.gold = 5000;
    const inc = startIncident(world, 'blackout', world.tiles[69][74], 1)!;
    expect(inc.covered).toBe(false);
    // only the incident clock runs, so nothing else moves the treasury
    for (let i = 0; i < 90 && inc.phase !== 'resolved'; i++) {
      world.totalTicks++;
      stepIncidentsTick(world);
    }
    expect(inc.phase).toBe('resolved');
    expect(5000 - civ.gold).toBeGreaterThanOrEqual(120);
    expect(5000 - civ.gold).toBeLessThan(1000);
    expect(peekHealthDrain(civ)).toBeGreaterThan(0);
  });

  it('a health drain lowers the next target, caps, and fades', () => {
    const civ = {};
    expect(takeHealthDrain(civ)).toBe(0);
    addHealthDrain(civ, 10);
    expect(peekHealthDrain(civ)).toBe(10);
    expect(takeHealthDrain(civ)).toBe(10);
    expect(peekHealthDrain(civ)).toBeLessThan(10);
    addHealthDrain(civ, 1000);
    expect(peekHealthDrain(civ)).toBe(HEALTH_DRAIN_MAX);
    let n = 0;
    while (peekHealthDrain(civ) > 0 && n++ < 200) takeHealthDrain(civ);
    expect(peekHealthDrain(civ)).toBe(0);
    expect(n).toBeGreaterThan(10);
    expect(n).toBeLessThan(100);
  });
});

describe('airport pieces never delete each other', () => {
  it('airportPieceOverlap is true for different airport structures only', () => {
    expect(airportPieceOverlap('hangar', 'airfield')).toBe(true);
    expect(airportPieceOverlap('air_terminal', 'airfield')).toBe(true);
    expect(airportPieceOverlap('regional_airport', 'airfield')).toBe(true);
    expect(airportPieceOverlap('airfield', 'airfield')).toBe(false);
    expect(airportPieceOverlap('hangar', 'none')).toBe(false);
    expect(airportPieceOverlap('house', 'airfield')).toBe(false);
    expect(airportPieceOverlap('hangar', 'house')).toBe(false);
  });

  it('a Hangar or Terminal clicked on an Airfield is refused (red preview with a reason), the runway stays and no gold is spent', () => {
    const w = makeFlatAviationWorld(3);
    w.activeDecreeRotation = 0;
    expect(w.applyToolToTiles('civ_airfield', [{ x: 40, y: 40 }]).appliedCount).toBe(1);
    const count = (st: StructureType): number => {
      let n = 0;
      for (const row of w.tiles) for (const t of row) if (t.structure === st) n++;
      return n;
    };
    expect(count('airfield')).toBe(8);
    const gold = w.getChosenCiv().gold;
    const hangar = w.previewToolDetails('civ_hangar', [{ x: 41, y: 40 }]);
    expect(hangar.validTiles).toBe(0);
    expect(hangar.label).toMatch(/overlaps another airport piece/i);
    expect(w.applyToolToTiles('civ_hangar', [{ x: 41, y: 40 }]).appliedCount).toBe(0);
    const terminal = w.previewToolDetails('civ_air_terminal', [{ x: 41, y: 40 }]);
    expect(terminal.validTiles).toBe(0);
    expect(terminal.label).toMatch(/overlaps another airport piece/i);
    expect(w.applyToolToTiles('civ_air_terminal', [{ x: 40, y: 41 }]).appliedCount).toBe(0);
    expect(count('airfield')).toBe(8);
    expect(count('hangar')).toBe(0);
    expect(count('air_terminal')).toBe(0);
    expect(w.getChosenCiv().gold).toBe(gold);
    // beside the airfield still works, and so does a one-piece classic airport on open ground
    expect(w.applyToolToTiles('civ_hangar', [{ x: 44, y: 40 }]).appliedCount).toBe(1);
    expect(w.applyToolToTiles('civ_air_terminal', [{ x: 40, y: 43 }]).appliedCount).toBe(1);
    expect(w.applyToolToTiles('civ_regional_airport', [{ x: 70, y: 70 }]).appliedCount).toBe(1);
    expect(w.tiles[70][70].structure).toBe('regional_airport');
    // ...and a classic airport on top of a modular piece is refused too
    expect(w.applyToolToTiles('civ_regional_airport', [{ x: 40, y: 40 }]).appliedCount).toBe(0);
    expect(count('airfield')).toBe(8);
    // other building types keep the generic replace rule
    w.applyToolToTiles('civ_house', [{ x: 50, y: 50 }]);
    expect(w.tiles[50][50].structure).toBe('house');
  });
});

describe('airports stack with diminishing returns', () => {
  function worldWithAirports(n: number): WorldState {
    const w = makeFlatAviationWorld(3);
    for (let k = 0; k < n; k++) {
      const x = 36 + 14 * k;
      stampAirportDemo(w, x, 50, 3);
      addPowerPlant(w, x - 3, 51);
    }
    evaluateCitySystems(w);
    return w;
  }

  it('one airport keeps its full weight; each further one adds less', () => {
    const weights: number[] = [];
    for (let n = 1; n <= 5; n++) {
      const w = worldWithAirports(n);
      const civ = w.getChosenCiv();
      expect(civ.aviation?.modularAirports).toBe(n);
      weights.push(civ.aviation!.modularArrivalWeight);
    }
    const full = AIRPORT_TOURISM_WEIGHT[3];
    expect(weights[0]).toBe(full);
    let expected = 0;
    for (let n = 0; n < 5; n++) {
      expected += full * (n < AIRPORT_STACK_FACTORS.length ? AIRPORT_STACK_FACTORS[n] : 0.1);
      expect(weights[n]).toBeCloseTo(expected, 6);
    }
    // the fifth airport is worth well under a quarter of the first
    expect(weights[4] - weights[3]).toBeLessThan(0.25 * full);
    expect(weights[1] - weights[0]).toBeGreaterThan(weights[4] - weights[3]);
  });

  it('modular tier-3 weight counts as international for the spend quality (same as the classic international airport)', () => {
    const w = worldWithAirports(1);
    const civ = w.getChosenCiv();
    expect(aviationIntlArrivalWeight(civ)).toBe(AIRPORT_TOURISM_WEIGHT[3]);
    evaluateCitySystems(w);
    expect(w.getChosenCiv().tourism?.economy?.spendQualityMult ?? 0).toBeGreaterThanOrEqual(1.5);
  });
});

describe('runway noise is felt in a big city too', () => {
  const civ = (noisy: number, total: number) => ({
    aviation: { tier: 3 as const, operatingAirports: 1, modularAirports: 1, modularArrivalWeight: 135, noisyHomes: noisy, totalHomes: total },
  });
  it('20 noisy homes cost over 2 points whether the city has 50 or 1000 homes; the cap holds; small cities are unchanged', () => {
    expect(aviationNoisePenalty(civ(20, 1000))).toBeGreaterThan(2);
    expect(aviationNoisePenalty(civ(20, 1000))).toBeLessThan(AIRPORT_NOISE.maxPenalty);
    expect(aviationNoisePenalty(civ(150, 1000))).toBeGreaterThan(5);
    expect(aviationNoisePenalty(civ(150, 1000))).toBeLessThanOrEqual(AIRPORT_NOISE.maxPenalty);
    expect(aviationNoisePenalty(civ(0, 1000))).toBe(0);
    // share-based value still wins in a tiny city
    expect(aviationNoisePenalty(civ(10, 100))).toBeCloseTo(0.1 * AIRPORT_NOISE.pointsPerShare, 9);
    expect(aviationNoisePenalty(civ(50, 50))).toBe(AIRPORT_NOISE.maxPenalty);
  });
});

describe('district specialties are distinct choices', () => {
  it('Financial District pays a real commute and noise cost and less Gold than before', () => {
    const m = identityMoodDeltas('financial_district', 3, 48, 0, 0);
    expect(m.commute).toBeLessThanOrEqual(-6);
    expect(m.air).toBeLessThan(0);
    expect(identityStructureGold('financial_district', 'bank', 3).office).toBeLessThanOrEqual(1.5);
    expect(identityStructureGold('financial_district', 'office_tower', 3).office).toBeLessThanOrEqual(2.4);
  });
  it('Night Market and Historic Waterfront earn clearly more than before', () => {
    expect(identityStructureGold('night_market', 'market', 3).tourism).toBeGreaterThanOrEqual(1.7);
    expect(identityStructureGold('night_market', 'jazz_club', 3).tourism).toBeGreaterThanOrEqual(1.8);
    expect(identityNightlifeBonus('night_market', 'market', 3)).toBeGreaterThanOrEqual(1);
    expect(identityStructureGold('historic_waterfront', 'bistro', 1).tourism).toBeGreaterThanOrEqual(1.4);
    expect(identityStructureGold('historic_waterfront', 'grand_hotel', 1).tourism).toBeGreaterThanOrEqual(2.7);
  });
});

describe('express transit in a busy city', () => {
  it('still gets its extra vehicles with 260+ units, spawns them apart from each other, and a busy world does not stop the base fleet', async () => {
    const w = createShowcaseMetropolis();
    w.infiniteMana = false;
    const civ = w.getChosenCiv();
    civ.autoBuild = false;
    const transit = (): number => w.units.filter((u) => u.civId === civ.id && (u.role === 'bus' || u.role === 'tram')).length;
    // warm up until the base fleet has spawned (it does on the first tick), and check it has stopped growing
    for (let i = 0; i < 5; i++) {
      w.stepWorldTick();
      await yieldToEventLoop();
    }
    const settled = transit();
    w.stepWorldTick();
    await yieldToEventLoop();
    expect(transit()).toBe(settled);
    // pad the world to the cap with idle villagers of another civ so only the cap, not the economy, is under test.
    // Count the way the game's cap does (wildlife is free): `units.length` was already past it, so nothing was added.
    const other = w.civs.find((c) => c.id !== civ.id)!.id;
    while (countNonWildlifeUnits(w) < UNIT_SOFT_CAP + 6) {
      w.spawnUnit({
        role: 'villager', civId: other, x: 3.5, y: 3.5, tx: 3.5, ty: 3.5, state: 'idle', homeX: 3, homeY: 3,
        carryType: 'none', carryAmount: 0, hp: 40, maxHp: 40, attack: 0, cooldown: 0, era: 1, animPhase: 0, stateTimer: 99,
      });
    }
    const before = transit();
    const maxIdBefore = Math.max(...w.units.map((u) => u.id));
    w.setServiceFunding('transit', 150);
    for (let i = 0; i < 12; i++) {
      w.stepWorldTick();
      await yieldToEventLoop();
    }
    expect(transit()).toBeGreaterThan(before);
    // the new vehicles are not stacked on one another (they were 0 tiles apart on shared routes)
    const fresh = w.units.filter((u) => u.id > maxIdBefore && (u.role === 'bus' || u.role === 'tram') && u.civId === civ.id);
    expect(fresh.length).toBeGreaterThan(0);
    for (const a of fresh) {
      for (const b of w.units) {
        if (b === a || b.role !== a.role) continue;
        expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeGreaterThan(0.5);
      }
    }
  }, BUSY_WORLD_SIM_TIMEOUT_MS);
});
