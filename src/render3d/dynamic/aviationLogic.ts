/**
 * Pure flight logic for the modular airport planes (no three.js, unit-tested in aviationLogic.test.ts).
 *
 * One plane per stand runs a fixed, deterministic loop in airfield-local coordinates (u along the runway, v towards
 * the apron, y up; see AIRFIELD_LAYOUT in buildings/aviationBuildings.ts):
 *
 *   parked -> taxi_out -> takeoff -> circle -> landing -> taxi_in -> parked
 *
 * - parked: nose-in at its stand on the apron.
 * - taxi_out: pushed back to the taxiway, taxis to the left connector and lines up on the runway.
 * - takeoff: accelerates along the runway, rotates and climbs out past the far end.
 * - circle: a circuit over the bay side of the field (climbing turn, downwind leg, descending turn) that ends lined
 *   up with the runway at approach height.
 * - landing: straight glide to the threshold, touchdown and rollout to the right connector.
 * - taxi_in: back along the taxiway to its stand.
 *
 * The sample is a pure function of (time, geometry, slot): no state, no allocation when `out` is passed, every value
 * finite (degenerate geometry is clamped), and the loop is closed (time 0 and time CYCLE give the same pose).
 */

export type PlanePhase = 'parked' | 'taxi_out' | 'takeoff' | 'circle' | 'landing' | 'taxi_in';

export const PLANE_PHASES: readonly PlanePhase[] = ['parked', 'taxi_out', 'takeoff', 'circle', 'landing', 'taxi_in'];

/** Seconds spent in each phase. */
export const PLANE_PHASE_SEC: Readonly<Record<PlanePhase, number>> = {
  parked: 14,
  taxi_out: 12,
  takeoff: 8,
  circle: 28,
  landing: 10,
  taxi_in: 12,
};

export const PLANE_CYCLE_SEC = PLANE_PHASES.reduce((a, p) => a + PLANE_PHASE_SEC[p], 0);

/** Airfield geometry in local units (lot tiles). Matches AIRFIELD_LAYOUT for a 4×2 airfield. */
export interface AirfieldFlightGeom {
  runwayV: number;
  runwayHalfU: number;
  runwayY: number;
  taxiV: number;
  apronV: number;
  /** Connector taxiways: planes enter the runway at `connectorLeftU` and leave it at `connectorRightU`. */
  connectorLeftU: number;
  connectorRightU: number;
  /** +1 flies the circuit on the apron side (+v), -1 on the far side (-v). Pick the side with water ("the bay"). */
  circuitSide: 1 | -1;
  /** Circuit turn radius, cruise height and how far beyond the runway ends the circuit reaches. */
  circuitRadius: number;
  cruiseY: number;
  climbOut: number;
  approachDist: number;
}

export const DEFAULT_FLIGHT_GEOM: AirfieldFlightGeom = {
  runwayV: -0.4,
  runwayHalfU: 1.86,
  runwayY: 0.012,
  taxiV: 0.12,
  // [review-fix] stand line moved towards the terminal / jet bridge end (matches AIRFIELD_LAYOUT.apronV)
  apronV: 0.78,
  connectorLeftU: -1.5,
  connectorRightU: 1.5,
  circuitSide: -1,
  // [review-fix] a tighter, lower circuit: it used to reach ~3.2 tiles past each runway end at 1.6 tiles of height
  circuitRadius: 1.25,
  cruiseY: 1.0,
  climbOut: 0.85,
  approachDist: 1.7,
};

export interface PlaneSample {
  phase: PlanePhase;
  /** Local position. */
  u: number;
  y: number;
  v: number;
  /** Local horizontal heading (unit). */
  hu: number;
  hv: number;
  /** Nose up (+) / down (-), radians. */
  pitch: number;
  /** Bank, radians (+ = right wing down). */
  bank: number;
  airborne: boolean;
  landingLights: boolean;
  /** 0..1 progress through the current phase. */
  phaseT: number;
}

export function createPlaneSample(): PlaneSample {
  return { phase: 'parked', u: 0, y: 0, v: 0, hu: 0, hv: 1, pitch: 0, bank: 0, airborne: false, landingLights: false, phaseT: 0 };
}

const DEG = Math.PI / 180;
const PITCH_CLIMB = 12 * DEG;
const PITCH_GLIDE = -5 * DEG;
const MAX_BANK = 22 * DEG;

function fin(x: number, fallback = 0): number {
  return Number.isFinite(x) ? x : fallback;
}

function smooth(t: number): number {
  const c = t < 0 ? 0 : t > 1 ? 1 : t;
  return c * c * (3 - 2 * c);
}

function clamp01(t: number): number {
  return t < 0 ? 0 : t > 1 ? 1 : t;
}

/** Scratch polyline (fixed capacity, reused: no allocation per sample). */
const PU = new Float64Array(8);
const PV = new Float64Array(8);

/**
 * Position and heading at fraction `s` (0..1 of arc length) along the polyline in PU/PV[0..n). Headings blend over
 * `r` around each inner vertex so turns rotate smoothly while the position follows the painted lines.
 */
