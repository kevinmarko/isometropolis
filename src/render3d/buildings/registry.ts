/**
 * Exhaustive 81-StructureType coverage registry for M2 3D buildings & parks.
 * Partition: 1 empty ('none') + 11 M1 transport ('roads3d.ts') + 1 park ('vegetation3d.ts'+'buildings3d.ts') + 68 M2 buildings = 81.
 */
import { collectLotRailSockets } from '../roads/railGeom.ts';
import { resolveStationElevationMode } from '../../sim/stationAlignment.ts';
import type { DistrictArchTheme, StructureType, Tile } from '../../types.ts';
import type { Lot } from './kit.ts';
import { MODULAR_BUILDERS, ModularStructureType } from './modular.ts';
import { INDUSTRIAL_BUILDERS, IndustrialStructureType } from './industrial.ts';
import { CIVIC_BUILDERS, CivicStructureType } from './civic.ts';
import { LANDMARK_BUILDERS, LandmarkStructureType } from './landmarks.ts';
import { WONDER_BUILDERS, WonderStructureType } from './wonders.ts';
import { UTILITY_PLANT_BUILDERS, UtilityPlantStructureType } from './utilityPlants.ts';
import { NIGHTLIFE_BUILDERS, NightlifeBuilderType } from './nightlife.ts';
import { BUSINESS_BUILDERS, BusinessStructureType } from './businesses.ts';
import { PARK_ATTRACTION_BUILDERS, ParkAttractionStructureType } from './parksAndAttractions.ts';
import { VENUE_BUILDERS, VenueStructureType } from './venues.ts';
import { TOURISM_TRANSPORT_BUILDERS, TourismTransportStructureType } from './tourismTransport.ts';
// [feat-aviation]
import { AVIATION_BUILDERS, type AviationStructureType } from './aviationBuildings.ts';
// [/feat-aviation]
import { SEAPORT_BUILDERS, type SeaportStructureType } from './seaportBuildings.ts';
import { CLEAN_TECH_BUILDERS, type CleanTechStructureType } from './cleanTech/index.ts';
import { TRANSIT_ENGINEERING_BUILDERS, type TransitEngineeringStructureType } from './transitEngineering.ts';
import { GRAND_CENTRAL_HALL_BUILDERS, type GrandCentralHallStructureType } from './grandCentralHall.ts';
import { TRANSIT_HUB_BUILDERS, type TransitHubStructureType } from './transitHubBuildings.ts';
import { NATURE_RESERVE_BUILDERS, reserveDomeVariant, type NatureReserveStructureType } from './natureReserveBuildings.ts';
import { WATERFRONT_BUILDERS, type WaterfrontStructureType } from './waterfrontBuildings.ts';
import { WAR_MEMORIAL_BUILDERS, type WarMemorialStructureType } from './warMemorialBuilding.ts';
import { SOVEREIGN_MONUMENT_BUILDERS, type SovereignMonumentStructureType } from './sovereignMonument.ts'; // [feat-treasury-sinks]
import { OIL_BUILDERS, type OilStructureType } from './oilBuildings.ts'; // [feat-resource-deposits-oil]
import { COAL_BUILDERS, type CoalStructureType } from './coalBuildings.ts';
import { HUNTING_BUILDERS, type HuntingStructureType } from './huntingBuildings.ts'; // [feat-resource-deposits-fish-game]
import { PHASE3_BUILDERS, type Phase3StructureType } from './phase3Structures.ts'; // [feat-phase3-buildings]
import { MODULAR_INDUSTRY_BUILDERS, type ModularIndustryStructureType } from './modularIndustry.ts'; // [feat-modular-industry]
import { TELECOM_AND_JUSTICE_BUILDERS, type TelecomAndJusticeStructureType } from './telecomAndJustice.ts'; // [feat-telecom-corrections]
import { DISASTER_PREP_BUILDERS, type DisasterPrepStructureType } from './disasterPrep.ts'; // [feat-disaster-prep]
import { HYDRO_DAM_BUILDERS, type HydroDamStructureType } from './hydroDam.ts'; // [feat-hydro-dam]
import { EMERGENCY_HEALTH_BUILDERS, type EmergencyHealthStructureType } from './emergencyHealthBuildings.ts';
import { ALPINE_EXPO_BUILDERS, type AlpineExpoStructureType } from './alpineExpoBuildings.ts';
import { AGRI_COASTAL_CULTURE_BUILDERS, type AgriCoastalCultureStructureType } from './agriCoastalCultureBuildings.ts';
import { SERVICE_EXTENSION_BUILDERS, type ServiceExtensionStructureType } from './serviceExtensionBuildings.ts';
import { lotDistrict, VisualDistrict } from './districtStyle.ts';
import {
  buildCorrugatedShed,
  buildGlassOffice,
  buildLoftWarehouse,
  buildArtDecoOffice,
  buildBrutalistOffice,
  buildChicagoOffice,
  buildCornerCafe,
  buildDiner,
  buildFinOffice,
  buildMarketHall,
  buildModernistVilla,
  buildPrairieVilla,
  buildStripMall,
  buildMidRiseOffice,
  buildMixedBlock,
  buildMixedTower,
  buildMixedUse,
  buildShopRow,
  buildShophouse,
  buildStreamlineOffice,
  buildParisianBlock,
  buildPodiumTower,
} from './archetypes.ts';
import { effectiveDesignSeed, latticeXY, scatteredLattice, seededR } from './designSeed.ts';
import { tileBaseY } from '../coords3d.ts';
import { cornerSide, coreFactor, frontRot, hash01, resolveStyle, waterWorldSides } from './kit.ts';
import {
  buildBandshell,
  buildBeauxArtsOpera,
  buildBiomeDomes,
  buildBusGarage,
  buildFootballGround,
  buildMetroPavilion,
  buildTudorManor,
} from './civicVariants.ts';
import {
  buildBondedWarehouse,
  buildDaylightFactory,
  buildDistributionCentre,
  buildMaltings,
  buildQuonsetWorkshop,
  buildTankFarm,
  buildTextileMill,
  buildWorkingQuay,
} from './industrialVariants.ts';
import { buildDairyFarm, buildGrainFarm, buildLonghouseFarm, buildOrchard, buildVineyard } from './ruralVariants.ts';
import { buildCoalStation, buildGasworks } from './powerVariants.ts';
import { buildBrickSubstation, buildGisHall, buildPumpingStation, buildTransmissionYard, isLoneAqueduct } from './utilityVariants.ts';
import { resourceVariant } from './resourceVariants.ts';
import { buildBrickBourse, buildDriveUpBank, buildJewelBoxBank, buildPalazzoBank, buildTradingPavilion } from './commerceVariants.ts';
import { buildCrossDock, buildDecoGarage, buildDropOffCentre, buildGoodsShed, buildParkAndRide, buildScrapYard } from './logisticsVariants.ts';
import { pickExtractionVariant } from './extractionVariants.ts';
import { pickWorkshopVariant } from './workshopVariants.ts';
import { pickShopVariant } from './shopVariants.ts';
import { pickHomeVariant } from './homeVariants.ts';
import { pickSc3kVariant } from './sc3kVariants.ts';
import {
  CIVIC_STYLE_TYPES_STATIC as CIVIC_STYLE_TYPES,
  COMMERCIAL_INDUSTRIAL_VARIANT_TYPES_STATIC as COMMERCIAL_INDUSTRIAL_VARIANT_TYPES,
  describeExplicitWorldStyleBuilding,
  onCatalogRegistryChanged,
  pickExplicitWorldStyleVariant,
} from './catalogRegistry.ts';
import { catalogLook, hasCatalogLooks, hasCatalogType, type CityLook, type LookQuery } from './cityMix.ts';
import {
  describeBoardwalkStyle,
  describeFerryTerminalStyle,
  describeMarinaStyle,
  describePocketParkStyle,
} from './waterfrontParkStyles.ts';
import { marinaReach } from './civicKit.ts';
import { resolveBuildingPlacementRot, usesAutoAlignmentRot, type BuildingRot } from '../../sim/stationAlignment.ts';
import { stratifiedIndex, stratifiedPick } from './spatialVariety.ts';

