/**
 * Pure geometry of an expressway overpass (a ground expressway tile with `hasOverpass` over a street or rail): the
 * path its deck takes across the tile, how it climbs and lands, and the lift it has at any point. No three.js and no
 * mesh, so the deck builder (overpassDeck.ts), the surface road builder, the traffic heights and the chunk
 * signature all read the same numbers.
 *
 * The deck follows the highway's own centreline: straight, bent (a quarter curve) or diagonal. On each side it
 * either
 *  - 'span':     carries on level into another overpass tile,
 *  - 'approach': eases down to grade over the neighbouring plain expressway tile (straight, bend or diagonal; no
 *                side road), or
 *  - 'end':      has nothing to land on (road end, junction, bridge, tunnel, ramp, interchange), so it lands inside
 *                its own tile on a short ramp instead. It is never drawn at grade.
 * Everything here reads at most OVERPASS_INFLUENCE_RADIUS tiles out from the overpass tile.
 */
import { CardinalDir8, Tile, getRailCurveGeom } from '../../types.ts';
import { getEffectiveRoadStyle } from '../../sim/constants.ts';
import { computeRoadTileTopology, OVERPASS_LIFT, OVERPASS_RAMP } from './splines.ts';

export { OVERPASS_LIFT, OVERPASS_RAMP };

/** Length of the climb inside an overpass tile whose side has no approach tile (path units). */
export const OVERPASS_END_RAMP = 0.3;

/** Unit step towards a neighbour (dx, dy in -1..1), orthogonal or diagonal. */
export interface Arm {
  dx: number;
  dy: number;
}

const ORTHO: readonly Arm[] = [
  { dx: 0, dy: -1 },
  { dx: 1, dy: 0 },
  { dx: 0, dy: 1 },
  { dx: -1, dy: 0 },
];
const DIAG: ReadonlyArray<Arm & { bit: number; opp: number }> = [
  { dx: 1, dy: -1, bit: 1, opp: 4 },
  { dx: 1, dy: 1, bit: 2, opp: 8 },
  { dx: -1, dy: 1, bit: 4, opp: 1 },
  { dx: -1, dy: -1, bit: 8, opp: 2 },
];

export type SideKind = 'span' | 'approach' | 'end';

export interface OverpassSpan {
  tx: number;
  ty: number;
  /** The two ends of the deck's path through the tile (a -> b). */
  armA: Arm;
  armB: Arm;
  /** Deck centreline through the tile, edge a to edge b, as [x, z] with cumulative length. */
  path: Array<[number, number]>;
  cum: number[];
  sideA: SideKind;
  sideB: SideKind;
  /** Orthogonal sides (N=1 E=2 S=4 W=8) of the street or rail running under the deck. */
  crossMask: number;
}

const sameArm = (a: Arm, b: Arm): boolean => a.dx === b.dx && a.dy === b.dy;
const oppositeArm = (a: Arm): Arm => ({ dx: -a.dx, dy: -a.dy });
const orthoBit = (a: Arm): number => (a.dy === -1 ? 1 : a.dx === 1 ? 2 : a.dy === 1 ? 4 : 8);

function smoothstep01(t: number): number {
  const c = Math.max(0, Math.min(1, t));
  return c * c * (3 - 2 * c);
}

/** A plain at-grade expressway road tile (the kind an overpass deck can sit on or ramp down onto). */
function isGroundHighwayRoad(t: Tile | undefined): t is Tile {
  return Boolean(
    t && t.structure === 'road' && t.roadStyle === 'highway' && !t.elevatedDeck && !t.isTunnel && !t.tunnelTube
  );
}

/** A tile an expressway runs on or into: road, ramp, interchange, bridge, tunnel portal or elevated deck. */
function isHighwayLike(t: Tile | undefined): boolean {
  if (!t) return false;
  if (t.structure === 'road') return t.roadStyle === 'highway' || t.roadStyle === 'highway_elevated';
  if (t.structure === 'highway_ramp' || t.structure === 'highway_interchange') return true;
  if (t.structure === 'bridge') return t.roadStyle === 'highway' || t.roadStyle === 'highway_elevated';
  if (t.tunnelTube?.kind === 'road') return t.tunnelTube.roadStyle === 'highway';
  return t.elevatedDeck?.kind === 'highway';
}

/** A ground expressway tile that carries an overpass deck. */
export function isOverpassTile(t: Tile | undefined): boolean {
  return Boolean(t && t.hasOverpass && isGroundHighwayRoad(t));
}

