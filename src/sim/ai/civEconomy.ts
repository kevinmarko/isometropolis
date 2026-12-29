/**
 * Economy tallying, resource yields, and shared spatial helpers extracted from civAi.ts.
 * Strict one-way dependency: civAi.ts -> siteScoring.ts -> civEconomy.ts (zero circular imports).
 */
// [feat-budget-emergency]
import { getActiveDisasterModifiers } from '../telegraphedDisasters.ts';
import { evacuationEconomyModifiers } from '../evacuation.ts';
import {
  cemeteryLotCapacity,
} from '../deathcare.ts';
import { tradeRouteGoldFor } from '../diplomacy.ts';
import { getMayorMandateModifiers } from '../mayor.ts';
import { emergentTraitEffects } from '../emergentTraits.ts';
// [/feat-budget-emergency]
import {
  isResidentialServiceTarget,
} from '../serviceCapacity.ts';
import { getCivExtensionTotals, getStationExtensionBonus } from '../serviceExtensions.ts';
import {
  COAL_MINE_YIELD_PER_TICK,
  OIL_DERRICK_YIELD_PER_TICK,
  STRUCTURE_DEFS,
  coalSaleForPolicy,
  oilSaleForPolicy,
  getDepartmentBudgetMult,
  getEffectiveRoadStyle,
  isViaductStation,
  getFixedMultiTileDims,
  getMultiTileSize,
  getStructureZoneCategory,
  hasWaterConduit,
  isMegaWonder,
  isMultiTile,
  isMultiTilePrimary,
  isHighwayTile,
  lotAreaRatio,
  lotCapacityMult,
  eraWeight,
} from '../constants.ts';
import { coalLeftForSale, oilLeftForSale } from '../businessEcosystem.ts';
import {
  CitySystemsReport,
  evaluateCitySystems,
} from '../citySystems.ts';
// [feat-living-waterfronts] computer civs build small nature reserves and seaside leisure fronts (see stepAiLeisureBuild)
// [/feat-living-waterfronts]
import { isAltPowerPlant } from '../utilities/power.ts';
import { computeActiveDealsEffects } from '../deals.ts';
import { getCharterBuffModifiers, getFactionYieldModifiers } from '../factions.ts';
import { getDistrictForTile } from '../districts.ts';
// [feat-district-identity]
import { identityStructureGold } from '../districtIdentity.ts';
// [/feat-district-identity]
import {
  isNightlifeVenue,
  NIGHTLIFE_VENUE_DEFS,
} from '../nightlife.ts';
import {
  computeSeaportExportReport,
  isRoadPassable,
} from '../maritime.ts';
import {
  computeStreetFestivalBonuses,
  getDeityModifiers,
} from '../pantheon.ts';
import {
  evaluateNeighborContracts,
  scanBorderConnections,
} from '../regional.ts';
import { getNightModifiers, getSeasonalModifiers } from '../seasons.ts';
import {
  type RunningCostTally,
  addTileRunningCost,
  addTransitRunningCost,
  emptyRunningCostTally,
  paysRunningCosts,
  runningCostRamp,
  runningCostsNow,
} from '../runningCosts.ts';
import { isBuildingOnFire } from '../incidents.ts';
import { HOME_RENT_SHARE,
  OFFICE_TRADE_PER_RESIDENT,
  factorySalesMult,
  marketRamp,
  shopIncomeMult,
  shopSpending,
  staffedShare,
  wageFactor,
  usesCityMarket,
} from '../cityMarket.ts';
import { getNightOwlCommercialMultiplier } from '../transitEconomics.ts';
import { telecomOutputMultipliers } from '../telecom.ts';
import { getActiveSanctionEffects, getIncomingLeveragedSanctionDrag } from '../envoysAndCharters.ts';
import {
  computeTreasuryPensionDrag,
} from '../workforce.ts';
import {
  Civilization,
  MAP_SIZE,
  RoadStyle,
  StaffingBottleneckStructure,
  StructureType,
  Tile,
  WorldContext,
} from '../../types.ts';
import {
  isVacant,
} from '../vacancy.ts';
import { isWorkingRefinery } from '../mineSites.ts';
import {
  FISH_MIN_CATCH,
  civFishesShoals,
  evaluateFishingChain,
  fishStock,
  isCannery,
  isFishShoal,
  isFishingWharf,
} from '../fishing.ts';
import {
  createEmptyReport,
} from './zoneDemand.ts';


const PHASE4_STRUCTURE_FALLBACKS: Record<
  string,
  { woodCost: number; stoneCost: number; goldCost: number; maxHp: number; minEra: number; territoryRadius: number }
> = {
  fishing_wharf: { woodCost: 18, stoneCost: 8, goldCost: 12, maxHp: 160, minEra: 1, territoryRadius: 3 },
  cannery: { woodCost: 22, stoneCost: 16, goldCost: 30, maxHp: 180, minEra: 2, territoryRadius: 3 },
};

export function getStructureDefSafe(kind: StructureType): {
  woodCost: number;
  stoneCost: number;
  goldCost: number;
  maxHp: number;
  minEra: number;
  territoryRadius: number;
} {
  return STRUCTURE_DEFS[kind] ?? PHASE4_STRUCTURE_FALLBACKS[kind] ?? {
    woodCost: 16,
    stoneCost: 8,
    goldCost: 10,
    maxHp: 140,
    minEra: 1,
    territoryRadius: 3,
  };
}

export function inBounds(x: number, y: number): boolean {
  return x >= 0 && y >= 0 && x < MAP_SIZE && y < MAP_SIZE;
}

export function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}


export function hasRoadNearby(ctx: WorldContext, x: number, y: number, radius = 2): boolean {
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
        isRoadPassable(t) ||
        t.structure === 'town_hall' ||
        t.structure === 'pedestrian_street' ||
        t.structure === 'transit_depot' ||
        t.structure === 'metro_station'
      ) {
        return true;
      }
    }
  }
  return false;
}

export function countOrthogonalBuildings(ctx: WorldContext, x: number, y: number): number {
  let count = 0;
  const tiles = ctx.tiles;
  if (x + 1 < MAP_SIZE) {
    const st = tiles[y][x + 1].structure;
    if (st !== 'none' && st !== 'road' && st !== 'bridge' && st !== 'ruins') count++;
  }
  if (x > 0) {
    const st = tiles[y][x - 1].structure;
    if (st !== 'none' && st !== 'road' && st !== 'bridge' && st !== 'ruins') count++;
  }
  if (y + 1 < MAP_SIZE) {
    const st = tiles[y + 1][x].structure;
    if (st !== 'none' && st !== 'road' && st !== 'bridge' && st !== 'ruins') count++;
  }
  if (y > 0) {
    const st = tiles[y - 1][x].structure;
    if (st !== 'none' && st !== 'road' && st !== 'bridge' && st !== 'ruins') count++;
  }
  return count;
}

export function hasNearbyTile(
  tiles: Tile[][],
  ox: number,
  oy: number,
  radius: number,
  pred: (t: Tile) => boolean
): boolean {
  const r = Math.ceil(radius);
  for (let dy = -r; dy <= r; dy++) {
    for (let dx = -r; dx <= r; dx++) {
      if (dx * dx + dy * dy > radius * radius + 0.3) continue;
      const nx = ox + dx;
      const ny = oy + dy;
      if (!inBounds(nx, ny)) continue;
      if (pred(tiles[ny][nx])) return true;
    }
  }
  return false;
}

export interface CivStructureCounts {
  halls: number;
  houses: number;
  townhouses: number;
  villas: number;
  apartments: number;
  farms: number;
  farmLevels: number;
  mills: number;
  mines: number;
  /** Finished Coal Mines (not counted in `mines`: they dig coal, not stone). */
  coalMines: number;
  /**
   * The seam tiles of the Coal Mines that are finished and still have coal under them, so the economy reads the
   * seams without another map scan. Live tile objects: only the real income step may change them.
   */
  coalSeams: Tile[];
  /** Finished Oil Derricks (a derrick pumps oil, not stone). [feat-resource-deposits-oil] */
  oilDerricks: number;
  /** The field tiles of the finished Oil Derricks that still have oil under them. Live tile objects: only the real income step may change them. */
  oilFields: Tile[];
  /** Finished Oil Refineries. One is enough for the better oil price; a second adds nothing. [feat-resource-deposits-oil] */
  refineries: number;
  /** Finished Grid Battery Parks (clean-tech scenarios). */
  batteryParks: number;
  /**
   * Finished Hunting Lodges. Counted at 100% only, like a derrick, so a lodge still going up does nothing yet.
   * [feat-resource-deposits-fish-game]
   */
  huntingLodges: number;
  /**
   * The tiles of those finished lodges. Live tile objects: the herd step (hunting.ts) reads this list instead of the map,
   * and checks each lodge again before it acts. [feat-resource-deposits-fish-game]
   */
  huntingLodgeTiles: Tile[];
  /** Finished dedicated Fishing Wharves (Phase 4). */
  fishingWharves: number;
  fishingWharfTiles: Tile[];
  /** Finished Seafood Canneries (Phase 4). */
  canneries: number;
  canneryTiles: Tile[];
  workshops: number;
  warehouses: number;
  factories: number;
  shrines: number;
  markets: number;
  taverns: number;
  banks: number;
  emporiums: number;
  offices: number;
  marketLevels: number;
  docks: number;
  barracks: number;
  towers: number;
  citadels: number;
  seaForts: number;
  wonders: number;
  academies: number;
  libraries: number;
  libraryYieldDelta: number;
  campusDorms: number;
  scienceHalls: number;
  scienceHallYieldDelta: number;
  lectureHalls: number;
  lectureHallYieldDelta: number;
  campusQuads: number;
  campusFields: number;
  campusChapels: number;
  campusDistrictLoreBonus: number;
  schools: number;
  highSchools: number;
  universities: number;
  forges: number;
  theaters: number;
  sanctums: number;
  walls: number;
  granaries: number;
  hospitals: number;
  cemeteries: number;
  /** Cemeteries that still take burials: not a memorial park and not full. */
  openCemeteries: number;
  crematoria: number;
  homelessShelters: number;
  aqueducts: number;
  airports: number;
  parks: number;
  powerPlants: number;
  transitDepots: number;
  metroStations: number;
  trainStations: number;
  fireStations: number;
  policeStations: number;
  recyclingCenters: number;
  stadiums: number;
  operaHouses: number;
  biodomes: number;
  manors: number;
  grandCentrals: number;
  stockExchanges: number;
  spaceports: number;
  ferryTerminals: number;
  cargoSeaports: number;
  canals: number;
  drawbridges: number;
  megaWonders: number;
  hasSolarColossus: boolean;
  hasPoseidonHarbor: boolean;
  hasTitanFoundry: boolean;
  hasWorldTree: boolean;
  plazaComGoldBonus: number;
  forestryWoodBonus: number;
  miningStoneBonus: number;
  agriFoodBonus: number;
  techBonus: number;
  tourismGoldBonus: number;
  courthouses: number;
  postOffices: number;
  museums: number;
  /** Indoor arenas (also counted in `stadiums`), grand art galleries and natural history museums (also counted in `museums`). */
  arenas: number;
  artMuseums: number;
  natureMuseums: number;
  /** Powered or not, completed nightlife venues (jazz cellars, clubs, markets, casinos), area-weighted. */
  nightlifeVenues: number;
  /** The same venues weighted by what each kind earns (NIGHTLIFE_VENUE_DEFS): a casino out-earns a pool hall. */
  nightlifeEarning: number;
  lighthouses: number;
  cathedrals: number;
  skyNeedles: number;
  servicePlazas: number;
  substations: number;
  /** Gold the civ's highway service plazas earn this tick from passing motorway traffic. */
  servicePlazaGold: number;
  bikeStreets: number;
  dirtRuralBonus: number;
  cobbleMarketBonus: number;
  roads: number;
  plaguedTiles: number;
  blueprints: number;
  /** Non-zoned (municipal/AI) buildings still under construction; private zoned lots must not block AI planning. */
  municipalBlueprints: number;
  /** Buildings still under construction, by kind (one per footprint). The "one of each" wishes count these too. */
  unfinished: Partial<Record<StructureType, number>>;
  /** Finished shops and workplaces on fire: left out of every other count, but still standing (build planner). */
  burning: Partial<Record<StructureType, number>>;
  resLotCells: number;
  comLotCells: number;
  indLotCells: number;
  compostYards: number;
  plasmaGasifiers: number;
  compostLotCap: number;
  plasmaLotCap: number;
  shrineYieldDelta: number;
  theaterYieldDelta: number;
  sanctumYieldDelta: number;
  postOfficeYieldDelta: number;
  manorYieldDelta: number;
  stadiumYieldDelta: number;
  operaYieldDelta: number;
  biodomeYieldDelta: number;
  airportYieldDelta: number;
  spaceportYieldDelta: number;
  trainStationYieldDelta: number;
  grandCentralYieldDelta: number;
  specialtyFoodBonus: number;
  specialtyWoodBonus: number;
  specialtyStoneBonus: number;
  specialtyComGoldBonus: number;
  specialtyIndGoldBonus: number;
  specialtyLoreBonus: number;
  specialtyComCount: number;
  specialtyIndCount: number;
  businessParkGoldBonus: number;
  businessParkLoreBonus: number;
  dataCenterGoldBonus: number;
  dataCenterLoreBonus: number;
  dataCenterTechBonus: number;
  pharmaLabs: number;
  pharmaLabGoldBonus: number;
  pharmaLabLoreBonus: number;
  electronicsGoldBonus: number;
  electronicsLoreBonus: number;
  electronicsStoneBonus: number;
  autoPlants: number;
  beachResorts: number;
  zoos: number;
  campsites: number;
  themeParkCount: number;
  themeParkGoldBonus: number;
  leisureGoldBonus: number;
  regionalAirports: number;
  intlAirports: number;
  cruiseTerminals: number;
  tourBusDepots: number;
  grandHotels: number;
  // [feat-endgame-and-building-packs]
  clinics: number;
  medResearchCenters: number;
  observatoryLoreBonus: number;
  packFoodBonus: number;
  packHealthBonus: number;
  packTourismGoldBonus: number;
  /** What finished, open buildings and roads cost to run per tick at full cost (sim/runningCosts.ts). */
  runningCosts: RunningCostTally;
}

