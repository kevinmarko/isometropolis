/**
 * Shared local-frame layout constants for Tourism Gateways (`regional_airport`,
 * `international_airport`, `cruise_terminal`).
 *
 * Consumed by BOTH static 3D building builders (`buildings/tourismTransport.ts`)
 * and dynamic 3D animations (`dynamic/tourismVehicles.ts`, `dynamic/landmarksAnim.ts`)
 * so aircraft runways, ATC radar dishes, windsocks, and cruise berths align
 * pixel-exact across all 4 rotations.
 */

export interface AirportLayoutSpec {
  /** Local v coordinate of active runway centerline (negative = rear of lot). */
  readonly runwayV: number;
  /** Local u half-span of the paved runway. */
  readonly runwayHalfU: number;
  /** Local u half-span of runway width (v extent = runwayV ± runwayHalfW). */
  readonly runwayHalfW: number;
  /** Local y elevation of runway top surface above lot.y0. */
  readonly runwayY: number;
  /** Local v coordinate of parallel apron taxiway centerline. */
  readonly apronV: number;
  /** Local u coordinate of ATC tower radar pedestal. */
  readonly atcU: number;
  /** Local v coordinate of ATC tower radar pedestal. */
  readonly atcV: number;
  /** Local y elevation of ATC radar pedestal top above lot.y0. */
  readonly atcRadarY: number;
  /** Local u coordinate of airfield windsock mast. */
  readonly windsockU: number;
  /** Local v coordinate of airfield windsock mast. */
  readonly windsockV: number;
  /** Local y elevation of windsock top above lot.y0. */
  readonly windsockY: number;
}

/** Fixed 3×2 Regional Airport (hu = 1.5, hv = 1.0 when canonical). */
export const REGIONAL_AIRPORT_LAYOUT: AirportLayoutSpec = {
  runwayV: -0.55,
  runwayHalfU: 1.40,
  runwayHalfW: 0.27,
  runwayY: 0.012,
  apronV: 0.16,
  atcU: 1.05,
  atcV: 0.62,
  atcRadarY: 0.58,
  windsockU: -1.24,
  windsockV: -0.16,
  windsockY: 0.14,
};

/** Fixed 5×3 International Airport (hu = 2.5, hv = 1.5 when canonical). */
export const INTL_AIRPORT_LAYOUT: AirportLayoutSpec = {
  runwayV: -0.88,
  runwayHalfU: 2.38,
  runwayHalfW: 0.34,
  runwayY: 0.012,
  apronV: 0.24,
  atcU: 2.18,
  atcV: 0.25,
  atcRadarY: 0.94,
  windsockU: -2.22,
  windsockV: -0.34,
  windsockY: 0.15,
};

/** Fixed 3×2 Coastal Cruise Terminal (hu = 1.5, hv = 1.0; +v faces open water). */
export const CRUISE_TERMINAL_LAYOUT = {
  /** Outer edge of waterward berth pier when frontIsWater === true (extended into deepwater harbor). */
  pierOuterV: 1.82,
  /** Ideal ship hull centerline v offset outward from terminal center when berthed clear of beach shelf. */
  berthShipV: 2.30,
  /** Clock & observation tower local position. */
  clockTowerU: -1.18,
  clockTowerV: 0.28,
  clockTowerH: 0.58,
} as const;
