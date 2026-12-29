/**
 * District identity: the four newer district specialties (Arts District, Financial District, Historic Waterfront,
 * Night Market) and the numbers behind them. Pure data and small helpers; the sim files call in through a few marked
 * `[feat-district-identity]` lines so the rules stay in one place (docs/features/district-identity.md).
 *
 * Every bonus is modest and every one comes with a cost or a requirement:
 *   Arts District       Age II+   land value +4, tourist Gold from culture venues and cafes, happier culture need;
 *                               a little extra tourism pull (x1.05 heritage multiplier).
 *   Financial District  Age II+   land value +6, Gold from banks and offices, office towers grow on zoned land,
 *                               +2% staffing; costs a busier commute (commute mood down).
 *   Historic Waterfront any Age   land value +3 (+4 within 3 tiles of water), heritage charter built in (old buildings
 *                               become Historic, no teardown), tourism x1.10, more ferry and cruise arrivals,
 *                               tower tiers capped at 2; needs water within 3 tiles of the district.
 *   Night Market        Age II+   evening-shop and nightlife income, entertainment mood up; costs noise and safety
 *                               (air and safety mood down) and land value -2.
 * Nothing here is saved: bonuses are recomputed from the district's `specialization` every pass.
 */
import type { CityDistrict, Civilization, DistrictSpecialization, StructureType, Tile, WorldContext } from '../types.ts';
import type { HappinessNeed } from './happiness.ts';
import { NIGHTLIFE_VENUE_DEFS, isNightlifeVenue } from './nightlife.ts';

export const IDENTITY_SPECS = ['arts_district', 'financial_district', 'historic_waterfront', 'night_market'] as const;
export type IdentitySpec = (typeof IDENTITY_SPECS)[number];

export function isIdentitySpec(spec: DistrictSpecialization | undefined): spec is IdentitySpec {
  return (
    spec === 'arts_district' || spec === 'financial_district' || spec === 'historic_waterfront' || spec === 'night_market'
  );
}

export interface DistrictIdentityDef {
  /** Earliest age (era 1..5) in which the bonuses work, and the specialty can be picked. */
  minEra: number;
  /** Land value added to every tile of the district. */
  landValue: number;
  /** Extra land value on tiles within `waterRadius` of water. */
  waterLandValue: number;
  waterRadius: number;
  /** Added to the district's tourism heritage multiplier. */
  tourismMult: number;
  /** Added to the district's labour staffing multiplier. */
  staffing: number;
  /** One plain line for the picker. */
  oneLine: string;
}

/** [review-fix] Player-facing names (same as DISTRICT_SPEC_DEFS labels; districts.ts imports this file, so no import back). */
const IDENTITY_SPEC_NAME: Record<IdentitySpec, string> = {
  arts_district: 'Arts District',
  financial_district: 'Financial District',
  historic_waterfront: 'Historic Waterfront',
  night_market: 'Night Market',
};

export const DISTRICT_IDENTITY_DEFS: Record<IdentitySpec, DistrictIdentityDef> = {
  arts_district: {
    minEra: 2,
    landValue: 4,
    waterLandValue: 0,
    waterRadius: 0,
    tourismMult: 0.05,
    staffing: 0,
    oneLine:
      'Galleries, theatres and cafes. Needs Age II. Land value +4, tourist Gold from every museum, opera, library and cafe inside, happier culture life, more visitors.',
  },
  financial_district: {
    minEra: 2,
    landValue: 6,
    waterLandValue: 0,
    waterRadius: 0,
    tourismMult: 0,
    staffing: 0.02,
    oneLine:
      'Banks and office towers. Needs Age II. Land value +6, Gold from banks, exchanges and offices, zoned land grows office towers, but the commute gets busier.',
  },
  historic_waterfront: {
    minEra: 1,
    landValue: 3,
    waterLandValue: 4,
    waterRadius: 3,
    tourismMult: 0.07, // [review-fix] was 0.04
    staffing: 0,
    oneLine:
      'Old quays and promenades. Needs water within 3 tiles. Land value +3 (+4 beside the water), built-in heritage charter, more ferry and cruise visitors, towers capped at 2 storeys of zoning.',
  },
  night_market: {
    minEra: 2,
    landValue: -2,
    waterLandValue: 0,
    waterRadius: 0,
    tourismMult: 0,
    staffing: 0,
    oneLine:
      'Street food and lanterns after dark. Needs Age II. Extra evening income from markets, bars and nightlife, happier nights out, but noisier and less safe, land value -2.',
  },
};

