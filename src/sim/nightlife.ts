/**
 * Nightlife districts: placeable late-night venues, each drawn from a real nightlife quarter, and the
 * "neon district" cluster bonus that rewards grouping and mixing them (the way Golden Gai, Frenchmen Street,
 * Pigalle or the Strip work: the street is the attraction, not the single door).
 *
 * Pure data and maths, no world access: `tourism.ts` feeds it the powered venues of a civ each tick.
 */
import { getStructureZoneCategory, STRUCTURE_DEFS } from './constants.ts';
import type { CasinoTheme, StructureType, ToolId, ZoneCategory } from '../types.ts';

/** Casino resort designs the player can pick (the casino tool's theme row), in toolbar order. */
export const CASINO_THEMES: readonly CasinoTheme[] = [
  'pyramid',
  'fountain_tower',
  'paris',
  'caesars',
  'resorts_world',
  'sphere',
  'guitar',
  'venetian',
  'mgm_grand',
  'wynn',
  'excalibur',
  'strat',
  'nyny',
  'flamingo',
];
export const CASINO_THEME_DEFS: Record<CasinoTheme, { icon: string; label: string; summary: string }> = {
  pyramid: { icon: '🔺', label: 'Pyramid', summary: 'Luxor-style black glass pyramid with a sky beam and sphinx' },
  fountain_tower: { icon: '⛲', label: 'Fountains', summary: 'Bellagio-style tower over a dancing fountain lake' },
  paris: { icon: '🗼', label: 'Paris', summary: 'Eiffel tower and a balloon over a Parisian casino' },
  caesars: { icon: '🏛️', label: 'Caesars', summary: 'Roman palace with a colonnade, statues and a gilded tower' },
  resorts_world: { icon: '📺', label: 'Resorts World', summary: 'Twin bronze-glass towers wrapped in giant LED screens over a gold-pavilion gaming podium' },
  sphere: { icon: '🔮', label: 'Sphere', summary: 'A giant LCD orb scrolling emoji over a dark resort' },
  guitar: { icon: '🎸', label: 'Hard Rock', summary: 'Hard Rock-style guitar tower: a glowing Les Paul body, fretted neck and headstock over a rock casino' },
  venetian: { icon: '🛶', label: 'Venetian', summary: 'Venetian Renaissance palace with St. Mark’s Campanile, Rialto Bridge and gondolas on a Grand Canal' },
  mgm_grand: { icon: '🦁', label: 'MGM Grand', summary: 'Emerald-green cruciform glass tower outlined in glowing green neon with a colossal bronze lion' },
  wynn: { icon: '🌊', label: 'Wynn', summary: 'Sweeping curved bronze-gold crescent tower behind a pine-covered mountain waterfall and Lake of Dreams' },
  excalibur: { icon: '🏰', label: 'Excalibur', summary: 'Fairytale white castle with royal-blue, crimson and gold turrets over a moat and drawbridge' },
  strat: { icon: '📡', label: 'The STRAT', summary: 'Three-legged observation tower soaring to a glowing circular SkyPod, thrill arm and tall red-white spire' },
  nyny: { icon: '🗽', label: 'NY-NY', summary: 'Miniature Manhattan skyline with Empire State, Chrysler crown, Statue of Liberty, Brooklyn Bridge and a red coaster' },
  flamingo: { icon: '🦩', label: 'Flamingo', summary: 'Vintage Strip glamour with hot-pink neon feather plumes and a tropical flamingo lagoon habitat' },
};

export const NIGHTLIFE_VENUES = [
  'jazz_club',
  'izakaya_alley',
  'rooftop_bar',
  'karaoke_tower',
  'nightclub',
  'cabaret_theater',
  'night_market',
  'neon_casino',
  'pool_hall',
  'card_room',
  'gay_bar',
] as const;

export type NightlifeVenue = (typeof NIGHTLIFE_VENUES)[number];

export interface NightlifeVenueDef {
  /** The `civ_*` toolbar tool that places it. */
  tool: ToolId;
  /** Real-world quarter(s) the look and feel come from. */
  inspiredBy: string;
  /** Base nightlife income weight (the tavern is 1.6, the opera house 3.2) before any neon-district bonus. */
  nightlifeGold: number;
  /** Extra visitor pull added to the tourism appeal score. */
  appeal: number;
  /** Staff the venue employs (late-night shifts), used by the jobs model. */
  jobs: number;
}

