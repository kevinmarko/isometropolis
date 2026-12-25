/**
 * Night identity for highways and the harbour, built into the existing chunk batches (no new meshes, no new draw calls):
 *
 *  - Sign gantries over straight highway runs (surface expressways and the 2-wide elevated viaduct): two posts, a beam,
 *    green sign panels and lamp heads. Lamps and sign faces glow at night through the steady infra band (e 2.5+);
 *    an unpowered tile gets the same gantry dark.
 *  - Channel buoys at every port (dock, cargo seaport, ferry terminal, cruise terminal): one red and one green mark
 *    staggered along the straight approach channel (never abreast, spacing and width jittered per port) and a fairway
 *    buoy near its outer end. Ports whose channels run side by side share marks instead of stacking a second set (no
 *    two buoys closer than BUOY_MIN_SEPARATION), and nothing floats against a bridge. Red sits on the right when heading
 *    in from the sea (IALA region B, "red right returning"). The lights blink on the GPU (`infraLights.ts`).
 *
 * Placement is a pure function of the tile grid (no rng), so a chunk always rebuilds the same marks, and everything a
 * site reads lies inside the chunk signature window (1-tile halo, 9-tile water halo).
 */
import { MAP_SIZE, type Tile } from '../../types.ts';
import { perfOn } from '../perf/perfFlags.ts';
import { getMultiTileSize, isMultiTilePrimary } from '../../sim/constants.ts';
import type { ChunkBuildContext } from '../chunkTypes.ts';
import { WATER_Y } from '../coords3d.ts';
import { RGB, rgb, shade } from '../geoKit.ts';
import { BUOY_PATTERN_FAIRWAY, BUOY_PATTERN_GREEN, BUOY_PATTERN_RED, buoyTag } from '../infraLights.ts';
import { getRoadDeckHeightAt, surfaceRoadYAt } from './splines.ts';

const C = {
  steel: rgb('#8a939e'),
  steelHi: rgb('#b4bcc6'),
  signGreen: rgb('#0e6b3d'),
  signWhite: rgb('#f2f5f7'),
  lampCool: rgb('#d8ecff'),
  lampOff: rgb('#3a424b'),
  buoyRed: rgb('#d1322a'),
  buoyGreen: rgb('#1f9d4b'),
  buoyWhite: rgb('#f1f3f5'),
  buoyMast: rgb('#5a636d'),
  lampRed: rgb('#ff5148'),
  lampGreen: rgb('#4dff8a'),
  lampWhite: rgb('#fff6dc'),
};

/* ------------------------------------------------------------------------------------------------------------- */
/* Highway sign gantries                                                                                         */
/* ------------------------------------------------------------------------------------------------------------- */

/** [review-fix] Steady-glow tags (2 + glow level) of the gantry sign face and its legend rows. */
export const SIGN_FACE_E = 2.32;
export const SIGN_TEXT_E = 2.9;
/**
 * Steady-glow tag of the lamp heads under the gantry beam. Was 2.75 (glow 0.75) when the sign face was 2.5; the face
 * went to 2.32, so the lamps (and the warm-tinted bloom they cast over the sign) come down the same ~0.65x to 0.48.
 * Stays in the 2.3..3 steady band the gantry tests expect.
 */
export const GANTRY_LAMP_E = 2.48;

/** A gantry stands on every GANTRY_SPACING-th tile of a straight run (offset per lane so parallel runs stagger). */
export const GANTRY_SPACING = 7;
/** Position of the gantry along its tile (0..1); the median lamp stands at 0.5, so they never meet. */
export const GANTRY_ALONG = 0.18;
/** Clear height under the beam (world units; a tile is about 1). */
export const GANTRY_CLEARANCE = 0.4;

export interface GantrySite {
  tx: number;
  ty: number;
  /** The way the highway runs. */
  axis: 'EW' | 'NS';
  kind: 'surface' | 'viaduct';
  /** Half the width the gantry spans across the road (tiles). */
  halfSpan: number;
  /** World x / z of the gantry centre line. */
  cx: number;
  cz: number;
}

const ROAD_LIKE = new Set<string>([
  'road',
  'bridge',
  'rail_bridge',
  'drawbridge',
  'highway_ramp',
  'highway_interchange',
  'toll_booth',
  'roundabout',
  'rail_track',
  'gate',
  'pedestrian_street',
  'transit_portal',
]);

