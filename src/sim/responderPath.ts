/**
 * [review-fix] Street path follower for emergency responders (fire engines, police cars, ambulances, repair crews).
 *
 * The plain mover in units.ts (`moveUnit`) steers greedily at its target and can park at a dead end of the street grid
 * while the road network does connect. A dispatched responder instead plans one street route (breadth-first search over
 * `isRoadPassable` tiles) and then drives it straight run by straight run, tile centre to tile centre, still through
 * `moveUnit` so road speed rules (siren bonus, road tier, funding) are unchanged.
 *
 * Cost: one search when the goal changes (dispatch, or the return home), again only when a tile ahead on the route stops
 * being a road, the unit makes no progress for `ROUTE_STUCK_SEC`, or it is clearly off its route; at most
 * `MAX_ROUTE_REPLANS` times per goal. The search buffers are module-level and reused (one generation stamp, no
 * per-plan clearing); the only allocation is the finished route (an Int32Array of tile indices) when a plan succeeds.
 * Following a route allocates nothing. Routes live in a WeakMap keyed by the unit object, so they are never saved and
 * die with the unit; a load starts with no routes and the first frame plans again.
 *
 * Open drawbridges ([review-fix] D): a drawbridge is a street tile whether it is open or closed (`isRoadPassable`), so a
 * route may cross one. An open bridge ahead is not a stall: the unit drives to the tile before it and waits there
 * (`isWaitingForBridge`), up to `BRIDGE_WAIT_MAX_SEC`, without using up its replans. The bridge opens only while a ship
 * is within about 2 tiles, so it normally closes again within a few seconds. If it is still open after the wait the
 * route is planned once more with open bridges counted as cut (another street, if there is one); with none the goal is
 * given up as unreachable.
 *
 * Deterministic: no randomness; ties go to the first tile in scan / queue order.
 */
import { mustStopForDrawbridge } from '../render3d/dynamic/drawbridgeState.ts';
import { MAP_SIZE, type Tile, type UnitAgent } from '../types.ts';
import { isRoadPassable } from './maritime.ts';

/** A unit off the street (a depot beside it) enters the network at the nearest road tile within this many tiles. */
export const ROUTE_ENTRY_RADIUS = 4;
/** No progress toward the next route point for this long (real seconds) means stuck: plan again from where it is. */
export const ROUTE_STUCK_SEC = 2.5;
/** Most plans for one goal after the first before the goal is given up as unreachable. */
export const MAX_ROUTE_REPLANS = 4;
/** A route point counts as reached within this distance (moveUnit snaps onto its target inside 0.14). */
const POINT_REACHED = 0.15;
/** Progress (tiles) that resets the stuck clock. */
const PROGRESS_EPS = 0.2;
/**
 * [review-fix] Longest a responder waits at one open drawbridge (seconds of the frame clock it drives on). A bridge opens
 * while a ship is within ~2 tiles of it; a ship crosses that in about 3 to 6 s, so this is one full cycle plus a margin.
 */
export const BRIDGE_WAIT_MAX_SEC = 14;

function isOpenBridge(t: Tile | undefined): boolean {
  return t !== undefined && t.structure === 'drawbridge' && t.drawbridgeOpen === true;
}

/**
 * Outcome of one frame of `driveAlongStreets`: still driving ('moving'), at the end of the street route (the caller
 * finishes the last few tiles itself: 'done'), or no street route and no progress driving straight, or re-planned too
 * often ('unreachable': give the job up; nothing moved this frame).
 */
export type StreetStep = 'moving' | 'done' | 'unreachable';

/** A goal: any road tile whose centre is within `range` of the rectangle (x, y, w, h) ends the route. */
export interface StreetGoal {
  /** Identifies the job (incident id, or a negative number for the return home); a new key plans a new route. */
  key: number;
  x: number;
  y: number;
  w: number;
  h: number;
  range: number;
}

