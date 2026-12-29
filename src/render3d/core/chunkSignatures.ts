import * as THREE from 'three';
import { getParkDrynessBucket } from '../../sim/budget.ts';
import { getMultiTileSize, isMultiTilePrimary } from '../../sim/constants.ts';
import { cemeteryLotCapacity } from '../../sim/deathcare.ts';
import type { WorldState } from '../../sim/engine.ts';
import { CityDistrict, MAP_SIZE, Tile } from '../../types.ts';
import { damageBucket } from '../buildings/damageTint.ts';
import { effectiveDesignSeed } from '../buildings/designSeed.ts';
import { STREET_RUN_REACH } from '../buildings/kit.ts';
import { NEIGHBOURHOOD_HALO, neighbourhoodSig } from '../buildings/neighbourhoodSig.ts';
import { landfillFillBucket } from '../buildings/utilityPlants.ts';
import type { ChunkBatches } from '../chunkTypes.ts';
import { CHUNK, CHUNKS_PER_SIDE, isWaterTile } from '../coords3d.ts';
import { GeoBatch } from '../geoKit.ts';
import { getBeamMaterial, getFlagMaterial } from '../materials3d.ts';
import { EL_RAIL_PROFILE_RADIUS } from '../roads/elRailProfile.ts';
import { BUOY_LANE_REACH, PORT_STRUCTURES } from '../roads/infraLighting.ts';
import { OVERPASS_INFLUENCE_RADIUS } from '../roads/overpassGeometry.ts';
import { SHORE_HALO, beachRampCorners, isThinBeachEdge, waterBitsHash } from '../terrainField.ts';
import { CHAMFER_REACH } from '../water/shoreLine.ts';
import { REFLECT_RADIUS, tileReflectSpec } from '../water/shoreReflect.ts';

const STR_SIG_MAP = new Map<string, number>();
let nextStrSigId = 1;
function strSigId(s: string): number {
  let id = STR_SIG_MAP.get(s);
  if (id === undefined) {
    id = nextStrSigId++;
    STR_SIG_MAP.set(s, id);
  }
  return id;
}

