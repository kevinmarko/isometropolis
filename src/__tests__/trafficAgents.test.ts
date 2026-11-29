/**
 * TrafficManager car behaviour: round-robin seeding across the whole city, no rebuild on utility-flag changes (and
 * agents survive unrelated rebuilds), car-following gaps and queues, one-way OD streams, stop line before the first
 * junction, counter-clockwise roundabouts with no entry pop, and buses on vertical bus_tram runs.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { TerrainMeshCache } from '../render/terrainMesh.ts';
import { TrafficManager } from '../render3d/dynamic/traffic.ts';
import type { DynamicEmitter } from '../render3d/dynamic/types.ts';
import { WorldState } from '../sim/engine.ts';
import type { Tile } from '../types.ts';

interface TStream {
  spline: { totalLen: number; xs: ArrayLike<number> };
  isOd?: boolean;
  isBusTram: boolean;
}
interface TAgent {
  streamIdx: number;
  s: number;
  dir: 1 | -1;
  speed: number;
  archetype: string;
  laneSlot: number;
}
interface Internals {
  streams: TStream[];
  agents: TAgent[];
}
const inner = (tm: TrafficManager): Internals => tm as unknown as Internals;

const NOOP: DynamicEmitter = { emitVehicle() {}, emitWake() {}, emitTrailFromPoints() {} };

function arena(x0 = 0, x1 = 256, y0 = 0, y1 = 256): WorldState {
  const w = new WorldState();
  w.infiniteMana = true;
  for (const c of w.civs) {
    c.autoBuild = false;
    c.era = 3;
  }
  for (let y = y0; y < y1; y++) {
    for (let x = x0; x < x1; x++) {
      const t = w.tiles[y][x];
      t.terrain = 'grass';
      t.elevation = 1;
      t.structure = 'none';
      t.zone = 'none';
      t.resourceNode = 'none';
      t.buildProgress = 100;
      t.multiTileOrigin = null;
      t.multiTileSize = null;
      t.elevatedDeck = undefined;
      t.roadStyle = undefined;
      t.roadDir = undefined;
      t.diagEdges = undefined;
      t.tunnelTube = undefined;
      t.isTunnel = undefined;
      t.hasOverpass = undefined;
    }
  }
  return w;
}

function road(w: WorldState, x: number, y: number, style: Tile['roadStyle'] = 'street'): Tile {
  const t = w.tiles[y][x];
  t.structure = 'road';
  t.roadStyle = style;
  t.buildProgress = 100;
  return t;
}
const hRun = (w: WorldState, y: number, x0: number, x1: number, style: Tile['roadStyle'] = 'street') => {
  for (let x = x0; x <= x1; x++) road(w, x, y, style);
};
const vRun = (w: WorldState, x: number, y0: number, y1: number, style: Tile['roadStyle'] = 'street') => {
  for (let y = y0; y <= y1; y++) road(w, x, y, style);
};
const mesh = (w: WorldState): TerrainMeshCache => {
  const m = new TerrainMeshCache();
  m.rebuildIfNeeded(w.tiles, w.renderDirtyVersion);
  return m;
};

/** Smallest circular centre-to-centre gap between consecutive cars sharing a stream/direction/lane. */
function minGap(tm: TrafficManager): number {
  const { streams, agents } = inner(tm);
  const groups = new Map<number, number[]>();
  for (const a of agents) {
    const key = (a.streamIdx * 2 + (a.dir > 0 ? 1 : 0)) * 2 + (a.laneSlot & 1);
    const list = groups.get(key);
    if (list) list.push(a.s);
    else groups.set(key, [a.s]);
  }
  let best = Infinity;
  for (const [key, list] of groups) {
    if (list.length < 2) continue;
    const len = streams[Math.floor(key / 4)].spline.totalLen;
    list.sort((p, q) => p - q);
    for (let i = 1; i < list.length; i++) best = Math.min(best, list[i] - list[i - 1]);
    best = Math.min(best, list[0] + len - list[list.length - 1]);
  }
  return best;
}