/** Unit step for a CardinalDir8 (0 N, 1 NE, 2 E, 3 SE, 4 S, 5 SW, 6 W, 7 NW). */
const DIR8: readonly Arm[] = [
  { dx: 0, dy: -1 },
  { dx: 1, dy: -1 },
  { dx: 1, dy: 0 },
  { dx: 1, dy: 1 },
  { dx: 0, dy: 1 },
  { dx: -1, dy: 1 },
  { dx: -1, dy: 0 },
  { dx: -1, dy: -1 },
];

/** An arm towards an expressway; `weak` ones (ramp, interchange) are only trusted when they agree with the drag axis. */
interface HighwayArm extends Arm {
  weak: boolean;
}

/** True when orthogonal neighbour `nt` runs parallel beside `self` rather than inline along `arm`. */
function isParallelHighwayBeside(self: Tile | undefined, nt: Tile | undefined, arm: Arm): boolean {
  if (!self || !nt || (arm.dx !== 0 && arm.dy !== 0)) return false;
  if (nt.structure !== 'road' || nt.roadStyle !== 'highway' || nt.isTunnel) return false;
  const runNS = arm.dx !== 0; // arm steps E/W -> parallel highway carriageways run N/S
  const sNS = self.roadDir === 0 || self.roadDir === 4;
  const sEW = self.roadDir === 2 || self.roadDir === 6;
  const nNS = nt.roadDir === 0 || nt.roadDir === 4;
  const nEW = nt.roadDir === 2 || nt.roadDir === 6;
  return runNS ? sNS && nNS : sEW && nEW;
}

/**
 * How neighbour `nt`, lying in direction `arm` from the overpass tile, relates to it: 'strong' (a ground expressway,
 * bridge or tunnel portal that runs into the tile), 'weak' (a ramp whose connect direction points here, or an
 * interchange: it may be joining from the side) or null (it does not connect: an elevated deck, a parallel partner
 * carriageway beside us, or a ramp leading elsewhere).
 */
function armStrength(self: Tile | undefined, nt: Tile | undefined, arm: Arm): 'strong' | 'weak' | null {
  if (!nt) return null;
  if (isParallelHighwayBeside(self, nt, arm)) return null;
  if (nt.structure === 'highway_interchange') return 'weak';
  const deck = nt.elevatedDeck;
  if (nt.structure === 'highway_ramp' || deck?.isRamp) {
    if (deck?.kind === 'el_rail') return null;
    const cd = deck?.rampConnectDir;
    if (cd === undefined) return null;
    const c = DIR8[cd];
    // The ramp's connect end must point back at the overpass tile
    return c && c.dx === -arm.dx && c.dy === -arm.dy ? 'weak' : null;
  }
  if (deck) return null; // an elevated deck running past
  if (nt.structure === 'road') return nt.roadStyle === 'highway' && !nt.isTunnel ? 'strong' : null;
  if (nt.structure === 'bridge') return nt.roadStyle === 'highway' ? 'strong' : null;
  if (nt.tunnelTube?.kind === 'road') return nt.tunnelTube.roadStyle === 'highway' ? 'strong' : null;
  return null;
}

/** Arms of tile (x, y) that lead to an expressway it genuinely connects to (orthogonal, plus diagonal where a diagEdges bit joins them). */
function highwayArms(tiles: Tile[][], x: number, y: number): HighwayArm[] {
  const self = tiles[y]?.[x];
  const out: HighwayArm[] = [];
  for (const a of ORTHO) {
    const k = armStrength(self, tiles[y + a.dy]?.[x + a.dx], a);
    if (k) out.push({ ...a, weak: k === 'weak' });
  }
  if (self) {
    for (const d of DIAG) {
      const nt = tiles[y + d.dy]?.[x + d.dx];
      if (!nt || !isHighwayLike(nt)) continue;
      if (((self.diagEdges ?? 0) & d.bit) !== 0 || ((nt.diagEdges ?? 0) & d.opp) !== 0) out.push({ dx: d.dx, dy: d.dy, weak: false });
    }
  }
  return out;
}

/** The direction an overpass tile's highway was dragged along (roadDir), else inferred from its neighbours. */
function dragArms(tiles: Tile[][], x: number, y: number): [Arm, Arm] {
  const t = tiles[y]?.[x];
  const dir = t?.roadDir as CardinalDir8 | undefined;
  switch (dir) {
    case 0:
    case 4:
      return [ORTHO[0], ORTHO[2]];
    case 1:
    case 5:
      return [DIAG[0], DIAG[2]];
    case 3:
    case 7:
      return [DIAG[3], DIAG[1]];
    case 2:
    case 6:
      return [ORTHO[3], ORTHO[1]];
    default: {
      // No usable drag direction: line up with whichever way the highway neighbours lie, east-west by default
      const arms = highwayArms(tiles, x, y);
      const ns = arms.some((a) => a.dx === 0) && !arms.some((a) => a.dy === 0);
      return ns ? [ORTHO[0], ORTHO[2]] : [ORTHO[3], ORTHO[1]];
    }
  }
}

