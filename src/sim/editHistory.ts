/**
 * Undo / redo for player edits as diffs, not world snapshots.
 *
 * An edit (a tool drag, a corridor, a historic lock) is recorded as what it changed: the tile fields it wrote, the
 * Faith and civ stock it spent, and the units, districts, transit lines and civ seats (capital, rally point) it added,
 * removed or moved. Undo writes the "before" side of only those things back, and redo the "after" side, so the rest
 * of the world keeps running: sim time, population, rival cities and everything else that happened since stay put.
 *
 * Fields the city systems recompute every evaluation (coverage, traffic, land value, ...) are left out of the diff;
 * the caller re-runs the evaluation after applying a side.
 */
import { FAITH_OVERFLOW_MAX } from './milestones.ts';
import { getTileKeys } from './tileShape.ts';
import {
  MAP_SIZE,
  type AerialTransitLine,
  type ArchaeologicalArtifact,
  type CityDistrict,
  type Civilization,
  type CurationState,
  type Tile,
  type TransitLine,
  type UnitAgent,
  type VictoryRecord,
  type WeatherCell,
} from '../types.ts';
import { cemeteryKeepReason, cemeteryLotCapacity, clearCemeteryRecords } from './deathcare.ts';

/** Tile fields the city evaluation derives from the rest; never part of an edit diff. */
const DERIVED_TILE_KEYS: ReadonlySet<string> = new Set([
  'roadConnected',
  'trafficLoad',
  'landValue',
  'pollution',
  'powered',
  'watered',
  'missingUtility',
  'transitCoverage',
  'fireCoverage',
  'safetyCoverage',
  'sanitationCoverage',
  'recycleCoverage',
  'educationAccess',
  'roadWithin4',
  'noiseLevel',
  'eventSurgeLoad',
  'tramRouteMask',
  'dirFlow',
  'tollRevenue',
  'bottleneckDelaySec',
  'parkingOccupancyPct',
  'stockout',
  // Not derived, but no edit owns it either: a design being tried on must never come back through undo or redo.
  'previewSeed',
  // [feat-hydro-dam] Derived from placed hydro_dam structures via recomputeAllHydroReservoirs
  'reservoirDepth',
  'reservoirWaterY',
  'reservoirDamKey',
]);

/** TransitLine fields recomputed every evaluateCitySystems pass; excluded from structural line diffs. */
const DERIVED_TRANSIT_LINE_KEYS: ReadonlySet<string> = new Set([
  'riders',
  'eventSurgeRiders',
  'peakLoadPct',
  'fareRevenue',
  'operatingCost',
  'overcrowded',
  'headwayMin',
  'stationTransferBonus',
  'isTransferHub',
]);

/** Aerial line values the city evaluation works out again every pass; no edit owns them. */
const DERIVED_AERIAL_LINE_KEYS: ReadonlySet<string> = new Set([
  'riders',
  'dailyTourists',
  'headwayMin',
  'peakLoadPct',
  'overcrowded',
  'fareRevenue',
  'operatingCost',
  'windHold',
  'destinationScore',
  'destinationNames',
]);

/** Civ stockpiles an edit spends or refunds; undo hands back the difference, not the old total. */
const CIV_STOCK_KEYS = ['gold', 'stone', 'wood', 'food'] as const;
/** Civ fields an edit can modify (town hall seats, rally banner, muster stance, archaeology, pioneers, lore, avatar). */
const CIV_STATE_KEYS = [
  'capital',
  'cities',
  'rallyPoint',
  'militaryStance',
  'archaeology',
  'residents',
  'knowledge',
  'avatarUnitId',
  'miracleReadyTick',
] as const;

type CivStockKey = (typeof CIV_STOCK_KEYS)[number];
type CivStateKey = (typeof CIV_STATE_KEYS)[number];

/** The parts of WorldState this module reads and writes. */
export interface EditHistoryWorld {
  tiles: Tile[][];
  civs: Civilization[];
  units: UnitAgent[];
  districts: CityDistrict[];
  transitLines: TransitLine[];
  aerialLines?: AerialTransitLine[];
  faith: number;
  maxFaith: number;
  infiniteMana?: boolean;
  weather?: WeatherCell[];
  victory?: VictoryRecord | null;
}

/**
 * The tiles as they were at capture, kept as value arrays instead of cloned tile objects. Every tile lists its fields in
 * the same order (`keys`), so a tile's snapshot is just the values in that order and the diff walks the live tile's keys
 * with a running index (see `diffTiles`). Reading `was[k]` off a cloned object, by key, was the slow part of the old
 * diff; an index into an array is not.
 */
interface ScopedTileEntry {
  x: number;
  y: number;
  vals: unknown[];
  own?: string[];
}

interface TileSnapshot {
  /** Field order shared by (nearly) every tile: the first tile's. */
  keys: string[];
  /** `vals[y][x]`: that tile's values in its key order. Nested objects an edit can change in place are cloned. */
  vals: unknown[][][];
  /** Value arrays of the few tiles whose field order is not `keys` (a field added or deleted since creation). */
  ownKeys: Map<unknown[], string[]>;
  /** When `captureForEdit` received `scopeCoords`: only the sorted, deduplicated tiles in scope. */
  scoped?: ScopedTileEntry[];
}

export interface EditCapture {
  tiles: TileSnapshot;
  faith: number;
  civs: Map<number, { stock: number[]; state: string[] }>;
  districts: CityDistrict[];
  transitLines: TransitLine[];
  aerialLines?: AerialTransitLine[];
  units: Map<number, UnitAgent>;
  weather: Map<number, WeatherCell>;
  victory: VictoryRecord | null;
}

