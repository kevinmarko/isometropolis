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
import type { CityDistrict, Civilization, Tile, TransitLine, UnitAgent } from '../types.ts';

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
  'educationAccess',
  'roadWithin4',
  'noiseLevel',
  'eventSurgeLoad',
]);

/** Civ stockpiles an edit spends or refunds; undo hands back the difference, not the old total. */
const CIV_STOCK_KEYS = ['gold', 'stone', 'wood', 'food'] as const;
/** Civ fields an edit can set outright (placing a town hall, a rally banner, a muster stance, or excavating/unslotting relics). */
const CIV_STATE_KEYS = ['capital', 'cities', 'rallyPoint', 'militaryStance', 'archaeology'] as const;

type CivStockKey = (typeof CIV_STOCK_KEYS)[number];
type CivStateKey = (typeof CIV_STATE_KEYS)[number];

/** The parts of WorldState this module reads and writes. */
export interface EditHistoryWorld {
  tiles: Tile[][];
  civs: Civilization[];
  units: UnitAgent[];
  districts: CityDistrict[];
  transitLines: TransitLine[];
  faith: number;
  maxFaith: number;
}

export interface EditCapture {
  tiles: Tile[][];
  faith: number;
  civs: Map<number, { stock: number[]; state: string[] }>;
  districts: string;
  transitLines: string;
  units: Map<number, UnitAgent>;
}

export interface TileChange {
  x: number;
  y: number;
  before: Record<string, unknown>;
  after: Record<string, unknown>;
}

export interface EditPatch {
  tiles: TileChange[];
  /** after - before */
  faithDelta: number;
  civStock: Array<{ civId: number; key: CivStockKey; delta: number }>;
  civState: Array<{ civId: number; key: CivStateKey; before: unknown; after: unknown }>;
  districts?: { before: CityDistrict[]; after: CityDistrict[] };
  transitLines?: { before: TransitLine[]; after: TransitLine[] };
  unitsAdded: UnitAgent[];
  unitsRemoved: UnitAgent[];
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

function cloneTile(t: Tile): Tile {
  const c = { ...t } as Record<string, unknown>;
  for (const k in c) {
    const v = c[k];
    if (v !== null && typeof v === 'object') c[k] = deepClone(v);
  }
  return c as unknown as Tile;
}

function civStateJson(civ: Civilization): string[] {
  return CIV_STATE_KEYS.map((k) => JSON.stringify(civ[k] ?? null));
}

/** Record the state an edit may change. Call right before the edit. */
export function captureForEdit(world: EditHistoryWorld): EditCapture {
  const tiles = world.tiles.map((row) => row.map(cloneTile));
  const civs = new Map<number, { stock: number[]; state: string[] }>();
  for (const civ of world.civs) {
    civs.set(civ.id, {
      stock: CIV_STOCK_KEYS.map((k) => (typeof civ[k] === 'number' ? (civ[k] as number) : 0)),
      state: civStateJson(civ),
    });
  }
  const units = new Map<number, UnitAgent>();
  for (const u of world.units) units.set(u.id, { ...u });
  return {
    tiles,
    faith: world.faith,
    civs,
    districts: JSON.stringify(world.districts),
    transitLines: JSON.stringify(world.transitLines),
    units,
  };
}

/** What the edit since `cap` changed. */
export function diffSinceCapture(world: EditHistoryWorld, cap: EditCapture): EditPatch {
  const tiles: TileChange[] = [];
  for (let y = 0; y < world.tiles.length; y++) {
    const row = world.tiles[y];
    const oldRow = cap.tiles[y];
    if (!oldRow) continue;
    for (let x = 0; x < row.length; x++) {
      const now = row[x] as unknown as Record<string, unknown>;
      const was = oldRow[x] as unknown as Record<string, unknown> | undefined;
      if (!was) continue;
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
      if (before && after) tiles.push({ x, y, before, after });
    }
  }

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
      if (nowState[i] !== was.state[i]) {
        civState.push({ civId: civ.id, key, before: JSON.parse(was.state[i]), after: JSON.parse(nowState[i]) });
      }
    });
  }

  const nowDistricts = JSON.stringify(world.districts);
  const nowTransit = JSON.stringify(world.transitLines);
  const unitsAdded: UnitAgent[] = [];
  const nowIds = new Set<number>();
  for (const u of world.units) {
    nowIds.add(u.id);
    if (!cap.units.has(u.id)) unitsAdded.push({ ...u });
  }
  const unitsRemoved: UnitAgent[] = [];
  for (const [id, u] of cap.units) if (!nowIds.has(id)) unitsRemoved.push(u);

  return {
    tiles,
    faithDelta: Number.isFinite(world.faith - cap.faith) ? world.faith - cap.faith : 0,
    civStock,
    civState,
    districts:
      nowDistricts !== cap.districts
        ? { before: JSON.parse(cap.districts) as CityDistrict[], after: JSON.parse(nowDistricts) as CityDistrict[] }
        : undefined,
    transitLines:
      nowTransit !== cap.transitLines
        ? { before: JSON.parse(cap.transitLines) as TransitLine[], after: JSON.parse(nowTransit) as TransitLine[] }
        : undefined,
    unitsAdded,
    unitsRemoved,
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
    p.unitsAdded.length === 0 &&
    p.unitsRemoved.length === 0
  );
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
  }
  if (p.faithDelta !== 0) {
    world.faith = Math.max(0, Math.min(world.maxFaith, world.faith + sign * p.faithDelta));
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
    const v = deepClone(side === 'before' ? s.before : s.after);
    (civ as unknown as Record<string, unknown>)[s.key] =
      v === null && (s.key === 'militaryStance' || s.key === 'cities') ? undefined : v;
    if (s.key === 'cities' && !Array.isArray(civ.cities)) civ.cities = [];
  }
  if (p.districts) world.districts = deepClone(side === 'before' ? p.districts.before : p.districts.after);
  if (p.transitLines) world.transitLines = deepClone(side === 'before' ? p.transitLines.before : p.transitLines.after);
  const drop = side === 'before' ? p.unitsAdded : p.unitsRemoved;
  const bring = side === 'before' ? p.unitsRemoved : p.unitsAdded;
  if (drop.length > 0) {
    const ids = new Set(drop.map((u) => u.id));
    world.units = world.units.filter((u) => !ids.has(u.id));
  }
  if (bring.length > 0) {
    const have = new Set(world.units.map((u) => u.id));
    for (const u of bring) if (!have.has(u.id)) world.units.push({ ...u });
  }
}
