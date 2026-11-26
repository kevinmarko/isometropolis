/**
 * perf-internals round 2: surfaceViewTileCorners keeps natural tiles' corner heights in SurfaceCornerCache, because
 * the 2D overlay pass asks for every visible tile every frame. The cache must return exactly what a fresh derivation
 * returns, after any edit the sim or player can make, in every rotation; and a frame without edits must be all hits.
 */
import { describe, expect, it } from 'vitest';
import { SurfaceCornerCache, surfaceViewTileCorners } from '../render3d/renderer3d.ts';
import { TerrainMeshCache } from '../render/terrainMesh.ts';
import { CameraRotation, MAP_SIZE, Tile } from '../types.ts';

type Win = { x0: number; x1: number; y0: number; y1: number };
const ROTS: CameraRotation[] = [0, 1, 2, 3];

/** Hilly grid with a lake and a sand shore, so terracing, shore field and beach caps are all exercised. */
function world(): Tile[][] {
  const rows: Tile[][] = [];
  for (let y = 0; y < MAP_SIZE; y++) {
    const row: Tile[] = [];
    for (let x = 0; x < MAP_SIZE; x++) {
      const lake = Math.hypot(x - 60, y - 60) < 9;
      const e = lake ? 0 : Math.max(0, Math.round(2 + 2 * Math.sin(x * 0.2) * Math.cos(y * 0.15)));
      const near = !lake && Math.hypot(x - 60, y - 60) < 12;
      row.push({
        x,
        y,
        elevation: near ? Math.min(1, e) : e,
        terrain: lake ? 'water' : near ? 'sand' : 'grass',
        structure: 'none',
        zone: 'none',
        level: 0,
        hp: 0,
        maxHp: 0,
      } as unknown as Tile);
    }
    rows.push(row);
  }
  return rows;
}

