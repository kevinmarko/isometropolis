import {
  CityDistrict,
  Civilization,
  Coord,
  DistrictArchTheme,
  DistrictParkingFeeTier,
  DistrictPolicies,
  DistrictSpecialization,
  MAP_SIZE,
  Tile,
  WorldContext,
} from '../types.ts';
// [feat-district-identity]
import { DISTRICT_IDENTITY_DEFS } from './districtIdentity.ts';
// [/feat-district-identity]
import { getEffectiveRoadStyle } from './constants.ts';

export const DISTRICT_THEME_DEFS: Record<
  DistrictArchTheme,
  { label: string; summary: string }
> = {
  auto_era: {
    label: 'Auto (Era Adaptive)',
    summary: 'Transitions naturally from Classical brick to Art Deco and Glass towers with Age.',
  },
  classical_mediterranean: {
    label: 'Classical Mediterranean',
    summary: '20 Mediterranean buildings across all densities: Tuscan villas, Cycladic blue-dome houses, Florentine palazzi, Venetian canal blocks & 10 colonnaded travertine & campanile towers.',
  },
  brick_art_deco: {
    label: 'Brick & Art Deco',
    summary: '20 bespoke Art Deco buildings plus classic Deco setbacks: terracotta bungalows, streamline cafés, gilded exchanges & 10 sandstone ziggurat, copper-fin & obsidian-gold skyscrapers.',
  },
  glass_metropolis: {
    label: 'Glass Metropolis',
    summary: '20 Glass Metropolis buildings across all densities: Miesian pavilions, vaulted glass gallerias, sky-bridge duplexes & 10 diagrid, twisting-prism, cantilevered & solar-sail skyscrapers.',
  },
  living_pantheon: {
    label: 'Living Pantheon Solarpunk',
    summary: '20 Solarpunk biophilic buildings across all densities: cedar green-roof cottages, geodesic conservatories, hanging gardens & 10 vertical-forest, wind-turbine & botanical-dome towers.',
  },
  nyc_brownstone: {
    label: 'NYC Brownstone & Manhattan Skyline',
    summary: '57 NYC buildings across all densities: brownstones, Park Slope limestones, Dakota, Ansonia, Beresford & 27 Manhattan skyscrapers (Empire State, Chrysler, One WTC, 70 Pine, 40 Wall, Lever House, 270 Park, 53W53, The Spiral).',
  },
  parisian_haussmann: {
    label: 'Parisian Haussmann & La Défense',
    summary: '57 Paris buildings across all densities: boulangeries, Saint-Germain cafés, Place des Vosges, Haussmann rotundas & 27 skyscrapers (Tour First, Grande Arche, Tours Duo, Tour Alto, Tour Landscape, CB21, The Link).',
  },
  tokyo_modern: {
    label: 'Tokyo Machiya & Shinjuku Skyline',
    summary: '57 Tokyo buildings across all densities: machiya, Kagurazaka & Asakusa shops, Harajuku flagships & 27 skyscrapers (Tochō, Cocoon, Azabudai, Toranomon Station, Midtown Yaesu/Hibiya, Kabukicho Tower, NEC Supertower).',
  },
  nordic_timber: {
    label: 'Nordic Timber & Scandinavian Skyline',
    summary: '57 Nordic buildings across all densities: Nyhavn & Aarhus rowhouses, Ørestad 8 House, Trondheim wharves & 27 skyscrapers (Turning Torso, Karlatornet, Kineum, Sthlm 01, Lilla Bommen, Loisto, Barcode Pixel).',
  },
  london_victorian: {
    label: 'London Victorian & City Skyline',
    summary: '20 London buildings across all densities: Georgian brick terraces, Victorian corner pubs, Belgravia crescents, Leadenhall arcade & 10 Neo-Gothic clock-spire and modern London skyscrapers.',
  },
  venetian_waterfront: {
    label: 'Venetian & Adriatic Waterfront',
    summary: '20 Venetian buildings across all densities: ochre & Burano canal houses, Rialto osterias, Gothic palazzi, San Marco arcades & 10 terracotta campanile and copper-dome waterfront towers.',
  },
  neo_seoul_cyberpunk: {
    label: 'Cyberpunk / Neo-Seoul Skyline',
    summary: '20 Neo-Seoul buildings across all densities: neon-eaved hanok courtyards, Euljiro shops, Gangnam media facades, skybridge twins & 10 holographic cyberpunk megatowers.',
  },
  hong_kong_kowloon: {
    label: 'Hong Kong Kowloon & Victoria Harbour',
    summary: '35 Hong Kong buildings across all densities: tong lau shophouses, neon-signed Kowloon walk-ups, Peak villas, Central banks & 16 Victoria Harbour skyscrapers.',
  },
  chicago_prairie: {
    label: 'Chicago School & Prairie Skyline',
    summary: '35 Chicago buildings across all densities: Prairie houses, greystones, Chicago-window loft blocks, terracotta department stores & 16 Loop skyscrapers.',
  },
  gulf_arabesque: {
    label: 'Gulf Arabesque & Dubai Skyline',
    summary: '35 Gulf buildings across all densities: wind-tower courtyard houses, souks, mashrabiya-screened blocks & 16 Dubai, Doha and Abu Dhabi skyscrapers.',
  },
  latin_colonial: {
    label: 'Latin Colonial & Mexico City Skyline',
    summary: '35 Latin American buildings across all densities: painted colonial casas, tiled cantinas, Havana arcades, Art Deco blocks & 16 Mexico City, Bogota and Sao Paulo towers.',
  },
  dutch_canal: {
    label: 'Dutch Canal & Rotterdam Skyline',
    summary: '35 Dutch buildings across all densities: gabled canal houses, brick Amsterdam School blocks, cube houses, market halls & 16 Rotterdam skyscrapers.',
  },
  ottoman_bosphorus: {
    label: 'Ottoman & Bosphorus Skyline',
    summary: '35 Istanbul buildings across all densities: timber konak houses, yali waterfront mansions, domed bazaars & 16 Levent and Maslak skyscrapers.',
  },
};

