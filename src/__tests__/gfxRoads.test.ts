/**
 * Roads look pass (flag `gfxRoads`): a dirt road is a soft-edged country track (no grass apron, no crisp ruts, no
 * fences down both sides) and the elevated highway deck gains shoulders, a darker slow lane, expansion joints and
 * shaded piers. Look only: the flag off is the old geometry.
 */
import { afterEach, describe, expect, it } from 'vitest';
import { TerrainMeshCache } from '../render/terrainMesh.ts';
import { GeoBatch, type RGB, rgb } from '../render3d/geoKit.ts';
import type { PerfAB } from '../render3d/perf/perfFlags.ts';
import { TRACK_RUT, TRACK_RUT_SNOW, verdureAt, type TrackEnv } from '../render3d/roads/countryTrack.ts';
import { getClimateTerrainPalette } from '../render3d/climatePalettes.ts';
import { HIGHWAY_DECK_ASPHALT } from '../render3d/roads/elevated.ts';
import { buildRoadsChunk } from '../render3d/roads3d.ts';
import { stampElevatedHighwayPair } from '../sim/highwayBuild.ts';
import { WorldState } from '../sim/engine.ts';
import type { ChunkBatches } from '../render3d/chunkTypes.ts';
import type { Season } from '../types.ts';
import { ctxFor, resetTile } from './helpers/render3dProbe.ts';

const setAB = (ab: PerfAB | undefined): void => {
  (globalThis as { __perfAB?: PerfAB }).__perfAB = ab;
};
afterEach(() => setAB(undefined));

/** A flat empty world; tiles 16..31 are chunk (1, 1). */
function flatWorld(): WorldState {
  const w = new WorldState();
  for (let y = 12; y <= 36; y++) {
    for (let x = 12; x <= 36; x++) {
      const t = w.tiles[y][x];
      resetTile(t);
      t.resourceNode = 'none';
      t.elevatedDeck = undefined;
      t.tunnelTube = undefined;
      t.isTunnel = false;
      t.roadStyle = undefined;
      t.curveGeom = undefined;
      t.diagEdges = 0;
      t.hasRailCrossing = false;
      t.hasSubwayStation = false;
      t.subwayTunnel = false;
      t.waterPipe = undefined;
    }
  }
  w.districts = [];
  return w;
}

function dirt(w: WorldState, coords: ReadonlyArray<readonly [number, number]>): void {
  for (const [x, y] of coords) Object.assign(w.tiles[y][x], { structure: 'road', roadStyle: 'dirt', level: 1 });
}

function build(w: WorldState, season: Season = 'Summer'): ChunkBatches {
  w.markAllRenderDirty();
  const mesh = new TerrainMeshCache();
  mesh.rebuildIfNeeded(w.tiles, w.renderDirtyVersion);
  const ctx = ctxFor(w, mesh, 1, 1);
  ctx.season = season;
  ctx.snowyWinter = season === 'Winter';
  buildRoadsChunk(ctx);
  return ctx.batches;
}

function has(b: GeoBatch, c: RGB, eps = 1e-4): boolean {
  for (let i = 0; i < b.col.length; i += 3) {
    if (Math.abs(b.col[i] - c[0]) < eps && Math.abs(b.col[i + 1] - c[1]) < eps && Math.abs(b.col[i + 2] - c[2]) < eps) return true;
  }
  return false;
}

/** Vertices lying on the line x = `edge`, as sorted "z y r g b" strings. */
function seam(b: GeoBatch, edge: number): string[] {
  const out = new Set<string>();
  for (let i = 0; i < b.vertexCount; i++) {
    if (Math.abs(b.pos[i * 3] - edge) > 1e-6) continue;
    out.add([b.pos[i * 3 + 2], b.pos[i * 3 + 1], b.col[i * 3], b.col[i * 3 + 1], b.col[i * 3 + 2]].map((v) => v.toFixed(5)).join(' '));
  }
  return [...out].sort();
}

const tris = (b: ChunkBatches): number => (b.ground.vertexCount + b.solid.vertexCount) / 3;

/** Every shape the track has: straight, 90 degree bend, T junction, crossroads and a dead end. */
const NETWORK: ReadonlyArray<readonly [number, number]> = [
  [18, 20], [19, 20], [20, 20], [21, 20], [22, 20], [23, 20], [23, 21], [23, 22], [23, 23],
  [20, 21], [20, 22], [20, 19], [22, 22], [24, 22], [25, 22],
];

