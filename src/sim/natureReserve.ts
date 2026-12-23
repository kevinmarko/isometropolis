/**
 * Modular Nature Reserves (`src/sim/natureReserve.ts`, mirroring `src/sim/seaport.ts`).
 *
 * A reserve grows around a natural setpiece (waterfall, reef, canyon, geothermal vent): a `reserve_lodge` anchors it
 * and `nature_boardwalk` trail segments, `wildlife_enclosure`s, a `coastal_aquarium`, plus the existing
 * `botanical_dome` and `observation_tower` snap on within `RESERVE_LINK_GAP` tiles (touching, or one tile apart).
 * The summary on `civ.natureReserve` is derived every city-systems pass and never saved.
 *
 * Tiers (0 none, 1 Trailhead, 2 Nature Reserve, 3 World Heritage Reserve):
 *   1: an operating lodge + at least 2 trail segments
 *   2: tier 1 + (an enclosure or a dome) + a natural setpiece within 6 tiles of the complex
 *   3: tier 2 + a dome + an enclosure + a tower + (an aquarium or at least 6 trail segments)
 *
 * Nothing here ever edits a tile's terrain or elevation: a reserve is built beside the setpiece, not through it.
 */
import { MAP_SIZE } from '../types.ts';
import type { Civilization, MapPreset, StructureType, Tile, WorldClimate, WorldContext } from '../types.ts';
import { getMultiTileSize, isMultiTilePrimary } from './constants.ts';
import { SEAPORT_STACK_FACTORS, SEAPORT_STACK_TAIL } from './seaport.ts';

// ---------------------------------------------------------------------------------------------------------------
// Pieces

/** The pieces a Nature Reserve is built from: four new ones, plus the existing dome and tower. */
export const RESERVE_PIECES = [
  'reserve_lodge',
  'nature_boardwalk',
  'wildlife_enclosure',
  'coastal_aquarium',
  'botanical_dome',
  'observation_tower',
] as const;
export type ReservePieceType = (typeof RESERVE_PIECES)[number];

const PIECE_SET: ReadonlySet<StructureType> = new Set<StructureType>(RESERVE_PIECES);

export function isReservePiece(st: StructureType): st is ReservePieceType {
  return PIECE_SET.has(st);
}

export type ReserveTier = 0 | 1 | 2 | 3;

/** Pieces within this many tiles (box gap: touching = 1, one tile between = 2) belong to the same complex. */
export const RESERVE_LINK_GAP = 2;
/** A setpiece counts for a complex when it is within this many tiles of any of its pieces. */
export const RESERVE_SETPIECE_RANGE = 6;

export const RESERVE_TIER_LABELS: Record<ReserveTier, string> = {
  0: 'No reserve yet',
  1: 'Trailhead',
  2: 'Nature Reserve',
  3: 'World Heritage Reserve',
};

/** Visitors a complex of each tier draws (before stacking several complexes with diminishing returns). */
export const RESERVE_TIER_ARRIVALS: Record<ReserveTier, number> = { 0: 0, 1: 20, 2: 55, 3: 110 };
/** Green-space wellbeing a complex of each tier gives (stacked, then capped at `RESERVE_WELLBEING_CAP`). */
export const RESERVE_TIER_WELLBEING: Record<ReserveTier, number> = { 0: 0, 1: 2, 2: 4, 3: 6 };
export const RESERVE_WELLBEING_CAP = 6;

const PIECE_NAMES: Record<ReservePieceType, string> = {
  reserve_lodge: 'Reserve Lodge',
  nature_boardwalk: 'Nature Boardwalk',
  wildlife_enclosure: 'Wildlife Enclosure',
  coastal_aquarium: 'Coastal Aquarium',
  botanical_dome: 'Botanical Biodome',
  observation_tower: 'Sky Needle',
};

// ---------------------------------------------------------------------------------------------------------------
// Natural setpieces

export type SetpieceKind = 'waterfall' | 'reef' | 'canyon' | 'geothermal';

export interface NaturalSetpiece {
  kind: SetpieceKind;
  x: number;
  y: number;
}

