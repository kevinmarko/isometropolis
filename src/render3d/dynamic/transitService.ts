/**
 * AD9 transit service model (pure, no three.js): how a TransitLine's fleet moves along its route.
 *
 * - Route planning (`planLineRoute`): the line's tile path, cut to its longest contiguous run (a failed routing
 *   segment leaves a gap that vehicles used to cross in a straight line, through buildings), with endpoint
 *   building tiles (station, depot, town hall...) trimmed so vehicles terminate on the track or kerb beside them,
 *   and the tiles where the vehicle stops: stations beside the rail, bus shelters, tram stops.
 * - Service profile (`buildServiceProfile` / `sampleServiceProfile`): a deterministic round trip (out and back)
 *   with trapezoidal acceleration, braking into every stop and a dwell there, a longer dwell at each terminus.
 *   Vehicles on one line share the profile, offset by cycle / fleet, so headways stay even and they never bunch.
 * - Line colours (`transitLineColor`): the line's own colour, else a stable per-mode palette pick by line id, so
 *   the vehicles' livery, the UI swatch, the 3D line overlay and the underground view always agree.
 * - Consists (`consistFor`): which cars make up a vehicle and where each sits relative to the consist centre.
 */
import { MAP_SIZE, type Coord, type Tile, type TransitLine, type TransitMode } from '../../types.ts';
import { isViaductStation } from '../../sim/constants.ts';
import { isElRailDeck } from '../../sim/elRailRamps.ts';
import { resolveBuildingFootprint, resolveStationElevationMode } from '../../sim/stationAlignment.ts';
import { RAIL_DECK, RAIL_GROUND, railPathLevels } from '../../sim/railRouting.ts';
import type { ArchetypeId } from './types.ts';

// ------------------------------------------------------------------ mode specs

export interface TransitModeSpec {
  /** Cruise speed, tiles per second. */
  cruise: number;
  /** Acceleration and braking, tiles per second squared. */
  accel: number;
  /** Dwell at an intermediate stop, seconds (0 = runs through). */
  dwell: number;
  /** Dwell at each end of the line, seconds. */
  terminusDwell: number;
}

export const TRANSIT_MODE_SPECS: Record<TransitMode, TransitModeSpec> = {
  bus: { cruise: 0.42, accel: 0.44, dwell: 2.2, terminusDwell: 3.6 },
  tour_bus: { cruise: 0.36, accel: 0.38, dwell: 3.0, terminusDwell: 4.5 },
  tram: { cruise: 0.46, accel: 0.44, dwell: 2.2, terminusDwell: 3.8 },
  metro: { cruise: 0.72, accel: 0.58, dwell: 2.2, terminusDwell: 3.8 },
  el_rail: { cruise: 0.72, accel: 0.58, dwell: 2.4, terminusDwell: 3.8 },
  rail: { cruise: 0.82, accel: 0.48, dwell: 2.8, terminusDwell: 4.5 },
  freight_rail: { cruise: 0.54, accel: 0.30, dwell: 0, terminusDwell: 5.5 },
  ferry: { cruise: 0.32, accel: 0.22, dwell: 0, terminusDwell: 4.8 },
  water_taxi: { cruise: 0.36, accel: 0.30, dwell: 1.8, terminusDwell: 3.2 },
  hsr: { cruise: 1.50, accel: 0.68, dwell: 2.4, terminusDwell: 4.2 },
  gondola: { cruise: 0.36, accel: 0.26, dwell: 2.0, terminusDwell: 3.0 },
};

// ------------------------------------------------------------------ colours

export const TRANSIT_LINE_COLOR_SWATCHES: ReadonlyArray<{ hex: string; name: string }> = [
  { hex: '#e11d48', name: 'Red' },
  { hex: '#2563eb', name: 'Blue' },
  { hex: '#16a34a', name: 'Green' },
  { hex: '#f59e0b', name: 'Gold' },
  { hex: '#9333ea', name: 'Purple' },
  { hex: '#0891b2', name: 'Cyan' },
  { hex: '#ea580c', name: 'Orange' },
  { hex: '#ec4899', name: 'Pink' },
];

/**
 * Per-mode default liveries for lines without a colour of their own (auto-generated lines). Rail opens with the
 * AD2 item 11 red stripe; trams with the ref2 yellow and ref4 red streetcars; metro uses classic subway colours.
 */
