/** AI build selection, service upgrades, mercenary hiring, grain buying, and peacetime spending. */
import {
  effectiveTaxSchedule,
  taxSectorExtraCopies,
  TAX_HOUSING_CFG,
  TAX_SECTOR_KINDS,
  taxHousingLookahead,
  taxHousingTurn,
  taxWantsStoneMine,
} from '../budget.ts';
import { aiWasteBuildWanted } from '../utilities/waste.ts';
import {
  SERVICE_MAX_LEVEL,
  getAllStationLoads,
  serviceLevel,
  serviceUpgradeCost,
} from '../serviceCapacity.ts';
import {
  STRUCTURE_DEFS,
  createDefaultBudget,
  getMultiTileSize,
  eraWeight,
  THEME_PARK_STRUCTURES,
} from '../constants.ts';
import { CitySystemsReport } from '../citySystems.ts';
import {
  isAltPowerPlant,
  pickAiPowerSource,
} from '../utilities/power.ts';
import { NIGHTLIFE_VENUES } from '../nightlife.ts';
import { pickDefensivePosition } from '../war/aiTerrainTactics.ts';
import { STREET_FESTIVAL_DURATION_TICKS } from '../pantheon.ts';
import {
  usesCityMarket,
  wantedMarkets,
} from '../cityMarket.ts';
import { WATER_CFG } from '../utilities/water.ts';
import {
  Civilization,
  MAP_SIZE,
  StructureType,
  Tile,
  UnitRole,
  WorldContext,
} from '../../types.ts';
import { wantsCleanPower } from '../aiClimateWorks.ts';
import { hasClimatePledge } from '../climatePledge.ts';
import {
  CANNERY_STRUCTURE,
  FISHING_WHARF_STRUCTURE,
} from '../fishing.ts';
import { isNoFossilAutoBuildActive } from '../scenarios.ts';
import { isLateKingdoms } from './popGrowth.ts';
import {
  AI_GROWTH_CFG,
  type AiScaleKey,
  aiScaledTarget,
  aiTownCharterFee,
  aiCharterReserve,
  aiComfortableTreasury,
  type AiPlanOpts,
} from './aiGrowthConfig.ts';
import { type CivStructureCounts } from './civEconomy.ts';
import { findBuildSiteForCiv } from './siteScoring.ts';

/**
 * Service capacity for AI civs (and the player's auto-build): upgrade the civ's most overloaded service station
 * (below 60% strength, under the top level) with gold, at most one a tick and only while `reserve` gold stays in
 * hand. An upgrade spends no build turn, so a city at its housing cap keeps building housing.
 */
export function aiUpgradeOverloadedService(ctx: WorldContext, civ: Civilization, reserve: number): boolean {
  let worst: { t: Tile; ratio: number } | null = null;
  for (const [idx, st] of getAllStationLoads(ctx)) {
    if (st.civId !== civ.id || st.ratio >= 0.6) continue;
    const t = ctx.tiles[Math.floor(idx / MAP_SIZE)]?.[idx % MAP_SIZE];
    if (!t || t.ownerCivId !== civ.id || serviceLevel(t) >= SERVICE_MAX_LEVEL) continue;
    if (!worst || st.ratio < worst.ratio) worst = { t, ratio: st.ratio };
  }
  if (!worst) return false;
  const level = serviceLevel(worst.t);
  const sz = getMultiTileSize(worst.t);
  const cost = serviceUpgradeCost(worst.t.structure, level, sz.w, sz.h);
  if (civ.gold < cost + reserve) return false;
  civ.gold -= cost;
  const nextLv = (level + 1) as Tile['level'];
  for (let dy = 0; dy < sz.h; dy++) {
    for (let dx = 0; dx < sz.w; dx++) {
      const cell = ctx.tiles[worst.t.y + dy]?.[worst.t.x + dx];
      if (cell && cell.structure === worst.t.structure && cell.ownerCivId === civ.id) {
        cell.level = nextLv;
        ctx.markTileDirty?.(worst.t.x + dx, worst.t.y + dy);
      }
    }
  }
  return true;
}

/**
 * Trash disposal for the AI (utilities/waste.ts `aiWasteBuildWanted`): a landfill when trash backs up in Age I,
 * an incinerator later, and a fresh landfill when the last one nears full.
 */
function pickAiWasteBuild(
  civ: Civilization,
  pick: (t: StructureType, cond: boolean) => void,
  queued: (st: StructureType) => number,
  noFossil = false,
  skip?: ReadonlySet<StructureType>,
  siteFor?: (k: StructureType) => Tile | null
): void {
  const canPlace = (st: StructureType): boolean =>
    !(skip && skip.has(st)) && (!siteFor || !!siteFor(st));
  const want = aiWasteBuildWanted(civ, queued, noFossil, canPlace);
  if (want) pick(want, true);
}

/**
 * Utilities overhaul (docs/features/utilities-overhaul.md §2, workstream B): the AI's water & sewage wishes.
 * Builds a pump (or well) and water towers while water pressure is short, and a sewage plant (Age III) or an
 * outfall (Age II) while sewage goes untreated. One of each kind at a time; null when nothing is wanted.
 */
export function pickAiWaterBuild(
  civ: Civilization,
  stat: CivStructureCounts,
  pend: Partial<Record<StructureType, number>>,
  skip: ReadonlySet<StructureType> | undefined,
  siteFor: (k: StructureType) => Tile | null
): StructureType | null {
  const pop = civ.population;
  if (civ.era < 2 || pop < WATER_CFG.sewageMinPop) return null;
  const L = civ.utilityLedger;
  const open = (k: StructureType): boolean => !(skip && skip.has(k)) && (pend[k] ?? 0) + (stat.unfinished[k] ?? 0) === 0;
  const done = (lines: ReadonlyArray<{ structure: StructureType; count: number }> | undefined, k: StructureType): number =>
    lines?.find((l) => l.structure === k)?.count ?? 0;

  if (pop >= 60 && (L?.sewage.untreatedPct ?? 0) > 0) {
    if (civ.era >= 3 && open('sewage_plant') && siteFor('sewage_plant')) return 'sewage_plant';
    if (open('sewage_outfall') && siteFor('sewage_outfall')) return 'sewage_outfall';
  }

  const status = civ.utilityPeakReport?.waterStatus;
  if (status === undefined || status === 'pressurized') return null;
  const towers = done(L?.water.sources, 'water_tower');
  const wantTower = open('water_tower') && towers < Math.min(6, Math.ceil(pop / 3000));
  if (status === 'summer_drawdown' && wantTower) return 'water_tower';
  const pumps = done(L?.water.sources, 'water_pump');
  if (open('water_pump') && pumps < Math.ceil(pop / 2500) && siteFor('water_pump')) return 'water_pump';
  if (open('water_well') && done(L?.water.sources, 'water_well') < 8) return 'water_well';
  return wantTower ? 'water_tower' : null;
}