export const DISTRICT_PALETTE = [
  '#38bdf8',
  '#f472b6',
  '#a78bfa',
  '#34d399',
  '#fbbf24',
  '#fb923c',
] as const;

export const DISTRICT_SPEC_DEFS: Record<
  DistrictSpecialization,
  { label: string; badge: string; summary: string }
> = {
  general: {
    label: 'Balanced Mixed Ward',
    badge: 'Mixed',
    summary: 'Standard balanced zoning across Residential, Commercial, and Industrial lots.',
  },
  forestry: {
    label: 'Forestry & Timber Guild',
    badge: 'Forestry',
    summary: 'Favors Lumber Mills & Workshops (+30% local Wood output).',
  },
  mining: {
    label: 'Mining & Quarry District',
    badge: 'Mining',
    summary: 'Favors Mines & Forges (+30% local Stone output).',
  },
  agri_food: {
    label: 'Fertile Farming Greenbelt',
    badge: 'Farming',
    summary: 'Favors Farms & Granaries (+30% local Food output & +5 Land Value).',
  },
  tech_office: {
    label: 'High-Tech Office Park',
    badge: 'Tech HQ',
    summary: 'The Lore district: Age II+ C/I plots promote cleanly to Office Towers, and its Business Parks, Data Centers and Offices add mostly Lore (and a little Gold).', // [review-fix]
  },
  tourism_leisure: {
    label: 'Tourism & Leisure Quarter',
    badge: 'Leisure',
    summary: 'Favors Taverns & Emporiums (+30% local Commerce, Culture & Waterfront Gold).',
  },
  nightlife_quarter: {
    label: 'Nightlife & Neon Quarter',
    badge: 'Neon',
    summary: 'After-dark entertainment strip like Tokyo Kabukicho or the Las Vegas Strip. Zone commercial land inside it and jazz cellars, pool halls, card rooms, sky bars, karaoke towers, dance clubs, night markets and casinos grow there on their own (bigger ones as the city grows), clustering into a neon district. Venues inside earn +15% nightlife income.',
  },
  university_campus: {
    label: 'University & College Campus',
    badge: 'Campus',
    summary: 'Collegiate quarter: each Library, Dormitory, Science Hall, Quad & Field inside adds extra Lore (+0.6 to +2.2 each). Campus clusters also earn Synergy tiers (up to +35% Education capacity & reach, +50% Lore, +10% scholars, +8 Land Value).',
  },
  // [feat-district-identity]
  arts_district: {
    label: 'Arts District',
    badge: 'Arts',
    summary: DISTRICT_IDENTITY_DEFS.arts_district.oneLine,
  },
  financial_district: {
    label: 'Financial District',
    badge: 'Finance',
    summary: DISTRICT_IDENTITY_DEFS.financial_district.oneLine,
  },
  historic_waterfront: {
    label: 'Historic Waterfront',
    badge: 'Waterfront',
    summary: DISTRICT_IDENTITY_DEFS.historic_waterfront.oneLine,
  },
  night_market: {
    label: 'Night Market',
    badge: 'Night Mkt',
    summary: DISTRICT_IDENTITY_DEFS.night_market.oneLine,
  },
  // [/feat-district-identity]
};

