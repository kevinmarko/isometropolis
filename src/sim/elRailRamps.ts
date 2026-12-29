/**
 * AD9 el-rail ramps: an elevated rail viaduct never meets ground track directly. Where a viaduct (a tile with an
 * `el_rail` elevatedDeck) runs onto plain ground `rail_track` along its axis, or stops on open ground, a ramp is
 * inserted: up to two tiles whose deck carries `isRamp`, `rampConnectDir` (the downhill cardinal direction, towards
 * the ground track or the open end), `rampLen` (1 or 2), `rampStep` (0 = low tile, 1 = the tile touching the viaduct)
 * and `rampOrigin` (what the tile is underneath: a player viaduct tile, or plain ground track).
 * The renderer draws a sloped deck on retaining walls (roads/elevated.ts `emitElRailRampTile`) and every height
 * query (vehicles, track, overlays) follows the same eased profile (`elRailRampFraction`).
 *
 * The ramp set is recomputed from scratch from the *base* topology every time: the player's viaduct tiles (level
 * decks and viaduct-origin ramps), ground track (plain, or under a ground-origin ramp), level crossings and the
 * ground under the viaduct. The fix-up never changes that base, so a second run plans exactly the same ramps and
 * changes nothing (idempotent, and it converges in one pass). A ramp that no longer belongs (the viaduct was
 * extended past it, its viaduct or track was removed) goes back to what it was: a viaduct tile becomes level deck
 * again and is never deleted; a ground tile becomes plain track.
 *
 * Where the ramp goes, in order of preference (first join in row-major order claims its tiles):
 *  1. On the ground side: the joining rail_track tile and the next one beyond it (straight), so the elevated span
 *     keeps its full length over whatever it crosses.
 *  2. Otherwise on the viaduct side: the end deck tile and the one behind it, when they stand on open ground
 *     (never over a road or a building, which a sloping deck would cut into).
 *  3. Otherwise a single steep ramp tile on the ground side; for a tile that cannot slope (a level crossing, rail
 *     bridge, station or depot, or ground track with a branch leaving across the axis) a single steep ramp on the
 *     viaduct's end tile instead, again only over open ground.
 *     Viaduct-side ramps (2 and 3b) never take a T / L junction tile of the viaduct itself (a viaduct neighbour
 *     across the axis): the branch deck would meet a sloped tile, so that join is left alone (4).
 *  4. Otherwise the join is left as it is (a step, as before AD9): stable, never oscillating.
 *
 * Ground track that meets the viaduct end from the side (a T or L at the join: the joining track tile has track,
 * a crossing or a rail building across the viaduct's axis) never carries a ramp itself, its branch arms would be
 * buried under a sloping deck. Cases 1 and 3a skip such a tile (case 1 also a pair whose far tile is one), so the
 * viaduct's own end tiles slope down to it and the ground track joins the ramp's low end exactly as at a T or L
 * junction at grade (the ground tile's rail mask already counts the ramp as rail and the ramp draws its rails
 * straight to the tile edge, so the renderer needs nothing extra).
 *
 * Open ends (after every join has claimed its tiles): a viaduct end with exactly one viaduct neighbour and no ground
 * track, crossing or rail building beside it comes down to the ground on its own last tiles, so a line dragged across
 * empty land has a ramp at both ends. Two tiles when both stand on open ground, run straight and leave a level tile
 * before the next corner, junction or opposite open end; otherwise one steep tile (a straight line of 3 or 4); a line
 * of 1 or 2 tiles, or an end over a road, water or a building, stays raised. Extending the viaduct levels the ramp
 * and ramps the new end; Rail Track laid from the foot takes the ramp over (rules 1 to 3).
 *
 * `syncElRailRamps` runs at the start of every evaluateCitySystems pass but only recomputes when the rail / deck
 * topology may have changed (WorldState.railTopologyVersion, bumped by markTileDirty near el-rail tiles), after a
 * full render invalidation (load, undo) or every few dozen ticks as a safety net; a recompute scans the map once
 * and stops there when it holds no el-rail tile. Deterministic: no randomness, fixed visiting order.
 */
import type { CardinalDir8, Tile } from '../types.ts';
import { MAP_SIZE } from '../types.ts';
import {
  resolveBuildingFootprint,
  stationAcceptsElRailStep,
} from './stationAlignment.ts';