/** [review-fix] T: the schedule a civ with no tax rate at all is treated as (9 % on all three). */
const NEUTRAL_TAX_SCHED = { residentialTaxPct: 9, commercialTaxPct: 9, industrialTaxPct: 9 } as const;

/** [review-fix] E3: the homes the auto-builder places (chooseAiBuild housingKind). */
export const AI_HOME_KINDS: readonly StructureType[] = ['house', 'townhouse', 'villa', 'apartment'];

/**
 * The homes a late-age city builds, in turn: mostly high-rises, with rowhouses, villas and cottages between them, so a
 * district does not fill with one kind of building and every home catalog keeps showing. Smaller homes hold fewer
 * people and city size is limited by land, so apartments keep 7 places in 10 and the mix only starts once a city is
 * big (`LATE_HOME_MIN_RESIDENTS`): a young city still needs its high-rises to grow and to found new towns
 * (docs/features/building-mix.md has the measured effect).
 */
export const LATE_HOME_CYCLE: readonly StructureType[] = [
  'apartment', 'apartment', 'townhouse', 'apartment', 'apartment', 'villa', 'apartment', 'house', 'apartment', 'apartment',
];

/** Residents a late-age city needs before it mixes smaller homes in among its apartments. */
export const LATE_HOME_MIN_RESIDENTS = 4000;

/**
 * The next home of a late-age city with `residents` people and `homes` homes (built or planned); `offset` sets civs out
 * of step.
 */
export function lateHomeKind(homes: number, offset: number, residents: number): StructureType {
  if (residents < LATE_HOME_MIN_RESIDENTS) return 'apartment';
  return LATE_HOME_CYCLE[(Math.floor(homes) + offset) % LATE_HOME_CYCLE.length];
}