export function createEmptyCounts(): CivStructureCounts {
  return {
    runningCosts: emptyRunningCostTally(),
    halls: 0,
    houses: 0,
    townhouses: 0,
    villas: 0,
    apartments: 0,
    farms: 0,
    farmLevels: 0,
    mills: 0,
    mines: 0,
    coalMines: 0,
    coalSeams: [],
    oilDerricks: 0,
    oilFields: [],
    refineries: 0,
    batteryParks: 0,
    huntingLodges: 0,
    huntingLodgeTiles: [],
    fishingWharves: 0,
    fishingWharfTiles: [],
    canneries: 0,
    canneryTiles: [],
    workshops: 0,
    warehouses: 0,
    factories: 0,
    shrines: 0,
    markets: 0,
    taverns: 0,
    banks: 0,
    emporiums: 0,
    offices: 0,
    marketLevels: 0,
    docks: 0,
    barracks: 0,
    towers: 0,
    citadels: 0,
    seaForts: 0,
    wonders: 0,
    academies: 0,
    libraries: 0,
    libraryYieldDelta: 0,
    campusDorms: 0,
    scienceHalls: 0,
    scienceHallYieldDelta: 0,
    lectureHalls: 0,
    lectureHallYieldDelta: 0,
    campusQuads: 0,
    campusFields: 0,
    campusChapels: 0,
    campusDistrictLoreBonus: 0,
    schools: 0,
    highSchools: 0,
    universities: 0,
    forges: 0,
    theaters: 0,
    sanctums: 0,
    walls: 0,
    granaries: 0,
    hospitals: 0,
    cemeteries: 0,
    openCemeteries: 0,
    crematoria: 0,
    homelessShelters: 0,
    aqueducts: 0,
    airports: 0,
    parks: 0,
    powerPlants: 0,
    transitDepots: 0,
    metroStations: 0,
    trainStations: 0,
    fireStations: 0,
    policeStations: 0,
    recyclingCenters: 0,
    stadiums: 0,
    operaHouses: 0,
    biodomes: 0,
    manors: 0,
    grandCentrals: 0,
    stockExchanges: 0,
    spaceports: 0,
    ferryTerminals: 0,
    cargoSeaports: 0,
    canals: 0,
    drawbridges: 0,
    megaWonders: 0,
    hasSolarColossus: false,
    hasPoseidonHarbor: false,
    hasTitanFoundry: false,
    hasWorldTree: false,
    plazaComGoldBonus: 0,
    forestryWoodBonus: 0,
    miningStoneBonus: 0,
    agriFoodBonus: 0,
    techBonus: 0,
    tourismGoldBonus: 0,
    courthouses: 0,
    postOffices: 0,
    museums: 0,
    arenas: 0,
    artMuseums: 0,
    natureMuseums: 0,
    nightlifeVenues: 0,
    nightlifeEarning: 0,
    lighthouses: 0,
    cathedrals: 0,
    skyNeedles: 0,
    servicePlazas: 0,
    substations: 0,
    servicePlazaGold: 0,
    bikeStreets: 0,
    dirtRuralBonus: 0,
    cobbleMarketBonus: 0,
    roads: 0,
    plaguedTiles: 0,
    blueprints: 0,
    municipalBlueprints: 0,
    unfinished: {},
    burning: {},
    resLotCells: 0,
    comLotCells: 0,
    indLotCells: 0,
    compostYards: 0,
    plasmaGasifiers: 0,
    compostLotCap: 0,
    plasmaLotCap: 0,
    shrineYieldDelta: 0,
    theaterYieldDelta: 0,
    sanctumYieldDelta: 0,
    postOfficeYieldDelta: 0,
    manorYieldDelta: 0,
    stadiumYieldDelta: 0,
    operaYieldDelta: 0,
    biodomeYieldDelta: 0,
    airportYieldDelta: 0,
    spaceportYieldDelta: 0,
    trainStationYieldDelta: 0,
    grandCentralYieldDelta: 0,
    specialtyFoodBonus: 0,
    specialtyWoodBonus: 0,
    specialtyStoneBonus: 0,
    specialtyComGoldBonus: 0,
    specialtyIndGoldBonus: 0,
    specialtyLoreBonus: 0,
    specialtyComCount: 0,
    specialtyIndCount: 0,
    businessParkGoldBonus: 0,
    businessParkLoreBonus: 0,
    dataCenterGoldBonus: 0,
    dataCenterLoreBonus: 0,
    dataCenterTechBonus: 0,
    pharmaLabs: 0,
    pharmaLabGoldBonus: 0,
    pharmaLabLoreBonus: 0,
    electronicsGoldBonus: 0,
    electronicsLoreBonus: 0,
    electronicsStoneBonus: 0,
    autoPlants: 0,
    beachResorts: 0,
    zoos: 0,
    campsites: 0,
    themeParkCount: 0,
    themeParkGoldBonus: 0,
    leisureGoldBonus: 0,
    regionalAirports: 0,
    intlAirports: 0,
    cruiseTerminals: 0,
    tourBusDepots: 0,
    grandHotels: 0,
    clinics: 0,
    medResearchCenters: 0,
    observatoryLoreBonus: 0,
    packFoodBonus: 0,
    packHealthBonus: 0,
    packTourismGoldBonus: 0,
  };
}

function hasAdjacentRoadStyle(ctx: WorldContext, x: number, y: number, style: RoadStyle): boolean {
  const tiles = ctx.tiles;
  if (x + 1 < MAP_SIZE) {
    const n = tiles[y][x + 1];
    if ((n.structure === 'road' || n.structure === 'bridge') && getEffectiveRoadStyle(n) === style) return true;
  }
  if (x > 0) {
    const n = tiles[y][x - 1];
    if ((n.structure === 'road' || n.structure === 'bridge') && getEffectiveRoadStyle(n) === style) return true;
  }
  if (y + 1 < MAP_SIZE) {
    const n = tiles[y + 1][x];
    if ((n.structure === 'road' || n.structure === 'bridge') && getEffectiveRoadStyle(n) === style) return true;
  }
  if (y > 0) {
    const n = tiles[y - 1][x];
    if ((n.structure === 'road' || n.structure === 'bridge') && getEffectiveRoadStyle(n) === style) return true;
  }
  return false;
}

/** Lighthouses: +1.5 Gold each, plus +0.5 per dock / ferry terminal / seaport they guide in (max +4 per civ). */
function lighthouseGold(stat: CivStructureCounts): number {
  if (stat.lighthouses <= 0) return 0;
  const ports = stat.docks + stat.ferryTerminals + stat.cargoSeaports;
  return stat.lighthouses * 1.5 + Math.min(4, ports * 0.5);
}

/** Number of service plazas in the (2r+1)^2 box around (x, y), including the centre tile. */
function plazasAround(tiles: Tile[][], x: number, y: number, r: number): number {
  let n = 0;
  for (let dy = -r; dy <= r; dy++) {
    for (let dx = -r; dx <= r; dx++) {
      if (tiles[y + dy]?.[x + dx]?.structure === 'service_plaza') n++;
    }
  }
  return n;
}

/**
 * Motorway service plaza income: a base 1 Gold for being open plus the traffic load on the highway tiles around it
 * (8-neighbourhood, trafficLoad 0..100), capped at 6 Gold per plaza. A plaza beside a busy expressway pays most.
 * Income is shared, not stacked: each highway tile's traffic is divided among the plazas touching it and the base
 * is divided among the plazas within 2 tiles, so a row of plazas on one highway earns about what one plaza would.
 */
export function servicePlazaGoldAt(tiles: Tile[][], x: number, y: number): number {
  let load = 0;
  let touches = false;
  for (let dy = -1; dy <= 1; dy++) {
    for (let dx = -1; dx <= 1; dx++) {
      if (!dx && !dy) continue;
      const n = tiles[y + dy]?.[x + dx];
      if (!isHighwayTile(n)) continue;
      touches = true;
      const sharers = Math.max(1, plazasAround(tiles, x + dx, y + dy, 1));
      load += (n!.trafficLoad ?? 0) / sharers;
    }
  }
  if (!touches) return 0;
  const crowd = Math.max(1, plazasAround(tiles, x, y, 2));
  return Math.min(6, 1 / crowd + load / 60);
}

/** Kinds that stop earning while they burn: every shop, workplace and night venue. */
function closesInFire(st: StructureType, zCat: ReturnType<typeof getStructureZoneCategory>): boolean {
  if (zCat === 'commercial' || zCat === 'industrial' || zCat === 'mixed') return true;
  return st === 'grand_hotel' || st === 'stock_exchange' || st === 'titan_foundry' || isNightlifeVenue(st);
}