function isPlainSurfaceHighway(t: Tile | undefined): boolean {
  return Boolean(
    t &&
      t.structure === 'road' &&
      (t.roadStyle === 'highway' || t.roadStyle === 'highway_elevated') &&
      !t.sunkenHighway &&
      !t.elevatedDeck &&
      !t.tunnelTube &&
      !t.isTunnel &&
      !t.hasOverpass &&
      !t.curveGeom &&
      !t.hasRailCrossing
  );
}

/** A surface highway tile whose two neighbours along `axis` are highway too and which has no side road or rail. */
function isStraightSurface(tiles: Tile[][], x: number, y: number, axis: 'EW' | 'NS'): boolean {
  const t = tiles[y]?.[x];
  if (!isPlainSurfaceHighway(t)) return false;
  const [ax, ay] = axis === 'EW' ? [1, 0] : [0, 1];
  if (!isPlainSurfaceHighway(tiles[y - ay]?.[x - ax]) || !isPlainSurfaceHighway(tiles[y + ay]?.[x + ax])) return false;
  const side = [tiles[y + ax]?.[x + ay], tiles[y - ax]?.[x - ay]];
  return side.every((s) => !s || !ROAD_LIKE.has(s.structure));
}

function isViaductPrimary(t: Tile | undefined): t is Tile {
  const d = t?.elevatedDeck;
  const p = d?.partnerOffset;
  return Boolean(t && d && d.kind === 'highway' && !d.isRamp && t.structure !== 'highway_interchange' && p && (p.x > 0 || p.y > 0) && !(p.x > 0 && p.y > 0));
}

function sameViaduct(a: Tile, b: Tile | undefined): boolean {
  if (!isViaductPrimary(b)) return false;
  return a.elevatedDeck!.partnerOffset!.x === b.elevatedDeck!.partnerOffset!.x && a.elevatedDeck!.partnerOffset!.y === b.elevatedDeck!.partnerOffset!.y;
}

function isRampLike(t: Tile | undefined): boolean {
  return Boolean(t && (t.structure === 'highway_ramp' || t.structure === 'highway_interchange' || t.elevatedDeck?.isRamp));
}

/**
 * The gantry (if any) that belongs to tile (tx, ty). Only straight, plain highway: never a bridge, ramp, interchange,
 * overpass, tunnel, bend or junction, and never next to one (the tiles on both sides along the run must be plain too).
 */
export function gantrySiteAt(tiles: Tile[][], tx: number, ty: number): GantrySite | null {
  const t = tiles[ty]?.[tx];
  if (!t || tx < 1 || ty < 1 || tx >= MAP_SIZE - 2 || ty >= MAP_SIZE - 2) return null;

  if (isPlainSurfaceHighway(t)) {
    const ew = isStraightSurface(tiles, tx, ty, 'EW') && isStraightSurface(tiles, tx - 1, ty, 'EW') && isStraightSurface(tiles, tx + 1, ty, 'EW');
    const ns = isStraightSurface(tiles, tx, ty, 'NS') && isStraightSurface(tiles, tx, ty - 1, 'NS') && isStraightSurface(tiles, tx, ty + 1, 'NS');
    if (ew === ns) return null;
    const axis = ew ? 'EW' : 'NS';
    const a = axis === 'EW' ? tx : ty;
    const lane = axis === 'EW' ? ty : tx;
    if (a % GANTRY_SPACING !== (lane * 3) % GANTRY_SPACING) return null;
    return {
      tx,
      ty,
      axis,
      kind: 'surface',
      halfSpan: 0.5,
      cx: axis === 'EW' ? tx + GANTRY_ALONG : tx + 0.5,
      cz: axis === 'EW' ? ty + 0.5 : ty + GANTRY_ALONG,
    };
  }

  if (isViaductPrimary(t)) {
    const p = t.elevatedDeck!.partnerOffset!;
    const ns = p.x > 0; // partner is to the east: the carriageways run north-south
    const axis = ns ? 'NS' : 'EW';
    const [ax, ay] = ns ? [0, 1] : [1, 0];
    if (!sameViaduct(t, tiles[ty - ay]?.[tx - ax]) || !sameViaduct(t, tiles[ty + ay]?.[tx + ax])) return null;
    // no ramp merging from either side, and no ramp or interchange at the run's neighbours
    const sideA = tiles[ty + (ns ? 0 : -1)]?.[tx + (ns ? -1 : 0)];
    const sideB = tiles[ty + (ns ? 0 : 2)]?.[tx + (ns ? 2 : 0)];
    if (isRampLike(sideA) || isRampLike(sideB)) return null;
    const a = ns ? ty : tx;
    const lane = ns ? tx : ty;
    if (a % GANTRY_SPACING !== (lane * 3) % GANTRY_SPACING) return null;
    return {
      tx,
      ty,
      axis,
      kind: 'viaduct',
      halfSpan: 0.94,
      cx: ns ? tx + 1.0 : tx + GANTRY_ALONG,
      cz: ns ? ty + GANTRY_ALONG : ty + 1.0,
    };
  }
  return null;
}