export function tileSig(t: Tile): number {
  let h = 17;
  h = (Math.imul(h, 31) + strSigId(t.structure)) | 0;
  h = (Math.imul(h, 31) + strSigId(t.terrain)) | 0;
  h = (Math.imul(h, 31) + strSigId(t.zone)) | 0;
  h = (Math.imul(h, 31) + strSigId(t.roadStyle ?? '')) | 0;
  h = (Math.imul(h, 31) + strSigId(t.bridgeKind ?? '')) | 0;
  // Visual equivalence classes for missingUtility, damage, potholed condition, and buildProgress
  const mu =
    t.missingUtility === 'power'
      ? 1
      : t.missingUtility === 'road'
        ? 2
        : t.missingUtility === 'job'
          ? 3
          : t.missingUtility === 'water'
            ? 4
            : 0;
  h = (Math.imul(h, 31) + mu) | 0;
  h = (Math.imul(h, 31) + (t.elevation | 0)) | 0;
  h = (Math.imul(h, 31) + (t.level | 0)) | 0;
  h = (Math.imul(h, 31) + (t.variant | 0)) | 0;
  h = (Math.imul(h, 31) + (t.zoneDensity | 0)) | 0;
  h = (Math.imul(h, 31) + (t.structureEra | 0)) | 0;
  h = (Math.imul(h, 31) + ((t.buildProgress / 10) | 0)) | 0;
  h = (Math.imul(h, 31) + (t.buildProgress >= 100 ? 1 : 0)) | 0;
  h = (Math.imul(h, 31) + ((t.districtId ?? -1) | 0)) | 0;
  h = (Math.imul(h, 31) + ((t.roadDir ?? 9) | 0)) | 0;
  h = (Math.imul(h, 31) + ((t.buildingRot ?? 9) | 0)) | 0;
  h = (Math.imul(h, 31) + ((t.diagEdges ?? 0) | 0)) | 0;
  if (t.curveGeom) {
    const cg = t.curveGeom;
    h = (Math.imul(h, 31) + (Math.round(cg.inPt[0] * 1000) | 0)) | 0;
    h = (Math.imul(h, 31) + (Math.round(cg.inPt[1] * 1000) | 0)) | 0;
    h = (Math.imul(h, 31) + (Math.round(cg.ctrlPt[0] * 1000) | 0)) | 0;
    h = (Math.imul(h, 31) + (Math.round(cg.ctrlPt[1] * 1000) | 0)) | 0;
    h = (Math.imul(h, 31) + (Math.round(cg.outPt[0] * 1000) | 0)) | 0;
    h = (Math.imul(h, 31) + (Math.round(cg.outPt[1] * 1000) | 0)) | 0;
    h = (Math.imul(h, 31) + (Math.round(cg.tIn[0] * 1000) | 0)) | 0;
    h = (Math.imul(h, 31) + (Math.round(cg.tIn[1] * 1000) | 0)) | 0;
    h = (Math.imul(h, 31) + (Math.round(cg.tOut[0] * 1000) | 0)) | 0;
    h = (Math.imul(h, 31) + (Math.round(cg.tOut[1] * 1000) | 0)) | 0;
    h = (Math.imul(h, 31) + ((cg.seq ?? 0) | 0)) | 0;
  }
  if (t.railCurveGeom) {
    const cg = t.railCurveGeom;
    h = (Math.imul(h, 31) + (Math.round(cg.inPt[0] * 1000) | 0)) | 0;
    h = (Math.imul(h, 31) + (Math.round(cg.inPt[1] * 1000) | 0)) | 0;
    h = (Math.imul(h, 31) + (Math.round(cg.ctrlPt[0] * 1000) | 0)) | 0;
    h = (Math.imul(h, 31) + (Math.round(cg.ctrlPt[1] * 1000) | 0)) | 0;
    h = (Math.imul(h, 31) + (Math.round(cg.outPt[0] * 1000) | 0)) | 0;
    h = (Math.imul(h, 31) + (Math.round(cg.outPt[1] * 1000) | 0)) | 0;
    h = (Math.imul(h, 31) + (Math.round(cg.tIn[0] * 1000) | 0)) | 0;
    h = (Math.imul(h, 31) + (Math.round(cg.tIn[1] * 1000) | 0)) | 0;
    h = (Math.imul(h, 31) + (Math.round(cg.tOut[0] * 1000) | 0)) | 0;
    h = (Math.imul(h, 31) + (Math.round(cg.tOut[1] * 1000) | 0)) | 0;
    h = (Math.imul(h, 31) + ((cg.seq ?? 0) | 0)) | 0;
  }
  h = (Math.imul(h, 31) + (t.powered === false ? 0 : t.powered === true ? 2 : 1)) | 0;
  h = (Math.imul(h, 31) + (t.maxHp > 0 && t.hp < t.maxHp * 0.45 ? 1 : 0)) | 0;
  h = (Math.imul(h, 31) + damageBucket(t.hp, t.maxHp)) | 0; // battle scorch: three steps, never raw hp (no rebuild per hit)
  h = (Math.imul(h, 31) + (t.onFire > 0 ? 1 : 0)) | 0;
  h = (Math.imul(h, 31) + (t.plagueTimer > 0 ? 1 : 0)) | 0;
  // Vacant (boarded-up) look: only the set/unset flag, never the drifting blightLevel (that would rebuild chunks every tick).
  h = (Math.imul(h, 31) + (t.vacantSince !== undefined ? 1 : 0)) | 0;
  h = (Math.imul(h, 31) + (t.breached ? 1 : 0)) | 0;
  h = (Math.imul(h, 31) + (t.blockaded ? 1 : 0)) | 0;
  h = (Math.imul(h, 31) + (t.manualStopKind === 'tour_bus' ? 3 : t.manualStopKind === 'tram' ? 2 : t.manualStopKind === 'bus' ? 1 : 0)) | 0;
  h = (Math.imul(h, 31) + ((t.tramRouteMask ?? 0) | 0)) | 0;
  h = (Math.imul(h, 31) + ((t.roadCondition ?? 100) < 60 ? 1 : 0)) | 0;
  h = (Math.imul(h, 31) + (t.waterPipe ? 1 : 0)) | 0;
  h = (Math.imul(h, 31) + strSigId(t.parkStyle ?? '')) | 0;
  h = (Math.imul(h, 31) + strSigId(t.plazaStyle ?? '')) | 0;
  h = (Math.imul(h, 31) + strSigId(t.canalStyle ?? '')) | 0;
  // [feat-budget-emergency]
  if (t.structure === 'park') h = (Math.imul(h, 31) + getParkDrynessBucket(t.ownerCivId)) | 0; // dry parks redraw
  // [/feat-budget-emergency]
  h = (Math.imul(h, 31) + strSigId(t.casinoTheme ?? '')) | 0;
  h = (Math.imul(h, 31) + effectiveDesignSeed(t)) | 0; // a rerolled lot redraws
  h = (Math.imul(h, 31) + ((t.ordLook ?? 0) | 0)) | 0; // ordinance marks: green roofs, toll gantry, neon, heritage lamps
  // a landfill's mound height follows its fill: rebuild the chunk only when the bucketed step changes (utilityPlants.ts)
  if (t.structure === 'landfill') h = (Math.imul(h, 31) + landfillFillBucket(t.landfillFill) + 1) | 0;
  if (t.multiTileOrigin) {
    h = (Math.imul(h, 31) + (t.multiTileOrigin.x | 0)) | 0;
    h = (Math.imul(h, 31) + (t.multiTileOrigin.y | 0)) | 0;
  }
  if (t.multiTileSize) {
    h = (Math.imul(h, 31) + (t.multiTileSize.w | 0)) | 0;
    h = (Math.imul(h, 31) + (t.multiTileSize.h | 0)) | 0;
  }
  // a skybridge span is part of its owner tower's mesh: linking or unlinking must redraw that chunk
  if (t.skybridgeTo) h = (Math.imul(h, 31) + (t.skybridgeTo.y * MAP_SIZE + t.skybridgeTo.x + 1)) | 0;
  if (t.elevatedDeck) {
    const ed = t.elevatedDeck;
    h = (Math.imul(h, 31) + (100 + (ed.kind === 'highway' ? 1 : ed.kind === 'hsr' ? 3 : 2) * 10 + (ed.roadDir ?? 9) + (ed.isRamp ? 50 : 0))) | 0;
    h = (Math.imul(h, 31) + ((ed.rampConnectDir ?? 9) | 0)) | 0;
    h = (Math.imul(h, 31) + ((ed.partnerOffset?.x ?? 0) | 0)) | 0;
    h = (Math.imul(h, 31) + ((ed.partnerOffset?.y ?? 0) | 0)) | 0;
    h = (Math.imul(h, 31) + ((ed.interchangeId ?? -1) | 0)) | 0;
    h = (Math.imul(h, 31) + (ed.rampLen ?? 0) * 3 + (ed.rampStep ?? 0)) | 0;
    if (ed.atGrade) h = (Math.imul(h, 31) + ed.atGrade.y * MAP_SIZE + ed.atGrade.x + (ed.atGrade.stem ?? 0) * 7) | 0;
    if (ed.interchangeKind) h = (Math.imul(h, 31) + strSigId(ed.interchangeKind)) | 0;
    if (ed.diagEdges) h = (Math.imul(h, 31) + (ed.diagEdges | 0)) | 0;
    if (ed.curveGeom) {
      const cg = ed.curveGeom;
      h =
        (Math.imul(h, 31) +
          Math.round(cg.inPt[0] * 100) +
          Math.round(cg.inPt[1] * 100) * 7 +
          Math.round(cg.ctrlPt[0] * 100) * 13 +
          Math.round(cg.ctrlPt[1] * 100) * 19 +
          Math.round(cg.outPt[0] * 100) * 29 +
          Math.round(cg.outPt[1] * 100) * 37) |
        0;
    }
    if (ed.level && ed.level > 1) h = (Math.imul(h, 31) + (ed.level | 0)) | 0;
  }
  if (t.subwayStationRot !== undefined) {
    h = (Math.imul(h, 31) + 700 + (t.subwayStationRot | 0)) | 0;
  }
  if (t.tunnelTube) {
    const tt = t.tunnelTube;
    h =
      (Math.imul(h, 31) +
        (300 +
          (tt.isPortal ? 1 : 0) +
          (tt.portalDir ?? 9) * 3 +
          (tt.kind === 'rail' ? 100 : 0) +
          (tt.axis === 'EW' ? 200 : 0) +
          (tt.boreKind === 'underwater' ? 400 : 0))) |
      0;
    h = (Math.imul(h, 31) + (tt.groupId | 0)) | 0;
    h = (Math.imul(h, 31) + strSigId(tt.roadStyle ?? '')) | 0;
    h = (Math.imul(h, 31) + ((tt.roadDir ?? 9) | 0)) | 0;
  }
  const flags =
    (t.hasBusStop ? 1 : 0) +
    (t.hasSubwayStation ? 2 : 0) +
    (t.drawbridgeOpen ? 4 : 0) +
    (t.hasRailCrossing ? 8 : 0) +
    (t.historic ? 16 : 0) +
    (t.hasOverpass ? 32 : 0) +
    (t.isTunnel ? 64 : 0) +
    (t.viaductHalt ? 128 : 0) +
    (t.sunkenHighway ? 256 : 0) +
    (t.hasBikeLane ? 512 : 0) +
    (t.hasEncampment ? 1024 : 0) +
    (t.hasTourBusStop ? 2048 : 0) +
    (t.underCanal ? 4096 : 0) +
    (t.hasWaterfall ? 8192 : 0) +
    (t.cemeteryConsecrated ? 16384 : 0) +
    (t.cemeteryTransferring ? 32768 : 0) +
    (t.excavated ? 65536 : 0) +
    (t.hasBusLane ? 131072 : 0) +
    (t.noStreetParking ? 262144 : 0) +
    (t.hasStreetTrees ? 524288 : 0) +
    (t.hasWideSidewalks ? 1048576 : 0) +
    (t.hasSoundBarriers ? 2097152 : 0) +
    (t.heavyTrafficBan ? 4194304 : 0);
  h = (Math.imul(h, 31) + flags) | 0;
  h = (Math.imul(h, 31) + strSigId(t.intersectionControl ?? '')) | 0;
  h = (Math.imul(h, 31) + strSigId(t.parkCapStyle ?? '')) | 0;
  h = (Math.imul(h, 31) + strSigId(t.ruinKind ?? '')) | 0;
  if (t.structure === 'cemetery') {
    const cap = cemeteryLotCapacity(t);
    const fillBucket = (t.cemeteryUsed ?? 0) <= 0 ? 0 : Math.min(3, Math.ceil(((t.cemeteryUsed ?? 0) / cap) * 3));
    h = (Math.imul(h, 31) + fillBucket) | 0;
  }
  if (t.structure === 'homeless_shelter' || t.structure === 'crematorium') {
    h = (Math.imul(h, 31) + (t.watered === false ? 0 : 1)) | 0;
  }
  // [feat-hydro-dam] Quantized upland reservoir depth bucket so impounding/draining redraws chunks cleanly.
  const resDepthBucket =
    typeof t.reservoirDepth === 'number' && t.reservoirDepth > 0
      ? Math.min(255, Math.max(1, Math.round(t.reservoirDepth * 20)))
      : 0;
  h = (Math.imul(h, 31) + resDepthBucket) | 0;
  h = (Math.imul(h, 31) + ((t.bridgeGroupId ?? -1) | 0)) | 0;
  h = (Math.imul(h, 31) + ((t.ownerCivId ?? -1) | 0)) | 0;
  return h;
}