/**
 * The two arms the highway enters and leaves overpass tile (x, y) by. The drag axis (roadDir) wins whenever every
 * neighbour off that axis is only weak (a ramp or interchange beside the tile); a bend needs a genuinely connected
 * expressway tile on the off-axis side.
 */
function throughArms(tiles: Tile[][], x: number, y: number): [Arm, Arm] {
  const arms = highwayArms(tiles, x, y);
  const dir = tiles[y]?.[x]?.roadDir;
  if (dir !== undefined && dir >= 0 && dir <= 7) {
    const drag = dragArms(tiles, x, y);
    const onAxis = (a: Arm): boolean => sameArm(a, drag[0]) || sameArm(a, drag[1]);
    if (arms.filter((a) => !onAxis(a)).every((a) => a.weak)) return drag;
  }
  if (arms.length === 2) return [arms[0], arms[1]];
  if (arms.length === 1) return [arms[0], oppositeArm(arms[0])];
  return dragArms(tiles, x, y);
}

function buildPath(tx: number, ty: number, a: Arm, b: Arm): { path: Array<[number, number]>; cum: number[] } {
  const cx = tx + 0.5;
  const cz = ty + 0.5;
  const pa: [number, number] = [cx + a.dx * 0.5, cz + a.dy * 0.5];
  const pb: [number, number] = [cx + b.dx * 0.5, cz + b.dy * 0.5];
  const path: Array<[number, number]> = [];
  const opposite = a.dx === -b.dx && a.dy === -b.dy;
  const n = opposite ? 8 : 12;
  for (let i = 0; i <= n; i++) {
    const u = i / n;
    if (opposite) path.push([pa[0] + (pb[0] - pa[0]) * u, pa[1] + (pb[1] - pa[1]) * u]);
    else {
      const iu = 1 - u;
      path.push([iu * iu * pa[0] + 2 * iu * u * cx + u * u * pb[0], iu * iu * pa[1] + 2 * iu * u * cz + u * u * pb[1]]);
    }
  }
  const cum = [0];
  for (let i = 1; i < path.length; i++) {
    cum.push(cum[i - 1] + Math.hypot(path[i][0] - path[i - 1][0], path[i][1] - path[i - 1][1]));
  }
  return { path, cum };
}

/** Distance along `path` of the point nearest (x, z). */
function projectOnPath(path: Array<[number, number]>, cum: number[], x: number, z: number): number {
  let best = Infinity;
  let bestS = 0;
  for (let i = 0; i < path.length - 1; i++) {
    const [x0, z0] = path[i];
    const [x1, z1] = path[i + 1];
    const sx = x1 - x0;
    const sz = z1 - z0;
    const l2 = sx * sx + sz * sz || 1;
    const u = Math.max(0, Math.min(1, ((x - x0) * sx + (z - z0) * sz) / l2));
    const d = Math.hypot(x - (x0 + sx * u), z - (z0 + sz * u));
    if (d < best) {
      best = d;
      bestS = cum[i] + (cum[i + 1] - cum[i]) * u;
    }
  }
  return bestS;
}

/**
 * A plain expressway tile the deck can land on: at grade, no overpass of its own and exactly two roads leaving it
 * (the one towards the overpass and one more, straight or bent). Returns its two arms, else null.
 */
function approachArms(tiles: Tile[][], x: number, y: number): [Arm, Arm] | null {
  const t = tiles[y]?.[x];
  if (!isGroundHighwayRoad(t) || t.hasOverpass) return null;
  const topo = computeRoadTileTopology(tiles, x, y);
  if (topo.armCount !== 2) return null;
  const arms: Arm[] = [];
  for (const a of ORTHO) if ((topo.orthoMask & orthoBit(a)) !== 0) arms.push(a);
  for (const d of DIAG) if ((topo.diagMask & d.bit) !== 0) arms.push({ dx: d.dx, dy: d.dy });
  return arms.length === 2 ? [arms[0], arms[1]] : null;
}

