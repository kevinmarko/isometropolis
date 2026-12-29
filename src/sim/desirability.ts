/**
 * Lot desirability: how much the market wants to build on a zoned lot, per zone type.
 *
 * Zoning says what is *allowed* (the painted density is a ceiling); desirability decides what actually gets built
 * there. Each zone weighs the city around the lot differently:
 *
 *  - Residential wants valuable, clean, quiet, safe land within commuting distance of jobs, covered by hospitals,
 *    police, fire and schools, with transit.
 *  - Commercial wants customers (residents) nearby, foot traffic from transit, land value, and low crime.
 *  - Industrial wants freight access (highways, rail, ports, depots), a workforce within reach, and cheap land.
 *    It does not mind pollution.
 *
 * Every zone also feels the city-wide RCI demand: a booming market builds bigger, a slack one builds smaller.
 *
 * The score is 0..100. It maps to the tallest tier the market supports (DESIRABILITY_TIER_2 / _3) and, with a
 * margin of hysteresis (DESIRABILITY_DECLINE_MARGIN), to when an existing building is too big for its spot and
 * declines one tier. Every factor is reported with its points so the inspector can explain a lot.
 *
 * Roads only matter here for what they really do: land value / pollution / noise around them (already folded into
 * those tile fields by citySystems) and freight access for industry. A road's style no longer decides a building.
 *
 * Access figures (jobs, customers, workers, freight) come from summed-area tables over the whole map, rebuilt at
 * most once per sim tick (keyed by `ctx.tiles` and `ctx.totalTicks`). No tile fields and no save format change.
 */
import { MAP_SIZE } from '../types.ts';
import type { RciDemand, StructureType, Tile, WorldContext, ZoneDensity } from '../types.ts';
import {
  getFixedMultiTileDims,
  getMultiTileSize,
  getStructureDensityTier,
  getStructureZoneCategory,
  isHighwayTile,
  isMegaWonder,
  isMultiTile,
  isMultiTile2x2,
  isMultiTilePrimary,
  lotAreaRatio,
  STRUCTURE_DEFS,
} from './constants.ts';
import { campusOfficeDesirabilityPct } from './campusSynergy.ts';
import { jobsProvidedBy } from './citySystems.ts';
import { encampmentDesirabilityPenalty } from './homelessness.ts';
import { getTileTelecomSignal } from './telecom.ts';
import { seaLevelDesirabilityPenalty } from './seaLevel.ts';
import { isCrisisEnabled } from './crisisSettings.ts';
import { getServiceStrength, tileHousingCapacity } from './serviceCapacity.ts';
import { VACANCY_MIN_TICKS, isVacant } from './vacancy.ts';

export type DevZone = 'residential' | 'commercial' | 'industrial' | 'mixed';

/** Minimum score for a tier-II building. */
export const DESIRABILITY_TIER_2 = 40;
/** Minimum score for a tier-III building. */
export const DESIRABILITY_TIER_3 = 60;
/** An existing tier-II building declines only once its score sits this far below the minimum for its own tier. */
export const DESIRABILITY_DECLINE_MARGIN = 12;
/**
 * Large tier-III skyscrapers have strong built-in protection: they stay standing through ordinary market dips
 * and only decline once desirability collapses this far below tier III's minimum (score < 24).
 */
export const DESIRABILITY_SKYSCRAPER_DECLINE_MARGIN = 36;
/** Catastrophic desirability collapse below which even a skyscraper in a firm market can no longer hold on. */
export const DESIRABILITY_SKYSCRAPER_CATASTROPHIC_FLOOR = 15;

/** Commute / catchment radii (Chebyshev, tiles) and the access saturation constants. */
export const ACCESS_TUNING = {
  jobRadius: 10,
  jobHalf: 40,
  customerRadius: 8,
  customerHalf: 60,
  workerRadius: 18,
  workerHalf: 80,
  freightRadius: 7,
  freightHalf: 4,
  /** Parks, biodomes and hospitals within this many tiles make a home lot more attractive. */
  amenityRadius: 6,
  amenityHalf: 2.5,
};

/** Pull a park, biodome or hospital adds to the homes around it (summed within `amenityRadius`). */
const AMENITY_W: Partial<Record<StructureType, number>> = {
  park: 1,
  campsite: 1.5,
  naturist_camp: 1,
  beach_resort: 3,
  zoo: 3,
  theme_park_gate: 2.5,
  roller_coaster: 2.5,
  ferris_wheel: 2.5,
  water_park: 2.5,
  theme_plaza: 2,
  botanical_dome: 3,
  botanical_conservatory: 3,
  world_tree_sanctum: 3,
  hospital: 1.5,
  neighborhood_clinic: 1.0,
  medical_research_center: 2.5,
  thermal_spa: 2.0,
  aquatics_center: 2.5,
  public_bathhouse: 1.5,
  cinema: 1.5,
  hilltop_observatory: 1.5,
  ski_resort: 2.0,
  orchard: 1.0,
  vineyard: 1.0,
};