type Card = 0 | 2 | 4 | 6;
const CARDS: readonly Card[] = [0, 2, 4, 6];
const VEC: Record<Card, readonly [number, number]> = { 0: [0, -1], 2: [1, 0], 4: [0, 1], 6: [-1, 0] };

/** A level viaduct tile (el-rail deck, not a ramp). */
export function isElRailDeck(t: Tile | undefined): boolean {
  return Boolean(t && t.elevatedDeck?.kind === 'el_rail' && !t.elevatedDeck.isRamp && !t.isTunnel && !t.tunnelTube);
}

export function isElRailRamp(t: Tile | undefined): boolean {
  return Boolean(t && t.elevatedDeck?.kind === 'el_rail' && t.elevatedDeck.isRamp);
}

/** Plain ground track a ramp can start from or be built on. */
export function isGroundTrack(t: Tile | undefined): boolean {
  return Boolean(t && t.structure === 'rail_track' && !t.elevatedDeck && !t.isTunnel && !t.tunnelTube && !t.hasRailCrossing);
}

/** A ramp the fix-up laid over ground track (saves from before `rampOrigin`: inferred from the tile underneath). */
function isGroundOriginRamp(t: Tile, tiles?: Tile[][]): boolean {
  const d = t.elevatedDeck;
  if (!d || d.kind !== 'el_rail' || !d.isRamp) return false;
  if (d.rampOrigin) return d.rampOrigin === 'ground';
  // Old save (no rampOrigin). The old crossing shape was a single steep ramp on a viaduct tile whose downhill
  // neighbour is a level crossing: that is a viaduct tile even when track runs underneath it.
  if (tiles && d.rampLen === 1 && d.rampConnectDir !== undefined) {
    const [dx, dy] = VEC[d.rampConnectDir as Card] ?? [0, 0];
    if (isFixedJoin(at(tiles, t.x + dx, t.y + dy))) return false;
  }
  return t.structure === 'rail_track';
}

/**
 * A tile of the player's viaduct: a level el-rail deck, or one the fix-up turned into a ramp. The el-rail tool
 * treats these as already built; it builds over ground-origin ramps (they are track underneath).
 */
export function isPlayerElRail(t: Tile | undefined, tiles?: Tile[][]): boolean {
  if (!t || t.elevatedDeck?.kind !== 'el_rail' || t.isTunnel || t.tunnelTube) return false;
  return !isGroundOriginRamp(t, tiles);
}

/** Ground track for planning: plain track, or track under a ramp the fix-up laid (that ramp may move or go). */
function isBaseGroundTrack(t: Tile | undefined, tiles?: Tile[][]): boolean {
  if (!t || t.structure !== 'rail_track' || t.isTunnel || t.tunnelTube || t.hasRailCrossing) return false;
  return !t.elevatedDeck || isGroundOriginRamp(t, tiles);
}

function isLevelCrossing(t: Tile | undefined): boolean {
  return Boolean(t && t.hasRailCrossing && t.structure === 'road' && !t.elevatedDeck);
}

/** Ground-only fixed rail building join (rail bridge or transit depot): cannot carry an elevated deck or slope. */
function isAlwaysGroundRailBuilding(t: Tile | undefined): boolean {
  if (!t || t.elevatedDeck || t.isTunnel || t.tunnelTube) return false;
  return t.structure === 'rail_bridge' || t.structure === 'transit_depot';
}

/**
 * True when an `el_rail` viaduct tile `(vx, vy)` stepping `(dx, dy)` into `n` meets an adaptive rail building
 * (`train_station`, `grand_central`, `freight_depot`, `transit_portal`) at an aligned elevated mouth.
 */
function isElevatedBuildingMouthJoin(tiles: Tile[][], vx: number, vy: number, n: Tile | undefined): boolean {
  if (!n || n.elevatedDeck || n.isTunnel || n.tunnelTube) return false;
  return stationAcceptsElRailStep(tiles, vx, vy, n);
}

/**
 * True when an adaptive station / freight depot sits directly between an incoming `el_rail` viaduct on `(vx, vy)`
 * and plain ground-only rail on its opposite in-line side (grade-transition join requiring a ramp on the viaduct side).
 */