export function accumulateStructureCount(ctx: WorldContext, c: CivStructureCounts, t: Tile): void {
  if (isMultiTile(t) && !isMultiTilePrimary(t)) {
    return;
  }
  const { w: mw, h: mh } = getMultiTileSize(t);
  const area = mw * mh;
  const yieldWt = area <= 1 ? 1 : Number((1 + (area - 1) * 0.72).toFixed(2));
  const fixedWt = (st: StructureType): number =>
    Number((1 + (lotAreaRatio(st, mw, mh) - 1) * 0.65).toFixed(2));
  const lvlMult = 1 + 0.35 * ((t.level || 1) - 1);
  const zCat = getStructureZoneCategory(t.structure);
  if (zCat === 'mixed') {
    c.resLotCells += area;
    c.comLotCells += area;
  } else if (zCat === 'residential') c.resLotCells += area;
  else if (zCat === 'commercial') c.comLotCells += area;
  else if (zCat === 'industrial') c.indLotCells += area;
  if (isVacant(t)) return;
  const ownerCiv = t.ownerCivId !== null ? ctx.getCiv(t.ownerCivId) : undefined;
  if (ownerCiv && paysRunningCosts(ctx, ownerCiv)) addTileRunningCost(c.runningCosts, ownerCiv, t);
  // A shop, venue or factory on fire earns nothing until the fire is out (it still costs money to keep). Homes are left
  // out: they are counted for housing, and people do not lose their home while the fire engine is on its way.
  if (closesInFire(t.structure, zCat) && isBuildingOnFire(ctx, t)) {
    c.burning[t.structure] = (c.burning[t.structure] ?? 0) + 1;
    return;
  }
  const district = getDistrictForTile(ctx, t);
  const spec = district?.specialization ?? 'general';
  // [feat-district-identity] Gold a building earns by standing in an Arts / Financial / Waterfront / Night Market district
  if (spec !== 'general') {
    const idGold = identityStructureGold(spec, t.structure, ctx.getCiv(t.ownerCivId)?.era ?? 1);
    c.specialtyComGoldBonus += idGold.tourism * yieldWt;
    c.techBonus += idGold.office * yieldWt;
  }
  // [/feat-district-identity]

  if (t.structure === 'town_hall') c.halls++;
  else if (t.structure === 'house') c.houses++;
  else if (t.structure === 'townhouse') c.townhouses += yieldWt;
  else if (t.structure === 'villa') c.villas += yieldWt;
  else if (t.structure === 'apartment' || t.structure === 'loft_apartments') c.apartments += yieldWt;
  else if (t.structure === 'shophouse') {
    c.houses += 0.6 * yieldWt;
    c.specialtyComCount += 0.6 * yieldWt;
    c.specialtyComGoldBonus += 1.9 * yieldWt * lvlMult;
    c.specialtyLoreBonus += 0.6 * yieldWt * lvlMult;
  } else if (t.structure === 'mixed_block') {
    c.townhouses += 0.7 * yieldWt;
    c.specialtyComCount += 0.8 * yieldWt;
    c.specialtyComGoldBonus += 3.6 * yieldWt * lvlMult;
    c.specialtyLoreBonus += 1.2 * yieldWt * lvlMult;
  } else if (t.structure === 'mixed_tower') {
    c.apartments += 0.8 * yieldWt;
    c.specialtyComCount += yieldWt;
    c.specialtyComGoldBonus += 5.4 * yieldWt * lvlMult;
    c.specialtyLoreBonus += 2.2 * yieldWt * lvlMult;
  } else if (t.structure === 'farm') {
    c.farms++;
    c.farmLevels += t.level * yieldWt;
    if (spec === 'agri_food') c.agriFoodBonus += 0.9 * yieldWt;
  } else if (t.structure === 'lumber_camp') {
    c.mills += yieldWt;
    if (spec === 'forestry') c.forestryWoodBonus += 0.9 * yieldWt;
  } else if (t.structure === 'mine') {
    c.mines += yieldWt;
    if (spec === 'mining') c.miningStoneBonus += 0.75 * yieldWt;
  } else if (t.structure === 'coal_mine') {
    // The preview censuses also pass half-built structures; only a finished mine digs, so the rate shown is the rate paid.
    if (t.buildProgress >= 100) {
      c.coalMines++;
      if (t.resourceNode === 'coal' && t.resourceAmount > 0) c.coalSeams.push(t);
    }
  } else if (t.structure === 'oil_derrick') {
    // Same rule as the coal mine: only a finished derrick pumps, so the preview shows the rate that is paid.
    if (t.buildProgress >= 100) {
      c.oilDerricks++;
      if (t.resourceNode === 'oil' && t.resourceAmount > 0) c.oilFields.push(t);
    }
  } else if (t.structure === 'refinery') {
    // Counted only when finished, so the price shown in the preview is the price paid.
    if (isWorkingRefinery(t)) c.refineries++;
  } else if (t.structure === 'battery_park') {
    if (t.buildProgress >= 100) c.batteryParks++;
  } else if (t.structure === 'hunting_lodge') {
    // Finished lodges only: the preview censuses also pass half-built tiles, and a lodge in the ground does nothing.
    if (t.buildProgress >= 100) {
      c.huntingLodges++;
      c.huntingLodgeTiles.push(t);
    }
  } else if (isFishingWharf(t.structure)) {
    if (t.buildProgress >= 100) {
      c.fishingWharves++;
      c.fishingWharfTiles.push(t);
    }
  } else if (isCannery(t.structure)) {
    if (t.buildProgress >= 100) {
      c.canneries++;
      c.canneryTiles.push(t);
    }
  } else if (t.structure === 'workshop') {
    c.workshops += yieldWt;
    if (spec === 'forestry') c.forestryWoodBonus += 0.7 * yieldWt;
  } else if (t.structure === 'warehouse') c.warehouses += yieldWt;
  else if (t.structure === 'factory') c.factories += yieldWt;
  else if (t.structure === 'shrine') {
    c.shrines++;
    c.shrineYieldDelta += (lotAreaRatio('shrine', mw, mh) - 1) * 0.65;
  }
  else if (t.structure === 'market') {
    c.markets++;
    c.marketLevels += t.level * yieldWt;
  } else if (t.structure === 'tavern') {
    c.taverns += yieldWt;
    if (spec === 'tourism_leisure') c.tourismGoldBonus += 0.75 * yieldWt;
  } else if (t.structure === 'bank') c.banks += yieldWt;
  else if (t.structure === 'emporium') {
    c.emporiums += yieldWt;
    if (spec === 'tourism_leisure') c.tourismGoldBonus += 1.9 * yieldWt;
  } else if (t.structure === 'bistro') {
    c.specialtyComCount += yieldWt;
    c.specialtyComGoldBonus += 2.6 * yieldWt * lvlMult;
    c.specialtyFoodBonus += 0.7 * yieldWt * lvlMult;
    if (spec === 'tourism_leisure') c.tourismGoldBonus += 0.9 * yieldWt;
  } else if (t.structure === 'grocer') {
    c.specialtyComCount += yieldWt;
    c.specialtyComGoldBonus += 2.5 * yieldWt * lvlMult;
    c.specialtyFoodBonus += 1.1 * yieldWt * lvlMult;
  } else if (t.structure === 'taproom') {
    c.specialtyComCount += yieldWt;
    c.specialtyComGoldBonus += 3.6 * yieldWt * lvlMult;
    if (spec === 'tourism_leisure') c.tourismGoldBonus += 1.1 * yieldWt;
  } else if (t.structure === 'cocktail_bar') {
    c.specialtyComCount += yieldWt;
    c.specialtyComGoldBonus += 4.3 * yieldWt * lvlMult;
    if (spec === 'tourism_leisure') c.tourismGoldBonus += 1.3 * yieldWt;
  } else if (t.structure === 'boutique_arcade') {
    c.specialtyComCount += yieldWt;
    c.specialtyComGoldBonus += 4.8 * yieldWt * lvlMult;
    c.specialtyLoreBonus += 1.0 * yieldWt * lvlMult;
    if (spec === 'tourism_leisure') c.tourismGoldBonus += 1.4 * yieldWt;
  } else if (t.structure === 'department_store') {
    c.specialtyComCount += yieldWt;
    c.specialtyComGoldBonus += 7.0 * yieldWt * lvlMult;
    c.specialtyLoreBonus += 2.1 * yieldWt * lvlMult;
    if (spec === 'tourism_leisure') c.tourismGoldBonus += 2.0 * yieldWt;
  } else if (t.structure === 'food_plant') {
    c.specialtyIndCount += yieldWt;
    c.specialtyFoodBonus += 2.5 * yieldWt * lvlMult;
    c.specialtyIndGoldBonus += 2.2 * yieldWt * lvlMult;
    if (spec === 'agri_food') c.agriFoodBonus += 1.1 * yieldWt;
  } else if (t.structure === 'brewery') {
    c.specialtyIndCount += yieldWt;
    c.specialtyFoodBonus += 1.1 * yieldWt * lvlMult;
    c.specialtyIndGoldBonus += 2.8 * yieldWt * lvlMult;
  } else if (t.structure === 'furniture_mill') {
    c.specialtyIndCount += yieldWt;
    c.specialtyWoodBonus += 2.7 * yieldWt * lvlMult;
    c.specialtyIndGoldBonus += 2.6 * yieldWt * lvlMult;
    if (spec === 'forestry') c.forestryWoodBonus += 1.0 * yieldWt;
  } else if (t.structure === 'textile_plant') {
    c.specialtyIndCount += yieldWt;
    c.specialtyWoodBonus += 0.8 * yieldWt * lvlMult;
    c.specialtyIndGoldBonus += 3.2 * yieldWt * lvlMult;
  } else if (t.structure === 'electronics_plant') {
    c.specialtyIndCount += yieldWt;
    c.electronicsStoneBonus += 1.5 * yieldWt * lvlMult;
    c.electronicsGoldBonus += 4.4 * yieldWt * lvlMult;
    c.electronicsLoreBonus += 2.6 * yieldWt * lvlMult;
  } else if (t.structure === 'business_park') {
    c.specialtyComCount += yieldWt;
    c.businessParkGoldBonus += 5.4 * yieldWt * lvlMult;
    c.businessParkLoreBonus += 1.8 * yieldWt * lvlMult;
    if (spec === 'tech_office') {
      c.techBonus += 1.3 * yieldWt;
      c.specialtyLoreBonus += 1.8 * yieldWt; // [review-fix] tech_office is the lore / innovation district (Financial is the Gold one)
    }
  } else if (t.structure === 'showroom') {
    c.specialtyComCount += yieldWt;
    c.specialtyComGoldBonus += 5.0 * yieldWt * lvlMult;
  } else if (t.structure === 'craft_market') {
    c.specialtyComCount += yieldWt;
    c.specialtyComGoldBonus += 4.2 * yieldWt * lvlMult;
    c.specialtyLoreBonus += 1.2 * yieldWt * lvlMult;
    if (spec === 'tourism_leisure' || spec === 'arts_district') c.tourismGoldBonus += 1.2 * yieldWt;
  } else if (t.structure === 'gallery_loft') {
    c.leisureGoldBonus += 3.8 * yieldWt * lvlMult;
    c.specialtyLoreBonus += 2.8 * yieldWt * lvlMult;
    if (spec === 'arts_district' || spec === 'tourism_leisure') c.tourismGoldBonus += 1.4 * yieldWt;
  } else if (t.structure === 'data_center') {
    c.specialtyComCount += yieldWt;
    c.dataCenterGoldBonus += 6.2 * yieldWt * lvlMult;
    c.dataCenterLoreBonus += 3.0 * yieldWt * lvlMult;
    if (spec === 'tech_office') {
      c.dataCenterTechBonus += 1.7 * yieldWt;
      c.specialtyLoreBonus += 3.0 * yieldWt; // [review-fix]
    }
  } else if (t.structure === 'logistics_hub') {
    c.specialtyIndCount += yieldWt;
    c.specialtyIndGoldBonus += 3.4 * yieldWt * lvlMult;
    c.specialtyWoodBonus += 1.2 * yieldWt * lvlMult;
  } else if (t.structure === 'pharma_lab') {
    c.specialtyIndCount += yieldWt;
    c.pharmaLabs += yieldWt;
    c.pharmaLabGoldBonus += 4.6 * yieldWt * lvlMult;
    c.pharmaLabLoreBonus += 2.8 * yieldWt * lvlMult;
  } else if (t.structure === 'auto_plant') {
    c.specialtyIndCount += yieldWt;
    c.autoPlants += yieldWt;
    c.specialtyStoneBonus += 2.2 * yieldWt * lvlMult;
    c.specialtyIndGoldBonus += 4.8 * yieldWt * lvlMult;
  } else if (t.structure === 'steel_mill') {
    const wt = fixedWt('steel_mill');
    c.specialtyIndCount += wt;
    c.specialtyStoneBonus += 12.0 * wt * lvlMult;
    c.specialtyIndGoldBonus += 22.0 * wt * lvlMult;
    if (spec === 'mining') c.miningStoneBonus += 2.2 * wt;
  } else if (t.structure === 'semiconductor_fab') {
    const wt = fixedWt('semiconductor_fab');
    c.specialtyIndCount += wt;
    c.electronicsGoldBonus += 26.0 * wt * lvlMult;
    c.electronicsLoreBonus += 14.0 * wt * lvlMult;
    c.electronicsStoneBonus += 4.0 * wt * lvlMult;
    if (spec === 'tech_office') c.specialtyLoreBonus += 4.5 * wt;
  } else if (t.structure === 'office_tower') {
    c.offices += yieldWt;
    if (spec === 'tech_office') {
      c.techBonus += 1.6 * yieldWt;
      c.specialtyLoreBonus += 2.4 * yieldWt; // [review-fix]
    }
  } else if (t.structure === 'dock') c.docks++;
  else if (t.structure === 'barracks') c.barracks++;
  else if (t.structure === 'watchtower') c.towers++;
  else if (t.structure === 'citadel') c.citadels++;
  else if (t.structure === 'sea_fort') c.seaForts++;
  else if (t.structure === 'academy') c.academies++;
  else if (t.structure === 'library') {
    c.libraries++;
    c.libraryYieldDelta += (lotAreaRatio('library', mw, mh) - 1) * 0.65;
    if (spec === 'university_campus') c.campusDistrictLoreBonus += 1.4;
  } else if (t.structure === 'campus_dorm') {
    c.campusDorms++;
    if (spec === 'university_campus') c.campusDistrictLoreBonus += 0.8;
  } else if (t.structure === 'science_hall') {
    c.scienceHalls++;
    c.scienceHallYieldDelta += (lotAreaRatio('science_hall', mw, mh) - 1) * 0.65;
    if (spec === 'university_campus') c.campusDistrictLoreBonus += 2.2;
  } else if (t.structure === 'campus_quad') {
    c.campusQuads++;
    if (spec === 'university_campus') c.campusDistrictLoreBonus += 0.7;
  } else if (t.structure === 'campus_field') {
    c.campusFields++;
    if (spec === 'university_campus') c.campusDistrictLoreBonus += 0.6;
  } else if (t.structure === 'lecture_hall') {
    c.lectureHalls++;
    c.lectureHallYieldDelta += (lotAreaRatio('lecture_hall', mw, mh) - 1) * 0.55;
    if (spec === 'university_campus') c.campusDistrictLoreBonus += 1.8;
  } else if (t.structure === 'student_union') {
    c.campusQuads++;
    if (spec === 'university_campus') c.campusDistrictLoreBonus += 1.1;
  } else if (t.structure === 'campus_chapel') {
    c.campusChapels++;
    c.campusQuads++;
    if (spec === 'university_campus') c.campusDistrictLoreBonus += 1.3;
  }
  else if (t.structure === 'school') c.schools++;
  else if (t.structure === 'high_school') c.highSchools++;
  else if (t.structure === 'university') c.universities++;
  else if (t.structure === 'forge') {
    c.forges += yieldWt;
    if (spec === 'mining') c.miningStoneBonus += 0.55 * yieldWt;
  } else if (t.structure === 'granary') c.granaries += yieldWt;
  else if (t.structure === 'hospital') {
    c.hospitals++;
    const ext = getStationExtensionBonus(ctx, t);
    if (ext && ext.healthCeilingAdd > 0) c.packHealthBonus += ext.healthCeilingAdd;
  }
  else if (t.structure === 'neighborhood_clinic') {
    c.clinics++;
    c.hospitals += 0.5;
    c.packHealthBonus += 2;
  } else if (t.structure === 'medical_research_center') {
    c.medResearchCenters++;
    c.hospitals += 2;
    c.specialtyLoreBonus += 8.0 * lvlMult;
    c.packHealthBonus += 6;
  } else if (t.structure === 'thermal_spa') {
    c.packHealthBonus += 3;
    c.packTourismGoldBonus += 4.5 * (t.elevation >= 2 ? 1.25 : 1.0);
  } else if (t.structure === 'ski_resort') {
    c.packTourismGoldBonus += 6.5 * (t.elevation >= 2 ? 1.35 : 1.0);
  } else if (t.structure === 'hilltop_observatory') {
    const elevLore = t.elevation >= 3 ? 12 : t.elevation >= 2 ? 7 : 3;
    c.observatoryLoreBonus += elevLore * lvlMult;
    c.packTourismGoldBonus += 4.0 + Math.max(0, t.elevation - 1) * 2.5;
  } else if (t.structure === 'convention_center') {
    c.packTourismGoldBonus += 9.0 * lvlMult;
  } else if (t.structure === 'vineyard') {
    c.packFoodBonus += 2.6 * lvlMult;
    c.specialtyComGoldBonus += 2.8 * lvlMult;
  } else if (t.structure === 'orchard') {
    c.packFoodBonus += 2.4 * lvlMult;
  } else if (t.structure === 'fishery_cannery') {
    let liveShoals = 0;
    const minSY = Math.max(0, t.y - 10);
    const maxSY = Math.min(ctx.tiles.length - 1, t.y + 10);
    for (let sy = minSY; sy <= maxSY && liveShoals < 3; sy++) {
      const srow = ctx.tiles[sy];
      if (!srow) continue;
      const minSX = Math.max(0, t.x - 10);
      const maxSX = Math.min(srow.length - 1, t.x + 10);
      for (let sx = minSX; sx <= maxSX; sx++) {
        const sc = srow[sx];
        if (sc && isFishShoal(sc) && fishStock(sc) >= FISH_MIN_CATCH) {
          liveShoals++;
          if (liveShoals >= 3) break;
        }
      }
    }
    const shoalMult = Math.min(2.0, 1 + liveShoals * 0.35);
    c.packFoodBonus += 4.2 * lvlMult * shoalMult;
    c.specialtyIndGoldBonus += 2.4 * lvlMult * shoalMult;
  } else if (t.structure === 'vertical_farm') {
    c.packFoodBonus += 9.5 * lvlMult;
  } else if (t.structure === 'cinema') {
    c.specialtyComGoldBonus += 3.0 * lvlMult;
    c.packTourismGoldBonus += 1.5;
  } else if (t.structure === 'aquatics_center') {
    c.packHealthBonus += 3;
    c.packTourismGoldBonus += 3.2;
  } else if (t.structure === 'public_bathhouse') {
    c.packHealthBonus += t.structureEra >= 3 ? 3 : 2;
  } else if (t.structure === 'botanical_conservatory') {
    c.packFoodBonus += 2.5 * lvlMult;
    c.packTourismGoldBonus += 3.5;
  }
  else if (t.structure === 'cemetery') {
    c.cemeteries++;
    if (!t.cemeteryConsecrated && (t.cemeteryUsed ?? 0) < cemeteryLotCapacity(t)) c.openCemeteries++;
  }
  else if (t.structure === 'crematorium') c.crematoria++;
  else if (t.structure === 'homeless_shelter') c.homelessShelters++;
  else if (t.structure === 'aqueduct') c.aqueducts++;
  else if (t.structure === 'airdock') {
    c.airports++;
    c.airportYieldDelta += (lotAreaRatio('airdock', mw, mh) - 1) * 0.65;
  } else if (t.structure === 'regional_airport') {
    c.regionalAirports++;
  } else if (t.structure === 'international_airport') {
    c.intlAirports++;
  } else if (t.structure === 'cruise_terminal' || t.structure === 'cruise_pier') {
    c.cruiseTerminals++;
  } else if (t.structure === 'tour_bus_depot') {
    c.tourBusDepots++;
  } else if (t.structure === 'grand_hotel') {
    c.grandHotels++;
  }
  else if (t.structure === 'park') {
    c.parks++;
    if (spec === 'tourism_leisure') c.tourismGoldBonus += 0.6 * (1 + (lotAreaRatio('park', mw, mh) - 1) * 0.65);
  } else if (t.structure === 'campsite' || t.structure === 'naturist_camp') {
    c.parks++;
    c.campsites++;
    c.leisureGoldBonus += 1.4 * yieldWt;
  } else if (t.structure === 'beach_resort') {
    const wt = fixedWt('beach_resort');
    c.beachResorts++;
    c.leisureGoldBonus += 6.5 * wt;
    if (spec === 'tourism_leisure') c.tourismGoldBonus += 2.2 * wt;
  } else if (t.structure === 'zoo') {
    const wt = fixedWt('zoo');
    c.zoos++;
    c.leisureGoldBonus += 6.0 * wt;
    c.specialtyLoreBonus += 5.5 * wt;
    if (spec === 'tourism_leisure') c.tourismGoldBonus += 2.0 * wt;
  } else if (
    t.structure === 'theme_park_gate' ||
    t.structure === 'roller_coaster' ||
    t.structure === 'ferris_wheel' ||
    t.structure === 'water_park' ||
    t.structure === 'theme_plaza'
  ) {
    const wt = fixedWt(t.structure);
    c.themeParkCount++;
    const baseTpGold =
      t.structure === 'theme_park_gate'
        ? 6.5
        : t.structure === 'theme_plaza'
          ? 2.8
          : t.structure === 'ferris_wheel'
            ? 5.5
            : 7.5;
    c.themeParkGoldBonus += baseTpGold * wt;
    if (spec === 'tourism_leisure') c.tourismGoldBonus += 2.0 * wt;
  } else if (t.structure === 'compost_yard') {
    c.compostYards++;
    c.compostLotCap += lotCapacityMult('compost_yard', mw, mh);
  } else if (t.structure === 'plasma_gasifier') {
    c.plasmaGasifiers++;
    c.powerPlants++;
    c.plasmaLotCap += lotCapacityMult('plasma_gasifier', mw, mh);
  } else if (t.structure === 'power_plant' || isAltPowerPlant(t.structure)) c.powerPlants++;
  else if (t.structure === 'substation') c.substations++;
  else if (t.structure === 'transit_depot') c.transitDepots++;
  else if (t.structure === 'metro_station') {
    // Counted independently via hasSubwayStation check below
  } else if (t.structure === 'train_station') {
    c.trainStations++;
    c.trainStationYieldDelta += (lotAreaRatio('train_station', mw, mh) - 1) * 0.65;
  }
  else if (t.structure === 'fire_station') c.fireStations++;
  else if (t.structure === 'fire_aviation_base') c.fireStations += 2;
  else if (t.structure === 'police_station') c.policeStations++;
  else if (t.structure === 'police_hq') c.policeStations += 2;
  else if (t.structure === 'recycling_center') c.recyclingCenters++;
  else if (t.structure === 'stadium' || t.structure === 'arena') {
    c.stadiums++;
    if (t.structure === 'arena') c.arenas++;
    c.stadiumYieldDelta += (lotAreaRatio('stadium', mw, mh) - 1) * 0.65;
  }
  else if (t.structure === 'opera_house') {
    c.operaHouses++;
    c.operaYieldDelta += (lotAreaRatio('opera_house', mw, mh) - 1) * 0.65;
  }
  else if (t.structure === 'botanical_dome') {
    c.biodomes++;
    c.biodomeYieldDelta += (lotAreaRatio('botanical_dome', mw, mh) - 1) * 0.65;
  }
  else if (t.structure === 'mayors_manor') {
    c.manors++;
    c.manorYieldDelta += (lotAreaRatio('mayors_manor', mw, mh) - 1) * 0.65;
  }
  else if (t.structure === 'grand_central') {
    c.grandCentrals++;
    c.grandCentralYieldDelta += (lotAreaRatio('grand_central', mw, mh) - 1) * 0.65;
  }
  else if (t.structure === 'grand_central_hall') {
    c.grandCentrals += 1.5;
    c.grandCentralYieldDelta += (lotAreaRatio('grand_central_hall', mw, mh) - 1) * 0.65;
  }
  else if (t.structure === 'transit_hub') {
    c.grandCentrals += 1.25;
  }
  else if (t.structure === 'stock_exchange') c.stockExchanges++;
  else if (t.structure === 'spaceport') {
    c.spaceports++;
    c.spaceportYieldDelta += (lotAreaRatio('spaceport', mw, mh) - 1) * 0.65;
  }
  else if (t.structure === 'ferry_terminal' || t.structure === 'ferry_transit_hub') c.ferryTerminals++;
  else if (t.structure === 'cargo_seaport' || t.structure === 'cargo_quay') c.cargoSeaports++;
  else if (t.structure === 'canal') c.canals++;
  else if (t.structure === 'drawbridge') {
    c.drawbridges++;
    c.roads++;
  } else if (t.structure === 'solar_colossus') {
    c.megaWonders++;
    c.hasSolarColossus = true;
  } else if (t.structure === 'poseidon_harbor') {
    c.megaWonders++;
    c.hasPoseidonHarbor = true;
  } else if (t.structure === 'titan_foundry') {
    c.megaWonders++;
    c.hasTitanFoundry = true;
  } else if (t.structure === 'world_tree_sanctum') {
    c.megaWonders++;
    c.hasWorldTree = true;
  }
  else if (t.structure === 'amphitheater') {
    c.theaters++;
    const thMult = 1 + (lotAreaRatio('amphitheater', mw, mh) - 1) * 0.65;
    c.theaterYieldDelta += thMult - 1;
    if (spec === 'tourism_leisure') c.tourismGoldBonus += 0.75 * thMult;
  } else if (t.structure === 'mage_tower') {
    c.sanctums++;
    c.sanctumYieldDelta += (lotAreaRatio('mage_tower', mw, mh) - 1) * 0.65;
  } else if (t.structure === 'courthouse') c.courthouses++;
  else if (t.structure === 'post_office') {
    c.postOffices++;
    c.postOfficeYieldDelta += (lotAreaRatio('post_office', mw, mh) - 1) * 0.65;
  }
  else if (t.structure === 'museum' || t.structure === 'art_museum' || t.structure === 'natural_history_museum') {
    c.museums++;
    if (t.structure === 'art_museum') c.artMuseums++;
    if (t.structure === 'natural_history_museum') c.natureMuseums++;
    if (spec === 'tourism_leisure') c.tourismGoldBonus += 1.2;
  } else if (isNightlifeVenue(t.structure)) {
    const nlWt = getFixedMultiTileDims(t.structure) !== null ? fixedWt(t.structure) : yieldWt;
    c.nightlifeVenues += nlWt;
    c.nightlifeEarning += nlWt * NIGHTLIFE_VENUE_DEFS[t.structure].nightlifeGold;
    if (spec === 'tourism_leisure') c.tourismGoldBonus += 0.9 * nlWt;
  } else if (t.structure === 'lighthouse') c.lighthouses++;
  else if (t.structure === 'cathedral') c.cathedrals++;
  else if (t.structure === 'observation_tower') {
    c.skyNeedles++;
    if (spec === 'tourism_leisure') c.tourismGoldBonus += 1.2;
  } else if (t.structure === 'service_plaza') {
    c.servicePlazas++;
    // A plaza with no road connection is closed (renders abandoned) and earns nothing
    if (t.roadConnected) c.servicePlazaGold += servicePlazaGoldAt(ctx.tiles, t.x, t.y);
  }
  else if (t.structure === 'wall' || t.structure === 'gate') c.walls++;
  else if (t.structure === 'road' || t.structure === 'bridge' || t.structure === 'pedestrian_street') {
    c.roads++;
    if ((t.structure === 'road' || t.structure === 'bridge') && getEffectiveRoadStyle(t) === 'bike_green') {
      c.bikeStreets++;
    }
  } else if (t.structure === 'wonder') c.wonders++;

  if (t.hasSubwayStation || t.structure === 'metro_station') {
    c.metroStations++;
  }

  if ((t.structure === 'farm' || t.structure === 'lumber_camp') && hasAdjacentRoadStyle(ctx, t.x, t.y, 'dirt')) {
    c.dirtRuralBonus += 0.5;
  }
  if ((t.structure === 'market' || t.structure === 'tavern') && hasAdjacentRoadStyle(ctx, t.x, t.y, 'cobble')) {
    c.cobbleMarketBonus += 0.45;
  }

  const plazaZCat = getStructureZoneCategory(t.structure);
  if (plazaZCat === 'commercial' || plazaZCat === 'mixed') {
    const tiles = ctx.tiles;
    const x = t.x;
    const y = t.y;
    const nearPlaza =
      (x + 1 < MAP_SIZE && tiles[y][x + 1].structure === 'pedestrian_street') ||
      (x > 0 && tiles[y][x - 1].structure === 'pedestrian_street') ||
      (y + 1 < MAP_SIZE && tiles[y + 1][x].structure === 'pedestrian_street') ||
      (y > 0 && tiles[y - 1][x].structure === 'pedestrian_street');
    if (nearPlaza) {
      c.plazaComGoldBonus += 0.75;
    }
  }
}