function deckYFor(ctx: ChunkBuildContext, site: GantrySite): number {
  const { mesh, tiles } = ctx;
  if (site.kind === 'surface') return surfaceRoadYAt(mesh, tiles, site.cx, site.cz);
  const t = tiles[site.ty][site.tx];
  const p = t.elevatedDeck!.partnerOffset!;
  let y = getRoadDeckHeightAt(mesh, tiles, site.tx + 0.5, site.ty + 0.5, 'highway');
  if (tiles[site.ty + p.y]?.[site.tx + p.x]?.elevatedDeck?.kind === 'highway') {
    y = Math.max(y, getRoadDeckHeightAt(mesh, tiles, site.tx + p.x + 0.5, site.ty + p.y + 0.5, 'highway'));
  }
  return y;
}

/** Emit one gantry. `powered` false: lamps and sign faces stay dark and matte. */
export function emitGantryGeometry(ctx: ChunkBuildContext, site: GantrySite, baseY: number, powered: boolean): void {
  const gM = ctx.batches.metal;
  const gS = ctx.batches.solid;
  const gE = powered ? ctx.batches.emissive : ctx.batches.solid;
  const ew = site.axis === 'EW';
  // lateral unit vector (across the road): z for an east-west road, x for a north-south one
  const lx = ew ? 0 : 1;
  const lz = ew ? 1 : 0;
  const H = GANTRY_CLEARANCE;
  const postLat = site.halfSpan - 0.02;
  const at = (lat: number): [number, number] => [site.cx + lx * lat, site.cz + lz * lat];
  /** Box centred at lateral `lat`, `along` x `across` footprint (across = lateral size). */
  const box = (g: typeof gM, lat: number, y0: number, along: number, h: number, across: number, col: RGB, opts: { top?: RGB; e?: number } = {}): void => {
    const [x, z] = at(lat);
    g.box(x, y0, z, ew ? along : across, h, ew ? across : along, col, opts);
  };

  // posts (stand on the deck edge, a little below it so they never float on a slope)
  for (const side of [-1, 1]) box(gM, side * postLat, baseY - 0.03, 0.036, H + 0.07, 0.036, C.steel, { top: C.steelHi });
  // beam sticks out 0.01 past each post so its end faces never share a plane with the post faces
  box(gM, 0, baseY + H, 0.05, 0.05, 2 * postLat + 0.056, C.steel, { top: C.steelHi });
  // lower chord with a few web struts
  box(gM, 0, baseY + H - 0.03, 0.026, 0.018, 2 * postLat - 0.036, C.steelHi);
  const webs = site.kind === 'viaduct' ? 7 : 4;
  for (let i = 0; i < webs; i++) {
    const lat = ((i + 0.5) / webs - 0.5) * (2 * postLat - 0.12);
    box(gM, lat, baseY + H - 0.012, 0.012, 0.012, 0.012, C.steel);
  }

  // sign panels above the beam; lit from within at night
  const panels = site.kind === 'viaduct' ? 3 : 2;
  const pw = site.kind === 'viaduct' ? 0.42 : 0.3;
  for (let i = 0; i < panels; i++) {
    const lat = ((i + 0.5) / panels - 0.5) * (2 * postLat - 0.1);
    const y0 = baseY + H + 0.054;
    // [review-fix] The green face glowed as a flat pale-lime slab (2.5 = steady glow 0.5). Dimmer face (2.32 = 0.32) and
    // unchanged text rows (2.9 = 0.9) so it reads as a lit sign with legend, not a lit rectangle.
    box(powered ? ctx.batches.emissive : gS, lat, y0, 0.012, 0.15, pw, C.signGreen, powered ? { e: SIGN_FACE_E } : {});
    for (const row of [0.04, 0.09]) {
      box(gE, lat, y0 + row, 0.02, 0.018, pw * 0.72, C.signWhite, powered ? { e: SIGN_TEXT_E } : {});
    }
  }

  // lamp heads under the beam, one over each lane
  const lamps = site.kind === 'viaduct' ? 5 : 3;
  for (let i = 0; i < lamps; i++) {
    const lat = ((i + 0.5) / lamps - 0.5) * (2 * postLat - 0.16);
    box(gE, lat, baseY + H - 0.046, 0.06, 0.014, 0.05, powered ? C.lampCool : C.lampOff, powered ? { e: GANTRY_LAMP_E } : {});
  }
}