function samplePolyline(n: number, s: number, out: PlaneSample, r = 0.12): void {
  let total = 0;
  for (let i = 0; i + 1 < n; i++) total += Math.hypot(PU[i + 1] - PU[i], PV[i + 1] - PV[i]);
  if (!(total > 1e-9)) {
    out.u = PU[0];
    out.v = PV[0];
    return;
  }
  let d = clamp01(s) * total;
  let seg = 0;
  for (; seg + 1 < n - 1; seg++) {
    const len = Math.hypot(PU[seg + 1] - PU[seg], PV[seg + 1] - PV[seg]);
    if (d <= len) break;
    d -= len;
  }
  const len = Math.hypot(PU[seg + 1] - PU[seg], PV[seg + 1] - PV[seg]) || 1e-9;
  const t = clamp01(d / len);
  out.u = PU[seg] + (PU[seg + 1] - PU[seg]) * t;
  out.v = PV[seg] + (PV[seg + 1] - PV[seg]) * t;
  let hu = (PU[seg + 1] - PU[seg]) / len;
  let hv = (PV[seg + 1] - PV[seg]) / len;
  // Blend towards the previous segment near its start, towards the next near its end.
  if (seg > 0 && d < r) {
    const pl = Math.hypot(PU[seg] - PU[seg - 1], PV[seg] - PV[seg - 1]) || 1e-9;
    const w = 0.5 - d / (2 * r);
    hu = hu * (1 - w) + ((PU[seg] - PU[seg - 1]) / pl) * w;
    hv = hv * (1 - w) + ((PV[seg] - PV[seg - 1]) / pl) * w;
  } else if (seg + 2 < n && len - d < r) {
    const nl = Math.hypot(PU[seg + 2] - PU[seg + 1], PV[seg + 2] - PV[seg + 1]) || 1e-9;
    const w = 0.5 - (len - d) / (2 * r);
    hu = hu * (1 - w) + ((PU[seg + 2] - PU[seg + 1]) / nl) * w;
    hv = hv * (1 - w) + ((PV[seg + 2] - PV[seg + 1]) / nl) * w;
  }
  const hl = Math.hypot(hu, hv);
  if (hl > 1e-9) {
    out.hu = hu / hl;
    out.hv = hv / hl;
  }
}

/**
 * Pose of the plane at `standU` (its parking spot on the apron line) at `timeSec`. `slotOffsetSec` staggers planes
 * of one airport so they do not all take off together.
 */
