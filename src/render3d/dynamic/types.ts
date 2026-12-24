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
  | 'police_car'
  | 'police_car_code3'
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
  | 'airship'
  | 'pedestrian'
  | 'commuter'
  | 'worker'
  | 'scholar'
  | 'priest'
  | 'soldier'
  | 'archer'
  | 'mage'
  | 'cavalry'
  | 'avatar'
  | 'siege'
  | 'parade_float'
  | 'pride_float'
  | 'pride_float_trans'
  | 'pride_banner'
  | 'wildlife'
  | 'warship'
  | 'dragon'
  | 'behemoth'
  | 'kraken'
  | 'vanguard'
  | 'marksman'
  | 'sapper'
  | 'ranger'
  | 'raider'
  | 'paladin'
  | 'pulse_artillery'
  | 'aegis_cruiser'
  | 'tribesman'
  | 'hunter'
  | 'hoplite'
  | 'bowman'
  | 'chariot'
  | 'ram'
  | 'ballista'
  | 'canoe'
  | 'trireme'
  | 'tribal_rider'
  | 'wyrm'
  | 'sky_drake'
  | 'star_wyrm'
  | 'earth_titan'
  | 'iron_colossus'
  | 'crystal_titan'
  | 'leviathan'
  | 'abyssal_kraken'
  | 'void_kraken'
  | 'shaman'
  | 'oracle'
  | 'technomancer'
  | 'astral_sage'
  | 'interceptor'
  | 'celestial'
  | 'starbow'
  | 'pegasus'
  | 'solar_cannon'
  | 'dreadnought'
  // AD9 transit rolling stock
  | 'train_cab'
  | 'emu_cab'
  | 'emu_car'
  | 'freight_loco'
  | 'tank_car'
  | 'hopper_car'
  | 'bus_trailer'
  | 'subway_cab'
  | 'subway_car'
  // [feat-budget-emergency]
  | 'repair_crew'
  // [/feat-budget-emergency]
  | 'hearse'
  | 'dump_truck'
  | 'dump_truck_loaded'
  | 'school_bus'
  ;

export const ARCHETYPE_IDS: readonly ArchetypeId[] = [
  'sedan',
  'taxi',
  'van',
  'delivery_van',
  'truck',
  'bus',
  'fire_engine',
  'police_car',
  'police_car_code3',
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
  'pedestrian',
  'commuter',
  'worker',
  'scholar',
  'priest',
  'soldier',
  'archer',
  'mage',
  'cavalry',
  'avatar',
  'siege',
  'parade_float',
  'pride_float',
  'pride_float_trans',
  'pride_banner',
  'wildlife',
  'warship',
  'dragon',
  'behemoth',
  'kraken',
  'vanguard',
  'marksman',
  'sapper',
  'ranger',
  'raider',
  'paladin',
  'pulse_artillery',
  'aegis_cruiser',
  'tribesman',
  'hunter',
  'hoplite',
  'bowman',
  'chariot',
  'ram',
  'ballista',
  'canoe',
  'trireme',
  'tribal_rider',
  'wyrm',
  'sky_drake',
  'star_wyrm',
  'earth_titan',
  'iron_colossus',
  'crystal_titan',
  'leviathan',
  'abyssal_kraken',
  'void_kraken',
  'shaman',
  'oracle',
  'technomancer',
  'astral_sage',
  'interceptor',
  'celestial',
  'starbow',
  'pegasus',
  'solar_cannon',
  'dreadnought',
  'train_cab',
  'emu_cab',
  'emu_car',
  'freight_loco',
  'tank_car',
  'hopper_car',
  'bus_trailer',
  'subway_cab',
  'subway_car',
  // [feat-budget-emergency]
  'repair_crew',
  // [/feat-budget-emergency]
  'hearse',
  'dump_truck',
  'dump_truck_loaded',
  'school_bus',
] as const;

