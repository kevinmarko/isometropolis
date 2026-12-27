/**
 * Beaches, boardwalk piers and yacht marinas.
 *
 * Pieces: `shore_boardwalk` (1x1, dragged along a beach), `arcade_pier` (2x1, half on shore and half over shallow
 * water), `marina_berth` (2x1, same) and `yacht_club` (2x1, land only), plus the Paint Beach tool. The summary on
 * `civ.waterfront` is derived every city-systems pass and never saved.
 *
 * A *waterfront* is every piece of one civ that links to the next within `WATERFRONT_LINK_GAP = 2` tiles (touching,
 * or one tile between), the same rule the modular seaport uses (`sim/seaport.ts`).
 *   - Leisure score: sand, boardwalks, operating piers, berths and clubs (`waterfrontLeisureScore`).
 *   - Arcade income per tick: `1.5 * piers * min(1, sandTiles / 12)` gold, where sand is beach within `BEACH_REACH` tiles
 *     of the waterfront that the civ owns or nobody owns (the same tiles Paint Beach will paint). Piers need power and a boardwalk or road at their foot.
 *   - Berths count only when an operating yacht club stands within the link gap; those are the boats' moorings
 *     (`listBerthTiles`, used for the regatta start line).
 *   - Wellbeing: `min(6, leisureScore / 10)`, added to the Entertainment need in happiness.ts. It is separate from
 *     `civ.beachWellbeing` (the beach_boardwalk park style), which this module never reads or writes.
 *
 * Per-tick cost: the map is walked only when a structure may have appeared (see `pieceCensus`), then every pass reads
 * the short cached piece list plus the few tiles around each piece.
 */
import { MAP_SIZE } from '../types.ts';
import type { Civilization, Coord, StructureType, Tile, WorldContext } from '../types.ts';
import { getMultiTileSize, isMultiTilePrimary } from './constants.ts';
import { isFishShoal } from './fishing.ts';
import { isNavigableWater } from './maritime.ts';
import { applySculptBrush, clampBrushRadius, clampBrushStrength } from './terraformBrushes.ts';

/** How far inland the Paint Beach brush lays sand: the same three tiles as `beachBrush` in terraformBrushes.ts. */
export const SHORE_SAND_REACH = 3;

/** True when water lies within `SHORE_SAND_REACH` tiles of (x, y). */
function nearWater(tiles: Tile[][], x: number, y: number): boolean {
  for (let dy = -SHORE_SAND_REACH; dy <= SHORE_SAND_REACH; dy++) {
    for (let dx = -SHORE_SAND_REACH; dx <= SHORE_SAND_REACH; dx++) {
      if (Math.hypot(dx, dy) <= SHORE_SAND_REACH && tiles[y + dy]?.[x + dx]?.elevation === 0) return true;
    }
  }
  return false;
}

/**
 * Sand that belongs to a shoreline (painted or natural), as opposed to sand lying inland: any stretch of connected sand
 * that comes within `SHORE_SAND_REACH` tiles of water. Natural beaches are often much wider than that reach, so the
 * whole stretch counts, not only the strip beside the water.
 */
export function isShoreSand(tiles: Tile[][], x: number, y: number): boolean {
  if (tiles[y]?.[x]?.terrain !== 'sand') return false;
  const seen = new Set<number>([y * MAP_SIZE + x]);
  const queue: number[] = [y * MAP_SIZE + x];
  // Breadth first, so a tile on a beach finds the water after looking at only its near neighbours.
  for (let head = 0; head < queue.length; head++) {
    const cx = queue[head] % MAP_SIZE;
    const cy = Math.floor(queue[head] / MAP_SIZE);
    if (nearWater(tiles, cx, cy)) return true;
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        const nx = cx + dx;
        const ny = cy + dy;
        const key = ny * MAP_SIZE + nx;
        if (seen.has(key) || tiles[ny]?.[nx]?.terrain !== 'sand') continue;
        seen.add(key);
        queue.push(key);
      }
    }
  }
  return false;
}

/** The pieces the waterfront is built from. */
export const WATERFRONT_PIECES = ['shore_boardwalk', 'arcade_pier', 'marina_berth', 'yacht_club'] as const;
export type WaterfrontPieceType = (typeof WATERFRONT_PIECES)[number];

const PIECE_SET: ReadonlySet<StructureType> = new Set<StructureType>(WATERFRONT_PIECES);

export function isWaterfrontPiece(st: StructureType): st is WaterfrontPieceType {
  return PIECE_SET.has(st);
}

/** Pieces link into one waterfront when their boxes are this close (1 = touching, 2 = one tile between). */
export const WATERFRONT_LINK_GAP = 2;
/** Sand within this many tiles of a piece counts as that waterfront's beach. */
export const BEACH_REACH = 3;
/** Beach tiles beyond this add nothing: the arcade earns in full and the leisure score stops growing. */
export const BEACH_FULL = 12;
/** Gold per tick one operating pier earns with a full beach. */
export const ARCADE_INCOME_PER_PIER = 1.5;
/** Entertainment lift is capped here no matter how big the waterfront grows. */
export const WATERFRONT_WELLBEING_CAP = 6;
/** A boardwalk must stand within this many tiles of the water. */
const BOARDWALK_WATER_REACH = 2;

