/**
 * Where a train can go from one tile to the next.
 *
 * Ground track and an Elevated Rail viaduct are two separate levels: a viaduct passing over or beside track is not a
 * junction. A train changes level only
 *  - on a ramp (sim/elRailRamps.ts), along the ramp's own axis: downhill to the track, uphill to the viaduct;
 *  - at a rail station, depot or portal, which serves both levels from any side;
 *  - where a viaduct end runs straight onto track (a join too tight for a ramp).
 *
 * The search walks (tile, level) nodes. Only a viaduct tile with track under it has two; every other tile has one, so
 * away from viaducts the paths are exactly those of `findShortestGridPath` (same neighbour order).
 */
import type { Coord, Tile } from '../types.ts';
import { MAP_SIZE } from '../types.ts';
import { isPlayerElRail } from './elRailRamps.ts';

export const RAIL_GROUND = 0;
export const RAIL_DECK = 1;
export type RailLevel = typeof RAIL_GROUND | typeof RAIL_DECK;

/**
 * What a train stands on at one (tile, level) node. `link` serves every level: a rail stop, or a tile the caller lets
 * through that carries no track (a line anchor, a subway bore).
 */
type NodeKind = 'ground' | 'deck' | 'ramp' | 'link';

function isRailStop(t: Tile): boolean {
  const s = t.structure;
  return s === 'train_station' || s === 'grand_central' || s === 'freight_depot' || s === 'transit_portal';
}

function isRamp(t: Tile): boolean {
  return t.elevatedDeck?.kind === 'el_rail' && Boolean(t.elevatedDeck.isRamp);
}

function hasDeck(t: Tile): boolean {
  return t.elevatedDeck?.kind === 'el_rail' && !t.elevatedDeck.isRamp;
}

function hasGroundTrack(t: Tile): boolean {
  return t.structure === 'rail_track' || t.structure === 'rail_bridge' || Boolean(t.hasRailCrossing) || t.tunnelTube?.kind === 'rail';
}

/** The kind of the node at `level` on `t`, or null when the tile has nothing at that level. */
function nodeKind(t: Tile, level: RailLevel): NodeKind | null {
  // Stops and ramps are one node, kept on the ground slot.
  if (isRailStop(t)) return level === RAIL_GROUND ? 'link' : null;
  if (isRamp(t)) return level === RAIL_GROUND ? 'ramp' : null;
  const deck = hasDeck(t);
  if (level === RAIL_DECK) return deck ? 'deck' : null;
  if (hasGroundTrack(t)) return 'ground';
  return deck ? null : 'link';
}

const DX: readonly number[] = [1, -1, 0, 0, 1, 1, -1, -1];
const DY: readonly number[] = [0, 0, 1, -1, -1, 1, 1, -1];

/** The `diagEdges` bit for the diagonal step (dx, dy): NE 1, SE 2, SW 4, NW 8. */
function diagBit(dx: number, dy: number): number {
  return dx > 0 ? (dy < 0 ? 1 : 2) : dy > 0 ? 4 : 8;
}

/** Whether a ramp's own axis runs along the step (dx, dy) leaving it, and if so whether that way is downhill. */
function rampSide(t: Tile, dx: number, dy: number): 'down' | 'up' | null {
  const dir = dy === -1 ? 0 : dx === 1 ? 2 : dy === 1 ? 4 : 6;
  const down = t.elevatedDeck?.rampConnectDir ?? 4;
  if (dir === down) return 'down';
  return dir === (down + 4) % 8 ? 'up' : null;
}

function rampAccepts(ramp: Tile, other: NodeKind, dx: number, dy: number): boolean {
  const side = rampSide(ramp, dx, dy);
  if (side === null) return false;
  if (other === 'ramp' || other === 'link') return true;
  return side === 'down' ? other === 'ground' : other === 'deck';
}

/**
 * A viaduct end running straight onto track without a ramp: the viaduct goes on, if at all, only directly behind the
 * deck tile, and the track tile ahead has no viaduct over it.
 */
function isEndJoin(tiles: Tile[][], deck: Tile, ground: Tile): boolean {
  if (hasDeck(ground)) return false;
  const dx = ground.x - deck.x;
  const dy = ground.y - deck.y;
  for (let d = 0; d < 4; d++) {
    if (DX[d] === -dx && DY[d] === -dy) continue;
    if (isPlayerElRail(tiles[deck.y + DY[d]]?.[deck.x + DX[d]], tiles)) return false;
  }
  return true;
}