/** Roman numerals for the age names in player text. */
const AGE_NAME = ['', 'I', 'II', 'III', 'IV', 'V'];

export function identityActive(spec: DistrictSpecialization | undefined, era: number): boolean {
  return isIdentitySpec(spec) && era >= DISTRICT_IDENTITY_DEFS[spec].minEra;
}

// ---------------------------------------------------------------------------------------------------------------
// Structure classes

const CULTURE_VENUES: ReadonlySet<string> = new Set([
  'museum',
  'art_museum',
  'natural_history_museum',
  'opera_house',
  'library',
  'cathedral',
  'amphitheater',
]);
const EVENING_SHOPS: ReadonlySet<string> = new Set(['market', 'bistro', 'grocer', 'tavern', 'taproom', 'cocktail_bar']);
const GATEWAYS: ReadonlySet<string> = new Set(['ferry_terminal', 'ferry_transit_hub', 'dock', 'cruise_terminal', 'poseidon_harbor']);

const ARTS_GOLD: Readonly<Record<string, number>> = {
  museum: 1.4,
  art_museum: 1.8,
  natural_history_museum: 1.6,
  opera_house: 2.2,
  library: 1.0,
  cathedral: 1.0,
  amphitheater: 1.2,
  bistro: 0.6,
  cocktail_bar: 0.6,
  taproom: 0.5,
  boutique_arcade: 0.8,
  tavern: 0.5,
};
// [review-fix] Financial District Gold cut by a quarter (it beat tech_office on every axis); see the commute / air cost below.
const FINANCE_GOLD: Readonly<Record<string, number>> = {
  bank: 1.5,
  stock_exchange: 3.4,
  office_tower: 2.4,
  business_park: 1.5,
  data_center: 1.2,
  showroom: 0.6,
  department_store: 0.8,
};
// [review-fix] Historic Waterfront was the weakest of the twelve (+6.9 Gold at 48 buildings): Gold up by about 1.8x.
const WATERFRONT_GOLD: Readonly<Record<string, number>> = {
  tavern: 1.3,
  bistro: 1.4,
  market: 1.4,
  grocer: 0.9,
  emporium: 2.2,
  grand_hotel: 2.7,
  boutique_arcade: 1.1,
  museum: 1.4,
};
// [review-fix] Night Market out-earned by Nightlife Quarter (+25 against +49) while paying for noise and safety: Gold up by about 1.7x.
const NIGHT_MARKET_GOLD: Readonly<Record<string, number>> = {
  market: 1.7,
  bistro: 1.4,
  grocer: 1.0,
  tavern: 1.5,
  taproom: 1.5,
  cocktail_bar: 1.5,
};
/** Flat Gold for any real nightlife venue in a Night Market. */
const NIGHT_VENUE_FLAT_GOLD = 1.8;

export function isCultureVenue(st: StructureType): boolean {
  return CULTURE_VENUES.has(st);
}

/** A nightlife venue or an evening shop: what makes a Night Market feel like one. */
export function isNightMarketVenue(st: StructureType): boolean {
  return isNightlifeVenue(st) || EVENING_SHOPS.has(st);
}

export interface IdentityGold {
  /** Added to the civ's specialty-shop Gold pool (civAi `specialtyComGoldBonus`). */
  tourism: number;
  /** Added to the civ's office Gold pool (civAi `techBonus`). */
  office: number;
}
const NO_GOLD: IdentityGold = Object.freeze({ tourism: 0, office: 0 });