export const BOARDWALK_INLAND_REASON = 'Build boardwalks within 2 tiles of the water';
const BOARDWALK_ON_WATER_REASON = 'Boardwalks go on dry land beside the water';
const PIER_WATER_REASON = 'Build piers so at least one end reaches out over the water';
const PIER_LINK_REASON = 'Link the pier to a boardwalk or road on the shore';
const BERTH_WATER_REASON = 'Moor berths so at least one end is over the water';
const BERTH_SHORE_REASON = 'Berths need to touch the shore, a boardwalk or a yacht club';
export const PIER_FISH_SHOAL_REASON = 'Cannot build a pier over a fish shoal — keep coastal fishing grounds clear';
const CHANNEL_REASON = 'This would block the shipping channel to a port or marina berth';

/** Pieces that need power to run (the arcade lights and the clubhouse); boardwalks and berths do not. */
const NEEDS_POWER: ReadonlySet<StructureType> = new Set<StructureType>(['arcade_pier', 'yacht_club']);

/** What a pier's foot may rest against: a boardwalk or any road-like tile. */
const ROAD_LINK: ReadonlySet<StructureType> = new Set<StructureType>([
  'shore_boardwalk',
  'road',
  'bridge',
  'drawbridge',
  'roundabout',
  'toll_booth',
  'pedestrian_street',
  'highway_ramp',
  'highway_interchange',
]);

/** Ports whose way out to sea a pier or berth must never cut off. */
const PORT_STRUCTURES: ReadonlySet<StructureType> = new Set<StructureType>([
  'dock',
  'cargo_seaport',
  'cargo_quay',
  'cruise_terminal',
  'cruise_pier',
]);

/**
 * One-tile landings that stand on the shore and only work while a boat can reach the water beside them: the ferry
 * terminal (shore at elevation 1, navigable water on a side) and the water taxi landing (shore at elevation 1 or 2,
 * water or canal on a side). Boats dock at the water tile that shares an edge with the landing, so only those four
 * neighbours count as its way out (a diagonal tile is no use to it). They are checked after the ports above, a few
 * at a time, so a canal lined with landings cannot crowd a seaport out of the check.
 */
const LANDING_STRUCTURES: ReadonlySet<StructureType> = new Set<StructureType>(['ferry_terminal', 'water_taxi_stop']);

/**
 * Marina Berths: leisure boats moor at the water beside them (across an edge, like a landing), and the regatta starts
 * from them, so a pier, another berth or the beach brush must not seal one off either. Checked on their own, a few at
 * a time, so a long row of berths cannot crowd the ports and landings out of the check.
 */
const BERTH_STRUCTURES: ReadonlySet<StructureType> = new Set<StructureType>(['marina_berth']);

// ---------------------------------------------------------------------------------------------------------------
// Small tile helpers
// ---------------------------------------------------------------------------------------------------------------

function isWaterTerrain(t: Tile | undefined): boolean {
  return Boolean(t && (t.terrain === 'water' || t.terrain === 'deep_water'));
}

/** Open water under a piece: sea level and water terrain. */
function isOverWater(t: Tile | undefined): boolean {
  return Boolean(t && t.elevation <= 0 && isWaterTerrain(t));
}

function isDryLand(t: Tile | undefined): boolean {
  return Boolean(t && t.elevation >= 1 && !isWaterTerrain(t));
}

function footprintTiles(tiles: Tile[][], x: number, y: number, w: number, h: number): Tile[] {
  const out: Tile[] = [];
  for (let dy = 0; dy < h; dy++) {
    for (let dx = 0; dx < w; dx++) {
      const t = tiles[y + dy]?.[x + dx];
      if (t) out.push(t);
    }
  }
  return out;
}

/** The four-neighbour ring around a footprint (outside it). */
function ringTiles(tiles: Tile[][], x: number, y: number, w: number, h: number): Tile[] {
  const out: Tile[] = [];
  for (let dx = 0; dx < w; dx++) {
    const n = tiles[y - 1]?.[x + dx];
    const s = tiles[y + h]?.[x + dx];
    if (n) out.push(n);
    if (s) out.push(s);
  }
  for (let dy = 0; dy < h; dy++) {
    const wst = tiles[y + dy]?.[x - 1];
    const est = tiles[y + dy]?.[x + w];
    if (wst) out.push(wst);
    if (est) out.push(est);
  }
  return out;
}

// ---------------------------------------------------------------------------------------------------------------
// Placement rules
// ---------------------------------------------------------------------------------------------------------------

/** Is there water within `r` tiles (square) of `(x, y)`? */
function waterWithin(tiles: Tile[][], x: number, y: number, r: number): boolean {
  for (let dy = -r; dy <= r; dy++) {
    for (let dx = -r; dx <= r; dx++) {
      if (isWaterTerrain(tiles[y + dy]?.[x + dx])) return true;
    }
  }
  return false;
}

/**
 * Would filling `(x, y, w, h)` cut a port off from open water? A bounded local flood fill: around the site a window of
 * `CHANNEL_WINDOW` tiles is searched for ports (`PORT_STRUCTURES`, plus the ferry terminals and water taxi landings in
 * `LANDING_STRUCTURES` and the marina berths in `BERTH_STRUCTURES`); for each (the nearest few of each kind) the navigable water reachable from its waterline is
 * flooded, once as it is and once with the site closed. "Open" means the flood reaches the window's edge (or fills
 * `CHANNEL_FILL_CAP` tiles, a big enough sea not to matter). A port that was open and now is not has lost its channel.
 * Never scans the whole map.
 */
