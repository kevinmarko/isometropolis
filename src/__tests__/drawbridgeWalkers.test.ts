import { afterEach, describe, expect, it } from 'vitest';
import { WorldState } from '../sim/engine.ts';
import { MAP_SIZE, type Coord, type SimulatedOdFlow, type UnitAgent } from '../types.ts';
import { getTerrainMeshCache } from '../render/sprites.ts';
import {
  clearDrawbridgeLiftPhases,
  clearDrawbridgeVehicles,
  isDrawbridgeLeafOccupied,
  setDrawbridgeLeafTile,
  setDrawbridgeLiftPhase,
  unitsWaitingAtBridge,
} from '../render3d/dynamic/drawbridgeState.ts';
import { stepUnitsRealtime, UNIT_BRIDGE_WAIT_MAX_SEC } from '../sim/units.ts';
import { getRoadDeckHeightAt } from '../render3d/roads/splines.ts';
import { PedestrianManager } from '../render3d/dynamic/pedestrians.ts';
import { WalkTripManager, walkerPose, type TripWalker, type WalkPose } from '../render3d/dynamic/walkTrips.ts';
import type { DynamicEmitter } from '../render3d/dynamic/types.ts';

// EW street along y=10 from x=5..19; a 3-tile drawbridge at x=10..12 with its leaves on x=11
const ROW = 10;
const SPAN = [10, 11, 12];
const LEAF = 11;
const DT = 0.1;

function world(): WorldState {
  const w = new WorldState();
  for (let y = 0; y < MAP_SIZE; y++) {
    for (let x = 0; x < MAP_SIZE; x++) {
      const t = w.tiles[y][x];
      t.terrain = 'grass';
      t.elevation = 1;
      t.structure = 'none';
      t.roadStyle = undefined;
      t.elevatedDeck = undefined;
      t.isTunnel = undefined;
      t.tunnelTube = undefined;
      t.hasRailCrossing = undefined;
    }
  }
  for (let x = 5; x <= 19; x++) {
    const t = w.tiles[ROW][x];
    t.structure = SPAN.includes(x) ? 'drawbridge' : 'road';
    t.roadStyle = 'street';
  }
  w.units = [];
  return w;
}

/** What the sim and KineticInfra3D publish for a raised (or lowered) span. */
function setBridge(w: WorldState, open: boolean, phase = open ? 1 : 0): void {
  for (const x of SPAN) {
    w.tiles[ROW][x].drawbridgeOpen = open;
    setDrawbridgeLiftPhase(x, ROW, phase);
  }
  setDrawbridgeLeafTile(LEAF, ROW);
  w.renderDirtyVersion++;
}

const line = (x0: number, x1: number): Coord[] => Array.from({ length: x1 - x0 + 1 }, (_, i) => ({ x: x0 + i, y: ROW }));

function flow(path: Coord[], trips = 100): SimulatedOdFlow {
  return { origin: path[0], dest: path[path.length - 1], category: 'commute', primaryMode: 'walk', trips, travelMin: 5, path };
}

const person = (arch: any) => ({ archetype: arch, coatHex: 0xffffff, skin: 0, hair: 0, look: 0, rainLook: -1 });

interface Seen {
  x: number;
  y: number;
  z: number;
}

function emitterInto(seen: Seen[]): DynamicEmitter {
  return {
    emitVehicle: (_a: unknown, x: number, y: number, z: number) => {
      seen.push({ x, y, z });
    },
    emitWake() {},
    emitTrailFromPoints() {},
    emitLight() {},
  } as unknown as DynamicEmitter;
}

/** Four walkers heading east over x=5..19, all lined up at arc position `s`. */
function setup(s: number): { w: WorldState; m: WalkTripManager; run: (seconds: number) => Seen[]; poses: () => number[] } {
  const w = world();
  w.odFlowIndex = new Map([['k', [flow(line(5, 19))]]]);
  const m = new WalkTripManager((a) => person(a));
  m.rebuildIfNeeded(w, 0);
  expect(m.walkers.length).toBe(4);
  for (const walker of m.walkers) {
    walker.dir = 0;
    walker.s = s;
    walker.seg = 0;
    walker.pause = 0;
  }
  const mesh = getTerrainMeshCache();
  const seen: Seen[] = [];
  let clock = 0;
  const run = (seconds: number): Seen[] => {
    for (let i = 0; i < Math.round(seconds / DT); i++) {
      clock += DT;
      seen.length = 0;
      m.update(w, mesh, clock, 12, ROW, 40, 100, 1, false, emitterInto(seen));
    }
    return seen;
  };
  const pose: WalkPose = { x: 0, z: 0, dx: 0, dz: 1, lift: 0 };
  const poses = (): number[] =>
    m.walkers.map((walker: TripWalker) => {
      walkerPose(walker, pose);
      return pose.x;
    });
  return { w, m, run, poses };
}