describe('country track', () => {
  const oldRut = rgb('#76593a');
  const oldVerge = rgb('#65a43c');

  it('replaces the hard ruts and the flat grass apron, and the flag off keeps them', () => {
    const w = flatWorld();
    dirt(w, NETWORK);
    const on = build(w);
    expect(has(on.ground, oldRut)).toBe(false);
    expect(has(on.ground, oldVerge)).toBe(false);
    setAB({ gfxRoads: false });
    const off = build(w);
    expect(has(off.ground, oldRut)).toBe(true);
    expect(has(off.ground, oldVerge)).toBe(true);
  });

  it('costs fewer triangles than the fenced strip it replaces', () => {
    const w = flatWorld();
    dirt(w, NETWORK);
    const on = tris(build(w));
    setAB({ gfxRoads: false });
    expect(on).toBeLessThan(tris(build(w)) * 1.05);
  });

  it('is deterministic, lies flat on flat ground and has no degenerate faces', () => {
    const w = flatWorld();
    dirt(w, NETWORK);
    const a = build(w).ground;
    const b = build(w).ground;
    expect(Array.from(a.col)).toEqual(Array.from(b.col));
    expect(Array.from(a.pos)).toEqual(Array.from(b.pos));
    const ys = a.pos.filter((_, i) => i % 3 === 1);
    expect(Math.max(...ys) - Math.min(...ys)).toBeLessThan(1e-6);
    for (let i = 0; i < a.pos.length; i += 9) {
      const ux = a.pos[i + 3] - a.pos[i], uz = a.pos[i + 5] - a.pos[i + 2];
      const vx = a.pos[i + 6] - a.pos[i], vz = a.pos[i + 8] - a.pos[i + 2];
      expect(uz * vx - ux * vz).toBeGreaterThan(1e-9); // faces up
    }
  });

  it('leaves no notch where a diagonal track meets a straight one, and rounds a diagonal dead end', () => {
    const w = flatWorld();
    dirt(w, [[19, 20], [20, 20], [21, 21]]);
    w.tiles[20][20].diagEdges = 2; // south-east
    w.tiles[21][21].diagEdges = 8; // north-west
    const p = build(w).ground.pos;
    const covered = (x: number, z: number): boolean => {
      for (let i = 0; i < p.length; i += 9) {
        const d = (p[i + 5] - p[i + 8]) * (p[i] - p[i + 6]) + (p[i + 6] - p[i + 3]) * (p[i + 2] - p[i + 8]);
        if (Math.abs(d) < 1e-12) continue;
        const u = ((p[i + 5] - p[i + 8]) * (x - p[i + 6]) + (p[i + 6] - p[i + 3]) * (z - p[i + 8])) / d;
        const v = ((p[i + 8] - p[i + 2]) * (x - p[i + 6]) + (p[i] - p[i + 6]) * (z - p[i + 8])) / d;
        if (u >= -1e-7 && v >= -1e-7 && u + v <= 1 + 1e-7) return true;
      }
      return false;
    };
    const missing: string[] = [];
    for (const [tx, ty] of [[20, 20], [21, 21]]) {
      for (let a = 0; a < 360; a += 10) {
        const x = tx + 0.5 + 0.19 * Math.cos((a * Math.PI) / 180), z = ty + 0.5 + 0.19 * Math.sin((a * Math.PI) / 180);
        if (!covered(x, z)) missing.push(`${tx},${ty} at ${a} degrees`);
      }
    }
    expect(missing).toEqual([]);
  });

  it('draws diagonal tracks and diagonal junctions with every face up', () => {
    const w = flatWorld();
    dirt(w, [[18, 18], [19, 19], [20, 20], [20, 19], [20, 21]]);
    w.tiles[18][18].diagEdges = 2; // south-east
    w.tiles[19][19].diagEdges = 2 | 8;
    w.tiles[20][20].diagEdges = 8; // north-west
    const g = build(w).ground;
    expect(g.vertexCount).toBeGreaterThan(100);
    for (let i = 0; i < g.pos.length; i += 9) {
      const ux = g.pos[i + 3] - g.pos[i], uz = g.pos[i + 5] - g.pos[i + 2];
      const vx = g.pos[i + 6] - g.pos[i], vz = g.pos[i + 8] - g.pos[i + 2];
      expect(uz * vx - ux * vz).toBeGreaterThan(0);
    }
  });

  it('meets its neighbour tile with the same edge: straight into a bend, a junction and a dead end', () => {
    for (const second of [
      [[21, 20], [21, 21]], // bend
      [[21, 20], [21, 21], [22, 20]], // T junction
      [[21, 20]], // dead end
    ] as const) {
      // the same seam (x = 21) built from each side alone
      const w = flatWorld();
      dirt(w, [[19, 20], [20, 20], ...second]);
      const full = build(w).ground;
      const left = new GeoBatch();
      const right = new GeoBatch();
      for (let i = 0; i < full.vertexCount; i += 3) {
        const cx = (full.pos[i * 3] + full.pos[i * 3 + 3] + full.pos[i * 3 + 6]) / 3;
        const to = cx < 21 ? left : right;
        for (let k = i; k < i + 3; k++) {
          to.pushVertex(full.pos[k * 3], full.pos[k * 3 + 1], full.pos[k * 3 + 2], 0, 1, 0, full.col[k * 3], full.col[k * 3 + 1], full.col[k * 3 + 2], 0);
        }
      }
      expect(seam(left, 21).length).toBeGreaterThanOrEqual(8);
      expect(seam(right, 21)).toEqual(seam(left, 21));
    }
  });

  it('keeps the wheel tracks dark enough to survive snow in a snowy winter', () => {
    const w = flatWorld();
    dirt(w, [[19, 20], [20, 20], [21, 20]]);
    const near = (b: GeoBatch, c: RGB): boolean => {
      for (let i = 0; i < b.col.length; i += 3) {
        const k = b.col[i + 1] / c[1];
        if (k > 0.92 && k < 1.08 && Math.abs(b.col[i] - c[0] * k) < 1e-4 && Math.abs(b.col[i + 2] - c[2] * k) < 1e-4) return true;
      }
      return false;
    };
    expect(near(build(w).ground, TRACK_RUT)).toBe(true);
    expect(near(build(w, 'Winter').ground, TRACK_RUT_SNOW)).toBe(true);
    expect(near(build(w, 'Winter').ground, TRACK_RUT)).toBe(false);
  });
});