export const POOL_CAPS: Record<ArchetypeId, number> = {
  sedan: 384,
  taxi: 96,
  van: 96,
  delivery_van: 48,
  truck: 72,
  bus: 64,
  fire_engine: 24,
  police_car: 24,
  police_car_code3: 24,
  medic_cart: 24,
  sanitation_truck: 24,
  cart: 64,
  tram: 96,
  train_loco: 48,
  train_coach: 192,
  freight_car: 96,
  ferry: 32,
  cargo_ship: 24,
  boat: 32,
  airship: 16,
  pedestrian: 512,
  commuter: 256,
  worker: 96,
  scholar: 48,
  priest: 32,
  soldier: 128,
  archer: 96,
  mage: 48,
  cavalry: 64,
  avatar: 8,
  siege: 24,
  parade_float: 16,
  pride_float_trans: 8,
  pride_float: 8, // [feat-pride] at most three floats a parade, one Pride parade at a time
  pride_banner: 4,
  wildlife: 128,
  warship: 32,
  dragon: 12,
  behemoth: 12,
  kraken: 12,
  vanguard: 128,
  marksman: 96,
  sapper: 64,
  ranger: 64,
  raider: 96,
  paladin: 32,
  pulse_artillery: 24,
  aegis_cruiser: 32,
  tribesman: 128,
  hunter: 96,
  hoplite: 128,
  bowman: 96,
  chariot: 48,
  ram: 24,
  ballista: 24,
  canoe: 32,
  trireme: 32,
  tribal_rider: 48,
  wyrm: 12,
  sky_drake: 12,
  star_wyrm: 12,
  earth_titan: 12,
  iron_colossus: 12,
  crystal_titan: 12,
  leviathan: 12,
  abyssal_kraken: 12,
  void_kraken: 12,
  shaman: 48,
  oracle: 48,
  technomancer: 48,
  astral_sage: 48,
  interceptor: 64,
  celestial: 128,
  starbow: 96,
  pegasus: 48,
  solar_cannon: 24,
  dreadnought: 32,
  train_cab: 64,
  emu_cab: 96,
  emu_car: 96,
  freight_loco: 32,
  tank_car: 64,
  hopper_car: 64,
  bus_trailer: 48,
  subway_cab: 96,
  subway_car: 128,
  // [feat-budget-emergency]
  repair_crew: 12,
  // [/feat-budget-emergency]
  hearse: 16,
  dump_truck: 24,
  dump_truck_loaded: 24,
  school_bus: 24,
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
  police_car: false,
  police_car_code3: false,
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
  pedestrian: true,
  commuter: true,
  worker: true,
  scholar: true,
  priest: true,
  soldier: true,
  archer: true,
  mage: true,
  cavalry: true,
  avatar: true,
  siege: true,
  parade_float: true,
  pride_float: true,
  pride_float_trans: true,
  pride_banner: true,
  wildlife: false,
  warship: true,
  dragon: false,
  behemoth: false,
  kraken: false,
  vanguard: true,
  marksman: true,
  sapper: true,
  ranger: true,
  raider: true,
  paladin: true,
  pulse_artillery: true,
  aegis_cruiser: true,
  tribesman: true,
  hunter: true,
  hoplite: true,
  bowman: true,
  chariot: true,
  ram: true,
  ballista: true,
  canoe: true,
  trireme: true,
  tribal_rider: true,
  wyrm: false, // monster: never realm-tinted
  sky_drake: false,
  star_wyrm: false,
  earth_titan: false,
  iron_colossus: false,
  crystal_titan: false,
  leviathan: false,
  abyssal_kraken: false,
  void_kraken: false,
  shaman: true,
  oracle: true,
  technomancer: true,
  astral_sage: true,
  interceptor: true,
  celestial: true,
  starbow: true,
  pegasus: true,
  solar_cannon: true,
  dreadnought: true,
  train_cab: true,
  emu_cab: true,
  emu_car: true,
  freight_loco: true,
  tank_car: true,
  hopper_car: true,
  bus_trailer: true,
  subway_cab: true,
  subway_car: true,
  // [feat-budget-emergency]
  repair_crew: false,
  // [/feat-budget-emergency]
  hearse: false,
  dump_truck: false,
  dump_truck_loaded: false,
  school_bus: false,
};