export const SETPIECE_LABELS: Record<SetpieceKind, string> = {
  waterfall: 'Waterfall',
  reef: 'Coral reef',
  canyon: 'Canyon',
  geothermal: 'Geothermal vents',
};

/**
 * Every setpiece kind in plain words, for advice and refusals ("Build beside a ..."). Keep in step with
 * `SETPIECE_LABELS`: a kind missing here is one the player is never told about.
 */
export const SETPIECE_PHRASE = 'waterfall, reef, canyon or geothermal vents';

/** Two setpieces of one kind closer than this (box distance) are reported once. */
const SETPIECE_SPACING: Record<SetpieceKind, number> = { waterfall: 2, canyon: 3, reef: 5, geothermal: 4 };
const REEF_RADIUS = 3;
const REEF_MIN_SHALLOW = 12;

function isShallowWater(t: Tile | undefined): boolean {
  return t !== undefined && t.terrain === 'water' && t.elevation === 0;
}

function isRiverCanyon(tiles: Tile[][], t: Tile): boolean {
  // a river tile (shallow water at sea level) walled in by cliffs of at least 2 steps on both opposite sides
  if (!isShallowWater(t)) return false;
  const e = tiles[t.y]?.[t.x - 1];
  const w = tiles[t.y]?.[t.x + 1];
  if (e && w && e.elevation - t.elevation >= 2 && w.elevation - t.elevation >= 2) return true;
  const n = tiles[t.y - 1]?.[t.x];
  const s = tiles[t.y + 1]?.[t.x];
  return Boolean(n && s && n.elevation - t.elevation >= 2 && s.elevation - t.elevation >= 2);
}

function reefAt(tiles: Tile[][], t: Tile): boolean {
  if (!isShallowWater(t)) return false;
  let n = 0;
  for (let dy = -REEF_RADIUS; dy <= REEF_RADIUS; dy++) {
    const row = tiles[t.y + dy];
    if (!row) continue;
    for (let dx = -REEF_RADIUS; dx <= REEF_RADIUS; dx++) {
      if (isShallowWater(row[t.x + dx]) && ++n >= REEF_MIN_SHALLOW) return true;
    }
  }
  return false;
}

function geothermalAt(tiles: Tile[][], t: Tile): boolean {
  if (t.terrain === 'lava' || t.terrain === 'water' || t.terrain === 'deep_water' || t.elevation <= 0) return false;
  let lava = 0;
  for (let dy = -2; dy <= 2; dy++) {
    const row = tiles[t.y + dy];
    if (!row) continue;
    for (let dx = -2; dx <= 2; dx++) {
      if (row[t.x + dx]?.terrain === 'lava' && ++lava >= 3) return true;
    }
  }
  return false;
}

/**
 * The natural setpieces a reserve can grow around inside the box (x0, y0)-(x1, y1) (inclusive, clamped to the map):
 * a waterfall (`Tile.hasWaterfall`), a canyon (a river between cliffs 2+ steps high), a coral reef (12+ shallow
 * water tiles within 3 tiles, only on a `tropical` climate) and geothermal vents (dry land beside lava). Callers pass
 * bounds, never the whole map, so the scan stays cheap. Reported in row order, one per kind within a few tiles.
 */
export function findNaturalSetpieces(
  tiles: Tile[][],
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  climate?: WorldClimate
): NaturalSetpiece[] {
  const out: NaturalSetpiece[] = [];
  const minY = Math.max(0, Math.floor(y0));
  const maxY = Math.min(tiles.length - 1, Math.floor(y1));
  const kinds: SetpieceKind[] = [];
  for (let y = minY; y <= maxY; y++) {
    const row = tiles[y];
    if (!row) continue;
    const minX = Math.max(0, Math.floor(x0));
    const maxX = Math.min(row.length - 1, Math.floor(x1));
    for (let x = minX; x <= maxX; x++) {
      const t = row[x];
      if (!t) continue;
      kinds.length = 0;
      if (t.hasWaterfall) kinds.push('waterfall');
      if (isRiverCanyon(tiles, t)) kinds.push('canyon');
      if (climate === 'tropical' && reefAt(tiles, t)) kinds.push('reef');
      if (geothermalAt(tiles, t)) kinds.push('geothermal');
      for (const kind of kinds) {
        const gap = SETPIECE_SPACING[kind];
        let dup = false;
        for (let i = 0; i < out.length; i++) {
          const o = out[i];
          if (o.kind === kind && Math.max(Math.abs(o.x - x), Math.abs(o.y - y)) < gap) {
            dup = true;
            break;
          }
        }
        if (!dup) out.push({ kind, x, y });
      }
    }
  }
  return out;
}