const ATMOSPHERIC_DISTRICT_NAMES = [
  'Harbor Ward',
  'Sunlit Promenade',
  'Amber Heights',
  "Scholar's Green",
  'Ironworks Quarter',
  'Cedar Commons',
  'Marble Terrace',
  'Crown Plaza',
  'Silver Creek',
  'Old Town Exchange',
  'Botanic Row',
  'Skyline Point',
];

export type DistrictPolicyKey = keyof DistrictPolicies;

export interface DistrictPolicyDef {
  id: DistrictPolicyKey;
  label: string;
  shortLabel: string;
  icon?: string;
  summary: string;
}

export const DISTRICT_POLICY_ORDER: readonly DistrictPolicyKey[] = [
  'highRiseBan',
  'ecoDistrict',
  'freeTransitPass',
  'taxRelief',
  'historicPreservation',
  'inclusionaryZoning',
  'rentStabilization',
  'pedestrianCore',
  'historicHeightCap',
  'cleanAirZone',
  'nightlifeZone',
  'heavyTrafficBan',
  'noParkingMinimums',
];

export const DISTRICT_POLICY_DEFS: Record<DistrictPolicyKey, DistrictPolicyDef> = {
  highRiseBan: {
    id: 'highRiseBan',
    label: 'Historic High-Rise Ban',
    shortLabel: 'High-Rise Ban',
    summary: 'Caps district RCI at Tier II brownstones & villas (+10 Land Value).',
  },
  ecoDistrict: {
    id: 'ecoDistrict',
    label: 'Eco-Scrubber Mandate',
    shortLabel: 'Eco-Scrubber',
    summary: 'Cuts local smog by 45%, accelerates blight recovery, and lifts District Land Value (+6).',
  },
  freeTransitPass: {
    id: 'freeTransitPass',
    label: 'Free Local Transit',
    shortLabel: 'Free Transit',
    summary: '-25% street congestion inside this district.',
  },
  taxRelief: {
    id: 'taxRelief',
    label: 'Small Business Tax Relief',
    shortLabel: 'Tax Relief',
    summary: '+8 Land Value and friendlier commercial attraction.',
  },
  historicPreservation: {
    id: 'historicPreservation',
    label: 'Historic Preservation Charter',
    shortLabel: 'Historic Charter',
    summary:
      'Auto-designates buildings standing 10+ years (~22 min at 1×) as Historic, blocks teardown redevelopment, and boosts Tourism & Heritage.',
  },
  inclusionaryZoning: {
    id: 'inclusionaryZoning',
    label: 'Inclusionary Workforce Zoning',
    shortLabel: 'Inclusionary Zoning',
    summary:
      'Restores +28 Workforce Affordability to prevent high-Land-Value labor squeezes (0.92x local tax yield).',
  },
  rentStabilization: {
    id: 'rentStabilization',
    label: 'Rent Stabilization Ordinance',
    shortLabel: 'Rent Stabilization',
    summary:
      'Caps gentrification displacement (-26 Housing Pressure, +22 Affordability) in exchange for -6% local tax yield.',
  },
  pedestrianCore: {
    id: 'pedestrianCore',
    label: 'Pedestrian-Only Core',
    shortLabel: 'Pedestrian Core',
    summary:
      'Closes local streets to through-cars, cutting street noise & smog (-35%) while boosting foot-traffic retail (+12% desirability, +8 LV). Highways remain open.',
  },
  historicHeightCap: {
    id: 'historicHeightCap',
    label: 'Historic Low-Rise Cap (Tier I)',
    shortLabel: 'Tier I Height Cap',
    summary:
      'Caps district buildings at Tier I low-rise heights, blocks teardown redevelopment, and adds +14 Land Value & +12% Heritage appeal.',
  },
  cleanAirZone: {
    id: 'cleanAirZone',
    label: 'Clean-Air & Congestion Zone',
    shortLabel: 'Clean-Air Zone',
    summary:
      'Enforces low-emission congestion tolling, cuts district smog by 50% (+8 LV), and trims heavy-industry output (-10%) inside the zone.',
  },
  nightlifeZone: {
    id: 'nightlifeZone',
    label: 'Nightlife & Entertainment District',
    shortLabel: 'Nightlife Zone',
    summary:
      'Boosts nightlife venue income by +25%, but expands late-night noise radius around clubs & casinos to 5 tiles.',
  },
  heavyTrafficBan: {
    id: 'heavyTrafficBan',
    label: 'Heavy Traffic Ban',
    shortLabel: 'Truck Ban',
    icon: '🚫',
    summary:
      'Diverts through-freight trucks off neighborhood streets while keeping local deliveries flowing.',
  },
  noParkingMinimums: {
    id: 'noParkingMinimums',
    label: 'No Parking Minimums',
    shortLabel: 'No Min. Parking',
    summary:
      'Cuts mandatory off-street building parking by 60%, encouraging drivers to use Parking Garages, Park-and-Ride, or transit.',
  },
};