/** Freight weight a tile adds within `freightRadius`. */
const FREIGHT_W: Partial<Record<StructureType, number>> = {
  cargo_seaport: 6,
  rail_transfer_yard: 5,
  freight_depot: 4,
  cargo_quay: 4,
  train_station: 3,
  dock: 3,
  logistics_hub: 3,
  highway_ramp: 2,
  highway_interchange: 2,
  warehouse: 1.5,
  rail_track: 0.6,
  rail_bridge: 0.6,
};

export interface DesirabilityFactor {
  key: string;
  label: string;
  /** Signed contribution to the score. */
  points: number;
}

export interface DesirabilityInputs {
  landValue: number;
  pollution: number;
  noise: number;
  crime: number;
  blight: number;
  transit: number;
  education: number;
  health: number;
  police: number;
  fire: number;
  /** 0..100 saturating access to jobs / residents (as customers) / residents (as workers) / freight. */
  jobAccess: number;
  customerAccess: number;
  workerAccess: number;
  freightAccess: number;
  /** City-wide demand 0..100 for this zone (50 when unknown). */
  demand: number;
  /** Commercial lots near a Tier III campus University: percent boost to the score (campusSynergy.ts). */
  campusOfficePct?: number;
  /** True for commercial lots inside a pedestrian-only core district (+12 foot-traffic desirability). */
  pedestrianCore?: boolean;
  /** 0..100 saturating pull of parks, biodomes and hospitals within walking distance (residential lots). */
  amenity?: number;
  /** City mood 0..100 from sim/happiness.ts (absent until the first mood reading); nudges residential demand. */
  mood?: number;
  /** City-wide road load 0..100 (average traffic); feeds the "crowded" push in sim/densityDemand.ts. */
  traffic?: number;
  /** Local penalty from nearby informal homeless encampments (0 or 6). */
  encampmentPenalty?: number;
  /** Local penalty from unprotected coastal sea level rise (0, 4, or 8). */
  seaLevelPenalty?: number;
  /** True on high-tech industrial/office lots where high land value should not penalize Tier-3 growth. */
  techIndustrial?: boolean;
  /** Local telecom/broadband signal 0..100 (positive boost only for offices/tech; zero penalty when absent). */
  telecomSignal?: number;
}

export interface Desirability {
  zone: DevZone;
  /** 0..100. */
  score: number;
  /** Tallest tier the market supports at this score (before the painted ceiling and utilities). */
  tier: ZoneDensity;
  factors: DesirabilityFactor[];
  inputs: DesirabilityInputs;
}

// ---------------------------------------------------------------------------------------------------------------
// Access grids (summed-area tables)

const SAT_W = MAP_SIZE + 1;

/** A finished, owned structure that serves the whole city as a venue (stadium, museum, library, club...). */
export interface VenueSite {
  x: number;
  y: number;
  w: number;
  h: number;
  structure: string;
  civId: number;
  level: number;
}

/** Structures `getVenueSites` reports. Plain strings so names another agent is still adding need no type change. */
const VENUE_STRUCTURES: ReadonlySet<string> = new Set([
  'stadium',
  'arena',
  'opera_house',
  'amphitheater',
  'museum',
  'art_museum',
  'natural_history_museum',
  'library',
  'nightclub',
  'cabaret_theater',
  'casino',
  // The rest of the nightlife quarter and the civic culture buildings also lift the mood (sim/happiness.ts).
  'jazz_club',
  'izakaya_alley',
  'rooftop_bar',
  'karaoke_tower',
  'night_market',
  'neon_casino',
  'pool_hall',
  'card_room',
  'gay_bar',
  'cathedral',
  'university',
  'botanical_dome',
  'park',
  'campsite',
  'naturist_camp',
  'beach_resort',
  'zoo',
  'theme_park_gate',
  'roller_coaster',
  'ferris_wheel',
  'water_park',
  'theme_plaza',
  'taproom',
  'cocktail_bar',
  'bistro',
  'cinema',
  'aquatics_center',
  'public_bathhouse',
  'botanical_conservatory',
  'ski_resort',
  'thermal_spa',
  'hilltop_observatory',
  'convention_center',
]);