export type LotBuilder = (lot: Lot) => void;
export type StructureRenderLayer = 'building' | 'park' | 'transport' | 'empty';

export type MixedUseStructureType = 'shophouse' | 'mixed_block' | 'mixed_tower';

export type M2BuildingStructureType =
  | ModularStructureType
  | MixedUseStructureType
  | IndustrialStructureType
  | CivicStructureType
  | LandmarkStructureType
  | WonderStructureType
  | UtilityPlantStructureType
  | NightlifeBuilderType
  | VenueStructureType
  | BusinessStructureType
  | ParkAttractionStructureType
  | TourismTransportStructureType
  | AviationStructureType // [feat-aviation]
  | SeaportStructureType
  | TransitEngineeringStructureType
  | GrandCentralHallStructureType
  | TransitHubStructureType
  | CleanTechStructureType
  | NatureReserveStructureType // [feat-living-waterfronts]
  | WaterfrontStructureType // [feat-living-waterfronts]
  | WarMemorialStructureType // [feat-war-economy]
  | SovereignMonumentStructureType // [feat-treasury-sinks]
  | OilStructureType // [feat-resource-deposits-oil]
  | CoalStructureType
  | HuntingStructureType // [feat-resource-deposits-fish-game]
  | Phase3StructureType // [feat-phase3-buildings]
  | ModularIndustryStructureType // [feat-modular-industry]
  | TelecomAndJusticeStructureType // [feat-telecom-corrections]
  | DisasterPrepStructureType // [feat-disaster-prep]
  | HydroDamStructureType // [feat-hydro-dam]
  | EmergencyHealthStructureType
  | AlpineExpoStructureType
  | AgriCoastalCultureStructureType
  | ServiceExtensionStructureType;

const BASE_BUILDERS: Record<M2BuildingStructureType, LotBuilder> = {
  ...MODULAR_BUILDERS,
  shophouse: buildShophouse,
  mixed_block: buildMixedBlock,
  mixed_tower: buildMixedTower,
  ...INDUSTRIAL_BUILDERS,
  ...CIVIC_BUILDERS,
  ...LANDMARK_BUILDERS,
  ...WONDER_BUILDERS,
  ...UTILITY_PLANT_BUILDERS,
  ...CLEAN_TECH_BUILDERS,
  ...NIGHTLIFE_BUILDERS,
  ...VENUE_BUILDERS,
  ...BUSINESS_BUILDERS,
  ...PARK_ATTRACTION_BUILDERS,
  ...TOURISM_TRANSPORT_BUILDERS,
  ...AVIATION_BUILDERS, // [feat-aviation]
  ...SEAPORT_BUILDERS,
  ...TRANSIT_ENGINEERING_BUILDERS,
  ...GRAND_CENTRAL_HALL_BUILDERS,
  ...TRANSIT_HUB_BUILDERS,
  ...NATURE_RESERVE_BUILDERS, // [feat-living-waterfronts]
  ...WATERFRONT_BUILDERS, // [feat-living-waterfronts]
  ...WAR_MEMORIAL_BUILDERS, // [feat-war-economy]
  ...SOVEREIGN_MONUMENT_BUILDERS, // [feat-treasury-sinks]
  ...OIL_BUILDERS, // [feat-resource-deposits-oil]
  ...COAL_BUILDERS,
  ...HUNTING_BUILDERS, // [feat-resource-deposits-fish-game]
  ...PHASE3_BUILDERS, // [feat-phase3-buildings]
  ...MODULAR_INDUSTRY_BUILDERS, // [feat-modular-industry]
  ...TELECOM_AND_JUSTICE_BUILDERS, // [feat-telecom-corrections]
  ...DISASTER_PREP_BUILDERS, // [feat-disaster-prep]
  ...HYDRO_DAM_BUILDERS, // [feat-hydro-dam]
  ...EMERGENCY_HEALTH_BUILDERS,
  ...ALPINE_EXPO_BUILDERS,
  ...AGRI_COASTAL_CULTURE_BUILDERS,
  ...SERVICE_EXTENSION_BUILDERS,
};

/**
 * AD5 (PR #3 review F2): "modest lot" signal for the mid-rise archetypes. `zoneDensity` is useless here (it is 3 for
 * every showcase apartment / emporium / office and 1 for nearly every organic one), so gate on the building's own
 * level (its built height: levels 1-2 are low and mid-rise) or on being out of the dense core, where even a
 * level-3 building is an everyday mid-rise rather than a landmark tower.
 */
export function isMidRiseLot(lot: Lot): boolean {
  return lot.level <= 2 || coreFactor(lot) < 0.3;
}

/**
 * A spatial gate for "this lot takes the special look, otherwise the base building or a catalog look".
 * An independent coin flip per lot puts two special lots side by side a quarter of the time at 50%. When the look is
 * not a custom roll, the gate is a checkerboard that drifts slowly (0.52 / 0.48 of a cycle per step along x / y), so
 * about `share` of lots pass and two orthogonal neighbours almost never both pass while `share` is at most 1/2.
 * It is deliberately not a small-modulus lattice: those lock onto any design pool whose size shares a factor with
 * them (an even pool behind a 2-way gate would never show half its looks). A custom `lot.r` (tests, pinned designs)
 * keeps the plain threshold.
 */
function thin(lot: Lot, customRng: boolean, v2: number, share: number, salt: number): boolean {
  if (customRng) return v2 < share;
  const [x, y] = latticeXY(lot);
  const v = 0.5 * (x + y) + 0.02 * (x - y) + salt * 0.6180339887;
  return v - Math.floor(v) < share;
}