/**
 * Whether this civ digs and sells coal. All living civs with a coal stockpile can mine and sell coal.
 * A legacy save from before coal existed (coal === undefined) stays out.
 */
export function civMinesCoal(_ctx: WorldContext, civ: Civilization): boolean {
  return civ.coal !== undefined && civ.isAlive;
}

/**
 * Whether this civ pumps and sells oil. All living civs with an oil stockpile can pump, refine, and sell oil.
 * A legacy save from before oil existed (oil === undefined) stays out. [feat-resource-deposits-oil]
 */
export function civPumpsOil(_ctx: WorldContext, civ: Civilization): boolean {
  return civ.oil !== undefined && civ.isAlive;
}

export function computeRawYields(
  ctx: WorldContext,
  civ: Civilization,
  stat: CivStructureCounts,
  tradeGold: number,
  sys: CitySystemsReport
): {
  food: number;
  foodConsumed: number;
  netFood: number;
  wood: number;
  stone: number;
  /** Tons of coal the Coal Mines dig this tick. A read only: the income step does the digging. */
  coal: number;
  /** Tons of oil the derricks add to the stockpile this tick. [feat-resource-deposits-oil] */
  oil: number;
  gold: number;
  /** This tick's running costs, already taken out of `gold`. All 0 for a civ that does not pay them. */
  running: ReturnType<typeof runningCostsNow>;
  /** What the shops could sell, and what people and visitors have to spend. */
  shopCapacity: number;
  spending: number;
  tourismGrossGold: number;
  tourismUpkeepGold: number;
  tourismNetGold: number;
  lore: number;
  structureFaith: number;
  chosenFaith: number;
} {
  const utilBudgetMult = getDepartmentBudgetMult(civ, 'utilities');
  const powerBoost = 1 + (sys.poweredPct / 100) * 0.16 * utilBudgetMult;
  const factionMods = getFactionYieldModifiers(civ);
  const charterMods = getCharterBuffModifiers(civ);
  const staffing = sys.staffingMult * factionMods.staffingMult;
  const retail = sys.retailMult;
  const roadPenalty = clamp(1 - sys.unroadedBuildings * 0.015, 0.72, 1.0);
  const exchangeGoldMult = stat.stockExchanges > 0 ? 1.18 : 1.0;

  const seasonMods = getSeasonalModifiers(ctx.season);
  const nightMods = getNightModifiers(ctx.dayTime);
  const festivalActive = (civ.festivalTimer ?? 0) > 0;
  const deityMods = getDeityModifiers(civ.deityAspect, civ.deityPerkTier ?? 1, festivalActive);
  const festBonuses = festivalActive
    ? computeStreetFestivalBonuses(civ.deityAspect, civ.population)
    : null;

  const conns = (
    sys.seaportExport !== undefined
      ? (ctx.borderConnections ?? [])
      : ctx.borderConnections && ctx.borderConnections.length > 0
        ? ctx.borderConnections
        : scanBorderConnections(ctx.tiles)
  ).filter((c) => c.civId === civ.id);
  const contracts =
    civ.neighborContracts ??
    evaluateNeighborContracts(conns, civ, {
      goodsProduced: sys.domesticGoodsProduced ?? sys.goodsProduced,
      goodsDemanded: sys.goodsDemanded,
      poweredPct: sys.poweredPct,
    });
  const labor = sys.crossCivLabor ?? civ.crossCivLabor;
  const sanctions = getActiveSanctionEffects(civ);
  const macroSeaportMult = ctx.macroCycle?.seaportGoldMult ?? 1.0;
  const macroOfficeMult = ctx.macroCycle?.officeGoldMult ?? 1.0;
  const macroHarvestMult = ctx.macroCycle?.harvestMult ?? 1.0;
  const heritageTourismMult = civ.neighborhoodReport?.tourismHeritageMult ?? 1.0;
  const bottlenecks = sys.workforceTiers?.staffingBottlenecks ?? civ.workforce?.staffingBottlenecks;
  const getBottleneckMult = (s: StaffingBottleneckStructure): number => {
    if (!bottlenecks) return 1.0;
    for (let i = 0; i < bottlenecks.length; i++) {
      if (bottlenecks[i].structure === s) return bottlenecks[i].staffingRatio;
    }
    return sys.workforceTiers?.highEraStaffingMult ?? civ.workforce?.highEraStaffingMult ?? 1.0;
  };
  const officeMult = getBottleneckMult('office_tower');
  const mageMult = getBottleneckMult('mage_tower');
  const domeMult = getBottleneckMult('botanical_dome');
  const spaceMult = getBottleneckMult('spaceport');
  const dataCenterMult = getBottleneckMult('data_center');
  const pharmaMult = getBottleneckMult('pharma_lab');
  const electronicsMult = getBottleneckMult('electronics_plant');
  const pensionCostGold = computeTreasuryPensionDrag(sys.demographics ?? civ.demographics);
  const seaportReport =
    sys.seaportExport ??
    computeSeaportExportReport(
      ctx,
      civ,
      sys.domesticGoodsProduced ?? sys.goodsProduced,
      sys.goodsDemanded,
      deityMods.seaportGoldMult *
        (stat.hasPoseidonHarbor ? 1.25 : 1.0) *
        (civ.seaportCharterMult ?? 1.0)
    );

  let contractGold = 0;
  let contractFood = 0;
  let contractStone = 0;
  for (const ct of contracts) {
    if (!ct.active) continue;
    contractGold += ct.goldDeltaPerTick;
    if (ct.kind === 'import_food') contractFood += ct.ratePerTick;
    else if (ct.kind === 'import_stone') contractStone += ct.ratePerTick;
  }

  const harvestBase =
    (stat.farmLevels * (2.6 + eraWeight(civ.era) * 0.5) + stat.agriFoodBonus + stat.dirtRuralBonus * 0.65) *
    seasonMods.harvestMult *
    deityMods.harvestMult *
    macroHarvestMult;
  const shrineWt = stat.shrines + stat.shrineYieldDelta;
  const theaterWt = stat.theaters + stat.theaterYieldDelta;
  const sanctumWt = stat.sanctums + stat.sanctumYieldDelta;
  const postOfficeWt = stat.postOffices + stat.postOfficeYieldDelta;
  const manorWt = stat.manors + stat.manorYieldDelta;
  const stadiumWt = stat.stadiums + stat.stadiumYieldDelta;
  const operaWt = stat.operaHouses + stat.operaYieldDelta;
  const biodomeWt = stat.biodomes + stat.biodomeYieldDelta;
  const airportWt = stat.airports + stat.airportYieldDelta;
  const spaceportWt = stat.spaceports + stat.spaceportYieldDelta;
  const trainStationWt = stat.trainStations + stat.trainStationYieldDelta;
  const grandCentralWt = stat.grandCentrals + stat.grandCentralYieldDelta;
  const libraryWt = stat.libraries + stat.libraryYieldDelta;
  const scienceHallWt = stat.scienceHalls + stat.scienceHallYieldDelta;
  const lectureHallWt = stat.lectureHalls + stat.lectureHallYieldDelta;
  const campusLoreMult = civ.campusSynergy?.loreMult ?? 1.0;

  const fishChain =
    stat.fishingWharves > 0 || stat.canneries > 0
      ? evaluateFishingChain(ctx, civ, stat.fishingWharfTiles, stat.canneryTiles)
      : null;

  const food =
    1.5 +
    harvestBase +
    stat.granaries * 2.5 +
    stat.warehouses * 1.2 +
    stat.compostLotCap * 2.2 +
    stat.specialtyFoodBonus +
    (fishChain ? fishChain.rawCatchPerTick + fishChain.preservedFoodBonusPerTick : 0) +
    stat.packFoodBonus +
    biodomeWt * 2.0 * domeMult +
    (stat.hasPoseidonHarbor ? 6 : 0) +
    (stat.hasWorldTree ? 14 : 0) +
    contractFood;
  const foodConsumed = sys.foodConsumedPerTick;
  const netFood = food - foodConsumed;

  const gridIndMult = civ.utilityPeakReport?.industrialOutputMult ?? 1.0;
  const indOutputMult =
    nightMods.industrialDayMult *
    deityMods.goodsOutputMult *
    gridIndMult *
    sanctions.domesticIndustryMult;
  const wood =
    (1.2 +
      stat.mills * 3.0 +
      stat.workshops * 2.4 +
      stat.warehouses * 1.6 +
      stat.factories * 3.2 +
      stat.specialtyWoodBonus +
      stat.recyclingCenters * 1.4 +
      stat.forestryWoodBonus +
      stat.dirtRuralBonus * 0.55) *
      staffing *
      powerBoost *
      roadPenalty *
      indOutputMult +
    (stat.hasTitanFoundry ? 14 : 0);
  const stone =
    (0.8 +
      stat.mines * 2.4 +
      stat.forges * 1.8 +
      stat.workshops * 1.4 +
      stat.factories * 4.2 +
      stat.specialtyStoneBonus +
      stat.electronicsStoneBonus * electronicsMult +
      stat.recyclingCenters * 1.2 +
      stat.plasmaLotCap * 2.5 +
      stat.miningStoneBonus) *
      staffing *
      powerBoost *
      roadPenalty *
      indOutputMult +
    (stat.hasTitanFoundry ? 16 : 0) +
    contractStone;
  const borderTourismGold = civ.population >= 8 ? conns.length * 1.4 : 0;
  const nightOwlRetailMult = getNightOwlCommercialMultiplier(
    nightMods.isNight,
    ctx.transitLines,
    civ.id,
    ctx.tiles,
    ctx.civs
  );
  const eco = civ.businessEcosystem;
  const ecoBonusGold = eco
    ? eco.anchorStoreHalos * 0.55 + Math.round((eco.hospitalityFootfallBonusPct / 100) * 3)
    : 0;
  const ecoShopMult = clamp(eco?.weightedOutputMult ?? 1.0, 0.85, 1.5);
  const ecoProcessorMult = clamp(eco?.weightedProcessorMult ?? 1.0, 1.0, 1.45);
  const tpAttendanceMult = Math.min(2.0, civ.themeParkSynergy?.attendanceMult ?? 1.0);
  const tpSpilloverMult =
    civ.themeParkSynergy && civ.themeParkSynergy.attractionsCount > 0
      ? 1 + Math.min(0.25, (civ.themeParkSynergy.commercialSpilloverPct ?? 0) * 0.0025)
      : 1.0;
  const tourRep = sys.tourism ?? civ.tourism;
  const tourEcon = tourRep?.economy;
  // Avoid double-counting leisureDistrictGold (already rolled into tourismReport.economy.grossTourismGold) with stat.tourismGoldBonus
  const districtTourismBonus = tourEcon
    ? Math.max(0, stat.tourismGoldBonus * heritageTourismMult - (tourRep?.leisureDistrictGold ?? 0))
    : stat.tourismGoldBonus * heritageTourismMult;
  const bankTradeMult = 1 + Math.min(0.12, stat.banks * 0.04);
  const disasterMods = getActiveDisasterModifiers(ctx, civ.id);
  const evacMods = evacuationEconomyModifiers(ctx, civ);
  let maxTraitOfficeBonus = 0;
  let maxTraitFreightBonus = 0;
  let maxTraitNightlifeBonus = 0;
  for (const dr of civ.neighborhoodReport?.districtReports ?? []) {
    const fx = emergentTraitEffects(dr.emergentTraits);
    if (fx.officeGoldBonus > maxTraitOfficeBonus) maxTraitOfficeBonus = fx.officeGoldBonus;
    if (fx.freightBonus > maxTraitFreightBonus) maxTraitFreightBonus = fx.freightBonus;
    if (fx.nightlifeGoldBonus > maxTraitNightlifeBonus) maxTraitNightlifeBonus = fx.nightlifeGoldBonus;
  }
  const traitOfficeMult = 1 + Math.min(0.12, maxTraitOfficeBonus);
  const traitPortMult = 1 + Math.min(0.14, maxTraitFreightBonus);
  const traitNightlifeMult = 1 + Math.min(0.12, maxTraitNightlifeBonus);
  // Shops share what people and visitors spend (cityMarket.ts), so more shops than customers earn less each.
  const market = marketRamp(ctx, civ);
  const shopGold = stat.marketLevels * 2.6 + stat.taverns * 2.4 + stat.emporiums * 6.5 + stat.specialtyComGoldBonus;
  const venueGold = stat.nightlifeEarning * 0.9;
  const shopCapacity = shopGold + venueGold;
  const wages = wageFactor(sys.jobsAvailable + (sys.crossCivLabor?.residentsWorkingAbroad ?? 0), sys.workforce);
  const spending = shopSpending(
    civ.population,
    wages,
    (tourEcon?.dayTripVisitors ?? 0) + (tourEcon?.overnightVisitors ?? 0)
  );
  const customers = 1 - market * (1 - shopIncomeMult(spending, shopCapacity));
  // Offices, banks and data centres share the trade of the city's own people and firms the same way.
  const { officeMult: telecomOfficeMult, techMult: telecomTechMult } = telecomOutputMultipliers(civ);
  const officeGold =
    stat.banks * 4.5 * telecomOfficeMult +
    stat.offices * 5.8 * macroOfficeMult * officeMult * traitOfficeMult * telecomOfficeMult +
    stat.businessParkGoldBonus * officeMult * traitOfficeMult * telecomOfficeMult +
    stat.dataCenterGoldBonus * dataCenterMult * traitOfficeMult * telecomTechMult;
  const clients = 1 - market * (1 - Math.min(1, shopIncomeMult(civ.population * OFFICE_TRADE_PER_RESIDENT * wages, officeGold)));
  // Factories earn on goods that find a buyer, and nobody earns fully with empty desks.
  const sales =
    1 - market * (1 - factorySalesMult(sys.domesticGoodsProduced ?? sys.goodsProduced, sys.goodsDemanded, conns.length > 0));
  const staffed = 1 - market * (1 - staffedShare(sys.jobsAvailable, sys.crossCivLabor?.sharedLaborPool ?? sys.workforce));
  const commercialGold =
    ((shopGold * customers +
      (stat.banks * 4.5 * telecomOfficeMult +
        stat.businessParkGoldBonus * officeMult * traitOfficeMult * telecomOfficeMult +
        stat.dataCenterGoldBonus * dataCenterMult * traitOfficeMult * telecomTechMult) *
        clients +
      ecoBonusGold) *
      ecoShopMult *
      tpSpilloverMult *
      bankTradeMult +
      stat.themeParkGoldBonus * tpAttendanceMult +
      stat.leisureGoldBonus +
      stat.packTourismGoldBonus +
      stat.offices * 5.8 * macroOfficeMult * officeMult * traitOfficeMult * telecomOfficeMult * clients +
      trainStationWt * 3.4 +
      grandCentralWt * 7.5 +
      airportWt * 4.2 +
      stat.stockExchanges * 9.0 +
      spaceportWt * 12.0 * spaceMult +
      stat.plazaComGoldBonus +
      stat.cobbleMarketBonus +
      stat.techBonus * officeMult * traitOfficeMult * telecomTechMult +
      stat.dataCenterTechBonus * dataCenterMult * telecomTechMult +
      districtTourismBonus +
      postOfficeWt * 2.6 +
      stat.museums * 4.5 * heritageTourismMult +
      venueGold * customers * traitNightlifeMult +
      stat.skyNeedles * 5.0 +
      stat.servicePlazaGold +
      borderTourismGold * heritageTourismMult) *
    staffing *
    staffed *
    retail *
    powerBoost *
    roadPenalty *
    exchangeGoldMult *
    factionMods.comTaxGoldMult *
    nightOwlRetailMult *
    disasterMods.commercialIncomeMult *
    evacMods.outputMult;
  const industrialAndCivicGold =
    (0.6 +
      (stat.townhouses * 0.9 + stat.villas * 1.8 + stat.apartments * 2.2) * (1 - market * (1 - HOME_RENT_SHARE)) +
      (stat.workshops * 1.2 +
        stat.warehouses * 2.8 +
        stat.factories * 4.8 +
        stat.forges * 2.2 +
        stat.specialtyIndGoldBonus +
        stat.pharmaLabGoldBonus * pharmaMult * telecomTechMult +
        stat.electronicsGoldBonus * electronicsMult * telecomTechMult) *
        indOutputMult *
        ecoProcessorMult *
        sales *
        staffed *
        disasterMods.industrialOutputMult *
        evacMods.outputMult +
      stat.docks * 2.2 * traitPortMult * disasterMods.coastalIncomeMult +
      (fishChain ? fishChain.canneryExportGoldPerTick * traitPortMult : 0) +
      theaterWt * 2.4 +
      stat.universities * 1.5 +
      stadiumWt * 5.5 +
      operaWt * 3.0 +
      manorWt * 3.2 +
      stat.courthouses * 2.0 +
      lighthouseGold(stat) +
      (civ.industryChains
        ? civ.industryChains.totalExportMarginGoldPerTick + civ.industryChains.totalLocalSalesGoldPerTick
        : 0)) *
    staffing;
  const megaWonderGold =
    (stat.hasSolarColossus ? 12 : 0) +
    (stat.hasPoseidonHarbor ? 16 : 0) +
    (stat.hasTitanFoundry ? 16 : 0);
  const commuteStats = civ.commuteStats ?? ctx.commuteStatsByCiv?.get(civ.id);
  const tollIncome = commuteStats
    ? Math.min(
        55,
        commuteStats.totalTollGold * 0.35 + (commuteStats.congestionZoneGold ?? 0) * 0.45
      )
    : 0;
  const parkingIncome = commuteStats
    ? Math.min(45, (commuteStats.parkingRevenueGold ?? 0) * 0.4)
    : 0;
  const transitNet = commuteStats
    ? Math.max(
        -commuteStats.transitUpkeepGold * 0.25,
        (commuteStats.transitFareGold - commuteStats.transitUpkeepGold) * 0.25
      )
    : 0;
  const dealsEff = computeActiveDealsEffects(civ);
  const regionalCompGold = civ.regionalCompetition?.competitionGoldPerTick ?? 0;
  const fallbackTourUpkeep =
    stat.regionalAirports * 2.5 +
    stat.intlAirports * 6.0 +
    stat.cruiseTerminals * 3.0 +
    stat.tourBusDepots * 1.5;
  const tourismGrossGold = tourEcon
    ? tourEcon.grossTourismGold
    : (tourRep?.totalTourismGold ?? 0);
  const tourismUpkeepGold = tourEcon
    ? tourEcon.infrastructureUpkeepGold
    : fallbackTourUpkeep;
  const tourismNetGold = tourEcon
    ? tourEcon.netTourismGold
    : Number((tourismGrossGold - tourismUpkeepGold).toFixed(2));
  const tourismLoopGold = tourismNetGold;
  const curationLoreBonus = sys.archaeology?.totalLoreBonus ?? civ.archaeology?.totalLoreBonus ?? 0;
  const curationFaithBonus = sys.archaeology?.totalFaithBonus ?? civ.archaeology?.totalFaithBonus ?? 0;
  const peakingFuelCost = civ.utilityPeakReport?.peakingFuelCostGold ?? 0;
  const rawMobilizationCost = civ.hazardReport?.mobilizationUpkeepGold ?? 0;
  // Checked together with the peaking fuel bill so the two can't jointly push the treasury negative. An unpaid
  // mode is stood down to Standby before the next hazard roll (disasters.ts standDownUnpaidEmergencyModes).
  const mobilizationCost =
    civ.gold >= rawMobilizationCost + peakingFuelCost ? rawMobilizationCost : 0;
  const baseNetGold =
    commercialGold +
    industrialAndCivicGold +
    tradeGold +
    seaportReport.goldPerTick *
      macroSeaportMult *
      sanctions.exportDragMult *
      getIncomingLeveragedSanctionDrag(ctx, civ) *
      traitPortMult *
      disasterMods.coastalIncomeMult +
    (civ.waterfront?.arcadeIncome ?? 0) + // [feat-living-waterfronts] arcade pier income
    contractGold +
    (labor?.netWageTaxGold ?? 0) +
    regionalCompGold +
    tourismLoopGold +
    (festBonuses?.goldBonus ?? 0) +
    megaWonderGold +
    tollIncome +
    parkingIncome +
    transitNet +
    dealsEff.goldPerTick +
    sys.taxGoldPerTick * exchangeGoldMult * factionMods.comTaxGoldMult -
    sys.ordinanceUpkeepPerTick -
    pensionCostGold -
    evacMods.upkeepGoldPerTick +
    (civ.wonderBuilt ? 6 : 0);
  // Peaking fuel, emergency mobilization and running costs are charged after the income floor so they draw on the treasury.
  // The floor is for civs without running costs; a city that pays its way can also lose money. It fades out with the
  // phase-in, so an old save that leaned on it is not in the red the moment it loads.
  const pays = paysRunningCosts(ctx, civ);
  const tally = { ...stat.runningCosts };
  if (pays) addTransitRunningCost(tally, ctx, civ);
  const ramp = runningCostRamp(civ.cityBills, ctx.totalTicks);
  const running = runningCostsNow(pays ? tally : emptyRunningCostTally(), ramp, getMayorMandateModifiers(civ).upkeepMult);
  const income = baseNetGold > 0 ? baseNetGold * charterMods.goldMult : baseNetGold;
  const floored = Math.max(0.2, income);
  const gold = (pays ? floored + (income - floored) * ramp : floored) - running.total - peakingFuelCost - mobilizationCost;
  const eduBudgetMult = getDepartmentBudgetMult(civ, 'educationHealth', 'education'); // [review-fix]
  const lore =
    (1.6 +
      shrineWt * 2.4 +
      stat.markets * 1.4 +
      stat.banks * 1.2 +
      stat.villas * 1.4 +
      stat.emporiums * 2.2 +
      stat.offices * 3.2 * officeMult +
      (stat.schools * 2.4 +
        stat.highSchools * 4.6 +
        stat.academies * (4.2 + eraWeight(civ.era) * 1.2) +
        stat.universities * 6.5) *
        eduBudgetMult +
      (civ.educationReport?.ladderTier === 3 ? 3.0 * eduBudgetMult : 0) +
      theaterWt * 1.8 +
      operaWt * 4.5 +
      biodomeWt * 4.0 * domeMult +
      manorWt * 2.0 +
      airportWt * 1.8 +
      stat.stockExchanges * 4.5 +
      spaceportWt * 11.0 * spaceMult +
      sanctumWt * 2.8 * mageMult +
      stat.hospitals * 1.4 +
      getCivExtensionTotals(ctx, civ.id).lorePerTick +
      postOfficeWt * 0.8 +
      libraryWt * 4.2 +
      scienceHallWt * 6.5 +
      lectureHallWt * 4.8 +
      stat.campusDorms * 1.5 +
      stat.campusQuads * 1.2 +
      stat.campusDistrictLoreBonus +
      stat.museums * 5.0 +
      stat.cathedrals * 3.0 +
      curationLoreBonus +
      stat.skyNeedles * 2.0 +
      stat.specialtyLoreBonus +
      stat.observatoryLoreBonus +
      stat.businessParkLoreBonus * officeMult +
      stat.dataCenterLoreBonus * dataCenterMult +
      stat.pharmaLabLoreBonus * pharmaMult +
      stat.electronicsLoreBonus * electronicsMult +
      stat.techBonus * 0.65 * officeMult +
      stat.dataCenterTechBonus * 0.65 * dataCenterMult +
      Math.min(18, civ.population * 0.12) +
      (stat.hasSolarColossus ? 12 : 0) +
      (stat.hasWorldTree ? 12 : 0) +
      (civ.wonderBuilt ? 5 : 0)) *
    deityMods.knowledgeMult *
    factionMods.loreMult *
    campusLoreMult;
  const structureFaith =
    shrineWt * 0.9 +
    theaterWt * 0.6 +
    operaWt * 1.4 +
    manorWt * 1.0 +
    spaceportWt * 2.2 * spaceMult +
    sanctumWt * 1.2 * mageMult +
    stat.wonders * 2.5 +
    stat.cathedrals * 2.6 +
    stat.campusChapels * 1.5 +
    curationFaithBonus +
    (stat.hasSolarColossus ? 4.5 : 0) +
    (stat.hasPoseidonHarbor ? 1.5 : 0) +
    (stat.hasTitanFoundry ? 2.0 : 0) +
    (stat.hasWorldTree ? 5.0 : 0) +
    (festBonuses?.faithBonus ?? 0);
  const chosenFaith =
    ((civ.id === ctx.chosenCivId ? 2.5 : 0) + structureFaith) *
    deityMods.faithRateMult *
    factionMods.faithMult *
    charterMods.faithMult *
    getMayorMandateModifiers(civ).faithMult;
  // Coal Mines: a flat load from each seam that still has coal (no staffing or power factor), never more than the seam
  // holds. A city from before coal existed has no stockpile to add it to, so it digs nothing, and only the player's
  // city digs at all (see civMinesCoal).
  let coal = 0;
  if (civMinesCoal(ctx, civ)) {
    for (let i = 0; i < stat.coalSeams.length; i++) {
      const seam = stat.coalSeams[i];
      if (seam.resourceNode === 'coal' && seam.resourceAmount > 0) {
        coal += Math.min(COAL_MINE_YIELD_PER_TICK, seam.resourceAmount);
      }
    }
  }
  // Oil Derricks: the same flat load per field that still has oil, never more than the field holds. Reads only.
  let oil = 0;
  if (civPumpsOil(ctx, civ)) {
    for (let i = 0; i < stat.oilFields.length; i++) {
      const field = stat.oilFields[i];
      if (field.resourceNode === 'oil' && field.resourceAmount > 0) {
        oil += Math.min(OIL_DERRICK_YIELD_PER_TICK, field.resourceAmount);
      }
    }
  }
  return {
    food,
    foodConsumed,
    netFood,
    wood,
    stone,
    coal,
    oil,
    gold,
    running,
    shopCapacity,
    spending,
    tourismGrossGold,
    tourismUpkeepGold,
    tourismNetGold,
    lore,
    structureFaith,
    chosenFaith,
  };
}