interface AccessGrids {
  tiles: Tile[][] | null;
  tick: number;
  jobs: Float64Array;
  housing: Float64Array;
  freight: Float64Array;
  /** Homes (house, townhouse, villa, apartment) by density tier, footprint-weighted. */
  tier1: Float32Array;
  tier2: Float32Array;
  tier3: Float32Array;
  amenity: Float32Array;
  venues: VenueSite[];
}

const GRIDS: AccessGrids = {
  tiles: null,
  tick: Number.NaN,
  jobs: new Float64Array(SAT_W * SAT_W),
  housing: new Float64Array(SAT_W * SAT_W),
  freight: new Float64Array(SAT_W * SAT_W),
  tier1: new Float32Array(SAT_W * SAT_W),
  tier2: new Float32Array(SAT_W * SAT_W),
  tier3: new Float32Array(SAT_W * SAT_W),
  amenity: new Float32Array(SAT_W * SAT_W),
  venues: [],
};

/** Forget the cached access grids (tests that edit tiles within one tick). */
export function invalidateDesirabilityCache(): void {
  GRIDS.tiles = null;
}

function buildSat(sat: Float64Array | Float32Array): void {
  for (let y = 1; y <= MAP_SIZE; y++) {
    let rowSum = 0;
    const base = y * SAT_W;
    const prev = (y - 1) * SAT_W;
    for (let x = 1; x <= MAP_SIZE; x++) {
      rowSum += sat[base + x];
      sat[base + x] = rowSum + sat[prev + x];
    }
  }
}

function ensureGrids(ctx: WorldContext): AccessGrids {
  const tick = typeof ctx.totalTicks === 'number' ? ctx.totalTicks : Number.NaN;
  // NaN never equals itself, so contexts without a tick counter rebuild on every call (tests, tools).
  if (GRIDS.tiles === ctx.tiles && GRIDS.tick === tick) return GRIDS;
  const { jobs, housing, freight, tier1, tier2, tier3, amenity, venues } = GRIDS;
  jobs.fill(0);
  housing.fill(0);
  freight.fill(0);
  tier1.fill(0);
  tier2.fill(0);
  tier3.fill(0);
  amenity.fill(0);
  venues.length = 0;
  const tiles = ctx.tiles;
  const rows = Math.min(MAP_SIZE, tiles.length);
  for (let y = 0; y < rows; y++) {
    const row = tiles[y];
    const cols = Math.min(MAP_SIZE, row.length);
    for (let x = 0; x < cols; x++) {
      const t = row[x];
      const st = t.structure;
      if (st === 'none' || st === 'ruins') continue;
      const idx = (y + 1) * SAT_W + (x + 1);
      const fw = FREIGHT_W[st];
      if (fw !== undefined) freight[idx] += fw;
      else if (isHighwayTile(t)) freight[idx] += 1.2;
      else if (st === 'road' && t.roadStyle === 'avenue_4lane') freight[idx] += 0.35;
      else if (st === 'road') freight[idx] += 0.025;
      if (t.ownerCivId === null || t.buildProgress < 100) continue;
      if (isMultiTile(t) && !isMultiTilePrimary(t)) continue;
      const { w, h } = getMultiTileSize(t);
      const area = w * h;
      const ratio = lotAreaRatio(st, w, h);
      const footprintMult = ratio <= 1 ? 1 : ratio * (ratio >= 16 ? 1.25 : ratio >= 9 ? 1.18 : 1.1);
      // A closed business employs nobody, so it adds nothing to the jobs a home can reach.
      const j = isVacant(t) ? 0 : jobsProvidedBy(st, t.level);
      if (j > 0) jobs[idx] += j * footprintMult;
      const hc = tileHousingCapacity(t);
      if (hc > 0) {
        const scaleHousingByArea =
          area > 1 &&
          st !== 'campus_dorm' &&
          !isMultiTile2x2(st) &&
          getFixedMultiTileDims(st) === null &&
          !isMegaWonder(st);
        housing[idx] += scaleHousingByArea ? hc * area : hc;
      }
      const aw = AMENITY_W[st];
      if (aw !== undefined) amenity[idx] += aw;
      recordTierAndVenue(GRIDS, t, st, idx, w, h);
    }
  }
  buildSat(jobs);
  buildSat(housing);
  buildSat(freight);
  buildSat(tier1);
  buildSat(tier2);
  buildSat(tier3);
  buildSat(amenity);
  GRIDS.tiles = ctx.tiles;
  GRIDS.tick = tick;
  return GRIDS;
}