/* ------------------------------------------------------------------------------------------------------------- */
/* Harbour channel buoys                                                                                         */
/* ------------------------------------------------------------------------------------------------------------- */

/** The structures ships sail to (the same ones `findCargoShipTargets` / the cruise and ferry code treat as ports). */
export const PORT_STRUCTURES: ReadonlySet<string> = new Set(['dock', 'cargo_seaport', 'ferry_terminal', 'cruise_terminal']);
/** Open water tiles an approach channel can run through before the marks stop (keeps every read inside the chunk halo). */
export const BUOY_LANE_REACH = 8;
/** A lane needs at least this many open tiles to be marked. */
export const BUOY_LANE_MIN = 5;
/**
 * The first lateral mark sits at least this many lane tiles out from the port rim; its exact spot (and where the second
 * mark falls) is jittered per port so channels that run side by side never line up into a grid.
 */
export const BUOY_FIRST_MARK = 2.4;
/** The red and the green mark of a lane alternate along the channel this many lane tiles apart (never abreast). */
export const BUOY_STAGGER_MIN = 1.2;
export const BUOY_STAGGER_MAX = 2.0;
/** Edge of the cube-shaped buoy lamp lens (world units; was 0.03). */
export const BUOY_LAMP_SIZE = 0.075;
/** Distance of each lateral mark from the lane centre line (tiles): this plus up to BUOY_HALF_WIDTH_JITTER, per buoy. */
export const BUOY_HALF_WIDTH = 1.0;
export const BUOY_HALF_WIDTH_JITTER = 0.4;
/** No two buoys closer than this (tiles), including buoys that belong to different ports (the lower-ranked port yields). */
export const BUOY_MIN_SEPARATION = 2.2;
/**
 * A port yields its marks to nearby ports that rank before it (row, then column of the primary tile) within this many
 * tiles. The renderer re-dirties every port chunk within BUOY_LANE_REACH + 4 of a changed water, bridge or port tile
 * (`renderer3d.ts`), so this radius must not exceed that.
 */
export const BUOY_RIVAL_RADIUS = BUOY_LANE_REACH + 4;

export type BuoyColour = 'red' | 'green' | 'fairway';

export interface BuoySite {
  /** World x / z (tile coordinates, 0.5 = tile centre). */
  x: number;
  z: number;
  colour: BuoyColour;
  pattern: number;
  phase: number;
  /** The port tile this lane belongs to. */
  portX: number;
  portY: number;
}

/** Open sea-level water with nothing built on it: where a ship can sail and the channel can run. */
export function isLaneWater(tiles: Tile[][], x: number, y: number): boolean {
  const t = tiles[y]?.[x];
  return Boolean(t && t.elevation === 0 && (t.terrain === 'water' || t.terrain === 'deep_water') && t.structure === 'none' && !t.underCanal);
}

/**
 * Open water a buoy may float in: lane water whose four neighbours are open sea-level water too (never at the shore),
 * and with nothing built on any of the eight tiles around it (a buoy beside a bridge deck or pier reads as clutter).
 */
