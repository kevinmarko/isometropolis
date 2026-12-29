import { taxDemandPull } from '../budget.ts';
import { STRUCTURE_DEFS, eraWeight } from '../constants.ts';
import { evaluateCitySystems, getRushHourPhase, type CitySystemsReport } from '../citySystems.ts';
import { getDistrictForTile } from '../districts.ts';
import { isNightlifeVenue, nightlifeZoneTiers, nightlifeZoneVenue, nightlifeZoneWeight } from '../nightlife.ts';
import { customerPull, marketRamp } from '../cityMarket.ts';
import { getCivActiveWorkforce } from '../workforce.ts';
import { computeDesirability, getLastCivTone, type Desirability } from '../desirability.ts';
import { MOOD_DEMAND_SWING } from '../happiness.ts';
import { scanLocalIndustrySupport } from '../industrialNeeds.ts';
import { hasStoneDeposit, isReservedDeposit } from '../mineSites.ts';
import { airportTechDemandMult, airportTier } from '../aviation.ts';
import {
  MAP_SIZE,
  type Civilization,
  type IndustrialNeeds,
  type RciDemand,
  type StructureType,
  type Tile,
  type WorldContext,
  type ZoneCategory,
  type ZoneDensity,
} from '../../types.ts';

function inBounds(x: number, y: number): boolean {
  return x >= 0 && y >= 0 && x < MAP_SIZE && y < MAP_SIZE;
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

export function hasWaterNearby(ctx: WorldContext, x: number, y: number, radius = 4): boolean {
  const yLo = y >= radius ? y - radius : 0;
  const yHi = y + radius < MAP_SIZE ? y + radius : MAP_SIZE - 1;
  const xLo = x >= radius ? x - radius : 0;
  const xHi = x + radius < MAP_SIZE ? x + radius : MAP_SIZE - 1;
  const tiles = ctx.tiles;
  for (let ny = yLo; ny <= yHi; ny++) {
    const row = tiles[ny];
    for (let nx = xLo; nx <= xHi; nx++) {
      const t = row[nx];
      if (
        t.elevation === 0 ||
        t.moisture >= 45 ||
        Boolean(t.waterPipe) ||
        t.structure === 'aqueduct' ||
        t.structure === 'granary'
      ) {
        return true;
      }
    }
  }
  return false;
}

function hasForestNearby(ctx: WorldContext, x: number, y: number, radius = 2): boolean {
  for (let dy = -radius; dy <= radius; dy++) {
    for (let dx = -radius; dx <= radius; dx++) {
      const nx = x + dx;
      const ny = y + dy;
      if (!inBounds(nx, ny)) continue;
      const t = ctx.tiles[ny][nx];
      if (t.terrain === 'forest' || t.resourceNode === 'timber') return true;
    }
  }
  return false;
}

/** One roll over `[structure, weight]` pairs; non-positive weights never win. */
function weightedPick(roll: number, options: ReadonlyArray<readonly [StructureType, number]>): StructureType {
  let total = 0;
  let lastPositive: StructureType = options[0][0];
  for (const [st, w] of options) {
    if (w > 0) {
      total += w;
      lastPositive = st;
    }
  }
  let r = roll * total;
  for (const [st, w] of options) {
    if (w <= 0) continue;
    r -= w;
    if (r < 0) return st;
  }
  return lastPositive;
}

/**
 * Local-neighbor diversity damper for zoned growth: strongly penalizes picking a StructureType that
 * already stands adjacent (Chebyshev distance 1) and gently penalizes copies 2 tiles away, so
 * commercial strips and industrial parks grow a rich mix of distinct companies, factories & warehouses
 * instead of repeating the same building side-by-side. Pure and consumes zero RNG draws.
 */
function diversifyZoneOptions(
  ctx: WorldContext,
  t: Tile,
  options: ReadonlyArray<readonly [StructureType, number]>
): ReadonlyArray<readonly [StructureType, number]> {
  let positive = 0;
  for (let i = 0; i < options.length; i++) if (options[i][1] > 0) positive++;
  if (positive <= 1) return options;

  const tiles = ctx.tiles;
  const H = tiles.length;
  const W = tiles[0]?.length ?? 0;
  const adjCounts = new Map<StructureType, number>();
  const nearCounts = new Map<StructureType, number>();
  const seenOrigins = new Set<number>();

  for (let dy = -2; dy <= 2; dy++) {
    const ny = t.y + dy;
    if (ny < 0 || ny >= H) continue;
    const row = tiles[ny];
    for (let dx = -2; dx <= 2; dx++) {
      if (dx === 0 && dy === 0) continue;
      const nx = t.x + dx;
      if (nx < 0 || nx >= W) continue;
      const nt = row[nx];
      if (!nt || nt.structure === 'none') continue;
      const ox = nt.multiTileOrigin ? nt.multiTileOrigin.x : nx;
      const oy = nt.multiTileOrigin ? nt.multiTileOrigin.y : ny;
      const key = oy * 4096 + ox;
      if (seenOrigins.has(key)) continue;
      seenOrigins.add(key);
      const dist = Math.max(Math.abs(dx), Math.abs(dy));
      const target = dist <= 1 ? adjCounts : nearCounts;
      target.set(nt.structure, (target.get(nt.structure) ?? 0) + 1);
    }
  }
  if (adjCounts.size === 0 && nearCounts.size === 0) return options;

  return options.map(([st, w]) => {
    if (w <= 0) return [st, w] as const;
    const adj = adjCounts.get(st) ?? 0;
    const near = nearCounts.get(st) ?? 0;
    if (adj === 0 && near === 0) return [st, w] as const;
    const damped = w / (Math.pow(5.0, adj) * Math.pow(1.9, near));
    return [st, Math.max(1e-4, damped)] as const;
  });
}

/**
 * Which building a zoned lot gets at `tier`. The pool per (zone, tier) is fixed (see isArchetypeValidForZoneTier);
 * the odds come from the lot's desirability inputs: clean valuable scenic land grows villas, customers grow markets
 * and department stores, transit and an educated workforce grow offices, freight access grows warehouses and
 * factories. District specializations and terrain resources still override.
 */
export function pickArchetypeForZone(
  ctx: WorldContext,
  t: Tile,
  zone: Exclude<ZoneCategory, 'none'>,
  tier: ZoneDensity,
  desOpt?: Desirability,
  needs?: IndustrialNeeds,
  /** Where the picker's rolls come from (default `ctx.rng`). A caller that must not move the shared stream passes a hashed one. */
  draw?: () => number
): StructureType {
  const civ = ctx.getCiv(t.ownerCivId);
  const era = civ?.era ?? 1;
  const district = getDistrictForTile(ctx, t);
  const spec = district?.specialization ?? 'general';
  const roll = draw ? draw() : ctx.rng();
  const i = (desOpt && desOpt.zone === zone ? desOpt : computeDesirability(ctx, t, zone)).inputs;
  const lv = i.landValue;

  if (zone === 'residential') {
    if (tier === 3) return 'apartment';
    const scenic = hasWaterNearby(ctx, t.x, t.y, 4) || hasForestNearby(ctx, t.x, t.y, 2);
    // Villas follow the money and the view, and shun smoke and noise.
    const appeal = (lv - 50) / 50 + (scenic ? 0.25 : 0) - i.pollution / 80 - i.noise / 200;
    const villaP =
      tier === 1 ? clamp(appeal * 0.45, 0, 0.45) : clamp(0.12 + appeal * 0.5, 0.05, 0.6);
    const baseSt: StructureType = tier === 1 ? 'house' : 'townhouse';
    if (villaP <= 0) return baseSt;
    return weightedPick(roll, diversifyZoneOptions(ctx, t, [['villa', villaP], [baseSt, 1 - villaP]]));
  }

  if (zone === 'mixed') {
    if (tier >= 3 && era >= 3) return 'mixed_tower';
    if (tier >= 2 && era >= 2) return 'mixed_block';
    return 'shophouse';
  }

  // Clean High-Tech Office promotion for educated Era II+ cities or tech_office districts
  const educatedCity =
    Boolean(civ && civ.era >= 2) &&
    (civ!.educationLevel ?? 25) >= 58 &&
    lv >= 55 &&
    Boolean(t.powered);
  const techDistrict = Boolean(civ && civ.era >= 2) && spec === 'tech_office';
  const financialDistrict = Boolean(civ && civ.era >= 2) && spec === 'financial_district';
  const artsOrNightMarket = spec === 'arts_district' || spec === 'night_market';
  const cust = i.customerAccess / 100;
  const transit = i.transit / 100;
  const freight = i.freightAccess / 100;
  const workers = i.workerAccess / 100;
  const prime = Math.max(0, lv - 50) / 40;
  // [feat-aviation] an airport lifts high-tech growth (offices, business parks, data centers); 1.0 without one
  const airTech = airportTechDemandMult(airportTier(civ));
  // [/feat-aviation]

  if (zone === 'commercial') {
    const pick = (rVal: number, opts: ReadonlyArray<readonly [StructureType, number]>): StructureType =>
      weightedPick(rVal, diversifyZoneOptions(ctx, t, opts));

    if (spec === 'tourism_leisure') {
      if (tier === 1) {
        return pick(roll, [
          ['tavern', 0.45],
          ['bistro', 0.35],
          ['market', 0.2],
        ]);
      }
      if (tier === 2) {
        return pick(roll, [
          ['taproom', era >= 2 ? 0.3 : 0],
          ['cocktail_bar', era >= 2 ? 0.26 : 0],
          ['boutique_arcade', era >= 2 ? 0.2 : 0],
          ['grand_hotel', era >= 2 ? 0.2 : 0],
          ['showroom', era >= 2 ? 0.14 : 0],
          ['bistro', era < 2 ? 0.4 : 0],
          ['tavern', era < 2 ? 0.4 : 0],
          ['market', era < 2 ? 0.2 : 0],
        ]);
      }
      return pick(roll, [
        ['department_store', era >= 2 ? 0.36 : 0],
        ['emporium', 0.28],
        ['grand_hotel', era >= 2 ? 0.28 : 0],
      ]);
    }
    const nightlife = civ?.ordinances?.night_markets ? 0.4 : 0;
    // Zoned land only grows the 1x1 venues (plus 2x2 Grand Hotels in hospitality/nightlife quarters); multi-tile clubs and casinos are placed by hand or by the computer civs.
    const nl = nightlifeZoneWeight(era, tier, spec === 'nightlife_quarter' ? 4 : nightlife > 0 ? 0.35 : 0.08, transit);
    if (tier === 1) {
      // Bistros, grocers, taverns & markets create a lively mixed high street even in small towns.
      return pick(roll, [
        ['tavern', 0.45 + transit * 0.45 + nightlife],
        ['bistro', 0.42 + cust * 0.4],
        ['grocer', 0.38 + cust * 0.4],
        ['market', 0.45 + cust * 0.5],
        [nightlifeZoneVenue(era, tier, roll), nl],
      ]);
    }
    if (tier === 2) {
      if (financialDistrict) {
        return pick(roll, [
          ['bank', 0.48 + prime * 0.3],
          ['business_park', 0.36],
          ['showroom', 0.22],
          ['boutique_arcade', 0.2],
          ['cocktail_bar', era >= 2 ? 0.16 : 0],
        ]);
      }
      if (techDistrict) {
        return pick(roll, [
          ['business_park', 0.52],
          ['showroom', 0.28],
          ['boutique_arcade', 0.22],
          ['bank', 0.2],
          ['cocktail_bar', era >= 2 ? 0.16 : 0],
        ]);
      }
      return pick(roll, [
        ['taproom', era >= 2 ? 0.34 + nightlife * 0.3 + (artsOrNightMarket ? 0.22 : 0) : 0],
        ['cocktail_bar', era >= 2 ? 0.3 + prime * 0.25 + nightlife * 0.3 + (artsOrNightMarket ? 0.22 : 0) : 0],
        ['boutique_arcade', era >= 2 ? 0.44 + cust * 0.35 + prime * 0.2 + (spec === 'arts_district' ? 0.2 : 0) : 0],
        ['business_park', era >= 2 ? 0.42 + transit * 0.3 + prime * 0.2 : 0],
        ['showroom', era >= 2 ? 0.38 + cust * 0.25 + freight * 0.2 : 0],
        ['bank', 0.38 + prime * 0.4],
        ['grand_hotel', spec === 'nightlife_quarter' && era >= 2 ? 0.24 : 0],
        [nightlifeZoneVenue(era, tier, roll), nl],
      ]);
    }
    // Tier 3 Commercial: mix downtown office towers, data centers & flagship department stores/emporia
    if (financialDistrict) {
      return pick(roll, [
        ['office_tower', 0.72 * airTech],
        ['data_center', era >= 3 ? 0.32 * airTech : 0],
        ['department_store', era >= 2 ? 0.22 : 0],
        ['emporium', 0.18],
        [nightlifeZoneVenue(era, tier, roll), nl],
      ]);
    }
    if (techDistrict) {
      return pick(roll, [
        ['office_tower', 0.62 * airTech],
        ['data_center', era >= 3 ? 0.38 * airTech : 0],
        ['department_store', era >= 2 ? 0.2 : 0],
        ['emporium', 0.16],
        [nightlifeZoneVenue(era, tier, roll), nl],
      ]);
    }
    if (educatedCity) {
      return pick(roll, [
        ['office_tower', (1.15 + transit * 0.7 + ((civ?.educationLevel ?? 0) / 100) * 0.5) * airTech],
        ['data_center', era >= 3 ? (0.38 + ((civ?.educationLevel ?? 0) / 180)) * airTech : 0],
        ['department_store', era >= 2 ? 0.36 + cust * 0.35 : 0],
        ['emporium', 0.3 + cust * 0.3],
        ['grand_hotel', era >= 2 && spec === 'nightlife_quarter' ? 0.26 : 0],
        [nightlifeZoneVenue(era, tier, roll), nl],
      ]);
    }
    return pick(roll, [
      ['department_store', era >= 2 ? 0.48 + cust * 0.4 : 0],
      ['emporium', 0.48 + cust * 0.3],
      ['office_tower', era >= 2 ? 0.34 + transit * 0.3 : 0],
      ['data_center', era >= 3 ? 0.28 : 0],
      ['grand_hotel', era >= 2 && spec === 'nightlife_quarter' ? 0.26 : 0],
      [nightlifeZoneVenue(era, tier, roll), nl],
    ]);
  }

  // Industrial zone
  const pickInd = (rVal: number, opts: ReadonlyArray<readonly [StructureType, number]>): StructureType =>
    weightedPick(rVal, diversifyZoneOptions(ctx, t, opts));

  if (techDistrict && tier >= 2) {
    if (tier === 3) {
      return pickInd(roll, [
        ['office_tower', 0.34],
        ['data_center', era >= 3 ? 0.28 : 0],
        ['electronics_plant', era >= 3 ? 0.26 : 0],
        ['pharma_lab', era >= 3 ? 0.24 : 0],
        ['semiconductor_fab', era >= 3 ? 0.2 : 0],
        ['factory', 0.2],
      ]);
    }
    return pickInd(roll, [
      ['business_park', 0.42],
      ['logistics_hub', 0.24],
      ['workshop', 0.22],
      ['furniture_mill', 0.14],
      ['food_plant', 0.14],
    ]);
  }
  // A coal seam or oil field is kept for its own decree (no lumber camp or stone mine on one), and a stone mine needs a
  // real stone or gold-ore deposit: a bare hill or scorched rock no longer counts, so a mining district only mines its
  // deposits.
  const onReservedDeposit = isReservedDeposit(t);
  if (spec === 'forestry' && tier <= 2 && !(tier === 1 && onReservedDeposit)) {
    return tier === 1 ? 'lumber_camp' : pickInd(roll, [['furniture_mill', 0.52], ['workshop', 0.36], ['logistics_hub', era >= 2 ? 0.18 : 0]]);
  }
  if (spec === 'mining' && tier <= 2 && hasStoneDeposit(t)) {
    return 'mine';
  }
  if (spec === 'agri_food' && tier <= 2) {
    return tier === 1
      ? 'farm'
      : pickInd(roll, [
          ['granary', 0.38],
          ['food_plant', 0.32],
          ['brewery', 0.26],
          ['logistics_hub', era >= 2 ? 0.16 : 0],
        ]);
  }

  // What the city is short of tilts the odds (weights only: no rng draw is added, skipped or reordered). A need counts
  // only where the new building would serve something right here, and each pick spends one from the per-tick budget,
  // because a pass builds 8-12 lots that all see the same food and goods numbers.
  const tilt = needs ? industrialTilt(ctx, t, tier, needs) : NO_INDUSTRIAL_TILT;
  const settle = (st: StructureType): StructureType => {
    if (!needs) return st;
    if (st === 'granary' && tilt.granary > 0) needs.granaries--;
    else if ((st === 'warehouse' || st === 'logistics_hub') && tilt.warehouse > 0) needs.warehouses--;
    else if (
      (st === 'workshop' ||
        st === 'food_plant' ||
        st === 'brewery' ||
        st === 'furniture_mill' ||
        st === 'textile_plant' ||
        st === 'factory' ||
        st === 'auto_plant' ||
        st === 'electronics_plant' ||
        st === 'pharma_lab' ||
        st === 'steel_mill' ||
        st === 'semiconductor_fab') &&
      tilt.goodsMult > 1
    ) {
      needs.goodsMakers--;
    }
    return st;
  };

  if (tier === 1) {
    if (!onReservedDeposit && (t.terrain === 'forest' || t.resourceNode === 'timber')) return 'lumber_camp';
    if (hasStoneDeposit(t)) return 'mine';
    const fertile = t.terrain === 'fertile' || t.fertility >= 62 || era === 1;
    const options: Array<readonly [StructureType, number]> = [
      ['farm', fertile ? 0.2 + t.fertility / 400 : 0],
      ['workshop', (0.62 + workers * 0.22) * tilt.goodsMult],
    ];
    if (tilt.granary > 0) options.push(['granary', tilt.granary]);
    return settle(pickInd(roll, options));
  }
  if (tier === 2) {
    // Mix Tier-2 workshops, specialty light-industrial plants, forges & logistics hubs (Tier-3 heavy plants wait for Tier-3 lots).
    // Keep baseline non-tilt weights summing to ~1.0 so urgent granary/warehouse tilts keep their full priority.
    const lightGoodsLift = 1 + (tilt.goodsMult - 1) * 0.5;
    const options: Array<readonly [StructureType, number]> = [
      ['workshop', (0.24 + workers * 0.12) * tilt.goodsMult],
      ['forge', 0.12],
      ['food_plant', 0.13 * lightGoodsLift],
      ['brewery', 0.11 * lightGoodsLift],
      ['furniture_mill', 0.12 * lightGoodsLift],
      ['textile_plant', era >= 2 ? 0.12 * tilt.goodsMult : 0],
      ['logistics_hub', era >= 2 ? 0.12 + freight * 0.12 + (tier >= 3 ? tilt.warehouse : 0) : 0],
      ['warehouse', 0.09 + freight * 0.14 + tilt.warehouse],
    ];
    if (tilt.granary > 0) options.push(['granary', tilt.granary]);
    return settle(pickInd(roll, options));
  }
  // Tier 3 Industrial: heavy manufactories, auto plants, steel mills, clean tech & pharma labs
  if (educatedCity && lv >= 68 && roll < 0.2) {
    return settle(
      pickInd(roll / 0.2, [
        ['office_tower', 0.45],
        ['data_center', era >= 3 ? 0.3 : 0],
        ['semiconductor_fab', era >= 3 ? 0.28 : 0],
      ])
    );
  }
  const r3 = draw ? draw() : ctx.rng();
  return settle(
    pickInd(r3, [
      ['factory', (0.34 + workers * 0.16) * tilt.goodsMult],
      ['auto_plant', era >= 2 ? (0.24 + workers * 0.12) * tilt.goodsMult : 0],
      ['steel_mill', era >= 2 ? (0.18 + freight * 0.14) * tilt.goodsMult : 0],
      ['electronics_plant', era >= 3 ? (0.24 + (civ?.educationLevel ?? 25) / 250) * tilt.goodsMult : 0],
      ['pharma_lab', era >= 3 ? (0.22 + (civ?.educationLevel ?? 25) / 260) * tilt.goodsMult : 0],
      ['semiconductor_fab', era >= 3 ? (0.16 + (civ?.educationLevel ?? 25) / 260) * tilt.goodsMult : 0],
    ])
  );
}

/** Odds added to the industrial picker for one lot, from the city's open needs and what stands around the lot. */
interface IndustrialTilt {
  granary: number;
  warehouse: number;
  goodsMult: number;
}

const NO_INDUSTRIAL_TILT: IndustrialTilt = { granary: 0, warehouse: 0, goodsMult: 1 };
/**
 * The pool's other weights add up to about 1, so a weight of 4 sends roughly four lots in five to the needed
 * building until the budget runs out. That is the "strong tilt" the player asked for.
 */
const NEEDED_BUILDING_WEIGHT = 4;
/** A goods shortfall makes workshops and factories this many times likelier. */
const GOODS_GAP_WEIGHT_MULT = 2.5;

function industrialTilt(ctx: WorldContext, t: Tile, tier: ZoneDensity, needs: IndustrialNeeds): IndustrialTilt {
  const wantsGranary = needs.granaries > 0 && tier <= 2;
  const wantsWarehouse = needs.warehouses > 0 && tier >= 2;
  const goodsMult = needs.goodsMakers > 0 ? GOODS_GAP_WEIGHT_MULT : 1;
  if (!wantsGranary && !wantsWarehouse) return goodsMult === 1 ? NO_INDUSTRIAL_TILT : { granary: 0, warehouse: 0, goodsMult };
  const near = scanLocalIndustrySupport(ctx, t.x, t.y, t.ownerCivId);
  return {
    granary: wantsGranary && near.unsuppliedFarms > 0 ? NEEDED_BUILDING_WEIGHT : 0,
    warehouse: wantsWarehouse && (near.unsuppliedIndustry >= 2 || near.freightNode) ? NEEDED_BUILDING_WEIGHT : 0,
    goodsMult,
  };
}

/**
 * True when `st` is already a valid member of `pickArchetypeForZone`'s pool for `(zone, tier)` on `t`,
 * preventing Tier-2 shops/workshops or Industrial farms/granaries/tech-offices from perpetually churning
 * back to Lv.1 on every tick instead of leveling up vertically.
 */
export function isArchetypeValidForZoneTier(
  ctx: WorldContext,
  t: Tile,
  st: StructureType,
  zone: Exclude<ZoneCategory, 'none'>,
  tier: ZoneDensity
): boolean {
  const civ = ctx.getCiv(t.ownerCivId);
  const era = civ?.era ?? 1;
  const district = getDistrictForTile(ctx, t);
  const spec = district?.specialization ?? 'general';

  if (zone === 'residential') {
    if (tier === 1) return st === 'house' || st === 'villa';
    if (tier === 2) return st === 'townhouse' || st === 'villa';
    return st === 'apartment';
  }

  if (zone === 'mixed') {
    if (tier === 1) return st === 'shophouse';
    if (tier === 2) return era >= 2 ? st === 'mixed_block' : st === 'shophouse';
    return era >= 3 ? st === 'mixed_tower' : era >= 2 ? st === 'mixed_block' : st === 'shophouse';
  }

  const techDistrict = Boolean(civ && civ.era >= 2) && spec === 'tech_office';
  const financialDistrict = Boolean(civ && civ.era >= 2) && spec === 'financial_district';

  if (zone === 'commercial') {
    if (st === 'grand_hotel' && era >= 2 && tier >= 2 && (spec === 'tourism_leisure' || spec === 'nightlife_quarter')) {
      return true;
    }
    if (spec === 'tourism_leisure') {
      if (tier === 1) return st === 'tavern' || st === 'bistro' || st === 'market';
      if (tier === 2) {
        if (era < 2) return st === 'bistro' || st === 'tavern' || st === 'market';
        return (
          st === 'taproom' ||
          st === 'cocktail_bar' ||
          st === 'boutique_arcade' ||
          st === 'showroom' ||
          st === 'grand_hotel'
        );
      }
      return (
        st === 'emporium' ||
        (era >= 2 && (st === 'department_store' || st === 'grand_hotel'))
      );
    }
    if (isNightlifeVenue(st) && STRUCTURE_DEFS[st].minEra <= era && nightlifeZoneTiers(st).includes(tier)) {
      return true;
    }
    if (tier === 1) return st === 'tavern' || st === 'bistro' || st === 'grocer' || st === 'market';
    if (tier === 2) {
      if (
        (techDistrict || financialDistrict) &&
        (st === 'business_park' || st === 'showroom' || st === 'boutique_arcade' || st === 'bank' || (era >= 2 && st === 'cocktail_bar'))
      ) {
        return true;
      }
      return (
        st === 'bank' ||
        (era >= 2 &&
          (st === 'taproom' ||
            st === 'cocktail_bar' ||
            st === 'boutique_arcade' ||
            st === 'business_park' ||
            st === 'showroom'))
      );
    }
    return (
      st === 'emporium' ||
      (era >= 2 && (st === 'office_tower' || st === 'department_store')) ||
      (era >= 3 && st === 'data_center')
    );
  }

  // Industrial zone
  if (techDistrict && tier >= 2) {
    if (tier === 3) {
      return (
        st === 'office_tower' ||
        st === 'factory' ||
        (era >= 3 && (st === 'data_center' || st === 'electronics_plant' || st === 'pharma_lab' || st === 'semiconductor_fab'))
      );
    }
    if (st === 'business_park' || st === 'logistics_hub' || st === 'workshop' || st === 'furniture_mill' || st === 'food_plant') return true;
  }
  // Mirrors the picker above, tile for tile: a coal seam or oil field is never given a lumber camp, and only a real deposit is given a
  // mine. Off a deposit the ordinary pool below applies; a mine already standing there stays valid (built mines are
  // grandfathered, so the upgrade scan never tears one down for the new rule).
  if (spec === 'forestry' && tier <= 2 && !(tier === 1 && isReservedDeposit(t))) {
    return tier === 1 ? st === 'lumber_camp' : st === 'furniture_mill' || st === 'workshop' || (era >= 2 && st === 'logistics_hub');
  }
  if (spec === 'mining' && tier <= 2) {
    if (hasStoneDeposit(t)) return st === 'mine';
    if (st === 'mine') return true;
  }
  if (spec === 'agri_food' && tier <= 2) {
    return tier === 1 ? st === 'farm' : st === 'granary' || st === 'food_plant' || st === 'brewery' || (era >= 2 && st === 'logistics_hub');
  }
  if (tier === 1) {
    return (
      st === 'lumber_camp' || st === 'mine' || st === 'farm' || st === 'workshop' || st === 'granary'
    );
  }
  if (tier === 2) {
    return (
      st === 'workshop' ||
      st === 'forge' ||
      st === 'food_plant' ||
      st === 'brewery' ||
      st === 'furniture_mill' ||
      (era >= 2 && (st === 'textile_plant' || st === 'logistics_hub')) ||
      st === 'warehouse' ||
      st === 'granary'
    );
  }
  return (
    st === 'factory' ||
    (era >= 2 && (st === 'office_tower' || st === 'auto_plant' || st === 'steel_mill')) ||
    (era >= 3 && (st === 'electronics_plant' || st === 'pharma_lab' || st === 'semiconductor_fab' || st === 'data_center'))
  );
}

export function createEmptyReport(ctx: WorldContext, civ: Civilization): CitySystemsReport {
  const phase = getRushHourPhase(ctx.dayTime);
  return {
    civId: civ.id,
    workforce: getCivActiveWorkforce(civ),
    jobsAvailable: 12,
    comJobs: 4,
    indJobs: 4,
    employmentPct: 100,
    staffingMult: 1,
    goodsProduced: 10,
    goodsDemanded: 10,
    supplyChainPct: 100,
    retailMult: 1,
    roadTiles: 0,
    connectedRoadPct: 100,
    avgTraffic: 0,
    congestedRoads: 0,
    poweredPct: 0,
    wateredPct: 100,
    unroadedBuildings: 0,
    unwateredBuildings: 0,
    unpoweredBuildings: 0,
    joblessBuildings: 0,
    waterStageActive: false,
    powerStageActive: false,
    powerDemand: 1,
    powerCapacity: 0,
    powerLoadPct: 0,
    seasonPowerMult: 1,
    nightPowerMult: 1,
    ferryLinesCount: 0,
    avgLandValue: 45,
    avgPollution: 0,
    transitPct: 0,
    transitLinesCount: 0,
    servicePct: 0,
    avgWaste: 0,
    avgCrime: 0,
    educationLevel: civ.educationLevel ?? 25,
    officeCount: 0,
    districtCount: 0,
    rushHourPhase: phase.id,
    rushHourLabel: `${phase.icon} ${phase.label}`,
    foodConsumedPerTick: 0,
    taxGoldPerTick: 0,
    ordinanceUpkeepPerTick: 0,
    sectors: [],
    workforceTiers: civ.workforce,
    demographics: civ.demographics,
    migration: civ.migration,
    archaeology: civ.archaeology,
    tourism: civ.tourism,
  };
}

export interface DetailedRciDemand extends RciDemand {
  resReason: string;
  comReason: string;
  indReason: string;
  resDetail: string;
  comDetail: string;
  indDetail: string;
  openJobs: number;
  vacancy: number;
}

/** Residential demand nudge from the city's mood (sim/happiness.ts): happy cities draw newcomers, unhappy ones repel them. */
function moodDemandPull(ctx: WorldContext, civId: number): number {
  const tone = getLastCivTone(ctx, civId);
  return tone ? clamp((tone.mood - 50) * 0.16, -MOOD_DEMAND_SWING, MOOD_DEMAND_SWING) : 0;
}

export function computeDetailedRciDemand(
  ctx: WorldContext,
  civ: Civilization,
  sysOpt?: CitySystemsReport
): DetailedRciDemand {
  const sys = sysOpt ?? evaluateCitySystems(ctx).get(civ.id) ?? createEmptyReport(ctx, civ);
  const activeRoutes = ctx.tradeRoutes.filter(
    (r) => r.active && (r.fromCivId === civ.id || r.toCivId === civ.id)
  ).length;

  const workforce = sys.workforce;
  const jobsAvailable = sys.jobsAvailable;
  const openJobs = jobsAvailable - workforce;
  const vacancy = Math.max(0, civ.housingCap - civ.population);
  const occupancyRatio = civ.housingCap > 0 ? civ.population / civ.housingCap : 1.15;

  const flatTaxRate = civ.taxRate ?? 9;
  const resTaxRate = civ.taxPolicy ? civ.taxPolicy.residentialTaxPct : flatTaxRate;
  const comTaxRate = civ.taxPolicy ? civ.taxPolicy.commercialTaxPct : flatTaxRate;
  const indTaxRate = civ.taxPolicy ? civ.taxPolicy.industrialTaxPct : flatTaxRate;
  // [feat-budget-emergency]
  // A split R/C/I schedule (the budget panel) uses the curved pull (sim/budget.ts taxDemandPull: diminishing lift
  // below 9 %, growing drain above, same -18..+14 bounds); a flat rate keeps the old linear pull.
  const resTaxPull = civ.taxPolicy ? taxDemandPull(resTaxRate) : clamp((9 - resTaxRate) * 2.5, -18, 14);
  const comTaxPull = civ.taxPolicy ? taxDemandPull(comTaxRate) : clamp((9 - comTaxRate) * 2.5, -18, 14);
  const indTaxPull = civ.taxPolicy ? taxDemandPull(indTaxRate) : clamp((9 - indTaxRate) * 2.5, -18, 14);
  // [/feat-budget-emergency]
  const nightBonus = civ.ordinances?.night_markets ? 7 : 0;
  const clinicBonus = civ.ordinances?.free_clinics ? 5 : 0;

  // 1) Residential Demand: driven by Open Jobs magnet + Housing Occupancy + Food/Health/Tax appeal
  const occupancyPull = clamp((occupancyRatio - 0.65) * 85, -24, 34);
  const jobPull = openJobs >= 0 ? Math.min(30, openJobs * 0.45) : Math.max(-22, openJobs * 0.4);
  const foodPull = civ.food >= 25 ? 10 : civ.food >= 10 ? 2 : -22;
  const healthPull = clamp((civ.health - 55) * 0.3, -15, 12);
  const residential = clamp(
    Math.round(44 + occupancyPull + jobPull + foodPull + healthPull + resTaxPull + clinicBonus + moodDemandPull(ctx, civ.id)),
    5,
    98
  );

  const resReason =
    civ.food < 10
      ? 'Food Low'
      : vacancy <= 3
        ? 'Cap Full'
        : openJobs >= 12
          ? `+${openJobs} Jobs`
          : openJobs <= -12
            ? 'Jobs Low'
            : occupancyRatio < 0.62
              ? 'Open Beds'
              : 'Steady';
  const resDetail =
    vacancy <= 3
      ? `Housing is full (${civ.population}/${civ.housingCap}) — build or zone Residential so newcomers can move in.`
      : openJobs >= 12
        ? `${openJobs} open job(s) are attracting families (${vacancy} open beds available).`
        : openJobs <= -12
          ? `${Math.abs(openJobs)} citizens need jobs — add Commercial or Industrial to boost Residential pull.`
          : `${vacancy} open housing spot(s) across ${civ.housingCap} capacity.`;

  // 2) Commercial Demand: normalized against population, land value & trade routes so it scales cleanly at any city size
  const targetComJobs = Math.max(
    10,
    Math.round(civ.population * 0.28 + Math.max(0, sys.avgLandValue - 40) * 0.35 + activeRoutes * 5 + eraWeight(civ.era) * 3)
  );
  const comRatio = clamp((targetComJobs - sys.comJobs) / Math.max(12, targetComJobs), -0.9, 1.1);
  const unempComPull = openJobs < 0 ? Math.min(20, Math.abs(openJobs) * 0.35) : 0;
  const shopPull = Math.round(customerPull(civ.cityMarket) * marketRamp(ctx, civ)); // cityMarket.ts: 0 for dead civs or Infinite Mana
  const supplyPull = sys.supplyChainPct >= 95 ? 8 : sys.supplyChainPct < 65 ? -8 : 0;
  const commercial = clamp(
    Math.round(48 + comRatio * 44 + unempComPull + supplyPull + shopPull + comTaxPull * 0.8 + nightBonus),
    5,
    98
  );

  const officesReady = civ.era >= 2 && (civ.educationLevel ?? 25) >= 58;
  const comReason =
    sys.supplyChainPct < 65
      ? 'Goods Low'
      : shopPull <= -10
        ? 'Few Buyers'
        : sys.comJobs < targetComJobs * 0.72
          ? officesReady
            ? 'Offices'
            : 'Shops Low'
          : openJobs <= -12
            ? 'Jobs Low'
            : comRatio < -0.25
              ? 'Served'
              : officesReady
                ? 'Offices OK'
                : 'Steady';
  const comDetail =
    sys.supplyChainPct < 65
      ? `Shops only have ${sys.supplyChainPct}% goods supply — zone Industrial blocks or add Factories, Logistics Hubs, Freight Rail Depots, or Port Imports.`
      : shopPull <= -10
        ? 'There are more shops than customers, so each one earns less. Bring in residents, jobs or visitors before adding more.'
        : `Commercial provides ${sys.comJobs} / ~${targetComJobs} desired retail & office jobs.`;

  // 3) Industrial Demand: normalized against Supply Chain deficit, unemployed workers & raw materials
  const goodsGapRatio = clamp(
    (sys.goodsDemanded - sys.goodsProduced) / Math.max(10, sys.goodsDemanded),
    -0.85,
    1.15
  );
  const unempIndPull =
    openJobs < 0 ? Math.min(24, Math.abs(openJobs) * 0.42) : openJobs > 32 && sys.supplyChainPct >= 105 ? -14 : 0;
  const materialPull = (civ.wood < 45 ? 10 : 0) + (civ.stone < 35 ? 10 : 0);
  const industrial = clamp(
    Math.round(46 + goodsGapRatio * 48 + unempIndPull + materialPull + indTaxPull * 0.5),
    5,
    98
  );

  const indReason =
    sys.supplyChainPct < 88
      ? 'Goods Low'
      : civ.wood < 45 || civ.stone < 35
        ? 'Materials'
        : openJobs <= -12
          ? 'Jobs Low'
          : openJobs >= 32 && sys.supplyChainPct >= 105
            ? 'Workers'
            : sys.supplyChainPct >= 125
              ? 'Surplus'
              : 'Steady';
  const indDetail = `Producing ${Math.round(sys.goodsProduced)} / ${sys.goodsDemanded} demanded goods (${sys.supplyChainPct}% supply chain, ${sys.indJobs} ind. jobs).`;

  return {
    residential,
    commercial,
    industrial,
    resReason,
    comReason,
    indReason,
    resDetail,
    comDetail,
    indDetail,
    openJobs,
    vacancy,
  };
}

export function computeRciDemand(ctx: WorldContext, civ: Civilization, sysOpt?: CitySystemsReport): RciDemand {
  const d = computeDetailedRciDemand(ctx, civ, sysOpt);
  return { residential: d.residential, commercial: d.commercial, industrial: d.industrial };
}