/** Density tier (1..3) of each structure a zone can grow, 0 for everything else; built once on first use. */
let ZONED_TIER: Map<string, number> | null = null;
function zonedTierOf(st: StructureType): number {
  if (!ZONED_TIER) {
    ZONED_TIER = new Map();
    for (const name of Object.keys(STRUCTURE_DEFS)) {
      const key = name as StructureType;
      if (getStructureZoneCategory(key) !== 'none') ZONED_TIER.set(name, getStructureDensityTier(key));
    }
  }
  return ZONED_TIER.get(st) ?? 0;
}

/** Tier mix and venue bookkeeping for one finished, owned building (called from the grid pass). */
function recordTierAndVenue(g: AccessGrids, t: Tile, st: StructureType, idx: number, w: number, h: number): void {
  const tier = zonedTierOf(st);
  const cat = getStructureZoneCategory(st);
  if (tier > 0 && (cat === 'residential' || cat === 'mixed')) {
    const grid = tier === 3 ? g.tier3 : tier === 2 ? g.tier2 : g.tier1;
    grid[idx] += w * h;
  }
  if (VENUE_STRUCTURES.has(st)) {
    g.venues.push({ x: t.x, y: t.y, w, h, structure: st, civId: t.ownerCivId as number, level: t.level });
  }
}

/** Finished venues (and parks) in the whole map, from the per-tick grid pass. Treat as read-only. */
export function getVenueSites(ctx: WorldContext): readonly VenueSite[] {
  return ensureGrids(ctx).venues;
}

/** Housing capacity within `r` tiles (Chebyshev) of a tile, from the per-tick grid (all owners). */
export function housingAround(ctx: WorldContext, x: number, y: number, r: number): number {
  return boxSum(ensureGrids(ctx).housing, x, y, r);
}

/** Footprint-weighted counts of tier I / II / III homes within `r` tiles (Chebyshev) of a tile. */
export function tierMixAround(ctx: WorldContext, x: number, y: number, r: number): [number, number, number] {
  const g = ensureGrids(ctx);
  return [boxSum(g.tier1, x, y, r), boxSum(g.tier2, x, y, r), boxSum(g.tier3, x, y, r)];
}

function boxSum(sat: Float64Array | Float32Array, x: number, y: number, r: number): number {
  const x0 = Math.max(0, x - r);
  const y0 = Math.max(0, y - r);
  const x1 = Math.min(MAP_SIZE, x + r + 1);
  const y1 = Math.min(MAP_SIZE, y + r + 1);
  return sat[y1 * SAT_W + x1] - sat[y0 * SAT_W + x1] - sat[y1 * SAT_W + x0] + sat[y0 * SAT_W + x0];
}

/** Saturating 0..100 curve: `half` units give ~63. */
function saturate(v: number, half: number): number {
  return v <= 0 ? 0 : Math.round(100 * (1 - Math.exp(-v / half)));
}

// ---------------------------------------------------------------------------------------------------------------
// Demand memo (so the inspector can show the same demand the zoning pass used without re-evaluating the city)

const LAST_DEMAND = new WeakMap<Tile[][], Map<number, RciDemand>>();
const LAST_TONE = new WeakMap<Tile[][], Map<number, { mood: number; traffic: number }>>();

/** Recorded by sim/happiness.ts each tick: the city's mood and road load, for the zoning decisions. */
export function noteCivTone(ctx: WorldContext, civId: number, mood: number, traffic: number): void {
  let m = LAST_TONE.get(ctx.tiles);
  if (!m) LAST_TONE.set(ctx.tiles, (m = new Map()));
  m.set(civId, { mood, traffic });
}

export function getLastCivTone(ctx: WorldContext, civId: number | null): { mood: number; traffic: number } | undefined {
  if (civId === null) return undefined;
  return LAST_TONE.get(ctx.tiles)?.get(civId);
}

/** Recorded by the zoning pass each tick. */
export function noteCivDemand(ctx: WorldContext, civId: number, demand: RciDemand): void {
  let m = LAST_DEMAND.get(ctx.tiles);
  if (!m) LAST_DEMAND.set(ctx.tiles, (m = new Map()));
  m.set(civId, { residential: demand.residential, commercial: demand.commercial, industrial: demand.industrial });
}

export function getLastCivDemand(ctx: WorldContext, civId: number | null): RciDemand | undefined {
  if (civId === null) return undefined;
  return LAST_DEMAND.get(ctx.tiles)?.get(civId);
}

// ---------------------------------------------------------------------------------------------------------------
// Scoring

