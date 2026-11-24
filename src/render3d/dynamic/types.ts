/**
 * Shared types, pool capacities, and zero-allocation constants for DynamicLayer3D.
 */
import type { CardinalDir8 } from '../../types.ts';

export type ArchetypeId =
  | 'sedan'
  | 'taxi'
  | 'van'
  | 'delivery_van'
  | 'truck'
  | 'bus'
  | 'fire_engine'
  | 'medic_cart'
  | 'sanitation_truck'
  | 'cart'
  | 'tram'
  | 'train_loco'
  | 'train_coach'
  | 'freight_car'
  | 'ferry'
  | 'cargo_ship'
  | 'boat'
  | 'airship';

export const ARCHETYPE_IDS: readonly ArchetypeId[] = [
  'sedan',
  'taxi',
  'van',
  'delivery_van',
  'truck',
  'bus',
  'fire_engine',
  'medic_cart',
  'sanitation_truck',
  'cart',
  'tram',
  'train_loco',
  'train_coach',
  'freight_car',
  'ferry',
  'cargo_ship',
  'boat',
  'airship',
] as const;

export const POOL_CAPS: Record<ArchetypeId, number> = {
  sedan: 384,
  taxi: 96,
  van: 96,
  delivery_van: 48,
  truck: 72,
  bus: 64,
  fire_engine: 24,
  medic_cart: 24,
  sanitation_truck: 24,
  cart: 64,
  tram: 48,
  train_loco: 36,
  train_coach: 72,
  freight_car: 48,
  ferry: 32,
  cargo_ship: 24,
  boat: 32,
  airship: 16,
};

/** Whether an archetype uses instanceColor tinting (only vertices with aTint > 0 are multiplied). */
export const ARCHETYPE_TINTABLE: Record<ArchetypeId, boolean> = {
  sedan: true,
  taxi: false,
  van: true,
  delivery_van: false,
  truck: true,
  bus: true,
  fire_engine: false,
  medic_cart: false,
  sanitation_truck: false,
  cart: true,
  tram: true,
  train_loco: true,
  train_coach: true,
  freight_car: true,
  ferry: true,
  cargo_ship: false,
  boat: true,
  airship: true,
};

export type LayerHint = 'surface' | 'elevated' | 'rail' | 'water' | 'air';

export const DIR8_VEC: Record<CardinalDir8, readonly [number, number]> = {
  0: [0, -1],
  1: [0.70710678, -0.70710678],
  2: [1, 0],
  3: [0.70710678, 0.70710678],
  4: [0, 1],
  5: [-0.70710678, 0.70710678],
  6: [-1, 0],
  7: [-0.70710678, -0.70710678],
};

export interface DynamicEmitter {
  /** Submit a vehicle/vessel/airship instance for this frame. */
  emitVehicle(
    id: ArchetypeId,
    x: number,
    y: number,
    z: number,
    dx: number,
    dy: number,
    dz: number,
    tintHex: number,
    scale?: number
  ): void;
  /** Submit a V-wake behind a moving water vessel. */
  emitWake(x: number, z: number, dx: number, dz: number, length: number, width: number, intensity?: number): void;
  /** Begin a curved night light trail (only active when nightFactor > 0.15). */
  emitTrailFromPoints(pts: Float32Array, count: number, r: number, g: number, b: number, width?: number): void;
}