/**
 * District identity (docs/features/buildings-districts.md): picks a district archetype or a style override
 * for the lot, or returns null to keep the base builder. Render-only; never touches the sim.
 */
export function districtVariant(st: M2BuildingStructureType, lot: Lot, d: VisualDistrict): LotBuilder | null {
  const roll = lot.r(401);
  // AD5 (docs/art-direction/ad5_building_variety.md): a second, independent roll picks the everyday variants
  const v2 = lot.r(402);
  const customRng = Math.abs(v2 - hash01(lot.tx, lot.ty, 402)) > 1e-9;
  const small = lot.w * lot.h <= 2;
  const mediumOrSmaller = lot.w * lot.h <= 4;
  // the new mid-rise archetypes take modest lots; the tall, central ones stay towers and courtyard blocks
  // coreFactor scans a tile window: compute it at most once per lot, and only if a branch needs it
  let cf: number | undefined;
  const core = (): number => (cf ??= coreFactor(lot));
  const midRise = (): boolean => lot.level <= 2 || core() < 0.3;
  switch (st) {
    case 'office_tower':
      if (d === 'financial' && roll < 0.36) {
        return stratifiedPick(
          [buildPodiumTower, buildFinOffice, buildGlassOffice, buildArtDecoOffice, buildStreamlineOffice, buildChicagoOffice],
          ...latticeXY(lot),
          403
        );
      }
      // outside the core: lower offices (ribbon-window, streamline moderne, terracotta fins, Deco, Brutalist, Chicago)
      // level-3 offices stay towers wherever they stand; low / mid-rise ones on <= 2x2 lots become the six everyday designs
      if (d !== 'financial' && mediumOrSmaller && lot.level <= 2 && v2 < 0.38 && core() < 0.45) {
        const pool = lot.era >= 4
          ? [buildMidRiseOffice, buildStreamlineOffice, buildFinOffice, buildArtDecoOffice, buildBrutalistOffice, buildChicagoOffice]
          : [buildMidRiseOffice, buildStreamlineOffice, buildFinOffice, buildArtDecoOffice, buildChicagoOffice];
        return stratifiedPick(pool, ...latticeXY(lot), 404);
      }
      return null;
    case 'apartment':
      if ((d === 'portFringe' || d === 'port') && roll < 0.22) return buildLoftWarehouse;
      if (d === 'oldtown') {
        if (small && v2 < 0.35 && cornerSide(lot) >= 0 && midRise()) return buildMixedUse;
        return (l) => BASE_BUILDERS.apartment({ ...l, style: 'medieval' });
      }
      if (lot.era >= 3 && lot.style !== 'glass' && lot.style !== 'pantheon' && (small || (mediumOrSmaller && lot.level <= 2)) && midRise() && core() < 0.55) {
        const share = lot.level <= 2 ? 0.3 : 0.24;
        if (v2 < share) {
          const pool = [buildMixedUse, buildParisianBlock];
          if (customRng) {
            return pool[Math.min(pool.length - 1, Math.floor((v2 / share) * pool.length))];
          }
          return stratifiedPick(pool, ...latticeXY(lot), 410);
        }
      }
      return null;
    case 'emporium':
      // shop-houses, high-street parades, and suburban strip malls for everyday <= 2x2 commercial lots (department store downtown)
      if (d !== 'financial' && lot.era >= 3 && mediumOrSmaller && core() < 0.55) {
        const share = lot.era >= 4 ? 0.36 : 0.32;
        if (v2 < share) {
          const suburban = lot.era >= 4 && core() < 0.35;
          const pool = suburban ? [buildMixedUse, buildShopRow, buildStripMall] : [buildMixedUse, buildShopRow];
          if (customRng) {
            return pool[Math.min(pool.length - 1, Math.floor((v2 / share) * pool.length))];
          }
          return stratifiedPick(pool, ...latticeXY(lot), suburban ? 408 : 409);
        }
      }
      return null;
    case 'market':
      // AD5 round 4: Victorian iron-and-glass market hall (stratified so neighboring markets never double-up)
      if (d === 'financial' || lot.era < 2 || lot.era > 4) return null;
      return customRng
        ? (thin(lot, customRng, v2, 0.25, 801) ? buildMarketHall : null)
        : (stratifiedIndex(...latticeXY(lot), 4, 423) === 0 ? buildMarketHall : null);
    case 'villa':
      // AD5 round 4: Prairie-school (era 3+) and Modernist (era 4+) villas; old town keeps its villas
      if (d === 'oldtown' || lot.era < 3 || v2 >= 0.28) return null;
      if (lot.era >= 4) {
        if (customRng) return v2 < 0.14 ? buildModernistVilla : buildPrairieVilla;
        return stratifiedPick([buildPrairieVilla, buildModernistVilla], ...latticeXY(lot), 412);
      }
      return buildPrairieVilla;
    case 'tavern':
      if (d === 'oldtown' && small && thin(lot, customRng, v2, 0.4, 851)) return buildMixedUse;
      if (d !== 'oldtown' && d !== 'financial' && lot.era >= 3 && small && v2 < 0.34) {
        if (lot.era >= 4) {
          if (customRng) return v2 < 0.17 ? buildCornerCafe : buildDiner;
          return stratifiedPick([buildCornerCafe, buildDiner], ...latticeXY(lot), 411);
        }
        return buildCornerCafe;
      }
      return null;
    // AD5 round 3: alternative civic / landmark designs (types the AD6 civic pass does not vary). Each keeps
    // the original design about half the time so cities differ; modern designs need era 4+.
    case 'stadium':
      // the modern oval bowl is the stadium; a four-stand football ground is the occasional alternative
      return lot.era >= 4 && thin(lot, customRng, v2, 0.2, 802) ? buildFootballGround : null;
    case 'opera_house':
      return thin(lot, customRng, v2, 0.5, 803) ? buildBeauxArtsOpera : null;
    case 'botanical_dome':
      // [feat-living-waterfronts] a dome touching a reserve trail/lodge/enclosure gets boardwalk stubs that meet the trail
      return reserveDomeVariant(lot) ?? (lot.era >= 4 && thin(lot, customRng, v2, 0.5, 804) ? buildBiomeDomes : null);
    case 'mayors_manor':
      return thin(lot, customRng, v2, 0.5, 805) ? buildTudorManor : null;
    case 'metro_station':
      return lot.era >= 4 && thin(lot, customRng, v2, 0.5, 806) ? buildMetroPavilion : null;
    case 'transit_depot':
      return lot.era >= 4 && thin(lot, customRng, v2, 0.5, 807) ? buildBusGarage : null;
    case 'amphitheater':
      return lot.era >= 4 && thin(lot, customRng, v2, 0.5, 808) ? buildBandshell : null;
    case 'townhouse':
      if (d === 'portFringe' && roll < 0.18) return buildLoftWarehouse;
      if (d === 'oldtown') return (l) => BASE_BUILDERS.townhouse({ ...l, style: 'medieval' });
      return null;
    case 'house':
      return d === 'oldtown' ? (l) => BASE_BUILDERS.house({ ...l, style: 'medieval', era: Math.max(2, l.era) }) : null;
    case 'warehouse':
      // AD5 round 5: dock warehouses on the old waterfront, tank farms in the modern port, balanced sheds/lofts inland
      // Inland lots leave ~74% of these rolls to the base design (the catalog's warehouses are drawn before this)
      if (d === 'port' && lot.era === 3) {
        if (!thin(lot, customRng, v2, 0.65, 871)) return null;
        if (customRng) return v2 < 0.42 ? buildBondedWarehouse : buildCorrugatedShed;
        return stratifiedPick([buildBondedWarehouse, buildCorrugatedShed], ...latticeXY(lot), 416);
      }
      if ((d === 'port' || d === 'portFringe') && lot.era >= 2 && lot.era <= 3 && thin(lot, customRng, v2, 0.5, 852)) return buildBondedWarehouse;
      if (d === 'port' && lot.era >= 4) {
        if (!thin(lot, customRng, v2, 0.55, 872)) return null;
        if (customRng) return v2 < 0.28 ? buildTankFarm : buildCorrugatedShed;
        return stratifiedPick([buildTankFarm, buildCorrugatedShed], ...latticeXY(lot), 415);
      }
      if (d !== 'port' && lot.era >= 4) {
        if (!thin(lot, customRng, v2, 0.26, 873)) return null;
        if (customRng) return v2 < 0.14 ? buildDistributionCentre : buildLoftWarehouse;
        return stratifiedPick([buildDistributionCentre, buildLoftWarehouse], ...latticeXY(lot), 417);
      }
      if (d !== 'port' && lot.era === 3 && roll < 0.14) return buildLoftWarehouse;
      return null;
    // AD5 round 5: industrial alternatives. Balanced so workshopVariants and sc3k both appear.
    case 'factory':
      if (lot.era === 2) return thin(lot, customRng, v2, 0.24, 809) ? buildTextileMill : null;
      if (lot.era === 3 && v2 < 0.44) {
        if (customRng) return v2 < 0.22 ? buildTextileMill : buildDaylightFactory;
        return stratifiedPick([buildTextileMill, buildDaylightFactory], ...latticeXY(lot), 418);
      }
      if (lot.era === 4) {
        return customRng
          ? (thin(lot, customRng, v2, 0.22, 810) ? buildDaylightFactory : null)
          : (stratifiedIndex(...latticeXY(lot), 5, 425) === 0 ? buildDaylightFactory : null);
      }
      return null;
    case 'workshop':
      if (lot.era < 3 || d === 'oldtown') return null;
      return customRng
        ? (thin(lot, customRng, v2, 0.25, 811) ? buildQuonsetWorkshop : null)
        : (stratifiedIndex(...latticeXY(lot), 4, 424) === 0 ? buildQuonsetWorkshop : null);
    case 'granary':
      return lot.era >= 2 && lot.era <= 4 && thin(lot, customRng, v2, 0.45, 812) ? buildMaltings : null;
    case 'quay':
      return d === 'port' && lot.era >= 3 && thin(lot, customRng, v2, 0.6, 813) ? buildWorkingQuay : null;
    // AD5 round 6: the agricultural edge and utilities. The base farm (homestead / windmill / barn / greenhouse)
    // and the base substation keep roughly 35-40% of lots in every era.
    case 'farm': {
      if (lot.era <= 1) return thin(lot, customRng, v2, 0.45, 814) ? buildLonghouseFarm : null;
      if (customRng) {
        if (lot.era === 2) return v2 < 0.3 ? buildLonghouseFarm : v2 < 0.45 ? buildOrchard : thin(lot, customRng, v2, 0.6, 815) ? buildVineyard : null;
        if (lot.era === 3) return v2 < 0.3 ? buildDairyFarm : v2 < 0.45 ? buildOrchard : thin(lot, customRng, v2, 0.6, 816) ? buildVineyard : null;
        return v2 < 0.25 ? buildGrainFarm : v2 < 0.45 ? buildDairyFarm : v2 < 0.55 ? buildOrchard : thin(lot, customRng, v2, 0.65, 817) ? buildVineyard : null;
      }
      if (v2 >= (lot.era >= 4 ? 0.65 : 0.6)) return null;
      if (lot.era === 2) return stratifiedPick([buildLonghouseFarm, buildOrchard, buildVineyard], ...latticeXY(lot), 405);
      if (lot.era === 3) return stratifiedPick([buildDairyFarm, buildOrchard, buildVineyard], ...latticeXY(lot), 406);
      return stratifiedPick([buildGrainFarm, buildDairyFarm, buildOrchard, buildVineyard], ...latticeXY(lot), 407);
    }
    case 'substation':
      if (lot.era <= 3) {
        if (customRng) return thin(lot, customRng, v2, 0.5, 818) ? buildBrickSubstation : null;
        return stratifiedPick([null, buildBrickSubstation], ...latticeXY(lot), 419);
      }
      if (lot.era === 4) {
        if (customRng) return v2 < 0.3 ? buildBrickSubstation : thin(lot, customRng, v2, 0.6, 819) ? buildTransmissionYard : null;
        return stratifiedPick([null, buildBrickSubstation, buildTransmissionYard], ...latticeXY(lot), 419);
      }
      // compact gas-insulated halls suit the dense core; open switching yards the edge
      if (d === 'financial') return thin(lot, customRng, v2, 0.75, 820) ? buildGisHall : null;
      if (customRng) return v2 < 0.3 ? buildTransmissionYard : thin(lot, customRng, v2, 0.6, 821) ? buildGisHall : null;
      return stratifiedPick([null, buildTransmissionYard, buildGisHall], ...latticeXY(lot), 420);
    case 'aqueduct':
      // only a lone tile (the base draws a castellum / water tower there); runs of aqueduct stay as they are
      return lot.era >= 3 && v2 < 0.55 && isLoneAqueduct(lot) ? buildPumpingStation : null;
    // power_plant is the Coal Power Plant now (utilities overhaul); wind, solar and gas are real types with their own
    // models (utilityPlants.ts), so only the coal-age looks remain here: town gas, then coal, then the domed base.
    case 'power_plant':
      if (lot.era <= 2) return thin(lot, customRng, v2, 0.4, 822) ? buildGasworks : null;
      if (lot.era === 3) {
        if (customRng) return v2 < 0.3 ? buildGasworks : thin(lot, customRng, v2, 0.65, 823) ? buildCoalStation : null;
        return stratifiedPick([null, buildGasworks, buildCoalStation], ...latticeXY(lot), 422);
      }
      return thin(lot, customRng, v2, 0.35, 824) ? buildCoalStation : null;
    // AD5 round 7. Banks read the district: a jewel-box bank is a small-town bank, not a financial-district one, and
    // a drive-up bank does not belong in the old town.
    case 'bank':
      if (lot.era <= 1) return null;
      if (lot.era === 2) return thin(lot, customRng, v2, 0.45, 825) ? buildPalazzoBank : null;
      if (lot.era === 3) {
        if (d === 'financial') return thin(lot, customRng, v2, 0.25, 826) ? buildPalazzoBank : null;
        if (!thin(lot, customRng, v2, 0.44, 874)) return null;
        if (customRng) return v2 < 0.22 ? buildPalazzoBank : buildJewelBoxBank;
        return stratifiedPick([buildPalazzoBank, buildJewelBoxBank], ...latticeXY(lot), 413);
      }
      if (lot.era === 4) {
        if (d === 'financial') return thin(lot, customRng, v2, 0.3, 827) ? buildDriveUpBank : null;
        if (d === 'oldtown') return thin(lot, customRng, v2, 0.3, 828) ? buildJewelBoxBank : null;
        if (!thin(lot, customRng, v2, 0.46, 875)) return null;
        if (customRng) return v2 < 0.23 ? buildJewelBoxBank : buildDriveUpBank;
        return stratifiedPick([buildJewelBoxBank, buildDriveUpBank], ...latticeXY(lot), 414);
      }
      return d !== 'oldtown' && thin(lot, customRng, v2, 0.45, 850) ? buildDriveUpBank : null;
    case 'stock_exchange':
      if (lot.era === 3 || lot.era === 4) return thin(lot, customRng, v2, 0.5, 829) ? buildBrickBourse : null;
      return lot.era >= 5 && thin(lot, customRng, v2, 0.55, 830) ? buildTradingPavilion : null;
    case 'recycling_center':
      if (lot.era === 2) return thin(lot, customRng, v2, 0.5, 831) ? buildScrapYard : null;
      if (lot.era === 3) return thin(lot, customRng, v2, 0.4, 832) ? buildScrapYard : null;
      if (lot.era === 4) return thin(lot, customRng, v2, 0.4, 833) ? buildDropOffCentre : null;
      return lot.era >= 5 && thin(lot, customRng, v2, 0.5, 834) ? buildDropOffCentre : null;
    case 'freight_depot':
      if (lot.era === 2 || lot.era === 3) return thin(lot, customRng, v2, 0.5, 835) ? buildGoodsShed : null;
      return lot.era >= 4 && thin(lot, customRng, v2, 0.5, 836) ? buildCrossDock : null;
    case 'parking_garage':
      if (lot.era === 3) return thin(lot, customRng, v2, 0.45, 837) ? buildDecoGarage : null;
      if (lot.era === 4) {
        if (customRng) return v2 < 0.3 ? buildDecoGarage : thin(lot, customRng, v2, 0.6, 838) ? buildParkAndRide : null;
        return stratifiedPick([null, buildDecoGarage, buildParkAndRide], ...latticeXY(lot), 421);
      }
      return lot.era >= 5 && thin(lot, customRng, v2, 0.45, 839) ? buildParkAndRide : null;
    // the resource trades pick their designs in resourceVariants.ts (its own file, to ease merges)
    case 'lumber_camp':
    case 'mine':
    case 'forge':
      return resourceVariant(st, lot, d);
    default:
      return null;
  }
}