export function evaluateTileUpgradeFactors(
  ctx: WorldContext,
  t: Tile
): {
  hasRoad: boolean;
  hasWater: boolean;
  hasSupply: boolean;
  hasCivicAura: boolean;
  needsPower: boolean;
  hasPower: boolean;
} {
  const { x, y, ownerCivId: ownerId } = t;
  const hasRoad =
    Boolean(t.roadConnected) ||
    hasNearbyTile(
      ctx.tiles,
      x,
      y,
      1.6,
      (s) =>
        s.buildProgress >= 100 &&
        (isRoadPassable(s) ||
          s.structure === 'town_hall' ||
          s.structure === 'pedestrian_street' ||
          s.structure === 'transit_depot' ||
          s.structure === 'metro_station' ||
          Boolean(s.hasSubwayStation))
    );
  const hasWater =
    t.moisture >= 40 ||
    (Boolean(t.roadConnected) && Boolean(t.watered)) ||
    hasNearbyTile(
      ctx.tiles,
      x,
      y,
      3.2,
      (s) => s.elevation === 0 || hasWaterConduit(s)
    );
  const ownerCiv = ownerId !== null ? ctx.getCiv(ownerId) : undefined;
  const needsPower = Boolean(ownerCiv && ownerCiv.era >= 2);
  const hasPower = Boolean(t.powered);
  const hasSupply =
    t.structure === 'farm'
      ? t.fertility >= 55 ||
        hasNearbyTile(
          ctx.tiles,
          x,
          y,
          4.5,
          (s) => s.ownerCivId === ownerId && s.buildProgress >= 100 && s.structure === 'granary'
        )
      : hasNearbyTile(
          ctx.tiles,
          x,
          y,
          4.5,
          (s) =>
            s.ownerCivId === ownerId &&
            s.buildProgress >= 100 &&
            (s.structure === 'granary' ||
              s.structure === 'market' ||
              s.structure === 'warehouse' ||
              s.structure === 'freight_depot' ||
              s.structure === 'rail_transfer_yard' ||
              s.structure === 'refinery' ||
              s.structure === 'cargo_quay' ||
              s.structure === 'emporium' ||
              s.structure === 'department_store' ||
              s.structure === 'food_plant' ||
              s.structure === 'brewery' ||
              s.structure === 'furniture_mill' ||
              s.structure === 'textile_plant' ||
              s.structure === 'electronics_plant' ||
              s.structure === 'logistics_hub' ||
              s.structure === 'pharma_lab' ||
              s.structure === 'auto_plant' ||
              s.structure === 'steel_mill' ||
              s.structure === 'semiconductor_fab' ||
              ((t.structure === 'market' ||
                t.structure === 'bank' ||
                t.structure === 'emporium' ||
                t.structure === 'bistro' ||
                t.structure === 'grocer' ||
                t.structure === 'taproom' ||
                t.structure === 'cocktail_bar' ||
                t.structure === 'boutique_arcade' ||
                t.structure === 'business_park' ||
                t.structure === 'showroom' ||
                t.structure === 'data_center' ||
                t.structure === 'department_store') &&
                (s.structure === 'town_hall' ||
                  s.structure === 'dock' ||
                  s.structure === 'cargo_seaport' ||
                  s.structure === 'ferry_terminal' ||
                  s.structure === 'ferry_transit_hub')))
        );
  const isResTarget = isResidentialServiceTarget(t);
  const hasCivicAura =
    t.blessedTimer > 0 ||
    hasNearbyTile(
      ctx.tiles,
      x,
      y,
      5.0,
      (s) =>
        s.ownerCivId === ownerId &&
        s.buildProgress >= 100 &&
        ((isResTarget &&
          (s.structure === 'hospital' ||
            s.structure === 'school' ||
            s.structure === 'high_school' ||
            s.structure === 'academy' ||
            s.structure === 'library' ||
            s.structure === 'science_hall' ||
            s.structure === 'lecture_hall' ||
            s.structure === 'university')) ||
          s.structure === 'amphitheater' ||
          s.structure === 'gallery_loft' ||
          s.structure === 'shrine' ||
          s.structure === 'park' ||
          s.structure === 'campsite' ||
          s.structure === 'naturist_camp' ||
          s.structure === 'beach_resort' ||
          s.structure === 'zoo' ||
          s.structure === 'theme_park_gate' ||
          s.structure === 'roller_coaster' ||
          s.structure === 'ferris_wheel' ||
          s.structure === 'water_park' ||
          s.structure === 'theme_plaza' ||
          s.structure === 'power_plant' ||
          s.structure === 'metro_station' ||
          Boolean(s.hasSubwayStation) ||
          s.structure === 'stadium' ||
          s.structure === 'arena' ||
          s.structure === 'art_museum' ||
          s.structure === 'natural_history_museum' ||
          s.structure === 'opera_house' ||
          s.structure === 'botanical_dome' ||
          s.structure === 'mayors_manor' ||
          s.structure === 'grand_central' ||
          s.structure === 'grand_central_hall' ||
          s.structure === 'transit_hub' ||
          s.structure === 'ferry_transit_hub' ||
          s.structure === 'stock_exchange' ||
          s.structure === 'courthouse' ||
          s.structure === 'museum' ||
          s.structure === 'cathedral' ||
          s.structure === 'observation_tower' ||
          s.structure === 'spaceport' ||
          s.structure === 'wonder' ||
          isMegaWonder(s.structure))
    );
  return { hasRoad, hasWater, hasSupply, hasCivicAura, needsPower, hasPower };
}