export function readDesirabilityInputs(ctx: WorldContext, t: Tile, zone: DevZone, demand?: RciDemand): DesirabilityInputs {
  const g = ensureGrids(ctx);
  const { x, y } = t;
  const A = ACCESS_TUNING;
  const d = demand ?? getLastCivDemand(ctx, t.ownerCivId);
  const tone = getLastCivTone(ctx, t.ownerCivId);
  const hasResInputs = zone === 'residential' || zone === 'mixed';
  const hasComInputs = zone === 'commercial' || zone === 'mixed';
  const zoneDemand = !d
    ? 50
    : zone === 'mixed'
      ? Math.round(Math.max(d.residential, d.commercial) * 0.6 + Math.min(d.residential, d.commercial) * 0.4)
      : d[zone];
  return {
    landValue: t.landValue ?? 40,
    pollution: t.pollution ?? 0,
    noise: t.noiseLevel ?? 0,
    crime: t.crimeRisk ?? 0,
    blight: t.blightLevel ?? 0,
    transit: t.transitCoverage ?? 0,
    education: hasResInputs ? (t.educationAccess ?? 0) : 0,
    health: hasResInputs ? getServiceStrength(ctx, 'health', x, y) : 0,
    police: getServiceStrength(ctx, 'police', x, y),
    fire: getServiceStrength(ctx, 'fire', x, y),
    jobAccess: saturate(boxSum(g.jobs, x, y, A.jobRadius), A.jobHalf),
    customerAccess: saturate(boxSum(g.housing, x, y, A.customerRadius), A.customerHalf),
    workerAccess: saturate(boxSum(g.housing, x, y, A.workerRadius), A.workerHalf),
    freightAccess: saturate(boxSum(g.freight, x, y, A.freightRadius), A.freightHalf),
    ...(hasResInputs ? { amenity: saturate(boxSum(g.amenity, x, y, A.amenityRadius), A.amenityHalf) } : null),
    ...(hasResInputs ? { encampmentPenalty: encampmentDesirabilityPenalty(ctx.tiles, x, y) } : null),
    ...(hasResInputs
      ? {
          seaLevelPenalty: isCrisisEnabled(ctx, 'disasters')
            ? seaLevelDesirabilityPenalty(ctx.tiles, t, ctx.seaLevelCm ?? 0)
            : 0,
        }
      : null),
    demand: zoneDemand,
    ...(tone ? { mood: tone.mood, traffic: tone.traffic } : null),
    ...(hasComInputs ? campusOfficeInput(ctx.tiles, t) : null),
    ...(hasComInputs &&
    t.districtId != null &&
    ctx.districts?.some((item) => item.id === t.districtId && item.policies.pedestrianCore)
      ? { pedestrianCore: true }
      : null),
    ...(zone === 'industrial' && isTechIndustrialLot(ctx, t) ? { techIndustrial: true } : null),
    ...(zone === 'commercial' || zone === 'mixed' || isTechIndustrialLot(ctx, t)
      ? { telecomSignal: getTileTelecomSignal(ctx, x, y) }
      : null),
  };
}

function isTechIndustrialLot(ctx: WorldContext, t: Tile): boolean {
  const st = t.structure;
  if (
    st === 'office_tower' ||
    st === 'data_center' ||
    st === 'business_park' ||
    st === 'semiconductor_fab' ||
    st === 'pharma_lab' ||
    st === 'electronics_plant'
  ) {
    return true;
  }
  if (t.districtId != null && ctx.districts) {
    const d = ctx.districts.find((item) => item.id === t.districtId);
    if (d?.specialization === 'tech_office' || d?.specialization === 'financial_district') {
      return true;
    }
  }
  return false;
}

function campusOfficeInput(tiles: Tile[][], t: Tile): { campusOfficePct?: number } {
  const pct = campusOfficeDesirabilityPct(tiles, t.x, t.y, t.ownerCivId);
  return pct > 0 ? { campusOfficePct: pct } : {};
}

function tierForScore(score: number): ZoneDensity {
  return score >= DESIRABILITY_TIER_3 ? 3 : score >= DESIRABILITY_TIER_2 ? 2 : 1;
}

/** Minimum score a building of `tier` needs to be built. */
export function minScoreForTier(tier: ZoneDensity): number {
  return tier === 3 ? DESIRABILITY_TIER_3 : tier === 2 ? DESIRABILITY_TIER_2 : 0;
}