export const TRANSIT_MODE_PALETTE: Record<TransitMode, readonly string[]> = {
  rail: ['#a83a2f', '#1f5fa8', '#2f7d4f', '#7a3f8f'],
  el_rail: ['#7c5cc4', '#c2410c', '#0f766e'],
  tram: ['#e6b333', '#b8382f', '#2e8b57'],
  bus: ['#1d6fb8', '#d9480f', '#15803d', '#b91c1c'],
  tour_bus: ['#c42636', '#d97706', '#be185d', '#b45309'],
  metro: ['#e11d48', '#2563eb', '#16a34a', '#f59e0b', '#9333ea', '#0891b2'],
  freight_rail: ['#c2410c', '#3b5b7a', '#4d7c0f'],
  ferry: ['#38bdf8', '#0ea5e9'],
  water_taxi: ['#06b6d4', '#0284c7'],
  hsr: ['#0284c7', '#e0f2fe', '#0ea5e9', '#1d4ed8'],
  gondola: ['#ef4444', '#f59e0b', '#0ea5e9', '#10b981'],
};

function hashId(id: string): number {
  let h = 2166136261;
  for (let i = 0; i < id.length; i++) h = Math.imul(h ^ id.charCodeAt(i), 16777619);
  return h >>> 0;
}

/** The line's display colour as '#rrggbb' (its own, else a stable palette pick). */
export function transitLineColor(line: Pick<TransitLine, 'id' | 'mode' | 'color'>): string {
  if (line.color && /^#[0-9a-fA-F]{6}$/.test(line.color)) return line.color;
  const pal = TRANSIT_MODE_PALETTE[line.mode] ?? TRANSIT_MODE_PALETTE.bus;
  return pal[hashId(line.id) % pal.length];
}

export function transitLineColorHex(line: Pick<TransitLine, 'id' | 'mode' | 'color'>): number {
  return Number.parseInt(transitLineColor(line).slice(1), 16);
}

export const TRANSIT_MODE_ICON: Record<TransitMode, string> = {
  bus: '🚌',
  tour_bus: '🚍',
  tram: '🚋',
  metro: '🚇',
  el_rail: '🚝',
  rail: '🚆',
  freight_rail: '🚂',
  ferry: '⛴️',
  water_taxi: '🚤',
  hsr: '🚅',
  gondola: '🚡',
};

// ------------------------------------------------------------------ route planning

export function isRailMode(mode: TransitMode): boolean {
  return mode === 'rail' || mode === 'el_rail' || mode === 'hsr' || mode === 'freight_rail';
}

/** Tiles a mode's vehicles physically run on (track or carriageway), as opposed to the buildings it serves. */
export function isRunningSurface(mode: TransitMode, t: Tile | undefined): boolean {
  if (!t) return false;
  if (mode === 'metro') {
    return (
      Boolean(t.subwayTunnel) ||
      Boolean(t.hasSubwayStation) ||
      t.structure === 'transit_portal' ||
      t.structure === 'rail_track' ||
      t.structure === 'rail_bridge' ||
      t.elevatedDeck?.kind === 'el_rail' ||
      t.tunnelTube?.kind === 'rail' ||
      Boolean(t.hasRailCrossing)
    );
  }
  if (isRailMode(mode)) {
    return (
      t.structure === 'rail_track' ||
      t.structure === 'rail_bridge' ||
      t.elevatedDeck?.kind === 'el_rail' ||
      t.elevatedDeck?.kind === 'hsr' ||
      t.tunnelTube?.kind === 'rail' ||
      t.structure === 'transit_portal' ||
      Boolean(t.subwayTunnel) ||
      Boolean(t.hasRailCrossing)
    );
  }
  if (mode === 'bus' || mode === 'tour_bus' || mode === 'tram') {
    return (
      t.structure === 'road' ||
      t.structure === 'bridge' ||
      t.structure === 'drawbridge' ||
      t.structure === 'roundabout' ||
      t.structure === 'toll_booth' ||
      t.structure === 'highway_ramp'
    );
  }
  return true;
}

function isStationTile(t: Tile | undefined): boolean {
  return Boolean(
    t &&
      (t.structure === 'train_station' ||
        t.structure === 'grand_central' ||
        t.structure === 'grand_central_hall' ||
        isViaductStation(t))
  );
}

/** True when consecutive path points are neighbours, or the straight chord between them stays on running tiles. */
export function chordIsRunnable(mode: TransitMode, tiles: Tile[][], p: Coord, q: Coord): boolean {
  const dx = q.x - p.x;
  const dy = q.y - p.y;
  if (Math.abs(dx) + Math.abs(dy) <= 1) return true;
  if (Math.abs(dx) <= 1 && Math.abs(dy) <= 1 && (mode === 'metro' || mode === 'rail' || mode === 'el_rail' || mode === 'hsr' || mode === 'freight_rail')) {
    return true;
  }
  const steps = Math.ceil(Math.hypot(dx, dy) * 3);
  for (let k = 1; k < steps; k++) {
    const u = k / steps;
    const tx = Math.floor(p.x + 0.5 + dx * u);
    const ty = Math.floor(p.y + 0.5 + dy * u);
    if ((tx === p.x && ty === p.y) || (tx === q.x && ty === q.y)) continue;
    if (!isRunningSurface(mode, tiles[ty]?.[tx])) return false;
  }
  return true;
}

/**
 * True when a metro line's path uses a portal, so its trains come up onto surface or elevated track. A plain tunnel
 * that merely passes beneath a surface rail tile stays underground (no ghost cars riding the track above it).
 */
export function metroComesUp(line: Pick<TransitLine, 'path'>, tiles: Tile[][]): boolean {
  const path = line.path;
  if (!path) return false;
  for (let i = 0; i < path.length; i++) if (tiles[path[i].y]?.[path[i].x]?.structure === 'transit_portal') return true;
  return false;
}

export interface PlannedRoute {
  /** Contiguous tile path the vehicles run on. */
  pts: Coord[];
  /** Indices into `pts` of intermediate stops (termini are always stops and are not listed). */
  stopIdx: number[];
}

/**
 * Plans the drawn route for a non-ferry line. Returns null when the line has no routed path (vehicles then stay
 * off the map rather than driving straight through buildings).
 */
export function planLineRoute(line: Pick<TransitLine, 'mode' | 'path' | 'stops'>, tiles: Tile[][]): PlannedRoute | null {
  const raw = line.path;
  if (!raw || raw.length < 2) return null;
  // 1. Longest contiguous run. Routed grid paths are 4-connected; a longer jump is either a sparse waypoint list
  //    (older saves, fixtures) or a routing segment that failed. It only breaks the run when the straight chord
  //    between the two points crosses a tile the vehicle cannot run on (a building, water, open ground).
  let bestA = 0;
  let bestB = 0;
  let a = 0;
  for (let i = 1; i <= raw.length; i++) {
    const gap = i === raw.length || !chordIsRunnable(line.mode, tiles, raw[i - 1], raw[i]);
    if (gap) {
      if (i - 1 - a > bestB - bestA) {
        bestA = a;
        bestB = i - 1;
      }
      a = i;
    }
  }
  let lo = bestA;
  let hi = bestB;
  if (hi - lo < 1) return null;
  // 2. Trim endpoint building tiles (keep at least two tiles).
  const mode = line.mode;
  while (hi - lo >= 2 && !isRunningSurface(mode, tiles[raw[lo].y]?.[raw[lo].x])) lo++;
  while (hi - lo >= 2 && !isRunningSurface(mode, tiles[raw[hi].y]?.[raw[hi].x])) hi--;
  const pts: Coord[] = [];
  for (let i = lo; i <= hi; i++) pts.push({ x: raw[i].x, y: raw[i].y });

  // 3. Stop tiles.
  const isStop = (p: Coord): boolean => {
    const t = tiles[p.y]?.[p.x];
    if (!t) return false;
    if (mode === 'rail' || mode === 'el_rail' || mode === 'hsr') {
      if (line.stops?.some((s) => s.x === p.x && s.y === p.y)) return true;
      if (isStationTile(t)) return true;
      return (
        isStationTile(tiles[p.y - 1]?.[p.x]) ||
        isStationTile(tiles[p.y + 1]?.[p.x]) ||
        isStationTile(tiles[p.y]?.[p.x - 1]) ||
        isStationTile(tiles[p.y]?.[p.x + 1])
      );
    }
    if (mode === 'metro') {
      if (line.stops?.some((s) => s.x === p.x && s.y === p.y)) return true;
      if (t.hasSubwayStation || t.structure === 'metro_station' || t.structure === 'grand_central') return true;
      if (isStationTile(t)) return true;
      return (
        isStationTile(tiles[p.y - 1]?.[p.x]) ||
        isStationTile(tiles[p.y + 1]?.[p.x]) ||
        isStationTile(tiles[p.y]?.[p.x - 1]) ||
        isStationTile(tiles[p.y]?.[p.x + 1])
      );
    }
    if (mode === 'bus' || mode === 'tour_bus' || mode === 'tram') {
      if (line.stops?.some((s) => s.x === p.x && s.y === p.y)) return true;
      if (mode === 'tour_bus') return Boolean(t.hasTourBusStop || t.manualStopKind === 'tour_bus');
      if (mode === 'bus') return Boolean(t.hasBusStop || t.manualStopKind === 'bus');
      return t.manualStopKind === 'tram';
    }
    return false;
  };
  const stopIdx: number[] = [];
  let runStart = -1;
  for (let i = 1; i <= pts.length - 1; i++) {
    const on = i < pts.length - 1 && isStop(pts[i]);
    if (on && runStart < 0) runStart = i;
    if (!on && runStart >= 0) {
      stopIdx.push((runStart + i - 1) >> 1);
      runStart = -1;
    }
  }
  return { pts, stopIdx };
}

/**
 * The tiles where a rail line stays on the ground under a viaduct, so it is drawn there and not on the deck above.
 * Undefined for every other line (almost all of them).
 */
export function railUnderDeckTiles(
  mode: TransitMode,
  tiles: Tile[][],
  pts: readonly Coord[]
): Set<number> | undefined {
  if (!isRailMode(mode)) return undefined;
  const levels = railPathLevels(tiles, pts, mode === 'el_rail' ? RAIL_DECK : RAIL_GROUND);
  let under: Set<number> | undefined;
  for (let i = 0; i < pts.length; i++) {
    if (levels[i] !== RAIL_GROUND) continue;
    const tile = tiles[pts[i].y]?.[pts[i].x];
    if (!tile) continue;
    if (isElRailDeck(tile)) {
      (under ??= new Set()).add(pts[i].y * MAP_SIZE + pts[i].x);
      continue;
    }
    if (
      tile.structure === 'train_station' ||
      tile.structure === 'grand_central' ||
      tile.structure === 'freight_depot'
    ) {
      const fp = resolveBuildingFootprint(tiles, tile);
      if (fp && resolveStationElevationMode(tiles, fp.ox, fp.oy, fp.w, fp.h) === 'dual') {
        (under ??= new Set()).add(pts[i].y * MAP_SIZE + pts[i].x);
      }
    }
  }
  return under;
}

/** Nearest arc-length position on a polyline (xs/zs with cumulative lengths cumS) to (px, pz). */
export function projectOntoPolyline(
  xs: ArrayLike<number>,
  zs: ArrayLike<number>,
  cumS: ArrayLike<number>,
  count: number,
  px: number,
  pz: number
): number {
  let bestD2 = Infinity;
  let bestS = 0;
  for (let i = 0; i < count - 1; i++) {
    const ax = xs[i];
    const az = zs[i];
    const dx = xs[i + 1] - ax;
    const dz = zs[i + 1] - az;
    const l2 = dx * dx + dz * dz;
    let u = l2 > 1e-9 ? ((px - ax) * dx + (pz - az) * dz) / l2 : 0;
    u = u < 0 ? 0 : u > 1 ? 1 : u;
    const cx = ax + dx * u - px;
    const cz = az + dz * u - pz;
    const d2 = cx * cx + cz * cz;
    if (d2 < bestD2) {
      bestD2 = d2;
      bestS = cumS[i] + (cumS[i + 1] - cumS[i]) * u;
    }
  }
  return bestS;
}

/**
 * Sorted stop positions on [minS, maxS]: both termini plus each intermediate stop, clamped into range, with stops
 * closer than `minGap` to each other (or to a terminus) merged.
 */
export function buildStopList(intermediate: readonly number[], minS: number, maxS: number, minGap = 0.6): number[] {
  const sorted = intermediate
    .map((s) => (s < minS ? minS : s > maxS ? maxS : s))
    .filter((s) => s - minS >= minGap && maxS - s >= minGap)
    .sort((p, q) => p - q);
  const out = [minS];
  for (const s of sorted) {
    if (s - out[out.length - 1] >= minGap) out.push(s);
  }
  out.push(maxS);
  return out;
}

// ------------------------------------------------------------------ service profile

const KIND_DWELL = 0;
const KIND_LEG = 1;

export interface ServiceProfile {
  /** Phase start times (seconds into the cycle). */
  readonly start: Float64Array;
  readonly dur: Float64Array;
  readonly kind: Uint8Array;
  /** Arc position the phase starts at (dwell: where it waits). */
  readonly from: Float64Array;
  readonly to: Float64Array;
  /** Leg: peak speed reached and time spent accelerating (= time spent braking). */
  readonly vPeak: Float64Array;
  readonly tAcc: Float64Array;
  /** Direction after the phase: +1 towards the line's far end, -1 back. */
  readonly dir: Int8Array;
  /** Direction during the first half of a dwell (differs from `dir` only at a terminus, where it turns). */
  readonly arriveDir: Int8Array;
  readonly cycle: number;
  readonly phases: number;
}

export interface ServiceSample {
  s: number;
  dir: number;
  speed: number;
  dwelling: boolean;
  /** Progress (0..1) through a terminus dwell, where the vehicle turns round; 0 everywhere else. */
  turn: number;
  /** Progress (0..1) through any dwell (stop or terminus); 0 on a leg. */
  dwellP: number;
  /** Direction the vehicle leaves the current dwell in (its riders' direction); equals `dir` on a leg. */
  departDir: number;
}

export function makeServiceSample(): ServiceSample {
  return { s: 0, dir: 1, speed: 0, dwelling: false, turn: 0, dwellP: 0, departDir: 1 };
}

/** Time to run a leg of length L from rest to rest, with its peak speed and acceleration time. */
export function legTiming(L: number, cruise: number, accel: number): { T: number; vPeak: number; tAcc: number } {
  if (L <= 1e-6) return { T: 0, vPeak: 0, tAcc: 0 };
  const dAcc = (cruise * cruise) / (2 * accel);
  if (L >= 2 * dAcc) {
    const tAcc = cruise / accel;
    return { T: 2 * tAcc + (L - 2 * dAcc) / cruise, vPeak: cruise, tAcc };
  }
  const tAcc = Math.sqrt(L / accel);
  return { T: 2 * tAcc, vPeak: accel * tAcc, tAcc };
}

/**
 * Builds the out-and-back (or continuous circular `loop`) profile over sorted stop positions:
 * - Out-and-back (`loop = false`): leg 0->1, dwell 1, ..., leg ->n-1, terminus dwell n-1, leg back ..., leg ->0, terminus dwell 0.
 * - Circle / Loop (`loop = true`): leg 0->1, dwell 1, ..., leg (n-2)->(n-1), dwell (n-1) wrapping continuously to 0.
 */
export function buildServiceProfile(
  stops: readonly number[],
  spec: TransitModeSpec,
  loop = false
): ServiceProfile {
  const st = stops.length >= 2 ? stops : [stops[0] ?? 0, stops[0] ?? 0];
  const n = st.length;
  const isLoop = loop && n >= 2;
  const phases = isLoop ? 2 * (n - 1) : 4 * n - 4;
  const start = new Float64Array(phases);
  const dur = new Float64Array(phases);
  const kind = new Uint8Array(phases);
  const from = new Float64Array(phases);
  const to = new Float64Array(phases);
  const vPeak = new Float64Array(phases);
  const tAcc = new Float64Array(phases);
  const dir = new Int8Array(phases);
  const arriveDir = new Int8Array(phases);
  let t = 0;
  let p = 0;
  const pushDwell = (s: number, d: number, arrive: number, depart: number): void => {
    start[p] = t;
    dur[p] = Math.max(0, d);
    kind[p] = KIND_DWELL;
    from[p] = s;
    to[p] = s;
    arriveDir[p] = arrive;
    dir[p] = depart;
    t += dur[p];
    p++;
  };
  const pushLeg = (a: number, b: number): void => {
    const lt = legTiming(Math.abs(b - a), spec.cruise, spec.accel);
    start[p] = t;
    dur[p] = lt.T;
    kind[p] = KIND_LEG;
    from[p] = a;
    to[p] = b;
    vPeak[p] = lt.vPeak;
    tAcc[p] = lt.tAcc;
    dir[p] = b >= a ? 1 : -1;
    arriveDir[p] = dir[p];
    t += lt.T;
    p++;
  };
  if (isLoop) {
    for (let i = 0; i < n - 1; i++) {
      pushLeg(st[i], st[i + 1]);
      pushDwell(st[i + 1], spec.dwell > 0 ? spec.dwell : spec.terminusDwell * 0.6, 1, 1);
    }
    return { start, dur, kind, from, to, vPeak, tAcc, dir, arriveDir, cycle: Math.max(1e-3, t), phases };
  }
  for (let i = 0; i < n - 1; i++) {
    pushLeg(st[i], st[i + 1]);
    if (i + 1 < n - 1) pushDwell(st[i + 1], spec.dwell, 1, 1);
  }
  pushDwell(st[n - 1], spec.terminusDwell, 1, -1);
  for (let i = n - 1; i > 0; i--) {
    pushLeg(st[i], st[i - 1]);
    if (i - 1 > 0) pushDwell(st[i - 1], spec.dwell, -1, -1);
  }
  pushDwell(st[0], spec.terminusDwell, -1, 1);
  return { start, dur, kind, from, to, vPeak, tAcc, dir, arriveDir, cycle: Math.max(1e-3, t), phases };
}

/** Position on the route at time `time` (seconds, any value: wraps by the cycle). Allocation free. */
export function sampleServiceProfile(p: ServiceProfile, time: number, out: ServiceSample): ServiceSample {
  let t = time % p.cycle;
  if (t < 0) t += p.cycle;
  let lo = 0;
  let hi = p.phases - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (p.start[mid] <= t) lo = mid;
    else hi = mid - 1;
  }
  const k = lo;
  const tau = t - p.start[k];
  if (p.kind[k] === KIND_DWELL) {
    out.s = p.from[k];
    out.dir = tau < p.dur[k] * 0.5 ? p.arriveDir[k] : p.dir[k];
    out.speed = 0;
    out.dwelling = true;
    out.turn = p.arriveDir[k] !== p.dir[k] && p.dur[k] > 0 ? Math.min(1, Math.max(1e-6, tau / p.dur[k])) : 0;
    out.dwellP = p.dur[k] > 0 ? Math.min(1, Math.max(0, tau / p.dur[k])) : 1;
    out.departDir = p.dir[k];
    return out;
  }
  const L = Math.abs(p.to[k] - p.from[k]);
  const T = p.dur[k];
  const ta = p.tAcc[k];
  const v = p.vPeak[k];
  const a = ta > 1e-9 ? v / ta : 0;
  let d: number;
  let spd: number;
  if (tau <= ta) {
    d = 0.5 * a * tau * tau;
    spd = a * tau;
  } else if (tau >= T - ta) {
    const r = Math.max(0, T - tau);
    d = L - 0.5 * a * r * r;
    spd = a * r;
  } else {
    d = 0.5 * a * ta * ta + v * (tau - ta);
    spd = v;
  }
  d = d < 0 ? 0 : d > L ? L : d;
  out.dir = p.dir[k];
  out.s = p.from[k] + out.dir * d;
  out.speed = spd;
  out.dwelling = false;
  out.turn = 0;
  out.dwellP = 0;
  out.departDir = out.dir;
  return out;
}