/** True when a train at (a, ka) can move to the tile (b, kb) next to it. */
function canStep(tiles: Tile[][], a: Tile, ka: NodeKind, b: Tile, kb: NodeKind): boolean {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  if (dx !== 0 && dy !== 0) {
    // Diagonal corridors are laid on the ground only.
    if (ka === 'deck' || ka === 'ramp' || kb === 'deck' || kb === 'ramp') return false;
    return ((a.diagEdges ?? 0) & diagBit(dx, dy)) !== 0 || ((b.diagEdges ?? 0) & diagBit(-dx, -dy)) !== 0;
  }
  if (ka === 'ramp' && !rampAccepts(a, kb, dx, dy)) return false;
  if (kb === 'ramp' && !rampAccepts(b, ka, -dx, -dy)) return false;
  if (ka === 'ramp' || kb === 'ramp' || ka === 'link' || kb === 'link' || ka === kb) return true;
  return ka === 'deck' ? isEndJoin(tiles, a, b) : isEndJoin(tiles, b, a);
}

/**
 * `canStep` for callers that run their own search over adjacent tiles. False when either tile has nothing at the
 * level asked for.
 */
export function canRailStep(tiles: Tile[][], a: Tile, aLevel: RailLevel, b: Tile, bLevel: RailLevel): boolean {
  const ka = nodeKind(a, aLevel);
  const kb = nodeKind(b, bLevel);
  return ka !== null && kb !== null && canStep(tiles, a, ka, b, kb);
}

/** Whether `t` has a node at `level` (see `canRailStep`). */
export function hasRailLevel(t: Tile, level: RailLevel): boolean {
  return nodeKind(t, level) !== null;
}

/**
 * The level a train is on at each tile of a stored line path (paths keep coordinates only). Where both levels would
 * do, as along a viaduct built over its own track, `prefer` wins. A tile the path cannot be followed into (a stale
 * path) starts a new run.
 */
export function railPathLevels(tiles: Tile[][], path: readonly Coord[], prefer: RailLevel): RailLevel[] {
  const order: readonly RailLevel[] = prefer === RAIL_DECK ? [RAIL_DECK, RAIL_GROUND] : [RAIL_GROUND, RAIL_DECK];
  // from[i][l]: the level at i - 1 that reaches (i, l); -1 starts a run; undefined means (i, l) is not on the route.
  const from: Array<Array<number | undefined>> = [];
  for (let i = 0; i < path.length; i++) {
    const t = tiles[path[i].y]?.[path[i].x];
    const prev = i > 0 ? tiles[path[i - 1].y]?.[path[i - 1].x] : undefined;
    const here: Array<number | undefined> = [undefined, undefined];
    if (t && prev && Math.max(Math.abs(t.x - prev.x), Math.abs(t.y - prev.y)) === 1) {
      for (const l of order) {
        here[l] = order.find((p) => from[i - 1][p] !== undefined && canRailStep(tiles, prev, p, t, l));
      }
    }
    if (here[0] === undefined && here[1] === undefined) {
      for (const l of order) if (!t || hasRailLevel(t, l)) here[l] = -1;
    }
    from.push(here);
  }
  const levels = new Array<RailLevel>(path.length);
  let next: number = -1;
  for (let i = path.length - 1; i >= 0; i--) {
    const l: RailLevel = next >= 0 ? (next as RailLevel) : (order.find((o) => from[i][o] !== undefined) ?? RAIL_GROUND);
    levels[i] = l;
    next = from[i][l] ?? -1;
  }
  return levels;
}

const NODES = MAP_SIZE * MAP_SIZE * 2;
const VISITED = new Uint32Array(NODES);
const PARENT = new Int32Array(NODES);
const DIST = new Int16Array(NODES);
const QUEUE = new Int32Array(NODES);
let stamp = 0;

export interface RailSearchOptions {
  maxSteps?: number;
  /** Tiles the train may use. Anything let through that carries no track acts as a stop (line anchors, subway). */
  passable: (x: number, y: number) => boolean;
  /** The level the train is on at the start tile. Ignored when that tile has nothing at that level. */
  startLevel?: RailLevel;
}

