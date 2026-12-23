/**
 * Pure logic for the emergency visuals (fires and crimes, see `incidentFx.ts`): how big a fire is for a given incident
 * phase, how many flames / smoke puffs a footprint gets, the water-jet arc, and where the crime suspect runs.
 * No three.js import: everything here is plain numbers so it is unit-testable.
 *
 * Incident contract (types.ts `CityIncident`): `phase` 'active' -> 'on_scene' (responder arrived, `progress` 0..1) ->
 * 'resolved' (kept ~3 real seconds, `resolvedSec` counts up so the visuals can fade out).
 */
import type { CityIncident, Tile } from '../../types.ts';

/** Incidents drawn at once (nearest first); each fire costs at most `MAX_FLAMES` flames. */
export const MAX_INCIDENT_FX = 24;
export const MAX_FLAMES = 12;
/** Real seconds a resolved incident's steam / smoke takes to fade (the sim keeps `resolved` about 3 s). */
export const RESOLVED_FADE_SEC = 3.2;
/** Water droplets in one jet, and mist puffs at its target. */
export const SPRAY_DROPS = 44;
export const MIST_PUFFS = 7;

export type FxIncident = Pick<CityIncident, 'id' | 'kind' | 'x' | 'y' | 'w' | 'h' | 'severity' | 'phase' | 'progress' | 'resolvedSec'> &
  Partial<Pick<CityIncident, 'escaped' | 'burnedDown' | 'holdingResponderId' | 'responderId'>>;

const SEV_FIRE = [0, 0.4, 0.72, 1] as const;
const SEV_SMOKE = [0, 0.5, 0.8, 1] as const;

const clamp01 = (v: number): number => (v < 0 ? 0 : v > 1 ? 1 : v);

/** Deterministic hash in [0,1) from an incident id, a slot and a salt (same on every run, so flames do not jump). */
export function fxHash(id: number, slot: number, salt = 0): number {
  let h = (id * 374761393 + slot * 668265263 + salt * 2246822519) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return ((h >>> 0) % 100000) / 100000;
}

function resolvedFade(inc: FxIncident): number {
  return clamp01(1 - (inc.resolvedSec ?? 0) / RESOLVED_FADE_SEC);
}

/** 0..1 strength of the flames. Unattended fires burn at their severity; the crew shrinks them as `progress` rises. */
export function fireIntensity(inc: FxIncident): number {
  if (inc.kind !== 'fire') return 0;
  const base = SEV_FIRE[inc.severity] ?? SEV_FIRE[1];
  if (inc.phase === 'active') return base;
  if (inc.phase === 'on_scene') return base * (1 - 0.95 * clamp01(inc.progress));
  // resolved: the last embers die inside the first second
  return base * 0.05 * clamp01(1 - (inc.resolvedSec ?? 0));
}

/** 0..1 strength of the dark smoke column: follows the flames but lingers a little after the fire is out. */
export function smokeIntensity(inc: FxIncident): number {
  if (inc.kind !== 'fire') return 0;
  const base = SEV_SMOKE[inc.severity] ?? SEV_SMOKE[1];
  if (inc.phase === 'active') return base;
  if (inc.phase === 'on_scene') return base * (0.25 + 0.75 * (1 - clamp01(inc.progress)));
  return base * (inc.burnedDown ? 0.7 : 0.25) * resolvedFade(inc);
}

/** 0..1 strength of the white steam: starts as soon as water hits, fades over `RESOLVED_FADE_SEC` once resolved. */
export function steamIntensity(inc: FxIncident): number {
  if (inc.kind !== 'fire') return 0;
  if (inc.phase === 'active' || inc.burnedDown) return 0;
  if (inc.phase === 'on_scene') return 0.8 * clamp01(inc.progress * 2);
  return 0.8 * resolvedFade(inc);
}

/** Flames a building of `w` x `h` tiles can hold at full strength (more room, more flames, capped). */
export function maxFlamesFor(w: number, h: number): number {
  const area = Math.max(1, w * h);
  return Math.max(5, Math.min(MAX_FLAMES, Math.round(5 + 2.5 * (area - 1))));
}

/** Flames drawn for an incident right now: scales with intensity, none once the fire is out. */
export function flameCount(inc: FxIncident): number {
  const i = fireIntensity(inc);
  if (i < 0.015) return 0;
  return Math.min(MAX_FLAMES, Math.max(1, Math.ceil(maxFlamesFor(inc.w, inc.h) * i)));
}