describe('TrafficManager seeding', () => {
  it('spreads the 600-car budget over every stream instead of starving the late ones', () => {
    const w = arena();
    for (let y = 6; y < 148; y += 2) hRun(w, y, 6, 146);
    for (let x = 6; x < 148; x += 2) vRun(w, x, 6, 146);
    const tm = new TrafficManager();
    tm.update(w, mesh(w), 0.05, 0, 0, 60, 60, 0, NOOP);
    const { streams, agents } = inner(tm);
    expect(streams.length).toBeGreaterThan(120);
    expect(agents.length).toBe(600);
    const seeded = new Set(agents.map((a) => a.streamIdx));
    // The very last (vertical) streams, which stream-order seeding used to starve, have cars
    for (let si = streams.length - 5; si < streams.length; si++) expect(seeded.has(si)).toBe(true);
    // ...and so does (nearly) every stream
    expect(seeded.size).toBeGreaterThanOrEqual(streams.length - 2);
  });

  it('seeds deterministically', () => {
    const w = arena();
    for (let y = 6; y < 148; y += 2) hRun(w, y, 6, 146);
    const a = new TrafficManager();
    const b = new TrafficManager();
    a.update(w, mesh(w), 0.05, 0, 0, 60, 60, 0, NOOP);
    b.update(w, mesh(w), 0.05, 0, 0, 60, 60, 0, NOOP);
    expect(inner(a).agents.map((g) => [g.streamIdx, g.s, g.dir])).toEqual(
      inner(b).agents.map((g) => [g.streamIdx, g.s, g.dir])
    );
  });

  it('gives vertical bus_tram runs buses (symmetric with horizontal runs)', () => {
    const w = arena();
    vRun(w, 50, 30, 45, 'bus_tram');
    const tm = new TrafficManager();
    tm.update(w, mesh(w), 0.05, 0, 0, 50, 40, 0, NOOP);
    const { streams, agents } = inner(tm);
    const si = streams.findIndex((s) => s.isBusTram);
    expect(si).toBeGreaterThanOrEqual(0);
    expect(agents.some((a) => a.streamIdx === si && a.archetype === 'bus')).toBe(true);
  });
});

describe('TrafficManager rebuild policy', () => {
  afterEach(() => vi.restoreAllMocks());

  it('ignores utility-flag changes; on a road change it rebuilds but unchanged streams keep their very same cars', () => {
    let clock = 0;
    vi.spyOn(performance, 'now').mockImplementation(() => clock);
    const w = arena();
    hRun(w, 40, 20, 50);
    hRun(w, 60, 20, 80);
    const m = mesh(w);
    const tm = new TrafficManager();
    tm.update(w, m, 0.05, 0, 0, 30, 40, 0, NOOP);
    expect(tm.rebuildCount).toBe(1);

    const before = inner(tm).agents.slice();
    const tile = w.tiles[40][30];
    tile.powered = !tile.powered;
    tile.missingUtility = 'power' as Tile['missingUtility'];
    tile.hasBusStop = true;
    w.renderDirtyVersion++;
    clock += 1000;
    tm.update(w, m, 0.05, 0.05, 0, 30, 40, 0, NOOP);
    expect(tm.rebuildCount).toBe(1);
    expect(inner(tm).agents).toEqual(before);
    for (let i = 0; i < before.length; i++) expect(inner(tm).agents[i]).toBe(before[i]);

    // Extend the upper street only: the lower (longer) street is untouched so its very same car objects survive
    const lowerStream = inner(tm).streams.findIndex((s) => s.spline.totalLen > 40);
    const lowerBefore = before.filter((a) => a.streamIdx === lowerStream);
    expect(lowerBefore.length).toBeGreaterThan(0);
    road(w, 51, 40);
    w.renderDirtyVersion++;
    // Within the topology-check interval the full-map hash is deferred, then the change is picked up
    clock += 10;
    tm.update(w, m, 0.05, 0.1, 0, 30, 40, 0, NOOP);
    expect(tm.rebuildCount).toBe(1);
    clock += 1000;
    tm.update(w, m, 0.05, 0.15, 0, 30, 40, 0, NOOP);
    expect(tm.rebuildCount).toBe(2);
    const survivors = inner(tm).agents.filter((a) => lowerBefore.includes(a));
    expect(survivors.length).toBe(lowerBefore.length);
  });
});

