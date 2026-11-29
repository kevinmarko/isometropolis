/**
 * Opaque-box E2E test helpers for Isometropolis AD5 architectural variety, city life, and ToD/night lighting.
 * Interacts exclusively with public entry points and observable mesh/shader/rig outputs.
 */
import * as THREE from 'three';
import { expect } from 'vitest';
import type { CityDistrict, DistrictArchTheme, ElevationLevel, EraId, RoadStyle, Season, StructureType, Tile, ZoneCategory } from '../../src/types.ts';
import { WorldState } from '../../src/sim/engine.ts';
import { withCanonicalTileShape } from '../../src/sim/tileShape.ts';
import { evaluateCitySystems } from '../../src/sim/citySystems.ts';
import { TerrainMeshCache } from '../../src/render/terrainMesh.ts';
import type { ChunkBatches, ChunkBuildContext } from '../../src/render3d/chunkTypes.ts';
import { GeoBatch, rgb } from '../../src/render3d/geoKit.ts';
import { ELEV_UNIT } from '../../src/render3d/coords3d.ts';
import { buildBuildingsChunk, BUILDING_BUILDERS } from '../../src/render3d/buildings3d.ts';
import { buildRoadsChunk } from '../../src/render3d/roads3d.ts';
import { Frame, Lot, Style, frontRot, hash01, localSides } from '../../src/render3d/buildings/kit.ts';
import { MODULAR_BUILDERS } from '../../src/render3d/buildings/modular.ts';
import { INDUSTRIAL_BUILDERS } from '../../src/render3d/buildings/industrial.ts';
import type { VisualDistrict } from '../../src/render3d/buildings/districtStyle.ts';
import type { M2BuildingStructureType } from '../../src/render3d/buildings/registry.ts';

declare const setImmediate: (callback: () => void) => unknown;
const realSetImmediate = setImmediate;

export function yieldToEventLoop(): Promise<void> {
  return new Promise<void>((resolve) => realSetImmediate(() => realSetImmediate(resolve)));
}

export const COPLANAR_STRICT = 2e-5;
export const COPLANAR_LOOSE = 1e-3;
export const WINDOWED_BLOCK_OFFSETS = [0, 0.0012, 0.002, 0.004, 0.0052, 0.0055, 0.006, 0.0065, 0.007, 0.010, 0.012, 0.016, 0.026] as const;

type P2 = [number, number];