const DISTRICT_TYPES = new Set<M2BuildingStructureType>(['office_tower', 'apartment', 'townhouse', 'house', 'villa', 'market', 'warehouse', 'quay', 'dock', 'emporium', 'tavern', 'shophouse', 'mixed_block', 'mixed_tower', 'stadium', 'opera_house', 'botanical_dome', 'mayors_manor', 'metro_station', 'transit_depot', 'amphitheater']);

/** AD5 round 5: industrial types that pick a variant design (kept apart from DISTRICT_TYPES to ease merges). */
const AD5_INDUSTRY_TYPES = new Set<M2BuildingStructureType>(['factory', 'workshop', 'granary']);

/** AD5 round 6: farm, utility and power types that pick a variant design (own set, again to ease merges). */
const AD5_RURAL_UTILITY_TYPES = new Set<M2BuildingStructureType>(['farm', 'substation', 'aqueduct', 'power_plant']);

/**
 * AD5 round 8: hand-made variety pickers, one per file (each owns its own lot.r salt range so its rolls stay
 * independent of districtVariant's). They only see lots that the catalog draw (`cityMix.ts`) and districtVariant
 * leave on the base design.
 */
const AD5_R8_PICKERS: ReadonlyArray<(st: StructureType, lot: Lot, d: VisualDistrict) => LotBuilder | null> = [
  pickExtractionVariant, // lumber_camp, mine, forge (salts 411-419); never reads the district
  pickWorkshopVariant, // workshop, factory, early warehouse (421-429)
  pickHomeVariant, // house, villa, early townhouse / apartment (431-439)
  pickShopVariant, // market, bank, tavern, early emporium (441-449)
  pickSc3kVariant, // SimCity 3000 mid/late-era collectible archetypes (451-459)
];