export function chooseAiBuild(
  ctx: WorldContext,
  civ: Civilization,
  stat: CivStructureCounts,
  sys: CitySystemsReport,
  totalHousing: number,
  o: AiPlanOpts
): StructureType | null {
  const pop = civ.population;
  const era = civ.era;
  const pend = o.pending ?? {};
  const skip = o.skip;
  // Service capacity: a kind whose station runs below 60% at the top level (an upgrade can no longer help; see
  // aiUpgradeOverloadedService) asks for another station, capped a few over the usual target.
  const overloadedKinds = new Set<string>();
  for (const [idx, st] of getAllStationLoads(ctx)) {
    if (st.civId !== civ.id || st.ratio >= 0.6) continue;
    const t = ctx.tiles[Math.floor(idx / MAP_SIZE)]?.[idx % MAP_SIZE];
    if (t && serviceLevel(t) >= SERVICE_MAX_LEVEL) overloadedKinds.add(st.kind);
  }
  const cpu = o.computer;
  const have = (t: StructureType, v: number): number => v + (pend[t] ?? 0) + (stat.burning[t] ?? 0);
  // "One of each" wishes also count copies still under construction, or a landmark is re-wished every tick until
  // the first one finishes (and a rich civ placing 2-3 builds a tick can stack copies in one plan)
  const own = (t: StructureType, v: number): number => have(t, v) + (stat.unfinished[t] ?? 0);
  const siteFor = o.siteFor ?? ((k: StructureType) => findBuildSiteForCiv(ctx, civ, k));
  const tgt = (k: AiScaleKey): number => (cpu ? aiScaledTarget(k, pop) : 1);
  const res: { d: StructureType | null } = { d: null };
  const pick = (t: StructureType, cond: boolean | (() => boolean)): void => {
    if (res.d !== null || (skip && skip.has(t))) return;
    if (typeof cond === 'function' ? cond() : cond) res.d = t;
  };

  const pendingHousingCap =
    ((pend.house ?? 0) + (pend.townhouse ?? 0) + (pend.villa ?? 0) + (pend.apartment ?? 0)) * 7;
  // [review-fix] E2: taxes set how early and how often homes are built (budget.ts taxHousingLookahead /
  // taxHousingTurn): below 9 % the builder looks further ahead, above it some housing turns are skipped. Both are
  // exactly neutral at 9 % on all three sliders (lookahead 0, every turn allowed), so the default pace is unchanged.
  const taxSched = effectiveTaxSchedule(civ);
  const taxLookahead = taxSched ? taxHousingLookahead(taxSched, pop) : 0;
  const nearCap = cpu
    ? pop + 4 + pop * AI_GROWTH_CFG.housingMarginPopFrac + taxLookahead >= civ.housingCap + pendingHousingCap
    : pop + 4 + taxLookahead >= civ.housingCap;
  const taxPlanEvery = cpu ? AI_GROWTH_CFG.planEveryTicks : AI_GROWTH_CFG.playerPlanEveryTicks;
  const taxTurn = !taxSched || taxHousingTurn(taxSched, Math.floor(o.tick / taxPlanEvery) + civ.id);
  const housingTurn = (!cpu || (o.tick + civ.id) % AI_GROWTH_CFG.housingSkipEvery !== 0) && taxTurn;
  // [/review-fix]
  const lateHome = lateHomeKind(
    stat.houses + stat.townhouses + stat.villas + stat.apartments + (pend.house ?? 0) + (pend.townhouse ?? 0) + (pend.villa ?? 0) + (pend.apartment ?? 0),
    civ.id,
    pop
  );
  const housingKind: StructureType =
    isLateKingdoms(civ) && (cpu || civ.stone >= 22) ? lateHome : era >= 2 ? 'townhouse' : 'house';
  const charterFee = cpu ? aiTownCharterFee(have('town_hall', stat.halls), pop) : Infinity;
  const tallTowns =
    cpu &&
    (charterFee === 0 ||
      civ.gold >= charterFee + aiCharterReserve(have('town_hall', stat.halls), pop));

  // A full town (see AiPlanOpts.crowded) founds a new one before anything else
  pick('town_hall', !!o.crowded && tallTowns && era >= 2);
  const eating = sys.foodConsumedPerTick ?? 0;
  const hungry = cpu && eating > 0 && civ.food < eating * AI_GROWTH_CFG.foodRunwayTicks;
  const farmCap = !cpu
    ? 7
    : hungry
      ? Math.min(AI_GROWTH_CFG.maxHungryFarms, AI_GROWTH_CFG.farmCap + Math.floor(pop / AI_GROWTH_CFG.popPerHungryFarm))
      : AI_GROWTH_CFG.farmCap;
  pick('farm', have('farm', stat.farms) < Math.min(farmCap, 2 + Math.floor(pop / 24)));
  // Severely hungry rival civs with established farms fast-track coastal Fishing Wharves and woodland Hunting Lodges
  const foodCrisis = cpu && hungry && stat.farms >= 4 && civ.food < 20;
  pick(
    FISHING_WHARF_STRUCTURE,
    () =>
      foodCrisis &&
      own(FISHING_WHARF_STRUCTURE, stat.fishingWharves) < Math.min(2, Math.max(1, stat.halls)) &&
      !!siteFor(FISHING_WHARF_STRUCTURE)
  );
  pick(
    'hunting_lodge',
    () =>
      foodCrisis &&
      own('hunting_lodge', stat.huntingLodges) < Math.min(2, Math.max(1, stat.halls)) &&
      !!siteFor('hunting_lodge')
  );
  // Power: none yet for a sizeable town, or (Age II+) too few buildings powered while the plant count is below one
  // per ~14 housing/industry buildings (so it never adds plants the city does not need)
  const powerShort =
    (stat.powerPlants < 1 && totalHousing + stat.factories + stat.workshops >= 6) ||
    (era >= 2 &&
      (sys.poweredPct < 82 || (cpu && (civ.utilityPeakReport?.powerLoadPct ?? 0) >= 98)) &&
      have('power_plant', stat.powerPlants) < Math.ceil((totalHousing + stat.factories + stat.emporiums + 4) / 14));
  const noFossil = !cpu && isNoFossilAutoBuildActive(ctx, civ, ctx.chosenCivId);
  const pledged = cpu && hasClimatePledge(civ);
  // The player's auto-build sits at its housing cap on nearly every plan, so housing would always win; unpowered
  // housing cannot level up (the level-ups are where most housing comes from), so it powers the city first.
  // In no-fossil clean-tech scenarios, Auto-Build uses renewables and batteries instead of coal plants!
  if (!cpu && noFossil && powerShort) {
    const powerBuildingInFlight =
      (pend.solar_farm ?? 0) +
      (stat.unfinished.solar_farm ?? 0) +
      (pend.wind_turbine ?? 0) +
      (stat.unfinished.wind_turbine ?? 0) +
      (pend.battery_park ?? 0) +
      (stat.unfinished.battery_park ?? 0) >
      0;
    if (!powerBuildingInFlight) {
      const hasGen = (civ.utilityLedger?.power?.sources ?? []).some(
        (s) => s.count > 0 && s.structure !== 'battery_park'
      );
      pick('solar_farm', () => era >= 3 && !!siteFor('solar_farm'));
      pick('wind_turbine', () => !!siteFor('wind_turbine'));
      pick('battery_park', () => era >= 3 && hasGen && own('battery_park', stat.batteryParks) < 2 && !!siteFor('battery_park'));
    }
  } else {
    pick('power_plant', !cpu && !noFossil && powerShort);
  }
  // [review-fix] E3: a low-tax player city fills its homes faster and spends its stone on them; below 9 % it adds a
  // mine before the next home while stone is short (budget.ts taxWantsStoneMine).
  // [review-fix] T: at every rate the player holds a second mine while stone is short (budget.ts playerStoneMineCap);
  // with one mine wished a 9 % city's size hung on whether a duplicate wish placed a second one early.
  pick(
    'mine',
    () =>
      !cpu &&
      taxWantsStoneMine(taxSched ?? NEUTRAL_TAX_SCHED, civ.stone, own('mine', stat.mines)) &&
      !!siteFor('mine')
  );
  // [/review-fix]
  pick(housingKind, nearCap && housingTurn);
  // Urgent Era 2+ computer AI grid rescue: prevent 60-tick zero-plant blackouts and relieve >=82% peaking load with substations
  // A city in a climate accord may just have swapped its last coal plant for wind (aiClimateWorks.ts): with other
  // generation on the way it wants no coal back, and with none at all it tries wind first.
  const comingClean =
    pledged &&
    [pend, stat.unfinished].some((q) => (Object.keys(q) as StructureType[]).some((k) => isAltPowerPlant(k) && q[k]! > 0));
  const gridRescue = cpu && era >= 2 && pop >= 40 && own('power_plant', stat.powerPlants) < 1 && !comingClean;
  pick('wind_turbine', pledged && gridRescue);
  pick('power_plant', gridRescue);
  pick(
    'substation',
    cpu &&
      era >= 2 &&
      stat.powerPlants >= 1 &&
      (civ.utilityPeakReport?.powerLoadPct ?? 0) >= 82 &&
      own('substation', stat.substations) < 4
  );
  pick('lumber_camp', have('lumber_camp', stat.mills) < tgt('lumberCamp'));
  pick('workshop', have('workshop', stat.workshops) < tgt('workshop'));
  pick('granary', have('granary', stat.granaries) < tgt('granary') && stat.farms >= 2);
  pick('shrine', have('shrine', stat.shrines) < 1 + Math.floor(eraWeight(era) / 2) + (cpu ? Math.floor(pop / 600) : 0));
  pick('academy', have('academy', stat.academies) < 1 + Math.floor(eraWeight(era) / 2) + (cpu ? Math.floor(pop / 700) : 0));
  pick('dock', () => own('dock', stat.docks) < 1 && !!siteFor('dock'));
  pick('mine', () => have('mine', stat.mines) < tgt('mine') && !!siteFor('mine'));
  // AI rivals compete for strategic Coal Seams, Oil Fields, Refineries, Hunting Lodges, Fishing Wharves & Canneries
  pick('coal_mine', () => cpu && civ.coal !== undefined && own('coal_mine', stat.coalMines) < 2 && !!siteFor('coal_mine'));
  pick('oil_derrick', () => cpu && civ.oil !== undefined && era >= 2 && own('oil_derrick', stat.oilDerricks) < 2 && !!siteFor('oil_derrick'));
  pick('refinery', () => cpu && civ.oil !== undefined && era >= 3 && stat.oilDerricks >= 1 && own('refinery', stat.refineries) < 1 && !!siteFor('refinery'));
  pick('hunting_lodge', () => cpu && own('hunting_lodge', stat.huntingLodges) < Math.min(2, Math.max(1, stat.halls)) && !!siteFor('hunting_lodge'));
  pick(
    FISHING_WHARF_STRUCTURE,
    () =>
      cpu &&
      own(FISHING_WHARF_STRUCTURE, stat.fishingWharves) < Math.min(2, Math.max(1, stat.halls)) &&
      !!siteFor(FISHING_WHARF_STRUCTURE)
  );
  pick(
    CANNERY_STRUCTURE,
    () =>
      cpu &&
      era >= 2 &&
      (stat.fishingWharves >= 1 || stat.docks >= 1) &&
      own(CANNERY_STRUCTURE, stat.canneries) < Math.min(2, Math.max(1, stat.fishingWharves)) &&
      !!siteFor(CANNERY_STRUCTURE)
  );
  // The five landmarks are computer-only: the player's auto-build keeps its old wishlist (its few tries per plan
  // would otherwise be spent on landmarks it cannot site, and never reach barracks, a second town or the wonder)
  pick(
    'lighthouse',
    () => cpu && own('lighthouse', stat.lighthouses) < 1 && stat.docks >= 1 && pop >= 12 && !!siteFor('lighthouse')
  );
  pick('market', have('market', stat.markets) < Math.max(tgt('market'), !usesCityMarket(ctx, civ) ? 0 : wantedMarkets(civ.cityMarket, stat.markets)));
  pick('tavern', have('tavern', stat.taverns) < tgt('tavern') && pop >= 14);
  pick('warehouse', have('warehouse', stat.warehouses) < tgt('warehouse') && era >= 2);
  pick('bank', have('bank', stat.banks) < tgt('bank') && era >= 2 && pop >= 24);
  const aiDemo = cpu
    ? (sys.demographics ??
        (civ.demographics &&
        civ.demographics.youth + civ.demographics.workingAge + civ.demographics.seniors === pop
          ? civ.demographics
          : undefined))
    : undefined;
  const wfTiers = sys.workforceTiers ?? civ.workforce;
  const staffingShort = Boolean(cpu && wfTiers && wfTiers.highEraStaffingMult < 0.85);
  const unslottedRelics = civ.archaeology
    ? civ.archaeology.artifacts.filter((a) => !a.slottedAt).length
    : 0;
  const baseSchoolTarget =
    cpu && aiDemo && aiDemo.schoolDemandFactor < 0.95
      ? Math.max(1, Math.floor(tgt('school') * aiDemo.schoolDemandFactor))
      : tgt('school');
  const schoolTarget = staffingShort ? baseSchoolTarget + 1 : baseSchoolTarget;
  const highSchoolTarget = staffingShort ? tgt('highSchool') + 1 : tgt('highSchool');
  const universityTarget = staffingShort ? tgt('university') + 1 : tgt('university');
  const seniorCareBoost = Boolean(cpu && aiDemo && aiDemo.seniorCareDemandFactor >= 1.25);
  const hospitalTarget =
    tgt('hospital') + (seniorCareBoost && totalHousing > 0 && aiDemo!.hospitalAccessPct < 65 ? 1 : 0);
  const parkTarget =
    1 +
    Math.floor((totalHousing + stat.factories) / 5) +
    (seniorCareBoost && aiDemo!.parkAccessPct < 60 ? 1 : 0);
  const transitTarget =
    tgt('transitDepot') + (seniorCareBoost && aiDemo!.transitAccessPct < 55 ? 1 : 0);

  pick(
    'hospital',
    (have('hospital', stat.hospitals) < hospitalTarget ||
      (overloadedKinds.has('health') && have('hospital', stat.hospitals) < hospitalTarget + 3)) &&
      (pop >= 10 || stat.plaguedTiles > 0)
  );
  // Only cemeteries that still take burials count, so a full one is replaced (and not twice while it is being built).
  pick(
    'cemetery',
    pop >= 120 &&
      own('cemetery', stat.openCemeteries) <
        Math.max(1, Math.floor(pop / 800) + (civ.deathcareReport?.status !== 'healthy' ? 1 : 0))
  );
  pick(
    'crematorium',
    era >= 3 &&
      pop >= 200 &&
      civ.deathcareReport !== undefined &&
      civ.deathcareReport.status !== 'healthy' &&
      have('crematorium', stat.crematoria) < 1 + Math.floor(pop / 1200)
  );
  pick(
    'homeless_shelter',
    era >= 2 &&
      (civ.homelessnessReport?.homelessnessRatePct ?? 0) >= 4 &&
      have('homeless_shelter', stat.homelessShelters) < 1 + Math.floor((civ.homelessCount ?? 0) / 60)
  );
  pick(
    'aqueduct',
    (stat.aqueducts < 2 && totalHousing >= 3) ||
      (sys.waterStageActive &&
        sys.wateredPct < 82 &&
        have('aqueduct', stat.aqueducts) < Math.ceil((totalHousing + stat.factories + stat.markets + 4) / 12))
  );
  const aiWater = pickAiWaterBuild(civ, stat, pend, skip, siteFor);
  if (aiWater) pick(aiWater, true);
  const queued = (k: StructureType): number => (pend[k] ?? 0) + (stat.unfinished[k] ?? 0);
  const wantPower = powerShort || (pledged && wantsCleanPower(ctx, civ, queued));
  pickAiPowerSource(pick, civ, era, sys.avgPollution, skip, pend, stat.unfinished, wantPower, noFossil, pledged);
  // Expansion: computer civs found more towns as they grow (the cap is a function of pop). Site scans are costly.
  pick('town_hall', tallTowns && era >= 2 && o.tick % AI_GROWTH_CFG.townHallTryEvery === 0);
  const wasteLed = civ.utilityLedger?.waste;
  const ownRecycling = own('recycling_center', stat.recyclingCenters);
  const needRecycle =
    ownRecycling === 0 ||
    !wasteLed ||
    wasteLed.disposalCapPerTick < Math.max(250, (wasteLed.generatedPerTick ?? 0) * 1.15);
  pick(
    'recycling_center',
    ownRecycling < tgt('recyclingCenter') && era >= 2 && pop >= 60 && needRecycle
  );
  pickAiWasteBuild(civ, pick, queued, noFossil, skip, siteFor);
  pick(
    'park',
    have('park', stat.parks) < parkTarget &&
      (sys.avgPollution >= 12 || totalHousing >= 5 || (seniorCareBoost && aiDemo!.parkAccessPct < 60))
  );
  pick(
    'school',
    (have('school', stat.schools) < schoolTarget ||
      (overloadedKinds.has('education') && have('school', stat.schools) < schoolTarget + 3)) &&
      pop >= 15
  );
  pick(
    'high_school',
    era >= 2 &&
      pop >= 42 &&
      stat.schools >= 1 &&
      (have('high_school', stat.highSchools) < highSchoolTarget ||
        (overloadedKinds.has('education') && have('high_school', stat.highSchools) < highSchoolTarget + 2))
  );
  pick(
    'fire_station',
    (have('fire_station', stat.fireStations) < tgt('fireStation') ||
      (overloadedKinds.has('fire') && have('fire_station', stat.fireStations) < tgt('fireStation') + 3)) &&
      pop >= 16
  );
  pick('transit_depot', have('transit_depot', stat.transitDepots) < transitTarget && era >= 2 && pop >= 24);
  pick(
    'police_station',
    (have('police_station', stat.policeStations) < tgt('policeStation') ||
      (overloadedKinds.has('police') && have('police_station', stat.policeStations) < tgt('policeStation') + 3)) &&
      era >= 2 &&
      pop >= 28
  );
  pick('post_office', have('post_office', stat.postOffices) < tgt('postOffice') && era >= 2 && pop >= 32);
  pick(
    'courthouse',
    have('courthouse', stat.courthouses) < tgt('courthouse') && era >= 2 && pop >= 40 && stat.policeStations >= 1
  );
  pick('university', have('university', stat.universities) < universityTarget && era >= 2 && pop >= 36);
  pick(
    'library',
    cpu &&
      pop >= 20 &&
      have('library', stat.libraries) < Math.min(4, 1 + Math.floor(pop / 450) + (staffingShort ? 1 : 0))
  );
  pick(
    'campus_quad',
    cpu &&
      era >= 2 &&
      pop >= 60 &&
      stat.universities >= 1 &&
      own('campus_quad', stat.campusQuads) < Math.min(2, stat.universities) &&
      !!siteFor('campus_quad')
  );
  pick(
    'campus_dorm',
    cpu &&
      era >= 2 &&
      pop >= 60 &&
      stat.universities >= 1 &&
      own('campus_dorm', stat.campusDorms) < Math.min(2, stat.universities) &&
      !!siteFor('campus_dorm')
  );
  pick(
    'campus_field',
    cpu &&
      era >= 2 &&
      pop >= 60 &&
      stat.universities >= 1 &&
      own('campus_field', stat.campusFields) < Math.min(2, stat.universities) &&
      !!siteFor('campus_field')
  );
  pick(
    'campus_chapel',
    cpu &&
      era >= 2 &&
      pop >= 60 &&
      stat.universities >= 1 &&
      own('campus_chapel', stat.campusChapels) < Math.min(2, stat.universities) &&
      !!siteFor('campus_chapel')
  );
  pick(
    'metro_station',
    have('metro_station', stat.metroStations) < (cpu ? Math.max(2, aiScaledTarget('metroStation', pop)) : 2) &&
      era >= 3 &&
      pop >= 48
  );
  pick('cathedral', cpu && own('cathedral', stat.cathedrals) < 1 && era >= 2 && pop >= 36);
  pick(
    'museum',
    own('museum', stat.museums) < 1 &&
      era >= 2 &&
      pop >= 44 &&
      (cpu || (unslottedRelics > 0 && own('cathedral', stat.cathedrals) < 1 && civ.gold >= 85 && civ.stone >= 65))
  );
  // Venue buildings: computer civs add one of each once the city is big enough to fill it
  pick('arena', cpu && own('arena', stat.arenas) < 1 && era >= 3 && pop >= 90);
  pick('art_museum', cpu && own('art_museum', stat.artMuseums) < 1 && era >= 3 && pop >= 80);
  pick('natural_history_museum', cpu && own('natural_history_museum', stat.natureMuseums) < 1 && era >= 3 && pop >= 100);
  pick(
    'service_plaza',
    () => cpu && own('service_plaza', stat.servicePlazas) < 1 && era >= 2 && !!siteFor('service_plaza')
  );
  pick('observation_tower', cpu && own('observation_tower', stat.skyNeedles) < 1 && era >= 3 && pop >= 56);
  // Computer civs grow a nightlife strip of their own, one kind per turn so the neon district gets some variety
  const aiNightlifeKinds = NIGHTLIFE_VENUES.filter((v) => STRUCTURE_DEFS[v].minEra <= era);
  const aiNightlifeHave =
    Math.round(stat.nightlifeVenues) +
    NIGHTLIFE_VENUES.reduce((n, v) => n + (pend[v] ?? 0) + (stat.unfinished[v] ?? 0) + (stat.burning[v] ?? 0), 0);
  if (cpu && era >= 2 && pop >= 60 && aiNightlifeKinds.length > 0 && aiNightlifeHave < Math.min(8, Math.floor(pop / 90))) {
    pick(aiNightlifeKinds[(o.tick + civ.id) % aiNightlifeKinds.length], true);
  }
  pick('forge', have('forge', stat.forges) < tgt('forge') && pop >= 10);
  pick('factory', have('factory', stat.factories) < tgt('factory') && era >= 2 && (cpu || civ.stone >= 28));
  pick('emporium', have('emporium', stat.emporiums) < tgt('emporium') && era >= 2 && (cpu || civ.gold >= 38));
  pick(
    'barracks',
    have('barracks', stat.barracks) < tgt('barracks') + (cpu && civ.doctrine === 'conquest' ? 1 : 0) && pop >= 11
  );
  pick('amphitheater', have('amphitheater', stat.theaters) < tgt('amphitheater') && pop >= 12);
  pick('mage_tower', own('mage_tower', stat.sanctums) < 1 && era >= 2);
  pick('airdock', own('airdock', stat.airports) < 1 && era >= 3);
  pick(
    'grand_hotel',
    cpu &&
      era >= 2 &&
      pop >= 55 &&
      own('grand_hotel', stat.grandHotels) < Math.min(3, 1 + Math.floor(pop / 120))
  );
  pick(
    'tour_bus_depot',
    cpu &&
      era >= 2 &&
      pop >= 64 &&
      own('tour_bus_depot', stat.tourBusDepots) < 1 &&
      stat.museums + stat.grandHotels + stat.regionalAirports + stat.cruiseTerminals + stat.themeParkCount >= 1
  );
  pick(
    'regional_airport',
    () => cpu && era >= 2 && pop >= 72 && own('regional_airport', stat.regionalAirports) < 1 && !!siteFor('regional_airport')
  );
  pick(
    'cruise_terminal',
    () => cpu && era >= 2 && pop >= 78 && own('cruise_terminal', stat.cruiseTerminals) < 1 && !!siteFor('cruise_terminal')
  );
  pick(
    'international_airport',
    () => cpu && era >= 3 && pop >= 135 && own('international_airport', stat.intlAirports) < 1 && !!siteFor('international_airport')
  );
  pick(
    'watchtower',
    have('watchtower', stat.towers) < (cpu ? tgt('watchtower') : 2) + (civ.doctrine === 'conquest' ? 1 : 0)
  );
  // Outdoor campsites, city zoo, coastal resort, and theme park attractions once core economy and defenses are covered
  pick('campsite', cpu && own('campsite', stat.campsites) < 1 && pop >= 28);
  pick('zoo', cpu && own('zoo', stat.zoos) < 1 && era >= 2 && pop >= 76);
  pick('beach_resort', () => cpu && own('beach_resort', stat.beachResorts) < 1 && era >= 2 && pop >= 84 && !!siteFor('beach_resort'));
  const aiThemeParkPool: StructureType[] =
    era >= 3
      ? ['theme_park_gate', 'roller_coaster', 'ferris_wheel', 'water_park', 'theme_plaza']
      : ['theme_park_gate', 'ferris_wheel', 'roller_coaster', 'theme_plaza'];
  let aiThemeParkHave = stat.themeParkCount;
  for (const v of THEME_PARK_STRUCTURES) aiThemeParkHave += (pend[v] ?? 0) + (stat.unfinished[v] ?? 0);
  if (cpu && era >= 2 && pop >= 92 && aiThemeParkHave < Math.min(4, Math.floor(pop / 90))) {
    pick(aiThemeParkPool[(o.tick + civ.id + aiThemeParkHave) % aiThemeParkPool.length], true);
  }
  // The player's auto-build keeps its original late town-hall rule
  pick('town_hall', !cpu && stat.halls < 2 && era >= 2 && civ.gold >= 30 && civ.stone >= 25);
  pick('wonder', era >= 2 && !civ.wonderBuilt && own('wonder', 0) < 1 && civ.gold >= 60 && civ.stone >= 50);
  // [review-fix] E4: a cut on shops or factories alone: the player's auto-builder adds more of that sector, last on its
  // wishlist and only while stone is not short (budget.ts taxSectorExtraCopies; never at or above 9 %). Fewest copies first.
  if (!cpu && taxSched && civ.stone >= TAX_HOUSING_CFG.stoneShortAt) {
    const sectorCounts: Partial<Record<StructureType, number>> = {
      market: stat.markets,
      tavern: stat.taverns,
      bank: stat.banks,
      emporium: stat.emporiums,
      workshop: stat.workshops,
      forge: stat.forges,
      factory: stat.factories,
      lumber_camp: stat.mills,
    };
    const sectorReady: Partial<Record<StructureType, boolean>> = {
      tavern: pop >= 14,
      bank: era >= 2 && pop >= 24,
      emporium: era >= 2 && civ.gold >= 38,
      forge: pop >= 10,
      factory: era >= 2 && civ.stone >= 28,
    };
    for (const sector of ['commercial', 'industrial'] as const) {
      const copies = taxSectorExtraCopies(taxSched, sector);
      if (copies <= 0 || res.d !== null) continue;
      let best: StructureType | null = null;
      let bestN = Infinity;
      for (const k of TAX_SECTOR_KINDS[sector]) {
        const n = own(k, sectorCounts[k] ?? 0);
        if (sectorReady[k] === false || (skip && skip.has(k)) || n >= 1 + copies || n >= bestN) continue;
        best = k;
        bestN = n;
      }
      if (best) pick(best, true);
    }
  }
  // [/review-fix]
  // Fallback housing: while housing is thin, or (computer civs) when nothing else is wanted and the cap is near
  pick(
    isLateKingdoms(civ) ? lateHome : era >= 2 ? (stat.villas < 1 ? 'villa' : 'townhouse') : 'house',
    totalHousing < 6 + eraWeight(era) * 3 || (cpu && nearCap)
  );
  return res.d;
}