/** Width of one flame tongue (world units): bigger fires and bigger lots burn with bigger flames. */
export function flameSize(inc: FxIncident): number {
  const area = Math.max(1, inc.w * inc.h);
  return (0.13 + 0.06 * inc.severity) * (1 + 0.22 * Math.sqrt(area));
}

export function smokeCount(inc: FxIncident): number {
  const s = smokeIntensity(inc);
  return s < 0.015 ? 0 : Math.min(8, Math.max(1, Math.ceil(7 * s)));
}

export function steamCount(inc: FxIncident): number {
  const s = steamIntensity(inc);
  return s < 0.015 ? 0 : Math.min(7, Math.max(1, Math.ceil(7 * s)));
}

export function emberCount(inc: FxIncident): number {
  const i = fireIntensity(inc);
  return i < 0.03 ? 0 : Math.min(10, Math.ceil(10 * i));
}

// ---------------------------------------------------------------------------------------------------------------
// Smoothed intensity: severity steps, a lost responder and the burn-down all change the *target* instantly, the
// drawn strength eases toward it so flames grow and die back instead of popping.

/** Per-second approach rate of the drawn intensity toward its target (about 1 / rate seconds to settle). */
export const INTENSITY_RATE = 1.3;
/** Longest frame step the smoother accepts (a stalled tab must not snap everything). */
export const INTENSITY_MAX_DT = 0.1;

/** Real dt (seconds) between two `timeSec` readings, clamped to [0, INTENSITY_MAX_DT]. */
export function clampDt(prevSec: number, nowSec: number): number {
  const d = nowSec - prevSec;
  return d > 0 ? (d < INTENSITY_MAX_DT ? d : INTENSITY_MAX_DT) : 0;
}

/** Exponential approach of `prev` toward `target` over `dt` seconds (frame-rate independent). */
export function easeIntensity(prev: number, target: number, dt: number, rate = INTENSITY_RATE): number {
  if (dt <= 0) return prev;
  const v = prev + (target - prev) * (1 - Math.exp(-rate * dt));
  return Math.abs(target - v) < 0.002 ? target : v;
}

/** Fractional flame count for a smoothed intensity (the last flame is drawn at weight = the fraction). */
export function flameCountAt(w: number, h: number, intensity: number): number {
  if (intensity < 0.015) return 0;
  return Math.min(MAX_FLAMES, Math.max(0.2, maxFlamesFor(w, h) * intensity));
}

/** Fractional ember count for a smoothed intensity. */
export function emberCountAt(intensity: number): number {
  return intensity < 0.03 ? 0 : Math.min(10, 10 * intensity);
}

/** Fractional smoke puff count for a smoothed smoke intensity. */
export function smokeCountAt(intensity: number): number {
  return intensity < 0.015 ? 0 : Math.min(8, Math.max(0.2, 7 * intensity));
}

/** Weight (0..1) of flame number `i` out of a fractional `count`: whole flames are 1, the last one fades in. */
export function slotWeight(i: number, count: number): number {
  const w = count - i;
  return w >= 1 ? 1 : w <= 0 ? 0 : w;
}

/** True while the fire engine should be spraying: it is on scene and there is still something to put out. */
export function isSpraying(inc: FxIncident): boolean {
  return inc.kind === 'fire' && inc.phase === 'on_scene' && inc.progress < 1;
}

/** Flat summary of what an incident draws (for tests and the debug overlay). */
export interface IncidentFxPlan {
  flames: number;
  embers: number;
  smoke: number;
  steam: number;
  spray: boolean;
  /** Pulsing red / blue beacon above the building, and the ground ring + caution tape around it. */
  beacon: boolean;
  tape: boolean;
  /** Where the suspect is: running about, held (standing) or being taken away. */
  suspect: 'none' | 'running' | 'held' | 'taken';
}

export function planIncidentFx(inc: FxIncident): IncidentFxPlan {
  // [feat-budget-emergency]
  // Power cuts, floods and medical calls draw their own effects (planHazardFx): no flames, tape or suspect.
  if (isHazardFxKind(inc.kind)) {
    return { flames: 0, embers: 0, smoke: 0, steam: 0, spray: false, beacon: false, tape: false, suspect: 'none' };
  }
  // [/feat-budget-emergency]
  if (inc.kind === 'fire') {
    return {
      flames: flameCount(inc),
      embers: emberCount(inc),
      smoke: smokeCount(inc),
      steam: steamCount(inc),
      spray: isSpraying(inc),
      beacon: false,
      tape: false,
      suspect: 'none',
    };
  }
  const resolved = inc.phase === 'resolved';
  return {
    flames: 0,
    embers: 0,
    smoke: 0,
    steam: 0,
    spray: false,
    beacon: !resolved,
    tape: true,
    suspect: inc.phase === 'active' ? 'running' : inc.phase === 'on_scene' ? 'held' : 'taken',
  };
}