export interface RailPath {
  path: Coord[];
  /** `levels[i]` is the level the train is on at `path[i]` (ramps and stops report ground). */
  levels: RailLevel[];
}

export interface RailVisit {
  x: number;
  y: number;
  level: RailLevel;
  dist: number;
}

/** Breadth-first walk over rail nodes from `start`. `visit` returns true to stop. Returns the node stopped at, or -1. */
function walk(
  tiles: Tile[][],
  start: Coord,
  opts: RailSearchOptions,
  visit: (node: number, x: number, y: number, dist: number) => boolean,
  goal?: Coord
): number {
  const startTile = tiles[start.y]?.[start.x];
  if (!startTile || !opts.passable(start.x, start.y)) return -1;
  const maxSteps = opts.maxSteps ?? 380;
  if (++stamp >= 0xfffffffe) {
    VISITED.fill(0);
    stamp = 1;
  }
  let tail = 0;
  const seed = (level: RailLevel): void => {
    if (nodeKind(startTile, level) === null) return;
    const node = (start.y * MAP_SIZE + start.x) * 2 + level;
    VISITED[node] = stamp;
    PARENT[node] = -1;
    DIST[node] = 0;
    QUEUE[tail++] = node;
  };
  if (opts.startLevel !== undefined) seed(opts.startLevel);
  if (tail === 0) {
    seed(RAIL_GROUND);
    seed(RAIL_DECK);
  }
  for (let i = 0; i < tail; i++) {
    if (visit(QUEUE[i], start.x, start.y, 0)) return QUEUE[i];
  }

  for (let head = 0; head < tail; head++) {
    const cur = QUEUE[head];
    const dist = DIST[cur];
    if (dist >= maxSteps) continue;
    const idx = cur >> 1;
    const cx = idx % MAP_SIZE;
    const cy = (idx / MAP_SIZE) | 0;
    const ct = tiles[cy][cx];
    const ck = nodeKind(ct, (cur & 1) as RailLevel)!;
    for (let d = 0; d < 8; d++) {
      const nx = cx + DX[d];
      const ny = cy + DY[d];
      if (nx < 0 || ny < 0 || nx >= MAP_SIZE || ny >= MAP_SIZE) continue;
      const nt = tiles[ny]?.[nx];
      if (!nt) continue;
      if (goal && dist + 1 + Math.max(Math.abs(nx - goal.x), Math.abs(ny - goal.y)) > maxSteps) continue;
      for (let level = 0; level < 2; level++) {
        const node = (ny * MAP_SIZE + nx) * 2 + level;
        if (VISITED[node] === stamp) continue;
        const nk = nodeKind(nt, level as RailLevel);
        if (nk === null || !canStep(tiles, ct, ck, nt, nk) || !opts.passable(nx, ny)) continue;
        VISITED[node] = stamp;
        PARENT[node] = cur;
        DIST[node] = dist + 1;
        QUEUE[tail++] = node;
        if (visit(node, nx, ny, dist + 1)) return node;
      }
    }
  }
  return -1;
}

/** Shortest train route from `start` to `goal` (either level at the goal), or null. */
export function findRailRoute(tiles: Tile[][], start: Coord, goal: Coord, opts: RailSearchOptions): RailPath | null {
  if (goal.x < 0 || goal.y < 0 || goal.x >= MAP_SIZE || goal.y >= MAP_SIZE) return null;
  if (!opts.passable(goal.x, goal.y)) return null;
  const end = walk(tiles, start, opts, (_node, x, y) => x === goal.x && y === goal.y, goal);
  if (end < 0) return null;
  const path: Coord[] = [];
  const levels: RailLevel[] = [];
  for (let node = end; node !== -1; node = PARENT[node]) {
    const idx = node >> 1;
    path.push({ x: idx % MAP_SIZE, y: (idx / MAP_SIZE) | 0 });
    levels.push((node & 1) as RailLevel);
  }
  path.reverse();
  levels.reverse();
  return { path, levels };
}

/** Every node a train can reach from `start`, in breadth-first order (a two-level tile can appear twice). */
export function visitRailNetwork(tiles: Tile[][], start: Coord, opts: RailSearchOptions, visit: (v: RailVisit) => void): void {
  walk(tiles, start, opts, (node, x, y, dist) => {
    visit({ x, y, level: (node & 1) as RailLevel, dist });
    return false;
  });
}