/**
 * Tiles outside the window [xs, xe) x [ys, ye) that a chunk's expressway overpasses read.
 */
export function overpassHaloTiles(tiles: Tile[][], xs: number, xe: number, ys: number, ye: number): Array<{ x: number; y: number }> {
  const out: Array<{ x: number; y: number }> = [];
  let seen: Set<number> | null = null;
  const R = OVERPASS_INFLUENCE_RADIUS;
  for (let y = ys; y < ye; y++) {
    const row = tiles[y];
    for (let x = xs; x < xe; x++) {
      if (!row[x].hasOverpass) continue;
      seen ??= new Set<number>();
      for (let yy = Math.max(0, y - R); yy <= Math.min(MAP_SIZE - 1, y + R); yy++) {
        for (let xx = Math.max(0, x - R); xx <= Math.min(MAP_SIZE - 1, x + R); xx++) {
          if (xx >= xs && xx < xe && yy >= ys && yy < ye) continue;
          const k = yy * MAP_SIZE + xx;
          if (seen.has(k)) continue;
          seen.add(k);
          out.push({ x: xx, y: yy });
        }
      }
    }
  }
  return out;
}

/**
 * Tiles outside the window [xs, xe) x [ys, ye) that a chunk's el-rail decks read.
 */
export function elRailHaloTiles(tiles: Tile[][], xs: number, xe: number, ys: number, ye: number): Array<{ x: number; y: number }> {
  const out: Array<{ x: number; y: number }> = [];
  let seen: Set<number> | null = null;
  const R = EL_RAIL_PROFILE_RADIUS + 2;
  for (let y = ys; y < ye; y++) {
    const row = tiles[y];
    for (let x = xs; x < xe; x++) {
      const elKind = row[x].elevatedDeck?.kind;
      if (elKind !== 'el_rail' && elKind !== 'hsr') continue;
      seen ??= new Set<number>();
      for (let yy = Math.max(0, y - R); yy <= Math.min(MAP_SIZE - 1, y + R); yy++) {
        const reach = R - Math.abs(yy - y);
        for (let xx = Math.max(0, x - reach); xx <= Math.min(MAP_SIZE - 1, x + reach); xx++) {
          if (xx >= xs && xx < xe && yy >= ys && yy < ye) continue;
          const k = yy * MAP_SIZE + xx;
          if (seen.has(k)) continue;
          seen.add(k);
          out.push({ x: xx, y: yy });
        }
      }
    }
  }
  return out;
}

/** The parts of a tile the el-rail profile reads: its height, water, and the viaduct standing on it. */
function elRailProfileSig(t: Tile): number {
  const elKind = t.elevatedDeck?.kind;
  const d = elKind === 'el_rail' || elKind === 'hsr' ? t.elevatedDeck : undefined;
  const deck = d ? 1 + (d.isRamp ? 1 + ((d.rampConnectDir ?? 0) << 2) + ((d.rampStep ?? 0) << 6) + ((d.rampLen ?? 0) << 8) : 0) : 0;
  return (t.elevation & 0xf) | (isWaterTile(t) ? 16 : 0) | (deck << 5);
}

const SIG_NON_PAD_STRUCTURES = new Set<string>([
  'none',
  'road',
  'bridge',
  'rail_track',
  'rail_bridge',
  'canal',
  'canal_footbridge',
  'aqueduct',
  'pedestrian_street',
]);

function isBridgeTile(t: Tile | undefined): boolean {
  return Boolean(t && (t.structure === 'bridge' || t.structure === 'rail_bridge' || t.structure === 'drawbridge'));
}

export type DistrictSigMap = ReadonlyMap<number, number>;
const NO_DISTRICT_SIGS: DistrictSigMap = new Map<number, number>();
export function districtSigMap(districts: readonly CityDistrict[] | undefined): DistrictSigMap {
  if (!districts || districts.length === 0) return NO_DISTRICT_SIGS;
  let out: Map<number, number> | null = null;
  for (let i = 0; i < districts.length; i++) {
    const d = districts[i];
    const spec = d.specialization;
    const theme = d.archTheme;
    if ((!spec || spec === 'general') && !theme) continue;
    if (!out) out = new Map<number, number>();
    out.set(d.id, (Math.imul(strSigId(spec ?? 'general'), 31) + strSigId(theme ?? '')) | 0);
  }
  return out ?? NO_DISTRICT_SIGS;
}

let heldChunkSigs: ReadonlyMap<number, number> | null = null;
export function setHeldChunkSigs(sigs: ReadonlyMap<number, number> | null): void {
  heldChunkSigs = sigs;
}

/** True for a water tile and for land within one tile of water: the only tiles a shore cut can depend on. */
export function touchesWater(tiles: Tile[][], x: number, y: number): boolean {
  for (let dy = -1; dy <= 1; dy++) {
    const row = tiles[y + dy];
    if (!row) continue;
    for (let dx = -1; dx <= 1; dx++) if (isWaterTile(row[x + dx])) return true;
  }
  return false;
}