export function isBuoyWater(tiles: Tile[][], x: number, y: number): boolean {
  if (!isLaneWater(tiles, x, y)) return false;
  const t = tiles[y]?.[x];
  if (!t) return false;
  for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
    const n = tiles[y + dy]?.[x + dx];
    if (!n || n.elevation !== 0 || (n.terrain !== 'water' && n.terrain !== 'deep_water')) return false;
  }
  for (let dy = -1; dy <= 1; dy++) {
    for (let dx = -1; dx <= 1; dx++) {
      const n = tiles[y + dy]?.[x + dx];
      if (!n || n.structure !== 'none') return false;
    }
  }
  return true;
}

/** Cardinal directions first, so a tie between an axis-aligned and a diagonal channel picks the axis-aligned one. */
const DIR8: ReadonlyArray<[number, number]> = [
  [0, -1],
  [1, 0],
  [0, 1],
  [-1, 0],
  [1, -1],
  [1, 1],
  [-1, 1],
  [-1, -1],
];

function hashPhase(x: number, y: number, k: number): number {
  let h = (x * 374761393 + y * 668265263 + k * 2246822519) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) & 255;
}

/** Deterministic 0..1 value for (port, salt): the same port always jitters its channel the same way. */
function hash01(x: number, y: number, salt: number): number {
  return hashPhase(x, y, 200 + salt) / 255;
}

/** The marks of one port's own approach channel, before they yield to neighbouring ports. */
function laneBuoySites(tiles: Tile[][], tx: number, ty: number): BuoySite[] {
  const t = tiles[ty]?.[tx];
  if (!t || !PORT_STRUCTURES.has(t.structure) || t.buildProgress < 100 || !isMultiTilePrimary(t)) return [];
  const { w, h } = getMultiTileSize(t);

  let best: { sx: number; sy: number; d: number; n: number } | null = null;
  for (let d = 0; d < 8; d++) {
    const [dx, dy] = DIR8[d];
    // one start tile per direction: the middle of the footprint side that faces it (the corner for a diagonal)
    const rx = dx > 0 ? tx + w : dx < 0 ? tx - 1 : tx + ((w - 1) >> 1);
    const ry = dy > 0 ? ty + h : dy < 0 ? ty - 1 : ty + ((h - 1) >> 1);
    let n = 0;
    while (n < BUOY_LANE_REACH && isLaneWater(tiles, rx + dx * n, ry + dy * n)) n++;
    if (n > 0 && (!best || n > best.n)) best = { sx: rx, sy: ry, d, n };
  }
  if (!best || best.n < BUOY_LANE_MIN) return [];

  const [dx, dy] = DIR8[best.d];
  const len = Math.hypot(dx, dy);
  // `d` runs from the port out to sea. Heading in from the sea is -d; its right-hand side (x east, z south) is
  // (dz, -dx). Red marks go there ("red right returning"), green on the other side.
  const rx = dy / len;
  const rz = -dx / len;
  const centre = (k: number): [number, number] => [best!.sx + 0.5 + dx * k, best!.sy + 0.5 + dy * k];

  // Fairway buoy on the centre line, a little short of the outer end. The red and the green mark alternate between it
  // and the port, staggered by a jittered gap; which of the two comes first, how far out, and how wide the channel is
  // all come from the port's own hash, so neighbouring channels do not repeat one another.
  const fairK = best.n - 1 - 0.4 * hash01(tx, ty, 2);
  const gap = Math.min(BUOY_STAGGER_MIN + (BUOY_STAGGER_MAX - BUOY_STAGGER_MIN) * hash01(tx, ty, 3), Math.max(0.7, (fairK - BUOY_FIRST_MARK) * 0.6));
  const kLast = Math.max(BUOY_FIRST_MARK, fairK - gap - 0.7);
  const k1 = BUOY_FIRST_MARK + (kLast - BUOY_FIRST_MARK) * hash01(tx, ty, 4);
  const k2 = k1 + gap;
  const redFirst = hash01(tx, ty, 5) < 0.5;
  const redK = redFirst ? k1 : k2;
  const greenK = redFirst ? k2 : k1;
  const redW = BUOY_HALF_WIDTH + BUOY_HALF_WIDTH_JITTER * hash01(tx, ty, 6);
  const greenW = BUOY_HALF_WIDTH + BUOY_HALF_WIDTH_JITTER * hash01(tx, ty, 7);

  const out: BuoySite[] = [];
  const [rcx, rcz] = centre(redK);
  const [gcx, gcz] = centre(greenK);
  const red: [number, number] = [rcx + rx * redW, rcz + rz * redW];
  const green: [number, number] = [gcx - rx * greenW, gcz - rz * greenW];
  if (isBuoyWater(tiles, Math.floor(red[0]), Math.floor(red[1]))) {
    out.push({ x: red[0], z: red[1], colour: 'red', pattern: BUOY_PATTERN_RED, phase: hashPhase(tx, ty, 1), portX: tx, portY: ty });
  }
  if (isBuoyWater(tiles, Math.floor(green[0]), Math.floor(green[1]))) {
    out.push({ x: green[0], z: green[1], colour: 'green', pattern: BUOY_PATTERN_GREEN, phase: hashPhase(tx, ty, 2), portX: tx, portY: ty });
  }
  // the fairway buoy needs open water like the rest: a lane that ends against a shore or a bridge steps it back
  for (let step = 0; step < 3; step++) {
    const k = fairK - step;
    if (k < BUOY_FIRST_MARK + 0.5) break;
    const [fx, fz] = centre(k);
    if (!isBuoyWater(tiles, Math.floor(fx), Math.floor(fz))) continue;
    out.push({ x: fx, z: fz, colour: 'fairway', pattern: BUOY_PATTERN_FAIRWAY, phase: hashPhase(tx, ty, 99), portX: tx, portY: ty });
    break;
  }
  return out;
}

