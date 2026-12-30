import { describe, expect, it } from 'vitest';
import { evaluateCitySystems } from '../sim/citySystems.ts';
import { WorldState } from '../sim/engine.ts';
import { autoFleetSize } from '../sim/transitEconomics.ts';
import type { TransitLine } from '../types.ts';

function prepFlat(world: WorldState, x0: number, y0: number, x1: number, y1: number, civId: number): void {
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      const t = world.tiles[y][x];
      t.terrain = 'grass';
      t.elevation = 1;
      t.structure = 'none';
      t.ownerCivId = civId;
      t.zone = 'none';
      t.pollution = 0;
    }
  }
}

/** A straight tunnel along row `y` from x0..x1 with a metro station every `step` tiles (and at both ends). */
function laySubway(world: WorldState, y: number, x0: number, x1: number, step: number): Array<{ x: number; y: number }> {
  const stations: Array<{ x: number; y: number }> = [];
  for (let x = x0; x <= x1; x++) {
    const t = world.tiles[y][x];
    t.subwayTunnel = true;
    t.buildProgress = 100;
    if ((x - x0) % step === 0) {
      t.structure = 'metro_station';
      t.hasSubwayStation = true;
      stations.push({ x, y });
    }
  }
  return stations;
}

function setup(): { world: WorldState; civId: number } {
  const world = new WorldState();
  world.infiniteMana = true;
  const civ = world.getChosenCiv();
  civ.era = 3;
  prepFlat(world, 10, 10, 90, 40, civ.id);
  return { world, civId: civ.id };
}

const linesOf = (world: WorldState, mode: string): TransitLine[] => world.transitLines.filter((l) => l.mode === mode);