/** Does overpass tile m (next to n in direction `from`, as seen from m: `from` points at n) carry its deck towards n? */
function overpassPointsAt(tiles: Tile[][], mx: number, my: number, towards: Arm): boolean {
  if (!isOverpassTile(tiles[my]?.[mx])) return false;
  const [a, b] = throughArms(tiles, mx, my);
  return sameArm(a, towards) || sameArm(b, towards);
}

function classifySide(tiles: Tile[][], tx: number, ty: number, arm: Arm): SideKind {
  const nx = tx + arm.dx;
  const ny = ty + arm.dy;
  if (overpassPointsAt(tiles, nx, ny, oppositeArm(arm))) return 'span';
  const ap = approachArms(tiles, nx, ny);
  if (ap && (sameArm(ap[0], oppositeArm(arm)) || sameArm(ap[1], oppositeArm(arm)))) return 'approach';
  return 'end';
}

function isUnderpassConnTile(self: Tile | undefined, ct: Tile | undefined): boolean {
  if (!ct) return false;
  if (ct.structure === 'road' && !ct.isTunnel && !isHighwayLike(ct)) return true;
  if (
    ct.structure === 'pedestrian_street' ||
    ct.structure === 'roundabout' ||
    ct.structure === 'toll_booth' ||
    ((ct.structure === 'bridge' || ct.structure === 'drawbridge') && !isHighwayLike(ct))
  ) {
    return true;
  }
  return Boolean(self?.hasRailCrossing && (ct.structure === 'rail_track' || ct.hasRailCrossing));
}

function hasOuterUnderpassFlank(tiles: Tile[][], self: Tile | undefined, tx: number, ty: number, arm: Arm): boolean {
  let cx = tx + arm.dx;
  let cy = ty + arm.dy;
  for (let k = 0; k < 4; k++) {
    const ct = tiles[cy]?.[cx];
    if (!ct) return false;
    if (isOverpassTile(ct) && isParallelHighwayBeside(self, ct, arm)) {
      cx += arm.dx;
      cy += arm.dy;
      continue;
    }
    return isUnderpassConnTile(self, ct);
  }
  return false;
}

/** The street or rail sides under an overpass tile: its road arms that are not part of the highway (including across parallel multi-lane overpasses). */
function crossRoadMask(tiles: Tile[][], tx: number, ty: number, a: Arm, b: Arm): number {
  const self = tiles[ty]?.[tx];
  const mask = computeRoadTileTopology(tiles, tx, ty).orthoMask;
  let hwy = 0;
  for (const arm of ORTHO) {
    const nt = tiles[ty + arm.dy]?.[tx + arm.dx];
    if (isHighwayLike(nt) || sameArm(arm, a) || sameArm(arm, b)) hwy |= orthoBit(arm);
  }
  let out = mask & ~hwy;
  // Multi-lane parallel expressway overpass: keep the cross-street continuous across shared interior overpass edges
  // whenever a non-highway street (or rail) enters on one flank and exits on the opposite flank.
  for (const arm of ORTHO) {
    if (sameArm(arm, a) || sameArm(arm, b)) continue;
    const nt = tiles[ty + arm.dy]?.[tx + arm.dx];
    if (isOverpassTile(nt) && isParallelHighwayBeside(self, nt, arm)) {
      if (hasOuterUnderpassFlank(tiles, self, tx, ty, arm) && hasOuterUnderpassFlank(tiles, self, tx, ty, oppositeArm(arm))) {
        out |= orthoBit(arm);
      }
    }
  }
  return out;
}

/** Street or rail sides (N=1 E=2 S=4 W=8) under overpass tile (x, y), without building its deck path. 0 for a non-overpass tile. */
export function overpassCrossMask(tiles: Tile[][], tx: number, ty: number): number {
  if (!isOverpassTile(tiles[ty]?.[tx])) return 0;
  const [a, b] = throughArms(tiles, tx, ty);
  return crossRoadMask(tiles, tx, ty, a, b);
}

/** How an overpass tile's deck runs through it, or null when the tile carries no overpass. */
export function overpassSpanAt(tiles: Tile[][], tx: number, ty: number): OverpassSpan | null {
  if (!isOverpassTile(tiles[ty]?.[tx])) return null;
  const [armA, armB] = throughArms(tiles, tx, ty);
  const { path, cum } = buildPath(tx, ty, armA, armB);
  return {
    tx,
    ty,
    armA,
    armB,
    path,
    cum,
    sideA: classifySide(tiles, tx, ty, armA),
    sideB: classifySide(tiles, tx, ty, armB),
    crossMask: crossRoadMask(tiles, tx, ty, armA, armB),
  };
}