export interface TileChange {
  x: number;
  y: number;
  before: Record<string, unknown>;
  after: Record<string, unknown>;
}

export interface IdCollectionPatch<T extends { id: string | number }> {
  added: T[];
  removed: T[];
  updated: Array<{ id: T['id']; before: T; after: T }>;
}

export interface UnitHpChange {
  id: number;
  /** after - before */
  hpDelta: number;
  beforeUnit: UnitAgent;
  afterHp: number;
}

export interface UnitHomeChange {
  id: number;
  prevX: number;
  prevY: number;
  nextX: number;
  nextY: number;
}

export interface EditPatch {
  tiles: TileChange[];
  /** after - before */
  faithDelta: number;
  civStock: Array<{ civId: number; key: CivStockKey; delta: number }>;
  civState: Array<{ civId: number; key: CivStateKey; before: unknown; after: unknown }>;
  districts?: IdCollectionPatch<CityDistrict>;
  transitLines?: IdCollectionPatch<TransitLine>;
  aerialLines?: IdCollectionPatch<AerialTransitLine>;
  unitsAdded: UnitAgent[];
  unitsRemoved: UnitAgent[];
  unitHpChanges?: UnitHpChange[];
  unitHomeChanges?: UnitHomeChange[];
  weatherAdded?: WeatherCell[];
  weatherRemoved?: WeatherCell[];
  victory?: { before: VictoryRecord | null; after: VictoryRecord | null };
}

function deepClone<T>(v: T): T {
  if (v === null || typeof v !== 'object') return v;
  return JSON.parse(JSON.stringify(v)) as T;
}

function sameValue(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (a === null || b === null || typeof a !== 'object' || typeof b !== 'object') return false;
  return JSON.stringify(a) === JSON.stringify(b);
}

/**
 * Copy of one tile field value for the snapshot. Only the object fields that edits mutate in place need a real copy
 * (the rest are shared by reference, as a spread of the tile would share them).
 */
function cloneTileField(k: string, v: object): unknown {
  switch (k) {
    case 'multiTileOrigin': {
      const o = v as { x: number; y: number };
      return { x: o.x, y: o.y };
    }
    case 'multiTileSize': {
      const o = v as { w: number; h: number };
      return { w: o.w, h: o.h };
    }
    case 'customCoaster': {
      return { ...(v as Record<string, unknown>) };
    }
    case 'elevatedDeck': {
      const d = v as NonNullable<Tile['elevatedDeck']>;
      const cg = d.curveGeom;
      return {
        ...d,
        partnerOffset: d.partnerOffset ? { x: d.partnerOffset.x, y: d.partnerOffset.y } : undefined,
        atGrade: d.atGrade ? { ...d.atGrade } : undefined,
        curveGeom: cg
          ? {
              inPt: [cg.inPt[0], cg.inPt[1]],
              ctrlPt: [cg.ctrlPt[0], cg.ctrlPt[1]],
              outPt: [cg.outPt[0], cg.outPt[1]],
              tIn: [cg.tIn[0], cg.tIn[1]],
              tOut: [cg.tOut[0], cg.tOut[1]],
              tangent: [cg.tangent[0], cg.tangent[1]],
              curvature: cg.curvature,
              t0: cg.t0,
              t1: cg.t1,
              s0: cg.s0,
              seq: cg.seq,
            }
          : undefined,
      };
    }
    case 'tunnelTube':
      return { ...(v as object) };
    case 'curveGeom':
    case 'railCurveGeom':
    case 'subwayCurveGeom': {
      const g = v as NonNullable<Tile['curveGeom']>;
      return {
        inPt: [g.inPt[0], g.inPt[1]],
        ctrlPt: [g.ctrlPt[0], g.ctrlPt[1]],
        outPt: [g.outPt[0], g.outPt[1]],
        tIn: [g.tIn[0], g.tIn[1]],
        tOut: [g.tOut[0], g.tOut[1]],
        tangent: [g.tangent[0], g.tangent[1]],
        curvature: g.curvature,
        t0: g.t0,
        t1: g.t1,
        s0: g.s0,
        seq: g.seq,
      };
    }
    default:
      return v;
  }
}

/** Tile fields that hold objects an edit can change in place; `cloneTileField` copies them into the snapshot. */
const NESTED_TILE_KEYS: readonly string[] = [
  'multiTileOrigin',
  'multiTileSize',
  'customCoaster',
  'elevatedDeck',
  'tunnelTube',
  'curveGeom',
  'railCurveGeom',
  'subwayCurveGeom',
];

const SCOPE_SEEN = new Uint8Array(MAP_SIZE * MAP_SIZE);

function snapshotSingleTile(
  t: Record<string, unknown>,
  keys: string[],
  nested: Array<{ index: number; key: string }>
): { tv: unknown[]; own?: string[] } {
  const tv: unknown[] = new Array(keys.length);
  let i = 0;
  let sameOrder = true;
  for (const k in t) {
    if (k !== keys[i]) sameOrder = false;
    tv[i++] = t[k];
  }
  if (sameOrder && i === keys.length) {
    for (let n = 0; n < nested.length; n++) {
      const v = tv[nested[n].index];
      if (typeof v === 'object' && v !== null) tv[nested[n].index] = cloneTileField(nested[n].key, v);
    }
    return { tv };
  }
  const own = getTileKeys(t as unknown as Tile);
  for (let n = 0; n < own.length; n++) {
    tv[n] = t[own[n]];
  }
  for (let n = 0; n < own.length; n++) {
    const v = tv[n];
    if (typeof v === 'object' && v !== null) tv[n] = cloneTileField(own[n], v);
  }
  return { tv, own };
}

