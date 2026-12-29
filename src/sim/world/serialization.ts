import type { WorldState } from '../engine.ts';
import {
  cloneCurveTileGeom,
  decodePackedTiles,
  encodePackedTiles,
  type PackedSnapshotPayload,
} from './packedTiles.ts';
import { sanitizeTimelapseFrames } from '../timelapse.ts';
import { MANDATE_PERK_DEFS, normalizeElectionBreakdown } from '../mayor.ts';
import { CLIMATE_PACE_VERSION, restoredSeaLevelCm, stepSeaLevelTick } from '../seaLevel.ts';
import { generateCitizenFeed } from '../citizenFeed.ts';
import {
  cloneDemographicsReport,
  cloneMigrationReport,
  cloneWorkforceTiers,
  createDefaultDemographics,
  createDefaultMigration,
  createDefaultWorkforce,
  getCivActiveWorkforce,
  syncCivCohortsToPopulation,
} from '../workforce.ts';
import {
  cloneCurationState,
  cloneTourismReport,
  createDefaultCurationState,
  createDefaultTourismReport,
} from '../tourism.ts';
import { normalizeCityBills } from '../runningCosts.ts';
import { normalizeCityMarket } from '../cityMarket.ts';
import { normalizeWarEconomy } from '../war/warEconomyTick.ts';
import {
  cloneCivicSpectacle,
  sanitizeCivicSpectacle,
  sanitizeCompletedCivicSpectacles,
} from '../worldsFairGames.ts';
import { recalculateTerritories } from '../civAi.ts';
import {
  cleanupRedundantRoadBlobs,
  createDefaultOrdinances,
  evaluateCitySystems,
  linkDisconnectedRoadIslands,
  resetRoadLoadSmoothing,
} from '../citySystems.ts';
import {
  DEPARTMENT_BUDGET_DEFS,
  ERA_SCHEMA_REVISION,
  PARK_CAP_STYLE_DEFS,
  PLAZA_STYLE_DEFS,
  WAR_RELIC_ORDER,
  clampEra,
  createDefaultBudget,
  createInitialWarRelics,
  getStructureDensityTier,
  getStructureZoneCategory,
  migrateLegacyEra,
} from '../constants.ts';
import { isBridgeStructure } from '../roadPlanner.ts';
import { deserializeCityHistory, serializeCityHistory } from '../history.ts';
import { deserializeCityArcs, serializeCityArcs } from '../arcs/index.ts';
import {
  deserializeJointProjects,
  serializeJointProjects,
  type JointProject,
} from '../diplomacy/jointProjects.ts';
import { cloneTreasurySinks, deserializeTreasurySinks } from '../sinks/treasurySinks.ts';
import {
  cloneDisasterLosses,
  cloneReliefDeployments,
  sanitizeDisasterLosses,
  sanitizeReliefDeployments,
  shiftDisasterLosses,
  shiftReliefDeployments,
} from '../disasterRecovery.ts';
import { serializeActiveParades, shiftSavedParades } from '../events.ts';
import { scanBorderConnections } from '../regional.ts';
import { WARFARE_PACING_DEFS, evaluateWorldTension } from '../worldTension.ts';
import { createDefaultDistrictPolicies } from '../districts.ts';
import { cloneDiplomacyStandings } from '../diplomacy.ts';
import { cloneFactionsRecord, createInitialFactions } from '../factions.ts';
import { cloneMacroCycle, createInitialMacroCycle, normalizeTaxPolicy } from '../macroFinance.ts';
import { cloneNeighborhoodReport } from '../neighborhoods.ts';
import {
  cloneHazardReport,
  isValidEmergencyResponseMode,
  normalizeContagionCounter,
} from '../disasters.ts';
import { cloneColonyCharters } from '../envoysAndCharters.ts';
import { createWorldMap } from '../mapGen.ts';
import { copyTilePlain, withCanonicalTileShape } from '../tileShape.ts';
import { cloneServiceFunding, normalizeServiceFunding } from '../budget.ts';
import { applySpectacleRefunds, normalizeSpectacleHostedTick, pendingSpectacleRefunds } from '../spectacles.ts';
import { cloneAiRivalryState } from '../aiRivalry.ts';
import { isCrisisEnabled, normalizeCrisisSettings } from '../crisisSettings.ts';
import { YEAR_LEDGER_MAX } from '../calendar.ts';
import { MAX_TRANSIT_CAPACITY_LEVEL, MAX_TRANSIT_FLEET } from '../transitEconomics.ts';
import { isValidGridPriorityMode } from '../gridCrises.ts';
import { AERIAL_COLORS, AERIAL_MODE_SPECS } from '../aerialTransit.ts';
import { FISH_TILE_FULL } from '../fishing.ts';
import { cloneTelegraphedDisaster, sanitizeTelegraphedDisaster } from '../telegraphedDisasters.ts';
import {
  cloneRegionalMegaproject,
  sanitizeCompletedMegaprojects,
  sanitizeRegionalMegaproject,
} from '../regionalMegaprojects.ts';
import { cloneDraftPlan, sanitizeDraftPlan } from '../draftPlan.ts';
import { computeMaxFaith } from '../milestones.ts';
import { recomputeAllHydroReservoirs } from '../hydro.ts';
import type {
  AerialLineKind,
  BridgeKind,
  CongestionPricingTier,
  Coord,
  DistrictArchTheme,
  EraId,
  MapPreset,
  Tile,
  TransitScheduleMode,
  WorldSnapshot,
} from '../../types.ts';
import { LEGACY_MAX_MAP_SIZE, MAP_SIZE } from '../../types.ts';

/**
 * [feat-resource-deposits-fish-game] The fish-and-game civ fields are transient (sim/foodSources.ts). serialize (the save
 * file), toSnapshot (undo) and restoreFromSnapshot (every load) all copy civs with a spread, which would carry them, so
 * all three overwrite them with undefined: JSON.stringify then leaves them out of the save, and a load restarts them.
 */
export const TRANSIENT_FISH_AND_GAME_FIELDS = {
  fishLandedFood: undefined,
  fishingRate: undefined,
  gameTakenFood: undefined,
  huntingRate: undefined,
  roomMadeTick: undefined,
  tourismTileMetrics: undefined,
  unitGoldAccum: undefined,
  unitGoldPerTick: undefined,
} as const;

const LEGACY_CLASSIC_DILEMMA_GOLD_COST: Record<string, number | undefined> = {
  host_grand_pavilion: 35,
  lavish_parade: 20,
  charter_fleet: 25,
};

/** Slow calendar fields passed from engine.ts (kept out of sub-modules so calendarClockGuard stays pinned cleanly). */
export interface SlowCalendarPair {
  year: number;
  month: number;
}

export interface RestoreSnapshotHooks {
  setEntityIdCounter: (nextId: number) => void;
  syncChosenPantheonState: () => void;
}

type WorldSnapshotWithJointProjects = WorldSnapshot & {
  jointProjects?: JointProject[];
};