/**
 * The district's own look, which comes before the catalog draw so that a district stays recognisable: old town
 * restyles its buildings, the financial district keeps its glass and stone office towers, and the waterfront keeps
 * its dock sheds and loft conversions.
 */
function districtIdentity(st: M2BuildingStructureType, lot: Lot, d: VisualDistrict): LotBuilder | null {
  const waterfront = d === 'port' || d === 'portFringe';
  if (d === 'oldtown' || (d === 'financial' && st === 'office_tower') || (waterfront && st === 'warehouse')) return districtVariant(st, lot, d);
  if (waterfront && (st === 'apartment' || st === 'townhouse') && districtVariant(st, lot, d) === buildLoftWarehouse) return buildLoftWarehouse;
  return null;
}

function lookQuery(st: M2BuildingStructureType, lot: Lot, d: VisualDistrict): LookQuery {
  return {
    st,
    tx: lot.tx,
    ty: lot.ty,
    w: lot.w,
    h: lot.h,
    era: lot.era,
    level: lot.level,
    district: d,
    theme: lot.theme ?? 'auto_era',
    designSeed: effectiveDesignSeed(lot.t),
    tiles: lot.tiles,
    rot: (lot.f?.rot ?? 0) as BuildingRot,
  };
}

/**
 * True when a freight depot has a track on the ground (rail sockets) or a viaduct beside it. Only the base depot draws
 * the siding or the elevated spur that meets the rail, so such a depot never takes a catalog look.
 */
function depotKeepsBaseDesign(tiles: Tile[][], tx: number, ty: number, w: number, h: number, rot: BuildingRot): boolean {
  return collectLotRailSockets(tiles, tx, ty, w, h).length > 0 || resolveStationElevationMode(tiles, tx, ty, w, h, rot) !== 'ground';
}

/**
 * Painted district theme first, then the district's own look, then one draw over every catalog design that fits
 * (`cityMix.ts`), and last the hand-made variants. Null means the base design.
 */