export function computeChunkSignature(tiles: Tile[][], cx: number, cy: number, districtSigs?: DistrictSigMap): number {
  if (heldChunkSigs !== null && heldChunkSigs.size > 0) {
    const frozen = heldChunkSigs.get(cy * CHUNKS_PER_SIDE + cx);
    if (frozen !== undefined) return frozen;
  }
  let h = 7;
  const x0 = cx * CHUNK;
  const x1 = Math.min(MAP_SIZE, (cx + 1) * CHUNK);
  const y0 = cy * CHUNK;
  const y1 = Math.min(MAP_SIZE, (cy + 1) * CHUNK);
  const xs = Math.max(0, x0 - 1);
  const xe = Math.min(MAP_SIZE, (cx + 1) * CHUNK + 1);
  const ys = Math.max(0, y0 - 1);
  const ye = Math.min(MAP_SIZE, (cy + 1) * CHUNK + 1);
  let wMinX = MAP_SIZE;
  let wMaxX = -1;
  let wMinY = MAP_SIZE;
  let wMaxY = -1;
  let seamHighwayTiles: number[] | null = null;
  let bridgeSeeds: number[] | null = null;
  let interchangeOrigins: number[] | null = null;
  let straddlerOrigins: number[] | null = null;

  for (let y = ys; y < ye; y++) {
    const row = tiles[y];
    const inChunkY = y >= y0 && y < y1;
    for (let x = xs; x < xe; x++) {
      const t = row[x];
      h = (Math.imul(h, 16777619) ^ tileSig(t)) | 0;
      if (t.structure === 'highway_interchange') {
        const ox = t.multiTileOrigin?.x ?? x;
        const oy = t.multiTileOrigin?.y ?? y;
        const ok: number = oy * MAP_SIZE + ox;
        if (!interchangeOrigins) interchangeOrigins = [];
        if (!interchangeOrigins.includes(ok)) interchangeOrigins.push(ok);
      }
      if (inChunkY && x >= x0 && x < x1) {
        if (isWaterTile(t) || ((t.structure === 'canal' || t.structure === 'canal_footbridge') && t.elevation === 0)) {
          if (x < wMinX) wMinX = x;
          if (x > wMaxX) wMaxX = x;
          if (y < wMinY) wMinY = y;
          if (y > wMaxY) wMaxY = y;
        }
        if (isBridgeTile(t)) {
          if (!bridgeSeeds) bridgeSeeds = [];
          bridgeSeeds.push(y * MAP_SIZE + x);
        }
        const mo = t.multiTileOrigin;
        if (mo && (mo.x < x0 || mo.x >= x1 || mo.y < y0 || mo.y >= y1)) {
          const mk = mo.y * MAP_SIZE + mo.x;
          if (!straddlerOrigins) straddlerOrigins = [];
          if (!straddlerOrigins.includes(mk)) straddlerOrigins.push(mk);
        }
        if (
          t.elevatedDeck?.kind === 'highway' &&
          (x <= x0 + 1 || x >= x1 - 2 || y <= y0 + 1 || y >= y1 - 2)
        ) {
          if (!seamHighwayTiles) seamHighwayTiles = [];
          seamHighwayTiles.push(y * MAP_SIZE + x);
        }
      }
    }
  }
  if (districtSigs && districtSigs.size > 0) {
    for (let y = y0; y < y1; y++) {
      const row = tiles[y];
      for (let x = x0; x < x1; x++) {
        const did = row[x].districtId;
        if (did == null) continue;
        const code = districtSigs.get(did);
        if (code === undefined) continue;
        h = (Math.imul(h, 16777619) ^ (y * MAP_SIZE + x)) | 0;
        h = (Math.imul(h, 16777619) ^ code) | 0;
      }
    }
  }
  const border = CHAMFER_REACH;
  const tx0 = Math.max(0, x0 - border);
  const tx1 = Math.min(MAP_SIZE, (cx + 1) * CHUNK + border);
  const ty0 = Math.max(0, y0 - border);
  const ty1 = Math.min(MAP_SIZE, (cy + 1) * CHUNK + border);
  for (let yy = ty0; yy < ty1; yy++) {
    const row = tiles[yy];
    const inY = yy >= ys && yy < ye;
    for (let xx = tx0; xx < tx1; xx++) {
      if (inY && xx >= xs && xx < xe) {
        xx = xe - 1;
        continue;
      }
      const rt = row[xx];
      const isPad = SIG_NON_PAD_STRUCTURES.has(rt.structure) ? 0 : 1;
      const oTile = isPad && rt.multiTileOrigin ? tiles[rt.multiTileOrigin.y]?.[rt.multiTileOrigin.x] : undefined;
      const effElev = (oTile ? oTile.elevation : rt.elevation) & 0xf;
      const wBit = isWaterTile(rt) ? 1 : 0;
      const openW = wBit && rt.structure === 'none' && rt.zone === 'none' && !rt.elevatedDeck ? 1 : 0;
      // Whether the shore cuts treat this ground as natural (isNaturalTile): a zone, road, deck or tunnel on the land beside a
      // step removes the cut, so that has to change the neighbour's signature too. Only ground touching water can be part
      // of a cut, so a road or zone inland (the common edit, on a fast path of its own) leaves the signature alone.
      const built =
        (rt.structure !== 'none' || rt.zone !== 'none' || rt.elevatedDeck || rt.isTunnel || rt.tunnelTube || rt.terrain === 'lava' || rt.terrain === 'scorched') &&
        touchesWater(tiles, xx, yy)
          ? 1
          : 0;
      const v = (built << 7) | (openW << 6) | (effElev << 2) | (isPad << 1) | wBit;
      h = (Math.imul(h, 16777619) ^ ((yy * MAP_SIZE + xx) * 31 + v)) | 0;
    }
  }
  for (let i = 0; i <= CHUNK; i++) {
    const vx = x0 + i, vy = y0 + i;
    const thin =
      (isThinBeachEdge(tiles, vx, y0) ? 1 : 0) | (isThinBeachEdge(tiles, vx, y1) ? 2 : 0) |
      (isThinBeachEdge(tiles, x0, vy) ? 4 : 0) | (isThinBeachEdge(tiles, x1, vy) ? 8 : 0);
    let ramp = 0;
    if (i < CHUNK) {
      ramp =
        beachRampCorners(tiles, vx, y0) | (beachRampCorners(tiles, vx, y1 - 1) << 4) |
        (beachRampCorners(tiles, x0, vy) << 8) | (beachRampCorners(tiles, x1 - 1, vy) << 12);
    }
    if (thin || ramp) h = (Math.imul(h, 16777619) ^ ((i << 20) | (ramp << 4) | thin)) | 0;
  }
  for (let y = y0; y < y1; y++) {
    const row = tiles[y];
    for (let x = x0; x < x1; x++) {
      const t = row[x];
      if (!t.multiTileOrigin || !isMultiTilePrimary(t)) continue;
      const { w, h: lh } = getMultiTileSize(t);
      if (x + w < xe && y + lh < ye) continue;
      for (let yy = y - 1; yy <= y + lh; yy++) {
        for (let xx = x - 1; xx <= x + w; xx++) {
          if ((xx >= xs && xx < xe && yy >= ys && yy < ye) || xx < 0 || yy < 0 || xx >= MAP_SIZE || yy >= MAP_SIZE) continue;
          h = (Math.imul(h, 16777619) ^ tileSig(tiles[yy][xx])) | 0;
        }
      }
    }
  }
  if (straddlerOrigins) {
    for (let i = 0; i < straddlerOrigins.length; i++) {
      const ok: number = straddlerOrigins[i];
      const ox = ok % MAP_SIZE;
      const oy = (ok / MAP_SIZE) | 0;
      const ot = tiles[oy]?.[ox];
      if (!ot) continue;
      const { w: sw, h: sh } = getMultiTileSize(ot);
      for (let yy = Math.max(0, oy - 1); yy <= Math.min(MAP_SIZE - 1, oy + sh); yy++) {
        for (let xx = Math.max(0, ox - 1); xx <= Math.min(MAP_SIZE - 1, ox + sw); xx++) {
          if (xx >= xs && xx < xe && yy >= ys && yy < ye) continue;
          h = (Math.imul(h, 16777619) ^ (yy * MAP_SIZE + xx)) | 0;
          h = (Math.imul(h, 16777619) ^ tileSig(tiles[yy][xx])) | 0;
        }
      }
    }
  }
  if (interchangeOrigins) {
    for (let i = 0; i < interchangeOrigins.length; i++) {
      const ok: number = interchangeOrigins[i];
      const ox = ok % MAP_SIZE;
      const oy = (ok / MAP_SIZE) | 0;
      const ot = tiles[oy]?.[ox];
      const { w, h: ih } = ot ? getMultiTileSize(ot) : { w: 4, h: 4 };
      const ix0 = Math.max(0, ox - 2);
      const ix1 = Math.min(MAP_SIZE - 1, ox + w + 1);
      const iy0 = Math.max(0, oy - 2);
      const iy1 = Math.min(MAP_SIZE - 1, oy + ih + 1);
      for (let yy = iy0; yy <= iy1; yy++) {
        const row = tiles[yy];
        for (let xx = ix0; xx <= ix1; xx++) {
          if (xx >= xs && xx < xe && yy >= ys && yy < ye) continue;
          h = (Math.imul(h, 16777619) ^ (yy * MAP_SIZE + xx)) | 0;
          h = (Math.imul(h, 16777619) ^ tileSig(row[xx])) | 0;
        }
      }
    }
  }
  for (const p of overpassHaloTiles(tiles, xs, xe, ys, ye)) h = (Math.imul(h, 16777619) ^ tileSig(tiles[p.y][p.x])) | 0;
  for (const p of elRailHaloTiles(tiles, xs, xe, ys, ye)) h = (Math.imul(h, 16777619) ^ elRailProfileSig(tiles[p.y][p.x])) | 0;
  if (seamHighwayTiles) {
    const hxMin = Math.max(0, x0 - 2);
    const hxMax = Math.min(MAP_SIZE - 1, (cx + 1) * CHUNK + 1);
    const hyMin = Math.max(0, y0 - 2);
    const hyMax = Math.min(MAP_SIZE - 1, (cy + 1) * CHUNK + 1);
    const seenHwy = new Set<number>();
    for (let i = 0; i < seamHighwayTiles.length; i++) {
      const sp = seamHighwayTiles[i];
      const sx = sp % MAP_SIZE;
      const sy = (sp / MAP_SIZE) | 0;
      const lx0 = Math.max(hxMin, sx - 3);
      const lx1 = Math.min(hxMax, sx + 3);
      const ly0 = Math.max(hyMin, sy - 3);
      const ly1 = Math.min(hyMax, sy + 3);
      for (let yy = ly0; yy <= ly1; yy++) {
        const row = tiles[yy];
        const inY = yy >= ys && yy < ye;
        for (let xx = lx0; xx <= lx1; xx++) {
          if (inY && xx >= xs && xx < xe) continue;
          const pk = yy * MAP_SIZE + xx;
          if (seenHwy.has(pk)) continue;
          seenHwy.add(pk);
          h = (Math.imul(h, 16777619) ^ pk) | 0;
          h = (Math.imul(h, 16777619) ^ tileSig(row[xx])) | 0;
        }
      }
    }
  }
  if (bridgeSeeds) {
    const visited = new Set<number>(bridgeSeeds);
    const extra = new Set<number>();
    for (let qi = 0; qi < bridgeSeeds.length; qi++) {
      const cur = bridgeSeeds[qi];
      const bx = cur % MAP_SIZE;
      const by = (cur / MAP_SIZE) | 0;
      const nx0 = Math.max(0, bx - 2);
      const nx1 = Math.min(MAP_SIZE - 1, bx + 2);
      const ny0 = Math.max(0, by - 2);
      const ny1 = Math.min(MAP_SIZE - 1, by + 2);
      for (let ny = ny0; ny <= ny1; ny++) {
        for (let nx = nx0; nx <= nx1; nx++) {
          if (nx < xs || nx >= xe || ny < ys || ny >= ye) {
            extra.add(ny * MAP_SIZE + nx);
          }
        }
      }
      if (bx > 0 && isBridgeTile(tiles[by][bx - 1]) && !visited.has(cur - 1)) {
        visited.add(cur - 1);
        bridgeSeeds.push(cur - 1);
      }
      if (bx + 1 < MAP_SIZE && isBridgeTile(tiles[by][bx + 1]) && !visited.has(cur + 1)) {
        visited.add(cur + 1);
        bridgeSeeds.push(cur + 1);
      }
      if (by > 0 && isBridgeTile(tiles[by - 1][bx]) && !visited.has(cur - MAP_SIZE)) {
        visited.add(cur - MAP_SIZE);
        bridgeSeeds.push(cur - MAP_SIZE);
      }
      if (by + 1 < MAP_SIZE && isBridgeTile(tiles[by + 1][bx]) && !visited.has(cur + MAP_SIZE)) {
        visited.add(cur + MAP_SIZE);
        bridgeSeeds.push(cur + MAP_SIZE);
      }
    }
    if (extra.size > 0) {
      const sorted = Array.from(extra).sort((a, b) => a - b);
      for (let i = 0; i < sorted.length; i++) {
        const p = sorted[i];
        h = (Math.imul(h, 16777619) ^ p) | 0;
        h = (Math.imul(h, 16777619) ^ tileSig(tiles[(p / MAP_SIZE) | 0][p % MAP_SIZE])) | 0;
      }
    }
  }
  if (wMinX <= wMaxX) {
    const rx0 = Math.max(0, Math.max(x0, wMinX) - REFLECT_RADIUS);
    const rx1 = Math.min(MAP_SIZE, Math.min(x1, wMaxX + 1) + REFLECT_RADIUS);
    const ry0 = Math.max(0, Math.max(y0, wMinY) - REFLECT_RADIUS);
    const ry1 = Math.min(MAP_SIZE, Math.min(y1, wMaxY + 1) + REFLECT_RADIUS);
    if (rx0 < xs || rx1 > xe || ry0 < ys || ry1 > ye) {
      for (let yy = ry0; yy < ry1; yy++) {
        const row = tiles[yy];
        const inY = yy >= ys && yy < ye;
        for (let xx = rx0; xx < rx1; xx++) {
          if (inY && xx >= xs && xx < xe) {
            xx = xe - 1;
            continue;
          }
          const rt = row[xx];
          const spec = tileReflectSpec(rt);
          if (spec) {
            h = (Math.imul(h, 16777619) ^ (yy * MAP_SIZE + xx)) | 0;
            h = (Math.imul(h, 16777619) ^ strSigId(rt.structure)) | 0;
            h = (Math.imul(h, 16777619) ^ (rt.level | 0)) | 0;
            h = (Math.imul(h, 16777619) ^ (rt.powered === false ? 0 : 1)) | 0;
            h = (Math.imul(h, 16777619) ^ strSigId(rt.bridgeKind ?? '')) | 0;
          }
        }
      }
    }
  }
  const wh = waterBitsHash(tiles, x0 - SHORE_HALO, (cx + 1) * CHUNK + SHORE_HALO, y0 - SHORE_HALO, (cy + 1) * CHUNK + SHORE_HALO);
  const nb = neighbourhoodSig(tiles, cx, cy, h);
  return (Math.imul((Math.imul(h, 16777619) ^ wh) | 0, 16777619) ^ nb) | 0;
}