export interface DistrictParkingFeeDef {
  id: DistrictParkingFeeTier;
  label: string;
  feeGold: 0 | 1 | 2 | 4;
  gcMin: number;
  moodDelta: number;
  summary: string;
}

export const DISTRICT_PARKING_FEE_ORDER: readonly DistrictParkingFeeTier[] = ['free', 'low', 'standard', 'high'];

export const DISTRICT_PARKING_FEE_DEFS: Record<DistrictParkingFeeTier, DistrictParkingFeeDef> = {
  free: {
    id: 'free',
    label: 'Free',
    feeGold: 0,
    gcMin: 0,
    moodDelta: 0,
    summary: 'Free curb & garage parking (0🪙).',
  },
  low: {
    id: 'low',
    label: 'Low (1🪙)',
    feeGold: 1,
    gcMin: 1.6,
    moodDelta: -0.5,
    summary: 'Modest 1🪙 fee; steady revenue & gentle transit nudge.',
  },
  standard: {
    id: 'standard',
    label: 'Standard (2🪙)',
    feeGold: 2,
    gcMin: 3.4,
    moodDelta: -1.5,
    summary: 'Standard 2🪙 fee; eases circling & lifts Park-and-Ride.',
  },
  high: {
    id: 'high',
    label: 'High (4🪙)',
    feeGold: 4,
    gcMin: 6.8,
    moodDelta: -3.0,
    summary: 'Aggressive 4🪙 fee; shifts commuters to transit & bike.',
  },
};

export function createDefaultDistrictPolicies(): DistrictPolicies {
  return {
    highRiseBan: false,
    ecoDistrict: false,
    freeTransitPass: false,
    taxRelief: false,
    historicPreservation: false,
    inclusionaryZoning: false,
    rentStabilization: false,
    pedestrianCore: false,
    historicHeightCap: false,
    cleanAirZone: false,
    nightlifeZone: false,
    heavyTrafficBan: false,
    noParkingMinimums: false,
  };
}