const CHANNEL_WINDOW = 18;
const CHANNEL_FILL_CAP = 900;
const CHANNEL_MAX_PORTS = 6;
/** Of the nearest ferry terminals and water taxi landings, how many are checked (on top of `CHANNEL_MAX_PORTS`). */
const CHANNEL_MAX_LANDINGS = 3;
/** Of the nearest marina berths, how many are checked (on top of the ports and landings). */
const CHANNEL_MAX_BERTHS = 3;

function cutsPortChannel(tiles: Tile[][], x: number, y: number, w: number, h: number): boolean {
  const blocked = new Set<number>();
  for (const t of footprintTiles(tiles, x, y, w, h)) {
    if (isNavigableWater(t)) blocked.add(t.y * MAP_SIZE + t.x);
  }
  if (blocked.size === 0) return false;

  const rows = Math.min(MAP_SIZE, tiles.length);
  const wx0 = Math.max(0, x - CHANNEL_WINDOW);
  const wy0 = Math.max(0, y - CHANNEL_WINDOW);
  const wx1 = Math.min(MAP_SIZE - 1, x + w - 1 + CHANNEL_WINDOW);
  const wy1 = Math.min(rows - 1, y + h - 1 + CHANNEL_WINDOW);
  const ww = wx1 - wx0 + 1;
  const wh = wy1 - wy0 + 1;
  if (ww <= 0 || wh <= 0) return false;

  const cx = x + (w - 1) / 2;
  const cy = y + (h - 1) / 2;
  const ports: Array<{ t: Tile; d: number }> = [];
  const landings: Array<{ t: Tile; d: number }> = [];
  const berths: Array<{ t: Tile; d: number }> = [];
  for (let yy = wy0; yy <= wy1; yy++) {
    const row = tiles[yy];
    if (!row) continue;
    for (let xx = wx0; xx <= wx1; xx++) {
      const t = row[xx];
      if (!t || t.structure === 'none' || !isMultiTilePrimary(t)) continue;
      if (PORT_STRUCTURES.has(t.structure)) ports.push({ t, d: Math.hypot(xx - cx, yy - cy) });
      else if (LANDING_STRUCTURES.has(t.structure)) landings.push({ t, d: Math.hypot(xx - cx, yy - cy) });
      else if (BERTH_STRUCTURES.has(t.structure)) berths.push({ t, d: Math.hypot(xx - cx, yy - cy) });
    }
  }
  if (ports.length === 0 && landings.length === 0 && berths.length === 0) return false;
  ports.sort((a, b) => a.d - b.d);
  landings.sort((a, b) => a.d - b.d);
  berths.sort((a, b) => a.d - b.d);
  const checked: Array<{ t: Tile; landing: boolean }> = [];
  for (let p = 0; p < ports.length && p < CHANNEL_MAX_PORTS; p++) checked.push({ t: ports[p].t, landing: false });
  for (let p = 0; p < landings.length && p < CHANNEL_MAX_LANDINGS; p++) checked.push({ t: landings[p].t, landing: true });
  for (let p = 0; p < berths.length && p < CHANNEL_MAX_BERTHS; p++) checked.push({ t: berths[p].t, landing: true });

  const visited = new Uint8Array(ww * wh);
  const queue = new Int32Array(ww * wh);

  /** True when `seeds` reach the window edge through navigable water that avoids `skip`. */
  const reachesOpenWater = (seeds: Coord[], skip: ReadonlySet<number> | null): boolean => {
    visited.fill(0);
    let head = 0;
    let tail = 0;
    for (const s of seeds) {
      if (skip?.has(s.y * MAP_SIZE + s.x)) continue;
      const i = (s.y - wy0) * ww + (s.x - wx0);
      if (visited[i]) continue;
      visited[i] = 1;
      queue[tail++] = i;
    }
    while (head < tail) {
      if (tail >= CHANNEL_FILL_CAP) return true;
      const i = queue[head++];
      const px = wx0 + (i % ww);
      const py = wy0 + Math.floor(i / ww);
      if (px === wx0 || px === wx1 || py === wy0 || py === wy1) return true;
      for (let k = 0; k < 4; k++) {
        const nx = px + (k === 0 ? 1 : k === 1 ? -1 : 0);
        const ny = py + (k === 2 ? 1 : k === 3 ? -1 : 0);
        const ni = (ny - wy0) * ww + (nx - wx0);
        if (visited[ni]) continue;
        if (skip?.has(ny * MAP_SIZE + nx)) continue;
        if (!isNavigableWater(tiles[ny]?.[nx])) continue;
        visited[ni] = 1;
        queue[tail++] = ni;
      }
    }
    return false;
  };

  for (const { t: pt, landing } of checked) {
    const ox = pt.multiTileOrigin?.x ?? pt.x;
    const oy = pt.multiTileOrigin?.y ?? pt.y;
    const sz = getMultiTileSize(pt);
    const seeds: Coord[] = [];
    for (let dy = -1; dy <= sz.h; dy++) {
      for (let dx = -1; dx <= sz.w; dx++) {
        // a landing is reached across an edge, never from a corner
        if (landing && (dx < 0 || dx >= sz.w) && (dy < 0 || dy >= sz.h)) continue;
        const sx = ox + dx;
        const sy = oy + dy;
        if (sx < wx0 || sx > wx1 || sy < wy0 || sy > wy1) continue;
        if (isNavigableWater(tiles[sy]?.[sx])) seeds.push({ x: sx, y: sy });
      }
    }
    if (seeds.length === 0) continue;
    if (!reachesOpenWater(seeds, null)) continue; // a landlocked pond: nothing here can make it worse
    if (!reachesOpenWater(seeds, blocked)) return true;
  }
  return false;
}