export function tagTerrain(m: THREE.Mesh | null): THREE.Mesh | null {
  if (m) m.userData.terrain = true;
  return m;
}

export function tagLod(m: THREE.Mesh | null, lod: 'near' | 'far'): THREE.Mesh | null {
  if (m) m.userData.lod = lod;
  return m;
}

/** The chunk's light-beam mesh, if it has any: no shadows either way. */
export function beamMesh(batches: ChunkBatches): THREE.Mesh | null {
  return batches.beam?.toMesh(getBeamMaterial(), false, false) ?? null;
}

/** The chunk's wind-animated flag cloth mesh, if it has any (near LOD only). */
export function flagMesh(batches: ChunkBatches): THREE.Mesh | null {
  return tagLod(batches.flag?.toMesh(getFlagMaterial(), true, false, true) ?? null, 'near');
}

export function makeBatches(): ChunkBatches {
  return {
    solid: new GeoBatch('solid').enableLod(),
    emissive: new GeoBatch('emissive').enableLod(),
    glass: new GeoBatch('glass').enableLod(),
    metal: new GeoBatch('metal').enableLod(),
    beam: new GeoBatch('beam'),
    flag: new GeoBatch('flag'),
    ground: new GeoBatch('ground').enableLod(),
    water: new GeoBatch('water').enableLod(),
    treeNear: new GeoBatch('treeNear'),
    treeFar: new GeoBatch('treeFar'),
  };
}