export const NIGHTLIFE_VENUE_DEFS: Record<NightlifeVenue, NightlifeVenueDef> = {
  jazz_club: {
    tool: 'civ_jazz_club',
    inspiredBy: 'New Orleans Frenchmen Street / Harlem jazz cellars',
    nightlifeGold: 2.2,
    appeal: 4,
    jobs: 5,
  },
  izakaya_alley: {
    tool: 'civ_izakaya_alley',
    inspiredBy: "Tokyo's Golden Gai and Omoide Yokocho lantern alleys",
    nightlifeGold: 2.0,
    appeal: 4,
    jobs: 5,
  },
  rooftop_bar: {
    tool: 'civ_rooftop_bar',
    inspiredBy: 'Bangkok sky bars and New York rooftop lounges',
    nightlifeGold: 2.6,
    appeal: 6,
    jobs: 6,
  },
  karaoke_tower: {
    tool: 'civ_karaoke_tower',
    inspiredBy: 'Seoul, Tokyo Kabukicho and Hong Kong neon karaoke towers',
    nightlifeGold: 3.0,
    appeal: 6,
    jobs: 8,
  },
  nightclub: {
    tool: 'civ_nightclub',
    inspiredBy: 'Berlin warehouse clubs and Ibiza superclubs',
    nightlifeGold: 3.8,
    appeal: 8,
    jobs: 9,
  },
  cabaret_theater: {
    tool: 'civ_cabaret_theater',
    inspiredBy: 'Paris Pigalle and the Moulin Rouge cabaret',
    nightlifeGold: 3.0,
    appeal: 10,
    jobs: 9,
  },
  night_market: {
    tool: 'civ_night_market',
    inspiredBy: 'Taipei Shilin and Bangkok night bazaars',
    nightlifeGold: 3.4,
    appeal: 10,
    jobs: 12,
  },
  pool_hall: {
    tool: 'civ_pool_hall',
    inspiredBy: 'Hong Kong, Manila and Brooklyn billiard halls',
    nightlifeGold: 2.1,
    appeal: 4,
    jobs: 5,
  },
  card_room: {
    tool: 'civ_card_room',
    inspiredBy: 'Macau and Hong Kong mahjong parlours, Reno poker rooms',
    nightlifeGold: 3.2,
    appeal: 6,
    jobs: 7,
  },
  gay_bar: {
    tool: 'civ_gay_bar',
    inspiredBy: "New York's Stonewall Inn, San Francisco's Castro, London's Soho and Berlin's Schöneberg",
    nightlifeGold: 2.6,
    appeal: 7,
    jobs: 6,
  },
  neon_casino: {
    tool: 'civ_neon_casino',
    inspiredBy: 'Las Vegas Strip mega-resorts (Luxor, Bellagio, Paris, Caesars, Resorts World, the Sphere, Hard Rock, Venetian, MGM Grand, Wynn, Excalibur, The STRAT, New York-New York, Flamingo) and Macau',
    nightlifeGold: 9.5,
    appeal: 26,
    jobs: 32,
  },
};

const VENUE_SET: ReadonlySet<string> = new Set(NIGHTLIFE_VENUES);

export function isNightlifeVenue(st: StructureType): st is NightlifeVenue {
  return VENUE_SET.has(st);
}

/**
 * True when `st` legitimately belongs to `zone` (including agri-industrial `farm`/`granary`,
 * industrial tech offices/data centers/business parks, adaptive reuse lofts/markets, and
 * commercial hotels/nightlife venues).
 */
export function isStructureNativeToZone(st: StructureType, zone: ZoneCategory): boolean {
  const cat = getStructureZoneCategory(st);
  if (cat === zone) return true;
  if (zone === 'residential') {
    return st === 'loft_apartments';
  }
  if (zone === 'industrial') {
    return (
      st === 'farm' ||
      st === 'granary' ||
      st === 'office_tower' ||
      st === 'data_center' ||
      st === 'business_park'
    );
  }
  if (zone === 'commercial') {
    return st === 'grand_hotel' || st === 'craft_market' || isNightlifeVenue(st);
  }
  return false;
}

/**
 * Extra trip pull of a venue at full night, in the same units as a shop's job weight (level 3 shop = 15). A bigger
 * draw (the casino) pulls visitors from further across the city than a corner pub.
 */
export function nightlifeNightDraw(v: NightlifeVenue): number {
  return NIGHTLIFE_VENUE_DEFS[v].appeal * 3;
}

/**
 * What a venue weighs as a trip destination: its staff by day, plus its night draw scaled by `nightFactor`
 * (0 = day, 1 = deep night, ramping through dusk). Used by the commute / leisure traffic solver.
 */
export function nightlifeTripWeight(v: NightlifeVenue, nightFactor: number): number {
  return NIGHTLIFE_VENUE_DEFS[v].jobs + Math.max(0, Math.min(1, nightFactor)) * nightlifeNightDraw(v);
}

/** People lined up outside a venue's street frontage per road tile at full night (the biggest draws queue longest). */
export function nightlifeQueueSize(v: NightlifeVenue): number {
  switch (v) {
    case 'neon_casino':
    case 'nightclub':
      return 5;
    case 'cabaret_theater':
      return 4;
    case 'karaoke_tower':
    case 'jazz_club':
    case 'gay_bar':
    case 'rooftop_bar':
    case 'izakaya_alley':
    case 'night_market':
      return 3;
    default:
      return 2;
  }
}