/** Pure scoring from already-read inputs (exported for tests). */
export function scoreDesirability(zone: DevZone, i: DesirabilityInputs): Desirability {
  const f: DesirabilityFactor[] = [];
  const add = (key: string, label: string, points: number): void => {
    const p = Math.round(points * 10) / 10;
    if (p !== 0) f.push({ key, label, points: p });
  };
  let base: number;
  if (zone === 'residential') {
    base = 35;
    add('landValue', 'Land value', (i.landValue - 45) * 0.55);
    add('pollution', 'Pollution', -i.pollution * 0.5);
    add('noise', 'Noise', -i.noise * 0.15);
    add('crime', 'Crime', -i.crime * 0.2);
    add('blight', 'Blight', -i.blight * 0.25);
    add('jobs', 'Jobs within commute', (i.jobAccess - 40) * 0.25);
    add('health', 'Hospital coverage', i.health * 0.07);
    add('police', 'Police coverage', i.police * 0.05);
    add('fire', 'Fire coverage', i.fire * 0.03);
    add('schools', 'Schools', i.education * 0.06);
    add('transit', 'Transit', i.transit * 0.08);
    add('amenity', 'Parks & hospital nearby', (i.amenity ?? 0) * 0.07);
    if (i.encampmentPenalty) add('encampment', 'Nearby homeless camp', -i.encampmentPenalty);
    if (i.seaLevelPenalty) add('seaLevel', 'Rising sea tide risk', -i.seaLevelPenalty);
    // A miserable city repels newcomers and a happy one draws them (sim/happiness.ts); a small swing only.
    if (i.mood !== undefined) add('mood', 'City mood', Math.max(-5, Math.min(5, (i.mood - 50) * 0.1)));
  } else if (zone === 'commercial') {
    base = 35;
    add('landValue', 'Land value', (i.landValue - 45) * 0.4);
    add('customers', 'Customers nearby', (i.customerAccess - 40) * 0.3);
    add('transit', 'Transit foot traffic', i.transit * 0.1);
    add('police', 'Police coverage', i.police * 0.04);
    add('crime', 'Crime', -i.crime * 0.25);
    add('pollution', 'Pollution', -i.pollution * 0.15);
    add('blight', 'Blight', -i.blight * 0.25);
    if (i.pedestrianCore) add('pedestrianCore', 'Pedestrian-only core foot traffic', 12);
    if ((i.telecomSignal ?? 0) >= 35) {
      add('telecom', 'Broadband & wireless signal', Math.min(12, Math.round((i.telecomSignal! / 100) * 12)));
    }
  } else if (zone === 'mixed') {
    // Blend ~55% Residential livability + ~45% Commercial vitality; heavy smog penalizes residents strongly.
    base = 35;
    add('landValue', 'Land value', (i.landValue - 45) * (0.55 * 0.55 + 0.45 * 0.4));
    add('pollution', 'Pollution & industrial smog', -i.pollution * (0.55 * 0.5 + 0.45 * 0.15));
    add('noise', 'Noise', -i.noise * (0.55 * 0.15));
    add('crime', 'Crime', -i.crime * (0.55 * 0.2 + 0.45 * 0.25));
    add('blight', 'Blight', -i.blight * 0.25);
    add('jobs', 'Jobs within commute', (i.jobAccess - 40) * (0.55 * 0.25));
    add('customers', 'Customers nearby', (i.customerAccess - 40) * (0.45 * 0.3));
    add('health', 'Hospital coverage', i.health * (0.55 * 0.07));
    add('police', 'Police coverage', i.police * (0.55 * 0.05 + 0.45 * 0.04));
    add('fire', 'Fire coverage', i.fire * (0.55 * 0.03));
    add('schools', 'Schools', i.education * (0.55 * 0.06));
    add('transit', 'Transit & foot traffic', i.transit * (0.55 * 0.08 + 0.45 * 0.1));
    add('amenity', 'Parks & hospital nearby', (i.amenity ?? 0) * (0.55 * 0.07));
    if (i.pedestrianCore) add('pedestrianCore', 'Pedestrian-only core foot traffic', 12 * 0.45);
    if ((i.telecomSignal ?? 0) >= 35) {
      add('telecom', 'Broadband & wireless signal', Math.min(12, Math.round((i.telecomSignal! / 100) * 12)) * 0.45);
    }
    if (i.encampmentPenalty) add('encampment', 'Nearby homeless camp', -i.encampmentPenalty * 0.55);
    if (i.seaLevelPenalty) add('seaLevel', 'Rising sea tide risk', -i.seaLevelPenalty * 0.55);
    if (i.mood !== undefined) add('mood', 'City mood', Math.max(-5, Math.min(5, (i.mood - 50) * 0.1)) * 0.55);
  } else {
    base = 40;
    add('freight', 'Freight access', (i.freightAccess - 30) * 0.25);
    add('workers', 'Workers nearby', (i.workerAccess - 40) * 0.25);
    if (i.techIndustrial) {
      add('transit', 'Transit', i.transit * 0.1);
      if ((i.telecomSignal ?? 0) >= 35) {
        add('telecom', 'Fiber & wireless bandwidth', Math.min(12, Math.round((i.telecomSignal! / 100) * 12)));
      }
    } else {
      add('landCost', 'Land cost', -Math.max(0, i.landValue - 55) * 0.4);
    }
    add('fire', 'Fire coverage', i.fire * 0.05);
    add('crime', 'Crime', -i.crime * 0.06);
    add('blight', 'Blight', -i.blight * 0.1);
  }
  add('demand', 'City demand', (i.demand - 50) * 0.2);
  let score = base;
  for (const x of f) score += x.points;
  if ((zone === 'commercial' || zone === 'mixed') && (i.campusOfficePct ?? 0) > 0) {
    // Tier III campus research spillover: office-type lots near the University are in demand
    const scale = zone === 'mixed' ? 0.45 : 1;
    const pts = Math.round(score * (i.campusOfficePct! / 100) * scale * 10) / 10;
    if (pts !== 0) {
      f.push({ key: 'campus', label: 'Campus research spillover', points: pts });
      score += pts;
    }
  }
  score = Math.max(0, Math.min(100, Math.round(score)));
  f.sort((a, b) => Math.abs(b.points) - Math.abs(a.points));
  return { zone, score, tier: tierForScore(score), factors: f, inputs: i };
}