interface StreetRoute {
  tiles: Tile[][];
  key: number;
  gx: number;
  gy: number;
  gw: number;
  gh: number;
  range: number;
  /** Tile indices (y * MAP_SIZE + x) from the entry tile to the goal tile; null = no street route (drive straight). */
  path: Int32Array | null;
  /** Index into `path` of the next tile to reach. */
  i: number;
  bestD: number;
  stuckSec: number;
  replans: number;
  /** [review-fix] Seconds spent waiting at the current open drawbridge (0 when none is in the way). */
  waitSec: number;
  /** [review-fix] True during a frame the unit held still at an open drawbridge. */
  waiting: boolean;
}

const ROUTES = new WeakMap<UnitAgent, StreetRoute>();

const N = MAP_SIZE * MAP_SIZE;
let parentBuf: Int32Array | null = null;
let queueBuf: Int32Array | null = null;
let seenBuf: Uint32Array | null = null;
let distBuf: Int32Array | null = null;
let seenGen = 0;

function distToRect(x: number, y: number, w: number, h: number, px: number, py: number): number {
  const dx = Math.max(x - px, 0, px - (x + w));
  const dy = Math.max(y - py, 0, py - (y + h));
  return Math.hypot(dx, dy);
}

function isGoalTile(gx: number, gy: number, gw: number, gh: number, range: number, tx: number, ty: number): boolean {
  return distToRect(gx, gy, gw, gh, tx + 0.5, ty + 0.5) <= range;
}

/** Entry candidates (road tiles near the start), reused: tile index and entry cost in steps. */
const ENTRY_SPAN = 2 * ROUTE_ENTRY_RADIUS + 1;
const entryIdx = new Int32Array(ENTRY_SPAN * ENTRY_SPAN);
const entryCost = new Int32Array(ENTRY_SPAN * ENTRY_SPAN);

/**
 * Plans a street route from (fromX, fromY) to the goal: breadth-first over road tiles (4-neighbour). A unit off the
 * street enters at any road tile within ROUTE_ENTRY_RADIUS; each entry is seeded into the search at its straight-line
 * distance in steps, so the route minimises entry leg plus street steps (a depot on a plateau takes the street beside
 * it, not the one below the cliff that is a tile closer but a long way round). Returns the tile indices (entry tile
 * first, goal tile last), or null when there is no road near the start or no street connection to the goal.
 */