/** Opacity multiplier for crime markers: full until resolved, then gone with the arrest. */
export function crimeFade(inc: FxIncident): number {
  if (inc.phase !== 'resolved') return 1;
  return clamp01(1 - (inc.resolvedSec ?? 0) / RESOLVED_FADE_SEC);
}

// ---------------------------------------------------------------------------------------------------------------
// Water jet

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

/**
 * Position of a water droplet at parameter `p` (0..1) along an arc from `from` to `to`. The arc peaks `arcH` above the
 * straight line half way.
 */
export function sprayPoint(from: Vec3, to: Vec3, p: number, arcH: number, out: Vec3): Vec3 {
  const q = clamp01(p);
  out.x = from.x + (to.x - from.x) * q;
  out.z = from.z + (to.z - from.z) * q;
  out.y = from.y + (to.y - from.y) * q + arcH * 4 * q * (1 - q);
  return out;
}

/** Arc height for a jet that covers `dist` tiles horizontally. */
export function sprayArcHeight(dist: number): number {
  return 0.08 + 0.13 * dist;
}

/** Closest point on the footprint rectangle (tile units) to (px, pz), pulled `inset` into the building. */
export function nearestFootprintPoint(inc: Pick<FxIncident, 'x' | 'y' | 'w' | 'h'>, px: number, pz: number, inset = 0.12): { x: number; z: number } {
  const cx = inc.x + inc.w / 2;
  const cz = inc.y + inc.h / 2;
  const x = Math.max(inc.x, Math.min(inc.x + inc.w, px));
  const z = Math.max(inc.y, Math.min(inc.y + inc.h, pz));
  const dx = cx - x;
  const dz = cz - z;
  const d = Math.hypot(dx, dz);
  if (d < 1e-6) return { x, z };
  const k = Math.min(inset, d * 0.5) / d;
  return { x: x + dx * k, z: z + dz * k };
}

// ---------------------------------------------------------------------------------------------------------------
// Crime: frontage and suspect

/** A line just outside one side of the footprint: where the suspect paces. `nx, nz` points away from the building. */
export interface Frontage {
  x0: number;
  z0: number;
  x1: number;
  z1: number;
  nx: number;
  nz: number;
}

const ROADLIKE = new Set<string>(['road', 'bridge', 'roundabout', 'pedestrian_street', 'toll_booth']);

/**
 * Picks the side of the building the suspect works: the side with the most street frontage, with a small bonus for
 * the two sides the isometric camera sees (south = +z, east = +x). Falls back to south.
 */
export function chooseFrontage(tiles: ReadonlyArray<ReadonlyArray<Tile>> | undefined, inc: Pick<FxIncident, 'x' | 'y' | 'w' | 'h'>, offset = 0.16): Frontage {
  const { x, y, w, h } = inc;
  // side: 0 south (+z), 1 east (+x), 2 north (-z), 3 west (-x)
  const score = [0.6, 0.4, 0, 0];
  if (tiles) {
    const road = (tx: number, ty: number): boolean => {
      const t = tiles[ty]?.[tx];
      return !!t && ROADLIKE.has(t.structure);
    };
    for (let i = 0; i < w; i++) {
      if (road(x + i, y + h)) score[0] += 1;
      if (road(x + i, y - 1)) score[2] += 1;
    }
    for (let j = 0; j < h; j++) {
      if (road(x + w, y + j)) score[1] += 1;
      if (road(x - 1, y + j)) score[3] += 1;
    }
  }
  let side = 0;
  for (let s = 1; s < 4; s++) if (score[s] > score[side]) side = s;
  const inset = 0.12;
  switch (side) {
    case 1:
      return { x0: x + w + offset, z0: y + inset, x1: x + w + offset, z1: y + h - inset, nx: 1, nz: 0 };
    case 2:
      return { x0: x + inset, z0: y - offset, x1: x + w - inset, z1: y - offset, nx: 0, nz: -1 };
    case 3:
      return { x0: x - offset, z0: y + inset, x1: x - offset, z1: y + h - inset, nx: -1, nz: 0 };
    default:
      return { x0: x + inset, z0: y + h + offset, x1: x + w - inset, z1: y + h + offset, nx: 0, nz: 1 };
  }
}