/** True when a tile carries a per-street heavy-traffic ban or lies inside a district with `heavyTrafficBan`. */
export function isTileHeavyTrafficBanned(
  tiles: Tile[][],
  districts: readonly CityDistrict[] | undefined,
  t: Tile | undefined
): boolean {
  void tiles;
  if (!t) return false;
  const rs = getEffectiveRoadStyle(t);
  if (rs === 'highway' || rs === 'highway_elevated') return false;
  if (t.heavyTrafficBan) return true;
  if (t.districtId === null || t.districtId === undefined || !districts) return false;
  for (let i = 0; i < districts.length; i++) {
    const d = districts[i];
    if (d.id === t.districtId) return Boolean(d.policies?.heavyTrafficBan);
  }
  return false;
}

export function generateDistrictName(civ: Civilization, index: number): string {
  const prefix = civ.name.slice(0, 3);
  if (index < ATMOSPHERIC_DISTRICT_NAMES.length) {
    return ATMOSPHERIC_DISTRICT_NAMES[index];
  }
  return `${prefix} Ward ${index + 1}`;
}

export function getDistrictForTile(ctx: WorldContext, t: Tile): CityDistrict | undefined {
  if (t.districtId === null || t.districtId === undefined) return undefined;
  return ctx.districts.find((d) => d.id === t.districtId);
}

export function ensureActiveDistrict(ctx: WorldContext, civ: Civilization): CityDistrict {
  if (ctx.activeDistrictId !== null) {
    const found = ctx.districts.find((d) => d.id === ctx.activeDistrictId && d.civId === civ.id);
    if (found) return found;
  }
  const existingForCiv = ctx.districts.filter((d) => d.civId === civ.id);
  if (existingForCiv.length > 0) {
    ctx.activeDistrictId = existingForCiv[0].id;
    return existingForCiv[0];
  }
  const nextIdx = ctx.districts.length;
  const created: CityDistrict = {
    id: ctx.nextId(),
    civId: civ.id,
    name: generateDistrictName(civ, existingForCiv.length),
    color: DISTRICT_PALETTE[nextIdx % DISTRICT_PALETTE.length],
    specialization: 'general',
    policies: createDefaultDistrictPolicies(),
    archTheme: 'auto_era',
  };
  ctx.districts.push(created);
  ctx.activeDistrictId = created.id;
  return created;
}

export function computeDistrictSummaries(
  ctx: WorldContext,
  civId?: number
): Array<{ district: CityDistrict; tileCount: number; centroid: Coord | null }> {
  const coordsById = new Map<number, Coord[]>();
  for (let y = 0; y < MAP_SIZE; y++) {
    for (let x = 0; x < MAP_SIZE; x++) {
      const did = ctx.tiles[y][x].districtId;
      if (did === null || did === undefined) continue;
      let list = coordsById.get(did);
      if (!list) {
        list = [];
        coordsById.set(did, list);
      }
      list.push({ x, y });
    }
  }

  const result: Array<{ district: CityDistrict; tileCount: number; centroid: Coord | null }> = [];
  for (const district of ctx.districts) {
    if (civId !== undefined && district.civId !== civId) continue;
    const coords = coordsById.get(district.id) ?? [];
    let centroid: Coord | null = null;
    if (coords.length > 0) {
      const avgX = coords.reduce((s, c) => s + c.x, 0) / coords.length;
      const avgY = coords.reduce((s, c) => s + c.y, 0) / coords.length;
      let best = coords[0];
      let bestD = Infinity;
      for (const c of coords) {
        const d = Math.hypot(c.x - avgX, c.y - avgY);
        if (d < bestD) {
          bestD = d;
          best = c;
        }
      }
      centroid = { x: best.x, y: best.y };
    }
    result.push({ district, tileCount: coords.length, centroid });
  }
  return result;
}