/** Snapshot every tile with plain loops, or only `scopeCoords` (packed `y * MAP_SIZE + x`) when supplied. */
function snapshotTiles(grid: Tile[][], scopeCoords?: Iterable<number>): TileSnapshot {
  const first = grid[0]?.[0];
  const keys = first ? getTileKeys(first) : [];
  // Where the nested-object fields sit in the shared order, so a tile does 4 checks instead of one per field.
  const nested: Array<{ index: number; key: string }> = [];
  for (const key of NESTED_TILE_KEYS) {
    const index = keys.indexOf(key);
    if (index >= 0) nested.push({ index, key });
  }
  const ownKeys = new Map<unknown[], string[]>();
  if (scopeCoords !== undefined) {
    const packedList: number[] = [];
    const maxPacked = MAP_SIZE * MAP_SIZE;
    for (const packed of scopeCoords) {
      if (packed < 0 || packed >= maxPacked || SCOPE_SEEN[packed]) continue;
      const y = (packed / MAP_SIZE) | 0;
      const x = packed % MAP_SIZE;
      if (!grid[y]?.[x]) continue;
      SCOPE_SEEN[packed] = 1;
      packedList.push(packed);
    }
    for (let i = 0; i < packedList.length; i++) SCOPE_SEEN[packedList[i]] = 0;
    packedList.sort((a, b) => a - b);
    const scoped: ScopedTileEntry[] = new Array(packedList.length);
    for (let i = 0; i < packedList.length; i++) {
      const packed = packedList[i];
      const y = (packed / MAP_SIZE) | 0;
      const x = packed % MAP_SIZE;
      const t = grid[y][x] as unknown as Record<string, unknown>;
      const { tv, own } = snapshotSingleTile(t, keys, nested);
      scoped[i] = own ? { x, y, vals: tv, own } : { x, y, vals: tv };
    }
    return { keys, vals: [], ownKeys, scoped };
  }

  const vals: unknown[][][] = new Array(grid.length);
  for (let y = 0; y < grid.length; y++) {
    const row = grid[y];
    const rowVals: unknown[][] = new Array(row.length);
    for (let x = 0; x < row.length; x++) {
      const t = row[x] as unknown as Record<string, unknown>;
      const { tv, own } = snapshotSingleTile(t, keys, nested);
      if (own) ownKeys.set(tv, own);
      rowVals[x] = tv;
    }
    vals[y] = rowVals;
  }
  return { keys, vals, ownKeys };
}

function cloneUnit(u: UnitAgent): UnitAgent {
  return {
    ...u,
    cachedPath: u.cachedPath ? u.cachedPath.map((p) => ({ x: p.x, y: p.y })) : undefined,
  };
}

function cloneDistrict(d: CityDistrict): CityDistrict {
  return {
    ...d,
    policies: { ...d.policies },
  };
}

function cloneTransitLine(tl: TransitLine): TransitLine {
  return {
    ...tl,
    from: { x: tl.from.x, y: tl.from.y },
    to: { x: tl.to.x, y: tl.to.y },
    path: tl.path ? tl.path.map((p) => ({ x: p.x, y: p.y })) : undefined,
    stops: tl.stops ? tl.stops.map((s) => ({ x: s.x, y: s.y })) : undefined,
  };
}

function cloneAerialLine(al: AerialTransitLine): AerialTransitLine {
  return {
    ...al,
    from: { x: al.from.x, y: al.from.y },
    to: { x: al.to.x, y: al.to.y },
    pylons: Array.isArray(al.pylons) ? al.pylons.map((p) => ({ x: p.x, y: p.y })) : [],
  };
}

function stripDerivedTransitLine(line: TransitLine): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  const rec = line as unknown as Record<string, unknown>;
  for (const k of Object.keys(rec)) {
    if (DERIVED_TRANSIT_LINE_KEYS.has(k)) continue;
    if (rec[k] !== undefined) out[k] = rec[k];
  }
  return out;
}

/** The aerial line fields that differ between two copies, leaving out what the evaluation works out. */
function changedAerialLineKeys(a: AerialTransitLine, b: AerialTransitLine): string[] {
  const from = a as unknown as Record<string, unknown>;
  const to = b as unknown as Record<string, unknown>;
  const keys = new Set([...Object.keys(from), ...Object.keys(to)]);
  return [...keys].filter((k) => !DERIVED_AERIAL_LINE_KEYS.has(k) && !sameValue(from[k], to[k]));
}

function sameAerialLineStructural(a: AerialTransitLine, b: AerialTransitLine): boolean {
  return changedAerialLineKeys(a, b).length === 0;
}

/** The transit line fields that differ between two copies, leaving out what the evaluation works out. */
function changedTransitLineKeys(a: TransitLine, b: TransitLine): string[] {
  const from = a as unknown as Record<string, unknown>;
  const to = b as unknown as Record<string, unknown>;
  const keys = new Set([...Object.keys(from), ...Object.keys(to)]);
  return [...keys].filter((k) => !DERIVED_TRANSIT_LINE_KEYS.has(k) && !sameValue(from[k], to[k]));
}

function sameTransitLineStructural(a: TransitLine, b: TransitLine): boolean {
  return sameValue(stripDerivedTransitLine(a), stripDerivedTransitLine(b));
}

function normalizeArchaeologyForDiff(arch: CurationState | null | undefined): Record<string, unknown> | null {
  if (!arch) return null;
  return {
    artifacts: Array.isArray(arch.artifacts) ? arch.artifacts : [],
    tunnelTilesExcavated: arch.tunnelTilesExcavated ?? 0,
    lastTunnelArtifactTileCount: arch.lastTunnelArtifactTileCount ?? 0,
  };
}

