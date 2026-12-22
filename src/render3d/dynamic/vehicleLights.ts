/**
 * Road-vehicle light helpers: per-archetype light positions (derived from models.ts dimensions x ARCHETYPE_SCALE)
 * plus the small pure decisions (brake hold, turn-signal side, blink, night level) used by TrafficManager.
 */
import type { ArchetypeId } from './types.ts';

/** Seconds brake lights stay lit after the last braking frame (prevents flicker). */
export const BRAKE_HOLD_SEC = 0.35;
/** Deceleration (tiles/s^2) above which a car counts as braking. */
export const BRAKE_DECEL_MIN = 0.35;
/** Below this speed a car held by a signal or a car ahead counts as stopped (brake lights stay on). */
export const STOPPED_SPEED = 0.06;
/** Heading change (degrees) over the look-ahead that triggers a turn signal. */
export const TURN_MIN_DEG = 35;
/** Look-ahead distance (tiles) along the spline for turn detection. */
export const TURN_LOOKAHEAD = 0.7;
/** Turn-signal blink rate (Hz). */
export const BLINK_HZ = 1.5;

const COS_TURN = Math.cos((TURN_MIN_DEG * Math.PI) / 180);

export interface VehicleLightSpec {
  /** Forward offset of headlights (world tiles, relative to the car origin; +forward). */
  front: number;
  /** Forward offset of taillights (negative = behind). */
  rear: number;
  /** Lateral half-spacing of the head/tail light pairs. */
  lx: number;
  /** Lateral offset of the outer corner (turn signals). */
  corner: number;
  /** Height above the road surface. */
  y: number;
}

/** Build a spec from model-space numbers (see `addHeadAndTailLights` + the build* functions in models.ts). */
function spec(w: number, zFront: number, zBack: number, y: number, scale: number): VehicleLightSpec {
  // Push dots 3 mm (model units) outside the emissive box so they never z-fight with the body.
  const push = 0.003;
  return {
    front: (zFront + push) * scale,
    rear: (zBack - push) * scale,
    lx: w * 0.34 * scale,
    corner: w * 0.47 * scale,
    y: y * scale,
  };
}

/**
 * Light positions per archetype in world tiles. Sources (L, W, zFront, zBack, y, ARCHETYPE_SCALE):
 *  sedan/taxi  L .118 W .058  zF  L*.5+.002   zB -L*.5-.002   y .018  x1.5
 *  van         L .145 W .064  zF  L*.5+.001   zB -L*.46-.001  y .020  x1.5
 *  delivery    L .150 W .066  zF  L*.5+.001   zB -L*.46-.001  y .020  x1.5
 *  truck       L .215 W .074  zF  L*.45+.001  zB -L*.47-.001  y .022  x1.35
 *  bus         L .245 W .078  zF  L*.5+.001   zB -L*.5-.001   y .022  x1.35
 * Carts have no lamps and are absent from the table.
 */
