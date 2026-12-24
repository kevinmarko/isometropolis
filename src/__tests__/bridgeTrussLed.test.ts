import { beforeAll, describe, expect, it } from 'vitest';
import { TerrainMeshCache } from '../render/terrainMesh.ts';
import type { ChunkBatches } from '../render3d/chunkTypes.ts';
import { CHUNK } from '../render3d/coords3d.ts';
import type { GeoBatch } from '../render3d/geoKit.ts';
import { isLedEmis } from '../render3d/infraLights.ts';
import { buildRoadsChunk } from '../render3d/roads3d.ts';
import { WorldState } from '../sim/engine.ts';
import { COPLANAR_LOOSE, coplanarHits } from './helpers/coplanarProbe.ts';
import { ctxFor, resetTile } from './helpers/render3dProbe.ts';

/**
 * The steel-truss arch bridge carries the same GPU LED lines as the other long bridges: a line along both deck edges and
 * a line along the top of each arch rib. They glow only while the tile is powered (an unpowered bridge emits nothing),
 * and they add no coplanar overlap to the bridge.
 */

const ROW = 100;
const X0 = 60;
let world: WorldState;

beforeAll(() => {
  world = new WorldState('living_pantheon', 2026);
});

function paintTruss(len: number, powered: boolean): void {
  const tiles = world.tiles;
  for (let y = ROW - 4; y <= ROW + 4; y++) {
    for (let x = X0 - 6; x <= X0 + 24; x++) {
      const t = tiles[y][x];
      resetTile(t);
      t.elevation = 0;
      t.terrain = 'water';
    }
  }
  for (const x of [X0 - 2, X0 - 1, X0 + len, X0 + len + 1]) {
    const t = tiles[ROW][x];
    t.elevation = 1;
    t.terrain = 'grass';
    t.structure = 'road';
    t.roadDir = 2;
    t.powered = powered;
  }
  for (let i = 0; i < len; i++) {
    const t = tiles[ROW][X0 + i];
    t.structure = 'bridge';
    t.bridgeKind = 'steel_truss';
    t.bridgeGroupId = 7;
    t.roadDir = 2;
    t.powered = powered;
  }
}

function build(): { all: GeoBatch[]; noLed: GeoBatch[] } {
  world.markAllRenderDirty();
  const mesh = new TerrainMeshCache();
  mesh.rebuildIfNeeded(world.tiles, world.renderDirtyVersion);
  const per: ChunkBatches[] = [];
  const cy = Math.floor(ROW / CHUNK);
  for (let cx = Math.floor((X0 - 6) / CHUNK); cx <= Math.floor((X0 + 26) / CHUNK); cx++) {
    const ctx = ctxFor(world, mesh, cx, cy);
    buildRoadsChunk(ctx);
    per.push(ctx.batches);
  }
  const all = per.flatMap((b) => [b.solid, b.emissive, b.glass, b.metal, b.ground]) as GeoBatch[];
  const emissive = new Set<GeoBatch>(per.map((b) => b.emissive));
  return { all, noLed: all.filter((b) => !emissive.has(b)) };
}

function ledVertices(bats: GeoBatch[]): number {
  let n = 0;
  for (const b of bats) for (let i = 0; i < b.emis.length; i++) if (isLedEmis(b.emis[i])) n++;
  return n;
}

describe('steel_truss LED lines', () => {
  it.each([3, 6, 8, 11])('span of %i: powered tiles emit LED vertices, finite', (len) => {
    paintTruss(len, true);
    const { all } = build();
    for (const b of all) for (let i = 0; i < b.pos.length; i++) expect(Number.isFinite(b.pos[i])).toBe(true);
    expect(ledVertices(all)).toBeGreaterThan(0);
  });

  it('an unpowered bridge emits no LED vertices at all', () => {
    paintTruss(8, false);
    expect(ledVertices(build().all)).toBe(0);
  });

  it('is deterministic', () => {
    paintTruss(8, true);
    const a = build().all;
    const b = build().all;
    for (let i = 0; i < a.length; i++) {
      expect(a[i].vertexCount).toBe(b[i].vertexCount);
      expect(Array.from(a[i].emis)).toEqual(Array.from(b[i].emis));
    }
  });

  it('the LED lines add no coplanar overlap to the bridge', () => {
    for (const len of [4, 6, 8, 10]) {
      paintTruss(len, true);
      const { all, noLed } = build();
      expect(coplanarHits(all, COPLANAR_LOOSE), `span ${len}`).toBeLessThanOrEqual(coplanarHits(noLed, COPLANAR_LOOSE));
    }
  });
});
