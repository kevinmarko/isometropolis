import { describe, expect, it } from 'vitest';
import { WorldState } from '../sim/engine.ts';
import { MAP_SIZE } from '../types.ts';
import type { Coord, SimulatedOdFlow, Tile } from '../types.ts';
import { getTerrainMeshCache } from '../render/sprites.ts';
import { PedestrianManager } from '../render3d/dynamic/pedestrians.ts';
import { buildSignalMask } from '../render3d/dynamic/paths.ts';
import {
  KERB_MARGIN,
  WalkTripManager,
  buildWalkRoute,
  stepWalker,
  walkerPose,
  walkersPerFlow,
  type TripWalker,
  type WalkPose,
} from '../render3d/dynamic/walkTrips.ts';

// EW street along y=10 from x=5..15, N-S cross street through x=10 (a signalised 4-way at (10,10))
const ROW = 10;
const COL = 10;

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
  const road = (x: number, y: number, style: Tile['roadStyle'] = 'street'): void => {
    const t = w.tiles[y][x];
    t.structure = 'road';
    t.roadStyle = style;
  };
  for (let x = 5; x <= 15; x++) road(x, ROW);
  for (let y = 5; y <= 15; y++) road(COL, y);
  return w;
}

const line = (x0: number, y0: number, x1: number, y1: number): Coord[] => {
  const out: Coord[] = [];
  const n = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0));
  for (let i = 0; i <= n; i++) out.push({ x: x0 + Math.sign(x1 - x0) * i, y: y0 + Math.sign(y1 - y0) * i });
  return out;
};

function flow(path: Coord[], mode: SimulatedOdFlow['primaryMode'] = 'walk', trips = 30): SimulatedOdFlow {
  return {
    origin: path[0],
    dest: path[path.length - 1],
    category: 'commute',
    primaryMode: mode,
    trips,
    travelMin: 5,
    path,
  };
}

function inject(w: WorldState, flows: SimulatedOdFlow[]): void {
  w.odFlowIndex = new Map([['k', flows]]);
}

const person = (arch: any) => ({ archetype: arch, coatHex: 0xffffff, skin: 0, hair: 0, look: 0, rainLook: -1 });

function mask(w: WorldState): Uint8Array {
  return buildSignalMask(w.tiles);
}

function walkerOn(route: NonNullable<ReturnType<typeof buildWalkRoute>>, dir: 0 | 1, s: number): TripWalker {
  return {
    route,
    dir,
    s,
    seg: 0,
    pause: 0,
    waiting: false,
    speed: 0.4,
    cadence: 8,
    phase: 0.5,
    keep: 0,
    scale: 1,
    spec: person('pedestrian'),
    key: 'x',
  };
}

// timeSec with cars going east-west green / red (cycle 8.4 s: EW green < 45%, NS green 50-95%)
const T_EW_GREEN = 1;
const T_EW_RED = 6;

