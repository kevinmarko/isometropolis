import { beforeAll, describe, expect, it } from 'vitest';
import { TerrainMeshCache } from '../render/terrainMesh.ts';
import { CHUNK } from '../render3d/coords3d.ts';
import type { GeoBatch } from '../render3d/geoKit.ts';
import { buildRoadsChunk } from '../render3d/roads3d.ts';
import { BRIDGE_KIND_DEFS } from '../sim/constants.ts';
import { WorldState } from '../sim/engine.ts';
import type { BridgeKind } from '../types.ts';
import { COPLANAR_LOOSE, coplanarHits } from './helpers/coplanarProbe.ts';
import { ctxFor, resetTile } from './helpers/render3dProbe.ts';

/**
 * z-fight sweep for the cable-stayed and tied-arch bridges across span lengths, orientations (east-west, north-south,
 * both diagonals), road / rail and one / two lanes.
 */

type Orient = 'EW' | 'NS' | 'NW_SE' | 'NE_SW';

const X0 = 70;
const Y0 = 70;
const REACH = 52;

let world: WorldState;
let mesh: TerrainMeshCache;

beforeAll(() => {
  world = new WorldState('living_pantheon', 2026);
});

/** A straight bridge of `len` tiles with two land tiles at each end, on a square of open water. */
function paintSpan(kind: BridgeKind, len: number, orient: Orient, rail: boolean, lanes: number): void {
  const tiles = world.tiles;
  for (let y = Y0 - 8; y <= Y0 + REACH; y++) {
    for (let x = X0 - REACH; x <= X0 + REACH; x++) {
      const t = tiles[y][x];
      resetTile(t);
      t.elevation = 0;
      t.terrain = 'water';
      t.bridgeKind = undefined;
      t.bridgeGroupId = undefined;
      t.curveGeom = undefined;
      t.roadStyle = undefined;
    }
  }
  const step: Record<Orient, [number, number]> = { EW: [1, 0], NS: [0, 1], NW_SE: [1, 1], NE_SW: [-1, 1] };
  const [dx, dy] = step[orient];
  for (let lane = 0; lane < lanes; lane++) {
    const lx = orient === 'NS' ? lane : 0;
    const ly = orient === 'EW' ? lane : 0;
    for (let i = -2; i < len + 2; i++) {
      const t = tiles[Y0 + dy * i + ly][X0 + dx * i + lx];
      const shore = i < 0 || i >= len;
      t.roadDir = orient === 'EW' ? 2 : 0;
      t.powered = true;
      if (shore) {
        t.elevation = 1;
        t.terrain = 'grass';
        t.structure = rail ? 'rail_track' : 'road';
      } else {
        t.structure = rail ? 'rail_bridge' : 'bridge';
        t.bridgeKind = kind;
        t.bridgeGroupId = 7;
      }
    }
  }
}

function buildSpan(): GeoBatch[] {
  world.markAllRenderDirty();
  mesh ??= new TerrainMeshCache();
  mesh.rebuildIfNeeded(world.tiles, world.renderDirtyVersion);
  const out: GeoBatch[] = [];
  for (let cy = Math.floor((Y0 - 8) / CHUNK); cy <= Math.floor((Y0 + REACH) / CHUNK); cy++) {
    for (let cx = Math.floor((X0 - REACH) / CHUNK); cx <= Math.floor((X0 + REACH) / CHUNK); cx++) {
      const ctx = ctxFor(world, mesh, cx, cy);
      buildRoadsChunk(ctx);
      out.push(...Object.values(ctx.batches).filter((b) => b.vertexCount > 0));
    }
  }
  return out;
}

/**
 * The same batch moved next to the origin. The probe compares plane offsets `n . p`, so for two faces whose normals
 * differ by a hair (a ramp, a tilted strut) the offset depends on how far from the origin they are: 70 tiles out,
 * 0.001 rad moves it by 0.07, more than the real gap, and two faces 5 mm apart can read as one plane. Faces that really
 * share a plane (the same exact normal, as on every axis-aligned face) are flagged wherever the origin is.
 */
function nearOrigin(b: GeoBatch): GeoBatch {
  const pos = Float64Array.from(b.pos);
  for (let i = 0; i < pos.length; i += 3) {
    pos[i] -= X0;
    pos[i + 2] -= Y0;
  }
  return { pos, nor: b.nor, col: b.col, emis: b.emis, vertexCount: b.vertexCount } as unknown as GeoBatch;
}

const CASES: Array<{ orient: Orient; rail: boolean; lanes: number }> = [
  { orient: 'EW', rail: false, lanes: 1 },
  { orient: 'EW', rail: true, lanes: 1 },
  { orient: 'NS', rail: false, lanes: 1 },
  { orient: 'NS', rail: true, lanes: 1 },
  { orient: 'EW', rail: false, lanes: 2 },
  { orient: 'NW_SE', rail: false, lanes: 1 },
  { orient: 'NE_SW', rail: false, lanes: 1 },
];

const LENGTHS: Partial<Record<BridgeKind, number[]>> = {
  // 12 and 13: the pylon stands exactly 0.12 of a tile from a seam (0.24 * L), which once put a leg face on the seam
  cable_stayed: [3, 5, 9, 10, 12, 13, 16, 27, 44],
  tied_arch: [2, 3, 5, 7, 10, 11, 12, 15, 20],
};

describe.each<BridgeKind>(['cable_stayed', 'tied_arch'])('%s z-fight sweep', (kind) => {
  it.each(CASES)('$orient rail=$rail lanes=$lanes has no coplanar faces at any span length', ({ orient, rail, lanes }) => {
    const hits: string[] = [];
    for (const len of LENGTHS[kind]!) {
      expect(len).toBeLessThanOrEqual(BRIDGE_KIND_DEFS[kind].maxSpan);
      paintSpan(kind, len, orient, rail, lanes);
      const bats = buildSpan();
      expect(bats.length).toBeGreaterThan(0);
      // A real z-fight shows at map position and near the origin; a plane-offset coincidence only at one of them.
      const n = Math.min(coplanarHits(bats, COPLANAR_LOOSE), coplanarHits(bats.map(nearOrigin), COPLANAR_LOOSE));
      if (n > 0) hits.push(`L=${len}: ${n}`);
    }
    expect(hits).toEqual([]);
  }, 45000);
});