// The climate of a world is not passed to the placement veto, so the city pass records it per tiles array.
const CLIMATE_BY_TILES = new WeakMap<Tile[][], WorldClimate>();

/**
 * The climate to scan reefs with. The renderer draws coral reefs on tropical climates AND on the Emerald Atoll map
 * preset (`getClimateWaterPalette`), so an atoll world counts as tropical here whatever its climate setting says.
 */
export function reefClimateOf(climate: WorldClimate | undefined, preset: MapPreset | undefined): WorldClimate | undefined {
  return preset === 'atoll_lagoon' ? 'tropical' : climate;
}

function boxDistance(px: number, py: number, x0: number, y0: number, x1: number, y1: number): number {
  return Math.max(0, x0 - px, px - x1, y0 - py, py - y1);
}

/** Setpieces within `RESERVE_SETPIECE_RANGE` of the box (x0, y0)-(x1, y1). */
function setpiecesNearBox(
  tiles: Tile[][],
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  climate?: WorldClimate
): NaturalSetpiece[] {
  const r = RESERVE_SETPIECE_RANGE;
  return findNaturalSetpieces(tiles, x0 - r, y0 - r, x1 + r, y1 + r, climate ?? CLIMATE_BY_TILES.get(tiles)).filter(
    (s) => boxDistance(s.x, s.y, x0, y0, x1, y1) <= r
  );
}

// ---------------------------------------------------------------------------------------------------------------
// Placement

function isWaterCell(t: Tile): boolean {
  return t.terrain === 'water' || t.terrain === 'deep_water' || t.elevation <= 0;
}

/** Footprint of the existing pieces the reserve lets sit on rough ground. Null for anything else. */
function relaxableFootprint(st: StructureType): { w: number; h: number } | null {
  if (st === 'botanical_dome') return { w: 2, h: 2 };
  if (st === 'observation_tower') return { w: 1, h: 1 };
  return null;
}

/** Every footprint cell as tiles, or null when any of them is off the map. */
function footprintCells(tiles: Tile[][], x: number, y: number, w: number, h: number): Tile[] | null {
  const cells: Tile[] = [];
  for (let dy = 0; dy < h; dy++) {
    for (let dx = 0; dx < w; dx++) {
      const c = tiles?.[y + dy]?.[x + dx];
      if (!c) return null;
      cells.push(c);
    }
  }
  return cells;
}

function isFlatLand(cells: readonly Tile[]): boolean {
  const e = cells[0].elevation;
  if (e <= 0) return false;
  for (let i = 1; i < cells.length; i++) if (cells[i].elevation !== e) return false;
  return true;
}

/** Cells in the one-tile ring around a footprint that are on the map. */
function ringHasCliffOrWater(tiles: Tile[][], x: number, y: number, w: number, h: number): boolean {
  for (let cy = y - 1; cy <= y + h; cy++) {
    for (let cx = x - 1; cx <= x + w; cx++) {
      const c = tiles[cy]?.[cx];
      if (!c) continue;
      if (c.elevation >= 3 || c.terrain === 'water' || c.terrain === 'deep_water') return true;
    }
  }
  return false;
}

/** The relaxed (sloping, tree-keeping) rule applies here: a setpiece is near and no cliff or water hugs the site. */
function relaxedSite(st: StructureType, x: number, y: number, tiles: Tile[][], climate?: WorldClimate): boolean {
  const fp = relaxableFootprint(st);
  if (!fp || !Array.isArray(tiles) || !Number.isFinite(x) || !Number.isFinite(y)) return false;
  if (footprintCells(tiles, x, y, fp.w, fp.h) === null) return false;
  if (ringHasCliffOrWater(tiles, x, y, fp.w, fp.h)) return false;
  return setpiecesNearBox(tiles, x, y, x + fp.w - 1, y + fp.h - 1, climate).length > 0;
}