/** 0..1..0 triangle wave of `u` (period 1). */
export function pingPong(u: number): number {
  const f = u - Math.floor(u);
  return f < 0.5 ? f * 2 : 2 - f * 2;
}

export interface SuspectPose {
  x: number;
  z: number;
  /** Unit heading. */
  hx: number;
  hz: number;
  /** -1..1 limb swing (0 = standing). */
  swing: number;
  /** 0..1 body scale (shrinks to nothing as the suspect is put in the car). */
  scale: number;
}

export const SUSPECT_RUN_SPEED = 0.85; // tiles / s
export const SUSPECT_WALK_SPEED = 0.65;
/** The walk to the police car never takes longer than this (the walker speeds up when the car is far). */
export const SUSPECT_WALK_MAX_SEC = 1.2;
/** Time to duck into the car, once there. Walk + duck stays inside the car's ~1.6 s hold and the 3 s linger. */
export const SUSPECT_DUCK_SEC = 0.3;
/** A suspect who got away sprints off and is out of sight (faded) by this time after the crime resolves. */
export const SUSPECT_ESCAPE_FADE_SEC = 2.4;
export const SUSPECT_ESCAPE_SPEED = 1.2;

/** Seconds the arrest walk takes for a car `dist` tiles away (capped), and whether the walker had to speed up. */
export function arrestWalkSec(dist: number): number {
  return Math.min(SUSPECT_WALK_MAX_SEC, dist / SUSPECT_WALK_SPEED);
}

/**
 * The suspect's pose. Active: sprints back and forth along the frontage. On scene: stands still, facing the police car.
 * Resolved and arrested: is walked to the (live) police car and vanishes into it. Resolved and `escaped`: runs off
 * down the street away from the building and fades out. `responder` is the live car position, or null when unknown.
 */
export function suspectPose(
  inc: FxIncident,
  fr: Frontage,
  timeSec: number,
  responder: { x: number; z: number } | null,
  out: SuspectPose,
  /** Render-clock time (`timeSec`) at which the incident resolved; anchors the escape start point (resolvedSec runs on the sim clock). */
  escapeFromSec?: number
): SuspectPose {
  const dx = fr.x1 - fr.x0;
  const dz = fr.z1 - fr.z0;
  const len = Math.max(0.2, Math.hypot(dx, dz));
  const ax = dx / len;
  const az = dz / len;
  const phase = fxHash(inc.id, 0, 7);
  const lane = (u: number): { x: number; z: number } => ({ x: fr.x0 + dx * u, z: fr.z0 + dz * u });
  const pace = (ts: number): { u: number; forward: number } => {
    const q = phase + (ts * SUSPECT_RUN_SPEED) / (2 * len);
    return { u: pingPong(q), forward: ((q % 1) + 1) % 1 < 0.5 ? 1 : -1 };
  };

  if (inc.phase === 'active') {
    const { u, forward } = pace(timeSec);
    const p = lane(u);
    out.x = p.x;
    out.z = p.z;
    out.hx = ax * forward;
    out.hz = az * forward;
    out.swing = Math.sin(timeSec * 15 + inc.id);
    out.scale = 1;
    return out;
  }

  const t = inc.resolvedSec ?? 0;

  if (inc.phase === 'resolved' && inc.escaped) {
    // bolt from wherever the pacing left them, away from the building and down the street
    const { u, forward } = pace(escapeFromSec ?? timeSec - t);
    const p0 = lane(u);
    let hx = ax * forward * 0.75 + fr.nx * 0.55;
    let hz = az * forward * 0.75 + fr.nz * 0.55;
    const hl = Math.hypot(hx, hz) || 1;
    hx /= hl;
    hz /= hl;
    out.x = p0.x + hx * SUSPECT_ESCAPE_SPEED * t;
    out.z = p0.z + hz * SUSPECT_ESCAPE_SPEED * t;
    out.hx = hx;
    out.hz = hz;
    out.swing = Math.sin(timeSec * 15 + inc.id);
    out.scale = clamp01(1 - t / SUSPECT_ESCAPE_FADE_SEC);
    return out;
  }

  const stand = lane(0.5);
  let fx = fr.nx * -1;
  let fz = fr.nz * -1;
  if (responder) {
    const rx = responder.x - stand.x;
    const rz = responder.z - stand.z;
    const rl = Math.hypot(rx, rz);
    if (rl > 0.05) {
      fx = rx / rl;
      fz = rz / rl;
    }
  }

  if (inc.phase === 'on_scene') {
    out.x = stand.x;
    out.z = stand.z;
    out.hx = fx;
    out.hz = fz;
    out.swing = 0;
    out.scale = 1;
    return out;
  }

  // resolved, arrested: walk to the car, then duck into it
  if (responder) {
    const rx = responder.x - stand.x;
    const rz = responder.z - stand.z;
    const dist = Math.hypot(rx, rz);
    const walkT = arrestWalkSec(dist);
    const k = walkT < 1e-3 ? 1 : clamp01(t / walkT);
    out.x = stand.x + rx * k;
    out.z = stand.z + rz * k;
    out.hx = fx;
    out.hz = fz;
    out.swing = k < 1 ? Math.sin(timeSec * 10 + inc.id) * 0.8 : 0;
    out.scale = k < 1 ? 1 : clamp01(1 - (t - walkT) / SUSPECT_DUCK_SEC);
  } else {
    out.x = stand.x;
    out.z = stand.z;
    out.hx = fx;
    out.hz = fz;
    out.swing = 0;
    out.scale = clamp01(1 - t / 1.2);
  }
  return out;
}