function civStateJson(civ: Civilization): string[] {
  return CIV_STATE_KEYS.map((k) => {
    if (k === 'archaeology') {
      return JSON.stringify(civ.archaeology ?? null);
    }
    return JSON.stringify(civ[k] ?? null);
  });
}

function diffById<T extends { id: string | number }>(
  beforeList: readonly T[],
  afterList: readonly T[],
  sameFn: (a: T, b: T) => boolean
): IdCollectionPatch<T> | undefined {
  const beforeMap = new Map<T['id'], T>();
  for (const item of beforeList) beforeMap.set(item.id, item);
  const afterMap = new Map<T['id'], T>();
  for (const item of afterList) afterMap.set(item.id, item);

  const added: T[] = [];
  const removed: T[] = [];
  const updated: Array<{ id: T['id']; before: T; after: T }> = [];

  for (const item of afterList) {
    const prev = beforeMap.get(item.id);
    if (!prev) {
      added.push(deepClone(item));
    } else if (!sameFn(prev, item)) {
      updated.push({ id: item.id, before: deepClone(prev), after: deepClone(item) });
    }
  }
  for (const item of beforeList) {
    if (!afterMap.has(item.id)) {
      removed.push(deepClone(item));
    }
  }

  if (added.length === 0 && removed.length === 0 && updated.length === 0) return undefined;
  return { added, removed, updated };
}

function applyArchaeologyPatch(
  civ: Civilization,
  beforeVal: CurationState | null | undefined,
  afterVal: CurationState | null | undefined,
  side: 'before' | 'after'
): void {
  const sign = side === 'before' ? -1 : 1;
  const bArch = beforeVal ?? {
    artifacts: [],
    slots: [],
    activeSetCount: 0,
    totalTourismBonus: 0,
    totalLoreBonus: 0,
    totalFaithBonus: 0,
    tunnelTilesExcavated: 0,
    lastTunnelArtifactTileCount: 0,
  };
  const aArch = afterVal ?? {
    artifacts: [],
    slots: [],
    activeSetCount: 0,
    totalTourismBonus: 0,
    totalLoreBonus: 0,
    totalFaithBonus: 0,
    tunnelTilesExcavated: 0,
    lastTunnelArtifactTileCount: 0,
  };
  if (!civ.archaeology) {
    civ.archaeology = {
      artifacts: [],
      slots: [],
      activeSetCount: 0,
      totalTourismBonus: 0,
      totalLoreBonus: 0,
      totalFaithBonus: 0,
      tunnelTilesExcavated: 0,
      lastTunnelArtifactTileCount: 0,
    };
  }

  const artDiff = diffById<ArchaeologicalArtifact>(
    Array.isArray(bArch.artifacts) ? bArch.artifacts : [],
    Array.isArray(aArch.artifacts) ? aArch.artifacts : [],
    sameValue
  );
  if (artDiff) {
    const drop = side === 'before' ? artDiff.added : artDiff.removed;
    const bring = side === 'before' ? artDiff.removed : artDiff.added;
    if (drop.length > 0) {
      const dropIds = new Set(drop.map((a) => a.id));
      civ.archaeology.artifacts = civ.archaeology.artifacts.filter((a) => !dropIds.has(a.id));
    }
    if (bring.length > 0) {
      const haveIds = new Set(civ.archaeology.artifacts.map((a) => a.id));
      for (const a of bring) {
        if (!haveIds.has(a.id)) civ.archaeology.artifacts.push(deepClone(a));
      }
    }
    for (const u of artDiff.updated) {
      // A relic traded away since the edit is not the civ's to change: putting it back would make two of it.
      const idx = civ.archaeology.artifacts.findIndex((a) => a.id === u.id);
      if (idx >= 0) civ.archaeology.artifacts[idx] = deepClone(side === 'before' ? u.before : u.after);
    }
  }

  const tunnelDelta = (aArch.tunnelTilesExcavated ?? 0) - (bArch.tunnelTilesExcavated ?? 0);
  if (tunnelDelta !== 0) {
    civ.archaeology.tunnelTilesExcavated = Math.max(
      0,
      (civ.archaeology.tunnelTilesExcavated ?? 0) + sign * tunnelDelta
    );
  }
  const bLast = bArch.lastTunnelArtifactTileCount ?? 0;
  const aLast = aArch.lastTunnelArtifactTileCount ?? 0;
  if (bLast !== aLast) {
    if (side === 'before') {
      if ((civ.archaeology.lastTunnelArtifactTileCount ?? 0) === aLast) {
        civ.archaeology.lastTunnelArtifactTileCount = bLast;
      } else {
        civ.archaeology.lastTunnelArtifactTileCount = Math.min(
          civ.archaeology.lastTunnelArtifactTileCount ?? 0,
          civ.archaeology.tunnelTilesExcavated ?? 0
        );
      }
    } else {
      civ.archaeology.lastTunnelArtifactTileCount = Math.max(
        civ.archaeology.lastTunnelArtifactTileCount ?? 0,
        aLast
      );
    }
  }
}