export function computeDesirability(ctx: WorldContext, t: Tile, zone: DevZone, demand?: RciDemand): Desirability {
  return scoreDesirability(zone, readDesirabilityInputs(ctx, t, zone, demand));
}

/**
 * City-wide demand (0..100, 50 = balanced) at or above which nothing in that zone declines: while people still
 * want more homes / shops / jobs than exist, even a mediocre lot stays occupied. Abandonment needs both a poor
 * location *and* a soft market.
 */
export const DESIRABILITY_DECLINE_DEMAND_CEILING = 50;

/**
 * Stricter city-wide demand ceiling for tier-III skyscrapers: towers only shrink when city demand has gone
 * genuinely weak (< 35), unless the lot suffers catastrophic collapse (< DESIRABILITY_SKYSCRAPER_CATASTROPHIC_FLOOR).
 */
export const DESIRABILITY_SKYSCRAPER_DECLINE_DEMAND_CEILING = 35;

/**
 * Pace years after construction during which a building never declines: owners hold on to a new investment, so a
 * lot does not build and then shrink straight away. Buildings with no recorded `builtYear` (older saves) count as old.
 */
export const DESIRABILITY_DECLINE_GRACE_YEARS = 1;

/** Built-in post-construction grace (pace years) protecting tier-III skyscrapers from market decline. */
export const DESIRABILITY_SKYSCRAPER_GRACE_YEARS = 3;

/** Built-in post-construction grace (pace years) protecting standing buildings from automatic same-zone upgrades. */
export const REDEV_UPGRADE_GRACE_YEARS = 1;

/** Desirability score below which an existing building of `curTier` is considered unsustainable. */
export function declineScoreThreshold(curTier: ZoneDensity): number {
  if (curTier <= 1) return 0;
  if (curTier === 3) return Math.max(0, DESIRABILITY_TIER_3 - DESIRABILITY_SKYSCRAPER_DECLINE_MARGIN);
  return Math.max(0, DESIRABILITY_TIER_2 - DESIRABILITY_DECLINE_MARGIN);
}

/** City-wide zone demand ceiling below which decline may occur for `curTier`. */
export function declineDemandCeiling(curTier: ZoneDensity): number {
  return curTier >= 3 ? DESIRABILITY_SKYSCRAPER_DECLINE_DEMAND_CEILING : DESIRABILITY_DECLINE_DEMAND_CEILING;
}

/** True while `t` is inside its post-construction decline grace period (longer for tier-III skyscrapers). */
export function isInDeclineGrace(t: Tile, paceYear: number, curTier: ZoneDensity = 1): boolean {
  if (t.builtYear === undefined || !Number.isFinite(t.builtYear) || !Number.isFinite(paceYear)) return false;
  const grace = curTier >= 3 ? DESIRABILITY_SKYSCRAPER_GRACE_YEARS : DESIRABILITY_DECLINE_GRACE_YEARS;
  return paceYear - t.builtYear < grace;
}

/** True while `t` is inside its built-in post-construction protection against automatic same-zone upgrades. */
export function isInUpgradeGrace(t: Tile, paceYear: number): boolean {
  if (t.builtYear === undefined || !Number.isFinite(t.builtYear) || !Number.isFinite(paceYear)) return false;
  return paceYear - t.builtYear < REDEV_UPGRADE_GRACE_YEARS;
}