/** Starting HP and attack of a newly recruited (or hired) unit. */
export function aiUnitBaseStats(role: UnitRole, era: number): { hp: number; atk: number } {
  const e = eraWeight(era) - 1;
  switch (role) {
    case 'soldier': return { hp: 115 + e * 20, atk: 16 + e * 5 };
    case 'archer': return { hp: 85 + e * 16, atk: 14 + e * 5 };
    case 'ranger': return { hp: 92 + e * 17, atk: 16 + e * 5 };
    case 'sapper': return { hp: 100 + e * 18, atk: 18 + e * 6 };
    case 'cavalry': return { hp: 135 + e * 24, atk: 20 + e * 6 };
    case 'paladin': return { hp: 175 + e * 30, atk: 24 + e * 7 };
    case 'siege': return { hp: 150 + e * 25, atk: 34 + e * 9 };
    case 'mage': return { hp: 90 + e * 15, atk: 22 + e * 7 };
    case 'warship': return { hp: 190 + e * 35, atk: 26 + e * 8 };
    case 'airship': return { hp: 210 + e * 35, atk: 28 + e * 8 };
    case 'scholar': return { hp: 75, atk: 5 };
    default: return { hp: 75, atk: 6 };
  }
}

/** Mercenary companies hired in rotation: two soldiers, then an archer, then cavalry. */
/** Land roles that defend a civ's capital and so muster on good ground instead of in the street. */
const DEFENDER_MUSTER_ROLES: ReadonlySet<UnitRole> = new Set<UnitRole>(['soldier', 'archer', 'ranger', 'cavalry', 'paladin', 'mage']);