/** Record the state an edit may change. Call right before the edit. */
export function captureForEdit(world: EditHistoryWorld, scopeCoords?: Iterable<number>): EditCapture {
  const tiles = snapshotTiles(world.tiles, scopeCoords);
  const civs = new Map<number, { stock: number[]; state: string[] }>();
  for (const civ of world.civs) {
    civs.set(civ.id, {
      stock: CIV_STOCK_KEYS.map((k) => (typeof civ[k] === 'number' ? (civ[k] as number) : 0)),
      state: civStateJson(civ),
    });
  }
  const units = new Map<number, UnitAgent>();
  for (const u of world.units) units.set(u.id, cloneUnit(u));
  const weather = new Map<number, WeatherCell>();
  if (world.weather) {
    for (const w of world.weather) weather.set(w.id, { ...w });
  }
  return {
    tiles,
    faith: world.faith,
    civs,
    districts: world.districts.map(cloneDistrict),
    transitLines: world.transitLines.map(cloneTransitLine),
    aerialLines: world.aerialLines ? world.aerialLines.map(cloneAerialLine) : undefined,
    units,
    weather,
    victory: world.victory ? { ...world.victory } : null,
  };
}

/**
 * The exact tile diff, for a tile whose fields are not in the snapshot's shared order: compares by value over the union
 * of both tiles' keys, a missing key counting as `undefined`. `diffTiles` takes this path only for such tiles.
 */
function diffTileByKeys(
  now: Record<string, unknown>,
  keys: readonly string[],
  vals: readonly unknown[]
): { before: Record<string, unknown> | null; after: Record<string, unknown> | null } {
  const was: Record<string, unknown> = {};
  for (let i = 0; i < keys.length; i++) was[keys[i]] = vals[i];
  let before: Record<string, unknown> | null = null;
  let after: Record<string, unknown> | null = null;
  const visit = (k: string): void => {
    if (DERIVED_TILE_KEYS.has(k)) return;
    const a = was[k];
    const b = now[k];
    if (sameValue(a, b)) return;
    (before ??= {})[k] = deepClone(a);
    (after ??= {})[k] = deepClone(b);
  };
  for (const k in now) visit(k);
  for (const k in was) if (!(k in now)) visit(k);
  return { before, after };
}

/**
 * Every tile field that changed since the capture, as before/after maps (derived fields excluded).
 *
 * This is the hot loop of every edit: it visits each field of every tile on the map (~65k x 79). A tile whose fields
 * are still in the snapshot's order (all of them, normally) is compared by walking its keys with a running index into
 * the snapshot's value array, where the plain `===` settles nearly every field and the derived-key lookup and the JSON
 * compare only run for fields that differ by reference. Any other tile goes through `diffTileByKeys`, which gives the
 * same answer the slow way.
 */
function diffTiles(world: EditHistoryWorld, cap: EditCapture): TileChange[] {
  const snap = cap.tiles;
  const sharedKeys = snap.keys;
  const tiles: TileChange[] = [];
  if (snap.scoped) {
    const scoped = snap.scoped;
    for (let sIdx = 0; sIdx < scoped.length; sIdx++) {
      const entry = scoped[sIdx];
      const now = world.tiles[entry.y]?.[entry.x] as unknown as Record<string, unknown> | undefined;
      if (!now) continue;
      const vals = entry.vals;
      const keys = entry.own ?? sharedKeys;
      let before: Record<string, unknown> | null = null;
      let after: Record<string, unknown> | null = null;
      let i = 0;
      let sameOrder = true;
      for (const k in now) {
        if (k !== keys[i]) {
          sameOrder = false;
          break;
        }
        const a = vals[i++];
        const b = now[k];
        if (a === b || DERIVED_TILE_KEYS.has(k) || sameValue(a, b)) continue;
        (before ??= {})[k] = deepClone(a);
        (after ??= {})[k] = deepClone(b);
      }
      if (!sameOrder || i !== keys.length) ({ before, after } = diffTileByKeys(now, keys, vals));
      if (before && after) tiles.push({ x: entry.x, y: entry.y, before, after });
    }
    return tiles;
  }

  const hasOwnKeys = snap.ownKeys.size > 0;
  for (let y = 0; y < world.tiles.length; y++) {
    const row = world.tiles[y];
    const oldRow = snap.vals[y];
    if (!oldRow) continue;
    for (let x = 0; x < row.length; x++) {
      const now = row[x] as unknown as Record<string, unknown>;
      const vals = oldRow[x];
      if (!vals) continue;
      const keys = hasOwnKeys ? (snap.ownKeys.get(vals) ?? sharedKeys) : sharedKeys;
      let before: Record<string, unknown> | null = null;
      let after: Record<string, unknown> | null = null;
      let i = 0;
      let sameOrder = true;
      for (const k in now) {
        if (k !== keys[i]) {
          sameOrder = false;
          break;
        }
        const a = vals[i++];
        const b = now[k];
        if (a === b || DERIVED_TILE_KEYS.has(k) || sameValue(a, b)) continue;
        (before ??= {})[k] = deepClone(a);
        (after ??= {})[k] = deepClone(b);
      }
      if (!sameOrder || i !== keys.length) ({ before, after } = diffTileByKeys(now, keys, vals));
      if (before && after) tiles.push({ x, y, before, after });
    }
  }
  return tiles;
}