export interface EconomyBreakdown {
  foodPerTick: number;
  foodConsumedPerTick: number;
  netFoodPerTick: number;
  woodPerTick: number;
  stonePerTick: number;
  /** Tons of coal the Coal Mines dig each tick (0 for a city with no coal stock). */
  coalPerTick: number;
  /** Gold the coal stockpile sells for this tick, after this tick's digging is added (0 for a city with no coal stock). */
  coalSalesGoldPerTick: number;
  /** Tons of oil the Oil Derricks pump each tick (0 for a city with no oil stock). */
  oilPerTick: number;
  /** Gold the oil stockpile sells for this tick, after this tick's pumping is added (0 for a city with no oil stock). */
  oilSalesGoldPerTick: number;
  /** True while a finished Oil Refinery stands: oil sells at the refined price. [feat-resource-deposits-oil] */
  oilRefined: boolean;
  /** Tons of oil the gas power plants burned in place of gold on the last bill (0 for a city with no oil stock). */
  oilBurnedPerTick: number;
  /**
   * Food a tick the player's fishing boats have been landing from shoals, smoothed and to one decimal. 0 for a rival, and 0
   * right after a load (the rate is never saved). It is on top of `netFoodPerTick`, which stays a pure function of buildings.
   * [feat-resource-deposits-fish-game]
   */
  fishingPerTick: number;
  /** The same for the player's hunters: food a tick brought home from deer. 0 for a rival and right after a load. */
  huntingPerTick: number;
  /** The player's finished Hunting Lodges (0 for a rival), for the Food chip's tooltip. */
  huntingLodges: number;
  /** Net gold a tick from the economy step, after `runningCostsPerTick`. */
  goldPerTick: number;
  /** What buildings, roads and services cost to run this tick (0 for a civ that does not pay). */
  runningCostsPerTick: number;
  /** What the city market sold less what it bought last tick (sim/cityMarket.ts). Not inside `goldPerTick`. */
  marketGoldPerTick: number;
  /** What it delivered, sold and let spoil last tick. Not inside the food, wood and stone rates above. */
  marketWoodPerTick: number;
  marketStonePerTick: number;
  marketFoodBoughtPerTick: number;
  marketFoodSoldPerTick: number;
  marketFoodSpoiledPerTick: number;
  taxGoldPerTick: number;
  ordinanceUpkeepPerTick: number;
  tradeGoldPerTick: number;
  tourismGrossGoldPerTick: number;
  tourismUpkeepGoldPerTick: number;
  tourismNetGoldPerTick: number;
  lorePerTick: number;
  faithPerTick: number;
  systems: CitySystemsReport;
  counts: {
    residential: number;
    commercial: number;
    industrial: number;
    farms: number;
    civic: number;
    defense: number;
    roads: number;
    blueprints: number;
  };
}