function isGradeTransitionBuildingJoin(
  tiles: Tile[][],
  vx: number,
  vy: number,
  dx: number,
  dy: number,
  n: Tile | undefined
): boolean {
  if (!n || n.elevatedDeck || n.isTunnel || n.tunnelTube) return false;
  if (isAlwaysGroundRailBuilding(n)) return true;
  if (n.structure === 'transit_portal') return false;
  if (
    n.structure !== 'train_station' &&
    n.structure !== 'grand_central' &&
    n.structure !== 'grand_central_hall' &&
    n.structure !== 'transit_hub' &&
    n.structure !== 'freight_depot'
  ) {
    return false;
  }
  if (!stationAcceptsElRailStep(tiles, vx, vy, n)) return false;
  const fp = resolveBuildingFootprint(tiles, n);
  if (!fp) return false;

  let hasOppositeElRail = false;
  let hasOppositeGroundRail = false;
  const checkOpp = (ox: number, oy: number): void => {
    const opp = at(tiles, ox, oy);
    if (!opp) return;
    if (isPlayerElRail(opp, tiles)) hasOppositeElRail = true;
    else if (isBaseGroundTrack(opp, tiles) || isLevelCrossing(opp) || opp.structure === 'rail_bridge') {
      hasOppositeGroundRail = true;
    }
  };

  if (dx > 0) {
    for (let ry = 0; ry < fp.h; ry++) checkOpp(fp.ox + fp.w, fp.oy + ry);
  } else if (dx < 0) {
    for (let ry = 0; ry < fp.h; ry++) checkOpp(fp.ox - 1, fp.oy + ry);
  } else if (dy > 0) {
    for (let rx = 0; rx < fp.w; rx++) checkOpp(fp.ox + rx, fp.oy + fp.h);
  } else if (dy < 0) {
    for (let rx = 0; rx < fp.w; rx++) checkOpp(fp.ox + rx, fp.oy - 1);
  }

  return !hasOppositeElRail && hasOppositeGroundRail;
}

/** Legacy 1-tile check used for old-save ground-origin ramp inference and perpendicular ground-track branch checks. */
function isRailBuildingJoin(t: Tile | undefined): boolean {
  if (!t || t.elevatedDeck || t.isTunnel || t.tunnelTube) return false;
  return (
    t.structure === 'rail_bridge' ||
    t.structure === 'train_station' ||
    t.structure === 'grand_central' ||
    t.structure === 'grand_central_hall' ||
    t.structure === 'transit_hub' ||
    t.structure === 'transit_portal' ||
    t.structure === 'freight_depot' ||
    t.structure === 'transit_depot'
  );
}

/** A ground join that cannot carry a ramp: a level crossing or a ground rail building. */
function isFixedJoin(t: Tile | undefined): boolean {
  return isLevelCrossing(t) || isRailBuildingJoin(t);
}

function isFixedViaductJoin(
  tiles: Tile[][],
  vx: number,
  vy: number,
  dx: number,
  dy: number,
  n: Tile | undefined
): boolean {
  return isLevelCrossing(n) || isGradeTransitionBuildingJoin(tiles, vx, vy, dx, dy, n);
}

/** Open ground a sloping deck may stand on (no road, building or water under it). */
function isOpenGround(t: Tile | undefined): boolean {
  return Boolean(t && t.structure === 'none' && t.terrain !== 'water' && t.terrain !== 'lava' && t.elevation > 0 && !t.isTunnel && !t.tunnelTube);
}

function at(tiles: Tile[][], x: number, y: number): Tile | undefined {
  if (x < 0 || y < 0 || x >= MAP_SIZE || y >= MAP_SIZE) return undefined;
  return tiles[y]?.[x];
}

/** Axis a viaduct tile runs along: from its viaduct neighbours, else adjacent ground rail, else its roadDir (ramps keep it on the axis). */
function deckAxisIsNS(tiles: Tile[][], t: Tile): boolean {
  const ns = isPlayerElRail(at(tiles, t.x, t.y - 1), tiles) || isPlayerElRail(at(tiles, t.x, t.y + 1), tiles);
  const ew = isPlayerElRail(at(tiles, t.x + 1, t.y), tiles) || isPlayerElRail(at(tiles, t.x - 1, t.y), tiles);
  if (ns && !ew) return true;
  if (ew && !ns) return false;
  const d = t.elevatedDeck;
  // No viaduct neighbour to say which way it runs (a one-tile click defaults roadDir to EW): lean on whatever it
  // would join, ground track, a level crossing or a rail building. Ramps already carry their axis in rampConnectDir.
  if (!ns && !ew && d && !d.isRamp) {
    const joins = (nx: number, ny: number): boolean => {
      const n = at(tiles, nx, ny);
      return (
        isBaseGroundTrack(n, tiles) ||
        isLevelCrossing(n) ||
        isAlwaysGroundRailBuilding(n) ||
        isElevatedBuildingMouthJoin(tiles, t.x, t.y, n)
      );
    };
    const gns = joins(t.x, t.y - 1) || joins(t.x, t.y + 1);
    const gew = joins(t.x + 1, t.y) || joins(t.x - 1, t.y);
    if (gns && !gew) return true;
    if (gew && !gns) return false;
  }
  const rd = d?.isRamp ? d.rampConnectDir : d?.roadDir;
  return !(rd === 2 || rd === 6);
}