export function pickVariant(st: M2BuildingStructureType, lot: Lot, d: VisualDistrict): LotBuilder | null {
  const explicit = pickExplicitWorldStyleVariant(st, lot);
  if (explicit) return explicit;
  // A freight depot with a track attached, or served from a viaduct, keeps its base design: only that one draws the
  // siding or spur that meets the rail.
  if (st === 'freight_depot' && lot.tiles && depotKeepsBaseDesign(lot.tiles, lot.tx, lot.ty, lot.w, lot.h, (lot.f?.rot ?? 0) as BuildingRot)) return null;
  const own = districtIdentity(st, lot, d);
  if (own) return own;
  const query = lookQuery(st, lot, d);
  const look = catalogLook(query);
  if (look) return look.fn;
  // A lot the catalog draw left over: the hand-made pickers choose on their own dice (the builder still gets the real lot).
  const leftover = hasCatalogLooks(query) ? { ...lot, lat: scatteredLattice(lot.tx, lot.ty) } : lot;
  let v = districtVariant(st, leftover, d);
  for (let i = 0; v === null && i < AD5_R8_PICKERS.length; i++) v = AD5_R8_PICKERS[i](st, leftover, d);
  return v;
}

/** AD5 round 7: commerce, logistics and resource types that pick a variant design. */
const AD5_ROUND7_TYPES = new Set<M2BuildingStructureType>(['bank', 'stock_exchange', 'recycling_center', 'freight_depot', 'parking_garage', 'lumber_camp', 'mine', 'forge']);

/**
 * Variant types whose pick (in districtVariant) and designs never read the visual district, so their lots skip
 * lotDistrict (~120-300 tile reads and a Set per lot, 5-12% of a farm's build; PR #24 review, finding 2). A test
 * (ruralUtilityVariety) checks that every district gives these types the same pick; remove a type here before
 * making its design district-sensitive.
 */
export const DISTRICT_FREE_TYPES = new Set<M2BuildingStructureType>([
  'farm',
  'aqueduct',
  'power_plant',
  'stock_exchange',
  'recycling_center',
  'freight_depot',
  'parking_garage',
  'lumber_camp',
  'mine',
  'forge',
  'school',
  'high_school',
  'hospital',
  'fire_station',
  'police_station',
  'train_station',
  'academy',
  'university',
  'jazz_club',
  'izakaya_alley',
  'rooftop_bar',
  'karaoke_tower',
  'pool_hall',
  'card_room',
  'nightclub',
  'gay_bar',
  'loft_apartments',
  'gallery_loft',
  'craft_market',
]);

function variesByDistrict(st: M2BuildingStructureType): boolean {
  return (
    DISTRICT_TYPES.has(st) ||
    AD5_INDUSTRY_TYPES.has(st) ||
    AD5_RURAL_UTILITY_TYPES.has(st) ||
    AD5_ROUND7_TYPES.has(st) ||
    COMMERCIAL_INDUSTRIAL_VARIANT_TYPES.has(st) ||
    CIVIC_STYLE_TYPES.has(st)
  );
}

function wrapForDistrict(st: M2BuildingStructureType, base: LotBuilder): LotBuilder {
  if (!variesByDistrict(st) || DISTRICT_FREE_TYPES.has(st)) {
    // 'mixed' is only a placeholder for the parameter: these types do not read it (see above)
    return (lot: Lot): void => (pickVariant(st, lot, 'mixed') ?? base)(lot);
  }
  return (lot: Lot): void => {
    if (!lot.district) lot.district = lotDistrict(lot);
    (pickVariant(st, lot, lot.district) ?? base)(lot);
  };
}

function withDistrict(st: M2BuildingStructureType, base: LotBuilder): LotBuilder {
  // Keep bare reference identity for types with no catalog designs (coal_mine, hunting_lodge, oil_derrick, refinery).
  // Types that gain catalog designs from lazy packs are upgraded in place by onCatalogRegistryChanged below.
  if (!variesByDistrict(st) && !hasCatalogType(st)) return base;
  return wrapForDistrict(st, base);
}

/**
 * True for types whose design depends on tiles beyond the lot's 1-tile neighbours: the visual district, coreFactor
 * (heights, mid-rise gates) or, for quays, the marina check. The chunk signature folds these lots' neighbourhood
 * readings in (neighbourhoodSig.ts), so a change up to NEIGHBOURHOOD_HALO tiles outside a chunk still rebuilds it.
 */
export function readsNeighbourhood(st: StructureType): boolean {
  const t = st as M2BuildingStructureType;
  if (DISTRICT_FREE_TYPES.has(t)) return false;
  return variesByDistrict(t);
}

/**
 * The catalog design a placed lot is drawn with, or null when it keeps a base, hand-made, district or painted-theme
 * design. The inspector and the animated details ask here, so they always agree with the renderer (`pickVariant`).
 */
export function describeCatalogLook(
  st: StructureType,
  tiles: Tile[][],
  tx: number,
  ty: number,
  w: number,
  h: number,
  era: number,
  level: number,
  theme: DistrictArchTheme,
  seed = 0
): CityLook | null {
  if (describeExplicitWorldStyleBuilding(st, tx, ty, w, h, level, theme, seed)) return null;
  const tile = tiles[ty]?.[tx];
  const rot = (
    tile?.buildingRot !== undefined
      ? tile.buildingRot
      : usesAutoAlignmentRot(st)
        ? resolveBuildingPlacementRot(tiles, st, tx, ty, w, h, null)
        : frontRot(tiles, tx, ty, w, h)
  ) as BuildingRot;
  // Same rule as `pickVariant`: a rail-served freight depot is drawn with its base design.
  if (st === 'freight_depot' && depotKeepsBaseDesign(tiles, tx, ty, w, h, rot)) return null;
  const t = st as M2BuildingStructureType;
  const district = variesByDistrict(t) && !DISTRICT_FREE_TYPES.has(t) ? lotDistrict({ tiles, tx, ty, w, h, theme }) : 'mixed';
  const probeLot = {
    t: tile,
    st,
    tx,
    ty,
    w,
    h,
    era,
    level,
    theme,
    style: resolveStyle(theme, era),
    tiles,
    f: { rot },
    r: seededR(tx, ty, seed),
  } as unknown as Lot;
  if (districtIdentity(t, probeLot, district)) return null;
  return catalogLook({ st, tx, ty, w, h, era, level, district, theme, designSeed: seed, tiles, rot });
}

/** What the inspector shows for a lot drawn with a real-world look. */
export function describeRealWorldBuilding(
  st: StructureType,
  tiles: Tile[][],
  tx: number,
  ty: number,
  w: number,
  h: number,
  era: number,
  theme: DistrictArchTheme,
  seed = 0
): { label: string; inspiredBy: string } | null {
  const look = describeCatalogLook(st, tiles, tx, ty, w, h, era, tiles[ty]?.[tx]?.level ?? 1, theme, seed);
  return look?.source === 'real' ? { label: look.label, inspiredBy: look.detail } : null;
}