/** What the edit since `cap` changed. */
export function diffSinceCapture(world: EditHistoryWorld, cap: EditCapture): EditPatch {
  const tiles = diffTiles(world, cap);

  const civStock: EditPatch['civStock'] = [];
  const civState: EditPatch['civState'] = [];
  for (const civ of world.civs) {
    const was = cap.civs.get(civ.id);
    if (!was) continue;
    CIV_STOCK_KEYS.forEach((key, i) => {
      const now = typeof civ[key] === 'number' ? (civ[key] as number) : 0;
      const delta = now - was.stock[i];
      if (delta !== 0 && Number.isFinite(delta)) civStock.push({ civId: civ.id, key, delta });
    });
    const nowState = civStateJson(civ);
    CIV_STATE_KEYS.forEach((key, i) => {
      if (nowState[i] === was.state[i]) return;
      const parsedBefore = JSON.parse(was.state[i]);
      const parsedAfter = JSON.parse(nowState[i]);
      if (
        key === 'archaeology' &&
        sameValue(
          normalizeArchaeologyForDiff(parsedBefore as CurationState | null),
          normalizeArchaeologyForDiff(parsedAfter as CurationState | null)
        )
      ) {
        return;
      }
      civState.push({ civId: civ.id, key, before: parsedBefore, after: parsedAfter });
    });
  }

  const districts = diffById(cap.districts, world.districts, sameValue);
  const transitLines = diffById(cap.transitLines, world.transitLines, sameTransitLineStructural);
  const aerialLines =
    cap.aerialLines !== undefined && world.aerialLines !== undefined
      ? diffById(cap.aerialLines, world.aerialLines, sameAerialLineStructural)
      : undefined;

  const unitsAdded: UnitAgent[] = [];
  const unitHpChanges: UnitHpChange[] = [];
  const unitHomeChanges: UnitHomeChange[] = [];
  const nowIds = new Set<number>();
  for (const u of world.units) {
    nowIds.add(u.id);
    const oldU = cap.units.get(u.id);
    if (!oldU) {
      unitsAdded.push(deepClone(u));
    } else {
      const hpDelta = u.hp - oldU.hp;
      if (hpDelta !== 0 && Number.isFinite(hpDelta)) {
        unitHpChanges.push({
          id: u.id,
          hpDelta,
          beforeUnit: deepClone(oldU),
          afterHp: u.hp,
        });
      }
      if (
        (u.homeX !== oldU.homeX || u.homeY !== oldU.homeY) &&
        Number.isFinite(u.homeX) &&
        Number.isFinite(u.homeY) &&
        Number.isFinite(oldU.homeX) &&
        Number.isFinite(oldU.homeY)
      ) {
        unitHomeChanges.push({
          id: u.id,
          prevX: oldU.homeX,
          prevY: oldU.homeY,
          nextX: u.homeX,
          nextY: u.homeY,
        });
      }
    }
  }
  const unitsRemoved: UnitAgent[] = [];
  for (const [id, u] of cap.units) if (!nowIds.has(id)) unitsRemoved.push(deepClone(u));

  const weatherAdded: WeatherCell[] = [];
  const weatherRemoved: WeatherCell[] = [];
  if (world.weather) {
    const nowWeatherIds = new Set<number>();
    for (const w of world.weather) {
      nowWeatherIds.add(w.id);
      if (!cap.weather.has(w.id)) weatherAdded.push(deepClone(w));
    }
    for (const [id, w] of cap.weather) {
      if (!nowWeatherIds.has(id)) weatherRemoved.push(deepClone(w));
    }
  }

  const nowVictory = world.victory ?? null;
  const victory = !sameValue(cap.victory, nowVictory)
    ? { before: deepClone(cap.victory), after: deepClone(nowVictory) }
    : undefined;

  return {
    tiles,
    faithDelta: Number.isFinite(world.faith - cap.faith) ? world.faith - cap.faith : 0,
    civStock,
    civState,
    districts,
    transitLines,
    aerialLines,
    unitsAdded,
    unitsRemoved,
    unitHpChanges: unitHpChanges.length > 0 ? unitHpChanges : undefined,
    unitHomeChanges: unitHomeChanges.length > 0 ? unitHomeChanges : undefined,
    weatherAdded: weatherAdded.length > 0 ? weatherAdded : undefined,
    weatherRemoved: weatherRemoved.length > 0 ? weatherRemoved : undefined,
    victory,
  };
}

export function isEmptyPatch(p: EditPatch): boolean {
  return (
    p.tiles.length === 0 &&
    p.faithDelta === 0 &&
    p.civStock.length === 0 &&
    p.civState.length === 0 &&
    !p.districts &&
    !p.transitLines &&
    !p.aerialLines &&
    p.unitsAdded.length === 0 &&
    p.unitsRemoved.length === 0 &&
    (!p.unitHpChanges || p.unitHpChanges.length === 0) &&
    (!p.unitHomeChanges || p.unitHomeChanges.length === 0) &&
    (!p.weatherAdded || p.weatherAdded.length === 0) &&
    (!p.weatherRemoved || p.weatherRemoved.length === 0) &&
    !p.victory
  );
}

/** Why writing these fields onto a cemetery as it stands now would lose its burials or its park, or null. */
function cemeteryLossReason(tiles: Tile[][], t: Tile, vals: Record<string, unknown>): string | null {
  const replaced =
    ('structure' in vals && vals.structure !== 'cemetery') ||
    ('multiTileOrigin' in vals && !sameValue(vals.multiTileOrigin, t.multiTileOrigin)) ||
    ('cemeteryUsed' in vals && Number(vals.cemeteryUsed ?? 0) < (t.cemeteryUsed ?? 0));
  if (replaced) {
    const kept = cemeteryKeepReason(tiles, t);
    // Consecrating would not free an Undo or Redo step, so only the move is worth suggesting here.
    return kept?.startsWith('This cemetery') ? 'This cemetery holds burials. Move them to a Crematorium (Age III) first.' : kept;
  }
  if (typeof vals.level === 'number' && (t.cemeteryUsed ?? 0) > cemeteryLotCapacity({ level: vals.level as Tile['level'] })) {
    return 'This cemetery holds more burials than the smaller one could take.';
  }
  return null;
}