/**
 * Why a waterfront piece cannot go at `(x, y)` (footprint `w` x `h`, origin first), in plain words for the player,
 * or null when the site is fine (for example, a pier that would cut the only channel to a seaport is refused).
 * Called from the engine's placement path for every structure type, so it returns null at once for other types. The
 * reason has no trailing period: the apply message appends " (x, y)." itself.
 *
 * `arcade_pier` and `marina_berth` may stand partly over shallow water (the engine allows it); `yacht_club` and the
 * boardwalks stay on land.
 */
export function waterfrontPlacementVeto(
  st: StructureType,
  x: number,
  y: number,
  tiles: Tile[][],
  w = 1,
  h = 1
): string | null {
  if (!isWaterfrontPiece(st)) return null;
  if (!Number.isFinite(x) || !Number.isFinite(y) || !tiles[y]?.[x]) return null;

  if (st === 'shore_boardwalk') {
    const t = tiles[y][x];
    if (isWaterTerrain(t)) return BOARDWALK_ON_WATER_REASON;
    return waterWithin(tiles, x, y, BOARDWALK_WATER_REACH) ? null : BOARDWALK_INLAND_REASON;
  }

  if (st === 'arcade_pier' || st === 'marina_berth') {
    const foot = footprintTiles(tiles, x, y, w, h);
    const ring = ringTiles(tiles, x, y, w, h);
    if (!foot.some(isOverWater)) return st === 'arcade_pier' ? PIER_WATER_REASON : BERTH_WATER_REASON;
    if (foot.some(isFishShoal)) return PIER_FISH_SHOAL_REASON;
    if (st === 'arcade_pier') {
      if (!ring.some((t) => ROAD_LINK.has(t.structure))) return PIER_LINK_REASON;
    } else if (!foot.some(isDryLand) && !ring.some((t) => isDryLand(t) || t.structure === 'shore_boardwalk' || t.structure === 'yacht_club')) {
      return BERTH_SHORE_REASON;
    }
    return cutsPortChannel(tiles, x, y, w, h) ? CHANNEL_REASON : null;
  }

  return null; // yacht_club: the engine keeps it on land
}

// ---------------------------------------------------------------------------------------------------------------
// Paint Beach
// ---------------------------------------------------------------------------------------------------------------

export interface PaintBeachResult {
  /** Tiles that changed (the engine marks them dirty and charges gold per tile). */
  touched: Coord[];
  /**
   * Tiles inside the brush left alone because something is built there, they are deep water, or the rules below. A
   * tile the rules protect only counts here when the stroke would really have painted it (see `foreign`, `channel`).
   */
  skipped: number;
  /** Of `skipped`: tiles another civ owns that the stroke would have turned to sand (never repainted). */
  foreign?: number;
  /** Of `skipped`: shallow tiles left open because filling them would cut a dock, port or marina berth off from the sea. */
  channel?: number;
}

/** Tiles beyond the brush's own protection (roads, buildings, bridges, lava) the Paint Beach tool must not change. */
function protectFromBeach(t: Tile): boolean {
  return t.terrain === 'deep_water' || t.structure === 'wonder' || isFishShoal(t);
}

/** Is there land (elevation 1+) right beside `(x, y)`? The shallows the brush fills are the ones that touch land. */
function touchesLand(tiles: Tile[][], x: number, y: number): boolean {
  for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
    const n = tiles[y + dy]?.[x + dx];
    if (n && n.elevation >= 1) return true;
  }
  return false;
}

/**
 * Builds "would this stroke have turned this tile to sand?", read from the elevations the stroke started with (the
 * brush judges every tile by the map as it was before the stroke, not by tiles filled a moment ago). It restates the
 * beach brush's own rules (`beachBrush` in terraformBrushes.ts: shallows with land beside them and enough weight,
 * land within three tiles of water that is not already bare sand) so a refusal is counted only for tiles the stroke
 * truly wanted to change; `waterfront.test.ts` pins the two together tile by tile. Only used for counting: what is
 * protected never depends on it. Take it before the brush runs. Returns a probe that is always false for a stroke off
 * the map.
 */