/** What the inspector shows for a shop, works, home or city-style design from the catalogs. */
export function describeRciExpansionBuilding(
  st: StructureType,
  tiles: Tile[][],
  tx: number,
  ty: number,
  w: number,
  h: number,
  era: number,
  level: number,
  theme: DistrictArchTheme,
  seed = 0
): { label: string; style: string } | null {
  const look = describeCatalogLook(st, tiles, tx, ty, w, h, era, level, theme, seed);
  return look?.label && look.source !== 'real' && look.source !== 'civic' ? { label: look.label, style: look.detail } : null;
}

/**
 * What the Living Inspector shows for civic buildings, train stations, waterfront marinas/ferries,
 * beach boardwalks, and neighborhood pocket parks rendered with our multi-style catalog.
 * Mirrors the exact renderer routing so inspector labels and 3D models always agree.
 */
export function describeCivicWaterfrontBuilding(
  st: StructureType,
  tiles: Tile[][],
  tx: number,
  ty: number,
  w: number,
  h: number,
  era: number,
  theme: DistrictArchTheme,
  designSeed = 0
): { label: string; style: string } | null {
  const tile = tiles[ty]?.[tx];
  if (st === 'park') {
    if (tile?.parkStyle === 'beach_boardwalk') {
      const bw = describeBoardwalkStyle(tx, ty);
      return { label: bw.label, style: bw.style };
    }
    if (!tile?.parkStyle || tile.parkStyle === 'classic') {
      const pp = describePocketParkStyle(tx, ty, tile?.variant ?? 0);
      return { label: pp.label, style: pp.style };
    }
    return null;
  }
  if (st === 'ferry_terminal') {
    const fd = describeFerryTerminalStyle(tx, ty);
    return { label: fd.label, style: fd.style };
  }
  if (st === 'dock' && tile) {
    // Check whether this dock renders as a leisure marina (same reach check as buildWaterfrontPier)
    const waterWorld = waterWorldSides(tiles, tx, ty, w, h);
    const probe = { tx, ty, w, h, era, y0: tileBaseY(tile), tiles, waterWorld } as unknown as Lot;
    const rot = tile.buildingRot;
    const reach = rot !== undefined ? (waterWorld[rot] ? marinaReach(probe, rot) : -1) : marinaReach(probe);
    if (reach >= 1) {
      const md = describeMarinaStyle(tx, ty);
      return { label: md.label, style: md.style };
    }
    return null;
  }
  if (!CIVIC_STYLE_TYPES.has(st)) return null;
  const look = describeCatalogLook(st, tiles, tx, ty, w, h, era, tile?.level ?? 1, theme, designSeed);
  return look?.source === 'civic' ? { label: look.label, style: look.detail } : null;
}

export const BUILDING_BUILDERS: Record<M2BuildingStructureType, LotBuilder> = Object.fromEntries(
  (Object.keys(BASE_BUILDERS) as M2BuildingStructureType[]).map((k) => [k, withDistrict(k, BASE_BUILDERS[k])])
) as Record<M2BuildingStructureType, LotBuilder>;

onCatalogRegistryChanged(() => {
  for (const k of Object.keys(BASE_BUILDERS) as M2BuildingStructureType[]) {
    if (BUILDING_BUILDERS[k] === BASE_BUILDERS[k] && hasCatalogType(k)) {
      BUILDING_BUILDERS[k] = wrapForDistrict(k, BASE_BUILDERS[k]);
    }
  }
});