/**
 * Why a reserve-related piece cannot go at `(x, y)` (footprint `w` x `h`, origin first), in plain words for the
 * player, or null when the site is fine. Called from the engine's placement path for every structure type, so return
 * null at once for types this module does not govern. The reason has NO trailing period: the apply message appends
 * " (x, y)." itself.
 */
export function reservePlacementVeto(
  st: StructureType,
  x: number,
  y: number,
  tiles: Tile[][],
  w = 1,
  h = 1,
  climate?: WorldClimate
): string | null {
  if (!PIECE_SET.has(st)) return null;
  const cells = footprintCells(tiles, x, y, w, h);
  if (!cells) return null; // the engine's own bounds check says no
  const name = PIECE_NAMES[st as ReservePieceType];

  if (st === 'botanical_dome' || st === 'observation_tower') {
    // Old rule: flat dry land. Beside a setpiece a gentle slope is fine too (the engine allows one elevation step).
    if (isFlatLand(cells)) return null;
    if (relaxedSite(st, x, y, tiles, climate)) return null;
    return `${name} needs flat dry land (or gently sloping ground beside a ${SETPIECE_PHRASE})`;
  }

  if (cells.some(isWaterCell)) return `${name} needs dry land, not water`;

  if (st === 'coastal_aquarium') {
    // a shore tile: sea, lake or river water right beside one of its four edges
    const shore = (cx: number, cy: number): boolean => {
      const c = tiles[cy]?.[cx];
      return c !== undefined && (c.terrain === 'water' || c.terrain === 'deep_water') && c.elevation <= 0;
    };
    let onShore = false;
    for (let dx = 0; dx < w && !onShore; dx++) onShore = shore(x + dx, y - 1) || shore(x + dx, y + h);
    for (let dy = 0; dy < h && !onShore; dy++) onShore = shore(x - 1, y + dy) || shore(x + w, y + dy);
    if (!onShore) return `${name} needs a shore tile: build it right beside the sea, a lake or a river`;
  }
  return null;
}

/**
 * Should a `botanical_dome` / `observation_tower` at `(x, y)` be allowed on gently uneven ground? When this returns
 * true the engine lets the footprint differ by one elevation step (never water, roads or buildings) and keeps the
 * trees and resource nodes on it instead of clearing them. Only true with a setpiece within 6 tiles and no cliff
 * (elevation 3+) or water against the site; tolerant of off-map coordinates (false).
 */
export function reserveRelaxesTerrain(
  st: StructureType,
  x: number,
  y: number,
  tiles: Tile[][],
  climate?: WorldClimate
): boolean {
  return relaxedSite(st, x, y, tiles, climate);
}

// ---------------------------------------------------------------------------------------------------------------
// Complexes

export interface ReserveComplex {
  civId: number;
  /** Origin of the first lodge. */
  anchorX: number;
  anchorY: number;
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  tier: ReserveTier;
  lodges: number;
  /** Lodges still under construction (or damaged): present, but not counted yet. */
  lodgesUnfinished: number;
  trails: number;
  enclosures: number;
  domes: number;
  towers: number;
  aquariums: number;
  /** Setpieces within `RESERVE_SETPIECE_RANGE` of any piece. */
  setpieces: NaturalSetpiece[];
  /** How many setpieces count towards the tier (`setpieces.length`). */
  setpoints: number;
  /** Visitors this complex draws on its own, before stacking with other complexes. */
  arrivalWeight: number;
  wellbeing: number;
  /** Finished pieces that count. */
  pieces: Tile[];
  /** Every linked piece, finished or not. */
  linked: Tile[];
}

export interface ReserveTierInput {
  lodges: number;
  trails: number;
  enclosures: number;
  domes: number;
  towers: number;
  aquariums: number;
  setpoints: number;
}

export function reserveTier(c: ReserveTierInput): ReserveTier {
  if (c.lodges < 1 || c.trails < 2) return 0;
  if (c.setpoints < 1 || (c.enclosures < 1 && c.domes < 1)) return 1;
  if (c.domes >= 1 && c.enclosures >= 1 && c.towers >= 1 && (c.aquariums >= 1 || c.trails >= 6)) return 3;
  return 2;
}