// ------------------------------------------------------------------ consists

export interface ConsistCar {
  arch: ArchetypeId;
  /** Car centre relative to the consist centre, along +s (towards the line's far end). */
  offset: number;
  /** True when the car faces -s (rear cab car, rear tram section). */
  flip: boolean;
  /** Fixed tint for this car, or -1 to use the line colour. */
  tint: number;
}

/** Car lengths in world units after ARCHETYPE_SCALE (models.ts). */
export const CAR_LENGTH: Partial<Record<ArchetypeId, number>> = {
  train_loco: 0.38,
  train_coach: 0.36,
  train_cab: 0.37,
  emu_cab: 0.36,
  emu_car: 0.34,
  freight_loco: 0.34,
  freight_car: 0.34,
  tank_car: 0.3,
  hopper_car: 0.3,
  tram: 0.33 * 1.15,
  bus: 0.245 * 1.35,
  bus_trailer: 0.17 * 1.35,
  subway_cab: 0.35,
  subway_car: 0.34,
};

const CAR_GAP = 0.014;
/** AD2 item 13 freight colours (rust, blue, green) plus a grey tank. */
const WAGON_TINTS = [0x9e4f35, 0x3d6f9c, 0x4f8a5a, 0x8a9099, 0x9e4f35];

function layout(cars: Array<Omit<ConsistCar, 'offset'>>): { cars: ConsistCar[]; length: number } {
  let len = 0;
  for (let i = 0; i < cars.length; i++) len += (CAR_LENGTH[cars[i].arch] ?? 0.3) + (i > 0 ? CAR_GAP : 0);
  // First car is the front (+s end).
  let cursor = len * 0.5;
  const out: ConsistCar[] = [];
  for (let i = 0; i < cars.length; i++) {
    const l = CAR_LENGTH[cars[i].arch] ?? 0.3;
    out.push({ ...cars[i], offset: cursor - l * 0.5 });
    cursor -= l + CAR_GAP;
  }
  return { cars: out, length: len };
}