export function buildWorldSnapshot(world: WorldState, calendar: SlowCalendarPair): WorldSnapshot {
  world.finishWorldTick(); // never record or edit a world whose macro tick is half done
  return {
    version: 6,
    schemaRevision: ERA_SCHEMA_REVISION,
    worldName: world.worldName,
    climate: world.climate,
    mapPreset: world.mapPreset,
    ...calendar,
    totalTicks: world.totalTicks,
    yearLengthTicks: world.yearLengthTicks,
    calendarTick: world.calendarTick,
    worldSeed: world.worldSeed,
    paceYear: world.paceYear,
    paceMonth: world.paceMonth,
    paceMonthTick: world.paceMonthTick,
    faith: world.faith,
    maxFaith: world.maxFaith,
    infiniteMana: world.infiniteMana,
    dayTime: world.dayTime,
    autoCycleDay: world.autoCycleDay,
    chosenCivId: world.chosenCivId,
    activeZoneDensity: world.activeZoneDensity,
    activeRoadStyle: world.activeRoadStyle,
    activeMusterRole: world.activeMusterRole,
    autoZoneGridRoads: world.autoZoneGridRoads,
    roadAutoZone: world.roadAutoZone,
    activeBridgeKind: world.activeBridgeKind,
    autoApproveTunnels: world.autoApproveTunnels,
    tiles: (() => {
      const srcRows = world.tiles;
      const h = srcRows.length;
      const outRows: Tile[][] = new Array(h);
      for (let y = 0; y < h; y++) {
        const srcRow = srcRows[y];
        const w = srcRow.length;
        const outRow: Tile[] = new Array(w);
        for (let x = 0; x < w; x++) {
          const t = srcRow[x];
          const c: Tile = copyTilePlain(t);
          c.previewSeed = undefined; // a design being tried on is never saved
          c.drawbridgeOpen = t.drawbridgeOpen ? true : undefined;
          c.multiTileOrigin = t.multiTileOrigin ? { x: t.multiTileOrigin.x, y: t.multiTileOrigin.y } : null;
          c.multiTileSize = t.multiTileSize ? { w: t.multiTileSize.w, h: t.multiTileSize.h } : null;
          if (t.elevatedDeck) {
            c.elevatedDeck = {
              ...t.elevatedDeck,
              partnerOffset: t.elevatedDeck.partnerOffset
                ? { x: t.elevatedDeck.partnerOffset.x, y: t.elevatedDeck.partnerOffset.y }
                : undefined,
              atGrade: t.elevatedDeck.atGrade ? { ...t.elevatedDeck.atGrade } : undefined,
              curveGeom: t.elevatedDeck.curveGeom ? cloneCurveTileGeom(t.elevatedDeck.curveGeom) : undefined,
            };
          } else {
            c.elevatedDeck = undefined;
          }
          c.tunnelTube = t.tunnelTube ? { ...t.tunnelTube } : undefined;
          c.skybridgeTo = t.skybridgeTo ? { x: t.skybridgeTo.x, y: t.skybridgeTo.y } : undefined;
          c.customCoaster = t.customCoaster ? { ...t.customCoaster } : undefined;
          c.dirFlow = t.dirFlow ? [t.dirFlow[0], t.dirFlow[1], t.dirFlow[2], t.dirFlow[3]] : undefined;
          c.curveGeom = t.curveGeom ? cloneCurveTileGeom(t.curveGeom) : undefined;
          c.railCurveGeom = t.railCurveGeom ? cloneCurveTileGeom(t.railCurveGeom) : undefined;
          c.subwayCurveGeom = t.subwayCurveGeom ? cloneCurveTileGeom(t.subwayCurveGeom) : undefined;
          outRow[x] = c;
        }
        outRows[y] = outRow;
      }
      return outRows;
    })(),
    civs: world.civs.map((c) => ({
      ...c,
      ...TRANSIENT_FISH_AND_GAME_FIELDS, // [feat-resource-deposits-fish-game] never saved
      capital: c.capital ? { ...c.capital } : null,
      cities: (c.cities ?? []).map((ct) => ({ ...ct })),
      rallyPoint: c.rallyPoint ? { ...c.rallyPoint } : null,
      ordinances: { ...c.ordinances },
      milestones: c.milestones ? { ...c.milestones } : undefined,
      treasurySinks: c.treasurySinks ? cloneTreasurySinks(c.treasurySinks) : undefined,
      budget: { ...createDefaultBudget(), ...(c.budget ?? {}) },
      relations: { ...c.relations },
      deityAspect: c.deityAspect ?? null,
      deityPerkTier: c.deityPerkTier ?? 0,
      deitySwitchCooldown: c.deitySwitchCooldown ?? 0,
      festivalTimer: c.festivalTimer ?? 0,
      festivalCooldown: c.festivalCooldown ?? 0,
      neighborContracts: c.neighborContracts
        ? c.neighborContracts.map((nc) => ({ ...nc }))
        : undefined,
      edgeTradePolicy: c.edgeTradePolicy ? { ...c.edgeTradePolicy } : undefined,
      crossCivLabor: c.crossCivLabor ? { ...c.crossCivLabor } : undefined,
      activeDeals: c.activeDeals ? c.activeDeals.map((d) => ({ ...d })) : undefined,
      bonds: c.bonds ? c.bonds.map((b) => ({ ...b })) : undefined,
      factions: c.factions ? cloneFactionsRecord(c.factions) : undefined,
      crisisCooldown: typeof c.crisisCooldown === 'number' ? c.crisisCooldown : 0,
      lobbyCooldowns: c.lobbyCooldowns ? { ...c.lobbyCooldowns } : undefined,
      activeCharterBuffs: c.activeCharterBuffs
        ? c.activeCharterBuffs.map((b) => ({ ...b }))
        : undefined,
      aiRivalry: cloneAiRivalryState(c.aiRivalry),
      warEconomy: c.warEconomy ? { ...c.warEconomy } : undefined, // [feat-war-economy]
      cityBills: c.cityBills ? { ...c.cityBills } : undefined,
      cityMarket: c.cityMarket ? { ...c.cityMarket, bought: { ...c.cityMarket.bought } } : undefined,
      commuteStats: c.commuteStats
        ? {
            ...c.commuteStats,
            modeSplitPct: { ...c.commuteStats.modeSplitPct },
            topBottlenecks: c.commuteStats.topBottlenecks.map((b) => ({ ...b })),
          }
        : undefined,
      rushHourSurgeTolls: Boolean(c.rushHourSurgeTolls),
      diplomacyStandings: cloneDiplomacyStandings(c.diplomacyStandings),
      regionalCompetition: c.regionalCompetition ? { ...c.regionalCompetition } : undefined,
      regionalTrophies: c.regionalTrophies ?? 0,
      gridPriorityMode: isValidGridPriorityMode(c.gridPriorityMode)
        ? c.gridPriorityMode
        : 'balanced',
      utilityPeakReport: c.utilityPeakReport ? { ...c.utilityPeakReport } : undefined,
      neighborhoodReport: cloneNeighborhoodReport(c.neighborhoodReport),
      emergencyMode: isValidEmergencyResponseMode(c.emergencyMode) ? c.emergencyMode : 'standby',
      pendingDeceased:
        typeof c.pendingDeceased === 'number' && Number.isFinite(c.pendingDeceased)
          ? Math.max(0, c.pendingDeceased)
          : 0,
      homelessCount:
        typeof c.homelessCount === 'number' && Number.isFinite(c.homelessCount)
          ? Math.max(0, Math.round(c.homelessCount))
          : 0,
      inmateCount:
        typeof c.inmateCount === 'number' && Number.isFinite(c.inmateCount)
          ? Math.max(0, Math.round(c.inmateCount))
          : 0,
      rehabCount:
        typeof c.rehabCount === 'number' && Number.isFinite(c.rehabCount)
          ? Math.max(0, Math.round(c.rehabCount))
          : 0,
      totalArrests:
        typeof c.totalArrests === 'number' && Number.isFinite(c.totalArrests)
          ? Math.max(0, Math.round(c.totalArrests))
          : 0,
      rehabilitatedTotal:
        typeof c.rehabilitatedTotal === 'number' && Number.isFinite(c.rehabilitatedTotal)
          ? Math.max(0, Math.round(c.rehabilitatedTotal))
          : 0,
      evacuationActive: Boolean(c.evacuationActive),
      techTreeEnabled: c.techTreeEnabled ? true : undefined,
      devPointsEarned:
        typeof c.devPointsEarned === 'number' && Number.isFinite(c.devPointsEarned)
          ? Math.max(0, Math.floor(c.devPointsEarned))
          : undefined,
      devPointsSpent:
        typeof c.devPointsSpent === 'number' && Number.isFinite(c.devPointsSpent)
          ? Math.max(0, Math.floor(c.devPointsSpent))
          : undefined,
      unlockedTechIds: Array.isArray(c.unlockedTechIds) && c.unlockedTechIds.length > 0
        ? [...c.unlockedTechIds]
        : undefined,
      earthquakesSurvived:
        typeof c.earthquakesSurvived === 'number' && Number.isFinite(c.earthquakesSurvived)
          ? Math.max(0, Math.floor(c.earthquakesSurvived))
          : 0,
      mayorApproval:
        typeof c.mayorApproval === 'number' && Number.isFinite(c.mayorApproval)
          ? Math.max(0, Math.min(100, Math.round(c.mayorApproval)))
          : 65,
      electionsWon:
        typeof c.electionsWon === 'number' && Number.isFinite(c.electionsWon)
          ? Math.max(0, Math.floor(c.electionsWon))
          : 0,
      lastElectionPaceYear:
        typeof c.lastElectionPaceYear === 'number' && Number.isFinite(c.lastElectionPaceYear)
          ? Math.max(0, Math.floor(c.lastElectionPaceYear))
          : 0,
      mayorTermStatus:
        c.mayorTermStatus === 'mandate' || c.mayorTermStatus === 'probation'
          ? c.mayorTermStatus
          : 'serving',
      lastElectionVotePct:
        typeof c.lastElectionVotePct === 'number' && Number.isFinite(c.lastElectionVotePct)
          ? Math.max(0, Math.min(100, Math.round(c.lastElectionVotePct)))
          : undefined,
      mayorPromise: c.mayorPromise ? { ...c.mayorPromise } : null,
      mayorChallenger: c.mayorChallenger ? { ...c.mayorChallenger } : null,
      lastElectionBreakdown: normalizeElectionBreakdown(c.lastElectionBreakdown),
      mayorMandatePerk:
        c.mayorMandatePerk && c.mayorMandatePerk in MANDATE_PERK_DEFS ? c.mayorMandatePerk : null,
      lastCampaignPlankPaceYear:
        typeof c.lastCampaignPlankPaceYear === 'number' && Number.isFinite(c.lastCampaignPlankPaceYear)
          ? Math.max(0, Math.floor(c.lastCampaignPlankPaceYear))
          : 0,
      promisesKept:
        typeof c.promisesKept === 'number' && Number.isFinite(c.promisesKept)
          ? Math.max(0, Math.floor(c.promisesKept))
          : 0,
      promisesBroken:
        typeof c.promisesBroken === 'number' && Number.isFinite(c.promisesBroken)
          ? Math.max(0, Math.floor(c.promisesBroken))
          : 0,
      confidenceVoteCooldown:
        typeof c.confidenceVoteCooldown === 'number' && Number.isFinite(c.confidenceVoteCooldown)
          ? Math.max(0, Math.floor(c.confidenceVoteCooldown))
          : 0,
      concessionTaxCap: c.concessionTaxCap ? { ...c.concessionTaxCap } : undefined,
      concessionCleanAirLockTicks:
        typeof c.concessionCleanAirLockTicks === 'number' && Number.isFinite(c.concessionCleanAirLockTicks)
          ? Math.max(0, Math.floor(c.concessionCleanAirLockTicks))
          : 0,
      mayorMandatePerkLockedUntilYear:
        typeof c.mayorMandatePerkLockedUntilYear === 'number' && Number.isFinite(c.mayorMandatePerkLockedUntilYear)
          ? Math.max(0, Math.floor(c.mayorMandatePerkLockedUntilYear))
          : 0,
      spectacleAfterglows: Array.isArray(c.spectacleAfterglows)
        ? c.spectacleAfterglows.map((ag) => ({ ...ag }))
        : undefined,
      spectacleHostedTick: c.spectacleHostedTick ? { ...c.spectacleHostedTick } : undefined,
      hazardReport: cloneHazardReport(c.hazardReport),
      substationOutageTicks:
        typeof c.substationOutageTicks === 'number' ? c.substationOutageTicks : 0,
      contagionOutbreakSpreads: c.contagionOutbreakSpreads ?? 0,
      contagionCooldownTicks: c.contagionCooldownTicks ?? 0,
      taxPolicy: c.taxPolicy ? { ...c.taxPolicy } : undefined,
      // [feat-budget-emergency]
      serviceFunding: cloneServiceFunding(c.serviceFunding),
      // [/feat-budget-emergency]
      seaport: c.seaport ? { ...c.seaport } : undefined,
      portImports: c.portImports ? { ...c.portImports } : undefined,
      exportContracts: Array.isArray(c.exportContracts)
        ? c.exportContracts.map((ec) => ({ ...ec }))
        : undefined,
      supplyProfits: c.supplyProfits ? { ...c.supplyProfits } : undefined,
      coalTradePolicy: c.coalTradePolicy,
      oilTradePolicy: c.oilTradePolicy,
      reserveFundGold: typeof c.reserveFundGold === 'number' ? c.reserveFundGold : 0,
      envoyPrestigeCount: typeof c.envoyPrestigeCount === 'number' ? c.envoyPrestigeCount : 0,
      colonyCharters: cloneColonyCharters(c.colonyCharters),
      workforce: cloneWorkforceTiers(c.workforce),
      demographics: cloneDemographicsReport(c.demographics),
      migration: cloneMigrationReport(c.migration),
      archaeology: cloneCurationState(c.archaeology),
      tourism: cloneTourismReport(c.tourism),
      themeParkMiniGame: c.themeParkMiniGame
        ? {
            ...c.themeParkMiniGame,
            ...(c.themeParkMiniGame.customCoaster ? { customCoaster: { ...c.themeParkMiniGame.customCoaster } } : {}),
          }
        : undefined,
    })),
    units: world.units.map((u) => ({ ...u })),
    weather: world.weather.map((w) => ({ ...w })),
    tradeRoutes: world.tradeRoutes.map((r) => ({
      ...r,
      fromCity: { ...r.fromCity },
      toCity: { ...r.toCity },
    })),
    districts: world.districts.map((d) => ({
      ...d,
      archTheme: d.archTheme ?? 'auto_era',
      congestionTier: d.congestionTier ?? 'off',
      parkingFeeTier: d.parkingFeeTier ?? 'free',
      policies: { ...d.policies },
    })),
    transitLines: world.transitLines.map((tl) => ({
      ...tl,
      schedule: tl.schedule ?? 'all_day',
      headwayMin: tl.headwayMin,
      overcrowded: Boolean(tl.overcrowded),
      stationTransferBonus: tl.stationTransferBonus ?? 0,
      from: { ...tl.from },
      to: { ...tl.to },
      path: tl.path ? tl.path.map((p) => ({ ...p })) : undefined,
      stops: tl.stops ? tl.stops.map((s) => ({ ...s })) : undefined,
    })),
    aerialLines: world.aerialLines.map((al) => ({
      ...al,
      from: { ...al.from },
      to: { ...al.to },
      pylons: Array.isArray(al.pylons) ? al.pylons.map((p) => ({ ...p })) : [],
    })),
    activeDistrictId: world.activeDistrictId,
    relics: world.relics.map((r) => ({ ...r })),
    invasions: world.invasions.map((inv) => ({ ...inv })),
    warfarePacingMode: world.warfarePacingMode,
    crisisSettings: { ...world.crisisSettings },
    worldTension: world.worldTension ? { ...world.worldTension } : undefined,
    pendingScoutAlert: world.pendingScoutAlert ? { ...world.pendingScoutAlert } : null,
    lastScoutResolvedTick: world.lastScoutResolvedTick,
    lastInvasionEndTick: world.lastInvasionEndTick,
    macroCycle: cloneMacroCycle(world.macroCycle),
    victory: world.victory ? { ...world.victory } : null,
    borderConnections: world.borderConnections.map((bc) => ({ ...bc })),
    activeDilemma: world.activeDilemma
      ? {
          ...world.activeDilemma,
          choices: world.activeDilemma.choices.map((ch) => ({
            ...ch,
            factionDeltas: ch.factionDeltas ? { ...ch.factionDeltas } : undefined,
          })),
        }
      : null,
    pendingDilemmas: world.pendingDilemmas.map((d) => ({
      ...d,
      choices: d.choices.map((ch) => ({
        ...ch,
        factionDeltas: ch.factionDeltas ? { ...ch.factionDeltas } : undefined,
      })),
    })),
    resolvedDilemmaIds: [...world.resolvedDilemmaIds],
    petitionCooldown: world.petitionCooldown ?? 0,
    rivalNews: world.rivalNews ? JSON.parse(JSON.stringify(world.rivalNews)) : undefined,
    serviceCapacityRules: 1,
    serviceCapacityPhaseInStartTick: world.serviceCapacityPhaseInStartTick,
    pendingPetition: world.pendingPetition ? { ...world.pendingPetition } : null,
    pendingPeaceOffer: world.pendingPeaceOffer ? { ...world.pendingPeaceOffer } : null,
    activeScenario: world.activeScenario
      ? {
          ...world.activeScenario,
          objectives: world.activeScenario.objectives.map((o) => ({ ...o })),
          ...(world.activeScenario.baseline ? { baseline: { ...world.activeScenario.baseline } } : {}),
        }
      : null,
    activeRegionalBid: world.activeRegionalBid
      ? {
          ...world.activeRegionalBid,
          scoresByCiv: { ...world.activeRegionalBid.scoresByCiv },
          boostedByCiv: { ...world.activeRegionalBid.boostedByCiv },
        }
      : null,
    activeDisaster: cloneTelegraphedDisaster(world.activeDisaster),
    lastDisasterEndTick: world.lastDisasterEndTick,
    disasterLosses: cloneDisasterLosses(world.disasterLosses),
    reliefDeployments: cloneReliefDeployments(world.reliefDeployments),
    savedParades: serializeActiveParades(world.events),
    activeRegionalMegaproject: cloneRegionalMegaproject(world.activeRegionalMegaproject),
    completedRegionalMegaprojects: world.completedRegionalMegaprojects.map((r) => ({
      ...r,
      participantCivIds: [...r.participantCivIds],
    })),
    activeCivicSpectacle: cloneCivicSpectacle(world.activeCivicSpectacle),
    completedCivicSpectacles: world.completedCivicSpectacles.map((r) => ({ ...r })),
    draftPlan: cloneDraftPlan(world.draftPlan),
    deityAspect: world.deityAspect,
    festivalTimer: world.festivalTimer,
    festivalCooldown: world.festivalCooldown,
    history: world.history.map((h) => ({ ...h })),
    yearLedger: world.yearLedger.map((r) => ({ ...r })),
    yearEvents: world.yearEvents.map((e) => ({ ...e })),
    timelapseFrames: world.timelapseFrames.map((f) => ({ ...f })),
    seaLevelCm: world.seaLevelCm,
    climatePace: CLIMATE_PACE_VERSION,
    cityHistory: serializeCityHistory(world.cityHistory),
    jointProjects: serializeJointProjects(world.jointProjects),
    cityArcs: serializeCityArcs(world.cityArcs),
  } as WorldSnapshotWithJointProjects;
}

