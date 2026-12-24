import { beforeAll, describe, expect, it } from 'vitest';
import { TerrainMeshCache } from '../render/terrainMesh.ts';
import { BUILDING_BUILDERS, STRUCTURE_COVERAGE, buildBuildingsChunk } from '../render3d/buildings3d.ts';
import { targetConstructionHeight } from '../render3d/buildings/constructionLayout.ts';
import { PHASE3_BUILDERS, WINDOW_WARM_E, type Phase3StructureType } from '../render3d/buildings/phase3Structures.ts';
import type { ChunkBatches, ChunkBuildContext } from '../render3d/chunkTypes.ts';
import { CHUNK, ELEV_UNIT } from '../render3d/coords3d.ts';
import { GeoBatch } from '../render3d/geoKit.ts';
import { isSmokeEmis } from '../render3d/smoke.ts';
import { classifyConstructionTier } from '../sim/construction.ts';
import {
  SPECIALTY_INDUSTRIAL_STRUCTURES,
  STRUCTURE_DEFS,
  TOOL_DEFS,
  getFixedMultiTileDims,
  getStructureServiceRadius,
  getStructureZoneCategory,
} from '../sim/constants.ts';
import { WorldState } from '../sim/engine.ts';
import {
  ALL_SMART_TOOLS,
  SMART_CATEGORIES,
  getSmartCategoryForTool,
  getToolMinEra,
  getToolStructureType,
  searchTools,
} from '../sim/smartTools.ts';
import { decodePackedTiles, encodePackedTiles, type PackedSnapshotPayload } from '../sim/world/packedTiles.ts';
import type { EraId, StructureType, Tile, ToolId } from '../types.ts';

const PHASE3_STRUCTURES: readonly Phase3StructureType[] = [
  'fishing_wharf',
  'cannery',
  'commemorative_plaza',
];

const PHASE3_TOOLS: readonly { tool: ToolId; st: Phase3StructureType; minEra: EraId; w: number; h: number }[] = [
  { tool: 'civ_fishing_wharf', st: 'fishing_wharf', minEra: 1, w: 1, h: 1 },
  { tool: 'civ_cannery', st: 'cannery', minEra: 2, w: 2, h: 2 },
  { tool: 'civ_commemorative_plaza', st: 'commemorative_plaza', minEra: 2, w: 2, h: 2 },
];

type P2 = [number, number];

function clipPolyHalfPlane(poly: P2[], a: P2, b: P2): P2[] {
  if (poly.length === 0) return [];
  const out: P2[] = [];
  const ex = b[0] - a[0];
  const ey = b[1] - a[1];
  const inside = (p: P2) => ex * (p[1] - a[1]) - ey * (p[0] - a[0]) >= -1e-9;
  for (let i = 0; i < poly.length; i++) {
    const cur = poly[i];
    const nxt = poly[(i + 1) % poly.length];
    const cIn = inside(cur);
    const nIn = inside(nxt);
    if (cIn && nIn) {
      out.push(nxt);
    } else if (cIn && !nIn) {
      const dx = nxt[0] - cur[0];
      const dy = nxt[1] - cur[1];
      const denom = ex * dy - ey * dx;
      if (Math.abs(denom) > 1e-12) {
        const t = ((a[0] - cur[0]) * ey - (a[1] - cur[1]) * ex) / -denom;
        out.push([cur[0] + dx * t, cur[1] + dy * t]);
      }
    } else if (!cIn && nIn) {
      const dx = nxt[0] - cur[0];
      const dy = nxt[1] - cur[1];
      const denom = ex * dy - ey * dx;
      if (Math.abs(denom) > 1e-12) {
        const t = ((a[0] - cur[0]) * ey - (a[1] - cur[1]) * ex) / -denom;
        out.push([cur[0] + dx * t, cur[1] + dy * t]);
      }
      out.push(nxt);
    }
  }
  return out;
}

function polyArea2D(poly: P2[]): number {
  let sum = 0;
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i];
    const b = poly[(i + 1) % poly.length];
    sum += a[0] * b[1] - b[0] * a[1];
  }
  return Math.abs(sum) * 0.5;
}

