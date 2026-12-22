/**
 * Emergency light bars as glow dots (fire engine, ambulance, police car, repair crew).
 *
 * [review-fix] The baked bars on the models are 2-3 px at the zoom people play at (1.2-1.8) and read only when zoomed in.
 * Responding vehicles now also emit two beacon-sized LightDotPool dots (round core + soft halo, minimum pixel size)
 * at the bar, alternating in the same 16 rad/s rhythm as the shader strobe (`sin(uTime * 16)`), in the colours of the
 * service: police red / blue, fire engine red, ambulance white / red, repair crew amber. Parked or idle vehicles emit
 * nothing and their bars are plain unlit lenses (the model bars no longer strobe on their own).
 * Pure helpers plus one allocation-free emit function; no three.js import.
 */
import type { ArchetypeId, DynamicEmitter } from './types.ts';

/** Dot diameter (world units): above LIGHT_BEACON_MIN_SIZE so the pool keeps a pixel floor and a halo at low zoom. */
export const EMERGENCY_DOT_SIZE = 0.04;
/** Strobe angular rate (rad/s), the same as the vehicle shader's antiphase strobe. */
export const EMERGENCY_STROBE_RATE = 16;

type Rgb = readonly [number, number, number];

interface BarSpec {
  /** Half spacing of the two lenses across the vehicle (world units, scale applied). */
  x: number;
  /** Height of the lenses above the vehicle origin and offset along its heading (scale applied). */
  y: number;
  z: number;
  /** Colour of the lens on the -x side (flashes in phase A) and on the +x side (phase B). HDR. */
  a: Rgb;
  b: Rgb;
}

const RED: Rgb = [3.0, 0.3, 0.22];
const BLUE: Rgb = [0.4, 0.75, 3.0];
const WHITE: Rgb = [2.7, 2.7, 3.0];
const AMBER: Rgb = [3.0, 1.8, 0.25];

/** Model-space bar positions from models.ts (fire 0.016/0.071/L*0.32, ambulance 0.014/0.064, police 0.013/0.0545, crew 0.013/0.061) x ARCHETYPE_SCALE. */
export const EMERGENCY_BARS: Partial<Record<ArchetypeId, BarSpec>> = {
  fire_engine: { x: 0.016 * 1.35, y: 0.082 * 1.35, z: 0.22 * 0.32 * 1.35, a: RED, b: RED },
  medic_cart: { x: 0.014 * 1.4, y: 0.073 * 1.4, z: 0.165 * 0.24 * 1.4, a: WHITE, b: RED },
  police_car_code3: { x: 0.013 * 1.5, y: 0.063 * 1.5, z: -0.004 * 1.5, a: RED, b: BLUE },
  repair_crew: { x: 0.013 * 1.35, y: 0.066 * 1.35, z: 0.19 * 0.33 * 1.35, a: AMBER, b: AMBER },
  sanitation_truck: { x: 0.016 * 1.35, y: 0.074 * 1.35, z: 0.205 * 0.33 * 1.35, a: AMBER, b: AMBER },
  dump_truck: { x: 0.015 * 1.38, y: 0.073 * 1.38, z: 0.215 * 0.28 * 1.38, a: AMBER, b: AMBER },
  dump_truck_loaded: { x: 0.015 * 1.38, y: 0.073 * 1.38, z: 0.215 * 0.28 * 1.38, a: AMBER, b: AMBER },
  school_bus: { x: 0.016 * 1.35, y: 0.076 * 1.35, z: 0.235 * 0.30 * 1.35, a: AMBER, b: RED },
};

/** Which lens is lit: true = the -x side (phase A), false = the +x side (phase B). `phase` offsets a vehicle in seconds. */
export function emergencyPhaseA(timeSec: number, phase = 0): boolean {
  return Math.sin((timeSec + phase) * EMERGENCY_STROBE_RATE) > 0;
}

/** Whether a unit with this order state is answering a call (lights on). Idle, parked and returning units are not. */
export function isRespondingUnit(orderTargetId: number | undefined): boolean {
  return orderTargetId !== undefined;
}

/**
 * Emit the lit lens of a responding vehicle. (px, py, pz) is the vehicle origin, (fx, fz) its unit heading. Archetypes
 * without a bar entry emit nothing. Returns the number of dots emitted (0 or 1) for tests.
 */
export function emitEmergencyBar(
  emitter: DynamicEmitter,
  arch: ArchetypeId,
  px: number,
  py: number,
  pz: number,
  fx: number,
  fz: number,
  timeSec: number,
  phase = 0,
  nightFactor = 0,
  withStrobePool = true
): number {
  const bar = EMERGENCY_BARS[arch];
  if (!bar) return 0;
  const aOn = emergencyPhaseA(timeSec, phase);
  const col = aOn ? bar.a : bar.b;
  // Model +x maps to world (fz, -fx), so model -x (phase A) maps to side = -bar.x.
  const side = aOn ? -bar.x : bar.x;
  emitter.emitLight(px + fx * bar.z + fz * side, py + bar.y, pz + fz * bar.z - fx * side, col[0], col[1], col[2], EMERGENCY_DOT_SIZE);
  if (withStrobePool && nightFactor > 0.15) {
    emitter.emitEmergencyStrobePool?.(px, py, pz, fx, 0, fz, col[0] * 0.42, col[1] * 0.42, col[2] * 0.42);
  }
  return 1;
}
