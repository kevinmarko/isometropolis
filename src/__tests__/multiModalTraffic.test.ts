import { describe, expect, it } from 'vitest';
import { evaluateCitySystems } from '../sim/citySystems.ts';
import { WorldState } from '../sim/engine.ts';
import { stepUnitsRealtime } from '../sim/units.ts';

function prepFlatPatch(world: WorldState, x0: number, y0: number, x1: number, y1: number, civId = 1): void {
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      const t = world.tiles[y][x];
      t.terrain = 'grass';
      t.elevation = 1;
      t.structure = 'none';
      t.ownerCivId = civId;
      t.zone = 'none';
      t.pollution = 0;
      t.roadCondition = 100;
    }
  }
}

describe('Milestone 4 — Multi-Modal BPR/MSA Traffic, Fleet & Infrastructure', () => {
  it('computes BPR/MSA OD flows, roadWithin4 proximity, and respects one_way lane direction', () => {
    const world = new WorldState();
    world.infiniteMana = true;
    const civ = world.getChosenCiv();
    civ.era = 3;

    prepFlatPatch(world, 20, 20, 56, 36, civ.id);
    // Residential hub on west (TAZ 1,1 -> 22,22) and Industrial/Commercial job hub on east (TAZ 3,1 -> 50,22)
    world.setRoadStyle('one_way');
    const roadCoords: Array<{ x: number; y: number }> = [];
    for (let x = 22; x <= 50; x++) {
      roadCoords.push({ x, y: 24 });
    }
    const plan = world.planCorridor({
      tool: 'civ_road',
      start: { x: 22, y: 24 },
      end: { x: 50, y: 24 },
      roadStyle: 'one_way',
    });
    world.applyCorridorPlan(plan, { tool: 'civ_road', roadStyle: 'one_way' });
    expect(world.tiles[24][35].roadDir).toBe(2); // Eastbound

    for (const bx of [22, 23, 24]) {
      const r = world.tiles[23][bx];
      r.structure = 'apartment';
      r.level = 3;
      r.buildProgress = 100;
    }
    for (const bx of [48, 49, 50]) {
      const c = world.tiles[23][bx];
      c.structure = 'emporium';
      c.level = 3;
      c.buildProgress = 100;
    }

    evaluateCitySystems(world);
    expect(world.odFlowIndex.size).toBeGreaterThan(0);
    expect(world.tiles[26][30].roadWithin4).toBe(true);
    expect(world.tiles[31][30].roadWithin4).toBe(false);
    // Eastbound flows push along dirFlow[1] (E), while opposing West [3] stays 0 on one-way
    const flowMid = world.tiles[24][35].dirFlow;
    expect(flowMid).toBeDefined();
    expect(flowMid![1]).toBeGreaterThan(0);
    expect(flowMid![3]).toBe(0);
  });

  it('activates Park-and-Ride near transit hubs and shifts freight onto Freight Rail Depots', () => {
    const world = new WorldState();
    world.infiniteMana = true;
    const civ = world.getChosenCiv();
    civ.era = 3;

    prepFlatPatch(world, 18, 18, 46, 30, civ.id);
    for (let x = 20; x <= 42; x++) {
      world.tiles[22][x].structure = 'road';
      world.tiles[22][x].buildProgress = 100;
    }
    // Rail track linking Freight Depot (24,23)-(25,23) and Train Station (38,23)
    for (let x = 24; x <= 40; x++) {
      world.tiles[23][x].structure = 'rail_track';
      world.tiles[23][x].buildProgress = 100;
    }
    world.applyToolToTiles('civ_train_station', [{ x: 38, y: 23 }]);
    world.tiles[23][38].buildProgress = 100;
    world.applyToolToTiles('civ_freight_depot', [{ x: 24, y: 23 }]);
    world.tiles[23][24].buildProgress = 100;
    world.tiles[23][25].buildProgress = 100;
    world.applyToolToTiles('civ_parking', [{ x: 36, y: 21 }]);

    // Housing + Factory so TAZ generates commuters & freight
    for (let x = 20; x <= 23; x++) {
      world.tiles[21][x].structure = 'apartment';
      world.tiles[21][x].level = 3;
      world.tiles[21][x].buildProgress = 100;
      world.tiles[24][x].structure = 'factory';
      world.tiles[24][x].level = 2;
      world.tiles[24][x].buildProgress = 100;
    }

    evaluateCitySystems(world);
    const garage = world.tiles[21][36];
    expect(garage.structure).toBe('parking_garage');
    expect(garage.parkingOccupancyPct ?? 0).toBeGreaterThanOrEqual(45);

    const freightLines = world.transitLines.filter((l) => l.civId === civ.id && l.mode === 'freight_rail');
    expect(freightLines.length).toBeGreaterThanOrEqual(1);
    const stats = civ.commuteStats ?? world.commuteStatsByCiv.get(civ.id);
    expect(stats).toBeDefined();
    expect(stats!.freightRailSharePct).toBeGreaterThan(0);
    expect(stats!.parkAndRideTransfers).toBeGreaterThan(0);
  });

  it('collects Toll Booth revenue scaled by setTollFee() and degrades/repairs roadCondition by Roads budget', () => {
    const world = new WorldState();
    world.infiniteMana = true;
    const civ = world.getChosenCiv();
    civ.era = 3;

    prepFlatPatch(world, 20, 20, 48, 28, civ.id);
    // A town hall anchors the street to the network: only a connected road carries traffic (and so wears).
    world.tiles[24][21].structure = 'town_hall';
    world.tiles[24][21].buildProgress = 100;
    for (let x = 22; x <= 44; x++) {
      world.tiles[24][x].structure = 'road';
      world.tiles[24][x].buildProgress = 100;
    }
    world.applyToolToTiles('civ_toll_booth', [{ x: 32, y: 24 }]);
    for (const bx of [22, 23, 24]) {
      world.tiles[23][bx].structure = 'apartment';
      world.tiles[23][bx].level = 3;
      world.tiles[23][bx].buildProgress = 100;
    }
    for (const bx of [41, 42, 43]) {
      world.tiles[23][bx].structure = 'emporium';
      world.tiles[23][bx].level = 3;
      world.tiles[23][bx].buildProgress = 100;
    }

    world.setTollFee(32, 24, 1);
    evaluateCitySystems(world);
    const lowRev = world.tiles[24][32].tollRevenue ?? 0;
    expect(lowRev).toBeGreaterThan(0);

    world.setTollFee(32, 24, 4);
    const highRev = world.tiles[24][32].tollRevenue ?? 0;
    expect(highRev).toBeGreaterThan(lowRev);

    // Budget austerity (< 75%) causes pavement wear, once per world tick: only the tick's main pass
    // (advanceNeighborhoodTick) wears roads. Extra passes (player tools, history samples, re-evaluations) do not.
    world.setDepartmentBudget(civ.id, 'roadsTransit', 50);
    const before = world.tiles[24][26].roadCondition ?? 100;
    for (let i = 0; i < 8; i++) evaluateCitySystems(world, { reuseBorders: true });
    expect(world.tiles[24][26].roadCondition ?? 100).toBe(before);
    for (let i = 0; i < 4; i++) evaluateCitySystems(world, { advanceNeighborhoodTick: true });
    const worn = world.tiles[24][26].roadCondition ?? 100;
    expect(worn).toBeLessThan(85);

    // Restoring funding repairs pavement (again only in main passes)
    world.setDepartmentBudget(civ.id, 'roadsTransit', 120);
    for (let i = 0; i < 6; i++) evaluateCitySystems(world, { reuseBorders: true });
    expect(world.tiles[24][26].roadCondition ?? 100).toBe(worn);
    for (let i = 0; i < 3; i++) evaluateCitySystems(world, { advanceNeighborhoodTick: true });
    const repaired = world.tiles[24][26].roadCondition ?? 100;
    expect(repaired).toBeGreaterThan(worn);
  });

  it('extends clean grid power via 1x1 Grid Substation with zero smog', () => {
    const world = new WorldState();
    world.infiniteMana = true;
    const civ = world.getChosenCiv();
    civ.era = 3;

    prepFlatPatch(world, 60, 60, 82, 72, civ.id);
    world.tiles[66][62].structure = 'power_plant';
    world.tiles[66][62].buildProgress = 100;
    for (let x = 63; x <= 66; x++) {
      world.tiles[66][x].structure = 'road';
      world.tiles[66][x].buildProgress = 100;
    }
    world.applyToolToTiles('civ_substation', [{ x: 67, y: 66 }]);
    // Distant house 5 tiles east of substation (would be outside r=3 road radius without substation's r=6 relay)
    world.tiles[66][72].structure = 'house';
    world.tiles[66][72].buildProgress = 100;

    evaluateCitySystems(world);
    expect(world.tiles[66][67].structure).toBe('substation');
    expect(world.tiles[66][67].powered).toBe(true);
    expect(world.tiles[66][67].pollution).toBe(0);
    expect(world.tiles[66][72].powered).toBe(true);
  });

  it('moves TransitLine fleet units in O(1) waypoints and grants Emergency Siren Priority speed', () => {
    const world = new WorldState();
    world.infiniteMana = true;
    const civ = world.getChosenCiv();
    civ.era = 3;

    prepFlatPatch(world, 20, 40, 38, 46, civ.id);
    for (let x = 22; x <= 32; x++) {
      world.tiles[42][x].structure = 'road';
      world.tiles[42][x].buildProgress = 100;
      world.tiles[42][x].trafficLoad = 98; // Gridlocked street
    }
    world.tiles[42][34].structure = 'house';
    world.tiles[42][34].buildProgress = 100;
    world.tiles[42][34].onFire = 5;

    const line = world.createTransitLine({
      civId: civ.id,
      mode: 'tram',
      from: { x: 22, y: 42 },
      to: { x: 28, y: 42 },
      fleetSize: 2,
      fareTier: 'standard',
    });
    expect(line).not.toBeNull();

    const tram = world.spawnUnit({
      role: 'tram',
      civId: civ.id,
      x: 22.5,
      y: 42.5,
      tx: 22.5,
      ty: 42.5,
      state: 'move',
      homeX: 22,
      homeY: 42,
      lineId: line!.id,
      routeWaypointIdx: 0,
      routeDir: 1,
      carryType: 'none',
      carryAmount: 0,
      hp: 90,
      maxHp: 90,
      attack: 0,
      cooldown: 0,
      era: 3,
      animPhase: 0,
      stateTimer: 0,
    });

    const fireTruck = world.spawnUnit({
      role: 'fire_engine',
      civId: civ.id,
      x: 22.5,
      y: 42.5,
      tx: 34.5,
      ty: 42.5,
      state: 'work',
      homeX: 22,
      homeY: 42,
      carryType: 'none',
      carryAmount: 0,
      hp: 100,
      maxHp: 100,
      attack: 0,
      cooldown: 0,
      era: 3,
      animPhase: 0,
      stateTimer: 0,
    });
    const van = world.spawnUnit({
      role: 'delivery_van',
      civId: civ.id,
      x: 22.5,
      y: 42.5,
      tx: 34.5,
      ty: 42.5,
      state: 'move',
      homeX: 22,
      homeY: 42,
      carryType: 'none',
      carryAmount: 0,
      hp: 90,
      maxHp: 90,
      attack: 0,
      cooldown: 0,
      era: 3,
      animPhase: 0,
      stateTimer: 0,
    });

    for (let s = 0; s < 12; s++) {
      stepUnitsRealtime(world, 0.25);
    }
    expect(tram.x).toBeGreaterThan(25);
    expect(tram.routeWaypointIdx ?? 0).toBeGreaterThan(0);
    expect(fireTruck.x).toBeGreaterThan(van.x + 2);
  });
});