/**
 * Is something moving with `heading` ((dx, dz), need not be unit) passing UNDER the deck rather than along it? True
 * when its heading is well off (over 60 degrees) the deck's direction at (x, z). A zero heading counts as crossing.
 */
function crossesDeck(span: OverpassSpan, x: number, z: number, heading: readonly [number, number]): boolean {
  const hl = Math.hypot(heading[0], heading[1]);
  if (hl < 1e-6) return true;
  // Tangent of the deck path at the point nearest (x, z)
  let best = Infinity;
  let tx = 1;
  let tz = 0;
  for (let i = 0; i < span.path.length - 1; i++) {
    const [x0, z0] = span.path[i];
    const [x1, z1] = span.path[i + 1];
    const sx = x1 - x0;
    const sz = z1 - z0;
    const l2 = sx * sx + sz * sz || 1;
    const u = Math.max(0, Math.min(1, ((x - x0) * sx + (z - z0) * sz) / l2));
    const d = Math.hypot(x - (x0 + sx * u), z - (z0 + sz * u));
    if (d < best) {
      best = d;
      const l = Math.sqrt(l2);
      tx = sx / l;
      tz = sz / l;
    }
  }
  return Math.abs((heading[0] * tx + heading[1] * tz) / hl) < 0.5;
}

/** Lift of the deck at (x, z) inside its own overpass tile. */
function spanLift(span: OverpassSpan, x: number, z: number): number {
  const total = span.cum[span.cum.length - 1];
  const s = projectOnPath(span.path, span.cum, x, z);
  let f = 1;
  if (span.sideA === 'end') f = Math.min(f, smoothstep01(s / OVERPASS_END_RAMP));
  if (span.sideB === 'end') f = Math.min(f, smoothstep01((total - s) / OVERPASS_END_RAMP));
  return OVERPASS_LIFT * f;
}

/** Path of an approach tile from the edge facing the overpass (`towards`) outward, as [x, z] with cumulative length. */
function approachPath(tx: number, ty: number, arms: [Arm, Arm], towards: Arm): { path: Array<[number, number]>; cum: number[] } {
  const other = sameArm(arms[0], towards) ? arms[1] : arms[0];
  return buildPath(tx, ty, towards, other);
}

/**
 * Height of the overpass deck above the road surface at world (x, z): level over an overpass tile and a gap between
 * two of them, climbing in-tile at an end with nothing to land on, easing to grade over an approach tile. 0 anywhere
 * else. The deck geometry and the traffic heights both use this, so cars ride exactly on the deck.
 */
export function overpassLift(tiles: Tile[][], x: number, z: number, heading?: readonly [number, number]): number {
  const tx = Math.floor(x);
  const ty = Math.floor(z);
  const t = tiles[ty]?.[tx];
  if (!isGroundHighwayRoad(t)) return 0;
  if (t.hasOverpass) {
    const span = overpassSpanAt(tiles, tx, ty);
    if (!span) return 0;
    if (heading && span.crossMask !== 0 && crossesDeck(span, x, z, heading)) return 0;
    return spanLift(span, x, z);
  }
  // Cheap reject: an approach tile has an overpass tile next to it
  let near = false;
  for (let dy = -1; dy <= 1 && !near; dy++) {
    for (let dx = -1; dx <= 1; dx++) {
      if ((dx !== 0 || dy !== 0) && tiles[ty + dy]?.[tx + dx]?.hasOverpass) {
        near = true;
        break;
      }
    }
  }
  if (!near) return 0;
  const arms = approachArms(tiles, tx, ty);
  if (!arms) return 0;
  let lift = 0;
  let carried = 0;
  for (const arm of arms) {
    if (!overpassPointsAt(tiles, tx + arm.dx, ty + arm.dy, oppositeArm(arm))) continue;
    carried++;
    const { path, cum } = approachPath(tx, ty, arms, arm);
    const total = cum[cum.length - 1];
    const s = projectOnPath(path, cum, x, z);
    const ramp = Math.min(OVERPASS_RAMP, total);
    lift = Math.max(lift, OVERPASS_LIFT * (1 - smoothstep01(s / ramp)));
  }
  return carried === 2 ? OVERPASS_LIFT : lift;
}

/** Cheap zero-allocation check: true only when (tx, ty) or one of its 8 neighbours has `hasOverpass`. */
export function hasNearbyOverpass(tiles: Tile[][], tx: number, ty: number): boolean {
  for (let dy = -1; dy <= 1; dy++) {
    const row = tiles[ty + dy];
    if (!row) continue;
    for (let dx = -1; dx <= 1; dx++) {
      if (row[tx + dx]?.hasOverpass) return true;
    }
  }
  return false;
}