afterEach(() => {
  clearDrawbridgeLiftPhases();
  clearDrawbridgeVehicles();
});

describe('walk-trip walkers at a raised drawbridge', () => {
  it('wait short of the span, spread out, then cross once it is down', () => {
    const { w, run, poses } = setup(3); // about x=8.5, two tiles short of the span
    setBridge(w, true);
    const seen = run(15);
    expect(seen.length).toBe(4); // nobody vanishes
    for (const x of poses()) {
      expect(x).toBeGreaterThan(9);
      expect(x).toBeLessThan(10);
    }
    expect(new Set(poses().map((x) => x.toFixed(2))).size).toBeGreaterThan(2); // not one exact point
    setBridge(w, false);
    run(22);
    for (const x of poses()) expect(x).toBeGreaterThan(13);
  });

  it('keep waiting while the leaves are still coming down', () => {
    const { w, run, poses } = setup(3);
    setBridge(w, true);
    run(8);
    setBridge(w, false, 0.6);
    run(4);
    for (const x of poses()) expect(x).toBeLessThan(10);
  });

  it('stay, waiting, when the sim drops their trip while the bridge is up', () => {
    const { w, m, run } = setup(3);
    setBridge(w, true);
    run(5);
    w.odFlowIndex = new Map(); // the walk solver finds no way across an open bridge
    const seen = run(10);
    expect(m.walkers.length).toBe(4);
    expect(seen.length).toBe(4);
    for (const s of seen) expect(s.x).toBeLessThan(10);
  });

  it('keep their route when the sim reroutes the trip while the bridge is up', () => {
    const { w, m, run } = setup(3);
    setBridge(w, true);
    const before = m.walkers.map((x) => x.route);
    run(5);
    w.odFlowIndex = new Map([['k', [flow(line(5, 19))]]]);
    run(5);
    expect(m.walkers.map((x) => x.route.key)).toEqual(before.map((r) => r.key));
    expect(m.walkers.every((x) => x.s < 4.5)).toBe(true);
  });

  it('wait on the fixed deck short of the leaves when already that far', () => {
    const { w, run, poses } = setup(4.6); // about x=10.1, on the first tile of the span
    setBridge(w, true);
    run(10);
    for (const x of poses()) {
      expect(x).toBeGreaterThan(10);
      expect(x).toBeLessThan(LEAF);
    }
  });

  it('walk off the leaf when it starts to open, holding the leaves down meanwhile', () => {
    const { w, run, poses } = setup(5.8); // about x=11.3, on the leaf tile
    run(DT);
    setBridge(w, true, 0.1); // gates coming down
    run(DT);
    expect(isDrawbridgeLeafOccupied(ROW * MAP_SIZE + LEAF)).toBe(true);
    const seen = run(2.5);
    expect(seen.length).toBe(4);
    for (const x of poses()) expect(x).toBeGreaterThan(12);
  });

  it('walk on the deck over water, not on the water under it', () => {
    const { w, run } = setup(5.8); // on the middle tile of the span
    for (const x of SPAN) {
      w.tiles[ROW][x].terrain = 'water';
      w.tiles[ROW][x].elevation = 0;
    }
    setBridge(w, false);
    const mesh = getTerrainMeshCache();
    mesh.invalidate();
    mesh.rebuildIfNeeded(w.tiles, w.renderDirtyVersion);
    const onSpan = run(DT).filter((s) => s.x > 10 && s.x < 13);
    expect(onSpan.length).toBe(4);
    for (const s of onSpan) expect(s.y).toBeGreaterThanOrEqual(getRoadDeckHeightAt(mesh, w.tiles, s.x, s.z, 'bridge'));
  });

  it('drops a held trip once the bridge has been down a while and the sim no longer makes it', () => {
    const { w, m, run } = setup(3);
    setBridge(w, true);
    run(5);
    setBridge(w, false);
    w.odFlowIndex = new Map();
    run(20);
    w.renderDirtyVersion++;
    run(3);
    expect(m.walkers.length).toBe(0);
  });
});