/** Gold per building (before the lot-size weight) a building earns by standing in an identity district. */
export function identityStructureGold(spec: DistrictSpecialization | undefined, st: StructureType, era: number): IdentityGold {
  if (!identityActive(spec, era)) return NO_GOLD;
  switch (spec) {
    case 'arts_district': {
      const g = ARTS_GOLD[st];
      return g ? { tourism: g, office: 0 } : NO_GOLD;
    }
    case 'financial_district': {
      const g = FINANCE_GOLD[st];
      return g ? { tourism: 0, office: g } : NO_GOLD;
    }
    case 'historic_waterfront': {
      const g = WATERFRONT_GOLD[st];
      return g ? { tourism: g, office: 0 } : NO_GOLD;
    }
    case 'night_market': {
      if (isNightlifeVenue(st)) return { tourism: NIGHT_VENUE_FLAT_GOLD, office: 0 };
      const g = NIGHT_MARKET_GOLD[st];
      return g ? { tourism: g, office: 0 } : NO_GOLD;
    }
    default:
      return NO_GOLD;
  }
}

/** Extra raw nightlife income (tourism.ts `quarterVenueBonus`) for a venue in a Night Market. */
export function identityNightlifeBonus(spec: DistrictSpecialization | undefined, st: StructureType, era: number): number {
  if (spec !== 'night_market' || !identityActive(spec, era)) return 0;
  // [review-fix] 0.1 / 0.6 before: the Night Market's nightlife share is now 0.16 / 1.0
  if (isNightlifeVenue(st)) return NIGHTLIFE_VENUE_DEFS[st].nightlifeGold * 0.16;
  return EVENING_SHOPS.has(st) ? 1.0 : 0;
}

/** Multiplier on a ferry, dock or cruise terminal's visitor weight when it stands in a Historic Waterfront. */
export const WATERFRONT_GATEWAY_MULT = 1.4; // [review-fix] was 1.25
export function identityGatewayMult(spec: DistrictSpecialization | undefined, st: StructureType): number {
  return spec === 'historic_waterfront' && GATEWAYS.has(st) ? WATERFRONT_GATEWAY_MULT : 1;
}

/**
 * tourism.ts hook: adds this tile's Night Market bonus and lifts the weight of the gateway entry it just pushed
 * (a ferry, dock or cruise terminal) in a Historic Waterfront. Returns the nightlife bonus to add.
 */
export function applyIdentityTourism(
  district: CityDistrict | undefined,
  t: Tile,
  era: number,
  gatewayEntries: Array<{ tile: Tile; weight: number }>
): number {
  const spec = district?.specialization;
  if (!isIdentitySpec(spec)) return 0;
  const mult = identityGatewayMult(spec, t.structure);
  if (mult !== 1 && gatewayEntries.length > 0) {
    const last = gatewayEntries[gatewayEntries.length - 1];
    if (last.tile === t) last.weight *= mult;
  }
  return identityNightlifeBonus(spec, t.structure, era);
}

/** Tallest zoning tier a district allows by itself (the Historic Waterfront caps towers), or null for no cap. */
export const WATERFRONT_TIER_CAP = 2;
export function identityTierCap(spec: DistrictSpecialization | undefined): number | null {
  return spec === 'historic_waterfront' ? WATERFRONT_TIER_CAP : null;
}

// ---------------------------------------------------------------------------------------------------------------
// Land value

/** True when any tile within `r` of (x, y) is water. */
export function isWaterNear(tiles: Tile[][], x: number, y: number, r: number): boolean {
  for (let dy = -r; dy <= r; dy++) {
    const row = tiles[y + dy];
    if (!row) continue;
    for (let dx = -r; dx <= r; dx++) {
      const n = row[x + dx];
      if (n && (n.terrain === 'water' || n.terrain === 'deep_water')) return true;
    }
  }
  return false;
}

/** Land value this district adds to one of its tiles (citySystems adds it into the district land-value bonus). */
export function districtIdentityLandValue(district: CityDistrict, t: Tile, tiles: Tile[][], era: number): number {
  const spec = district.specialization;
  if (!identityActive(spec, era)) return 0;
  const def = DISTRICT_IDENTITY_DEFS[spec as IdentitySpec];
  let lv = def.landValue;
  if (def.waterLandValue !== 0 && isWaterNear(tiles, t.x, t.y, def.waterRadius)) lv += def.waterLandValue;
  return lv;
}

// ---------------------------------------------------------------------------------------------------------------
// Mood

export interface IdentityMood {
  culture: number;
  fun: number;
  air: number;
  safety: number;
  commute: number;
}