export const VEHICLE_LIGHTS: Partial<Record<ArchetypeId, VehicleLightSpec>> = {
  sedan: spec(0.058, 0.118 * 0.5 + 0.002, -0.118 * 0.5 - 0.002, 0.018, 1.5),
  taxi: spec(0.058, 0.118 * 0.5 + 0.002, -0.118 * 0.5 - 0.002, 0.018, 1.5),
  van: spec(0.064, 0.145 * 0.5 + 0.001, -0.145 * 0.46 - 0.001, 0.02, 1.5),
  delivery_van: spec(0.066, 0.15 * 0.5 + 0.001, -0.15 * 0.46 - 0.001, 0.02, 1.5),
  truck: spec(0.074, 0.215 * 0.45 + 0.001, -0.215 * 0.47 - 0.001, 0.022, 1.35),
  bus: spec(0.078, 0.245 * 0.5 + 0.001, -0.245 * 0.5 - 0.001, 0.022, 1.35),
  fire_engine: spec(0.076, 0.22 * 0.5 + 0.001, -0.22 * 0.5 - 0.001, 0.022, 1.35),
  police_car: spec(0.062, 0.14 * 0.5 + 0.002, -0.14 * 0.5 - 0.002, 0.018, 1.5),
  police_car_code3: spec(0.062, 0.14 * 0.5 + 0.002, -0.14 * 0.5 - 0.002, 0.018, 1.5),
  medic_cart: spec(0.068, 0.165 * 0.49 + 0.001, -0.165 * 0.44 - 0.001, 0.021, 1.4),
  sanitation_truck: spec(0.076, 0.205 * 0.47 + 0.001, -0.205 * 0.49 - 0.001, 0.022, 1.35),
  dump_truck: spec(0.078, 0.215 * 0.50 + 0.001, -0.215 * 0.453 - 0.001, 0.022, 1.38),
  dump_truck_loaded: spec(0.078, 0.215 * 0.50 + 0.001, -0.215 * 0.453 - 0.001, 0.022, 1.38),
  school_bus: spec(0.076, 0.235 * 0.50 + 0.001, -0.235 * 0.46 - 0.001, 0.022, 1.35),
  // [feat-budget-emergency]
  repair_crew: spec(0.072, 0.19 * 0.5 + 0.001, -0.19 * 0.45 - 0.001, 0.02, 1.35),
  // [/feat-budget-emergency]
  hearse: spec(0.064, 0.17 * 0.49 + 0.001, -0.17 * 0.49 - 0.001, 0.019, 1.42),
};

/**
 * Whether the car is braking this frame: it is shedding speed toward a lower target, or it is (nearly) stopped
 * while held by a signal / the car ahead.
 */
export function isBraking(speedBefore: number, speedAfter: number, target: number, held: boolean, dt: number): boolean {
  if (held && speedAfter < STOPPED_SPEED) return true;
  if (dt <= 1e-6) return false;
  return target < speedBefore && (speedBefore - speedAfter) / dt > BRAKE_DECEL_MIN;
}

/** New hold timer: refilled while braking, otherwise counts down to 0. Lights are on while the result is > 0. */
export function nextBrakeHold(hold: number, dt: number, braking: boolean): number {
  if (braking) return BRAKE_HOLD_SEC;
  return hold > dt ? hold - dt : 0;
}

/**
 * Turn-signal side from the current heading (h0) and the heading `TURN_LOOKAHEAD` ahead (h1), both non-normalised
 * horizontal vectors. Returns +1 for a right turn (h1 has positive dot with the right normal (-h0z, h0x)), -1 for a
 * left turn, 0 when the heading changes by <= TURN_MIN_DEG.
 */
export function turnSignalSide(h0x: number, h0z: number, h1x: number, h1z: number): -1 | 0 | 1 {
  const l0 = Math.hypot(h0x, h0z);
  const l1 = Math.hypot(h1x, h1z);
  if (l0 < 1e-6 || l1 < 1e-6) return 0;
  const cos = (h0x * h1x + h0z * h1z) / (l0 * l1);
  if (cos >= COS_TURN) return 0;
  const right = (-h0z * h1x + h0x * h1z) / (l0 * l1);
  return right > 0 ? 1 : right < 0 ? -1 : 0;
}

/** Blinker phase: on for the first half of each 1/BLINK_HZ cycle, offset per car by `phase` (0..1). */
export function blinkOn(timeSec: number, phase: number): boolean {
  const c = timeSec * BLINK_HZ + phase;
  return c - Math.floor(c) < 0.5;
}

/** Night strength for headlights/taillights: 0 until nightFactor 0.2, fully on by 0.55 (smoothstep). */
export function nightLightLevel(nightFactor: number): number {
  const t = (nightFactor - 0.2) / 0.35;
  if (t <= 0) return 0;
  if (t >= 1) return 1;
  return t * t * (3 - 2 * t);
}
