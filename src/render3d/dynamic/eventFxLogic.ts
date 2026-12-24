/**
 * Pure logic for the city event visuals (football, soccer, concerts, parades, exhibitions; see `eventFx.ts`): how
 * strongly a venue glows in each phase, how many people stream to or from it and along which roads, where the parade
 * train is, when and where fireworks go off, and how the searchlights sweep. No three.js import: everything here is
 * plain numbers so it is unit-testable.
 *
 * Event contract (types.ts `CityEvent`): `phase` goes announced -> arriving -> live -> egress -> done. The sim only
 * advances `phaseProgress` once per world tick, so `advanceProgress` smooths it for the renderer. Everything is
 * deterministic from the event id, so a reload shows the same crowd and the same fireworks.
 */
import type { CityEvent, CityEventKind, Coord } from '../../types.ts';
import { fxHash } from './incidentFxLogic.ts';

export { fxHash };

export type FxEvent = Pick<CityEvent, 'id' | 'kind' | 'x' | 'y' | 'w' | 'h' | 'phase' | 'phaseProgress' | 'fill' | 'attendance'> & {
  doneSec?: number;
  phaseTicksTotal?: number;
  route?: ReadonlyArray<Coord>;
  /** Regatta: water waypoints (tile coords) the boats race through; the race loops back to `course[0]`. */
  course?: ReadonlyArray<Coord>;
  /** Regatta: index of the winning boat (the sim may set it late; see `regattaWinner`). */
  winner?: number;
  /** True when museum exhibition / spectacle is a blockbuster with curated bonus effects. */
  isBlockbuster?: boolean;
  /** Active exhibition theme label. */
  exhibitionTheme?: string;
  /** [feat-pride] A parade held as the city's Pride parade: rainbow bunting, floats and confetti, dancers in place of a band. */
  theme?: 'pride';
};

/** Events drawn at once (nearest first). */
export const MAX_EVENT_FX = 3;
/** Walkers per venue and across all venues (the shared people pool holds 512). */
export const MAX_CROWD_PER_EVENT = 90;
export const MAX_CROWD_TOTAL = 150;
/** Parade train: walkers and floats per parade. */
export const PARADE_ITEMS = 14;
export const PARADE_SPACING = 0.46;
/** Real seconds a finished event's lights and crowds take to fade (matches `EVENT_DONE_LINGER_SEC` in sim/events.ts). */
export const DONE_FADE_SEC = 4;
/** Walking speed of the crowd in tiles per second. */
export const CROWD_SPEED = 0.24;
export const FIREWORK_PERIOD = 2.5;
export const FIREWORK_SLOTS = 3;
export const FIREWORK_SPARKS = 14;
export const FIREWORK_RISE_SEC = 0.5;
export const FIREWORK_SPARK_LIFE = 1.5;
/** Pennants per bunting string side (one every `BUNTING_SPACING` tiles) and the cap per parade. */
export const BUNTING_SPACING = 0.5;
export const MAX_BUNTING = 140;
export const CONFETTI_PER_FLOAT = 9;