/** Mood shifts (points on the 0..100 need scores) from one district's census. */
export function identityMoodDeltas(
  spec: DistrictSpecialization | undefined,
  era: number,
  buildings: number,
  cultureVenues: number,
  nightVenues: number
): IdentityMood {
  const m: IdentityMood = { culture: 0, fun: 0, air: 0, safety: 0, commute: 0 };
  if (!identityActive(spec, era)) return m;
  switch (spec) {
    case 'arts_district':
      m.culture = Math.min(8, cultureVenues * 2);
      m.fun = Math.min(4, cultureVenues);
      break;
    case 'financial_district':
      // [review-fix] the commute cost was -4 and did not move the overall mood; now a heavier commute plus traffic noise
      m.commute = -Math.min(7, buildings * 0.8);
      m.air = -Math.min(2, buildings * 0.15);
      break;
    case 'historic_waterfront':
      m.culture = Math.min(3, buildings * 0.5);
      break;
    case 'night_market':
      m.fun = Math.min(6, nightVenues * 1.5);
      m.air = nightVenues > 0 ? -Math.min(5, 1 + nightVenues) : 0;
      m.safety = -Math.min(4, nightVenues * 0.8);
      break;
    default:
      break;
  }
  return m;
}

/** happiness.ts hook: nudges the need scores by the civ's identity districts (read from the neighbourhood report). */
export function applyDistrictIdentityMood(ctx: Pick<WorldContext, 'districts'>, civ: Civilization, needs: HappinessNeed[]): void {
  const reports = civ.neighborhoodReport?.districtReports;
  if (!reports || reports.length === 0) return;
  const total: IdentityMood = { culture: 0, fun: 0, air: 0, safety: 0, commute: 0 };
  let any = false;
  for (const dr of reports) {
    const d = ctx.districts.find((x) => x.id === dr.districtId);
    if (!d || d.civId !== civ.id || !isIdentitySpec(d.specialization)) continue;
    const m = identityMoodDeltas(d.specialization, civ.era, dr.identityBuildings ?? 0, dr.identityCultureVenues ?? 0, dr.identityNightVenues ?? 0);
    total.culture += m.culture;
    total.fun += m.fun;
    total.air += m.air;
    total.safety += m.safety;
    total.commute += m.commute;
    any = true;
  }
  if (!any) return;
  for (const n of needs) {
    const delta = n.id === 'culture' ? total.culture : n.id === 'fun' ? total.fun : n.id === 'air' ? total.air : n.id === 'safety' ? total.safety : n.id === 'commute' ? total.commute : 0;
    if (delta !== 0) n.score = Math.round(Math.max(0, Math.min(100, n.score + delta)));
  }
}

// ---------------------------------------------------------------------------------------------------------------
// Adoption gate

/**
 * Why a district cannot take this specialty yet, in plain words, or null when it can. Only the four identity
 * specialties are gated; every older specialty is always allowed.
 */
export function districtSpecBlocker(
  ctx: Pick<WorldContext, 'tiles'>,
  district: CityDistrict,
  civ: Civilization | undefined,
  spec: DistrictSpecialization
): string | null {
  if (!isIdentitySpec(spec)) return null;
  const def = DISTRICT_IDENTITY_DEFS[spec];
  const era = civ?.era ?? 1;
  if (era < def.minEra) return `${IDENTITY_SPEC_NAME[spec]} needs Age ${AGE_NAME[def.minEra] ?? def.minEra} or later.`; // [review-fix] name the specialty
  if (spec === 'historic_waterfront') {
    const rows = ctx.tiles;
    for (let y = 0; y < rows.length; y++) {
      const row = rows[y];
      for (let x = 0; x < row.length; x++) {
        const t = row[x];
        if (t.districtId === district.id && isWaterNear(rows, x, y, def.waterRadius)) return null;
      }
    }
    return 'A Historic Waterfront needs a district with some tiles within 3 tiles of the water. Paint along the shore first.';
  }
  return null;
}

// ---------------------------------------------------------------------------------------------------------------
// Names

export const DISTRICT_NAME_MAX = 28;

/** Cleans a typed district name: collapses whitespace, strips control characters, trims, caps the length. Null when empty. */
export function cleanDistrictName(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  // eslint-disable-next-line no-control-regex
  const flat = raw.replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim();
  if (flat.length === 0) return null;
  return flat.slice(0, DISTRICT_NAME_MAX).trim();
}