export function applyWorldSnapshotBody(
  world: WorldState,
  snap: WorldSnapshot,
  skipCityEval: boolean,
  hooks: RestoreSnapshotHooks
): void {
  // Saves before schemaRevision 8 stored five ages (I–V); fold them onto today's three.
  const eraOf: (era: number) => EraId =
    (snap.schemaRevision ?? 0) < ERA_SCHEMA_REVISION ? migrateLegacyEra : clampEra;

  world.faith = typeof snap.faith === 'number' && Number.isFinite(snap.faith) ? Math.max(0, snap.faith) : 200;
  world.maxFaith =
    typeof snap.maxFaith === 'number' && Number.isFinite(snap.maxFaith) ? Math.max(500, snap.maxFaith) : 500;
  world.infiniteMana = Boolean(snap.infiniteMana);
  world.dayTime = snap.dayTime ?? 0.28;
  world.autoCycleDay = snap.autoCycleDay ?? true;
  world.chosenCivId = snap.chosenCivId ?? 1;
  world.activeZoneDensity = snap.activeZoneDensity ?? 1;
  world.activeRoadStyle = snap.activeRoadStyle ?? 'cobble';
  world.activeMusterRole = snap.activeMusterRole ?? 'auto';
  world.activeBridgeKind = snap.activeBridgeKind ?? 'stone_arch';
  world.autoApproveTunnels = Boolean(snap.autoApproveTunnels);
  world.autoZoneGridRoads = Boolean(snap.autoZoneGridRoads);
  world.roadAutoZone = snap.roadAutoZone ?? 'none';
  world.activeDistrictId = snap.activeDistrictId ?? null;
  // A restored map must not inherit the previous map's solver volumes or smoothed road load.
  world.roadVolumeVeh = undefined;
  world.roadVolumeByPurpose = undefined;
  world.roadVcRatio = undefined;
  resetRoadLoadSmoothing(world);
  world.tiles = snap.tiles.map((row) =>
    row.map((t) => {
      const structure = t.structure ?? 'none';
      const inferredBridgeKind: BridgeKind | undefined =
        t.bridgeKind ??
        (structure === 'bridge'
          ? t.roadStyle === 'highway' || t.roadStyle === 'highway_elevated'
            ? 'suspension'
            : t.roadStyle === 'bus_tram' || t.roadStyle === 'avenue_4lane'
              ? 'steel_truss'
              : t.roadStyle === 'dirt'
                ? 'wooden_trestle'
                : 'stone_arch'
          : structure === 'drawbridge'
            ? 'drawbridge'
            : undefined);
      // [feat-resource-deposits-fish-game] A fish node is only real on shallow water at sea level: a stray one (on land,
      // deep water or raised ground) loads as no deposit. On a real shoal a stock that is not a number from 0 to full
      // (NaN, negative, over-full) loads as a full shoal; a stored 0 stays 0, because a fished-out shoal refills.
      let resourceNode = t.resourceNode ?? 'none';
      let resourceAmount = t.resourceAmount ?? 0;
      if (resourceNode === 'fish') {
        const stock: unknown = t.resourceAmount; // raw: null (what JSON makes of a NaN) is not a stock
        if (t.terrain !== 'water' || t.elevation !== 0) {
          resourceNode = 'none';
          resourceAmount = 0;
        } else if (stock !== undefined && !(typeof stock === 'number' && stock >= 0 && stock <= FISH_TILE_FULL)) {
          resourceAmount = FISH_TILE_FULL;
        }
      }
      return withCanonicalTileShape({
        ...copyTilePlain(t),
        structure,
        resourceNode,
        resourceAmount,
        ownerCivId: t.ownerCivId ?? null,
        zone:
          t.zone === 'residential' ||
          t.zone === 'commercial' ||
          t.zone === 'industrial' ||
          t.zone === 'mixed' ||
          t.zone === 'none'
            ? t.zone
            : getStructureZoneCategory(structure),
        zoneDensity: t.zoneDensity ?? getStructureDensityTier(structure),
        structureEra: eraOf(t.structureEra ?? 1),
        level: t.level ?? 1,
        hp: t.hp ?? 0,
        maxHp: t.maxHp ?? 0,
        buildProgress: t.buildProgress ?? 100,
        blessedTimer: t.blessedTimer ?? 0,
        plagueTimer: t.plagueTimer ?? 0,
        onFire: t.onFire ?? 0,
        lavaAge: t.lavaAge ?? 0,
        roadConnected: Boolean(t.roadConnected),
        trafficLoad: t.trafficLoad ?? 0,
        landValue: t.landValue ?? (t.terrain === 'water' || t.terrain === 'deep_water' ? 45 : 38),
        pollution: t.pollution ?? 0,
        powered: Boolean(t.powered),
        watered: Boolean(t.watered),
        missingUtility: t.missingUtility ?? 'none',
        transitCoverage: t.transitCoverage ?? 0,
        fireCoverage: Boolean(t.fireCoverage),
        safetyCoverage: Boolean(t.safetyCoverage),
        sanitationCoverage: Boolean(t.sanitationCoverage),
        educationAccess: t.educationAccess ?? 0,
        hasBusStop: Boolean(t.hasBusStop),
        hasTourBusStop: Boolean(t.hasTourBusStop),
        transferHub: Boolean(t.transferHub),
        roadWithin4: Boolean(t.roadWithin4),
        hasWaterfall: Boolean(t.hasWaterfall),
        districtId: t.districtId ?? null,
        waterPipe: Boolean(t.waterPipe || structure === 'aqueduct'),
        subwayTunnel: Boolean(t.subwayTunnel),
        hasSubwayStation: Boolean(t.hasSubwayStation),
        hasRailCrossing: Boolean(t.hasRailCrossing),
        hasOverpass: Boolean(t.hasOverpass),
        isTunnel: Boolean(t.isTunnel),
        historic: Boolean(t.historic),
        breached: Boolean(t.breached),
        blockaded: Boolean(t.blockaded),
        drawbridgeOpen: Boolean(t.drawbridgeOpen),
        diagEdges: typeof t.diagEdges === 'number' && t.diagEdges !== 0 ? t.diagEdges : undefined,
        curveGeom: t.curveGeom ? cloneCurveTileGeom(t.curveGeom) : undefined,
        railCurveGeom: t.railCurveGeom ? cloneCurveTileGeom(t.railCurveGeom) : undefined,
        bridgeKind: inferredBridgeKind,
        roadCondition: typeof t.roadCondition === 'number' ? t.roadCondition : 100,
        noiseLevel: typeof t.noiseLevel === 'number' ? t.noiseLevel : 0,
        elevatedDeck: t.elevatedDeck
          ? {
              ...t.elevatedDeck,
              partnerOffset: t.elevatedDeck.partnerOffset ? { ...t.elevatedDeck.partnerOffset } : undefined,
              atGrade: t.elevatedDeck.atGrade ? { ...t.elevatedDeck.atGrade } : undefined,
              curveGeom: t.elevatedDeck.curveGeom ? cloneCurveTileGeom(t.elevatedDeck.curveGeom) : undefined,
            }
          : undefined,
        tunnelTube: t.tunnelTube ? { ...t.tunnelTube } : undefined,
        skybridgeTo: t.skybridgeTo ? { x: t.skybridgeTo.x, y: t.skybridgeTo.y } : undefined,
        customCoaster: t.customCoaster ? { ...t.customCoaster } : undefined,
        subwayCurveGeom: t.subwayCurveGeom ? cloneCurveTileGeom(t.subwayCurveGeom) : undefined,
        multiTileOrigin: t.multiTileOrigin ? { ...t.multiTileOrigin } : null,
        multiTileSize: t.multiTileSize ? { ...t.multiTileSize } : null,
        buildingRot:
          t.buildingRot === 0 || t.buildingRot === 1 || t.buildingRot === 2 || t.buildingRot === 3
            ? t.buildingRot
            : undefined,
        plazaStyle: t.plazaStyle && t.plazaStyle in PLAZA_STYLE_DEFS ? t.plazaStyle : undefined,
        canalStyle:
          t.canalStyle === 'venetian' || t.canalStyle === 'dutch' || t.canalStyle === 'modern'
            ? t.canalStyle
            : undefined,
        sunkenHighway: t.sunkenHighway ? true : undefined,
        parkCapStyle: t.parkCapStyle && t.parkCapStyle in PARK_CAP_STYLE_DEFS ? t.parkCapStyle : undefined,
        hasBikeLane: t.hasBikeLane ? true : undefined,
        hasBusLane: t.hasBusLane ? true : undefined,
        noStreetParking: t.noStreetParking ? true : undefined,
        parkingFee:
          t.parkingFee === 0 || t.parkingFee === 1 || t.parkingFee === 2 || t.parkingFee === 4
            ? t.parkingFee
            : undefined,
        hasStreetTrees: t.hasStreetTrees ? true : undefined,
        hasWideSidewalks: t.hasWideSidewalks ? true : undefined,
        hasSoundBarriers: t.hasSoundBarriers ? true : undefined,
        heavyTrafficBan: t.heavyTrafficBan ? true : undefined,
        intersectionControl:
          t.intersectionControl && t.intersectionControl !== 'auto' ? t.intersectionControl : undefined,
        ruinArtifactSeed:
          typeof t.ruinArtifactSeed === 'number' && Number.isFinite(t.ruinArtifactSeed)
            ? t.ruinArtifactSeed
            : undefined,
        excavated: t.excavated ? true : undefined,
        ruinKind:
          t.structure === 'ruins' && (t.ruinKind === 'collapsed' || t.ruinKind === 'archaeological_park')
            ? t.ruinKind
            : undefined,
        cemeteryUsed: typeof t.cemeteryUsed === 'number' && Number.isFinite(t.cemeteryUsed) ? t.cemeteryUsed : undefined,
        cemeteryTransferring: t.cemeteryTransferring ? true : undefined,
        cemeteryConsecrated: t.cemeteryConsecrated ? true : undefined,
        hasEncampment: t.hasEncampment ? true : undefined,
        underCanal: t.underCanal ? true : undefined,
        breachedGate: t.breachedGate ? true : undefined,
        eventSurgeLoad:
          typeof t.eventSurgeLoad === 'number' && Number.isFinite(t.eventSurgeLoad) && t.eventSurgeLoad > 0
            ? t.eventSurgeLoad
            : undefined,
      });
    })
  );
  // Migrate legacy mountain tunnel tiles (isTunnel without tunnelTube)
  for (let ty = 0; ty < world.tiles.length; ty++) {
    for (let tx = 0; tx < world.tiles[ty].length; tx++) {
      const t = world.tiles[ty][tx];
      if (t.isTunnel && !t.tunnelTube) {
        const ns =
          Boolean(world.tiles[ty - 1]?.[tx]?.isTunnel || world.tiles[ty - 1]?.[tx]?.structure === 'road') ||
          Boolean(world.tiles[ty + 1]?.[tx]?.isTunnel || world.tiles[ty + 1]?.[tx]?.structure === 'road');
        t.tunnelTube = {
          groupId: ty * MAP_SIZE + tx + 1,
          kind: t.structure.startsWith('rail') ? 'rail' : 'road',
          axis: ns ? 'NS' : 'EW',
          roadStyle: t.roadStyle,
          roadDir: t.roadDir,
          ownerCivId: t.ownerCivId ?? world.chosenCivId,
          isPortal: true,
        };
      }
    }
  }
  const SAFE_CIV_PALETTE = ['#3b82f6', '#ef4444', '#10b981', '#f59e0b', '#8b5cf6', '#ec4899'];
  world.civs = snap.civs.map((c, cIdx) => {
    const aspect = c.deityAspect ?? (c.id === world.chosenCivId ? (snap.deityAspect ?? null) : null);
    const safeColor =
      typeof c.color === 'string' && /^#[0-9a-fA-F]{6}$/.test(c.color)
        ? c.color
        : SAFE_CIV_PALETTE[cIdx % SAFE_CIV_PALETTE.length];
    const festTimer =
      typeof c.festivalTimer === 'number' && Number.isFinite(c.festivalTimer)
        ? Math.max(0, Math.floor(c.festivalTimer))
        : c.id === world.chosenCivId && typeof snap.festivalTimer === 'number'
          ? Math.max(0, Math.floor(snap.festivalTimer))
          : 0;
    const festCd =
      typeof c.festivalCooldown === 'number' && Number.isFinite(c.festivalCooldown)
        ? Math.max(0, Math.floor(c.festivalCooldown))
        : c.id === world.chosenCivId && typeof snap.festivalCooldown === 'number'
          ? Math.max(0, Math.floor(snap.festivalCooldown))
          : 0;
    return {
      ...c,
      color: safeColor,
      ...TRANSIENT_FISH_AND_GAME_FIELDS, // [feat-resource-deposits-fish-game] a load starts the rates from 0
      era: eraOf(c.era),
      autoBuild: c.autoBuild ?? true,
      vassalOf: c.vassalOf ?? null,
      capital: c.capital ? { ...c.capital } : null,
      cities: Array.isArray(c.cities) ? c.cities.map((ct) => ({ ...ct })) : c.capital ? [{ ...c.capital }] : [],
      rallyPoint: c.rallyPoint ? { ...c.rallyPoint } : null,
      lastRegattaPaceYear:
        typeof c.lastRegattaPaceYear === 'number' && Number.isFinite(c.lastRegattaPaceYear)
          ? c.lastRegattaPaceYear
          : undefined,
      educationLevel: typeof c.educationLevel === 'number' ? c.educationLevel : 25,
      health: typeof c.health === 'number' ? c.health : 80,
      residents: typeof c.residents === 'number' ? c.residents : c.population,
      lastPopGrowth: c.lastPopGrowth ?? 0,
      // Grid storage (clean-tech): old saves have none; a bad value never becomes free or negative energy.
      gridStorageMwh:
        typeof c.gridStorageMwh === 'number' && Number.isFinite(c.gridStorageMwh)
          ? Math.max(0, c.gridStorageMwh)
          : undefined,
      // Coal stockpile: absent stays absent (a legacy city has no coal stock), but a bad stored value reads as an empty
      // stockpile, never as a legacy city.
      coal:
        c.coal === undefined
          ? undefined
          : typeof c.coal === 'number' && Number.isFinite(c.coal)
            ? Math.max(0, c.coal)
            : 0,
      // Oil stockpile: same rule as coal (absent stays absent; a bad stored value is an empty stockpile).
      oil:
        c.oil === undefined
          ? undefined
          : typeof c.oil === 'number' && Number.isFinite(c.oil)
            ? Math.max(0, c.oil)
            : 0,
      // Oil the gas plants burned at the last bill: absent stays absent; a bad stored value reads as none burned, never
      // as NaN on the oil chip.
      gasOilBurnedTons:
        c.gasOilBurnedTons === undefined
          ? undefined
          : typeof c.gasOilBurnedTons === 'number' && Number.isFinite(c.gasOilBurnedTons)
            ? Math.max(0, c.gasOilBurnedTons)
            : 0,
      taxRate: typeof c.taxRate === 'number' ? Math.max(4, Math.min(16, Math.round(c.taxRate))) : 9,
      milestones:
        c.milestones && typeof c.milestones === 'object'
          ? Object.fromEntries(Object.entries(c.milestones).filter(([, y]) => Number.isFinite(y)))
          : undefined,
      treasurySinks: c.treasurySinks ? deserializeTreasurySinks(c.treasurySinks) : undefined,
      ordinances: {
        ...createDefaultOrdinances(),
        ...(c.ordinances ?? {}),
      },
      budget: (() => {
        const defB = createDefaultBudget();
        for (const bd of DEPARTMENT_BUDGET_DEFS) {
          const rawVal = c.budget?.[bd.id];
          if (typeof rawVal === 'number' && Number.isFinite(rawVal)) {
            defB[bd.id] = Math.max(50, Math.min(150, Math.round(rawVal)));
          }
        }
        return defB;
      })(),
      relations: { ...(c.relations ?? {}) },
      deityAspect: aspect,
      deityPerkTier:
        typeof c.deityPerkTier === 'number' && Number.isFinite(c.deityPerkTier)
          ? Math.max(0, Math.min(3, Math.floor(c.deityPerkTier)))
          : aspect
            ? 1
            : 0,
      deitySwitchCooldown:
        typeof c.deitySwitchCooldown === 'number' && Number.isFinite(c.deitySwitchCooldown)
          ? Math.max(0, Math.floor(c.deitySwitchCooldown))
          : 0,
      festivalTimer: festTimer,
      festivalCooldown: festCd,
      neighborContracts: Array.isArray(c.neighborContracts)
        ? c.neighborContracts.map((nc) => ({ ...nc }))
        : undefined,
      edgeTradePolicy:
        c.edgeTradePolicy && typeof c.edgeTradePolicy === 'object'
          ? {
              power:
                c.edgeTradePolicy.power === 'export' ||
                c.edgeTradePolicy.power === 'import' ||
                c.edgeTradePolicy.power === 'off'
                  ? c.edgeTradePolicy.power
                  : 'auto',
              water:
                c.edgeTradePolicy.water === 'export' ||
                c.edgeTradePolicy.water === 'import' ||
                c.edgeTradePolicy.water === 'off'
                  ? c.edgeTradePolicy.water
                  : 'auto',
            }
          : undefined,
      crossCivLabor: c.crossCivLabor ? { ...c.crossCivLabor } : undefined,
      activeDeals: Array.isArray(c.activeDeals) ? c.activeDeals.map((d) => ({ ...d })) : undefined,
      bonds: Array.isArray(c.bonds)
        ? c.bonds.map((b) => ({
            ...b,
            ...(typeof b.graceTicks === 'number' && Number.isFinite(b.graceTicks)
              ? { graceTicks: Math.max(0, Math.round(b.graceTicks)) }
              : {}),
          }))
        : undefined,
      tributeCooldowns: c.tributeCooldowns ? { ...c.tributeCooldowns } : undefined,
      factions: c.factions ? cloneFactionsRecord(c.factions) : createInitialFactions(),
      crisisCooldown:
        typeof c.crisisCooldown === 'number' && Number.isFinite(c.crisisCooldown)
          ? Math.max(0, Math.floor(c.crisisCooldown))
          : 0,
      lobbyCooldowns:
        c.lobbyCooldowns && typeof c.lobbyCooldowns === 'object' ? { ...c.lobbyCooldowns } : undefined,
      activeCharterBuffs: Array.isArray(c.activeCharterBuffs)
        ? c.activeCharterBuffs
            .filter((b) => b && typeof b.remainingTicks === 'number' && b.remainingTicks > 0)
            .map((b) => ({ ...b }))
        : undefined,
      // Saves from before the 'bike' / 'water_taxi' commute mode load with 0
      commuteStats: c.commuteStats
        ? {
            ...c.commuteStats,
            modeSplitPct: {
              ...c.commuteStats.modeSplitPct,
              bike: c.commuteStats.modeSplitPct?.bike ?? 0,
              water_taxi: c.commuteStats.modeSplitPct?.water_taxi ?? 0,
              hsr: c.commuteStats.modeSplitPct?.hsr ?? 0,
              gondola: c.commuteStats.modeSplitPct?.gondola ?? 0,
            },
          }
        : undefined,
      rushHourSurgeTolls: Boolean(c.rushHourSurgeTolls),
      diplomacyStandings: cloneDiplomacyStandings(c.diplomacyStandings),
      regionalCompetition: c.regionalCompetition ? { ...c.regionalCompetition } : undefined,
      regionalTrophies: typeof c.regionalTrophies === 'number' ? c.regionalTrophies : 0,
      gridPriorityMode: isValidGridPriorityMode(c.gridPriorityMode)
        ? c.gridPriorityMode
        : 'balanced',
      utilityPeakReport: c.utilityPeakReport ? { ...c.utilityPeakReport } : undefined,
      neighborhoodReport: cloneNeighborhoodReport(c.neighborhoodReport),
      emergencyMode: isValidEmergencyResponseMode(c.emergencyMode) ? c.emergencyMode : 'standby',
      pendingDeceased:
        typeof c.pendingDeceased === 'number' && Number.isFinite(c.pendingDeceased)
          ? Math.max(0, c.pendingDeceased)
          : 0,
      homelessCount:
        typeof c.homelessCount === 'number' && Number.isFinite(c.homelessCount)
          ? Math.max(0, Math.round(c.homelessCount))
          : 0,
      inmateCount:
        typeof c.inmateCount === 'number' && Number.isFinite(c.inmateCount)
          ? Math.max(0, Math.round(c.inmateCount))
          : 0,
      rehabCount:
        typeof c.rehabCount === 'number' && Number.isFinite(c.rehabCount)
          ? Math.max(0, Math.round(c.rehabCount))
          : 0,
      totalArrests:
        typeof c.totalArrests === 'number' && Number.isFinite(c.totalArrests)
          ? Math.max(0, Math.round(c.totalArrests))
          : 0,
      rehabilitatedTotal:
        typeof c.rehabilitatedTotal === 'number' && Number.isFinite(c.rehabilitatedTotal)
          ? Math.max(0, Math.round(c.rehabilitatedTotal))
          : 0,
      evacuationActive: Boolean(c.evacuationActive),
      techTreeEnabled: c.techTreeEnabled ? true : undefined,
      devPointsEarned:
        typeof c.devPointsEarned === 'number' && Number.isFinite(c.devPointsEarned)
          ? Math.max(0, Math.floor(c.devPointsEarned))
          : undefined,
      devPointsSpent:
        typeof c.devPointsSpent === 'number' && Number.isFinite(c.devPointsSpent)
          ? Math.max(0, Math.floor(c.devPointsSpent))
          : undefined,
      unlockedTechIds: Array.isArray(c.unlockedTechIds) && c.unlockedTechIds.length > 0
        ? [...c.unlockedTechIds]
        : undefined,
      earthquakesSurvived:
        typeof c.earthquakesSurvived === 'number' && Number.isFinite(c.earthquakesSurvived)
          ? Math.max(0, Math.floor(c.earthquakesSurvived))
          : 0,
      mayorApproval:
        typeof c.mayorApproval === 'number' && Number.isFinite(c.mayorApproval)
          ? Math.max(0, Math.min(100, Math.round(c.mayorApproval)))
          : 65,
      electionsWon:
        typeof c.electionsWon === 'number' && Number.isFinite(c.electionsWon)
          ? Math.max(0, Math.floor(c.electionsWon))
          : 0,
      lastElectionPaceYear:
        typeof c.lastElectionPaceYear === 'number' && Number.isFinite(c.lastElectionPaceYear)
          ? Math.max(0, Math.floor(c.lastElectionPaceYear))
          : 0,
      mayorTermStatus:
        c.mayorTermStatus === 'mandate' || c.mayorTermStatus === 'probation'
          ? c.mayorTermStatus
          : 'serving',
      lastElectionVotePct:
        typeof c.lastElectionVotePct === 'number' && Number.isFinite(c.lastElectionVotePct)
          ? Math.max(0, Math.min(100, Math.round(c.lastElectionVotePct)))
          : undefined,
      mayorPromise:
        c.mayorPromise &&
        typeof c.mayorPromise === 'object' &&
        typeof c.mayorPromise.plankId === 'string' &&
        Number.isFinite(c.mayorPromise.pledgedPaceYear) &&
        Number.isFinite(c.mayorPromise.targetPaceYear) &&
        Number.isFinite(c.mayorPromise.targetValue)
          ? {
              ...c.mayorPromise,
              currentValue:
                c.mayorPromise.currentValue !== undefined && Number.isFinite(c.mayorPromise.currentValue)
                  ? c.mayorPromise.currentValue
                  : undefined,
              ticksTracked:
                c.mayorPromise.ticksTracked !== undefined && Number.isFinite(c.mayorPromise.ticksTracked)
                  ? Math.max(0, Math.floor(c.mayorPromise.ticksTracked))
                  : undefined,
              ticksCompliant:
                c.mayorPromise.ticksCompliant !== undefined && Number.isFinite(c.mayorPromise.ticksCompliant)
                  ? Math.max(0, Math.floor(c.mayorPromise.ticksCompliant))
                  : undefined,
            }
          : null,
      mayorChallenger:
        c.mayorChallenger && typeof c.mayorChallenger === 'object' && typeof c.mayorChallenger.name === 'string'
          ? { ...c.mayorChallenger, cause: c.mayorChallenger.cause === 'promise' ? 'promise' : 'faction' }
          : null,
      lastElectionBreakdown: normalizeElectionBreakdown(c.lastElectionBreakdown),
      mayorMandatePerk:
        c.mayorMandatePerk && c.mayorMandatePerk in MANDATE_PERK_DEFS ? c.mayorMandatePerk : null,
      lastCampaignPlankPaceYear:
        typeof c.lastCampaignPlankPaceYear === 'number' && Number.isFinite(c.lastCampaignPlankPaceYear)
          ? Math.max(0, Math.floor(c.lastCampaignPlankPaceYear))
          : 0,
      promisesKept:
        typeof c.promisesKept === 'number' && Number.isFinite(c.promisesKept)
          ? Math.max(0, Math.floor(c.promisesKept))
          : 0,
      promisesBroken:
        typeof c.promisesBroken === 'number' && Number.isFinite(c.promisesBroken)
          ? Math.max(0, Math.floor(c.promisesBroken))
          : 0,
      confidenceVoteCooldown:
        typeof c.confidenceVoteCooldown === 'number' && Number.isFinite(c.confidenceVoteCooldown)
          ? Math.max(0, Math.floor(c.confidenceVoteCooldown))
          : 0,
      concessionTaxCap:
        c.concessionTaxCap &&
        typeof c.concessionTaxCap === 'object' &&
        typeof c.concessionTaxCap.remainingTicks === 'number' &&
        Number.isFinite(c.concessionTaxCap.remainingTicks) &&
        c.concessionTaxCap.remainingTicks > 0 &&
        typeof c.concessionTaxCap.maxRate === 'number' &&
        Number.isFinite(c.concessionTaxCap.maxRate)
          ? {
              maxRate: Math.max(4, Math.min(16, Math.round(c.concessionTaxCap.maxRate))),
              remainingTicks: Math.max(1, Math.min(24, Math.floor(c.concessionTaxCap.remainingTicks))),
            }
          : undefined,
      concessionCleanAirLockTicks:
        typeof c.concessionCleanAirLockTicks === 'number' && Number.isFinite(c.concessionCleanAirLockTicks)
          ? Math.max(0, Math.floor(c.concessionCleanAirLockTicks))
          : 0,
      mayorMandatePerkLockedUntilYear:
        typeof c.mayorMandatePerkLockedUntilYear === 'number' && Number.isFinite(c.mayorMandatePerkLockedUntilYear)
          ? Math.max(0, Math.floor(c.mayorMandatePerkLockedUntilYear))
          : 0,
      spectacleAfterglows: Array.isArray(c.spectacleAfterglows)
        ? c.spectacleAfterglows
            .filter(
              (ag) =>
                ag &&
                typeof ag.kind === 'string' &&
                typeof ag.remainingTicks === 'number' &&
                Number.isFinite(ag.remainingTicks) &&
                ag.remainingTicks > 0
            )
            .map((ag) => ({
              ...ag,
              remainingTicks: Math.max(1, Math.floor(ag.remainingTicks)),
              tourismBoostPct: Number.isFinite(ag.tourismBoostPct) ? Math.max(0, ag.tourismBoostPct) : 0,
              happinessBonus: Number.isFinite(ag.happinessBonus) ? Math.max(0, ag.happinessBonus) : 0,
              mayorApprovalBonus: Number.isFinite(ag.mayorApprovalBonus) ? Math.max(0, ag.mayorApprovalBonus) : 0,
            }))
        : undefined,
      spectacleHostedTick: normalizeSpectacleHostedTick(c.spectacleHostedTick),
      hazardReport: cloneHazardReport(c.hazardReport),
      substationOutageTicks:
        typeof c.substationOutageTicks === 'number' && Number.isFinite(c.substationOutageTicks)
          ? Math.max(0, Math.floor(c.substationOutageTicks))
          : 0,
      contagionOutbreakSpreads: normalizeContagionCounter(c.contagionOutbreakSpreads),
      contagionCooldownTicks: normalizeContagionCounter(c.contagionCooldownTicks),
      taxPolicy: c.taxPolicy ? normalizeTaxPolicy(c.taxPolicy, c.taxRate ?? 9) : undefined,
      // [feat-budget-emergency]
      serviceFunding: normalizeServiceFunding(c.serviceFunding),
      // [/feat-budget-emergency]
      reserveFundGold:
        typeof c.reserveFundGold === 'number' && Number.isFinite(c.reserveFundGold)
          ? Math.max(0, Number(c.reserveFundGold.toFixed(2)))
          : 0,
      envoyPrestigeCount:
        typeof c.envoyPrestigeCount === 'number' && Number.isFinite(c.envoyPrestigeCount)
          ? Math.max(0, Math.floor(c.envoyPrestigeCount))
          : 0,
      colonyCharters: cloneColonyCharters(c.colonyCharters),
      workforce: c.workforce
        ? cloneWorkforceTiers(c.workforce)
        : createDefaultWorkforce(typeof c.population === 'number' ? c.population : 0),
      demographics: c.demographics
        ? cloneDemographicsReport(c.demographics)
        : createDefaultDemographics(typeof c.population === 'number' ? c.population : 0, c.era ?? 1),
      migration: c.migration ? cloneMigrationReport(c.migration) : createDefaultMigration(),
      archaeology: c.archaeology ? cloneCurationState(c.archaeology) : createDefaultCurationState(),
      tourism: c.tourism ? cloneTourismReport(c.tourism) : createDefaultTourismReport(),
      themeParkMiniGame: c.themeParkMiniGame
        ? {
            ...c.themeParkMiniGame,
            ...(c.themeParkMiniGame.customCoaster ? { customCoaster: { ...c.themeParkMiniGame.customCoaster } } : {}),
          }
        : undefined,
      aiRivalry: cloneAiRivalryState(c.aiRivalry),
      warEconomy: normalizeWarEconomy(c.warEconomy), // [feat-war-economy] (saved)
      cityBills: normalizeCityBills(c.cityBills), // (saved)
      cityMarket: normalizeCityMarket(c.cityMarket),
      seaport: c.seaport && typeof c.seaport === 'object' ? { ...c.seaport } : undefined,
      portImports:
        c.portImports && typeof c.portImports === 'object'
          ? { ...c.portImports, enabled: Boolean(c.portImports.enabled) }
          : undefined,
      exportContracts: Array.isArray(c.exportContracts)
        ? c.exportContracts
            .filter((ec) => ec && typeof ec.id === 'string')
            .map((ec) => ({
              ...ec,
              targetUnits: Number.isFinite(ec.targetUnits) ? Math.max(1, Math.round(ec.targetUnits)) : 1,
              deliveredUnits: Number.isFinite(ec.deliveredUnits) ? Math.max(0, ec.deliveredUnits) : 0,
              rewardGold: Number.isFinite(ec.rewardGold) ? Math.max(0, ec.rewardGold) : 0,
              tariffPerUnit: Number.isFinite(ec.tariffPerUnit) ? Math.max(0, ec.tariffPerUnit) : 0,
              penaltyGold:
                ec.penaltyGold !== undefined && Number.isFinite(ec.penaltyGold)
                  ? Math.max(0, ec.penaltyGold)
                  : ec.penaltyGold === undefined
                    ? undefined
                    : 0,
              startedTick: ec.startedTick !== undefined && Number.isFinite(ec.startedTick) ? ec.startedTick : undefined,
              deadlineTick: ec.deadlineTick !== undefined && Number.isFinite(ec.deadlineTick) ? ec.deadlineTick : undefined,
            }))
        : undefined,
      supplyProfits:
        c.supplyProfits && typeof c.supplyProfits === 'object'
          ? {
              food: Number.isFinite(c.supplyProfits.food) ? Math.max(0, c.supplyProfits.food) : 0,
              timber: Number.isFinite(c.supplyProfits.timber) ? Math.max(0, c.supplyProfits.timber) : 0,
              steel_auto: Number.isFinite(c.supplyProfits.steel_auto) ? Math.max(0, c.supplyProfits.steel_auto) : 0,
              clean_tech: Number.isFinite(c.supplyProfits.clean_tech) ? Math.max(0, c.supplyProfits.clean_tech) : 0,
              importSpend: Number.isFinite(c.supplyProfits.importSpend) ? Math.max(0, c.supplyProfits.importSpend) : 0,
              exportEarnings: Number.isFinite(c.supplyProfits.exportEarnings) ? Math.max(0, c.supplyProfits.exportEarnings) : 0,
              totalDeliveredCount: Number.isFinite(c.supplyProfits.totalDeliveredCount)
                ? Math.max(0, c.supplyProfits.totalDeliveredCount)
                : 0,
            }
          : undefined,
      coalTradePolicy:
        c.coalTradePolicy === 'reserve' || c.coalTradePolicy === 'balanced' || c.coalTradePolicy === 'export'
          ? c.coalTradePolicy
          : undefined,
      oilTradePolicy:
        c.oilTradePolicy === 'reserve' || c.oilTradePolicy === 'balanced' || c.oilTradePolicy === 'export'
          ? c.oilTradePolicy
          : undefined,
    };
  });
  for (const civ of world.civs) {
    syncCivCohortsToPopulation(civ);
  }
  world.districts = Array.isArray(snap.districts)
    ? snap.districts.map((d) => ({
        ...d,
        archTheme: (d.archTheme ?? 'auto_era') as DistrictArchTheme,
        congestionTier: (d.congestionTier ?? 'off') as CongestionPricingTier,
        parkingFeeTier:
          d.parkingFeeTier === 'low' || d.parkingFeeTier === 'standard' || d.parkingFeeTier === 'high'
            ? d.parkingFeeTier
            : 'free',
        policies: { ...createDefaultDistrictPolicies(), ...(d.policies ?? {}) },
      }))
    : [];
  world.transitLines = Array.isArray(snap.transitLines)
    ? snap.transitLines.map((tl, idx) => ({
        ...tl,
        name: tl.name ?? `${tl.mode.toUpperCase()} Line ${idx + 1}`,
        color:
          tl.color ??
          (tl.mode === 'rail'
            ? '#f59e0b'
            : tl.mode === 'ferry'
              ? '#38bdf8'
              : tl.mode === 'tour_bus'
                ? '#c42636'
                : tl.mode === 'bus'
                  ? '#fb7185'
                  : '#22d3ee'),
        fleetSize:
          typeof tl.fleetSize === 'number' && Number.isFinite(tl.fleetSize) && tl.fleetSize >= 1
            ? Math.min(MAX_TRANSIT_FLEET, Math.round(tl.fleetSize))
            : 1,
        capacityLevel:
          typeof tl.capacityLevel === 'number' && Number.isFinite(tl.capacityLevel)
            ? (Math.max(1, Math.min(MAX_TRANSIT_CAPACITY_LEVEL, Math.round(tl.capacityLevel))) as 1 | 2 | 3 | 4)
            : undefined,
        // Old saves have no flag: any fleet above the old default of 1 was chosen by the player.
        fleetUserSet:
          typeof tl.fleetUserSet === 'boolean' ? tl.fleetUserSet : typeof tl.fleetSize === 'number' && tl.fleetSize > 1,
        fareTier: tl.fareTier ?? 'standard',
        schedule: (tl.schedule ?? 'all_day') as TransitScheduleMode,
        headwayMin: typeof tl.headwayMin === 'number' ? tl.headwayMin : undefined,
        overcrowded: Boolean(tl.overcrowded),
        stationTransferBonus:
          typeof tl.stationTransferBonus === 'number' ? tl.stationTransferBonus : 0,
        serviceKind: tl.serviceKind ?? (tl.mode === 'freight_rail' ? 'freight' : 'passenger'),
        customEdited: Boolean(tl.customEdited),
        loop: tl.loop ? true : undefined,
        eventSurgeRiders:
          typeof tl.eventSurgeRiders === 'number' && Number.isFinite(tl.eventSurgeRiders) && tl.eventSurgeRiders > 0
            ? tl.eventSurgeRiders
            : undefined,
        from: { ...tl.from },
        to: { ...tl.to },
        path: tl.path ? tl.path.map((p) => ({ ...p })) : undefined,
        stops: tl.stops ? tl.stops.map((s) => ({ ...s })) : undefined,
      }))
    : [];
  world.aerialLines = Array.isArray(snap.aerialLines)
    ? snap.aerialLines
        .filter((al) => al && typeof al.id === 'string' && al.from && al.to)
        .map(({ paidCabins, ...al }) => {
          const kind = (al.kind === 'cable_car' || al.kind === 'funicular' ? al.kind : 'gondola') as AerialLineKind;
          const spec = AERIAL_MODE_SPECS[kind] ?? AERIAL_MODE_SPECS.gondola;
          const cabins =
            typeof al.cabins === 'number' && Number.isFinite(al.cabins)
              ? Math.max(spec.minCabins, Math.min(spec.maxCabins, Math.round(al.cabins)))
              : spec.minCabins;
          const capLv =
            typeof al.capacityLevel === 'number' && Number.isFinite(al.capacityLevel)
              ? (Math.max(1, Math.min(4, Math.round(al.capacityLevel))) as 1 | 2 | 3 | 4)
              : 1;
          const fareTier: 'free' | 'standard' | 'premium' =
            al.fareTier === 'free' || al.fareTier === 'premium' || al.fareTier === 'standard'
              ? al.fareTier
              : 'standard';
          const pal = AERIAL_COLORS[kind] ?? AERIAL_COLORS.gondola;
          const color = typeof al.color === 'string' && /^#[0-9a-fA-F]{6}$/.test(al.color) ? al.color : pal[0];
          return {
            ...al,
            kind,
            color,
            cabins,
            // Absent in older saves, which means "what the line has now"
            ...(typeof paidCabins === 'number' && Number.isFinite(paidCabins)
              ? { paidCabins: Math.max(cabins, Math.min(spec.maxCabins, Math.round(paidCabins))) }
              : {}),
            fareTier,
            capacityLevel: capLv,
            from: { x: al.from.x, y: al.from.y },
            to: { x: al.to.x, y: al.to.y },
            pylons: Array.isArray(al.pylons) ? al.pylons.map((p) => ({ x: p.x, y: p.y })) : [],
          };
        })
    : [];
  world.aerialLinesVersion++;
  world.units = (snap.units ?? []).map((u) => ({ ...u, era: eraOf(u.era) }));
  // Older saves carry AI police cars that would patrol forever; only the player's city dispatches them now.
  world.units = world.units.filter((u) => !(u.role === 'police_car' && u.civId !== world.chosenCivId));
  world.weather = (snap.weather ?? []).map((w) => ({ ...w }));
  const baseRelics = createInitialWarRelics();
  if (Array.isArray(snap.relics)) {
    const savedMap = new Map(snap.relics.map((r) => [r.id, r]));
    let equippedCount = 0;
    world.relics = WAR_RELIC_ORDER.map((id) => {
      const saved = savedMap.get(id);
      const unlocked = Boolean(saved?.unlocked);
      let equipped = unlocked && Boolean(saved?.equipped);
      if (equipped) {
        if (equippedCount >= 3) equipped = false;
        else equippedCount++;
      }
      return {
        id,
        unlocked,
        equipped,
        foundYear: saved?.foundYear,
      };
    });
  } else {
    world.relics = baseRelics;
  }
  world.invasions = Array.isArray(snap.invasions) ? snap.invasions.map((inv) => ({ ...inv })) : [];
  world.victory = snap.victory ? { ...snap.victory } : null;
  const validSide = (s: unknown): s is 'N' | 'S' | 'E' | 'W' => s === 'N' || s === 'S' || s === 'E' || s === 'W';
  const validBorderKind = (k: unknown): k is 'highway' | 'rail' | 'sea' | 'hsr' =>
    k === 'highway' || k === 'rail' || k === 'sea' || k === 'hsr';
  world.borderConnections = Array.isArray(snap.borderConnections)
    ? snap.borderConnections
        .filter((bc) => bc && validSide(bc.side) && validBorderKind(bc.kind))
        .map((bc) => ({
          ...bc,
          id: typeof bc.id === 'string' ? bc.id : `${bc.civId}:${bc.side}:${bc.kind}`,
          x: typeof bc.x === 'number' && Number.isFinite(bc.x) ? bc.x : 0,
          y: typeof bc.y === 'number' && Number.isFinite(bc.y) ? bc.y : 0,
        }))
    : scanBorderConnections(world.tiles);
  world.activeDilemma = snap.activeDilemma
    ? {
        ...snap.activeDilemma,
        choices: snap.activeDilemma.choices.map((ch) => ({
          ...ch,
          // Older saves stored classic dilemma costs only in the summary text.
          goldCost: ch.goldCost ?? LEGACY_CLASSIC_DILEMMA_GOLD_COST[ch.id],
          factionDeltas: ch.factionDeltas ? { ...ch.factionDeltas } : undefined,
        })),
      }
    : null;
  if (Array.isArray(snap.pendingDilemmas) && snap.pendingDilemmas.length > 0) {
    world.pendingDilemmas = snap.pendingDilemmas.map((d) => ({
      ...d,
      choices: d.choices.map((ch) => ({
        ...ch,
        goldCost: ch.goldCost ?? LEGACY_CLASSIC_DILEMMA_GOLD_COST[ch.id],
        factionDeltas: ch.factionDeltas ? { ...ch.factionDeltas } : undefined,
      })),
    }));
    world.activeDilemma = world.pendingDilemmas[0] ?? null;
  } else {
    world.pendingDilemmas = world.activeDilemma ? [world.activeDilemma] : [];
  }
  world.resolvedDilemmaIds = Array.isArray(snap.resolvedDilemmaIds)
    ? [...snap.resolvedDilemmaIds]
    : [];
  world.petitionCooldown =
    typeof snap.petitionCooldown === 'number' && Number.isFinite(snap.petitionCooldown)
      ? Math.max(0, Math.floor(snap.petitionCooldown))
      : 0;
  world.rivalNews = snap.rivalNews ? JSON.parse(JSON.stringify(snap.rivalNews)) : undefined;
  if (world.rivalNews?.eraSeen) {
    for (const id of Object.keys(world.rivalNews.eraSeen)) {
      world.rivalNews.eraSeen[Number(id)] = eraOf(world.rivalNews.eraSeen[Number(id)]);
    }
  }
  // A save without the marker predates service capacity: phase the rules in from now (serviceRulesBlend).
  world.serviceCapacityPhaseInStartTick =
    snap.serviceCapacityRules === undefined ? world.totalTicks : snap.serviceCapacityPhaseInStartTick;
  world.pendingPetition = snap.pendingPetition ? { ...snap.pendingPetition } : null;
  world.pendingPeaceOffer = snap.pendingPeaceOffer ? { ...snap.pendingPeaceOffer } : null;
  world.warfarePacingMode =
    snap.warfarePacingMode && WARFARE_PACING_DEFS[snap.warfarePacingMode]
      ? snap.warfarePacingMode
      : 'dynamic_tension';
  // Saves from before crisis settings have no field: everything stays on.
  world.crisisSettings = normalizeCrisisSettings(snap.crisisSettings);
  world.pendingScoutAlert = snap.pendingScoutAlert ? { ...snap.pendingScoutAlert } : null;
  world.lastScoutResolvedTick = snap.lastScoutResolvedTick;
  world.lastInvasionEndTick = snap.lastInvasionEndTick;
  world.macroCycle = cloneMacroCycle(snap.macroCycle) ?? createInitialMacroCycle();
  world.worldTension = snap.worldTension ? { ...snap.worldTension } : undefined;
  world.activeScenario = snap.activeScenario
    ? {
        ...snap.activeScenario,
        objectives: snap.activeScenario.objectives.map((o) => ({ ...o })),
        ...(snap.activeScenario.baseline ? { baseline: { ...snap.activeScenario.baseline } } : {}),
      }
    : null;
  world.activeRegionalBid = snap.activeRegionalBid
    ? {
        ...snap.activeRegionalBid,
        scoresByCiv: { ...snap.activeRegionalBid.scoresByCiv },
        boostedByCiv: { ...snap.activeRegionalBid.boostedByCiv },
      }
    : null;
  world.activeDisaster = isCrisisEnabled(world, 'disasters') ? sanitizeTelegraphedDisaster(snap.activeDisaster) : null;
  world.lastDisasterEndTick =
    typeof snap.lastDisasterEndTick === 'number' && Number.isFinite(snap.lastDisasterEndTick)
      ? Math.max(0, Math.round(snap.lastDisasterEndTick))
      : undefined;
  world.disasterLosses = sanitizeDisasterLosses(snap.disasterLosses, MAP_SIZE);
  world.reliefDeployments = sanitizeReliefDeployments(snap.reliefDeployments, MAP_SIZE);
  world.activeRegionalMegaproject = sanitizeRegionalMegaproject(snap.activeRegionalMegaproject);
  world.completedRegionalMegaprojects = sanitizeCompletedMegaprojects(snap.completedRegionalMegaprojects);
  world.activeCivicSpectacle = sanitizeCivicSpectacle(snap.activeCivicSpectacle);
  world.completedCivicSpectacles = sanitizeCompletedCivicSpectacles(snap.completedCivicSpectacles);
  world.draftPlan = sanitizeDraftPlan(snap.draftPlan);
  world.history = (snap.history ?? []).map((h) => ({ ...h }));
  world.yearLedger = (Array.isArray(snap.yearLedger) ? snap.yearLedger : [])
    .filter((r) => r && Number.isFinite(r.paceYear) && Number.isFinite(r.pop))
    .slice(-YEAR_LEDGER_MAX)
    .map((r) => ({ ...r }));
  world.yearEvents = (Array.isArray(snap.yearEvents) ? snap.yearEvents : [])
    .filter((e) => e && Number.isFinite(e.paceYear) && typeof e.text === 'string')
    .slice(-80)
    .map((e) => ({ ...e }));
  world.timelapseFrames = sanitizeTimelapseFrames(snap.timelapseFrames);
  world.seaLevelCm = restoredSeaLevelCm(snap.seaLevelCm, snap.climatePace, snap.activeScenario?.id);
  world.cityHistory = deserializeCityHistory(snap.cityHistory);
  world.jointProjects = deserializeJointProjects((snap as WorldSnapshotWithJointProjects).jointProjects);
  world.cityArcs = deserializeCityArcs(snap.cityArcs);
  stepSeaLevelTick(world, false);
  world.citizenFeed = generateCitizenFeed(world);
  world.effects = [];
  world.dyingUnits = [];
  world.miracleHighlights = [];
  world.milestoneNotices = [];
  world.markAllRenderDirty();

  let maxId = 100;
  for (const u of world.units) if (Number.isFinite(u.id)) maxId = Math.max(maxId, u.id + 1);
  for (const w of world.weather) if (Number.isFinite(w.id)) maxId = Math.max(maxId, w.id + 1);
  for (const d of world.districts) if (Number.isFinite(d.id)) maxId = Math.max(maxId, d.id + 1);
  for (const inv of world.invasions) if (Number.isFinite(inv.id)) maxId = Math.max(maxId, inv.id + 1);
  for (const rel of world.reliefDeployments) if (Number.isFinite(rel.id)) maxId = Math.max(maxId, rel.id + 1);
  if (world.pendingPeaceOffer && Number.isFinite(world.pendingPeaceOffer.id)) {
    maxId = Math.max(maxId, world.pendingPeaceOffer.id + 1);
  }
  for (const tl of world.transitLines) {
    const m = /(\d+)$/.exec(tl.id);
    if (m) maxId = Math.max(maxId, Number(m[1]) + 1);
  }
  for (const al of world.aerialLines) {
    const m = /(\d+)$/.exec(al.id);
    if (m) maxId = Math.max(maxId, Number(m[1]) + 1);
  }
  for (const civ of world.civs) {
    if (Array.isArray(civ.bonds)) {
      for (const b of civ.bonds) {
        const m = /(\d+)$/.exec(b.id);
        if (m) maxId = Math.max(maxId, Number(m[1]) + 1);
      }
    }
  }
  for (let y = 0; y < world.tiles.length; y++) {
    const row = world.tiles[y];
    for (let x = 0; x < row.length; x++) {
      const t = row[x];
      if (typeof t.bridgeGroupId === 'number' && Number.isFinite(t.bridgeGroupId)) {
        maxId = Math.max(maxId, t.bridgeGroupId + 1);
      }
      if (t.tunnelTube && typeof t.tunnelTube.groupId === 'number' && Number.isFinite(t.tunnelTube.groupId)) {
        maxId = Math.max(maxId, t.tunnelTube.groupId + 1);
      }
    }
  }
  hooks.setEntityIdCounter(maxId);

  recalculateTerritories(world);
  recomputeAllHydroReservoirs(world);
  if (!skipCityEval) {
    evaluateCitySystems(world);
  }
  world.recalculatePopAndCap();
  // Recompute dynamic Faith cap from restored progression (handles absent or stale legacy maxFaith)
  // while preserving any saved soft-overflow `world.faith > world.maxFaith`.
  world.maxFaith = computeMaxFaith(world);
  world.rebuildTradeRoutes();
  hooks.syncChosenPantheonState();
  if (!world.worldTension) {
    world.worldTension = evaluateWorldTension(world);
  }
}