function rng(seed: number): () => number {
  let s = seed >>> 0;
  return () => (s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296;
}

/** One random edit of a kind the sim / player makes: building pad, road, zone, elevation, water, sand, lava. */
function randomEdit(tiles: Tile[][], r: () => number, win: Win): void {
  const x = win.x0 + Math.floor(r() * (win.x1 - win.x0 + 1));
  const y = win.y0 + Math.floor(r() * (win.y1 - win.y0 + 1));
  const t = tiles[y][x];
  switch (Math.floor(r() * 8)) {
    case 0: t.structure = t.structure === 'none' ? 'house' : 'none'; break;
    case 1: t.structure = t.structure === 'none' ? 'road' : 'none'; break;
    case 2: t.zone = t.zone === 'none' ? 'commercial' : 'none'; break;
    case 3: t.elevation = Math.max(0, Math.min(6, t.elevation + (r() < 0.5 ? -1 : 1))) as Tile['elevation']; break;
    case 4: t.terrain = t.terrain === 'water' ? 'grass' : 'water'; break;
    case 5: t.terrain = t.terrain === 'sand' ? 'grass' : 'sand'; break;
    case 6: t.structure = t.structure === 'none' ? 'farm' : 'none'; break;
    default: t.terrain = t.terrain === 'lava' ? 'grass' : 'lava'; break;
  }
}

/** Every tile of `win` in every rotation: cached corners must equal a fresh derivation exactly. */
function expectMatches(mesh: TerrainMeshCache, tiles: Tile[][], cache: SurfaceCornerCache, win: Win, rots = ROTS): void {
  for (const rot of rots) {
    for (let y = win.y0; y <= win.y1; y++) {
      for (let x = win.x0; x <= win.x1; x++) {
        const got = surfaceViewTileCorners(mesh, tiles, x, y, rot, cache);
        const want = surfaceViewTileCorners(mesh, tiles, x, y, rot, null);
        if (JSON.stringify(got) !== JSON.stringify(want)) expect({ x, y, rot, got }).toEqual({ x, y, rot, got: want });
      }
    }
  }
}

const LAKE: Win = { x0: 44, x1: 76, y0: 44, y1: 76 };
/** Lake, sand ring and the hills right behind them: small enough to compare every tile after every edit. */
const SHORE: Win = { x0: 48, x1: 72, y0: 48, y1: 72 };
const HILLS: Win = { x0: 150, x1: 175, y0: 150, y1: 175 };

describe('surfaceViewTileCorners corner cache (perf-internals round 2)', () => {
  it('returns exactly the uncached corners for lake shore and hills, in every rotation', () => {
    const tiles = world();
    const mesh = new TerrainMeshCache();
    mesh.rebuildIfNeeded(tiles, 1);
    const cache = new SurfaceCornerCache();
    expectMatches(mesh, tiles, cache, LAKE);
    expectMatches(mesh, tiles, cache, HILLS);
    expect(cache.misses).toBeGreaterThan(0);
  });

  it('a frame with no edit is all hits (one array read per tile)', () => {
    const tiles = world();
    const mesh = new TerrainMeshCache();
    mesh.rebuildIfNeeded(tiles, 1);
    const cache = new SurfaceCornerCache();
    const pass = () => {
      for (let y = HILLS.y0; y <= HILLS.y1; y++) for (let x = HILLS.x0; x <= HILLS.x1; x++) surfaceViewTileCorners(mesh, tiles, x, y, 0, cache);
    };
    pass();
    const misses = cache.misses;
    const hits = cache.hits;
    pass();
    expect(cache.misses).toBe(misses);
    expect(cache.hits - hits).toBe((HILLS.x1 - HILLS.x0 + 1) * (HILLS.y1 - HILLS.y0 + 1));
  });

  it('never serves stale corners across 150 random edits (each followed by a mesh rebuild)', () => {
    const tiles = world();
    const mesh = new TerrainMeshCache();
    let ver = 1;
    mesh.rebuildIfNeeded(tiles, ver);
    const cache = new SurfaceCornerCache();
    expectMatches(mesh, tiles, cache, SHORE, [0]);
    const r = rng(7);
    for (let i = 0; i < 150; i++) {
      randomEdit(tiles, r, SHORE);
      mesh.rebuildIfNeeded(tiles, ++ver);
      // one rotation per round keeps the test fast; the rotation mapping itself is covered above
      expectMatches(mesh, tiles, cache, SHORE, [ROTS[i % 4]]);
    }
    expect(cache.hits).toBeGreaterThan(cache.misses); // the key + stamp check still reuses most entries
  });

  it('a sim tick that changes no terrain re-checks keys but recomputes nothing', () => {
    const tiles = world();
    const mesh = new TerrainMeshCache();
    mesh.rebuildIfNeeded(tiles, 1);
    const cache = new SurfaceCornerCache();
    expectMatches(mesh, tiles, cache, HILLS, [0]);
    const misses = cache.misses;
    tiles[HILLS.y0 + 3][HILLS.x0 + 3].landValue = 77; // bumps renderDirtyVersion, but no input of the surface
    mesh.rebuildIfNeeded(tiles, 2);
    expectMatches(mesh, tiles, cache, HILLS, [0]);
    // only the uncached half of expectMatches derives; the cache itself recomputed nothing
    expect(cache.misses).toBe(misses);
  });

  it('invalidate() + rebuild at the same builtVersion, and a world swap, recompute', () => {
    const tiles = world();
    const mesh = new TerrainMeshCache();
    mesh.rebuildIfNeeded(tiles, 5);
    const cache = new SurfaceCornerCache();
    expectMatches(mesh, tiles, cache, HILLS, [0]);
    // an edit that reaches the mesh only through invalidate(): builtVersion returns to 5, geoVersion moves on
    tiles[160][160].elevation = 6 as Tile['elevation'];
    mesh.invalidate();
    mesh.rebuildIfNeeded(tiles, 5);
    expectMatches(mesh, tiles, cache, HILLS, [0]);

    const other = world();
    other[162][162].elevation = 0 as Tile['elevation'];
    other[162][162].terrain = 'water';
    const mesh2 = new TerrainMeshCache();
    mesh2.rebuildIfNeeded(other, 5);
    expectMatches(mesh2, other, cache, HILLS, [0]);
  });
});