export function releaseBatches(batches: ChunkBatches): void {
  batches.ground.release();
  batches.solid.release();
  batches.emissive.release();
  batches.glass.release();
  batches.metal.release();
  batches.beam?.release();
  batches.flag?.release();
  batches.water.release();
  batches.treeNear?.release();
  batches.treeFar?.release();
}

/** Below this camera zoom the far (cheap) vegetation LOD replaces full-detail trees. */
export const TREE_LOD_ZOOM = 0.75;
/** Below this camera zoom buildings switch to their far LOD. */
export const BLDG_LOD_ZOOM = 0.65;
/** Below this zoom the ground mesh draws its merged far LOD; same switch as the trees. */
export const TERRAIN_LOD_ZOOM = 0.75;

export interface DirtyChunkSyncState {
  lastDirtyVersion: number;
  lastFullDirtyVersion: number;
  lastDirtyArrLen: number;
  lastDirtySeqBase?: number;
}

export function collectChunksToEnqueueOnDirty(
  sync: DirtyChunkSyncState,
  state: Pick<
    WorldState,
    'tiles' | 'renderDirtyVersion' | 'renderFullDirtyVersion' | 'dirtyTileCoords' | 'dirtyTileOverflow'
  > & { dirtyTileSeqBase?: number; dirtyTileKind?: Uint8Array | null; districts?: CityDistrict[] },
  chunkSigs: ReadonlyArray<number>
): { chunks: number[]; fullScan: boolean; hasRoadRailDirty?: boolean; roadRailChunks?: Set<number> } {
  if (state.renderDirtyVersion === sync.lastDirtyVersion) {
    return { chunks: [], fullScan: false, hasRoadRailDirty: false };
  }
  const prevLen = sync.lastDirtyArrLen;
  const len = state.dirtyTileCoords.length;
  const base = state.dirtyTileSeqBase ?? 0;
  const prevBase = sync.lastDirtySeqBase ?? base;
  const fullVer = state.renderFullDirtyVersion ?? 0;
  const fullDirtyChanged = fullVer !== sync.lastFullDirtyVersion;
  const start = base === prevBase ? (len < prevLen ? -1 : prevLen) : prevBase + prevLen === base ? 0 : -1;
  const overflowed = Boolean(state.dirtyTileOverflow) || len >= 512;

  sync.lastDirtyVersion = state.renderDirtyVersion;
  sync.lastFullDirtyVersion = fullVer;
  sync.lastDirtyArrLen = len;
  sync.lastDirtySeqBase = base;

  const chunks: number[] = [];
  if (fullDirtyChanged || start < 0 || overflowed || len === start) {
    const dSigs = districtSigMap(state.districts);
    for (let i = 0; i < chunkSigs.length; i++) {
      const cx = i % CHUNKS_PER_SIDE;
      const cy = Math.floor(i / CHUNKS_PER_SIDE);
      if (computeChunkSignature(state.tiles, cx, cy, dSigs) !== chunkSigs[i]) {
        chunks.push(i);
      }
    }
    return { chunks, fullScan: true, hasRoadRailDirty: false };
  }

  const seen = new Set<number>();
  const roadRailChunks = new Set<number>();
  let markRoadRail = false;
  const addChunk = (cx: number, cy: number): void => {
    if (cx < 0 || cy < 0 || cx >= CHUNKS_PER_SIDE || cy >= CHUNKS_PER_SIDE) return;
    const idx = cy * CHUNKS_PER_SIDE + cx;
    if (!seen.has(idx)) {
      seen.add(idx);
      chunks.push(idx);
    }
    if (markRoadRail) roadRailChunks.add(idx);
  };
  const addChunksTouchingTileBorder = (bx: number, by: number): void => {
    const x0 = Math.floor(Math.max(0, bx - 1) / CHUNK);
    const x1 = Math.floor(Math.min(MAP_SIZE - 1, bx + 1) / CHUNK);
    const y0 = Math.floor(Math.max(0, by - 1) / CHUNK);
    const y1 = Math.floor(Math.min(MAP_SIZE - 1, by + 1) / CHUNK);
    for (let cy = y0; cy <= y1; cy++) {
      for (let cx = x0; cx <= x1; cx++) addChunk(cx, cy);
    }
  };
  const addChunksTouchingFootprintBorder = (ox: number, oy: number, w: number, h: number): void => {
    const x0 = Math.floor(Math.max(0, ox - 1) / CHUNK);
    const x1 = Math.floor(Math.min(MAP_SIZE - 1, ox + w) / CHUNK);
    const y0 = Math.floor(Math.max(0, oy - 1) / CHUNK);
    const y1 = Math.floor(Math.min(MAP_SIZE - 1, oy + h) / CHUNK);
    for (let cy = y0; cy <= y1; cy++) {
      for (let cx = x0; cx <= x1; cx++) addChunk(cx, cy);
    }
  };
  const addChunksCoveringMultiTile = (nt: Tile): void => {
    const mo = nt.multiTileOrigin;
    if (!mo) return;
    const ot = state.tiles[mo.y]?.[mo.x] ?? nt;
    const { w, h } = getMultiTileSize(ot);
    const fx0 = Math.floor(Math.max(0, mo.x) / CHUNK);
    const fx1 = Math.floor(Math.min(MAP_SIZE - 1, mo.x + w - 1) / CHUNK);
    const fy0 = Math.floor(Math.max(0, mo.y) / CHUNK);
    const fy1 = Math.floor(Math.min(MAP_SIZE - 1, mo.y + h - 1) / CHUNK);
    for (let fcy = fy0; fcy <= fy1; fcy++) {
      for (let fcx = fx0; fcx <= fx1; fcx++) addChunk(fcx, fcy);
    }
  };
  let hasRoadRailDirty = false;
  const visitedBridges = new Set<number>();
  const dirtyBridgeGroups = new Set<number>();
  const roadRailBridgeGroups = new Set<number>();
  for (let k = start; k < len; k++) {
    const packed = state.dirtyTileCoords[k];
    const tx = packed % MAP_SIZE;
    const ty = Math.floor(packed / MAP_SIZE);
    if (tx < 0 || ty < 0 || tx >= MAP_SIZE || ty >= MAP_SIZE) continue;
    const dirtyTile = state.tiles[ty]?.[tx];
    const kind = state.dirtyTileKind ? state.dirtyTileKind[packed] : 2;
    markRoadRail = kind === 0 || kind === 1;
    if (dirtyTile?.bridgeGroupId !== undefined) {
      dirtyBridgeGroups.add(dirtyTile.bridgeGroupId);
      if (markRoadRail) roadRailBridgeGroups.add(dirtyTile.bridgeGroupId);
    }
    let r: number;
    if (kind === 3) {
      r = dirtyTile && tileReflectSpec(dirtyTile) ? REFLECT_RADIUS : 1;
      for (let ny = Math.max(0, ty - 1); ny <= Math.min(MAP_SIZE - 1, ty + 1); ny++) {
        const nrow = state.tiles[ny];
        if (!nrow) continue;
        for (let nx = Math.max(0, tx - 1); nx <= Math.min(MAP_SIZE - 1, tx + 1); nx++) {
          const nt = nrow[nx];
          if (nt?.multiTileOrigin) addChunksCoveringMultiTile(nt);
        }
      }
      const ox0 = Math.max(0, tx - OVERPASS_INFLUENCE_RADIUS);
      const ox1 = Math.min(MAP_SIZE - 1, tx + OVERPASS_INFLUENCE_RADIUS);
      const oy0 = Math.max(0, ty - OVERPASS_INFLUENCE_RADIUS);
      const oy1 = Math.min(MAP_SIZE - 1, ty + OVERPASS_INFLUENCE_RADIUS);
      for (let oy = oy0; oy <= oy1; oy++) {
        const orow = state.tiles[oy];
        if (!orow) continue;
        for (let ox = ox0; ox <= ox1; ox++) {
          const ot = orow[ox];
          if (!ot) continue;
          if (ot.hasOverpass) addChunksTouchingTileBorder(ox, oy);
          if (ot.structure === 'highway_interchange') {
            const ix0 = ot.multiTileOrigin?.x ?? ox;
            const iy0 = ot.multiTileOrigin?.y ?? oy;
            const { w, h } = getMultiTileSize(state.tiles[iy0]?.[ix0] ?? ot);
            addChunksTouchingFootprintBorder(ix0, iy0, w, h);
          }
        }
      }
      if (tx % CHUNK < 2 || tx % CHUNK >= CHUNK - 2 || ty % CHUNK < 2 || ty % CHUNK >= CHUNK - 2) {
        const hx0 = Math.max(0, tx - 3);
        const hx1 = Math.min(MAP_SIZE - 1, tx + 3);
        const hy0 = Math.max(0, ty - 3);
        const hy1 = Math.min(MAP_SIZE - 1, ty + 3);
        let foundSeamHwy = false;
        for (let hy = hy0; hy <= hy1 && !foundSeamHwy; hy++) {
          const hrow = state.tiles[hy];
          if (!hrow) continue;
          for (let hx = hx0; hx <= hx1; hx++) {
            if (hrow[hx]?.elevatedDeck?.kind === 'highway') {
              foundSeamHwy = true;
              break;
            }
          }
        }
        if (foundSeamHwy) r = Math.max(r, 2);
      }
    } else if (kind === 0 || kind === 1) {
      hasRoadRailDirty = true;
      r = 2;
      if (dirtyTile?.hasOverpass || dirtyTile?.roadStyle === 'highway') {
        r = Math.max(r, OVERPASS_INFLUENCE_RADIUS);
      }
      if (dirtyTile?.elevatedDeck?.kind === 'el_rail' || dirtyTile?.elevatedDeck?.kind === 'hsr') {
        r = Math.max(r, EL_RAIL_PROFILE_RADIUS + 2);
      }
      for (let ny = Math.max(0, ty - 1); ny <= Math.min(MAP_SIZE - 1, ty + 1); ny++) {
        const nrow = state.tiles[ny];
        if (!nrow) continue;
        for (let nx = Math.max(0, tx - 1); nx <= Math.min(MAP_SIZE - 1, tx + 1); nx++) {
          const nt = nrow[nx];
          if (nt?.multiTileOrigin) addChunksCoveringMultiTile(nt);
        }
      }
      const ox0 = Math.max(0, tx - OVERPASS_INFLUENCE_RADIUS);
      const ox1 = Math.min(MAP_SIZE - 1, tx + OVERPASS_INFLUENCE_RADIUS);
      const oy0 = Math.max(0, ty - OVERPASS_INFLUENCE_RADIUS);
      const oy1 = Math.min(MAP_SIZE - 1, ty + OVERPASS_INFLUENCE_RADIUS);
      for (let oy = oy0; oy <= oy1; oy++) {
        const orow = state.tiles[oy];
        if (!orow) continue;
        for (let ox = ox0; ox <= ox1; ox++) {
          const ot = orow[ox];
          if (!ot) continue;
          if (ot.hasOverpass) addChunksTouchingTileBorder(ox, oy);
          if (ot.structure === 'highway_interchange') {
            const ix0 = ot.multiTileOrigin?.x ?? ox;
            const iy0 = ot.multiTileOrigin?.y ?? oy;
            const { w, h } = getMultiTileSize(state.tiles[iy0]?.[ix0] ?? ot);
            addChunksTouchingFootprintBorder(ix0, iy0, w, h);
          }
        }
      }
      for (let dy = -1; dy <= 1; dy++) {
        const ey = ty + dy;
        if (ey < 0 || ey >= MAP_SIZE) continue;
        const erow = state.tiles[ey];
        if (!erow) continue;
        for (let dx = -STREET_RUN_REACH; dx <= STREET_RUN_REACH; dx++) {
          const ex = tx + dx;
          if (ex < 0 || ex >= MAP_SIZE) continue;
          const et = erow[ex];
          if (et?.structure === 'emporium') {
            addChunk((ex / CHUNK) | 0, (ey / CHUNK) | 0);
            if (et.multiTileOrigin) {
              addChunk((et.multiTileOrigin.x / CHUNK) | 0, (et.multiTileOrigin.y / CHUNK) | 0);
            }
          }
        }
      }
      for (let dx = -1; dx <= 1; dx++) {
        const ex = tx + dx;
        if (ex < 0 || ex >= MAP_SIZE) continue;
        for (let dy = -STREET_RUN_REACH; dy <= STREET_RUN_REACH; dy++) {
          if (dy >= -1 && dy <= 1) continue;
          const ey = ty + dy;
          if (ey < 0 || ey >= MAP_SIZE) continue;
          const et = state.tiles[ey]?.[ex];
          if (et?.structure === 'emporium') {
            addChunk((ex / CHUNK) | 0, (ey / CHUNK) | 0);
            if (et.multiTileOrigin) {
              addChunk((et.multiTileOrigin.x / CHUNK) | 0, (et.multiTileOrigin.y / CHUNK) | 0);
            }
          }
        }
      }
      if (dirtyTile && isWaterTile(dirtyTile)) {
        const qx0 = Math.max(0, tx - 3);
        const qx1 = Math.min(MAP_SIZE - 1, tx + 3);
        const qy0 = Math.max(0, ty - 3);
        const qy1 = Math.min(MAP_SIZE - 1, ty + 3);
        for (let qy = qy0; qy <= qy1; qy++) {
          const qrow = state.tiles[qy];
          if (!qrow) continue;
          for (let qx = qx0; qx <= qx1; qx++) {
            if (qrow[qx]?.structure === 'quay') addChunk((qx / CHUNK) | 0, (qy / CHUNK) | 0);
          }
        }
      }
    } else {
      const hwyHalo = dirtyTile?.elevatedDeck?.kind === 'highway' ? 2 : 1;
      r = Math.max(NEIGHBOURHOOD_HALO, REFLECT_RADIUS, hwyHalo, SHORE_HALO);
    }
    if (kind === 1 || kind === 2 || dirtyTile?.elevatedDeck?.kind === 'el_rail' || dirtyTile?.elevatedDeck?.kind === 'hsr') {
      const elR = EL_RAIL_PROFILE_RADIUS + 2;
      const ey0 = Math.max(0, ty - elR);
      const ey1 = Math.min(MAP_SIZE - 1, ty + elR);
      for (let ey = ey0; ey <= ey1; ey++) {
        const erow = state.tiles[ey];
        if (!erow) continue;
        const reach = elR - Math.abs(ey - ty);
        const ex0 = Math.max(0, tx - reach);
        const ex1 = Math.min(MAP_SIZE - 1, tx + reach);
        for (let ex = ex0; ex <= ex1; ex++) {
          const dk = erow[ex]?.elevatedDeck?.kind;
          if (dk === 'el_rail' || dk === 'hsr') {
            addChunksTouchingTileBorder(ex, ey);
          }
        }
      }
    }
    if (
      kind !== 3 &&
      dirtyTile &&
      (isWaterTile(dirtyTile) ||
        isBridgeTile(dirtyTile) ||
        Boolean(dirtyTile.underCanal) ||
        dirtyTile.structure === 'landfill' ||
        dirtyTile.structure === 'seawall' ||
        dirtyTile.structure === 'flood_dam' ||
        dirtyTile.structure === 'canal' ||
        PORT_STRUCTURES.has(dirtyTile.structure))
    ) {
      const buoyR = BUOY_LANE_REACH + 4;
      const py0 = Math.max(0, ty - buoyR);
      const py1 = Math.min(MAP_SIZE - 1, ty + buoyR);
      const px0 = Math.max(0, tx - buoyR);
      const px1 = Math.min(MAP_SIZE - 1, tx + buoyR);
      for (let py = py0; py <= py1; py++) {
        const prow = state.tiles[py];
        if (!prow) continue;
        for (let px = px0; px <= px1; px++) {
          if (PORT_STRUCTURES.has(prow[px]?.structure ?? '')) {
            addChunk((px / CHUNK) | 0, (py / CHUNK) | 0);
          }
        }
      }
    }
    // An edit on or beside the shore can add or remove a cut up to CHAMFER_REACH tiles away; inland edits keep their radius.
    if (r < CHAMFER_REACH && touchesWater(state.tiles, tx, ty)) r = CHAMFER_REACH;
    const cx0 = Math.max(0, Math.floor((tx - r) / CHUNK));
    const cx1 = Math.min(CHUNKS_PER_SIDE - 1, Math.floor((tx + r) / CHUNK));
    const cy0 = Math.max(0, Math.floor((ty - r) / CHUNK));
    const cy1 = Math.min(CHUNKS_PER_SIDE - 1, Math.floor((ty + r) / CHUNK));
    for (let cy = cy0; cy <= cy1; cy++) {
      for (let cx = cx0; cx <= cx1; cx++) {
        addChunk(cx, cy);
      }
    }
    const bx0 = Math.max(0, tx - 2);
    const bx1 = Math.min(MAP_SIZE - 1, tx + 2);
    const by0 = Math.max(0, ty - 2);
    const by1 = Math.min(MAP_SIZE - 1, ty + 2);
    for (let by = by0; by <= by1; by++) {
      const brow = state.tiles[by];
      if (!brow) continue;
      for (let bx = bx0; bx <= bx1; bx++) {
        const bt = brow[bx];
        if (!isBridgeTile(bt)) continue;
        const bPacked = by * MAP_SIZE + bx;
        if (visitedBridges.has(bPacked)) continue;
        visitedBridges.add(bPacked);
        const queue = [bPacked];
        for (let qi = 0; qi < queue.length; qi++) {
          const cur = queue[qi];
          const qx = cur % MAP_SIZE;
          const qy = (cur / MAP_SIZE) | 0;
          const qt = state.tiles[qy]?.[qx];
          if (qt?.bridgeGroupId !== undefined) {
            dirtyBridgeGroups.add(qt.bridgeGroupId);
            if (markRoadRail) roadRailBridgeGroups.add(qt.bridgeGroupId);
          }
          const bcx0 = Math.floor(Math.max(0, qx - 1) / CHUNK);
          const bcx1 = Math.floor(Math.min(MAP_SIZE - 1, qx + 1) / CHUNK);
          const bcy0 = Math.floor(Math.max(0, qy - 1) / CHUNK);
          const bcy1 = Math.floor(Math.min(MAP_SIZE - 1, qy + 1) / CHUNK);
          for (let ccy = bcy0; ccy <= bcy1; ccy++) {
            for (let ccx = bcx0; ccx <= bcx1; ccx++) addChunk(ccx, ccy);
          }
          if (qx > 0 && isBridgeTile(state.tiles[qy]?.[qx - 1]) && !visitedBridges.has(cur - 1)) {
            visitedBridges.add(cur - 1);
            queue.push(cur - 1);
          }
          if (qx + 1 < MAP_SIZE && isBridgeTile(state.tiles[qy]?.[qx + 1]) && !visitedBridges.has(cur + 1)) {
            visitedBridges.add(cur + 1);
            queue.push(cur + 1);
          }
          if (qy > 0 && isBridgeTile(state.tiles[qy - 1]?.[qx]) && !visitedBridges.has(cur - MAP_SIZE)) {
            visitedBridges.add(cur - MAP_SIZE);
            queue.push(cur - MAP_SIZE);
          }
          if (qy + 1 < MAP_SIZE && isBridgeTile(state.tiles[qy + 1]?.[qx]) && !visitedBridges.has(cur + MAP_SIZE)) {
            visitedBridges.add(cur + MAP_SIZE);
            queue.push(cur + MAP_SIZE);
          }
        }
      }
    }
  }
  if (dirtyBridgeGroups.size > 0) {
    for (let y = 0; y < MAP_SIZE; y++) {
      const row = state.tiles[y];
      if (!row) continue;
      const cy = (y / CHUNK) | 0;
      for (let x = 0; x < MAP_SIZE; x++) {
        const gid = row[x]?.bridgeGroupId;
        if (gid !== undefined && dirtyBridgeGroups.has(gid)) {
          markRoadRail = roadRailBridgeGroups.has(gid);
          addChunk((x / CHUNK) | 0, cy);
        }
      }
    }
  }
  return { chunks, fullScan: false, hasRoadRailDirty, roadRailChunks };
}

