import { describe, expect, it } from 'vitest';
import { TerrainMeshCache } from '../render/terrainMesh.ts';
import { buildBuildingsChunk } from '../render3d/buildings3d.ts';
import type { ChunkBatches, ChunkBuildContext } from '../render3d/chunkTypes.ts';
import { CHUNK, ELEV_UNIT } from '../render3d/coords3d.ts';
import { GeoBatch } from '../render3d/geoKit.ts';
import {
  CRUISE_TERMINAL_LAYOUT,
  INTL_AIRPORT_LAYOUT,
  REGIONAL_AIRPORT_LAYOUT,
} from '../render3d/buildings/tourismLayout.ts';
import { stratifiedIndex } from '../render3d/buildings/spatialVariety.ts';
import { getFixedMultiTileDims } from '../sim/constants.ts';
import { WorldState } from '../sim/engine.ts';
import type { EraId, StructureType } from '../types.ts';
import { countDegenerate, findCoplanarOverlaps, maxEmis, resetTile } from './helpers/render3dProbe.ts';

const TOURISM_STRUCTURES: readonly StructureType[] = [
  'regional_airport',
  'international_airport',
  'cruise_terminal',
  'tour_bus_depot',
  'grand_hotel',
];

type P2 = [number, number];

function clipHalfPlane(poly: P2[], a: P2, b: P2): P2[] {
  if (poly.length === 0) return [];
  const ex = b[0] - a[0], ey = b[1] - a[1];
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

function triOverlapArea2D(p: P2[], q: P2[]): number {
  const qArea = (q[1][0] - q[0][0]) * (q[2][1] - q[0][1]) - (q[1][1] - q[0][1]) * (q[2][0] - q[0][0]);
  const clipTri = qArea >= 0 ? q : [q[0], q[2], q[1]];
  let poly: P2[] = p;
  for (let i = 0; i < 3; i++) {
    poly = clipHalfPlane(poly, clipTri[i], clipTri[(i + 1) % 3]);
    if (poly.length < 3) return 0;
  }
  let a = 0;
  for (let i = 0; i < poly.length; i++) {
    const p0 = poly[i], p1 = poly[(i + 1) % poly.length];
    a += p0[0] * p1[1] - p1[0] * p0[1];
  }
  return Math.abs(a) * 0.5;
}

/** T5-25 strict coplanar z-fight detector (`COPLANAR_STRICT = 2e-5`). */
function findStrictCoplanarOverlaps(batches: GeoBatch[], areaEps = 2e-5): Array<{ area: number; colDiff: number; d: number; normal: [number, number, number] }> {
  interface Tri { nx: number; ny: number; nz: number; d: number; v: number[]; r: number; g: number; bl: number; bb: number[] }
  const buckets = new Map<string, Tri[]>();
  for (const bat of batches) {
    for (let i = 0; i < bat.pos.length; i += 9) {
      const v = Array.from(bat.pos.subarray(i, i + 9));
      const nx = bat.nor[i], ny = bat.nor[i + 1], nz = bat.nor[i + 2];
      const d = nx * v[0] + ny * v[1] + nz * v[2];
      const key = `${Math.round(nx * 20)}:${Math.round(ny * 20)}:${Math.round(nz * 20)}:${Math.round(d * 200)}`;
      let list = buckets.get(key);
      if (!list) {
        list = [];
        buckets.set(key, list);
      }
      list.push({
        nx, ny, nz, d, v, r: bat.col[i], g: bat.col[i + 1], bl: bat.col[i + 2],
        bb: [
          Math.min(v[0], v[3], v[6]), Math.max(v[0], v[3], v[6]),
          Math.min(v[1], v[4], v[7]), Math.max(v[1], v[4], v[7]),
          Math.min(v[2], v[5], v[8]), Math.max(v[2], v[5], v[8]),
        ],
      });
    }
  }
  const hits: Array<{ area: number; colDiff: number; d: number; normal: [number, number, number] }> = [];
  for (const list of buckets.values()) {
    for (let i = 0; i < list.length; i++) {
      const a = list[i];
      const refX = Math.abs(a.nx) < 0.8 ? 1 : 0, refY = Math.abs(a.nx) < 0.8 ? 0 : 1;
      let ux = refY * a.nz, uy = -refX * a.nz, uz = refX * a.ny - refY * a.nx;
      const ul = Math.hypot(ux, uy, uz) || 1;
      ux /= ul; uy /= ul; uz /= ul;
      const vx = a.ny * uz - a.nz * uy, vy = a.nz * ux - a.nx * uz, vz = a.nx * uy - a.ny * ux;
      const pr = (v: number[], k: number): P2 => [v[k] * ux + v[k + 1] * uy + v[k + 2] * uz, v[k] * vx + v[k + 1] * vy + v[k + 2] * vz];
      const pa = [pr(a.v, 0), pr(a.v, 3), pr(a.v, 6)];
      for (let j = i + 1; j < list.length; j++) {
        const q = list[j];
        if (
          a.bb[1] < q.bb[0] - 1e-4 || q.bb[1] < a.bb[0] - 1e-4 ||
          a.bb[3] < q.bb[2] - 1e-4 || q.bb[3] < a.bb[2] - 1e-4 ||
          a.bb[5] < q.bb[4] - 1e-4 || q.bb[5] < a.bb[4] - 1e-4
        ) continue;
        if (a.nx * q.nx + a.ny * q.ny + a.nz * q.nz <= 0.999 || Math.abs(a.d - q.d) >= 1e-3) continue;
        const colDiff = Math.hypot(a.r - q.r, a.g - q.g, a.bl - q.bl);
        if (colDiff <= 0.05) continue;
        const area = triOverlapArea2D(pa, [pr(q.v, 0), pr(q.v, 3), pr(q.v, 6)]);
        if (area > areaEps) hits.push({ area, colDiff, d: a.d, normal: [a.nx, a.ny, a.nz] });
      }
    }
  }
  return hits;
}

function makeBatches(lod = false): ChunkBatches {
  const nb = (): GeoBatch => (lod ? new GeoBatch().enableLod() : new GeoBatch());
  return {
    solid: nb(),
    emissive: nb(),
    glass: nb(),
    metal: nb(),
    ground: new GeoBatch(),
    water: new GeoBatch(),
  };
}

function clearChunkPatch(world: WorldState): void {
  for (let y = 16; y < 32; y++) {
    for (let x = 16; x < 32; x++) {
      resetTile(world.tiles[y][x]);
      world.tiles[y][x].buildingRot = undefined;
      world.tiles[y][x].vacantSince = undefined;
    }
  }
  world.districts = [];
}

function placeTourism(
  world: WorldState,
  ox: number,
  oy: number,
  st: StructureType,
  opts: {
    rot?: 0 | 1 | 2 | 3;
    era?: EraId;
    powered?: boolean;
    abandoned?: boolean;
    damaged?: boolean;
    coastal?: boolean;
  } = {}
): { w: number; h: number } {
  const rot = opts.rot;
  const dims = getFixedMultiTileDims(st, rot ?? 0)!;
  for (let dy = 0; dy < dims.h; dy++) {
    for (let dx = 0; dx < dims.w; dx++) {
      const t = world.tiles[oy + dy][ox + dx];
      t.structure = st;
      t.structureEra = opts.era ?? 3;
      t.level = 2;
      t.buildProgress = 100;
      t.powered = opts.powered ?? true;
      t.missingUtility = opts.powered === false ? 'power' : 'none';
      t.hp = opts.damaged ? 20 : 100;
      t.maxHp = 100;
      t.vacantSince = opts.abandoned ? 1 : undefined;
      t.buildingRot = rot;
      t.multiTileOrigin = { x: ox, y: oy };
      t.multiTileSize = { w: dims.w, h: dims.h };
    }
  }
  if (opts.coastal) {
    const r = rot ?? 0;
    if (r === 0) {
      for (let dx = -1; dx <= dims.w; dx++) {
        for (let wy = oy + dims.h; wy <= oy + dims.h + 2; wy++) {
          world.tiles[wy][ox + dx].terrain = 'water';
          world.tiles[wy][ox + dx].elevation = 0;
        }
      }
    } else if (r === 1) {
      for (let dy = -1; dy <= dims.h; dy++) {
        for (let wx = ox + dims.w; wx <= ox + dims.w + 2; wx++) {
          world.tiles[oy + dy][wx].terrain = 'water';
          world.tiles[oy + dy][wx].elevation = 0;
        }
      }
    } else if (r === 2) {
      for (let dx = -1; dx <= dims.w; dx++) {
        for (let wy = oy - 3; wy <= oy - 1; wy++) {
          world.tiles[wy][ox + dx].terrain = 'water';
          world.tiles[wy][ox + dx].elevation = 0;
        }
      }
    } else {
      for (let dy = -1; dy <= dims.h; dy++) {
        for (let wx = ox - 3; wx <= ox - 1; wx++) {
          world.tiles[oy + dy][wx].terrain = 'water';
          world.tiles[oy + dy][wx].elevation = 0;
        }
      }
    }
  }
  return dims;
}

function buildChunk(world: WorldState, mesh: TerrainMeshCache, lod = false): ChunkBatches {
  world.markAllRenderDirty();
  mesh.rebuildIfNeeded(world.tiles, world.renderDirtyVersion);
  const batches = makeBatches(lod);
  const ctx: ChunkBuildContext = {
    state: world,
    tiles: world.tiles,
    mesh,
    x0: CHUNK,
    y0: CHUNK,
    x1: CHUNK * 2,
    y1: CHUNK * 2,
    season: 'Summer',
    batches,
  };
  buildBuildingsChunk(ctx);
  return batches;
}

function measureBatches(batchList: GeoBatch[]): {
  tris: number;
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  minZ: number;
  maxZ: number;
  nonFinite: number;
  deadZoneEmis: number;
  maxGlassEmis: number;
  emisValues: number[];
} {
  let tris = 0;
  let minX = Infinity, maxX = -Infinity;
  let minY = Infinity, maxY = -Infinity;
  let minZ = Infinity, maxZ = -Infinity;
  let nonFinite = 0;
  let deadZoneEmis = 0;
  let maxGlassEmis = 0;
  const emisValues: number[] = [];

  for (const bat of batchList) {
    tris += bat.pos.length / 9;
    for (let i = 0; i < bat.pos.length; i += 3) {
      const x = bat.pos[i], y = bat.pos[i + 1], z = bat.pos[i + 2];
      if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) nonFinite++;
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
      if (z < minZ) minZ = z;
      if (z > maxZ) maxZ = z;
    }
    for (let i = 0; i < bat.nor.length; i++) {
      if (!Number.isFinite(bat.nor[i]) || !Number.isFinite(bat.col[i])) nonFinite++;
    }
    for (let i = 0; i < bat.emis.length; i++) {
      const ev = bat.emis[i];
      if (!Number.isFinite(ev)) nonFinite++;
      if (ev > 2.005 && ev < 2.04) deadZoneEmis++;
      if (ev > 0) emisValues.push(ev);
    }
  }
  return { tris, minX, maxX, minY, maxY, minZ, maxZ, nonFinite, deadZoneEmis, maxGlassEmis, emisValues };
}