export const STRUCTURE_COVERAGE: Record<StructureType, StructureRenderLayer> = {
  none: 'empty',
  // M1 Transport (11)
  road: 'transport',
  bridge: 'transport',
  rail_track: 'transport',
  rail_bridge: 'transport',
  canal: 'transport',
  drawbridge: 'transport',
  roundabout: 'transport',
  toll_booth: 'transport',
  highway_ramp: 'transport',
  highway_interchange: 'transport',
  pedestrian_street: 'transport',
  // M2 Park (1, vegetation3d + buildings3d)
  park: 'park',
  // M2 Modular RCI (10)
  house: 'building',
  townhouse: 'building',
  villa: 'building',
  apartment: 'building',
  market: 'building',
  tavern: 'building',
  bank: 'building',
  emporium: 'building',
  office_tower: 'building',
  stock_exchange: 'building',
  // Mixed-use zoning (archetypes.ts)
  shophouse: 'building',
  mixed_block: 'building',
  mixed_tower: 'building',
  // M2 Industrial / Utility / Infra (17)
  farm: 'building',
  lumber_camp: 'building',
  mine: 'building',
  coal_mine: 'building', // dedicated colliery builder (coalBuildings.ts)
  workshop: 'building',
  warehouse: 'building',
  factory: 'building',
  granary: 'building',
  forge: 'building',
  power_plant: 'building',
  recycling_center: 'building',
  substation: 'building',
  freight_depot: 'building',
  parking_garage: 'building',
  aqueduct: 'building',
  quay: 'building',
  wall: 'building',
  gate: 'building',
  // M2 Civic / Transit / Defense / Culture (22)
  town_hall: 'building',
  mayors_manor: 'building',
  mayors_statue: 'building',
  hospital: 'building',
  cemetery: 'building',
  crematorium: 'building',
  homeless_shelter: 'building',
  school: 'building',
  high_school: 'building',
  university: 'building',
  academy: 'building',
  fire_station: 'building',
  police_station: 'building',
  transit_portal: 'building',
  transit_depot: 'building',
  metro_station: 'building',
  train_station: 'building',
  dock: 'building',
  ferry_terminal: 'building',
  shrine: 'building',
  barracks: 'building',
  watchtower: 'building',
  citadel: 'building',
  sea_fort: 'building',
  amphitheater: 'building',
  mage_tower: 'building',
  ruins: 'building',
  // M2 Hero Landmarks (7)
  grand_central: 'building',
  cargo_seaport: 'building',
  stadium: 'building',
  arena: 'building',
  art_museum: 'building',
  natural_history_museum: 'building',
  opera_house: 'building',
  botanical_dome: 'building',
  airdock: 'building',
  spaceport: 'building',
  // M2 Wonders (5)
  wonder: 'building',
  solar_colossus: 'building',
  poseidon_harbor: 'building',
  titan_foundry: 'building',
  world_tree_sanctum: 'building',
  // Civic, landmark and highway-services expansion (7), see docs/features/civic-landmarks-highways.md
  courthouse: 'building',
  post_office: 'building',
  war_memorial: 'building', // [feat-war-economy]
  sovereign_monument: 'building', // [feat-treasury-sinks]
  oil_derrick: 'building', // [feat-resource-deposits-oil] its own look (oilBuildings.ts)
  refinery: 'building', // [feat-resource-deposits-oil] its own look (oilBuildings.ts)
  hunting_lodge: 'building', // [feat-resource-deposits-fish-game] its own look (huntingBuildings.ts)
  museum: 'building',
  lighthouse: 'building',
  cathedral: 'building',
  observation_tower: 'building',
  service_plaza: 'building',
  gas_plant: 'building',
  offshore_wind: 'building',
  heliostat_tower: 'building',
  battery_park: 'building',
  eco_arcology: 'building',
  loft_apartments: 'building',
  gallery_loft: 'building',
  craft_market: 'building',
  wind_turbine: 'building',
  solar_farm: 'building',
  nuclear_plant: 'building',
  water_well: 'building',
  water_pump: 'building',
  water_tower: 'building',
  water_treatment: 'building',
  sewage_outfall: 'building',
  sewage_plant: 'building',
  landfill: 'building',
  incinerator: 'building',
  compost_yard: 'building',
  plasma_gasifier: 'building',
  library: 'building',
  campus_dorm: 'building',
  science_hall: 'building',
  campus_quad: 'building',
  campus_field: 'building',
  student_union: 'building',
  lecture_hall: 'building',
  campus_chapel: 'building',
  // Nightlife districts: neon late-night venues (buildings/nightlife.ts)
  jazz_club: 'building',
  izakaya_alley: 'building',
  rooftop_bar: 'building',
  karaoke_tower: 'building',
  nightclub: 'building',
  cabaret_theater: 'building',
  night_market: 'building',
  neon_casino: 'building',
  pool_hall: 'building',
  card_room: 'building',
  gay_bar: 'building',
  // Diverse commercial & specialty industrial businesses
  bistro: 'building',
  grocer: 'building',
  taproom: 'building',
  cocktail_bar: 'building',
  boutique_arcade: 'building',
  department_store: 'building',
  food_plant: 'building',
  brewery: 'building',
  furniture_mill: 'building',
  textile_plant: 'building',
  electronics_plant: 'building',
  // Commercial & industrial park companies, factories & fulfillment hubs
  business_park: 'building',
  showroom: 'building',
  data_center: 'building',
  logistics_hub: 'building',
  pharma_lab: 'building',
  auto_plant: 'building',
  // Parks, resorts, zoo & modular theme park attractions
  campsite: 'building',
  naturist_camp: 'building',
  beach_resort: 'building',
  zoo: 'building',
  theme_park_gate: 'building',
  roller_coaster: 'building',
  ferris_wheel: 'building',
  water_park: 'building',
  theme_plaza: 'building',
  // Tourism gateways & flagship hospitality (buildings/tourismTransport.ts)
  regional_airport: 'building',
  international_airport: 'building',
  cruise_terminal: 'building',
  tour_bus_depot: 'building',
  grand_hotel: 'building',
  // [feat-aviation] modular airport pieces (buildings/aviationBuildings.ts)
  airfield: 'building',
  control_tower: 'building',
  air_terminal: 'building',
  hangar: 'building',
  jet_bridge: 'building',
  // [/feat-aviation]
  // Urban canals & flood defense
  canal_footbridge: 'transport',
  water_taxi_stop: 'building',
  seawall: 'building',
  flood_dam: 'building',
  // Modular seaport pieces (buildings/seaportBuildings.ts)
  cargo_quay: 'building',
  gantry_crane: 'building',
  rail_transfer_yard: 'building',
  container_yard: 'building',
  cruise_pier: 'building',
  // Specialized Industry & Supply Chains (buildings/businesses.ts)
  steel_mill: 'building',
  semiconductor_fab: 'building',
  // Transit & Engineering Expansion
  gondola_station: 'building',
  funicular_station: 'building',
  grand_central_hall: 'building',
  transit_hub: 'building',
  ferry_transit_hub: 'building',
  bike_share_dock: 'building',
  // Nature reserve + waterfront pieces (buildings/natureReserveBuildings.ts, buildings/waterfrontBuildings.ts)
  reserve_lodge: 'building',
  nature_boardwalk: 'building',
  wildlife_enclosure: 'building',
  coastal_aquarium: 'building',
  shore_boardwalk: 'building',
  arcade_pier: 'building',
  marina_berth: 'building',
  yacht_club: 'building',
  // Phase 3 buildings (buildings/phase3Structures.ts)
  fishing_wharf: 'building',
  cannery: 'building',
  commemorative_plaza: 'building',
  // Modular industry chains (buildings/modularIndustry.ts)
  sawmill: 'building',
  paper_mill: 'building',
  ore_extractor: 'building',
  grand_bakery: 'building',
  printing_press_works: 'building',
  mega_gigafactory: 'building',
  // Telecom & Justice/Rehabilitation (buildings/telecomAndJustice.ts)
  cell_tower: 'building',
  fiber_hub: 'building',
  prison: 'building',
  rehab_center: 'building',
  // Disaster Preparedness Pack (buildings/disasterPrep.ts)
  early_warning_radar: 'building',
  tsunami_buoy: 'building',
  emergency_shelter: 'building',
  // Phase 4 upland impounding hydroelectric dam (buildings/hydroDam.ts)
  hydro_dam: 'building',
  // Healthcare & Emergency Services Pack
  neighborhood_clinic: 'building',
  medical_research_center: 'building',
  emergency_ops_center: 'building',
  fire_aviation_base: 'building',
  police_hq: 'building',
  // Alpine, Mountain & Winter + Civic Media, Diplomacy & Expo Packs
  ski_resort: 'building',
  thermal_spa: 'building',
  hilltop_observatory: 'building',
  broadcast_tower: 'building',
  embassy: 'building',
  convention_center: 'building',
  // Countryside Agriculture, Age III Late-Game & Everyday Community Packs
  vineyard: 'building',
  orchard: 'building',
  fishery_cannery: 'building',
  vertical_farm: 'building',
  desalination_plant: 'building',
  tidal_surge_barrier: 'building',
  fusion_reactor: 'building',
  cinema: 'building',
  aquatics_center: 'building',
  public_bathhouse: 'building',
  botanical_conservatory: 'building',
  // Modular Service Building Extensions
  hospital_ambulance_bay: 'building',
  hospital_research_wing: 'building',
  hospital_helipad: 'building',
  school_sports_field: 'building',
  school_library_annex: 'building',
  fire_extra_bay: 'building',
  fire_hazmat_unit: 'building',
  landfill_sorting_plant: 'building',
};

export function assertStructureCoverage(): {
  total: number;
  building: number;
  park: number;
  transport: number;
  empty: number;
} {
  const counts = { total: 0, building: 0, park: 0, transport: 0, empty: 0 };
  for (const key of Object.keys(STRUCTURE_COVERAGE) as StructureType[]) {
    const layer = STRUCTURE_COVERAGE[key];
    counts.total++;
    counts[layer]++;
    if (layer === 'building' && typeof BUILDING_BUILDERS[key as M2BuildingStructureType] !== 'function') {
      throw new Error(`Missing 3D building builder for StructureType '${key}'`);
    }
  }
  return counts;
}