describe('walk trip pedestrians', () => {
  it('creates walkers only for walkable walk paths', () => {
    const w = world();
    w.tiles[3][3].structure = 'road';
    w.tiles[3][3].roadStyle = 'highway';
    w.tiles[3][4].structure = 'road';
    w.tiles[3][4].roadStyle = 'highway';
    const bad = line(3, 3, 4, 3); // highway: no sidewalk
    const good = line(5, ROW, 9, ROW);
    const across = [{ x: 12, y: ROW }, { x: 13, y: ROW }]; // 2-point across-the-street style trip
    const notWalk = line(11, ROW, 14, ROW);
    inject(w, [flow(bad), flow(good), flow(across, 'walk', 10), flow(notWalk, 'bike')]);
    const m = new WalkTripManager((a) => person(a));
    expect(m.rebuildIfNeeded(w, 0)).toBe(true);
    const keys = new Set(m.walkers.map((x) => x.route.key));
    expect(keys.has('3,3>4,3')).toBe(false);
    expect(keys.has('5,10>9,10')).toBe(true);
    expect(keys.has('12,10>13,10')).toBe(true);
    expect(keys.has('11,10>14,10')).toBe(false);
    expect(m.walkers.filter((x) => x.route.key === '5,10>9,10').length).toBe(walkersPerFlow(30));
  });

  it('rejects a path with a gap and merges duplicate origin/dest flows', () => {
    const w = world();
    const gap = [{ x: 5, y: ROW }, { x: 9, y: ROW }, { x: 10, y: ROW }];
    const dup = line(5, ROW, 8, ROW);
    inject(w, [flow(gap), flow(dup, 'walk', 25), flow(dup, 'walk', 25)]);
    const m = new WalkTripManager((a) => person(a));
    m.rebuildIfNeeded(w, 0);
    expect(m.walkers.some((x) => x.route.key.startsWith('5,10>10,10'))).toBe(false);
    expect(m.walkers.filter((x) => x.route.key === '5,10>8,10').length).toBe(2); // 50 trips merged
  });

  it('rebuilds only when the flow index or tiles change, throttled', () => {
    const w = world();
    inject(w, [flow(line(5, ROW, 8, ROW))]);
    const m = new WalkTripManager((a) => person(a));
    expect(m.rebuildIfNeeded(w, 0)).toBe(true);
    expect(m.rebuildIfNeeded(w, 0.5)).toBe(false);
    inject(w, [flow(line(5, ROW, 9, ROW))]); // new Map identity, but inside the throttle window
    expect(m.rebuildIfNeeded(w, 1)).toBe(false);
    expect(m.rebuildIfNeeded(w, 3)).toBe(true);
    expect(m.walkers[0].route.key).toBe('5,10>9,10');
  });

  it('keeps to the right-hand sidewalk, the other one on the way back', () => {
    const w = world();
    const route = buildWalkRoute(w.tiles, line(5, ROW, 9, ROW), mask(w))!;
    expect(route).not.toBeNull();
    const pose: WalkPose = { x: 0, z: 0, dx: 0, dz: 0, lift: 0 };
    walkerPose(walkerOn(route, 0, 0.5), pose);
    expect(pose.dx).toBeCloseTo(1); // heading east
    expect(pose.z).toBeGreaterThan(ROW + 0.5); // right of east is south
    expect(pose.z).toBeLessThan(ROW + 1);
    walkerPose(walkerOn(route, 1, 0.5), pose);
    expect(pose.dx).toBeCloseTo(-1);
    expect(pose.z).toBeLessThan(ROW + 0.5); // right of west is north
    expect(pose.z).toBeGreaterThan(ROW);
    expect(pose.lift).toBeGreaterThan(0);
  });

  it('turns at the destination and heads back on the other side', () => {
    const w = world();
    const route = buildWalkRoute(w.tiles, line(5, ROW, 8, ROW), mask(w))!;
    const wk = walkerOn(route, 0, route.fwd.len - 0.01);
    stepWalker(wk, 0.1, T_EW_GREEN);
    expect(wk.pause).toBeGreaterThan(0);
    for (let i = 0; i < 200 && wk.pause > 0; i++) stepWalker(wk, 0.1, T_EW_GREEN);
    expect(wk.dir).toBe(1);
    expect(wk.s).toBeLessThan(0.1);
  });

  it('waits at the kerb before a signalised junction on red and proceeds on green', () => {
    const w = world();
    const m = mask(w);
    expect(m[ROW * MAP_SIZE + COL]).toBe(1);
    const route = buildWalkRoute(w.tiles, line(6, ROW, 14, ROW), m)!;
    expect(route.fwd.gates.length).toBe(1);
    const gate = route.fwd.gates[0];
    const stop = gate - KERB_MARGIN;
    const wk = walkerOn(route, 0, stop - 0.5);
    let waited = 0;
    for (let i = 0; i < 400; i++) {
      stepWalker(wk, 0.05, T_EW_RED);
      expect(wk.s).toBeLessThanOrEqual(stop + 1e-4);
      if (wk.waiting) waited++;
    }
    expect(wk.waiting).toBe(true);
    expect(waited).toBeGreaterThan(300);
    expect(wk.s).toBeCloseTo(stop, 3);
    stepWalker(wk, 0.05, T_EW_GREEN);
    expect(wk.waiting).toBe(false);
    for (let i = 0; i < 60; i++) stepWalker(wk, 0.05, T_EW_GREEN);
    expect(wk.s).toBeGreaterThan(gate + 0.3);
  });

  it('uses the walking axis: a north-south walker waits when east-west traffic is green', () => {
    const w = world();
    const route = buildWalkRoute(w.tiles, line(COL, 6, COL, 14), mask(w))!;
    const stop = route.fwd.gates[0] - KERB_MARGIN;
    const a = walkerOn(route, 0, stop - 0.2);
    for (let i = 0; i < 100; i++) stepWalker(a, 0.05, T_EW_GREEN);
    expect(a.waiting).toBe(true);
    const b = walkerOn(route, 0, stop - 0.2);
    for (let i = 0; i < 100; i++) stepWalker(b, 0.05, T_EW_RED); // 6/8.4 is inside the NS-green window
    expect(b.s).toBeGreaterThan(stop);
  });

  it('crosses the street at each end instead of jumping to the other sidewalk', () => {
    const w = world();
    const route = buildWalkRoute(w.tiles, line(5, ROW, 8, ROW), mask(w))!;
    const a: WalkPose = { x: 0, z: 0, dx: 0, dz: 0, lift: 0 };
    const b: WalkPose = { x: 0, z: 0, dx: 0, dz: 0, lift: 0 };
    for (const [from, to] of [
      [route.fwd, route.rev],
      [route.rev, route.fwd],
    ] as const) {
      walkerPose(walkerOn(route, from === route.fwd ? 0 : 1, from.len), a);
      walkerPose(walkerOn(route, to === route.fwd ? 0 : 1, 0), b);
      expect(Math.hypot(a.x - b.x, a.z - b.z)).toBeLessThan(1e-4);
    }
  });

  it('crosses on the zebra at road level, stepping down off the kerb', () => {
    const w = world();
    const route = buildWalkRoute(w.tiles, line(6, ROW, 14, ROW), mask(w))!;
    const d = route.fwd;
    const pose: WalkPose = { x: 0, z: 0, dx: 0, dz: 0, lift: 0 };
    const wk = walkerOn(route, 0, 0);
    let minLift = Infinity;
    for (let s = 0; s < d.len; s += 0.01) {
      wk.s = s;
      walkerPose(wk, pose);
      // Over the south arm's carriageway (|x - 10.5| < kRoad) the walker is on the road, on the zebra band
      if (Math.abs(pose.x - (COL + 0.5)) < 0.2 && Math.abs(pose.z - ROW) < 1) {
        minLift = Math.min(minLift, pose.lift);
        expect(pose.z).toBeGreaterThan(ROW + 0.8);
        expect(pose.z).toBeLessThan(ROW + 0.95);
      }
    }
    expect(minLift).toBeCloseTo(0, 5);
  });

  it('a left turn at a signalised junction crosses two streets and waits for each light', () => {
    const w = world();
    // East along the row, then north up the cross street
    const path = [...line(6, ROW, COL, ROW), ...line(COL, ROW - 1, COL, 6)];
    const route = buildWalkRoute(w.tiles, path, mask(w))!;
    const d = route.fwd;
    expect(Array.from(d.gateEW)).toEqual([1, 0]);
    expect(d.gates[1]).toBeGreaterThan(d.gates[0]);
    // Walking through on a light that only lets the first crossing go: it stops before the second street
    const wk = walkerOn(route, 0, d.gates[0] - KERB_MARGIN - 0.3);
    for (let i = 0; i < 200; i++) stepWalker(wk, 0.05, T_EW_GREEN);
    expect(wk.waiting).toBe(true);
    expect(wk.s).toBeCloseTo(d.gates[1] - KERB_MARGIN, 3);
    for (let i = 0; i < 100; i++) stepWalker(wk, 0.05, T_EW_RED);
    expect(wk.s).toBeGreaterThan(d.gates[1]);
    // and it ends up on the right-hand (east) sidewalk of the north street
    const pose: WalkPose = { x: 0, z: 0, dx: 0, dz: 0, lift: 0 };
    wk.s = d.len - 1.2; // before the crossing to the other sidewalk at the destination
    walkerPose(wk, pose);
    expect(pose.dz).toBeCloseTo(-1);
    expect(pose.x).toBeGreaterThan(COL + 0.5);
  });

  it('emits walkers near the camera via PedestrianManager, none far away, and disposes', () => {
    const w = world();
    inject(w, [flow(line(5, ROW, 15, ROW), 'walk', 100)]);
    w.units = [];
    const mesh = getTerrainMeshCache();
    mesh.invalidate();
    mesh.rebuildIfNeeded(w.tiles, w.renderDirtyVersion);
    const pm = new PedestrianManager();
    let walkEmits = 0;
    let finite = true;
    const emitter: any = {
      emitVehicle(_id: string, x: number, y: number, z: number) {
        if (Math.abs(z - (ROW + 0.5)) < 0.5 && x >= 5 && x <= 16) {
          walkEmits++;
          if (!Number.isFinite(y)) finite = false;
        }
      },
      emitWake() {},
      emitTrailFromPoints() {},
    };
    for (let i = 0; i < 20; i++) pm.update(w, mesh, 0.05, 1 + i * 0.05, 0.4, 10, 10, 34, emitter);
    expect(pm.walkTrips.walkers.length).toBe(4);
    expect(walkEmits).toBeGreaterThan(0);
    expect(finite).toBe(true);
    const before = walkEmits;
    pm.update(w, mesh, 0.05, 3, 0.4, 200, 200, 34, emitter);
    expect(walkEmits).toBe(before);
    pm.dispose();
    expect(pm.walkTrips.walkers.length).toBe(0);
  });
});