function clipPoly(poly: P2[], a: P2, b: P2): P2[] {
  if (poly.length === 0) return [];
  const ex = b[0] - a[0];
  const ey = b[1] - a[1];
  const ins = (p: P2): number => ex * (p[1] - a[1]) - ey * (p[0] - a[0]);
  const out: P2[] = [];
  for (let i = 0; i < poly.length; i++) {
    const cur = poly[i];
    const prev = poly[(i + poly.length - 1) % poly.length];
    const dc = ins(cur);
    const dp = ins(prev);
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

function polyArea(poly: P2[]): number {
  let a = 0;
  for (let i = 0; i < poly.length; i++) {
    const p = poly[i];
    const q = poly[(i + 1) % poly.length];
    a += p[0] * q[1] - q[0] * p[1];
  }
  return Math.abs(a) / 2;
}

function triOverlapArea(p: P2[], q: P2[]): number {
  const qa = (q[1][0] - q[0][0]) * (q[2][1] - q[0][1]) - (q[1][1] - q[0][1]) * (q[2][0] - q[0][0]);
  const c = qa >= 0 ? q : [q[0], q[2], q[1]];
  let poly = p;
  for (let i = 0; i < 3; i++) {
    poly = clipPoly(poly, c[i], c[(i + 1) % 3]);
    if (poly.length < 3) return 0;
  }
  return polyArea(poly);
}

export function coplanarHits(bats: GeoBatch[], minArea = COPLANAR_STRICT, matIds?: number[]): number {
  interface TriRec {
    matId: number;
    n: number[];
    d: number;
    v: number[];
    c: number[];
    bb: number[];
  }
  const recs: TriRec[] = [];
  for (let bIdx = 0; bIdx < bats.length; bIdx++) {
    const bat = bats[bIdx];
    const matId = matIds ? matIds[bIdx] : bIdx;
    for (let i = 0; i < bat.pos.length; i += 9) {
      const v = bat.pos.slice(i, i + 9);
      const n = bat.nor.slice(i, i + 3);
      const d = n[0] * v[0] + n[1] * v[1] + n[2] * v[2];
      recs.push({
        matId,
        n,
        d,
        v,
        c: bat.col.slice(i, i + 3),
        bb: [
          Math.min(v[0], v[3], v[6]),
          Math.max(v[0], v[3], v[6]),
          Math.min(v[1], v[4], v[7]),
          Math.max(v[1], v[4], v[7]),
          Math.min(v[2], v[5], v[8]),
          Math.max(v[2], v[5], v[8]),
        ],
      });
    }
  }
  // Sort by plane offset d so all coplanar pairs (|a.d - q.d| < 1e-3) are checked without bucket-boundary misses
  recs.sort((a, b) => a.d - b.d);

  let hits = 0;
  for (let i = 0; i < recs.length; i++) {
    const a = recs[i];
    const rx = Math.abs(a.n[0]) < 0.8 ? 1 : 0;
    const ry = Math.abs(a.n[0]) < 0.8 ? 0 : 1;
    let ux = ry * a.n[2];
    let uy = -rx * a.n[2];
    let uz = rx * a.n[1] - ry * a.n[0];
    const ul = Math.hypot(ux, uy, uz) || 1;
    ux /= ul;
    uy /= ul;
    uz /= ul;
    const vx = a.n[1] * uz - a.n[2] * uy;
    const vy = a.n[2] * ux - a.n[0] * uz;
    const vz = a.n[0] * uy - a.n[1] * ux;
    const pr = (v: number[], k: number): P2 => [
      v[k] * ux + v[k + 1] * uy + v[k + 2] * uz,
      v[k] * vx + v[k + 1] * vy + v[k + 2] * vz,
    ];
    let pa: P2[] | null = null;
    for (let j = i + 1; j < recs.length; j++) {
      const q = recs[j];
      if (q.d - a.d >= 1e-3) break;
      if (
        a.bb[1] < q.bb[0] - 1e-4 ||
        q.bb[1] < a.bb[0] - 1e-4 ||
        a.bb[3] < q.bb[2] - 1e-4 ||
        q.bb[3] < a.bb[2] - 1e-4 ||
        a.bb[5] < q.bb[4] - 1e-4 ||
        q.bb[5] < a.bb[4] - 1e-4
      ) {
        continue;
      }
      if (a.n[0] * q.n[0] + a.n[1] * q.n[1] + a.n[2] * q.n[2] <= 0.999) continue;
      // Same-material identical/near-identical faces are skipped, but cross-material overlaps always flag
      if (a.matId === q.matId && Math.hypot(a.c[0] - q.c[0], a.c[1] - q.c[1], a.c[2] - q.c[2]) <= 0.05) continue;
      if (!pa) pa = [pr(a.v, 0), pr(a.v, 3), pr(a.v, 6)];
      if (triOverlapArea(pa, [pr(q.v, 0), pr(q.v, 3), pr(q.v, 6)]) > minArea) {
        hits++;
      }
    }
  }
  return hits;
}

export function coplanarHitsLod(
  b: { s: GeoBatch; e: GeoBatch; g: GeoBatch; m: GeoBatch },
  minArea = COPLANAR_STRICT
): number {
  const core = [b.s, b.e, b.g, b.m];
  const coreIds = [0, 1, 2, 3];
  const nearBats: GeoBatch[] = [...core];
  const nearIds: number[] = [...coreIds];
  const farBats: GeoBatch[] = [...core];
  const farIds: number[] = [...coreIds];
  for (let i = 0; i < 4; i++) {
    if (core[i].lodNear) {
      nearBats.push(core[i].lodNear!);
      nearIds.push(i);
    }
    if (core[i].lodFar) {
      farBats.push(core[i].lodFar!);
      farIds.push(i);
    }
  }
  const nearHits = coplanarHits(nearBats, minArea, nearIds);
  const farHits = nearBats.length === 4 && farBats.length === 4 ? 0 : coplanarHits(farBats, minArea, farIds);
  return nearHits + farHits;
}

export function mkStubTile(x: number, y: number, overrides: Partial<Tile> = {}): Tile {
  return withCanonicalTileShape({
    x,
    y,
    terrain: 'grass',
    elevation: 1,
    structure: 'none',
    zone: 'none',
    zoneDensity: 1,
    level: 1,
    structureEra: 3,
    ownerCivId: 1,
    buildProgress: 100,
    powered: true,
    watered: true,
    roadConnected: true,
    roadWithin4: true,
    waterPipe: true,
    missingUtility: 'none',
    hasBusStop: false,
    tramRouteMask: 0,
    historic: false,
    pollution: 0,
    landValue: 50,
    fertility: 50,
    transitCoverage: 50,
    educationAccess: 50,
    trafficLoad: 0,
    eventSurgeLoad: 0,
    fireCoverage: true,
    safetyCoverage: true,
    sanitationCoverage: true,
    moisture: 50,
    stockout: false,
    hasRailCrossing: false,
    hasSubwayStation: false,
    onFire: 0,
    blessedTimer: 0,
    plagueTimer: 0,
    floodTimer: 0,
    resourceNode: 'none',
    resourceAmount: 0,
    multiTileOrigin: null,
    multiTileSize: null,
    hp: 100,
    maxHp: 100,
    lavaAge: 0,
    variant: 0,
    ...overrides,
  });
}

export function mkTileGrid(size = 14): Tile[][] {
  const rows: Tile[][] = [];
  for (let y = 0; y < size; y++) {
    const row: Tile[] = [];
    for (let x = 0; x < size; x++) row.push(mkStubTile(x, y));
    rows.push(row);
  }
  return rows;
}

export function streetTiles(corner = false, size = 14): Tile[][] {
  const t = mkTileGrid(size);
  for (let x = 0; x < size; x++) {
    t[6][x].structure = 'road';
    t[6][x].roadStyle = 'street';
  }
  if (corner) {
    for (let y = 0; y < size; y++) {
      t[y][6].structure = 'road';
      t[y][6].roadStyle = 'street';
    }
  }
  return t;
}

export interface BuiltLot {
  b: { s: GeoBatch; e: GeoBatch; g: GeoBatch; m: GeoBatch };
  lot: Lot;
  rot: number;
}

export interface BuildLotOpts {
  st?: StructureType;
  tiles?: Tile[][];
  tx?: number;
  ty?: number;
  w?: number;
  h?: number;
  seed?: number;
  style?: Style;
  theme?: DistrictArchTheme;
  era?: number;
  lit?: number;
  abandoned?: boolean;
  damaged?: boolean;
  scorched?: boolean;
  district?: VisualDistrict;
  level?: number;
  density?: number;
  y0?: number;
  enableLod?: boolean;
  season?: string;
}

export function buildWithFn(fn: (lot: Lot) => void, o: BuildLotOpts = {}): BuiltLot {
  const tiles = o.tiles ?? streetTiles(false);
  const tx = o.tx ?? 5;
  const ty = o.ty ?? 5;
  const w = o.w ?? 1;
  const h = o.h ?? 1;
  const y0 = o.y0 ?? 0;
  const seed = o.seed ?? 0;
  const b = { s: new GeoBatch(), e: new GeoBatch(), g: new GeoBatch(), m: new GeoBatch() };
  if (o.enableLod) {
    b.s.enableLod();
    b.e.enableLod();
    b.g.enableLod();
    b.m.enableLod();
  }
  const rot = frontRot(tiles, tx, ty, w, h);
  const f = new Frame(b, tx + w / 2, ty + h / 2, y0, rot);
  const none = [false, false, false, false];
  const lot: Lot = {
    t: tiles[ty][tx],
    st: o.st ?? 'apartment',
    tx,
    ty,
    w,
    h,
    y0,
    f,
    hu: f.odd ? h / 2 : w / 2,
    hv: f.odd ? w / 2 : h / 2,
    style: o.style ?? 'brick',
    theme: o.theme ?? 'auto_era',
    level: o.level ?? 2,
    density: o.density ?? 2,
    era: o.era ?? 4,
    r: (salt: number) => hash01(tx + seed * 17, ty + seed * 31, salt),
    tiles,
    state: undefined as never,
    waterSides: localSides(none, rot),
    waterWorld: none,
    railSides: localSides(none, rot),
    railWorld: none,
    lit: o.lit ?? 0.7,
    abandoned: !!o.abandoned,
    damaged: !!o.damaged,
    scorched: !!o.scorched,
    civCol: rgb('#3b82f6'),
    season: o.season ?? 'Summer',
    district: o.district,
  };
  fn(lot);
  return { b, lot, rot };
}

export function buildStructure(st: M2BuildingStructureType, o: BuildLotOpts = {}): BuiltLot {
  return buildWithFn(BUILDING_BUILDERS[st], { ...o, st });
}

export function vertsCount(bats: GeoBatch[]): number {
  let n = 0;
  for (const bat of bats) n += bat.vertexCount;
  return n;
}

export function totalVertsCount(bats: GeoBatch[]): number {
  let n = 0;
  for (const bat of bats) n += bat.totalVertexCount;
  return n;
}

export function baseVerts(
  st: M2BuildingStructureType,
  era: number,
  w = 1,
  h = 1,
  tx = 5,
  ty = 5,
  tiles?: Tile[][],
  level = 2,
  density = 2,
  enableLod = false
): number {
  const baseFn = (MODULAR_BUILDERS as Record<string, (lot: Lot) => void>)[st] ?? (INDUSTRIAL_BUILDERS as Record<string, (lot: Lot) => void>)[st];
  if (!baseFn) throw new Error(`baseVerts: no base builder for ${st}`);
  const styles: Style[] = ['medieval', 'classical', 'brick', 'glass'];
  let sum = 0;
  let n = 0;
  for (let seed = 0; seed < 8; seed++) {
    const r = buildWithFn(baseFn, {
      st,
      tiles: tiles ?? streetTiles(seed % 2 === 1),
      tx,
      ty,
      w,
      h,
      seed,
      era,
      style: styles[seed % styles.length],
      level,
      density,
      enableLod,
    });
    const bats = [r.b.s, r.b.e, r.b.g, r.b.m];
    sum += enableLod ? totalVertsCount(bats) : vertsCount(bats);
    n++;
  }
  return sum / n;
}

export function maxEmis(bats: GeoBatch[]): number {
  let m = 0;
  for (const bat of bats) {
    for (const e of bat.emis) if (e > m) m = e;
    if (bat.lodNear) for (const e of bat.lodNear.emis) if (e > m) m = e;
    if (bat.lodFar) for (const e of bat.lodFar.emis) if (e > m) m = e;
  }
  return m;
}

export function collectAllBatches(bats: GeoBatch[]): GeoBatch[] {
  const out: GeoBatch[] = [];
  for (const bat of bats) {
    out.push(bat);
    if (bat.lodNear) out.push(bat.lodNear);
    if (bat.lodFar) out.push(bat.lodFar);
  }
  return out;
}

export function assertGeometryValid(label: string, bats: GeoBatch[], minTris = 1): void {
  let tris = 0;
  for (const bat of bats) {
    tris += bat.pos.length / 9;
    for (const x of bat.pos) {
      expect(Number.isFinite(x), `${label}: non-finite pos`).toBe(true);
    }
    for (const c of bat.col) {
      expect(c, `${label}: color >= -1e-4`).toBeGreaterThanOrEqual(-1e-4);
      expect(c, `${label}: color <= 1.001`).toBeLessThanOrEqual(1.001);
    }
    for (let i = 0; i < bat.nor.length; i += 3) {
      const len = Math.hypot(bat.nor[i], bat.nor[i + 1], bat.nor[i + 2]);
      expect(len, `${label}: unit normal`).toBeGreaterThan(0.98);
      expect(len, `${label}: unit normal`).toBeLessThan(1.02);
    }
    for (let i = 0; i < bat.pos.length; i += 9) {
      const p = bat.pos;
      const ax = p[i + 3] - p[i];
      const ay = p[i + 4] - p[i + 1];
      const az = p[i + 5] - p[i + 2];
      const bx = p[i + 6] - p[i];
      const by = p[i + 7] - p[i + 1];
      const bz = p[i + 8] - p[i + 2];
      const a2 = Math.hypot(ay * bz - az * by, az * bx - ax * bz, ax * by - ay * bx);
      expect(a2, `${label}: degenerate triangle`).toBeGreaterThan(1e-8);
    }
  }
  expect(tris, `${label}: triangle count`).toBeGreaterThanOrEqual(minTris);
}

export function assertLotBounds(label: string, bats: GeoBatch[], tx: number, ty: number, w: number, h: number, y0 = 0): void {
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;
  for (const bat of bats) {
    const p = bat.pos;
    for (let i = 0; i < p.length; i += 3) {
      if (p[i] < minX) minX = p[i];
      if (p[i] > maxX) maxX = p[i];
      if (p[i + 1] < minY) minY = p[i + 1];
      if (p[i + 2] < minZ) minZ = p[i + 2];
      if (p[i + 2] > maxZ) maxZ = p[i + 2];
    }
  }
  if (minX === Infinity) return;
  expect(minX, `${label}: minX`).toBeGreaterThanOrEqual(tx - 0.02);
  expect(maxX, `${label}: maxX`).toBeLessThanOrEqual(tx + w + 0.02);
  expect(minZ, `${label}: minZ`).toBeGreaterThanOrEqual(ty - 0.02);
  expect(maxZ, `${label}: maxZ`).toBeLessThanOrEqual(ty + h + 0.02);
  expect(minY, `${label}: minY`).toBeGreaterThanOrEqual(y0 - 0.005);
}

export function mkCityDistrict(
  id: number,
  name: string,
  civId: number,
  color: string,
  archTheme: DistrictArchTheme
): CityDistrict {
  return {
    id,
    civId,
    name,
    color,
    specialization: 'general',
    policies: {
      highRiseBan: false,
      ecoDistrict: false,
      freeTransitPass: false,
      taxRelief: false,
    },
    archTheme,
  };
}

export function createFlatWorld(seed = 42, era: EraId = 3): WorldState {
  const world = new WorldState('living_pantheon', seed);
  world.infiniteMana = true;
  const civ = world.getChosenCiv();
  civ.autoBuild = false;
  civ.era = era;
  civ.gold = 5000;
  civ.wood = 5000;
  civ.stone = 5000;
  civ.food = 5000;
  civ.knowledge = 5000;
  for (let y = 0; y < world.tiles.length; y++) {
    for (let x = 0; x < world.tiles[y].length; x++) {
      const t = world.tiles[y][x];
      t.terrain = 'grass';
      t.elevation = 1;
      t.structure = 'none';
      t.zone = 'none';
      t.multiTileOrigin = null;
      t.multiTileSize = null;
      t.ownerCivId = civ.id;
      t.powered = true;
      t.watered = true;
      t.waterPipe = true;
      t.roadConnected = true;
      t.roadWithin4 = true;
      t.missingUtility = 'none';
      t.buildProgress = 100;
      t.structureEra = era;
      t.districtId = null;
      t.roadStyle = undefined;
      t.elevatedDeck = undefined;
      t.tunnelTube = undefined;
      t.isTunnel = false;
      t.hasBusStop = false;
      t.manualStopKind = undefined;
      t.tramRouteMask = 0;
      t.onFire = 0;
      t.plagueTimer = 0;
      t.hp = 100;
      t.maxHp = 100;
    }
  }
  return world;
}

export function placeWorldBuilding(
  world: WorldState,
  tx: number,
  ty: number,
  st: StructureType,
  opts: {
    w?: number;
    h?: number;
    level?: 1 | 2 | 3;
    density?: 1 | 2 | 3;
    era?: EraId;
    districtId?: number | null;
    elevation?: ElevationLevel;
    zone?: ZoneCategory;
    powered?: boolean;
    missingUtility?: Tile['missingUtility'];
    buildProgress?: number;
    hp?: number;
    maxHp?: number;
  } = {}
): void {
  const w = opts.w ?? 1;
  const h = opts.h ?? 1;
  const civ = world.getChosenCiv();
  for (let dy = 0; dy < h; dy++) {
    for (let dx = 0; dx < w; dx++) {
      const t = world.tiles[ty + dy][tx + dx];
      t.structure = st;
      t.level = opts.level ?? 2;
      t.zoneDensity = opts.density ?? 2;
      t.structureEra = opts.era ?? civ.era;
      t.districtId = opts.districtId ?? null;
      if (opts.elevation !== undefined) t.elevation = opts.elevation;
      if (opts.zone !== undefined) t.zone = opts.zone;
      t.ownerCivId = civ.id;
      t.powered = opts.powered ?? true;
      t.missingUtility = opts.missingUtility ?? 'none';
      t.buildProgress = opts.buildProgress ?? 100;
      t.maxHp = opts.maxHp ?? 100;
      t.hp = opts.hp ?? t.maxHp;
      t.multiTileOrigin = w === 1 && h === 1 ? null : { x: tx, y: ty };
      t.multiTileSize = w === 1 && h === 1 ? null : { w, h };
      world.markTileDirty(tx + dx, ty + dy);
    }
  }
}

export function placeWorldRoad(
  world: WorldState,
  tx: number,
  ty: number,
  style: RoadStyle = 'street',
  opts: {
    structure?: StructureType;
    elevation?: ElevationLevel;
    hasBusStop?: boolean;
    manualStopKind?: 'bus' | 'tram';
    tramRouteMask?: number;
    roadDir?: Tile['roadDir'];
    level?: 1 | 2 | 3;
  } = {}
): void {
  const t = world.tiles[ty][tx];
  t.structure = opts.structure ?? 'road';
  t.roadStyle = style;
  t.level = opts.level ?? 2;
  t.ownerCivId = world.getChosenCiv().id;
  t.powered = true;
  t.watered = true;
  t.waterPipe = true;
  t.buildProgress = 100;
  if (opts.elevation !== undefined) t.elevation = opts.elevation;
  if (opts.hasBusStop !== undefined) t.hasBusStop = opts.hasBusStop;
  if (opts.manualStopKind !== undefined) t.manualStopKind = opts.manualStopKind;
  if (opts.tramRouteMask !== undefined) t.tramRouteMask = opts.tramRouteMask;
  if (opts.roadDir !== undefined) t.roadDir = opts.roadDir;
  world.markTileDirty(tx, ty);
}

export function createChunkBatches(enableLod = false): ChunkBatches {
  const solid = new GeoBatch();
  const emissive = new GeoBatch();
  const glass = new GeoBatch();
  const metal = new GeoBatch();
  const ground = new GeoBatch();
  const water = new GeoBatch();
  if (enableLod) {
    solid.enableLod();
    emissive.enableLod();
    glass.enableLod();
    metal.enableLod();
  }
  return { solid, emissive, glass, metal, ground, water };
}

export function buildWorldPatch(
  world: WorldState,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  opts: { enableLod?: boolean; season?: Season; evaluateSystems?: boolean; includeRoads?: boolean } = {}
): ChunkBatches {
  if (opts.evaluateSystems) evaluateCitySystems(world);
  const mesh = new TerrainMeshCache();
  mesh.rebuildIfNeeded(world.tiles, world.renderDirtyVersion);
  const batches = createChunkBatches(!!opts.enableLod);
  const ctx: ChunkBuildContext = {
    state: world,
    tiles: world.tiles,
    mesh,
    x0,
    y0,
    x1,
    y1,
    season: opts.season ?? 'Summer',
    batches,
  };
  buildBuildingsChunk(ctx);
  if (opts.includeRoads) buildRoadsChunk(ctx);
  return batches;
}

export function buildRoadsPatch(
  world: WorldState,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  opts: { season?: Season } = {}
): ChunkBatches {
  const mesh = new TerrainMeshCache();
  mesh.rebuildIfNeeded(world.tiles, world.renderDirtyVersion);
  const batches = createChunkBatches(false);
  const ctx: ChunkBuildContext = {
    state: world,
    tiles: world.tiles,
    mesh,
    x0,
    y0,
    x1,
    y1,
    season: opts.season ?? 'Summer',
    batches,
  };
  buildRoadsChunk(ctx);
  return batches;
}

export function tileY0(elevation: number): number {
  return elevation * ELEV_UNIT;
}

export interface RoofSilhouetteInfo {
  profile: string;
  signature: string;
  roofRise: number;
  maxY: number;
  slopedTris: number;
  flatUpTris: number;
  glassRoofTris: number;
  pitchBucketCount: number;
  plateauCount: number;
  hasAsymmetry: boolean;
}

export function classifyRoofSilhouette(
  bats: { s: GeoBatch; e: GeoBatch; g: GeoBatch; m: GeoBatch },
  tx: number,
  ty: number,
  w: number,
  h: number,
  y0: number,
  eaveY: number
): RoofSilhouetteInfo {
  const FLAT_NY = 0.9985;
  const MIN_STRUCT_TRI_AREA = 0.002;
  const HIGH_FLAT_MIN_DY = 0.062;

  const pitchBuckets = new Set<number>();
  const pitchArea = new Map<number, number>();
  const plateauYs = new Set<number>();
  const highPlateauYs = new Set<number>();
  const highPlateauArea = new Map<number, number>();
  const dirArea = { posX: 0, negX: 0, posZ: 0, negZ: 0 };

  let maxY = y0;
  let slopedTris = 0;
  let flatUpTris = 0;
  let highFlatUpTris = 0;
  let slopedArea = 0;
  let highFlatArea = 0;
  let glassRoofTris = 0;
  let glassSlopedArea = 0;
  let steepSlopedArea = 0;
  let midPitchArea = 0;

  const list: Array<{ bat: GeoBatch; isGlass: boolean }> = [
    { bat: bats.s, isGlass: false },
    { bat: bats.e, isGlass: false },
    { bat: bats.g, isGlass: true },
    { bat: bats.m, isGlass: false },
  ];

  for (const { bat, isGlass } of list) {
    const p = bat.pos;
    const n = bat.nor;
    for (let i = 0; i < p.length; i += 9) {
      const cx = (p[i] + p[i + 3] + p[i + 6]) / 3;
      const cy = (p[i + 1] + p[i + 4] + p[i + 7]) / 3;
      const cz = (p[i + 2] + p[i + 5] + p[i + 8]) / 3;
      const triMaxY = Math.max(p[i + 1], p[i + 4], p[i + 7]);
      if (cx < tx - 0.05 || cx > tx + w + 0.05 || cz < ty - 0.05 || cz > ty + h + 0.05) continue;
      if (triMaxY > maxY) maxY = triMaxY;
      if (cy < y0 + eaveY + 0.002) continue;

      const nx = n[i];
      const ny = n[i + 1];
      const nz = n[i + 2];
      const ax = p[i + 3] - p[i];
      const ay = p[i + 4] - p[i + 1];
      const az = p[i + 5] - p[i + 2];
      const bx = p[i + 6] - p[i];
      const by = p[i + 7] - p[i + 1];
      const bz = p[i + 8] - p[i + 2];
      const area = 0.5 * Math.hypot(ay * bz - az * by, az * bx - ax * bz, ax * by - ay * bx);

      if (ny > FLAT_NY) {
        flatUpTris++;
        const yKey = Math.round((cy - y0) * 35);
        if (area > MIN_STRUCT_TRI_AREA) plateauYs.add(yKey);
        if (cy > y0 + eaveY + HIGH_FLAT_MIN_DY) {
          highFlatUpTris++;
          highFlatArea += area;
          if (area > MIN_STRUCT_TRI_AREA) {
            highPlateauYs.add(yKey);
            highPlateauArea.set(yKey, (highPlateauArea.get(yKey) ?? 0) + area);
          }
        }
      } else if (ny > 0.14 && ny <= FLAT_NY) {
        if (area < MIN_STRUCT_TRI_AREA) continue;
        slopedTris++;
        slopedArea += area;
        if (isGlass) {
          glassRoofTris++;
          glassSlopedArea += area;
        }
        const angleDeg = (Math.acos(Math.min(1, Math.max(-1, ny))) * 180) / Math.PI;
        if (angleDeg >= 42) steepSlopedArea += area;
        if (angleDeg >= 28 && angleDeg <= 52) midPitchArea += area;
        const pb = Math.round(angleDeg / 8);
        pitchBuckets.add(pb);
        pitchArea.set(pb, (pitchArea.get(pb) ?? 0) + area);
        if (nx > 0.12) dirArea.posX += area;
        if (nx < -0.12) dirArea.negX += area;
        if (nz > 0.12) dirArea.posZ += area;
        if (nz < -0.12) dirArea.negZ += area;
      } else if (isGlass && ny > 0.05 && area >= MIN_STRUCT_TRI_AREA) {
        glassRoofTris++;
      }
    }
  }

  const roofRise = Math.max(0, maxY - (y0 + eaveY));
  const asymX = Math.abs(dirArea.posX - dirArea.negX) / Math.max(0.001, dirArea.posX + dirArea.negX);
  const asymZ = Math.abs(dirArea.posZ - dirArea.negZ) / Math.max(0.001, dirArea.posZ + dirArea.negZ);
  const hasAsymmetry = Math.max(asymX, asymZ) > 0.35;

  const slopedDirs =
    (dirArea.posX >= 0.006 ? 1 : 0) +
    (dirArea.negX >= 0.006 ? 1 : 0) +
    (dirArea.posZ >= 0.006 ? 1 : 0) +
    (dirArea.negZ >= 0.006 ? 1 : 0);

  let maxHighPlateauArea = 0;
  for (const a of highPlateauArea.values()) {
    if (a > maxHighPlateauArea) maxHighPlateauArea = a;
  }

  const isMansard =
    slopedTris >= 6 &&
    slopedDirs >= 3 &&
    steepSlopedArea >= Math.max(0.05, slopedArea * 0.25) &&
    highFlatUpTris >= 2 &&
    highFlatArea >= 0.04;

  const isClerestoryMonitor =
    slopedTris >= 4 &&
    highFlatUpTris >= 2 &&
    highPlateauYs.size >= 1 &&
    maxHighPlateauArea >= Math.max(0.05, 0.025 * w * h) &&
    highFlatArea >= Math.max(0.05, slopedArea * 0.08);

  const sortedPitchAreas = [...pitchArea.values()].sort((a, b) => b - a);
  const axisX = dirArea.posX + dirArea.negX;
  const axisZ = dirArea.posZ + dirArea.negZ;
  const isCylindricalBarrel = Math.min(axisX, axisZ) <= Math.max(axisX, axisZ) * 0.25;
  const isCurvedVault =
    !isMansard &&
    pitchBuckets.size >= 3 &&
    slopedTris >= 10 &&
    slopedArea >= 0.12 &&
    sortedPitchAreas.length >= 3 &&
    sortedPitchAreas[2] >= Math.max(0.012, slopedArea * 0.08) &&
    (sortedPitchAreas.length >= 4 || isCylindricalBarrel || midPitchArea >= Math.max(0.015, slopedArea * 0.08));

  const hasSteppedPlateaus =
    highPlateauYs.size >= 1 &&
    highFlatArea >= 0.05 &&
    roofRise >= 0.06 &&
    (plateauYs.size >= 3 || (plateauYs.size >= 2 && maxHighPlateauArea >= 0.05));

  const isDominantlyStepped =
    !isMansard &&
    hasSteppedPlateaus &&
    (slopedTris < 4 || (flatUpTris >= slopedTris * 2 && highFlatArea > slopedArea * 2.5));

  let profile = 'flat_or_terrace';
  if (glassRoofTris >= 4 && slopedTris >= 2 && glassSlopedArea >= 0.02) {
    profile = 'glass_atrium';
  } else if (isCurvedVault) {
    profile = 'barrel_vault';
  } else if (slopedTris >= 2 && slopedArea >= 0.05 && hasAsymmetry) {
    profile = 'sawtooth_or_asym';
  } else if (isDominantlyStepped) {
    profile = 'stepped_crown';
  } else if (isMansard || isClerestoryMonitor) {
    profile = 'mansard_or_clerestory';
  } else if (slopedTris >= 4 && slopedArea >= 0.06 && roofRise >= 0.035) {
    profile = 'pitched_gable_or_hip';
  } else if (hasSteppedPlateaus) {
    profile = 'stepped_crown';
  }

  const signature = `${profile}:r${Math.round(roofRise * 20)}:p${pitchBuckets.size}:g${glassRoofTris > 2 ? 1 : 0}:y${plateauYs.size}`;
  return {
    profile,
    signature,
    roofRise,
    maxY,
    slopedTris,
    flatUpTris,
    glassRoofTris,
    pitchBucketCount: pitchBuckets.size,
    plateauCount: plateauYs.size,
    hasAsymmetry,
  };
}

/**
 * Estimates the building's main structural eave height (top of main wall faces) from vertical wall triangles.
 */
export function estimateMainWallTopY(
  bats: GeoBatch[],
  tx: number,
  ty: number,
  w: number,
  h: number,
  y0: number
): number {
  let maxWallY = 0;
  const wideWalls: Array<{ triMinY: number; triMaxY: number; minX: number; maxX: number; minZ: number; maxZ: number }> = [];
  const deckAreas = new Map<number, number>();
  const slopedTris: Array<{ triMinY: number; triMaxY: number; horizArea: number; cx: number; cz: number }> = [];
  for (const bat of bats) {
    const p = bat.pos;
    const n = bat.nor;
    for (let i = 0; i < p.length; i += 9) {
      const cx = (p[i] + p[i + 3] + p[i + 6]) / 3;
      const cy = (p[i + 1] + p[i + 4] + p[i + 7]) / 3 - y0;
      const cz = (p[i + 2] + p[i + 5] + p[i + 8]) / 3;
      if (cx < tx || cx > tx + w || cz < ty || cz > ty + h) continue;
      const ys = [p[i + 1] - y0, p[i + 4] - y0, p[i + 7] - y0];
      const triMinY = Math.min(ys[0], ys[1], ys[2]);
      const triMaxY = Math.max(ys[0], ys[1], ys[2]);
      const ny = n[i + 1];
      const ax = p[i + 3] - p[i];
      const ay = p[i + 4] - p[i + 1];
      const az = p[i + 5] - p[i + 2];
      const bx = p[i + 6] - p[i];
      const by = p[i + 7] - p[i + 1];
      const bz = p[i + 8] - p[i + 2];
      const area = 0.5 * Math.hypot(ay * bz - az * by, az * bx - ax * bz, ax * by - ay * bx);
      if (ny > 0.96 && cy > 0.05) {
        const yBin = Math.round(cy * 200) / 200;
        deckAreas.set(yBin, (deckAreas.get(yBin) ?? 0) + area);
      }
      if (ny > 0.15 && ny < 0.96 && triMinY > 0.09 && area > 0.002) {
        slopedTris.push({ triMinY, triMaxY, horizArea: area * ny, cx, cz });
      }
      if (Math.abs(ny) > 0.25) continue;
      const dy = triMaxY - triMinY;
      if (dy < 0.05) continue;
      // Require a horizontal top edge (>= 2 vertices near triMaxY) so pointed gable walls don't inflate eave height
      const atTop = ys.filter((yv) => triMaxY - yv < 0.005).length;
      if (atTop >= 2) {
        if (triMaxY > maxWallY) maxWallY = triMaxY;
        const effWidth = (2 * area) / Math.max(0.01, dy);
        if (dy >= 0.105 && effWidth >= 0.075) {
          wideWalls.push({
            triMinY,
            triMaxY,
            minX: Math.min(p[i], p[i + 3], p[i + 6]),
            maxX: Math.max(p[i], p[i + 3], p[i + 6]),
            minZ: Math.min(p[i + 2], p[i + 5], p[i + 8]),
            maxZ: Math.max(p[i + 2], p[i + 5], p[i + 8]),
          });
        }
      }
    }
  }
  let maxDeckArea = 0;
  for (const a of deckAreas.values()) {
    if (a > maxDeckArea) maxDeckArea = a;
  }
  const deckNear = (y: number): number => {
    let total = 0;
    for (const [yBin, a] of deckAreas) {
      if (Math.abs(yBin - y) <= 0.025) total += a;
    }
    return total;
  };
  const hasDeckNear = (y: number): boolean => deckNear(y) >= Math.max(0.06 * w * h, maxDeckArea * 0.2);
  let maxWideWallY = 0;
  let maxSupportedWallY = 0;
  for (const ww of wideWalls) {
    if (ww.triMaxY > maxWideWallY) maxWideWallY = ww.triMaxY;
    if (ww.triMaxY > maxSupportedWallY && hasDeckNear(ww.triMaxY)) maxSupportedWallY = ww.triMaxY;
  }
  const wallTop =
    maxSupportedWallY > 0
      ? maxSupportedWallY
      : maxWideWallY > 0
        ? maxWideWallY
        : maxWallY;

  // Cluster sloped surfaces into elevation bands; ignore cantilevered wall awnings/canopies below roof decks
  const bands: Array<{ minY: number; maxY: number; horizArea: number; tris: typeof slopedTris }> = [];
  for (const st of [...slopedTris].sort((a, b) => a.triMinY - b.triMinY)) {
    const last = bands[bands.length - 1];
    if (last && st.triMinY - last.minY <= 0.025) {
      last.maxY = Math.max(last.maxY, st.triMaxY);
      last.horizArea += st.horizArea;
      last.tris.push(st);
    } else {
      bands.push({ minY: st.triMinY, maxY: st.triMaxY, horizArea: st.horizArea, tris: [st] });
    }
  }
  const minRoofBound = Math.max(0.1, wallTop * 0.52);
  let minSlopedRoofY = Infinity;
  for (const band of bands) {
    if (band.minY <= minRoofBound || band.minY >= wallTop) continue;
    const cappedByDeck = deckNear(band.maxY) >= Math.max(0.04 * w * h, maxDeckArea * 0.15);
    if (!cappedByDeck) {
      if (band.horizArea < 0.10 * w * h) continue;
      let upMinX = Infinity, upMaxX = -Infinity, upMinZ = Infinity, upMaxZ = -Infinity;
      for (const ww of wideWalls) {
        if (ww.triMaxY >= wallTop - 0.025 && ww.triMinY <= band.maxY + 0.02 && ww.triMaxY > band.maxY + 0.02) {
          if (ww.minX < upMinX) upMinX = ww.minX;
          if (ww.maxX > upMaxX) upMaxX = ww.maxX;
          if (ww.minZ < upMinZ) upMinZ = ww.minZ;
          if (ww.maxZ > upMaxZ) upMaxZ = ww.maxZ;
        }
      }
      if (upMinX < upMaxX && upMinZ < upMaxZ) {
        const insideArea = band.tris.reduce(
          (acc, t) => acc + (t.cx >= upMinX - 0.002 && t.cx <= upMaxX + 0.002 && t.cz >= upMinZ - 0.002 && t.cz <= upMaxZ + 0.002 ? t.horizArea : 0),
          0
        );
        const hasWingWall = wideWalls.some((ww) => Math.abs(ww.triMaxY - band.minY) <= 0.025);
        if (insideArea < 0.04 * w * h && !hasWingWall) continue;
      }
    }
    if (band.minY < minSlopedRoofY) minSlopedRoofY = band.minY;
  }
  if (minSlopedRoofY < Infinity && minSlopedRoofY < wallTop) {
    return minSlopedRoofY;
  }
  return wallTop;
}

export interface SideWallArticulation {
  baseWallCoord: number;
  protrudingTris: number;
  wallProtrudingTris: number;
  maxProtrusion: number;
  groundEmissiveVerts: number;
  outwardNormalFraction: number;
  protrudingOutsideLot: number;
}

/**
 * Measures facade articulation and outward-normal validity on a given local side (`0=+v, 1=+u, 2=-v, 3=-u`).
 */
export function analyzeSideWall(
  bats: { s: GeoBatch; e: GeoBatch; g: GeoBatch; m: GeoBatch },
  tx: number,
  ty: number,
  w: number,
  h: number,
  y0: number,
  rot: number,
  sideDir: 0 | 1 | 2 | 3
): SideWallArticulation {
  const r = ((rot % 4) + 4) % 4;
  const V = [
    [0, 1],
    [1, 0],
    [0, -1],
    [-1, 0],
  ][r];
  const U = [
    [1, 0],
    [0, -1],
    [-1, 0],
    [0, 1],
  ][r];
  const cx = tx + w / 2;
  const cz = ty + h / 2;
  const odd = (r & 1) === 1;
  const hu = odd ? h / 2 : w / 2;
  const hv = odd ? w / 2 : h / 2;
  const maxExt = sideDir === 1 || sideDir === 3 ? hu : hv;

  // Local normal direction of the chosen side
  const sideNu = sideDir === 1 ? 1 : sideDir === 3 ? -1 : 0;
  const sideNv = sideDir === 0 ? 1 : sideDir === 2 ? -1 : 0;
  const sideWx = sideNu * U[0] + sideNv * V[0];
  const sideWz = sideNu * U[1] + sideNv * V[1];

  const toLocal = (wx: number, wz: number): [number, number] => {
    const dx = wx - cx;
    const dz = wz - cz;
    return [dx * U[0] + dz * U[1], dx * V[0] + dz * V[1]];
  };
  const coordAlongSide = (u: number, v: number): number => u * sideNu + v * sideNv;
  const spanCoord = (u: number, v: number): number => (sideNu !== 0 ? v : u);
  const spanLimit = sideNu !== 0 ? hv : hu;

  // 1. Find primary vertical wall plane along this side (area-weighted, wall triangles with height >= 0.06 facing sideDir)
  let baseWallCoord = 0;
  let maxWallArea = 0;
  const wallCoords: Array<{ d: number; area: number }> = [];
  for (const bat of [bats.s, bats.g]) {
    const p = bat.pos;
    const n = bat.nor;
    for (let i = 0; i < p.length; i += 9) {
      const dotSide = n[i] * sideWx + n[i + 2] * sideWz;
      if (dotSide < 0.85 || Math.abs(n[i + 1]) > 0.25) continue;
      const minY = Math.min(p[i + 1], p[i + 4], p[i + 7]) - y0;
      const maxY = Math.max(p[i + 1], p[i + 4], p[i + 7]) - y0;
      if (maxY - minY < 0.06 || maxY < 0.08) continue;
      const [lu, lv] = toLocal((p[i] + p[i + 3] + p[i + 6]) / 3, (p[i + 2] + p[i + 5] + p[i + 8]) / 3);
      if (Math.abs(spanCoord(lu, lv)) > spanLimit * 0.92) continue;
      const d = coordAlongSide(lu, lv);
      if (d > maxExt * 0.65) {
        const ax = p[i + 3] - p[i], ay = p[i + 4] - p[i + 1], az = p[i + 5] - p[i + 2];
        const bx = p[i + 6] - p[i], by = p[i + 7] - p[i + 1], bz = p[i + 8] - p[i + 2];
        const area = 0.5 * Math.hypot(ay * bz - az * by, az * bx - ax * bz, ax * by - ay * bx);
        wallCoords.push({ d, area });
      }
    }
  }
  if (wallCoords.length > 0) {
    // Pick the outermost structural wall plane with substantial area (>= 25% of max plane area)
    // so recessed upper setbacks or tiny trim faces never masquerade as the main exterior wall
    const areas = new Map<number, number>();
    for (const c of wallCoords) {
      const q = Math.round(c.d * 200) / 200;
      const tot = (areas.get(q) ?? 0) + c.area;
      areas.set(q, tot);
      if (tot > maxWallArea) maxWallArea = tot;
    }
    let outermost = 0;
    for (const [q, tot] of areas.entries()) {
      if (tot >= maxWallArea * 0.25 && q > outermost) outermost = q;
    }
    baseWallCoord = outermost;
  }
  if (baseWallCoord === 0) baseWallCoord = Math.max(0.15, maxExt - 0.08);
  const wallTopEst = estimateMainWallTopY([bats.s, bats.e, bats.g, bats.m], tx, ty, w, h, y0);

  // 2. Count facade attachments protruding past baseWallCoord + 0.0025 (excluding ground pad y <= 0.015)
  let protrudingTris = 0;
  let wallProtrudingTris = 0;
  let maxProtrusion = 0;
  let groundEmissiveVerts = 0;
  let protrudingOutsideLot = 0;
  const candidateNormals: Array<{ dMin: number; dotOut: number; valid: boolean; alwaysCheck: boolean }> = [];

  for (const bat of [bats.s, bats.e, bats.g, bats.m]) {
    const p = bat.pos;
    const n = bat.nor;
    for (let i = 0; i < p.length; i += 9) {
      const cy = (p[i + 1] + p[i + 4] + p[i + 7]) / 3 - y0;
      if (cy < 0.015) continue;
      const l0 = toLocal(p[i], p[i + 2]);
      const l1 = toLocal(p[i + 3], p[i + 5]);
      const l2 = toLocal(p[i + 6], p[i + 8]);
      const d0 = coordAlongSide(l0[0], l0[1]);
      const d1 = coordAlongSide(l1[0], l1[1]);
      const d2 = coordAlongSide(l2[0], l2[1]);
      const dMax = Math.max(d0, d1, d2);
      const dMin = Math.min(d0, d1, d2);
      const dAvg = (d0 + d1 + d2) / 3;
      const spAvg = (spanCoord(l0[0], l0[1]) + spanCoord(l1[0], l1[1]) + spanCoord(l2[0], l2[1])) / 3;
      if (Math.abs(spAvg) > spanLimit + 0.02) continue;

      if (dMax > baseWallCoord + 0.0025 && dAvg > baseWallCoord - 0.02) {
        protrudingTris++;
        if (wallTopEst <= 0.05 || cy < wallTopEst - 0.005) wallProtrudingTris++;
        const prot = dMax - baseWallCoord;
        if (prot > maxProtrusion) maxProtrusion = prot;
        if (dMax > maxExt + 0.02) protrudingOutsideLot++;
        if (dMin > baseWallCoord + 0.002) {
          const dotOut = n[i] * sideWx + n[i + 2] * sideWz;
          const ny = n[i + 1];
          if (Math.abs(dotOut) > 0.5 && Math.abs(ny) < 0.5) {
            candidateNormals.push({ dMin, dotOut, valid: dotOut > 0.5, alwaysCheck: false });
          } else if (Math.abs(ny) >= 0.15 && Math.abs(ny) < 0.98) {
            // Catch inverted sloped awnings/roofs pointing downward AND inward into the wall (e.g. ny < -0.15 && dotOut < -0.05)
            if (ny < -0.15 && dotOut < -0.05) {
              candidateNormals.push({ dMin, dotOut, valid: false, alwaysCheck: true });
            } else if (ny > 0.15 && dotOut > 0.05) {
              candidateNormals.push({ dMin, dotOut, valid: true, alwaysCheck: true });
            }
          }
        }
      }

      if (bat === bats.e && cy >= 0.015 && cy <= 0.25 && dMax >= baseWallCoord - 0.003) {
        const dotOut = n[i] * sideWx + n[i + 2] * sideWz;
        if (dotOut > 0.5) {
          for (let k = 0; k < 3; k++) {
            const eVal = bat.emis[i / 3 + k] ?? 0;
            if (eVal >= 0.9) groundEmissiveVerts++;
          }
        }
      }
    }
  }

  let outwardValid = 0;
  let outwardTotal = 0;
  const outerThresh = baseWallCoord + Math.max(0.002, maxProtrusion * 0.65);
  for (const c of candidateNormals) {
    if (c.alwaysCheck || c.dMin >= outerThresh) {
      outwardTotal++;
      if (c.valid) outwardValid++;
    }
  }

  return {
    baseWallCoord,
    protrudingTris,
    wallProtrudingTris,
    maxProtrusion,
    groundEmissiveVerts,
    outwardNormalFraction: outwardTotal > 0 ? outwardValid / outwardTotal : 1,
    protrudingOutsideLot,
  };
}

export interface RooftopLifeInfo {
  propTris: number;
  protruding3dTris: number;
  emissiveLitTris: number;
  emissiveHighTris: number;
  hasGreenery: boolean;
  hasSolarOrGlass: boolean;
  hasMetalOrMechanical: boolean;
  hasWarmWoodOrTerrace: boolean;
}

export function analyzeRooftopProps(
  bats: { s: GeoBatch; e: GeoBatch; g: GeoBatch; m: GeoBatch },
  tx: number,
  ty: number,
  w: number,
  h: number,
  y0: number,
  roofDeckY: number
): RooftopLifeInfo {
  let propTris = 0;
  let protruding3dTris = 0;
  let emissiveLitTris = 0;
  let emissiveHighTris = 0;
  let hasGreenery = false;
  let hasSolarOrGlass = false;
  let hasMetalOrMechanical = false;
  let hasWarmWoodOrTerrace = false;

  // Exclude outer parapet margin (~0.075 from lot bounds) so parapet walls aren't counted as rooftop props
  const xMin = tx + 0.075;
  const xMax = tx + w - 0.075;
  const zMin = ty + 0.075;
  const zMax = ty + h - 0.075;
  const innerArea = Math.max(0.04, (w - 0.15) * (h - 0.15));

  const list: Array<{ bat: GeoBatch; kind: 's' | 'e' | 'g' | 'm' }> = [
    { bat: bats.s, kind: 's' },
    { bat: bats.e, kind: 'e' },
    { bat: bats.g, kind: 'g' },
    { bat: bats.m, kind: 'm' },
  ];

  for (const { bat, kind } of list) {
    const p = bat.pos;
    const c = bat.col;
    for (let i = 0; i < p.length; i += 9) {
      const cx = (p[i] + p[i + 3] + p[i + 6]) / 3;
      const cy = (p[i + 1] + p[i + 4] + p[i + 7]) / 3 - y0;
      const cz = (p[i + 2] + p[i + 5] + p[i + 8]) / 3;
      if (cy <= roofDeckY) continue;
      if (cx < xMin || cx > xMax || cz < zMin || cz > zMax) continue;

      const minY = Math.min(p[i + 1], p[i + 4], p[i + 7]) - y0;
      const maxY = Math.max(p[i + 1], p[i + 4], p[i + 7]) - y0;
      const is3D = maxY - minY >= 0.004;
      const ax = p[i + 3] - p[i];
      const ay = p[i + 4] - p[i + 1];
      const az = p[i + 5] - p[i + 2];
      const bx = p[i + 6] - p[i];
      const by = p[i + 7] - p[i + 1];
      const bz = p[i + 8] - p[i + 2];
      const area = 0.5 * Math.hypot(ay * bz - az * by, az * bx - ax * bz, ax * by - ay * bx);
      const isBoundedPatch = area < innerArea * 0.42 && cy > roofDeckY + 0.003;

      // Require actual 3D protruding rooftop prop geometry or bounded detail patches above the main roof slab
      if (!is3D && !isBoundedPatch && kind === 's') continue;
      propTris++;
      if (is3D) protruding3dTris++;

      const r = c[i];
      const g = c[i + 1];
      const b = c[i + 2];
      if (g > r + 0.04 && g > b + 0.04) hasGreenery = true;
      if (kind === 'g' || (b > r + 0.03 && r < 0.35 && g < 0.45)) hasSolarOrGlass = true;
      if (kind === 'm' || (is3D && Math.abs(r - g) < 0.04 && Math.abs(g - b) < 0.04 && r > 0.3 && r < 0.85)) {
        hasMetalOrMechanical = true;
      }
      if (is3D && r > g + 0.04 && g > b + 0.04 && r > 0.35) hasWarmWoodOrTerrace = true;

      if (kind === 'e') {
        const eVal = Math.max(bat.emis[i / 3] ?? 0, bat.emis[i / 3 + 1] ?? 0, bat.emis[i / 3 + 2] ?? 0);
        if (eVal > 0.01) emissiveLitTris++;
        if (eVal >= 0.9) emissiveHighTris++;
      }
    }
  }

  return {
    propTris,
    protruding3dTris,
    emissiveLitTris,
    emissiveHighTris,
    hasGreenery,
    hasSolarOrGlass,
    hasMetalOrMechanical,
    hasWarmWoodOrTerrace,
  };
}

export interface RoadSidewalkPropInfo {
  sidewalkPropTris: number;
  sidewalkFurnitureTris: number;
  carriagewayObstructionTris: number;
  emissiveTris: number;
  highEmissiveTris: number;
}

export function analyzeRoadTileProps(
  batches: ChunkBatches,
  tx: number,
  ty: number,
  y0: number,
  kRoad: number,
  sidewalkH: number,
  axis: 'NS' | 'EW',
  centerReservedHalfW = 0.085,
  kerbMargin = 0.04,
  allowStreetKerbCars = false
): RoadSidewalkPropInfo {
  let sidewalkPropTris = 0;
  let sidewalkFurnitureTris = 0;
  let carriagewayObstructionTris = 0;
  let emissiveTris = 0;
  let highEmissiveTris = 0;

  // Identify streetlamp emissive heads and tall street trees in this tile so sidewalkFurnitureTris excludes them
  const lampPts: Array<[number, number]> = [];
  const ep = batches.emissive.pos;
  for (let i = 0; i < ep.length; i += 9) {
    const cx = (ep[i] + ep[i + 3] + ep[i + 6]) / 3;
    const cy = (ep[i + 1] + ep[i + 4] + ep[i + 7]) / 3 - y0;
    const cz = (ep[i + 2] + ep[i + 5] + ep[i + 8]) / 3;
    if (cx >= tx - 0.01 && cx <= tx + 1.01 && cz >= ty - 0.01 && cz <= ty + 1.01 && cy > sidewalkH + 0.10) {
      lampPts.push([cx, cz]);
    }
  }
  const treePts: Array<[number, number]> = [];
  const sp = batches.solid.pos;
  for (let i = 0; i < sp.length; i += 9) {
    const cx = (sp[i] + sp[i + 3] + sp[i + 6]) / 3;
    const cz = (sp[i + 2] + sp[i + 5] + sp[i + 8]) / 3;
    const maxY = Math.max(sp[i + 1], sp[i + 4], sp[i + 7]) - y0;
    if (cx >= tx - 0.01 && cx <= tx + 1.01 && cz >= ty - 0.01 && cz <= ty + 1.01 && maxY > sidewalkH + 0.16) {
      treePts.push([cx, cz]);
    }
  }
  const nearAny = (pts: Array<[number, number]>, x: number, z: number, r: number): boolean => {
    for (const [px, pz] of pts) {
      if (Math.hypot(x - px, z - pz) <= r) return true;
    }
    return false;
  };

  for (const bat of [batches.solid, batches.emissive, batches.glass, batches.metal]) {
    const p = bat.pos;
    for (let i = 0; i < p.length; i += 9) {
      const cx = (p[i] + p[i + 3] + p[i + 6]) / 3;
      const cy = (p[i + 1] + p[i + 4] + p[i + 7]) / 3 - y0;
      const cz = (p[i + 2] + p[i + 5] + p[i + 8]) / 3;
      if (cx < tx - 0.01 || cx > tx + 1.01 || cz < ty - 0.01 || cz > ty + 1.01) continue;

      const lateral = Math.abs(axis === 'NS' ? cx - (tx + 0.5) : cz - (ty + 0.5));
      const minY = Math.min(p[i + 1], p[i + 4], p[i + 7]) - y0;
      const maxY = Math.max(p[i + 1], p[i + 4], p[i + 7]) - y0;

      // All sidewalk props (including lamps & trees)
      if (lateral >= kRoad - 0.008 && cy > sidewalkH + 0.002) {
        sidewalkPropTris++;
      }
      // Low sidewalk street furniture (benches, planters, café tables, bike racks, kiosks, bins, bollards),
      // excluding tall trees, catenary poles/wires, and streetlamp plinths/poles/heads
      if (
        bat !== batches.emissive &&
        lateral >= kRoad - 0.008 &&
        cy > sidewalkH + 0.002 &&
        maxY <= sidewalkH + 0.14 &&
        !nearAny(lampPts, cx, cz, 0.04) &&
        !nearAny(treePts, cx, cz, 0.065)
      ) {
        sidewalkFurnitureTris++;
      }

      // Check ground-level obstructions across solid/metal/glass/emissive on active driving lanes
      // (excluding flat decals/markings, median/transit bed, overhead foliage/wires, and optional street kerbside parked cars)
      const isStreetKerbCar = allowStreetKerbCars && bat === batches.solid && lateral >= kRoad - 0.095;
      if (
        !isStreetKerbCar &&
        maxY - minY >= 0.008 &&
        lateral > centerReservedHalfW &&
        lateral < kRoad - kerbMargin &&
        minY >= 0.005 &&
        minY <= 0.055
      ) {
        carriagewayObstructionTris++;
      }

      if (bat === batches.emissive) {
        const eVal = Math.max(bat.emis[i / 3] ?? 0, bat.emis[i / 3 + 1] ?? 0, bat.emis[i / 3 + 2] ?? 0);
        if (eVal > 0.005) emissiveTris++;
        if (eVal >= 0.9) highEmissiveTris++;
      }
    }
  }

  return { sidewalkPropTris, sidewalkFurnitureTris, carriagewayObstructionTris, emissiveTris, highEmissiveTris };
}

export interface EmissiveShaderAnalysis {
  hasWinOffCall: boolean;
  winOffCall: string;
  scheduleBlock: string;
  usesRawWPosY: boolean;
  hqLine: string;
  hqHasSpatialWPos: boolean;
}

function stripGlslComments(code: string): string {
  return code.replace(/\/\/[^\n]*/g, '').replace(/\/\*[\s\S]*?\*\//g, '');
}

/**
 * Parses the runtime `patchEmissive` block (strictly after `WIN_SCHEDULE_GLSL` / `totalEmissiveRadiance`)
 * so regexes inspect actual call sites & temporary variables (including pre-`if` / outer-`if` aliases)
 * rather than the GLSL function declaration.
 */
export function analyzeEmissiveScheduleShader(fragmentShader: string): EmissiveShaderAnalysis {
  const startIdx = fragmentShader.indexOf('vec3 totalEmissiveRadiance = emissive;');
  const rawRuntime = startIdx >= 0 ? fragmentShader.slice(startIdx) : fragmentShader;
  const runtime = stripGlslComments(rawRuntime);
  const winOffMatch = runtime.match(/winOffFrac\s*\([^;]+;/);
  const winOffCall = winOffMatch?.[0] ?? '';
  const hasWinOffCall = winOffCall.length > 0;

  const scheduleBlock =
    hasWinOffCall && winOffMatch?.index !== undefined
      ? runtime.slice(0, winOffMatch.index + winOffCall.length)
      : '';
  const usesRawWPosY = /\bvWPos\.(?:[xz]*y)\b|\bvWPos\s*\[\s*1\s*\]/.test(scheduleBlock);

  const hqLine = runtime.match(/vec2\s+hq\s*=[^;]+;/)?.[0] ?? '';
  const hqHasSpatialWPos =
    /vWPos/.test(hqLine) &&
    !/vWPos(?:\.[xyz]+)?\s*\*\s*0+(?:\.0+)?\b/.test(hqLine) &&
    !/\b0+(?:\.0+)?\s*\*\s*vWPos/.test(hqLine);

  return {
    hasWinOffCall,
    winOffCall,
    scheduleBlock,
    usesRawWPosY,
    hqLine,
    hqHasSpatialWPos,
  };
}

function extractEnclosingIfConditions(preWin: string): string[] {
  const blockStack: Array<{ depth: number; cond: string | null; chainOr: string | null; isIfBranch: boolean }> = [];
  let braceDepth = 0;
  let pendingIf: { cond: string; chainOr: string; depth: number } | null = null;
  let pendingElse = false;
  let lastClosedIfChainOr: string | null = null;

  const isIdentChar = (ch: string | undefined): boolean => Boolean(ch && /[A-Za-z0-9_]/.test(ch));

  let i = 0;
  while (i < preWin.length) {
    const ch = preWin[i];
    if (/\s/.test(ch)) {
      i++;
      continue;
    }

    if (
      preWin.startsWith('else', i) &&
      !isIdentChar(preWin[i - 1]) &&
      !isIdentChar(preWin[i + 4])
    ) {
      pendingElse = true;
      i += 4;
      continue;
    }

    if (
      preWin.startsWith('if', i) &&
      !isIdentChar(preWin[i - 1]) &&
      !isIdentChar(preWin[i + 2])
    ) {
      let j = i + 2;
      while (j < preWin.length && /\s/.test(preWin[j])) j++;
      if (preWin[j] === '(') {
        let pDepth = 0;
        const condStart = j + 1;
        while (j < preWin.length) {
          if (preWin[j] === '(') pDepth++;
          else if (preWin[j] === ')') {
            pDepth--;
            if (pDepth === 0) break;
          }
          j++;
        }
        const rawCond = preWin.slice(condStart, j).trim();
        let cond = rawCond;
        let chainOr = rawCond;
        if (pendingElse && lastClosedIfChainOr) {
          cond = `!(${lastClosedIfChainOr}) && (${rawCond})`;
          chainOr = `(${lastClosedIfChainOr}) || (${rawCond})`;
        }
        pendingElse = false;
        lastClosedIfChainOr = null;
        pendingIf = { cond, chainOr, depth: braceDepth };
        i = j + 1;
        continue;
      }
    }

    if (ch === '{') {
      braceDepth++;
      if (pendingIf) {
        blockStack.push({
          depth: braceDepth,
          cond: pendingIf.cond,
          chainOr: pendingIf.chainOr,
          isIfBranch: true,
        });
        pendingIf = null;
        lastClosedIfChainOr = null;
      } else if (pendingElse) {
        const neg = lastClosedIfChainOr ? `!(${lastClosedIfChainOr})` : null;
        blockStack.push({ depth: braceDepth, cond: neg, chainOr: null, isIfBranch: false });
        pendingElse = false;
        lastClosedIfChainOr = null;
      } else {
        blockStack.push({ depth: braceDepth, cond: null, chainOr: null, isIfBranch: false });
        lastClosedIfChainOr = null;
      }
      i++;
      continue;
    }

    if (ch === '}') {
      if (blockStack.length > 0 && blockStack[blockStack.length - 1].depth === braceDepth) {
        const popped = blockStack.pop()!;
        lastClosedIfChainOr = popped.isIfBranch ? popped.chainOr : null;
      } else {
        lastClosedIfChainOr = null;
      }
      braceDepth = Math.max(0, braceDepth - 1);
      pendingIf = null;
      pendingElse = false;
      i++;
      continue;
    }

    if (ch === ';') {
      if (pendingIf && pendingIf.depth === braceDepth) {
        lastClosedIfChainOr = pendingIf.chainOr;
        pendingIf = null;
      } else {
        lastClosedIfChainOr = null;
      }
      pendingElse = false;
      i++;
      continue;
    }

    // Any other token cancels `lastClosedIfChainOr` unless we're inside a single-statement `pendingElse`
    if (!pendingElse) {
      lastClosedIfChainOr = null;
    }
    i++;
  }

  const conds: string[] = [];
  for (const b of blockStack) {
    if (b.cond) conds.push(b.cond);
  }
  if (pendingIf) conds.push(pendingIf.cond);
  if (pendingElse && lastClosedIfChainOr) conds.push(`!(${lastClosedIfChainOr})`);
  return conds;
}

interface GlslVal {
  known: boolean;
  val: number;
}

function evalGlslExpr(
  expr: string,
  vE: number,
  bindings: Map<string, string>,
  visited = new Set<string>()
): GlslVal {
  let pos = 0;
  const skipWs = (): void => {
    while (pos < expr.length && /\s/.test(expr[pos])) pos++;
  };
  const peek = (s: string): boolean => {
    skipWs();
    return expr.startsWith(s, pos);
  };
  const consume = (s: string): boolean => {
    if (peek(s)) {
      pos += s.length;
      return true;
    }
    return false;
  };

  const parseOr = (): GlslVal => {
    let left = parseAnd();
    while (consume('||')) {
      const right = parseAnd();
      if ((left.known && left.val !== 0) || (right.known && right.val !== 0)) {
        left = { known: true, val: 1 };
      } else if (left.known && right.known) {
        left = { known: true, val: 0 };
      } else {
        left = { known: false, val: 1 };
      }
    }
    return left;
  };

  const parseAnd = (): GlslVal => {
    let left = parseCmp();
    while (consume('&&')) {
      const right = parseCmp();
      if ((left.known && left.val === 0) || (right.known && right.val === 0)) {
        left = { known: true, val: 0 };
      } else if (left.known && right.known) {
        left = { known: true, val: 1 };
      } else {
        left = { known: false, val: 1 };
      }
    }
    return left;
  };

  const parseCmp = (): GlslVal => {
    const left = parseAdd();
    skipWs();
    const ops = ['<=', '>=', '==', '!=', '<', '>'] as const;
    for (const op of ops) {
      if (expr.startsWith(op, pos)) {
        pos += op.length;
        const right = parseAdd();
        if (!left.known || !right.known) return { known: false, val: 1 };
        const res =
          op === '<='
            ? left.val <= right.val
            : op === '>='
              ? left.val >= right.val
              : op === '=='
                ? left.val === right.val
                : op === '!='
                  ? left.val !== right.val
                  : op === '<'
                    ? left.val < right.val
                    : left.val > right.val;
        return { known: true, val: res ? 1 : 0 };
      }
    }
    return left;
  };

  const parseAdd = (): GlslVal => {
    let left = parseUnary();
    while (true) {
      skipWs();
      if (expr[pos] === '+' || expr[pos] === '-') {
        const op = expr[pos++];
        const right = parseUnary();
        if (left.known && right.known) {
          left = { known: true, val: op === '+' ? left.val + right.val : left.val - right.val };
        } else {
          left = { known: false, val: 1 };
        }
      } else {
        break;
      }
    }
    return left;
  };

  const parseUnary = (): GlslVal => {
    skipWs();
    if (expr[pos] === '!' && expr[pos + 1] !== '=') {
      pos++;
      const inner = parseUnary();
      return inner.known ? { known: true, val: inner.val === 0 ? 1 : 0 } : { known: false, val: 1 };
    }
    if (expr[pos] === '-') {
      pos++;
      const inner = parseUnary();
      return inner.known ? { known: true, val: -inner.val } : { known: false, val: 1 };
    }
    if (expr[pos] === '+') {
      pos++;
      return parseUnary();
    }
    return parsePrimary();
  };

  const parsePrimary = (): GlslVal => {
    skipWs();
    if (expr[pos] === '(') {
      pos++;
      const inner = parseOr();
      consume(')');
      return inner;
    }
    const numMatch = expr.slice(pos).match(/^(?:[0-9]+(?:\.[0-9]*)?|\.[0-9]+)/);
    if (numMatch) {
      pos += numMatch[0].length;
      return { known: true, val: Number(numMatch[0]) };
    }
    const idMatch = expr.slice(pos).match(/^[A-Za-z_][A-Za-z0-9_]*/);
    if (idMatch) {
      const id = idMatch[0];
      pos += id.length;
      // Consume member accesses or function call args on unknown identifiers
      let hasSuffix = false;
      while (true) {
        skipWs();
        if (expr[pos] === '.') {
          hasSuffix = true;
          pos++;
          const mem = expr.slice(pos).match(/^[A-Za-z_][A-Za-z0-9_]*/);
          if (mem) pos += mem[0].length;
        } else if (expr[pos] === '(') {
          hasSuffix = true;
          let d = 0;
          while (pos < expr.length) {
            if (expr[pos] === '(') d++;
            else if (expr[pos] === ')') {
              d--;
              if (d === 0) {
                pos++;
                break;
              }
            }
            pos++;
          }
        } else if (expr[pos] === '[') {
          hasSuffix = true;
          let d = 0;
          while (pos < expr.length) {
            if (expr[pos] === '[') d++;
            else if (expr[pos] === ']') {
              d--;
              if (d === 0) {
                pos++;
                break;
              }
            }
            pos++;
          }
        } else {
          break;
        }
      }
      if (!hasSuffix) {
        if (id === 'vEmis') return { known: true, val: vE };
        if (id === 'uNight') return { known: true, val: 1.0 };
        if (id === 'true') return { known: true, val: 1 };
        if (id === 'false') return { known: true, val: 0 };
        if (bindings.has(id) && !visited.has(id)) {
          visited.add(id);
          try {
            return evalGlslExpr(bindings.get(id)!, vE, bindings, visited);
          } finally {
            visited.delete(id);
          }
        }
      }
      return { known: false, val: 1 };
    }
    return { known: false, val: 1 };
  };

  return parseOr();
}

/**
 * Checks whether a compiled `patchEmissive` fragmentShader allows an emissive value `vE`
 * to skip the midnight window shutoff schedule (`winOffFrac`), supporting both `aEmis >= 0.9`,
 * single/nested `if (...)` guards, balanced parentheses, `else` branches, and any operand order
 * (e.g. `0.08 < vEmis && vEmis < 0.9` or nested `if (vEmis > 0.08)` inside `if (vEmis < 0.9 && uNight > 0.0)`).
 */
export function isInfraEmissiveProtectedInShader(fragmentShader: string, vE: number): boolean {
  const startIdx = fragmentShader.indexOf('vec3 totalEmissiveRadiance = emissive;');
  const rawRuntime = startIdx >= 0 ? fragmentShader.slice(startIdx) : fragmentShader;
  const runtime = stripGlslComments(rawRuntime);
  const winIdx = runtime.indexOf('winOffFrac');
  if (winIdx < 0) return true;

  const preWin = runtime.slice(0, winIdx);
  const enclosingConds = extractEnclosingIfConditions(preWin);
  if (enclosingConds.length === 0) return false;

  const bindings = new Map<string, string>();
  for (const m of preWin.matchAll(/\b(?:float|bool)\s+([A-Za-z_][A-Za-z0-9_]*)\s*=\s*([^;]+);/g)) {
    bindings.set(m[1], m[2].trim());
  }

  const entersWinOff = enclosingConds.every((cond) => evalGlslExpr(cond, vE, bindings).val !== 0);
  return !entersWinOff;
}

export interface CompiledShaderProbe {
  uniforms: Record<string, { value: unknown }>;
  vertexShader: string;
  fragmentShader: string;
  attributeCount: number;
}

export function compileMaterialShader(mat: THREE.MeshStandardMaterial): CompiledShaderProbe {
  const shader = {
    uniforms: {} as Record<string, { value: unknown }>,
    vertexShader: [
      '#include <common>',
      '#include <beginnormal_vertex>',
      '#include <begin_vertex>',
      '#include <color_vertex>',
    ].join('\n'),
    fragmentShader: [
      '#include <common>',
      '#include <color_fragment>',
      '#include <normal_fragment_maps>',
      'vec3 totalEmissiveRadiance = emissive;',
    ].join('\n'),
  };
  (mat.onBeforeCompile as unknown as (s: typeof shader, r: THREE.WebGLRenderer) => void)(shader, null as never);
  const attributeCount = shader.vertexShader.match(/attribute /g)?.length ?? 0;
  return {
    uniforms: shader.uniforms,
    vertexShader: shader.vertexShader,
    fragmentShader: shader.fragmentShader,
    attributeCount,
  };
}