export function planStreetRoute(
  tiles: Tile[][],
  fromX: number,
  fromY: number,
  goal: Pick<StreetGoal, 'x' | 'y' | 'w' | 'h' | 'range'>,
  opts?: { avoidOpenBridges?: boolean } // [review-fix] count an open drawbridge as cut (default: it is a street)
): Int32Array | null {
  const avoidOpen = opts?.avoidOpenBridges === true;
  const fx = Math.floor(fromX);
  const fy = Math.floor(fromY);
  // Collect entry tiles, then sort them by cost (insertion sort; at most 81, stable so ties keep scan order).
  let nEntry = 0;
  // [review-fix] Avoiding open bridges (a unit already waiting beside one): it is on a street, so it enters right here.
  // The wider entry search below would take a street tile across the channel, which it can only reach over the bridge.
  const own = tiles[fy]?.[fx];
  if (avoidOpen && own && isRoadPassable(own) && !isOpenBridge(own)) {
    entryIdx[0] = fy * MAP_SIZE + fx;
    entryCost[0] = 0;
    nEntry = 1;
  }
  for (let y = fy - ROUTE_ENTRY_RADIUS; nEntry === 0 && y <= fy + ROUTE_ENTRY_RADIUS; y++) {
    if (y < 0 || y >= MAP_SIZE) continue;
    for (let x = fx - ROUTE_ENTRY_RADIUS; x <= fx + ROUTE_ENTRY_RADIUS; x++) {
      if (x < 0 || x >= MAP_SIZE) continue;
      const t = tiles[y]?.[x];
      if (!t || !isRoadPassable(t) || (avoidOpen && isOpenBridge(t))) continue;
      const cost = Math.round(Math.hypot(x + 0.5 - fromX, y + 0.5 - fromY));
      let k = nEntry++;
      while (k > 0 && entryCost[k - 1] > cost) {
        entryCost[k] = entryCost[k - 1];
        entryIdx[k] = entryIdx[k - 1];
        k--;
      }
      entryCost[k] = cost;
      entryIdx[k] = y * MAP_SIZE + x;
    }
  }
  if (nEntry === 0) return null;
  if (!parentBuf || !queueBuf || !seenBuf || !distBuf) {
    parentBuf = new Int32Array(N);
    queueBuf = new Int32Array(N);
    seenBuf = new Uint32Array(N);
    distBuf = new Int32Array(N);
  }
  const parent = parentBuf;
  const queue = queueBuf;
  const seen = seenBuf;
  const dist = distBuf;
  seenGen = (seenGen + 1) >>> 0;
  if (seenGen === 0) {
    seen.fill(0);
    seenGen = 1;
  }
  const gen = seenGen;
  const { x: gx, y: gy, w: gw, h: gh, range } = goal;
  let head = 0;
  let tail = 0;
  let nextEntry = 0;
  let found = -1;
  for (;;) {
    // Seed entries as their cost comes up. With nodes queued (FIFO: distances L at the head, then L + 1), entries up to
    // L + 1 join at the back, which keeps the queue ordered; with the queue empty the next entry cost starts a level.
    const level = head < tail ? dist[queue[head]] + 1 : nextEntry < nEntry ? entryCost[nextEntry] : -1;
    if (level < 0) break;
    while (nextEntry < nEntry && entryCost[nextEntry] <= level) {
      const e = entryIdx[nextEntry];
      if (seen[e] !== gen) {
        seen[e] = gen;
        parent[e] = -1;
        dist[e] = entryCost[nextEntry];
        queue[tail++] = e;
      }
      nextEntry++;
    }
    if (head >= tail) continue;
    const cur = queue[head++];
    const cx = cur % MAP_SIZE;
    const cy = (cur - cx) / MAP_SIZE;
    if (isGoalTile(gx, gy, gw, gh, range, cx, cy)) {
      found = cur;
      break;
    }
    const nd = dist[cur] + 1;
    for (let k = 0; k < 4; k++) {
      const nx = cx + (k === 0 ? 1 : k === 1 ? -1 : 0);
      const ny = cy + (k === 2 ? 1 : k === 3 ? -1 : 0);
      if (nx < 0 || ny < 0 || nx >= MAP_SIZE || ny >= MAP_SIZE) continue;
      const ni = ny * MAP_SIZE + nx;
      if (seen[ni] === gen) continue;
      const nt = tiles[ny]?.[nx];
      if (!nt || !isRoadPassable(nt) || (avoidOpen && isOpenBridge(nt))) continue;
      seen[ni] = gen;
      parent[ni] = cur;
      dist[ni] = nd;
      queue[tail++] = ni;
    }
  }
  if (found < 0) return null;
  let len = 0;
  for (let c = found; c !== -1; c = parent[c]) len++;
  const path = new Int32Array(len);
  let k = len - 1;
  for (let c = found; c !== -1; c = parent[c]) path[k--] = c;
  return path;
}

/** Forgets a unit's street route (it plans afresh the next time it drives). */
export function clearStreetRoute(u: UnitAgent): void {
  ROUTES.delete(u);
}

/** [review-fix] True while the unit is holding still at an open drawbridge for it to close (as of its last drive frame). */
export function isWaitingForBridge(u: UnitAgent): boolean {
  return ROUTES.get(u)?.waiting === true;
}

/** The unit's current street route as tile indices, or null (tests and debugging). */
export function peekStreetRoute(u: UnitAgent): Int32Array | null {
  return ROUTES.get(u)?.path ?? null;
}

const PLAN_GOAL = { x: 0, y: 0, w: 1, h: 1, range: 1 };