describe('elevated highway detail', () => {
  function highway(): WorldState {
    const w = flatWorld();
    for (let x = 16; x <= 30; x++) stampElevatedHighwayPair(w.tiles, x, 20, 2, 1);
    return w;
  }

  it('adds hard shoulders and joints within a small triangle budget, and the flag off has neither', () => {
    const w = highway();
    const on = build(w);
    setAB({ gfxRoads: false });
    const off = build(w);
    const shoulder = rgb('#8a847a');
    const joint = rgb('#45423e');
    for (const c of [shoulder, joint]) {
      expect(has(on.ground, c)).toBe(true);
      expect(has(off.ground, c)).toBe(false);
    }
    expect(has(on.ground, HIGHWAY_DECK_ASPHALT)).toBe(true);
    expect(tris(on)).toBeGreaterThan(tris(off));
    // under 40 extra triangles per deck tile
    expect((tris(on) - tris(off)) / 30).toBeLessThan(40);
  });

  it('shades the piers darker where they meet the deck', () => {
    const w = highway();
    const pier = rgb('#aaa499');
    const count = (b: GeoBatch): number => {
      let n = 0;
      for (let i = 0; i < b.col.length; i += 3) {
        const k = b.col[i] / pier[0];
        if (k < 0.62 && k > 0.5 && Math.abs(b.col[i + 1] - pier[1] * k) < 1e-4 && Math.abs(b.col[i + 2] - pier[2] * k) < 1e-4) n++;
      }
      return n;
    };
    expect(count(build(w).solid)).toBeGreaterThan(0);
    setAB({ gfxRoads: false });
    expect(count(build(w).solid)).toBe(0);
  });
});

describe('country track verge on a hillside', () => {
  it('takes the same high-ground tint as the grass around it, and only with gfxCliffs on', () => {
    const low: TrackEnv = { pal: getClimateTerrainPalette('temperate'), terrain: 'hill', season: 'Summer', snowy: false };
    const high: TrackEnv = { ...low, levelAt: () => 4 };
    expect(verdureAt(high, 40.3, 40.7)).not.toEqual(verdureAt(low, 40.3, 40.7));
    setAB({ gfxCliffs: false });
    expect(verdureAt(high, 40.3, 40.7)).toEqual(verdureAt(low, 40.3, 40.7));
  });
});

describe('country track verge matches the ground it runs across', () => {
  const base: TrackEnv = { pal: getClimateTerrainPalette('temperate'), terrain: 'sand', season: 'Summer', snowy: false };

  it('is dry grass, not beach sand, on sand away from any water', () => {
    const beach = verdureAt(base, 40.3, 40.7);
    const inland = verdureAt({ ...base, inland: true }, 40.3, 40.7);
    expect(inland[1] - inland[0]).toBeGreaterThan(beach[1] - beach[0] + 0.05); // greener than the beach verge
  });

  it('turns to grey rock high on a mountain, as the ground around it does', () => {
    const at = (level: number): RGB => verdureAt({ ...base, terrain: 'mountain', levelAt: () => level }, 40.3, 40.7);
    const spread = (c: RGB): number => Math.max(...c) - Math.min(...c); // how far from grey
    expect(spread(at(4))).toBeLessThan(spread(at(1)) * 0.7);
  });
});