describe('transit lines: per-network lines, stable ids, edits', () => {
  it('connects 8 metro stations on one linear corridor into a single full-route multi-stop line', () => {
    const { world } = setup();
    const stations = laySubway(world, 20, 20, 76, 8); // x = 20,28,...,76 -> 8 stations
    expect(stations.length).toBe(8);
    evaluateCitySystems(world);
    const metro = linesOf(world, 'metro');
    expect(metro.length).toBe(1);
    // Every station along the corridor is served (endpoints + intermediate stops).
    const touched = new Set<string>();
    for (const l of metro) {
      touched.add(`${l.from.x},${l.from.y}`);
      for (const s of l.stops ?? []) touched.add(`${s.x},${s.y}`);
      touched.add(`${l.to.x},${l.to.y}`);
    }
    expect(touched.size).toBe(8);
    expect(metro[0].stops?.length).toBe(6);
  });

  it('keeps existing line id, name, fare and fleet when a corridor is extended with a new station', () => {
    const { world } = setup();
    laySubway(world, 20, 20, 52, 8); // x = 20,28,36,44,52
    evaluateCitySystems(world);
    const before = linesOf(world, 'metro');
    expect(before.length).toBe(1);
    const target = before[0];
    expect(target.stops?.length).toBe(3);
    expect(world.updateTransitLine(target.id, { name: 'Blue Line', fareTier: 'premium', fleetSize: 3 })).toBe(true);

    // Extend the tunnel and add a station at the far end.
    for (let x = 53; x <= 60; x++) {
      const t = world.tiles[20][x];
      t.subwayTunnel = true;
      t.buildProgress = 100;
    }
    world.tiles[20][60].structure = 'metro_station';
    world.tiles[20][60].hasSubwayStation = true;
    evaluateCitySystems(world);
    const after = linesOf(world, 'metro');
    expect(after.length).toBe(1);
    const kept = after[0];
    expect(kept.id).toBe(target.id);
    expect(kept.name).toBe('Blue Line');
    expect(kept.fareTier).toBe('premium');
    expect(kept.fleetSize).toBe(3);
    expect(kept.stops?.length).toBe(4);
    const endpoints = [kept.from.x, kept.to.x].sort((a, b) => a - b);
    expect(endpoints).toEqual([20, 60]);
  });

  it('keeps edited stops and path across evaluateCitySystems', () => {
    const { world, civId } = setup();
    for (let x = 20; x <= 50; x++) {
      const t = world.tiles[24][x];
      t.structure = 'road';
      t.buildProgress = 100;
      t.ownerCivId = civId;
    }
    const depot = world.tiles[24][20];
    depot.structure = 'transit_depot';
    depot.buildProgress = 100;
    const hub = world.tiles[24][50];
    hub.structure = 'apartment';
    hub.buildProgress = 100;
    hub.level = 3;
    evaluateCitySystems(world);
    const bus = linesOf(world, 'bus')[0];
    expect(bus).toBeDefined();
    const stops = [
      { x: 30, y: 24 },
      { x: 40, y: 24 },
    ];
    expect(world.updateTransitLine(bus.id, { stops })).toBe(true);
    for (let i = 0; i < 3; i++) evaluateCitySystems(world);
    const same = world.transitLines.filter((l) => l.id === bus.id);
    expect(same.length).toBe(1);
    expect(same[0].customEdited).toBe(true);
    expect(same[0].stops).toEqual(stops);
    expect(same[0].path!.some((p) => p.x === 30 && p.y === 24)).toBe(true);
  });

  it('creates no service for a lone depot or an unconnected metro station', () => {
    const { world, civId } = setup();
    const depot = world.tiles[30][30];
    depot.structure = 'transit_depot';
    depot.buildProgress = 100;
    depot.ownerCivId = civId;
    // A metro station with no tunnel at all, and another within 12 tiles of it.
    for (const x of [60, 66]) {
      const t = world.tiles[30][x];
      t.structure = 'metro_station';
      t.hasSubwayStation = true;
      t.buildProgress = 100;
    }
    evaluateCitySystems(world);
    expect(linesOf(world, 'bus').length).toBe(0);
    expect(linesOf(world, 'metro').length).toBe(0);
    // And no coverage from an unserved depot/station.
    expect(world.tiles[30][33].transitCoverage ?? 0).toBeLessThan(40);
  });

  it('does not let freight lines create passenger transfer hubs', () => {
    const { world, civId } = setup();
    for (let x = 30; x <= 60; x++) {
      const t = world.tiles[30][x];
      t.structure = 'rail_track';
      t.buildProgress = 100;
      t.ownerCivId = civId;
    }
    const dep = world.tiles[30][30];
    dep.structure = 'freight_depot';
    const seaport = world.tiles[30][60];
    seaport.structure = 'cargo_seaport';
    // A bus line terminus would normally share a hub with the freight line's ends.
    evaluateCitySystems(world);
    const freight = linesOf(world, 'freight_rail');
    for (const l of freight) expect(l.isTransferHub).toBeFalsy();
    expect(world.tiles[30][30].transferHub).toBeFalsy();
  });

  it('drops the hub rider bonus on a custom line once it stops being a hub', () => {
    const { world, civId } = setup();
    for (let x = 20; x <= 40; x++) {
      const t = world.tiles[24][x];
      t.structure = 'road';
      t.buildProgress = 100;
      t.ownerCivId = civId;
    }
    const line = world.createTransitLine({ mode: 'bus', from: { x: 20, y: 24 }, to: { x: 40, y: 24 }, civId });
    expect(line).not.toBeNull();
    evaluateCitySystems(world);
    const base = world.transitLines.find((l) => l.id === line!.id)!.riders;
    // Force a hub next to the line's start, then remove it again.
    const probe = world.createTransitLine({ mode: 'tram', from: { x: 21, y: 24 }, to: { x: 22, y: 24 }, civId });
    expect(probe).not.toBeNull();
    evaluateCitySystems(world);
    world.deleteTransitLine(probe!.id);
    evaluateCitySystems(world);
    const after = world.transitLines.find((l) => l.id === line!.id)!;
    expect(after.riders).toBe(base);
  });

  it('auto-sizes default fleets so lines are not all overcrowded, and respects a player fleet', () => {
    const mk = (mode: TransitLine['mode'], riders: number): TransitLine => ({
      id: `t-${mode}-${riders}`,
      civId: 1,
      from: { x: 0, y: 0 },
      to: { x: 10, y: 0 },
      mode,
      riders,
    });
    expect(autoFleetSize(mk('bus', 20))).toBe(1);
    expect(autoFleetSize(mk('bus', 90))).toBeGreaterThan(1);
    expect(autoFleetSize(mk('metro', 5000))).toBe(12);

    const { world } = setup();
    laySubway(world, 20, 20, 76, 8);
    evaluateCitySystems(world);
    const metro = linesOf(world, 'metro');
    expect(metro.length).toBeGreaterThan(0);
    for (const l of metro) {
      expect(l.fleetSize).toBeGreaterThanOrEqual(1);
      expect(l.fleetSize).toBeLessThanOrEqual(6);
      expect(l.fleetUserSet).toBeFalsy();
    }
    const first = metro[0];
    world.updateTransitLine(first.id, { fleetSize: 5 });
    evaluateCitySystems(world);
    const kept = world.transitLines.find((l) => l.id === first.id)!;
    expect(kept.fleetSize).toBe(5);
    expect(kept.fleetUserSet).toBe(true);
  });
});