/** Points [x, lift, z] along the deck of overpass tile (tx, ty), including the stretch it reaches into approach tiles. */
export function overpassDeckPoints(tiles: Tile[][], tx: number, ty: number): Array<[number, number, number]> | null {
  const span = overpassSpanAt(tiles, tx, ty);
  if (!span) return null;
  const outPts: Array<[number, number, number]> = [];
  // How far the deck reaches past this tile on a side: nothing onto another overpass (it draws its own tile),
  // half a gap tile when the far side is also an overpass, else the ramp
  const reachPts = (arm: Arm, side: SideKind): Array<[number, number, number]> => {
    if (side !== 'approach') return [];
    const nx = tx + arm.dx;
    const ny = ty + arm.dy;
    const ap = approachArms(tiles, nx, ny);
    if (!ap) return [];
    const { path, cum } = approachPath(nx, ny, ap, oppositeArm(arm));
    const total = cum[cum.length - 1];
    const other = sameArm(ap[0], oppositeArm(arm)) ? ap[1] : ap[0];
    const gap = overpassPointsAt(tiles, nx + other.dx, ny + other.dy, oppositeArm(other));
    const reach = gap ? total * 0.5 : Math.min(OVERPASS_RAMP, total);
    const ramp = Math.min(OVERPASS_RAMP, total);
    const out: Array<[number, number, number]> = [];
    const n = Math.max(2, Math.round(reach / 0.07));
    for (let i = 1; i <= n; i++) {
      const d = (reach * i) / n;
      let k = 1;
      while (k < cum.length - 1 && cum[k] < d) k++;
      const u = (d - cum[k - 1]) / Math.max(1e-6, cum[k] - cum[k - 1]);
      const px = path[k - 1][0] + (path[k][0] - path[k - 1][0]) * u;
      const pz = path[k - 1][1] + (path[k][1] - path[k - 1][1]) * u;
      const lift = gap ? OVERPASS_LIFT : OVERPASS_LIFT * (1 - smoothstep01(projectOnPath(path, cum, px, pz) / ramp));
      out.push([px, lift, pz]);
    }
    return out;
  };
  const before = reachPts(span.armA, span.sideA).reverse();
  const after = reachPts(span.armB, span.sideB);
  for (const p of before) outPts.push(p);
  // The deck's own path, a few extra samples for the in-tile ramps
  for (const [px, pz] of span.path) outPts.push([px, spanLift(span, px, pz), pz]);
  for (const p of after) outPts.push(p);
  return outPts;
}

/**
 * How far from an overpass tile a change can alter how it draws: its approach tile (1), that tile's other neighbour
 * for the gap check (2), and the tiles that decide whether an overpass there points back at us (3).
 */
export const OVERPASS_INFLUENCE_RADIUS = 3;

/** Length of the climb inside a rail-over-road overpass tile whose side has no approach tile (path units). */
export const RAIL_OVERPASS_END_RAMP = 0.24;

/** True when `t` is a non-highway ground road tile carrying a grade-separated rail overpass. */
export function isRailOverRoadOverpassTile(t: Tile | undefined): boolean {
  if (!t || t.structure !== 'road' || !t.hasOverpass || !t.hasRailCrossing || t.isTunnel || t.tunnelTube) {
    return false;
  }
  const style = getEffectiveRoadStyle(t);
  return style !== 'highway' && style !== 'highway_elevated';
}

/** Zero-allocation check: true when (tx, ty) or any of its 8 neighbours is a non-highway rail-over-road overpass. */
export function hasNearbyRailOverpass(tiles: Tile[][], tx: number, ty: number): boolean {
  for (let dy = -1; dy <= 1; dy++) {
    const row = tiles[ty + dy];
    if (!row) continue;
    for (let dx = -1; dx <= 1; dx++) {
      if (isRailOverRoadOverpassTile(row[tx + dx])) return true;
    }
  }
  return false;
}

function isRailNeighborForOverpass(nt: Tile | undefined): boolean {
  if (!nt) return false;
  if ((nt.isTunnel || nt.tunnelTube) && !nt.tunnelTube?.isPortal) return nt.tunnelTube?.kind === 'rail';
  return (
    nt.structure === 'rail_track' ||
    nt.structure === 'rail_bridge' ||
    nt.structure === 'train_station' ||
    nt.structure === 'grand_central' ||
    nt.structure === 'freight_depot' ||
    nt.structure === 'cargo_seaport' ||
    nt.structure === 'transit_portal' ||
    Boolean(nt.hasRailCrossing) ||
    Boolean(nt.tunnelTube?.isPortal && nt.tunnelTube.kind === 'rail') ||
    nt.elevatedDeck?.kind === 'el_rail'
  );
}