function triOverlapArea2D(t1: P2[], t2: P2[]): number {
  const orient = (t: P2[]): P2[] => {
    const s = (t[1][0] - t[0][0]) * (t[2][1] - t[0][1]) - (t[1][1] - t[0][1]) * (t[2][0] - t[0][0]);
    return s >= 0 ? t : [t[0], t[2], t[1]];
  };
  const clip = orient(t2);
  let poly = orient(t1);
  for (let i = 0; i < 3 && poly.length > 0; i++) {
    poly = clipPolyHalfPlane(poly, clip[i], clip[(i + 1) % 3]);
  }
  return poly.length >= 3 ? polyArea2D(poly) : 0;
}

interface CoplanarHit {
  area: number;
  colDiff: number;
  normal: [number, number, number];
  planeDist: number;
}

function findCoplanarOverlaps(batches: readonly GeoBatch[]): CoplanarHit[] {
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
      const ax = batch.pos[i],
        ay = batch.pos[i + 1],
        az = batch.pos[i + 2];
      const bx = batch.pos[i + 3],
        by = batch.pos[i + 4],
        bz = batch.pos[i + 5];
      const cx = batch.pos[i + 6],
        cy = batch.pos[i + 7],
        cz = batch.pos[i + 8];
      const nx = batch.nor[i],
        ny = batch.nor[i + 1],
        nz = batch.nor[i + 2];
      const d = nx * ax + ny * ay + nz * az;
      const r = batch.col[i],
        g = batch.col[i + 1],
        bl = batch.col[i + 2];
      const rec: TriRec = {
        nx,
        ny,
        nz,
        d,
        ax,
        ay,
        az,
        bx,
        by,
        bz,
        cx,
        cy,
        cz,
        r,
        g,
        bl,
        minX: Math.min(ax, bx, cx),
        maxX: Math.max(ax, bx, cx),
        minY: Math.min(ay, by, cy),
        maxY: Math.max(ay, by, cy),
        minZ: Math.min(az, bz, cz),
        maxZ: Math.max(az, bz, cz),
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

  const hits: CoplanarHit[] = [];
  for (const list of buckets.values()) {
    if (list.length < 2) continue;
    for (let i = 0; i < list.length; i++) {
      const t1 = list[i];
      const refX = Math.abs(t1.nx) < 0.8 ? 1 : 0;
      const refY = Math.abs(t1.nx) < 0.8 ? 0 : 1;
      const refZ = 0;
      let ux = refY * t1.nz - refZ * t1.ny;
      let uy = refZ * t1.nx - refX * t1.nz;
      let uz = refX * t1.ny - refY * t1.nx;
      const uLen = Math.hypot(ux, uy, uz) || 1;
      ux /= uLen;
      uy /= uLen;
      uz /= uLen;
      const vx = t1.ny * uz - t1.nz * uy;
      const vy = t1.nz * ux - t1.nx * uz;
      const vz = t1.nx * uy - t1.ny * ux;
      const proj = (x: number, y: number, z: number): P2 => [x * ux + y * uy + z * uz, x * vx + y * vy + z * vz];
      const p1: P2[] = [proj(t1.ax, t1.ay, t1.az), proj(t1.bx, t1.by, t1.bz), proj(t1.cx, t1.cy, t1.cz)];

      for (let j = i + 1; j < list.length; j++) {
        const t2 = list[j];
        if (
          t1.maxX < t2.minX - 1e-4 ||
          t2.maxX < t1.minX - 1e-4 ||
          t1.maxY < t2.minY - 1e-4 ||
          t2.maxY < t1.minY - 1e-4 ||
          t1.maxZ < t2.minZ - 1e-4 ||
          t2.maxZ < t1.minZ - 1e-4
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

interface BatchAudit {
  triCount: number;
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  minZ: number;
  maxZ: number;
  maxEmisAll: number;
  maxEmisNonSmoke: number;
  neonBandCount: number;
  nonZeroEmisVerts: number;
}

function auditBatches(batches: ChunkBatches, label: string): BatchAudit {
  let triCount = 0;
  let minX = Infinity,
    maxX = -Infinity;
  let minY = Infinity,
    maxY = -Infinity;
  let minZ = Infinity,
    maxZ = -Infinity;
  let maxEmisAll = 0;
  let maxEmisNonSmoke = 0;
  let neonBandCount = 0;
  let nonZeroEmisVerts = 0;

  let nonFinite = 0;
  let badCol = 0;
  let badNorm = 0;
  let degenTri = 0;

  for (const [name, batch] of [
    ['solid', batches.solid],
    ['emissive', batches.emissive],
    ['glass', batches.glass],
    ['metal', batches.metal],
  ] as const) {
    if (batch.vertexCount === 0) continue;
    const { pos, nor, col, emis } = batch;
    expect(pos.length % 9, `${label}.${name} tri alignment`).toBe(0);
    expect(nor.length, `${label}.${name} nor length`).toBe(pos.length);
    expect(col.length, `${label}.${name} col length`).toBe(pos.length);
    expect(emis.length, `${label}.${name} emis length`).toBe(batch.vertexCount);

    triCount += pos.length / 9;
    for (let i = 0; i < pos.length; i += 9) {
      for (let k = 0; k < 9; k++) {
        const pk = pos[i + k];
        const nk = nor[i + k];
        const ck = col[i + k];
        if (!Number.isFinite(pk) || !Number.isFinite(nk) || !Number.isFinite(ck)) nonFinite++;
        if (ck < -1e-4 || ck > 1.001) badCol++;
      }
      for (let v = 0; v < 3; v++) {
        const vi = i + v * 3;
        const x = pos[vi],
          y = pos[vi + 1],
          z = pos[vi + 2];
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
        if (z < minZ) minZ = z;
        if (z > maxZ) maxZ = z;
        const nLen = Math.hypot(nor[vi], nor[vi + 1], nor[vi + 2]);
        if (nLen <= 0.99 || nLen >= 1.01) badNorm++;
      }
      const ax = pos[i],
        ay = pos[i + 1],
        az = pos[i + 2];
      const ux = pos[i + 3] - ax,
        uy = pos[i + 4] - ay,
        uz = pos[i + 5] - az;
      const vx = pos[i + 6] - ax,
        vy = pos[i + 7] - ay,
        vz = pos[i + 8] - az;
      const area2 = Math.hypot(uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx);
      if (!(area2 > 1e-8)) degenTri++;
    }

    for (let i = 0; i < emis.length; i++) {
      const ev = emis[i];
      if (!Number.isFinite(ev)) nonFinite++;
      if (ev > 0) nonZeroEmisVerts++;
      if (ev > maxEmisAll) maxEmisAll = ev;
      if (!isSmokeEmis(ev) && ev > maxEmisNonSmoke) maxEmisNonSmoke = ev;
      if (ev >= 0.9 && ev <= 2.0) neonBandCount++;
    }
  }

  expect(nonFinite, `${label} finite buffers`).toBe(0);
  expect(badCol, `${label} colors in [0, 1]`).toBe(0);
  expect(badNorm, `${label} unit normals`).toBe(0);
  expect(degenTri, `${label} zero degenerate tris`).toBe(0);

  return {
    triCount,
    minX,
    maxX,
    minY,
    maxY,
    minZ,
    maxZ,
    maxEmisAll,
    maxEmisNonSmoke,
    neonBandCount,
    nonZeroEmisVerts,
  };
}

describe('Phase 3 Buildings — fishing_wharf, cannery & commemorative_plaza', () => {
  let world: WorldState;
  let mesh: TerrainMeshCache;

  const CHUNK_X0 = 16;
  const CHUNK_Y0 = 16;
  const CHUNK_X1 = 16 + CHUNK;
  const CHUNK_Y1 = 16 + CHUNK;

  function resetPatch(): void {
    for (let y = 17; y <= 30; y++) {
      for (let x = 17; x <= 30; x++) {
        const t = world.tiles[y][x];
        t.terrain = 'grass';
        t.elevation = 1;
        t.structure = 'none';
        t.multiTileOrigin = null;
        t.multiTileSize = null;
        t.buildingRot = undefined;
        t.structureEra = 3;
        t.level = 1;
        t.variant = 0;
        t.zoneDensity = 1;
        t.buildProgress = 100;
        t.powered = true;
        t.missingUtility = 'none';
        t.vacantSince = undefined;
        t.plagueTimer = 0;
        t.onFire = 0;
        t.breached = false;
        t.blockaded = false;
        t.hp = 100;
        t.maxHp = 100;
        t.districtId = null;
        t.ownerCivId = 1;
      }
    }
  }

  function placeStruct(
    ox: number,
    oy: number,
    st: Phase3StructureType,
    opts: {
      era?: EraId;
      rot?: 0 | 1 | 2 | 3;
      powered?: boolean;
      abandoned?: boolean;
      damaged?: boolean;
      scorched?: boolean;
    } = {}
  ): { w: number; h: number } {
    const fixed = getFixedMultiTileDims(st, opts.rot);
    const w = fixed?.w ?? 1;
    const h = fixed?.h ?? 1;
    const isMulti = w * h > 1;
    for (let dy = 0; dy < h; dy++) {
      for (let dx = 0; dx < w; dx++) {
        const t = world.tiles[oy + dy][ox + dx];
        t.structure = st;
        t.structureEra = opts.era ?? 2;
        t.buildingRot = opts.rot;
        t.buildProgress = 100;
        t.powered = opts.powered ?? true;
        t.missingUtility = opts.powered === false ? 'power' : 'none';
        t.vacantSince = opts.abandoned ? 1 : undefined;
        t.hp = opts.damaged ? 20 : 100;
        t.maxHp = 100;
        if (opts.scorched) t.terrain = 'scorched';
        t.multiTileOrigin = isMulti ? { x: ox, y: oy } : null;
        t.multiTileSize = isMulti ? { w, h } : null;
      }
    }
    return { w, h };
  }

  function buildChunk(): ChunkBatches {
    const batches: ChunkBatches = {
      solid: new GeoBatch(),
      emissive: new GeoBatch(),
      glass: new GeoBatch(),
      metal: new GeoBatch(),
      ground: new GeoBatch(),
      water: new GeoBatch(),
    };
    const ctx: ChunkBuildContext = {
      state: world,
      tiles: world.tiles,
      mesh,
      x0: CHUNK_X0,
      y0: CHUNK_Y0,
      x1: CHUNK_X1,
      y1: CHUNK_Y1,
      season: 'Summer',
      batches,
    };
    buildBuildingsChunk(ctx);
    return batches;
  }

  beforeAll(() => {
    world = new WorldState();
    for (let y = 0; y < world.tiles.length; y++) {
      for (let x = 0; x < world.tiles[y].length; x++) {
        const t = world.tiles[y][x];
        t.terrain = 'grass';
        t.elevation = 1;
        t.structure = 'none';
        t.multiTileOrigin = null;
        t.multiTileSize = null;
      }
    }
    world.districts = [];
    world.markAllRenderDirty();
    mesh = new TerrainMeshCache();
    mesh.rebuildIfNeeded(world.tiles, world.renderDirtyVersion);
  });

  it('defines accurate metadata, footprints, zone categories, service radii, construction tiers, and 3D registry entries', () => {
    expect(WINDOW_WARM_E).toBeGreaterThanOrEqual(0.23);
    expect(WINDOW_WARM_E).toBeLessThanOrEqual(0.88);

    for (const { tool, st, minEra, w, h } of PHASE3_TOOLS) {
      const def = STRUCTURE_DEFS[st];
      const tdef = TOOL_DEFS[tool];
      expect(def).toBeDefined();
      expect(tdef).toBeDefined();
      expect(def.type).toBe(st);
      expect(def.minEra).toBe(minEra);
      expect(def.maxHp).toBeGreaterThanOrEqual(120);
      expect(tdef.id).toBe(tool);
      expect(tdef.woodCost).toBe(def.woodCost);
      expect(tdef.stoneCost).toBe(def.stoneCost);
      expect(tdef.goldCost).toBe(def.goldCost);

      const fixed = getFixedMultiTileDims(st);
      if (w === 1 && h === 1) expect(fixed).toBeNull();
      else expect(fixed).toEqual({ w, h });

      expect(STRUCTURE_COVERAGE[st]).toBe('building');
      expect(typeof BUILDING_BUILDERS[st]).toBe('function');
      expect(typeof PHASE3_BUILDERS[st]).toBe('function');
      expect(targetConstructionHeight(st, 1, w * h, 1)).toBeGreaterThan(0.2);
    }

    expect(getStructureZoneCategory('fishing_wharf')).toBe('industrial');
    expect(getStructureZoneCategory('cannery')).toBe('industrial');
    expect(getStructureZoneCategory('commemorative_plaza')).toBe('none');
    expect(SPECIALTY_INDUSTRIAL_STRUCTURES.has('cannery')).toBe(true);
    expect(getStructureServiceRadius('commemorative_plaza')).toBeGreaterThanOrEqual(7);
    expect(classifyConstructionTier('fishing_wharf', 1, 1, 1, 1)).toBe('small');
    expect(classifyConstructionTier('cannery', 2, 2, 1, 2)).toBe('medium');
    expect(classifyConstructionTier('commemorative_plaza', 2, 2, 1, 1)).toBe('medium');
  });

  it('wires all 3 tools into SMART_CATEGORIES, TOOL_STRUCTURE_MAP, and searchTools discoverability', () => {
    for (const { tool, st, minEra } of PHASE3_TOOLS) {
      expect(ALL_SMART_TOOLS).toContain(tool);
      expect(getToolStructureType(tool)).toBe(st);
      expect(getToolMinEra(tool)).toBe(minEra);
    }
    expect(getSmartCategoryForTool('civ_fishing_wharf')).toBe('zones');
    expect(getSmartCategoryForTool('civ_cannery')).toBe('zones');
    expect(getSmartCategoryForTool('civ_commemorative_plaza')).toBe('civic');
    expect(SMART_CATEGORIES.zones.allTools).toContain('civ_fishing_wharf');
    expect(SMART_CATEGORIES.zones.allTools).toContain('civ_cannery');
    expect(SMART_CATEGORIES.civic.allTools).toContain('civ_commemorative_plaza');

    // Search discoverability & era lock reporting
    const wharfHits = searchTools('fishing wharf', 1);
    expect(wharfHits.find((h) => h.tool === 'civ_fishing_wharf')?.unlocked).toBe(true);

    const canneryAge1 = searchTools('cannery', 1);
    expect(canneryAge1.find((h) => h.tool === 'civ_cannery')?.unlocked).toBe(false);
    const canneryAge2 = searchTools('cannery', 2);
    expect(canneryAge2.find((h) => h.tool === 'civ_cannery')?.unlocked).toBe(true);

    const plazaAge1 = searchTools('commemorative plaza', 1);
    expect(plazaAge1.find((h) => h.tool === 'civ_commemorative_plaza')?.unlocked).toBe(false);
    const plazaExpoAge2 = searchTools('world expo', 2);
    expect(plazaExpoAge2.find((h) => h.tool === 'civ_commemorative_plaza')?.unlocked).toBe(true);
  });

  it('round-trips all 3 structures through packedTiles without tileExtras fallback', () => {
    const miniSize = 32;
    const tiles: Tile[][] = Array.from({ length: miniSize }, (_, y) =>
      Array.from({ length: miniSize }, (_, x) => ({
        x,
        y,
        terrain: 'grass' as const,
        elevation: 1 as const,
        moisture: 30,
        fertility: 50,
        resourceNode: 'none' as const,
        resourceAmount: 0,
        ownerCivId: 1,
        zone: 'none' as const,
        zoneDensity: 1 as const,
        structure: 'none' as StructureType,
        structureEra: 2 as EraId,
        level: 1,
        hp: 100,
        maxHp: 100,
        buildProgress: 100,
        blessedTimer: 0,
        plagueTimer: 0,
        onFire: 0,
        lavaAge: 0,
        variant: 0,
      }))
    );

    tiles[0][0].structure = 'fishing_wharf';
    tiles[1][1].structure = 'cannery';
    tiles[2][2].structure = 'commemorative_plaza';

    const encoded = encodePackedTiles(tiles);
    // All 3 structures must sit natively in PACKED_STRUCTURES (no 'su' extra fallback)
    for (const [, extra] of encoded.tileExtras) {
      expect(extra.su).toBeUndefined();
    }

    const decoded = decodePackedTiles({
      mapSize: encoded.mapSize,
      packedTiles: encoded.packedTiles,
      tileExtras: encoded.tileExtras,
    } as unknown as PackedSnapshotPayload);

    expect(decoded[0][0].structure).toBe('fishing_wharf');
    expect(decoded[1][1].structure).toBe('cannery');
    expect(decoded[2][2].structure).toBe('commemorative_plaza');
  });

  it('enforces footprint bounds, grounding, finite/non-degenerate geometry, zero coplanar overlaps, and zero neon-band verts across all 4 rotations and eras', () => {
    const ox = 20;
    const oy = 20;
    const tileY0 = ELEV_UNIT;
    const eras: readonly EraId[] = [1, 2, 3];
    const rotations: readonly (0 | 1 | 2 | 3)[] = [0, 1, 2, 3];

    for (const st of PHASE3_STRUCTURES) {
      for (const era of eras) {
        for (const rot of rotations) {
          resetPatch();
          const dims = placeStruct(ox, oy, st, { era, rot, powered: true });
          const batches = buildChunk();
          const label = `${st}:era${era}:rot${rot}`;
          const audit = auditBatches(batches, label);

          expect(audit.triCount, `${label} triangle count`).toBeGreaterThanOrEqual(40);
          expect(audit.triCount, `${label} triangle budget`).toBeLessThanOrEqual(12000);

          // Strict lot bounds
          expect(audit.minX, `${label} minX`).toBeGreaterThanOrEqual(ox - 0.02);
          expect(audit.maxX, `${label} maxX`).toBeLessThanOrEqual(ox + dims.w + 0.02);
          expect(audit.minZ, `${label} minZ`).toBeGreaterThanOrEqual(oy - 0.02);
          expect(audit.maxZ, `${label} maxZ`).toBeLessThanOrEqual(oy + dims.h + 0.02);

          // Grounded on terrain
          expect(audit.minY - tileY0, `${label} localMinY`).toBeGreaterThanOrEqual(-0.005);
          expect(audit.minY - tileY0, `${label} grounded`).toBeLessThanOrEqual(0.05);

          // Lit night glow present, zero neon-flicker band [0.90, 2.0]
          expect(audit.maxEmisNonSmoke, `${label} lit emits`).toBeGreaterThan(0);
          expect(audit.neonBandCount, `${label} zero neon band [0.90, 2.0]`).toBe(0);

          // Zero coplanar overlapping triangles
          const overlaps = findCoplanarOverlaps([batches.solid, batches.emissive, batches.glass, batches.metal]);
          expect(overlaps, `${label} coplanar overlaps`).toEqual([]);
        }
      }
    }
  });

  it('fishing_wharf drops timber pilings into water when placed on a coastal tile while keeping X/Z inside the 1×1 lot', () => {
    const ox = 20;
    const oy = 20;
    const tileY0 = ELEV_UNIT;

    resetPatch();
    world.tiles[oy + 1][ox].terrain = 'water';
    world.tiles[oy + 1][ox].elevation = 0;
    placeStruct(ox, oy, 'fishing_wharf', { era: 2, powered: true });
    world.markTileDirty(ox, oy);
    world.markTileDirty(ox, oy + 1);
    mesh.rebuildIfNeeded(world.tiles, world.renderDirtyVersion);

    const batches = buildChunk();
    const audit = auditBatches(batches, 'fishing_wharf:coastal');
    expect(audit.minY - tileY0, 'coastal pilings extend below waterline').toBeLessThan(-ELEV_UNIT);
    expect(audit.minX).toBeGreaterThanOrEqual(ox - 0.02);
    expect(audit.maxX).toBeLessThanOrEqual(ox + 1.02);
    expect(audit.minZ).toBeGreaterThanOrEqual(oy - 0.02);
    expect(audit.maxZ).toBeLessThanOrEqual(oy + 1.02);
    expect(audit.neonBandCount).toBe(0);
    expect(findCoplanarOverlaps([batches.solid, batches.emissive, batches.glass, batches.metal])).toEqual([]);
  });

  it('emits ZERO emissive vertices when unpowered (lit=0), abandoned, damaged, or scorched, and stays deterministic', () => {
    const ox = 20;
    const oy = 20;
    const darkCases = [
      { name: 'unpowered', opts: { powered: false } },
      { name: 'abandoned', opts: { powered: true, abandoned: true } },
      { name: 'damaged', opts: { powered: true, damaged: true } },
      { name: 'scorched', opts: { powered: true, scorched: true } },
    ] as const;

    for (const st of PHASE3_STRUCTURES) {
      for (const dc of darkCases) {
        resetPatch();
        placeStruct(ox, oy, st, { era: 3, rot: 0, ...dc.opts });
        const batches = buildChunk();
        const audit = auditBatches(batches, `${st}:${dc.name}`);
        expect(audit.nonZeroEmisVerts, `${st}:${dc.name} zero emissive verts`).toBe(0);
        expect(audit.maxEmisAll, `${st}:${dc.name} maxEmis`).toBe(0);
        expect(batches.emissive.vertexCount, `${st}:${dc.name} emissive batch empty`).toBe(0);
      }

      // Determinism: two fresh builds produce identical vertex counts and bounds
      resetPatch();
      placeStruct(ox, oy, st, { era: 2, rot: 1, powered: true });
      const b1 = buildChunk();
      const b2 = buildChunk();
      expect(b1.solid.vertexCount).toBe(b2.solid.vertexCount);
      expect(b1.emissive.vertexCount).toBe(b2.emissive.vertexCount);
      expect(b1.glass.vertexCount).toBe(b2.glass.vertexCount);
      expect(b1.metal.vertexCount).toBe(b2.metal.vertexCount);
    }
  });
});