describe('undoing a transit line edit', () => {
  it('puts back only what the edit changed, so capacity bought since stays', () => {
    const { world } = setup();
    prepFlat(world, 40, 40, 70, 44, world.chosenCivId);
    const line = world.createTransitLine({ mode: 'bus', from: { x: 42, y: 42 }, to: { x: 60, y: 42 } })!;
    const live = (): TransitLine => world.transitLines.find((l) => l.id === line.id)!;
    const oldName = live().name;
    world.infiniteMana = false;
    const civ = world.getChosenCiv();
    civ.gold = 5000;

    expect(world.updateTransitLine(line.id, { name: 'Harbour Bus' })).toBe(true);
    expect(world.upgradeTransitLineCapacity(line.id).ok).toBe(true);
    expect(world.upgradeTransitLineCapacity(line.id).ok).toBe(true);
    const schedule = world.cycleTransitLineSchedule(line.id);
    const goldLeft = civ.gold;
    expect(goldLeft).toBeLessThan(5000);

    expect(world.undo().restored).toBe(true);
    expect(live()).toMatchObject({ name: oldName, capacityLevel: 3, schedule });
    expect(civ.gold).toBe(goldLeft);

    expect(world.redo().restored).toBe(true);
    expect(live()).toMatchObject({ name: 'Harbour Bus', capacityLevel: 3, schedule });
    expect(civ.gold).toBe(goldLeft);
  });

  it('a new line that is undone and redone comes back with the capacity bought for it', () => {
    const { world } = setup();
    prepFlat(world, 40, 40, 70, 44, world.chosenCivId);
    world.infiniteMana = false;
    const civ = world.getChosenCiv();
    civ.gold = 5000;
    const line = world.createTransitLine({ mode: 'bus', from: { x: 42, y: 42 }, to: { x: 60, y: 42 } })!;
    const live = (): TransitLine | undefined => world.transitLines.find((l) => l.id === line.id);
    expect(world.upgradeTransitLineCapacity(line.id).ok).toBe(true);
    expect(world.upgradeTransitLineCapacity(line.id).ok).toBe(true);
    const schedule = world.cycleTransitLineSchedule(line.id);
    expect(live()).toMatchObject({ capacityLevel: 3, schedule });

    expect(world.undo().restored).toBe(true);
    expect(live()).toBeUndefined();
    expect(world.redo().restored).toBe(true);
    expect(live()).toMatchObject({ capacityLevel: 3, schedule });
  });
});