/**
 * Where a freshly raised AI defender walks to first: the best ground within a few tiles of the capital (high ground,
 * chokepoints, forest for ranged roles). Computer civs only. Falls back to the capital tile itself.
 */
export function defenderMusterPoint(ctx: WorldContext, civ: Civilization, role: UnitRole): { x: number; y: number } | null {
  if (civ.id === ctx.chosenCivId || !civ.capital || !DEFENDER_MUSTER_ROLES.has(role)) return null;
  const pos = pickDefensivePosition(ctx, civ.capital, role);
  return { x: pos.x + 0.5, y: pos.y + 0.5 };
}

const MERCENARY_ROLES: readonly UnitRole[] = ['soldier', 'soldier', 'archer', 'cavalry'];
/** Tick of a civ's last "hired mercenaries" chronicle line (transient; one line per `mercNewsEvery` ticks). */
const mercNewsTick = new WeakMap<Civilization, number>();

/**
 * Mercenaries, the computer civs' war-time Gold sink: a computer civ at war that is below its army cap hires up to
 * `mercPerTick` troops for `mercGoldPerEra` × era Gold each (no food), keeping `mercReserveGold`. Rich civs recover
 * from lost battles faster. Returns how many were hired. Never acts for the player's civ.
 */
export function hireAiMercenaries(
  ctx: WorldContext,
  civ: Civilization,
  rosterSize: number,
  maxAgents: number,
  worldCivUnits: number
): number {
  const cfg = AI_GROWTH_CFG;
  if (civ.id === ctx.chosenCivId || !civ.capital) return 0;
  let enemy: Civilization | null = null;
  for (const other of ctx.civs) {
    if (other.id !== civ.id && other.isAlive && civ.relations[other.id] === 'war') {
      enemy = other;
      break;
    }
  }
  if (!enemy) return 0;
  const price = cfg.mercGoldPerEra * eraWeight(civ.era);
  let hired = 0;
  while (
    hired < cfg.mercPerTick &&
    rosterSize + hired < maxAgents &&
    worldCivUnits + hired < cfg.civUnitCap &&
    civ.gold - price >= cfg.mercReserveGold
  ) {
    const role = MERCENARY_ROLES[(ctx.totalTicks + hired) % MERCENARY_ROLES.length];
    const st = aiUnitBaseStats(role, civ.era);
    const x = civ.capital.x + 0.5;
    const y = civ.capital.y + 0.5;
    const muster = defenderMusterPoint(ctx, civ, role);
    civ.gold -= price;
    ctx.spawnUnit({
      role,
      civId: civ.id,
      x,
      y,
      tx: muster?.x ?? x,
      ty: muster?.y ?? y,
      state: 'idle',
      homeX: civ.capital.x,
      homeY: civ.capital.y,
      carryType: 'none',
      carryAmount: 0,
      hp: st.hp,
      maxHp: st.hp,
      attack: st.atk,
      cooldown: 0,
      era: civ.era,
      animPhase: ctx.rng() * 6,
      stateTimer: 0.2,
    });
    hired++;
  }
  if (hired > 0) {
    const last = mercNewsTick.get(civ);
    if (last === undefined || ctx.totalTicks - last >= cfg.mercNewsEvery) {
      mercNewsTick.set(civ, ctx.totalTicks);
      ctx.addChronicle(`${civ.name} is hiring mercenaries for its war with ${enemy.name}.`, 'warn', civ.capital);
    }
  }
  return hired;
}