interface RampSpec {
  down: Card;
  len: 1 | 2;
  step: 0 | 1;
}

function sameRamp(t: Tile, s: RampSpec, origin: 'ground' | 'viaduct'): boolean {
  const d = t.elevatedDeck;
  return Boolean(
    d && d.kind === 'el_rail' && d.isRamp && d.rampConnectDir === s.down && d.rampLen === s.len && d.rampStep === s.step && d.rampOrigin === origin
  );
}

function rampDeck(
  s: RampSpec,
  origin: 'ground' | 'viaduct',
  prev?: Tile['elevatedDeck']
): NonNullable<Tile['elevatedDeck']> {
  return {
    kind: 'el_rail',
    roadDir: s.down as CardinalDir8,
    isRamp: true,
    rampConnectDir: s.down as CardinalDir8,
    rampLen: s.len,
    rampStep: s.step,
    rampOrigin: origin,
    ...(origin === 'viaduct' && prev?.level !== undefined ? { level: prev.level } : {}),
  };
}

function hasCurvedOrDiagDeck(t: Tile | undefined): boolean {
  const d = t?.elevatedDeck;
  return Boolean(d && d.kind === 'el_rail' && (d.curveGeom !== undefined || (d.diagEdges ?? 0) !== 0));
}

/** Plans the ramp set for the viaduct tiles in `viaduct` (row-major indices). Pure: reads the base topology only. */
function planRamps(tiles: Tile[][], viaduct: readonly number[]): Map<number, RampSpec> {
  const claimed = new Map<number, RampSpec>();
  /** Viaduct tiles a planned ramp leans on: they must stay level. */
  const level = new Set<number>();
  const idxOf = (x: number, y: number): number => y * MAP_SIZE + x;
  const isV = (x: number, y: number): boolean => isPlayerElRail(at(tiles, x, y), tiles);
  /** A viaduct tile with a viaduct neighbour across the axis (a T / L junction): it must stay level. */
  const isJunction = (x: number, y: number, ns: boolean): boolean => (ns ? isV(x - 1, y) || isV(x + 1, y) : isV(x, y - 1) || isV(x, y + 1));
  const free = (i: number): boolean => !claimed.has(i) && !level.has(i);
  /** Ground track, crossing or rail building across the viaduct's axis from (x, y): a branch leaving that tile sideways. */
  const hasBranch = (x: number, y: number, ns: boolean): boolean => {
    const side = (sx: number, sy: number): boolean => {
      const n = at(tiles, sx, sy);
      return isBaseGroundTrack(n, tiles) || isFixedJoin(n);
    };
    return ns ? side(x - 1, y) || side(x + 1, y) : side(x, y - 1) || side(x, y + 1);
  };

  for (const ei of viaduct) {
    const x = ei % MAP_SIZE;
    const y = (ei - x) / MAP_SIZE;
    const e = tiles[y][x];
    const ns = deckAxisIsNS(tiles, e);
    for (const d of CARDS) {
      if (ns !== (d === 0 || d === 4)) continue;
      const [dx, dy] = VEC[d];
      if (isV(x + dx, y + dy)) continue;
      const g1 = at(tiles, x + dx, y + dy);
      const fixed = isFixedViaductJoin(tiles, x, y, dx, dy, g1);
      if (!fixed && !isBaseGroundTrack(g1, tiles)) continue;
      // The joining tile cannot slope: a level crossing / grade-transition rail building, or ground track with a T / L branch.
      const crossing = fixed || hasBranch(x + dx, y + dy, ns);
      // The end tile already slopes for another join: it cannot also be the top of this one.
      if (claimed.has(ei)) continue;
      const g1i = idxOf(x + dx, y + dy);
      const g2i = idxOf(x + 2 * dx, y + 2 * dy);
      const bi = idxOf(x - dx, y - dy);
      const b2i = idxOf(x - 2 * dx, y - 2 * dy);
      // 1. Ground side, two tiles: g1 touches the viaduct (step 1), g2 touches the ground (step 0). Not when another
      //    viaduct starts right after g2 (the slope would end in that viaduct's cliff).
      if (
        !crossing &&
        isBaseGroundTrack(at(tiles, x + 2 * dx, y + 2 * dy), tiles) &&
        !hasBranch(x + 2 * dx, y + 2 * dy, ns) &&
        !isV(x + 3 * dx, y + 3 * dy) &&
        free(g1i) &&
        free(g2i)
      ) {
        claimed.set(g1i, { down: d, len: 2, step: 1 });
        claimed.set(g2i, { down: d, len: 2, step: 0 });
        level.add(ei);
        continue;
      }
      // 2. Viaduct side, two tiles: the end deck tile is the low step, the one behind it the high step. Not when the
      //    deck it leans on is itself the far end at a level crossing: that end needs its own (steep) ramp, so both
      //    ends take one steep tile each instead.
      if (
        !(isV(x - 2 * dx, y - 2 * dy) && isFixedViaductJoin(tiles, x - 2 * dx, y - 2 * dy, -dx, -dy, at(tiles, x - 3 * dx, y - 3 * dy))) &&
        isOpenGround(e) &&
        !hasCurvedOrDiagDeck(e) &&
        !isJunction(x, y, ns) &&
        !isJunction(x - dx, y - dy, ns) &&
        isV(x - dx, y - dy) &&
        isOpenGround(at(tiles, x - dx, y - dy)) &&
        !hasCurvedOrDiagDeck(at(tiles, x - dx, y - dy)) &&
        isV(x - 2 * dx, y - 2 * dy) &&
        free(ei) &&
        free(bi) &&
        !claimed.has(b2i)
      ) {
        claimed.set(ei, { down: d, len: 2, step: 0 });
        claimed.set(bi, { down: d, len: 2, step: 1 });
        level.add(b2i);
        continue;
      }
      // 3a. One steep tile on the ground side (not when g2 is another viaduct: that would be a cliff).
      if (!crossing && free(g1i) && !isV(x + 2 * dx, y + 2 * dy)) {
        claimed.set(g1i, { down: d, len: 1, step: 0 });
        level.add(ei);
        continue;
      }
      // 3b. A level crossing cannot slope: the viaduct's end tile becomes one steep ramp down to it, over open
      //     ground only (a ramp over a road would lift the cars on it).
      if (
        crossing &&
        isOpenGround(e) &&
        !hasCurvedOrDiagDeck(e) &&
        !isJunction(x, y, ns) &&
        isV(x - dx, y - dy) &&
        free(ei) &&
        !claimed.has(bi)
      ) {
        claimed.set(ei, { down: d, len: 1, step: 0 });
        level.add(bi);
        continue;
      }
      // 4. No valid ramp position: leave the join alone.
    }
  }

  // Open ends: a viaduct that stops with nothing to join comes down to the ground on its own last tiles.
  for (const ei of viaduct) {
    const x = ei % MAP_SIZE;
    const y = (ei - x) / MAP_SIZE;
    const d = openEndDir(tiles, x, y);
    if (d === null || !free(ei) || !isOpenGround(tiles[y][x]) || hasCurvedOrDiagDeck(tiles[y][x])) continue;
    const [dx, dy] = VEC[d];
    const ns = d === 0 || d === 4;
    // (x - n * dx, y - n * dy) walks back up the line from the open end
    const bx = x - dx;
    const by = y - dy;
    const b2x = x - 2 * dx;
    const b2y = y - 2 * dy;
    const bi = idxOf(bx, by);
    if (claimed.has(bi)) continue;
    if (
      isOpenGround(at(tiles, bx, by)) &&
      !hasCurvedOrDiagDeck(at(tiles, bx, by)) &&
      !isJunction(bx, by, ns) &&
      isV(b2x, b2y) &&
      !isJunction(b2x, b2y, ns) &&
      openEndDir(tiles, b2x, b2y) === null &&
      openEndDir(tiles, x - 3 * dx, y - 3 * dy) === null &&
      free(bi) &&
      !claimed.has(idxOf(b2x, b2y))
    ) {
      claimed.set(ei, { down: d, len: 2, step: 0 });
      claimed.set(bi, { down: d, len: 2, step: 1 });
      level.add(idxOf(b2x, b2y));
    } else if (openEndDir(tiles, bx, by) === null) {
      claimed.set(ei, { down: d, len: 1, step: 0 });
      level.add(bi);
    }
  }
  return claimed;
}