function railThroughArms(tiles: Tile[][], tx: number, ty: number): [Arm, Arm] {
  const self = tiles[ty]?.[tx];
  const topo = computeRoadTileTopology(tiles, tx, ty);
  const railMask = topo.railMask;
  const orthoArms: Arm[] = [];
  for (const a of ORTHO) {
    if ((railMask & orthoBit(a)) !== 0) orthoArms.push(a);
  }
  if (orthoArms.length >= 2) {
    if ((railMask & 10) === 10 && (railMask & 5) !== 5) return [ORTHO[3], ORTHO[1]];
    if ((railMask & 5) === 5 && (railMask & 10) !== 10) return [ORTHO[0], ORTHO[2]];
    if ((railMask & 10) === 10) return [ORTHO[3], ORTHO[1]];
    if ((railMask & 5) === 5) return [ORTHO[0], ORTHO[2]];
    return [orthoArms[0], orthoArms[1]];
  }
  const diagArms: Arm[] = [];
  if (self) {
    for (const d of DIAG) {
      const nt = tiles[ty + d.dy]?.[tx + d.dx];
      if (!isRailNeighborForOverpass(nt)) continue;
      if (((self.diagEdges ?? 0) & d.bit) !== 0 || ((nt?.diagEdges ?? 0) & d.opp) !== 0) {
        diagArms.push({ dx: d.dx, dy: d.dy });
      }
    }
  }
  if (orthoArms.length === 1) {
    if (diagArms.length >= 1) return [orthoArms[0], diagArms[0]];
    return [orthoArms[0], oppositeArm(orthoArms[0])];
  }
  if (diagArms.length >= 2) {
    for (let i = 0; i < diagArms.length; i++) {
      for (let j = i + 1; j < diagArms.length; j++) {
        if (diagArms[i].dx === -diagArms[j].dx && diagArms[i].dy === -diagArms[j].dy) {
          return [diagArms[i], diagArms[j]];
        }
      }
    }
    return [diagArms[0], diagArms[1]];
  }
  if (diagArms.length === 1) {
    return [diagArms[0], oppositeArm(diagArms[0])];
  }

  // Isolated crossing fixture fallback: run perpendicular to road axis
  const roadNS = (topo.orthoMask & 5) !== 0 && (topo.orthoMask & 10) === 0;
  return roadNS ? [ORTHO[3], ORTHO[1]] : [ORTHO[0], ORTHO[2]];
}

function railApproachArms(tiles: Tile[][], x: number, y: number): [Arm, Arm] | null {
  const t = tiles[y]?.[x];
  if (!t || t.structure !== 'rail_track' || t.isTunnel || t.tunnelTube || t.elevatedDeck || t.hasOverpass) {
    return null;
  }
  const topo = computeRoadTileTopology(tiles, x, y);
  const arms: Arm[] = [];
  for (const a of ORTHO) {
    if ((topo.railMask & orthoBit(a)) !== 0) arms.push(a);
  }
  for (const d of DIAG) {
    const nt = tiles[y + d.dy]?.[x + d.dx];
    if (!isRailNeighborForOverpass(nt)) continue;
    if (((t.diagEdges ?? 0) & d.bit) !== 0 || ((nt?.diagEdges ?? 0) & d.opp) !== 0) {
      arms.push({ dx: d.dx, dy: d.dy });
    }
  }
  if (arms.length === 2) return [arms[0], arms[1]];
  if (arms.length === 1) return [arms[0], oppositeArm(arms[0])];
  return null;
}

function classifyRailSide(tiles: Tile[][], tx: number, ty: number, arm: Arm): SideKind {
  const nx = tx + arm.dx;
  const ny = ty + arm.dy;
  const nt = tiles[ny]?.[nx];
  const opp = oppositeArm(arm);
  if (isRailOverRoadOverpassTile(nt)) {
    const [na, nb] = railThroughArms(tiles, nx, ny);
    if (sameArm(na, opp) || sameArm(nb, opp)) return 'span';
  }
  const ap = railApproachArms(tiles, nx, ny);
  if (ap && (sameArm(ap[0], opp) || sameArm(ap[1], opp))) return 'approach';
  return 'end';
}