/** Tick of a civ's last "importing grain" chronicle line (transient; one line per `grainNewsEvery` ticks). */
const grainNewsTick = new WeakMap<Civilization, number>();

/**
 * Grain imports (computer civs only, peace or war): when food covers fewer than `grainRunwayTicks` ticks of
 * `eating`, buy up to one tick's eating of food for `grainGoldPerFood` Gold each, keeping `grainReserveGold`.
 * Returns the food bought.
 */
export function buyAiGrain(ctx: WorldContext, civ: Civilization, eating: number): number {
  const cfg = AI_GROWTH_CFG;
  if (civ.id === ctx.chosenCivId || !civ.isAlive || !(eating > 0)) return 0;
  const target = eating * cfg.grainRunwayTicks;
  if (civ.food >= target) return 0;
  const affordable = Math.floor((civ.gold - cfg.grainReserveGold) / cfg.grainGoldPerFood);
  const qty = Math.floor(Math.min(eating, target - civ.food, affordable));
  if (qty <= 0) return 0;
  civ.food += qty;
  civ.gold -= qty * cfg.grainGoldPerFood;
  const last = grainNewsTick.get(civ);
  if (last === undefined || ctx.totalTicks - last >= cfg.grainNewsEvery) {
    grainNewsTick.set(civ, ctx.totalTicks);
    ctx.addChronicle(`${civ.name} is importing grain to feed its cities.`, 'info', civ.capital ?? undefined);
  }
  return qty;
}