/**
 * True when an existing building of `curTier` has fallen far enough below its tier's minimum that the market
 * no longer sustains it (the hysteresis margin keeps buildings from flickering between tiers). Tier-III
 * skyscrapers carry built-in protection and only decline under severe desirability collapse. Pass the zone's
 * city-wide `demand` to also require a soft market.
 */
export function shouldDecline(score: number, curTier: ZoneDensity, demand?: number): boolean {
  if (curTier <= 1) return false;
  const threshold = declineScoreThreshold(curTier);
  if (score >= threshold) return false;
  if (curTier >= 3) {
    if (
      demand !== undefined &&
      demand >= DESIRABILITY_SKYSCRAPER_DECLINE_DEMAND_CEILING &&
      score >= DESIRABILITY_SKYSCRAPER_CATASTROPHIC_FLOOR
    ) {
      return false;
    }
    return true;
  }
  if (demand !== undefined && demand >= DESIRABILITY_DECLINE_DEMAND_CEILING) return false;
  return true;
}

// ---------------------------------------------------------------------------------------------------------------
// Business turnover: when a shop or factory closes, and when a closed one may open again.

/**
 * A tier I business has no tier minimum to fall below (its minimum is 0), so it closes below this score instead:
 * a lot that earns almost nothing, with no customers, no land value and crime or smoke on top, cannot keep a shop open.
 */
export const BUSINESS_TIER_1_VIABILITY_FLOOR = 15;

/**
 * Even when the city as a whole still wants more of this kind of building (zone demand at or above
 * DESIRABILITY_DECLINE_DEMAND_CEILING), a business this many points below its closing score shuts anyway: the lot is
 * simply a bad place for it. Within that band a hot market keeps it open.
 */
export const BUSINESS_SEVERE_MARGIN = 10;

/** A commercial lot with fewer customers than this (0..100 access) in reach has no trade to speak of. */
export const BUSINESS_NO_CUSTOMERS = 6;

/**
 * The score below which a business of `tier` is unviable: the tier minimum minus the same 12-point margin that
 * keeps buildings from flickering between tiers (shouldDecline), and never below the tier I floor.
 */
export function businessCloseScore(tier: ZoneDensity): number {
  return Math.max(BUSINESS_TIER_1_VIABILITY_FLOOR, minScoreForTier(tier) - DESIRABILITY_DECLINE_MARGIN);
}

/**
 * The score a closed business of `tier` needs before it may open again: the closing score plus the same margin, so
 * a lot hovering at the line cannot open and close in turn (tier II: 40, tier III: 60, tier I: 27).
 */
export function businessReopenScore(tier: ZoneDensity): number {
  return businessCloseScore(tier) + DESIRABILITY_DECLINE_MARGIN;
}

/**
 * True when a business of `tier` on a lot with this desirability cannot sustain itself: its score is below the closing
 * score and the city's market for this kind of building is soft (zone demand under the decline ceiling), or the score is
 * far below it, or a shop has almost no customers in reach and the market is soft. Desirability alone decides, so this
 * works with every crisis switched off.
 */
export function businessIsUnviable(des: Desirability, tier: ZoneDensity): boolean {
  const close = businessCloseScore(tier);
  const soft = des.inputs.demand < DESIRABILITY_DECLINE_DEMAND_CEILING;
  if (des.score < close - BUSINESS_SEVERE_MARGIN) return true;
  if (!soft) return false;
  if (des.score < close) return true;
  return des.zone === 'commercial' && des.inputs.customerAccess < BUSINESS_NO_CUSTOMERS && des.score < close + 8;
}

/**
 * True when a finished business may be picked for closure: unviable, not Historic, and past its post-construction grace
 * (a lot is never closed within DESIRABILITY_DECLINE_GRACE_YEARS of opening). The caller applies the per-tick budget,
 * the vacancy cap and the hashed roll.
 */
export function shouldCloseBusiness(des: Desirability, tier: ZoneDensity, t: Tile, paceYear: number): boolean {
  if (isVacant(t) || t.historic || isInDeclineGrace(t, paceYear)) return false;
  return businessIsUnviable(des, tier);
}

/** True once a closed business has stood empty for VACANCY_MIN_TICKS and its lot scores above the reopening line. */
export function shouldReopenBusiness(des: Desirability, tier: ZoneDensity, t: Tile, totalTicks: number): boolean {
  return vacantLongEnough(t, totalTicks) && des.score >= businessReopenScore(tier);
}

/** True once a closed building has stood empty for VACANCY_MIN_TICKS ticks (never before, so it cannot flicker). */
export function vacantLongEnough(t: Tile, totalTicks: number): boolean {
  return t.vacantSince !== undefined && totalTicks - t.vacantSince >= VACANCY_MIN_TICKS;
}