export function serializeWorld(world: WorldState, calendar: SlowCalendarPair): string {
  world.finishWorldTick(); // never record or edit a world whose macro tick is half done
  world.flushDeferredResults(); // a capture's faith still waiting for its shell is paid, not lost
  const { mapSize, packedTiles, tileExtras } = encodePackedTiles(world.tiles);

  return JSON.stringify({
    version: 6,
    schemaRevision: ERA_SCHEMA_REVISION,
    tileEncoding: 'packed_b64_v1',
    mapSize,
    packedTiles,
    tileExtras,
    worldName: world.worldName,
    climate: world.climate,
    mapPreset: world.mapPreset,
    ...calendar,
    totalTicks: world.totalTicks,
    yearLengthTicks: world.yearLengthTicks,
    calendarTick: world.calendarTick,
    worldSeed: world.worldSeed,
    paceYear: world.paceYear,
    paceMonth: world.paceMonth,
    paceMonthTick: world.paceMonthTick,
    faith: world.faith,
    maxFaith: world.maxFaith,
    infiniteMana: world.infiniteMana,
    dayTime: world.dayTime,
    autoCycleDay: world.autoCycleDay,
    chosenCivId: world.chosenCivId,
    activeZoneDensity: world.activeZoneDensity,
    activeRoadStyle: world.activeRoadStyle,
    activeMusterRole: world.activeMusterRole,
    autoZoneGridRoads: world.autoZoneGridRoads,
    roadAutoZone: world.roadAutoZone,
    activeBridgeKind: world.activeBridgeKind,
    autoApproveTunnels: world.autoApproveTunnels,
    // [feat-resource-deposits-fish-game] a shallow copy per civ, so the live civ keeps its transient rates
    civs: world.civs.map((c) => ({
      ...c,
      ...TRANSIENT_FISH_AND_GAME_FIELDS,
      fuelAutoImportGoldPerTick: undefined,
      fuelAutoImportedCoalTons: undefined,
      fuelAutoImportedOilTons: undefined,
    })),
    units: world.units,
    weather: world.weather,
    tradeRoutes: world.tradeRoutes,
    districts: world.districts,
    transitLines: world.transitLines,
    aerialLines: world.aerialLines,
    activeDistrictId: world.activeDistrictId,
    relics: world.relics,
    invasions: world.invasions,
    warfarePacingMode: world.warfarePacingMode,
    crisisSettings: { ...world.crisisSettings },
    worldTension: world.worldTension,
    pendingScoutAlert: world.pendingScoutAlert,
    lastScoutResolvedTick: world.lastScoutResolvedTick,
    lastInvasionEndTick: world.lastInvasionEndTick,
    macroCycle: cloneMacroCycle(world.macroCycle),
    victory: world.victory,
    borderConnections: world.borderConnections,
    activeDilemma: world.activeDilemma,
    pendingDilemmas: world.pendingDilemmas,
    resolvedDilemmaIds: world.resolvedDilemmaIds,
    petitionCooldown: world.petitionCooldown ?? 0,
    // Rival-news bookkeeping (what was already announced). Plain JSON; older saves lack it and start fresh.
    rivalNews: world.rivalNews,
    // Paid spectacles still under way: events are not saved, so `deserialize` gives their gold back. Only the browser
    // save carries this, not `toSnapshot`: undo/redo restore snapshots too and must not pay a refund each time.
    spectacleRefunds: pendingSpectacleRefunds(world),
    // Service capacity: saves carrying the marker are on the capacity rules (or mid phase-in, from that tick).
    serviceCapacityRules: 1,
    serviceCapacityPhaseInStartTick: world.serviceCapacityPhaseInStartTick,
    pendingPetition: world.pendingPetition,
    pendingPeaceOffer: world.pendingPeaceOffer,
    activeScenario: world.activeScenario,
    activeRegionalBid: world.activeRegionalBid,
    activeDisaster: world.activeDisaster,
    lastDisasterEndTick: world.lastDisasterEndTick,
    disasterLosses: cloneDisasterLosses(world.disasterLosses),
    reliefDeployments: cloneReliefDeployments(world.reliefDeployments),
    savedParades: serializeActiveParades(world.events),
    activeRegionalMegaproject: world.activeRegionalMegaproject,
    completedRegionalMegaprojects: world.completedRegionalMegaprojects,
    activeCivicSpectacle: world.activeCivicSpectacle,
    completedCivicSpectacles: world.completedCivicSpectacles,
    draftPlan: world.draftPlan,
    deityAspect: world.deityAspect,
    festivalTimer: world.festivalTimer,
    festivalCooldown: world.festivalCooldown,
    history: world.history,
    yearLedger: world.yearLedger,
    yearEvents: world.yearEvents,
    timelapseFrames: world.timelapseFrames,
    seaLevelCm: world.seaLevelCm,
    climatePace: CLIMATE_PACE_VERSION,
    cityHistory: serializeCityHistory(world.cityHistory),
    jointProjects: serializeJointProjects(world.jointProjects),
    cityArcs: serializeCityArcs(world.cityArcs),
  });
}