describe('sim people on a raised drawbridge', () => {
  const villager = (x: number, tx: number): UnitAgent =>
    ({ id: 7, role: 'villager', civId: 0, hp: 10, maxHp: 10, x, y: ROW + 0.5, tx, ty: ROW + 0.5, state: 'move', animPhase: 0 }) as unknown as UnitAgent;

  function draw(w: WorldState, m: PedestrianManager, frames: number): Seen[] {
    const mesh = getTerrainMeshCache();
    const seen: Seen[] = [];
    for (let i = 0; i < frames; i++) {
      seen.length = 0;
      m.update(w, mesh, DT, i * DT, 0, 12, ROW, 40, emitterInto(seen));
    }
    return seen.filter((s) => Math.abs(s.z - (ROW + 0.5)) < 0.01);
  }

  it('stays visible on the fixed deck of the span', () => {
    const w = world();
    setBridge(w, true);
    w.units = [villager(10.5, 15)];
    expect(draw(w, new PedestrianManager(), 3).map((s) => s.x)).toEqual([10.5]);
  });

  it('walks off a lifted leaf instead of vanishing or riding it', () => {
    const w = world();
    setBridge(w, true);
    w.units = [villager(LEAF + 0.5, 15)];
    const seen = draw(w, new PedestrianManager(), 10);
    expect(seen.length).toBe(1);
    expect(seen[0].x).toBeGreaterThanOrEqual(LEAF + 1);
  });

  it('waits short of leaves that are still coming down, then carries on', () => {
    const w = world();
    setBridge(w, false, 0.6);
    const u = villager(LEAF + 0.3, 15);
    w.units = [u];
    const m = new PedestrianManager();
    const held = draw(w, m, 5);
    expect(held.length).toBe(1);
    expect(held[0].x).toBeLessThan(LEAF);
    setBridge(w, false);
    u.x = 14.5;
    const after = draw(w, m, 30);
    expect(after[0].x).toBeCloseTo(14.5);
  });
});

describe('sim people walking up to a raised drawbridge', () => {
  /** A river across x=10..12 with the only crossing on row 10, a villager west of it and a boat that can be moored. */
  function river() {
    const w = world();
    const civ = w.civs[0];
    for (let y = 0; y < MAP_SIZE; y++) {
      for (const x of SPAN) {
        w.tiles[y][x].terrain = 'water';
        w.tiles[y][x].elevation = 0;
      }
    }
    for (const x of SPAN) w.tiles[ROW][x].bridgeGroupId = 1;
    const unit = (role: UnitAgent['role'], x: number, y: number): UnitAgent =>
      w.spawnUnit({
        role, civId: civ.id, x, y, tx: x, ty: y, state: 'idle', homeX: 5, homeY: ROW, carryType: 'none',
        carryAmount: 0, hp: 50, maxHp: 50, attack: 0, cooldown: 0, animPhase: 0, stateTimer: 999, era: 1,
      });
    const villager = unit('villager', 7.5, ROW + 0.5);
    Object.assign(villager, { tx: 16.5, state: 'move', stateTimer: 0, railDestX: civ.id });
    const boat = unit('boat', 11.5, ROW + 2);
    const run = (seconds: number, moored: boolean): void => {
      if (!moored) boat.hp = 0;
      for (let i = 0; i < Math.round(seconds * 30); i++) {
        if (moored) Object.assign(boat, { x: 11.5, y: ROW + 2, state: 'idle', stateTimer: 999, hp: 50 });
        stepUnitsRealtime(w, 1 / 30);
      }
    };
    return { w, villager, run };
  }

  it('waits at the near end, then crosses once it is down', () => {
    const { w, villager, run } = river();
    run(8, true);
    expect(w.tiles[ROW][11].drawbridgeOpen).toBe(true);
    expect(villager.x).toBeGreaterThan(9.5);
    expect(villager.x).toBeLessThan(10);
    expect(villager.y).toBeCloseTo(ROW + 0.5);
    expect(villager.state).toBe('move');
    expect(unitsWaitingAtBridge.has(villager)).toBe(true);
    run(1.2, false);
    expect(villager.x).toBeGreaterThan(12);
    expect(unitsWaitingAtBridge.has(villager)).toBe(false);
  });

  it('stops waiting for a bridge that stays up', () => {
    const { villager, run } = river();
    run(UNIT_BRIDGE_WAIT_MAX_SEC + 5, true);
    expect(unitsWaitingAtBridge.has(villager)).toBe(false);
    expect(villager.x).toBeLessThan(10);
  });
});