const BUDGET_DEPTS = ['roadsTransit', 'firePolice', 'educationHealth', 'utilities'] as const;

/** Gold a computer civ pays for a grand festival at this population. */
export function aiFestivalGold(pop: number): number {
  return Math.round(AI_GROWTH_CFG.festivalGoldBase + AI_GROWTH_CFG.festivalGoldPerPop * Math.max(0, pop));
}

/** Per civ: last tick an ordinary building found no lot (its towns are full). Transient, like the site misses. */
const aiCrowdedAt = new WeakMap<Civilization, number>();
/** Per civ: whether a town-hall site existed at the last check, and the tick it may be rechecked. */
const aiHallSiteCheck = new WeakMap<Civilization, { ok: boolean; until: number }>();

/** Record that a civ's towns are full this tick (the build loop calls this; tests may too). */
export function markAiTownsCrowded(ctx: WorldContext, civ: Civilization): void {
  aiCrowdedAt.set(civ, ctx.totalTicks);
}

/**
 * Gold a computer civ is saving towards its next town: the charter fee while its towns are full, its next town
 * needs a charter (a finite fee above 0) and a town-hall site exists; otherwise 0. The peacetime sinks treat this
 * much of the pile as spoken for (see `savingCrowdedTicks`).
 */
export function aiTownSavingGoal(ctx: WorldContext, civ: Civilization, halls: number): number {
  const cfg = AI_GROWTH_CFG;
  if (civ.id === ctx.chosenCivId || !civ.isAlive) return 0;
  const crowdedAt = aiCrowdedAt.get(civ);
  if (crowdedAt === undefined || ctx.totalTicks - crowdedAt > cfg.savingCrowdedTicks) return 0;
  const fee = aiTownCharterFee(halls, civ.population);
  if (!(fee > 0) || !Number.isFinite(fee)) return 0;
  let check = aiHallSiteCheck.get(civ);
  if (!check || ctx.totalTicks >= check.until) {
    check = { ok: !!findBuildSiteForCiv(ctx, civ, 'town_hall'), until: ctx.totalTicks + cfg.savingSiteCheckTicks };
    aiHallSiteCheck.set(civ, check);
  }
  return check.ok ? fee : 0;
}

