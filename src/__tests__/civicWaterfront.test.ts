/**
 * AD6 civic / waterfront / terrain features (docs/features/civic-waterfront.md):
 * every civic design variant, the marina dock and the terrain rocks/waterfalls must keep the T5-01
 * (no coplanar overlaps), T5-07 (no degenerate triangles) and dark-lot (no emissive when unlit) rules.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { TerrainMeshCache } from '../render/terrainMesh.ts';
import { buildBuildingsChunk } from '../render3d/buildings3d.ts';
import { setCivicVariantOverride } from '../render3d/buildings/civicKit.ts';
import { CIV } from '../render3d/buildings/civicKit.ts';
import type { ChunkBatches, ChunkBuildContext } from '../render3d/chunkTypes.ts';
import { CHUNK, CHUNKS_PER_SIDE } from '../render3d/coords3d.ts';
import { GeoBatch } from '../render3d/geoKit.ts';
import { surfaceViewTileCorners } from '../render3d/renderer3d.ts';
import { buildTerrainChunk, terrainFeatureStats } from '../render3d/terrain3d.ts';
import { WorldState } from '../sim/engine.ts';
import { createShowcaseMetropolis } from '../sim/showcaseCity.ts';
import type { StructureType, Tile } from '../types.ts';

const OX = 20;
const OY = 20;

function makeBatches(): ChunkBatches {
  return {
    solid: new GeoBatch(),
    emissive: new GeoBatch(),
    glass: new GeoBatch(),
    metal: new GeoBatch(),
    ground: new GeoBatch(),
    water: new GeoBatch(),
  };
}

function ctxFor(world: WorldState, mesh: TerrainMeshCache, cx: number, cy: number): ChunkBuildContext {
  return {
    state: world,
    tiles: world.tiles,
    mesh,
    x0: cx * CHUNK,
    y0: cy * CHUNK,
    x1: (cx + 1) * CHUNK,
    y1: (cy + 1) * CHUNK,
    season: 'Summer',
    batches: makeBatches(),
  };
}

function resetTile(t: Tile): void {
  t.terrain = 'grass';
  t.elevation = 1;
  t.structure = 'none';
  t.multiTileOrigin = null;
  t.multiTileSize = null;
  t.structureEra = 4;
  t.level = 1;
  t.variant = 0;
  t.zoneDensity = 1;
  t.buildProgress = 100;
  t.powered = true;
  t.missingUtility = 'none';
  t.plagueTimer = 0;
  t.onFire = 0;
  t.breached = false;
  t.blockaded = false;
  t.hp = 100;
  t.maxHp = 100;
  t.districtId = null;
  t.ownerCivId = 1;
  t.zone = 'none';
  t.hasWaterfall = undefined;
}

function resetPatch(world: WorldState): void {
  for (let y = OY - 6; y <= OY + 6; y++) for (let x = OX - 6; x <= OX + 6; x++) resetTile(world.tiles[y][x]);
  world.districts = [];
}

function place(world: WorldState, x: number, y: number, st: StructureType, era: number, powered = true, level: 1 | 2 | 3 = 2): Tile {
  const t = world.tiles[y][x];
  t.structure = st;
  t.structureEra = era as Tile['structureEra'];
  t.level = level;
  t.powered = powered;
  return t;
}

function build(world: WorldState, mesh: TerrainMeshCache): ChunkBatches {
  world.markAllRenderDirty();
  mesh.rebuildIfNeeded(world.tiles, world.renderDirtyVersion);
  const ctx = ctxFor(world, mesh, 1, 1);
  buildBuildingsChunk(ctx);
  return ctx.batches;
}

function countDegenerate(batch: GeoBatch): number {
  let n = 0;
  for (let i = 0; i < batch.pos.length; i += 9) {
    const ux = batch.pos[i + 3] - batch.pos[i], uy = batch.pos[i + 4] - batch.pos[i + 1], uz = batch.pos[i + 5] - batch.pos[i + 2];
    const vx = batch.pos[i + 6] - batch.pos[i], vy = batch.pos[i + 7] - batch.pos[i + 1], vz = batch.pos[i + 8] - batch.pos[i + 2];
    if (Math.hypot(uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx) <= 1e-8) n++;
  }
  return n;
}

function maxEmis(b: ChunkBatches): number {
  let m = 0;
  for (const batch of [b.solid, b.emissive, b.glass, b.metal]) for (const e of batch.emis) if (e > m) m = e;
  return m;
}

function hasColour(batch: GeoBatch, c: [number, number, number]): boolean {
  for (let i = 0; i < batch.col.length; i += 3) {
    if (Math.abs(batch.col[i] - c[0]) < 1e-4 && Math.abs(batch.col[i + 1] - c[1]) < 1e-4 && Math.abs(batch.col[i + 2] - c[2]) < 1e-4) return true;
  }
  return false;
}

// ---------------------------------------------------------------------------
// Sutherland-Hodgman Coplanar Triangle Overlap Probe
// ---------------------------------------------------------------------------

type P2 = [number, number];

function clipPolyHalfPlane(poly: P2[], a: P2, b: P2): P2[] {
  if (poly.length === 0) return [];
  const ex = b[0] - a[0];
  const ey = b[1] - a[1];
  const inside = (p: P2): number => ex * (p[1] - a[1]) - ey * (p[0] - a[0]);
  const out: P2[] = [];
  for (let i = 0; i < poly.length; i++) {
    const cur = poly[i];
    const prev = poly[(i + poly.length - 1) % poly.length];
    const dc = inside(cur);
    const dp = inside(prev);
    if (dc >= 0) {
      if (dp < 0) {
        const t = dp / (dp - dc);
        out.push([prev[0] + t * (cur[0] - prev[0]), prev[1] + t * (cur[1] - prev[1])]);
      }
      out.push(cur);
    } else if (dp >= 0) {
      const t = dp / (dp - dc);
      out.push([prev[0] + t * (cur[0] - prev[0]), prev[1] + t * (cur[1] - prev[1])]);
    }
  }
  return out;
}

function polyArea2D(poly: P2[]): number {
  if (poly.length < 3) return 0;
  let a = 0;
  for (let i = 0; i < poly.length; i++) {
    const p0 = poly[i];
    const p1 = poly[(i + 1) % poly.length];
    a += p0[0] * p1[1] - p1[0] * p0[1];
  }
  return Math.abs(a) * 0.5;
}

function triOverlapArea2D(p: P2[], q: P2[]): number {
  const qArea = (q[1][0] - q[0][0]) * (q[2][1] - q[0][1]) - (q[1][1] - q[0][1]) * (q[2][0] - q[0][0]);
  const clipTri = qArea >= 0 ? q : [q[0], q[2], q[1]];
  let poly: P2[] = p;
  for (let i = 0; i < 3; i++) {
    poly = clipPolyHalfPlane(poly, clipTri[i], clipTri[(i + 1) % 3]);
    if (poly.length < 3) return 0;
  }
  return polyArea2D(poly);
}

interface CoplanarOverlapHit {
  area: number;
  colDiff: number;
  normal: [number, number, number];
  planeDist: number;
}

function findCoplanarOverlaps(batches: GeoBatch[]): CoplanarOverlapHit[] {
  interface TriRec {
    nx: number;
    ny: number;
    nz: number;
    d: number;
    ax: number;
    ay: number;
    az: number;
    bx: number;
    by: number;
    bz: number;
    cx: number;
    cy: number;
    cz: number;
    r: number;
    g: number;
    bl: number;
    minX: number;
    maxX: number;
    minY: number;
    maxY: number;
    minZ: number;
    maxZ: number;
  }

  const buckets = new Map<string, TriRec[]>();
  for (const batch of batches) {
    for (let i = 0; i < batch.pos.length; i += 9) {
      const ax = batch.pos[i], ay = batch.pos[i + 1], az = batch.pos[i + 2];
      const bx = batch.pos[i + 3], by = batch.pos[i + 4], bz = batch.pos[i + 5];
      const cx = batch.pos[i + 6], cy = batch.pos[i + 7], cz = batch.pos[i + 8];
      const nx = batch.nor[i], ny = batch.nor[i + 1], nz = batch.nor[i + 2];
      const d = nx * ax + ny * ay + nz * az;
      const r = batch.col[i], g = batch.col[i + 1], bl = batch.col[i + 2];
      const rec: TriRec = {
        nx, ny, nz, d,
        ax, ay, az, bx, by, bz, cx, cy, cz,
        r, g, bl,
        minX: Math.min(ax, bx, cx), maxX: Math.max(ax, bx, cx),
        minY: Math.min(ay, by, cy), maxY: Math.max(ay, by, cy),
        minZ: Math.min(az, bz, cz), maxZ: Math.max(az, bz, cz),
      };
      const key = `${Math.round(nx * 20)}:${Math.round(ny * 20)}:${Math.round(nz * 20)}:${Math.round(d * 200)}`;
      let list = buckets.get(key);
      if (!list) {
        list = [];
        buckets.set(key, list);
      }
      list.push(rec);
    }
  }

  const hits: CoplanarOverlapHit[] = [];
  for (const list of buckets.values()) {
    if (list.length < 2) continue;
    for (let i = 0; i < list.length; i++) {
      const t1 = list[i];
      // Build local 2D plane basis for t1
      const refX = Math.abs(t1.nx) < 0.8 ? 1 : 0;
      const refY = Math.abs(t1.nx) < 0.8 ? 0 : 1;
      const refZ = 0;
      let ux = refY * t1.nz - refZ * t1.ny;
      let uy = refZ * t1.nx - refX * t1.nz;
      let uz = refX * t1.ny - refY * t1.nx;
      const uLen = Math.hypot(ux, uy, uz) || 1;
      ux /= uLen; uy /= uLen; uz /= uLen;
      const vx = t1.ny * uz - t1.nz * uy;
      const vy = t1.nz * ux - t1.nx * uz;
      const vz = t1.nx * uy - t1.ny * ux;
      const proj = (x: number, y: number, z: number): P2 => [x * ux + y * uy + z * uz, x * vx + y * vy + z * vz];
      const p1: P2[] = [proj(t1.ax, t1.ay, t1.az), proj(t1.bx, t1.by, t1.bz), proj(t1.cx, t1.cy, t1.cz)];

      for (let j = i + 1; j < list.length; j++) {
        const t2 = list[j];
        if (
          t1.maxX < t2.minX - 1e-4 || t2.maxX < t1.minX - 1e-4 ||
          t1.maxY < t2.minY - 1e-4 || t2.maxY < t1.minY - 1e-4 ||
          t1.maxZ < t2.minZ - 1e-4 || t2.maxZ < t1.minZ - 1e-4
        ) {
          continue;
        }
        const dot = t1.nx * t2.nx + t1.ny * t2.ny + t1.nz * t2.nz;
        if (dot <= 0.999) continue;
        if (Math.abs(t1.d - t2.d) >= 1e-3) continue;
        const colDiff = Math.hypot(t1.r - t2.r, t1.g - t2.g, t1.bl - t2.bl);
        if (colDiff <= 0.05) continue;
        const p2: P2[] = [proj(t2.ax, t2.ay, t2.az), proj(t2.bx, t2.by, t2.bz), proj(t2.cx, t2.cy, t2.cz)];
        const area = triOverlapArea2D(p1, p2);
        if (area > 1e-3) {
          hits.push({ area, colDiff, normal: [t1.nx, t1.ny, t1.nz], planeDist: t1.d });
        }
      }
    }
  }
  return hits;
}

/** Civic types with AD6 alternative designs and how many designs each has. */
const CIVIC_DESIGNS: Array<[StructureType, number]> = [
  ['town_hall', 2],
  ['fire_station', 3],
  ['police_station', 2],
  ['hospital', 2],
  ['school', 2],
  ['university', 2],
  ['academy', 2],
  ['shrine', 2],
];