/** Whether an archetype uses per-instance `aSwing` limb animation in the vertex shader. */
export const ARCHETYPE_ANIMATED: Record<ArchetypeId, boolean> = {
  sedan: false,
  taxi: false,
  van: false,
  delivery_van: false,
  truck: false,
  bus: false,
  fire_engine: false,
  police_car: false,
  police_car_code3: false,
  medic_cart: false,
  sanitation_truck: false,
  cart: false,
  tram: false,
  train_loco: false,
  train_coach: false,
  freight_car: false,
  ferry: false,
  cargo_ship: false,
  boat: false,
  airship: false,
  pedestrian: true,
  commuter: true,
  worker: true,
  scholar: true,
  priest: true,
  soldier: true,
  archer: true,
  mage: true,
  cavalry: true,
  avatar: true,
  siege: true, // counterweight pendulum (AD8)
  parade_float: false,
  pride_float: false,
  pride_float_trans: false,
  pride_banner: false,
  wildlife: true,
  warship: true, // sails, oars, pennant (AD8)
  dragon: true,
  behemoth: true,
  kraken: true,
  vanguard: true,
  marksman: true,
  sapper: true,
  ranger: true,
  raider: true,
  paladin: true,
  pulse_artillery: false, // static, like the solar cannon
  aegis_cruiser: true,
  tribesman: true,
  hunter: true,
  hoplite: true,
  bowman: true,
  chariot: true,
  ram: true,
  ballista: false, // static (no moving parts)
  canoe: true,
  trireme: true,
  tribal_rider: true,
  wyrm: true,
  sky_drake: true,
  star_wyrm: true,
  earth_titan: true,
  iron_colossus: true,
  crystal_titan: true,
  leviathan: true,
  abyssal_kraken: true,
  void_kraken: true,
  shaman: true,
  oracle: true,
  technomancer: true,
  astral_sage: true,
  interceptor: true,
  celestial: true,
  starbow: true,
  pegasus: true,
  solar_cannon: false, // static, like the cannon
  dreadnought: true,
  train_cab: false,
  emu_cab: false,
  emu_car: false,
  freight_loco: false,
  tank_car: false,
  hopper_car: false,
  bus_trailer: false,
  subway_cab: false,
  subway_car: false,
  // [feat-budget-emergency]
  repair_crew: false,
  // [/feat-budget-emergency]
  hearse: false,
  dump_truck: false,
  dump_truck_loaded: false,
  school_bus: false,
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

/** Where one vehicle of a transit or aerial line is: world position and unit heading (Ride, render/lineRide.ts). */
export interface LinePose {
  x: number;
  y: number;
  z: number;
  hx: number;
  hz: number;
}

export interface DynamicEmitter {
  /** Submit a vehicle/vessel/airship/pedestrian instance for this frame. */
  emitVehicle(
    id: ArchetypeId,
    x: number,
    y: number,
    z: number,
    dx: number,
    dy: number,
    dz: number,
    tintHex: number,
    scale?: number,
    swing?: number
  ): void;
  /** Submit a V-wake behind a moving water vessel. */
  emitWake(x: number, z: number, dx: number, dz: number, length: number, width: number, intensity?: number, y?: number): void;
  /** Begin a curved night light trail (only active when nightFactor > 0.15). */
  emitTrailFromPoints(pts: Float32Array, count: number, r: number, g: number, b: number, width?: number): void;
  /** Submit a small glowing light dot (brake/turn/head light) with HDR colour and diameter `size`. */
  emitLight(x: number, y: number, z: number, r: number, g: number, b: number, size: number): void;
  /** Submit the light a road vehicle throws on the street at night; `nose` = extra length ahead of a sedan's. */
  emitHeadlightPool?(x: number, y: number, z: number, dx: number, dy: number, dz: number, nose: number): void;
  /** Submit a pulsing colored strobe splash under a responding emergency vehicle at night. */
  emitEmergencyStrobePool?(x: number, y: number, z: number, dx: number, dy: number, dz: number, r: number, g: number, b: number): void;
  /** Submit a wet-asphalt red/amber/green traffic-signal reflection puddle beneath an active signal head. */
  emitSignalReflection?(x: number, y: number, z: number, dx: number, dz: number, r: number, g: number, b: number, dy?: number): void;
  /** Submit a grounded soft contact shadow ellipse under a moving unit. */
  emitContactShadow?(x: number, y: number, z: number, dx: number, dy: number, dz: number, w: number, l: number, alpha?: number): void;
}