/**
 * Computes passive per-tick resource yields and grouped district counts for a civilization.
 */
export function computeEconomyBreakdown(
  ctx: WorldContext,
  civ: Civilization,
  sysOpt?: CitySystemsReport,
  statOpt?: { stat: CivStructureCounts; wonderPresent: boolean }
): EconomyBreakdown {
  let stat: CivStructureCounts;
  let wonderPresent = civ.wonderBuilt;
  let pendingResCells = 0;
  let pendingComCells = 0;
  let pendingIndCells = 0;
  if (statOpt) {
    stat = statOpt.stat;
    wonderPresent = wonderPresent || statOpt.wonderPresent;
  } else {
    stat = createEmptyCounts();
    for (let y = 0; y < MAP_SIZE; y++) {
      for (let x = 0; x < MAP_SIZE; x++) {
        const t = ctx.tiles[y][x];
        if (t.ownerCivId !== civ.id || t.structure === 'none' || t.structure === 'ruins') continue;
        if (t.buildProgress < 100) {
          if (isMultiTilePrimary(t)) {
            stat.blueprints++;
            const zCat = getStructureZoneCategory(t.structure);
            if (zCat !== 'none') {
              const { w: mw, h: mh } = getMultiTileSize(t);
              const area = mw * mh;
              if (zCat === 'mixed') {
                pendingResCells += area;
                pendingComCells += area;
              } else if (zCat === 'residential') pendingResCells += area;
              else if (zCat === 'commercial') pendingComCells += area;
              else if (zCat === 'industrial') pendingIndCells += area;
            }
          }
          continue;
        }
        accumulateStructureCount(ctx, stat, t);
        if (t.viaductHalt === true && isViaductStation(t)) stat.trainStations++;
        if (t.structure === 'wonder') wonderPresent = true;
      }
    }
  }

  let tradeGold = 0;
  for (const r of ctx.tradeRoutes) tradeGold += tradeRouteGoldFor(ctx, r, civ.id);

  const sys = sysOpt ?? evaluateCitySystems(ctx).get(civ.id) ?? createEmptyReport(ctx, civ);
  const effectiveCiv = wonderPresent === civ.wonderBuilt ? civ : { ...civ, wonderBuilt: wonderPresent };
  const raw = computeRawYields(ctx, effectiveCiv, stat, tradeGold, sys);
  const exchangeGoldMult = stat.stockExchanges > 0 ? 1.18 : 1.0;
  const round1 = (v: number): number => Math.round(v * 10) / 10;
  const market = usesCityMarket(ctx, civ) ? civ.cityMarket : undefined;
  const landedRate = (v: number | undefined): number => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? round1(v) : 0);

  return {
    foodPerTick: round1(raw.food),
    foodConsumedPerTick: round1(raw.foodConsumed),
    netFoodPerTick: round1(raw.netFood),
    woodPerTick: round1(raw.wood),
    stonePerTick: round1(raw.stone),
    coalPerTick: round1(raw.coal),
    // The same sale the income step makes, worked out on the stock it will hold after digging; nothing is changed here.
    coalSalesGoldPerTick: civMinesCoal(ctx, civ)
      ? round1(
          coalSaleForPolicy(
            coalLeftForSale(civ) + raw.coal,
            civ.coalTradePolicy ?? 'export'
          ).gold
        )
      : 0,
    oilPerTick: round1(raw.oil),
    // The same sale the income step makes, at the refined price while a finished Refinery stands, on what is left after the
    // gas plants burn their oil and the derricks pump.
    oilSalesGoldPerTick: civPumpsOil(ctx, civ)
      ? round1(
          oilSaleForPolicy(
            oilLeftForSale(civ, civ.gasOilBurnedTons ?? 0) + raw.oil,
            stat.refineries > 0,
            civ.oilTradePolicy ?? 'export'
          ).gold
        )
      : 0,
    oilRefined: civPumpsOil(ctx, civ) && stat.refineries > 0,
    oilBurnedPerTick: civPumpsOil(ctx, civ) ? round1(Math.min(civ.gasOilBurnedTons ?? 0, civ.oil ?? 0)) : 0,
    // [feat-resource-deposits-fish-game] Only the player's boats and hunters land food; an unset, damaged or negative rolling
    // rate (a fresh load has none) counts as 0.
    fishingPerTick: civFishesShoals(ctx, civ) ? landedRate(civ.fishingRate) : 0,
    huntingPerTick: civFishesShoals(ctx, civ) ? landedRate(civ.huntingRate) : 0,
    huntingLodges: civFishesShoals(ctx, civ) ? stat.huntingLodges : 0,
    goldPerTick: round1(raw.gold),
    marketGoldPerTick: round1((market?.goldEarned ?? 0) - (market?.goldSpent ?? 0)),
    marketWoodPerTick: round1(market?.bought.wood ?? 0),
    marketStonePerTick: round1(market?.bought.stone ?? 0),
    marketFoodBoughtPerTick: round1(market?.bought.food ?? 0),
    marketFoodSoldPerTick: round1(market?.foodSold ?? 0),
    marketFoodSpoiledPerTick: round1(market?.foodSpoiled ?? 0),
    runningCostsPerTick: round1(raw.running.total),
    taxGoldPerTick: round1(
      sys.taxGoldPerTick * exchangeGoldMult * getFactionYieldModifiers(effectiveCiv).comTaxGoldMult
    ),
    ordinanceUpkeepPerTick: round1(sys.ordinanceUpkeepPerTick),
    tradeGoldPerTick: round1(tradeGold),
    tourismGrossGoldPerTick: round1(raw.tourismGrossGold),
    tourismUpkeepGoldPerTick: round1(raw.tourismUpkeepGold),
    tourismNetGoldPerTick: round1(raw.tourismNetGold),
    lorePerTick: round1(raw.lore),
    faithPerTick: round1(raw.chosenFaith),
    systems: sys,
    counts: {
      residential:
        Math.max(
          stat.resLotCells,
          Math.round(stat.houses + stat.townhouses + stat.villas + stat.apartments)
        ) + pendingResCells,
      commercial:
        Math.max(
          stat.comLotCells,
          Math.round(
            stat.markets +
              stat.taverns +
              stat.banks +
              stat.emporiums +
              stat.offices +
              stat.specialtyComCount +
              stat.nightlifeVenues +
              stat.docks +
              stat.cargoSeaports +
              stat.airports +
              stat.grandHotels +
              stat.stockExchanges +
              stat.spaceports
          )
        ) + pendingComCells,
      industrial:
        Math.max(
          stat.indLotCells,
          Math.round(
            stat.mills +
              stat.mines +
              stat.coalMines +
              stat.oilDerricks +
              stat.workshops +
              stat.warehouses +
              stat.factories +
              stat.forges +
              stat.specialtyIndCount
          )
        ) + pendingIndCells,
      farms: stat.farms,
      civic:
        stat.halls +
        stat.shrines +
        stat.schools +
        stat.highSchools +
        stat.academies +
        stat.universities +
        stat.libraries +
        stat.campusDorms +
        stat.scienceHalls +
        stat.lectureHalls +
        stat.campusQuads +
        stat.campusFields +
        stat.theaters +
        stat.sanctums +
        stat.granaries +
        stat.hospitals +
        stat.aqueducts +
        stat.parks +
        stat.beachResorts +
        stat.zoos +
        stat.themeParkCount +
        stat.powerPlants +
        stat.substations +
        stat.transitDepots +
        stat.metroStations +
        stat.trainStations +
        stat.fireStations +
        stat.policeStations +
        stat.recyclingCenters +
        stat.compostYards +
        stat.plasmaGasifiers +
        stat.stadiums +
        stat.operaHouses +
        stat.biodomes +
        stat.manors +
        stat.grandCentrals +
        stat.ferryTerminals +
        stat.regionalAirports +
        stat.intlAirports +
        stat.cruiseTerminals +
        stat.tourBusDepots +
        stat.courthouses +
        stat.postOffices +
        stat.museums +
        stat.cathedrals +
        stat.skyNeedles +
        stat.servicePlazas +
        stat.megaWonders +
        stat.wonders,
      defense: stat.barracks + stat.towers + stat.citadels + stat.seaForts + stat.walls,
      roads: stat.roads,
      blueprints: stat.blueprints,
    },
  };
}