function replan(r: StreetRoute, u: UnitAgent, avoidOpenBridges = false): void {
  PLAN_GOAL.x = r.gx;
  PLAN_GOAL.y = r.gy;
  PLAN_GOAL.w = r.gw;
  PLAN_GOAL.h = r.gh;
  PLAN_GOAL.range = r.range;
  r.path = planStreetRoute(r.tiles, u.x, u.y, PLAN_GOAL, avoidOpenBridges ? { avoidOpenBridges: true } : undefined);
  r.i = 0;
  r.bestD = Infinity;
  r.stuckSec = 0;
  r.waitSec = 0;
}

/** True while every tile of the route from `from` on is still a road. */
function routeIntact(tiles: Tile[][], path: Int32Array, from: number, to: number): boolean {
  for (let k = from; k <= to; k++) {
    const c = path[k];
    const x = c % MAP_SIZE;
    if (!isRoadPassable(tiles[(c - x) / MAP_SIZE]?.[x])) return false;
  }
  return true;
}

/**
 * One frame of driving toward `goal` along the streets. Sets `u.tx/u.ty` and calls `move` (units.ts `moveUnit`, land
 * mode) at `speed`. With no street route it drives straight at (directX, directY), the old behaviour, and reports
 * Unreachable once that makes no progress for ROUTE_STUCK_SEC.
 */