/** Venues within this many tiles (Chebyshev) of each other belong to the same strip. */
export const NEON_LINK_RADIUS = 4;
/** A strip needs this many venues to count as a neon district. */
export const NEON_DISTRICT_MIN_VENUES = 3;
/** The cluster bonus on a strip's income never exceeds this. */
export const NEON_BONUS_CAP = 0.75;

export interface NightlifeSite {
  x: number;
  y: number;
  structure: StructureType;
}

export interface NeonDistrictSummary {
  /** Venues counted (non-venue sites are ignored). */
  venues: number;
  /** Strips of 3+ venues that earn the bonus. */
  districts: number;
  /** Total venue income weight including the neon-district bonus. */
  rawGold: number;
  /** `rawGold` over the plain sum of venue weights: 1 when nothing clusters, at most 1.75. */
  goldMult: number;
  /** Venues sitting inside a neon district. */
  venuesInDistricts: number;
}

/**
 * Groups venues into strips (single-link within `NEON_LINK_RADIUS`) and prices them. A strip of n venues with k
 * different kinds earns +6% per venue and +4% per extra kind, capped at +75%: variety and density both pay.
 */
export function neonDistrictSummary(sites: readonly NightlifeSite[]): NeonDistrictSummary {
  const venues = sites.filter((s) => isNightlifeVenue(s.structure));
  const n = venues.length;
  if (n === 0) return { venues: 0, districts: 0, rawGold: 0, goldMult: 1, venuesInDistricts: 0 };

  const parent = Array.from({ length: n }, (_, i) => i);
  const find = (i: number): number => {
    while (parent[i] !== i) {
      parent[i] = parent[parent[i]];
      i = parent[i];
    }
    return i;
  };
  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++) {
      if (Math.max(Math.abs(venues[i].x - venues[j].x), Math.abs(venues[i].y - venues[j].y)) <= NEON_LINK_RADIUS) {
        const a = find(i);
        const b = find(j);
        if (a !== b) parent[a] = b;
      }
    }
  }

  const groups = new Map<number, NightlifeSite[]>();
  for (let i = 0; i < n; i++) {
    const r = find(i);
    const g = groups.get(r);
    if (g) g.push(venues[i]);
    else groups.set(r, [venues[i]]);
  }

  let base = 0;
  let rawGold = 0;
  let districts = 0;
  let venuesInDistricts = 0;
  for (const g of groups.values()) {
    let weight = 0;
    const kinds = new Set<string>();
    for (const v of g) {
      weight += NIGHTLIFE_VENUE_DEFS[v.structure as NightlifeVenue].nightlifeGold;
      kinds.add(v.structure);
    }
    base += weight;
    if (g.length >= NEON_DISTRICT_MIN_VENUES) {
      districts++;
      venuesInDistricts += g.length;
      const bonus = Math.min(NEON_BONUS_CAP, 0.06 * g.length + 0.04 * (kinds.size - 1));
      rawGold += weight * (1 + bonus);
    } else {
      rawGold += weight;
    }
  }
  return {
    venues: n,
    districts,
    rawGold: Number(rawGold.toFixed(3)),
    goldMult: base > 0 ? Number((rawGold / base).toFixed(3)) : 1,
    venuesInDistricts,
  };
}

/** Density tiers (1 = low, 3 = downtown) a 1x1 venue can grow into on zoned commercial land. */
const ZONE_GROWTH_TIERS: Partial<Record<NightlifeVenue, readonly number[]>> = {
  izakaya_alley: [1, 2],
  jazz_club: [1, 2],
  pool_hall: [1, 2],
  card_room: [2],
  gay_bar: [1, 2],
  rooftop_bar: [2, 3],
  karaoke_tower: [3],
};

/** Tiers a venue may stand on when zoned land grows it (empty for the hand-placed multi-tile venues). */
export function nightlifeZoneTiers(st: StructureType): readonly number[] {
  return isNightlifeVenue(st) ? (ZONE_GROWTH_TIERS[st] ?? []) : [];
}

function zoneVenuesFor(era: number, tier: number): NightlifeVenue[] {
  return NIGHTLIFE_VENUES.filter((v) => STRUCTURE_DEFS[v].minEra <= era && (ZONE_GROWTH_TIERS[v] ?? []).includes(tier));
}

/** The venue zoned land grows at `tier` for this `roll` (0..1); jazz club if none is available yet (weight is 0 then). */
export function nightlifeZoneVenue(era: number, tier: number, roll: number): NightlifeVenue {
  const pool = zoneVenuesFor(era, tier);
  if (pool.length === 0) return 'jazz_club';
  return pool[Math.min(pool.length - 1, Math.floor(roll * pool.length))];
}

/** Weight for the venue in a commercial lot's pick: 0 until a venue is available; busier streets (transit) draw more. */
export function nightlifeZoneWeight(era: number, tier: number, base: number, transit: number): number {
  if (zoneVenuesFor(era, tier).length === 0) return 0;
  return base * (0.7 + transit * 0.6);
}