/** Red/blue light-bar phase: true while the red lamp is lit (flips ~4 times a second). */
export function beaconRedPhase(timeSec: number, id = 0): boolean {
  return Math.sin(timeSec * 12.5 + id * 1.3) > 0;
}

// [feat-budget-emergency]
// ---------------------------------------------------------------------------------------------------------------
// Civic hazards: flood (water tint patch + ripples), blackout (dark patch, stuttering lights, sparks), medical (a
// small hovering red-cross marker). Intensity follows the phase like the fire: full while unanswered, shrinking as
// the crew works, fading after it is resolved.

export type HazardFxKind = 'blackout' | 'flood' | 'medical';

export function isHazardFxKind(kind: CityIncident['kind']): kind is HazardFxKind {
  return kind === 'blackout' || kind === 'flood' || kind === 'medical';
}

const SEV_HAZARD = [0, 0.55, 0.8, 1] as const;

/** 0..1 strength of a hazard's ground effect (flood water, blackout darkness, medical marker). 0 for fires and crimes. */
export function hazardIntensity(inc: FxIncident): number {
  if (!isHazardFxKind(inc.kind)) return 0;
  const base = SEV_HAZARD[inc.severity] ?? SEV_HAZARD[1];
  if (inc.kind === 'medical') return inc.phase === 'resolved' ? resolvedFade(inc) : 1;
  if (inc.phase === 'active') return base;
  if (inc.phase === 'on_scene') return base * (1 - 0.85 * clamp01(inc.progress));
  return base * 0.15 * resolvedFade(inc);
}

export interface HazardFxPlan {
  kind: HazardFxKind;
  intensity: number;
  /** Flood water or blackout darkness laid flat over the lot and its street. */
  patch: boolean;
  /** Expanding rings on the flood water. */
  ripples: number;
  /** Sparks at the blown transformer (blackout, while unrepaired). */
  sparks: number;
  /** Hovering red-cross marker (medical). */
  marker: boolean;
}

export function planHazardFx(inc: FxIncident): HazardFxPlan | null {
  if (!isHazardFxKind(inc.kind)) return null;
  const k = hazardIntensity(inc);
  return {
    kind: inc.kind,
    intensity: k,
    patch: inc.kind !== 'medical' && k > 0.02,
    ripples: inc.kind === 'flood' && k > 0.02 ? Math.min(4, Math.ceil(4 * k)) : 0,
    sparks: inc.kind === 'blackout' ? (inc.phase === 'active' ? 3 : inc.phase === 'on_scene' ? 2 : 0) : 0,
    marker: inc.kind === 'medical' && k > 0.02,
  };
}

/**
 * 0 or 0.25..1: whether the lights in a blacked-out block flicker back on this instant (short stutters at random-
 * looking but deterministic moments, never steady).
 */
export function blackoutFlicker(timeSec: number, id: number): number {
  const step = Math.floor(timeSec * 9);
  const h = fxHash(id, step, 91);
  return h > 0.82 ? 0.25 + 0.75 * fxHash(id, step, 92) : 0;
}
// [/feat-budget-emergency]