describe('TrafficManager car-following', () => {
  it('keeps a gap and queues behind a stopped car at a red light for hundreds of frames', () => {
    const w = arena();
    hRun(w, 60, 10, 100);
    vRun(w, 55, 40, 80);
    const m = mesh(w);
    const tm = new TrafficManager();
    const red = 0.6 * 8.4; // east-west axis red, north-south green
    let worst = Infinity;
    for (let i = 0; i < 700; i++) {
      tm.update(w, m, 0.05, red, 0, 55, 60, 0, NOOP);
      if (i > 3) worst = Math.min(worst, minGap(tm));
    }
    expect(worst).toBeGreaterThanOrEqual(0.29);
    expect(inner(tm).agents.filter((a) => a.speed < 0.05).length).toBeGreaterThanOrEqual(2);
  });

  it('cars of different top speeds never overlap on free-flowing roads', () => {
    const w = arena();
    hRun(w, 60, 10, 140);
    vRun(w, 20, 10, 80, 'avenue_4lane');
    const m = mesh(w);
    const tm = new TrafficManager();
    let worst = Infinity;
    for (let i = 0; i < 1500; i++) {
      tm.update(w, m, 0.05, i * 0.05, 0, 60, 60, 0, NOOP);
      if (i > 3) worst = Math.min(worst, minGap(tm));
    }
    expect(worst).toBeGreaterThanOrEqual(0.29);
  });

  it('waits at the stop line before the first of two back-to-back junctions, never inside the box', () => {
    const w = arena();
    hRun(w, 60, 10, 100);
    vRun(w, 55, 40, 80);
    vRun(w, 56, 40, 80);
    const m = mesh(w);
    const tm = new TrafficManager();
    const red = 0.6 * 8.4;
    for (let i = 0; i < 900; i++) tm.update(w, m, 0.05, red, 0, 55, 60, 0, NOOP);
    const { streams, agents } = inner(tm);
    let waiting = 0;
    for (const a of agents) {
      if (a.speed > 0.05) continue;
      const st = streams[a.streamIdx];
      if (Math.abs(st.spline.xs[st.spline.xs.length - 1] - st.spline.xs[0]) < 50) continue; // horizontal run only
      const x = st.spline.xs[0] + a.s;
      expect(x < 55 || x >= 57).toBe(true);
      waiting++;
    }
    expect(waiting).toBeGreaterThan(0);
  });
});