/**
 * Why Undo (`'before'`) or Redo (`'after'`) of this edit must not happen, or null when it is safe. The world has moved
 * on since the edit was made: a cemetery may have filled up, and a relic may have been traded to another civ, which
 * writing the old values would destroy or hand out twice.
 */
export function editPatchRefusal(world: EditHistoryWorld, p: EditPatch, side: 'before' | 'after'): string | null {
  for (const ch of p.tiles) {
    const t = world.tiles[ch.y]?.[ch.x];
    if (t?.structure !== 'cemetery') continue;
    const reason = cemeteryLossReason(world.tiles, t, side === 'before' ? ch.before : ch.after);
    if (reason) return reason;
  }
  for (const s of p.civState) {
    if (s.key !== 'archaeology') continue;
    const was = (side === 'before' ? s.after : s.before) as CurationState | null | undefined;
    const will = (side === 'before' ? s.before : s.after) as CurationState | null | undefined;
    const diff = diffById<ArchaeologicalArtifact>(was?.artifacts ?? [], will?.artifacts ?? [], sameValue);
    // Relics this step would take back or bring back. One that another civ holds now has been traded away.
    for (const relic of [...(diff?.removed ?? []), ...(diff?.added ?? [])]) {
      const holder = world.civs.find(
        (c) => c.id !== s.civId && c.archaeology?.artifacts.some((a) => a.id === relic.id)
      );
      if (holder) return `${relic.name} has since been traded to ${holder.name}.`;
    }
  }
  // Redo pays for the edit again. Without this check it built for free once the money had been spent or put away.
  if (side === 'after' && !world.infiniteMana) {
    for (const s of p.civStock) {
      const civ = world.civs.find((c) => c.id === s.civId);
      if (!civ || s.delta >= 0) continue;
      const cur = typeof civ[s.key] === 'number' ? (civ[s.key] as number) : 0;
      if (cur + s.delta < -1e-6) return `Not enough ${s.key} to pay for it again.`;
    }
    if (p.faithDelta < 0 && world.faith + p.faithDelta < -1e-6) return 'Not enough Faith to pay for it again.';
  }
  return null;
}

/**
 * Write one side of a patch into the world: `'before'` undoes the edit, `'after'` redoes it. Only what the edit
 * changed is written; Faith and stock move by the amount the edit spent, so income earned since is kept.
 */
