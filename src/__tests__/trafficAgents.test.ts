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
  bnS?: number;
  congested?: boolean;
}
interface TAgent {
  streamIdx: number;
  s: number;
  dir: 1 | -1;
  speed: number;
  archetype: string;
  laneSlot: number;
  respawnIn: number;
  turnCount?: number;
}
interface Internals {
  streams: TStream[];
  agents: TAgent[];
}
const inner = (tm: TrafficManager): Internals => tm as unknown as Internals;

const NOOP: DynamicEmitter = { emitVehicle() {}, emitWake() {}, emitTrailFromPoints() {}, emitLight() {} };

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

describe('TrafficManager bus_lane runs', () => {
  it('give bus_lane runs buses like bus_tram runs', () => {
    const w = arena();
    hRun(w, 40, 20, 40, 'bus_lane' as Tile['roadStyle']);
    const tm = new TrafficManager();
    tm.update(w, mesh(w), 0.05, 0, 0, 30, 40, 0, NOOP);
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
        emitTrailFromPoints() {}, emitLight() {},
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

function setLoad(w: WorldState, y: number, x0: number, x1: number, load: number): void {
  for (let x = x0; x <= x1; x++) w.tiles[y][x].trafficLoad = load;
}
function streamAt(tm: TrafficManager, y: number): number {
  return inner(tm).streams.findIndex((st) => Math.round(zOf(st) - 0.5) === y);
}
function zOf(st: TStream): number {
  return (st.spline as unknown as { zs: ArrayLike<number> }).zs[0];
}
function countOn(tm: TrafficManager, si: number): number {
  return inner(tm).agents.filter((a) => a.streamIdx === si).length;
}

describe('TrafficManager load-driven density, queues and OD respawn', () => {
  it('a busy road gets more cars than a quiet one, and counts re-balance on load change without a rebuild', () => {
    const w = arena();
    hRun(w, 60, 10, 60);
    hRun(w, 70, 10, 60);
    setLoad(w, 60, 10, 60, 85);
    setLoad(w, 70, 10, 60, 5);
    const m = mesh(w);
    const tm = new TrafficManager();
    tm.update(w, m, 0.05, 0, 0, 50, 60, 0, NOOP);
    const busy = streamAt(tm, 60);
    const quiet = streamAt(tm, 70);
    expect(busy).toBeGreaterThanOrEqual(0);
    expect(quiet).toBeGreaterThanOrEqual(0);
    expect(countOn(tm, busy)).toBeGreaterThan(countOn(tm, quiet) * 2);
    expect(countOn(tm, quiet)).toBeGreaterThanOrEqual(1);

    // Loads swap: the cars re-balance with no rebuild, and surviving cars never teleport.
    setLoad(w, 60, 10, 60, 5);
    setLoad(w, 70, 10, 60, 85);
    const before = new Map(inner(tm).agents.map((a) => [a, a.s]));
    let maxJump = 0;
    for (let i = 0; i < 400; i++) {
      tm.update(w, m, 0.05, i * 0.05, 0, 50, 60, 0, NOOP);
      for (const a of inner(tm).agents) {
        const prev = before.get(a);
        if (prev !== undefined) {
          const d = Math.abs(a.s - prev);
          if (d < 20) maxJump = Math.max(maxJump, d); // the long street wraps once a car reaches its end
          before.set(a, a.s);
        }
      }
    }
    expect(tm.rebuildCount).toBe(1);
    expect(maxJump).toBeLessThan(0.25);
    expect(countOn(tm, streamAt(tm, 70))).toBeGreaterThan(countOn(tm, streamAt(tm, 60)) * 2);
  });

  it('a congested stream runs slower and packs its cars closer, with a queue before the bottleneck', () => {
    const w = arena();
    hRun(w, 60, 10, 60);
    hRun(w, 70, 10, 60);
    setLoad(w, 60, 10, 60, 95);
    setLoad(w, 70, 10, 60, 10);
    w.tiles[60][40].bottleneckDelaySec = 30;
    const m = mesh(w);
    const tm = new TrafficManager();
    const spacing: number[] = [];
    const speed: number[] = [];
    const queued: number[] = [];
    const free: number[] = [];
    for (let i = 0; i < 700; i++) {
      tm.update(w, m, 0.05, i * 0.05, 0, 50, 60, 0, NOOP);
      if (i < 300) continue;
      const { streams, agents } = inner(tm);
      const jam = streamAt(tm, 60);
      const calm = streamAt(tm, 70);
      for (const a of agents) {
        if (a.streamIdx === jam) {
          const d = a.dir * (streams[jam].bnS! - a.s);
          if (d > 0 && d < 1.5) queued.push(a.speed);
          else if (d > 5) free.push(a.speed);
        }
      }
      if (i % 50 === 0) {
        const gaps = (si: number) => {
          const ss = agents.filter((a) => a.streamIdx === si && a.dir === 1).map((a) => a.s).sort((p, q) => p - q);
          let sum = 0;
          for (let k = 1; k < ss.length; k++) sum += ss[k] - ss[k - 1];
          return ss.length > 1 ? sum / (ss.length - 1) : Infinity;
        };
        spacing.push(gaps(calm) / gaps(jam));
        speed.push(
          mean(agents.filter((a) => a.streamIdx === calm).map((a) => a.speed)) /
            Math.max(1e-6, mean(agents.filter((a) => a.streamIdx === jam).map((a) => a.speed)))
        );
      }
    }
    const { streams } = inner(tm);
    expect(streams[streamAt(tm, 60)].congested).toBe(true);
    expect(streams[streamAt(tm, 60)].bnS).toBeGreaterThan(0);
    expect(mean(spacing)).toBeGreaterThan(1.5); // jam cars are much closer together
    expect(mean(speed)).toBeGreaterThan(1.15); // ...and slower than the calm road's cars
    expect(queued.length).toBeGreaterThan(0);
    expect(mean(queued)).toBeLessThan(mean(free) * 0.8); // queue crawling into the bottleneck
    expect(minGap(tm)).toBeGreaterThanOrEqual(0.29);
  });

  it('OD cars start at the origin, leave at the destination and respawn at the origin without a visible jump', () => {
    const w = arena();
    hRun(w, 60, 10, 40);
    setLoad(w, 60, 10, 40, 40);
    const path = [];
    for (let x = 10; x <= 40; x++) path.push({ x, y: 60 });
    w.odFlowIndex = new Map([
      ['a', [{ origin: path[0], dest: path[path.length - 1], category: 'commute', primaryMode: 'car', trips: 10, travelMin: 5, path }]],
    ]) as WorldState['odFlowIndex'];
    const emitted: number[] = [];
    const em: DynamicEmitter = { ...NOOP, emitVehicle: (_a, x) => void emitted.push(x) };
    const tm = new TrafficManager();
    const m = mesh(w);
    tm.update(w, m, 0.05, 0, 0, 30, 60, 0, em);
    const odIdx = inner(tm).streams.findIndex((s) => s.isOd);
    const od = inner(tm).agents.filter((a) => a.streamIdx === odIdx);
    expect(od.length).toBeGreaterThan(1);
    expect(od.every((a) => a.s < 0.5)).toBe(true); // everyone starts at the origin end
    const len = inner(tm).streams[odIdx].spline.totalLen;
    const last = new Map(od.map((a) => [a, a.s]));
    let respawns = 0;
    for (let i = 0; i < 2600; i++) {
      emitted.length = 0;
      tm.update(w, m, 0.1, i * 0.1, 0, 30, 60, 0, em);
      for (const a of od) {
        const prev = last.get(a)!;
        if (a.s < prev - 0.5) {
          respawns++;
          expect(prev).toBeGreaterThan(len - 1.2); // it left through the destination...
          expect(a.s).toBeLessThan(0.2); // ...and re-enters at the origin
          expect(a.respawnIn).toBeGreaterThan(0); // off-street (not drawn) while it jumps
        }
        last.set(a, a.s);
      }
    }
    expect(respawns).toBeGreaterThan(1);
  });

  it('never exceeds the 600-car budget while loads swing', () => {
    const w = arena();
    for (let y = 6; y < 148; y += 2) hRun(w, y, 6, 146);
    for (let x = 6; x < 148; x += 2) vRun(w, x, 6, 146);
    const setAll = (v: number) => {
      for (let y = 6; y <= 146; y++) for (let x = 6; x <= 146; x++) if (w.tiles[y][x].structure === 'road') w.tiles[y][x].trafficLoad = v;
    };
    setAll(100);
    const m = mesh(w);
    const tm = new TrafficManager();
    let peak = 0;
    for (let i = 0; i < 260; i++) {
      if (i === 60) setAll(3);
      if (i === 140) setAll(95);
      tm.update(w, m, 0.05, i * 0.05, 0, 60, 60, 0, NOOP);
      peak = Math.max(peak, inner(tm).agents.length);
      expect(inner(tm).agents.length).toBeLessThanOrEqual(600);
    }
    expect(peak).toBe(600);
  });
});

function mean(xs: number[]): number {
  return xs.length ? xs.reduce((p, q) => p + q, 0) / xs.length : 0;
}

describe('cars behind buses', () => {
  it('queue behind a stopped bus in their lane and do not drive through it', async () => {
    const { CarOccupancy } = await import('../render3d/dynamic/carOccupancy.ts');
    const w = arena();
    hRun(w, 60, 10, 100);
    for (let x = 15; x <= 95; x++) w.tiles[60][x].trafficLoad = 55;
    const m = mesh(w);
    const tm = new TrafficManager();
    // Probe the lanes: eastbound and westbound emitted z
    let zEast = NaN;
    let zWest = NaN;
    const probe: DynamicEmitter = {
      ...NOOP,
      emitVehicle(_id, _x, _y, z, dx) {
        if (dx > 0.9) zEast = z;
        else if (dx < -0.9) zWest = z;
      },
    };
    tm.update(w, m, 0.05, 0, 0, 55, 60, 200, probe);
    expect(Number.isFinite(zEast) && Number.isFinite(zWest)).toBe(true);
    // A stopped bus in each direction at x = 60 (rear end at 60 eastbound, 61 westbound)
    const buses = new CarOccupancy(4);
    const cars: { x: number; dx: number }[] = [];
    const rec: DynamicEmitter = { ...NOOP, emitVehicle: (_id, x, _y, _z, dx) => void cars.push({ x, dx }) };
    let overlaps = 0;
    let queuedFrames = 0;
    let maxQueuedEast = 0;
    // Allow calm-paced cars time to reach the stopped bus while holding well under BUS_PATIENCE_SEC (10s queuing)
    for (let i = 0; i < 360; i++) {
      buses.reset();
      buses.add(60, zEast, 1, 0, 0);
      buses.add(61, zWest, -1, 0, 0);
      cars.length = 0;
      tm.update(w, m, 0.05, 0.05 * (i + 1), 0, 55, 60, 200, rec, buses);
      if (i < 60) continue; // cars seeded inside the bus drive off
      let queuedEast = 0;
      for (const c of cars) {
        // Car front inside the bus (bus is ~0.33 long ahead of its rear end)
        if (c.dx > 0.9 && c.x + 0.08 > 60.02 && c.x < 60.3) overlaps++;
        if (c.dx < -0.9 && c.x - 0.08 < 60.98 && c.x > 60.7) overlaps++;
        if (c.dx > 0.9 && c.x > 59.4 && c.x < 60) queuedEast++;
      }
      if (queuedEast > 0) {
        queuedFrames++;
        if (queuedEast > maxQueuedEast) maxQueuedEast = queuedEast;
        if (queuedFrames >= 40) break;
      }
    }
    expect(overlaps).toBe(0);
    expect(maxQueuedEast).toBeGreaterThanOrEqual(1);
  });
});

describe('surface corner turning at intersections', () => {
  it('turns non-OD surface cars onto perpendicular crossing streets while keeping minGap >= 0.29', () => {
    const w = arena();
    hRun(w, 60, 20, 100);
    vRun(w, 60, 20, 100);
    for (let x = 20; x <= 100; x++) w.tiles[60][x].trafficLoad = 45;
    for (let y = 20; y <= 100; y++) w.tiles[y][60].trafficLoad = 45;
    const m = mesh(w);
    const tm = new TrafficManager();

    const minLinearGap = (): number => {
      const { agents } = inner(tm);
      const groups = new Map<number, number[]>();
      for (const ag of agents) {
        const key = (ag.streamIdx * 2 + (ag.dir > 0 ? 1 : 0)) * 2 + (ag.laneSlot & 1);
        const list = groups.get(key);
        if (list) list.push(ag.s);
        else groups.set(key, [ag.s]);
      }
      let best = Infinity;
      for (const list of groups.values()) {
        if (list.length < 2) continue;
        list.sort((p, q) => p - q);
        for (let i = 1; i < list.length; i++) best = Math.min(best, list[i] - list[i - 1]);
      }
      return best;
    };

    let sawTurn = false;
    let lowestGap = Infinity;
    for (let i = 0; i < 420; i++) {
      tm.update(w, m, 0.1, 0.1 * (i + 1), 0, 60, 60, 200, NOOP);
      const { agents } = inner(tm);
      if (agents.some((a) => (a.turnCount ?? 0) > 0)) sawTurn = true;
      const g = minLinearGap();
      if (g < Infinity && g < lowestGap) lowestGap = g;
    }

    expect(sawTurn).toBe(true);
    expect(lowestGap).toBeGreaterThanOrEqual(0.29);
  });
});
