import {
  BridgeKind,
  CameraRotation,
  CivDoctrine,
  Civilization,
  Coord,
  DeityAspectId,
  DepartmentBudget,
  DepartmentBudgetId,
  EraId,
  MegaWonderDef,
  MilitaryStance,
  MusterRoleChoice,
  OverlayMode,
  ParkCapStyle,
  ParkStyle,
  PlazaStyle,
  RoadStyle,
  StructureType,
  Tile,
  ToolId,
  UnitRole,
  WarRelicId,
  WarRelicState,
  WorldContext,
  ZoneCategory,
  ZoneDensity,
} from '../types.ts';
// [feat-budget-emergency]
import { serviceFundingDeptMult } from './budget.ts';
import { WAR_MEMORIAL_COST_GOLD, WAR_MEMORIAL_HAPPINESS, WAR_MEMORIAL_RADIUS } from './war/warEconomyConfig.ts';
import type { ServiceFundingId } from '../types.ts'; // [review-fix]
// [/feat-budget-emergency]

export interface EraDef {
  id: EraId;
  name: string;
  shortName: string;
  knowledgeReq: number;
  popReq: number;
  boatName: string;
  soldierName: string;
  siegeName: string;
  warshipName: string;
  airshipName: string;
  wonderName: string;
  roofColor: string;
  wallColor: string;
  description: string;
}

export const ERA_DEFS: Record<EraId, EraDef> = {
  1: {
    id: 1,
    name: 'Age I: Dawn',
    shortName: 'I · Dawn',
    knowledgeReq: 0,
    popReq: 0,
    boatName: 'Dugout Canoe',
    soldierName: 'Tribal Spearman',
    siegeName: 'Battering Ram',
    warshipName: 'War Canoe',
    airshipName: 'Sky Kite',
    wonderName: 'Sun Megalith',
    roofColor: '#a16207',
    wallColor: '#d6d3d1',
    description: 'Bonfire camps, thatched huts, standing megaliths, and dugout canoes.',
  },
  2: {
    id: 2,
    name: 'Age II: Kingdoms',
    shortName: 'II · Kingdoms',
    knowledgeReq: 120,
    popReq: 16,
    boatName: 'Royal Caravel',
    soldierName: 'Plated Knight',
    siegeName: 'Trebuchet',
    warshipName: 'Royal Galleon',
    airshipName: 'Clockwork Dirigible',
    wonderName: 'Grand Colosseum',
    roofColor: '#1d4ed8',
    wallColor: '#cbd5e1',
    description: 'Marble forums, castle keeps, timber-gabled townhouses, windmills, cathedrals, and cobbled roads.',
  },
  3: {
    id: 3,
    name: 'Age III: Metropolis',
    shortName: 'III · Metropolis',
    knowledgeReq: 400,
    popReq: 36,
    boatName: 'Cargo Liner',
    soldierName: 'Aegis Vanguard',
    siegeName: 'Pulse Artillery',
    warshipName: 'Aegis Cruiser',
    airshipName: 'Aegis Zeppelin',
    wonderName: 'Sky Arcology',
    roofColor: '#0284c7',
    wallColor: '#94a3b8',
    description: 'Steel towers, highways, subways, airdocks, and astral spires like the Pantheon Spire.',
  },
};

/** Snapshot schemaRevision from which saves store the three ages (older saves stored five). */
export const ERA_SCHEMA_REVISION = 8;

/** The last age. */
export const MAX_ERA: EraId = 3;

/**
 * Map an age stored by a save from before the three-age system (schemaRevision < 8, ages I–V) onto today's ages:
 * I → I, II–III → II, IV–V → III. Anything unreadable becomes Age I.
 */
export function migrateLegacyEra(old: unknown): EraId {
  const n = Math.round(Number(old));
  if (!Number.isFinite(n) || n <= 1) return 1;
  return n <= 3 ? 2 : 3;
}

/**
 * How strongly an age counts in balance formulas (yields, HP, housing, unit stats). The numbers were tuned when
 * there were five ages; this keeps them: Age I weighs 1, Age II 3 and Age III 4, the old medieval and modern steps.
 */
export function eraWeight(age: number): number {
  return age <= 1 ? 1 : age >= 3 ? 4 : 3;
}

/** Clamp a stored age (current schema) into range. */
export function clampEra(v: unknown): EraId {
  const n = Math.round(Number(v));
  if (!Number.isFinite(n) || n <= 1) return 1;
  return n >= 3 ? 3 : 2;
}

export interface CivPreset {
  id: number;
  name: string;
  color: string;
  accentColor: string;
  doctrine: CivDoctrine;
  motto: string;
}

export const CIV_PRESETS: CivPreset[] = [
  {
    id: 1,
    name: 'Solaris',
    color: '#f59e0b',
    accentColor: '#fef08a',
    doctrine: 'balanced',
    motto: 'Children of the Sunlit Hearth',
  },
  {
    id: 2,
    name: 'Azurea',
    color: '#38bdf8',
    accentColor: '#bae6fd',
    doctrine: 'peaceful',
    motto: 'Mariners of the Tides & Stars',
  },
  {
    id: 3,
    name: 'Sylvan',
    color: '#34d399',
    accentColor: '#bbf7d0',
    doctrine: 'balanced',
    motto: 'Wardens of the Deepwood',
  },
];

export interface StructureDef {
  type: StructureType;
  label: string;
  woodCost: number;
  stoneCost: number;
  goldCost: number;
  maxHp: number;
  housing: number;
  minEra: EraId;
  territoryRadius: number;
  summary: string;
}

/**
 * A working Coal Mine digs this many tons of coal out of its seam every macro tick (capped by what is left in the
 * seam). The economy step adds it to the civ's coal stock and takes the same amount out of the seam.
 */
export const COAL_MINE_YIELD_PER_TICK = 2.4;
/** What a working Coal Mine takes out of its own seam every macro tick: the same amount it yields. */
export const COAL_MINE_DRAIN_PER_TICK = 2.4;

/** The share of the coal stockpile that sells for gold every macro tick. */
export const COAL_SALE_FRACTION = 0.25;
/**
 * Gold paid per ton of coal sold. A Coal Mine at steady state sells what it digs (2.4 tons a tick), so it earns
 * 2.4 x 0.4 = 0.96 gold a tick. That is small next to a city's income: a starting city earns roughly 25 gold a tick, and
 * a Workshop alone adds about 1.2. (A mine in the economy yields stone only and pays no gold, so coal is not priced
 * against a mine.) coalSales.test.ts pins the price at no more than half a gold a ton and a steady mine at under 1 gold
 * a tick, so a retune cannot turn coal into a gold engine.
 */
export const COAL_PRICE_GOLD = 0.4;

/** A coal stockpile under this many tons is sold off whole, so the stock ends at exactly 0. */
export const COAL_SALE_CLEARANCE_TONS = 0.05;

/**
 * What the coal stockpile sells this macro tick: `COAL_SALE_FRACTION` of what is held, and all of it once under `COAL_SALE_CLEARANCE_TONS`,
 * so the stock ends at exactly 0 instead of shrinking by a quarter forever. Pure: never more than is held, never
 * negative, and nothing for an empty or NaN stock. The caller removes `tons` from the stock and credits `gold`.
 */
export const RESOURCE_RESERVE_FLOOR_TONS = 40;

export function coalSaleForPolicy(
  stock: number,
  policy: 'export' | 'balanced' | 'reserve' = 'export'
): { tons: number; gold: number } {
  if (!(stock > 0) || policy === 'reserve') return { tons: 0, gold: 0 };
  if (policy === 'balanced') {
    const excess = stock - RESOURCE_RESERVE_FLOOR_TONS;
    if (!(excess > 0)) return { tons: 0, gold: 0 };
    const tons = excess < COAL_SALE_CLEARANCE_TONS ? excess : excess * 0.15;
    return { tons, gold: tons * COAL_PRICE_GOLD };
  }
  const tons = stock < COAL_SALE_CLEARANCE_TONS ? stock : stock * COAL_SALE_FRACTION;
  return { tons, gold: tons * COAL_PRICE_GOLD };
}

export function coalSale(stock: number): { tons: number; gold: number } {
  return coalSaleForPolicy(stock, 'export');
}

// [feat-resource-deposits-oil] Oil: a derrick pumps its field down and the stockpile sells for gold every macro tick.
/** A working Oil Derrick pumps this many tons of oil out of its field every macro tick (capped by what is left). */
export const OIL_DERRICK_YIELD_PER_TICK = 3.0;
/** What a working Oil Derrick takes out of its own field every macro tick: the same amount it yields. */
export const OIL_DERRICK_DRAIN_PER_TICK = 3.0;

/** The share of the oil stockpile that sells for gold every macro tick. */
export const OIL_SALE_FRACTION = 0.25;
/**
 * Gold paid per ton of oil sold. A derrick at steady state sells what it pumps (3 tons a tick), so it earns
 * 3 x 0.3 = 0.9 gold a tick: small next to a starting city's ~25 gold a tick. A Refinery doubles this price.
 */
export const OIL_PRICE_GOLD = 0.3;
/** The price per ton while a finished Refinery stands. A second refinery adds nothing. */
export const OIL_REFINED_PRICE_GOLD = 0.6;

/** An oil stockpile under this many tons is sold off whole, so the stock ends at exactly 0. */
export const OIL_SALE_CLEARANCE_TONS = 0.05;

/** Under the Reserve policy a ton of oil burned in a gas plant covers this many times its sale price in fuel. */
export const RESERVE_OIL_VALUE_MULT = 1.25;

/** Gold per ton of oil right now: the refined price while a finished Refinery stands, the crude price otherwise. */
export function oilPriceGold(refined: boolean): number {
  return refined ? OIL_REFINED_PRICE_GOLD : OIL_PRICE_GOLD;
}

/**
 * What the oil stockpile sells this macro tick: `OIL_SALE_FRACTION` of what is held, and all of it once under
 * `OIL_SALE_CLEARANCE_TONS`, so the stock ends at exactly 0. Pure, same rule as `coalSale`: never more than is held,
 * never negative, nothing for an empty or NaN stock. The caller removes `tons` from the stock and credits `gold`.
 */
export function oilSaleForPolicy(
  stock: number,
  refined: boolean,
  policy: 'export' | 'balanced' | 'reserve' = 'export'
): { tons: number; gold: number } {
  if (!(stock > 0) || policy === 'reserve') return { tons: 0, gold: 0 };
  if (policy === 'balanced') {
    const excess = stock - RESOURCE_RESERVE_FLOOR_TONS;
    if (!(excess > 0)) return { tons: 0, gold: 0 };
    const tons = excess < OIL_SALE_CLEARANCE_TONS ? excess : excess * 0.15;
    return { tons, gold: tons * oilPriceGold(refined) };
  }
  const tons = stock < OIL_SALE_CLEARANCE_TONS ? stock : stock * OIL_SALE_FRACTION;
  return { tons, gold: tons * oilPriceGold(refined) };
}

export function oilSale(stock: number, refined: boolean): { tons: number; gold: number } {
  return oilSaleForPolicy(stock, refined, 'export');
}

export const STRUCTURE_DEFS: Record<StructureType, StructureDef> = {
  none: {
    type: 'none',
    label: 'Empty Land',
    woodCost: 0,
    stoneCost: 0,
    goldCost: 0,
    maxHp: 0,
    housing: 0,
    minEra: 1,
    territoryRadius: 0,
    summary: 'Unclaimed or open terrain.',
  },
  road: {
    type: 'road',
    label: 'Road',
    woodCost: 2,
    stoneCost: 1,
    goldCost: 0,
    maxHp: 80,
    housing: 0,
    minEra: 1,
    territoryRadius: 1,
    summary: 'Speeds up villagers and traders (+55% speed). Upgrades cleanly per Age.',
  },
  bridge: {
    type: 'bridge',
    label: 'Bridge',
    woodCost: 6,
    stoneCost: 4,
    goldCost: 0,
    maxHp: 110,
    housing: 0,
    minEra: 1,
    territoryRadius: 1,
    summary: 'Carries land traffic cleanly over shallow water.',
  },
  town_hall: {
    type: 'town_hall',
    label: 'Capitol / Town Hall',
    woodCost: 30,
    stoneCost: 20,
    goldCost: 0,
    maxHp: 500,
    housing: 8,
    minEra: 1,
    territoryRadius: 10,
    summary: 'Heart of a civilization. Stores resources, trains leaders, and marks Era.',
  },
  house: {
    type: 'house',
    label: 'Cottage Dwelling',
    woodCost: 10,
    stoneCost: 2,
    goldCost: 0,
    maxHp: 120,
    housing: 6,
    minEra: 1,
    territoryRadius: 2,
    summary: 'Light residential dwelling (+6 base Housing) that evolves across Ages and levels.',
  },
  townhouse: {
    type: 'townhouse',
    label: 'Row Townhouse',
    woodCost: 14,
    stoneCost: 8,
    goldCost: 4,
    maxHp: 175,
    housing: 12,
    minEra: 1,
    territoryRadius: 2,
    summary: 'Medium-density row housing (+12 base Housing, scales strongly per Age & level).',
  },
  villa: {
    type: 'villa',
    label: 'Garden Villa',
    woodCost: 14,
    stoneCost: 10,
    goldCost: 8,
    maxHp: 170,
    housing: 10,
    minEra: 1,
    territoryRadius: 3,
    summary: 'Affluent garden estate (+10 Housing, +Gold/+Lore, and comfort blessing aura r=2).',
  },
  apartment: {
    type: 'apartment',
    label: 'Apartment High-Rise',
    woodCost: 20,
    stoneCost: 18,
    goldCost: 12,
    maxHp: 260,
    housing: 22,
    minEra: 1,
    territoryRadius: 3,
    summary: 'High-density multi-story complex (+22 base Housing) fueling rapid metropolitan growth.',
  },
  farm: {
    type: 'farm',
    label: 'Granary Farm',
    woodCost: 8,
    stoneCost: 0,
    goldCost: 0,
    maxHp: 90,
    housing: 0,
    minEra: 1,
    territoryRadius: 2,
    summary: 'Cultivates golden wheat & food crops for villagers to harvest.',
  },
  lumber_camp: {
    type: 'lumber_camp',
    label: 'Lumber Mill',
    woodCost: 10,
    stoneCost: 2,
    goldCost: 0,
    maxHp: 120,
    housing: 0,
    minEra: 1,
    territoryRadius: 2,
    summary: 'Processes timber from nearby groves into wood stockpiles.',
  },
  mine: {
    type: 'mine',
    label: 'Stone & Ore Mine',
    woodCost: 12,
    stoneCost: 4,
    goldCost: 0,
    maxHp: 150,
    housing: 0,
    minEra: 1,
    territoryRadius: 2,
    summary: 'Quarries stone and ore from a stone or gold-ore deposit.',
  },
  coal_mine: {
    type: 'coal_mine',
    label: 'Coal Mine',
    woodCost: 12,
    stoneCost: 4,
    goldCost: 0,
    maxHp: 150,
    housing: 0,
    minEra: 1,
    territoryRadius: 2,
    summary: 'Digs coal out of a coal seam, one load a tick, until the seam runs dry. Coal sells for gold.',
  },
  oil_derrick: {
    type: 'oil_derrick',
    label: 'Oil Derrick',
    woodCost: 16,
    stoneCost: 8,
    goldCost: 20,
    maxHp: 150,
    housing: 0,
    minEra: 2,
    territoryRadius: 2,
    summary: `Pumps oil from an oil field, ${OIL_DERRICK_YIELD_PER_TICK} tons a tick, until the field runs dry. Oil sells for gold.`,
  },
  refinery: {
    type: 'refinery',
    label: 'Oil Refinery',
    woodCost: 20,
    stoneCost: 40,
    goldCost: 80,
    maxHp: 220,
    housing: 0,
    minEra: 3,
    territoryRadius: 2,
    summary: `Refines your oil: while one stands, oil sells for ${OIL_REFINED_PRICE_GOLD} gold a ton instead of ${OIL_PRICE_GOLD}. One is enough.`,
  },
  // [feat-resource-deposits-fish-game]
  hunting_lodge: {
    type: 'hunting_lodge',
    label: 'Hunting Lodge',
    woodCost: 14,
    stoneCost: 4,
    goldCost: 0,
    maxHp: 120,
    housing: 0,
    minEra: 1,
    territoryRadius: 3,
    summary: 'Sends a hunter after deer nearby and keeps a small herd around it. The more open woods and meadow around it, the more game.',
  },
  // [/feat-resource-deposits-fish-game]
  workshop: {
    type: 'workshop',
    label: 'Artisan Workshop',
    woodCost: 12,
    stoneCost: 6,
    goldCost: 2,
    maxHp: 145,
    housing: 0,
    minEra: 1,
    territoryRadius: 2,
    summary: 'Light urban craftworks producing Wood, Stone, and Gold on any dry land.',
  },
  warehouse: {
    type: 'warehouse',
    label: 'Supply Warehouse',
    woodCost: 14,
    stoneCost: 10,
    goldCost: 6,
    maxHp: 200,
    housing: 0,
    minEra: 1,
    territoryRadius: 3,
    summary: 'Medium-density logistics depot: citizen dropoff hub boosting nearby Farm & Industry output.',
  },
  factory: {
    type: 'factory',
    label: 'Heavy Manufactory',
    woodCost: 20,
    stoneCost: 20,
    goldCost: 14,
    maxHp: 280,
    housing: 0,
    minEra: 1,
    territoryRadius: 3,
    summary: 'High-density powerhouse producing massive Wood, Stone & Gold (pair with Hospital/Aqueduct for smog).',
  },
  shrine: {
    type: 'shrine',
    label: 'Sacred Temple',
    woodCost: 14,
    stoneCost: 14,
    goldCost: 5,
    maxHp: 220,
    housing: 0,
    minEra: 1,
    territoryRadius: 5,
    summary: 'Priests pray here, generating Divine Faith and Knowledge.',
  },
  market: {
    type: 'market',
    label: 'Trade Market',
    woodCost: 16,
    stoneCost: 8,
    goldCost: 0,
    maxHp: 160,
    housing: 0,
    minEra: 1,
    territoryRadius: 3,
    summary: 'Hub for land caravans generating gold and cross-civ diplomacy.',
  },
  tavern: {
    type: 'tavern',
    label: 'Inn & Tavern',
    woodCost: 12,
    stoneCost: 6,
    goldCost: 4,
    maxHp: 150,
    housing: 3,
    minEra: 1,
    territoryRadius: 3,
    summary: 'Lively hearth (+3 Housing, +Gold, +Civic Health, and +18% citizen immigration/growth).',
  },
  bank: {
    type: 'bank',
    label: 'Merchant Bank',
    woodCost: 16,
    stoneCost: 16,
    goldCost: 12,
    maxHp: 220,
    housing: 0,
    minEra: 1,
    territoryRadius: 3,
    summary: 'Medium-density financial hub (+Gold, +Lore, and +12% commercial trade yield).',
  },
  emporium: {
    type: 'emporium',
    label: 'Grand Emporium',
    woodCost: 22,
    stoneCost: 20,
    goldCost: 16,
    maxHp: 270,
    housing: 2,
    minEra: 1,
    territoryRadius: 4,
    summary: 'High-density trade exchange (+2 Housing, major Gold & Lore, caravan & dropoff hub).',
  },
  dock: {
    type: 'dock',
    label: 'Harbor Dock',
    woodCost: 18,
    stoneCost: 8,
    goldCost: 0,
    maxHp: 180,
    housing: 0,
    minEra: 1,
    territoryRadius: 3,
    summary: 'Launches era-evolving ships across seas for fish, trade gold, and lore.',
  },
  barracks: {
    type: 'barracks',
    label: 'Garrison Barracks',
    woodCost: 16,
    stoneCost: 16,
    goldCost: 8,
    maxHp: 260,
    housing: 3,
    minEra: 1,
    territoryRadius: 4,
    summary:
      'Dedicated Garrison Compound buildable anywhere on dry land (+3 Housing, trains Infantry & Cavalry, and heals nearby troops +5 HP/s).',
  },
  watchtower: {
    type: 'watchtower',
    label: 'Bastion Watchtower',
    woodCost: 10,
    stoneCost: 16,
    goldCost: 4,
    maxHp: 270,
    housing: 0,
    minEra: 1,
    territoryRadius: 6,
    summary:
      'Fortified Bastion Keep expanding borders (r=6) and firing era-evolving ballista/cannon/laser volleys at raiders & bosses.',
  },
  citadel: {
    type: 'citadel',
    label: 'Star Citadel',
    woodCost: 22,
    stoneCost: 34,
    goldCost: 22,
    maxHp: 560,
    housing: 6,
    minEra: 2,
    territoryRadius: 8,
    summary:
      'Heavy Vauban star-bastion fortress (Age II+): dual-target artillery battery, +6 Garrison Cap, blocks enemy passage, and grants -25% damage armor aura (r=6.5).',
  },
  sea_fort: {
    type: 'sea_fort',
    label: 'Coastal Sea Fort',
    woodCost: 16,
    stoneCost: 28,
    goldCost: 18,
    maxHp: 460,
    housing: 3,
    minEra: 2,
    territoryRadius: 7,
    summary:
      'Octagonal harbor casemate bastion (Age II+) on coastal water or shore: breaks enemy Naval Blockades (r=8), repairs ships, and fires heavy anti-ship cannonades.',
  },
  wonder: {
    type: 'wonder',
    label: 'Grand Wonder',
    woodCost: 40,
    stoneCost: 45,
    goldCost: 30,
    maxHp: 750,
    housing: 16,
    minEra: 2,
    territoryRadius: 12,
    summary: 'Monumental marvel granting huge Knowledge, Faith, and prestige.',
  },
  ruins: {
    type: 'ruins',
    label: 'Ancient Ruins', // collapsed buildings read as 'Collapsed Building' via ruinsLabel()
    woodCost: 0,
    stoneCost: 0,
    goldCost: 0,
    maxHp: 40,
    housing: 0,
    minEra: 1,
    territoryRadius: 0,
    summary: 'Shattered remnant of battle or disaster. Clearable with Smite/Clear.',
  },
  wall: {
    type: 'wall',
    label: 'Fortified Wall',
    woodCost: 4,
    stoneCost: 6,
    goldCost: 0,
    maxHp: 420,
    housing: 0,
    minEra: 1,
    territoryRadius: 2,
    summary: 'Connected rampart wall that blocks hostile armies & monsters while allies pass freely.',
  },
  academy: {
    type: 'academy',
    label: 'Lore Academy',
    woodCost: 14,
    stoneCost: 12,
    goldCost: 6,
    maxHp: 190,
    housing: 2,
    minEra: 1,
    territoryRadius: 3,
    summary: 'Trains Scholars and generates high Knowledge/Lore to accelerate Age evolution.',
  },
  forge: {
    type: 'forge',
    label: 'War Forge',
    woodCost: 14,
    stoneCost: 14,
    goldCost: 6,
    maxHp: 210,
    housing: 0,
    minEra: 1,
    territoryRadius: 3,
    summary: 'Smelts ore (+Gold/+Stone), boosts army attack by +25%, and unlocks Siege Engines.',
  },
  amphitheater: {
    type: 'amphitheater',
    label: 'Civic Amphitheater',
    woodCost: 12,
    stoneCost: 14,
    goldCost: 8,
    maxHp: 200,
    housing: 4,
    minEra: 1,
    territoryRadius: 4,
    summary: 'Cultural plaza granting +4 Housing, Gold, Lore, Faith, and a nearby speed blessing aura.',
  },
  mage_tower: {
    type: 'mage_tower',
    label: 'Arcane Sanctum',
    woodCost: 16,
    stoneCost: 20,
    goldCost: 14,
    maxHp: 280,
    housing: 1,
    minEra: 1,
    territoryRadius: 4,
    summary: 'Mystic spire training Battle Mages, channeling Faith/Lore, and firing arcane bolts at foes.',
  },
  gate: {
    type: 'gate',
    label: 'City Gate',
    woodCost: 4,
    stoneCost: 8,
    goldCost: 2,
    maxHp: 230,
    housing: 0,
    minEra: 1,
    territoryRadius: 2,
    summary: 'Fortified portal: speeds allies & traders (1.6x) while blocking enemies and bosses; archers/mages may garrison.',
  },
  aqueduct: {
    type: 'aqueduct',
    label: 'Aqueduct',
    woodCost: 2,
    stoneCost: 6,
    goldCost: 2,
    maxHp: 170,
    housing: 0,
    minEra: 1,
    territoryRadius: 2,
    summary:
      'Irrigates land, crosses over roads/rails, evolves into buried Water Mains & Hydrants in Age III+, and supplies entire road-linked blocks.',
  },
  granary: {
    type: 'granary',
    label: 'Granary',
    woodCost: 10,
    stoneCost: 8,
    goldCost: 3,
    maxHp: 180,
    housing: 0,
    minEra: 1,
    territoryRadius: 3,
    summary: 'Food silo (+35% nearby Farm yield) that stabilizes famine and drives house/market density upgrades.',
  },
  hospital: {
    type: 'hospital',
    label: 'Apothecary Hospital',
    woodCost: 12,
    stoneCost: 14,
    goldCost: 8,
    maxHp: 210,
    housing: 1,
    minEra: 1,
    territoryRadius: 4,
    summary: 'Raises Civic Health, cures plague within r=5, and heals nearby friendly units.',
  },
  cemetery: {
    type: 'cemetery',
    label: 'Memorial Cemetery',
    woodCost: 6,
    stoneCost: 10,
    goldCost: 45,
    maxHp: 180,
    housing: 0,
    minEra: 1,
    territoryRadius: 3,
    summary: '2×2 landscaped burial grounds with chapel and hearses. Holds 1,200 burials per level. Once it has burials, it cannot be bulldozed until they are moved to a Crematorium.',
  },
  crematorium: {
    type: 'crematorium',
    label: 'Crematorium',
    woodCost: 6,
    stoneCost: 15,
    goldCost: 85,
    maxHp: 190,
    housing: 0,
    minEra: 3,
    territoryRadius: 3,
    summary: 'Age III+ powered deathcare facility that continuously relieves cemetery capacity and dispatches hearses.',
  },
  homeless_shelter: {
    type: 'homeless_shelter',
    label: 'Homeless Shelter',
    woodCost: 8,
    stoneCost: 8,
    goldCost: 40,
    maxHp: 170,
    housing: 0,
    minEra: 2,
    territoryRadius: 3,
    summary: 'Age II+ civic housing sanctuary sheltering 60 unhoused residents per level and reducing street encampments.',
  },
  airdock: {
    type: 'airdock',
    label: 'Sky Harbor',
    woodCost: 18,
    stoneCost: 22,
    goldCost: 18,
    maxHp: 260,
    housing: 0,
    minEra: 3,
    territoryRadius: 5,
    summary: 'Age III+ aerial port spawning Skyships and unlocking high-tariff intercontinental Air Trade.',
  },
  park: {
    type: 'park',
    label: 'Civic Park',
    woodCost: 5,
    stoneCost: 3,
    goldCost: 6,
    maxHp: 90,
    housing: 0,
    minEra: 1,
    territoryRadius: 3,
    summary: 'Leafy pocket plaza scrubbing industrial smog within 3 tiles and lifting neighborhood Land Value.',
  },
  power_plant: {
    type: 'power_plant',
    label: 'Coal Power Plant',
    woodCost: 10,
    stoneCost: 16,
    goldCost: 16,
    maxHp: 210,
    housing: 0,
    minEra: 1,
    territoryRadius: 4,
    summary: 'Coal-fired generator (cheap and smoky) whose grid power conducts through connected streets & bridges to supercharge districts (+18% output).',
  },
  transit_depot: {
    type: 'transit_depot',
    label: 'Transit Depot',
    woodCost: 14,
    stoneCost: 12,
    goldCost: 10,
    maxHp: 170,
    housing: 0,
    minEra: 2,
    territoryRadius: 4,
    summary: 'Dispatches buses & trams along avenues (range 16), cutting road congestion by up to 38% and gathering fares.',
  },
  metro_station: {
    type: 'metro_station',
    label: 'Subway Station',
    woodCost: 12,
    stoneCost: 22,
    goldCost: 18,
    maxHp: 210,
    housing: 0,
    minEra: 2,
    territoryRadius: 5,
    summary: 'Underground Subway Station (Age II+) placed on any road sidewalk, plaza, or open lot; cuts traffic -50% (+16 Land Value).',
  },
  fire_station: {
    type: 'fire_station',
    label: 'Fire Station',
    woodCost: 12,
    stoneCost: 10,
    goldCost: 6,
    maxHp: 165,
    housing: 0,
    minEra: 1,
    territoryRadius: 4,
    summary: 'Covers blocks within r=12 and dispatches rapid Fire Engines along connected streets to extinguish blazes.',
  },
  police_station: {
    type: 'police_station',
    label: 'Precinct Watch',
    woodCost: 12,
    stoneCost: 14,
    goldCost: 8,
    maxHp: 175,
    housing: 0,
    minEra: 2,
    territoryRadius: 4,
    summary: 'Prevents commercial crime risk within r=12, protecting retail throughput and neighborhood Land Value.',
  },
  recycling_center: {
    type: 'recycling_center',
    label: 'Recycling Works',
    woodCost: 14,
    stoneCost: 14,
    goldCost: 10,
    maxHp: 180,
    housing: 0,
    minEra: 2,
    territoryRadius: 4,
    summary: 'Dispatches Sanitation Trucks along streets to scrub waste blocks and reclaim Wood & Stone.',
  },
  school: {
    type: 'school',
    label: 'Schoolhouse',
    woodCost: 12,
    stoneCost: 10,
    goldCost: 6,
    maxHp: 155,
    housing: 0,
    minEra: 1,
    territoryRadius: 4,
    summary: 'Educates young citizens (r=10), lifting Education Level and generating steady Lore.',
  },
  high_school: {
    type: 'high_school',
    label: 'High School',
    woodCost: 16,
    stoneCost: 18,
    goldCost: 12,
    maxHp: 200,
    housing: 0,
    minEra: 2,
    territoryRadius: 4,
    summary: 'Secondary campus (Age II+, 1x1–4x4, Lv 1–4, r=14): serves 1,800 base residents, boosts Artisan & Scholar graduation, cuts youth crime, and dispatches School Buses.',
  },
  university: {
    type: 'university',
    label: 'Grand University',
    woodCost: 18,
    stoneCost: 22,
    goldCost: 16,
    maxHp: 230,
    housing: 4,
    minEra: 2,
    territoryRadius: 5,
    summary: 'Major research campus (r=18) unlocking high-skill citizens and clean High-Tech Office districts.',
  },
  office_tower: {
    type: 'office_tower',
    label: 'High-Tech Office',
    woodCost: 20,
    stoneCost: 22,
    goldCost: 18,
    maxHp: 250,
    housing: 0,
    minEra: 2,
    territoryRadius: 4,
    summary: 'Zero-pollution Tier III skyscraper employing educated professionals for high Gold, Lore & clean Goods.',
  },
  quay: {
    type: 'quay',
    label: 'Waterfront Quay',
    woodCost: 4,
    stoneCost: 8,
    goldCost: 4,
    maxHp: 190,
    housing: 0,
    minEra: 1,
    territoryRadius: 2,
    summary: 'Dressed shoreline masonry seawall & promenade raising coastal Land Value (+22).',
  },
  pedestrian_street: {
    type: 'pedestrian_street',
    label: 'Pedestrian Plaza',
    woodCost: 2,
    stoneCost: 4,
    goldCost: 2,
    maxHp: 130,
    housing: 0,
    minEra: 1,
    territoryRadius: 2,
    summary: 'Car-free mosaic walkway conducting water, power & service access with +18% adjacent Commercial yield.',
  },
  stadium: {
    type: 'stadium',
    label: 'Grand Stadium',
    woodCost: 28,
    stoneCost: 32,
    goldCost: 38,
    maxHp: 380,
    housing: 6,
    minEra: 2,
    territoryRadius: 6,
    summary: '2x2 floodlit arena centerpiece (+Gold, +Health, +18 Land Value). Requires 2x2 flat dry land.',
  },
  opera_house: {
    type: 'opera_house',
    label: 'Grand Opera House',
    woodCost: 24,
    stoneCost: 30,
    goldCost: 24,
    maxHp: 350,
    housing: 4,
    minEra: 2,
    territoryRadius: 6,
    summary: '2x2 cultural hall (+Lore, +Faith, +28 Land Value r=6). Requires 2x2 flat dry land.',
  },
  botanical_dome: {
    type: 'botanical_dome',
    label: 'Botanical Biodome',
    woodCost: 22,
    stoneCost: 28,
    goldCost: 24,
    maxHp: 340,
    housing: 2,
    minEra: 3,
    territoryRadius: 6,
    summary: '2x2 crystal conservatory (-45 Smog r=6, +Education, +Health & +Food). Requires 2x2 flat dry land.',
  },
  rail_track: {
    type: 'rail_track',
    label: 'Railroad Track',
    woodCost: 2,
    stoneCost: 3,
    goldCost: 1,
    maxHp: 140,
    housing: 0,
    minEra: 2,
    territoryRadius: 1,
    summary: 'Timber-tie & steel-rail corridor guiding Express & Freight Trains between Train Stations.',
  },
  rail_bridge: {
    type: 'rail_bridge',
    label: 'Steel Rail Bridge',
    woodCost: 5,
    stoneCost: 7,
    goldCost: 3,
    maxHp: 180,
    housing: 0,
    minEra: 2,
    territoryRadius: 1,
    summary: 'Railway bridge carrying Trains across rivers, canals, valleys, and road crossings.',
  },
  train_station: {
    type: 'train_station',
    label: 'Train Station',
    woodCost: 14,
    stoneCost: 18,
    goldCost: 14,
    maxHp: 240,
    housing: 0,
    minEra: 2,
    territoryRadius: 5,
    summary: 'Passenger & freight rail terminal (Age II+) dispatching multi-car Trains along Rail Tracks (-38% nearby traffic, +Gold & +Supply).',
  },
  mayors_manor: {
    type: 'mayors_manor',
    label: "Mayor's Manor",
    woodCost: 22,
    stoneCost: 26,
    goldCost: 18,
    maxHp: 320,
    housing: 10,
    minEra: 2,
    territoryRadius: 6,
    summary: "Milestone Reward (Pop ≥ 80): Dignified civic residence granting +10 Housing, +26 Land Value r=6, +Health & +Faith.",
  },
  mayors_statue: {
    type: 'mayors_statue',
    label: "Mayor's Statue",
    woodCost: 0,
    stoneCost: 15,
    goldCost: 0,
    maxHp: 220,
    housing: 0,
    minEra: 1,
    territoryRadius: 4,
    summary: "Civic Reward (75%+ Approval or 1 Election Won): 1×1 plaza monument (+16 Land Value r=5, +5 Mayor Approval, zero upkeep).",
  },
  grand_central: {
    type: 'grand_central',
    label: 'Grand Central Terminal',
    woodCost: 24,
    stoneCost: 34,
    goldCost: 28,
    maxHp: 380,
    housing: 4,
    minEra: 2,
    territoryRadius: 7,
    summary: 'Milestone Reward (2+ Transit Lines): Beaux-Arts rail & metro hub boosting Transit +85 r=8, cutting congestion -48% & yielding Gold.',
  },
  stock_exchange: {
    type: 'stock_exchange',
    label: 'Royal Stock Exchange',
    woodCost: 22,
    stoneCost: 32,
    goldCost: 35,
    maxHp: 360,
    housing: 0,
    minEra: 2,
    territoryRadius: 6,
    summary: 'Milestone Reward (Gold ≥ 220 or 4+ Banks/Offices): Financial landmark boosting realm commercial & tax Gold +18% and +Lore.',
  },
  spaceport: {
    type: 'spaceport',
    label: 'Astral Spaceport',
    woodCost: 32,
    stoneCost: 42,
    goldCost: 45,
    maxHp: 520,
    housing: 6,
    minEra: 3,
    territoryRadius: 9,
    summary: 'Milestone Reward (Age III Metropolis): Orbital launch complex granting massive Lore, Gold, Faith & air trade prestige.',
  },
  ferry_terminal: {
    type: 'ferry_terminal',
    label: 'Ferry Terminal',
    woodCost: 16,
    stoneCost: 14,
    goldCost: 10,
    maxHp: 210,
    housing: 0,
    minEra: 2,
    territoryRadius: 4,
    summary: 'Waterfront passenger pier linking islands and canals directly into the city bus, rail, and subway transit grid.',
  },
  cargo_seaport: {
    type: 'cargo_seaport',
    label: 'Deepwater Cargo Seaport',
    woodCost: 26,
    stoneCost: 30,
    goldCost: 24,
    maxHp: 360,
    housing: 0,
    minEra: 2,
    territoryRadius: 5,
    summary: '2x2 coastal freight terminal exporting surplus industrial Goods for Gold/t and dispatching container Cargo Ships.',
  },
  canal: {
    type: 'canal',
    label: 'Navigable Canal',
    woodCost: 4,
    stoneCost: 10,
    goldCost: 4,
    maxHp: 180,
    housing: 0,
    minEra: 2,
    territoryRadius: 1,
    summary: 'Masonry-lined navigable waterway letting ferries, cargo ships, and warships cut across land to link seas and harbors.',
  },
  drawbridge: {
    type: 'drawbridge',
    label: 'Lifting Drawbridge',
    woodCost: 10,
    stoneCost: 14,
    goldCost: 8,
    maxHp: 220,
    housing: 0,
    minEra: 2,
    territoryRadius: 2,
    summary: 'Twin-tower bascule span carrying road traffic across waterways while lifting open for ferries and ships.',
  },
  solar_colossus: {
    type: 'solar_colossus',
    label: 'Solar Colossus',
    woodCost: 36,
    stoneCost: 52,
    goldCost: 44,
    maxHp: 880,
    housing: 8,
    minEra: 2,
    territoryRadius: 12,
    summary: '3x3 Era II Mega-Wonder (Sun Architect affinity): bronze solar beacon surging Faith, Knowledge, and build speed.',
  },
  poseidon_harbor: {
    type: 'poseidon_harbor',
    label: 'Poseidon Grand Harbor',
    woodCost: 42,
    stoneCost: 58,
    goldCost: 50,
    maxHp: 940,
    housing: 10,
    minEra: 2,
    territoryRadius: 13,
    summary: '3x3 Age II Mega-Wonder (Ocean Sovereign affinity): monumental sea-citadel boosting maritime exports and coastal trade.',
  },
  titan_foundry: {
    type: 'titan_foundry',
    label: 'Titan Forge-Pantheon',
    woodCost: 44,
    stoneCost: 66,
    goldCost: 56,
    maxHp: 1020,
    housing: 8,
    minEra: 3,
    territoryRadius: 13,
    summary: '3x3 Age III Mega-Wonder (Forge Titan affinity): colossal industrial furnace multiplying Goods output and bastion armor.',
  },
  world_tree_sanctum: {
    type: 'world_tree_sanctum',
    label: 'World-Tree Sanctum',
    woodCost: 60,
    stoneCost: 70,
    goldCost: 68,
    maxHp: 1200,
    housing: 18,
    minEra: 3,
    territoryRadius: 16,
    summary: '4x4 Age III Mega-Wonder (Verdant Shepherd affinity): living astral arboretum scrubbing smog and crowning civic health.',
  },
  parking_garage: {
    type: 'parking_garage',
    label: 'Park-and-Ride Garage',
    woodCost: 10,
    stoneCost: 16,
    goldCost: 14,
    maxHp: 220,
    housing: 0,
    minEra: 2,
    territoryRadius: 3,
    summary: 'Multi-deck Park-and-Ride transfer garage (r=2 to rail/metro/ferry/bus stops) letting suburban cars shift onto mass transit.',
  },
  freight_depot: {
    type: 'freight_depot',
    label: 'Freight Rail Depot',
    woodCost: 16,
    stoneCost: 22,
    goldCost: 18,
    maxHp: 260,
    housing: 0,
    minEra: 2,
    territoryRadius: 4,
    summary: '2x1 heavy rail cargo terminal offloading up to 65% of nearby industrial & farm truck trips onto Freight Trains.',
  },
  transit_portal: {
    type: 'transit_portal',
    label: 'Subway-Rail Portal',
    woodCost: 8,
    stoneCost: 16,
    goldCost: 14,
    maxHp: 200,
    housing: 0,
    minEra: 2,
    territoryRadius: 2,
    summary: 'Grade-transition ramp linking underground Subway Tunnels seamlessly to surface Rail Tracks or Elevated Rail.',
  },
  roundabout: {
    type: 'roundabout',
    label: 'Traffic Roundabout',
    woodCost: 3,
    stoneCost: 6,
    goldCost: 4,
    maxHp: 150,
    housing: 0,
    minEra: 1,
    territoryRadius: 1,
    summary: 'Self-yielding circular intersection eliminating signal wait delay (-75% junction delay) with a landscaped center island.',
  },
  toll_booth: {
    type: 'toll_booth',
    label: 'Toll Plaza Gate',
    woodCost: 4,
    stoneCost: 8,
    goldCost: 6,
    maxHp: 160,
    housing: 0,
    minEra: 2,
    territoryRadius: 1,
    summary: 'Automated toll gantry generating steady Gold from passing road traffic while nudging commuters toward mass transit.',
  },
  highway_ramp: {
    type: 'highway_ramp',
    label: 'Highway On-Ramp',
    woodCost: 6,
    stoneCost: 12,
    goldCost: 10,
    maxHp: 190,
    housing: 0,
    minEra: 2,
    territoryRadius: 1,
    summary: 'Sloped concrete transition ramp connecting surface streets & avenues directly onto 2-tile Elevated Highways.',
  },
  highway_interchange: {
    type: 'highway_interchange',
    label: 'Highway Interchange',
    woodCost: 24,
    stoneCost: 42,
    goldCost: 36,
    maxHp: 340,
    housing: 0,
    minEra: 2,
    territoryRadius: 3,
    summary: 'Grade-separated multi-level T or Cloverleaf interchange weaving crossing expressways with zero signal delay.',
  },
  substation: {
    type: 'substation',
    label: 'Grid Substation',
    woodCost: 4,
    stoneCost: 8,
    goldCost: 8,
    maxHp: 140,
    housing: 0,
    minEra: 2,
    territoryRadius: 2,
    summary: 'Compact 1x1 transformer relay extending municipal Grid Power across bridges and rural corridors with zero smog.',
  },
  courthouse: {
    type: 'courthouse',
    label: 'Hall of Justice',
    woodCost: 14,
    stoneCost: 18,
    goldCost: 12,
    maxHp: 190,
    housing: 0,
    minEra: 2,
    territoryRadius: 4,
    summary: 'Courthouse (Age II+): extends Precinct-grade safety coverage over r=12, adds +2 Gold in fines and +20 Land Value nearby.',
  },
  post_office: {
    type: 'post_office',
    label: 'Royal Post Office',
    woodCost: 10,
    stoneCost: 10,
    goldCost: 8,
    maxHp: 150,
    housing: 0,
    minEra: 2,
    territoryRadius: 3,
    summary: 'Post Office (Age II+): mail sorting hall that lifts commercial Gold +2.6 and Lore +0.8, with +12 Land Value around it.',
  },
  // [feat-war-economy] Player-placed only; the AI does not grow it (sim/war/warMemorial.ts).
  war_memorial: {
    type: 'war_memorial',
    label: 'War Memorial',
    woodCost: 0,
    stoneCost: 0,
    goldCost: WAR_MEMORIAL_COST_GOLD,
    maxHp: 160,
    housing: 0,
    minEra: 2,
    territoryRadius: 2,
    summary: `War Memorial (Age II+): a stone obelisk for the fallen. Homes within ${WAR_MEMORIAL_RADIUS} tiles are up to +${WAR_MEMORIAL_HAPPINESS} happier, and after a war your people recover from war weariness twice as fast.`,
  },
  museum: {
    type: 'museum',
    label: 'City Museum',
    woodCost: 24,
    stoneCost: 34,
    goldCost: 26,
    maxHp: 240,
    housing: 0,
    minEra: 2,
    territoryRadius: 5,
    summary: '2x2 City Museum (Age II+): tourism Gold +4.5, Lore +5, education aura r=8 and +26 Land Value over r=5.',
  },
  arena: {
    type: 'arena',
    label: 'Indoor Arena',
    woodCost: 34,
    stoneCost: 44,
    goldCost: 40,
    maxHp: 400,
    housing: 4,
    minEra: 3,
    territoryRadius: 6,
    summary:
      'Black glass indoor arena (Age III+): hosts basketball, hockey and concert nights that draw big crowds, brings Gold and Health like the Grand Stadium and adds +22 Land Value. 2x2 (drag up to 4x4). Needs power and a road.',
  },
  art_museum: {
    type: 'art_museum',
    label: 'Grand Art Gallery',
    woodCost: 22,
    stoneCost: 46,
    goldCost: 42,
    maxHp: 260,
    housing: 0,
    minEra: 3,
    territoryRadius: 6,
    summary:
      '2x2 grand art gallery (Age III+): tourism Gold, Lore and happiness from culture, a school-grade education aura r=8 and +30 Land Value over r=6. Hosts exhibitions and gala nights.',
  },
  natural_history_museum: {
    type: 'natural_history_museum',
    label: 'Natural History Museum',
    woodCost: 24,
    stoneCost: 48,
    goldCost: 40,
    maxHp: 270,
    housing: 0,
    minEra: 3,
    territoryRadius: 6,
    summary:
      '2x2 natural history museum (Age III+): dinosaur halls that draw school trips and tourists, Lore, a strong education aura r=10 and +24 Land Value over r=5.',
  },
  lighthouse: {
    type: 'lighthouse',
    label: 'Harbour Lighthouse',
    woodCost: 8,
    stoneCost: 16,
    goldCost: 6,
    maxHp: 170,
    housing: 0,
    minEra: 1,
    territoryRadius: 4,
    summary: 'Coastal Lighthouse (place on a shore tile): +1.5 Gold, +0.5 Gold per dock, ferry or seaport (max +4) and +12 Land Value; beacon sweeps at night.',
  },
  cathedral: {
    type: 'cathedral',
    label: 'Grand Cathedral',
    woodCost: 30,
    stoneCost: 48,
    goldCost: 24,
    maxHp: 280,
    housing: 0,
    minEra: 2,
    territoryRadius: 6,
    summary: '2x2 Grand Cathedral (Age II+): Faith +2.6, Lore +3 and +30 Land Value over r=6. Its spire is a neighbourhood landmark.',
  },
  observation_tower: {
    type: 'observation_tower',
    label: 'Sky Needle',
    woodCost: 16,
    stoneCost: 40,
    goldCost: 36,
    maxHp: 230,
    housing: 0,
    minEra: 3,
    territoryRadius: 5,
    summary: 'Observation tower (Age III+): tourism Gold +5, Lore +2 and a wide +24 Land Value aura over r=7. Lit crown at night.',
  },
  service_plaza: {
    type: 'service_plaza',
    label: 'Motorway Service Plaza',
    woodCost: 8,
    stoneCost: 10,
    goldCost: 10,
    maxHp: 150,
    housing: 0,
    minEra: 2,
    territoryRadius: 3,
    summary: 'Highway services (Age II+): must touch an expressway, elevated highway, ramp or interchange. Earns Gold from passing highway traffic (up to +6), shared with neighbouring plazas; keep plazas at least 3 tiles apart.',
  },  // Utilities overhaul (docs/features/utilities-overhaul.md)
  gas_plant: {
    type: 'gas_plant',
    label: 'Gas-Fired Power Plant',
    woodCost: 8,
    stoneCost: 18,
    goldCost: 30,
    maxHp: 200,
    housing: 0,
    minEra: 2,
    territoryRadius: 3,
    summary: '2x1 gas turbine plant (Age II+): 360 MW in Age II, 1,000 MW in Age III with light smog, but it burns Gold as fuel every tick.',
  },
  wind_turbine: {
    type: 'wind_turbine',
    label: 'Wind Turbine',
    woodCost: 6,
    stoneCost: 6,
    goldCost: 14,
    maxHp: 120,
    housing: 0,
    minEra: 2,
    territoryRadius: 1,
    summary: '1x1 wind turbine (Age II+): small clean power, strongest on hills and in Winter, weaker in Summer. No smog.',
  },
  solar_farm: {
    type: 'solar_farm',
    label: 'Solar Farm',
    woodCost: 4,
    stoneCost: 10,
    goldCost: 40,
    maxHp: 140,
    housing: 0,
    minEra: 3,
    territoryRadius: 3,
    summary: '2x2 solar array (Age III): 900 MW of clean power by day with battery storage (35% output at night). Weaker in Winter.',
  },
  nuclear_plant: {
    type: 'nuclear_plant',
    label: 'Nuclear Power Plant',
    woodCost: 20,
    stoneCost: 60,
    goldCost: 240,
    maxHp: 420,
    housing: 0,
    minEra: 3,
    territoryRadius: 5,
    summary: '3x3 reactor (Age III): 3,200 MW with no smog and a big Gold upkeep. Keep it repaired and funded: a neglected reactor can melt down.',
  },
  offshore_wind: {
    type: 'offshore_wind',
    label: 'Offshore Wind Farm',
    woodCost: 10,
    stoneCost: 30,
    goldCost: 120,
    maxHp: 160,
    housing: 0,
    minEra: 3,
    territoryRadius: 2,
    summary: '2x2 offshore wind array (Age III): about 100 MW of steady clean power from open water. Needs a substation within 8 tiles of the shore. Strongest in Winter.',
  },
  heliostat_tower: {
    type: 'heliostat_tower',
    label: 'Heliostat Solar Tower',
    woodCost: 20,
    stoneCost: 80,
    goldCost: 260,
    maxHp: 220,
    housing: 0,
    minEra: 3,
    territoryRadius: 4,
    summary: '4x4 mirror field around a glowing tower (Age III): 1,400 MW by day and 55% at night from molten-salt storage. Best in arid climates, weak in Winter. Needs a road.',
  },
  battery_park: {
    type: 'battery_park',
    label: 'Grid Battery Park',
    woodCost: 8,
    stoneCost: 40,
    goldCost: 150,
    maxHp: 140,
    housing: 0,
    minEra: 3,
    territoryRadius: 2,
    summary: '3x2 battery yard (Age III): stores 600 MWh from surplus power and releases up to 300 MW when demand spikes at night or in Winter. Needs a road.',
  },
  eco_arcology: {
    type: 'eco_arcology',
    label: 'Eco-Arcology',
    woodCost: 60,
    stoneCost: 120,
    goldCost: 1350,
    maxHp: 400,
    housing: 1200,
    minEra: 3,
    territoryRadius: 5,
    summary: '4x4 terraced eco-tower (Age III, population 2,500+): 1,200 homes, 300 jobs, hydroponic food, solar glass power and a transit stop at its base. One per 24 tiles.',
  },
  loft_apartments: {
    type: 'loft_apartments',
    label: 'Loft Apartments',
    woodCost: 0,
    stoneCost: 0,
    goldCost: 40,
    maxHp: 120,
    housing: 24,
    minEra: 2,
    territoryRadius: 1,
    summary: 'An old warehouse turned into lofts (Age II+): mid-income housing in the shell of an industrial building.',
  },
  gallery_loft: {
    type: 'gallery_loft',
    label: 'Warehouse Gallery',
    woodCost: 0,
    stoneCost: 0,
    goldCost: 60,
    maxHp: 120,
    housing: 0,
    minEra: 2,
    territoryRadius: 2,
    summary: 'An old warehouse turned into an art gallery (Age II+): culture and tourism, best beside Historic buildings.',
  },
  craft_market: {
    type: 'craft_market',
    label: 'Craft Market',
    woodCost: 0,
    stoneCost: 0,
    goldCost: 50,
    maxHp: 120,
    housing: 0,
    minEra: 2,
    territoryRadius: 2,
    summary: 'An old warehouse turned into a craft market (Age II+): shop jobs and tourists, best by the water.',
  },
  water_well: {
    type: 'water_well',
    label: 'Water Well',
    woodCost: 6,
    stoneCost: 4,
    goldCost: 2,
    maxHp: 80,
    housing: 0,
    minEra: 1,
    territoryRadius: 1,
    summary: '1x1 groundwater well (Age I+): serves ~350 residents anywhere on land. Pollution nearby halves it.',
  },
  water_pump: {
    type: 'water_pump',
    label: 'Water Pumping Station',
    woodCost: 8,
    stoneCost: 12,
    goldCost: 10,
    maxHp: 150,
    housing: 0,
    minEra: 2,
    territoryRadius: 2,
    summary: '1x1 pump (Age II+) that must touch a lake, river or sea: serves ~2,500 residents. Sewage in the water it draws cuts its output.',
  },
  water_tower: {
    type: 'water_tower',
    label: 'Water Tower',
    woodCost: 6,
    stoneCost: 10,
    goldCost: 8,
    maxHp: 130,
    housing: 0,
    minEra: 2,
    territoryRadius: 2,
    summary: '1x1 storage tower (Age II+): adds +10% water pressure (up to +40%), spreads water r6 and holds off Summer drawdown.',
  },
  water_treatment: {
    type: 'water_treatment',
    label: 'Water Treatment Plant',
    woodCost: 10,
    stoneCost: 30,
    goldCost: 50,
    maxHp: 260,
    housing: 0,
    minEra: 3,
    territoryRadius: 3,
    summary: '2x2 treatment works (Age III) that must touch water: serves ~6,000 residents and cleans even contaminated water.',
  },
  sewage_outfall: {
    type: 'sewage_outfall',
    label: 'Sewage Outfall',
    woodCost: 4,
    stoneCost: 10,
    goldCost: 6,
    maxHp: 120,
    housing: 0,
    minEra: 2,
    territoryRadius: 1,
    summary: '1x1 drain pipe (Age II+) that must touch water: handles ~3,000 residents of wastewater by dumping it raw, which contaminates nearby water and pumps.',
  },
  sewage_plant: {
    type: 'sewage_plant',
    label: 'Sewage Treatment Plant',
    woodCost: 10,
    stoneCost: 28,
    goldCost: 40,
    maxHp: 240,
    housing: 0,
    minEra: 3,
    territoryRadius: 3,
    summary: '2x2 sewage treatment (Age III): cleanly treats ~9,000 residents of wastewater. A faint smell nearby.',
  },
  landfill: {
    type: 'landfill',
    label: 'Landfill Zone',
    woodCost: 10,
    stoneCost: 8,
    goldCost: 14,
    maxHp: 160,
    housing: 0,
    minEra: 1,
    territoryRadius: 3,
    summary: 'Drag-zoneable 1x1–6x6 sanitary dump (Age I+): stores overflow trash that naturally biodegrades over time and is actively reclaimed by Incinerators & Plasma Gasifiers. Full dumps bulldoze into meadows.',
  },
  incinerator: {
    type: 'incinerator',
    label: 'Waste Incinerator',
    woodCost: 10,
    stoneCost: 24,
    goldCost: 30,
    maxHp: 230,
    housing: 0,
    minEra: 2,
    territoryRadius: 3,
    summary: '2x2 Waste-to-Energy incinerator (Age II+): burns 1,200 t/tick of trash, generates power, and actively hauls & burns stored garbage from Landfills when spare capacity is available.',
  },
  compost_yard: {
    type: 'compost_yard',
    label: 'Compost Yard',
    woodCost: 6,
    stoneCost: 4,
    goldCost: 6,
    maxHp: 150,
    housing: 0,
    minEra: 1,
    territoryRadius: 3,
    summary: 'Clean organic windrow composting yard (Age I+, 1x1–4x4): digests 280 t/tick of trash into fertile humus (+Food yield & local fertility) with zero smog and never fills up.',
  },
  plasma_gasifier: {
    type: 'plasma_gasifier',
    label: 'Plasma Waste Gasifier',
    woodCost: 16,
    stoneCost: 32,
    goldCost: 90,
    maxHp: 320,
    housing: 0,
    minEra: 3,
    territoryRadius: 4,
    summary: 'High-tech 2x2–4x4 Plasma Waste-to-Energy plant (Age III): cleanly vitrifies 2,400 t/tick of refuse into 180 MW power & stone slag with near-zero smog, and rapidly mines down existing Landfills.',
  },
  library: {
    type: 'library',
    label: 'Public Library',
    woodCost: 9,
    stoneCost: 12,
    goldCost: 16,
    maxHp: 210,
    housing: 0,
    minEra: 1,
    territoryRadius: 4,
    summary: 'Civic Public Library (Age I+, 1x1–4x4, Lv 1–4): serves 1,100 base residents with Education & Literacy (r=14), boosts Lore & Land Value, and anchors college campuses.',
  },
  campus_dorm: {
    type: 'campus_dorm',
    label: 'Student Dormitory',
    woodCost: 10,
    stoneCost: 14,
    goldCost: 14,
    maxHp: 220,
    housing: 18,
    minEra: 2,
    territoryRadius: 3,
    summary: 'Collegiate Residence Hall (Age II+, 1x1–4x4, Lv 1–4): houses students (+18 base Housing), generates Lore, and advances College Campus Cluster Tiers.',
  },
  science_hall: {
    type: 'science_hall',
    label: 'Science & Research Hall',
    woodCost: 12,
    stoneCost: 20,
    goldCost: 28,
    maxHp: 260,
    housing: 0,
    minEra: 2,
    territoryRadius: 4,
    summary: 'Academic Laboratory & Observatory (Age II+, 1x1–4x4, Lv 1–4): serves 1,400 base Education (r=15), delivers high Lore & Scholar training, and powers Campus Synergy.',
  },
  campus_quad: {
    type: 'campus_quad',
    label: 'Collegiate Quad',
    woodCost: 5,
    stoneCost: 8,
    goldCost: 10,
    maxHp: 140,
    housing: 0,
    minEra: 1,
    territoryRadius: 3,
    summary: 'Landscaped College Green (Age I+, 1x1–4x4): brick walkways, founder statue/fountain, pergola benches, +34 Land Value, -28 Smog, and connects campus halls.',
  },
  campus_field: {
    type: 'campus_field',
    label: 'Varsity Athletic Field',
    woodCost: 8,
    stoneCost: 12,
    goldCost: 18,
    maxHp: 180,
    housing: 0,
    minEra: 2,
    territoryRadius: 4,
    summary: 'Collegiate Turf & Bleachers (Age II+, 1x1–4x4): varsity field with floodlights & scoreboard (+26 Land Value, Tourism & Campus Spirit).',
  },
  student_union: {
    type: 'student_union',
    label: 'Student Union & Commons',
    woodCost: 11,
    stoneCost: 15,
    goldCost: 20,
    maxHp: 230,
    housing: 0,
    minEra: 2,
    territoryRadius: 4,
    summary: 'Collegiate Social Commons (Age II+, 1x1–4x4, Lv 1–4): sunlit dining atrium, cafe patio & clock cupola (+28 Land Value, Lore & Campus Tourism).',
  },
  lecture_hall: {
    type: 'lecture_hall',
    label: 'Lecture Hall & Auditorium',
    woodCost: 10,
    stoneCost: 16,
    goldCost: 22,
    maxHp: 240,
    housing: 0,
    minEra: 2,
    territoryRadius: 4,
    summary: 'Academic Rotunda & Lecture Hall (Age II+, 1x1–4x4, Lv 1–4): serves 1,250 base Education (r=14), boosts Lore & Scholar training, and strengthens Campus Synergy.',
  },
  campus_chapel: {
    type: 'campus_chapel',
    label: 'Collegiate Chapel & Bell Tower',
    woodCost: 10,
    stoneCost: 18,
    goldCost: 22,
    maxHp: 260,
    housing: 0,
    minEra: 1,
    territoryRadius: 4,
    summary: 'Gothic Campus Chapel & Carillon (Age I+, 1x1–4x4, Lv 1–4): stained-glass nave and soaring pinnacled bell tower (+32 Land Value, Lore & Campus Appeal).',
  },
  jazz_club: {
    type: 'jazz_club',
    label: 'Jazz Cellar',
    woodCost: 14,
    stoneCost: 10,
    goldCost: 12,
    maxHp: 160,
    housing: 0,
    minEra: 2,
    territoryRadius: 3,
    summary: 'Smoky basement jazz room in the style of New Orleans Frenchmen Street and Harlem (Age II+): evening Gold, +14 Land Value, blue neon at night. Cluster with other venues for a neon district.',
  },
  izakaya_alley: {
    type: 'izakaya_alley',
    label: 'Izakaya Lantern Alley',
    woodCost: 12,
    stoneCost: 8,
    goldCost: 10,
    maxHp: 140,
    housing: 0,
    minEra: 2,
    territoryRadius: 3,
    summary: 'Tokyo Golden Gai-style pocket bars under paper lanterns (Age II+): evening Gold and a cosy +12 Land Value. Cluster with other venues for a neon district.',
  },
  cabaret_theater: {
    type: 'cabaret_theater',
    label: 'Cabaret Revue Hall',
    woodCost: 20,
    stoneCost: 18,
    goldCost: 20,
    maxHp: 240,
    housing: 0,
    minEra: 2,
    territoryRadius: 4,
    summary: 'Paris Pigalle cabaret with a red windmill and marquee (Age II+, 2x1): evening Gold, big tourist pull and +18 Land Value.',
  },
  night_market: {
    type: 'night_market',
    label: 'Night Market Bazaar',
    woodCost: 26,
    stoneCost: 16,
    goldCost: 12,
    maxHp: 200,
    housing: 0,
    minEra: 2,
    territoryRadius: 4,
    summary: 'Taipei Shilin / Bangkok night bazaar of food stalls under string lights (Age II+, 2x2): evening Gold, jobs and tourists, with +16 Land Value.',
  },
  rooftop_bar: {
    type: 'rooftop_bar',
    label: 'Sky Lounge',
    woodCost: 14,
    stoneCost: 14,
    goldCost: 18,
    maxHp: 180,
    housing: 0,
    minEra: 3,
    territoryRadius: 3,
    summary: 'Bangkok-style rooftop sky bar with a glass-edged terrace and pool glow (Age III+): high evening Gold and tourist pull.',
  },
  karaoke_tower: {
    type: 'karaoke_tower',
    label: 'Neon Karaoke Tower',
    woodCost: 18,
    stoneCost: 20,
    goldCost: 22,
    maxHp: 220,
    housing: 0,
    minEra: 3,
    territoryRadius: 3,
    summary: 'Seoul / Kabukicho / Hong Kong multi-storey karaoke tower stacked with vertical neon signs (Age III+): steady evening Gold and many jobs.',
  },
  nightclub: {
    type: 'nightclub',
    label: 'Warehouse Dance Club',
    woodCost: 20,
    stoneCost: 22,
    goldCost: 22,
    maxHp: 240,
    housing: 0,
    minEra: 3,
    territoryRadius: 4,
    summary: 'Berlin warehouse club with laser beams, queue rope and a bass-thumping dance floor (Age III+, 2x1): the strongest small-venue evening Gold.',
  },
  pool_hall: {
    type: 'pool_hall',
    label: 'Billiard Pool Hall',
    woodCost: 14,
    stoneCost: 8,
    goldCost: 10,
    maxHp: 160,
    housing: 0,
    minEra: 2,
    territoryRadius: 3,
    summary: 'Hong Kong / Manila / Brooklyn billiard hall under green lamps (Age II+): cheap evening Gold, +12 Land Value, green neon at night. Cluster with other venues for a neon district.',
  },
  gay_bar: {
    type: 'gay_bar',
    label: 'Gay Bar',
    woodCost: 14,
    stoneCost: 12,
    goldCost: 14,
    maxHp: 170,
    housing: 0,
    minEra: 2,
    territoryRadius: 3,
    summary: 'Friendly LGBTQ+ neighbourhood bar under a rainbow flag (Age II+): pubs, dance bars, a lesbian bar, piano bars, a bookshop café and drag cabarets. Evening Gold and +14 Land Value. A city with one opens every Summer with a Pride parade.',
  },
  card_room: {
    type: 'card_room',
    label: 'Card Room & Mahjong Parlour',
    woodCost: 16,
    stoneCost: 14,
    goldCost: 18,
    maxHp: 180,
    housing: 0,
    minEra: 2,
    territoryRadius: 3,
    summary: 'Macau / Reno gambling room for mahjong, poker and cards (Age II+): steady evening Gold from the stakes and a red-and-gold neon front. Cluster with other venues for a neon district.',
  },
  neon_casino: {
    type: 'neon_casino',
    label: 'Grand Casino Resort',
    woodCost: 44,
    stoneCost: 56,
    goldCost: 70,
    maxHp: 520,
    housing: 0,
    minEra: 3,
    territoryRadius: 7,
    summary: '3x3 Las Vegas mega-resort (Age III+, 14 real-world designs): Luxor, Bellagio, Paris, Caesars, Resorts World, Sphere, Hard Rock, Venetian, MGM Grand, Wynn, Excalibur, The STRAT, New York-New York, or Flamingo. The biggest nightlife income, tourist magnet and job source.',
  },
  // ── Diverse Commercial & Specialty Industrial Businesses ──────────────────
  bistro: {
    type: 'bistro',
    label: 'Corner Bistro & Café',
    woodCost: 11,
    stoneCost: 6,
    goldCost: 5,
    maxHp: 145,
    housing: 1,
    minEra: 1,
    territoryRadius: 3,
    summary: 'Low-rise sidewalk bistro (+1 Housing, +Gold, +Happiness): thrives on fresh grain/bakery deliveries near homes, parks & offices.',
  },
  grocer: {
    type: 'grocer',
    label: 'Fresh Grocer & Market Stall',
    woodCost: 12,
    stoneCost: 7,
    goldCost: 5,
    maxHp: 150,
    housing: 0,
    minEra: 1,
    territoryRadius: 3,
    summary: 'Neighborhood provisioner (+Gold, +Food Comfort, +Land Value): channels farm & cannery produce directly to residents.',
  },
  taproom: {
    type: 'taproom',
    label: 'Craft Brewpub & Taproom',
    woodCost: 15,
    stoneCost: 12,
    goldCost: 10,
    maxHp: 185,
    housing: 0,
    minEra: 2,
    territoryRadius: 3,
    summary: 'Brick taproom & beer garden (Age II+): pairs directly with Craft Breweries for brisk Gold, evening nightlife & tourism appeal.',
  },
  cocktail_bar: {
    type: 'cocktail_bar',
    label: 'Velvet Cocktail Lounge',
    woodCost: 16,
    stoneCost: 16,
    goldCost: 16,
    maxHp: 195,
    housing: 0,
    minEra: 2,
    territoryRadius: 3,
    summary: 'Mid-rise corner bar with neon marquee & rooftop terrace (Age II+): draws office & tourist evening footfall without towering high-rises.',
  },
  boutique_arcade: {
    type: 'boutique_arcade',
    label: 'Boutique Shopping Arcade',
    woodCost: 18,
    stoneCost: 18,
    goldCost: 15,
    maxHp: 210,
    housing: 0,
    minEra: 2,
    territoryRadius: 3,
    summary: 'Glass-skylit 2-storey specialty retail passage (Age II+): sells apparel, furniture & curios with strong variety & anchor-store bonuses.',
  },
  department_store: {
    type: 'department_store',
    label: 'Grand Department Store',
    woodCost: 26,
    stoneCost: 26,
    goldCost: 24,
    maxHp: 300,
    housing: 0,
    minEra: 2,
    territoryRadius: 4,
    summary: 'Beaux-Arts flagship retail palace (Age II+): wide 3–4 storey anchor store scaling with supply variety and lifting nearby shops & cafés.',
  },
  food_plant: {
    type: 'food_plant',
    label: 'Bakery & Cannery Works',
    woodCost: 14,
    stoneCost: 10,
    goldCost: 6,
    maxHp: 190,
    housing: 0,
    minEra: 1,
    territoryRadius: 3,
    summary: 'Clean light-industrial processor: turns Grain & Harvest into Processed Food (+Food & Gold), boosting Bistros, Grocers & Parks.',
  },
  brewery: {
    type: 'brewery',
    label: 'Craft Brewery & Maltings',
    woodCost: 14,
    stoneCost: 12,
    goldCost: 8,
    maxHp: 195,
    housing: 0,
    minEra: 1,
    territoryRadius: 3,
    summary: 'Copper-kettle brewhouse & malt silo: brews Craft Beverages from grain + water to supply Taverns, Taprooms & Cocktail Lounges.',
  },
  furniture_mill: {
    type: 'furniture_mill',
    label: 'Joinery & Furniture Mill',
    woodCost: 14,
    stoneCost: 10,
    goldCost: 7,
    maxHp: 190,
    housing: 0,
    minEra: 1,
    territoryRadius: 3,
    summary: 'Skilled woodworks turning Lumber Mill timber into Fine Furnishings & Manufactured Goods for Boutiques & Department Stores.',
  },
  textile_plant: {
    type: 'textile_plant',
    label: 'Apparel & Textile Mill',
    woodCost: 18,
    stoneCost: 16,
    goldCost: 12,
    maxHp: 230,
    housing: 0,
    minEra: 2,
    territoryRadius: 3,
    summary: 'North-lit sawtooth weaving mill (Age II+): produces Apparel & Manufactured Goods with low smog and rich retail synergies.',
  },
  electronics_plant: {
    type: 'electronics_plant',
    label: 'Precision Tech & Appliance Plant',
    woodCost: 22,
    stoneCost: 22,
    goldCost: 20,
    maxHp: 270,
    housing: 0,
    minEra: 3,
    territoryRadius: 4,
    summary: 'Clean high-tech fabrication plant (Age III+): converts Ore & components into Tech Goods (+Gold & Lore) with near-zero pollution.',
  },
  business_park: {
    type: 'business_park',
    label: 'Corporate Business Park',
    woodCost: 18,
    stoneCost: 18,
    goldCost: 16,
    maxHp: 225,
    housing: 0,
    minEra: 2,
    territoryRadius: 4,
    summary: 'Landscaped low/mid-rise corporate campus (Age II+): zero-smog professional suites generating steady Gold & Lore in commercial parks.',
  },
  showroom: {
    type: 'showroom',
    label: 'Retail & Auto Showroom',
    woodCost: 16,
    stoneCost: 16,
    goldCost: 14,
    maxHp: 205,
    housing: 0,
    minEra: 2,
    territoryRadius: 3,
    summary: 'Glazed commercial-park showroom (Age II+): displays furniture, vehicles & appliances with brisk Gold margins from factory supply.',
  },
  data_center: {
    type: 'data_center',
    label: 'Tech Hub & Data Center',
    woodCost: 22,
    stoneCost: 26,
    goldCost: 26,
    maxHp: 290,
    housing: 0,
    minEra: 3,
    territoryRadius: 4,
    summary: 'Clean-tech cloud & R&D company campus (Age III+): zero smog, high Lore & Gold, lifting tech offices and precision plants.',
  },
  logistics_hub: {
    type: 'logistics_hub',
    label: 'Fulfillment & Cold-Storage Hub',
    woodCost: 18,
    stoneCost: 16,
    goldCost: 12,
    maxHp: 240,
    housing: 0,
    minEra: 2,
    territoryRadius: 4,
    summary: 'Modern industrial-park fulfillment warehouse & cold-chain depot (Age II+): expands freight delivery & relays goods across the city.',
  },
  pharma_lab: {
    type: 'pharma_lab',
    label: 'Biotech & Pharma Lab',
    woodCost: 22,
    stoneCost: 24,
    goldCost: 24,
    maxHp: 265,
    housing: 0,
    minEra: 3,
    territoryRadius: 4,
    summary: 'Clean life-sciences plant (Age III+): near-zero pollution, turning harvest & minerals into high-value Tech Goods, Lore & Health.',
  },
  auto_plant: {
    type: 'auto_plant',
    label: 'Auto & Machinery Assembly Plant',
    woodCost: 24,
    stoneCost: 24,
    goldCost: 18,
    maxHp: 310,
    housing: 0,
    minEra: 2,
    territoryRadius: 4,
    summary: 'Expansive industrial-park assembly factory (Age II+): stamps & assembles vehicles and machinery for massive Manufactured & Tech Goods.',
  },
  // ── Parks, Resorts, Zoo & Modular Theme Park Suite ──────────────────────
  naturist_camp: {
    type: 'naturist_camp',
    label: 'Naturist Campground',
    woodCost: 12,
    stoneCost: 3,
    goldCost: 6,
    maxHp: 100,
    housing: 0,
    minEra: 1,
    territoryRadius: 3,
    summary: '1×1–4×4 clothing-optional campground for adults: tents and cabins behind tall hedges, a sauna, a sun lawn and towels on the line. Private and quiet; brings Nature Tourism and a relaxed mood.',
  },
  campsite: {
    type: 'campsite',
    label: 'Pinewoods Campground',
    woodCost: 8,
    stoneCost: 2,
    goldCost: 3,
    maxHp: 100,
    housing: 0,
    minEra: 1,
    territoryRadius: 3,
    summary: '1×1–4×4 Outdoor Campground: pitched tents, glowing campfires, picnic groves, pine trees & lakefront docks boosting Health & Nature Tourism.',
  },
  beach_resort: {
    type: 'beach_resort',
    label: 'Seaside Beach Resort',
    woodCost: 28,
    stoneCost: 26,
    goldCost: 32,
    maxHp: 320,
    housing: 0,
    minEra: 2,
    territoryRadius: 5,
    summary: '3×3 Luxury Coastal Resort (Age II+): sunlit hotel wing, infinity pool, cabanas & seaside pleasure pier (+60% Tourism near water).',
  },
  zoo: {
    type: 'zoo',
    label: 'City Zoo & Safari Park',
    woodCost: 26,
    stoneCost: 28,
    goldCost: 30,
    maxHp: 340,
    housing: 0,
    minEra: 2,
    territoryRadius: 5,
    summary: '4×4 Wildlife Sanctuary (Age II+): savanna paddock, penguin cove, lion outcrop & glass aviary (+Tourism, +Education, +Happiness, events).',
  },
  theme_park_gate: {
    type: 'theme_park_gate',
    label: 'Theme Park Kingdom Gate',
    woodCost: 28,
    stoneCost: 30,
    goldCost: 52,
    maxHp: 360,
    housing: 0,
    minEra: 2,
    territoryRadius: 6,
    summary: '3×3 Storybook Gatehouse (Age II+): twin castle spires, Main Street promenade & star fountain anchoring a Theme Park Cluster.',
  },
  roller_coaster: {
    type: 'roller_coaster',
    label: 'Cyclone Roller Coaster',
    woodCost: 28,
    stoneCost: 24,
    goldCost: 60,
    maxHp: 320,
    housing: 0,
    minEra: 2,
    territoryRadius: 5,
    summary: '4×4 Thrill Coaster (Age II+): towering lift hill, camelback drops & lit cars; cluster with other Theme Park rides for Tier I–III synergy.',
  },
  ferris_wheel: {
    type: 'ferris_wheel',
    label: 'Skyline Ferris Wheel',
    woodCost: 22,
    stoneCost: 20,
    goldCost: 46,
    maxHp: 280,
    housing: 0,
    minEra: 2,
    territoryRadius: 5,
    summary: '3×3 Observation Wheel (Age II+): glowing spoked wheel & colorful gondolas drawing visitors, nightlife radiance & nearby café spending.',
  },
  water_park: {
    type: 'water_park',
    label: 'Splash Lagoon Water Park',
    woodCost: 24,
    stoneCost: 24,
    goldCost: 56,
    maxHp: 300,
    housing: 0,
    minEra: 3,
    territoryRadius: 5,
    summary: '4×4 Aquatic Park (Age III+): corkscrew slides, turquoise wave pool, lazy river & cabanas; boosts Summer Tourism & Theme Park tier.',
  },
  theme_plaza: {
    type: 'theme_plaza',
    label: 'Carousel & Midway Plaza',
    woodCost: 14,
    stoneCost: 10,
    goldCost: 14,
    maxHp: 180,
    housing: 0,
    minEra: 1,
    territoryRadius: 4,
    summary: '3×3 Carnival Midway: Grand Carousel, candy stalls & festoon lights bridging rides together into a synergistic Theme Park District.',
  },
  regional_airport: {
    type: 'regional_airport',
    label: 'Regional Airport',
    woodCost: 30,
    stoneCost: 42,
    goldCost: 55,
    maxHp: 380,
    housing: 0,
    minEra: 2,
    territoryRadius: 6,
    summary: '3×2 Domestic Aviation Hub (Age II+): paved runway, ATC tower & commuter terminal bringing regional air tourists and enabling air trade routes.',
  },
  international_airport: {
    type: 'international_airport',
    label: 'International Airport',
    woodCost: 64,
    stoneCost: 88,
    goldCost: 180,
    maxHp: 620,
    housing: 0,
    minEra: 3,
    territoryRadius: 8,
    summary: '5×3 Flagship International Hub (Age III+): full runway, glass jet-bridge concourse & widebody airliners delivering high-spend global tourists.',
  },
  cruise_terminal: {
    type: 'cruise_terminal',
    label: 'Cruise Ship Terminal',
    woodCost: 34,
    stoneCost: 44,
    goldCost: 85,
    maxHp: 400,
    housing: 0,
    minEra: 2,
    territoryRadius: 6,
    summary: '3×2 Coastal Passenger Port (Age II+): place on elevation-1 shoreline; deepwater berth welcoming Ocean Cruise Ships & high-spend tourist waves.',
  },
  tour_bus_depot: {
    type: 'tour_bus_depot',
    label: 'Tour Bus Hub',
    woodCost: 18,
    stoneCost: 20,
    goldCost: 26,
    maxHp: 240,
    housing: 0,
    minEra: 2,
    territoryRadius: 5,
    summary: '2×1 Sightseeing Coach Hub (Age II+): dispatches open-top double-decker Tour Bus loops linking Airports, Cruise Piers & Hotels to Museums, Theme Parks, Casinos & Retail.',
  },
  grand_hotel: {
    type: 'grand_hotel',
    label: 'Grand Hotel',
    woodCost: 24,
    stoneCost: 32,
    goldCost: 55,
    maxHp: 320,
    housing: 0,
    minEra: 2,
    territoryRadius: 4,
    summary: '2×2 Luxury Hospitality Tower (Age II+): houses overnight tourists for room tax & boosts nearby Nightlife, Casinos, Sightseeing & Retail spending.',
  },
  // [feat-aviation] modular airport pieces (sim/aviation.ts). Tier: airfield 1, + tower + terminal 2, + 2 terminals, hangar, jet bridge 3.
  airfield: {
    type: 'airfield',
    label: 'Airfield',
    woodCost: 16,
    stoneCost: 22,
    goldCost: 28,
    maxHp: 260,
    housing: 0,
    minEra: 2,
    territoryRadius: 5,
    summary: '4×2 airfield: runway, taxiway, windsock and apron. Needs a road next to it and power. Add a Control Tower and a Terminal beside it to grow it into a regional airport.',
  },
  control_tower: {
    type: 'control_tower',
    label: 'Control Tower',
    woodCost: 8,
    stoneCost: 14,
    goldCost: 16,
    maxHp: 160,
    housing: 0,
    minEra: 2,
    territoryRadius: 2,
    summary: 'Air traffic control tower. Build it next to an Airfield (needs power). With a Terminal it makes the airfield a regional airport.',
  },
  air_terminal: {
    type: 'air_terminal',
    label: 'Airport Terminal',
    woodCost: 14,
    stoneCost: 18,
    goldCost: 24,
    maxHp: 220,
    housing: 0,
    minEra: 2,
    territoryRadius: 3,
    summary: '2×1 passenger terminal. Build it next to an Airfield (needs power). One terminal and a tower make a regional airport; two terminals, a hangar and a jet bridge make it international.',
  },
  hangar: {
    type: 'hangar',
    label: 'Aircraft Hangar',
    woodCost: 10,
    stoneCost: 10,
    goldCost: 12,
    maxHp: 180,
    housing: 0,
    minEra: 2,
    territoryRadius: 2,
    summary: 'Maintenance hangar for an Airfield (needs power). Needed, with a jet bridge and a second terminal, for an international airport.',
  },
  jet_bridge: {
    type: 'jet_bridge',
    label: 'Jet Bridge',
    woodCost: 6,
    stoneCost: 10,
    goldCost: 18,
    maxHp: 140,
    housing: 0,
    minEra: 3,
    territoryRadius: 2,
    summary: 'Covered boarding bridge (Age III+). Build it next to a Terminal or the Airfield (needs power). Completes an international airport with two terminals and a hangar.',
  },
  // [/feat-aviation]
  // [feat-city-gameplay-infra]
  canal_footbridge: {
    type: 'canal_footbridge',
    label: 'Canal Footbridge',
    woodCost: 2,
    stoneCost: 4,
    goldCost: 2,
    maxHp: 90,
    housing: 0,
    minEra: 1,
    territoryRadius: 1,
    summary: 'Arched stone pedestrian bridge spanning an urban canal. Citizens walk across while gondolas and water taxis pass underneath.',
  },
  water_taxi_stop: {
    type: 'water_taxi_stop',
    label: 'Water Taxi Landing',
    woodCost: 4,
    stoneCost: 4,
    goldCost: 4,
    maxHp: 110,
    housing: 0,
    minEra: 1,
    territoryRadius: 2,
    summary: 'Canalside boarding landing. Place 2+ landings along connected canals or rivers to auto-dispatch gondolas and water buses.',
  },
  seawall: {
    type: 'seawall',
    label: 'Coastal Seawall',
    woodCost: 1,
    stoneCost: 5,
    goldCost: 2,
    maxHp: 180,
    housing: 0,
    minEra: 1,
    territoryRadius: 1,
    summary: 'Reinforced stone-and-riprap floodwall protecting low islands and river deltas from coastal storm surges.',
  },
  flood_dam: {
    type: 'flood_dam',
    label: 'Delta Flood Dam',
    woodCost: 6,
    stoneCost: 16,
    goldCost: 14,
    maxHp: 280,
    housing: 0,
    minEra: 2,
    territoryRadius: 3,
    summary: 'Storm-closing flood barrier and clean hydroelectric spillway (Age II+): shields river basins from surges and generates +14–22 MW.',
  },
  cargo_quay: {
    type: 'cargo_quay',
    label: 'Cargo Quay',
    woodCost: 10,
    stoneCost: 16,
    goldCost: 18,
    maxHp: 240,
    housing: 0,
    minEra: 2,
    territoryRadius: 4,
    summary: '2×1 modular container wharf (Age II+). Place on waterfront next to road or rail; snap Gantry Cranes, Rail Transfer Yards, Container Yards & Cruise Piers beside it.',
  },
  gantry_crane: {
    type: 'gantry_crane',
    label: 'Port Gantry Crane',
    woodCost: 4,
    stoneCost: 10,
    goldCost: 14,
    maxHp: 160,
    housing: 0,
    minEra: 2,
    territoryRadius: 2,
    summary: 'Ship-to-shore container crane (Age II+). Place beside a Cargo Quay to boost loading speed and grow into a Container Terminal.',
  },
  rail_transfer_yard: {
    type: 'rail_transfer_yard',
    label: 'Rail-to-Ship Transfer Yard',
    woodCost: 8,
    stoneCost: 16,
    goldCost: 20,
    maxHp: 220,
    housing: 0,
    minEra: 2,
    territoryRadius: 3,
    summary: '2×2 intermodal rail yard (Age II+). Links freight rail directly to modular seaports for zero-congestion exports & imports.',
  },
  container_yard: {
    type: 'container_yard',
    label: 'Container Storage Yard',
    woodCost: 4,
    stoneCost: 8,
    goldCost: 10,
    maxHp: 160,
    housing: 0,
    minEra: 2,
    territoryRadius: 2,
    summary: '2×1 ISO container stack yard (Age II+). Buffers seaport exports and boosts terminal tier.',
  },
  cruise_pier: {
    type: 'cruise_pier',
    label: 'Modular Cruise Pier',
    woodCost: 10,
    stoneCost: 14,
    goldCost: 22,
    maxHp: 200,
    housing: 0,
    minEra: 2,
    territoryRadius: 3,
    summary: '2×1 waterfront passenger pier (Age II+). Docks ocean cruise ships alongside modular seaports for tourism.',
  },
  steel_mill: {
    type: 'steel_mill',
    label: 'Steel Mill & Rolling Works',
    woodCost: 10,
    stoneCost: 18,
    goldCost: 24,
    maxHp: 240,
    housing: 0,
    minEra: 2,
    territoryRadius: 3,
    summary: '2×2 heavy industrial mill (Age II+): refines Iron Ore or Port Imports into Steel Alloys for Auto Plants & export contracts.',
  },
  semiconductor_fab: {
    type: 'semiconductor_fab',
    label: 'Clean-Tech Semiconductor Fab',
    woodCost: 10,
    stoneCost: 20,
    goldCost: 34,
    maxHp: 230,
    housing: 0,
    minEra: 3,
    territoryRadius: 3,
    summary: '2×2 zero-smog high-tech fab (Age III): produces Semiconductors for Electronics Plants, Data Centers & high-value export contracts.',
  },
  // [/feat-city-gameplay-infra]
  // [feat-transit-engineering]
  gondola_station: {
    type: 'gondola_station',
    label: 'Aerial Gondola Terminal',
    woodCost: 8,
    stoneCost: 10,
    goldCost: 12,
    maxHp: 190,
    housing: 0,
    minEra: 2,
    territoryRadius: 4,
    summary: 'Valley or summit aerial cableway terminal (Age II+): strings catenary gondolas & cable cars over mountains, rivers & islands.',
  },
  funicular_station: {
    type: 'funicular_station',
    label: 'Mountain Funicular Headhouse',
    woodCost: 8,
    stoneCost: 12,
    goldCost: 12,
    maxHp: 200,
    housing: 0,
    minEra: 2,
    territoryRadius: 4,
    summary: 'Steep hillside cable-hoist station (Age II+): hauls commuters & alpine tourists up steep slopes where rail cannot climb.',
  },
  grand_central_hall: {
    type: 'grand_central_hall',
    label: 'Grand Multi-Modal Central Hall',
    woodCost: 32,
    stoneCost: 48,
    goldCost: 45,
    maxHp: 520,
    housing: 6,
    minEra: 3,
    territoryRadius: 9,
    summary: '3×3 or 4×4 Beaux-Arts multi-modal hub (Age III): unifies Bullet Rail, Rail, El-Rail, Subway, Tram & Bus with zero transfer wait.',
  },
  bike_share_dock: {
    type: 'bike_share_dock',
    label: 'Bike-Share & Micro-Mobility Dock',
    woodCost: 3,
    stoneCost: 3,
    goldCost: 6,
    maxHp: 110,
    housing: 0,
    minEra: 2,
    territoryRadius: 2,
    summary: 'Micro-mobility station (Age II+): boosts short-trip cycling & e-scooters within r=6, cutting road congestion and smog.',
  },
  // [/feat-transit-engineering]
  // [feat-living-waterfronts] placeholder balance numbers; tuned by the owning agents
  reserve_lodge: {
    type: 'reserve_lodge',
    label: 'Reserve Lodge',
    woodCost: 6,
    stoneCost: 8,
    goldCost: 14,
    maxHp: 160,
    housing: 0,
    minEra: 2,
    territoryRadius: 3,
    summary: '2×1 visitor lodge (Age II+). Start a Nature Reserve beside a waterfall, reef, canyon or geothermal vents, then snap boardwalks, enclosures and an aquarium onto it.',
  },
  nature_boardwalk: {
    type: 'nature_boardwalk',
    label: 'Nature Boardwalk',
    woodCost: 2,
    stoneCost: 1,
    goldCost: 2,
    maxHp: 60,
    housing: 0,
    minEra: 2,
    territoryRadius: 1,
    summary: '1×1 raised timber trail (Age II+). Drag it to link a Reserve Lodge to wildlife enclosures and viewpoints without levelling the terrain.',
  },
  wildlife_enclosure: {
    type: 'wildlife_enclosure',
    label: 'Wildlife Enclosure',
    woodCost: 8,
    stoneCost: 10,
    goldCost: 18,
    maxHp: 180,
    housing: 0,
    minEra: 2,
    territoryRadius: 3,
    summary: '2×2 habitat (Age II+). Snap it onto a Reserve Lodge or Nature Boardwalk to grow the Nature Reserve.',
  },
  coastal_aquarium: {
    type: 'coastal_aquarium',
    label: 'Coastal Aquarium',
    woodCost: 10,
    stoneCost: 18,
    goldCost: 30,
    maxHp: 220,
    housing: 0,
    minEra: 3,
    territoryRadius: 3,
    summary: '3×2 shoreline aquarium (Age III). Snap it onto a Nature Reserve on the coast to reach the top reserve tier.',
  },
  shore_boardwalk: {
    type: 'shore_boardwalk',
    label: 'Shore Boardwalk',
    woodCost: 2,
    stoneCost: 1,
    goldCost: 3,
    maxHp: 60,
    housing: 0,
    minEra: 2,
    territoryRadius: 1,
    summary: '1×1 seaside boardwalk (Age II+). Drag it along a beach; link it to arcade piers and marina berths.',
  },
  arcade_pier: {
    type: 'arcade_pier',
    label: 'Arcade Pier',
    woodCost: 8,
    stoneCost: 6,
    goldCost: 20,
    maxHp: 170,
    housing: 0,
    minEra: 2,
    territoryRadius: 3,
    summary: '2×1 pier with arcade and rides (Age II+). Place on a shore beside a Shore Boardwalk to earn leisure income.',
  },
  marina_berth: {
    type: 'marina_berth',
    label: 'Marina Berth',
    woodCost: 6,
    stoneCost: 6,
    goldCost: 16,
    maxHp: 150,
    housing: 0,
    minEra: 2,
    territoryRadius: 3,
    summary: '2×1 leisure sailboat berth (Age II+). Place on the shore beside a boardwalk or yacht club; never blocks a shipping channel.',
  },
  yacht_club: {
    type: 'yacht_club',
    label: 'Yacht Club',
    woodCost: 8,
    stoneCost: 10,
    goldCost: 26,
    maxHp: 190,
    housing: 0,
    minEra: 3,
    territoryRadius: 3,
    summary: '2×1 clubhouse for the marina (Age III). Link it to Marina Berths to host more boats and regattas.',
  },
  // [/feat-living-waterfronts]
  // [feat-endgame-and-building-packs]
  neighborhood_clinic: {
    type: 'neighborhood_clinic',
    label: 'Neighborhood Clinic',
    woodCost: 6,
    stoneCost: 8,
    goldCost: 6,
    maxHp: 150,
    housing: 0,
    minEra: 1,
    territoryRadius: 2,
    summary: '1×1 affordable local clinic (Age I+, r=7): serves 450 base residents, dispatches medical aid, and curbs early outbreaks.',
  },
  medical_research_center: {
    type: 'medical_research_center',
    label: 'Medical Research Center',
    woodCost: 20,
    stoneCost: 34,
    goldCost: 95,
    maxHp: 420,
    housing: 0,
    minEra: 3,
    territoryRadius: 6,
    summary: '2×2 flagship trauma & research complex (Age III, r=15): serves 2,600 residents, generates Lore, and shields against plagues.',
  },
  emergency_ops_center: {
    type: 'emergency_ops_center',
    label: 'Emergency Ops & Shelter',
    woodCost: 16,
    stoneCost: 28,
    goldCost: 70,
    maxHp: 480,
    housing: 0,
    minEra: 2,
    territoryRadius: 5,
    summary: '2×2 reinforced disaster command & shelter (Age II+): cuts earthquake, hurricane, blizzard & heatwave damage and protects residents.',
  },
  fire_aviation_base: {
    type: 'fire_aviation_base',
    label: 'Fire Aviation Base',
    woodCost: 18,
    stoneCost: 30,
    goldCost: 90,
    maxHp: 380,
    housing: 0,
    minEra: 3,
    territoryRadius: 6,
    summary: '2×2 aerial firefighting base (Age III, r=20): serves 3,800 residents with rapid wide-area fire suppression.',
  },
  police_hq: {
    type: 'police_hq',
    label: 'Police HQ',
    woodCost: 16,
    stoneCost: 26,
    goldCost: 68,
    maxHp: 360,
    housing: 0,
    minEra: 2,
    territoryRadius: 6,
    summary: '2×2 regional command precinct (Age II+, r=18): serves 3,200 residents, deters crime citywide, and secures major events.',
  },
  ski_resort: {
    type: 'ski_resort',
    label: 'Ski Resort & Chalet',
    woodCost: 24,
    stoneCost: 20,
    goldCost: 65,
    maxHp: 280,
    housing: 4,
    minEra: 2,
    territoryRadius: 5,
    summary: '2×2 alpine chalet lodge (Age II+): thrives on hills & in Winter (2× Winter tourism) and synergizes strongly with Gondola Stations.',
  },
  thermal_spa: {
    type: 'thermal_spa',
    label: 'Thermal Hot Springs',
    woodCost: 14,
    stoneCost: 18,
    goldCost: 42,
    maxHp: 240,
    housing: 0,
    minEra: 1,
    territoryRadius: 4,
    summary: '2×2 geothermal mountain spa (Age I+): boosts citizen health, Winter tourism, and upland land value.',
  },
  hilltop_observatory: {
    type: 'hilltop_observatory',
    label: 'Hilltop Observatory',
    woodCost: 14,
    stoneCost: 24,
    goldCost: 58,
    maxHp: 260,
    housing: 0,
    minEra: 2,
    territoryRadius: 5,
    summary: '2×2 observatory & planetarium (Age II+): yields higher Lore, Education, and stargazing tourism at higher terrain elevations.',
  },
  broadcast_tower: {
    type: 'broadcast_tower',
    label: 'Broadcast Tower',
    woodCost: 8,
    stoneCost: 14,
    goldCost: 34,
    maxHp: 210,
    housing: 0,
    minEra: 2,
    territoryRadius: 5,
    summary: '1×1 radio & TV tower (Age II+): lifts Mayor approval, election campaign reach, and emergency disaster warning preparedness.',
  },
  embassy: {
    type: 'embassy',
    label: 'Embassy & Consulate',
    woodCost: 14,
    stoneCost: 24,
    goldCost: 60,
    maxHp: 300,
    housing: 0,
    minEra: 2,
    territoryRadius: 5,
    summary: '2×2 diplomatic mission (Age II+): boosts rival trade, trust, Climate Accords, faster Relic Swaps & Envoy missions, and megaproject pace.',
  },
  convention_center: {
    type: 'convention_center',
    label: 'Convention & Expo Center',
    woodCost: 24,
    stoneCost: 36,
    goldCost: 110,
    maxHp: 380,
    housing: 0,
    minEra: 3,
    territoryRadius: 6,
    summary: "2×2 exhibition hall (Age III): draws major business & expo tourism, boosts nearby Business Parks & Hotels, and elevates World's Fairs.",
  },
  vineyard: {
    type: 'vineyard',
    label: 'Vineyard & Winery',
    woodCost: 10,
    stoneCost: 4,
    goldCost: 12,
    maxHp: 110,
    housing: 0,
    minEra: 1,
    territoryRadius: 2,
    summary: '1×1 scenic hillside vineyard (Age I+): produces food, fine vintages, Gold, and countryside tourism appeal.',
  },
  orchard: {
    type: 'orchard',
    label: 'Orchard Grove',
    woodCost: 8,
    stoneCost: 2,
    goldCost: 8,
    maxHp: 100,
    housing: 0,
    minEra: 1,
    territoryRadius: 2,
    summary: '1×1 fruit orchard (Age I+): supplies fresh harvest, absorbs carbon, and raises nearby rural land value.',
  },
  fishery_cannery: {
    type: 'fishery_cannery',
    label: 'Fishery & Cannery',
    woodCost: 12,
    stoneCost: 8,
    goldCost: 16,
    maxHp: 150,
    housing: 0,
    minEra: 1,
    territoryRadius: 2,
    summary: '1×1 coastal cannery (Age I+): processes nearby fish shoals into abundant food, Gold, and preserved seafood.',
  },
  vertical_farm: {
    type: 'vertical_farm',
    label: 'Vertical Hydroponic Farm',
    woodCost: 16,
    stoneCost: 28,
    goldCost: 85,
    maxHp: 320,
    housing: 0,
    minEra: 3,
    territoryRadius: 4,
    summary: '2×2 clean-tech hydroponic tower (Age III): yields high urban food output with zero smog inside dense cities.',
  },
  desalination_plant: {
    type: 'desalination_plant',
    label: 'Desalination Plant',
    woodCost: 16,
    stoneCost: 34,
    goldCost: 95,
    maxHp: 340,
    housing: 0,
    minEra: 3,
    territoryRadius: 4,
    summary: '2×2 coastal desalination plant (Age III): turns seawater into clean drinking water for 11,000 residents, immune to river pollution.',
  },
  tidal_surge_barrier: {
    type: 'tidal_surge_barrier',
    label: 'Tidal Surge Barrier',
    woodCost: 10,
    stoneCost: 28,
    goldCost: 55,
    maxHp: 460,
    housing: 0,
    minEra: 3,
    territoryRadius: 3,
    summary: '1×1 heavy hydraulic storm gate (Age III, r=10): shields low coasts from King Tides and extreme Wave 3 hurricane storm surges.',
  },
  fusion_reactor: {
    type: 'fusion_reactor',
    label: 'Fusion Reactor',
    woodCost: 30,
    stoneCost: 85,
    goldCost: 420,
    maxHp: 520,
    housing: 0,
    minEra: 3,
    territoryRadius: 6,
    summary: '3×3 clean magnetic-confinement reactor (Age III): delivers 4,800 MW of zero-carbon, zero-smog, meltdown-free endgame power.',
  },
  cinema: {
    type: 'cinema',
    label: 'Cinema Multiplex',
    woodCost: 10,
    stoneCost: 12,
    goldCost: 22,
    maxHp: 180,
    housing: 0,
    minEra: 2,
    territoryRadius: 3,
    summary: '1×1 neighborhood cinema (Age II+): boosts citizen happiness, evening commercial footfall, and local land value.',
  },
  aquatics_center: {
    type: 'aquatics_center',
    label: 'Aquatics & Rec Center',
    woodCost: 16,
    stoneCost: 22,
    goldCost: 52,
    maxHp: 280,
    housing: 0,
    minEra: 2,
    territoryRadius: 5,
    summary: '2×2 natatorium & recreation complex (Age II+): raises health, happiness, land value, and City Games readiness.',
  },
  public_bathhouse: {
    type: 'public_bathhouse',
    label: 'Public Bathhouse & Spa',
    woodCost: 8,
    stoneCost: 12,
    goldCost: 16,
    maxHp: 170,
    housing: 0,
    minEra: 1,
    territoryRadius: 3,
    summary: '1×1 civic bathhouse (Age I+): evolves across all 3 Ages, lifting local health, happiness, and neighborhood comfort.',
  },
  botanical_conservatory: {
    type: 'botanical_conservatory',
    label: 'Conservatory & Market Hall',
    woodCost: 16,
    stoneCost: 20,
    goldCost: 48,
    maxHp: 260,
    housing: 0,
    minEra: 2,
    territoryRadius: 5,
    summary: '2×2 glasshouse & farmers hall (Age II+): absorbs carbon, boosts food comfort, draws visitors, and raises land value.',
  },
  // [/feat-endgame-and-building-packs]
  // [feat-treasury-sinks] Late-game 3x3 prestige landmark treasury sink
  sovereign_monument: {
    type: 'sovereign_monument',
    label: 'Sovereign Monument',
    woodCost: 180,
    stoneCost: 360,
    goldCost: 12000,
    maxHp: 1400,
    housing: 0,
    minEra: 3,
    territoryRadius: 14,
    summary:
      '3×3 Age III Late-Game Prestige Landmark: tiered marble colonnade & gilded spire projecting +34 Land Value (r=14), +18% Tourism Appeal, +8 Civic Prestige & +6 Mayor Approval.',
  },
  // [/feat-treasury-sinks]
  // [feat-phase3-buildings] Coastal seafood chain & World Expo permanent commemorative landmark
  fishing_wharf: {
    type: 'fishing_wharf',
    label: 'Fishing Wharf',
    woodCost: 16,
    stoneCost: 6,
    goldCost: 8,
    maxHp: 140,
    housing: 0,
    minEra: 1,
    territoryRadius: 3,
    summary:
      '1×1 Age I+ coastal timber wharf & boathouse: harvests fresh seafood (+Food) and supports the coastal fishing fleet near fish shoals.',
  },
  cannery: {
    type: 'cannery',
    label: 'Waterfront Cannery',
    woodCost: 24,
    stoneCost: 30,
    goldCost: 36,
    maxHp: 260,
    housing: 0,
    minEra: 2,
    territoryRadius: 4,
    summary:
      '2×2 Age II+ industrial food-processing hall: preserves fish & farm harvests into tinned Food & trade Gold, amplifying nearby Fishing Wharves.',
  },
  commemorative_plaza: {
    type: 'commemorative_plaza',
    label: 'Commemorative Plaza',
    woodCost: 20,
    stoneCost: 48,
    goldCost: 60,
    maxHp: 380,
    housing: 0,
    minEra: 2,
    territoryRadius: 8,
    summary:
      '2×2 Age II+ World Expo & Summer Games permanent civic landmark: travertine ceremonial plaza, bronze globe monument & fountain (+24 Land Value r=8, Tourism & Civic Pride).',
  },
  // [/feat-phase3-buildings]
  // [feat-hydro-dam]
  hydro_dam: {
    type: 'hydro_dam',
    label: 'Hydroelectric Dam',
    woodCost: 18,
    stoneCost: 70,
    goldCost: 160,
    maxHp: 380,
    housing: 0,
    minEra: 2,
    territoryRadius: 4,
    summary:
      '2×2 upland concrete arch-gravity hydroelectric dam (Age II+): impounds an upstream valley reservoir (up to 24 tiles) and generates strong zero-carbon baseload MW scaled by hydraulic head & reservoir volume.',
  },
  // [/feat-hydro-dam]

};

export const SOVEREIGN_MONUMENT_GOLD_COST = 12000;
export const SOVEREIGN_MONUMENT_WOOD_COST = 180;
export const SOVEREIGN_MONUMENT_STONE_COST = 360;
export const SOVEREIGN_MONUMENT_RADIUS = 14;

export const TOURISM_GATEWAY_STRUCTURES: ReadonlySet<StructureType> = new Set<StructureType>([
  'regional_airport',
  'international_airport',
  'cruise_terminal',
  'airdock',
  'spaceport',
  'ferry_terminal',
  'grand_central',
  'grand_central_hall',
  'train_station',
  'gondola_station',
  'funicular_station',
]);

export const TOURISM_LODGING_STRUCTURES: ReadonlySet<StructureType> = new Set<StructureType>([
  'grand_hotel',
  'beach_resort',
  'neon_casino',
  'campsite',
  'naturist_camp',
  'tavern',
]);

export const THEME_PARK_STRUCTURES: ReadonlySet<StructureType> = new Set<StructureType>([
  'theme_park_gate',
  'roller_coaster',
  'ferris_wheel',
  'water_park',
  'theme_plaza',
]);

export const DIVERSE_COMMERCIAL_STRUCTURES: ReadonlySet<StructureType> = new Set<StructureType>([
  'market',
  'tavern',
  'bistro',
  'grocer',
  'taproom',
  'cocktail_bar',
  'boutique_arcade',
  'department_store',
  'business_park',
  'showroom',
  'data_center',
  'bank',
  'emporium',
  'office_tower',
  'gallery_loft',
  'craft_market',
]);

export const SPECIALTY_INDUSTRIAL_STRUCTURES: ReadonlySet<StructureType> = new Set<StructureType>([
  'food_plant',
  'cannery',
  'brewery',
  'furniture_mill',
  'textile_plant',
  'electronics_plant',
  'logistics_hub',
  'pharma_lab',
  'auto_plant',
  'steel_mill',
  'semiconductor_fab',
]);

export const CAMPUS_STRUCTURES: ReadonlySet<StructureType> = new Set<StructureType>([
  'university',
  'library',
  'academy',
  'campus_dorm',
  'science_hall',
  'campus_quad',
  'campus_field',
  'student_union',
  'lecture_hall',
  'campus_chapel',
]);

export type MegaWonderId =
  | 'solar_colossus'
  | 'poseidon_harbor'
  | 'titan_foundry'
  | 'world_tree_sanctum';

export const MEGA_WONDER_ORDER: readonly MegaWonderId[] = [
  'solar_colossus',
  'poseidon_harbor',
  'titan_foundry',
  'world_tree_sanctum',
];

export const MEGA_WONDER_DEFS: Record<MegaWonderId, MegaWonderDef> = {
  solar_colossus: {
    type: 'solar_colossus',
    name: 'Solar Colossus',
    icon: '☀️',
    width: 3,
    height: 3,
    minEra: 2,
    favoredAspect: 'sun_architect',
    affinityDiscount: 0.2,
    summary: '3x3 Bronze Sun Beacon (Age II+): amplifies Faith, Knowledge & construction tempo.',
  },
  poseidon_harbor: {
    type: 'poseidon_harbor',
    name: 'Poseidon Grand Harbor',
    icon: '🔱',
    width: 3,
    height: 3,
    minEra: 2,
    favoredAspect: 'ocean_sovereign',
    affinityDiscount: 0.2,
    coastal: true,
    summary: '3x3 Maritime Rotunda (Age II+): magnifies Seaport exports, Ferry transit & naval strength.',
  },
  titan_foundry: {
    type: 'titan_foundry',
    name: 'Titan Forge-Pantheon',
    icon: '⚒️',
    width: 3,
    height: 3,
    minEra: 3,
    favoredAspect: 'forge_titan',
    affinityDiscount: 0.2,
    summary: '3x3 Heavy Foundry (Age III+): drives industrial Goods surges & fortress resilience.',
  },
  world_tree_sanctum: {
    type: 'world_tree_sanctum',
    name: 'World-Tree Sanctum',
    icon: '🌳',
    width: 4,
    height: 4,
    minEra: 3,
    favoredAspect: 'verdant_shepherd',
    affinityDiscount: 0.2,
    summary: '4x4 Living Arboretum (Age III): purifies pollution, maximizes Civic Health & houses 18 citizens.',
  },
};

export function isMegaWonder(st: StructureType): st is MegaWonderId {
  return (
    st === 'solar_colossus' ||
    st === 'poseidon_harbor' ||
    st === 'titan_foundry' ||
    st === 'world_tree_sanctum'
  );
}

export const LANDFILL_MAX_LOT_DIM = 6;
export const MAX_UPGRADE_LEVEL = 4;

export function getFixedMultiTileDims(st: StructureType, rot?: 0 | 1 | 2 | 3): { w: number; h: number } | null {
  let dims: { w: number; h: number } | null = null;
  if (st === 'cargo_seaport') dims = { w: 2, h: 2 };
  else if (st === 'freight_depot') dims = { w: 2, h: 1 };
  else if (st === 'museum' || st === 'cathedral' || st === 'art_museum' || st === 'natural_history_museum') dims = { w: 2, h: 2 };
  else if (st === 'gas_plant') dims = { w: 2, h: 1 };
  else if (st === 'nightclub' || st === 'cabaret_theater') dims = { w: 2, h: 1 };
  else if (st === 'night_market') dims = { w: 2, h: 2 };
  else if (st === 'neon_casino') dims = { w: 3, h: 3 };
  else if (st === 'zoo' || st === 'roller_coaster' || st === 'water_park') dims = { w: 4, h: 4 };
  else if (
    st === 'theme_park_gate' ||
    st === 'ferris_wheel' ||
    st === 'theme_plaza' ||
    st === 'beach_resort'
  ) {
    dims = { w: 3, h: 3 };
  }
  else if (st === 'solar_farm') dims = { w: 2, h: 2 };
  else if (st === 'offshore_wind') dims = { w: 2, h: 2 };
  else if (st === 'heliostat_tower') dims = { w: 4, h: 4 };
  else if (st === 'battery_park') dims = { w: 3, h: 2 };
  else if (st === 'eco_arcology') dims = { w: 4, h: 4 };
  else if (st === 'nuclear_plant') dims = { w: 3, h: 3 };
  else if (st === 'water_treatment') dims = { w: 2, h: 2 };
  else if (st === 'sewage_plant') dims = { w: 2, h: 2 };
  else if (st === 'incinerator') dims = { w: 2, h: 2 };
  else if (st === 'regional_airport') dims = { w: 3, h: 2 };
  else if (st === 'international_airport') dims = { w: 5, h: 3 };
  else if (st === 'cruise_terminal') dims = { w: 3, h: 2 };
  else if (st === 'tour_bus_depot') dims = { w: 2, h: 1 };
  else if (st === 'grand_hotel') dims = { w: 2, h: 2 };
  // [feat-aviation]
  else if (st === 'airfield') dims = { w: 4, h: 2 };
  else if (st === 'air_terminal') dims = { w: 2, h: 1 };
  // [/feat-aviation]
  // [feat-city-gameplay-infra]
  else if (st === 'cargo_quay' || st === 'container_yard' || st === 'cruise_pier') dims = { w: 2, h: 1 };
  else if (st === 'rail_transfer_yard' || st === 'steel_mill' || st === 'semiconductor_fab') dims = { w: 2, h: 2 };
  // [/feat-city-gameplay-infra]
  // [feat-transit-engineering]
  else if (st === 'grand_central_hall') dims = { w: 3, h: 3 };
  // [/feat-transit-engineering]
  // [feat-living-waterfronts]
  else if (st === 'reserve_lodge' || st === 'arcade_pier' || st === 'marina_berth' || st === 'yacht_club') dims = { w: 2, h: 1 };
  else if (st === 'wildlife_enclosure') dims = { w: 2, h: 2 };
  else if (st === 'coastal_aquarium') dims = { w: 3, h: 2 };
  // [/feat-living-waterfronts]
  else if (st === 'cemetery') dims = { w: 2, h: 2 };
  // [feat-endgame-and-building-packs]
  else if (
    st === 'medical_research_center' ||
    st === 'emergency_ops_center' ||
    st === 'fire_aviation_base' ||
    st === 'police_hq' ||
    st === 'ski_resort' ||
    st === 'thermal_spa' ||
    st === 'hilltop_observatory' ||
    st === 'embassy' ||
    st === 'convention_center' ||
    st === 'vertical_farm' ||
    st === 'desalination_plant' ||
    st === 'aquatics_center' ||
    st === 'botanical_conservatory'
  ) {
    dims = { w: 2, h: 2 };
  } else if (st === 'fusion_reactor') {
    dims = { w: 3, h: 3 };
  }
  // [/feat-endgame-and-building-packs]
  else if (st === 'sovereign_monument') dims = { w: 3, h: 3 };
  // [feat-phase3-buildings]
  else if (st === 'cannery' || st === 'commemorative_plaza') dims = { w: 2, h: 2 };
  // [/feat-phase3-buildings]
  // [feat-hydro-dam]
  else if (st === 'hydro_dam') dims = { w: 2, h: 2 };
  // [/feat-hydro-dam]
  else if (isMegaWonder(st)) {
    const def = MEGA_WONDER_DEFS[st];
    dims = { w: def.width, h: def.height };
  }
  if (!dims) return null;
  return ((rot ?? 0) & 1) === 1 ? { w: dims.h, h: dims.w } : dims;
}

/** Default multi-tile footprint used by AI autonomous placement (`placeAiStructure`) and legacy fallback sizing. */
export function getAiDefaultMultiTileDims(st: StructureType, rot?: 0 | 1 | 2 | 3): { w: number; h: number } | null {
  if (st === 'landfill') return { w: 3, h: 3 };
  if (st === 'freight_depot') return ((rot ?? 0) & 1) === 1 ? { w: 1, h: 2 } : { w: 2, h: 1 };
  if (isMultiTile2x2(st)) return { w: 2, h: 2 };
  return getFixedMultiTileDims(st, rot);
}

/** Structures whose single-click placement is 2x1 (rotated to 1x2 on odd `rot`), and drag expands up to 4x4. */
export function isMultiTile2x1Base(st: StructureType): boolean {
  return st === 'freight_depot';
}

export function isMultiTile2x2(st: StructureType): boolean {
  return (
    st === 'stadium' ||
    st === 'arena' ||
    st === 'opera_house' ||
    st === 'botanical_dome' ||
    st === 'grand_central' ||
    st === 'plasma_gasifier'
  );
}

export function isSizableLandfillTool(tool: ToolId): boolean {
  return tool === 'civ_landfill';
}

export function isMultiTilePrimary(t: { x: number; y: number; multiTileOrigin?: Coord | null }): boolean {
  return !t.multiTileOrigin || (t.multiTileOrigin.x === t.x && t.multiTileOrigin.y === t.y);
}

export function getMultiTileSize(t: {
  structure: StructureType;
  multiTileOrigin?: Coord | null;
  multiTileSize?: { w: number; h: number } | null;
  buildingRot?: 0 | 1 | 2 | 3;
}): { w: number; h: number } {
  if (!t.multiTileOrigin) return { w: 1, h: 1 };
  if (
    t.multiTileSize &&
    Number.isFinite(t.multiTileSize.w) &&
    Number.isFinite(t.multiTileSize.h) &&
    t.multiTileSize.w >= 1 &&
    t.multiTileSize.h >= 1
  ) {
    return t.multiTileSize;
  }
  const fixed = getFixedMultiTileDims(t.structure, t.buildingRot);
  if (fixed) return fixed;
  if (t.structure === 'landfill') return { w: 3, h: 3 };
  if (t.structure === 'freight_depot') return ((t.buildingRot ?? 0) & 1) === 1 ? { w: 1, h: 2 } : { w: 2, h: 1 };
  return isMultiTile2x2(t.structure) ? { w: 2, h: 2 } : { w: 1, h: 1 };
}

export function isMultiTile(t: {
  structure: StructureType;
  multiTileOrigin?: Coord | null;
  multiTileSize?: { w: number; h: number } | null;
}): boolean {
  if (!t.multiTileOrigin) return false;
  const size = getMultiTileSize(t);
  return size.w * size.h > 1;
}

export function isMultiTileFrontCorner(
  t: {
    x: number;
    y: number;
    structure: StructureType;
    multiTileOrigin?: Coord | null;
    multiTileSize?: { w: number; h: number } | null;
  },
  rotation: CameraRotation = 0
): boolean {
  if (!isMultiTile(t) || !t.multiTileOrigin) return true;
  const { w, h } = getMultiTileSize(t);
  const ox = t.multiTileOrigin.x;
  const oy = t.multiTileOrigin.y;
  if (rotation === 1) {
    return t.x === ox + w - 1 && t.y === oy;
  }
  if (rotation === 2) {
    return t.x === ox && t.y === oy;
  }
  if (rotation === 3) {
    return t.x === ox && t.y === oy + h - 1;
  }
  return t.x === ox + w - 1 && t.y === oy + h - 1;
}

export function getRotatedMultiTileDims(
  t: {
    structure: StructureType;
    multiTileOrigin?: Coord | null;
    multiTileSize?: { w: number; h: number } | null;
  },
  rotation: CameraRotation = 0
): { mw: number; mh: number } {
  const { w, h } = getMultiTileSize(t);
  return rotation % 2 === 0 ? { mw: w, mh: h } : { mw: h, mh: w };
}

export function canMergeMultiTileBuilding(st: StructureType): boolean {
  if (getFixedMultiTileDims(st) !== null && !isMultiTile2x1Base(st)) {
    return false;
  }
  return (
    st !== 'none' &&
    st !== 'road' &&
    st !== 'bridge' &&
    st !== 'rail_track' &&
    st !== 'rail_bridge' &&
    st !== 'pedestrian_street' &&
    st !== 'quay' &&
    st !== 'wall' &&
    st !== 'gate' &&
    st !== 'aqueduct' &&
    st !== 'dock' &&
    st !== 'fishing_wharf' &&
    st !== 'sea_fort' &&
    st !== 'ruins' &&
    st !== 'canal' &&
    st !== 'drawbridge' &&
    st !== 'roundabout' &&
    st !== 'toll_booth' &&
    st !== 'transit_portal' &&
    st !== 'highway_ramp' &&
    st !== 'highway_interchange' &&
    st !== 'airfield' &&
    st !== 'control_tower' &&
    st !== 'air_terminal' &&
    st !== 'hangar' &&
    st !== 'jet_bridge' &&
    st !== 'canal_footbridge' &&
    st !== 'water_taxi_stop' &&
    st !== 'seawall' &&
    st !== 'flood_dam' &&
    st !== 'cargo_quay' &&
    st !== 'gantry_crane' &&
    st !== 'rail_transfer_yard' &&
    st !== 'container_yard' &&
    st !== 'cruise_pier' &&
    st !== 'reserve_lodge' &&
    st !== 'nature_boardwalk' &&
    st !== 'wildlife_enclosure' &&
    st !== 'coastal_aquarium' &&
    st !== 'shore_boardwalk' &&
    st !== 'arcade_pier' &&
    st !== 'marina_berth' &&
    st !== 'yacht_club' &&
    st !== 'coal_mine' &&
    st !== 'oil_derrick' &&
    st !== 'refinery' &&
    st !== 'substation' &&
    st !== 'wind_turbine' &&
    st !== 'water_well' &&
    st !== 'water_pump' &&
    st !== 'water_tower' &&
    st !== 'sewage_outfall' &&
    st !== 'tidal_surge_barrier' &&
    st !== 'broadcast_tower' &&
    st !== 'fishery_cannery' &&
    st !== 'neighborhood_clinic' &&
    st !== 'public_bathhouse' &&
    st !== 'cinema' &&
    st !== 'war_memorial' &&
    st !== 'lighthouse' &&
    st !== 'observation_tower' &&
    st !== 'service_plaza' &&
    st !== 'mayors_statue' &&
    st !== 'parking_garage' &&
    !isMegaWonder(st)
  );
}

const SIZABLE_DECREE_TOOLS: ReadonlySet<ToolId> = new Set<ToolId>([
  'civ_house',
  'civ_townhouse',
  'civ_villa',
  'civ_apartment',
  'civ_farm',
  'civ_industry',
  'civ_workshop',
  'civ_warehouse',
  'civ_factory',
  'civ_shrine',
  'civ_market',
  'civ_tavern',
  'civ_bank',
  'civ_emporium',
  'civ_office',
  'civ_barracks',
  'civ_defense',
  'civ_citadel',
  'civ_wonder',
  'civ_granary',
  'civ_hospital',
  'civ_academy',
  'civ_forge',
  'civ_culture',
  'civ_arcane',
  'civ_airdock',
  'civ_park',
  'civ_power',
  'civ_transit',
  'civ_metro',
  'civ_fire',
  'civ_police',
  'civ_sanitation',
  'civ_school',
  'civ_high_school',
  'civ_university',
  'civ_train_station',
  'civ_manor',
  'civ_mayors_statue',
  'civ_grand_central',
  'civ_exchange',
  'civ_spaceport',
  'civ_parking',
  'civ_freight_depot',
  'civ_substation',
  'civ_courthouse',
  'civ_post_office',
  'civ_ferry_terminal',
  'civ_landfill',
  'civ_compost',
  'civ_plasma_waste',
  'civ_library',
  'civ_campus_dorm',
  'civ_science_hall',
  'civ_campus_quad',
  'civ_campus_field',
  'civ_student_union',
  'civ_lecture_hall',
  'civ_campus_chapel',
  'civ_bistro',
  'civ_grocer',
  'civ_taproom',
  'civ_cocktail_bar',
  'civ_boutique_arcade',
  'civ_department_store',
  'civ_food_plant',
  'civ_brewery',
  'civ_furniture_mill',
  'civ_textile_plant',
  'civ_electronics_plant',
  'civ_business_park',
  'civ_showroom',
  'civ_data_center',
  'civ_logistics_hub',
  'civ_pharma_lab',
  'civ_auto_plant',
  'civ_campsite',
  'civ_naturist_camp',
]);

export function isSizableDecreeTool(tool: ToolId): boolean {
  return SIZABLE_DECREE_TOOLS.has(tool);
}

const NON_BUILDING_DECREE_TOOLS: ReadonlySet<ToolId> = new Set<ToolId>([
  'zone_res',
  'zone_com',
  'zone_ind',
  'zone_dezone',
  'paint_district',
  'erase_district',
  'civ_road',
  'civ_rail',
  'civ_highway',
  'civ_el_rail',
  'civ_subway',
  'civ_canal',
  'civ_drawbridge',
  'civ_plaza',
  'civ_aqueduct',
  'civ_wall',
  'civ_roundabout',
  'civ_toll_booth',
  'civ_bus_stop',
  'civ_tour_bus_stop',
  'civ_tram_stop',
  'civ_muster',
  'civ_highway_ramp',
  'civ_interchange_t',
  'civ_interchange_clover',
  'civ_interchange_diamond',
  'civ_interchange_trumpet',
  'civ_interchange_stack',
  'civ_roundabout_grand',
  'civ_avenue_tram_corridor',
  'civ_canal_footbridge',
  'civ_seawall',
  'civ_flood_dam',
  'civ_adapt_reuse',
  'civ_skybridge',
]);

export function isRotatableBuildingTool(tool: ToolId): boolean {
  return TOOL_DEFS[tool].category === 'decree' && !NON_BUILDING_DECREE_TOOLS.has(tool);
}

export function isMunicipalVehicleRole(role: UnitRole): boolean {
  return (
    role === 'bus' ||
    role === 'tour_bus' ||
    role === 'tram' ||
    role === 'freight_train' ||
    role === 'fire_engine' ||
    role === 'police_car' ||
    role === 'medic_cart' ||
    role === 'sanitation_truck' ||
    role === 'dump_truck' ||
    role === 'school_bus' ||
    role === 'delivery_van' ||
    // [feat-budget-emergency]
    role === 'repair_crew' ||
    // [/feat-budget-emergency]
    role === 'hearse'
  );
}

export interface BridgeKindDef {
  id: BridgeKind;
  label: string;
  shortLabel: string;
  icon: string;
  minEra: EraId;
  allowDeepWater: boolean;
  maxSpan: number;
  shipClearance: 'none' | 'small' | 'all';
  speedMult: number;
  capMult: number;
  woodCost: number;
  stoneCost: number;
  goldCost: number;
  allowRoad: boolean;
  allowRail: boolean;
  summary: string;
}

export const BRIDGE_KIND_ORDER: readonly BridgeKind[] = [
  'wooden_trestle',
  'covered_bridge',
  'causeway',
  'stone_arch',
  'drawbridge',
  'steel_truss',
  'steel_arch',
  // [feat-infra-lighting]
  'tied_arch',
  // [/feat-infra-lighting]
  'cantilever_truss',
  'suspension',
  'cable_stayed',
];

export const BRIDGE_KIND_DEFS: Record<BridgeKind, BridgeKindDef> = {
  wooden_trestle: {
    id: 'wooden_trestle',
    label: 'Wooden Trestle',
    shortLabel: 'Trestle',
    icon: '🪵',
    minEra: 1,
    allowDeepWater: false,
    maxSpan: 6,
    shipClearance: 'none',
    speedMult: 0.9,
    capMult: 0.85,
    woodCost: 3,
    stoneCost: 0,
    goldCost: 0,
    allowRoad: true,
    allowRail: true,
    summary: 'Economical shallow-water timber trestle (max 6 tiles, blocks ship passage underneath).',
  },
  covered_bridge: {
    id: 'covered_bridge',
    label: 'Timber Covered Bridge',
    shortLabel: 'Covered',
    icon: '🏚️',
    minEra: 1,
    allowDeepWater: false,
    maxSpan: 8,
    shipClearance: 'none',
    speedMult: 0.95,
    capMult: 0.95,
    woodCost: 5,
    stoneCost: 3,
    goldCost: 1,
    allowRoad: true,
    allowRail: false,
    summary: 'Charming barn-red timber covered bridge with pitched cedar roof & warm lantern windows (shallow water, max 8 tiles).',
  },
  causeway: {
    id: 'causeway',
    label: 'Stone Causeway',
    shortLabel: 'Causeway',
    icon: '🪨',
    minEra: 1,
    allowDeepWater: false,
    maxSpan: 10,
    shipClearance: 'none',
    speedMult: 1.0,
    capMult: 1.1,
    woodCost: 1,
    stoneCost: 6,
    goldCost: 1,
    allowRoad: true,
    allowRail: true,
    summary: 'Solid stone embankment spanning shallow bays cleanly (blocks ships underneath).',
  },
  stone_arch: {
    id: 'stone_arch',
    label: 'Cut-Stone Arch Bridge',
    shortLabel: 'Stone Arch',
    icon: '🏛️',
    minEra: 1,
    allowDeepWater: false,
    maxSpan: 12,
    shipClearance: 'small',
    speedMult: 1.0,
    capMult: 1.05,
    woodCost: 3,
    stoneCost: 7,
    goldCost: 2,
    allowRoad: true,
    allowRail: true,
    summary: 'Classic vaulted ashlar masonry arches passing boats & ferries underneath shallow channels.',
  },
  drawbridge: {
    id: 'drawbridge',
    label: 'Bascule Drawbridge',
    shortLabel: 'Drawbridge',
    icon: '🌉',
    minEra: 2,
    allowDeepWater: false,
    maxSpan: 8,
    shipClearance: 'all',
    speedMult: 0.95,
    capMult: 0.95,
    woodCost: 8,
    stoneCost: 12,
    goldCost: 6,
    allowRoad: true,
    allowRail: false,
    summary: 'Lifting twin-tower bascule bridge allowing full ship navigation across canals & harbors.',
  },
  steel_truss: {
    id: 'steel_truss',
    label: 'Red-Iron Steel Truss',
    shortLabel: 'Steel Truss',
    icon: '🔩',
    minEra: 2,
    allowDeepWater: true,
    maxSpan: 20,
    shipClearance: 'all',
    speedMult: 1.05,
    capMult: 1.2,
    woodCost: 4,
    stoneCost: 8,
    goldCost: 6,
    allowRoad: true,
    allowRail: true,
    summary: 'High-clearance riveted Warren truss spanning deep water for heavy roads & railways.',
  },
  steel_arch: {
    id: 'steel_arch',
    label: 'Harbour Steel Arch',
    shortLabel: 'Steel Arch',
    icon: '🌈',
    minEra: 2,
    allowDeepWater: true,
    maxSpan: 24,
    shipClearance: 'all',
    speedMult: 1.1,
    capMult: 1.3,
    woodCost: 3,
    stoneCost: 10,
    goldCost: 8,
    allowRoad: true,
    allowRail: true,
    summary: 'Monumental Sydney/Bayonne-style twin-chord steel through-arch with granite pylons for deep harbors & rail.',
  },
  cantilever_truss: {
    id: 'cantilever_truss',
    label: 'Forth Cantilever Truss',
    shortLabel: 'Cantilever',
    icon: '🏗️',
    minEra: 2,
    allowDeepWater: true,
    maxSpan: 28,
    shipClearance: 'all',
    speedMult: 1.08,
    capMult: 1.35,
    woodCost: 3,
    stoneCost: 11,
    goldCost: 9,
    allowRoad: true,
    allowRail: true,
    summary: 'Iconic oxide-crimson diamond steel cantilever bridge built for heavy rail corridors & deep straits.',
  },
  suspension: {
    id: 'suspension',
    label: 'Golden-Gate Suspension',
    shortLabel: 'Suspension',
    icon: '🌁',
    minEra: 2,
    allowDeepWater: true,
    maxSpan: 40,
    shipClearance: 'all',
    speedMult: 1.15,
    capMult: 1.45,
    woodCost: 4,
    stoneCost: 12,
    goldCost: 12,
    allowRoad: true,
    allowRail: true,
    summary: 'Monumental tower-and-cable express span crossing deep straits with top capacity & full shipping clearance.',
  },
  cable_stayed: {
    id: 'cable_stayed',
    label: 'Cable-Stayed Harp Span',
    shortLabel: 'Cable-Stayed',
    icon: '⛵',
    minEra: 3,
    allowDeepWater: true,
    maxSpan: 44,
    shipClearance: 'all',
    speedMult: 1.2,
    capMult: 1.55,
    woodCost: 2,
    stoneCost: 12,
    goldCost: 14,
    allowRoad: true,
    allowRail: true,
    summary: 'Sleek modern white diamond-pylon cable-stayed landmark with fan stay cables & express capacity (Age III).',
  },
  // [feat-infra-lighting]
  tied_arch: {
    id: 'tied_arch',
    label: 'Tied-Arch Bowstring Bridge',
    shortLabel: 'Tied Arch',
    icon: '🏹',
    minEra: 3,
    allowDeepWater: true,
    maxSpan: 20,
    shipClearance: 'all',
    speedMult: 1.15,
    capMult: 1.4,
    woodCost: 2,
    stoneCost: 11,
    goldCost: 11,
    allowRoad: true,
    allowRail: true,
    summary: 'Teal bowstring arch tied by the deck, with criss-cross hangers and an LED light show at night (Age III, deep water, max 20 tiles, road & rail).',
  },
  // [/feat-infra-lighting]
};

export interface RoadStyleDef {
  id: RoadStyle;
  label: string;
  shortLabel: string;
  bridgeLabel: string;
  icon: string;
  defaultLevel: 1 | 2 | 3;
  minEra: EraId;
  woodCost: number;
  stoneCost: number;
  goldCost: number;
  bridgeWoodCost: number;
  bridgeStoneCost: number;
  bridgeGoldCost: number;
  speedMult: number;
  capacityCap: number;
  lvBonus: number;
  pollDelta: number;
  metaBadge: string;
  summary: string;
}

export const ROAD_STYLE_ORDER: readonly RoadStyle[] = [
  'street',
  'dirt',
  'cobble',
  'one_way',
  'tree_avenue',
  'bike_green',
  'bus_tram',
  'bus_lane',
  'avenue_4lane',
  'highway',
];

export interface ParkStyleDef {
  label: string;
  icon: string;
  summary: string;
  /** Smog change stamped within `radius` (the classic park: -34). */
  smog: number;
  /** Land-value bonus stamped within `radius` (the classic park: +28). */
  landValue: number;
  radius: number;
  /** Paved ground instead of lawn, and no lawn trees (the builder draws its own planters). */
  paved: boolean;
}

/**
 * Park styles (plazas-and-parks, 2026-11-30). One `park` structure, many looks: everything that knows 'park'
 * (AI, traffic, workforce, tourism, factions) keeps working, and each style trades the park's two effects:
 * green styles clean more air, paved civic styles raise land value more. 'classic' is the original park and
 * the value for parks without a style, so existing saves and AI parks are unchanged.
 */
export const PARK_STYLE_DEFS: Record<ParkStyle, ParkStyleDef> = {
  classic: {
    label: 'Civic Park', icon: '🌳', smog: -34, landValue: 28, radius: 3, paved: false,
    summary: 'Lawns, paths, a fountain or bandstand and a play corner. Balanced: -34 smog, +28 land value within 3 tiles.',
  },
  garden: {
    label: 'Formal Garden', icon: '🌷', smog: -42, landValue: 26, radius: 3, paved: false,
    summary: 'Clipped hedge parterres, flower beds and a rose arbour. Cleanest air: -42 smog, +26 land value within 3 tiles.',
  },
  town_square: {
    label: 'Town Square', icon: '⛲', smog: -16, landValue: 36, radius: 3, paved: true,
    summary: 'Paved civic square with a fountain, planter trees and lamps. Highest prestige: +36 land value, -16 smog within 3 tiles.',
  },
  playground: {
    label: 'Playground', icon: '🛝', smog: -28, landValue: 30, radius: 3, paved: false,
    summary: 'Swings, slide, climbing frame and sandpit under shade trees. Family favourite: +30 land value, -28 smog within 3 tiles.',
  },
  sports: {
    label: 'Sports Courts', icon: '🏀', smog: -22, landValue: 26, radius: 4, paved: false,
    summary: 'Fenced ball courts and a running track. Draws from further: +26 land value, -22 smog within 4 tiles.',
  },
  market_square: {
    label: 'Market Square', icon: '🎪', smog: -12, landValue: 32, radius: 3, paved: true,
    summary: 'Paved square of striped market stalls and crates. Lively: +32 land value, -12 smog within 3 tiles.',
  },
  beach_boardwalk: {
    label: 'Beach Boardwalk', icon: '🏖️', smog: -18, landValue: 22, radius: 4, paved: false,
    summary: 'Golden sand beachfront with cedar boardwalk, umbrellas, lifeguard tower, pier & coastal tourism and happier citizens (+22 land value, +6 coastal bonus = +28 on the shore, radius 4).',
  },
};

export const PARK_STYLES: readonly ParkStyle[] = ['classic', 'garden', 'town_square', 'playground', 'sports', 'market_square', 'beach_boardwalk'];

/** Style of a park tile (undefined = classic). */
export function parkStyleOf(t: { parkStyle?: ParkStyle }): ParkStyle {
  return t.parkStyle ?? 'classic';
}

export interface PlazaStyleDef {
  id: PlazaStyle;
  label: string;
  icon: string;
  revenueBonusPct: number;
  landValueBonus: number;
  summary: string;
}

export const PLAZA_STYLE_DEFS: Record<PlazaStyle, PlazaStyleDef> = {
  cobble_plaza: {
    id: 'cobble_plaza',
    label: 'Cobblestone Plaza',
    icon: '🧱',
    revenueBonusPct: 12,
    landValueBonus: 10,
    summary: 'Car-free European cobblestone promenade with trees, café tables, benches & road-edge bollards (+12% adjacent shop revenue).',
  },
  night_market_street: {
    id: 'night_market_street',
    label: 'Night Market Street',
    icon: '🏮',
    revenueBonusPct: 25,
    landValueBonus: 14,
    summary: 'Lantern-lit night market street with food stalls, overhead string lights & street performers (+25% shop & dining revenue).',
  },
  cafe_promenade: {
    id: 'cafe_promenade',
    label: 'Café Promenade',
    icon: '☕',
    revenueBonusPct: 18,
    landValueBonus: 15,
    summary: 'Sunny terracotta terrace with striped awnings, bistro seating, string lights & street buskers (+18% hospitality & shop revenue).',
  },
};

export const PLAZA_STYLES: readonly PlazaStyle[] = ['cobble_plaza', 'night_market_street', 'cafe_promenade'];

export function plazaStyleOf(t: { plazaStyle?: PlazaStyle }): PlazaStyle {
  return t.plazaStyle ?? 'cobble_plaza';
}

export interface CanalStyleDef {
  id: 'venetian' | 'dutch' | 'modern';
  label: string;
  icon: string;
  summary: string;
}

export const CANAL_STYLE_DEFS: Record<'venetian' | 'dutch' | 'modern', CanalStyleDef> = {
  venetian: {
    id: 'venetian',
    label: 'Venetian Stone',
    icon: '🛶',
    summary: 'Carved Istrian stone embankments, striped mooring poles & Venetian gondolas.',
  },
  dutch: {
    id: 'dutch',
    label: 'Dutch Brick',
    icon: '🌷',
    summary: 'Warm terracotta canal masonry, cast-iron railings & glass-top canal cruisers.',
  },
  modern: {
    id: 'modern',
    label: 'Modern Waterfront',
    icon: '🚤',
    summary: 'Clean concrete seawall curbing & sleek modern commuter water buses.',
  },
};

export const CANAL_STYLES: readonly ('venetian' | 'dutch' | 'modern')[] = ['venetian', 'dutch', 'modern'];

export interface ParkCapStyleDef {
  id: ParkCapStyle;
  label: string;
  icon: string;
  landValueBonus: number;
  summary: string;
}

export const PARK_CAP_STYLE_DEFS: Record<ParkCapStyle, ParkCapStyleDef> = {
  meadow: {
    id: 'meadow',
    label: 'Greenway Meadow',
    icon: '🌿',
    landValueBonus: 18,
    summary: 'Rolling grassy park lid with winding footpaths, wildflower beds & shade trees bridging over sunken expressways.',
  },
  promenade: {
    id: 'promenade',
    label: 'Cycle Promenade',
    icon: '🚴',
    landValueBonus: 20,
    summary: 'Linear park cap with protected green bikeway, jogging path, pergolas & warm pedestrian street lamps.',
  },
  plaza_garden: {
    id: 'plaza_garden',
    label: 'Civic Terrace',
    icon: '🏛️',
    landValueBonus: 24,
    summary: 'Architectural civic deck with sunken planters, timber pergola pavilion, benches & night floodlights.',
  },
};

export const PARK_CAP_STYLES: readonly ParkCapStyle[] = ['meadow', 'promenade', 'plaza_garden'];

export function parkCapStyleOf(t: { parkCapStyle?: ParkCapStyle }): ParkCapStyle {
  return t.parkCapStyle ?? 'meadow';
}

/** trafficLoad (0-100) at or above which a road counts as congested. Shared by the city report, overlays and advisors. */
export const CONGESTED_TRAFFIC_LOAD = 70;

export const ROAD_STYLE_DEFS: Record<RoadStyle, RoadStyleDef> = {
  street: {
    id: 'street',
    label: 'Small 2-Lane Road',
    shortLabel: 'Small Rd',
    bridgeLabel: 'Concrete Girder Bridge',
    icon: '▫️',
    defaultLevel: 1,
    minEra: 1,
    woodCost: 1,
    stoneCost: 1,
    goldCost: 0,
    bridgeWoodCost: 4,
    bridgeStoneCost: 3,
    bridgeGoldCost: 0,
    speedMult: 1.6,
    capacityCap: 1.15,
    lvBonus: 2,
    pollDelta: 0,
    metaBadge: '1.6× · 1🪵 1🪨 · Local',
    summary: 'Everyday compact 2-lane local street & girder bridge; re-click same style to widen Lv.1 → Lv.3.',
  },
  dirt: {
    id: 'dirt',
    label: 'Dirt Country Lane',
    shortLabel: 'Dirt',
    bridgeLabel: 'Timber Trestle Bridge',
    icon: '🛤️',
    defaultLevel: 1,
    minEra: 1,
    woodCost: 1,
    stoneCost: 0,
    goldCost: 0,
    bridgeWoodCost: 3,
    bridgeStoneCost: 0,
    bridgeGoldCost: 0,
    speedMult: 1.28,
    capacityCap: 0.82,
    lvBonus: 0,
    pollDelta: 0,
    metaBadge: '1.28× · 1🪵 · Rural',
    summary: 'Low-cost packed-earth trail & timber trestle bridge; ideal for farms, lumber mills & frontier hamlets.',
  },
  cobble: {
    id: 'cobble',
    label: 'Cobble Heritage Street',
    shortLabel: 'Cobble',
    bridgeLabel: 'Stone Arch Bridge',
    icon: '🧱',
    defaultLevel: 1,
    minEra: 1,
    woodCost: 2,
    stoneCost: 1,
    goldCost: 0,
    bridgeWoodCost: 6,
    bridgeStoneCost: 4,
    bridgeGoldCost: 0,
    speedMult: 1.55,
    capacityCap: 1.0,
    lvBonus: 5,
    pollDelta: 0,
    metaBadge: '1.55× · +5 LV · Classic',
    summary: 'Dressed stone cobblestone street & arched masonry bridge; click existing cobble to widen Lv.1 → Lv.3.',
  },
  one_way: {
    id: 'one_way',
    label: 'One-Way Arterial',
    shortLabel: 'One-Way',
    bridgeLabel: 'One-Way Girder Span',
    icon: '➡️',
    defaultLevel: 2,
    minEra: 2,
    woodCost: 1,
    stoneCost: 2,
    goldCost: 1,
    bridgeWoodCost: 4,
    bridgeStoneCost: 5,
    bridgeGoldCost: 2,
    speedMult: 1.78,
    capacityCap: 1.65,
    lvBonus: 1,
    pollDelta: 1,
    metaBadge: '1.78× · Directional · -35% Wait',
    summary: 'Directional street following drag vector (click again to reverse); cuts intersection signal delay by 35%.',
  },
  tree_avenue: {
    id: 'tree_avenue',
    label: 'Tree-Lined Avenue',
    shortLabel: 'Avenue',
    bridgeLabel: 'Parkway Stone Bridge',
    icon: '🌳',
    defaultLevel: 2,
    minEra: 1,
    woodCost: 3,
    stoneCost: 2,
    goldCost: 2,
    bridgeWoodCost: 6,
    bridgeStoneCost: 5,
    bridgeGoldCost: 3,
    speedMult: 1.72,
    capacityCap: 1.7,
    lvBonus: 12,
    pollDelta: -10,
    metaBadge: '1.72× · +12 LV · -10 Smog',
    summary: 'Planted boulevard median & sidewalk canopy trees scrubbing nearby smog and lifting residential Land Value.',
  },
  bike_green: {
    id: 'bike_green',
    label: 'Bike-Lane Green Street',
    shortLabel: 'Bike',
    bridgeLabel: 'Greenway Cycle Bridge',
    icon: '🚲',
    defaultLevel: 2,
    minEra: 1,
    woodCost: 2,
    stoneCost: 2,
    goldCost: 2,
    bridgeWoodCost: 5,
    bridgeStoneCost: 5,
    bridgeGoldCost: 2,
    speedMult: 1.68,
    capacityCap: 1.6,
    lvBonus: 9,
    pollDelta: -8,
    metaBadge: '1.68× · -22% Cars · Eco',
    summary: 'Protected emerald cycle lanes & rain bioswales cutting car congestion -22% and boosting walker speed.',
  },
  bus_tram: {
    id: 'bus_tram',
    label: 'Bus & Streetcar Boulevard',
    shortLabel: 'Transit',
    bridgeLabel: 'Transit Rail Viaduct',
    icon: '🚋',
    defaultLevel: 3,
    minEra: 2,
    woodCost: 3,
    stoneCost: 4,
    goldCost: 4,
    bridgeWoodCost: 7,
    bridgeStoneCost: 7,
    bridgeGoldCost: 5,
    speedMult: 1.85,
    capacityCap: 2.35,
    lvBonus: 8,
    pollDelta: -4,
    metaBadge: '2.25× Bus · +Transit · Age II+',
    summary: 'Crimson bus-only lanes & embedded streetcar rails boosting Bus & emergency dispatch speed to 2.25× (Age II+).',
  },
  bus_lane: {
    id: 'bus_lane',
    label: 'Bus-Lane Street',
    shortLabel: 'Bus Lane',
    bridgeLabel: 'Bus-Lane Stone Bridge',
    icon: '🚌',
    defaultLevel: 2,
    minEra: 2,
    woodCost: 2,
    stoneCost: 3,
    goldCost: 2,
    bridgeWoodCost: 5,
    bridgeStoneCost: 6,
    bridgeGoldCost: 3,
    speedMult: 1.1,
    capacityCap: 1.15,
    lvBonus: 3,
    pollDelta: 0,
    metaBadge: 'Street cap · Buses skip jams',
    summary: 'Street with a painted red bus lane each side: cars queue like a normal street, but buses and trams ignore congestion.',
  },
  avenue_4lane: {
    id: 'avenue_4lane',
    label: '4-Lane Grand Boulevard',
    shortLabel: '4-Lane Blvd',
    bridgeLabel: '4-Lane Arch Viaduct',
    icon: '🛣️',
    defaultLevel: 3,
    minEra: 2,
    woodCost: 2,
    stoneCost: 5,
    goldCost: 4,
    bridgeWoodCost: 5,
    bridgeStoneCost: 9,
    bridgeGoldCost: 5,
    speedMult: 1.95,
    capacityCap: 2.7,
    lvBonus: 6,
    pollDelta: 2,
    metaBadge: '1.95× · 2.7× Cap · Turn Bays',
    summary: 'Divided 4-lane metropolitan boulevard with landscaped stone median, double-arm lamps & dedicated turn bays.',
  },
  highway: {
    id: 'highway',
    label: 'Expressway Highway',
    shortLabel: 'Hwy',
    bridgeLabel: 'Cable-Stayed Suspension Bridge',
    icon: '🛣️',
    defaultLevel: 3,
    minEra: 2,
    woodCost: 2,
    stoneCost: 6,
    goldCost: 6,
    bridgeWoodCost: 6,
    bridgeStoneCost: 10,
    bridgeGoldCost: 8,
    speedMult: 2.35,
    capacityCap: 3.2,
    lvBonus: -6,
    pollDelta: 8,
    metaBadge: '2.35× Speed · Max Cap · Age II+',
    summary: 'Multi-lane concrete-barrier expressway & cable-stayed suspension bridge built for heavy inter-city speed (Age II+).',
  },
  highway_elevated: {
    id: 'highway_elevated',
    label: '2-Tile Elevated Highway',
    shortLabel: 'El-Hwy 2x',
    bridgeLabel: 'Twin-Deck Suspension Span',
    icon: '🛣️',
    defaultLevel: 3,
    minEra: 2,
    woodCost: 4,
    stoneCost: 10,
    goldCost: 10,
    bridgeWoodCost: 8,
    bridgeStoneCost: 14,
    bridgeGoldCost: 12,
    speedMult: 2.65,
    capacityCap: 4.4,
    lvBonus: -8,
    pollDelta: 9,
    metaBadge: '2.65× · Grade-Separated · Age II+',
    summary: '2-tile-wide dual-carriageway elevated highway on concrete pylons spanning cleanly over surface streets & rails.',
  },
};

export function getEffectiveRoadStyle(t: { roadStyle?: RoadStyle }): RoadStyle {
  return t.roadStyle ?? 'cobble';
}

/**
 * True for any piece of the motorway network: a surface expressway (or highway bridge), an elevated highway deck,
 * an on-ramp or an interchange. Used by highway services and regional motorway links.
 */
export function isHighwayTile(
  t: {
    structure: StructureType;
    roadStyle?: RoadStyle;
    sunkenHighway?: boolean;
    elevatedDeck?: { kind: 'highway' | 'el_rail' | 'hsr' };
  } | undefined
): boolean {
  if (!t) return false;
  if (t.sunkenHighway) return true;
  if (t.elevatedDeck?.kind === 'highway') return true;
  if (t.structure === 'highway_ramp' || t.structure === 'highway_interchange') return true;
  if (t.structure === 'road' || t.structure === 'bridge' || t.structure === 'drawbridge') {
    const st = getEffectiveRoadStyle(t);
    return st === 'highway' || st === 'highway_elevated';
  }
  return false;
}

/** True when `t` carries a High-Speed Bullet Rail (Shinkansen / TGV) elevated viaduct deck. */
export function isHsrDeck(
  t: { elevatedDeck?: { kind: string; isRamp?: boolean } } | undefined
): boolean {
  return Boolean(t?.elevatedDeck && t.elevatedDeck.kind === 'hsr');
}

/** A plain at-grade expressway tile: a ground road in the highway style, with no deck, tunnel or overpass. */
export function isGroundExpressway(t: Tile | undefined): boolean {
  return Boolean(
    t &&
      t.structure === 'road' &&
      t.roadStyle === 'highway' &&
      !t.hasOverpass &&
      !t.elevatedDeck &&
      !t.isTunnel &&
      !t.tunnelTube &&
      t.elevation > 0
  );
}

/**
 * The axis an expressway overpass carries the highway along (the street or rail under it runs on the other axis),
 * from the drag direction stored in roadDir. Null when the tile is not a straight expressway overpass.
 */
export function overpassAxis(t: Tile | undefined): 'NS' | 'EW' | null {
  if (!t || !t.hasOverpass || t.structure !== 'road' || t.roadStyle !== 'highway' || t.isTunnel || t.tunnelTube) return null;
  if (t.roadDir === 0 || t.roadDir === 4) return 'NS';
  if (t.roadDir === 2 || t.roadDir === 6) return 'EW';
  return null;
}

/**
 * An expressway overpass dragged diagonally (odd roadDir). The highway runs on its diagonal arms over the street or rail,
 * which uses the orthogonal arms underneath. overpassAxis is null for these.
 */
export function isDiagonalOverpass(t: Tile | undefined): boolean {
  if (!t || !t.hasOverpass || t.structure !== 'road' || t.roadStyle !== 'highway' || t.isTunnel || t.tunnelTube) return false;
  return t.roadDir === 1 || t.roadDir === 3 || t.roadDir === 5 || t.roadDir === 7;
}

/**
 * True when `t` carries a Viaduct Station: a straight Elevated Rail deck tile with the `viaductHalt` marker. It counts as
 * a train station wherever the sim looks for one, whatever is beneath the deck (a street, a plaza, track or open ground).
 */
export function isViaductStation(
  t: { viaductHalt?: boolean; elevatedDeck?: { kind: string; isRamp?: boolean; curveGeom?: unknown; diagEdges?: number } } | undefined
): boolean {
  const d = t?.elevatedDeck;
  return Boolean(t?.viaductHalt && d && d.kind === 'el_rail' && !d.isRamp && !d.curveGeom && !d.diagEdges);
}

export function hasSubwayStation(
  t: { structure: StructureType; buildProgress: number; hasSubwayStation?: boolean } | undefined
): boolean {
  return Boolean(t && (t.hasSubwayStation || (t.structure === 'metro_station' && t.buildProgress >= 80)));
}

export function hasWaterConduit(
  t: { structure: StructureType; buildProgress: number; waterPipe?: boolean } | undefined
): boolean {
  return Boolean(t && (t.waterPipe || (t.structure === 'aqueduct' && t.buildProgress >= 80)));
}

export function isWaterPipeEra(era: EraId): boolean {
  return era >= 3;
}

export const ZONE_META: Record<
  Exclude<ZoneCategory, 'none'>,
  { label: string; short: string; fill: string; stroke: string; solid: string }
> = {
  residential: {
    label: 'Residential Zone',
    short: 'Res',
    fill: 'rgba(34, 197, 94, 0.3)',
    stroke: '#4ade80',
    solid: '#22c55e',
  },
  commercial: {
    label: 'Commercial Zone',
    short: 'Com',
    fill: 'rgba(56, 189, 248, 0.3)',
    stroke: '#7dd3fc',
    solid: '#38bdf8',
  },
  industrial: {
    label: 'Industrial Zone',
    short: 'Ind',
    fill: 'rgba(245, 158, 11, 0.3)',
    stroke: '#fcd34d',
    solid: '#f59e0b',
  },
};

export function getStructureZoneCategory(st: StructureType): ZoneCategory {
  if (st === 'house' || st === 'townhouse' || st === 'villa' || st === 'apartment') {
    return 'residential';
  }
  if (
    st === 'market' ||
    st === 'tavern' ||
    st === 'bistro' ||
    st === 'grocer' ||
    st === 'taproom' ||
    st === 'cocktail_bar' ||
    st === 'boutique_arcade' ||
    st === 'department_store' ||
    st === 'business_park' ||
    st === 'showroom' ||
    st === 'data_center' ||
    st === 'bank' ||
    st === 'emporium' ||
    st === 'office_tower'
  ) {
    return 'commercial';
  }
  if (
    st === 'lumber_camp' ||
    st === 'mine' ||
    st === 'coal_mine' ||
    st === 'oil_derrick' ||
    st === 'refinery' ||
    st === 'hunting_lodge' || // [feat-resource-deposits-fish-game] a resource camp, like the Lumber Mill
    st === 'fishing_wharf' || // [feat-phase3-buildings] coastal seafood extractor
    st === 'cannery' || // [feat-phase3-buildings] industrial seafood & food processor
    st === 'forge' ||
    st === 'workshop' ||
    st === 'warehouse' ||
    st === 'factory' ||
    st === 'food_plant' ||
    st === 'brewery' ||
    st === 'furniture_mill' ||
    st === 'textile_plant' ||
    st === 'electronics_plant' ||
    st === 'logistics_hub' ||
    st === 'pharma_lab' ||
    st === 'auto_plant' ||
    st === 'steel_mill' ||
    st === 'semiconductor_fab'
  ) {
    return 'industrial';
  }
  return 'none';
}

/**
 * RCI structures that zoned land can grow and that may therefore be replaced when their lot is rezoned or
 * re-tiered. Shared by the AI redevelopment pass (civAi) and the player's zone tool gate (engine canZoneTile)
 * so the two can't drift apart.
 */
export const ZONE_REDEVELOPABLE_STRUCTURES: ReadonlySet<StructureType> = new Set<StructureType>([
  'house',
  'townhouse',
  'villa',
  'apartment',
  'market',
  'tavern',
  'bistro',
  'grocer',
  'taproom',
  'cocktail_bar',
  'boutique_arcade',
  'department_store',
  'business_park',
  'showroom',
  'data_center',
  'bank',
  'emporium',
  'office_tower',
  'grand_hotel',
  'izakaya_alley',
  'jazz_club',
  'pool_hall',
  'card_room',
  'gay_bar',
  'rooftop_bar',
  'karaoke_tower',
  'farm',
  // Zoned agri-food Tier-2 granaries must stay redevelopable so promotion/rezoning can replace them.
  // Candidates only ever come from zoned tiles, so civic granaries on unzoned land are never torn down.
  'granary',
  'lumber_camp',
  'mine',
  'workshop',
  'forge',
  'warehouse',
  'factory',
  'food_plant',
  'brewery',
  'furniture_mill',
  'textile_plant',
  'electronics_plant',
  'logistics_hub',
  'pharma_lab',
  'auto_plant',
  'steel_mill',
  'semiconductor_fab',
]);

export function getStructureDensityTier(st: StructureType): ZoneDensity {
  if (
    st === 'apartment' ||
    st === 'loft_apartments' ||
    st === 'emporium' ||
    st === 'department_store' ||
    st === 'data_center' ||
    st === 'karaoke_tower' ||
    st === 'factory' ||
    st === 'office_tower' ||
    st === 'electronics_plant' ||
    st === 'pharma_lab' ||
    st === 'auto_plant' ||
    st === 'steel_mill' ||
    st === 'semiconductor_fab' ||
    st === 'neon_casino' ||
    st === 'nightclub'
  ) {
    return 3;
  }
  if (
    st === 'townhouse' ||
    st === 'villa' ||
    st === 'bank' ||
    st === 'taproom' ||
    st === 'cocktail_bar' ||
    st === 'boutique_arcade' ||
    st === 'business_park' ||
    st === 'showroom' ||
    st === 'grand_hotel' ||
    st === 'card_room' ||
    st === 'rooftop_bar' ||
    st === 'cabaret_theater' ||
    st === 'night_market' ||
    st === 'warehouse' ||
    st === 'logistics_hub' ||
    st === 'forge' ||
    st === 'food_plant' ||
    st === 'cannery' ||
    st === 'brewery' ||
    st === 'furniture_mill' ||
    st === 'textile_plant'
  ) {
    return 2;
  }
  return 1;
}

export interface ToolDef {
  id: ToolId;
  label: string;
  shortLabel: string;
  icon: string;
  category: 'command' | 'decree' | 'terraform' | 'blessing' | 'wrath';
  faithCost: number;
  woodCost: number;
  stoneCost: number;
  goldCost: number;
  brushRadius: number;
  dragLine: boolean;
  shortcut: string;
  description: string;
}

export const TOOL_DEFS: Record<ToolId, ToolDef> = {
  inspect: {
    id: 'inspect',
    label: 'Inspect World',
    shortLabel: 'Inspect',
    icon: '🔍',
    category: 'command',
    faithCost: 0,
    woodCost: 0,
    stoneCost: 0,
    goldCost: 0,
    brushRadius: 0,
    dragLine: false,
    shortcut: 'I',
    description: 'Inspect tile elevation, realm ownership, fertility, structures, and nearby agents.',
  },
  pan: {
    id: 'pan',
    label: 'Pan Camera',
    shortLabel: 'Pan',
    icon: '✋',
    category: 'command',
    faithCost: 0,
    woodCost: 0,
    stoneCost: 0,
    goldCost: 0,
    brushRadius: 0,
    dragLine: false,
    shortcut: 'H',
    description: 'Drag to pan the camera (or use WASD / right-mouse drag anytime).',
  },
  command_units: {
    id: 'command_units',
    label: 'Tactical Squad Command',
    shortLabel: 'Command',
    icon: '🎖️',
    category: 'command',
    faithCost: 0,
    woodCost: 0,
    stoneCost: 0,
    goldCost: 0,
    brushRadius: 0,
    dragLine: false,
    shortcut: '',
    description:
      'Drag a selection box over friendly troops (or Shift+drag anytime), then right-click or click a target to March, Focus-Fire, or Garrison!',
  },
  rally_banner: {
    id: 'rally_banner',
    label: 'Rally Banner',
    shortLabel: 'Rally',
    icon: '🚩',
    category: 'command',
    faithCost: 5,
    woodCost: 0,
    stoneCost: 0,
    goldCost: 0,
    brushRadius: 0,
    dragLine: false,
    shortcut: 'B',
    description: 'Plant Chosen Civ rally banner to guide armies and Avatar toward a target.',
  },
  smite_clear: {
    id: 'smite_clear',
    label: 'Clear / Demolish',
    shortLabel: 'Clear',
    icon: '💥',
    category: 'command',
    faithCost: 2,
    woodCost: 0,
    stoneCost: 0,
    goldCost: 0,
    brushRadius: 0,
    dragLine: true,
    shortcut: 'X',
    description: 'Remove roads, bridges, buildings, ruins or trees across dragged tiles.',
  },
  zone_res: {
    id: 'zone_res',
    label: 'Zone: Residential Layer',
    shortLabel: 'Res Zone',
    icon: '🟩',
    category: 'decree',
    faithCost: 0,
    woodCost: 0,
    stoneCost: 0,
    goldCost: 0,
    brushRadius: 0,
    dragLine: true,
    shortcut: '',
    description: 'Drag Residential blocks for free (skips roads/walls). Uses Light/Med/High density layer to grow Cottages, Townhouses, Villas & Apartments.',
  },
  zone_com: {
    id: 'zone_com',
    label: 'Zone: Commercial Layer',
    shortLabel: 'Com Zone',
    icon: '🟦',
    category: 'decree',
    faithCost: 0,
    woodCost: 0,
    stoneCost: 0,
    goldCost: 0,
    brushRadius: 0,
    dragLine: true,
    shortcut: '',
    description: 'Drag Commercial districts for free (skips roads/walls). Sprouts Markets, Taverns, Merchant Banks, Offices & Grand Emporiums with jobs.',
  },
  zone_ind: {
    id: 'zone_ind',
    label: 'Zone: Industrial Layer',
    shortLabel: 'Ind Zone',
    icon: '🟨',
    category: 'decree',
    faithCost: 0,
    woodCost: 0,
    stoneCost: 0,
    goldCost: 0,
    brushRadius: 0,
    dragLine: true,
    shortcut: '',
    description: 'Drag Industrial districts for free (skips roads/walls). Sprouts Workshops, Mills, Mines, Warehouses & Factories with jobs.',
  },
  zone_dezone: {
    id: 'zone_dezone',
    label: 'Clear Zone Layer',
    shortLabel: 'Dezone',
    icon: '🧹',
    category: 'decree',
    faithCost: 0,
    woodCost: 0,
    stoneCost: 0,
    goldCost: 0,
    brushRadius: 0,
    dragLine: true,
    shortcut: '',
    description: 'Remove RCI zone paint from dragged land (preserves finished landmarks and roads).',
  },
  civ_road: {
    id: 'civ_road',
    label: 'Decree: Road / Bridge',
    shortLabel: 'Road',
    icon: '🛤️',
    category: 'decree',
    faithCost: 0,
    woodCost: 2,
    stoneCost: 1,
    goldCost: 0,
    brushRadius: 0,
    dragLine: true,
    shortcut: 'R',
    description: 'Drag crisp streets; drag across water to build a bridge (pick its type in the Bridge row). Click/drag existing roads to widen Lv.1 Street → Lv.2 Avenue → Lv.3 Boulevard.',
  },
  civ_house: {
    id: 'civ_house',
    label: 'Decree: Housing',
    shortLabel: 'House',
    icon: '🏘️',
    category: 'decree',
    faithCost: 0,
    woodCost: 10,
    stoneCost: 2,
    goldCost: 0,
    brushRadius: 0,
    dragLine: true,
    shortcut: 'Z',
    description: 'Place dwelling blueprints for builders to raise and grow population.',
  },
  civ_townhouse: {
    id: 'civ_townhouse',
    label: 'Decree: Row Townhouse',
    shortLabel: 'Townhouse',
    icon: '🏘️',
    category: 'decree',
    faithCost: 0,
    woodCost: 14,
    stoneCost: 8,
    goldCost: 4,
    brushRadius: 0,
    dragLine: true,
    shortcut: '',
    description: 'Medium-density Row Townhouses (+12 base Housing) ideal for bustling avenues.',
  },
  civ_villa: {
    id: 'civ_villa',
    label: 'Decree: Garden Villa',
    shortLabel: 'Villa',
    icon: '🏡',
    category: 'decree',
    faithCost: 0,
    woodCost: 14,
    stoneCost: 10,
    goldCost: 8,
    brushRadius: 0,
    dragLine: true,
    shortcut: '',
    description: 'Affluent Garden Villa (+10 Housing, +Gold/Lore, comfort blessing aura r=2).',
  },
  civ_apartment: {
    id: 'civ_apartment',
    label: 'Decree: High-Rise Apts',
    shortLabel: 'Apartment',
    icon: '🏢',
    category: 'decree',
    faithCost: 0,
    woodCost: 20,
    stoneCost: 18,
    goldCost: 12,
    brushRadius: 0,
    dragLine: true,
    shortcut: '',
    description: 'High-density Apartment block (+22 base Housing) for rapid population expansion.',
  },
  civ_farm: {
    id: 'civ_farm',
    label: 'Decree: Farm',
    shortLabel: 'Farm',
    icon: '🌾',
    category: 'decree',
    faithCost: 0,
    woodCost: 8,
    stoneCost: 0,
    goldCost: 0,
    brushRadius: 0,
    dragLine: true,
    shortcut: 'F',
    description: 'Commission wheat farms on fertile meadows to feed villagers.',
  },
  civ_industry: {
    id: 'civ_industry',
    label: 'Decree: Mill / Mine',
    shortLabel: 'Mill/Mine',
    icon: '⛏️',
    category: 'decree',
    faithCost: 0,
    woodCost: 10,
    stoneCost: 2,
    goldCost: 0,
    brushRadius: 0,
    dragLine: true,
    shortcut: '',
    description: 'Places a Mine on a stone or gold-ore deposit, or a Lumber Mill elsewhere.',
  },
  civ_coal_mine: {
    id: 'civ_coal_mine',
    label: 'Decree: Coal Mine',
    shortLabel: 'Coal Mine',
    icon: '⚫',
    category: 'decree',
    faithCost: 0,
    woodCost: 12,
    stoneCost: 4,
    goldCost: 0,
    brushRadius: 0,
    dragLine: true, // drag across a patch: every seam in it gets a mine, other tiles are skipped
    shortcut: '',
    description: 'Digs a coal seam (find one on the Resources map layer). The mine drains its seam as it works, and coal sells for gold.',
  },
  civ_oil_derrick: {
    id: 'civ_oil_derrick',
    label: 'Decree: Oil Derrick',
    shortLabel: 'Oil Derrick',
    icon: '🛢️',
    category: 'decree',
    faithCost: 0,
    woodCost: 16,
    stoneCost: 8,
    goldCost: 20,
    brushRadius: 0,
    dragLine: true, // drag across a patch: every oil field in it gets a derrick, other tiles are skipped
    shortcut: '',
    description: 'Pumps an oil field (find one on the Resources map layer). The derrick drains its field as it works, and oil sells for gold.',
  },
  civ_refinery: {
    id: 'civ_refinery',
    label: 'Decree: Oil Refinery',
    shortLabel: 'Refinery',
    icon: '🏭',
    category: 'decree',
    faithCost: 0,
    woodCost: 20,
    stoneCost: 40,
    goldCost: 80,
    brushRadius: 0,
    dragLine: false,
    shortcut: '',
    description: `Refines your oil: while one stands, oil sells for ${OIL_REFINED_PRICE_GOLD} gold a ton instead of ${OIL_PRICE_GOLD}. One is enough.`,
  },
  // [feat-resource-deposits-fish-game]
  civ_hunting_lodge: {
    id: 'civ_hunting_lodge',
    label: 'Decree: Hunting Lodge',
    shortLabel: 'Hunting Lodge',
    icon: '🦌',
    category: 'decree',
    faithCost: 0,
    woodCost: 14,
    stoneCost: 4,
    goldCost: 0,
    brushRadius: 0,
    dragLine: false, // one lodge per click: it stands on open ground, never on a coal seam or oil field
    shortcut: '',
    description: 'Sends a hunter after deer nearby and keeps a small herd around it. The more open woods and meadow around it, the more game.',
  },
  // [/feat-resource-deposits-fish-game]
  civ_workshop: {
    id: 'civ_workshop',
    label: 'Decree: Workshop',
    shortLabel: 'Workshop',
    icon: '🛠️',
    category: 'decree',
    faithCost: 0,
    woodCost: 12,
    stoneCost: 6,
    goldCost: 2,
    brushRadius: 0,
    dragLine: true,
    shortcut: '',
    description: 'Light Artisan Workshop producing Wood, Stone & Gold on any flat land.',
  },
  civ_warehouse: {
    id: 'civ_warehouse',
    label: 'Decree: Warehouse',
    shortLabel: 'Warehouse',
    icon: '📦',
    category: 'decree',
    faithCost: 0,
    woodCost: 14,
    stoneCost: 10,
    goldCost: 6,
    brushRadius: 0,
    dragLine: true,
    shortcut: '',
    description: 'Medium logistics Warehouse: citizen dropoff hub boosting Food, Wood & Stone output.',
  },
  civ_factory: {
    id: 'civ_factory',
    label: 'Decree: Manufactory',
    shortLabel: 'Factory',
    icon: '🏭',
    category: 'decree',
    faithCost: 0,
    woodCost: 20,
    stoneCost: 20,
    goldCost: 14,
    brushRadius: 0,
    dragLine: true,
    shortcut: '',
    description: 'High-density Heavy Manufactory surging Wood, Stone & Gold yields.',
  },
  civ_shrine: {
    id: 'civ_shrine',
    label: 'Decree: Temple',
    shortLabel: 'Temple',
    icon: '⛩️',
    category: 'decree',
    faithCost: 0,
    woodCost: 14,
    stoneCost: 14,
    goldCost: 5,
    brushRadius: 0,
    dragLine: true,
    shortcut: 'T',
    description: 'Build a sacred shrine where priests generate Divine Faith and Knowledge.',
  },
  civ_market: {
    id: 'civ_market',
    label: 'Decree: Market / Dock',
    shortLabel: 'Mkt/Dock',
    icon: '⚓',
    category: 'decree',
    faithCost: 0,
    woodCost: 16,
    stoneCost: 8,
    goldCost: 0,
    brushRadius: 0,
    dragLine: true,
    shortcut: 'M',
    description: 'Places a Harbor Dock beside water (launches ships!) or inland Market.',
  },
  civ_tavern: {
    id: 'civ_tavern',
    label: 'Decree: Inn & Tavern',
    shortLabel: 'Tavern',
    icon: '🍺',
    category: 'decree',
    faithCost: 0,
    woodCost: 12,
    stoneCost: 6,
    goldCost: 4,
    brushRadius: 0,
    dragLine: true,
    shortcut: '',
    description: 'Light Inn & Tavern (+3 Housing, +Gold, +Health, and +18% faster population growth).',
  },
  civ_bank: {
    id: 'civ_bank',
    label: 'Decree: Merchant Bank',
    shortLabel: 'Bank',
    icon: '🏦',
    category: 'decree',
    faithCost: 0,
    woodCost: 16,
    stoneCost: 16,
    goldCost: 12,
    brushRadius: 0,
    dragLine: true,
    shortcut: '',
    description: 'Medium Merchant Bank (+Gold, +Lore, and +12% commercial revenue multiplier).',
  },
  civ_emporium: {
    id: 'civ_emporium',
    label: 'Decree: Grand Emporium',
    shortLabel: 'Emporium',
    icon: '🏬',
    category: 'decree',
    faithCost: 0,
    woodCost: 22,
    stoneCost: 20,
    goldCost: 16,
    brushRadius: 0,
    dragLine: true,
    shortcut: '',
    description: 'High-density Grand Emporium (+2 Housing, huge Gold & Lore, and caravan hub).',
  },
  civ_barracks: {
    id: 'civ_barracks',
    label: 'Decree: Garrison Barracks',
    shortLabel: 'Barracks',
    icon: '🛡️',
    category: 'decree',
    faithCost: 0,
    woodCost: 16,
    stoneCost: 16,
    goldCost: 8,
    brushRadius: 0,
    dragLine: true,
    shortcut: '',
    description:
      'Build a Garrison Barracks anywhere on dry land (+3 Housing, trains Infantry & Cavalry, and heals nearby soldiers).',
  },
  civ_defense: {
    id: 'civ_defense',
    label: 'Decree: Bastion Watchtower',
    shortLabel: 'Watchtower',
    icon: '🏹',
    category: 'decree',
    faithCost: 0,
    woodCost: 10,
    stoneCost: 16,
    goldCost: 4,
    brushRadius: 0,
    dragLine: true,
    shortcut: 'K',
    description:
      'Build a fortified Bastion Watchtower (r=6 border expansion, fires era-scaling ballista/cannon/laser volleys at raiders & bosses).',
  },
  civ_citadel: {
    id: 'civ_citadel',
    label: 'Decree: Star Citadel',
    shortLabel: 'Citadel',
    icon: '🏯',
    category: 'decree',
    faithCost: 0,
    woodCost: 22,
    stoneCost: 34,
    goldCost: 22,
    brushRadius: 0,
    dragLine: true,
    shortcut: '',
    description:
      'Build a Star Citadel (Age II+): angled star-bastion fortress with dual-target heavy artillery, +6 Garrison Cap, and -25% armor aura.',
  },
  civ_sea_fort: {
    id: 'civ_sea_fort',
    label: 'Decree: Coastal Sea Fort',
    shortLabel: 'Sea Fort',
    icon: '⚓',
    category: 'decree',
    faithCost: 0,
    woodCost: 16,
    stoneCost: 28,
    goldCost: 18,
    brushRadius: 0,
    dragLine: false,
    shortcut: '',
    description:
      'Build a Coastal Sea Fort (Age II+) on shallow harbor water or shoreline: breaks Naval Blockades, repairs fleets, and fires heavy anti-ship batteries.',
  },
  civ_wonder: {
    id: 'civ_wonder',
    label: 'Decree: Wonder',
    shortLabel: 'Wonder',
    icon: '🏛️',
    category: 'decree',
    faithCost: 25,
    woodCost: 40,
    stoneCost: 45,
    goldCost: 30,
    brushRadius: 0,
    dragLine: true,
    shortcut: 'U',
    description: 'Erect an era-defining Grand Wonder (Age II+ recommended; 1 per realm).',
  },
  civ_wall: {
    id: 'civ_wall',
    label: 'Decree: City Wall',
    shortLabel: 'Wall',
    icon: '🧱',
    category: 'decree',
    faithCost: 0,
    woodCost: 4,
    stoneCost: 6,
    goldCost: 0,
    brushRadius: 0,
    dragLine: true,
    shortcut: '',
    description: 'Drag connected ramparts that block monsters and war rivals while allies pass freely.',
  },
  civ_academy: {
    id: 'civ_academy',
    label: 'Decree: Academy',
    shortLabel: 'Academy',
    icon: '📚',
    category: 'decree',
    faithCost: 0,
    woodCost: 14,
    stoneCost: 12,
    goldCost: 6,
    brushRadius: 0,
    dragLine: true,
    shortcut: '',
    description: 'Build a Lore Academy to train Scholars and surge Knowledge toward the next Age.',
  },
  civ_forge: {
    id: 'civ_forge',
    label: 'Decree: War Forge',
    shortLabel: 'Forge',
    icon: '⚒️',
    category: 'decree',
    faithCost: 0,
    woodCost: 14,
    stoneCost: 14,
    goldCost: 6,
    brushRadius: 0,
    dragLine: true,
    shortcut: '',
    description: 'Build a War Forge (+25% troop attack, +Gold/Stone, and trains Siege Engines).',
  },
  civ_culture: {
    id: 'civ_culture',
    label: 'Decree: Amphitheater',
    shortLabel: 'Theater',
    icon: '🎭',
    category: 'decree',
    faithCost: 0,
    woodCost: 12,
    stoneCost: 14,
    goldCost: 8,
    brushRadius: 0,
    dragLine: true,
    shortcut: '',
    description: 'Build a Civic Amphitheater (+4 Housing, Gold, Lore, and nearby work-speed blessing aura).',
  },
  civ_arcane: {
    id: 'civ_arcane',
    label: 'Decree: Arcane Sanctum',
    shortLabel: 'Sanctum',
    icon: '🔮',
    category: 'decree',
    faithCost: 0,
    woodCost: 16,
    stoneCost: 20,
    goldCost: 14,
    brushRadius: 0,
    dragLine: true,
    shortcut: '',
    description: 'Erect an Arcane Sanctum that trains Battle Mages and blasts monsters with arcane bolts.',
  },
  civ_muster: {
    id: 'civ_muster',
    label: 'Decree: Muster Units',
    shortLabel: 'Muster',
    icon: '⚔️',
    category: 'decree',
    faithCost: 0,
    woodCost: 0,
    stoneCost: 0,
    goldCost: 10,
    brushRadius: 0,
    dragLine: false,
    shortcut: '',
    description: 'Muster Chosen units (16🌾 10🪙): Skyship near Sky Harbor, Warship on water, Siege near Forge, Mage near Sanctum, Scholar near Academy, or Archer & Cavalry!',
  },
  civ_aqueduct: {
    id: 'civ_aqueduct',
    label: 'Decree: Aqueduct / Water Pipes',
    shortLabel: 'Aqueduct',
    icon: '🚰',
    category: 'decree',
    faithCost: 0,
    woodCost: 2,
    stoneCost: 6,
    goldCost: 2,
    brushRadius: 0,
    dragLine: true,
    shortcut: '',
    description:
      'Drag Aqueducts right over roads & rails (evolves into Underground Water Pipes & Hydrants in Age III+). Road-adjacent city blocks share full utilities.',
  },
  civ_granary: {
    id: 'civ_granary',
    label: 'Decree: Granary',
    shortLabel: 'Granary',
    icon: '🏺',
    category: 'decree',
    faithCost: 0,
    woodCost: 10,
    stoneCost: 8,
    goldCost: 3,
    brushRadius: 0,
    dragLine: true,
    shortcut: '',
    description: 'Build a Granary (+35% nearby Farm yield) to supply dense Lv.2-3 homes and markets.',
  },
  civ_hospital: {
    id: 'civ_hospital',
    label: 'Decree: Hospital',
    shortLabel: 'Hospital',
    icon: '🏥',
    category: 'decree',
    faithCost: 0,
    woodCost: 12,
    stoneCost: 14,
    goldCost: 8,
    brushRadius: 0,
    dragLine: true,
    shortcut: '',
    description: 'Erect an Apothecary Hospital to cure plagues, boost Civic Health, and heal nearby defenders.',
  },
  civ_cemetery: {
    id: 'civ_cemetery',
    label: 'Decree: Cemetery',
    shortLabel: 'Cemetery',
    icon: '🪦',
    category: 'decree',
    faithCost: 0,
    woodCost: 6,
    stoneCost: 10,
    goldCost: 45,
    brushRadius: 0,
    dragLine: false,
    shortcut: '',
    description: 'Build a 2×2 Memorial Cemetery to bury the deceased, dispatch hearses, and keep citizen health steady.',
  },
  civ_crematorium: {
    id: 'civ_crematorium',
    label: 'Decree: Crematorium',
    shortLabel: 'Crematorium',
    icon: '⚱️',
    category: 'decree',
    faithCost: 0,
    woodCost: 6,
    stoneCost: 15,
    goldCost: 85,
    brushRadius: 0,
    dragLine: false,
    shortcut: '',
    description: 'Age III+ powered Crematorium that processes deceased continuously without filling up.',
  },
  civ_homeless_shelter: {
    id: 'civ_homeless_shelter',
    label: 'Decree: Homeless Shelter',
    shortLabel: 'Shelter',
    icon: '🏚️',
    category: 'decree',
    faithCost: 0,
    woodCost: 8,
    stoneCost: 8,
    goldCost: 40,
    brushRadius: 0,
    dragLine: false,
    shortcut: '',
    description: 'Age II+ Homeless Shelter offering beds and warmth to unhoused residents (60 per level).',
  },
  civ_gate: {
    id: 'civ_gate',
    label: 'Decree: City Gate',
    shortLabel: 'Gate',
    icon: '⛩️',
    category: 'decree',
    faithCost: 0,
    woodCost: 4,
    stoneCost: 8,
    goldCost: 2,
    brushRadius: 0,
    dragLine: false,
    shortcut: '',
    description: 'Place a City Gate (or drag Road across Wall) so traders pass fast while enemies & bosses stay out.',
  },
  civ_outpost: {
    id: 'civ_outpost',
    label: 'Decree: Found Outpost',
    shortLabel: 'Outpost',
    icon: '🚩',
    category: 'decree',
    faithCost: 0,
    woodCost: 22,
    stoneCost: 20,
    goldCost: 16,
    brushRadius: 0,
    dragLine: false,
    shortcut: '',
    description: 'Found a secondary Town Hall outpost (>= 8 tiles from existing halls) to expand trade routes and territory.',
  },
  civ_airdock: {
    id: 'civ_airdock',
    label: 'Decree: Sky Harbor',
    shortLabel: 'Skyport',
    icon: '🎈',
    category: 'decree',
    faithCost: 0,
    woodCost: 18,
    stoneCost: 22,
    goldCost: 18,
    brushRadius: 0,
    dragLine: true,
    shortcut: '',
    description: 'Age III+ Sky Harbor: builds flying Skyships and opens high-yield Air Trade routes across any obstacle.',
  },
  raise_land: {
    id: 'raise_land',
    label: 'Raise Land',
    shortLabel: 'Raise',
    icon: '⛰️',
    category: 'terraform',
    faithCost: 8,
    woodCost: 0,
    stoneCost: 0,
    goldCost: 0,
    brushRadius: 1,
    dragLine: false,
    shortcut: '',
    description: 'Lift sea floors into islands, valleys into hills, and hills into mountains.',
  },
  lower_land: {
    id: 'lower_land',
    label: 'Lower Land',
    shortLabel: 'Lower',
    icon: '🌊',
    category: 'terraform',
    faithCost: 8,
    woodCost: 0,
    stoneCost: 0,
    goldCost: 0,
    brushRadius: 1,
    dragLine: false,
    shortcut: '',
    description: 'Carve rivers, harbors, moats, and bays out of higher terrain.',
  },
  plant_forest: {
    id: 'plant_forest',
    label: 'Grow Forest',
    shortLabel: 'Forest',
    icon: '🌲',
    category: 'terraform',
    faithCost: 6,
    woodCost: 0,
    stoneCost: 0,
    goldCost: 0,
    brushRadius: 1,
    dragLine: false,
    shortcut: 'P',
    description: 'Sprout lush timber groves and restore wild woodland.',
  },
  terra_beach: {
    id: 'terra_beach',
    label: 'Sculpt Beach',
    shortLabel: 'Beach',
    icon: '🏖️',
    category: 'terraform',
    faithCost: 4,
    woodCost: 0,
    stoneCost: 0,
    goldCost: 0,
    brushRadius: 2,
    dragLine: false,
    shortcut: '',
    description: 'Sculpt golden coastal sand beaches (levels shore to elevation 1, clears timber/rubble, and reclaims shallow water).',
  },
  bless_fertility: {
    id: 'bless_fertility',
    label: 'Bless Soil',
    shortLabel: 'Fertile',
    icon: '🌱',
    category: 'terraform',
    faithCost: 8,
    woodCost: 0,
    stoneCost: 0,
    goldCost: 0,
    brushRadius: 2,
    dragLine: false,
    shortcut: 'Y',
    description: 'Turn barren sand or scorched earth into lush berry-rich meadows.',
  },
  spawn_ore: {
    id: 'spawn_ore',
    label: 'Seed Gold & Stone',
    shortLabel: 'Ore Vein',
    icon: '🪙',
    category: 'terraform',
    faithCost: 10,
    woodCost: 0,
    stoneCost: 0,
    goldCost: 0,
    brushRadius: 1,
    dragLine: false,
    shortcut: 'O',
    description: 'Infuse earth and hills with rich veins of Stone and Gold Ore.',
  },
  rain_cloud: {
    id: 'rain_cloud',
    label: 'Rain Cloud',
    shortLabel: 'Rain',
    icon: '🌧️',
    category: 'blessing',
    faithCost: 14,
    woodCost: 0,
    stoneCost: 0,
    goldCost: 0,
    brushRadius: 2,
    dragLine: false,
    shortcut: 'C',
    description: 'Summon drifting rain clouds that quench fires, water crops, and cool lava into stone.',
  },
  sun_inspire: {
    id: 'sun_inspire',
    label: 'Solar Inspire',
    shortLabel: 'Inspire',
    icon: '☀️',
    category: 'blessing',
    faithCost: 22,
    woodCost: 0,
    stoneCost: 0,
    goldCost: 0,
    brushRadius: 2,
    dragLine: false,
    shortcut: 'N',
    description: 'Golden Age aura! Doubles work speed & grants +30 Knowledge toward the next Age.',
  },
  heal_shield: {
    id: 'heal_shield',
    label: 'Sacred Ward',
    shortLabel: 'Heal',
    icon: '🛡️',
    category: 'blessing',
    faithCost: 16,
    woodCost: 0,
    stoneCost: 0,
    goldCost: 0,
    brushRadius: 2,
    dragLine: false,
    shortcut: 'J',
    description: 'Restore HP to friendly units & structures and ward off flames.',
  },
  spark_settlers: {
    id: 'spark_settlers',
    label: 'Spark Citizens',
    shortLabel: 'Settlers',
    icon: '✨',
    category: 'blessing',
    faithCost: 24,
    woodCost: 0,
    stoneCost: 0,
    goldCost: 0,
    brushRadius: 0,
    dragLine: false,
    shortcut: 'V',
    description: 'Bless Chosen Civ with 3 new villagers/builders (or found a fresh camp!).',
  },
  summon_avatar: {
    id: 'summon_avatar',
    label: 'Divine Avatar',
    shortLabel: 'Avatar',
    icon: '🪽',
    category: 'blessing',
    faithCost: 45,
    woodCost: 0,
    stoneCost: 0,
    goldCost: 0,
    brushRadius: 0,
    dragLine: false,
    shortcut: 'L',
    description: 'Summon the radiant Chosen Avatar hero! Click again to command Avatar march target.',
  },
  lightning_bolt: {
    id: 'lightning_bolt',
    label: 'Chain Lightning',
    shortLabel: 'Lightning',
    icon: '⚡',
    category: 'wrath',
    faithCost: 18,
    woodCost: 0,
    stoneCost: 0,
    goldCost: 0,
    brushRadius: 1,
    dragLine: false,
    shortcut: 'Shift+7',
    description: 'Hurl chaining sky bolts dealing heavy damage to monsters and enemy forts.',
  },
  meteor_strike: {
    id: 'meteor_strike',
    label: 'Meteor Impact',
    shortLabel: 'Meteor',
    icon: '☄️',
    category: 'wrath',
    faithCost: 45,
    woodCost: 0,
    stoneCost: 0,
    goldCost: 0,
    brushRadius: 2,
    dragLine: false,
    shortcut: 'Shift+8',
    description: 'Shatter an area with falling starfire, leaving scorched craters and gold veins.',
  },
  tornado: {
    id: 'tornado',
    label: 'Sky Tornado',
    shortLabel: 'Tornado',
    icon: '🌪️',
    category: 'wrath',
    faithCost: 30,
    woodCost: 0,
    stoneCost: 0,
    goldCost: 0,
    brushRadius: 1,
    dragLine: false,
    shortcut: 'Shift+9',
    description: 'Unleash a roaming vortex ripping roofs and tossing timber along its path.',
  },
  volcano: {
    id: 'volcano',
    label: 'Erupt Volcano',
    shortLabel: 'Volcano',
    icon: '🌋',
    category: 'wrath',
    faithCost: 55,
    woodCost: 0,
    stoneCost: 0,
    goldCost: 0,
    brushRadius: 2,
    dragLine: false,
    shortcut: 'Shift+6',
    description: 'Raise a peak pouring downhill lava that burns forests and cools to rock in water.',
  },
  spawn_dragon: {
    id: 'spawn_dragon',
    label: 'Elder Fire Drake',
    shortLabel: 'Dragon',
    icon: '🐉',
    category: 'wrath',
    faithCost: 50,
    woodCost: 0,
    stoneCost: 0,
    goldCost: 0,
    brushRadius: 0,
    dragLine: false,
    shortcut: '',
    description: 'Summon a winged Fire Drake boss breathing flame across settlements!',
  },
  spawn_behemoth: {
    id: 'spawn_behemoth',
    label: 'Stone Behemoth',
    shortLabel: 'Behemoth',
    icon: '🗿',
    category: 'wrath',
    faithCost: 55,
    woodCost: 0,
    stoneCost: 0,
    goldCost: 0,
    brushRadius: 0,
    dragLine: false,
    shortcut: '',
    description: 'Unleash an ancient Colossal Behemoth to test towers, armies, and your Avatar!',
  },
  spawn_kraken: {
    id: 'spawn_kraken',
    label: 'Abyssal Kraken',
    shortLabel: 'Kraken',
    icon: '🐙',
    category: 'wrath',
    faithCost: 52,
    woodCost: 0,
    stoneCost: 0,
    goldCost: 0,
    brushRadius: 0,
    dragLine: false,
    shortcut: '',
    description: 'Summon a tentacled Abyssal Sea Kraken boss from the depths to raid fleets and coasts!',
  },
  civ_park: {
    id: 'civ_park',
    label: 'Decree: Civic Park',
    shortLabel: 'Park',
    icon: '🌳',
    category: 'decree',
    faithCost: 0,
    woodCost: 5,
    stoneCost: 3,
    goldCost: 6,
    brushRadius: 0,
    dragLine: true,
    shortcut: '',
    description: 'Plant a leafy Civic Park scrubbing nearby smog and raising neighborhood Land Value.',
  },
  civ_power: {
    id: 'civ_power',
    label: 'Decree: Coal Power Plant',
    shortLabel: 'Coal Plant',
    icon: '⚡',
    category: 'decree',
    faithCost: 0,
    woodCost: 10,
    stoneCost: 16,
    goldCost: 16,
    brushRadius: 0,
    dragLine: true,
    shortcut: '',
    description: 'Build a Power Works whose energy conducts along connected roads to boost city efficiency.',
  },
  paint_district: {
    id: 'paint_district',
    label: 'Paint Neighborhood District',
    shortLabel: 'District+',
    icon: '🗺️',
    category: 'command',
    faithCost: 0,
    woodCost: 0,
    stoneCost: 0,
    goldCost: 0,
    brushRadius: 1,
    dragLine: true,
    shortcut: '',
    description: 'Paint tiles into the active named District to apply neighborhood specializations and policies.',
  },
  erase_district: {
    id: 'erase_district',
    label: 'Clear District Assignment',
    shortLabel: 'District-',
    icon: '🧹',
    category: 'command',
    faithCost: 0,
    woodCost: 0,
    stoneCost: 0,
    goldCost: 0,
    brushRadius: 1,
    dragLine: true,
    shortcut: '',
    description: 'Remove neighborhood district boundary assignment from brushed tiles.',
  },
  civ_transit: {
    id: 'civ_transit',
    label: 'Decree: Transit Depot',
    shortLabel: 'Bus Depot',
    icon: '🚌',
    category: 'decree',
    faithCost: 0,
    woodCost: 14,
    stoneCost: 12,
    goldCost: 10,
    brushRadius: 0,
    dragLine: true,
    shortcut: '',
    description: 'Launches looping Buses & Streetcars along streets (Age II+), reducing corridor congestion by up to 38%.',
  },
  civ_metro: {
    id: 'civ_metro',
    label: 'Decree: Subway Station',
    shortLabel: 'Subway Stn',
    icon: '🚇',
    category: 'decree',
    faithCost: 0,
    woodCost: 12,
    stoneCost: 22,
    goldCost: 18,
    brushRadius: 0,
    dragLine: true,
    shortcut: '',
    description: 'Underground Subway Station (Age II+) — place directly on any road sidewalk, plaza, or open lot (-50% traffic).',
  },
  civ_fire: {
    id: 'civ_fire',
    label: 'Decree: Fire Station',
    shortLabel: 'Fire',
    icon: '🚒',
    category: 'decree',
    faithCost: 0,
    woodCost: 12,
    stoneCost: 10,
    goldCost: 6,
    brushRadius: 0,
    dragLine: true,
    shortcut: '',
    description: 'Covers blocks within r=12 and dispatches rapid Fire Engines along connected streets to douse blazes.',
  },
  civ_police: {
    id: 'civ_police',
    label: 'Decree: Precinct Watch',
    shortLabel: 'Precinct',
    icon: '🚓',
    category: 'decree',
    faithCost: 0,
    woodCost: 12,
    stoneCost: 14,
    goldCost: 8,
    brushRadius: 0,
    dragLine: true,
    shortcut: '',
    description: 'Protects blocks within r=12 from crime risk (Age II+), safeguarding commercial retail throughput.',
  },
  civ_sanitation: {
    id: 'civ_sanitation',
    label: 'Decree: Recycling Works',
    shortLabel: 'Recycle',
    icon: '♻️',
    category: 'decree',
    faithCost: 0,
    woodCost: 14,
    stoneCost: 14,
    goldCost: 10,
    brushRadius: 0,
    dragLine: true,
    shortcut: '',
    description: 'Dispatches Sanitation Trucks along streets (Age II+) to scrub waste & reclaim Wood and Stone.',
  },
  civ_school: {
    id: 'civ_school',
    label: 'Decree: Schoolhouse',
    shortLabel: 'School',
    icon: '🏫',
    category: 'decree',
    faithCost: 0,
    woodCost: 12,
    stoneCost: 10,
    goldCost: 6,
    brushRadius: 0,
    dragLine: true,
    shortcut: '',
    description: 'Builds basic Education (r=10), lifting Education Level and steady Lore output.',
  },
  civ_high_school: {
    id: 'civ_high_school',
    label: 'Decree: High School',
    shortLabel: 'High School',
    icon: '🎒',
    category: 'decree',
    faithCost: 0,
    woodCost: 16,
    stoneCost: 18,
    goldCost: 12,
    brushRadius: 0,
    dragLine: true,
    shortcut: '',
    description: 'Secondary school campus (Age II+, drag 1×1–4×4, r=14): bridges Schoolhouse to University, boosts skilled graduation & Literacy, lowers youth crime, and dispatches School Buses.',
  },
  civ_university: {
    id: 'civ_university',
    label: 'Decree: Grand University',
    shortLabel: 'University',
    icon: '🎓',
    category: 'decree',
    faithCost: 0,
    woodCost: 18,
    stoneCost: 22,
    goldCost: 16,
    brushRadius: 0,
    dragLine: true,
    shortcut: '',
    description: 'Age II+ campus (r=18) pushing Education past 58% so high-value districts evolve clean Office Towers.',
  },
  civ_office: {
    id: 'civ_office',
    label: 'Decree: High-Tech Office',
    shortLabel: 'Office',
    icon: '💼',
    category: 'decree',
    faithCost: 0,
    woodCost: 20,
    stoneCost: 22,
    goldCost: 18,
    brushRadius: 0,
    dragLine: true,
    shortcut: '',
    description: 'Zero-pollution Age II+ Tier III corporate skyscraper yielding high Gold, Lore & clean Goods.',
  },
  civ_quay: {
    id: 'civ_quay',
    label: 'Decree: Waterfront Quay',
    shortLabel: 'Quay',
    icon: '⚓',
    category: 'decree',
    faithCost: 0,
    woodCost: 4,
    stoneCost: 8,
    goldCost: 4,
    brushRadius: 0,
    dragLine: true,
    shortcut: '',
    description: 'Drag along coastal elevation-1 land bordering water to build dressed stone seawalls (+22 Land Value).',
  },
  civ_plaza: {
    id: 'civ_plaza',
    label: 'Decree: Pedestrian Plaza',
    shortLabel: 'Plaza',
    icon: '🚶',
    category: 'decree',
    faithCost: 0,
    woodCost: 2,
    stoneCost: 4,
    goldCost: 2,
    brushRadius: 0,
    dragLine: true,
    shortcut: '',
    description: 'Car-free mosaic walkway conducting Road, Water & Power with +18% adjacent Commercial yield and café umbrellas.',
  },
  civ_stadium: {
    id: 'civ_stadium',
    label: 'Monument (2x2): Grand Stadium',
    shortLabel: 'Stadium 2x2',
    icon: '🏟️',
    category: 'decree',
    faithCost: 0,
    woodCost: 28,
    stoneCost: 32,
    goldCost: 38,
    brushRadius: 0,
    dragLine: true,
    shortcut: '',
    description: '2x2 (or drag up to 3x3) floodlit arena monument (Age II+) granting Gold, Health & +18 Land Value across r=5.',
  },
  civ_opera: {
    id: 'civ_opera',
    label: 'Monument (2x2): Grand Opera',
    shortLabel: 'Opera 2x2',
    icon: '🎼',
    category: 'decree',
    faithCost: 0,
    woodCost: 24,
    stoneCost: 30,
    goldCost: 24,
    brushRadius: 0,
    dragLine: true,
    shortcut: '',
    description: '2x2 (or drag up to 3x3) cultural hall (Age II+) granting Lore, Faith & +28 Land Value across r=6.',
  },
  civ_biodome: {
    id: 'civ_biodome',
    label: 'Monument (2x2): Botanical Biodome',
    shortLabel: 'Biodome 2x2',
    icon: '🌿',
    category: 'decree',
    faithCost: 0,
    woodCost: 22,
    stoneCost: 28,
    goldCost: 24,
    brushRadius: 0,
    dragLine: true,
    shortcut: '',
    description: '2x2 (or drag up to 3x3) geodesic conservatory (Age III+) scrubbing smog (-45 r=6) & boosting Education, Health & Food.',
  },
  civ_rail: {
    id: 'civ_rail',
    label: 'Decree: Rail Track / Bridge',
    shortLabel: 'Rail Track',
    icon: '🚆',
    category: 'decree',
    faithCost: 0,
    woodCost: 2,
    stoneCost: 3,
    goldCost: 1,
    brushRadius: 0,
    dragLine: true,
    shortcut: '',
    description: 'Ground-level track. Streets get level crossings, water a rail bridge, mountains a tunnel; it clears buildings and passes under viaducts. It cannot rise over anything: use Elevated Rail for that.',
  },
  civ_train_station: {
    id: 'civ_train_station',
    label: 'Decree: Train Station',
    shortLabel: 'Train Stn',
    icon: '🚉',
    category: 'decree',
    faithCost: 0,
    woodCost: 14,
    stoneCost: 18,
    goldCost: 14,
    brushRadius: 0,
    dragLine: true,
    shortcut: '',
    description: 'Builds a Train Station (Age II+) that dispatches multi-car Passenger & Freight Trains along connected Rail Tracks.',
  },
  civ_viaduct_station: {
    id: 'civ_viaduct_station',
    label: 'Decree: Viaduct Station',
    shortLabel: 'Viaduct Stn',
    icon: '🚉',
    category: 'decree',
    faithCost: 0,
    woodCost: 14,
    stoneCost: 18,
    goldCost: 14,
    brushRadius: 0,
    dragLine: false,
    shortcut: '',
    description:
      'Builds an open-air Train Station on top of an Elevated Rail viaduct tile (Age II+): a platform with a canopy and a stair down to the street. Works exactly like a Train Station, but only on a straight viaduct tile.',
  },
  civ_subway: {
    id: 'civ_subway',
    label: 'Decree: Subway Tunnel',
    shortLabel: 'Subway Line',
    icon: '🕳️',
    category: 'decree',
    faithCost: 0,
    woodCost: 1,
    stoneCost: 3,
    goldCost: 3,
    brushRadius: 0,
    dragLine: true,
    shortcut: '',
    description: 'Drag underground Subway Tunnels (Age II+) beneath buildings, roads, rivers & hills to link Subway Stations.',
  },
  civ_manor: {
    id: 'civ_manor',
    label: "Reward: Mayor's Manor",
    shortLabel: 'Manor ★',
    icon: '🏰',
    category: 'decree',
    faithCost: 0,
    woodCost: 22,
    stoneCost: 26,
    goldCost: 18,
    brushRadius: 0,
    dragLine: true,
    shortcut: '',
    description: "Milestone Reward (Pop ≥ 80): Builds the Mayor's Manor (+26 Land Value r=6, +10 Housing, +Health & +Faith).",
  },
  civ_mayors_statue: {
    id: 'civ_mayors_statue',
    label: "Reward: Mayor's Statue",
    shortLabel: 'Statue ★',
    icon: '🗽',
    category: 'decree',
    faithCost: 0,
    woodCost: 0,
    stoneCost: 15,
    goldCost: 0,
    brushRadius: 0,
    dragLine: false,
    shortcut: '',
    description: "Civic Reward (75%+ Approval or 1 Election Won): 1×1 monument (+16 Land Value, +5 Approval, zero upkeep).",
  },
  civ_grand_central: {
    id: 'civ_grand_central',
    label: 'Reward: Grand Central',
    shortLabel: 'Central ★',
    icon: '🕰️',
    category: 'decree',
    faithCost: 0,
    woodCost: 24,
    stoneCost: 34,
    goldCost: 28,
    brushRadius: 0,
    dragLine: true,
    shortcut: '',
    description: 'Milestone Reward (2+ Transit Lines): Beaux-Arts Grand Central Terminal (+85 Transit r=8, -48% traffic, +Gold).',
  },
  civ_exchange: {
    id: 'civ_exchange',
    label: 'Reward: Stock Exchange',
    shortLabel: 'Exchange ★',
    icon: '📈',
    category: 'decree',
    faithCost: 0,
    woodCost: 22,
    stoneCost: 32,
    goldCost: 35,
    brushRadius: 0,
    dragLine: true,
    shortcut: '',
    description: 'Milestone Reward (Gold ≥ 220 or 4+ Banks/Offices): Royal Stock Exchange (+18% Commercial & Tax Gold, +Lore).',
  },
  civ_spaceport: {
    id: 'civ_spaceport',
    label: 'Reward: Astral Spaceport',
    shortLabel: 'Spaceport ★',
    icon: '🚀',
    category: 'decree',
    faithCost: 0,
    woodCost: 32,
    stoneCost: 42,
    goldCost: 45,
    brushRadius: 0,
    dragLine: true,
    shortcut: '',
    description: 'Milestone Reward (Age III Metropolis): Orbital Launch Complex yielding massive Lore, Gold & Faith.',
  },
  civ_ferry_terminal: {
    id: 'civ_ferry_terminal',
    label: 'Decree: Ferry Terminal',
    shortLabel: 'Ferry Pier',
    icon: '⛴️',
    category: 'decree',
    faithCost: 0,
    woodCost: 16,
    stoneCost: 14,
    goldCost: 10,
    brushRadius: 0,
    dragLine: false,
    shortcut: '',
    description: 'Coastal/canal Ferry Terminal (Age II+) linking islands into your bus, rail, and subway transit grid.',
  },
  civ_cargo_seaport: {
    id: 'civ_cargo_seaport',
    label: 'Decree (2x2): Cargo Seaport',
    shortLabel: 'Seaport 2x2',
    icon: '🚢',
    category: 'decree',
    faithCost: 0,
    woodCost: 26,
    stoneCost: 30,
    goldCost: 24,
    brushRadius: 0,
    dragLine: false,
    shortcut: '',
    description: '2x2 Deepwater Cargo Seaport (Age II+) exporting surplus industrial Goods for Gold/t via container ships.',
  },
  civ_canal: {
    id: 'civ_canal',
    label: 'Decree: Navigable Canal',
    shortLabel: 'Canal',
    icon: '🛶',
    category: 'decree',
    faithCost: 0,
    woodCost: 4,
    stoneCost: 10,
    goldCost: 4,
    brushRadius: 0,
    dragLine: true,
    shortcut: '',
    description: 'Dig navigable masonry Canals (Age II+) across land so ferries, cargo ships, and fleets connect seas.',
  },
  civ_drawbridge: {
    id: 'civ_drawbridge',
    label: 'Decree: Lifting Drawbridge',
    shortLabel: 'Drawbridge',
    icon: '🌉',
    category: 'decree',
    faithCost: 0,
    woodCost: 10,
    stoneCost: 14,
    goldCost: 8,
    brushRadius: 0,
    dragLine: false,
    shortcut: '',
    description: 'Bascule Drawbridge (Age II+) carrying roads across water and canals while lifting open for vessels.',
  },
  civ_solar_colossus: {
    id: 'civ_solar_colossus',
    label: 'Mega-Wonder (3x3): Solar Colossus',
    shortLabel: 'Colossus 3x3',
    icon: '☀️',
    category: 'decree',
    faithCost: 30,
    woodCost: 36,
    stoneCost: 52,
    goldCost: 44,
    brushRadius: 0,
    dragLine: false,
    shortcut: '',
    description: '3x3 Era II Mega-Wonder (Sun Architect affinity): surges Faith, Knowledge & build speed.',
  },
  civ_poseidon_harbor: {
    id: 'civ_poseidon_harbor',
    label: 'Mega-Wonder (3x3): Poseidon Harbor',
    shortLabel: 'Poseidon 3x3',
    icon: '🔱',
    category: 'decree',
    faithCost: 35,
    woodCost: 42,
    stoneCost: 58,
    goldCost: 50,
    brushRadius: 0,
    dragLine: false,
    shortcut: '',
    description: '3x3 Age II Mega-Wonder (Ocean Sovereign affinity): boosts Cargo Seaport exports & Ferry transit.',
  },
  civ_titan_foundry: {
    id: 'civ_titan_foundry',
    label: 'Mega-Wonder (3x3): Titan Foundry',
    shortLabel: 'Foundry 3x3',
    icon: '⚒️',
    category: 'decree',
    faithCost: 40,
    woodCost: 44,
    stoneCost: 66,
    goldCost: 56,
    brushRadius: 0,
    dragLine: false,
    shortcut: '',
    description: '3x3 Age III Mega-Wonder (Forge Titan affinity): multiplies industrial Goods output & bastion armor.',
  },
  civ_world_tree_sanctum: {
    id: 'civ_world_tree_sanctum',
    label: 'Mega-Wonder (4x4): World-Tree Sanctum',
    shortLabel: 'World-Tree 4x4',
    icon: '🌳',
    category: 'decree',
    faithCost: 50,
    woodCost: 60,
    stoneCost: 70,
    goldCost: 68,
    brushRadius: 0,
    dragLine: false,
    shortcut: '',
    description: '4x4 Age III Mega-Wonder (Verdant Shepherd affinity): purifies smog, crowns Civic Health & houses 18.',
  },
  civ_highway: {
    id: 'civ_highway',
    label: 'Decree: 2-Tile Elevated Highway',
    shortLabel: 'El-Highway',
    icon: '🛣️',
    category: 'decree',
    faithCost: 0,
    woodCost: 4,
    stoneCost: 10,
    goldCost: 10,
    brushRadius: 0,
    dragLine: true,
    shortcut: '',
    description: 'Drag a 2-tile-wide grade-separated Elevated Highway (Age II+) on concrete pylons cleanly over roads, rails & canals.',
  },
  civ_highway_ramp: {
    id: 'civ_highway_ramp',
    label: 'Decree: Highway On-Ramp',
    shortLabel: 'On-Ramp',
    icon: '📐',
    category: 'decree',
    faithCost: 0,
    woodCost: 6,
    stoneCost: 12,
    goldCost: 10,
    brushRadius: 0,
    dragLine: false,
    shortcut: '',
    description: 'Connect an Elevated Highway down to an adjacent street or avenue with a concrete on/off ramp (Age II+).',
  },
  civ_interchange_t: {
    id: 'civ_interchange_t',
    label: 'Decree (3x3): Highway T-Interchange',
    shortLabel: 'T-Exchange',
    icon: '🔀',
    category: 'decree',
    faithCost: 0,
    woodCost: 18,
    stoneCost: 34,
    goldCost: 28,
    brushRadius: 0,
    dragLine: false,
    shortcut: '',
    description: '3x3 multi-level T-Interchange (R rotates) linking crossing Elevated Highways with zero signal delay.',
  },
  civ_interchange_clover: {
    id: 'civ_interchange_clover',
    label: 'Decree (4x4): Cloverleaf Interchange',
    shortLabel: 'Cloverleaf',
    icon: '🍀',
    category: 'decree',
    faithCost: 0,
    woodCost: 28,
    stoneCost: 52,
    goldCost: 44,
    brushRadius: 0,
    dragLine: false,
    shortcut: '',
    description: '4x4 four-loop Cloverleaf Highway Interchange weaving dual expressways cleanly without stop lights.',
  },
  civ_roundabout: {
    id: 'civ_roundabout',
    label: 'Decree: Traffic Roundabout',
    shortLabel: 'Roundabout',
    icon: '🔄',
    category: 'decree',
    faithCost: 0,
    woodCost: 3,
    stoneCost: 6,
    goldCost: 4,
    brushRadius: 0,
    dragLine: false,
    shortcut: '',
    description: 'Place over any 3/4-way intersection or empty tile to cut signal wait delay by 75% and raise Land Value.',
  },
  civ_toll_booth: {
    id: 'civ_toll_booth',
    label: 'Decree: Toll Plaza Gate',
    shortLabel: 'Toll Booth',
    icon: '🪙',
    category: 'decree',
    faithCost: 0,
    woodCost: 4,
    stoneCost: 8,
    goldCost: 6,
    brushRadius: 0,
    dragLine: false,
    shortcut: '',
    description: 'Place on a road, bridge, or highway (Age II+) to collect Gold tolls and nudge drivers toward mass transit.',
  },
  civ_bus_stop: {
    id: 'civ_bus_stop',
    label: 'Decree: Curbside Bus Stop',
    shortLabel: 'Bus Stop',
    icon: '🚏',
    category: 'decree',
    faithCost: 0,
    woodCost: 2,
    stoneCost: 2,
    goldCost: 2,
    brushRadius: 0,
    dragLine: false,
    shortcut: '',
    description: 'Place a permanent glass Bus Shelter directly on any existing road without bulldozing.',
  },
  civ_tram_stop: {
    id: 'civ_tram_stop',
    label: 'Decree: Streetcar / Tram Stop',
    shortLabel: 'Tram Stop',
    icon: '🚋',
    category: 'decree',
    faithCost: 0,
    woodCost: 3,
    stoneCost: 3,
    goldCost: 3,
    brushRadius: 0,
    dragLine: false,
    shortcut: '',
    description: 'Place a light-rail Tram platform on any road or transit boulevard (Age II+) to anchor streetcar routes.',
  },
  civ_parking: {
    id: 'civ_parking',
    label: 'Decree: Park-and-Ride Garage',
    shortLabel: 'Park & Ride',
    icon: '🅿️',
    category: 'decree',
    faithCost: 0,
    woodCost: 10,
    stoneCost: 16,
    goldCost: 14,
    brushRadius: 0,
    dragLine: true,
    shortcut: '',
    description: 'Build beside outer Train/Subway/Ferry stations (Age II+) so suburban drivers park and ride mass transit.',
  },
  civ_el_rail: {
    id: 'civ_el_rail',
    label: 'Decree: Elevated Rail Viaduct',
    shortLabel: 'Elevated Rail',
    icon: '🚝',
    category: 'decree',
    faithCost: 0,
    woodCost: 3,
    stoneCost: 6,
    goldCost: 4,
    brushRadius: 0,
    dragLine: true,
    shortcut: '',
    description: 'Viaduct over streets, track, hills, canals and shallow water, with no crossings. Ramps down on open ground (3+ tiles) or onto Rail Track. Blocked by buildings, deep water and highway decks.',
  },
  civ_transit_portal: {
    id: 'civ_transit_portal',
    label: 'Decree: Subway-Rail Portal',
    shortLabel: 'Rail Portal',
    icon: '🚇',
    category: 'decree',
    faithCost: 0,
    woodCost: 8,
    stoneCost: 16,
    goldCost: 14,
    brushRadius: 0,
    dragLine: false,
    shortcut: '',
    description: 'Seamless slope ramp linking underground Subway Tunnels directly onto surface Rail Tracks or Elevated Rail.',
  },
  civ_freight_depot: {
    id: 'civ_freight_depot',
    label: 'Decree (2x1): Freight Rail Depot',
    shortLabel: 'Freight Depot',
    icon: '🚂',
    category: 'decree',
    faithCost: 0,
    woodCost: 16,
    stoneCost: 22,
    goldCost: 18,
    brushRadius: 0,
    dragLine: false,
    shortcut: '',
    description: '2x1 heavy rail terminal (Age II+) shifting up to 65% of nearby industrial truck freight onto Freight Trains.',
  },
  civ_substation: {
    id: 'civ_substation',
    label: 'Decree: Grid Substation',
    shortLabel: 'Substation',
    icon: '🔌',
    category: 'decree',
    faithCost: 0,
    woodCost: 4,
    stoneCost: 8,
    goldCost: 8,
    brushRadius: 0,
    dragLine: true,
    shortcut: '',
    description: 'Compact 1x1 power transformer (Age II+) boosting Grid Power conductivity across bridges with zero smog.',
  },
  civ_courthouse: {
    id: 'civ_courthouse',
    label: 'Decree: Hall of Justice',
    shortLabel: 'Courthouse',
    icon: '⚖️',
    category: 'decree',
    faithCost: 0,
    woodCost: 14,
    stoneCost: 18,
    goldCost: 12,
    brushRadius: 0,
    dragLine: true,
    shortcut: '',
    description: 'Courthouse (Age II+): extends Precinct-grade safety coverage over r=12, adds +2 Gold in fines and +20 Land Value nearby.',
  },
  civ_post_office: {
    id: 'civ_post_office',
    label: 'Decree: Royal Post Office',
    shortLabel: 'Post Office',
    icon: '📮',
    category: 'decree',
    faithCost: 0,
    woodCost: 10,
    stoneCost: 10,
    goldCost: 8,
    brushRadius: 0,
    dragLine: true,
    shortcut: '',
    description: 'Post Office (Age II+): mail sorting hall that lifts commercial Gold +2.6 and Lore +0.8, with +12 Land Value around it.',
  },
  // [feat-war-economy]
  civ_war_memorial: {
    id: 'civ_war_memorial',
    label: 'Decree: War Memorial',
    shortLabel: 'War Memorial',
    icon: '🎖️',
    category: 'decree',
    faithCost: 0,
    woodCost: 0,
    stoneCost: 0,
    goldCost: WAR_MEMORIAL_COST_GOLD,
    brushRadius: 0,
    dragLine: false,
    shortcut: '',
    description: `War Memorial (Age II+): a stone obelisk for the fallen. Homes within ${WAR_MEMORIAL_RADIUS} tiles are up to +${WAR_MEMORIAL_HAPPINESS} happier, and after a war your people recover from war weariness twice as fast.`,
  },
  civ_museum: {
    id: 'civ_museum',
    label: 'Decree: City Museum',
    shortLabel: 'Museum 2×2',
    icon: '🏺',
    category: 'decree',
    faithCost: 0,
    woodCost: 24,
    stoneCost: 34,
    goldCost: 26,
    brushRadius: 0,
    dragLine: false,
    shortcut: '',
    description: '2x2 City Museum (Age II+): tourism Gold +4.5, Lore +5, education aura r=8 and +26 Land Value over r=5.',
  },
  civ_arena: {
    id: 'civ_arena',
    label: 'Monument (2x2): Indoor Arena',
    shortLabel: 'Arena 2x2',
    icon: '🏟️',
    category: 'decree',
    faithCost: 0,
    woodCost: 34,
    stoneCost: 44,
    goldCost: 40,
    brushRadius: 0,
    dragLine: true,
    shortcut: '',
    description: '2x2 (or drag up to 4x4) black glass indoor arena (Age III+): basketball, hockey and concert nights, Gold, Health and +22 Land Value across r=5.',
  },
  civ_art_museum: {
    id: 'civ_art_museum',
    label: 'Decree: Grand Art Gallery',
    shortLabel: 'Art Gallery 2x2',
    icon: '🖼️',
    category: 'decree',
    faithCost: 0,
    woodCost: 22,
    stoneCost: 46,
    goldCost: 42,
    brushRadius: 0,
    dragLine: false,
    shortcut: '',
    description: '2x2 grand art gallery (Age III+): tourism Gold, Lore, culture happiness, education aura r=8 and +30 Land Value over r=6.',
  },
  civ_natural_history_museum: {
    id: 'civ_natural_history_museum',
    label: 'Decree: Natural History Museum',
    shortLabel: 'Nat. History 2x2',
    icon: '🦖',
    category: 'decree',
    faithCost: 0,
    woodCost: 24,
    stoneCost: 48,
    goldCost: 40,
    brushRadius: 0,
    dragLine: false,
    shortcut: '',
    description: '2x2 natural history museum (Age III+): dinosaur halls draw school trips and tourists, Lore, education aura r=10 and +24 Land Value over r=5.',
  },
  civ_lighthouse: {
    id: 'civ_lighthouse',
    label: 'Decree: Harbour Lighthouse',
    shortLabel: 'Lighthouse',
    icon: '🗼',
    category: 'decree',
    faithCost: 0,
    woodCost: 8,
    stoneCost: 16,
    goldCost: 6,
    brushRadius: 0,
    dragLine: true,
    shortcut: '',
    description: 'Coastal Lighthouse (place on a shore tile): +1.5 Gold, +0.5 Gold per dock, ferry or seaport (max +4) and +12 Land Value; beacon sweeps at night.',
  },
  civ_cathedral: {
    id: 'civ_cathedral',
    label: 'Decree: Grand Cathedral',
    shortLabel: 'Cathedral 2×2',
    icon: '⛪',
    category: 'decree',
    faithCost: 0,
    woodCost: 30,
    stoneCost: 48,
    goldCost: 24,
    brushRadius: 0,
    dragLine: false,
    shortcut: '',
    description: '2x2 Grand Cathedral (Age II+): Faith +2.6, Lore +3 and +30 Land Value over r=6. Its spire is a neighbourhood landmark.',
  },
  civ_observation_tower: {
    id: 'civ_observation_tower',
    label: 'Decree: Sky Needle',
    shortLabel: 'Sky Needle',
    icon: '🗼',
    category: 'decree',
    faithCost: 0,
    woodCost: 16,
    stoneCost: 40,
    goldCost: 36,
    brushRadius: 0,
    dragLine: false,
    shortcut: '',
    description: 'Observation tower (Age III+): tourism Gold +5, Lore +2 and a wide +24 Land Value aura over r=7. Lit crown at night.',
  },
  civ_service_plaza: {
    id: 'civ_service_plaza',
    label: 'Decree: Motorway Service Plaza',
    shortLabel: 'Services',
    icon: '⛽',
    category: 'decree',
    faithCost: 0,
    woodCost: 8,
    stoneCost: 10,
    goldCost: 10,
    brushRadius: 0,
    dragLine: false,
    shortcut: '',
    description: 'Highway services (Age II+): must touch an expressway, elevated highway, ramp or interchange. Earns Gold from passing highway traffic (up to +6), shared with neighbouring plazas; keep plazas at least 3 tiles apart.',
  },
  civ_gas_plant: {
    id: 'civ_gas_plant',
    label: 'Decree: Gas-Fired Power Plant',
    shortLabel: 'Gas Plant',
    icon: '🔥',
    category: 'decree',
    faithCost: 0,
    woodCost: 8,
    stoneCost: 18,
    goldCost: 30,
    brushRadius: 0,
    dragLine: false,
    shortcut: '',
    description: '2x1 gas turbine plant (Age II+): 360 MW in Age II, 1,000 MW in Age III with light smog, but it burns Gold as fuel every tick.',
  },
  civ_wind_turbine: {
    id: 'civ_wind_turbine',
    label: 'Decree: Wind Turbine',
    shortLabel: 'Wind',
    icon: '🌬️',
    category: 'decree',
    faithCost: 0,
    woodCost: 6,
    stoneCost: 6,
    goldCost: 14,
    brushRadius: 0,
    dragLine: true,
    shortcut: '',
    description: '1x1 wind turbine (Age II+): small clean power, strongest on hills and in Winter, weaker in Summer. No smog.',
  },
  civ_solar_farm: {
    id: 'civ_solar_farm',
    label: 'Decree: Solar Farm',
    shortLabel: 'Solar',
    icon: '☀️',
    category: 'decree',
    faithCost: 0,
    woodCost: 4,
    stoneCost: 10,
    goldCost: 40,
    brushRadius: 0,
    dragLine: false,
    shortcut: '',
    description: '2x2 solar array (Age III): 900 MW of clean power by day with battery storage (35% output at night). Weaker in Winter.',
  },
  civ_nuclear_plant: {
    id: 'civ_nuclear_plant',
    label: 'Decree: Nuclear Power Plant',
    shortLabel: 'Nuclear',
    icon: '☢️',
    category: 'decree',
    faithCost: 0,
    woodCost: 20,
    stoneCost: 60,
    goldCost: 240,
    brushRadius: 0,
    dragLine: false,
    shortcut: '',
    description: '3x3 reactor (Age III): 3,200 MW with no smog and a big Gold upkeep. Keep it repaired and funded: a neglected reactor can melt down.',
  },
  civ_offshore_wind: {
    id: 'civ_offshore_wind',
    label: 'Decree: Offshore Wind Farm',
    shortLabel: 'Offshore',
    icon: '🌊',
    category: 'decree',
    faithCost: 0,
    woodCost: 10,
    stoneCost: 30,
    goldCost: 120,
    brushRadius: 0,
    dragLine: false,
    shortcut: '',
    description: '2x2 offshore wind array (Age III): about 100 MW of steady clean power from open water. Needs a substation within 8 tiles of the shore.',
  },
  civ_heliostat_tower: {
    id: 'civ_heliostat_tower',
    label: 'Decree: Heliostat Solar Tower',
    shortLabel: 'Heliostat',
    icon: '🔆',
    category: 'decree',
    faithCost: 0,
    woodCost: 20,
    stoneCost: 80,
    goldCost: 260,
    brushRadius: 0,
    dragLine: false,
    shortcut: '',
    description: '4x4 mirror field around a glowing tower (Age III): 1,400 MW by day and 55% at night. Best in arid climates.',
  },
  civ_battery_park: {
    id: 'civ_battery_park',
    label: 'Decree: Grid Battery Park',
    shortLabel: 'Battery',
    icon: '🔋',
    category: 'decree',
    faithCost: 0,
    woodCost: 8,
    stoneCost: 40,
    goldCost: 150,
    brushRadius: 0,
    dragLine: false,
    shortcut: '',
    description: '3x2 battery yard (Age III): stores surplus power and releases it when demand spikes at night or in Winter.',
  },
  civ_eco_arcology: {
    id: 'civ_eco_arcology',
    label: 'Decree: Eco-Arcology',
    shortLabel: 'Arcology',
    icon: '🌿',
    category: 'decree',
    faithCost: 0,
    woodCost: 60,
    stoneCost: 120,
    goldCost: 1350,
    brushRadius: 0,
    dragLine: false,
    shortcut: '',
    description: '4x4 terraced eco-tower (Age III, population 2,500+): homes, jobs, hydroponic food, solar glass power and a transit stop.',
  },
  civ_skybridge: {
    id: 'civ_skybridge',
    label: 'Decree: Skybridge',
    shortLabel: 'Skybridge',
    icon: '🌉',
    category: 'decree',
    faithCost: 0,
    woodCost: 0,
    stoneCost: 0,
    goldCost: 60,
    brushRadius: 0,
    dragLine: false,
    shortcut: '',
    description: 'Click two high-rise towers 2 to 6 tiles apart across a street to link them with a glass walkway (60 Gold per tile of span).',
  },
  civ_adapt_reuse: {
    id: 'civ_adapt_reuse',
    label: 'Decree: Adapt Old Building',
    shortLabel: 'Adapt',
    icon: '🏭',
    category: 'decree',
    faithCost: 0,
    woodCost: 0,
    stoneCost: 0,
    goldCost: 50,
    brushRadius: 0,
    dragLine: false,
    shortcut: '',
    description: 'Click an old warehouse to turn it into lofts, a gallery or a craft market (Age II+).',
  },
  civ_water_well: {
    id: 'civ_water_well',
    label: 'Decree: Water Well',
    shortLabel: 'Well',
    icon: '🪣',
    category: 'decree',
    faithCost: 0,
    woodCost: 6,
    stoneCost: 4,
    goldCost: 2,
    brushRadius: 0,
    dragLine: true,
    shortcut: '',
    description: '1x1 groundwater well (Age I+): serves ~350 residents anywhere on land. Pollution nearby halves it.',
  },
  civ_water_pump: {
    id: 'civ_water_pump',
    label: 'Decree: Water Pumping Station',
    shortLabel: 'Pump',
    icon: '🚰',
    category: 'decree',
    faithCost: 0,
    woodCost: 8,
    stoneCost: 12,
    goldCost: 10,
    brushRadius: 0,
    dragLine: true,
    shortcut: '',
    description: '1x1 pump (Age II+) that must touch a lake, river or sea: serves ~2,500 residents. Sewage in the water it draws cuts its output.',
  },
  civ_water_tower: {
    id: 'civ_water_tower',
    label: 'Decree: Water Tower',
    shortLabel: 'Tower',
    icon: '🗼',
    category: 'decree',
    faithCost: 0,
    woodCost: 6,
    stoneCost: 10,
    goldCost: 8,
    brushRadius: 0,
    dragLine: true,
    shortcut: '',
    description: '1x1 storage tower (Age II+): adds +10% water pressure (up to +40%), spreads water r6 and holds off Summer drawdown.',
  },
  civ_water_treatment: {
    id: 'civ_water_treatment',
    label: 'Decree: Water Treatment Plant',
    shortLabel: 'Treatment',
    icon: '🧪',
    category: 'decree',
    faithCost: 0,
    woodCost: 10,
    stoneCost: 30,
    goldCost: 50,
    brushRadius: 0,
    dragLine: false,
    shortcut: '',
    description: '2x2 treatment works (Age III) that must touch water: serves ~6,000 residents and cleans even contaminated water.',
  },
  civ_sewage_outfall: {
    id: 'civ_sewage_outfall',
    label: 'Decree: Sewage Outfall',
    shortLabel: 'Outfall',
    icon: '🕳️',
    category: 'decree',
    faithCost: 0,
    woodCost: 4,
    stoneCost: 10,
    goldCost: 6,
    brushRadius: 0,
    dragLine: true,
    shortcut: '',
    description: '1x1 drain pipe (Age II+) that must touch water: handles ~3,000 residents of wastewater by dumping it raw, which contaminates nearby water and pumps.',
  },
  civ_sewage_plant: {
    id: 'civ_sewage_plant',
    label: 'Decree: Sewage Treatment Plant',
    shortLabel: 'Sewage',
    icon: '🏭',
    category: 'decree',
    faithCost: 0,
    woodCost: 10,
    stoneCost: 28,
    goldCost: 40,
    brushRadius: 0,
    dragLine: false,
    shortcut: '',
    description: '2x2 sewage treatment (Age III): cleanly treats ~9,000 residents of wastewater. A faint smell nearby.',
  },
  civ_landfill: {
    id: 'civ_landfill',
    label: 'Decree: Landfill Zone (Drag 1×1–6×6)',
    shortLabel: 'Landfill Zone',
    icon: '🗑️',
    category: 'decree',
    faithCost: 0,
    woodCost: 2,
    stoneCost: 2,
    goldCost: 4,
    brushRadius: 0,
    dragLine: false,
    shortcut: '',
    description: 'Drag-zone 1×1 up to 6×6 sanitary dump (Age I+): stores overflow trash that naturally biodegrades over time and is actively reclaimed by Incinerators & Plasma Gasifiers. Full dumps bulldoze into meadows.',
  },
  civ_incinerator: {
    id: 'civ_incinerator',
    label: 'Decree: Waste Incinerator',
    shortLabel: 'Incinerator',
    icon: '♨️',
    category: 'decree',
    faithCost: 0,
    woodCost: 10,
    stoneCost: 24,
    goldCost: 30,
    brushRadius: 0,
    dragLine: false,
    shortcut: '',
    description: '2×2 Waste-to-Energy incinerator (Age II+): burns 1,200 t/tick of trash, generates power, and actively hauls & burns stored garbage from Landfills when spare capacity is available.',
  },
  civ_compost: {
    id: 'civ_compost',
    label: 'Decree: Compost Yard',
    shortLabel: 'Compost Yard',
    icon: '🌱',
    category: 'decree',
    faithCost: 0,
    woodCost: 6,
    stoneCost: 4,
    goldCost: 6,
    brushRadius: 0,
    dragLine: false,
    shortcut: '',
    description: 'Clean organic composting yard (Age I+, click 1×1 or drag up to 4×4): digests 280 t/tick of refuse into fertile humus (+Food yield & local fertility) with zero smog and never fills up.',
  },
  civ_plasma_waste: {
    id: 'civ_plasma_waste',
    label: 'Decree (2×2–4×4): Plasma Waste Gasifier',
    shortLabel: 'Plasma Gasifier',
    icon: '⚡',
    category: 'decree',
    faithCost: 0,
    woodCost: 16,
    stoneCost: 32,
    goldCost: 90,
    brushRadius: 0,
    dragLine: false,
    shortcut: '',
    description: 'High-tech 2×2–4×4 Plasma Waste-to-Energy plant (Age III): cleanly vitrifies 2,400 t/tick of trash into 180 MW power & stone slag with near-zero smog, and rapidly mines down existing Landfills.',
  },
  civ_library: {
    id: 'civ_library',
    label: 'Decree: Public Library',
    shortLabel: 'Library',
    icon: '📖',
    category: 'decree',
    faithCost: 0,
    woodCost: 9,
    stoneCost: 12,
    goldCost: 16,
    brushRadius: 0,
    dragLine: true,
    shortcut: '',
    description: 'Build a Beaux-Arts or Modern Public Library (drag 1×1–4×4, upgrade Lv 1–4) serving Education & Literacy (r=14), Lore, and Land Value.',
  },
  civ_campus_dorm: {
    id: 'civ_campus_dorm',
    label: 'Decree: Student Dormitory',
    shortLabel: 'Campus Dorm',
    icon: '🏠',
    category: 'decree',
    faithCost: 0,
    woodCost: 10,
    stoneCost: 14,
    goldCost: 14,
    brushRadius: 0,
    dragLine: true,
    shortcut: '',
    description: 'Collegiate Residence Hall (Age II+, drag 1×1–4×4): houses students (+18 base Housing), boosts Lore, and builds College Campus Synergy.',
  },
  civ_science_hall: {
    id: 'civ_science_hall',
    label: 'Decree: Science & Research Hall',
    shortLabel: 'Science Hall',
    icon: '🔬',
    category: 'decree',
    faithCost: 0,
    woodCost: 12,
    stoneCost: 20,
    goldCost: 28,
    brushRadius: 0,
    dragLine: true,
    shortcut: '',
    description: 'Academic Science & Observatory Hall (Age II+, drag 1×1–4×4, Lv 1–4): serves 1,400 Education (r=15) and yields high Lore & Scholars.',
  },
  civ_campus_quad: {
    id: 'civ_campus_quad',
    label: 'Decree: Collegiate Quad',
    shortLabel: 'Campus Quad',
    icon: '🏛️',
    category: 'decree',
    faithCost: 0,
    woodCost: 5,
    stoneCost: 8,
    goldCost: 10,
    brushRadius: 0,
    dragLine: true,
    shortcut: '',
    description: 'Collegiate Green & Brick Walkways (Age I+, drag 1×1–4×4): fountain, statue, benches, +34 Land Value, -28 Smog & campus cluster link.',
  },
  civ_campus_field: {
    id: 'civ_campus_field',
    label: 'Decree: Varsity Athletic Field',
    shortLabel: 'Varsity Field',
    icon: '🏈',
    category: 'decree',
    faithCost: 0,
    woodCost: 8,
    stoneCost: 12,
    goldCost: 18,
    brushRadius: 0,
    dragLine: true,
    shortcut: '',
    description: 'Collegiate Varsity Athletic Field (Age II+, drag 1×1–4×4): turf pitch, bleachers, scoreboard & night floodlights (+26 LV & Campus Appeal).',
  },
  civ_student_union: {
    id: 'civ_student_union',
    label: 'Decree: Student Union & Commons',
    shortLabel: 'Student Union',
    icon: '☕',
    category: 'decree',
    faithCost: 0,
    woodCost: 11,
    stoneCost: 15,
    goldCost: 20,
    brushRadius: 0,
    dragLine: true,
    shortcut: '',
    description: 'Collegiate Student Union (Age II+, drag 1×1–4×4, Lv 1–4): glazed dining commons, cafe patio & cupola (+28 LV, Lore & Campus Life).',
  },
  civ_lecture_hall: {
    id: 'civ_lecture_hall',
    label: 'Decree: Lecture Hall & Auditorium',
    shortLabel: 'Lecture Hall',
    icon: '🎙️',
    category: 'decree',
    faithCost: 0,
    woodCost: 10,
    stoneCost: 16,
    goldCost: 22,
    brushRadius: 0,
    dragLine: true,
    shortcut: '',
    description: 'Academic Rotunda & Lecture Hall (Age II+, drag 1×1–4×4, Lv 1–4): serves 1,250 Education (r=14), boosts Lore & Scholar training.',
  },
  civ_campus_chapel: {
    id: 'civ_campus_chapel',
    label: 'Decree: Collegiate Chapel',
    shortLabel: 'Campus Chapel',
    icon: '🔔',
    category: 'decree',
    faithCost: 0,
    woodCost: 10,
    stoneCost: 18,
    goldCost: 22,
    brushRadius: 0,
    dragLine: true,
    shortcut: '',
    description: 'Gothic Campus Chapel & Carillon Bell Tower (Age I+, drag 1×1–4×4, Lv 1–4): stained glass, buttresses & spire (+32 LV, Lore & Appeal).',
  },
  civ_jazz_club: {
    id: 'civ_jazz_club',
    label: 'Decree: Jazz Cellar',
    shortLabel: 'Jazz Club',
    icon: '🎷',
    category: 'decree',
    faithCost: 0,
    woodCost: 14,
    stoneCost: 10,
    goldCost: 12,
    brushRadius: 0,
    dragLine: false,
    shortcut: '',
    description: 'Smoky basement jazz room in the style of New Orleans Frenchmen Street and Harlem (Age II+): evening Gold, +14 Land Value, blue neon at night. Cluster with other venues for a neon district.',
  },
  civ_izakaya_alley: {
    id: 'civ_izakaya_alley',
    label: 'Decree: Izakaya Lantern Alley',
    shortLabel: 'Izakaya',
    icon: '🏮',
    category: 'decree',
    faithCost: 0,
    woodCost: 12,
    stoneCost: 8,
    goldCost: 10,
    brushRadius: 0,
    dragLine: false,
    shortcut: '',
    description: 'Tokyo Golden Gai-style pocket bars under paper lanterns (Age II+): evening Gold and a cosy +12 Land Value. Cluster with other venues for a neon district.',
  },
  civ_cabaret_theater: {
    id: 'civ_cabaret_theater',
    label: 'Decree: Cabaret Revue Hall',
    shortLabel: 'Cabaret 2×1',
    icon: '💃',
    category: 'decree',
    faithCost: 0,
    woodCost: 20,
    stoneCost: 18,
    goldCost: 20,
    brushRadius: 0,
    dragLine: false,
    shortcut: '',
    description: 'Paris Pigalle cabaret with a red windmill and marquee (Age II+, 2x1): evening Gold, big tourist pull and +18 Land Value.',
  },
  civ_night_market: {
    id: 'civ_night_market',
    label: 'Decree: Night Market Bazaar',
    shortLabel: 'Night Mkt 2×2',
    icon: '🏮',
    category: 'decree',
    faithCost: 0,
    woodCost: 26,
    stoneCost: 16,
    goldCost: 12,
    brushRadius: 0,
    dragLine: false,
    shortcut: '',
    description: 'Taipei Shilin / Bangkok night bazaar of food stalls under string lights (Age II+, 2x2): evening Gold, jobs and tourists, with +16 Land Value.',
  },
  civ_rooftop_bar: {
    id: 'civ_rooftop_bar',
    label: 'Decree: Sky Lounge',
    shortLabel: 'Sky Lounge',
    icon: '🍸',
    category: 'decree',
    faithCost: 0,
    woodCost: 14,
    stoneCost: 14,
    goldCost: 18,
    brushRadius: 0,
    dragLine: false,
    shortcut: '',
    description: 'Bangkok-style rooftop sky bar with a glass-edged terrace and pool glow (Age III+): high evening Gold and tourist pull.',
  },
  civ_karaoke_tower: {
    id: 'civ_karaoke_tower',
    label: 'Decree: Neon Karaoke Tower',
    shortLabel: 'Karaoke',
    icon: '🎤',
    category: 'decree',
    faithCost: 0,
    woodCost: 18,
    stoneCost: 20,
    goldCost: 22,
    brushRadius: 0,
    dragLine: false,
    shortcut: '',
    description: 'Seoul / Kabukicho / Hong Kong multi-storey karaoke tower stacked with vertical neon signs (Age III+): steady evening Gold and many jobs.',
  },
  civ_nightclub: {
    id: 'civ_nightclub',
    label: 'Decree: Warehouse Dance Club',
    shortLabel: 'Dance Club 2×1',
    icon: '🪩',
    category: 'decree',
    faithCost: 0,
    woodCost: 20,
    stoneCost: 22,
    goldCost: 22,
    brushRadius: 0,
    dragLine: false,
    shortcut: '',
    description: 'Berlin warehouse club with laser beams, queue rope and a bass-thumping dance floor (Age III+, 2x1): the strongest small-venue evening Gold.',
  },
  civ_pool_hall: {
    id: 'civ_pool_hall',
    label: 'Decree: Billiard Pool Hall',
    shortLabel: 'Pool Hall',
    icon: '🎱',
    category: 'decree',
    faithCost: 0,
    woodCost: 14,
    stoneCost: 8,
    goldCost: 10,
    brushRadius: 0,
    dragLine: false,
    shortcut: '',
    description: 'Hong Kong / Manila / Brooklyn billiard hall under green lamps (Age II+): cheap evening Gold, +12 Land Value, green neon at night. Cluster with other venues for a neon district.',
  },
  civ_gay_bar: {
    id: 'civ_gay_bar',
    label: 'Decree: Gay Bar',
    shortLabel: 'Gay Bar',
    icon: '🏳️‍🌈',
    category: 'decree',
    faithCost: 0,
    woodCost: 14,
    stoneCost: 12,
    goldCost: 14,
    brushRadius: 0,
    dragLine: false,
    shortcut: '',
    description: 'Age II+ LGBTQ+ neighbourhood bar: evening Gold, Land Value and a Pride parade every Summer.',
  },
  civ_card_room: {
    id: 'civ_card_room',
    label: 'Decree: Card Room & Mahjong Parlour',
    shortLabel: 'Card Room',
    icon: '🎲',
    category: 'decree',
    faithCost: 0,
    woodCost: 16,
    stoneCost: 14,
    goldCost: 18,
    brushRadius: 0,
    dragLine: false,
    shortcut: '',
    description: 'Macau / Reno gambling room for mahjong, poker and cards (Age II+): steady evening Gold from the stakes and a red-and-gold neon front. Cluster with other venues for a neon district.',
  },
  civ_neon_casino: {
    id: 'civ_neon_casino',
    label: 'Decree: Grand Casino Resort',
    shortLabel: 'Casino 3×3',
    icon: '🎰',
    category: 'decree',
    faithCost: 0,
    woodCost: 44,
    stoneCost: 56,
    goldCost: 70,
    brushRadius: 0,
    dragLine: false,
    shortcut: '',
    description: '3x3 Las Vegas mega-resort (Age III+): a themed pyramid, fountain tower, Eiffel replica, Roman palace, volcano or giant glowing sphere with searchlights and a blazing marquee. The biggest nightlife income, tourist magnet and job source.',
  },
  // ── Diverse Commercial & Specialty Industrial Businesses ──────────────────
  civ_bistro: {
    id: 'civ_bistro',
    label: 'Decree: Corner Bistro & Café',
    shortLabel: 'Bistro',
    icon: '🥐',
    category: 'decree',
    faithCost: 0,
    woodCost: 11,
    stoneCost: 6,
    goldCost: 5,
    brushRadius: 0,
    dragLine: true,
    shortcut: '',
    description: 'Low-rise Corner Bistro & Café (+1 Housing, +Gold, +Happiness): boosted by Bakeries, Farms, Parks & nearby Homes.',
  },
  civ_grocer: {
    id: 'civ_grocer',
    label: 'Decree: Fresh Grocer',
    shortLabel: 'Grocer',
    icon: '🍏',
    category: 'decree',
    faithCost: 0,
    woodCost: 12,
    stoneCost: 7,
    goldCost: 5,
    brushRadius: 0,
    dragLine: true,
    shortcut: '',
    description: 'Neighborhood Fresh Grocer (+Gold, +Food Comfort, +Land Value): links Farms & Food Plants directly to shoppers.',
  },
  civ_taproom: {
    id: 'civ_taproom',
    label: 'Decree: Craft Brewpub & Taproom',
    shortLabel: 'Taproom',
    icon: '🍻',
    category: 'decree',
    faithCost: 0,
    woodCost: 15,
    stoneCost: 12,
    goldCost: 10,
    brushRadius: 0,
    dragLine: true,
    shortcut: '',
    description: 'Age II+ Brick Taproom & Beer Garden: earns rich B2B margins from Craft Breweries and adds evening nightlife gold.',
  },
  civ_cocktail_bar: {
    id: 'civ_cocktail_bar',
    label: 'Decree: Velvet Cocktail Lounge',
    shortLabel: 'Cocktail Bar',
    icon: '🍸',
    category: 'decree',
    faithCost: 0,
    woodCost: 16,
    stoneCost: 16,
    goldCost: 16,
    brushRadius: 0,
    dragLine: true,
    shortcut: '',
    description: 'Age II+ Mid-rise Cocktail Lounge & Rooftop Terrace: captures after-work office & tourist nightlife without skyscrapers.',
  },
  civ_boutique_arcade: {
    id: 'civ_boutique_arcade',
    label: 'Decree: Boutique Shopping Arcade',
    shortLabel: 'Boutique',
    icon: '🛍️',
    category: 'decree',
    faithCost: 0,
    woodCost: 18,
    stoneCost: 18,
    goldCost: 15,
    brushRadius: 0,
    dragLine: true,
    shortcut: '',
    description: 'Age II+ Skylit 2-Storey Shopping Arcade: thrives when supplied with Apparel, Furniture & Tech near an Anchor Store.',
  },
  civ_department_store: {
    id: 'civ_department_store',
    label: 'Decree: Grand Department Store',
    shortLabel: 'Dept Store',
    icon: '🏛️',
    category: 'decree',
    faithCost: 0,
    woodCost: 26,
    stoneCost: 26,
    goldCost: 24,
    brushRadius: 0,
    dragLine: false,
    shortcut: '',
    description: 'Age II+ Flagship Department Store: wide Beaux-Arts retail anchor scaling with commodity variety and lifting neighboring shops.',
  },
  civ_food_plant: {
    id: 'civ_food_plant',
    label: 'Decree: Bakery & Cannery Works',
    shortLabel: 'Food Plant',
    icon: '🥖',
    category: 'decree',
    faithCost: 0,
    woodCost: 14,
    stoneCost: 10,
    goldCost: 6,
    brushRadius: 0,
    dragLine: true,
    shortcut: '',
    description: 'Clean light-industrial Bakery & Food Plant: turns Farm Grain into Processed Food (+Food & Gold) for Bistros & Grocers.',
  },
  civ_brewery: {
    id: 'civ_brewery',
    label: 'Decree: Craft Brewery & Maltings',
    shortLabel: 'Brewery',
    icon: '🛢️',
    category: 'decree',
    faithCost: 0,
    woodCost: 14,
    stoneCost: 12,
    goldCost: 8,
    brushRadius: 0,
    dragLine: true,
    shortcut: '',
    description: 'Copper-kettle Brewhouse & Maltings: produces Craft Beverages from Grain + Water to supply Taverns, Taprooms & Lounges.',
  },
  civ_furniture_mill: {
    id: 'civ_furniture_mill',
    label: 'Decree: Joinery & Furniture Mill',
    shortLabel: 'Furniture',
    icon: '🪑',
    category: 'decree',
    faithCost: 0,
    woodCost: 14,
    stoneCost: 10,
    goldCost: 7,
    brushRadius: 0,
    dragLine: true,
    shortcut: '',
    description: 'Woodworking & Furniture Mill: converts Lumber Mill timber into Fine Furnishings & Goods for Boutiques & Department Stores.',
  },
  civ_textile_plant: {
    id: 'civ_textile_plant',
    label: 'Decree: Apparel & Textile Mill',
    shortLabel: 'Textile Mill',
    icon: '🧵',
    category: 'decree',
    faithCost: 0,
    woodCost: 18,
    stoneCost: 16,
    goldCost: 12,
    brushRadius: 0,
    dragLine: true,
    shortcut: '',
    description: 'Age II+ Sawtooth Textile Mill: weaves Apparel & Manufactured Goods with light smog for retail districts.',
  },
  civ_electronics_plant: {
    id: 'civ_electronics_plant',
    label: 'Decree: Precision Tech Plant',
    shortLabel: 'Tech Plant',
    icon: '🔌',
    category: 'decree',
    faithCost: 0,
    woodCost: 22,
    stoneCost: 22,
    goldCost: 20,
    brushRadius: 0,
    dragLine: true,
    shortcut: '',
    description: 'Age III+ Clean Tech & Appliance Plant: turns Ore & skilled engineering into high-value Tech Goods with near-zero pollution.',
  },
  civ_business_park: {
    id: 'civ_business_park',
    label: 'Decree: Corporate Business Park',
    shortLabel: 'Biz Park',
    icon: '🏢',
    category: 'decree',
    faithCost: 0,
    woodCost: 18,
    stoneCost: 18,
    goldCost: 16,
    brushRadius: 0,
    dragLine: true,
    shortcut: '',
    description: 'Age II+ Commercial Office Park: landscaped low/mid-rise corporate suites generating clean Gold & Lore.',
  },
  civ_showroom: {
    id: 'civ_showroom',
    label: 'Decree: Retail & Auto Showroom',
    shortLabel: 'Showroom',
    icon: '🚘',
    category: 'decree',
    faithCost: 0,
    woodCost: 16,
    stoneCost: 16,
    goldCost: 14,
    brushRadius: 0,
    dragLine: true,
    shortcut: '',
    description: 'Age II+ Commercial-Park Showroom: glazed display gallery for vehicles, furniture & tech appliances.',
  },
  civ_data_center: {
    id: 'civ_data_center',
    label: 'Decree: Tech Hub & Data Center',
    shortLabel: 'Data Ctr',
    icon: '🖥️',
    category: 'decree',
    faithCost: 0,
    woodCost: 22,
    stoneCost: 26,
    goldCost: 26,
    brushRadius: 0,
    dragLine: true,
    shortcut: '',
    description: 'Age III+ Hyperscale Cloud & R&D Campus: zero pollution, high Gold & Lore boosting nearby tech offices.',
  },
  civ_logistics_hub: {
    id: 'civ_logistics_hub',
    label: 'Decree: Fulfillment & Cold-Storage Hub',
    shortLabel: 'Fulfill Hub',
    icon: '📦',
    category: 'decree',
    faithCost: 0,
    woodCost: 18,
    stoneCost: 16,
    goldCost: 12,
    brushRadius: 0,
    dragLine: true,
    shortcut: '',
    description: 'Age II+ Industrial Fulfillment Warehouse: dock bays & cold-chain storage boosting industrial & retail freight.',
  },
  civ_pharma_lab: {
    id: 'civ_pharma_lab',
    label: 'Decree: Biotech & Pharma Lab',
    shortLabel: 'Pharma Lab',
    icon: '🧬',
    category: 'decree',
    faithCost: 0,
    woodCost: 22,
    stoneCost: 24,
    goldCost: 24,
    brushRadius: 0,
    dragLine: true,
    shortcut: '',
    description: 'Age III+ Clean Biotech & Life-Sciences Plant: near-zero pollution, producing precision Tech Goods, Lore & Health.',
  },
  civ_auto_plant: {
    id: 'civ_auto_plant',
    label: 'Decree: Auto & Machinery Plant',
    shortLabel: 'Auto Plant',
    icon: '⚙️',
    category: 'decree',
    faithCost: 0,
    woodCost: 24,
    stoneCost: 24,
    goldCost: 18,
    brushRadius: 0,
    dragLine: true,
    shortcut: '',
    description: 'Age II+ Heavy Assembly Plant: wide-span stamping & assembly hall turning ore & timber into Manufactured & Tech Goods.',
  },
  // ── Parks, Resorts, Zoo & Modular Theme Park Suite ──────────────────────
  civ_naturist_camp: {
    id: 'civ_naturist_camp',
    label: 'Decree: Naturist Campground',
    shortLabel: 'Naturist Camp',
    icon: '🌞',
    category: 'decree',
    faithCost: 0,
    woodCost: 12,
    stoneCost: 3,
    goldCost: 6,
    brushRadius: 0,
    dragLine: false,
    shortcut: '',
    description: 'Drag 1×1–4×4 clothing-optional campground for adults: tents, cabins, a sauna and a sun lawn behind tall hedges. Boosts Nature Tourism, Health and mood.',
  },
  civ_campsite: {
    id: 'civ_campsite',
    label: 'Decree: Pinewoods Campground',
    shortLabel: 'Campsite',
    icon: '⛺',
    category: 'decree',
    faithCost: 0,
    woodCost: 8,
    stoneCost: 2,
    goldCost: 3,
    brushRadius: 0,
    dragLine: false,
    shortcut: '',
    description: 'Drag 1×1–4×4 Outdoor Campground: tents, glowing campfires, picnic groves & water docks boosting Health, Land Value & Nature Tourism.',
  },
  civ_beach_resort: {
    id: 'civ_beach_resort',
    label: 'Decree: Seaside Beach Resort',
    shortLabel: 'Beach Resort',
    icon: '🏖️',
    category: 'decree',
    faithCost: 0,
    woodCost: 28,
    stoneCost: 26,
    goldCost: 32,
    brushRadius: 0,
    dragLine: false,
    shortcut: '',
    description: 'Age II+ Luxury Beach Resort (3×3): terraced Victorian/coastal resort wing, glowing infinity lagoon, cabanas & seaside pier (+60% Coastal Tourism & Commerce spillover).',
  },
  civ_zoo: {
    id: 'civ_zoo',
    label: 'Decree: City Zoo & Safari Park',
    shortLabel: 'City Zoo',
    icon: '🦁',
    category: 'decree',
    faithCost: 0,
    woodCost: 26,
    stoneCost: 28,
    goldCost: 30,
    brushRadius: 0,
    dragLine: false,
    shortcut: '',
    description: 'Age II+ Grand City Zoo (4×4): African savanna boardwalk, Pride Rock kopje, glacier penguin cove & tropical glass aviary (+Tourism, +Education, +Happiness, events).',
  },
  civ_theme_park_gate: {
    id: 'civ_theme_park_gate',
    label: 'Decree: Theme Park Kingdom Gate',
    shortLabel: 'Park Gate',
    icon: '🏰',
    category: 'decree',
    faithCost: 0,
    woodCost: 28,
    stoneCost: 30,
    goldCost: 52,
    brushRadius: 0,
    dragLine: false,
    shortcut: '',
    description: 'Age II+ Fairytale Castle Gate (3×3): 7-spire storybook castle, moat & Main Street arcades anchoring a Theme Park Cluster for Tier I–III synergy.',
  },
  civ_roller_coaster: {
    id: 'civ_roller_coaster',
    label: 'Decree: Cyclone Roller Coaster',
    shortLabel: 'Coaster',
    icon: '🎢',
    category: 'decree',
    faithCost: 0,
    woodCost: 28,
    stoneCost: 24,
    goldCost: 60,
    brushRadius: 0,
    dragLine: false,
    shortcut: '',
    description: 'Age II+ Mega Roller Coaster (4×4): towering lift hill, vertical 360° loop, banked camelbacks & neon chase lights boosting Theme Park Tourism & Thrills.',
  },
  civ_ferris_wheel: {
    id: 'civ_ferris_wheel',
    label: 'Decree: Skyline Ferris Wheel',
    shortLabel: 'Ferris Wheel',
    icon: '🎡',
    category: 'decree',
    faithCost: 0,
    woodCost: 22,
    stoneCost: 20,
    goldCost: 46,
    brushRadius: 0,
    dragLine: false,
    shortcut: '',
    description: 'Age II+ Giant Observation Wheel (3×3): soaring spoked rim, 16 lit panoramic capsules & LED lightshow drawing tourists, evening gold & Theme Park synergy.',
  },
  civ_water_park: {
    id: 'civ_water_park',
    label: 'Decree: Splash Lagoon Water Park',
    shortLabel: 'Water Park',
    icon: '🌊',
    category: 'decree',
    faithCost: 0,
    woodCost: 24,
    stoneCost: 24,
    goldCost: 56,
    brushRadius: 0,
    dragLine: false,
    shortcut: '',
    description: 'Age III+ Resort Water Park (4×4): volcanic slide tower, 4 curved flumes, wave pool, lazy river & tiki cabanas supercharging Summer Tourism & Theme Parks.',
  },
  civ_theme_plaza: {
    id: 'civ_theme_plaza',
    label: 'Decree: Carousel & Midway Plaza',
    shortLabel: 'Carousel',
    icon: '🎠',
    category: 'decree',
    faithCost: 0,
    woodCost: 14,
    stoneCost: 10,
    goldCost: 14,
    brushRadius: 0,
    dragLine: false,
    shortcut: '',
    description: 'Grand Midway & Carousel Plaza (3×3): double-decker striped Venetian carousel, midway stalls & carnival festoons linking rides into a thriving Theme Park.',
  },
  civ_regional_airport: {
    id: 'civ_regional_airport',
    label: 'Decree: Regional Airport',
    shortLabel: 'Reg. Airport 3×2',
    icon: '🛩️',
    category: 'decree',
    faithCost: 0,
    woodCost: 30,
    stoneCost: 42,
    goldCost: 55,
    brushRadius: 0,
    dragLine: false,
    shortcut: '',
    description: 'Age II+ Regional Airport (3×2): single runway, ATC tower & commuter terminal launching regional jets, air trade & domestic tourists.',
  },
  civ_international_airport: {
    id: 'civ_international_airport',
    label: 'Decree: International Airport',
    shortLabel: 'Intl Airport 5×3',
    icon: '✈️',
    category: 'decree',
    faithCost: 0,
    woodCost: 64,
    stoneCost: 88,
    goldCost: 180,
    brushRadius: 0,
    dragLine: false,
    shortcut: '',
    description: 'Age III+ International Airport (5×3): flagship runway, curved glass concourse, jet bridges & widebody airliners delivering high-spend international tourists.',
  },
  civ_cruise_terminal: {
    id: 'civ_cruise_terminal',
    label: 'Decree: Cruise Ship Terminal',
    shortLabel: 'Cruise Pier 3×2',
    icon: '🛳️',
    category: 'decree',
    faithCost: 0,
    woodCost: 34,
    stoneCost: 44,
    goldCost: 85,
    brushRadius: 0,
    dragLine: false,
    shortcut: '',
    description: 'Age II+ Coastal Cruise Ship Terminal (3×2): place on elevation-1 shoreline; deepwater berth welcoming Ocean Cruise Ships & sightseeing tourist waves.',
  },
  civ_tour_bus_depot: {
    id: 'civ_tour_bus_depot',
    label: 'Decree: Tour Bus Hub',
    shortLabel: 'Tour Bus 2×1',
    icon: '🚍',
    category: 'decree',
    faithCost: 0,
    woodCost: 18,
    stoneCost: 20,
    goldCost: 26,
    brushRadius: 0,
    dragLine: false,
    shortcut: '',
    description: 'Age II+ Sightseeing Tour Bus Hub (2×1): dispatches open-top double-decker loops connecting Airports, Cruise Piers & Hotels to Museums, Opera, Theme Parks, Casinos & Retail.',
  },
  civ_tour_bus_stop: {
    id: 'civ_tour_bus_stop',
    label: 'Decree: Tour Bus Stop',
    shortLabel: 'Tour Stop',
    icon: '🚩',
    category: 'decree',
    faithCost: 0,
    woodCost: 3,
    stoneCost: 3,
    goldCost: 4,
    brushRadius: 0,
    dragLine: false,
    shortcut: '',
    description: 'Age II+ Curbside Sightseeing Tour Bus Stop: place on an existing road next to Museums, Opera, Theme Parks, Nightlife or Retail to draw Tour Bus loops & boost tourist spending.',
  },
  civ_grand_hotel: {
    id: 'civ_grand_hotel',
    label: 'Decree: Grand Hotel',
    shortLabel: 'Hotel 2×2',
    icon: '🏨',
    category: 'decree',
    faithCost: 0,
    woodCost: 24,
    stoneCost: 32,
    goldCost: 55,
    brushRadius: 0,
    dragLine: false,
    shortcut: '',
    description: 'Age II+ Grand Hotel (2×2): houses overnight visitors from Airports, Cruise Ships & Rail for room tax and boosts Nightlife, Casino & Retail spending.',
  },
  // [feat-aviation]
  civ_airfield: {
    id: 'civ_airfield',
    label: 'Decree: Airfield',
    shortLabel: 'Airfield 4×2',
    icon: '🛬',
    category: 'decree',
    faithCost: 0,
    woodCost: 16,
    stoneCost: 22,
    goldCost: 28,
    brushRadius: 0,
    dragLine: false,
    shortcut: '',
    description: 'Age II+ Airfield (4×2): a runway, taxiway, windsock and apron. Costs 16 wood, 22 stone, 28 gold. It needs a road next to it and power. Small planes fly in, bringing a few visitors. Homes right next to the runway get a little unhappy about the noise. Add a Control Tower and a Terminal beside it to grow it into a regional airport.',
  },
  civ_control_tower: {
    id: 'civ_control_tower',
    label: 'Decree: Control Tower',
    shortLabel: 'Tower',
    icon: '🗼',
    category: 'decree',
    faithCost: 0,
    woodCost: 8,
    stoneCost: 14,
    goldCost: 16,
    brushRadius: 0,
    dragLine: false,
    shortcut: '',
    description: 'Age II+ Control Tower: costs 8 wood, 14 stone, 16 gold. Build it touching an Airfield (or one tile away), with power. A tower plus a Terminal makes the airfield a regional airport.',
  },
  civ_air_terminal: {
    id: 'civ_air_terminal',
    label: 'Decree: Airport Terminal',
    shortLabel: 'Terminal 2×1',
    icon: '🛄',
    category: 'decree',
    faithCost: 0,
    woodCost: 14,
    stoneCost: 18,
    goldCost: 24,
    brushRadius: 0,
    dragLine: false,
    shortcut: '',
    description: 'Age II+ Airport Terminal (2×1): costs 14 wood, 18 stone, 24 gold. Build it touching an Airfield (or one tile away), with power. One terminal and a tower make a regional airport; two terminals, a hangar and a jet bridge make it international.',
  },
  civ_hangar: {
    id: 'civ_hangar',
    label: 'Decree: Aircraft Hangar',
    shortLabel: 'Hangar',
    icon: '🏗️',
    category: 'decree',
    faithCost: 0,
    woodCost: 10,
    stoneCost: 10,
    goldCost: 12,
    brushRadius: 0,
    dragLine: false,
    shortcut: '',
    description: 'Age II+ Aircraft Hangar: costs 10 wood, 10 stone, 12 gold. Build it touching an Airfield (or one tile away), with power. Needed for an international airport.',
  },
  civ_jet_bridge: {
    id: 'civ_jet_bridge',
    label: 'Decree: Jet Bridge',
    shortLabel: 'Jet Bridge',
    icon: '🌉',
    category: 'decree',
    faithCost: 0,
    woodCost: 6,
    stoneCost: 10,
    goldCost: 18,
    brushRadius: 0,
    dragLine: false,
    shortcut: '',
    description: 'Age III+ Jet Bridge: costs 6 wood, 10 stone, 18 gold. Build it touching a Terminal or the Airfield, with power. With two terminals and a hangar it makes the airfield an international airport.',
  },
  // [/feat-aviation]
  // [feat-city-gameplay-infra]
  civ_canal_footbridge: {
    id: 'civ_canal_footbridge',
    label: 'Decree: Canal Footbridge',
    shortLabel: 'Footbridge',
    icon: '🌉',
    category: 'decree',
    faithCost: 0,
    woodCost: 2,
    stoneCost: 4,
    goldCost: 2,
    brushRadius: 0,
    dragLine: false,
    shortcut: '',
    description: 'Arched stone footbridge over an existing canal: lets citizens cross while water taxis & gondolas pass below.',
  },
  civ_water_taxi_stop: {
    id: 'civ_water_taxi_stop',
    label: 'Decree: Water Taxi Landing',
    shortLabel: 'Water Taxi',
    icon: '🚤',
    category: 'decree',
    faithCost: 0,
    woodCost: 4,
    stoneCost: 4,
    goldCost: 4,
    brushRadius: 0,
    dragLine: false,
    shortcut: '',
    description: 'Canalside landing. Place 2+ landings along connected canals or rivers to auto-dispatch gondolas & water buses.',
  },
  civ_seawall: {
    id: 'civ_seawall',
    label: 'Decree: Coastal Seawall',
    shortLabel: 'Seawall',
    icon: '🧱',
    category: 'decree',
    faithCost: 0,
    woodCost: 1,
    stoneCost: 5,
    goldCost: 2,
    brushRadius: 0,
    dragLine: true,
    shortcut: '',
    description: 'Drag along shores and river islands to build stone floodwalls that shield lowlands from coastal storm surges.',
  },
  civ_flood_dam: {
    id: 'civ_flood_dam',
    label: 'Decree: Delta Flood Dam',
    shortLabel: 'Flood Dam',
    icon: '🌊',
    category: 'decree',
    faithCost: 0,
    woodCost: 6,
    stoneCost: 16,
    goldCost: 14,
    brushRadius: 0,
    dragLine: true,
    shortcut: '',
    description: 'Age II+ storm-closing flood barrier & clean hydro dam: protects river deltas and generates +14–22 MW.',
  },
  civ_cargo_quay: {
    id: 'civ_cargo_quay',
    label: 'Decree: Cargo Quay',
    shortLabel: 'Cargo Quay',
    icon: '🚢',
    category: 'decree',
    faithCost: 0,
    woodCost: 10,
    stoneCost: 16,
    goldCost: 18,
    brushRadius: 0,
    dragLine: false,
    shortcut: '',
    description: 'Age II+ 2×1 Modular Cargo Quay: anchor for modular container terminals. Snap cranes, rail transfer yards & container yards beside it.',
  },
  civ_gantry_crane: {
    id: 'civ_gantry_crane',
    label: 'Decree: Port Gantry Crane',
    shortLabel: 'Gantry Crane',
    icon: '🏗️',
    category: 'decree',
    faithCost: 0,
    woodCost: 4,
    stoneCost: 10,
    goldCost: 14,
    brushRadius: 0,
    dragLine: false,
    shortcut: '',
    description: 'Age II+ Ship-to-Shore Gantry Crane: loads berthed container ships beside a Cargo Quay.',
  },
  civ_rail_transfer_yard: {
    id: 'civ_rail_transfer_yard',
    label: 'Decree: Rail-to-Ship Yard',
    shortLabel: 'Rail Yard',
    icon: '🚂',
    category: 'decree',
    faithCost: 0,
    woodCost: 8,
    stoneCost: 16,
    goldCost: 20,
    brushRadius: 0,
    dragLine: false,
    shortcut: '',
    description: 'Age II+ 2×2 Rail-to-Ship Transfer Yard: connects freight rail directly into modular seaports.',
  },
  civ_container_yard: {
    id: 'civ_container_yard',
    label: 'Decree: Container Yard',
    shortLabel: 'Containers',
    icon: '📦',
    category: 'decree',
    faithCost: 0,
    woodCost: 4,
    stoneCost: 8,
    goldCost: 10,
    brushRadius: 0,
    dragLine: false,
    shortcut: '',
    description: 'Age II+ 2×1 ISO Container Storage Yard: expands modular port export & import capacity.',
  },
  civ_cruise_pier: {
    id: 'civ_cruise_pier',
    label: 'Decree: Modular Cruise Pier',
    shortLabel: 'Cruise Pier',
    icon: '🛳️',
    category: 'decree',
    faithCost: 0,
    woodCost: 10,
    stoneCost: 14,
    goldCost: 22,
    brushRadius: 0,
    dragLine: false,
    shortcut: '',
    description: 'Age II+ 2×1 Modular Cruise Pier: docks ocean cruise liners alongside your waterfront.',
  },
  civ_roundabout_grand: {
    id: 'civ_roundabout_grand',
    label: 'Smart Stamp: Grand 3×3 Roundabout',
    shortLabel: 'Roundabout 3×3',
    icon: '🔄',
    category: 'decree',
    faithCost: 0,
    woodCost: 6,
    stoneCost: 14,
    goldCost: 12,
    brushRadius: 0,
    dragLine: false,
    shortcut: '',
    description: 'One-click 3×3 multi-lane roundabout with a landscaped central fountain plaza (-85% intersection delay).',
  },
  civ_interchange_diamond: {
    id: 'civ_interchange_diamond',
    label: 'Smart Stamp: Diamond Interchange',
    shortLabel: 'Diamond 3×3',
    icon: '💎',
    category: 'decree',
    faithCost: 0,
    woodCost: 8,
    stoneCost: 22,
    goldCost: 26,
    brushRadius: 0,
    dragLine: false,
    shortcut: '',
    description: 'Age II+ 3×3 Diamond Highway Interchange (R rotates): raised expressway over surface avenue with 4 straight slip ramps.',
  },
  civ_interchange_trumpet: {
    id: 'civ_interchange_trumpet',
    label: 'Smart Stamp: Trumpet Interchange',
    shortLabel: 'Trumpet 4×3',
    icon: '🎺',
    category: 'decree',
    faithCost: 0,
    woodCost: 10,
    stoneCost: 28,
    goldCost: 34,
    brushRadius: 0,
    dragLine: false,
    shortcut: '',
    description: 'Age II+ 4×3 Trumpet Interchange (R rotates): free-flow 3-way expressway junction with sweeping loop & flyover.',
  },
  civ_interchange_stack: {
    id: 'civ_interchange_stack',
    label: 'Smart Stamp: 4-Level Stack Interchange',
    shortLabel: 'Stack 5×5',
    icon: '🛣️',
    category: 'decree',
    faithCost: 0,
    woodCost: 16,
    stoneCost: 48,
    goldCost: 60,
    brushRadius: 0,
    dragLine: false,
    shortcut: '',
    description: 'Age III 5×5 4-Level Stack Interchange (R rotates): ultra-high-capacity 4-way expressway flyovers with zero weaving.',
  },
  civ_avenue_tram_corridor: {
    id: 'civ_avenue_tram_corridor',
    label: 'Smart Stamp: Avenue + Center Tramway',
    shortLabel: 'Ave+Tram',
    icon: '🚋',
    category: 'decree',
    faithCost: 0,
    woodCost: 8,
    stoneCost: 16,
    goldCost: 12,
    brushRadius: 0,
    dragLine: true,
    shortcut: '',
    description: 'Age II+ Avenue with center-median tramway (R rotates 6×1 stamp, or drag a corridor to auto-place center tram stops).',
  },
  civ_steel_mill: {
    id: 'civ_steel_mill',
    label: 'Decree: Steel Mill',
    shortLabel: 'Steel Mill',
    icon: '⚒️',
    category: 'decree',
    faithCost: 0,
    woodCost: 10,
    stoneCost: 18,
    goldCost: 24,
    brushRadius: 0,
    dragLine: false,
    shortcut: '',
    description: 'Age II+ 2×2 Steel Mill: turns Iron Ore or Port Imports into Steel Alloys for Auto Plants & export contracts.',
  },
  civ_semiconductor_fab: {
    id: 'civ_semiconductor_fab',
    label: 'Decree: Semiconductor Fab',
    shortLabel: 'Chip Fab',
    icon: '💠',
    category: 'decree',
    faithCost: 0,
    woodCost: 10,
    stoneCost: 20,
    goldCost: 34,
    brushRadius: 0,
    dragLine: false,
    shortcut: '',
    description: 'Age III 2×2 Clean-Tech Semiconductor Fab: zero-smog wafer plant supplying Tech & Export Contracts.',
  },
  // [/feat-city-gameplay-infra]
  // [feat-transit-engineering]
  civ_gondola_station: {
    id: 'civ_gondola_station',
    label: 'Gondola Terminal',
    shortLabel: 'Gondola Stn',
    icon: '🚡',
    category: 'decree',
    faithCost: 0,
    woodCost: 8,
    stoneCost: 10,
    goldCost: 12,
    brushRadius: 0,
    dragLine: false,
    shortcut: '',
    description: 'Age II+ Aerial Gondola Terminal: place valley or summit hubs to link with Gondola or Cable Car lines.',
  },
  civ_gondola_line: {
    id: 'civ_gondola_line',
    label: 'Aerial Gondola Line',
    shortLabel: 'Gondola Line',
    icon: '🚠',
    category: 'decree',
    faithCost: 0,
    woodCost: 1,
    stoneCost: 2,
    goldCost: 3,
    brushRadius: 0,
    dragLine: true,
    shortcut: '',
    description: 'Age II+ Drag across hills, rivers, or islands to string catenary gondola cables (auto-places valley & summit terminals).',
  },
  civ_cable_car_line: {
    id: 'civ_cable_car_line',
    label: 'Alpine Cable Car',
    shortLabel: 'Cable Car',
    icon: '🏔️',
    category: 'decree',
    faithCost: 0,
    woodCost: 2,
    stoneCost: 3,
    goldCost: 4,
    brushRadius: 0,
    dragLine: true,
    shortcut: '',
    description: 'Age II+ High-capacity counterbalanced aerial tramway spanning steep cliffs & wide channels (auto-places terminals).',
  },
  civ_funicular_station: {
    id: 'civ_funicular_station',
    label: 'Funicular Headhouse',
    shortLabel: 'Funicular Stn',
    icon: '🚞',
    category: 'decree',
    faithCost: 0,
    woodCost: 8,
    stoneCost: 12,
    goldCost: 12,
    brushRadius: 0,
    dragLine: false,
    shortcut: '',
    description: 'Age II+ Mountain Funicular Station: valley or summit cable-hoist terminal for steep hillside climbs.',
  },
  civ_funicular_line: {
    id: 'civ_funicular_line',
    label: 'Mountain Funicular',
    shortLabel: 'Funicular',
    icon: '⛰️',
    category: 'decree',
    faithCost: 0,
    woodCost: 2,
    stoneCost: 3,
    goldCost: 3,
    brushRadius: 0,
    dragLine: true,
    shortcut: '',
    description: 'Age II+ Drag straight up/down a hillside to build a rack-rail funicular with passing loop (auto-places stations).',
  },
  civ_road_tunnel: {
    id: 'civ_road_tunnel',
    label: 'Road Bore Tunnel',
    shortLabel: 'Road Tunnel',
    icon: '🚇',
    category: 'decree',
    faithCost: 0,
    woodCost: 1,
    stoneCost: 4,
    goldCost: 5,
    brushRadius: 0,
    dragLine: true,
    shortcut: '',
    description: 'Age II+ Drag straight through mountains, city blocks, or under rivers/canals without blocking ships overhead.',
  },
  civ_rail_tunnel: {
    id: 'civ_rail_tunnel',
    label: 'Rail Bore Tunnel',
    shortLabel: 'Rail Tunnel',
    icon: '🚅',
    category: 'decree',
    faithCost: 0,
    woodCost: 1,
    stoneCost: 4,
    goldCost: 6,
    brushRadius: 0,
    dragLine: true,
    shortcut: '',
    description: 'Age II+ Drag straight rail tunnel under hills, buildings, or navigable rivers without blocking ships.',
  },
  civ_sunken_highway: {
    id: 'civ_sunken_highway',
    label: 'Sunken Expressway 2×',
    shortLabel: 'Sunken Hwy',
    icon: '🛣️',
    category: 'decree',
    faithCost: 0,
    woodCost: 1,
    stoneCost: 5,
    goldCost: 5,
    brushRadius: 0,
    dragLine: true,
    shortcut: '',
    description: 'Age III Twin recessed highway trench (-35% noise) ready for Big Dig green park caps.',
  },
  civ_park_cap: {
    id: 'civ_park_cap',
    label: 'Big Dig Park Cap',
    shortLabel: 'Park Cap',
    icon: '🌳',
    category: 'decree',
    faithCost: 0,
    woodCost: 2,
    stoneCost: 3,
    goldCost: 4,
    brushRadius: 0,
    dragLine: true,
    shortcut: '',
    description: 'Age III Snap-on green park lid over sunken or surface highways: reconnects neighborhoods & cuts noise -90% and smog -75%.',
  },
  civ_hsr: {
    id: 'civ_hsr',
    label: 'Bullet Rail (Shinkansen / TGV)',
    shortLabel: 'Bullet Rail',
    icon: '🚄',
    category: 'decree',
    faithCost: 0,
    woodCost: 1,
    stoneCost: 3,
    goldCost: 5,
    brushRadius: 0,
    dragLine: true,
    shortcut: '',
    description: 'Age III Sleek elevated high-speed box-girder viaduct for 2× faster Bullet Trains linking downtown to map edges & rivals.',
  },
  civ_grand_central_3x3: {
    id: 'civ_grand_central_3x3',
    label: 'Grand Central Hall (3×3)',
    shortLabel: 'Grand Hub 3×3',
    icon: '🏛️',
    category: 'decree',
    faithCost: 0,
    woodCost: 32,
    stoneCost: 48,
    goldCost: 45,
    brushRadius: 0,
    dragLine: false,
    shortcut: '',
    description: 'Age III 3×3 Multi-Modal Central Hall: unifies Bullet Rail, Rail, El-Rail, Subway, Tram & Bus transfers.',
  },
  civ_grand_central_4x4: {
    id: 'civ_grand_central_4x4',
    label: 'Grand Central Megahub (4×4)',
    shortLabel: 'Megahub 4×4',
    icon: '🏰',
    category: 'decree',
    faithCost: 0,
    woodCost: 48,
    stoneCost: 72,
    goldCost: 68,
    brushRadius: 0,
    dragLine: false,
    shortcut: '',
    description: 'Age III 4×4 Continental Multi-Modal Megahub: twin-aisle glass concourse unifying all 6 transit modes with peak transfer boost.',
  },
  civ_bike_lane: {
    id: 'civ_bike_lane',
    label: 'Protected Bike Lane',
    shortLabel: 'Bike Lane',
    icon: '🚲',
    category: 'decree',
    faithCost: 0,
    woodCost: 1,
    stoneCost: 0,
    goldCost: 1,
    brushRadius: 0,
    dragLine: true,
    shortcut: '',
    description: 'Age II+ Paint protected emerald cycleways along existing streets, avenues, bridges & canals to cut traffic & emissions.',
  },
  civ_bike_share: {
    id: 'civ_bike_share',
    label: 'Bike-Share Dock',
    shortLabel: 'Bike Dock',
    icon: '🛴',
    category: 'decree',
    faithCost: 0,
    woodCost: 3,
    stoneCost: 3,
    goldCost: 6,
    brushRadius: 0,
    dragLine: false,
    shortcut: '',
    description: 'Age II+ 1×1 Bike-Share & E-Scooter Dock: boosts short-trip cycling & last-mile transit within r=6.',
  },
  // [/feat-transit-engineering]
  // [feat-living-waterfronts]
  civ_reserve_lodge: {
    id: 'civ_reserve_lodge',
    label: 'Decree: Reserve Lodge',
    shortLabel: 'Reserve Lodge',
    icon: '🏕️',
    category: 'decree',
    faithCost: 0,
    woodCost: 6,
    stoneCost: 8,
    goldCost: 14,
    brushRadius: 0,
    dragLine: false,
    shortcut: '',
    description: 'Age II+ 2×1 Reserve Lodge: the visitor hub of a Nature Reserve. Build it beside a waterfall, reef, canyon or geothermal vents, then snap boardwalks and enclosures onto it.',
  },
  civ_nature_boardwalk: {
    id: 'civ_nature_boardwalk',
    label: 'Decree: Nature Boardwalk',
    shortLabel: 'Trail',
    icon: '🥾',
    category: 'decree',
    faithCost: 0,
    woodCost: 2,
    stoneCost: 1,
    goldCost: 2,
    brushRadius: 0,
    dragLine: true,
    shortcut: '',
    description: 'Drag raised timber trails that link the lodge, enclosures and viewpoints of a Nature Reserve without levelling the terrain.',
  },
  civ_wildlife_enclosure: {
    id: 'civ_wildlife_enclosure',
    label: 'Decree: Wildlife Enclosure',
    shortLabel: 'Enclosure',
    icon: '🦌',
    category: 'decree',
    faithCost: 0,
    woodCost: 8,
    stoneCost: 10,
    goldCost: 18,
    brushRadius: 0,
    dragLine: false,
    shortcut: '',
    description: 'Age II+ 2×2 Wildlife Enclosure: snap it onto a lodge or trail to grow the Nature Reserve.',
  },
  civ_coastal_aquarium: {
    id: 'civ_coastal_aquarium',
    label: 'Decree: Coastal Aquarium',
    shortLabel: 'Aquarium',
    icon: '🐠',
    category: 'decree',
    faithCost: 0,
    woodCost: 10,
    stoneCost: 18,
    goldCost: 30,
    brushRadius: 0,
    dragLine: false,
    shortcut: '',
    description: 'Age III 3×2 Coastal Aquarium: the top piece of a coastal Nature Reserve.',
  },
  civ_shore_boardwalk: {
    id: 'civ_shore_boardwalk',
    label: 'Decree: Shore Boardwalk',
    shortLabel: 'Boardwalk',
    icon: '🪵',
    category: 'decree',
    faithCost: 0,
    woodCost: 2,
    stoneCost: 1,
    goldCost: 3,
    brushRadius: 0,
    dragLine: true,
    shortcut: '',
    description: 'Drag a seaside wooden boardwalk along a beach. Link it to arcade piers and marina berths.',
  },
  civ_arcade_pier: {
    id: 'civ_arcade_pier',
    label: 'Decree: Arcade Pier',
    shortLabel: 'Arcade Pier',
    icon: '🎡',
    category: 'decree',
    faithCost: 0,
    woodCost: 8,
    stoneCost: 6,
    goldCost: 20,
    brushRadius: 0,
    dragLine: false,
    shortcut: '',
    description: 'Age II+ 2×1 Arcade Pier with games and rides: earns leisure income beside a boardwalk.',
  },
  civ_marina_berth: {
    id: 'civ_marina_berth',
    label: 'Decree: Marina Berth',
    shortLabel: 'Marina Berth',
    icon: '⛵',
    category: 'decree',
    faithCost: 0,
    woodCost: 6,
    stoneCost: 6,
    goldCost: 16,
    brushRadius: 0,
    dragLine: false,
    shortcut: '',
    description: 'Age II+ 2×1 Marina Berth for leisure sailboats. It never blocks the shipping channel to your ports.',
  },
  civ_yacht_club: {
    id: 'civ_yacht_club',
    label: 'Decree: Yacht Club',
    shortLabel: 'Yacht Club',
    icon: '🛥️',
    category: 'decree',
    faithCost: 0,
    woodCost: 8,
    stoneCost: 10,
    goldCost: 26,
    brushRadius: 0,
    dragLine: false,
    shortcut: '',
    description: 'Age III 2×1 Yacht Club: link it to Marina Berths to host more boats and regattas.',
  },
  paint_beach: {
    id: 'paint_beach',
    label: 'Paint Beach',
    shortLabel: 'Paint Beach',
    icon: '🏖️',
    category: 'decree',
    faithCost: 0,
    woodCost: 0,
    stoneCost: 0,
    goldCost: 1,
    brushRadius: 0,
    dragLine: true,
    shortcut: '',
    description: 'Paint sandy beach along the shore for gold per tile. Roads, buildings, wonders and deep water are left alone.',
  },
  // [/feat-living-waterfronts]

  level_terrain: {
    id: 'level_terrain',
    label: 'Level / Flatten Terrain',
    shortLabel: 'Level',
    icon: '📏',
    category: 'terraform',
    faithCost: 6,
    woodCost: 0,
    stoneCost: 0,
    goldCost: 0,
    brushRadius: 1,
    dragLine: false,
    shortcut: '',
    description: 'Grade dragged dry land cleanly to the starting tile elevation for flat railyards, plazas & bridge heads.',
  },
  smooth_slope: {
    id: 'smooth_slope',
    label: 'Smooth Hillside Slopes',
    shortLabel: 'Smooth',
    icon: '〰️',
    category: 'terraform',
    faithCost: 6,
    woodCost: 0,
    stoneCost: 0,
    goldCost: 0,
    brushRadius: 1,
    dragLine: false,
    shortcut: '',
    description: 'Ease jagged 2-step cliffs into road-friendly 1-step terraces using weighted neighbor elevation averaging.',
  },
  carve_river: {
    id: 'carve_river',
    label: 'Carve River Channel',
    shortLabel: 'River',
    icon: '🏞️',
    category: 'terraform',
    faithCost: 10,
    woodCost: 0,
    stoneCost: 0,
    goldCost: 0,
    brushRadius: 0,
    dragLine: true,
    shortcut: '',
    description: 'Drag a winding elevation-0 river channel with automatic sandy/fertile banks and cliff waterfalls.',
  },
  // [feat-worldgen-terraform] Sculpt brushes: width and strength come from the two sliders (sim/terraformBrushes.ts).
  sculpt_river: {
    id: 'sculpt_river',
    label: 'Sculpt River',
    shortLabel: 'Sculpt River',
    icon: '🏞️',
    category: 'terraform',
    faithCost: 10,
    woodCost: 0,
    stoneCost: 0,
    goldCost: 0,
    brushRadius: 0,
    dragLine: true,
    shortcut: '',
    description: 'Drag a river as wide as the brush. Stronger strokes grade steep banks down and dig a deep channel. Buildings and roads are left alone.',
  },
  sculpt_cliff: {
    id: 'sculpt_cliff',
    label: 'Sculpt Cliff',
    shortLabel: 'Cliff',
    icon: '🧗',
    category: 'terraform',
    faithCost: 12,
    woodCost: 0,
    stoneCost: 0,
    goldCost: 0,
    brushRadius: 0,
    dragLine: true,
    shortcut: '',
    description: 'Raise a sheer ledge on the left of your drag, or a mesa with one click. Stronger strokes rise higher. Buildings and roads are left alone.',
  },
  sculpt_beach: {
    id: 'sculpt_beach',
    label: 'Sculpt Beach',
    shortLabel: 'Beach+',
    icon: '🏖️',
    category: 'terraform',
    faithCost: 6,
    woodCost: 0,
    stoneCost: 0,
    goldCost: 0,
    brushRadius: 0,
    dragLine: true,
    shortcut: '',
    description: 'Turn the shore into sand: land near water becomes beach and shallows fill in. Stronger strokes reach the whole brush. Buildings and roads are left alone.',
  },
  sculpt_smooth: {
    id: 'sculpt_smooth',
    label: 'Sculpt Smooth',
    shortLabel: 'Smooth+',
    icon: '〰️',
    category: 'terraform',
    faithCost: 6,
    woodCost: 0,
    stoneCost: 0,
    goldCost: 0,
    brushRadius: 0,
    dragLine: true,
    shortcut: '',
    description: 'Ease steep steps in the ground toward their neighbours without moving the shoreline. Buildings and roads are left alone.',
  },
  // [/feat-worldgen-terraform]
  // [feat-endgame-and-building-packs]
  civ_neighborhood_clinic: {
    id: 'civ_neighborhood_clinic',
    label: 'Neighborhood Clinic',
    shortLabel: 'Clinic',
    icon: '🩺',
    category: 'decree',
    faithCost: 0,
    woodCost: 6,
    stoneCost: 8,
    goldCost: 6,
    brushRadius: 0,
    dragLine: false,
    shortcut: '',
    description: '1×1 affordable local health clinic (Age I+, r=7) serving 450 residents and responding to early medical calls.',
  },
  civ_medical_research_center: {
    id: 'civ_medical_research_center',
    label: 'Medical Research Center',
    shortLabel: 'Med Research',
    icon: '🧬',
    category: 'decree',
    faithCost: 0,
    woodCost: 20,
    stoneCost: 34,
    goldCost: 95,
    brushRadius: 0,
    dragLine: false,
    shortcut: '',
    description: '2×2 flagship Age III medical trauma & research center serving 2,600 residents and generating Lore.',
  },
  civ_emergency_ops_center: {
    id: 'civ_emergency_ops_center',
    label: 'Emergency Ops & Shelter',
    shortLabel: 'Emergency Ops',
    icon: '🚨',
    category: 'decree',
    faithCost: 0,
    woodCost: 16,
    stoneCost: 28,
    goldCost: 70,
    brushRadius: 0,
    dragLine: false,
    shortcut: '',
    description: '2×2 Age II+ disaster command & shelter reducing earthquake, hurricane, blizzard, and heatwave damage.',
  },
  civ_fire_aviation_base: {
    id: 'civ_fire_aviation_base',
    label: 'Fire Aviation Base',
    shortLabel: 'Fire Aviation',
    icon: '🚁',
    category: 'decree',
    faithCost: 0,
    woodCost: 18,
    stoneCost: 30,
    goldCost: 90,
    brushRadius: 0,
    dragLine: false,
    shortcut: '',
    description: '2×2 Age III aerial firefighting base (r=20) serving 3,800 residents with rapid citywide fire suppression.',
  },
  civ_police_hq: {
    id: 'civ_police_hq',
    label: 'Police HQ',
    shortLabel: 'Police HQ',
    icon: '🛡️',
    category: 'decree',
    faithCost: 0,
    woodCost: 16,
    stoneCost: 26,
    goldCost: 68,
    brushRadius: 0,
    dragLine: false,
    shortcut: '',
    description: '2×2 Age II+ Police Headquarters (r=18) serving 3,200 residents and safeguarding large civic events.',
  },
  civ_ski_resort: {
    id: 'civ_ski_resort',
    label: 'Ski Resort & Chalet',
    shortLabel: 'Ski Resort',
    icon: '🎿',
    category: 'decree',
    faithCost: 0,
    woodCost: 24,
    stoneCost: 20,
    goldCost: 65,
    brushRadius: 0,
    dragLine: false,
    shortcut: '',
    description: '2×2 Age II+ alpine chalet (2× Winter tourism): thrives on elevation and beside Gondola Stations.',
  },
  civ_thermal_spa: {
    id: 'civ_thermal_spa',
    label: 'Thermal Hot Springs',
    shortLabel: 'Thermal Spa',
    icon: '♨️',
    category: 'decree',
    faithCost: 0,
    woodCost: 14,
    stoneCost: 18,
    goldCost: 42,
    brushRadius: 0,
    dragLine: false,
    shortcut: '',
    description: '2×2 geothermal mountain spa (Age I+): boosts health, Winter visitors, and hillside desirability.',
  },
  civ_hilltop_observatory: {
    id: 'civ_hilltop_observatory',
    label: 'Hilltop Observatory',
    shortLabel: 'Observatory',
    icon: '🔭',
    category: 'decree',
    faithCost: 0,
    woodCost: 14,
    stoneCost: 24,
    goldCost: 58,
    brushRadius: 0,
    dragLine: false,
    shortcut: '',
    description: '2×2 Age II+ Observatory & Planetarium: higher terrain elevation yields extra Lore, Education & stargazing tourism.',
  },
  civ_broadcast_tower: {
    id: 'civ_broadcast_tower',
    label: 'Broadcast Tower',
    shortLabel: 'Broadcast',
    icon: '📡',
    category: 'decree',
    faithCost: 0,
    woodCost: 8,
    stoneCost: 14,
    goldCost: 34,
    brushRadius: 0,
    dragLine: false,
    shortcut: '',
    description: '1×1 Age II+ Radio & TV Tower boosting Mayor approval, election campaign reach, and disaster warnings.',
  },
  civ_embassy: {
    id: 'civ_embassy',
    label: 'Embassy & Consulate',
    shortLabel: 'Embassy',
    icon: '🏛️',
    category: 'decree',
    faithCost: 0,
    woodCost: 14,
    stoneCost: 24,
    goldCost: 60,
    brushRadius: 0,
    dragLine: false,
    shortcut: '',
    description: '2×2 Age II+ Embassy lifting rival trade, Climate Accords, faster Envoy/Relic Swaps, and Megaproject output.',
  },
  civ_convention_center: {
    id: 'civ_convention_center',
    label: 'Convention & Expo Center',
    shortLabel: 'Convention Ctr',
    icon: '🎪',
    category: 'decree',
    faithCost: 0,
    woodCost: 24,
    stoneCost: 36,
    goldCost: 110,
    brushRadius: 0,
    dragLine: false,
    shortcut: '',
    description: "2×2 Age III Expo Center driving business tourism, Business Park & Hotel synergy, and World's Fair readiness.",
  },
  civ_vineyard: {
    id: 'civ_vineyard',
    label: 'Vineyard & Winery',
    shortLabel: 'Vineyard',
    icon: '🍇',
    category: 'decree',
    faithCost: 0,
    woodCost: 10,
    stoneCost: 4,
    goldCost: 12,
    brushRadius: 0,
    dragLine: false,
    shortcut: '',
    description: '1×1 scenic Vineyard & Winery producing food, Gold, craft vintages, and rural tourism appeal.',
  },
  civ_orchard: {
    id: 'civ_orchard',
    label: 'Orchard Grove',
    shortLabel: 'Orchard',
    icon: '🍎',
    category: 'decree',
    faithCost: 0,
    woodCost: 8,
    stoneCost: 2,
    goldCost: 8,
    brushRadius: 0,
    dragLine: false,
    shortcut: '',
    description: '1×1 Orchard producing fresh fruit, absorbing carbon, and raising countryside land value.',
  },
  civ_fishery_cannery: {
    id: 'civ_fishery_cannery',
    label: 'Fishery & Cannery',
    shortLabel: 'Fishery',
    icon: '🐟',
    category: 'decree',
    faithCost: 0,
    woodCost: 12,
    stoneCost: 8,
    goldCost: 16,
    brushRadius: 0,
    dragLine: false,
    shortcut: '',
    description: '1×1 coastal Fishery & Cannery harvesting nearby fish shoals into food, Gold, and preserved seafood.',
  },
  civ_vertical_farm: {
    id: 'civ_vertical_farm',
    label: 'Vertical Hydroponic Farm',
    shortLabel: 'Vertical Farm',
    icon: '🌱',
    category: 'decree',
    faithCost: 0,
    woodCost: 16,
    stoneCost: 28,
    goldCost: 85,
    brushRadius: 0,
    dragLine: false,
    shortcut: '',
    description: '2×2 Age III high-yield urban hydroponic tower producing abundant food with zero smog.',
  },
  civ_desalination_plant: {
    id: 'civ_desalination_plant',
    label: 'Desalination Plant',
    shortLabel: 'Desalination',
    icon: '💧',
    category: 'decree',
    faithCost: 0,
    woodCost: 16,
    stoneCost: 34,
    goldCost: 95,
    brushRadius: 0,
    dragLine: false,
    shortcut: '',
    description: '2×2 Age III coastal Desalination Plant serving 11,000 residents with contamination-immune water.',
  },
  civ_tidal_surge_barrier: {
    id: 'civ_tidal_surge_barrier',
    label: 'Tidal Surge Barrier',
    shortLabel: 'Surge Barrier',
    icon: '🚧',
    category: 'decree',
    faithCost: 0,
    woodCost: 10,
    stoneCost: 28,
    goldCost: 55,
    brushRadius: 0,
    dragLine: false,
    shortcut: '',
    description: '1×1 Age III heavy coastal hydraulic gate (r=10) shielding lowlands against Wave 3 storm surges & king tides.',
  },
  civ_fusion_reactor: {
    id: 'civ_fusion_reactor',
    label: 'Fusion Reactor',
    shortLabel: 'Fusion 3×3',
    icon: '⚛️',
    category: 'decree',
    faithCost: 0,
    woodCost: 30,
    stoneCost: 85,
    goldCost: 420,
    brushRadius: 0,
    dragLine: false,
    shortcut: '',
    description: '3×3 Age III Fusion Reactor delivering 4,800 MW of clean, zero-carbon, meltdown-free endgame power.',
  },
  civ_cinema: {
    id: 'civ_cinema',
    label: 'Cinema Multiplex',
    shortLabel: 'Cinema',
    icon: '🎬',
    category: 'decree',
    faithCost: 0,
    woodCost: 10,
    stoneCost: 12,
    goldCost: 22,
    brushRadius: 0,
    dragLine: false,
    shortcut: '',
    description: '1×1 Age II+ Cinema Multiplex lifting happiness, evening commerce, and neighborhood appeal.',
  },
  civ_aquatics_center: {
    id: 'civ_aquatics_center',
    label: 'Aquatics & Rec Center',
    shortLabel: 'Aquatics Ctr',
    icon: '🏊',
    category: 'decree',
    faithCost: 0,
    woodCost: 16,
    stoneCost: 22,
    goldCost: 52,
    brushRadius: 0,
    dragLine: false,
    shortcut: '',
    description: '2×2 Age II+ Aquatics & Recreation Center boosting health, happiness, and City Games readiness.',
  },
  civ_public_bathhouse: {
    id: 'civ_public_bathhouse',
    label: 'Public Bathhouse & Spa',
    shortLabel: 'Bathhouse',
    icon: '🛁',
    category: 'decree',
    faithCost: 0,
    woodCost: 8,
    stoneCost: 12,
    goldCost: 16,
    brushRadius: 0,
    dragLine: false,
    shortcut: '',
    description: '1×1 civic bathhouse evolving across all 3 Ages, raising local health, happiness, and land value.',
  },
  civ_botanical_conservatory: {
    id: 'civ_botanical_conservatory',
    label: 'Conservatory & Market Hall',
    shortLabel: 'Conservatory',
    icon: '🌺',
    category: 'decree',
    faithCost: 0,
    woodCost: 16,
    stoneCost: 20,
    goldCost: 48,
    brushRadius: 0,
    dragLine: false,
    shortcut: '',
    description: '2×2 Age II+ Botanical Conservatory & Farmers Hall scrubbing carbon, lifting food comfort, and attracting visitors.',
  },
  // [/feat-endgame-and-building-packs]
  // [feat-treasury-sinks]
  civ_sovereign_monument: {
    id: 'civ_sovereign_monument',
    label: 'Decree: Sovereign Monument',
    shortLabel: 'Monument',
    icon: '🏛️',
    category: 'decree',
    faithCost: 0,
    woodCost: 180,
    stoneCost: 360,
    goldCost: 12000,
    brushRadius: 0,
    dragLine: false,
    shortcut: '',
    description:
      '3×3 Age III Sovereign Monument (12,000🪙, 360 Stone, 180 Wood): tiered marble sanctuary & gilded spire projecting city-wide prestige, tourism, and +34 Land Value (r=14).',
  },
  // [/feat-treasury-sinks]
  // [feat-phase3-buildings]
  civ_fishing_wharf: {
    id: 'civ_fishing_wharf',
    label: 'Build Fishing Wharf',
    shortLabel: 'Wharf',
    icon: '🎣',
    category: 'decree',
    faithCost: 0,
    woodCost: 16,
    stoneCost: 6,
    goldCost: 8,
    brushRadius: 0,
    dragLine: false,
    shortcut: '',
    description:
      '1×1 Age I+ coastal timber fishing wharf & boathouse: produces steady Food and supports the coastal fishing fleet.',
  },
  civ_cannery: {
    id: 'civ_cannery',
    label: 'Build Waterfront Cannery',
    shortLabel: 'Cannery',
    icon: '🥫',
    category: 'decree',
    faithCost: 0,
    woodCost: 24,
    stoneCost: 30,
    goldCost: 36,
    brushRadius: 0,
    dragLine: false,
    shortcut: '',
    description:
      '2×2 Age II+ brick & sawtooth-roof cannery: preserves fish and harvests into Food & trade Gold, amplifying nearby Fishing Wharves.',
  },
  civ_commemorative_plaza: {
    id: 'civ_commemorative_plaza',
    label: 'Decree: Commemorative Plaza',
    shortLabel: 'Expo Plaza',
    icon: '🌐',
    category: 'decree',
    faithCost: 0,
    woodCost: 20,
    stoneCost: 48,
    goldCost: 60,
    brushRadius: 0,
    dragLine: false,
    shortcut: '',
    description:
      '2×2 Age II+ permanent World Expo / Summer Games ceremonial plaza with bronze globe monument, fountain & banner pylons (+24 Land Value r=8).',
  },
  // [/feat-phase3-buildings]
  // [feat-hydro-dam]
  civ_hydro_dam: {
    id: 'civ_hydro_dam',
    label: 'Decree: Hydroelectric Dam',
    shortLabel: 'Hydro Dam',
    icon: '🏞️',
    category: 'decree',
    faithCost: 0,
    woodCost: 18,
    stoneCost: 70,
    goldCost: 160,
    brushRadius: 0,
    dragLine: false,
    shortcut: '',
    description:
      '2×2 upland concrete arch-gravity hydroelectric dam (Age II+): impounds an upstream valley reservoir and generates high-output zero-carbon MW scaled by head and reservoir volume.',
  },
  // [/feat-hydro-dam]
};

export interface DepartmentBudgetDef {
  id: DepartmentBudgetId;
  label: string;
  icon: string;
  summary: string;
}

export const DEPARTMENT_BUDGET_DEFS: readonly DepartmentBudgetDef[] = [
  {
    id: 'roadsTransit',
    label: 'Roads & Transit',
    icon: '🚌',
    summary: 'Scales street capacity, transit coverage radius & road maintenance (50%–150%).',
  },
  {
    id: 'firePolice',
    label: 'Fire & Safety',
    icon: '🚒',
    summary: 'Scales Fire Station & Police Precinct protection radius and crime/fire suppression (50%–150%).',
  },
  {
    id: 'educationHealth',
    label: 'Schools & Health',
    icon: '🎓',
    summary: 'Scales School/University education reach, Hospital clinic aura & civic health (50%–150%).',
  },
  {
    id: 'utilities',
    label: 'Water & Power',
    icon: '⚡',
    summary: 'Scales Power Works output, Recycling waste scrubbing & Aqueduct/Water Main upkeep (50%–150%).',
  },
];

export function createDefaultBudget(): DepartmentBudget {
  return {
    roadsTransit: 100,
    firePolice: 100,
    educationHealth: 100,
    utilities: 100,
  };
}

export function getDepartmentBudgetMult(
  civ: Pick<Civilization, 'budget'> | undefined,
  dept: DepartmentBudgetId,
  /** [review-fix] The one service asking (police vs fire, education vs health); omitted = both sliders averaged. */
  service?: ServiceFundingId
): number {
  const rawPct = civ?.budget?.[dept];
  const pct = typeof rawPct === 'number' && Number.isFinite(rawPct) ? rawPct : 100;
  // [feat-budget-emergency]
  // Per-service funding sliders (sim/budget.ts) scale the department on top; a civ without sliders is unchanged.
  const fundMult = serviceFundingDeptMult(civ as Pick<Civilization, 'serviceFunding'> | undefined, dept, service);
  if (fundMult !== 1) return Math.max(0.25, Math.min(1.75, Math.max(0.5, Math.min(1.5, pct / 100)) * fundMult));
  // [/feat-budget-emergency]
  return Math.max(0.5, Math.min(1.5, pct / 100));
}

/** Reach a paid service Upgrade adds per level above 1 (serviceCapacity.ts): Lv2 = 1.25x, Lv3 = 1.5x, Lv4 = 1.75x. */
export const SERVICE_RADIUS_GROWTH_PER_LEVEL = 0.25;

/** Reference base footprint area for lot-scaling ratios (fixed multi-tile base area, 4 for 2x2-minimum complexes, 2 for 2x1 freight depots, else 1). */
export function lotBaseArea(st: StructureType): number {
  const fixed = getFixedMultiTileDims(st);
  if (fixed) return Math.max(1, fixed.w * fixed.h);
  if (isMultiTile2x2(st)) return 4;
  if (st === 'freight_depot') return 2;
  return 1;
}

export function lotAreaRatio(st: StructureType, w = 1, h = 1): number {
  const area = Math.max(1, Math.round(w)) * Math.max(1, Math.round(h));
  return Math.max(1, area / lotBaseArea(st));
}

/**
 * Capacity / throughput multiplier for a multi-tile civic, utility, or transit complex (`w x h`).
 * Scales generously relative to placement cost (`1 + (r - 1) * 0.85`), e.g. 2x2 = 3.55x, 3x3 = 7.80x, 4x4 = 13.75x.
 */
export function lotCapacityMult(st: StructureType, w = 1, h = 1): number {
  const r = lotAreaRatio(st, w, h);
  return r <= 1 ? 1 : 1 + (r - 1) * 0.85;
}

/**
 * Coverage / catchment radius multiplier for a multi-tile civic, utility, or transit complex (`w x h`).
 * 1x1 = 1.00x, 2x2 = 1.24x, 3x3 = 1.48x, 4x4 = 1.72x.
 */
export function lotRadiusMult(st: StructureType, w = 1, h = 1): number {
  const r = lotAreaRatio(st, w, h);
  return r <= 1 ? 1 : 1 + 0.24 * (Math.sqrt(r) - 1);
}

/** Squared Euclidean distance from tile `(tx, ty)` to the `[ox..ox+w-1, oy..oy+h-1]` multi-tile footprint. */
export function distSqToFootprint(
  tx: number,
  ty: number,
  ox: number,
  oy: number,
  w = 1,
  h = 1
): number {
  const x1 = ox + Math.max(1, w) - 1;
  const y1 = oy + Math.max(1, h) - 1;
  const dx = tx < ox ? ox - tx : tx > x1 ? tx - x1 : 0;
  const dy = ty < oy ? oy - ty : ty > y1 ? ty - y1 : 0;
  return dx * dx + dy * dy;
}

export function withinFootprintRadius(
  tx: number,
  ty: number,
  ox: number,
  oy: number,
  w: number,
  h: number,
  r: number
): boolean {
  return distSqToFootprint(tx, ty, ox, oy, w, h) <= r * r;
}

export function getStructureServiceRadius(
  st: StructureType,
  civ?: Pick<Civilization, 'budget'>,
  level: number = 1,
  lotW: number = 1,
  lotH: number = 1
): number | null {
  const lv = Math.max(1, Math.min(MAX_UPGRADE_LEVEL, Math.round(level || 1)));
  const grow = 1 + SERVICE_RADIUS_GROWTH_PER_LEVEL * (lv - 1);
  const transitGrow = 1 + 0.18 * (lv - 1);
  const rMult = lotRadiusMult(st, lotW, lotH);
  const transitDept = getDepartmentBudgetMult(civ, 'roadsTransit');
  switch (st) {
    case 'hospital': // [review-fix] own slider
      return Math.max(6, Math.round(10 * getDepartmentBudgetMult(civ, 'educationHealth', 'health') * grow * rMult));
    case 'neighborhood_clinic':
      return Math.max(5, Math.round(7 * getDepartmentBudgetMult(civ, 'educationHealth', 'health') * grow * rMult));
    case 'medical_research_center':
      return Math.max(10, Math.round(15 * getDepartmentBudgetMult(civ, 'educationHealth', 'health') * grow * rMult));
    case 'emergency_ops_center':
      return Math.max(10, Math.round(16 * getDepartmentBudgetMult(civ, 'firePolice') * grow * rMult));
    case 'fire_aviation_base':
      return Math.max(12, Math.round(20 * getDepartmentBudgetMult(civ, 'firePolice', 'fire') * grow * rMult));
    case 'police_hq':
      return Math.max(11, Math.round(18 * getDepartmentBudgetMult(civ, 'firePolice', 'police') * grow * rMult));
    case 'cemetery':
      return Math.max(8, Math.round(12 * getDepartmentBudgetMult(civ, 'educationHealth', 'health') * grow * rMult));
    case 'crematorium':
      return Math.max(8, Math.round(14 * getDepartmentBudgetMult(civ, 'educationHealth', 'health') * grow * rMult));
    case 'homeless_shelter':
      return Math.max(7, Math.round(11 * getDepartmentBudgetMult(civ, 'educationHealth', 'health') * grow * rMult));
    case 'fire_station': // [review-fix] own slider
      return Math.max(6, Math.round(12 * getDepartmentBudgetMult(civ, 'firePolice', 'fire') * grow * rMult));
    case 'police_station':
    case 'courthouse':
    case 'citadel': // [review-fix] own slider
      return Math.max(6, Math.round(12 * getDepartmentBudgetMult(civ, 'firePolice', 'police') * grow * rMult));
    case 'school': // [review-fix] own slider
      return Math.max(6, Math.round(10 * getDepartmentBudgetMult(civ, 'educationHealth', 'education') * grow * rMult));
    case 'high_school': // [review-fix] own slider
      return Math.max(8, Math.round(14 * getDepartmentBudgetMult(civ, 'educationHealth', 'education') * grow * rMult));
    case 'academy': // [review-fix] own slider
      return Math.max(8, Math.round(13 * getDepartmentBudgetMult(civ, 'educationHealth', 'education') * grow * rMult));
    case 'library': // [review-fix] own slider
      return Math.max(8, Math.round(14 * getDepartmentBudgetMult(civ, 'educationHealth', 'education') * grow * rMult));
    case 'science_hall': // [review-fix] own slider
      return Math.max(9, Math.round(15 * getDepartmentBudgetMult(civ, 'educationHealth', 'education') * grow * rMult));
    case 'lecture_hall': // [review-fix] own slider
      return Math.max(8, Math.round(14 * getDepartmentBudgetMult(civ, 'educationHealth', 'education') * grow * rMult));
    case 'campus_dorm':
      return Math.max(5, Math.round(8 * rMult));
    case 'student_union':
      return Math.max(5, Math.round(7 * rMult));
    case 'campus_chapel':
      return Math.max(5, Math.round(7 * rMult));
    case 'campus_quad':
      return Math.max(4, Math.round(5 * rMult));
    case 'campus_field':
      return Math.max(5, Math.round(6 * rMult));
    case 'university': // [review-fix] own slider
      return Math.max(11, Math.round(18 * getDepartmentBudgetMult(civ, 'educationHealth', 'education') * grow * rMult));
    case 'park':
      return Math.max(3, Math.round(3 * rMult));
    case 'shrine':
    case 'post_office':
      return Math.max(4, Math.round(4 * rMult));
    case 'war_memorial': // [feat-war-economy] reach of its happiness (sim/war/warMemorial.ts); fixed, not funded
      return WAR_MEMORIAL_RADIUS;
    case 'amphitheater':
      return Math.max(5, Math.round(5 * rMult));
    case 'mage_tower':
      return Math.max(8, Math.round(8 * rMult));
    case 'mayors_manor':
      return Math.max(7, Math.round(7 * rMult));
    case 'mayors_statue':
      return Math.max(5, Math.round(5 * rMult));
    case 'sovereign_monument':
      return Math.max(12, Math.round(SOVEREIGN_MONUMENT_RADIUS * rMult));
    case 'commemorative_plaza':
      return Math.max(7, Math.round(8 * rMult));
    case 'hydro_dam':
      return Math.max(6, Math.round(7 * rMult));
    case 'stadium':
    case 'arena':
      return Math.max(8, Math.round(8 * rMult));
    case 'opera_house':
      return Math.max(10, Math.round(10 * rMult));
    case 'botanical_dome':
      return Math.max(9, Math.round(9 * rMult));
    case 'botanical_conservatory':
      return Math.max(7, Math.round(7 * rMult));
    case 'aquatics_center':
      return Math.max(7, Math.round(7 * rMult));
    case 'ski_resort':
    case 'thermal_spa':
    case 'hilltop_observatory':
    case 'embassy':
    case 'convention_center':
      return Math.max(6, Math.round(6 * rMult));
    case 'broadcast_tower':
      return Math.max(12, Math.round(14 * rMult));
    case 'tidal_surge_barrier':
      return 10;
    case 'cinema':
    case 'public_bathhouse':
      return Math.max(4, Math.round(4 * rMult));
    case 'metro_station':
    case 'train_station':
      return Math.max(6, Math.round(6 * transitDept * transitGrow * rMult));
    case 'grand_central':
      return Math.max(8, Math.round(8 * transitDept * transitGrow * rMult));
    case 'grand_central_hall':
      return Math.max(10, Math.round(10 * transitDept * transitGrow * rMult));
    case 'gondola_station':
    case 'funicular_station':
      return Math.max(5, Math.round(5 * transitDept * transitGrow * rMult));
    case 'bike_share_dock':
      return Math.max(6, Math.round(6 * transitGrow * rMult));
    case 'transit_depot':
      return Math.max(4, Math.round(4 * transitDept * transitGrow * rMult));
    case 'ferry_terminal':
      return Math.max(5, Math.round(5 * transitDept * transitGrow * rMult));
    case 'parking_garage':
      return Math.max(4, Math.round(4 * transitGrow * rMult));
    case 'freight_depot':
      return Math.max(6, Math.round(6 * transitGrow * rMult));
    case 'airdock':
      return Math.max(5, Math.round(5 * transitDept * transitGrow * rMult));
    case 'spaceport':
      return Math.max(7, Math.round(7 * rMult));
    case 'watchtower':
      return Number((6.5 * rMult).toFixed(1));
    default:
      return null;
  }
}

export interface DeityAspectDef {
  id: DeityAspectId;
  name: string;
  title: string;
  icon: string;
  color: string;
  favoredWonder: MegaWonderId;
  summary: string;
  perks: [string, string, string];
}

export const DEITY_ASPECT_ORDER: readonly DeityAspectId[] = [
  'sun_architect',
  'ocean_sovereign',
  'forge_titan',
  'verdant_shepherd',
];

export const DEITY_ASPECT_DEFS: Record<DeityAspectId, DeityAspectDef> = {
  sun_architect: {
    id: 'sun_architect',
    name: 'Sun Architect',
    title: 'Keeper of Dawn & Monuments',
    icon: '☀️',
    color: '#f59e0b',
    favoredWonder: 'solar_colossus',
    summary: 'Accelerates Faith generation, Knowledge research, and rapid monument construction.',
    perks: [
      'Tier I: +15% Faith, +12% Knowledge, +15% Build Speed & -20% Solar Colossus cost',
      'Tier II: +23% Faith, +18% Knowledge & +20% Build Speed',
      'Tier III: +31% Faith, +24% Knowledge & +25% Build Speed',
    ],
  },
  ocean_sovereign: {
    id: 'ocean_sovereign',
    name: 'Ocean Sovereign',
    title: 'Lord of Tides & Maritime Trade',
    icon: '🔱',
    color: '#38bdf8',
    favoredWonder: 'poseidon_harbor',
    summary: 'Supercharges Cargo Seaport exports, Ferry transit speed, and coastal civic vitality.',
    perks: [
      'Tier I: +22% Seaport Export Gold, +25% Ferry Speed, +3 Civic Health & -20% Poseidon Grand Harbor cost',
      'Tier II: +32% Seaport Export Gold, +35% Ferry Speed & +4 Civic Health',
      'Tier III: +42% Seaport Export Gold, +45% Ferry Speed & +5 Civic Health',
    ],
  },
  forge_titan: {
    id: 'forge_titan',
    name: 'Forge Titan',
    title: 'Master of Industry & Bastions',
    icon: '⚒️',
    color: '#fb7185',
    favoredWonder: 'titan_foundry',
    summary: 'Boosts industrial Goods production, fortification resilience, and martial prowess.',
    perks: [
      'Tier I: +16% Goods Output, +15% Fort HP, +12% Combat Attack & -20% Titan Forge-Pantheon cost',
      'Tier II: +24% Goods Output, +23% Fort HP & +18% Combat Attack',
      'Tier III: +32% Goods Output, +31% Fort HP & +24% Combat Attack',
    ],
  },
  verdant_shepherd: {
    id: 'verdant_shepherd',
    name: 'Verdant Shepherd',
    title: 'Guardian of Harvests & Clean Skies',
    icon: '🌿',
    color: '#34d399',
    favoredWonder: 'world_tree_sanctum',
    summary: 'Multiplies farm harvests, eases the harm smog does to health, and elevates population growth & Health.',
    perks: [
      'Tier I: +18% Harvest, +14% Pop Growth, smog harms health 20% less, +6 Civic Health & -20% World-Tree Sanctum cost',
      'Tier II: +26% Harvest, +20% Pop Growth, smog harms health 26% less & +8 Civic Health',
      'Tier III: +34% Harvest, +26% Pop Growth, smog harms health 31% less & +10 Civic Health',
    ],
  },
};

export function getLandmarkUnlockStatus(
  state: Pick<WorldContext, 'tiles' | 'transitLines' | 'infiniteMana'>,
  civ: Civilization,
  st: StructureType
): { unlocked: boolean; reason: string } {
  if (state.infiniteMana) {
    return { unlocked: true, reason: 'Unlocked (Infinite Mana Sandbox)' };
  }
  if (st === 'mayors_manor') {
    const ok = civ.era >= 2 && civ.population >= 80;
    return {
      unlocked: ok,
      reason: ok
        ? 'Milestone Met: Population ≥ 80 & Age II+'
        : `Requires Age II+ and 80+ Population (now ${civ.population}/80)`,
    };
  }
  if (st === 'mayors_statue') {
    const wins = Number.isFinite(civ.electionsWon) ? Math.max(0, Math.floor(civ.electionsWon!)) : 0;
    const app = Number.isFinite(civ.mayorApproval) ? Math.round(civ.mayorApproval!) : 65;
    const ok = wins >= 1 || app >= 75;
    return {
      unlocked: ok,
      reason: ok
        ? wins >= 1
          ? `Election Reward Met: ${wins} Election Won`
          : `Approval Reward Met: ${app}% Mayor Approval (≥ 75%)`
        : `Requires 75%+ Mayor Approval (now ${app}%) or 1 Election Won`,
    };
  }
  if (st === 'grand_central') {
    const lines = state.transitLines.filter((l) => l.civId === civ.id).length;
    const ok = civ.era >= 2 && lines >= 2;
    return {
      unlocked: ok,
      reason: ok
        ? `Milestone Met: ${lines} Active Transit Lines`
        : `Requires Age II+ and 2+ Active Transit Lines (now ${lines}/2)`,
    };
  }
  if (st === 'stock_exchange') {
    let finCount = 0;
    for (const row of state.tiles) {
      for (const t of row) {
        if (
          t.ownerCivId === civ.id &&
          t.buildProgress >= 100 &&
          isMultiTilePrimary(t) &&
          (t.structure === 'bank' ||
            t.structure === 'office_tower' ||
            t.structure === 'business_park' ||
            t.structure === 'data_center' ||
            t.structure === 'emporium' ||
            t.structure === 'department_store')
        ) {
          finCount++;
        }
      }
    }
    const ok = civ.era >= 2 && (civ.gold >= 220 || finCount >= 4);
    return {
      unlocked: ok,
      reason: ok
        ? 'Milestone Met: Thriving Financial Sector'
        : `Requires Age II+ and either 220🪙 Treasury or 4+ Banks/Offices (now ${finCount}/4)`,
    };
  }
  if (st === 'spaceport') {
    const ok = civ.era >= 3;
    return {
      unlocked: ok,
      reason: ok ? 'Milestone Met: Age III Metropolis' : 'Requires Age III: Metropolis',
    };
  }
  return { unlocked: true, reason: '' };
}

export interface OverlayDef {
  id: OverlayMode;
  label: string;
  shortcut: string;
  lowLabel: string;
  highLabel: string;
  gradient: string;
}

export const OVERLAY_DEFS: OverlayDef[] = [
  {
    id: 'none',
    label: 'Normal',
    shortcut: '0',
    lowLabel: '',
    highLabel: '',
    gradient: '',
  },
  {
    id: 'realms',
    label: 'Realms',
    shortcut: '1',
    lowLabel: 'Wilds',
    highLabel: 'Claimed',
    gradient: 'linear-gradient(90deg, #f59e0b, #38bdf8, #34d399)',
  },
  {
    id: 'zoning',
    label: 'Zones',
    shortcut: '',
    lowLabel: 'Res / Com / Ind (I)',
    highLabel: 'High Density (III)',
    gradient: 'linear-gradient(90deg, #22c55e, #38bdf8, #f59e0b)',
  },
  {
    id: 'fertility',
    label: 'Fertility',
    shortcut: '2',
    lowLabel: 'Barren',
    highLabel: 'Lush',
    gradient: 'linear-gradient(90deg, #78350f, #eab308, #22c55e)',
  },
  {
    id: 'resources',
    label: 'Resources',
    shortcut: '3',
    lowLabel: 'Timber (fish = teal)',
    highLabel: 'Gold/Stone (coal, oil = dark)',
    gradient: 'linear-gradient(90deg, #15803d, #94a3b8, #facc15)',
  },
  {
    id: 'faith',
    label: 'Blessings',
    shortcut: '4',
    lowLabel: 'Secular',
    highLabel: 'Sacred Aura',
    gradient: 'linear-gradient(90deg, #1e293b, #38bdf8, #fef08a)',
  },
  {
    id: 'threats',
    label: 'Threats',
    shortcut: '5',
    lowLabel: 'Calm',
    highLabel: 'Lava/Fire',
    gradient: 'linear-gradient(90deg, #0f766e, #f97316, #ef4444)',
  },
  {
    id: 'civic',
    label: 'Civic',
    shortcut: '6',
    lowLabel: 'Plague/Dry',
    highLabel: 'Irrigated',
    gradient: 'linear-gradient(90deg, #991b1b, #0ea5e9, #34d399)',
  },
  {
    id: 'trade',
    label: 'Trade',
    shortcut: '7',
    lowLabel: 'Local',
    highLabel: 'Imperial Web',
    gradient: 'linear-gradient(90deg, #64748b, #f59e0b, #a855f7)',
  },
  {
    id: 'traffic',
    label: 'Traffic',
    shortcut: '',
    lowLabel: 'Clear Street',
    highLabel: 'Heavy / Gridlock',
    gradient: 'linear-gradient(90deg, #22c55e, #eab308, #ef4444)',
  },
  {
    id: 'land_value',
    label: 'Land Val',
    shortcut: '',
    lowLabel: 'Low value',
    highLabel: 'Prime District',
    gradient: 'linear-gradient(90deg, #ad4d0f 0%, #c29438 38%, #29bdf5 62%, #a84dfa 100%)',
  },
  {
    id: 'utilities',
    label: 'Utilities',
    shortcut: '',
    lowLabel: 'No Road / Dry',
    highLabel: 'Road + Water + Power',
    gradient: 'linear-gradient(90deg, #ef4444, #eab308, #38bdf8, #22c55e)',
  },
  {
    id: 'noise',
    label: 'Noise',
    shortcut: '',
    lowLabel: 'Quiet Park',
    highLabel: 'Highway / Rail Roar',
    gradient: 'linear-gradient(90deg, #22c55e, #f59e0b, #ef4444)',
  },
  {
    id: 'services',
    label: 'Services',
    shortcut: '8',
    lowLabel: 'None · Far (violet)',
    highLabel: 'Full Strength',
    gradient: 'linear-gradient(90deg, #ef4444, #a855f7, #f97316, #eab308, #22c55e)',
  },
  {
    id: 'network_gaps',
    label: 'Gaps',
    shortcut: '',
    lowLabel: 'Dead-end road (amber)',
    highLabel: 'Building with no road (red)',
    gradient: 'linear-gradient(90deg, #f59e0b, #f59e0b 50%, #ef4444 50%, #ef4444)',
  },
  {
    id: 'tourism',
    label: 'Tourism',
    shortcut: '',
    lowLabel: 'Local Street',
    highLabel: 'Peak Sightseeing & Spend',
    gradient: 'linear-gradient(90deg, #0ea5e9, #f59e0b, #ec4899)',
  },
];

export interface MilitaryStanceDef {
  id: MilitaryStance;
  label: string;
  shortLabel: string;
  icon: string;
  summary: string;
}

export const MILITARY_STANCE_DEFS: Record<MilitaryStance, MilitaryStanceDef> = {
  guard: {
    id: 'guard',
    label: 'Guard Realm',
    shortLabel: 'Guard',
    icon: '🛡️',
    summary: 'Station troops at Citadels, Watchtowers, Gates & Barracks to protect borders and intercept monsters.',
  },
  rally: {
    id: 'rally',
    label: 'Hold Rally',
    shortLabel: 'Rally',
    icon: '🚩',
    summary: 'Form a tight defensive battle line around your active Rally Banner.',
  },
  assault: {
    id: 'assault',
    label: 'Siege Assault',
    shortLabel: 'Assault',
    icon: '⚔️',
    summary: 'Offensive war march! All combat regiments actively seek & besiege hostile rival cities and Mythic Bosses.',
  },
};

export interface MusterRoleDef {
  id: MusterRoleChoice;
  label: string;
  shortLabel: string;
  icon: string;
  foodCost: number;
  goldCost: number;
  squadSize: number;
  requiresStructure?: StructureType[];
  summary: string;
}

export const MUSTER_ROLE_ORDER: readonly MusterRoleChoice[] = [
  'auto',
  'soldier',
  'archer',
  'ranger',
  'cavalry',
  'sapper',
  'siege',
  'mage',
  'paladin',
  'warship',
];

export const MUSTER_ROLE_DEFS: Record<MusterRoleChoice, MusterRoleDef> = {
  auto: {
    id: 'auto',
    label: 'Smart Contextual Muster',
    shortLabel: 'Auto',
    icon: '✨',
    foodCost: 16,
    goldCost: 10,
    squadSize: 2,
    summary: 'Automatically trains Warships on water, Siege near Forges, Mages near Sanctums, or Archers & Cavalry.',
  },
  soldier: {
    id: 'soldier',
    label: 'Heavy Infantry Squad',
    shortLabel: 'Infantry',
    icon: '🗡️',
    foodCost: 14,
    goldCost: 8,
    squadSize: 2,
    summary: 'Trains 2 resilient melee Vanguard Soldiers to hold frontlines and storm enemy fortifications.',
  },
  archer: {
    id: 'archer',
    label: 'Longbow / Rifle Volleys',
    shortLabel: 'Archers',
    icon: '🏹',
    foodCost: 14,
    goldCost: 9,
    squadSize: 2,
    summary: 'Trains 2 ranged Archers (+35% range & damage when garrisoned on connected Walls, Gates, Towers, or Citadels).',
  },
  ranger: {
    id: 'ranger',
    label: 'Scout Skirmishers',
    shortLabel: 'Rangers',
    icon: '🎯',
    foodCost: 14,
    goldCost: 10,
    squadSize: 2,
    summary:
      'Trains 2 swift Scout Skirmishers (+35% damage vs Mythic Bosses & Raiders, rapid hill mobility, and rampart garrisoning).',
  },
  cavalry: {
    id: 'cavalry',
    label: 'Swift Lancer / Armor',
    shortLabel: 'Cavalry',
    icon: '🐎',
    foodCost: 18,
    goldCost: 12,
    squadSize: 1,
    summary: 'Trains fast hard-hitting Cavalry/Armor ideal for rapid interception and flanking raids.',
  },
  sapper: {
    id: 'sapper',
    label: 'Combat Engineers & Sappers',
    shortLabel: 'Sappers',
    icon: '🧨',
    foodCost: 15,
    goldCost: 13,
    squadSize: 2,
    requiresStructure: ['forge', 'barracks', 'citadel'],
    summary:
      'Requires Barracks, Forge, or Citadel: trains 2 Combat Sappers dealing 3.5× Wall-Breach explosive damage and repairing friendly forts.',
  },
  siege: {
    id: 'siege',
    label: 'Siege Artillery Battery',
    shortLabel: 'Siege',
    icon: '💣',
    foodCost: 16,
    goldCost: 16,
    squadSize: 1,
    requiresStructure: ['forge', 'citadel'],
    summary: 'Requires War Forge or Star Citadel: heavy long-range engine dealing 2.6× wall-breach & structural siege damage.',
  },
  mage: {
    id: 'mage',
    label: 'Arcane Battle Mage',
    shortLabel: 'Mage',
    icon: '🔮',
    foodCost: 14,
    goldCost: 16,
    squadSize: 1,
    requiresStructure: ['mage_tower'],
    summary: 'Requires Arcane Sanctum: fires piercing arcane bolts, walks connected ramparts, and heals nearby allies.',
  },
  paladin: {
    id: 'paladin',
    label: 'Order Paladin Champion',
    shortLabel: 'Paladin',
    icon: '⚜️',
    foodCost: 20,
    goldCost: 18,
    squadSize: 1,
    requiresStructure: ['shrine', 'citadel', 'wonder'],
    summary:
      'Requires Temple, Citadel, or Wonder: heavy armored champion projecting a Valor Aura (+15% ally attack & +4 HP/s heal within r=3.8).',
  },
  warship: {
    id: 'warship',
    label: 'Naval Warship',
    shortLabel: 'Warship',
    icon: '🚢',
    foodCost: 16,
    goldCost: 14,
    squadSize: 1,
    summary: 'Muster on water or coastal Harbor Dock: patrols sea lanes, blockades enemy ports, and bombards hostile coasts.',
  },
};

const MILITARY_TOOLS: ReadonlySet<ToolId> = new Set<ToolId>([
  'command_units',
  'civ_muster',
  'rally_banner',
  'civ_barracks',
  'civ_defense',
  'civ_citadel',
  'civ_sea_fort',
  'civ_forge',
  'civ_arcane',
  'civ_wall',
  'civ_gate',
]);

export function isMilitaryTool(tool: ToolId): boolean {
  return MILITARY_TOOLS.has(tool);
}

export function isCombatUnitRole(role: UnitRole): boolean {
  return (
    role === 'soldier' ||
    role === 'archer' ||
    role === 'ranger' ||
    role === 'cavalry' ||
    role === 'sapper' ||
    role === 'siege' ||
    role === 'mage' ||
    role === 'paladin' ||
    role === 'warship' ||
    role === 'airship' ||
    role === 'avatar'
  );
}

export function getUnitVeterancyRank(xp = 0): 0 | 1 | 2 {
  if (xp >= 100) return 2;
  if (xp >= 40) return 1;
  return 0;
}

export interface WarRelicDef {
  id: WarRelicId;
  name: string;
  shortName: string;
  icon: string;
  summary: string;
}

export const WAR_RELIC_ORDER: readonly WarRelicId[] = [
  'sunforged_banner',
  'aegis_bulwark',
  'stormcaller_horn',
  'leviathan_sextant',
  'titan_heartstone',
];

export const WAR_RELIC_DEFS: Record<WarRelicId, WarRelicDef> = {
  sunforged_banner: {
    id: 'sunforged_banner',
    name: 'Sunforged Legion Banner',
    shortName: 'Sun Banner',
    icon: '🚩',
    summary: '+18% Attack power to all Chosen Civ land regiments.',
  },
  aegis_bulwark: {
    id: 'aegis_bulwark',
    name: 'Aegis Star-Bulwark',
    shortName: 'Aegis Shield',
    icon: '🛡️',
    summary: '-20% incoming damage to Chosen units and +25% fortification resilience.',
  },
  stormcaller_horn: {
    id: 'stormcaller_horn',
    name: 'Stormcaller Warhorn',
    shortName: 'Stormhorn',
    icon: '📯',
    summary: '+22% march speed and +8 tiles expeditionary supply line reach.',
  },
  leviathan_sextant: {
    id: 'leviathan_sextant',
    name: 'Leviathan Sextant',
    shortName: 'Sextant',
    icon: '🧭',
    summary: '+30% Warship & Sea Fort cannon damage and +25% Sea Trade Gold.',
  },
  titan_heartstone: {
    id: 'titan_heartstone',
    name: 'Titan Heartstone',
    shortName: 'Heartstone',
    icon: '💎',
    summary: '+3.5 HP/s field regeneration, +50% Veterancy XP, and Muster trains ★ Veterans.',
  },
};

export function createInitialWarRelics(): WarRelicState[] {
  return WAR_RELIC_ORDER.map((id) => ({
    id,
    unlocked: false,
    equipped: false,
  }));
}

/** True for ruins left by a building that burned or was destroyed (not world-gen ancient ruins). */
export function isCollapsedRuin(t: { structure: string; ruinKind?: 'collapsed' | 'archaeological_park' }): boolean {
  return t.structure === 'ruins' && t.ruinKind === 'collapsed';
}

/** Player-facing name for a ruins tile. */
export function ruinsLabel(t: { structure: string; ruinKind?: 'collapsed' | 'archaeological_park' }): string {
  if (t.structure === 'ruins' && t.ruinKind === 'archaeological_park') return 'Archaeological Park';
  return isCollapsedRuin(t) ? 'Collapsed Building' : 'Ancient Ruins';
}