export function applyEditPatch(world: EditHistoryWorld, p: EditPatch, side: 'before' | 'after'): void {
  const sign = side === 'before' ? -1 : 1;
  for (const ch of p.tiles) {
    const t = world.tiles[ch.y]?.[ch.x] as unknown as Record<string, unknown> | undefined;
    if (!t) continue;
    const vals = side === 'before' ? ch.before : ch.after;
    const other = side === 'before' ? ch.after : ch.before;
    for (const k in vals) {
      const v = vals[k];
      // An unset flag comes back as false, the shape a loaded tile has.
      t[k] = v === undefined && typeof other[k] === 'boolean' ? false : deepClone(v);
    }
    // Records written after the edit (a transfer emptying the plots) are not in the patch: they go with the cemetery.
    if ('structure' in vals && vals.structure !== 'cemetery') clearCemeteryRecords(t as unknown as Tile);
  }
  if (p.faithDelta !== 0) {
    const ceiling = Math.max(world.faith, world.maxFaith + FAITH_OVERFLOW_MAX);
    world.faith = Math.max(0, Math.min(ceiling, world.faith + sign * p.faithDelta));
  }
  for (const s of p.civStock) {
    const civ = world.civs.find((c) => c.id === s.civId);
    if (!civ) continue;
    const cur = typeof civ[s.key] === 'number' ? (civ[s.key] as number) : 0;
    (civ as unknown as Record<string, number>)[s.key] = Math.max(0, cur + sign * s.delta);
  }
  for (const s of p.civState) {
    const civ = world.civs.find((c) => c.id === s.civId);
    if (!civ) continue;
    if (s.key === 'archaeology') {
      applyArchaeologyPatch(
        civ,
        s.before as CurationState | null | undefined,
        s.after as CurationState | null | undefined,
        side
      );
      continue;
    }
    if ((s.key === 'residents' || s.key === 'knowledge') && typeof s.before === 'number' && typeof s.after === 'number') {
      const cur = typeof civ[s.key] === 'number' ? (civ[s.key] as number) : 0;
      const delta = s.after - s.before;
      (civ as unknown as Record<string, number>)[s.key] = Math.max(0, cur + sign * delta);
      continue;
    }
    const v = deepClone(side === 'before' ? s.before : s.after);
    (civ as unknown as Record<string, unknown>)[s.key] =
      v === null && (s.key === 'militaryStance' || s.key === 'cities' || s.key === 'miracleReadyTick') ? undefined : v;
    if (s.key === 'cities' && !Array.isArray(civ.cities)) civ.cities = [];
  }

  if (p.districts) {
    const drop = side === 'before' ? p.districts.added : p.districts.removed;
    const bring = side === 'before' ? p.districts.removed : p.districts.added;
    if (drop.length > 0) {
      const dropIds = new Set(drop.map((d) => d.id));
      world.districts = world.districts.filter((d) => !dropIds.has(d.id));
    }
    if (bring.length > 0) {
      const haveIds = new Set(world.districts.map((d) => d.id));
      for (const d of bring) {
        if (!haveIds.has(d.id)) world.districts.push(deepClone(d));
      }
    }
    for (const u of p.districts.updated) {
      const idx = world.districts.findIndex((d) => d.id === u.id);
      if (idx >= 0) {
        world.districts[idx] = deepClone(side === 'before' ? u.before : u.after);
      }
    }
  }

  if (p.transitLines) {
    const drop = side === 'before' ? p.transitLines.added : p.transitLines.removed;
    const bring = side === 'before' ? p.transitLines.removed : p.transitLines.added;
    if (drop.length > 0) {
      // A line taken away is remembered as it is now, so bringing it back keeps the capacity bought since.
      for (let i = 0; i < drop.length; i++) {
        const live = world.transitLines.find((l) => l.id === drop[i].id);
        if (live) drop[i] = deepClone(live);
      }
      const dropIds = new Set(drop.map((l) => l.id));
      world.transitLines = world.transitLines.filter((l) => !dropIds.has(l.id));
    }
    if (bring.length > 0) {
      const haveIds = new Set(world.transitLines.map((l) => l.id));
      for (const l of bring) {
        if (!haveIds.has(l.id)) world.transitLines.push(deepClone(l));
      }
    }
    // Capacity and schedule are changed in City Hall without an undo step, so a step only writes what it changed itself.
    for (const u of p.transitLines.updated) {
      const existing = world.transitLines.find((l) => l.id === u.id);
      if (!existing) continue;
      const target = (side === 'before' ? u.before : u.after) as unknown as Record<string, unknown>;
      const dst = existing as unknown as Record<string, unknown>;
      for (const k of changedTransitLineKeys(u.before, u.after)) {
        if (target[k] === undefined) delete dst[k];
        else dst[k] = deepClone(target[k]);
      }
    }
  }

  // Cabins, names, colours and fares are changed in City Hall without an undo step, so a step only ever writes what it
  // changed itself, and remembers a line it takes away as that line is now.
  if (p.aerialLines && world.aerialLines) {
    const drop = side === 'before' ? p.aerialLines.added : p.aerialLines.removed;
    const bring = side === 'before' ? p.aerialLines.removed : p.aerialLines.added;
    if (drop.length > 0) {
      for (let i = 0; i < drop.length; i++) {
        const live = world.aerialLines.find((l) => l.id === drop[i].id);
        if (live) drop[i] = deepClone(live);
      }
      const dropIds = new Set(drop.map((l) => l.id));
      world.aerialLines = world.aerialLines.filter((l) => !dropIds.has(l.id));
    }
    if (bring.length > 0) {
      const haveIds = new Set(world.aerialLines.map((l) => l.id));
      for (const l of bring) {
        if (!haveIds.has(l.id)) world.aerialLines.push(deepClone(l));
      }
    }
    for (const u of p.aerialLines.updated) {
      const existing = world.aerialLines.find((l) => l.id === u.id);
      if (!existing) continue;
      const target = (side === 'before' ? u.before : u.after) as unknown as Record<string, unknown>;
      const dst = existing as unknown as Record<string, unknown>;
      for (const k of changedAerialLineKeys(u.before, u.after)) {
        if (target[k] === undefined) delete dst[k];
        else dst[k] = deepClone(target[k]);
      }
    }
  }

  const drop = side === 'before' ? p.unitsAdded : p.unitsRemoved;
  const bring = side === 'before' ? p.unitsRemoved : p.unitsAdded;
  if (drop.length > 0) {
    const ids = new Set(drop.map((u) => u.id));
    world.units = world.units.filter((u) => !ids.has(u.id));
  }
  if (bring.length > 0) {
    const have = new Set(world.units.map((u) => u.id));
    for (const u of bring) if (!have.has(u.id)) world.units.push(deepClone(u));
  }
  if (p.unitHpChanges && p.unitHpChanges.length > 0) {
    for (const ch of p.unitHpChanges) {
      const live = world.units.find((u) => u.id === ch.id);
      if (live) {
        const nextHp = live.hp + sign * ch.hpDelta;
        if (side === 'before' && ch.beforeUnit.hp > 0 && ch.hpDelta > 0 && live.hp > 0) {
          live.hp = Math.min(live.maxHp, Math.max(1, nextHp));
        } else {
          live.hp = Math.min(live.maxHp, nextHp);
        }
      } else if (side === 'before' && ch.beforeUnit.hp > 0 && ch.afterHp <= 0) {
        world.units.push(deepClone(ch.beforeUnit));
      }
    }
  }
  if (p.unitHomeChanges && p.unitHomeChanges.length > 0) {
    for (const ch of p.unitHomeChanges) {
      const live = world.units.find((u) => u.id === ch.id);
      if (!live) continue;
      if (side === 'before') {
        live.homeX = ch.prevX;
        live.homeY = ch.prevY;
      } else {
        live.homeX = ch.nextX;
        live.homeY = ch.nextY;
      }
    }
  }

  if (world.weather && (p.weatherAdded || p.weatherRemoved)) {
    const wDrop = side === 'before' ? (p.weatherAdded ?? []) : (p.weatherRemoved ?? []);
    const wBring = side === 'before' ? (p.weatherRemoved ?? []) : (p.weatherAdded ?? []);
    if (wDrop.length > 0) {
      const dropIds = new Set(wDrop.map((w) => w.id));
      world.weather = world.weather.filter((w) => !dropIds.has(w.id));
    }
    if (wBring.length > 0) {
      const haveIds = new Set(world.weather.map((w) => w.id));
      for (const w of wBring) {
        if (!haveIds.has(w.id)) world.weather.push(deepClone(w));
      }
    }
  }

  if (p.victory) {
    if (side === 'before') {
      if (p.victory.before !== null || sameValue(world.victory ?? null, p.victory.after)) {
        world.victory = deepClone(p.victory.before);
      }
    } else {
      world.victory = deepClone(p.victory.after);
    }
  }
}