function nearAny(kept: ReadonlyArray<BuoySite>, s: BuoySite): boolean {
  for (const k of kept) if (Math.hypot(k.x - s.x, k.z - s.z) < BUOY_MIN_SEPARATION) return true;
  return false;
}

/**
 * The marked approach channel of the port whose primary tile is (tx, ty): the straight run of open water, out from the
 * port's rim, that reaches furthest (ties go to N, E, S, W, then the diagonals). Returns the buoys, empty
 * when no lane of BUOY_LANE_MIN open tiles exists. Marks that would sit within BUOY_MIN_SEPARATION of a mark of an
 * earlier-ranked port nearby are dropped, so a bay full of docks gets one believable set of marks, not a lattice.
 */
export function harbourBuoySites(tiles: Tile[][], tx: number, ty: number): BuoySite[] {
  const own = laneBuoySites(tiles, tx, ty);
  if (own.length === 0) return own;
  // earlier-ranked ports in reach (row, then column), each yielding to those before it, in rank order
  const kept: BuoySite[] = [];
  const R = BUOY_RIVAL_RADIUS;
  for (let y = Math.max(0, ty - R); y <= ty; y++) {
    const row = tiles[y];
    if (!row) continue;
    const xEnd = y === ty ? tx - 1 : Math.min(MAP_SIZE - 1, tx + R);
    for (let x = Math.max(0, tx - R); x <= xEnd; x++) {
      if (!PORT_STRUCTURES.has(row[x]?.structure ?? '')) continue;
      for (const s of laneBuoySites(tiles, x, y)) if (!nearAny(kept, s)) kept.push(s);
    }
  }
  return kept.length === 0 ? own : own.filter((s) => !nearAny(kept, s));
}

/** [gfxWater] Radius of the float a buoy sits on (world units) and the edge of its smaller lamp lens. */
export const BUOY_FLOAT_RADIUS = 0.11;
export const BUOY_FLOAT_LAMP_SIZE = 0.064;
const BUOY_FLOAT_HEIGHT = 0.064;

/**
 * [gfxWater] A buoy that floats: a broad dark float low in the water, a squat painted body (green: drum, red: cone,
 * fairway: red and white bands) and a small lamp close on top. The old thin mast read as a lollipop.
 */