const clamp01 = (v: number): number => (v < 0 ? 0 : v > 1 ? 1 : v);
const smooth = (a: number, b: number, x: number): number => {
  const t = clamp01((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};

export interface Rgb {
  r: number;
  g: number;
  b: number;
}

export interface EventStyle {
  /** Glow colour (HDR for additive blending). */
  glow: Rgb;
  /** Crowd size factor (0 = no walkers to a venue). */
  crowd: number;
  /** Searchlight beams while it is on. */
  beams: number;
  /** Fireworks on the kind's own cue (concert all night, sports at kickoff and the finish, parade at the end). */
  fireworks: boolean;
}

export const EVENT_STYLE: Readonly<Record<CityEventKind, EventStyle>> = {
  football_game: { glow: { r: 1.5, g: 1.0, b: 0.4 }, crowd: 1, beams: 4, fireworks: true },
  soccer_match: { glow: { r: 0.55, g: 1.4, b: 0.7 }, crowd: 0.9, beams: 4, fireworks: true },
  concert: { glow: { r: 1.5, g: 0.45, b: 1.55 }, crowd: 0.8, beams: 6, fireworks: true },
  parade: { glow: { r: 1.6, g: 0.75, b: 0.35 }, crowd: 0, beams: 0, fireworks: true },
  exhibition: { glow: { r: 0.6, g: 1.2, b: 1.5 }, crowd: 0.3, beams: 2, fireworks: false },
  harbor_fireworks: { glow: { r: 0.45, g: 1.25, b: 1.9 }, crowd: 0.45, beams: 4, fireworks: true },
  // [feat-living-waterfronts] Water / sky spectacles: no venue, so no crowd walkers and no searchlights. The regatta
  // fires its fireworks over the finish line; the drone show only at night, as a finale.
  regatta: { glow: { r: 0.5, g: 1.1, b: 1.8 }, crowd: 0, beams: 0, fireworks: true },
  drone_show: { glow: { r: 0.6, g: 0.9, b: 1.9 }, crowd: 0, beams: 0, fireworks: true },
};

/** Festive colours (HDR) for fireworks, confetti and bunting. */
export const FESTIVE: ReadonlyArray<Rgb> = [
  { r: 1.9, g: 0.35, b: 0.3 },
  { r: 1.9, g: 1.5, b: 0.3 },
  { r: 0.4, g: 1.3, b: 1.9 },
  { r: 0.5, g: 1.9, b: 0.6 },
  { r: 1.8, g: 0.55, b: 1.6 },
  { r: 1.9, g: 1.0, b: 0.3 },
];

/** [feat-pride] The six rainbow-flag colours in order (HDR like `FESTIVE`, and as many, so it can stand in for it by index). */
export const PRIDE_RAINBOW: ReadonlyArray<Rgb> = [
  { r: 1.9, g: 0.22, b: 0.2 },
  { r: 1.9, g: 0.8, b: 0.12 },
  { r: 1.9, g: 1.6, b: 0.2 },
  { r: 0.25, g: 1.35, b: 0.4 },
  { r: 0.25, g: 0.6, b: 1.9 },
  { r: 1.05, g: 0.35, b: 1.6 },
];

/** Coats for the crowd (hex) and which person looks to hand out (no umbrella, no seated). */
export const CROWD_COATS: ReadonlyArray<number> = [
  0xd9534f, 0xf0ad4e, 0x3b82c4, 0x4ea36b, 0xf4f1ea, 0x7a5aa6, 0x1f2933, 0xe8c547, 0xc2476a, 0x2f6f73,
];
export const CROWD_LOOKS: ReadonlyArray<number> = [0, 1, 2, 4, 5, 6];

// ---- phases -----------------------------------------------------------------------------------------------------

/** 0..1 fade for a finished event (1 while it is still running). */
export function eventFade(ev: Pick<FxEvent, 'phase' | 'doneSec'>): number {
  if (ev.phase !== 'done') return 1;
  return clamp01(1 - (ev.doneSec ?? 0) / DONE_FADE_SEC);
}

export function isParade(ev: Pick<FxEvent, 'kind'>): boolean {
  return ev.kind === 'parade';
}

/** Regattas and drone shows have no floodlit venue (they are drawn by their own passes in `eventFx.ts`). */
export function hasVenue(ev: Pick<FxEvent, 'kind'>): boolean {
  return ev.kind !== 'parade' && ev.kind !== 'regatta' && ev.kind !== 'drone_show';
}

/** How strongly a venue is lit for the event (0..1): warms up when announced, full while live, eases off at egress. */
export function venueGlow(ev: FxEvent): number {
  if (!hasVenue(ev)) return 0;
  const p = clamp01(ev.phaseProgress);
  let base: number;
  switch (ev.phase) {
    case 'announced':
      base = 0.12 + 0.2 * p;
      break;
    case 'arriving':
      base = 0.34 + 0.4 * p;
      break;
    case 'live':
      base = 1;
      break;
    case 'egress':
      base = 1 - 0.45 * p;
      break;
    default:
      base = 0.55 * eventFade(ev);
      break;
  }
  return ev.isBlockbuster ? Math.min(1.25, base * 1.35) : base;
}

/** Pulse of the rooftop ring that marks an announced event (it fades out while the crowd arrives). */
export function announceRing(ev: FxEvent, timeSec: number): number {
  if (ev.phase === 'announced') return 0.6 + 0.4 * Math.sin(timeSec * 2.6 + ev.id);
  if (ev.phase === 'arriving') return 0.5 * (1 - clamp01(ev.phaseProgress));
  return 0;
}

/** Event phases that draw a crowd at all. */
export function crowdPhase(ev: Pick<FxEvent, 'phase'>): boolean {
  return ev.phase === 'arriving' || ev.phase === 'live' || ev.phase === 'egress';
}

export interface CrowdProfile {
  /** Walkers to draw (fractional: the last one fades in or out). */
  count: number;
  /** +1 toward the venue, -1 away from it. */
  dir: 1 | -1;
}

/** How many people stream in or out, and which way. Follows attendance, fill and the phase. */
export function crowdProfile(ev: FxEvent): CrowdProfile {
  const style = EVENT_STYLE[ev.kind];
  if (style.crowd <= 0 || !crowdPhase(ev)) return { count: 0, dir: 1 };
  const size = Math.min(1, Math.sqrt(Math.max(0, ev.attendance) / 24000) * 0.8 + 0.2 * clamp01(ev.fill));
  const full = Math.min(MAX_CROWD_PER_EVENT, (14 + 78 * size) * style.crowd);
  const p = clamp01(ev.phaseProgress);
  if (ev.phase === 'arriving') return { count: full * (0.45 + 0.55 * smooth(0, 0.35, p)), dir: 1 };
  if (ev.phase === 'egress') return { count: full * (1 - 0.7 * smooth(0.2, 1, p)), dir: -1 };
  // live: a few latecomers still hurrying in
  return { count: full * 0.12 * (1 - p), dir: 1 };
}

/** Weight of walker `i` when `count` are wanted (the last one fades in or out instead of popping). */
export function slotWeight(count: number, i: number): number {
  return clamp01(count - i);
}

// ---- smoothing the per-tick progress -------------------------------------------------------------------------------

export interface ProgressTrack {
  phase: string;
  /** Progress reported by the sim at the last change and the real time it changed. */
  p: number;
  at: number;
  /** Estimated real seconds per world tick (smoothed from what we have seen). */
  tickSec: number;
  /** Progress at the moment of the last change before this one (so the display never jumps back). */
  from: number;
  shown: number;
  /** How many progress changes were seen in this phase (the first one is a partial tick, so it is not timed). */
  seen: number;
  /** A tick length far from the estimate, waiting for a second one that agrees before it is believed. */
  cand: number;
}

export function newProgressTrack(ev: Pick<FxEvent, 'phase' | 'phaseProgress'>, now: number): ProgressTrack {
  return { phase: ev.phase, p: ev.phaseProgress, at: now, tickSec: 1.35, from: ev.phaseProgress, shown: ev.phaseProgress, seen: 0, cand: 0 };
}

/**
 * The sim moves `phaseProgress` once per world tick. This eases the value in between: from the last reported step it
 * glides toward the next expected one over one tick, and never goes backwards.
 */
export function advanceProgress(tr: ProgressTrack, ev: Pick<FxEvent, 'phase' | 'phaseProgress' | 'phaseTicksTotal'>, now: number): number {
  if (ev.phase !== tr.phase) {
    tr.phase = ev.phase;
    tr.p = ev.phaseProgress;
    tr.from = ev.phaseProgress;
    tr.at = now;
    tr.seen = 0;
    tr.cand = 0;
    tr.shown = ev.phase === 'done' ? 1 : ev.phaseProgress;
    return tr.shown;
  }
  if (ev.phaseProgress !== tr.p) {
    const dt = now - tr.at;
    if (tr.seen > 0 && dt > 0.2 && dt < 20) {
      // A speed change (1x/2x/4x) shows up as a tick length far from the estimate: take it at once. Long gaps
      // (a pause) only nudge the estimate, so the next normal tick corrects it.
      // Two agreeing outliers in a row are a speed change; one alone may be a frame stall.
      if (dt <= 4 && Math.abs(dt - tr.tickSec) > 0.4 * tr.tickSec) {
        if (tr.cand > 0 && Math.abs(dt - tr.cand) < 0.25 * tr.cand) {
          tr.tickSec = dt;
          tr.cand = 0;
        } else {
          tr.cand = dt;
          tr.tickSec = tr.tickSec * 0.6 + dt * 0.4;
        }
      } else {
        if (dt <= 4) tr.cand = 0;
        tr.tickSec = tr.tickSec * 0.6 + dt * 0.4;
      }
    }
    tr.seen++;
    tr.from = Math.max(tr.shown, tr.p);
    tr.p = ev.phaseProgress;
    tr.at = now;
  }
  const step = 1 / Math.max(1, ev.phaseTicksTotal ?? 3);
  const k = clamp01((now - tr.at) / Math.max(0.2, tr.tickSec));
  const target = Math.min(1, tr.p + step * k);
  const v = Math.max(tr.shown, Math.min(target, 1));
  tr.shown = ev.phase === 'done' ? 1 : v;
  return tr.shown;
}

// ---- polylines and crowd paths -------------------------------------------------------------------------------------

export interface Pt {
  x: number;
  z: number;
}

export interface Polyline {
  x: Float32Array;
  z: Float32Array;
  cum: Float32Array;
  n: number;
  length: number;
}

export function makePolyline(pts: ReadonlyArray<Pt>): Polyline {
  const n = pts.length;
  const x = new Float32Array(n);
  const z = new Float32Array(n);
  const cum = new Float32Array(n);
  let len = 0;
  for (let i = 0; i < n; i++) {
    x[i] = pts[i].x;
    z[i] = pts[i].z;
    if (i > 0) len += Math.hypot(x[i] - x[i - 1], z[i] - z[i - 1]);
    cum[i] = len;
  }
  return { x, z, cum, n, length: len };
}

export interface PolyPose {
  x: number;
  z: number;
  /** Unit heading along the polyline (direction of increasing distance). */
  hx: number;
  hz: number;
}

/** Point and heading at `dist` tiles from the start of the polyline (clamped to its ends). */
export function polylineAt(poly: Polyline, dist: number, out: PolyPose): PolyPose {
  if (poly.n === 0) {
    out.x = out.z = 0;
    out.hx = 0;
    out.hz = 1;
    return out;
  }
  if (poly.n === 1) {
    out.x = poly.x[0];
    out.z = poly.z[0];
    out.hx = 0;
    out.hz = 1;
    return out;
  }
  const d = dist < 0 ? 0 : dist > poly.length ? poly.length : dist;
  let i = 1;
  while (i < poly.n - 1 && poly.cum[i] < d) i++;
  const d0 = poly.cum[i - 1];
  const seg = Math.max(1e-6, poly.cum[i] - d0);
  const u = clamp01((d - d0) / seg);
  out.x = poly.x[i - 1] + (poly.x[i] - poly.x[i - 1]) * u;
  out.z = poly.z[i - 1] + (poly.z[i] - poly.z[i - 1]) * u;
  out.hx = (poly.x[i] - poly.x[i - 1]) / seg;
  out.hz = (poly.z[i] - poly.z[i - 1]) / seg;
  return out;
}

/** The venue's edge point nearest to a tile (inset so people stop at the doors instead of inside the walls). */
export function entrancePoint(ox: number, oy: number, w: number, h: number, tx: number, ty: number): Pt {
  const cx = tx + 0.5;
  const cz = ty + 0.5;
  const inset = 0.15;
  return {
    x: Math.max(ox + inset, Math.min(ox + w - inset, cx)),
    z: Math.max(oy + inset, Math.min(oy + h - inset, cz)),
  };
}

/**
 * Roads leading to a venue, far end first. Breadth-first search from the road tiles next to the footprint, then the
 * far reaches in different compass directions are picked (so a crowd comes from several sides, not one lane).
 * `isRoad(x, y)` is a callback so this stays testable without a world. Each path is a list of tile coordinates ending
 * at the road tile that touches the venue.
 */
export function findApproachPaths(
  isRoad: (x: number, y: number) => boolean,
  ox: number,
  oy: number,
  w: number,
  h: number,
  maxPaths = 5,
  maxDepth = 14
): Coord[][] {
  const R = maxDepth + 1;
  const gx0 = ox - R;
  const gy0 = oy - R;
  const gw = w + 2 * R;
  const gh = h + 2 * R;
  const size = gw * gh;
  const dist = new Int16Array(size).fill(-1);
  const parent = new Int32Array(size).fill(-1);
  const queue = new Int32Array(size);
  let qh = 0;
  let qt = 0;
  const idx = (x: number, y: number): number => (y - gy0) * gw + (x - gx0);
  const inGrid = (x: number, y: number): boolean => x >= gx0 && y >= gy0 && x < gx0 + gw && y < gy0 + gh;

  // Sources: road tiles on the ring just outside the footprint (corners excluded: a lot is entered from a side)
  for (let x = ox; x < ox + w; x++) {
    for (const y of [oy - 1, oy + h]) {
      if (inGrid(x, y) && isRoad(x, y) && dist[idx(x, y)] < 0) {
        dist[idx(x, y)] = 0;
        queue[qt++] = idx(x, y);
      }
    }
  }
  for (let y = oy; y < oy + h; y++) {
    for (const x of [ox - 1, ox + w]) {
      if (inGrid(x, y) && isRoad(x, y) && dist[idx(x, y)] < 0) {
        dist[idx(x, y)] = 0;
        queue[qt++] = idx(x, y);
      }
    }
  }
  if (qt === 0) return [];
  let maxFound = 0;
  const DX = [1, -1, 0, 0];
  const DY = [0, 0, 1, -1];
  while (qh < qt) {
    const cur = queue[qh++];
    const d = dist[cur];
    if (d > maxFound) maxFound = d;
    if (d >= maxDepth) continue;
    const cx = (cur % gw) + gx0;
    const cy = Math.floor(cur / gw) + gy0;
    for (let k = 0; k < 4; k++) {
      const nx = cx + DX[k];
      const ny = cy + DY[k];
      if (!inGrid(nx, ny) || !isRoad(nx, ny)) continue;
      const ni = idx(nx, ny);
      if (dist[ni] >= 0) continue;
      dist[ni] = d + 1;
      parent[ni] = cur;
      queue[qt++] = ni;
    }
  }

  // Candidate far tiles, picked so their bearings around the venue differ
  const thr = Math.max(1, Math.floor(maxFound * 0.7));
  const vcx = ox + w / 2;
  const vcy = oy + h / 2;
  const cands: number[] = [];
  for (let i = 0; i < qt; i++) if (dist[queue[i]] >= thr) cands.push(queue[i]);
  const picked: number[] = [];
  const angles: number[] = [];
  const angOf = (i: number): number => Math.atan2((Math.floor(i / gw) + gy0 + 0.5) - vcy, ((i % gw) + gx0 + 0.5) - vcx);
  while (picked.length < maxPaths && cands.length > 0) {
    let best = -1;
    let bestScore = -Infinity;
    for (let c = 0; c < cands.length; c++) {
      const i = cands[c];
      const a = angOf(i);
      let sep = Math.PI;
      for (const pa of angles) {
        let da = Math.abs(a - pa);
        if (da > Math.PI) da = 2 * Math.PI - da;
        if (da < sep) sep = da;
      }
      if (picked.length > 0 && sep < 0.55) continue;
      const score = (picked.length === 0 ? 0 : sep) + 0.06 * dist[i];
      if (score > bestScore) {
        bestScore = score;
        best = c;
      }
    }
    if (best < 0) break;
    picked.push(cands[best]);
    angles.push(angOf(cands[best]));
    cands.splice(best, 1);
  }

  const paths: Coord[][] = [];
  for (const leaf of picked) {
    const path: Coord[] = [];
    let cur = leaf;
    let guard = 0;
    while (cur >= 0 && guard++ < 200) {
      path.push({ x: (cur % gw) + gx0, y: Math.floor(cur / gw) + gy0 });
      cur = parent[cur];
    }
    if (path.length >= 1) paths.push(path);
  }
  return paths;
}

/** A crowd path as a polyline: the road tile centres, then the doors of the venue. */
export function approachPolyline(path: ReadonlyArray<Coord>, ox: number, oy: number, w: number, h: number): Polyline {
  const pts: Pt[] = path.map((c) => ({ x: c.x + 0.5, z: c.y + 0.5 }));
  const last = path[path.length - 1];
  if (last) pts.push(entrancePoint(ox, oy, w, h, last.x, last.y));
  return makePolyline(pts);
}

/** Spokes over open ground for a venue with no road next to it (so the crowd still comes from somewhere). */
export function fallbackPolylines(ox: number, oy: number, w: number, h: number, reach = 4): Polyline[] {
  const cx = ox + w / 2;
  const cz = oy + h / 2;
  const r = Math.max(w, h) / 2;
  const dirs: Array<[number, number]> = [
    [0, 1],
    [1, 0],
    [0, -1],
    [-1, 0],
  ];
  return dirs.map(([dx, dz]) =>
    makePolyline([
      { x: cx + dx * (r + reach), z: cz + dz * (r + reach) },
      { x: cx + dx * (r * 0.9), z: cz + dz * (r * 0.9) },
    ])
  );
}

export interface Walker {
  x: number;
  z: number;
  hx: number;
  hz: number;
  swing: number;
  scale: number;
}

/**
 * One crowd member `slot` on `poly` at time `t`. Walkers cycle along their path (far end -> doors when `dir` is +1,
 * doors -> far end when -1), shrinking in and out at the ends so nobody pops. They keep to alternating sides of the road.
 */
export function crowdWalker(id: number, slot: number, pathCount: number, t: number, dir: 1 | -1, poly: Polyline, out: Walker): Walker {
  const len = Math.max(1.5, poly.length);
  const k = Math.floor(slot / Math.max(1, pathCount));
  const phase0 = (k * 0.618 + fxHash(id, slot, 5) * 0.35) % 1;
  const speed = CROWD_SPEED * (0.85 + 0.3 * fxHash(id, slot, 6));
  const ph = (((phase0 + (t * speed) / len) % 1) + 1) % 1;
  const s = dir > 0 ? ph : 1 - ph;
  const pose = _pose;
  polylineAt(poly, s * poly.length, pose);
  const side = fxHash(id, slot, 7) < 0.5 ? -1 : 1;
  const lateral = side * (0.2 + 0.12 * fxHash(id, slot, 8));
  out.x = pose.x - pose.hz * lateral;
  out.z = pose.z + pose.hx * lateral;
  out.hx = pose.hx * dir;
  out.hz = pose.hz * dir;
  out.swing = Math.sin(t * 8.5 + slot * 1.7);
  const edge = Math.min(smooth(0, 0.06, ph), 1 - smooth(0.9, 1, ph));
  out.scale = 0.92 + 0.16 * fxHash(id, slot, 9);
  out.scale *= edge;
  return out;
}
const _pose: PolyPose = { x: 0, z: 0, hx: 0, hz: 1 };

/**
 * Per-event crowd bookkeeping so the crowd changes size without anyone popping. `count` is the target eased over about
 * a second. Each slot walks one cycle at a time (far end <-> doors) and is only respawned when its cycle wraps while
 * its index is below the count; surplus walkers finish their walk into the doors. A slot that starts walking begins at
 * the start of a cycle, so egress walkers emerge at the doors. Typed arrays: nothing is allocated per frame.
 */
export interface CrowdState {
  count: number;
  at: number;
  /** The `at` of the previous frame (slots start at their own staggered moment between the two). */
  prevAt: number;
  /** The time the state was created (walkers spawned on that frame are spread along the path). */
  bornAt: number;
  on: Uint8Array;
  dir: Int8Array;
  t0: Float64Array;
}

export const CROWD_EASE_SEC = 0.35;

export function newCrowdState(now: number): CrowdState {
  return {
    count: -1,
    at: now,
    prevAt: now,
    bornAt: now,
    on: new Uint8Array(MAX_CROWD_PER_EVENT),
    dir: new Int8Array(MAX_CROWD_PER_EVENT),
    t0: new Float64Array(MAX_CROWD_PER_EVENT),
  };
}

/** Ease the smoothed walker count toward `target` (about a second to settle); the first call snaps. */
export function easeCrowdCount(cs: CrowdState, target: number, t: number): number {
  const dt = t - cs.at;
  cs.prevAt = cs.at;
  cs.at = t;
  if (cs.count < 0 || dt > 2 || dt < 0) {
    cs.count = target;
    cs.bornAt = t;
  }
  else cs.count += (target - cs.count) * (1 - Math.exp(-dt / CROWD_EASE_SEC));
  return cs.count;
}

/** Is any walker still on the road (so a crowd that is shrinking to nothing keeps being stepped)? */
export function crowdBusy(cs: CrowdState): boolean {
  for (let i = 0; i < MAX_CROWD_PER_EVENT; i++) if (cs.on[i] !== 0) return true;
  return false;
}

/**
 * Walker in `slot` at `t`, or null when that slot is idle. `count` is the eased count and `dir` the crowd's current
 * direction: a walker already on the road keeps the direction it set out with.
 */
export function crowdSlotWalker(
  cs: CrowdState,
  id: number,
  slot: number,
  pathCount: number,
  count: number,
  dir: 1 | -1,
  t: number,
  poly: Polyline,
  out: Walker
): Walker | null {
  if (slot >= MAX_CROWD_PER_EVENT || (cs.on[slot] === 0 && slot >= count)) return null;
  const len = Math.max(1.5, poly.length);
  const dur = len / (CROWD_SPEED * (0.85 + 0.3 * fxHash(id, slot, 6)));
  if (cs.on[slot] === 0) {
    const k = Math.floor(slot / Math.max(1, pathCount));
    const phase0 = (k * 0.618 + fxHash(id, slot, 5) * 0.35) % 1;
    if (t === cs.bornAt) cs.t0[slot] = t - phase0 * dur;
    else {
      // start at the path start at this slot's own staggered moment, so the crowd is not one tight pulse
      const a = Math.floor((cs.prevAt + phase0 * dur) / dur);
      const b = Math.floor((t + phase0 * dur) / dur);
      if (a === b) return null;
      cs.t0[slot] = b * dur - phase0 * dur;
    }
    cs.dir[slot] = dir;
    cs.on[slot] = 1;
  } else if (t - cs.t0[slot] >= dur) {
    if (slot < count) {
      cs.t0[slot] += Math.floor((t - cs.t0[slot]) / dur) * dur;
      cs.dir[slot] = dir;
    } else {
      cs.on[slot] = 0;
      return null;
    }
  }
  const d = cs.dir[slot] > 0 ? 1 : -1;
  const ph = Math.min(0.9999, Math.max(0, (t - cs.t0[slot]) / dur));
  const pose = _pose;
  polylineAt(poly, (d > 0 ? ph : 1 - ph) * poly.length, pose);
  const side = fxHash(id, slot, 7) < 0.5 ? -1 : 1;
  const lateral = side * (0.2 + 0.12 * fxHash(id, slot, 8));
  out.x = pose.x - pose.hz * lateral;
  out.z = pose.z + pose.hx * lateral;
  out.hx = pose.hx * d;
  out.hz = pose.hz * d;
  out.swing = Math.sin(t * 8.5 + slot * 1.7);
  out.scale = (0.92 + 0.16 * fxHash(id, slot, 9)) * Math.min(smooth(0, 0.06, ph), 1 - smooth(0.9, 1, ph));
  return out;
}

// ---- parade ---------------------------------------------------------------------------------------------------------

export function routePolyline(route: ReadonlyArray<Coord>): Polyline {
  return makePolyline(route.map((c) => ({ x: c.x + 0.5, z: c.y + 0.5 })));
}

export type ParadeKind = 'float' | 'walker';

/** What marches at position `k` in the train: every fifth one is a float, the rest are marchers (a band). */
export function paradeKind(k: number): ParadeKind {
  return k % 5 === 2 ? 'float' : 'walker';
}

export function paradeTrainLength(): number {
  return PARADE_ITEMS * PARADE_SPACING;
}

/** Distance the head of the parade has travelled along the route (0 before it starts, route + train when it is gone). */
export function paradeHead(routeLen: number, progress: number): number {
  return clamp01(progress) * (routeLen + paradeTrainLength());
}

export interface ParadeItem {
  kind: ParadeKind;
  /** Tiles along the route. */
  dist: number;
  /** 0..1 visibility (fades at both ends of the route). */
  weight: number;
}

/** Position of item `k` of the train, or null while it is not on the route. */
export function paradeItem(routeLen: number, progress: number, k: number, out: ParadeItem): ParadeItem | null {
  const d = paradeHead(routeLen, progress) - k * PARADE_SPACING;
  if (d < -0.0001 || d > routeLen + 0.0001) return null;
  out.kind = paradeKind(k);
  out.dist = d;
  out.weight = Math.min(smooth(0, 0.5, d), 1 - smooth(routeLen - 0.5, routeLen, d));
  return out;
}

/** Progress the parade train is shown at: it marches during `live`, waits at the start before and is gone after. */
export function paradeProgress(ev: Pick<FxEvent, 'phase'>, shown: number): number {
  if (ev.phase === 'live') return clamp01(shown);
  if (ev.phase === 'egress' || ev.phase === 'done') return 1;
  return 0;
}

/**
 * Where the train is once `live` is over: it keeps marching at the speed it had, from the last live progress, until
 * every item has passed the end of the route (progress 1).
 */
export function paradeProgressAfterLive(lastLive: number, ratePerSec: number, elapsedSec: number): number {
  return clamp01(lastLive + Math.max(0, ratePerSec) * Math.max(0, elapsedSec));
}

export interface ConfettiPiece {
  dx: number;
  dy: number;
  dz: number;
  alpha: number;
  colour: number;
  size: number;
}

/** Confetti thrown from a float: bursts up, then flutters down, looping every second or so. */
export function confettiPiece(id: number, floatIdx: number, k: number, t: number, out: ConfettiPiece): ConfettiPiece {
  const h1 = fxHash(id, floatIdx * 31 + k, 61);
  const h2 = fxHash(id, floatIdx * 31 + k, 62);
  const h3 = fxHash(id, floatIdx * 31 + k, 63);
  const period = 1.1 + 0.6 * h3;
  const ph = (t / period + h1) % 1;
  const up = Math.sin(Math.min(1, ph * 1.6) * Math.PI * 0.5);
  out.dx = (h1 - 0.5) * 0.3 * (0.4 + ph) + Math.sin(t * 3 + h2 * 6) * 0.015;
  out.dz = (h2 - 0.5) * 0.3 * (0.4 + ph) + Math.cos(t * 2.4 + h1 * 6) * 0.015;
  out.dy = 0.14 + 0.2 * up - 0.16 * ph * ph;
  out.alpha = smooth(0, 0.08, ph) * (1 - smooth(0.7, 1, ph));
  out.colour = Math.floor(h3 * FESTIVE.length) % FESTIVE.length;
  out.size = 0.012 + 0.008 * h2;
  return out;
}

export interface BuntingPennant {
  x: number;
  z: number;
  /** Height above the road. */
  y: number;
  colour: number;
}

/**
 * Pennants on strings along both sides of the parade route: one every `BUNTING_SPACING` tiles, hung from poles every
 * few pennants so the string sags between them. Returns `[x, z, y, colour]` quadruples (a flat array, built once).
 */
export function buntingLayout(poly: Polyline): Float32Array {
  const lateral = 0.42;
  const count = Math.min(MAX_BUNTING, Math.floor(poly.length / BUNTING_SPACING) * 2);
  const out = new Float32Array(Math.max(0, count) * 4);
  const pose: PolyPose = { x: 0, z: 0, hx: 0, hz: 1 };
  let n = 0;
  for (let i = 0; n < count; i++) {
    const d = (i + 0.5) * BUNTING_SPACING;
    if (d > poly.length) break;
    polylineAt(poly, d, pose);
    const seg = i % 6; // a pole every 6 pennants
    const sag = Math.sin(((seg + 0.5) / 6) * Math.PI);
    for (const side of [-1, 1]) {
      if (n >= count) break;
      out[n * 4] = pose.x - pose.hz * lateral * side;
      out[n * 4 + 1] = pose.z + pose.hx * lateral * side;
      out[n * 4 + 2] = 0.2 - 0.055 * sag;
      out[n * 4 + 3] = (i + (side > 0 ? 3 : 0)) % FESTIVE.length;
      n++;
    }
  }
  return n === count ? out : out.subarray(0, n * 4);
}

// ---- fireworks --------------------------------------------------------------------------------------------------------

/**
 * 0..1 how many fireworks are going off. A concert fires them all the way through; sports at kickoff and again for the
 * last quarter of the game; a parade for its finale. Parades and venues show them even by day, only fainter.
 */
export function fireworkLevel(ev: FxEvent, shown: number): number {
  const p = clamp01(shown);
  if (!EVENT_STYLE[ev.kind].fireworks) {
    return ev.isBlockbuster && ev.phase === 'live' ? 0.55 + 0.3 * smooth(0.2, 0.8, p) : 0;
  }
  if (ev.kind === 'harbor_fireworks') {
    if (ev.phase === 'live') return 0.85 + 0.15 * smooth(0.2, 0.8, p);
    if (ev.phase === 'egress' && p < 0.5) return 0.65;
    return 0;
  }
  if (ev.kind === 'concert') {
    if (ev.phase === 'live') return 0.55 + 0.45 * smooth(0.3, 0.9, p);
    return 0;
  }
  // [feat-living-waterfronts] regatta: a salute as the leaders cross the line and a long finale at egress; drone show: a finale burst
  if (ev.kind === 'regatta') {
    // a starting-gun salute over the line as the fleet sets off, a salute as the leaders cross and a long finale at egress
    if (ev.phase === 'live') return p > 0.9 ? 0.8 : p < 0.05 ? 0.5 : 0;
    return ev.phase === 'egress' && p < 0.7 ? 1 : 0;
  }
  if (ev.kind === 'drone_show') {
    if (ev.phase === 'live') return p > 0.82 ? 1 : 0;
    return ev.phase === 'egress' && p < 0.3 ? 0.7 : 0;
  }
  if (ev.kind === 'parade') return ev.phase === 'live' && p > 0.85 ? 1 : ev.phase === 'egress' && p < 0.4 ? 0.7 : 0;
  if (ev.phase === 'live') {
    if (p < 0.06) return 0.7;
    if (p > 0.78) return 1;
    return 0;
  }
  if (ev.phase === 'egress' && p < 0.18) return 0.6;
  return 0;
}

/** Shortest a display lasts in real seconds, so kickoff and finish shows do not depend on game speed. */
export const FIREWORK_MIN_SHOW_SEC = 2.5;

/** One stretch of real time during which the show was on, and how strong it was. */
export interface ShowWindow {
  since: number;
  until: number;
  level: number;
}

/** The last two shows (a kickoff display can still be bursting when the next one starts). */
export interface FireworkShow {
  cur: ShowWindow;
  prev: ShowWindow;
}

export function newFireworkShow(): FireworkShow {
  return { cur: { since: 0, until: -Infinity, level: 0 }, prev: { since: 0, until: -Infinity, level: 0 } };
}

/** Feed this frame's `fireworkLevel` (`backdate` on the first frame an event is seen): a level above zero opens (or extends) a window of at least the minimum length. */
export function updateFireworkShow(show: FireworkShow, level: number, t: number, backdate = false): void {
  if (level <= 0.02) return;
  const c = show.cur;
  if (t > c.until) {
    show.prev.since = c.since;
    show.prev.until = c.until;
    show.prev.level = c.level;
    // an event first seen mid-show: rockets already in the air count as launched during the show
    c.since = backdate ? t - FIREWORK_RISE_SEC - FIREWORK_SPARK_LIFE : t;
    c.level = level;
  } else if (level > c.level) c.level = level;
  c.until = t + FIREWORK_MIN_SHOW_SEC;
}

/** Strength of the show at the moment a rocket launched (0 when it was not on): that rocket then flies its full life. */
export function showLevelAt(show: FireworkShow, launchT: number): number {
  const slack = 0.05;
  const c = show.cur;
  if (launchT >= c.since - slack && launchT <= c.until) return c.level;
  const p = show.prev;
  if (launchT >= p.since - slack && launchT <= p.until) return p.level;
  return 0;
}

/** Could any rocket of this show still be in the air at `t`? */
export function showActive(show: FireworkShow, t: number): boolean {
  return t <= show.cur.until + FIREWORK_RISE_SEC + FIREWORK_SPARK_LIFE;
}

export interface BayFireworkPoint {
  wx: number;
  wz: number;
  overWater: boolean;
}

/**
 * Finds an open-water bay launch point 2..5 tiles offshore from a waterfront harbor anchor `(ax, ay)`
 * so harbor fireworks visibly burst out over the bay rather than directly on top of shore roofs.
 */
export function findBayFireworkPoint(
  tiles: ReadonlyArray<ReadonlyArray<{ elevation: number; terrain?: string }>>,
  ax: number,
  ay: number,
  w = 1,
  h = 1
): BayFireworkPoint {
  const cx = ax + w * 0.5;
  const cz = ay + h * 0.5;
  const isW = (x: number, y: number): boolean => {
    const t = tiles[y]?.[x];
    return Boolean(t && (t.elevation === 0 || t.terrain === 'water' || t.terrain === 'deep_water'));
  };
  let bestScore = -1;
  let bestX = cx;
  let bestZ = cz;
  for (let r = 2; r <= 5; r++) {
    for (let dy = -r; dy <= r; dy++) {
      for (let dx = -r; dx <= r; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
        const tx = Math.floor(cx) + dx;
        const ty = Math.floor(cz) + dy;
        if (!isW(tx, ty)) continue;
        let waterNeighbors = 0;
        for (let oy = -1; oy <= 1; oy++) {
          for (let ox = -1; ox <= 1; ox++) {
            if ((ox !== 0 || oy !== 0) && isW(tx + ox, ty + oy)) waterNeighbors++;
          }
        }
        // Prefer open bay water 3-4 tiles out with full water surround
        const distScore = r === 3 || r === 4 ? 3 : r === 5 ? 2 : 1;
        const score = waterNeighbors * 4 + distScore;
        if (score > bestScore) {
          bestScore = score;
          bestX = tx + 0.5;
          bestZ = ty + 0.5;
        }
      }
    }
  }
  return bestScore > 0 ? { wx: bestX, wz: bestZ, overWater: true } : { wx: cx, wz: cz, overWater: false };
}

export interface Burst {
  /** Offset from the anchor in tiles, and the world height of the burst above the anchor ground. */
  dx: number;
  dz: number;
  top: number;
  /** Seconds since this rocket launched. */
  age: number;
  colour: number;
  seed: number;
}

/** The firework in `slot`, at `t`. Slots are staggered through the period so there is always something in the air. */
export function burstFor(id: number, slot: number, t: number, out: Burst): Burst {
  const shift = (slot * FIREWORK_PERIOD) / FIREWORK_SLOTS;
  const u = (t + shift) / FIREWORK_PERIOD;
  const cycle = Math.floor(u);
  const n = cycle * FIREWORK_SLOTS + slot;
  out.age = (u - cycle) * FIREWORK_PERIOD;
  const a = fxHash(id, n, 71) * Math.PI * 2;
  const r = 0.7 + 1.5 * fxHash(id, n, 72);
  out.dx = Math.cos(a) * r;
  out.dz = Math.sin(a) * r;
  out.top = 1.15 + 0.6 * fxHash(id, n, 73);
  out.colour = Math.floor(fxHash(id, n, 74) * FESTIVE.length) % FESTIVE.length;
  out.seed = fxHash(id, n, 75);
  return out;
}

export interface Spark {
  dx: number;
  dy: number;
  dz: number;
  alpha: number;
}

/** Spark `k` of `FIREWORK_SPARKS`, `age` seconds after the burst: flies out on a sphere, slows, then drops. */
export function sparkAt(b: Pick<Burst, 'seed'>, k: number, age: number, out: Spark): Spark {
  const yy = 1 - (2 * (k + 0.5)) / FIREWORK_SPARKS;
  const rr = Math.sqrt(Math.max(0, 1 - yy * yy));
  const th = k * 2.39996 + b.seed * 6.28;
  const speed = 0.5 * (0.78 + 0.22 * (((k * 7919) % 13) / 13));
  const reach = (1 - Math.exp(-age * 2.4)) / 2.4;
  out.dx = Math.cos(th) * rr * speed * reach * 2;
  out.dz = Math.sin(th) * rr * speed * reach * 2;
  out.dy = yy * speed * reach * 2 - 0.16 * age * age;
  const life = clamp01(1 - age / FIREWORK_SPARK_LIFE);
  out.alpha = life * life * (0.75 + 0.25 * Math.sin(age * 40 + k * 3));
  return out;
}

// ---- searchlights -------------------------------------------------------------------------------------------------------

/** Beams on while the crowd is there. */
export function searchlightCount(ev: FxEvent): number {
  if (!crowdPhase(ev) && !(ev.phase === 'done' && eventFade(ev) > 0)) return 0;
  const base = EVENT_STYLE[ev.kind].beams;
  return ev.isBlockbuster ? Math.max(2, base + 2) : base;
}

export interface Beam {
  /** Base offset from the venue centre. */
  dx: number;
  dz: number;
  /** Screen-space sway of the tip per unit of height. */
  sway: number;
}

export function searchlightBeam(ev: Pick<FxEvent, 'id' | 'w' | 'h'>, i: number, n: number, t: number, out: Beam): Beam {
  const a = (i / Math.max(1, n)) * Math.PI * 2 + 0.6;
  const r = Math.max(ev.w, ev.h) / 2 + 0.25;
  out.dx = Math.cos(a) * r;
  out.dz = Math.sin(a) * r;
  out.sway = Math.sin(t * (0.55 + 0.12 * (i % 3)) + i * 1.9 + ev.id) * 0.55;
  return out;
}

// ---- picking -----------------------------------------------------------------------------------------------------------------

/** Squared distance from a point to the event (a venue's centre; a parade's nearest route tile). */
export function eventDistance2(ev: Pick<FxEvent, 'x' | 'y' | 'w' | 'h' | 'kind' | 'route' | 'course'>, tx: number, tz: number): number {
  // a parade follows its route, a regatta its course
  const path = ev.kind === 'parade' ? ev.route : ev.kind === 'regatta' ? ev.course : undefined;
  if (path && path.length > 0) {
    let best = Infinity;
    for (let i = 0; i < path.length; i += 3) {
      const d = (path[i].x + 0.5 - tx) ** 2 + (path[i].y + 0.5 - tz) ** 2;
      if (d < best) best = d;
    }
    const e = path[path.length - 1];
    return Math.min(best, (e.x + 0.5 - tx) ** 2 + (e.y + 0.5 - tz) ** 2);
  }
  return (ev.x + ev.w / 2 - tx) ** 2 + (ev.y + ev.h / 2 - tz) ** 2;
}

/** Events worth drawing: running or just finished, near the camera target, nearest first, at most `MAX_EVENT_FX`. */
export function pickVisibleEvents<T extends FxEvent>(events: ReadonlyArray<T>, tx: number, tz: number, cullR: number, out: T[]): T[] {
  out.length = 0;
  const lim = (cullR + 6) * (cullR + 6);
  for (const ev of events) {
    if (ev.phase === 'done' && eventFade(ev) <= 0) continue;
    if (eventDistance2(ev, tx, tz) <= lim) out.push(ev);
  }
  if (out.length > MAX_EVENT_FX) {
    out.sort((a, b) => eventDistance2(a, tx, tz) - eventDistance2(b, tx, tz));
    out.length = MAX_EVENT_FX;
  }
  return out;
}

// ---- [feat-living-waterfronts] parade heading through plazas ---------------------------------------------------------

const headA: PolyPose = { x: 0, z: 0, hx: 0, hz: 1 };
const headB: PolyPose = { x: 0, z: 0, hx: 0, hz: 1 };

/** How far either side of an item its heading is averaged, so a float eases round a corner instead of snapping. */
export const PARADE_HEADING_LOOK = 0.3;
const PARADE_HEADING_SAMPLES = 11;

/**
 * Mean heading of a polyline over the window `dist +- look` (`samples` evenly spaced probes), so a mover turns gradually
 * as it passes a corner instead of flipping a quarter turn in one frame. Only the heading is eased; positions stay on the
 * polyline.
 */
export function smoothHeading(poly: Polyline, dist: number, look: number, samples: number, out: { hx: number; hz: number }): { hx: number; hz: number } {
  let hx = 0;
  let hz = 0;
  for (let i = 0; i < samples; i++) {
    polylineAt(poly, dist - look + (2 * look * i) / (samples - 1), headA);
    hx += headA.hx;
    hz += headA.hz;
  }
  const len = Math.hypot(hx, hz);
  if (len < 1e-3) {
    // an about-turn: keep the way the mover is about to go
    polylineAt(poly, dist + look, headB);
    hx = headB.hx;
    hz = headB.hz;
  } else {
    hx /= len;
    hz /= len;
  }
  out.hx = hx;
  out.hz = hz;
  return out;
}

/**
 * Heading of the parade route at `dist`, eased round corners. A route that crosses a plaza turns on the spot (dog-legs)
 * where a street never does; the raw segment heading would flip the float in one frame. The position is untouched:
 * floats still sit exactly on the route polyline (no snapping to a road lane).
 */
export function paradeHeading(poly: Polyline, dist: number, out: { hx: number; hz: number }): { hx: number; hz: number } {
  return smoothHeading(poly, dist, PARADE_HEADING_LOOK, PARADE_HEADING_SAMPLES, out);
}

// ---- [feat-living-waterfronts] regatta -------------------------------------------------------------------------------

/** Boats in a regatta (the instanced sail mesh in `boats.ts` is sized for this on top of the ambient fleet). */
export const REGATTA_FLEET = 8;
/** Largest heel (roll, radians) a racing boat is shown at. */
export const REGATTA_MAX_HEEL = 0.35;
/** Race progress at which the winner crosses the line; the others cross between `REGATTA_RIVAL_FIRST` and 1. */
const REGATTA_WINNER_FINISH = 0.86;
const REGATTA_RIVAL_FIRST = 0.9;
/**
 * Sideways gap between the boats' lanes (tiles). The first cut packed 8 boats 0.06 apart, which is narrower than one hull
 * (about 0.12 tile at the shared sail mesh's scale), so the whole fleet read as one coloured clump on the line; 0.16 puts the
 * fleet on a visible start line about 1.1 tiles wide. Boats stay within `REGATTA_MAX_OFFSET` of the course line.
 */
const REGATTA_LANE = 0.16;
const REGATTA_WOBBLE = 0.04;
/** Farthest a racing boat sits from the course polyline (tiles): half the start line plus the wobble. */
export const REGATTA_MAX_OFFSET = (REGATTA_LANE * (REGATTA_FLEET - 1)) / 2 + REGATTA_WOBBLE;

export interface RegattaPose {
  x: number;
  z: number;
  /** Yaw in radians, in the same convention as `BoatFleet` (travel direction = sin, cos). */
  heading: number;
  /** Roll in radians, within +-`REGATTA_MAX_HEEL`. */
  heel: number;
}

const loopCache = new WeakMap<ReadonlyArray<Coord>, Polyline>();

/** The race track in world coordinates: the course waypoints, then back to `course[0]` (the start and the finish line). */
export function regattaLoop(course: ReadonlyArray<Coord>): Polyline {
  let poly = loopCache.get(course);
  if (poly) return poly;
  const pts: Pt[] = course.map((c) => ({ x: c.x + 0.5, z: c.y + 0.5 }));
  if (pts.length > 1) {
    const f = pts[0];
    const l = pts[pts.length - 1];
    if (Math.hypot(f.x - l.x, f.z - l.z) > 1e-6) pts.push({ x: f.x, z: f.z });
  }
  poly = makePolyline(pts);
  loopCache.set(course, poly);
  return poly;
}

/** The winning boat: the sim's `winner` once it has one, otherwise a fixed pick from the event id (so the race never reshuffles). */
export function regattaWinner(id: number, winner?: number): number {
  if (winner !== undefined && Number.isFinite(winner) && winner >= 0) return Math.floor(winner) % REGATTA_FLEET;
  return Math.floor(fxHash(id, 0, 101) * REGATTA_FLEET) % REGATTA_FLEET;
}

/** Race progress (0..1) at which `boat` crosses the finish line: the winner first, the last boat exactly at 1. */
export function regattaFinishProgress(boat: number, winner: number): number {
  const n = REGATTA_FLEET;
  const b = ((Math.floor(boat) % n) + n) % n;
  const w = ((Math.floor(winner) % n) + n) % n;
  const rank = (b - w + n) % n;
  if (rank === 0) return REGATTA_WINNER_FINISH;
  return REGATTA_RIVAL_FIRST + (1 - REGATTA_RIVAL_FIRST) * ((rank - 1) / (n - 2));
}

/** How far round the loop `boat` is (0 = on the line to start, 1 = across it): everyone starts together, the winner finishes first. */
export function regattaLap(boat: number, progress: number, winner: number): number {
  const fin = regattaFinishProgress(boat, winner);
  const u = clamp01(progress / fin);
  // small surges so the lead changes hands; the bump is zero at both ends and the slope stays positive
  const f = u + 0.02 * Math.sin(Math.PI * u) * Math.sin(6 * u + boat * 1.9);
  return clamp01(f);
}

/** Race progress the boats are shown at: waiting on the line until the race goes live, home once it is over. */
export function regattaRaceProgress(phase: FxEvent['phase'], shown: number): number {
  if (phase === 'live') return clamp01(shown);
  if (phase === 'egress' || phase === 'done') return 1;
  return 0;
}

const hdA: PolyPose = { x: 0, z: 0, hx: 0, hz: 1 };
const hdB = { hx: 0, hz: 1 };
const hdC = { hx: 0, hz: 1 };
const hdD = { hx: 0, hz: 1 };
/** Boats turn slowly: their heading is averaged over this many tiles either side of them. */
const REGATTA_HEADING_LOOK = 1.2;
const REGATTA_HEADING_SAMPLES = 17;

function wrapPi(a: number): number {
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

/** Same as `regattaBoatPose` on a prebuilt loop (no allocation: for the per-frame renderer). */
export function regattaBoatPoseOn(loop: Polyline, boat: number, progress: number, winner: number, out: RegattaPose): RegattaPose {
  const n = REGATTA_FLEET;
  const b = ((Math.floor(boat) % n) + n) % n;
  const lap = regattaLap(b, progress, winner);
  const dist = lap * loop.length;
  polylineAt(loop, dist, hdA);
  // (the wobble eases in over the first 5% of the race so the fleet sits in an orderly line at the start)
  const lane = (b - (n - 1) / 2) * REGATTA_LANE + REGATTA_WOBBLE * Math.sin(progress * 20 + b * 2.3) * clamp01(progress * 20);
  // the bow swings round a mark over a few tiles instead of snapping a quarter turn
  smoothHeading(loop, dist, REGATTA_HEADING_LOOK, REGATTA_HEADING_SAMPLES, hdD);
  // the lane offset follows the same eased heading, so a wide fleet does not jump sideways at a buoy
  out.x = hdA.x - hdD.hz * lane;
  out.z = hdA.z + hdD.hx * lane;
  out.heading = Math.atan2(hdD.hx, hdD.hz);
  // heel: close-hauled lean, a surge with the gusts, and more when the boat is turning; a boat at rest barely leans
  smoothHeading(loop, dist - 0.6, REGATTA_HEADING_LOOK, REGATTA_HEADING_SAMPLES, hdB);
  smoothHeading(loop, dist + 0.6, REGATTA_HEADING_LOOK, REGATTA_HEADING_SAMPLES, hdC);
  const turn = wrapPi(Math.atan2(hdC.hx, hdC.hz) - Math.atan2(hdB.hx, hdB.hz));
  const racing = lap > 0.001 && lap < 0.999 ? 1 : 0.25;
  const heel = (0.16 + 0.07 * Math.sin(progress * 37 + b * 1.7) + Math.max(-0.12, Math.min(0.12, turn * 0.25))) * racing;
  out.heel = Math.max(-REGATTA_MAX_HEEL, Math.min(REGATTA_MAX_HEEL, heel));
  return out;
}

/** The start / finish gate: the centre of the line (`course[0]`) and the unit axis across it (the way the lanes are spread). */
export interface RegattaGate {
  x: number;
  z: number;
  /** Unit vector across the line; boat lane `l` sits at `centre + axis * l`. */
  ax: number;
  az: number;
}

const gateHead = { hx: 0, hz: 1 };

/** Where the gate stands for a loop: on `course[0]`, square to the first leg (the same eased heading the boats use at the line). */
export function regattaGateOn(loop: Polyline, out: RegattaGate): RegattaGate {
  polylineAt(loop, 0, hdA);
  smoothHeading(loop, 0, REGATTA_HEADING_LOOK, REGATTA_HEADING_SAMPLES, gateHead);
  out.x = hdA.x;
  out.z = hdA.z;
  out.ax = -gateHead.hz;
  out.az = gateHead.hx;
  return out;
}

/**
 * Pose of regatta boat `boat` (0..REGATTA_FLEET-1) at race `progress` (0..1) on `course`: everyone starts on
 * `course[0]` at progress 0, sails the waypoints in order and is back on `course[0]` at progress 1; boat `winner` crosses
 * the line first. A pure function of its arguments, so the same race looks the same on every reload.
 */
export function regattaBoatPose(course: ReadonlyArray<Coord>, boat: number, progress: number, winner: number, out?: RegattaPose): RegattaPose {
  return regattaBoatPoseOn(regattaLoop(course), boat, progress, winner, out ?? { x: 0, z: 0, heading: 0, heel: 0 });
}

// ---- [feat-living-waterfronts] drone show ----------------------------------------------------------------------------

/** Drones in a show, and the longest each formation holds (seconds) before the next one. */
export const DRONE_COUNT = 240;
export const DRONE_FORMATION_SEC = 6;
/** The show cycles through these, in order. */
export const DRONE_FORMATIONS = ['ring', 'ship', 'heart', 'name_arc'] as const;
/** Drones never stray further than this many tiles from the anchor. */
export const DRONE_MAX_RANGE = 6;
/** Lowest a drone flies above the landmark's roof (world units; a tile is 1). */
export const DRONE_MIN_CLEARANCE = 0.9;
/** The show is a night event: nothing is drawn below this `nightFactor`. */
export const DRONE_NIGHT_MIN = 0.3;
/** Seconds a formation takes to melt into the next at the start of its slot. */
const DRONE_MORPH_SEC = 1;
/**
 * Point sizes (view-space half extent, world units) of one drone: a hot core and a soft halo. The first cut drew 0.034 / 0.1,
 * which is a 2 px dot at the default zoom, so neighbouring drones ran together into dashes; 0.05 / 0.15 keeps each light
 * readable (and the formations below are spread wider so neighbours stay a few pixels apart).
 */
export const DRONE_CORE_SIZE = 0.05;
export const DRONE_HALO_SIZE = 0.15;
/**
 * How much of a taller neighbour's roof the whole show rises to. A downtown landmark is ringed by towers, and clearing the
 * tallest one within 4 tiles by its full height hung the show a tower above the landmark, out of the top of the screen at
 * the zoom a player uses. Half the excess keeps the lowest lights near the neighbouring roofs while the show stays framed.
 */
export const DRONE_NEIGHBOUR_ROOF_WEIGHT = 0.5;
/**
 * The most the whole show ever rises above its landmark's own roof to stay clear of taller neighbours (world units), the
 * `DRONE_NEIGHBOUR_ROOF_WEIGHT` share and the per-frame clearance in `steerDroneShow` together. A skyscraper next door
 * must not fling the show out of the top of the screen: past this the show slides over open ground instead.
 */
export const DRONE_MAX_LIFT = 3.5;
/** Roofs are measured up to this height (world units): `measureTopY` stops at 8 by default, which hid very tall towers. */
export const DRONE_ROOF_SCAN_MAX_Y = 24;

/**
 * Roof height the show is flown over: the landmark's own roof, lifted by `DRONE_NEIGHBOUR_ROOF_WEIGHT` of any taller roof
 * nearby, but never by more than `DRONE_MAX_LIFT`.
 */
export function droneRoofHeight(ownTop: number, nearbyTop: number): number {
  return ownTop + Math.min(DRONE_MAX_LIFT, DRONE_NEIGHBOUR_ROOF_WEIGHT * Math.max(0, nearbyTop - ownTop));
}

// ---- drone show: clearing taller neighbours ---------------------------------------------------------------------------------

/** Roof grid around a show: `DRONE_ROOF_CELLS` x `DRONE_ROOF_CELLS` one-tile cells, centred on the landmark (reach: 6 tiles of range, a slide and a margin). */
export const DRONE_ROOF_CELLS = 16;
/** Extra tiles around a drone's point that count as "over a roof" (a light's halo, and a building is a little wider than its roof). */
const DRONE_ROOF_PAD = 0.25;
/** How far the whole formation may slide sideways to get off a tower it cannot rise over (tiles). */
export const DRONE_MAX_SLIDE = 1.5;
/** Drones keep at least this far above any roof beneath them (world units, scaled in while the drones lift off the pad). */
export const DRONE_ROOF_CLEARANCE = 0.3;

/** Highest roof (world Y) in each one-tile cell around a show: cell `(cx, cz)` holds the top of whatever stands on tile `(x0 + cx, z0 + cz)`. 0 = nothing measured. */
export interface DroneRoofGrid {
  x0: number;
  z0: number;
  top: Float32Array;
}

/** An empty roof grid centred on tile-plane point `(cx, cz)`. */
export function newDroneRoofGrid(cx: number, cz: number): DroneRoofGrid {
  return { x0: Math.floor(cx) - DRONE_ROOF_CELLS / 2, z0: Math.floor(cz) - DRONE_ROOF_CELLS / 2, top: new Float32Array(DRONE_ROOF_CELLS * DRONE_ROOF_CELLS) };
}

/** Record a roof at height `y` over the box `[minX, maxX] x [minZ, maxZ]`: every cell the box touches rises to at least `y`. */
export function markDroneRoof(grid: DroneRoofGrid, minX: number, maxX: number, minZ: number, maxZ: number, y: number): void {
  const eps = 1e-4; // a roof ending exactly on a tile edge does not spill into the next tile
  const c0 = Math.max(0, Math.floor(minX - grid.x0));
  const c1 = Math.min(DRONE_ROOF_CELLS - 1, Math.floor(maxX - grid.x0 - eps));
  const r0 = Math.max(0, Math.floor(minZ - grid.z0));
  const r1 = Math.min(DRONE_ROOF_CELLS - 1, Math.floor(maxZ - grid.z0 - eps));
  for (let r = r0; r <= r1; r++) {
    for (let c = c0; c <= c1; c++) {
      const k = r * DRONE_ROOF_CELLS + c;
      if (y > grid.top[k]) grid.top[k] = y;
    }
  }
}

/** Highest roof within `DRONE_ROOF_PAD` of the point `(x, z)` (0 where nothing was measured, or outside the grid). */
export function droneRoofAt(grid: DroneRoofGrid, x: number, z: number): number {
  const c0 = Math.floor(x - DRONE_ROOF_PAD - grid.x0);
  const c1 = Math.floor(x + DRONE_ROOF_PAD - grid.x0);
  const r0 = Math.floor(z - DRONE_ROOF_PAD - grid.z0);
  const r1 = Math.floor(z + DRONE_ROOF_PAD - grid.z0);
  let top = 0;
  for (let r = r0 < 0 ? 0 : r0; r <= r1 && r < DRONE_ROOF_CELLS; r++) {
    for (let c = c0 < 0 ? 0 : c0; c <= c1 && c < DRONE_ROOF_CELLS; c++) {
      const v = grid.top[r * DRONE_ROOF_CELLS + c];
      if (v > top) top = v;
    }
  }
  return top;
}

/** What a show remembers between frames while it steers round the roofs: the extra lift, the slide, and which slide it is easing towards. */
export interface DroneSteer {
  /** Height (world units) the whole show has risen above its base roof to clear towers beneath the drones. */
  lift: number;
  /** Sideways slide of the whole formation, tile-plane x and z. */
  shiftX: number;
  shiftZ: number;
  /** Index into the slide directions (0 = stay put) the show is easing towards. */
  slide: number;
  /** Show clock of the last step (a gap or a jump back snaps instead of easing). */
  at: number;
}

export function newDroneSteer(): DroneSteer {
  return { lift: 0, shiftX: 0, shiftZ: 0, slide: 0, at: -Infinity };
}

const SLIDE_DIRS: ReadonlyArray<readonly [number, number]> = [
  [0, 0],
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
  [Math.SQRT1_2, Math.SQRT1_2],
  [Math.SQRT1_2, -Math.SQRT1_2],
  [-Math.SQRT1_2, Math.SQRT1_2],
  [-Math.SQRT1_2, -Math.SQRT1_2],
];
/** Ease rates (1/s): the show rises quickly when a roof comes under it and settles slowly; a slide takes about a second. */
const STEER_RISE_RATE = 7;
const STEER_FALL_RATE = 1.6;
const STEER_SLIDE_RATE = 3;
/** A slide is only worth starting for this much less lift, and the show returns to its landmark once the lift fits again with this much to spare (no dithering). */
const STEER_SLIDE_GAIN = 0.25;
const STEER_RETURN_SLACK = 0.4;
/** A light still under a roof steps sideways in tile-plane steps of this size, at most this many of them, to the nearest open air. */
const STEER_PUSH_STEP = 0.4;
const STEER_PUSH_STEPS = 8;

/** Lift the whole show needs for its drones (at `ph` above `baseRoof`, slid by `(sx, sz)`) to clear every roof beneath them. */
function droneLiftNeeded(grid: DroneRoofGrid, n: number, px: Float32Array, pz: Float32Array, ph: Float32Array, sx: number, sz: number, baseRoof: number, clearance: number): number {
  let need = 0;
  for (let i = 0; i < n; i++) {
    const r = droneRoofAt(grid, px[i] + sx, pz[i] + sz) + clearance - (baseRoof + ph[i]);
    if (r > need) need = r;
  }
  return need;
}

/**
 * Fly a formation over the roofs around its landmark without ever putting a light inside a building. Drone `i` is at
 * tile-plane `(px[i], pz[i])` and `ph[i]` above `baseRoof`; on return `px`/`pz` hold where it is drawn and `py[i]` its world height.
 *  1. The whole show rises (`steer.lift`, eased, at most `maxLift`) until every light is `clearance` above the roof under it.
 *  2. If a tower stands taller than the show can rise over, the formation slides up to `DRONE_MAX_SLIDE` tiles (never past
 *     `DRONE_MAX_RANGE` of the anchor) to whichever of 8 directions leaves the most room, and holds that slide (hysteresis)
 *     until the stay-put position fits again.
 *  3. A light still beneath a roof (a tower the slide could not clear, or the eased lift lagging a frame or two) steps
 *     sideways to the nearest open air within range, or failing that rises onto the roof: a light is never inside a building.
 * Deterministic: depends only on the arguments and the previous `steer`. A first call, a gap over half a second or a jump
 * back in `now` snaps straight to the target. Cheap: a few hundred roof reads, eight times that in the rare frame a slide is searched.
 */
export function steerDroneShow(
  steer: DroneSteer,
  grid: DroneRoofGrid | null,
  n: number,
  px: Float32Array,
  pz: Float32Array,
  ph: Float32Array,
  py: Float32Array,
  baseRoof: number,
  maxLift: number,
  clearance: number,
  anchorX: number,
  anchorZ: number,
  now: number
): void {
  const dt = now - steer.at;
  const snap = !(dt > 0 && dt <= 0.5);
  steer.at = now;
  if (!grid) {
    steer.lift = 0;
    steer.shiftX = 0;
    steer.shiftZ = 0;
    steer.slide = 0;
    for (let i = 0; i < n; i++) py[i] = baseRoof + ph[i];
    return;
  }
  const cap = Math.max(0, maxLift);
  // how far the whole formation can slide and still stay within DRONE_MAX_RANGE of the anchor (the farthest light bounds it)
  let reach2 = 0;
  for (let i = 0; i < n; i++) {
    const dx = px[i] - anchorX;
    const dz = pz[i] - anchorZ;
    const d2 = dx * dx + dz * dz;
    if (d2 > reach2) reach2 = d2;
  }
  const slack = Math.max(0, DRONE_MAX_RANGE - Math.sqrt(reach2) - 0.02);
  const step = Math.min(DRONE_MAX_SLIDE, slack);

  // -- pick the slide: stay put unless a tower is taller than the show can rise over
  let slide = steer.slide;
  let need = droneLiftNeeded(grid, n, px, pz, ph, SLIDE_DIRS[slide][0] * step, SLIDE_DIRS[slide][1] * step, baseRoof, clearance);
  if (slide !== 0) {
    const home = droneLiftNeeded(grid, n, px, pz, ph, 0, 0, baseRoof, clearance);
    if (home <= Math.max(0, cap - STEER_RETURN_SLACK)) {
      slide = 0;
      need = home;
    }
  }
  if (need > cap && step > 0.05) {
    let best = slide;
    let bestNeed = need;
    for (let k = 0; k < SLIDE_DIRS.length; k++) {
      if (k === slide) continue;
      const nk = droneLiftNeeded(grid, n, px, pz, ph, SLIDE_DIRS[k][0] * step, SLIDE_DIRS[k][1] * step, baseRoof, clearance);
      if (nk < bestNeed - 1e-6) {
        best = k;
        bestNeed = nk;
      }
    }
    if (bestNeed + STEER_SLIDE_GAIN < need) slide = best;
  }
  steer.slide = slide;
  const k = snap ? 1 : 1 - Math.exp(-STEER_SLIDE_RATE * dt);
  steer.shiftX += (SLIDE_DIRS[slide][0] * step - steer.shiftX) * k;
  steer.shiftZ += (SLIDE_DIRS[slide][1] * step - steer.shiftZ) * k;
  // the formation changes shape while it slides: never let the slide carry a light past the range limit
  const sm = Math.sqrt(steer.shiftX * steer.shiftX + steer.shiftZ * steer.shiftZ);
  if (sm > slack) {
    const s = slack / sm;
    steer.shiftX *= s;
    steer.shiftZ *= s;
  }

  // -- the lift that clears the roofs under the lights where they now are
  const target = Math.min(cap, droneLiftNeeded(grid, n, px, pz, ph, steer.shiftX, steer.shiftZ, baseRoof, clearance));
  const kl = snap ? 1 : 1 - Math.exp(-(target > steer.lift ? STEER_RISE_RATE : STEER_FALL_RATE) * dt);
  steer.lift = Math.min(cap, steer.lift + (target - steer.lift) * kl);

  const range2 = (DRONE_MAX_RANGE - 0.02) * (DRONE_MAX_RANGE - 0.02);
  for (let i = 0; i < n; i++) {
    let x = px[i] + steer.shiftX;
    let z = pz[i] + steer.shiftZ;
    let y = baseRoof + steer.lift + ph[i];
    const floor = droneRoofAt(grid, x, z) + clearance;
    if (floor > y) {
      // still under a roof. One the show can rise over (the eased lift is only a frame or two behind): rise onto it. A tower
      // taller than the lift allows: step sideways to the nearest open air at this height, within range of the anchor.
      let out = floor <= baseRoof + cap + ph[i];
      if (out) y = floor;
      for (let s = 1; s <= STEER_PUSH_STEPS && !out; s++) {
        for (let d = 1; d <= 4; d++) {
          const nx = x + SLIDE_DIRS[d][0] * s * STEER_PUSH_STEP;
          const nz = z + SLIDE_DIRS[d][1] * s * STEER_PUSH_STEP;
          const rx = nx - anchorX;
          const rz = nz - anchorZ;
          if (rx * rx + rz * rz > range2 || droneRoofAt(grid, nx, nz) + clearance > y) continue;
          x = nx;
          z = nz;
          out = true;
          break;
        }
      }
      // nowhere to go within a few tiles: rise onto the roof rather than sit inside it
      if (!out) y = floor;
    }
    px[i] = x;
    pz[i] = z;
    py[i] = y;
  }
}

// ---- drone show: which show is flown ------------------------------------------------------------------------------------------

/** A rival show takes the sky from the one being flown only if it is at least this much nearer (ratio of distances)... */
export const DRONE_SWITCH_RATIO = 0.85;
/** ...and at least this many tiles nearer. Two shows about as far away as each other never trade places as the camera moves. */
export const DRONE_SWITCH_MARGIN = 1;

/**
 * The one drone show to fly (two at once would double the sprite load and fill the same sky): the nearest to the camera
 * target, except that the show already being flown (`currentId`) keeps the sky until another is clearly nearer
 * (`DRONE_SWITCH_RATIO`, `DRONE_SWITCH_MARGIN`), so two shows at about the same distance do not flicker as the camera moves.
 * A show that is over (`done`, only fading) has nothing to fly: a running show always outranks it and it never holds the
 * sky against one. A current show that is no longer in `events` (ended and faded, or culled) is simply forgotten.
 */
export function pickFlownDroneShow<T extends FxEvent>(events: ReadonlyArray<T>, tx: number, tz: number, currentId: number): T | null {
  let best: T | null = null;
  let bestD2 = Infinity;
  let bestLive = false;
  let cur: T | null = null;
  let curD2 = Infinity;
  for (const ev of events) {
    if (ev.kind !== 'drone_show') continue;
    const d2 = eventDistance2(ev, tx, tz);
    const live = ev.phase !== 'done';
    if (ev.id === currentId) {
      cur = ev;
      curD2 = d2;
    }
    if (best === null || (live && !bestLive) || (live === bestLive && d2 < bestD2)) {
      best = ev;
      bestD2 = d2;
      bestLive = live;
    }
  }
  if (cur !== null && cur !== best && (cur.phase !== 'done') === bestLive) {
    const dc = Math.sqrt(curD2);
    const db = Math.sqrt(bestD2);
    if (!(db < dc * DRONE_SWITCH_RATIO && dc - db >= DRONE_SWITCH_MARGIN)) return cur;
  }
  return best;
}

export interface DronePoint {
  /** Tile-plane position (same space as the anchor). */
  x: number;
  y: number;
  /** Height above the landmark's roof. */
  z: number;
  /** 0xRRGGBB. */
  colour: number;
}

/** Which formation the show is in at `t` seconds. */
export function droneFormationIndex(t: number): number {
  const slot = Math.floor(Math.max(0, t) / DRONE_FORMATION_SEC);
  return slot % DRONE_FORMATIONS.length;
}

/** 0..1 visibility of the show for a night factor: 0 by day (`nightFactor <= DRONE_NIGHT_MIN`), full by dark. */
export function droneShowStrength(nightFactor: number): number {
  return smooth(DRONE_NIGHT_MIN, 0.55, nightFactor);
}

/** 0..1 how far the drones have lifted off the pad: climb while arriving, hold while live, come down at egress. */
export function droneAscent(phase: FxEvent['phase'], progress: number): number {
  const p = clamp01(progress);
  switch (phase) {
    case 'arriving':
      return smooth(0, 1, p);
    case 'live':
      return 1;
    case 'egress':
      return 1 - smooth(0, 0.8, p);
    default:
      return 0;
  }
}

// formations are drawn in a vertical plane that faces the camera: its horizontal axis in the tile plane is the camera's
// right vector (world x, z). The renderer sets it every frame, so the show reads at every camera rotation and mid-turn;
// the default is the rotation-0 camera.
let planeX = Math.SQRT1_2;
let planeY = -Math.SQRT1_2;

/** Point the drone formations' vertical plane at the camera: `(x, z)` is the camera's right vector in world space. */
export function setDroneViewRight(x: number, z: number): void {
  const len = Math.hypot(x, z);
  if (!(len > 1e-6)) return;
  planeX = x / len;
  planeY = z / len;
}

interface Seg {
  h0: number;
  v0: number;
  h1: number;
  v1: number;
  colour: number;
}

const HULL = 0xffb347;
const SAIL = 0xffffff;
const MAST = 0xffe9a8;

/** A sailing ship, outlined in (along-plane, height) coordinates. */
const SHIP: ReadonlyArray<Seg> = [
  { h0: -2.3, v0: 0.7, h1: 2.3, v1: 0.7, colour: HULL },
  { h0: 2.3, v0: 0.7, h1: 1.6, v1: 0, colour: HULL },
  { h0: 1.6, v0: 0, h1: -1.6, v1: 0, colour: HULL },
  { h0: -1.6, v0: 0, h1: -2.3, v1: 0.7, colour: HULL },
  { h0: 0, v0: 0.7, h1: 0, v1: 3.4, colour: MAST },
  { h0: 0, v0: 3.2, h1: 1.9, v1: 0.95, colour: SAIL },
  { h0: 1.9, v0: 0.95, h1: 0, v1: 0.95, colour: SAIL },
  { h0: -0.2, v0: 3.0, h1: -1.8, v1: 0.95, colour: SAIL },
  { h0: -1.8, v0: 0.95, h1: -0.2, v1: 0.95, colour: SAIL },
];
const SHIP_CUM: number[] = [];
let shipTotal = 0;
for (const s of SHIP) {
  shipTotal += Math.hypot(s.h1 - s.h0, s.v1 - s.v0);
  SHIP_CUM.push(shipTotal);
}

/** Angular speed of one turn per full show cycle (4 formations x 6 s): every drone motion is a whole multiple of it, so the show repeats exactly every 24 s. */
const W24 = (Math.PI * 2) / 24;

function lerp(a: number, b: number, k: number): number {
  return a + (b - a) * k;
}

function lerpColour(a: number, b: number, k: number): number {
  const r = Math.round(lerp((a >> 16) & 255, (b >> 16) & 255, k));
  const g = Math.round(lerp((a >> 8) & 255, (b >> 8) & 255, k));
  const bl = Math.round(lerp(a & 255, b & 255, k));
  return (r << 16) | (g << 8) | bl;
}

const RING_COLOURS = [0x5ee1ff, 0xffffff, 0xb18cff] as const;
const HEART_COLOURS = [0xff4f8b, 0xff9ac1] as const;
const ARCH_COLOURS = [0xff5a7a, 0xffb347, 0x5ee1ff, 0xb18cff] as const;
const ARCH_BANDS = 4;

/** One drone of one formation at time `t`. Writes plane coordinates `(h, v)` and a colour into `out`. */
function formationPoint(form: number, t: number, index: number, count: number, out: { h: number; v: number; ang: number; ring: boolean; colour: number }): void {
  const u = (index + 0.5) / Math.max(1, count);
  const jitter = 0.03 * Math.sin(t * W24 * 8 + index * 1.37);
  out.ring = false;
  out.ang = 0;
  switch (form) {
    case 0: {
      // ring: two concentric halos turning slowly
      // (each ring gets its own evenly spaced half of the fleet: the first cut ran both rings round twice, which put every
      // drone on top of another one, so only half the lights were ever visible)
      const outer = index % 2 === 0;
      const per = Math.max(1, Math.ceil(count / 2));
      const k = Math.floor(index / 2);
      const a = (k + (outer ? 0.25 : 0.75)) / per * Math.PI * 2 * (outer ? 1 : -1) + t * W24 * (outer ? 1 : 2);
      const r = outer ? 3.4 : 2.4;
      out.ring = true;
      out.ang = a;
      out.h = Math.cos(a) * r;
      out.v = Math.sin(a) * r; // ground-plane y; the caller maps ring points into the horizontal plane
      out.colour = RING_COLOURS[index % RING_COLOURS.length];
      return;
    }
    case 1: {
      // ship: drones spread evenly along the outline
      const d = u * shipTotal;
      let i = 0;
      while (i < SHIP.length - 1 && SHIP_CUM[i] < d) i++;
      const s = SHIP[i];
      const segLen = Math.hypot(s.h1 - s.h0, s.v1 - s.v0);
      const k = clamp01(1 - (SHIP_CUM[i] - d) / Math.max(1e-6, segLen));
      out.h = lerp(s.h0, s.h1, k) * 1.3 + jitter;
      out.v = 1.0 + lerp(s.v0, s.v1, k) + 0.04 * Math.sin(t * W24 * 5 + 0.9 * (lerp(s.h0, s.h1, k)));
      out.colour = s.colour;
      return;
    }
    case 2: {
      // heart, beating
      // evenly spaced along the outline (the raw curve parameter bunches the drones up at the top notch)
      const pulse = 1 + 0.05 * Math.sin(t * W24 * 12);
      heartAtArc(index / Math.max(1, count)); // drone 0 sits in the top notch, so no two drones straddle its sharp cusp
      out.h = 0.16 * heartPt.x * pulse;
      out.v = 3.2 + 0.13 * heartPt.y * pulse;
      out.colour = HEART_COLOURS[index % HEART_COLOURS.length];
      return;
    }
    default: {
      // the closing banner: a rainbow-coloured arch of four concentric arcs. (Earlier this was ten letter-sized clusters
      // along one arc; at city zoom the clusters read as short dashes, not as a name, so it is now a continuous festive arch.)
      const band = index % ARCH_BANDS;
      const k = Math.floor(index / ARCH_BANDS);
      const per = Math.max(1, Math.ceil(count / ARCH_BANDS));
      const a = lerp(Math.PI * 0.97, Math.PI * 0.03, (k + 0.5) / per);
      const r = 2.5 + band * 0.4;
      out.h = Math.cos(a) * r * 1.4;
      out.v = 0.9 + Math.sin(a) * r + 0.04 * Math.sin(t * W24 * 8 + k * 0.6);
      out.colour = ARCH_COLOURS[band % ARCH_COLOURS.length];
      return;
    }
  }
}

const HEART_STEPS = 720;
const HEART_X = new Float64Array(HEART_STEPS + 1);
const HEART_Y = new Float64Array(HEART_STEPS + 1);
const HEART_S = new Float64Array(HEART_STEPS + 1);
for (let i = 0; i <= HEART_STEPS; i++) {
  const a = (i / HEART_STEPS) * Math.PI * 2;
  HEART_X[i] = 16 * Math.sin(a) ** 3;
  HEART_Y[i] = 13 * Math.cos(a) - 5 * Math.cos(2 * a) - 2 * Math.cos(3 * a) - Math.cos(4 * a);
  HEART_S[i] = i === 0 ? 0 : HEART_S[i - 1] + Math.hypot(HEART_X[i] - HEART_X[i - 1], HEART_Y[i] - HEART_Y[i - 1]);
}
const heartPt = { x: 0, y: 0 };

/** The heart outline's point at fraction `u` (0..1) of its length. */
function heartAtArc(u: number): void {
  const target = clamp01(u) * HEART_S[HEART_STEPS];
  let lo = 0;
  let hi = HEART_STEPS;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (HEART_S[mid] < target) lo = mid;
    else hi = mid;
  }
  const span = Math.max(1e-9, HEART_S[hi] - HEART_S[lo]);
  const k = (target - HEART_S[lo]) / span;
  heartPt.x = lerp(HEART_X[lo], HEART_X[hi], k);
  heartPt.y = lerp(HEART_Y[lo], HEART_Y[hi], k);
}

const fpA = { h: 0, v: 0, ang: 0, ring: false, colour: 0 };
const fpB = { h: 0, v: 0, ang: 0, ring: false, colour: 0 };
const mapped = { x: 0, y: 0, z: 0 };

function toTilePlane(fp: typeof fpA, ax: number, ay: number): void {
  if (fp.ring) {
    // flat ring above the landmark
    mapped.x = ax + fp.h;
    mapped.y = ay + fp.v;
    mapped.z = 2.2 + (fp.h * fp.h + fp.v * fp.v > 6 ? 0.5 : 0) + 0.12 * Math.sin(fp.ang * 3);
  } else {
    mapped.x = ax + fp.h * planeX;
    mapped.y = ay + fp.h * planeY;
    mapped.z = fp.v;
  }
}

/**
 * Where drone `index` of `count` is at show time `t` (seconds), for a show anchored at tile-plane `anchor`: the show cycles
 * ring -> ship -> heart -> city-name arc, a new formation every `DRONE_FORMATION_SEC`, melting from the last one over its
 * first second. `x`/`y` are tile-plane coordinates (world x and z), `z` the height above the landmark's roof. Always within
 * `DRONE_MAX_RANGE` tiles of the anchor and at least `DRONE_MIN_CLEARANCE` above the roof. Deterministic in `t`.
 */
export function droneFormationAt(
  t: number,
  index: number,
  count: number,
  anchor: { x: number; y: number },
  out: DronePoint = { x: 0, y: 0, z: 0, colour: 0 }
): DronePoint {
  const n = Math.max(1, Math.min(DRONE_COUNT, Math.floor(count)));
  const i = Math.max(0, Math.min(n - 1, Math.floor(index)));
  const tt = Math.max(0, t);
  const slot = Math.floor(tt / DRONE_FORMATION_SEC);
  const form = slot % DRONE_FORMATIONS.length;
  formationPoint(form, tt, i, n, fpA);
  toTilePlane(fpA, anchor.x, anchor.y);
  let x = mapped.x;
  let y = mapped.y;
  let z = mapped.z;
  let colour = fpA.colour;
  const local = tt - slot * DRONE_FORMATION_SEC;
  if (slot > 0 && local < DRONE_MORPH_SEC) {
    const k = smooth(0, 1, local / DRONE_MORPH_SEC);
    formationPoint((form + DRONE_FORMATIONS.length - 1) % DRONE_FORMATIONS.length, tt, i, n, fpB);
    toTilePlane(fpB, anchor.x, anchor.y);
    x = lerp(mapped.x, x, k);
    y = lerp(mapped.y, y, k);
    z = lerp(mapped.z, z, k);
    colour = lerpColour(fpB.colour, colour, k);
  }
  out.x = x;
  out.y = y;
  out.z = Math.max(DRONE_MIN_CLEARANCE, z);
  out.colour = colour;
  return out;
}