export function samplePlane(
  timeSec: number,
  g: AirfieldFlightGeom,
  standU: number,
  slotOffsetSec = 0,
  out: PlaneSample = createPlaneSample()
): PlaneSample {
  const C = PLANE_CYCLE_SEC;
  const raw = fin(timeSec) + fin(slotOffsetSec);
  let t = ((raw % C) + C) % C;

  const rwV = fin(g.runwayV);
  const halfU = Math.max(0.5, fin(g.runwayHalfU, 1));
  const rwY = fin(g.runwayY);
  const taxiV = fin(g.taxiV);
  const apronV = fin(g.apronV);
  const cL = fin(g.connectorLeftU, -halfU * 0.8);
  const cR = fin(g.connectorRightU, halfU * 0.8);
  const side = g.circuitSide === 1 ? 1 : -1;
  const R = Math.max(0.3, fin(g.circuitRadius, 1));
  const cruiseY = Math.max(rwY + 0.3, fin(g.cruiseY, 1));
  const exitU = halfU + Math.max(0.2, fin(g.climbOut, 1));
  const entryU = -halfU - Math.max(0.4, fin(g.approachDist, 2));
  const climbY = rwY + (cruiseY - rwY) * 0.35;
  const approachY = rwY + (cruiseY - rwY) * 0.45;
  const su = fin(standU);

  out.y = rwY;
  out.pitch = 0;
  out.bank = 0;
  out.airborne = false;
  out.landingLights = false;

  let phaseIdx = 0;
  for (; phaseIdx < PLANE_PHASES.length - 1; phaseIdx++) {
    const d = PLANE_PHASE_SEC[PLANE_PHASES[phaseIdx]];
    if (t < d) break;
    t -= d;
  }
  const phase = PLANE_PHASES[phaseIdx];
  const p = clamp01(t / PLANE_PHASE_SEC[phase]);
  out.phase = phase;
  out.phaseT = p;

  if (phase === 'parked') {
    out.u = su;
    out.v = apronV;
    out.hu = 0;
    out.hv = 1;
  } else if (phase === 'taxi_out') {
    const dir = cL < su ? -1 : 1;
    if (p < 0.3) {
      // Pushback: the tug reverses the plane onto the taxiway; the nose swings round over the last part.
      const q = smooth(p / 0.3);
      out.u = su;
      out.v = apronV + (taxiV - apronV) * q;
      const w = smooth((q - 0.5) / 0.5);
      const hu = dir * w;
      const hv = 1 - w;
      const hl = Math.hypot(hu, hv) || 1;
      out.hu = hu / hl;
      out.hv = hv / hl;
    } else {
      PU[0] = su;
      PV[0] = taxiV;
      PU[1] = cL;
      PV[1] = taxiV;
      PU[2] = cL;
      PV[2] = rwV;
      PU[3] = cL + 0.06;
      PV[3] = rwV;
      out.hu = dir;
      out.hv = 0;
      samplePolyline(4, smooth((p - 0.3) / 0.7), out);
    }
  } else if (phase === 'takeoff') {
    const start = cL + 0.06;
    out.u = start + (exitU - start) * p * p;
    out.v = rwV;
    out.hu = 1;
    out.hv = 0;
    out.landingLights = true;
    if (p > 0.55) {
      const q = (p - 0.55) / 0.45;
      out.y = rwY + (climbY - rwY) * q * q;
      out.pitch = PITCH_CLIMB * smooth(q / 0.4);
      out.airborne = q > 0.05;
    }
  } else if (phase === 'circle') {
    // Climbing turn, downwind leg, descending turn; uniform speed over the arc length.
    const arc = Math.PI * R;
    const down = Math.max(0.01, exitU - entryU);
    const total = arc * 2 + down;
    const d = p * total;
    out.airborne = true;
    if (d < arc) {
      const th = (d / arc) * Math.PI;
      out.u = exitU + R * Math.sin(th);
      out.v = rwV + side * R * (1 - Math.cos(th));
      out.hu = Math.cos(th);
      out.hv = side * Math.sin(th);
      const k = smooth(d / arc);
      out.y = climbY + (cruiseY - climbY) * k;
      out.pitch = PITCH_CLIMB * (1 - k);
      out.bank = side * MAX_BANK * Math.sin(th);
      out.landingLights = th < 0.4;
    } else if (d < arc + down) {
      const q = (d - arc) / down;
      out.u = exitU + (entryU - exitU) * q;
      out.v = rwV + side * 2 * R;
      out.hu = -1;
      out.hv = 0;
      out.y = cruiseY;
    } else {
      const th = ((d - arc - down) / arc) * Math.PI;
      out.u = entryU - R * Math.sin(th);
      out.v = rwV + side * R * (1 + Math.cos(th));
      out.hu = -Math.cos(th);
      out.hv = -side * Math.sin(th);
      const k = smooth((d - arc - down) / arc);
      out.y = cruiseY + (approachY - cruiseY) * k;
      out.pitch = PITCH_GLIDE * k;
      out.bank = side * MAX_BANK * Math.sin(th);
      out.landingLights = th > Math.PI * 0.6;
    }
    const hl = Math.hypot(out.hu, out.hv) || 1;
    out.hu /= hl;
    out.hv /= hl;
  } else if (phase === 'landing') {
    const touchU = -halfU + 0.25;
    out.v = rwV;
    out.hu = 1;
    out.hv = 0;
    out.landingLights = true;
    if (p < 0.55) {
      const q = p / 0.55;
      out.u = entryU + (touchU - entryU) * q;
      out.y = approachY + (rwY - approachY) * q;
      // Flare: level the nose over the last fifth of the glide.
      out.pitch = q < 0.8 ? PITCH_GLIDE : PITCH_GLIDE * (1 - smooth((q - 0.8) / 0.2));
      out.airborne = q < 0.999;
    } else {
      const q = (p - 0.55) / 0.45;
      const decel = 1 - (1 - q) * (1 - q);
      out.u = touchU + (cR - touchU) * decel;
      out.y = rwY;
    }
  } else {
    // taxi_in: short lead-in along the runway so the turn off it is smooth, then taxiway, then nose-in to the stand.
    PU[0] = cR;
    PV[0] = rwV;
    PU[1] = cR;
    PV[1] = taxiV;
    PU[2] = su;
    PV[2] = taxiV;
    PU[3] = su;
    PV[3] = apronV;
    out.hu = 0;
    out.hv = 1;
    samplePolyline(4, smooth(p), out);
    // Ease the heading from the runway direction (+u) into the first leg over the first few percent.
    if (p < 0.06) {
      const w = 1 - smooth(p / 0.06);
      const hu = out.hu * (1 - w) + w;
      const hv = out.hv * (1 - w);
      const hl = Math.hypot(hu, hv) || 1;
      out.hu = hu / hl;
      out.hv = hv / hl;
    }
  }

  out.u = fin(out.u);
  out.v = fin(out.v);
  out.y = fin(out.y, rwY);
  out.hu = fin(out.hu);
  out.hv = fin(out.hv, 1);
  out.pitch = fin(out.pitch);
  out.bank = fin(out.bank);
  return out;
}

/** Number of planes an airport of `tier` runs (0..3); never above the stand count. */
export function planesForTier(tier: number, stands: number): number {
  const t = Number.isFinite(tier) ? Math.max(0, Math.min(3, Math.floor(tier))) : 0;
  return Math.max(0, Math.min(stands, t));
}