export function planDirtyChunkPriorities(
  chunks: ReadonlyArray<number>,
  isInView: (idx: number) => boolean,
  interactive: boolean,
  hasRoadRailDirty: boolean,
  targetX: number,
  targetZ: number,
  roadRailChunks?: ReadonlySet<number>
): { urgent: number[]; priority: number[]; background: number[] } {
  const urgent: number[] = [];
  const priority: number[] = [];
  const background: number[] = [];
  const filterByRoadRail = hasRoadRailDirty && roadRailChunks !== undefined && roadRailChunks.size > 0;
  for (let i = 0; i < chunks.length; i++) {
    const idx = chunks[i];
    if (isInView(idx)) {
      const wantUrgent = filterByRoadRail ? roadRailChunks!.has(idx) : interactive || hasRoadRailDirty;
      if (wantUrgent) urgent.push(idx);
      else priority.push(idx);
    } else {
      background.push(idx);
    }
  }
  if (urgent.length > 1) {
    urgent.sort((a, b) => {
      const ax = (a % CHUNKS_PER_SIDE + 0.5) * CHUNK - targetX;
      const az = (Math.floor(a / CHUNKS_PER_SIDE) + 0.5) * CHUNK - targetZ;
      const bx = (b % CHUNKS_PER_SIDE + 0.5) * CHUNK - targetX;
      const bz = (Math.floor(b / CHUNKS_PER_SIDE) + 0.5) * CHUNK - targetZ;
      return ax * ax + az * az - (bx * bx + bz * bz);
    });
  }
  return { urgent, priority, background };
}