/**
 * The downhill direction of an open viaduct end at (x, y): a viaduct tile with exactly one viaduct neighbour and no
 * ground track, crossing or rail building on any side. Null for every other tile.
 */
function openEndDir(tiles: Tile[][], x: number, y: number): Card | null {
  const self = at(tiles, x, y);
  if (!isPlayerElRail(self, tiles) || hasCurvedOrDiagDeck(self)) return null;
  let down: Card | null = null;
  let neighbours = 0;
  for (const d of CARDS) {
    const [dx, dy] = VEC[d];
    const n = at(tiles, x + dx, y + dy);
    if (isPlayerElRail(n, tiles)) {
      neighbours++;
      down = ((d + 4) % 8) as Card;
    } else if (
      isBaseGroundTrack(n, tiles) ||
      isLevelCrossing(n) ||
      isAlwaysGroundRailBuilding(n) ||
      isElevatedBuildingMouthJoin(tiles, x, y, n)
    ) {
      return null;
    }
  }
  return neighbours === 1 ? down : null;
}

/**
 * True when the viaduct tile at (x, y) is an end of the line that is still up in the air: a level deck with at most
 * one viaduct neighbour, no ramp beyond it and no aligned station/depot/portal mouth beside it. Call after the ramp fix-up.
 */
export function isElRailRaisedEnd(tiles: Tile[][], x: number, y: number): boolean {
  const self = at(tiles, x, y);
  if (!isElRailDeck(self) || hasCurvedOrDiagDeck(self)) return false;
  let neighbours = 0;
  for (const d of CARDS) {
    const [dx, dy] = VEC[d];
    const n = at(tiles, x + dx, y + dy);
    if (isElRailRamp(n) && !isPlayerElRail(n, tiles)) return false; // a ramp on the ground track beyond
    if (isElevatedBuildingMouthJoin(tiles, x, y, n)) return false;
    if (n && n.structure === 'transit_depot' && !n.elevatedDeck && !n.isTunnel && !n.tunnelTube) return false;
    if (isPlayerElRail(n, tiles)) neighbours++;
  }
  return neighbours <= 1;
}