export function expandLegacySnapshot(snap: WorldSnapshot): { snap: WorldSnapshot; expandedFrom: number | null } {
  const oldSize = snap.tiles.length;
  if (oldSize === MAP_SIZE) {
    return { snap, expandedFrom: null };
  }
  if (oldSize < 32 || oldSize > LEGACY_MAX_MAP_SIZE || !Array.isArray(snap.tiles[0]) || snap.tiles[0].length !== oldSize) {
    throw new Error('Invalid IsoPantheon world snapshot');
  }

  // Negative when the save is larger than the current map (e.g. 288² saves on the 256² map):
  // the save is centre-cropped, dropping the outer wilderness ring.
  const offset = Math.floor((MAP_SIZE - oldSize) / 2);
  const inMap = (x: number, y: number) => x >= 0 && y >= 0 && x < MAP_SIZE && y < MAP_SIZE;
  let derivedSeed = 2026;
  for (let i = 0; i < (snap.worldName ?? '').length; i++) {
    derivedSeed = (derivedSeed * 31 + snap.worldName.charCodeAt(i)) | 0;
  }
  const backdrop = createWorldMap('archipelago_realms', Math.abs(derivedSeed) || 2026).tiles;

  // Smooth coastal seam ring (1-2 tiles around embedded region) when legacy outer edge was water
  for (let y = Math.max(0, offset - 2); y < Math.min(MAP_SIZE, offset + oldSize + 2); y++) {
    for (let x = Math.max(0, offset - 2); x < Math.min(MAP_SIZE, offset + oldSize + 2); x++) {
      if (x >= offset && x < offset + oldSize && y >= offset && y < offset + oldSize) continue;
      const nearOx = Math.max(0, Math.min(oldSize - 1, x - offset));
      const nearOy = Math.max(0, Math.min(oldSize - 1, y - offset));
      const edgeTile = snap.tiles[nearOy]?.[nearOx];
      if (edgeTile && edgeTile.elevation === 0 && backdrop[y][x].elevation >= 2) {
        backdrop[y][x].elevation = 1;
        backdrop[y][x].terrain = 'sand';
        backdrop[y][x].resourceNode = 'none';
        backdrop[y][x].resourceAmount = 0;
      }
    }
  }

  for (let oy = 0; oy < oldSize; oy++) {
    for (let ox = 0; ox < oldSize; ox++) {
      const src = snap.tiles[oy][ox];
      const nx = ox + offset;
      const ny = oy + offset;
      if (!inMap(nx, ny)) continue;
      const mo = src.multiTileOrigin
        ? { x: src.multiTileOrigin.x + offset, y: src.multiTileOrigin.y + offset }
        : null;
      backdrop[ny][nx] = {
        ...src,
        x: nx,
        y: ny,
        multiTileOrigin: mo && inMap(mo.x, mo.y) ? mo : null,
      };
    }
  }

  const shiftOptInMap = <T extends Coord>(pt: T | undefined): T | undefined => {
    if (!pt) return undefined;
    const nx = pt.x + offset;
    const ny = pt.y + offset;
    return inMap(nx, ny) ? { ...pt, x: nx, y: ny } : undefined;
  };

  for (let ny = 0; ny < MAP_SIZE; ny++) {
    for (let nx = 0; nx < MAP_SIZE; nx++) {
      const bt = backdrop[ny][nx];
      if (bt.skybridgeTo) {
        const sx = bt.skybridgeTo.x + offset;
        const sy = bt.skybridgeTo.y + offset;
        bt.skybridgeTo = inMap(sx, sy) ? { x: sx, y: sy } : undefined;
      }
    }
  }

  const shiftCoord = (c: Coord): Coord => ({
    x: Math.max(0, Math.min(MAP_SIZE - 1, c.x + offset)),
    y: Math.max(0, Math.min(MAP_SIZE - 1, c.y + offset)),
  });

  const migrated: WorldSnapshot = {
    ...snap,
    borderConnections: [],
    tiles: backdrop,
    civs: (snap.civs ?? []).map((c) => ({
      ...c,
      capital: c.capital ? shiftCoord(c.capital) : null,
      cities: Array.isArray(c.cities) ? c.cities.map(shiftCoord) : c.capital ? [shiftCoord(c.capital)] : [],
      rallyPoint: c.rallyPoint ? shiftCoord(c.rallyPoint) : null,
      archaeology: c.archaeology
        ? {
            ...c.archaeology,
            artifacts: Array.isArray(c.archaeology.artifacts)
              ? c.archaeology.artifacts.map((a) => ({
                  ...a,
                  originTile: shiftOptInMap(a.originTile),
                  slottedAt: shiftOptInMap(a.slottedAt),
                }))
              : [],
            slots: Array.isArray(c.archaeology.slots)
              ? c.archaeology.slots
                  .filter((s) => inMap(s.x + offset, s.y + offset))
                  .map((s) => ({ ...s, x: s.x + offset, y: s.y + offset }))
              : [],
          }
        : undefined,
      tourism: c.tourism
        ? {
            ...c.tourism,
            activeEventSurges: Array.isArray(c.tourism.activeEventSurges)
              ? c.tourism.activeEventSurges
                  .filter((v) => inMap(v.x + offset, v.y + offset))
                  .map((v) => ({ ...v, x: v.x + offset, y: v.y + offset }))
              : [],
          }
        : undefined,
    })),
    units: (snap.units ?? []).filter((u) => inMap(u.x + offset, u.y + offset)).map((u) => ({
      ...u,
      x: u.x + offset,
      y: u.y + offset,
      tx: u.tx + offset,
      ty: u.ty + offset,
      homeX: u.homeX + offset,
      homeY: u.homeY + offset,
      orderX: typeof u.orderX === 'number' ? u.orderX + offset : undefined,
      orderY: typeof u.orderY === 'number' ? u.orderY + offset : undefined,
    })),
    weather: (snap.weather ?? []).filter((w) => inMap(w.x + offset, w.y + offset)).map((w) => ({
      ...w,
      x: w.x + offset,
      y: w.y + offset,
    })),
    invasions: Array.isArray(snap.invasions)
      ? snap.invasions.map((inv) => ({
          ...inv,
          spawnX: Math.max(0, Math.min(MAP_SIZE - 1, inv.spawnX + offset)),
          spawnY: Math.max(0, Math.min(MAP_SIZE - 1, inv.spawnY + offset)),
        }))
      : [],
    transitLines: Array.isArray(snap.transitLines)
      ? snap.transitLines.map((tl) => ({
          ...tl,
          from: shiftCoord(tl.from),
          to: shiftCoord(tl.to),
          path: tl.path ? tl.path.map(shiftCoord) : undefined,
          stops: tl.stops ? tl.stops.map(shiftCoord) : undefined,
        }))
      : [],
    aerialLines: Array.isArray(snap.aerialLines)
      ? snap.aerialLines.map((al) => ({
          ...al,
          from: shiftCoord(al.from),
          to: shiftCoord(al.to),
          pylons: Array.isArray(al.pylons) ? al.pylons.map(shiftCoord) : [],
        }))
      : [],
    ...(snap.activeDisaster
      ? {
          activeDisaster: {
            ...snap.activeDisaster,
            center: shiftCoord(snap.activeDisaster.center),
          },
        }
      : {}),
    ...(Array.isArray(snap.disasterLosses)
      ? { disasterLosses: shiftDisasterLosses(snap.disasterLosses, offset, MAP_SIZE) }
      : {}),
    ...(Array.isArray(snap.reliefDeployments)
      ? { reliefDeployments: shiftReliefDeployments(snap.reliefDeployments, offset, MAP_SIZE) }
      : {}),
    ...(Array.isArray(snap.savedParades)
      ? { savedParades: shiftSavedParades(snap.savedParades, offset, MAP_SIZE) }
      : {}),
    ...(snap.draftPlan && Array.isArray(snap.draftPlan.items)
      ? {
          draftPlan: {
            ...snap.draftPlan,
            items: snap.draftPlan.items.map((it) => ({
              ...it,
              tiles: Array.isArray(it.tiles) ? it.tiles.filter((c) => inMap(c.x + offset, c.y + offset)).map(shiftCoord) : [],
              ...(it.stamp ? { stamp: { ...it.stamp, origin: shiftCoord(it.stamp.origin) } } : {}),
              ...(it.corridorPlan
                ? {
                    corridorPlan: {
                      ...it.corridorPlan,
                      coords: (it.corridorPlan.coords ?? []).map(shiftCoord),
                      bridgeSpans: (it.corridorPlan.bridgeSpans ?? []).map((b) => ({
                        ...b,
                        coords: (b.coords ?? []).map(shiftCoord),
                      })),
                      tunnelBores: (it.corridorPlan.tunnelBores ?? []).map((tb) => ({
                        ...tb,
                        entry: shiftCoord(tb.entry),
                        exit: shiftCoord(tb.exit),
                        interior: (tb.interior ?? []).map(shiftCoord),
                      })),
                      slopeTiles: (it.corridorPlan.slopeTiles ?? []).map(shiftCoord),
                      ...(it.corridorPlan.snapTarget ? { snapTarget: shiftCoord(it.corridorPlan.snapTarget) } : {}),
                      ...(it.corridorPlan.curve
                        ? {
                            curve: {
                              start: shiftCoord(it.corridorPlan.curve.start),
                              control: shiftCoord(it.corridorPlan.curve.control),
                              end: shiftCoord(it.corridorPlan.curve.end),
                            },
                          }
                        : {}),
                    },
                  }
                : {}),
            })),
          },
        }
      : {}),
  };
  return { snap: migrated, expandedFrom: oldSize };
}