describe('3D Tourism Gateways & Hospitality Landmarks', () => {
  const world = new WorldState();
  const mesh = new TerrainMeshCache();
  const ox = 20;
  const oy = 20;
  const tileY0 = ELEV_UNIT;

  it('all 5 builders produce finite, in-bounds, zero-z-fight, budget-compliant geometry across eras & all 4 rotations', () => {
    const eras: EraId[] = [1, 2, 3];
    for (const st of TOURISM_STRUCTURES) {
      for (const era of eras) {
        for (const rot of [0, 1, 2, 3] as const) {
          clearChunkPatch(world);
          const dims = placeTourism(world, ox, oy, st, { rot, era, powered: true });
          const plain = buildChunk(world, mesh, false);
          const plainBats = [plain.solid, plain.emissive, plain.glass, plain.metal];
          const m = measureBatches(plainBats);

          expect(m.nonFinite, `${st} era=${era} rot=${rot} nonFinite`).toBe(0);
          expect(m.deadZoneEmis, `${st} era=${era} rot=${rot} discard dead zone`).toBe(0);
          expect(m.tris, `${st} era=${era} rot=${rot} min tris`).toBeGreaterThan(80);
          expect(m.tris, `${st} era=${era} rot=${rot} max tris`).toBeLessThan(st === 'international_airport' ? 9000 : 12000);

          for (const b of plainBats) {
            expect(countDegenerate(b), `${st} era=${era} rot=${rot} degenerate tris`).toBe(0);
          }

          // Strict inland bounds across all 4 rotations
          expect(m.minY - tileY0, `${st} era=${era} rot=${rot} minY`).toBeGreaterThanOrEqual(-0.005);
          expect(m.minX, `${st} era=${era} rot=${rot} minX`).toBeGreaterThanOrEqual(ox - 0.02);
          expect(m.maxX, `${st} era=${era} rot=${rot} maxX`).toBeLessThanOrEqual(ox + dims.w + 0.02);
          expect(m.minZ, `${st} era=${era} rot=${rot} minZ`).toBeGreaterThanOrEqual(oy - 0.02);
          expect(m.maxZ, `${st} era=${era} rot=${rot} maxZ`).toBeLessThanOrEqual(oy + dims.h + 0.02);

          // Strict T5-01 & T5-25 coplanar z-fight check in plain, near LOD, and far LOD!
          expect(findCoplanarOverlaps(plainBats), `${st} era=${era} rot=${rot} coplanar`).toEqual([]);
          expect(findStrictCoplanarOverlaps(plainBats), `${st} era=${era} rot=${rot} strict coplanar`).toEqual([]);

          // Check LOD parity & far-LOD strict z-fighting on era 3
          if (era === 3) {
            const lod = buildChunk(world, mesh, true);
            const nearBats = [
              lod.solid, lod.emissive, lod.glass, lod.metal,
              lod.solid.lodNear!, lod.emissive.lodNear!, lod.glass.lodNear!, lod.metal.lodNear!,
            ];
            const farBats = [
              lod.solid, lod.emissive, lod.glass, lod.metal,
              lod.solid.lodFar!, lod.emissive.lodFar!, lod.glass.lodFar!, lod.metal.lodFar!,
            ];
            const nearTris = measureBatches(nearBats).tris;
            const farTris = measureBatches(farBats).tris;
            expect(nearTris, `${st} rot=${rot} exact near/non-LOD parity`).toBe(m.tris);
            expect(farTris, `${st} rot=${rot} far LOD reduces tris`).toBeLessThan(nearTris);
            expect(findStrictCoplanarOverlaps(nearBats), `${st} rot=${rot} near LOD z-fight`).toEqual([]);
            expect(findStrictCoplanarOverlaps(farBats), `${st} rot=${rot} far LOD z-fight`).toEqual([]);
          }
        }
      }
    }
  });

  it('enforces dark-lot lit=0 zero-emissive invariant across all 5 buildings (unpowered & abandoned)', () => {
    for (const st of TOURISM_STRUCTURES) {
      for (const mode of ['unpowered', 'abandoned'] as const) {
        clearChunkPatch(world);
        placeTourism(world, ox, oy, st, {
          rot: 0,
          era: 3,
          powered: mode !== 'unpowered',
          abandoned: mode === 'abandoned',
          coastal: st === 'cruise_terminal',
        });
        const b = buildChunk(world, mesh, false);
        expect(maxEmis(b), `${st} ${mode} maxEmis`).toBe(0);
        expect(b.emissive.useEmis, `${st} ${mode} emissive.useEmis`).toBe(false);
        expect(b.glass.useEmis, `${st} ${mode} glass.useEmis`).toBe(false);
      }
    }
  });

  it('enforces exact materials3d.ts emissive bands for concourses, aviation optics, neon marquee, and hotel glass', () => {
    // 1. Airports & Cruise Terminal concourse glass stays <= 0.228
    for (const st of ['regional_airport', 'international_airport', 'cruise_terminal'] as const) {
      clearChunkPatch(world);
      placeTourism(world, ox, oy, st, { rot: 0, era: 3, powered: true, coastal: st === 'cruise_terminal' });
      const b = buildChunk(world, mesh, false);
      const glassEmis = Array.from(b.glass.emis).filter((v) => v > 0);
      expect(glassEmis.length, `${st} lit concourse glass`).toBeGreaterThan(0);
      for (const ev of glassEmis) {
        const inConcourseBand = ev >= 0.155 && ev <= 0.228;
        const inSteadyGangwayBand = st === 'cruise_terminal' && Math.abs(ev - 2.38) < 0.02;
        expect(inConcourseBand || inSteadyGangwayBand, `${st} glass band valid (got ${ev})`).toBe(true);
      }
      if (st === 'cruise_terminal') {
        expect(glassEmis.some((v) => Math.abs(v - 2.38) < 0.02), 'cruise_terminal warm backlit gangway glazing 2.38').toBe(true);
        const emVals = Array.from(b.emissive.emis).filter((v) => v > 0);
        expect(emVals.some((v) => Math.abs(v - 2.72) < 0.02), 'cruise_terminal 6 warm harbor pier lanterns 2.72').toBe(true);
      } else {
        const emVals = Array.from(b.emissive.emis).filter((v) => v > 0);
        expect(emVals.some((v) => Math.abs(v - 3.28) < 0.02), `${st} has cyan ATC / green threshold 3.28`).toBe(true);
        expect(emVals.some((v) => Math.abs(v - 3.85) < 0.02), `${st} has ruby beacon 3.85`).toBe(true);
      }
    }

    // 2. Tour Bus Depot emits neon marquee in 0.95..1.20
    clearChunkPatch(world);
    placeTourism(world, ox, oy, 'tour_bus_depot', { rot: 0, era: 3, powered: true });
    const depotB = buildChunk(world, mesh, false);
    const depotEmis = Array.from(depotB.emissive.emis).filter((v) => v > 0);
    expect(depotEmis.some((v) => v >= 0.95 && v <= 1.20), 'tour_bus_depot neon marquee in 0.95..1.20').toBe(true);

    // 3. Grand Hotel all 3 variants: residential glass <= 0.88 (never >= 0.90), distinct tri counts, height 1.15..1.55
    const variantCoords: Array<[number, number, number]> = [];
    for (let v = 0; v < 3; v++) {
      let found = false;
      for (let ty = 18; ty <= 26 && !found; ty++) {
        for (let tx = 18; tx <= 26 && !found; tx++) {
          if (stratifiedIndex(Math.floor(tx / 2), Math.floor(ty / 2), 3, 731) === v) {
            variantCoords.push([tx, ty, v]);
            found = true;
          }
        }
      }
    }
    expect(variantCoords).toHaveLength(3);

    const triCounts: number[] = [];
    for (const [tx, ty, v] of variantCoords) {
      clearChunkPatch(world);
      placeTourism(world, tx, ty, 'grand_hotel', { rot: 0, era: 3, powered: true });
      const b = buildChunk(world, mesh, false);
      const bats = [b.solid, b.emissive, b.glass, b.metal];
      const stats = measureBatches(bats);
      triCounts.push(stats.tris);

      const height = stats.maxY - tileY0;
      expect(height, `grand_hotel v${v} height >= 1.15`).toBeGreaterThanOrEqual(1.15);
      expect(height, `grand_hotel v${v} height <= 1.56`).toBeLessThanOrEqual(1.56);

      const glassEmis = Array.from(b.glass.emis).filter((e) => e > 0);
      expect(glassEmis.length, `grand_hotel v${v} lit glass`).toBeGreaterThan(0);
      for (const ev of glassEmis) {
        expect(ev, `grand_hotel v${v} residential band <= 0.88`).toBeLessThanOrEqual(0.88);
        expect(ev, `grand_hotel v${v} residential band >= 0.42`).toBeGreaterThanOrEqual(0.42);
      }

      const emVals = Array.from(b.emissive.emis).filter((e) => e > 0);
      if (v === 0) {
        expect(emVals.some((e) => Math.abs(e - 2.42) < 0.02), 'Belle Epoque fountain uplights 2.42').toBe(true);
      } else if (v === 1) {
        expect(emVals.some((e) => Math.abs(e - 2.68) < 0.02), 'Art Deco lantern crown 2.68').toBe(true);
        expect(emVals.some((e) => Math.abs(e - 3.85) < 0.02), 'Art Deco ruby beacon 3.85').toBe(true);
      } else {
        expect(emVals.some((e) => Math.abs(e - 3.14) < 0.02), 'Resort turquoise infinity pool 3.14').toBe(true);
      }
      expect(findStrictCoplanarOverlaps(bats), `grand_hotel v${v} strict coplanar`).toEqual([]);
    }
    expect(new Set(triCounts).size, `grand_hotel 3 variants must have distinct tri counts: ${triCounts.join(',')}`).toBe(3);
  });

  it('cruise_terminal projects waterward berth pier & pilings ONLY when facing water and matches CRUISE_TERMINAL_LAYOUT', () => {
    for (const rot of [0, 1, 2, 3] as const) {
      clearChunkPatch(world);
      const dims = placeTourism(world, ox, oy, 'cruise_terminal', { rot, era: 3, powered: true, coastal: true });
      const b = buildChunk(world, mesh, false);
      const bats = [b.solid, b.emissive, b.glass, b.metal];
      const stats = measureBatches(bats);

      expect(stats.nonFinite, `coastal cruise rot=${rot} nonFinite`).toBe(0);
      expect(stats.minY - tileY0, `coastal cruise rot=${rot} seabed pilings`).toBeLessThan(-ELEV_UNIT);
      expect(findStrictCoplanarOverlaps(bats), `coastal cruise rot=${rot} strict coplanar`).toEqual([]);

      const cx = ox + dims.w / 2;
      const cz = oy + dims.h / 2;
      if (rot === 0) {
        expect(stats.maxZ - cz).toBeGreaterThan(1.75);
        expect(stats.maxZ - cz).toBeLessThanOrEqual(CRUISE_TERMINAL_LAYOUT.pierOuterV + 0.01);
      } else if (rot === 1) {
        expect(stats.maxX - cx).toBeGreaterThan(1.75);
        expect(stats.maxX - cx).toBeLessThanOrEqual(CRUISE_TERMINAL_LAYOUT.pierOuterV + 0.01);
      } else if (rot === 2) {
        expect(cz - stats.minZ).toBeGreaterThan(1.75);
        expect(cz - stats.minZ).toBeLessThanOrEqual(CRUISE_TERMINAL_LAYOUT.pierOuterV + 0.01);
      } else {
        expect(cx - stats.minX).toBeGreaterThan(1.75);
        expect(cx - stats.minX).toBeLessThanOrEqual(CRUISE_TERMINAL_LAYOUT.pierOuterV + 0.01);
      }
    }
  });

  it('airports align ATC radar pedestals and windsock masts to shared tourismLayout.ts coordinates', () => {
    for (const [st, layout] of [
      ['regional_airport', REGIONAL_AIRPORT_LAYOUT],
      ['international_airport', INTL_AIRPORT_LAYOUT],
    ] as const) {
      clearChunkPatch(world);
      const dims = placeTourism(world, ox, oy, st, { rot: 0, era: 3, powered: true });
      const b = buildChunk(world, mesh, false);
      const cx = ox + dims.w / 2;
      const cz = oy + dims.h / 2;

      // Verify metal pedestal reaches exact atcRadarY at (atcU, atcV)
      let maxPedY = -Infinity;
      let maxSockY = -Infinity;
      const pos = b.metal.pos;
      for (let i = 0; i < pos.length; i += 3) {
        const u = pos[i] - cx;
        const y = pos[i + 1] - tileY0;
        const v = pos[i + 2] - cz;
        if (Math.hypot(u - layout.atcU, v - layout.atcV) < 0.06) {
          if (y > maxPedY) maxPedY = y;
        }
        if (Math.hypot(u - layout.windsockU, v - layout.windsockV) < 0.025) {
          if (y > maxSockY) maxSockY = y;
        }
      }
      expect(maxPedY, `${st} ATC radar pedestal top matches atcRadarY`).toBeCloseTo(layout.atcRadarY, 2);
      expect(maxSockY, `${st} windsock mast top matches windsockY`).toBeCloseTo(layout.windsockY, 2);
    }
  });
});