/**
 * Recomputes the el-rail ramp set and applies it. Returns the tiles it changed (callers mark them render-dirty).
 * Idempotent: a second call with unchanged base topology returns [].
 */
export function ensureElRailRamps(tiles: Tile[][]): Tile[] {
  const elRail: number[] = [];
  for (let y = 0; y < MAP_SIZE; y++) {
    const row = tiles[y];
    if (!row) continue;
    for (let x = 0; x < MAP_SIZE; x++) {
      const d = row[x].elevatedDeck;
      if (d !== undefined && d.kind === 'el_rail') elRail.push(y * MAP_SIZE + x);
    }
  }
  const changed: Tile[] = [];
  if (elRail.length === 0) return changed;

  const viaduct: number[] = [];
  for (const i of elRail) {
    const x = i % MAP_SIZE;
    if (isPlayerElRail(tiles[(i - x) / MAP_SIZE][x], tiles)) viaduct.push(i);
  }
  const plan = planRamps(tiles, viaduct);

  // Existing el-rail tiles: viaduct tiles take their planned ramp or go back to level deck; ground-origin ramps take
  // their planned ramp or are removed (plain track again).
  for (const i of elRail) {
    const x = i % MAP_SIZE;
    const t = tiles[(i - x) / MAP_SIZE][x];
    const spec = plan.get(i);
    if (isPlayerElRail(t, tiles)) {
      const d = t.elevatedDeck!;
      if (spec) {
        if (!sameRamp(t, spec, 'viaduct')) {
          t.elevatedDeck = rampDeck(spec, 'viaduct', d);
          changed.push(t);
        }
      } else if (d.isRamp) {
        t.elevatedDeck = {
          kind: 'el_rail',
          roadDir: (d.rampConnectDir ?? d.roadDir ?? 4) as CardinalDir8,
          ...(d.curveGeom !== undefined ? { curveGeom: d.curveGeom } : {}),
          ...(d.diagEdges !== undefined ? { diagEdges: d.diagEdges } : {}),
          ...(d.level !== undefined ? { level: d.level } : {}),
        };
        changed.push(t);
      }
      plan.delete(i);
    } else if (isGroundOriginRamp(t, tiles)) {
      if (spec && isBaseGroundTrack(t, tiles)) {
        if (!sameRamp(t, spec, 'ground')) {
          t.elevatedDeck = rampDeck(spec, 'ground');
          changed.push(t);
        }
      } else {
        t.elevatedDeck = undefined;
        changed.push(t);
      }
      plan.delete(i);
    }
  }
  // New ramps on plain ground track.
  for (const [i, spec] of plan) {
    const x = i % MAP_SIZE;
    const t = tiles[(i - x) / MAP_SIZE][x];
    t.elevatedDeck = rampDeck(spec, 'ground');
    changed.push(t);
  }
  return changed;
}