/** Path and side classification for a non-highway rail-over-road overpass tile, or null if not one. */
export function railOverpassSpanAt(tiles: Tile[][], tx: number, ty: number): OverpassSpan | null {
  const t = tiles[ty]?.[tx];
  if (!isRailOverRoadOverpassTile(t)) return null;
  const rcg = getRailCurveGeom(t);
  let [armA, armB] = railThroughArms(tiles, tx, ty);
  let path: Array<[number, number]>;
  let cum: number[];
  if (rcg) {
    const p0x = tx + rcg.inPt[0];
    const p0z = ty + rcg.inPt[1];
    const p1x = tx + rcg.ctrlPt[0];
    const p1z = ty + rcg.ctrlPt[1];
    const p2x = tx + rcg.outPt[0];
    const p2z = ty + rcg.outPt[1];
    const segs = 8;
    path = [];
    cum = [0];
    for (let i = 0; i <= segs; i++) {
      const u = i / segs;
      const mu = 1 - u;
      const px = mu * mu * p0x + 2 * mu * u * p1x + u * u * p2x;
      const pz = mu * mu * p0z + 2 * mu * u * p1z + u * u * p2z;
      path.push([px, pz]);
      if (i > 0) {
        const prev = path[i - 1];
        cum.push(cum[i - 1] + Math.hypot(px - prev[0], pz - prev[1]));
      }
    }
    const dotInA = armA.dx * -rcg.tIn[0] + armA.dy * -rcg.tIn[1];
    const dotInB = armB.dx * -rcg.tIn[0] + armB.dy * -rcg.tIn[1];
    if (dotInB > dotInA) {
      const tmp = armA;
      armA = armB;
      armB = tmp;
    }
  } else {
    ({ path, cum } = buildPath(tx, ty, armA, armB));
  }
  return {
    tx,
    ty,
    armA,
    armB,
    path,
    cum,
    sideA: classifyRailSide(tiles, tx, ty, armA),
    sideB: classifyRailSide(tiles, tx, ty, armB),
    crossMask: computeRoadTileTopology(tiles, tx, ty).orthoMask,
  };
}

/** Lift of the rail overpass deck at world (x, z) inside its own crossing tile. */
export function railSpanLift(span: OverpassSpan, x: number, z: number): number {
  const total = span.cum[span.cum.length - 1];
  const s = projectOnPath(span.path, span.cum, x, z);
  let f = 1;
  if (span.sideA === 'end') f = Math.min(f, smoothstep01(s / RAIL_OVERPASS_END_RAMP));
  if (span.sideB === 'end') f = Math.min(f, smoothstep01((total - s) / RAIL_OVERPASS_END_RAMP));
  return OVERPASS_LIFT * f;
}

/**
 * Height of a non-highway rail-over-road overpass above surface road/rail elevation at world (x, z).
 * Lifts both the crossing tile itself and adjacent plain ground `rail_track` approach ramps smoothly.
 */
export function railOverpassLift(tiles: Tile[][], x: number, z: number): number {
  const tx = Math.floor(x);
  const ty = Math.floor(z);
  const t = tiles[ty]?.[tx];
  if (!t) return 0;
  if (isRailOverRoadOverpassTile(t)) {
    const span = railOverpassSpanAt(tiles, tx, ty);
    return span ? railSpanLift(span, x, z) : 0;
  }
  if (t.structure !== 'rail_track' || t.isTunnel || t.tunnelTube || t.elevatedDeck || t.hasOverpass) {
    return 0;
  }
  if (!hasNearbyRailOverpass(tiles, tx, ty)) return 0;
  const arms = railApproachArms(tiles, tx, ty);
  if (!arms) return 0;
  let lift = 0;
  let carried = 0;
  for (const arm of arms) {
    const nx = tx + arm.dx;
    const ny = ty + arm.dy;
    const nSpan = railOverpassSpanAt(tiles, nx, ny);
    if (!nSpan) continue;
    const opp = oppositeArm(arm);
    if (!sameArm(nSpan.armA, opp) && !sameArm(nSpan.armB, opp)) continue;
    carried++;
    const { path, cum } = approachPath(tx, ty, arms, arm);
    const total = cum[cum.length - 1];
    const s = projectOnPath(path, cum, x, z);
    const ramp = Math.min(OVERPASS_RAMP, total);
    lift = Math.max(lift, OVERPASS_LIFT * (1 - smoothstep01(s / ramp)));
  }
  return carried === 2 ? OVERPASS_LIFT : lift;
}