/**
 * Cars for one vehicle of a line, front (+s) first. `maxLen` caps the consist so it fits the route: middle cars
 * are dropped first. Push-pull trains and double-ended trams keep their orientation when they reverse.
 */
export function consistFor(mode: TransitMode, articulatedBus: boolean, maxLen: number): { cars: ConsistCar[]; length: number } {
  const L = -1;
  let spec: Array<Omit<ConsistCar, 'offset'>>;
  switch (mode) {
    case 'rail':
      spec = [
        { arch: 'train_loco', flip: false, tint: L },
        { arch: 'train_coach', flip: false, tint: L },
        { arch: 'train_coach', flip: false, tint: L },
        { arch: 'train_coach', flip: false, tint: L },
        { arch: 'train_cab', flip: true, tint: L },
      ];
      break;
    case 'el_rail':
      spec = [
        { arch: 'emu_cab', flip: false, tint: L },
        { arch: 'emu_car', flip: false, tint: L },
        { arch: 'emu_car', flip: false, tint: L },
        { arch: 'emu_cab', flip: true, tint: L },
      ];
      break;
    case 'metro':
      spec = [
        { arch: 'subway_cab', flip: false, tint: L },
        { arch: 'subway_car', flip: false, tint: L },
        { arch: 'subway_car', flip: false, tint: L },
        { arch: 'subway_cab', flip: true, tint: L },
      ];
      break;
    case 'freight_rail':
      spec = [{ arch: 'freight_loco', flip: false, tint: L }];
      for (let i = 0; i < 5; i++) {
        spec.push({ arch: i % 3 === 1 ? 'tank_car' : i % 3 === 2 ? 'hopper_car' : 'freight_car', flip: false, tint: WAGON_TINTS[i] });
      }
      // Push-pull: a second loco at the rear faces the other way, so the return leg is hauled, not pushed
      spec.push({ arch: 'freight_loco', flip: true, tint: L });
      break;
    case 'tram':
      spec = [
        { arch: 'tram', flip: false, tint: L },
        { arch: 'tram', flip: true, tint: L },
      ];
      break;
    case 'bus':
      spec = articulatedBus
        ? [
            { arch: 'bus', flip: false, tint: L },
            { arch: 'bus_trailer', flip: false, tint: L },
          ]
        : [{ arch: 'bus', flip: false, tint: L }];
      break;
    case 'tour_bus':
      // Open-top double-decker coach: always a single rigid vehicle, never an articulated trailer
      spec = [{ arch: 'bus', flip: false, tint: L }];
      break;
    default:
      spec = [{ arch: mode === 'ferry' ? 'ferry' : 'bus', flip: false, tint: L }];
  }
  let res = layout(spec);
  while (res.length > maxLen && spec.length > 2) {
    spec.splice(spec.length - 2, 1); // drop a middle car, keep both ends
    res = layout(spec);
  }
  if (res.length > maxLen && spec.length === 2 && mode !== 'tram') {
    spec.splice(1, 1);
    res = layout(spec);
  }
  return res;
}