export function deserializeWorld(
  json: string,
  createEmptyWorld: (preset: MapPreset, seed: number) => WorldState,
  clearDeferredResults: (world: WorldState) => void
): WorldState {
  const parsed = JSON.parse(json) as PackedSnapshotPayload;
  if (!parsed) {
    throw new Error('Invalid IsoPantheon world snapshot');
  }
  let rawSnap: WorldSnapshot;
  if (Array.isArray(parsed.tiles)) {
    rawSnap = parsed as WorldSnapshot;
  } else if (parsed.tileEncoding === 'packed_b64_v1' && typeof parsed.packedTiles === 'string') {
    const tiles = decodePackedTiles(parsed);
    rawSnap = {
      ...(parsed as Omit<PackedSnapshotPayload, 'tiles'>),
      tiles,
    } as WorldSnapshot;
  } else {
    throw new Error('Invalid IsoPantheon world snapshot');
  }
  const { snap, expandedFrom } = expandLegacySnapshot(rawSnap);
  const needsWave4Hydration =
    Array.isArray(snap.civs) &&
    snap.civs.some((c) => c.isAlive && (!c.workforce || !c.demographics || !c.migration || !c.tourism));
  const totalTiles = MAP_SIZE * MAP_SIZE;
  const savedRoadCondition = new Float32Array(totalTiles);
  const savedRetailStock = !needsWave4Hydration ? new Float32Array(totalTiles) : null;
  for (let y = 0; y < snap.tiles.length; y++) {
    const row = snap.tiles[y];
    const base = y * MAP_SIZE;
    for (let x = 0; x < row.length; x++) {
      const t = row[x];
      savedRoadCondition[base + x] = typeof t.roadCondition === 'number' ? t.roadCondition : Number.NaN;
      if (savedRetailStock) {
        savedRetailStock[base + x] = typeof t.retailStock === 'number' ? t.retailStock : Number.NaN;
      }
    }
  }
  const world = createEmptyWorld('archipelago_realms', 1);
  world.restoreFromSnapshot(snap, true);
  const savedCivState = !needsWave4Hydration
    ? world.civs.map((c) => ({
        id: c.id,
        educationLevel: c.educationLevel,
        workforce: cloneWorkforceTiers(c.workforce),
        demographics: cloneDemographicsReport(c.demographics),
        migration: cloneMigrationReport(c.migration),
        tourism: cloneTourismReport(c.tourism),
        archaeology: cloneCurationState(c.archaeology),
      }))
    : null;
  cleanupRedundantRoadBlobs(world, 250);
  let evalReports = evaluateCitySystems(world);
  let linked = 0;
  for (const civ of world.civs) {
    if (!civ.isAlive || civ.autoBuild === false) continue;
    const rem = 40 - linked;
    if (rem <= 0) break;
    linked += linkDisconnectedRoadIslands(world, civ.id, rem);
  }
  if (linked > 0) {
    evalReports = evaluateCitySystems(world, { reuseBorders: true });
  }
  world.recalculatePopAndCap();
  if (savedCivState) {
    for (const saved of savedCivState) {
      const civ = world.getCiv(saved.id);
      if (!civ) continue;
      civ.educationLevel = saved.educationLevel;
      civ.workforce = saved.workforce;
      civ.demographics = saved.demographics;
      civ.migration = saved.migration;
      civ.tourism = saved.tourism;
      civ.archaeology = saved.archaeology;
      syncCivCohortsToPopulation(civ);
      const rep = evalReports.get(civ.id);
      if (rep) {
        rep.educationLevel = civ.educationLevel;
        rep.workforceTiers = civ.workforce;
        rep.workforce = getCivActiveWorkforce(civ);
        rep.demographics = civ.demographics;
        rep.migration = civ.migration;
        rep.tourism = civ.tourism;
        rep.archaeology = civ.archaeology;
      }
    }
  }
  for (let y = 0; y < world.tiles.length; y++) {
    const row = world.tiles[y];
    const snapRow = snap.tiles[y];
    const base = y * MAP_SIZE;
    for (let x = 0; x < row.length; x++) {
      if (savedRetailStock) {
        const rs = savedRetailStock[base + x];
        row[x].retailStock = Number.isNaN(rs) ? undefined : rs;
      }
      const rc = savedRoadCondition[base + x];
      if (!Number.isNaN(rc)) {
        row[x].roadCondition = rc;
      } else if (snapRow?.[x]?.structure === row[x].structure) {
        row[x].roadCondition =
          row[x].structure === 'road' || isBridgeStructure(row[x].structure) ? 100 : undefined;
      }
    }
  }
  world.rebuildTradeRoutes();
  world.citizenFeed = generateCitizenFeed(world);
  world.chronicle = [];
  clearDeferredResults(world);
  if (expandedFrom !== null) {
    world.addChronicle(
      expandedFrom > MAP_SIZE
        ? `Fitted "${world.worldName}" from ${expandedFrom}×${expandedFrom} onto the ${MAP_SIZE}×${MAP_SIZE} map.`
        : `Expanded "${world.worldName}" from ${expandedFrom}×${expandedFrom} onto a vast ${MAP_SIZE}×${MAP_SIZE} frontier!`,
      'good'
    );
  } else {
    world.addChronicle(`Restored "${world.worldName}" (Year ${world.paceYear}).`, 'good');
  }
  // Last, so the refund lines follow the "Restored" line instead of being cleared with the old chronicle.
  applySpectacleRefunds(world, snap.spectacleRefunds);
  return world;
}