function emitFloatingBuoy(ctx: ChunkBuildContext, b: BuoySite): void {
  const gS = ctx.batches.solid;
  const gE = ctx.batches.emissive;
  const y0 = WATER_Y - 0.02;
  const body = b.colour === 'green' ? C.buoyGreen : C.buoyRed;
  const lamp = b.colour === 'red' ? C.lampRed : b.colour === 'green' ? C.lampGreen : C.lampWhite;
  const R = BUOY_FLOAT_RADIUS;
  // float: dark boot-top with a painted deck, a few centimetres proud of the sea
  // tall enough that a storm swell (0.042) does not wash over the deck
  gS.cylinder(b.x, y0, b.z, R, BUOY_FLOAT_HEIGHT, shade(body, 0.42), 8, R * 0.9, shade(body, 0.8));
  const deck = y0 + BUOY_FLOAT_HEIGHT;
  let top = deck + 0.105;
  if (b.colour === 'green') {
    gS.cylinder(b.x, deck, b.z, R * 0.6, 0.105, body, 8, R * 0.56, shade(body, 1.2));
  } else if (b.colour === 'red') {
    top = deck + 0.135;
    gS.cylinder(b.x, deck, b.z, R * 0.7, 0.135, body, 8, R * 0.2, shade(body, 1.2));
  } else {
    gS.cylinder(b.x, deck, b.z, R * 0.66, 0.05, body, 8, R * 0.54, body);
    gS.cylinder(b.x, deck + 0.05, b.z, R * 0.54, 0.055, C.buoyWhite, 8, R * 0.36, C.buoyWhite);
  }
  gS.cylinder(b.x, top, b.z, 0.012, 0.028, C.buoyMast, 4);
  const s = BUOY_FLOAT_LAMP_SIZE;
  gE.box(b.x, top + 0.028, b.z, s, s, s, lamp, { e: buoyTag(b.pattern, b.phase), noBottom: true });
}

/** One buoy: hull in the matte batch, mast and a lamp tagged for the GPU blink in the emissive batch. */
export function emitBuoyGeometry(ctx: ChunkBuildContext, b: BuoySite): void {
  if (perfOn('gfxWater')) {
    emitFloatingBuoy(ctx, b);
    return;
  }
  const gS = ctx.batches.solid;
  const gE = ctx.batches.emissive;
  const y0 = WATER_Y - 0.02;
  const body = b.colour === 'red' ? C.buoyRed : b.colour === 'green' ? C.buoyGreen : C.buoyRed;
  const lamp = b.colour === 'red' ? C.lampRed : b.colour === 'green' ? C.lampGreen : C.lampWhite;
  if (b.colour === 'green') {
    // can: straight-sided drum
    gS.cylinder(b.x, y0, b.z, 0.034, 0.1, body, 6, 0.034, shade(body, 1.15));
  } else if (b.colour === 'red') {
    // nun: tapered cone
    gS.cylinder(b.x, y0, b.z, 0.04, 0.1, body, 6, 0.016, shade(body, 1.15));
  } else {
    // fairway sphere-ish: red and white bands
    gS.cylinder(b.x, y0, b.z, 0.04, 0.05, body, 8, 0.04);
    gS.cylinder(b.x, y0 + 0.05, b.z, 0.04, 0.05, C.buoyWhite, 8, 0.03, C.buoyWhite);
  }
  gS.cylinder(b.x, y0 + 0.1, b.z, 0.006, 0.07, C.buoyMast, 5);
  // [review-fix] The blink was a 0.03 cube: about 2 px at zoom 1.0-1.5, so the red / green flash was invisible there. A
  // bigger lens (BUOY_LAMP_SIZE) with a slim collar below it keeps the blink readable; same GPU tag, same band.
  gS.box(b.x, y0 + 0.165, b.z, BUOY_LAMP_SIZE * 0.6, 0.009, BUOY_LAMP_SIZE * 0.6, C.buoyMast);
  gE.box(b.x, y0 + 0.176, b.z, BUOY_LAMP_SIZE, BUOY_LAMP_SIZE, BUOY_LAMP_SIZE, lamp, { e: buoyTag(b.pattern, b.phase) });
}

/* ------------------------------------------------------------------------------------------------------------- */
/* Chunk hook                                                                                                    */
/* ------------------------------------------------------------------------------------------------------------- */

/** Called once per tile by `buildRoadsChunk`. Cheap when the tile is neither highway nor port. */
export function emitInfraLighting(ctx: ChunkBuildContext, tx: number, ty: number, t: Tile): void {
  if (t.tunnelTube || t.isTunnel) return;
  if (t.structure === 'road' || t.elevatedDeck) {
    const site = gantrySiteAt(ctx.tiles, tx, ty);
    if (site) emitGantryGeometry(ctx, site, deckYFor(ctx, site), t.powered !== false);
  } else if (PORT_STRUCTURES.has(t.structure)) {
    for (const b of harbourBuoySites(ctx.tiles, tx, ty)) emitBuoyGeometry(ctx, b);
  }
}