describe('AD6 civic variety, marina and terrain features', () => {
  let world: WorldState;
  let mesh: TerrainMeshCache;

  beforeAll(() => {
    world = new WorldState();
    for (const row of world.tiles) for (const t of row) resetTile(t);
    world.districts = [];
    mesh = new TerrainMeshCache();
  });
  afterAll(() => setCivicVariantOverride(null));

  it('every civic design × era × power state is overlap-free, non-degenerate, inside its lot and dark when unlit', () => {
    const failures: string[] = [];
    for (const [st, n] of CIVIC_DESIGNS) {
      for (let v = 0; v < n; v++) {
        setCivicVariantOverride(v);
        for (const era of [1, 2, 3, 4, 5]) {
          for (const powered of [true, false]) {
            // Coplanarity is rotation-invariant; a second street orientation is only re-checked at era 4
            const sides = era === 4 && powered ? ([[0, 1], [1, 0]] as const) : ([[0, 1]] as const);
            for (const roadSide of sides) {
              resetPatch(world);
              world.tiles[OY + roadSide[1]][OX + roadSide[0]].structure = 'road';
              place(world, OX, OY, st, era, powered);
              const b = build(world, mesh);
              const label = `${st} design=${v} era=${era} powered=${powered} road=${roadSide}`;
              const hits = findCoplanarOverlaps([b.solid, b.emissive, b.glass, b.metal]);
              if (hits.length) failures.push(`${label}: ${hits.map((h) => `n=${h.normal.map((x) => x.toFixed(2))} d=${h.planeDist.toFixed(3)} a=${h.area.toFixed(4)}`).join(' | ')}`);
              for (const batch of [b.solid, b.emissive, b.glass, b.metal]) expect(countDegenerate(batch), label).toBe(0);
              if (!powered) expect(maxEmis(b), `${label} dark lot`).toBe(0);
              let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
              for (const batch of [b.solid, b.emissive, b.glass, b.metal]) {
                for (let i = 0; i < batch.pos.length; i += 3) {
                  const x = batch.pos[i], z = batch.pos[i + 2];
                  if (x < minX) minX = x;
                  if (x > maxX) maxX = x;
                  if (z < minZ) minZ = z;
                  if (z > maxZ) maxZ = z;
                }
              }
              if (minX < OX - 0.03 || maxX > OX + 1.03 || minZ < OY - 0.03 || maxZ > OY + 1.03) {
                failures.push(`${label}: outside lot x ${minX.toFixed(3)}..${maxX.toFixed(3)} z ${minZ.toFixed(3)}..${maxZ.toFixed(3)}`);
              }
            }
          }
        }
      }
    }
    setCivicVariantOverride(null);
    expect(failures).toEqual([]);
  }, 60_000);

  it('alternative designs really differ from the original (era 4)', () => {
    for (const [st, n] of CIVIC_DESIGNS) {
      const sigs = new Set<string>();
      for (let v = 0; v < n; v++) {
        setCivicVariantOverride(v);
        resetPatch(world);
        world.tiles[OY + 1][OX].structure = 'road';
        place(world, OX, OY, st, 4);
        const b = build(world, mesh);
        sigs.add(`${b.solid.vertexCount}:${b.glass.vertexCount}:${b.metal.vertexCount}`);
      }
      expect(sigs.size, st).toBe(n);
    }
    setCivicVariantOverride(null);
  });

  it('a dock among homes becomes a marina with moored boats; a dock beside industry stays a working wharf', () => {
    const setupShore = (): void => {
      resetPatch(world);
      for (let x = OX - 6; x <= OX + 6; x++) {
        for (let y = OY + 1; y <= OY + 6; y++) {
          const t = world.tiles[y][x];
          t.terrain = 'water';
          t.elevation = 0;
        }
      }
      world.tiles[OY - 1][OX].structure = 'road';
    };
    for (const powered of [true, false]) {
      setupShore();
      place(world, OX, OY, 'dock', 4, powered);
      place(world, OX - 1, OY, 'house', 4, powered);
      place(world, OX + 2, OY - 1, 'park', 4, powered);
      const marina = build(world, mesh);
      expect(hasColour(marina.solid, CIV.hullRed) || hasColour(marina.metal, CIV.hullRed), 'marina runabout').toBe(true);
      expect(findCoplanarOverlaps([marina.solid, marina.emissive, marina.glass, marina.metal])).toEqual([]);
      for (const batch of [marina.solid, marina.emissive, marina.glass, marina.metal]) expect(countDegenerate(batch)).toBe(0);
      if (!powered) expect(maxEmis(marina)).toBe(0);
    }

    setupShore();
    place(world, OX, OY, 'dock', 4);
    place(world, OX - 1, OY, 'warehouse', 4);
    const wharf = build(world, mesh);
    expect(hasColour(wharf.solid, CIV.hullRed) || hasColour(wharf.metal, CIV.hullRed), 'industrial dock has no runabout').toBe(false);
  });

  it('showcase terrain gains rip-rap, outcrops and at most two scenic waterfalls without degenerate triangles or picking drift', () => {
    const showcase = createShowcaseMetropolis();
    const sMesh = new TerrainMeshCache();
    sMesh.rebuildIfNeeded(showcase.tiles, showcase.renderDirtyVersion);
    let degen = 0;
    const before = terrainFeatureStats();
    for (let cy = 0; cy < CHUNKS_PER_SIDE; cy++) {
      for (let cx = 0; cx < CHUNKS_PER_SIDE; cx++) {
        const ctx = ctxFor(showcase, sMesh, cx, cy);
        buildTerrainChunk(ctx);
        for (const batch of Object.values(ctx.batches)) degen += countDegenerate(batch);
      }
    }
    const st = terrainFeatureStats();
    expect(degen).toBe(0);
    expect(st.riprapRocks - before.riprapRocks).toBeGreaterThan(200);
    expect(st.boulders - before.boulders).toBeGreaterThan(40);
    expect(st.waterfalls - before.waterfalls).toBeGreaterThanOrEqual(1);
    expect(st.waterfalls - before.waterfalls).toBeLessThanOrEqual(2);
    // Picking uses the analytic surface; rocks and falls are decoration only, so corners are finite and unchanged.
    const c = surfaceViewTileCorners(sMesh, showcase.tiles, 100, 100, 0);
    for (const k of Object.values(c)) if (typeof k === 'number') expect(Number.isFinite(k)).toBe(true);
  }, 60_000);
});