/** A finished, standing piece (no power needed: a trail or an enclosure runs without the grid). */
export function isReservePieceOperating(t: Tile | undefined): boolean {
  if (!t) return false;
  if (t.buildProgress < 80) return false;
  if (t.blockaded) return false;
  if (t.maxHp > 0 && t.hp < t.maxHp * 0.45) return false;
  if ((t.onFire ?? 0) > 0) return false;
  if ((t.plagueTimer ?? 0) > 0) return false;
  return true;
}

interface Lot {
  t: Tile;
  st: StructureType;
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

function toLot(t: Tile): Lot {
  const ox = t.multiTileOrigin ? t.multiTileOrigin.x : t.x;
  const oy = t.multiTileOrigin ? t.multiTileOrigin.y : t.y;
  const sz = getMultiTileSize(t);
  return { t, st: t.structure, x0: ox, y0: oy, x1: ox + sz.w - 1, y1: oy + sz.h - 1 };
}

export interface ReserveCollectOptions {
  climate?: WorldClimate;
  /** Memoised setpiece lookup (the city pass supplies one keyed on the render version); defaults to a direct scan. */
  setpiecesNear?: (x0: number, y0: number, x1: number, y1: number) => NaturalSetpiece[];
}

/** The reserve lot a cell belongs to (its primary tile), owned by `civId`, or undefined. */
function lotAt(tiles: Tile[][], x: number, y: number, civId: number, seen: Map<Tile, Lot>): Lot | undefined {
  const c = tiles[y]?.[x];
  if (!c || c.ownerCivId !== civId || !PIECE_SET.has(c.structure)) return undefined;
  const o = c.multiTileOrigin;
  const primary = o && (o.x !== c.x || o.y !== c.y) ? tiles[o.y]?.[o.x] : c;
  if (!primary || !isMultiTilePrimary(primary) || !PIECE_SET.has(primary.structure)) return undefined;
  let lot = seen.get(primary);
  if (!lot) {
    lot = toLot(primary);
    seen.set(primary, lot);
  }
  return lot;
}

/** Grows the complex that `seed` belongs to by flood fill over neighbouring pieces (window scan, no map walk). */
function growComponent(
  tiles: Tile[][],
  seed: Lot,
  civId: number,
  seen: Map<Tile, Lot>,
  claimed: Set<Lot>
): Lot[] {
  const members: Lot[] = [seed];
  claimed.add(seed);
  const g = RESERVE_LINK_GAP;
  for (let head = 0; head < members.length; head++) {
    const cur = members[head];
    for (let y = cur.y0 - g; y <= cur.y1 + g; y++) {
      for (let x = cur.x0 - g; x <= cur.x1 + g; x++) {
        const other = lotAt(tiles, x, y, civId, seen);
        if (!other || claimed.has(other)) continue;
        claimed.add(other);
        members.push(other);
      }
    }
  }
  return members;
}

function buildComplex(
  tiles: Tile[][],
  civId: number,
  members: Lot[],
  opts: ReserveCollectOptions | undefined
): ReserveComplex {
  let lodges = 0;
  let lodgesUnfinished = 0;
  let trails = 0;
  let enclosures = 0;
  let domes = 0;
  let towers = 0;
  let aquariums = 0;
  const pieces: Tile[] = [];
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  let anchor: Lot | undefined;
  for (const m of members) {
    x0 = Math.min(x0, m.x0);
    y0 = Math.min(y0, m.y0);
    x1 = Math.max(x1, m.x1);
    y1 = Math.max(y1, m.y1);
    if (m.st === 'reserve_lodge' && (!anchor || m.y0 < anchor.y0 || (m.y0 === anchor.y0 && m.x0 < anchor.x0))) anchor = m;
    if (!isReservePieceOperating(m.t)) {
      if (m.st === 'reserve_lodge') lodgesUnfinished++;
      continue;
    }
    pieces.push(m.t);
    if (m.st === 'reserve_lodge') lodges++;
    else if (m.st === 'nature_boardwalk') trails++;
    else if (m.st === 'wildlife_enclosure') enclosures++;
    else if (m.st === 'botanical_dome') domes++;
    else if (m.st === 'observation_tower') towers++;
    else if (m.st === 'coastal_aquarium') aquariums++;
  }
  const near = opts?.setpiecesNear
    ? opts.setpiecesNear(x0, y0, x1, y1)
    : setpiecesNearBox(tiles, x0, y0, x1, y1, opts?.climate);
  const setpieces = near.filter((s) => members.some((m) => boxDistance(s.x, s.y, m.x0, m.y0, m.x1, m.y1) <= RESERVE_SETPIECE_RANGE));
  const tier = reserveTier({ lodges, trails, enclosures, domes, towers, aquariums, setpoints: setpieces.length });
  const a = anchor ?? members[0];
  return {
    civId,
    anchorX: a.x0,
    anchorY: a.y0,
    x0,
    y0,
    x1,
    y1,
    tier,
    lodges,
    lodgesUnfinished,
    trails,
    enclosures,
    domes,
    towers,
    aquariums,
    setpieces,
    setpoints: setpieces.length,
    arrivalWeight: RESERVE_TIER_ARRIVALS[tier],
    wellbeing: RESERVE_TIER_WELLBEING[tier],
    pieces,
    linked: members.map((m) => m.t),
  };
}

/**
 * The reserve complexes of `civId`: every `reserve_lodge` and the pieces linked to it. `lodges` may be passed in (the
 * city pass keeps a cached list) so no full-map scan is needed; without it the map is walked once.
 */
export function collectReserveComplexes(
  tiles: Tile[][],
  civId: number,
  lodges?: readonly Tile[],
  opts?: ReserveCollectOptions
): ReserveComplex[] {
  const seeds: Lot[] = [];
  const consider = (t: Tile | undefined): void => {
    if (!t || t.ownerCivId !== civId || t.structure !== 'reserve_lodge' || !isMultiTilePrimary(t)) return;
    seeds.push(toLot(t));
  };
  if (lodges) {
    for (let i = 0; i < lodges.length; i++) consider(lodges[i]);
  } else {
    for (let y = 0; y < tiles.length; y++) {
      const row = tiles[y];
      for (let x = 0; x < row.length; x++) if (row[x].structure === 'reserve_lodge') consider(row[x]);
    }
  }
  seeds.sort((a, b) => a.y0 - b.y0 || a.x0 - b.x0);

  const seen = new Map<Tile, Lot>();
  for (const s of seeds) seen.set(s.t, s);
  const claimed = new Set<Lot>();
  const out: ReserveComplex[] = [];
  for (const seed of seeds) {
    if (claimed.has(seed)) continue;
    out.push(buildComplex(tiles, civId, growComponent(tiles, seed, civId, seen, claimed), opts));
  }
  return out;
}

/** The complex a clicked reserve piece (or a dome/tower linked to one) belongs to, or null. Local scan only. */
export function findReserveComplexAt(tiles: Tile[][], tile: Tile, climate?: WorldClimate): ReserveComplex | null {
  if (tile.ownerCivId === null || !PIECE_SET.has(tile.structure)) return null;
  const civId = tile.ownerCivId;
  const seen = new Map<Tile, Lot>();
  const seed = lotAt(tiles, tile.x, tile.y, civId, seen);
  if (!seed) return null;
  const members = growComponent(tiles, seed, civId, seen, new Set<Lot>());
  if (!members.some((m) => m.st === 'reserve_lodge')) return null;
  return buildComplex(tiles, civId, members, { climate });
}

// ---------------------------------------------------------------------------------------------------------------
// City pass

const RESCAN_TICKS = 30;

interface ReserveCache {
  tiles: Tile[][];
  version: number | undefined;
  scanTick: number;
  lodges: Tile[];
  setpieces: Map<string, NaturalSetpiece[]>;
}
const CACHE = new WeakMap<object, ReserveCache>();

/** Forget the cached lodge list (tests that write tiles directly; the game invalidates on every tile edit). */
export function invalidateReserveCache(ctx: object): void {
  CACHE.delete(ctx);
}

function scanLodges(tiles: Tile[][], scanTiles?: readonly Tile[]): Tile[] {
  const out: Tile[] = [];
  if (scanTiles) {
    for (const t of scanTiles) if (t.structure === 'reserve_lodge') out.push(t);
    return out;
  }
  const h = Math.min(MAP_SIZE, tiles.length);
  for (let y = 0; y < h; y++) {
    const row = tiles[y];
    const w = Math.min(MAP_SIZE, row.length);
    for (let x = 0; x < w; x++) if (row[x].structure === 'reserve_lodge') out.push(row[x]);
  }
  return out;
}

/** Diagnostics for tests: how many full-map lodge walks have run. */
export const reserveCacheStats = { walks: 0 };

function cacheFor(ctx: WorldContext, scanTiles?: readonly Tile[]): ReserveCache {
  // Same key as structureCensus.ts: `structureDirtyVersion` skips the progress-only dirtying of every construction step
  const v = ctx as { structureDirtyVersion?: number; renderDirtyVersion?: number };
  const version = v.structureDirtyVersion ?? v.renderDirtyVersion;
  const entry = CACHE.get(ctx);
  const age = entry ? ctx.totalTicks - entry.scanTick : 0;
  if (entry && entry.tiles === ctx.tiles && entry.version === version && age >= 0 && age < RESCAN_TICKS) {
    // still the same map: only drop lodges that have since been demolished (a plain structure compare)
    if (entry.lodges.some((t) => t.structure !== 'reserve_lodge')) {
      entry.lodges = entry.lodges.filter((t) => t.structure === 'reserve_lodge');
    }
    return entry;
  }
  reserveCacheStats.walks++;
  const next: ReserveCache = {
    tiles: ctx.tiles,
    version,
    scanTick: ctx.totalTicks,
    lodges: scanLodges(ctx.tiles, scanTiles),
    setpieces: new Map(),
  };
  CACHE.set(ctx, next);
  return next;
}

/**
 * Rebuilds `civ.natureReserve` (derived, not saved). The lodge list is cached on `structureDirtyVersion` (or re-walked
 * every `RESCAN_TICKS` ticks as a safety net), but that version rises nearly every tick in a live city, so expect a
 * map walk on most calls. The cost stays small (about 0.1 to 0.6 ms in a full city); a quiet map reads the cached lodge
 * list, flood-fills the few pieces around each and reuses the cached setpiece lookups.
 */
export function refreshCivNatureReserve(
  ctx: WorldContext,
  civ: Civilization,
  /** Row-major list holding every built tile, when the caller has it: saves a whole-map walk. */
  scanTiles?: readonly Tile[]
): void {
  const c = ctx as { climate?: WorldClimate; mapPreset?: MapPreset };
  const climate = reefClimateOf(c.climate, c.mapPreset);
  if (climate) CLIMATE_BY_TILES.set(ctx.tiles, climate);
  const cache = cacheFor(ctx, scanTiles);
  const complexes = collectReserveComplexes(ctx.tiles, civ.id, cache.lodges, {
    climate,
    setpiecesNear: (x0, y0, x1, y1) => {
      const key = `${x0},${y0},${x1},${y1}`;
      let hit = cache.setpieces.get(key);
      if (!hit) {
        hit = setpiecesNearBox(ctx.tiles, x0, y0, x1, y1, climate);
        cache.setpieces.set(key, hit);
      }
      return hit;
    },
  });
  const active = complexes.filter((c) => c.tier > 0);
  active.sort((a, b) => b.arrivalWeight - a.arrivalWeight);
  let arrivalWeight = 0;
  let wellbeing = 0;
  let bestTier: ReserveTier = 0;
  for (let i = 0; i < active.length; i++) {
    const c = active[i];
    const sf = i < SEAPORT_STACK_FACTORS.length ? SEAPORT_STACK_FACTORS[i] : SEAPORT_STACK_TAIL;
    arrivalWeight += Math.round(c.arrivalWeight * sf);
    wellbeing += c.wellbeing * sf;
    if (c.tier > bestTier) bestTier = c.tier;
  }
  civ.natureReserve = {
    complexes: active.length,
    bestTier,
    arrivalWeight,
    wellbeing: Math.min(RESERVE_WELLBEING_CAP, Math.round(wellbeing * 10) / 10),
  };
}