function beachProbe(tiles: Tile[][], centre: Coord, radius: number, strength: number): (t: Tile) => boolean {
  const reach = clampBrushRadius(radius) + 0.5;
  const power = clampBrushStrength(strength);
  const half = Math.ceil(reach) + 3; // the brush reaches three tiles beyond its own disc
  const size = half * 2 + 1;
  const ox = Math.round(centre.x) - half;
  const oy = Math.round(centre.y) - half;
  const elev = new Int8Array(size * size).fill(-1);
  for (let iy = 0; iy < size; iy++) {
    const row = tiles[oy + iy];
    if (!row) continue;
    for (let ix = 0; ix < size; ix++) {
      const t = row[ox + ix];
      if (t) elev[iy * size + ix] = t.elevation;
    }
  }
  /** Starting elevation of `(x, y)`, or -1 off the map (and so never water nor land). */
  const at = (x: number, y: number): number => {
    const ix = x - ox;
    const iy = y - oy;
    return ix < 0 || iy < 0 || ix >= size || iy >= size ? -1 : elev[iy * size + ix];
  };
  const waterWithin3 = (x: number, y: number): boolean => {
    for (let dy = -3; dy <= 3; dy++) {
      for (let dx = -3; dx <= 3; dx++) {
        if (Math.hypot(dx, dy) <= 3 && at(x + dx, y + dy) === 0) return true;
      }
    }
    return false;
  };
  return (t: Tile): boolean => {
    const cur = at(t.x, t.y);
    if (cur < 0 || cur >= 3) return false;
    if (cur === 0) {
      if (t.terrain === 'deep_water') return false; // deep water only ever becomes shallows, never sand
      const weight = Math.max(0.0001, 1 - Math.hypot(t.x - centre.x, t.y - centre.y) / reach);
      if (weight * power < 0.3) return false;
      return at(t.x - 1, t.y) >= 1 || at(t.x + 1, t.y) >= 1 || at(t.x, t.y - 1) >= 1 || at(t.x, t.y + 1) >= 1;
    }
    if (!waterWithin3(t.x, t.y)) return false;
    return !(cur === 1 && t.terrain === 'sand' && t.resourceNode === 'none');
  };
}

/**
 * One Paint Beach stroke centre: land within three tiles of water becomes sand, and shallows beside the shore fill in.
 * Never touches roads, buildings, wonders or deep water. `maxTiles` is how many tiles the player can still pay for.
 * With `civId` given, tiles another civ owns are left alone (unowned tiles and your own are fair game), and a shallow
 * tile is left open when filling it would cut a dock, port or berth off from open water (the same rule piers and
 * marina berths follow). Tiles filled earlier in the same stroke count, so a long stroke cannot seal a channel
 * one tile at a time.
 *
 * `foreign` and `channel` say why a stroke painted nothing, so they count only tiles the stroke would really have
 * turned to sand: a rival's inland tile, or a shallow tile no land touches, is none of the reason, and does not count
 * as `skipped` either. The tiles themselves are still never changed.
 */
export function paintBeach(
  tiles: Tile[][],
  centre: Coord,
  radius: number,
  strength: number,
  maxTiles = Number.POSITIVE_INFINITY,
  civId?: number
): PaintBeachResult {
  if (!(maxTiles > 0)) return { touched: [], skipped: 0, foreign: 0, channel: 0 };
  const wouldPaint = beachProbe(tiles, centre, radius, strength);
  let foreign = 0;
  let channel = 0;
  let idle = 0; // protected tiles the stroke would have left alone anyway
  const protect = (t: Tile): boolean => {
    if (protectFromBeach(t)) return true;
    if (civId !== undefined && typeof t.ownerCivId === 'number' && t.ownerCivId !== civId) {
      if (wouldPaint(t)) foreign++;
      else idle++;
      return true;
    }
    if (isNavigableWater(t) && touchesLand(tiles, t.x, t.y) && cutsPortChannel(tiles, t.x, t.y, 1, 1)) {
      if (wouldPaint(t)) channel++;
      else idle++;
      return true;
    }
    return false;
  };
  const res = applySculptBrush({ tiles }, 'beach', [centre], {
    radius,
    strength,
    protect,
    maxChanged: Number.isFinite(maxTiles) ? Math.floor(maxTiles) : undefined,
  });
  const touched: Coord[] = res.dirty.map((p) => ({ x: p % MAP_SIZE, y: Math.floor(p / MAP_SIZE) }));
  return { touched, skipped: Math.max(0, res.skipped - idle), foreign, channel };
}

// ---------------------------------------------------------------------------------------------------------------
// Waterfronts (complexes)
// ---------------------------------------------------------------------------------------------------------------

export interface WaterfrontCounts {
  sandTiles: number;
  boardwalks: number;
  piers: number;
  berths: number;
  clubs: number;
}

/**
 * Leisure score of one waterfront: beach (up to 12 tiles) plus 2 per boardwalk (up to 10), 10 per pier, 6 per berth
 * and 8 per club. Wellbeing is this over ten, capped at 6.
 */
export function waterfrontLeisureScore(c: WaterfrontCounts): number {
  const sand = Math.max(0, Math.min(BEACH_FULL, c.sandTiles));
  const boardwalks = Math.max(0, Math.min(10, c.boardwalks));
  return Math.round(sand + boardwalks * 2 + Math.max(0, c.piers) * 10 + Math.max(0, c.berths) * 6 + Math.max(0, c.clubs) * 8);
}