export function driveAlongStreets(
  tiles: Tile[][],
  u: UnitAgent,
  dt: number,
  speed: number,
  goal: StreetGoal,
  directX: number,
  directY: number,
  move: (u: UnitAgent, dt: number, speed: number) => boolean
): StreetStep {
  let r = ROUTES.get(u);
  if (r) r.waiting = false; // [review-fix]
  if (
    !r ||
    r.tiles !== tiles ||
    r.key !== goal.key ||
    r.gx !== goal.x ||
    r.gy !== goal.y ||
    r.gw !== goal.w ||
    r.gh !== goal.h ||
    r.range !== goal.range
  ) {
    r = {
      tiles,
      key: goal.key,
      gx: goal.x,
      gy: goal.y,
      gw: goal.w,
      gh: goal.h,
      range: goal.range,
      path: null,
      i: 0,
      bestD: Infinity,
      stuckSec: 0,
      replans: 0,
      waitSec: 0,
      waiting: false,
    };
    ROUTES.set(u, r);
    replan(r, u);
  }
  const path = r.path;
  if (!path) {
    // No street connection: drive straight (cross-country), give up once that stalls.
    if (r.stuckSec >= ROUTE_STUCK_SEC) return 'unreachable';
    u.tx = directX;
    u.ty = directY;
    move(u, dt, speed);
    const d = Math.hypot(u.tx - u.x, u.ty - u.y);
    if (d < r.bestD - PROGRESS_EPS) {
      r.bestD = d;
      r.stuckSec = 0;
    } else if (d > POINT_REACHED) {
      r.stuckSec += dt;
    }
    return 'moving';
  }
  if (r.i >= path.length) return 'done';
  // The end of the straight run that starts at path[i] (the entry leg, i = 0, is its own run).
  let j = r.i;
  if (r.i > 0) {
    const d0 = path[r.i] - path[r.i - 1];
    while (j + 1 < path.length && path[j + 1] - path[j] === d0) j++;
  }
  if (!routeIntact(tiles, path, r.i, j)) return replanOrGiveUp(r, u);
  // [review-fix] An open drawbridge on this run: drive to the tile before it, then wait for it to close.
  const here = Math.floor(u.y) * MAP_SIZE + Math.floor(u.x);
  let bk = -1;
  const hx = here % MAP_SIZE;
  const hy = (here - hx) / MAP_SIZE;
  const hereTile = tiles[hy]?.[hx];
  let onSpan = isOpenBridge(hereTile); // it opened under the unit: drive off rather than wait on the raised deck
  // Only tiles beyond the unit count: the run still lists the ones it has already driven over.
  const at = path.indexOf(here, Math.max(r.i - 1, 0));
  for (let k = Math.max(r.i, at + 1, 1); k <= j; k++) {
    const bc: number = path[k];
    const bx = bc % MAP_SIZE;
    const by = (bc - bx) / MAP_SIZE;
    const bt = tiles[by]?.[bx];
    if (!isOpenBridge(bt)) {
      onSpan = false;
    } else if (!onSpan || mustStopForDrawbridge(hereTile, hx, hy, bt, bx, by)) {
      bk = k; // ahead of the unit, or the leaf ahead of one still on the fixed approach deck
      break;
    }
  }
  if (bk >= 0) {
    const ac = path[bk - 1];
    const ax = ac % MAP_SIZE;
    const ay = (ac - ax) / MAP_SIZE;
    u.tx = ax + 0.5;
    u.ty = ay + 0.5;
    if (Math.hypot(u.tx - u.x, u.ty - u.y) > POINT_REACHED) {
      // Still on the way to the approach tile: an ordinary drive (moveUnit never overshoots its target).
      move(u, dt, speed);
      const da = Math.hypot(u.tx - u.x, u.ty - u.y);
      if (da < r.bestD - PROGRESS_EPS) {
        r.bestD = da;
        r.stuckSec = 0;
      } else if (da > POINT_REACHED) {
        r.stuckSec += dt;
        if (r.stuckSec >= ROUTE_STUCK_SEC) return replanOrGiveUp(r, u);
      }
      return 'moving';
    }
    r.waiting = true;
    r.waitSec += dt;
    r.bestD = Infinity;
    r.stuckSec = 0;
    if (r.waitSec >= BRIDGE_WAIT_MAX_SEC) return bridgeWaitExpired(r, u);
    return 'moving';
  }
  r.waitSec = 0;
  const c = path[j];
  const cx = c % MAP_SIZE;
  const cy = (c - cx) / MAP_SIZE;
  u.tx = cx + 0.5;
  u.ty = cy + 0.5;
  // Off route (pushed aside, or a save restored it elsewhere): further from the run end than the run is long.
  const before = Math.hypot(u.tx - u.x, u.ty - u.y);
  const runLen = r.i === 0 ? ROUTE_ENTRY_RADIUS * 1.5 : j - r.i + 1;
  if (before > runLen + 1.5) return replanOrGiveUp(r, u);
  move(u, dt, speed);
  const d = Math.hypot(u.tx - u.x, u.ty - u.y);
  if (d <= POINT_REACHED) {
    r.i = j + 1;
    r.bestD = Infinity;
    r.stuckSec = 0;
    // Check the rest of the route once per corner (cheap) so a demolished street is noticed before the unit gets there.
    if (r.i < path.length && !routeIntact(tiles, path, r.i, path.length - 1)) return replanOrGiveUp(r, u);
    return 'moving'; // 'done' from the next frame, so the caller's own last leg does not move twice in this one
  }
  if (d < r.bestD - PROGRESS_EPS) {
    r.bestD = d;
    r.stuckSec = 0;
  } else {
    r.stuckSec += dt;
    if (r.stuckSec >= ROUTE_STUCK_SEC) return replanOrGiveUp(r, u);
  }
  return 'moving';
}

/** [review-fix] The bridge stayed open for the whole wait: try another street once, else give the goal up. */
function bridgeWaitExpired(r: StreetRoute, u: UnitAgent): StreetStep {
  r.replans++;
  if (r.replans <= MAX_ROUTE_REPLANS) {
    replan(r, u, true);
    if (r.path) return 'moving';
  }
  r.path = null;
  r.bestD = 0;
  r.stuckSec = ROUTE_STUCK_SEC;
  return 'unreachable';
}

function replanOrGiveUp(r: StreetRoute, u: UnitAgent): StreetStep {
  r.replans++;
  if (r.replans > MAX_ROUTE_REPLANS) {
    r.path = null;
    r.bestD = 0;
    r.stuckSec = ROUTE_STUCK_SEC;
    return 'unreachable';
  }
  replan(r, u);
  return 'moving';
}