/**
 * Peacetime Gold sinks for computer civs (never the player's): a budget governor that funds departments above 100%
 * while the treasury is flush (wider hospital/fire/police/school coverage, more lore; the upkeep is a steady drain),
 * and a Gold-paid grand festival (growth, build speed, fireworks) when the pile is far past need. At war the budget
 * winds back to 100 so the money goes to mercenaries instead. `savingFor` Gold (see `aiTownSavingGoal`) is
 * held back: a civ saving for a town winds its budget down and throws no festival until it can pay. Returns what it
 * did, for tests.
 */
export function stepAiPeacetimeSpending(
  ctx: WorldContext,
  civ: Civilization,
  savingFor = 0
): { budget: 'raised' | 'lowered' | null; festivalGold: number } {
  const cfg = AI_GROWTH_CFG;
  const out: { budget: 'raised' | 'lowered' | null; festivalGold: number } = { budget: null, festivalGold: 0 };
  if (civ.id === ctx.chosenCivId || !civ.isAlive) return out;
  let atWar = false;
  for (const other of ctx.civs) {
    if (other.id !== civ.id && other.isAlive && civ.relations[other.id] === 'war') {
      atWar = true;
      break;
    }
  }
  const treasury = aiComfortableTreasury(civ.population);
  /** Gold the sinks may count: the pile minus what is being saved for a town. */
  const spare = civ.gold - Math.max(0, savingFor);

  if (ctx.totalTicks % cfg.budgetEvery === 0) {
    if (!civ.budget) civ.budget = createDefaultBudget();
    const b = civ.budget;
    if (!atWar && spare > treasury * cfg.budgetRaiseMult) {
      for (const d of BUDGET_DEPTS) {
        if (b[d] < cfg.budgetMax) {
          b[d] = Math.min(cfg.budgetMax, b[d] + cfg.budgetStep);
          out.budget = 'raised';
        }
      }
    } else if (atWar || spare < treasury) {
      for (const d of BUDGET_DEPTS) {
        if (b[d] > 100) {
          b[d] = Math.max(100, b[d] - cfg.budgetStep);
          out.budget = 'lowered';
        }
      }
    }
  }

  if (
    !atWar &&
    (civ.festivalTimer ?? 0) <= 0 &&
    (civ.festivalCooldown ?? 0) <= 0 &&
    spare > treasury * cfg.festivalTriggerMult
  ) {
    const price = aiFestivalGold(civ.population);
    if (spare - price >= treasury) {
      civ.gold -= price;
      civ.festivalTimer = STREET_FESTIVAL_DURATION_TICKS;
      civ.festivalCooldown = cfg.festivalCooldownTicks;
      out.festivalGold = price;
      ctx.addChronicle(
        `${civ.name} threw a grand festival in its streets (${price.toLocaleString('en-US')} Gold).`,
        'info',
        civ.capital ?? undefined
      );
    }
  }
  return out;
}

/** Per civ: structure kind -> first tick a failed site search for it may run again (see `noSiteRetryTicks`). */
const AI_SITE_MISSES = new WeakMap<Civilization, Map<StructureType, number>>();

export function aiSiteMisses(civ: Civilization): Map<StructureType, number> {
  let m = AI_SITE_MISSES.get(civ);
  if (!m) {
    m = new Map();
    AI_SITE_MISSES.set(civ, m);
  }
  return m;
}