describe('TrafficManager OD streams', () => {
  it('run origin -> destination only and do not double the density of the street under them', () => {
    const w = arena();
    hRun(w, 60, 10, 60);
    const path = [];
    for (let x = 10; x <= 60; x++) path.push({ x, y: 60 });
    w.odFlowIndex = new Map([
      [
        'a',
        [
          {
            origin: path[0],
            dest: path[path.length - 1],
            category: 'commute',
            primaryMode: 'car',
            trips: 10,
            travelMin: 5,
            path,
          },
        ],
      ],
    ]) as WorldState['odFlowIndex'];
    const tm = new TrafficManager();
    const m = mesh(w);
    for (let i = 0; i < 200; i++) tm.update(w, m, 0.05, i * 0.05, 0, 30, 60, 0, NOOP);
    const { streams, agents } = inner(tm);
    const odIdx = streams.map((s, i) => (s.isOd ? i : -1)).filter((i) => i >= 0);
    expect(odIdx.length).toBe(1);
    const odAgents = agents.filter((a) => odIdx.includes(a.streamIdx));
    expect(odAgents.length).toBeGreaterThan(1);
    expect(odAgents.every((a) => a.dir === 1)).toBe(true);
    expect(agents.filter((a) => !odIdx.includes(a.streamIdx)).length).toBe(0);
  });

  it('rebuilds when the solver publishes new routes under the same origin keys, not for an identical republish', () => {
    const w = arena();
    hRun(w, 60, 10, 60);
    hRun(w, 70, 10, 60);
    const flowAt = (y: number) => {
      const path = [];
      for (let x = 10; x <= 60; x++) path.push({ x, y });
      return new Map([
        ['a', [{ origin: path[0], dest: path[path.length - 1], category: 'commute', primaryMode: 'car', trips: 10, travelMin: 5, path }]],
      ]) as WorldState['odFlowIndex'];
    };
    w.odFlowIndex = flowAt(60);
    const tm = new TrafficManager();
    const m = mesh(w);
    tm.update(w, m, 0.05, 0, 0, 30, 60, 0, NOOP);
    expect(tm.rebuildCount).toBe(1);
    w.odFlowIndex = flowAt(60); // new Map, same routes
    tm.update(w, m, 0.05, 0.05, 0, 30, 60, 0, NOOP);
    expect(tm.rebuildCount).toBe(1);
    w.odFlowIndex = flowAt(70); // same key count, new route
    tm.update(w, m, 0.05, 0.1, 0, 30, 60, 0, NOOP);
    expect(tm.rebuildCount).toBe(2);
  });
});

describe('TrafficManager roundabouts', () => {
  it('right-hand traffic circulates counter-clockwise for both stream directions, without popping on entry', () => {
    for (const dir of [1, -1] as const) {
      const w = arena();
      hRun(w, 60, 40, 44);
      const rt = w.tiles[60][42];
      rt.structure = 'roundabout';
      rt.roadStyle = undefined;
      const m = mesh(w);
      const tm = new TrafficManager();
      tm.update(w, m, 0.05, 0, 0, 42, 60, 0, NOOP);
      const agents = inner(tm).agents;
      expect(agents.length).toBe(1);
      agents[0].dir = dir;
      agents[0].s = dir > 0 ? 0.2 : inner(tm).streams[0].spline.totalLen - 0.2;
      const pts: Array<{ x: number; z: number; dx: number; dz: number }> = [];
      const em: DynamicEmitter = {
        emitVehicle(_a, x, _y, z, dx, _dy, dz) {
          pts.push({ x, z, dx, dz });
        },
        emitWake() {},
        emitTrailFromPoints() {},
      };
      for (let i = 0; i < 400; i++) tm.update(w, m, 0.05, 0, 0, 42, 60, 1000, em);
      const inTile = pts.filter((p) => Math.floor(p.x) === 42 && Math.floor(p.z) === 60);
      expect(inTile.length).toBeGreaterThan(10);
      // Counter-clockwise on screen (x east, z south): d(theta)/dt = rx*dz - rz*dx < 0 on the ring
      let ringSamples = 0;
      for (const p of inTile) {
        const rx = p.x - 42.5;
        const rz = p.z - 60.5;
        const r = Math.hypot(rx, rz);
        if (r < 0.2 || r > 0.35) continue;
        ringSamples++;
        expect(rx * p.dz - rz * p.dx).toBeLessThan(0);
      }
      expect(ringSamples).toBeGreaterThan(2);
      // Continuity: consecutive in-tile samples move only a car-step (no 0.14-tile pop)
      let maxStep = 0;
      for (let i = 1; i < pts.length; i++) {
        const a = pts[i - 1];
        const b = pts[i];
        if (Math.floor(a.x) !== 42 || Math.floor(b.x) !== 42) continue;
        maxStep = Math.max(maxStep, Math.hypot(b.x - a.x, b.z - a.z));
      }
      expect(maxStep).toBeLessThan(0.1);
    }
  });
});