/** True when a change at (x, y) can alter the ramp plan: an el-rail tile within Manhattan distance 3. */
export function touchesElRail(tiles: Tile[][], x: number, y: number): boolean {
  for (let dy = -3; dy <= 3; dy++) {
    const rem = 3 - Math.abs(dy);
    for (let dx = -rem; dx <= rem; dx++) {
      if (at(tiles, x + dx, y + dy)?.elevatedDeck?.kind === 'el_rail') return true;
    }
  }
  return false;
}

/** Ticks between unconditional recomputes (covers tile writes that skipped markTileDirty): 36 macro ticks is about 50 s at 1x. */
export const EL_RAIL_RESYNC_TICKS = 36;

interface RampSyncState {
  topo: number;
  full: number;
  tick: number;
}
const SYNC = new WeakMap<Tile[][], RampSyncState>();

/** The world fields the gate reads (all optional: without them every call recomputes). */
export interface ElRailRampSyncSource {
  tiles: Tile[][];
  railTopologyVersion?: number;
  renderFullDirtyVersion?: number;
  totalTicks?: number;
  markTileDirty?: (x: number, y: number) => void;
}

/**
 * evaluateCitySystems entry point: runs `ensureElRailRamps` only when the rail / deck topology may have changed
 * since the last run on these tiles, and marks the changed tiles render-dirty. Returns the number of changed tiles.
 */
export function syncElRailRamps(w: ElRailRampSyncSource): number {
  const tiles = w.tiles;
  const topo = w.railTopologyVersion;
  const full = w.renderFullDirtyVersion ?? 0;
  const tick = w.totalTicks ?? 0;
  const prev = SYNC.get(tiles);
  if (
    topo !== undefined &&
    prev &&
    prev.topo === topo &&
    prev.full === full &&
    tick >= prev.tick &&
    tick - prev.tick < EL_RAIL_RESYNC_TICKS
  ) {
    return 0;
  }
  const changed = ensureElRailRamps(tiles);
  for (const t of changed) w.markTileDirty?.(t.x, t.y);
  // Read the version after marking: our own marks must not trigger another recompute.
  if (w.railTopologyVersion !== undefined) {
    SYNC.set(tiles, { topo: w.railTopologyVersion, full: w.renderFullDirtyVersion ?? 0, tick });
  }
  return changed.length;
}

/**
 * Height fraction (0 = ground track level, 1 = viaduct deck level) at tile-local (fx, fz) of a ramp tile.
 * An eased (smoothstep) vertical curve over the ramp's length, level where it meets the track and the deck.
 */
export function elRailRampFraction(t: Tile, fx: number, fz: number): number {
  const d = t.elevatedDeck;
  if (!d || d.kind !== 'el_rail' || !d.isRamp) return 1;
  const down = (d.rampConnectDir ?? 4) as Card;
  // Distance from the tile's downhill edge, 0..1
  const fromLow = down === 0 ? fz : down === 4 ? 1 - fz : down === 2 ? 1 - fx : fx;
  const len = d.rampLen ?? 1;
  const g = ((d.rampStep ?? 0) + Math.max(0, Math.min(1, fromLow))) / len;
  return g * g * (3 - 2 * g);
}