export interface WaterfrontComplex extends WaterfrontCounts {
  civId: number;
  anchorX: number;
  anchorY: number;
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  leisureScore: number;
  /** Gold per tick: `1.5 * piers * min(1, sandTiles / 12)`. */
  arcadeIncome: number;
  /** Finished piers / clubs that are dark for want of power. */
  unpoweredPiers: number;
  unpoweredClubs: number;
  /** Operating piers with nothing at their foot (they earn nothing). */
  unlinkedPiers: number;
  /** Arcade piers still under construction. */
  unfinishedPiers: number;
  /** Berths standing but not moored for want of an operating club nearby (or not finished). */
  idleBerths: number;
  /** One water-side tile per operating berth. */
  berthTiles: Coord[];
  /** Every piece of the waterfront, finished or not. */
  linked: Tile[];
}

interface Lot {
  t: Tile;
  st: StructureType;
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

function lotOf(tiles: Tile[][], t: Tile): Lot | null {
  const ox = t.multiTileOrigin ? t.multiTileOrigin.x : t.x;
  const oy = t.multiTileOrigin ? t.multiTileOrigin.y : t.y;
  const p = tiles[oy]?.[ox];
  if (!p || !isWaterfrontPiece(p.structure)) return null;
  const sz = getMultiTileSize(p);
  return { t: p, st: p.structure, x0: ox, y0: oy, x1: ox + sz.w - 1, y1: oy + sz.h - 1 };
}

function boxGap(a: Lot, b: Lot): number {
  const gx = Math.max(0, Math.max(a.x0 - b.x1, b.x0 - a.x1));
  const gy = Math.max(0, Math.max(a.y0 - b.y1, b.y0 - a.y1));
  return Math.max(gx, gy);
}

function isDark(t: Tile): boolean {
  return t.buildProgress >= 80 && (t.powered !== true || t.missingUtility === 'power');
}

/** Finished, healthy, and (for the arcade and clubhouse) powered. */
function pieceOperating(t: Tile): boolean {
  if (t.buildProgress < 80) return false;
  if (t.blockaded) return false;
  if (t.maxHp > 0 && t.hp < t.maxHp * 0.45) return false;
  if ((t.onFire ?? 0) > 0) return false;
  if ((t.plagueTimer ?? 0) > 0) return false;
  if (NEEDS_POWER.has(t.structure) && (t.powered !== true || t.missingUtility === 'power')) return false;
  return true;
}

function pierFootRests(tiles: Tile[][], l: Lot): boolean {
  const ring = ringTiles(tiles, l.x0, l.y0, l.x1 - l.x0 + 1, l.y1 - l.y0 + 1);
  return ring.some((t) => ROAD_LINK.has(t.structure));
}

/**
 * Sand this waterfront could claim: bare sand (or sand under a Shore Boardwalk) within `BEACH_REACH` of a piece that the
 * civ owns or that nobody owns, keyed by packed tile index with the distance to the nearest piece. Unowned sand counts
 * because Paint Beach paints (and charges for) unowned shore: the inspector tells the player to paint more beach, so
 * every tile the brush will sell has to count. A rival's sand never does. Sand covered by anything else is left out:
 * a `beach_boardwalk` park already earns `beachWellbeing`, so counting it here too would pay twice.
 */
function beachCandidates(tiles: Tile[][], lots: readonly Lot[], civId: number): Map<number, number> {
  const out = new Map<number, number>();
  for (const l of lots) {
    for (let y = l.y0 - BEACH_REACH; y <= l.y1 + BEACH_REACH; y++) {
      const row = tiles[y];
      if (!row) continue;
      for (let x = l.x0 - BEACH_REACH; x <= l.x1 + BEACH_REACH; x++) {
        const t = row[x];
        if (!t || t.terrain !== 'sand' || t.elevation < 1) continue;
        if (typeof t.ownerCivId === 'number' && t.ownerCivId !== civId) continue;
        if (t.structure !== 'none' && t.structure !== 'shore_boardwalk') continue;
        const d = Math.max(0, l.x0 - x, x - l.x1, l.y0 - y, y - l.y1);
        const key = y * MAP_SIZE + x;
        const prev = out.get(key);
        if (prev === undefined || d < prev) out.set(key, d);
      }
    }
  }
  return out;
}

/** Beach tiles per waterfront (capped at `BEACH_FULL`); a sand tile in reach of two waterfronts goes to the nearer one. */
function assignBeach(tiles: Tile[][], groups: readonly Lot[][], civId: number): number[] {
  const maps = groups.map((g) => beachCandidates(tiles, g, civId));
  if (groups.length === 1) return [Math.min(BEACH_FULL, maps[0].size)];
  const owner = new Map<number, { g: number; d: number }>();
  maps.forEach((m, g) => {
    for (const [key, d] of m) {
      const cur = owner.get(key);
      if (!cur || d < cur.d) owner.set(key, { g, d });
    }
  });
  const counts = groups.map(() => 0);
  for (const { g } of owner.values()) counts[g]++;
  return counts.map((n) => Math.min(BEACH_FULL, n));
}

/** The first tile of a berth that is open water (the boats' side), or its origin. */
function waterSideTile(tiles: Tile[][], l: Lot): Coord {
  for (let y = l.y0; y <= l.y1; y++) {
    for (let x = l.x0; x <= l.x1; x++) {
      if (isOverWater(tiles[y]?.[x])) return { x, y };
    }
  }
  return { x: l.x0, y: l.y0 };
}

function buildComplex(tiles: Tile[][], civId: number, lots: Lot[], sandTiles: number): WaterfrontComplex {
  lots.sort((a, b) => a.y0 - b.y0 || a.x0 - b.x0);
  let boardwalks = 0;
  let piers = 0;
  let clubs = 0;
  let berths = 0;
  let unpoweredPiers = 0;
  let unpoweredClubs = 0;
  let unlinkedPiers = 0;
  let unfinishedPiers = 0;
  let idleBerths = 0;
  const berthTiles: Coord[] = [];
  const clubLots: Lot[] = [];
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;

  for (const l of lots) {
    x0 = Math.min(x0, l.x0);
    y0 = Math.min(y0, l.y0);
    x1 = Math.max(x1, l.x1);
    y1 = Math.max(y1, l.y1);
    if (l.st === 'yacht_club') {
      if (pieceOperating(l.t)) {
        clubs++;
        clubLots.push(l);
      } else if (isDark(l.t)) {
        unpoweredClubs++;
      }
    }
  }
  for (const l of lots) {
    if (l.st === 'shore_boardwalk') {
      if (pieceOperating(l.t)) boardwalks++;
    } else if (l.st === 'arcade_pier') {
      if (pieceOperating(l.t)) {
        if (pierFootRests(tiles, l)) piers++;
        else unlinkedPiers++;
      } else if (isDark(l.t)) {
        unpoweredPiers++;
      } else if (l.t.buildProgress < 80) {
        unfinishedPiers++;
      }
    } else if (l.st === 'marina_berth') {
      if (pieceOperating(l.t) && clubLots.some((c) => boxGap(c, l) <= WATERFRONT_LINK_GAP)) {
        berths++;
        const spot = waterSideTile(tiles, l);
        berthTiles.push(spot);
      } else {
        idleBerths++;
      }
    }
  }

  const counts: WaterfrontCounts = { sandTiles, boardwalks, piers, berths, clubs };
  return {
    civId,
    anchorX: lots[0].x0,
    anchorY: lots[0].y0,
    x0,
    y0,
    x1,
    y1,
    ...counts,
    leisureScore: waterfrontLeisureScore(counts),
    arcadeIncome: ARCADE_INCOME_PER_PIER * piers * Math.min(1, sandTiles / BEACH_FULL),
    unpoweredPiers,
    unpoweredClubs,
    unlinkedPiers,
    unfinishedPiers,
    idleBerths,
    berthTiles,
    linked: lots.map((l) => l.t),
  };
}

/**
 * Groups `civId`'s waterfront pieces into waterfronts (pieces within `WATERFRONT_LINK_GAP` of each other). Pass
 * `candidates` (tiles already known to hold pieces, such as the cached census) to skip the map walk; neighbours of a
 * candidate are found by looking at the tiles around it, so a short list is enough to rebuild a whole waterfront.
 */
export function collectWaterfrontComplexes(tiles: Tile[][], civId: number, candidates?: readonly Tile[]): WaterfrontComplex[] {
  const seeds: Lot[] = [];
  const consider = (t: Tile | undefined): void => {
    if (!t || t.ownerCivId !== civId || !isWaterfrontPiece(t.structure) || !isMultiTilePrimary(t)) return;
    const lot = lotOf(tiles, t);
    if (lot) seeds.push(lot);
  };
  if (candidates) {
    for (let i = 0; i < candidates.length; i++) consider(candidates[i]);
  } else {
    for (let y = 0; y < tiles.length; y++) {
      const row = tiles[y];
      for (let x = 0; x < row.length; x++) {
        const t = row[x];
        if (t.structure !== 'none') consider(t);
      }
    }
  }
  seeds.sort((a, b) => a.y0 - b.y0 || a.x0 - b.x0);

  const seen = new Set<Tile>();
  const groups: Lot[][] = [];
  for (const seed of seeds) {
    if (seen.has(seed.t)) continue;
    seen.add(seed.t);
    const group: Lot[] = [seed];
    for (let head = 0; head < group.length; head++) {
      const cur = group[head];
      for (let y = cur.y0 - WATERFRONT_LINK_GAP; y <= cur.y1 + WATERFRONT_LINK_GAP; y++) {
        const row = tiles[y];
        if (!row) continue;
        for (let x = cur.x0 - WATERFRONT_LINK_GAP; x <= cur.x1 + WATERFRONT_LINK_GAP; x++) {
          const n = row[x];
          if (!n || n.ownerCivId !== civId || !isWaterfrontPiece(n.structure)) continue;
          const lot = lotOf(tiles, n);
          if (!lot || seen.has(lot.t)) continue;
          seen.add(lot.t);
          group.push(lot);
        }
      }
    }
    groups.push(group);
  }
  if (groups.length === 0) return [];
  const sand = assignBeach(tiles, groups, civId);
  return groups.map((g, i) => buildComplex(tiles, civId, g, sand[i]));
}

/** The waterfront that `tile` belongs to, or null (not a piece, nobody's, or gone). Local: no map walk. */
export function findWaterfrontComplexAt(tiles: Tile[][], tile: Tile | null | undefined): WaterfrontComplex | null {
  if (!tile || tile.ownerCivId === null || tile.ownerCivId === undefined || !isWaterfrontPiece(tile.structure)) return null;
  const lot = lotOf(tiles, tile);
  if (!lot) return null;
  const civId = tile.ownerCivId;
  const own = collectWaterfrontComplexes(tiles, civId, [lot.t])[0];
  if (!own) return null;
  // Neighbouring waterfronts share sand, so look at every piece close enough to compete for it.
  const margin = 2 * BEACH_REACH + WATERFRONT_LINK_GAP;
  const near: Tile[] = [];
  for (let y = Math.max(0, own.y0 - margin); y <= own.y1 + margin; y++) {
    const row = tiles[y];
    if (!row) continue;
    for (let x = Math.max(0, own.x0 - margin); x <= own.x1 + margin; x++) {
      const t = row[x];
      if (t && t.structure !== 'none' && isWaterfrontPiece(t.structure) && t.ownerCivId === civId && isMultiTilePrimary(t)) near.push(t);
    }
  }
  return collectWaterfrontComplexes(tiles, civId, near).find((c) => c.linked.includes(lot.t)) ?? own;
}

// ---------------------------------------------------------------------------------------------------------------
// Per-tick summary
// ---------------------------------------------------------------------------------------------------------------

interface PieceCensus {
  tiles: Tile[][];
  dirtyVersion: number | undefined;
  tickBucket: number;
  candidates: Tile[];
}

const CENSUS = new WeakMap<object, PieceCensus>();
/** Macro ticks after which the piece list is walked again even if nothing reported a change. */
const CENSUS_REWALK_TICKS = 8;

/** Diagnostics for tests: how many full-map walks have run. */
export const waterfrontCensusStats = { walks: 0 };

function walkForPieces(tiles: Tile[][], scanTiles?: readonly Tile[]): Tile[] {
  waterfrontCensusStats.walks++;
  const out: Tile[] = [];
  const consider = (t: Tile): void => {
    if (t.structure !== 'none' && PIECE_SET.has(t.structure) && isMultiTilePrimary(t)) out.push(t);
  };
  if (scanTiles) {
    for (const t of scanTiles) consider(t);
  } else {
    const h = Math.min(MAP_SIZE, tiles.length);
    for (let y = 0; y < h; y++) {
      const row = tiles[y];
      const w = Math.min(MAP_SIZE, row.length);
      for (let x = 0; x < w; x++) consider(row[x]);
    }
  }
  return out;
}

/**
 * Tiles that hold waterfront pieces. Walked again when the map reported a structural change (`markTileDirty`), a
 * different grid was loaded, or `CENSUS_REWALK_TICKS` macro ticks passed; between walks every reader re-checks the
 * live tile, so a demolished or captured piece is never counted. In a live city `structureDirtyVersion` rises nearly
 * every tick, so the walk runs on most refreshes rather than only after a rare edit. Cost: one row-major read of
 * `structure` per tile (the same walk sim/structureCensus.ts does), measured about 0.3 to 0.6 ms per refresh in a full
 * city; `structureCensus` indexes a fixed set of other types, so it cannot list these four.
 */
function pieceCensus(ctx: WorldContext, scanTiles?: readonly Tile[]): Tile[] {
  const dirtyVersion =
    (ctx as { structureDirtyVersion?: number; renderDirtyVersion?: number }).structureDirtyVersion ??
    (ctx as { renderDirtyVersion?: number }).renderDirtyVersion;
  const tickBucket = Math.floor((ctx.totalTicks ?? 0) / CENSUS_REWALK_TICKS);
  const hit = CENSUS.get(ctx);
  if (hit && hit.tiles === ctx.tiles && hit.dirtyVersion === dirtyVersion && hit.tickBucket === tickBucket) return hit.candidates;
  const next: PieceCensus = { tiles: ctx.tiles, dirtyVersion, tickBucket, candidates: walkForPieces(ctx.tiles, scanTiles) };
  CENSUS.set(ctx, next);
  return next.candidates;
}

/** Forces the next pass to look for pieces again (tests that write tiles without telling the map). */
export function invalidateWaterfrontCache(ctx: WorldContext): void {
  CENSUS.delete(ctx);
}

/** Rebuilds `civ.waterfront` (derived, not saved). */
export function refreshCivWaterfront(
  ctx: WorldContext,
  civ: Civilization,
  /** Row-major list holding every built tile, when the caller has it: saves a whole-map walk. */
  scanTiles?: readonly Tile[]
): void {
  const complexes = collectWaterfrontComplexes(ctx.tiles, civ.id, pieceCensus(ctx, scanTiles));
  let leisureScore = 0;
  let arcadeIncome = 0;
  let berths = 0;
  for (const c of complexes) {
    leisureScore += c.leisureScore;
    arcadeIncome += c.arcadeIncome;
    berths += c.berths;
  }
  civ.waterfront = {
    leisureScore,
    arcadeIncome,
    berths,
    wellbeing: Math.min(WATERFRONT_WELLBEING_CAP, leisureScore / 10),
  };
}

/**
 * Tiles of `civId`'s finished marina berths that a leisure boat may moor at: one water-side tile per operating berth
 * (finished, healthy, with an operating yacht club within `WATERFRONT_LINK_GAP`). Walks the map once per call, so
 * call it when a regatta is set up, not every frame.
 */
export function listBerthTiles(tiles: Tile[][], civId: number): Coord[] {
  const out: Coord[] = [];
  for (const c of collectWaterfrontComplexes(tiles, civId)) out.push(...c.berthTiles);
  out.sort((a, b) => a.y - b.y || a.x - b.x);
  return out;
}
