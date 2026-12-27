import { applyToolInWorld, type ToolApplyHost } from './world/toolApply.ts';
import {
  activeReliefSitesForCiv,
  deployTemporaryRelief as deployReliefOnCtx,
  stageDisasterRebuildIntoDraftPlan,
  standDownTemporaryRelief as standDownReliefOnCtx,
} from './disasterRecovery.ts';
import {
  computeDragTilesInWorld,
  getToolZoneCategoryInWorld,
  canZoneTileInWorld,
  resolveNextZoneDensityInWorld,
  depositRefusalInWorld,
  resolveDecreeStructureInWorld,
  previewToolCostInWorld,
  previewToolDetailsInWorld,
  wouldClearUnexploredRuinInWorld,
  cellsBuiltOnInWorld,
  previewToolBaseInWorld,
  lotScaleSuffixInWorld,
  getBoundingRectInWorld,
  type ToolPreviewHost,
} from './world/toolPreview.ts';
import {
  isUniqueLandmarkAlreadyBuiltInWorld,
  canOverwriteCellWithDecreeInWorld,
  clearCellForOverwriteInWorld,
  clearCellForStampInWorld,
  resolveDefaultBridgeKindInWorld,
  placementVetoInWorld,
  canRelaxFootprintInWorld,
  placedByRelaxedFootprintInWorld,
  footprintCellsFitInWorld,
  canPlaceMultiTileAtInWorld,
  roadMaxLevelInWorld,
  passesUnderExpresswayInWorld,
  eraAllowsInWorld,
  footprintUnderViaductInWorld,
  canPlaceViaductStationInWorld,
  viaductInTheWayInWorld,
  keptCemeteryReasonInWorld,
  allUnderViaductInWorld,
  canPlaceDecreeAtInWorld,
  type PlacementValidationHost,
} from './world/placementValidation.ts';
import {
  PACKED_TILE_BYTES,
  PACKED_RESOURCE_BYTE,
  PACKED_RESOURCE_SHIFT,
} from './world/packedTiles.ts';
import {
  createCityHistoryLog,
  recordHistoryMarker,
  recordHistorySample,
  type CityHistoryLog,
} from './history.ts';
import {
  commissionDistrictUpgrade as commissionDistrictUpgradeInWorld,
  sendForeignAid as sendForeignAidInWorld,
} from './sinks/treasurySinks.ts';
import {
  abandonCityArc as abandonCityArcInWorld,
  createDefaultCityArcsStore,
  startCityArc as startCityArcInWorld,
  type CityArcId,
  type CityArcsStore,
} from './arcs/index.ts';
import {
  contributeJointProject as contributeJointProjectInWorld,
  proposeJointProject as proposeJointProjectInWorld,
  repairJointProject as repairJointProjectInWorld,
  sabotageJointProject as sabotageJointProjectInWorld,
  syncJointProjectsForRelationChange,
  type JointProject,
  type JointProjectActionResult,
  type JointProjectType,
} from './diplomacy/jointProjects.ts';
import type { DistrictCommissionId, ForeignAidTier } from '../types.ts';
import {
  applyWorldSnapshotBody,
  buildWorldSnapshot,
  deserializeWorld,
  serializeWorld,
} from './world/serialization.ts';
import {
  drainHydroReservoir,
  recomputeAllHydroReservoirs,
} from './hydro.ts';
export { PACKED_TILE_BYTES, PACKED_RESOURCE_BYTE, PACKED_RESOURCE_SHIFT };
import {
  lobbyFactionInWorld,
  resolveCivicDilemmaInWorld,
  selectDeityAspectInWorld,
  triggerStreetFestivalInWorld,
} from './world/civicActions.ts';
import {
  evaluateVictoriesInWorld,
  executeDiplomacyActionInWorld,
  rebuildTradeRoutesInWorld,
} from './world/diplomacyAndTrade.ts';
import {
  applyCustomCoasterDesignInWorld,
  applyThemeParkMiniGameDesignInWorld,
  autoBuildThemeParkBlueprintInWorld,
  buildCustomCoasterAtInWorld,
  buildThemeParkBlueprintAtInWorld,
  customCoasterQuoteInWorld,
  validateCustomCoasterPlacementInWorld,
  validateThemeParkBlueprintPlacementInWorld,
} from './world/themeParkBuilder.ts';
import {
  aerialCabinCostInWorld,
  createTransitLineInWorld,
  cycleTransitLineScheduleInWorld,
  deleteAerialLineInWorld,
  deleteTransitLineInWorld,
  previewTransitLineRouteInWorld,
  setTollFeeInWorld,
  updateAerialLineInWorld,
  updateTransitLineInWorld,
  upgradeAerialLineCapacityInWorld,
  upgradeCorridorCapacityInWorld,
  upgradeCorridorSegmentInWorld,
  upgradeServiceBuildingInWorld,
  upgradeTransitBuildingInWorld,
  upgradeTransitLineCapacityInWorld,
} from './world/transitLines.ts';
import {
  applyAerialLineInWorld,
  applyBikeLaneInWorld,
  applyBridgeChoiceInWorld,
  applyCorridorInnerInWorld,
  applyCorridorPlanInWorld,
  applyElRailInWorld,
  applyExplicitTunnelInWorld,
  applyHsrInWorld,
  applyParkCapInWorld,
  applySunkenHighwayInWorld,
  applyTunnelBoreInWorld,
  canAutoInterchangeAtInWorld,
  gradeSeparateExpresswaysInWorld,
  noteJunctionsOutcome,
  type CorridorApplyHost,
} from './world/corridorApply.ts';
import {
  FAITH_CAP_BASE,
  FAITH_CAP_MAX,
  FAITH_OVERFLOW_MAX,
  computeMaxFaith,
  computeMaxFaithBreakdown,
  grantFaithWithOverflowOnContext,
  type FaithGrantResult,
  type MaxFaithBreakdown,
} from './milestones.ts';
export {
  FAITH_CAP_BASE,
  FAITH_CAP_MAX,
  FAITH_OVERFLOW_MAX,
  computeMaxFaith,
  computeMaxFaithBreakdown,
  type FaithGrantResult,
  type MaxFaithBreakdown,
};
import { runWorldTickSteps } from './world/worldTick.ts';
import { MAX_DESIGN_SEED, savedDesignSeed } from './designSeed.ts';
import {
  landfillFootprint,
} from './utilities/waste.ts';
import { type RivalNewsState } from './rivalNews.ts';
import { captureTimelapseFrame, pushTimelapseFrame } from './timelapse.ts';
import {
  applyMandatePerkChoice,
  evaluateMayorApproval,
  executeConfidenceVoteWithConcession,
  MANDATE_PERK_DEFS,
  stepMayorElectionAtPaceYear,
} from './mayor.ts';
import {
  cemeteryKeepReason,
  consecrateCemeteryOnTile,
  toggleCemeteryTransferOnTile,
} from './deathcare.ts';
import { stepSeaLevelTick } from './seaLevel.ts';
import { generateCitizenFeed } from './citizenFeed.ts';
import type { AdaptiveReuseChoice, CanalStyle, MilestoneNotice, PlazaStyle } from '../types.ts';
import {
  type TransitCorridorKind,
  countsTowardHousing,
  tileHousingCapacity,
} from './serviceCapacity.ts';
import {
  getCivActiveWorkforce,
  syncCivCohortsToPopulation,
} from './workforce.ts';
import {
  autoCurateArtifactsInWorld,
  fundRuinsDigOnTile,
  isCuratableLandmark,
  preserveArchaeologicalParkOnTile,
  slotArtifactInWorld,
  swapRelicWithCiv,
  unslotArtifactInWorld,
  unslotArtifactsAtAnchor,
} from './tourism.ts';
import { acceptPeaceOffer, refusePeaceOffer } from './peaceOffers.ts';
// [feat-war-economy]
import { invalidateChokepoints, invalidateChokepointTile } from './war/chokepoints.ts';
import { createCityMarket } from './cityMarket.ts';
// [/feat-war-economy]
import { getAiCampaignInfo } from './aiRivalry.ts';
import { generateOracleReports } from './advisors.ts';
import {
  checkAndAdvanceEra,
  recalculateTerritories,
} from './civAi.ts';
import {
  type CompiledParkBlueprint,
} from './themeParkMinigame.ts';
import {
  CitySystemsReport,
  ORDINANCE_DEFS,
  createDefaultOrdinances,
  evaluateCitySystems,
  getLatestCitySystemsReport,
  stampPlayerCleared,
  requiresRoadConnection,
} from './citySystems.ts';
import {
  ERA_DEFS,
  MAX_ERA,
  MILITARY_STANCE_DEFS,
  MUSTER_ROLE_DEFS,
  STRUCTURE_DEFS,
  TOOL_DEFS,
  createDefaultBudget,
  createInitialWarRelics,
  getEffectiveRoadStyle,
  getFixedMultiTileDims,
  getMultiTileSize,
  isCombatUnitRole,
  isMultiTile2x2,
  isMunicipalVehicleRole,
  isSizableDecreeTool,
  isHsrDeck,
} from './constants.ts';
import {
  planCorridorDrag,
  stepToCardinalDir8,
  tunnelPortalOutDir,
  type CorridorDragRequest,
} from './roadPlanner.ts';
import { removeSkybridgesAt, skybridgeLinks } from './cleanTech/skybridge.ts';
import { isReuseTarget, reuseLotCoords } from './cleanTech/adaptiveReuse.ts';
import {
  evaluateDeityPerkTier,
} from './pantheon.ts';
import {
  isHighwayOverpass,
  chooseRampConnectDir,
  partnerOffsetFor,
  twinRampSite,
} from './highwayBuild.ts';
import {
  TacticalOrderSummary,
  clearSquadTacticalOrder,
  findCombatUnitNearPoint,
  findCombatUnitsInTileRect,
  getActiveInvasion,
  issueSquadTacticalOrder,
  toggleWarRelicEquipped,
  triggerInvasionEvent,
  triggerTrialInvasion,
  type TrialInvasionResult,
} from './warfare.ts';
import { type StructureCensus } from './structureCensus.ts';
import {
  WARFARE_PACING_DEFS,
  WARFARE_PACING_ORDER,
  WORLD_TENSION_TIER_DEFS,
  evaluateWorldTension,
} from './worldTension.ts';
import {
  DISTRICT_PALETTE,
  DISTRICT_SPEC_DEFS,
  DISTRICT_THEME_DEFS,
  createDefaultDistrictPolicies,
  generateDistrictName,
} from './districts.ts';
// [feat-district-identity]
import { cleanDistrictName, districtSpecBlocker } from './districtIdentity.ts';
// [/feat-district-identity]
import { acceptBusinessDeal, cancelBusinessDeal } from './deals.ts';
import {
  boostActiveRegionalBid,
  computeRegionalCompetition,
  toggleCarbonTariffBetween,
  toggleClimateAccordBetween,
  togglePlayerTradeEmbargo,
  launchTourismRivalryCampaign,
} from './diplomacy.ts';
import {
  investCivicSpectacle,
  launchCivicSpectacle,
} from './worldsFairGames.ts';
import {
  createInitialFactions,
} from './factions.ts';
import { generateCityHeadlines } from './newsTicker.ts';
import {
  getTotalBondDebt,
  issueBond,
  payoffBond,
  refinanceBond,
} from './finance.ts';
import {
  applyFlatTaxRate,
  createInitialMacroCycle,
  depositReserveFund,
  normalizeTaxPolicy,
  syncEffectiveTaxRate,
  withdrawReserveFund,
} from './macroFinance.ts';
import {
  triggerDistrictRenewalGrant,
} from './neighborhoods.ts';
import {
  EMERGENCY_MODE_DEFS,
  isValidEmergencyResponseMode,
} from './disasters.ts';
import {
  executeEnvoyMission,
  listManageableColonies,
  setColonyCharter,
  toggleTradeSanction,
} from './envoysAndCharters.ts';
import { SCENARIO_DEFS, evaluateScenarioProgress, initScenarioOnWorld } from './scenarios.ts';
import {
  climateAccordRefusal,
  withdrawStaleClimateOffers,
} from './climateDiplomacy.ts';
import {
  stepMiracleHighlightsRealtime,
  stepWeatherRealtime,
} from './elements.ts';
import { createInitialCivs, createWorldMap, mulberry32, populateStarterWorlds } from './mapGen.ts';
// [feat-worldgen-terraform]
import { MAP_PRESET_INFO, worldNameForPreset } from './mapPresetInfo.ts';
import { normalizeWorldClimate } from './climates.ts';
import {
  DEFAULT_BRUSH_RADIUS,
  DEFAULT_BRUSH_STRENGTH,
  brushScope,
  clampBrushRadius,
  clampBrushStrength,
  isSculptTool,
} from './terraformBrushes.ts';
// [/feat-worldgen-terraform]
import {
  applyEditPatch,
  captureForEdit,
  diffSinceCapture,
  editPatchRefusal,
  isEmptyPatch,
  type EditCapture,
  type EditPatch,
} from './editHistory.ts';

/** One undo / redo step: an edit diff, or (older entries) a whole-world snapshot. */
interface HistoryEntry {
  label: string;
  patch?: EditPatch;
  snapshot?: WorldSnapshot;
  draftBefore?: DraftPlan;
  draftAfter?: DraftPlan;
}
import { noteUnitSpawned, stepUnitsRealtime } from './units.ts';
import { resetIncidentRuntime, stepIncidentsRealtime } from './incidents.ts';
// [feat-living-waterfronts]
// [/feat-living-waterfronts]
import {
  applyRoadStamp,
  isRoadStampTool,
} from './roadStamps.ts';
// [feat-budget-emergency]
import { standDownCivicHazards } from './incidents.ts';
import { createDefaultServiceFunding, normalizeFundingPct } from './budget.ts';
import { type BudgetProjection, computeBudgetProjection } from './budgetSystem.ts';
import { issueMegaprojectBond } from './finance.ts';
import type { MandatePerkId, MegaprojectBondProjectId, ResourceTradePolicy, ServiceFundingId } from '../types.ts';
// [/feat-budget-emergency]
import { HOLIDAY_MIN_GAP_TICKS, resetEventsRuntime, sanitizeSavedParades, stepEventsRealtime, triggerCityCelebration } from './events.ts';
import { aiAcceptsPeaceOffer, endAiWarsOnPlayer } from './aiRivalry.ts';
import { CRISIS_KINDS, createDefaultCrisisSettings, isCrisisEnabled, normalizeCrisisSettings } from './crisisSettings.ts';
import {
  CALENDAR_DEFAULTS,
  calendarTickForMonthStart,
  HISTORY_SAMPLE_TICKS,
  YEAR_LEDGER_MAX,
  monthForCalendarTick,
  normalizePaceYearTicks,
  normalizeYearLengthTicks,
  paceMonthTicks,
  paceTicksIntoYear,
  rescaleCalendarTick,
  SCENARIO_PACE_YEAR_TICKS,
  SCENARIO_YEAR_LENGTH_TICKS,
  seasonForMonth,
  seasonProgress,
  ticksUntilPaceYear,
  yearFraction,
} from './calendar.ts';
import { isSnowyWinter, winterYearAt } from './seasons.ts';
import {
  CONGESTION_TIER_DEFS,
} from './transitEconomics.ts';
import { GRID_PRIORITY_DEFS, isValidGridPriorityMode } from './gridCrises.ts';
import {
  touchesElRail,
} from './elRailRamps.ts';
import {
  isViaductOverhead,
} from './elRailPlacement.ts';

import { setPortImportEnabled, type PortImportChannel } from './exportContracts.ts';
import {
  chooseDisasterResponse as chooseTelegraphedDisasterResponse,
  startTelegraphedDisaster as triggerTelegraphedDisaster,
} from './telegraphedDisasters.ts';
import {
  contributeToRegionalMegaproject as fundRegionalMegaproject,
  launchRegionalMegaproject as startRegionalMegaproject,
  pruneInvalidJointPacts,
  toggleJointMegaprojectPact as switchJointMegaprojectPact,
} from './regionalMegaprojects.ts';
import {
  cloneDraftPlan,
  commitDraftPlan as executeDraftPlanCommit,
  createEmptyDraftPlan,
  mergeDraftPlanAfterRedo,
  mergeDraftPlanAfterUndo,
  type DraftCommitResult,
} from './draftPlan.ts';
import { resolveBuildingPlacementRot } from './stationAlignment.ts';
import {
  type CityIncident,
  type CityEvent,
  ActiveCivicSpectacle,
  ActiveScenarioState,
  CivicSpectacleKind,
  CompletedCivicSpectacleRecord,
  CompletedMegaprojectRecord,
  DisasterResponseChoice,
  DraftPlan,
  RegionalMegaproject,
  RegionalMegaprojectKind,
  TelegraphedDisaster,
  TelegraphedDisasterKind,
  AdvisorPetition,
  AerialTransitLine,
  BorderEdgeConnection,
  BridgeKind,
  BusinessDealId,
  CardinalDir8,
  ChronicleEntry,
  CityDistrict,
  CityOrdinanceId,
  CivDoctrine,
  ColonyCharterAssignment,
  ColonyCharterKind,
  EmergencyResponseMode,
  EnvoyMissionKind,
  MacroCycleState,
  TaxPolicy,
  CivicDilemma,
  Civilization,
  CommuteStats,
  CongestionPricingTier,
  Coord,
  CorridorDragPlan,
  CrossCivLaborSummary,
  CurveTileGeom,
  DeityAspectId,
  DepartmentBudgetId,
  DistrictArchTheme,
  DistrictPolicies,
  DistrictSpecialization,
  EraId,
  FactionId,
  GridPriorityMode,
  HistorySample,
  YearEvent,
  YearRecord,
  InvasionEvent,
  InvasionKind,
  MAP_SIZE,
  MapGenOptions,
  MapPreset,
  MilitaryStance,
  MiracleHighlight,
  MunicipalBond,
  MusterRoleChoice,
  NeighborContract,
  NewsHeadline,
  OracleReport,
  RelationState,
  RoadAutoZoneChoice,
  ParkCapStyle,
  ParkStyle,
  CasinoTheme,
  RoadStyle,
  ScenarioId,
  ScoutWarningAlert,
  Season,
  SimulatedOdFlow,
  StructureType,
  CustomCoasterDesign,
  ThemeParkMiniGameData,
  Tile,
  TimelapseFrame,
  ToolId,
  ToolPreviewDetails,
  TradeRoute,
  TransitLine,
  TransitMode,
  TransitScheduleMode,
  UnitAgent,
  VictoryProgress,
  VictoryRecord,
  ToolApplyOptions,
  UndergroundClearMask,
  WarfarePacingMode,
  CrisisSettings,
  WarRelicId,
  WarRelicState,
  WeatherCell,
  VisualEffect,
  WorldClimate,
  WorldContext,
  WorldSnapshot,
  WorldTensionReport,
  ZoneCategory,
  ZoneDensity,
} from '../types.ts';

/** Live visual effects kept at once; the oldest is dropped first. Big battles spawn arrow volleys, so this is 160. */
const MAX_VISUAL_EFFECTS = 160;

export type DirtyTileKind = 'road' | 'rail' | 'full' | 'progress';

function inBounds(x: number, y: number): boolean {
  return x >= 0 && y >= 0 && x < MAP_SIZE && y < MAP_SIZE;
}

export interface ToolApplyOutcome {
  appliedCount: number;
  faithSpent: number;
  sound: 'place' | 'bulldoze' | 'blessing' | 'thunder' | 'roar' | 'click';
  reason?: string;
}

/** Options for a new world (see the WorldState constructor). */
export interface WorldOptions {
  /** false: no computer civilizations (solo city building). Default true. */
  rivals?: boolean;
  /** true: Peaceful (No Raids) — sets peaceful_builder pacing and disables raids + AI wars on player. */
  peaceful?: boolean;
  /** true: Sandbox / Unlimited Funds — enables infiniteMana and a generous starting treasury. */
  sandbox?: boolean;
  /** Starting era: 1 (Dawn), 2 (Kingdoms), or 3 (Metropolis). Default 1. */
  startingAge?: EraId;
  /** Visual climate/biome palette (saved). Default 'temperate'. */
  climate?: WorldClimate;
  /** Optional parametric terrain overrides from the Map Generator Studio. */
  mapGen?: MapGenOptions;
}

/** Gold a lot's Reroll / Pick Architecture costs (free with Infinite Mana). */
const NON_REDESIGNABLE_STRUCTURES = new Set<string>([
  'none', 'road', 'bridge', 'rail_track', 'rail_bridge', 'canal', 'drawbridge', 'pedestrian_street',
  'highway_ramp', 'highway_interchange', 'rail_ramp', 'roundabout', 'toll_booth', 'ruins',
  'wall', 'gate', 'aqueduct', 'quay', 'water_pipe', 'park',
]);

export const LOT_DESIGN_COST = 5;

/** [feat-living-waterfronts] The normal-toolbar Paint Beach tool (gold per tile, sim/waterfront.ts `paintBeach`). */
function isBeachPaintTool(tool: ToolId): boolean {
  return tool === 'paint_beach';
}

export class WorldState implements WorldContext {
  public static readonly WARFARE_PACING_DEFS = WARFARE_PACING_DEFS;
  public static readonly WARFARE_PACING_ORDER = WARFARE_PACING_ORDER;
  public static readonly WORLD_TENSION_TIER_DEFS = WORLD_TENSION_TIER_DEFS;

  public worldName = 'Aethelgard Pantheon';
  /**
   * Season-cycle count and month (1..12). **Slow** (one cycle per `yearLengthTicks`, ~1 h at 1× by default) and
   * **not the date players see** (that is `paceYear`): read them only for seasonal logic. Rules written in elapsed
   * years read `paceYear` / `paceMonth` below. The names are kept for saves and old code; see WorldContext.year in
   * types.ts, sim/calendar.ts, docs/features/calendar-pacing.md and the source guard in
   * src/__tests__/calendarClockGuard.test.ts.
   */
  public year = 1;
  public month = 1;
  public totalTicks = 0;
  public season: Season = 'Spring';
  /**
   * Macro ticks per visible calendar year (player setting, saved). The player's Calendar Pace choice, when they made
   * one, wins over the default here and over the save's value in `restoreFromSnapshot`.
   */
  public yearLengthTicks = CALENDAR_DEFAULTS.playerYearLengthTicks ?? CALENDAR_DEFAULTS.yearLengthTicks;
  /** Tick offset within the visible calendar year. */
  public calendarTick = 0;
  /**
   * Pace (gameplay) clock: one year per `paceYearTicks` ticks (96 in production, ~2.16 min at 1×; 12 in scenarios),
   * 12 months a year, `paceMonthTick` counting ticks inside the month. **The year players see**, and the clock for
   * rules written in years: raid gates, cooldowns, deadlines, building age. Real-time cadences count ticks instead.
   */
  public paceYear = 1;
  public paceMonth = 1;
  public paceMonthTick = 0;
  /** Not saved: CALENDAR_DEFAULTS.paceYearTicks, or SCENARIO_PACE_YEAR_TICKS on a scenario world. */
  public paceYearTicks = normalizePaceYearTicks(CALENDAR_DEFAULTS.paceYearTicks);
  public faith = 320;
  public maxFaith = 500;
  public infiniteMana = false;
  /** The lot whose look is being tried on (never saved), see previewLotDesign. */
  private lotPreview: { x: number; y: number; structure: StructureType } | null = null;
  public dayTime = 0.28; // Bright sunlit morning
  public autoCycleDay = true;
  public chosenCivId = 1;
  public activeZoneDensity: ZoneDensity = 1;
  public activeRoadStyle: RoadStyle = 'street';
  /** Style the park tool places (PARK_STYLE_DEFS); 'classic' is the original Civic Park. */
  public activeParkStyle: ParkStyle = 'classic';
  /** Style & brush size the pedestrian plaza tool places (PLAZA_STYLE_DEFS). */
  public activePlazaStyle: PlazaStyle = 'cobble_plaza';
  public activePlazaBrushSize: 1 | 2 | 3 = 1;
  /** Style the Big Dig park cap tool applies ('meadow' | 'promenade' | 'plaza_garden'). */
  public activeParkCapStyle: ParkCapStyle = 'meadow';
  /** Target building when manually adapting an old industrial building (`civ_adapt_reuse`). */
  public activeReuseTarget: AdaptiveReuseChoice = 'auto';
  /** Architectural style applied to placed canals and footbridges ('venetian' | 'dutch' | 'modern'). */
  public activeCanalStyle: CanalStyle = 'venetian';
  /** Resort design the casino tool places; 'random' lets each casino roll its own (the old behaviour). */
  public activeCasinoTheme: CasinoTheme | 'random' = 'random';
  public activeMusterRole: MusterRoleChoice = 'auto';
  public activeBridgeKind: BridgeKind = 'stone_arch';
  private _activeDecreeRotation: 0 | 1 | 2 | 3 = 0;
  public activeDecreeRotationManual = false;
  public get activeDecreeRotation(): 0 | 1 | 2 | 3 {
    return this._activeDecreeRotation;
  }
  public set activeDecreeRotation(val: 0 | 1 | 2 | 3) {
    this._activeDecreeRotation = val;
    this.activeDecreeRotationManual = true;
  }
  public autoApproveTunnels = false;
  /** Player-demolished tiles the city AI must not re-lay for a while (transient; not saved). See WorldContext. */
  public playerClearedUntil = new Map<number, number>();
  public autoZoneGridRoads = false;
  public roadAutoZone: RoadAutoZoneChoice = 'none';
  public terraformBrushRadius: 0 | 1 | 2 = 1;
  // [feat-worldgen-terraform] Sculpt brush settings (player preferences, not saved) and the stroke behind the last preview.
  public sculptRadius: number = DEFAULT_BRUSH_RADIUS;
  public sculptStrength: number = DEFAULT_BRUSH_STRENGTH;
  private sculptStroke: { key: string; centres: Coord[] } | null = null;
  public setSculptBrush(radius: number, strength: number): void {
    this.sculptRadius = clampBrushRadius(radius);
    this.sculptStrength = clampBrushStrength(strength);
  }
  // [/feat-worldgen-terraform]
  public renderDirtyVersion = 1;
  public renderFullDirtyVersion = 1;
  /**
   * Tiles marked by `markTileDirty` since the list was last trimmed, packed as `y * MAP_SIZE + x` (at most 512).
   * The list is a window onto the stream of every tile ever marked: `dirtyTileCoords[i]` is entry number
   * `dirtyTileSeqBase + i`. A renderer reads the entries past the position it reached last time and then calls
   * `trimRenderDirtyTiles()`, every frame. A renderer that finds the base moved past its position (another renderer
   * trimmed, or `markAllRenderDirty` ran) has missed entries and takes its full path once. Nothing here depends on
   * the calendar: the list used to be cleared only on a season change.
   * A tile already in the list is not pushed again, so a reader must trim in the same frame it reads (the renderers
   * do): an entry it read but left in place would absorb a later re-mark of that tile.
   */
  public dirtyTileCoords: number[] = [];
  /** Stream position of `dirtyTileCoords[0]`; only grows. See `dirtyTileCoords`. */
  public dirtyTileSeqBase = 0;
  /** True when entries were dropped because the list was full; readers then take their full path. */
  public dirtyTileOverflow = false;
  /** Per packed tile: the index in `dirtyTileCoords` of its last push (a hint for markTileDirty's duplicate check). */
  private dirtyTileSlot: Uint16Array | null = null;
  /**
   * Parallel per-packed-tile dirty classification (`0 = road`, `1 = rail`, `2 = full`).
   * Unlisted/trimmed tiles default to `2` (`full`). Upgrades monotonically on duplicate marks.
   */
  public dirtyTileKind: Uint8Array | null = null;
  /** Bumped on every tile edit except pure `buildProgress` ticks; keys `structureCensus.ts`. */
  public structureDirtyVersion = 0;
  /** Bumped when a topology edit touches road, rail, deck, tube, bridge, canal, or water tiles. */
  public roadOrWaterDirtyVersion = 0;
  /** True when a fast road/rail/zone commit deferred whole-map `evaluateCitySystems`. */
  public pendingCitySystemsSync = false;

  /** The sliced macro tick under way, if any (see stepWorldTickSlice). Never saved. */
  private tickSteps: Generator<string, { eraAdvanced: boolean }, void> | null = null;
  private tickSliceRunning = false;
  private finishedSliceTick: { eraAdvanced: boolean } | null = null;
  /**
   * AD9: bumped by markTileDirty near el-rail tiles (unless `topology` is false); the ramp fix-up (elRailRamps.ts)
   * recomputes only on change.
   */
  public railTopologyVersion = 0;
  /** Bumped whenever a transit line is created, edited, recoloured, re-routed or deleted (renderers key caches on it). */
  public transitLinesVersion = 0;

  /**
   * Undo history. Player edits record a diff (`patch`, see editHistory.ts) so undo reverses only that edit; an entry
   * with a `snapshot` instead (older callers) restores the whole world.
   */
  private undoStack: HistoryEntry[] = [];
  private redoStack: HistoryEntry[] = [];
  private readonly maxHistory = 16;

  public tiles: Tile[][];
  public civs: Civilization[];
  public units: UnitAgent[] = [];
  /** Casualties of a shot that has not landed yet, drawn until it does (see `WorldContext.dyingUnits`). Never saved. */
  public dyingUnits: UnitAgent[] = [];
  public weather: WeatherCell[] = [];
  public effects: VisualEffect[] = [];
  public incidents: CityIncident[] = [];
  public events: CityEvent[] = [];
  public disasterLosses: import('../types.ts').DisasterLossRecord[] = [];
  public reliefDeployments: import('../types.ts').TemporaryReliefDeployment[] = [];
  public miracleHighlights: MiracleHighlight[] = [];
  public chronicle: ChronicleEntry[] = [];
  public tradeRoutes: TradeRoute[] = [];
  public districts: CityDistrict[] = [];
  public transitLines: TransitLine[] = [];
  /** (saved) Aerial gondola, cable car, and mountain funicular lines. */
  public aerialLines: AerialTransitLine[] = [];
  /** Bumped whenever aerialLines are added or pruned. */
  public aerialLinesVersion = 0;
  public activeDistrictId: number | null = null;
  public relics: WarRelicState[] = createInitialWarRelics();
  public invasions: InvasionEvent[] = [];
  public warfarePacingMode: WarfarePacingMode = 'dynamic_tension';
  /** Player crisis switches (relaxed mode). Defaults to everything on; see crisisSettings.ts. */
  public crisisSettings: CrisisSettings = createDefaultCrisisSettings();
  public worldTension: WorldTensionReport | undefined;
  public pendingScoutAlert: ScoutWarningAlert | null = null;
  public lastScoutResolvedTick: number | undefined;
  public lastInvasionEndTick: number | undefined;
  public macroCycle: MacroCycleState = createInitialMacroCycle();
  public victory: VictoryRecord | null = null;
  public borderConnections: BorderEdgeConnection[] = [];
  public pendingDilemmas: CivicDilemma[] = [];
  public activeDilemma: CivicDilemma | null = null;
  public resolvedDilemmaIds: string[] = [];
  public petitionCooldown = 0;
  public rivalNews?: RivalNewsState;
  /** Milestones waiting to be announced; the HUD empties this (not saved). */
  public milestoneNotices: MilestoneNotice[] = [];
  /**
   * Service capacity phase-in (serviceCapacity.ts serviceRulesBlend): the tick a save from before the feature was
   * loaded at. Its services move from the old on/off coverage to the capacity rules over a few gameplay years.
   * Undefined on new worlds (full rules) and once a save records the rules as already in force.
   */
  public serviceCapacityPhaseInStartTick?: number;
  public pendingPetition: AdvisorPetition | null = null;
  public pendingPeaceOffer: import('../types.ts').PeaceOffer | null = null;
  /** [feat-war-economy] This tick's war events for the news ticker (sim/war/warEconomyTick.ts). Transient, not saved. */
  public pendingWarNews: import('../types.ts').WarNewsEvents | undefined = undefined;
  public activeScenario: ActiveScenarioState | null = null;
  public activeRegionalBid: import('../types.ts').ActiveRegionalBid | null = null;
  public activeDisaster: TelegraphedDisaster | null = null;
  public lastDisasterEndTick: number | undefined = undefined;
  public activeRegionalMegaproject: RegionalMegaproject | null = null;
  public completedRegionalMegaprojects: CompletedMegaprojectRecord[] = [];
  public activeCivicSpectacle: ActiveCivicSpectacle | null = null;
  public completedCivicSpectacles: CompletedCivicSpectacleRecord[] = [];
  public draftPlan: DraftPlan = createEmptyDraftPlan();
  public newsFeed: NewsHeadline[] = [];
  public cityHistory: CityHistoryLog = createCityHistoryLog();
  public cityArcs: CityArcsStore = createDefaultCityArcsStore();
  public jointProjects: JointProject[] = [];
  public odFlowIndex: Map<string, SimulatedOdFlow[]> = new Map();
  public commuteStatsByCiv: Map<number, CommuteStats> = new Map();
  /** Peak-hour vehicles per tile by trip purpose for the current phase (set by the traffic solver; not saved). */
  public roadVolumeByPurpose?: Float32Array[];
  /** Volume / capacity per tile from the traffic solver (-1: not judged); not saved. */
  public roadVcRatio?: Float32Array;
  /** Peak-hour vehicles per tile on the ground road / on motorway decks (set by the traffic solver; not saved). */
  public roadVolumeVeh?: Float32Array;
  public roadVolumeVehDeck?: Float32Array;
  public deityAspect: DeityAspectId | null = null;
  public deityPerkTier = 0;
  public festivalTimer = 0;
  public festivalCooldown = 0;
  public history: HistorySample[] = [];
  /** City Chronicle trend data: one row per completed pace year (see recordYearLedger). Saved. */
  public yearLedger: YearRecord[] = [];
  public yearEvents: YearEvent[] = [];
  /** Compact annual map timelapse frames (saved, capped at 60). */
  public timelapseFrames: TimelapseFrame[] = [];
  /** Global sea level rise in cm (saved, 0..150, sim/seaLevel.ts). */
  public seaLevelCm = 0;
  /** Derived sea-level telemetry (not saved). */
  public seaLevelReport?: import('../types.ts').SeaLevelReport;
  /** Derived City Pulse citizen feed cache (not saved). */
  public citizenFeed?: import('../types.ts').CitizenPost[];
  /** True while some tile carries an ordinance mark (`Tile.ordLook`, sim/ordinanceLooks.ts). Derived, not saved. */
  public ordLookStamped = false;

  private entityIdCounter = 1;
  private chronicleIdCounter = 1;
  /**
   * Results the sim has already decided but the player should see when the shot that caused them lands: a chronicle line
   * (`addChronicleLater`) or a faith award (`addFaithLater`). Counted down on the same clock as visual effects
   * (`stepRealtime` while running, `stepVisualEffectsRealtime` while paused), so a result arrives the moment the ring it
   * belongs to begins. Never saved: `serialize` flushes it first, so a save cannot lose an award.
   */
  private deferredResults: Array<{ delay: number; run: () => void }> = [];
  /**
   * A second lane for results that must neither wait for the ones queued before them nor hold back the ones queued after
   * (a shooter's XP: it arrives when its own shot lands, and a slow shell's must not delay an arrow's kill bounty).
   * Same clock, same flush on save, same reset on load as `deferredResults`.
   */
  private deferredIndependent: Array<{ delay: number; run: () => void }> = [];
  private randFn: () => number;
  /** The seed the world was created with. Feeds the visual-only snowy/mild winter pick (sim/seasons.ts). */
  public worldSeed = 2026;
  /** (saved) Visual climate/biome palette. Default 'temperate'. */
  public climate: WorldClimate = 'temperate';
  /** (saved) Map preset used to generate this world. */
  public mapPreset: MapPreset = 'living_pantheon';
  /** Guard preventing duplicate New Year's harbor fireworks on the same pace year (not saved). */
  private lastNewYearFireworksYear?: number;
  /** Minimum tick spacing guard for New Year's harbor fireworks across fast 12-tick test years (not saved). */
  private lastNewYearFireworksTick?: number;

  /**
   * @param opts.rivals false starts a solo world: only the player's civilization, no computer civs (pure city
   *   building). Barbarian raids are separate and follow the Raids crisis switch.
   */
  constructor(preset: MapPreset = 'living_pantheon', seed = 2026, skipInit = false, opts: WorldOptions = {}) {
    this.worldSeed = seed;
    this.mapPreset = preset;
    this.climate = normalizeWorldClimate(opts.climate ?? opts.mapGen?.climate);
    this.randFn = mulberry32(seed);
    if (skipInit) {
      this.tiles = [];
      this.civs = [];
      return;
    }
    const { tiles, spawns } = createWorldMap(preset, seed, opts.mapGen);
    this.tiles = tiles;
    const civs = createInitialCivs(spawns);
    // The player's civ is the first preset (id 1); a solo world keeps only it.
    this.civs = opts.rivals === false ? civs.filter((c) => c.id === this.chosenCivId) : civs;
    if (opts.rivals === false) for (const c of this.civs) c.relations = {};

    const startAge: EraId = opts.startingAge === 3 ? 3 : opts.startingAge === 2 ? 2 : 1;
    if (startAge > 1) {
      const reqKnow = ERA_DEFS[startAge].knowledgeReq;
      for (const c of this.civs) {
        c.era = startAge;
        c.knowledge = Math.max(c.knowledge, reqKnow);
        if (startAge === 2) {
          c.gold = Math.max(c.gold, 300);
          c.wood = Math.max(c.wood, 180);
          c.stone = Math.max(c.stone, 150);
        } else {
          c.gold = Math.max(c.gold, 1500);
          c.wood = Math.max(c.wood, 350);
          c.stone = Math.max(c.stone, 300);
        }
      }
    }

    if (opts.peaceful) {
      this.warfarePacingMode = 'peaceful_builder';
      this.crisisSettings = { ...this.crisisSettings, raids: false, aiWars: false };
    }

    if (opts.sandbox) {
      this.infiniteMana = true;
      const chosen = this.getChosenCiv();
      if (chosen) {
        chosen.gold = Math.max(chosen.gold, 50_000);
      }
    }

    if (preset === 'living_pantheon') {
      this.worldName = 'Pantheon Valley';
    } else if (preset === 'archipelago_realms') {
      this.worldName = 'Sunlit Archipelago';
    } else if (preset === 'twin_continents') {
      this.worldName = 'Twin Continents';
    } else {
      this.worldName = 'Caldera of Fire';
    }
    // [feat-worldgen-terraform] the presets added with the world-gen wave name themselves
    this.worldName = worldNameForPreset(preset) ?? this.worldName;
    // [/feat-worldgen-terraform]

    populateStarterWorlds(this, preset, spawns);
    recalculateTerritories(this);
    const initSystems = evaluateCitySystems(this);
    this.recalculatePopAndCap();
    this.syncMaxFaith();
    this.rebuildTradeRoutes();
    computeRegionalCompetition(this, initSystems);
    for (const c of this.civs) {
      if (!c.factions) {
        c.factions = createInitialFactions();
      }
    }
    this.syncChosenPantheonState();
    this.worldTension = evaluateWorldTension(this);
    this.recordHistorySample(initSystems.get(this.chosenCivId));
    this.timelapseFrames = [captureTimelapseFrame(this)];
    stepSeaLevelTick(this, false);
    this.citizenFeed = generateCitizenFeed(this);
    this.newsFeed = generateCityHeadlines(this);
    this.addChronicle(
      `Welcome, Patron Deity! Guide ${this.getCiv(this.chosenCivId)?.name ?? 'Solaris'} across 5 Ages or reshape the world.`,
      'info',
      this.getCiv(this.chosenCivId)?.capital ?? undefined
    );
  }

  public nextId(): number {
    return this.entityIdCounter++;
  }

  public rng(): number {
    return this.randFn();
  }

  public getCiv(id: number | null): Civilization | undefined {
    if (id === null) return undefined;
    return this.civs.find((c) => c.id === id);
  }

  public getChosenCiv(): Civilization {
    return this.getCiv(this.chosenCivId) ?? this.civs[0];
  }

  public get neighborContracts(): NeighborContract[] {
    return this.getChosenCiv()?.neighborContracts ?? [];
  }

  public get activeFestivalTimer(): number {
    return this.getChosenCiv()?.festivalTimer ?? this.festivalTimer ?? 0;
  }

  public get crossCivLabor(): CrossCivLaborSummary {
    const chosen = this.getChosenCiv();
    if (chosen?.crossCivLabor) {
      return chosen.crossCivLabor;
    }
    const workforce = getCivActiveWorkforce(chosen);
    return {
      residentsWorkingAbroad: 0,
      foreignWorkersIn: 0,
      roadCommuters: 0,
      railCommuters: 0,
      ferryCommuters: 0,
      netWageTaxGold: 0,
      sharedLaborPool: workforce,
    };
  }

  private computeDeityPerkTier(civ: Civilization): number {
    return evaluateDeityPerkTier(this, civ).tier;
  }

  private syncChosenPantheonState(): void {
    const chosen = this.getChosenCiv();
    this.deityAspect = chosen?.deityAspect ?? null;
    this.deityPerkTier = chosen?.deityPerkTier ?? (chosen?.deityAspect ? 1 : 0);
    this.festivalTimer = chosen?.festivalTimer ?? 0;
    this.festivalCooldown = chosen?.festivalCooldown ?? 0;
  }

  public selectDeityAspect(aspect: DeityAspectId): boolean {
    return selectDeityAspectInWorld(this, aspect, {
      computeDeityPerkTier: (civ) => this.computeDeityPerkTier(civ),
      syncChosenPantheonState: () => this.syncChosenPantheonState(),
    });
  }

  public sendForeignAid(targetCivId: number, tier: ForeignAidTier) {
    const res = sendForeignAidInWorld(this, targetCivId, tier);
    if (res.ok) {
      recordHistoryMarker(this.cityHistory, {
        tick: this.totalTicks,
        paceYear: this.paceYear,
        label: `Foreign Aid (${tier})`,
        category: 'policy',
      });
    }
    return res;
  }

  public commissionDistrictUpgrade(districtId: number, commissionId: DistrictCommissionId) {
    const res = commissionDistrictUpgradeInWorld(this, districtId, commissionId);
    if (res.ok) {
      recordHistoryMarker(this.cityHistory, {
        tick: this.totalTicks,
        paceYear: this.paceYear,
        label: 'District Commission',
        category: 'project',
      });
    }
    return res;
  }

  public proposeJointProject(
    partnerCivId: number,
    type: JointProjectType
  ): JointProjectActionResult {
    return proposeJointProjectInWorld(this, partnerCivId, type);
  }

  public contributeJointProject(
    projectId: string,
    goldAmount?: number
  ): JointProjectActionResult {
    return contributeJointProjectInWorld(this, projectId, goldAmount);
  }

  public sabotageJointProject(
    projectId: string,
    actorCivId?: number
  ): JointProjectActionResult {
    return sabotageJointProjectInWorld(this, projectId, actorCivId);
  }

  public repairJointProject(projectId: string): JointProjectActionResult {
    return repairJointProjectInWorld(this, projectId);
  }

  public recordInitialHistorySample(): void {
    recordHistorySample(this.cityHistory, this, { force: true });
  }

  public startCityArc(arcId: CityArcId) {
    return startCityArcInWorld(this, this.cityArcs, arcId);
  }

  public abandonCityArc() {
    return abandonCityArcInWorld(this, this.cityArcs);
  }

  public triggerStreetFestival(): boolean {
    return triggerStreetFestivalInWorld(this, () => this.syncChosenPantheonState());
  }

  public lobbyFaction(factionId: FactionId): { ok: boolean; message: string } {
    return lobbyFactionInWorld(this, factionId);
  }

  public resolveCivicDilemma(dilemmaId: string, choiceId: string): boolean {
    return resolveCivicDilemmaInWorld(this, dilemmaId, choiceId, () => this.syncChosenPantheonState());
  }

  public setChosenCiv(civId: number): boolean {
    const c = this.getCiv(civId);
    if (!c) return false;
    this.chosenCivId = civId;
    this.syncChosenPantheonState();
    this.syncMaxFaith();
    this.addChronicle(`You now guide ${c.name} (${ERA_DEFS[c.era].shortName}) as your Chosen Civilization.`, 'info', c.capital ?? undefined);
    // "Who is waiting for goods?" is only written for the player's civ: write it now, so a paused game has it
    if (c.businessEcosystem && !c.businessEcosystem.shortages) {
      evaluateCitySystems(this, { reuseBorders: true, reuseSupplyChain: true });
    }
    return true;
  }

  public setCivDoctrine(civId: number, doctrine: CivDoctrine): void {
    const c = this.getCiv(civId);
    if (!c) return;
    c.doctrine = doctrine;
    let relationsChanged = false;
    if (doctrine === 'peaceful') {
      for (const other of this.civs) {
        if (other.id !== civId && c.relations[other.id] === 'war' && aiAcceptsPeaceOffer(this, other, c, 0)) {
          c.relations[other.id] = 'neutral';
          other.relations[civId] = 'neutral';
          relationsChanged = true;
        }
      }
    }
    if (relationsChanged) {
      this.rebuildTradeRoutes();
    }
    this.addChronicle(`${c.name} adopted the ${doctrine.toUpperCase()} doctrine.`, 'info', c.capital ?? undefined);
  }

  public setMilitaryStance(civId: number, stance: MilitaryStance): MilitaryStance {
    const c = this.getCiv(civId);
    if (!c) return 'guard';
    c.militaryStance = stance;
    const def = MILITARY_STANCE_DEFS[stance];
    this.addChronicle(
      `${c.name} armies ordered to ${def.icon} ${def.label} stance.`,
      stance === 'assault' ? 'warn' : 'info',
      c.rallyPoint ?? c.capital ?? undefined
    );
    return stance;
  }

  public setMusterRole(role: MusterRoleChoice): MusterRoleChoice {
    this.activeMusterRole = role;
    return role;
  }

  public getAllChosenCombatUnitIds(): number[] {
    return this.units
      .filter((u) => u.hp > 0 && u.civId === this.chosenCivId && isCombatUnitRole(u.role))
      .map((u) => u.id);
  }

  public selectCombatUnitsInRect(minX: number, minY: number, maxX: number, maxY: number): number[] {
    return findCombatUnitsInTileRect(this, this.chosenCivId, minX, minY, maxX, maxY);
  }

  public selectCombatUnitNear(fx: number, fy: number, maxDist = 1.8): number | null {
    return findCombatUnitNearPoint(this, this.chosenCivId, fx, fy, maxDist);
  }

  public issueTacticalOrder(
    unitIds: readonly number[],
    target: Coord,
    mode: 'auto' | 'move' | 'hold' = 'auto'
  ): TacticalOrderSummary {
    return issueSquadTacticalOrder(this, this.chosenCivId, unitIds, target, mode);
  }

  public clearTacticalOrders(unitIds: readonly number[]): number {
    return clearSquadTacticalOrder(this, unitIds);
  }

  public toggleWarRelic(relicId: WarRelicId): { ok: boolean; equipped: boolean; message: string } {
    const res = toggleWarRelicEquipped(this, relicId);
    if (res.ok) {
      this.rebuildTradeRoutes();
    }
    return res;
  }

  public triggerInvasion(kind?: InvasionKind): InvasionEvent | null {
    return triggerInvasionEvent(this, kind);
  }

  /** Miracles-panel trial: like {@link triggerInvasion} but reports whether a raid was already under way. */
  public triggerTrialInvasion(kind?: InvasionKind): TrialInvasionResult {
    return triggerTrialInvasion(this, kind);
  }

  public getActiveInvasionEvent(): InvasionEvent | null {
    return getActiveInvasion(this);
  }

  public getWorldTension(): WorldTensionReport {
    if (!this.worldTension || this.worldTension.pacingMode !== this.warfarePacingMode) {
      this.worldTension = evaluateWorldTension(this);
    }
    return this.worldTension;
  }

  public setWarfarePacingMode(mode: WarfarePacingMode): WarfarePacingMode {
    if (!WARFARE_PACING_DEFS[mode]) {
      return this.warfarePacingMode;
    }
    this.warfarePacingMode = mode;
    const def = WARFARE_PACING_DEFS[mode];
    const hadScoutAlert = this.pendingScoutAlert !== null;
    if (mode === 'peaceful_builder' && this.pendingScoutAlert) {
      this.pendingScoutAlert = null;
      this.lastScoutResolvedTick = this.totalTicks;
    }
    this.worldTension = evaluateWorldTension(this);
    const chosen = this.getChosenCiv();
    this.addChronicle(
      mode === 'peaceful_builder' && hadScoutAlert
        ? `${def.label} enabled — the scouted raiders stood down.`
        : `Warfare pacing set to ${def.label} — ${def.summary}`,
      mode === 'mythic_trials' ? 'warn' : 'info',
      chosen?.capital ?? undefined
    );
    this.newsFeed = generateCityHeadlines(this);
    return this.warfarePacingMode;
  }

  public getCrisisSettings(): CrisisSettings {
    return { ...this.crisisSettings };
  }

  /**
   * Update the crisis switches. Turning a crisis off takes effect at once: a pending scout alert stands down,
   * wars an AI declared on the player end in a treaty, lingering plague clears, a pending Council Crisis is
   * dropped, and city systems are re-evaluated so grid, water and supply penalties lift this tick.
   */
  public setCrisisSettings(patch: Partial<CrisisSettings>): CrisisSettings {
    const prev = this.crisisSettings;
    const next = normalizeCrisisSettings({ ...prev, ...patch });
    this.crisisSettings = next;
    const wasOn = (k: (typeof CRISIS_KINDS)[number]) => isCrisisEnabled({ crisisSettings: prev }, k);
    const turnedOff = CRISIS_KINDS.filter((k) => wasOn(k) && !isCrisisEnabled(this, k));
    const chosen = this.getChosenCiv();

    if (turnedOff.includes('raids') && this.pendingScoutAlert) {
      this.pendingScoutAlert = null;
      this.lastScoutResolvedTick = this.totalTicks;
    }
    if (turnedOff.includes('aiWars')) {
      endAiWarsOnPlayer(this);
    }
    if (turnedOff.includes('disasters')) {
      this.activeDisaster = null;
      for (let y = 0; y < this.tiles.length; y++) {
        const row = this.tiles[y];
        for (let x = 0; x < row.length; x++) {
          if (row[x].plagueTimer > 0 || (row[x].floodTimer ?? 0) > 0) {
            row[x].plagueTimer = 0;
            row[x].floodTimer = 0;
            this.markTileDirty(x, y);
          }
        }
      }
      stepSeaLevelTick(this, false);
      if (this.pendingDilemmas.some((d) => d.isCrisis)) {
        this.pendingDilemmas = this.pendingDilemmas.filter((d) => !d.isCrisis);
        this.activeDilemma = this.pendingDilemmas[0] ?? null;
      }
    }
    // [feat-budget-emergency]
    // Live blackouts, floods and medical calls stand down with their switch (blackouts also need the power grid on).
    if (turnedOff.includes('disasters')) standDownCivicHazards(this, ['blackout', 'flood', 'medical']);
    else if (turnedOff.includes('powerGrid')) standDownCivicHazards(this, ['blackout']);
    // [/feat-budget-emergency]
    // The climate panel says whether the sea can flood anything, so it has to hear that disasters are back.
    if (!wasOn('disasters') && isCrisisEnabled(this, 'disasters')) stepSeaLevelTick(this, false);

    const changed = CRISIS_KINDS.some((k) => wasOn(k) !== isCrisisEnabled(this, k));
    if (changed) {
      evaluateCitySystems(this, { reuseBorders: true });
      this.worldTension = evaluateWorldTension(this);
      const offCount = CRISIS_KINDS.filter((k) => !isCrisisEnabled(this, k)).length;
      this.addChronicle(
        offCount === CRISIS_KINDS.length
          ? '🌿 Crises off — relaxed mode: no blackouts, stockouts, raids, AI wars on you or disasters (plague, blight, floods).'
          : offCount > 0
            ? `🌿 Crisis settings updated: ${offCount} of ${CRISIS_KINDS.length} crisis types are off.`
            : '⚠️ All crises are back on.',
        'info',
        chosen?.capital ?? undefined
      );
      this.newsFeed = generateCityHeadlines(this);
      this.markAllRenderDirty();
    }
    return this.getCrisisSettings();
  }

  public hasRealmStructure(civId: number, structures: readonly StructureType[]): boolean {
    if (this.infiniteMana) return true;
    for (let y = 0; y < MAP_SIZE; y++) {
      const row = this.tiles[y];
      for (let x = 0; x < MAP_SIZE; x++) {
        const t = row[x];
        if (t.ownerCivId === civId && t.buildProgress >= 100 && structures.includes(t.structure)) {
          return true;
        }
      }
    }
    return false;
  }

  public isMusterRoleUnlocked(civId: number, role: MusterRoleChoice): { unlocked: boolean; reason: string } {
    const def = MUSTER_ROLE_DEFS[role];
    if (!def.requiresStructure || def.requiresStructure.length === 0 || this.infiniteMana) {
      return { unlocked: true, reason: def.summary };
    }
    const ok = this.hasRealmStructure(civId, def.requiresStructure);
    if (ok) return { unlocked: true, reason: def.summary };
    const reqNames = def.requiresStructure.map((st) => STRUCTURE_DEFS[st].label).join(' or ');
    return { unlocked: false, reason: `Requires completed ${reqNames} in your realm.` };
  }

  public setTaxRate(civId: number, rate: number): number {
    const c = this.getCiv(civId);
    if (!c) return 9;
    const cappedRate =
      c.concessionTaxCap && c.concessionTaxCap.remainingTicks > 0
        ? Math.min(rate, c.concessionTaxCap.maxRate)
        : rate;
    applyFlatTaxRate(c, cappedRate); // also moves a split R/C/I policy, which is what income reads once it exists
    evaluateCitySystems(this, { reuseBorders: true });
    return c.taxRate;
  }

  public toggleOrdinance(civId: number, id: CityOrdinanceId, skipEval = false): boolean {
    const c = this.getCiv(civId);
    if (!c) return false;
    if (!c.ordinances) c.ordinances = createDefaultOrdinances();
    if (id === 'clean_air' && c.ordinances.clean_air && (c.concessionCleanAirLockTicks ?? 0) > 0) {
      this.addChronicle(
        `🌿 Clean Air Control is locked by coalition concession (${c.concessionCleanAirLockTicks} ticks remaining).`,
        'warn',
        c.capital ?? undefined
      );
      return true;
    }
    c.ordinances[id] = !c.ordinances[id];
    const state = c.ordinances[id] ? 'enacted' : 'repealed';
    this.addChronicle(
      `${c.name} ${state} ${ORDINANCE_DEFS[id].label}.`,
      c.ordinances[id] ? 'good' : 'info',
      c.capital ?? undefined
    );
    if (civId === this.chosenCivId) this.noteYearEvent('ordinance', `${c.ordinances[id] ? 'Enacted' : 'Repealed'}: ${ORDINANCE_DEFS[id].label}`);
    if (!skipEval) evaluateCitySystems(this, { reuseBorders: true });
    return c.ordinances[id];
  }

  public setDepartmentBudget(civId: number, dept: DepartmentBudgetId, pct: number): number {
    const c = this.getCiv(civId);
    if (!c) return 100;
    if (!c.budget) c.budget = createDefaultBudget();
    const clamped = Math.max(50, Math.min(150, Math.round(pct / 5) * 5));
    c.budget[dept] = clamped;
    evaluateCitySystems(this, { reuseBorders: true });
    return clamped;
  }

  public toggleTileHistoric(x: number, y: number): boolean | null {
    if (!inBounds(x, y)) return null;
    const t = this.tiles[y][x];
    if (
      t.structure === 'none' ||
      t.structure === 'ruins' ||
      t.structure === 'road' ||
      t.structure === 'bridge' ||
      t.structure === 'rail_track' ||
      t.structure === 'rail_bridge' ||
      t.structure === 'pedestrian_street' ||
      t.structure === 'quay' ||
      t.structure === 'wall' ||
      t.structure === 'gate' ||
      t.structure === 'sea_fort' ||
      t.structure === 'aqueduct' ||
      t.structure === 'canal' ||
      t.structure === 'drawbridge'
    ) {
      return null;
    }
    const ox = t.multiTileOrigin ? t.multiTileOrigin.x : x;
    const oy = t.multiTileOrigin ? t.multiTileOrigin.y : y;
    const { w: mw, h: mh } = getMultiTileSize(t);
    const scope: number[] = [];
    let nearElRail = false;
    for (let dy = 0; dy < mh; dy++) {
      for (let dx = 0; dx < mw; dx++) {
        const sx = ox + dx;
        const sy = oy + dy;
        if (!inBounds(sx, sy)) continue;
        if (touchesElRail(this.tiles, sx, sy)) nearElRail = true;
        scope.push(sy * MAP_SIZE + sx);
      }
    }
    const histCap = captureForEdit(this, nearElRail ? undefined : scope);
    const nextVal = !Boolean(this.tiles[oy]?.[ox]?.historic ?? t.historic);
    if (!nextVal && this.tiles[oy]?.[ox]?.structure === 'cemetery' && this.tiles[oy]?.[ox]?.cemeteryConsecrated) {
      return true;
    }
    for (let dy = 0; dy < mh; dy++) {
      for (let dx = 0; dx < mw; dx++) {
        const cell = this.tiles[oy + dy]?.[ox + dx];
        if (cell) {
          cell.historic = nextVal;
          this.markTileDirty(ox + dx, oy + dy);
        }
      }
    }
    evaluateCitySystems(this, { reuseBorders: true });
    this.pushEditHistory('Historic Lock', histCap);
    return nextVal;
  }

  public toggleCemeteryTransfer(x: number, y: number): { ok: boolean; transferring: boolean; message: string } {
    if (!inBounds(x, y)) return { ok: false, transferring: false, message: 'Out of bounds.' };
    const chosen = this.getChosenCiv();
    const res = toggleCemeteryTransferOnTile(this, chosen, x, y);
    if (res.ok) {
      const clicked = this.tiles[y][x];
      const ox = clicked.multiTileOrigin ? clicked.multiTileOrigin.x : x;
      const oy = clicked.multiTileOrigin ? clicked.multiTileOrigin.y : y;
      this.markTileDirty(ox, oy);
      this.markTileDirty(x, y);
      evaluateCitySystems(this, { reuseBorders: true });
      this.addChronicle(`🪦 ${res.message}`, 'info', { x: ox, y: oy });
    }
    return res;
  }

  public consecrateCemeteryMemorial(x: number, y: number): { ok: boolean; message: string } {
    if (!inBounds(x, y)) return { ok: false, message: 'Out of bounds.' };
    const chosen = this.getChosenCiv();
    const t = this.tiles[y][x];
    const ox = t.multiTileOrigin ? t.multiTileOrigin.x : x;
    const oy = t.multiTileOrigin ? t.multiTileOrigin.y : y;
    const { w: mw, h: mh } = getMultiTileSize(t);
    const scope: number[] = [];
    for (let dy = 0; dy < mh; dy++) {
      for (let dx = 0; dx < mw; dx++) {
        if (inBounds(ox + dx, oy + dy)) scope.push((oy + dy) * MAP_SIZE + (ox + dx));
      }
    }
    const histCap = captureForEdit(this, scope);
    const res = consecrateCemeteryOnTile(this, chosen, x, y);
    if (res.ok) {
      this.pushEditHistory('Consecrate Historic Memorial Park', histCap);
      evaluateCitySystems(this, { reuseBorders: true });
      this.addChronicle(`🏛️ ${res.message}`, 'good', { x: ox, y: oy });
    }
    return res;
  }

  /**
   * Rerolls (or sets) the architecture of the finished building at (x, y), the Living Inspector's Reroll / Pick.
   * `seed` undefined cycles to the next roll, 0 restores the original design. Costs `LOT_DESIGN_COST` gold unless
   * the player has Infinite Mana; refused on a lot the Mayor does not own, one still under construction, roads,
   * and when the Mayor cannot pay. Saved with the tile, undoable.
   */
  /** The finished building at (x, y) whose look the player may change, with the lot's origin tile. */
  private redesignableLot(x: number, y: number): { ox: number; oy: number; origin: Tile } | { reason: string } {
    const t = this.tiles[y]?.[x];
    const chosen = this.getChosenCiv();
    if (!t || t.ownerCivId !== chosen.id) return { reason: 'That lot is not yours.' };
    if (NON_REDESIGNABLE_STRUCTURES.has(t.structure) || t.buildProgress < 100) {
      return { reason: 'Only a finished building can change its look.' };
    }
    const ox = t.multiTileOrigin ? t.multiTileOrigin.x : x;
    const oy = t.multiTileOrigin ? t.multiTileOrigin.y : y;
    const origin = this.tiles[oy]?.[ox];
    if (!origin) return { reason: 'That lot is not yours.' };
    return { ox, oy, origin };
  }

  private markLotDirty(ox: number, oy: number, origin: Tile): void {
    const { w: mw, h: mh } = getMultiTileSize(origin);
    for (let dy = 0; dy < mh; dy++) for (let dx = 0; dx < mw; dx++) this.markTileDirty(ox + dx, oy + dy);
  }

  public setLotDesignSeed(x: number, y: number, seed?: number): { ok: boolean; seed: number; reason?: string } {
    const lot = this.redesignableLot(x, y);
    if ('reason' in lot) return { ok: false, seed: 0, reason: lot.reason };
    if (seed !== undefined && !Number.isFinite(seed)) {
      return { ok: false, seed: 0, reason: 'Invalid architecture selection.' };
    }
    const { ox, oy, origin } = lot;
    const chosen = this.getChosenCiv();
    const cur = savedDesignSeed(origin);
    const next = seed === undefined ? (cur >= MAX_DESIGN_SEED ? 0 : cur + 1) : Math.max(0, Math.min(MAX_DESIGN_SEED, Math.floor(seed)));
    if (next !== cur && !this.infiniteMana && chosen.gold < LOT_DESIGN_COST) {
      return { ok: false, seed: cur, reason: `Redesigning a building costs ${LOT_DESIGN_COST} gold.` };
    }
    // Deciding on a look ends the trying-on of it.
    if (this.lotPreview?.x === ox && this.lotPreview.y === oy) this.endLotPreview();
    if (next === cur) return { ok: true, seed: cur };
    const { w: mw, h: mh } = getMultiTileSize(origin);
    const scope: number[] = [];
    for (let dy = 0; dy < mh; dy++) for (let dx = 0; dx < mw; dx++) if (inBounds(ox + dx, oy + dy)) scope.push((oy + dy) * MAP_SIZE + ox + dx);
    const cap = captureForEdit(this, scope);
    if (!this.infiniteMana) chosen.gold -= LOT_DESIGN_COST;
    origin.designSeed = next > 0 ? next : undefined;
    origin.designSeedSt = next > 0 ? origin.structure : undefined;
    this.markLotDirty(ox, oy, origin);
    this.pushEditHistory('Architecture', cap);
    return { ok: true, seed: next };
  }

  /**
   * Draws the lot at (x, y) with another design without paying, saving or adding an undo step. `null` puts the saved
   * look back. One lot is tried on at a time.
   */
  public previewLotDesign(x: number, y: number, seed: number | null): { ok: boolean; reason?: string } {
    if (seed === null) {
      this.endLotPreview();
      return { ok: true };
    }
    const lot = this.redesignableLot(x, y);
    if ('reason' in lot) return { ok: false, reason: lot.reason };
    if (!Number.isFinite(seed)) return { ok: false, reason: 'Invalid architecture selection.' };
    const { ox, oy, origin } = lot;
    if (this.lotPreview && (this.lotPreview.x !== ox || this.lotPreview.y !== oy)) this.endLotPreview();
    origin.previewSeed = Math.max(0, Math.min(MAX_DESIGN_SEED, Math.floor(seed)));
    this.lotPreview = { x: ox, y: oy, structure: origin.structure };
    this.markLotDirty(ox, oy, origin);
    return { ok: true };
  }

  /** The lot being tried on, or null. A lot that was demolished or rebuilt since ends its own preview here. */
  public activeLotPreview(): { x: number; y: number } | null {
    const p = this.lotPreview;
    if (!p) return null;
    const t = this.tiles[p.y]?.[p.x];
    if (!t || t.previewSeed === undefined || t.structure !== p.structure) {
      this.endLotPreview();
      return null;
    }
    return { x: p.x, y: p.y };
  }

  private endLotPreview(): void {
    const p = this.lotPreview;
    if (!p) return;
    this.lotPreview = null;
    const t = this.tiles[p.y]?.[p.x];
    if (!t || t.previewSeed === undefined) return;
    t.previewSeed = undefined;
    this.markLotDirty(p.x, p.y, t);
  }

  public createDistrict(civId = this.chosenCivId, customName?: string): CityDistrict {
    const civ = this.getCiv(civId) ?? this.getChosenCiv();
    const existingForCiv = this.districts.filter((d) => d.civId === civ.id);
    const created: CityDistrict = {
      id: this.nextId(),
      civId: civ.id,
      name: customName?.trim() || generateDistrictName(civ, existingForCiv.length),
      color: DISTRICT_PALETTE[this.districts.length % DISTRICT_PALETTE.length],
      specialization: 'general',
      policies: createDefaultDistrictPolicies(),
    };
    this.districts.push(created);
    this.activeDistrictId = created.id;
    return created;
  }

  public selectActiveDistrict(districtId: number | null): void {
    if (districtId === null) {
      this.activeDistrictId = null;
      return;
    }
    const found = this.districts.find((d) => d.id === districtId);
    if (found) this.activeDistrictId = found.id;
  }

  public renameDistrict(districtId: number, name: string): boolean {
    const d = this.districts.find((dist) => dist.id === districtId);
    // [feat-district-identity] one cleaning rule for every rename box; a typed name is remembered as custom (saved)
    const cleaned = cleanDistrictName(name);
    if (!d || !cleaned) return false;
    d.name = cleaned;
    d.customName = true;
    // [/feat-district-identity]
    return true;
  }

  public setDistrictSpecialization(districtId: number, spec: DistrictSpecialization): boolean {
    const d = this.districts.find((dist) => dist.id === districtId);
    if (!d) return false;
    // [feat-district-identity] the newer specialties have a plain-language requirement (age, water nearby)
    if (districtSpecBlocker(this, d, this.getCiv(d.civId), spec) !== null) return false;
    // [/feat-district-identity]
    d.specialization = spec;
    this.addChronicle(`${d.name} adopted ${DISTRICT_SPEC_DEFS[spec].label} specialization.`, 'info');
    this.markAllRenderDirty(); // [feat-district-identity] street props follow the specialty
    evaluateCitySystems(this, { reuseBorders: true });
    return true;
  }

  public setDistrictTheme(districtId: number, theme: DistrictArchTheme): boolean {
    const d = this.districts.find((dist) => dist.id === districtId);
    if (!d) return false;
    d.archTheme = theme;
    const label = DISTRICT_THEME_DEFS[theme]?.label ?? theme;
    this.addChronicle(`${d.name} adopted ${label} architectural style.`, 'info');
    this.markAllRenderDirty();
    return true;
  }

  public setDistrictCongestionTier(districtId: number, tier: CongestionPricingTier): boolean {
    const d = this.districts.find((dist) => dist.id === districtId);
    const def = CONGESTION_TIER_DEFS[tier];
    if (!d || !def) return false;
    d.congestionTier = tier;
    this.addChronicle(
      tier === 'off'
        ? `${d.name} lifted its congestion pricing cordon.`
        : `${d.name} enacted ${def.label} congestion pricing.`,
      'info'
    );
    evaluateCitySystems(this, { reuseBorders: true });
    return true;
  }

  public toggleRushHourSurgeTolls(civId = this.chosenCivId): boolean {
    const civ = this.getCiv(civId);
    if (!civ) return false;
    civ.rushHourSurgeTolls = !civ.rushHourSurgeTolls;
    this.addChronicle(
      `${civ.name} ${civ.rushHourSurgeTolls ? 'enabled' : 'disabled'} Rush-Hour Surge Tolls (1.75× peak / 0.85× night).`,
      'info'
    );
    evaluateCitySystems(this, { reuseBorders: true });
    return civ.rushHourSurgeTolls;
  }

  public setGridPriorityMode(mode: GridPriorityMode, civId = this.chosenCivId): boolean {
    const civ = this.getCiv(civId);
    if (!civ || !isValidGridPriorityMode(mode)) return false;
    civ.gridPriorityMode = mode;
    const def = GRID_PRIORITY_DEFS[mode];
    this.addChronicle(
      `${civ.name} set utility grid policy to ${def.label}.`,
      mode === 'emergency_peaking' ? 'warn' : 'info',
      civ.capital ?? undefined
    );
    evaluateCitySystems(this, { reuseBorders: true });
    return true;
  }

  public setBrushSize(size: 1 | 3 | 5): void {
    this.terraformBrushRadius = size === 1 ? 0 : size === 3 ? 1 : 2;
  }

  public getBrushSize(): 1 | 3 | 5 {
    return this.terraformBrushRadius === 0 ? 1 : this.terraformBrushRadius === 1 ? 3 : 5;
  }

  public acceptDeal(dealId: BusinessDealId): boolean {
    const ok = acceptBusinessDeal(this, dealId);
    if (ok) evaluateCitySystems(this, { reuseBorders: true });
    return ok;
  }

  public cancelDeal(dealId: BusinessDealId): boolean {
    const ok = cancelBusinessDeal(this, dealId);
    if (ok) evaluateCitySystems(this, { reuseBorders: true });
    return ok;
  }

  public declinePetition(): void {
    this.pendingPetition = null;
  }

  /** Accept the pending peace offer from an AI at war with you (it pays its indemnity; a truce follows). */
  public acceptPeaceOffer(): boolean {
    return acceptPeaceOffer(this);
  }

  /** Refuse the pending peace offer: the war goes on and the AI waits before asking again. */
  public refusePeaceOffer(): boolean {
    return refusePeaceOffer(this);
  }

  public campaignInfo(civId: number) {
    return getAiCampaignInfo(this, civId);
  }

  public issueMunicipalBond(tier: MunicipalBond['tier']): { ok: boolean; bond?: MunicipalBond; reason?: string } {
    const sys = evaluateCitySystems(this, { reuseBorders: true }).get(this.chosenCivId);
    return issueBond(this, tier, sys);
  }

  public retireMunicipalBond(bondId: string): { ok: boolean; reason?: string } {
    return payoffBond(this, bondId);
  }

  public refinanceMunicipalBond(bondId: string): {
    ok: boolean;
    newRatePct?: number;
    closingFeeGold?: number;
    savingsPerTick?: number;
    reason?: string;
  } {
    const sys = evaluateCitySystems(this, { reuseBorders: true, reuseSupplyChain: true }).get(
      this.chosenCivId
    );
    return refinanceBond(this, bondId, sys);
  }

  // [feat-budget-emergency]
  /** Sets one service's funding slider (0..150 %, sim/budget.ts) and re-evaluates the city so reach changes at once. */
  public setServiceFunding(id: ServiceFundingId, pct: number, civId = this.chosenCivId): number {
    const civ = this.getCiv(civId);
    if (!civ) return 100;
    if (!civ.serviceFunding) civ.serviceFunding = createDefaultServiceFunding();
    const v = normalizeFundingPct(pct);
    civ.serviceFunding[id] = v;
    evaluateCitySystems(this, { reuseBorders: true, reuseSupplyChain: true });
    return v;
  }

  /** Lets the city market buy the wood, stone and food the player's city is short of, or stops it (sim/cityMarket.ts). */
  public setMarketBuying(on: boolean): boolean {
    const civ = this.getChosenCiv();
    if (!civ) return false;
    civ.cityMarket ??= createCityMarket(this.totalTicks);
    civ.cityMarket.buys = on;
    return on;
  }

  /** Issues a named Megaproject Bond for the chosen civ (credit floor and debt cap apply; sim/finance.ts). */
  public issueMegaprojectBond(project: MegaprojectBondProjectId): { ok: boolean; bond?: MunicipalBond; reason?: string } {
    const sys = evaluateCitySystems(this, { reuseBorders: true }).get(this.chosenCivId);
    return issueMegaprojectBond(this, project, sys);
  }

  /** Monthly income / expense projection for the budget panel. */
  public budgetProjection(civId = this.chosenCivId): BudgetProjection | null {
    const civ = this.getCiv(civId);
    if (!civ) return null;
    return computeBudgetProjection(this, civ, getLatestCitySystemsReport(this, civ.id));
  }
  // [/feat-budget-emergency]

  public setTaxPolicy(partial: Partial<TaxPolicy>, civId = this.chosenCivId): TaxPolicy {
    const civ = this.getCiv(civId) ?? this.getChosenCiv();
    const cur = normalizeTaxPolicy(civ.taxPolicy, civ.taxRate ?? 9);
    let next = normalizeTaxPolicy({ ...cur, ...partial }, civ.taxRate ?? 9);
    if (civ.concessionTaxCap && civ.concessionTaxCap.remainingTicks > 0) {
      const cap = civ.concessionTaxCap.maxRate;
      next = normalizeTaxPolicy(
        {
          ...next,
          residentialTaxPct: Math.min(cap, next.residentialTaxPct),
          commercialTaxPct: Math.min(cap, next.commercialTaxPct),
          industrialTaxPct: Math.min(cap, next.industrialTaxPct),
        },
        civ.taxRate ?? 9
      );
    }
    civ.taxPolicy = next;
    const synced = syncEffectiveTaxRate(civ);
    evaluateCitySystems(this, { reuseBorders: true, reuseSupplyChain: true });
    return synced;
  }

  public depositToReserve(
    amount: number,
    civId = this.chosenCivId
  ): { ok: boolean; balance: number; reason?: string } {
    return depositReserveFund(this, amount, civId);
  }

  public withdrawFromReserve(
    amount: number,
    civId = this.chosenCivId
  ): { ok: boolean; balance: number; reason?: string } {
    return withdrawReserveFund(this, amount, civId);
  }

  public setEmergencyResponseMode(
    mode: EmergencyResponseMode,
    civId = this.chosenCivId
  ): boolean {
    const civ = this.getCiv(civId);
    if (!civ || !isValidEmergencyResponseMode(mode)) return false;
    civ.emergencyMode = mode;
    const def = EMERGENCY_MODE_DEFS[mode];
    this.addChronicle(
      `${civ.name} set emergency response to ${def.label}.`,
      mode === 'standby' ? 'info' : 'warn',
      civ.capital ?? undefined
    );
    evaluateCitySystems(this, { reuseBorders: true, reuseSupplyChain: true });
    return true;
  }

  public triggerDistrictRenewal(
    districtId: number,
    civId = this.chosenCivId
  ): { ok: boolean; clearedTiles: number; goldCost: number; reason?: string } {
    const res = triggerDistrictRenewalGrant(this, districtId, civId);
    if (res.ok) {
      evaluateCitySystems(this, { reuseBorders: true, reuseSupplyChain: true });
    }
    return res;
  }

  public dispatchEnvoyMission(
    targetCivId: number,
    mission: EnvoyMissionKind,
    actorCivId = this.chosenCivId
  ) {
    return executeEnvoyMission(this, targetCivId, mission, actorCivId);
  }

  public setResourceTradePolicy(
    resource: 'coal' | 'oil',
    policy: ResourceTradePolicy,
    civId = this.chosenCivId
  ): boolean {
    if (policy !== 'export' && policy !== 'balanced' && policy !== 'reserve') return false;
    const civ = this.getCiv(civId);
    if (!civ) return false;
    if (resource === 'coal') civ.coalTradePolicy = policy;
    else civ.oilTradePolicy = policy;
    this.addChronicle(
      `📦 ${civ.name} set ${resource === 'coal' ? 'Coal' : 'Oil'} trade policy to ${policy.toUpperCase()}.`,
      'info',
      civ.capital ?? undefined
    );
    // The supply panel's advice must be true at once, paused or not
    evaluateCitySystems(this, { reuseBorders: true, reuseSupplyChain: true });
    return true;
  }

  public setAutoImportFuel(enabled: boolean, civId = this.chosenCivId): boolean {
    const civ = this.getCiv(civId);
    if (!civ) return false;
    civ.autoImportFuel = enabled;
    this.addChronicle(
      `⚓ ${civ.name} ${enabled ? 'enabled' : 'paused'} automatic dry-seam fuel imports.`,
      'info',
      civ.capital ?? undefined
    );
    evaluateCitySystems(this, { reuseBorders: true, reuseSupplyChain: true });
    return true;
  }

  /** The supply panel's port import switch. Re-evaluates the city, so the panel's advice is true at once. */
  public setPortImport(channel: PortImportChannel, enabled: boolean, civId = this.chosenCivId): boolean {
    const civ = this.getCiv(civId);
    if (!civ) return false;
    setPortImportEnabled(civ, channel, enabled);
    evaluateCitySystems(this, { reuseBorders: true, reuseSupplyChain: true });
    return true;
  }

  public setAutoBalanceTransitSeasonal(enabled: boolean, civId = this.chosenCivId): boolean {
    const civ = this.getCiv(civId);
    if (!civ) return false;
    civ.autoBalanceTransitSeasonal = enabled;
    if (enabled) {
      civ.lastSeasonalAutoBalanceSeason = undefined;
    }
    this.addChronicle(
      `⚖️ ${civ.name} ${enabled ? 'enabled' : 'disabled'} automatic seasonal transit rebalancing.`,
      'info',
      civ.capital ?? undefined
    );
    evaluateCitySystems(this, { reuseBorders: true, reuseSupplyChain: true });
    return true;
  }

  public stageDisasterRebuild(civId = this.chosenCivId) {
    return stageDisasterRebuildIntoDraftPlan(this, civId);
  }

  public deployTemporaryRelief(
    kind: import('../types.ts').TemporaryReliefKind,
    coord?: Coord,
    civId = this.chosenCivId
  ) {
    const res = deployReliefOnCtx(this, kind, coord, civId);
    if (res.ok) {
      evaluateCitySystems(this, { reuseBorders: true, reuseSupplyChain: true });
    }
    return res;
  }

  public standDownTemporaryRelief(deploymentId: number): boolean {
    const ok = standDownReliefOnCtx(this, deploymentId);
    if (ok) {
      evaluateCitySystems(this, { reuseBorders: true, reuseSupplyChain: true });
    }
    return ok;
  }

  public getActiveReliefSites(civId = this.chosenCivId) {
    return activeReliefSitesForCiv(this, civId);
  }

  public toggleRivalSanction(
    targetCivId: number,
    actorCivId = this.chosenCivId
  ): { ok: boolean; sanctionActive: boolean; reason?: string } {
    const res = toggleTradeSanction(this, targetCivId, actorCivId);
    if (res.ok) {
      this.worldTension = evaluateWorldTension(this);
      this.rebuildTradeRoutes(false);
      this.newsFeed = generateCityHeadlines(this);
    }
    return res;
  }

  public toggleClimateAccord(
    targetCivId: number,
    actorCivId = this.chosenCivId
  ): { ok: boolean; active: boolean; message: string } {
    const refusal = climateAccordRefusal(this, actorCivId, targetCivId);
    if (refusal) return { ok: false, active: false, message: refusal };
    const res = toggleClimateAccordBetween(this, actorCivId, targetCivId);
    if (res.ok) {
      withdrawStaleClimateOffers(this);
      stepSeaLevelTick(this, false);
      this.rebuildTradeRoutes(false);
      this.newsFeed = generateCityHeadlines(this);
    }
    return res;
  }

  public toggleCarbonTariff(
    targetCivId: number,
    actorCivId = this.chosenCivId
  ): { ok: boolean; active: boolean; message: string } {
    const res = toggleCarbonTariffBetween(this, actorCivId, targetCivId);
    if (res.ok) {
      this.rebuildTradeRoutes(false);
      this.newsFeed = generateCityHeadlines(this);
    }
    return res;
  }

  public togglePlayerTradeEmbargo(
    targetCivId: number,
    actorCivId = this.chosenCivId
  ): { ok: boolean; active: boolean; message: string } {
    const res = togglePlayerTradeEmbargo(this, targetCivId, actorCivId);
    if (res.ok) {
      this.rebuildTradeRoutes(false);
      this.newsFeed = generateCityHeadlines(this);
    }
    return { ok: res.ok, active: res.embargoActive, message: res.message };
  }

  public launchTourismRivalryCampaign(
    targetCivId: number,
    actorCivId = this.chosenCivId
  ): { ok: boolean; message: string } {
    const res = launchTourismRivalryCampaign(this, targetCivId, actorCivId);
    if (res.ok) {
      this.newsFeed = generateCityHeadlines(this);
    }
    return res;
  }

  public launchCivicSpectacle(
    kind: CivicSpectacleKind
  ): { ok: boolean; message: string } {
    const res = launchCivicSpectacle(this, kind);
    if (res.ok) {
      this.newsFeed = generateCityHeadlines(this);
    }
    return res;
  }

  public investCivicSpectacle(
    mode: 'gold' | 'faith'
  ): { ok: boolean; message: string } {
    const res = investCivicSpectacle(this, mode);
    if (res.ok) {
      this.newsFeed = generateCityHeadlines(this);
    }
    return res;
  }

  public assignColonyCharter(
    key: string,
    kind: ColonyCharterKind,
    civId = this.chosenCivId
  ): { ok: boolean; reason?: string } {
    return setColonyCharter(this, key, kind, civId);
  }

  public getManageableColonies(civId = this.chosenCivId): ColonyCharterAssignment[] {
    const civ = this.getCiv(civId);
    if (!civ) return [];
    return listManageableColonies(this, civ);
  }

  public startScenario(scenarioId: ScenarioId): ActiveScenarioState {
    this.finishWorldTick(); // never record or edit a world whose macro tick is half done
    const def = SCENARIO_DEFS[scenarioId];
    if (!def) return this.activeScenario as ActiveScenarioState;
    const fresh = new WorldState(def.preset, def.seed);
    this.restoreFromSnapshot(fresh.toSnapshot(), true);
    // Scenarios run on the Classic 12-tick year whatever the player's Calendar Pace is, so seasons cycle the way they
    // did before calendar pacing and medals never depend on a stored preference.
    this.setYearLengthTicks(SCENARIO_YEAR_LENGTH_TICKS);
    // ...and on a 12-tick pace year, so their deadlines (written in pace years) keep their real-time length.
    this.setPaceYearTicks(SCENARIO_PACE_YEAR_TICKS);
    const sc = initScenarioOnWorld(this, scenarioId);
    recalculateTerritories(this);
    evaluateCitySystems(this);
    this.recalculatePopAndCap();
    this.syncMaxFaith();
    this.rebuildTradeRoutes();
    evaluateScenarioProgress(this);
    this.timelapseFrames = [captureTimelapseFrame(this)];
    stepSeaLevelTick(this, false);
    this.citizenFeed = generateCitizenFeed(this);
    this.markAllRenderDirty();
    return sc;
  }

  public callMayorConfidenceVote(
    civId = this.chosenCivId,
    concessionFactionId?: FactionId
  ): {
    ok: boolean;
    votePct: number;
    won: boolean;
    message: string;
  } {
    const civ = this.getCiv(civId);
    if (!civ || !civ.isAlive) {
      return { ok: false, votePct: 0, won: false, message: 'No active city found.' };
    }
    const res = executeConfidenceVoteWithConcession(this, civ, concessionFactionId);
    if (res.ok) {
      evaluateCitySystems(this, { reuseBorders: true });
      this.newsFeed = generateCityHeadlines(this);
      this.citizenFeed = generateCitizenFeed(this);
    }
    return res;
  }

  public selectMayorMandatePerk(perkId: MandatePerkId, civId = this.chosenCivId): boolean {
    const civ = this.getCiv(civId);
    if (!civ || !civ.isAlive || civ.mayorTermStatus !== 'mandate') return false;
    if (!(perkId in MANDATE_PERK_DEFS)) return false;
    const lockedUntil = civ.mayorMandatePerkLockedUntilYear ?? 0;
    if (civ.mayorMandatePerk === perkId && lockedUntil > this.paceYear) return true;
    const revisionCost = !this.infiniteMana && lockedUntil > this.paceYear && civ.mayorMandatePerk ? 60 : 0;
    if (revisionCost > 0) {
      if (civ.gold < revisionCost) {
        this.addChronicle(`Need ${revisionCost}🪙 to revise an active Mandate Charter mid-term.`, 'warn', civ.capital ?? undefined);
        return false;
      }
      civ.gold -= revisionCost;
    }
    applyMandatePerkChoice(civ, perkId, this.paceYear);
    // The perk is picked: the dialog's copy of the question closes, or it would be a second pick that skips the fee.
    if (civ.id === this.chosenCivId && this.pendingDilemmas.some((d) => d.kind === 'mandate_perk')) {
      for (const d of this.pendingDilemmas) {
        if (d.kind === 'mandate_perk' && !this.resolvedDilemmaIds.includes(d.id)) this.resolvedDilemmaIds.push(d.id);
      }
      this.pendingDilemmas = this.pendingDilemmas.filter((d) => d.kind !== 'mandate_perk');
      this.activeDilemma = this.pendingDilemmas[0] ?? null;
    }
    evaluateMayorApproval(this, civ, [], false);
    evaluateCitySystems(this, { reuseBorders: true });
    this.addChronicle(
      `🏛️ Mandate Perk activated: ${MANDATE_PERK_DEFS[perkId].label} (${MANDATE_PERK_DEFS[perkId].shortLabel})${revisionCost > 0 ? ` (-${revisionCost}🪙 charter fee)` : ''}.`,
      'good',
      civ.capital ?? undefined
    );
    return true;
  }

  public toggleDistrictPolicy(districtId: number, policy: keyof DistrictPolicies): boolean {
    const d = this.districts.find((dist) => dist.id === districtId);
    if (!d) return false;
    d.policies[policy] = !d.policies[policy];
    evaluateCitySystems(this, { reuseBorders: true });
    return d.policies[policy];
  }

  public setDiplomacy(civA: number, civB: number, relation: RelationState): void {
    const a = this.getCiv(civA);
    const b = this.getCiv(civB);
    if (!a || !b || civA === civB) return;
    a.relations[civB] = relation;
    b.relations[civA] = relation;
    const label =
      relation === 'war'
        ? 'declared war upon'
        : relation === 'alliance'
          ? 'sealed a Sacred Alliance with'
          : relation === 'trade'
            ? 'forged a trade pact with'
            : 'signed neutrality with';
    this.addChronicle(`${a.name} ${label} ${b.name}.`, relation === 'war' ? 'warn' : 'good');
    if (relation === 'war') {
      if (this.activeRegionalMegaproject) {
        pruneInvalidJointPacts(this, this.activeRegionalMegaproject);
      }
      this.transitLines = this.transitLines.filter((l) => {
        const fromOwner = this.tiles[l.from.y]?.[l.from.x]?.ownerCivId ?? l.civId;
        const toOwner = this.tiles[l.to.y]?.[l.to.x]?.ownerCivId ?? l.civId;
        return !((fromOwner === civA && toOwner === civB) || (fromOwner === civB && toOwner === civA));
      });
      this.transitLinesVersion++;
    }
    syncJointProjectsForRelationChange(this, civA, civB);
    evaluateCitySystems(this, { reuseBorders: true });
    this.rebuildTradeRoutes();
    this.evaluateVictories(true);
  }

  public boostRegionalBid(mode: 'gold' | 'faith' = 'gold'): { ok: boolean; message: string } {
    return boostActiveRegionalBid(this, this.chosenCivId, mode);
  }

  public chooseDisasterResponse(choice: DisasterResponseChoice): { ok: boolean; message: string } {
    return chooseTelegraphedDisasterResponse(this, choice);
  }

  public startTelegraphedDisaster(
    kind: TelegraphedDisasterKind,
    center?: Coord
  ): TelegraphedDisaster | null {
    return triggerTelegraphedDisaster(this, kind, center);
  }

  public launchRegionalMegaproject(kind: RegionalMegaprojectKind): { ok: boolean; message: string } {
    return startRegionalMegaproject(this, kind, this.chosenCivId);
  }

  public contributeToRegionalMegaproject(
    mode: 'gold' | 'materials' | 'lore' = 'gold'
  ): { ok: boolean; message: string } {
    return fundRegionalMegaproject(this, this.chosenCivId, mode);
  }

  public toggleJointMegaprojectPact(partnerCivId: number): { ok: boolean; message: string } {
    return switchJointMegaprojectPact(this, this.chosenCivId, partnerCivId);
  }

  public commitDraftPlan(): DraftCommitResult {
    return executeDraftPlanCommit(this, this.draftPlan);
  }

  public executeDiplomacyAction(
    targetCivId: number,
    action: 'alliance' | 'gift' | 'tribute' | 'vassalize' | 'annex_vassal' | 'envoy' | 'compact'
  ): { ok: boolean; message: string } {
    return executeDiplomacyActionInWorld(this, targetCivId, action);
  }

  public rebuildTradeRoutes(cacheCensus = false): StructureCensus {
    return rebuildTradeRoutesInWorld(this, cacheCensus);
  }

  public evaluateVictories(recordIfWon = false, census?: StructureCensus): VictoryProgress[] {
    return evaluateVictoriesInWorld(this, recordIfWon, census);
  }

  public addChronicle(
    text: string,
    severity: 'info' | 'good' | 'warn' | 'urgent' = 'info',
    focusTile?: Coord
  ): void {
    this.chronicle.unshift({
      id: this.chronicleIdCounter++,
      text,
      severity,
      focusTile,
    });
    if (this.chronicle.length > 28) {
      this.chronicle.length = 28;
    }
  }

  /**
   * Writes a chronicle line `delaySec` seconds from now, in order with any other waiting result. For a result the sim has
   * already decided but that the player should read when the shot that caused it lands (a wall breached by a shell).
   * `delaySec` of 0 or less writes it at once.
   */
  public addChronicleLater(
    delaySec: number,
    text: string,
    severity: 'info' | 'good' | 'warn' | 'urgent' = 'info',
    focusTile?: Coord
  ): void {
    if (!(delaySec > 0)) {
      this.addChronicle(text, severity, focusTile);
      return;
    }
    this.deferredResults.push({ delay: delaySec, run: () => this.addChronicle(text, severity, focusTile) });
  }

  /**
   * Runs `run` `delaySec` seconds from now, in order with the other waiting results. For a result of a shot that the sim
   * should only apply once the shot lands (a city taken by a shell). `delaySec` of 0 or less runs it at once. A save runs
   * whatever is still waiting first (`flushDeferredResults`), so nothing is ever lost.
   */
  public runLater(delaySec: number, run: () => void, opts?: { independent?: boolean }): void {
    if (!(delaySec > 0)) {
      run();
      return;
    }
    (opts?.independent ? this.deferredIndependent : this.deferredResults).push({ delay: delaySec, run });
  }

  /** Like `addFaith`, paid `delaySec` seconds from now (a capture's reward arrives when the shell lands). 0 or less pays at once. */
  public addFaithLater(delaySec: number, amount: number): void {
    if (!(delaySec > 0)) {
      this.addFaith(amount);
      return;
    }
    this.deferredResults.push({ delay: delaySec, run: () => this.addFaith(amount) });
  }

  /** Counts the waiting results down by `dt` seconds and delivers the ones that are due, oldest first. */
  public stepDeferredResults(dt: number): void {
    const q = this.deferredResults;
    const free = this.deferredIndependent;
    if (q.length === 0 && free.length === 0) return;
    for (const e of q) e.delay -= dt;
    // Due results go out in the order they were queued, even if a later one has a shorter wait left.
    while (q.length > 0 && q[0].delay <= 0) q.shift()!.run();
    // Independent results go out the step they are due, whatever is queued around them (oldest first).
    if (free.length > 0) {
      for (const e of free) e.delay -= dt;
      const due = free.filter((e) => e.delay <= 0);
      if (due.length > 0) {
        this.deferredIndependent = free.filter((e) => e.delay > 0);
        for (const e of due) e.run();
      }
    }
  }

  /** Delivers every waiting result now. A save does this first, so the faith a capture has earned is never lost. */
  public flushDeferredResults(): void {
    const q = this.deferredResults;
    while (q.length > 0) q.shift()!.run();
    const free = this.deferredIndependent;
    this.deferredIndependent = [];
    for (const e of free) e.run();
  }

  public syncMaxFaith(): number {
    this.maxFaith = computeMaxFaith(this);
    return this.maxFaith;
  }

  public addFaith(amount: number): void {
    if (!Number.isFinite(amount) || amount <= 0) return;
    // Passive regeneration stops at maxFaith and never clobbers soft-overflow Faith above maxFaith.
    if (this.faith >= this.maxFaith) return;
    this.faith = Math.min(this.maxFaith, this.faith + amount);
  }

  public grantFaithWithOverflow(amount: number, _reason?: string): FaithGrantResult {
    return grantFaithWithOverflowOnContext(this, amount);
  }

  public spendFaith(amount: number): boolean {
    if (this.infiniteMana || amount <= 0) return true;
    if (this.faith < amount) return false;
    this.faith -= amount;
    return true;
  }

  public spawnEffect(effect: Omit<VisualEffect, 'id'>): void {
    // 160 matches MAX_BATTLE_FX in render3d/fx/battleFxLogic.ts (sim code never imports the renderer)
    if (this.effects.length >= MAX_VISUAL_EFFECTS) this.effects.shift();
    this.effects.push({
      ...effect,
      id: this.nextId(),
    });
  }

  public spawnUnit(unit: Omit<UnitAgent, 'id'>): UnitAgent {
    const full: UnitAgent = { ...unit, id: this.nextId() };
    this.units.push(full);
    noteUnitSpawned(); // idle units re-scan for foes at once instead of waiting out a hold (units.ts)
    return full;
  }

  /**
   * Tells the renderers (and the caches keyed on `renderDirtyVersion`) that tile (x, y) changed. A tile already in
   * `dirtyTileCoords` is not pushed again, so repeated marks between two trims take one entry. Pass
   * `topology = false` for a change that cannot alter rail topology (power, shortage, bus-stop and tram flags): it
   * then skips the `railTopologyVersion` bump that reopens the el-rail ramp gate (elRailRamps.ts).
   */
  public markTileDirty(x: number, y: number, topology = true, kind: DirtyTileKind = 'full'): void {
    if (!inBounds(x, y)) return;
    this.renderDirtyVersion++;
    if (kind !== 'progress') this.structureDirtyVersion++;
    if (topology && kind !== 'progress') {
      const dt = this.tiles[y]?.[x];
      if (
        kind === 'road' ||
        kind === 'rail' ||
        !dt ||
        dt.elevation === 0 ||
        dt.elevatedDeck !== undefined ||
        dt.tunnelTube !== undefined ||
        dt.isTunnel === true ||
        dt.structure === 'road' ||
        dt.structure === 'bridge' ||
        dt.structure === 'drawbridge' ||
        dt.structure === 'roundabout' ||
        dt.structure === 'pedestrian_street' ||
        dt.structure === 'canal' ||
        dt.structure === 'canal_footbridge' ||
        dt.structure === 'rail_track' ||
        dt.structure === 'rail_bridge' ||
        dt.structure === 'rail_transfer_yard' ||
        dt.structure === 'train_station' ||
        dt.structure === 'none' ||
        dt.structure === 'ruins'
      ) {
        this.roadOrWaterDirtyVersion++;
      }
    }
    // [feat-terrain-combat] A changed tile can open or close a narrow pass: drop the cached scores around it. Progress
    // ticks and utility flags (power, shortage) never change the land or what armies can walk over.
    if (kind !== 'progress' && topology) invalidateChokepointTile(this, x, y);
    if (topology && kind !== 'progress' && touchesElRail(this.tiles, x, y)) this.railTopologyVersion++;
    const packed = y * MAP_SIZE + x;
    const kindCode =
      kind === 'progress' ? 2 : !topology && kind === 'full' ? 3 : kind === 'road' ? 0 : kind === 'rail' ? 1 : 2;
    let kinds = this.dirtyTileKind;
    if (!kinds) {
      kinds = new Uint8Array(MAP_SIZE * MAP_SIZE);
      kinds.fill(2);
      this.dirtyTileKind = kinds;
    }
    const list = this.dirtyTileCoords;
    const slots = (this.dirtyTileSlot ??= new Uint16Array(MAP_SIZE * MAP_SIZE));
    // O(1) duplicate check. The slot is only a hint: it counts only if that entry of the current list still holds
    // this tile, so trims, markAllRenderDirty, a restore or a replaced list never need to reset it.
    const slot = slots[packed];
    if (slot < list.length && list[slot] === packed) {
      // Upgrade monotonically: utility (3) -> road (0) -> rail (1) -> full (2); never downgrade full (2).
      const prev = kinds[packed];
      const rank = (k: number): number => (k === 3 ? 0 : k === 0 ? 1 : k === 1 ? 2 : 3);
      if (rank(kindCode) > rank(prev)) kinds[packed] = kindCode;
      return;
    }
    kinds[packed] = kindCode;
    if (list.length < 512) {
      slots[packed] = list.length;
      list.push(packed);
    } else {
      this.dirtyTileOverflow = true;
    }
  }

  public markAllRenderDirty(): void {
    invalidateChokepoints(this, 'all'); // [feat-terrain-combat] a bulk terraform or load can reshape any pass
    this.renderDirtyVersion++;
    this.structureDirtyVersion++;
    this.renderFullDirtyVersion++;
    // Skip one stream position so every reader, wherever it was, sees that it missed something and redraws in full.
    this.dirtyTileSeqBase += this.dirtyTileCoords.length + 1;
    if (this.dirtyTileKind) {
      for (let i = 0; i < this.dirtyTileCoords.length; i++) {
        this.dirtyTileKind[this.dirtyTileCoords[i]] = 2;
      }
    }
    this.dirtyTileCoords = [];
    this.dirtyTileOverflow = false;
  }

  /**
   * Called by the active renderer once it has read every entry of `dirtyTileCoords` (see there). Empties the list
   * and moves `dirtyTileSeqBase` past it, so the list never fills up while the renderer keeps pace. After an
   * overflow one extra position is skipped, so a renderer that was not reading sees it missed the dropped entries.
   */
  public trimRenderDirtyTiles(): void {
    if (this.dirtyTileCoords.length === 0 && !this.dirtyTileOverflow) return;
    if (this.dirtyTileKind) {
      for (let i = 0; i < this.dirtyTileCoords.length; i++) {
        this.dirtyTileKind[this.dirtyTileCoords[i]] = 2;
      }
    }
    this.dirtyTileSeqBase += this.dirtyTileCoords.length + (this.dirtyTileOverflow ? 1 : 0);
    this.dirtyTileCoords = [];
    this.dirtyTileOverflow = false;
  }

  /**
   * The single "can the Demolish tool clear this tile" rule, shared by the preview count and the apply loop.
   * Keeps the last Town Hall, and leaves structures that belong to another civ alone.
   * When `undergroundOnly` is set (Underground X-Ray mode), ONLY matching underground layers are clearable and
   * surface buildings, roads, zones, elevated decks, and trees are strictly protected.
   */
  private makeSmiteClearPredicate(
    chosenId: number,
    undergroundOnly?: UndergroundClearMask
  ): (t: Tile | undefined) => boolean {
    if (undergroundOnly) {
      return (t) => {
        if (!t) return false;
        if (t.ownerCivId !== null && t.ownerCivId !== chosenId) return false;
        if (
          undergroundOnly.subway &&
          (t.subwayTunnel || t.hasSubwayStation || t.structure === 'metro_station')
        ) {
          return true;
        }
        if (undergroundOnly.tunnels && (t.tunnelTube || t.isTunnel)) return true;
        if (undergroundOnly.water && t.waterPipe) return true;
        return false;
      };
    }
    return (t) => {
      if (!t) return false;
      if (t.structure !== 'none') {
        if (t.ownerCivId !== null && t.ownerCivId !== chosenId) return false;
        // Only the raised deck or Big Dig park cap comes down on this click, so the structure/road beneath stays
        if (isViaductOverhead(t, this.tiles) || isHsrDeck(t) || isHighwayOverpass(t) || (t.sunkenHighway && Boolean(t.parkCapStyle))) return true;
        if (cemeteryKeepReason(this.tiles, t)) return false;
        if (t.structure === 'town_hall' && t.ownerCivId === chosenId) {
          // Counted fresh each time: a drag that clears one hall must not then clear the last.
          let ownHalls = 0;
          for (const row of this.tiles) {
            for (const cell of row) {
              if (cell.ownerCivId === chosenId && cell.structure === 'town_hall') ownHalls++;
            }
          }
          if (ownHalls <= 1) return false;
        }
        return true;
      }
      return Boolean(
        t.elevatedDeck ||
          t.tunnelTube ||
          t.isTunnel ||
          t.zone !== 'none' ||
          t.terrain === 'forest' ||
          t.waterPipe ||
          t.subwayTunnel
      );
    };
  }

  /** Demolishing one lane of a 2-wide elevated highway takes the partner lane too: no orphan half-deck is left. */
  private removePartnerLane(
    c: Coord,
    lane: NonNullable<Tile['elevatedDeck']>,
    deckTaken: Map<Tile, boolean>,
    isClearable: (t: Tile) => boolean
  ): void {
    const off = lane.partnerOffset;
    if (!off) return;
    const px = c.x + off.x;
    const py = c.y + off.y;
    const partner = this.tiles[py]?.[px];
    const back = partner?.elevatedDeck?.partnerOffset;
    if (!partner || partner.structure === 'highway_interchange' || back?.x !== -off.x || back.y !== -off.y) return;
    // "Already counted" for a lane the Demolish preview left out (its ground belongs to another realm)
    deckTaken.set(partner, !isClearable(partner));
    partner.elevatedDeck = undefined;
    this.markTileDirty(px, py);
    if (partner.structure === 'none') stampPlayerCleared(this, px, py);
  }

  public destroyStructureAt(
    x: number,
    y: number,
    leaveRuins = false,
    preserveCanalOpt: boolean | { preserveCanal?: boolean; skipHydroDrain?: boolean; refundSkybridge?: boolean } = false
  ): void {
    if (!inBounds(x, y)) return;
    const t = this.tiles[y][x];
    if (t.structure === 'none') return;
    const preserveCanal =
      typeof preserveCanalOpt === 'boolean' ? preserveCanalOpt : Boolean(preserveCanalOpt?.preserveCanal);
    const skipHydroDrain =
      typeof preserveCanalOpt === 'object' && preserveCanalOpt !== null && Boolean(preserveCanalOpt.skipHydroDrain);
    const refundSkybridge =
      typeof preserveCanalOpt === 'object' && preserveCanalOpt !== null && Boolean(preserveCanalOpt.refundSkybridge);
    if (isCuratableLandmark(t.structure) && t.ownerCivId !== null) {
      const anchorX = t.multiTileOrigin?.x ?? x;
      const anchorY = t.multiTileOrigin?.y ?? y;
      unslotArtifactsAtAnchor(this, t.ownerCivId, anchorX, anchorY);
    }
    if (t.multiTileOrigin) {
      const { x: ox, y: oy } = t.multiTileOrigin;
      const { w: mw, h: mh } = getMultiTileSize(t);
      const wasHydroDam = t.structure === 'hydro_dam';
      for (let dy = 0; dy < mh; dy++) {
        for (let dx = 0; dx < mw; dx++) {
          const cell = this.tiles[oy + dy]?.[ox + dx];
          if (cell) {
            cell.multiTileOrigin = null;
            cell.multiTileSize = null;
            this.destroyStructureAt(ox + dx, oy + dy, leaveRuins, {
              preserveCanal,
              skipHydroDrain: wasHydroDam || skipHydroDrain,
              refundSkybridge,
            });
          }
        }
      }
      if (wasHydroDam && !skipHydroDrain) {
        drainHydroReservoir(this, ox, oy);
      }
      return;
    }
    const wasSingleHydroDam = t.structure === 'hydro_dam' && !skipHydroDrain;
    if (t.structure === 'wonder' && t.ownerCivId !== null) {
      const c = this.getCiv(t.ownerCivId);
      if (c) c.wonderBuilt = false;
    }
    if (t.structure === 'town_hall' && t.ownerCivId !== null) {
      const c = this.getCiv(t.ownerCivId);
      if (c?.capital && c.capital.x === x && c.capital.y === y) {
        const next = (c.cities ?? []).find(
          (p) =>
            (p.x !== x || p.y !== y) &&
            this.tiles[p.y]?.[p.x]?.structure === 'town_hall' &&
            this.tiles[p.y][p.x].ownerCivId === c.id
        );
        c.capital = next ? { x: next.x, y: next.y } : null;
      }
    }
    if (t.structure === 'aqueduct') {
      t.waterPipe = false;
    }
    const restoreCanal =
      preserveCanal &&
      (t.structure === 'drawbridge' || t.structure === 'rail_bridge' || t.structure === 'canal_footbridge') &&
      Boolean(t.underCanal);
    t.historic = false;
    t.builtYear = undefined; // a rebuilt lot is a new building: neighborhoods.ts re-stamps its age
    t.vacantSince = undefined; // a bulldozed closed building must not board up whatever is built there next
    t.cemeteryUsed = undefined;
    t.cemeteryTransferring = undefined;
    t.cemeteryConsecrated = undefined;
    t.hasEncampment = undefined;
    t.landfillFill = undefined;
    t.parkStyle = undefined;
    t.casinoTheme = undefined;
    t.customCoaster = undefined;
    t.designSeed = undefined;
    t.designSeedSt = undefined;
    t.previewSeed = undefined;
    removeSkybridgesAt(this, x, y, { refund: refundSkybridge }); // a demolished high-rise takes its skybridges with it (either endpoint)
    t.skybridgeTo = undefined;
    t.adaptedFrom = undefined;
    t.blightLevel = undefined; // same as never blighted (read as `?? 0`); undefined keeps packed and full saves identical
    t.breached = false;
    t.breachedGate = undefined;
    t.blockaded = false;
    t.drawbridgeOpen = false;
    t.hasRailCrossing = false;
    t.hasOverpass = false;
    t.isTunnel = false;
    t.hasBusStop = false;
    t.hasTourBusStop = false;
    t.transferHub = false;
    t.multiTileSize = null;
    t.buildingRot = undefined;
    t.ruinKind = undefined;
    t.plazaStyle = undefined;
    t.canalStyle = undefined;
    t.sunkenHighway = undefined;
    t.parkCapStyle = undefined;
    t.hasBikeLane = undefined;
    t.hasBusLane = undefined;
    t.intersectionControl = undefined;
    if ((t.structure === 'gondola_station' || t.structure === 'funicular_station') && this.aerialLines.length > 0) {
      const beforeLen = this.aerialLines.length;
      this.aerialLines = this.aerialLines.filter(
        (al) => !((al.from.x === x && al.from.y === y) || (al.to.x === x && al.to.y === y))
      );
      if (this.aerialLines.length !== beforeLen) {
        this.aerialLinesVersion++;
      }
    }
    if (restoreCanal) {
      t.structure = 'canal';
      t.hp = STRUCTURE_DEFS.canal.maxHp;
      t.maxHp = STRUCTURE_DEFS.canal.maxHp;
      t.buildProgress = 100;
      t.underCanal = undefined;
      t.drawbridgeOpen = undefined;
      t.elevatedDeck = undefined;
      t.viaductHalt = undefined;
      t.tunnelTube = undefined;
      t.roadStyle = undefined;
      t.roadDir = undefined;
      t.diagEdges = undefined;
      t.curveGeom = undefined;
      t.railCurveGeom = undefined;
      t.bridgeKind = undefined;
      t.bridgeGroupId = undefined;
      t.manualStopKind = undefined;
      t.tollFee = undefined;
      t.roadCondition = undefined;
      t.trafficLoad = 0;
      t.dirFlow = undefined;
      t.bottleneckDelaySec = undefined;
      t.eventSurgeLoad = undefined;
    } else if (
      leaveRuins &&
      t.structure !== 'road' &&
      t.structure !== 'bridge' &&
      t.structure !== 'drawbridge' &&
      t.structure !== 'canal' &&
      t.structure !== 'ruins' &&
      t.elevation > 0
    ) {
      t.structure = 'ruins';
      t.hp = STRUCTURE_DEFS.ruins.maxHp;
      t.maxHp = STRUCTURE_DEFS.ruins.maxHp;
      t.buildProgress = 100;
      t.excavated = true;
      t.ruinKind = 'collapsed';
      t.ruinArtifactSeed = undefined;
      t.eventSurgeLoad = undefined;
      t.hasSubwayStation = false;
      t.elevatedDeck = undefined;
      t.tunnelTube = undefined;
      t.roadStyle = undefined;
      t.tollFee = undefined;
      t.underCanal = undefined;
      t.curveGeom = undefined;
      t.railCurveGeom = undefined;
    } else {
      t.structure = 'none';
      t.hp = 0;
      t.maxHp = 0;
      t.buildProgress = 100;
      t.wasteLoad = 0;
      t.crimeRisk = 0;
      t.retailStock = 0;
      t.hasSubwayStation = false;
      t.elevatedDeck = undefined;
      t.viaductHalt = undefined;
      t.tunnelTube = undefined;
      t.roadStyle = undefined;
      t.roadDir = undefined;
      t.diagEdges = undefined;
      t.curveGeom = undefined;
      t.railCurveGeom = undefined;
      t.bridgeKind = undefined;
      t.bridgeGroupId = undefined;
      t.manualStopKind = undefined;
      t.tollFee = undefined;
      t.roadCondition = undefined;
      t.missingUtility = 'none';
      t.powered = false;
      t.watered = false;
      t.roadConnected = false;
      t.onFire = 0;
      t.plagueTimer = 0;
      t.trafficLoad = 0;
      t.transitCoverage = 0;
      t.dirFlow = undefined;
      t.bottleneckDelaySec = undefined;
      t.eventSurgeLoad = undefined;
      t.ruinArtifactSeed = undefined;
      t.underCanal = undefined;
    }
    if (wasSingleHydroDam) {
      drainHydroReservoir(this, x, y);
    }
    this.markTileDirty(x, y);
  }

  public setZoneDensity(density: ZoneDensity): void {
    this.activeZoneDensity = density;
  }

  public setRoadStyle(style: RoadStyle): void {
    this.activeRoadStyle = style;
  }

  public setParkStyle(style: ParkStyle): void {
    this.activeParkStyle = style;
  }

  public setPlazaStyle(style: PlazaStyle): void {
    this.activePlazaStyle = style;
  }

  public setPlazaBrushSize(size: 1 | 2 | 3): void {
    this.activePlazaBrushSize = size;
  }

  public setParkCapStyle(style: ParkCapStyle): void {
    this.activeParkCapStyle = style;
  }

  public setReuseTarget(target: AdaptiveReuseChoice): void {
    this.activeReuseTarget = target === 'auto' || isReuseTarget(target as StructureType) ? target : 'auto';
  }

  public setCanalStyle(style: CanalStyle): void {
    this.activeCanalStyle = style;
  }

  public setCasinoTheme(theme: CasinoTheme | 'random'): void {
    this.activeCasinoTheme = theme;
  }

  public applyThemeParkMiniGameDesign(civId: number, design: ThemeParkMiniGameData): boolean {
    return applyThemeParkMiniGameDesignInWorld(this, civId, design);
  }

  public applyCustomCoasterDesign(
    tx: number,
    ty: number,
    rawDesign: Partial<CustomCoasterDesign>
  ): { ok: boolean; reason?: string; origin?: Coord; design?: CustomCoasterDesign } {
    return applyCustomCoasterDesignInWorld(this, tx, ty, rawDesign, (label, cap) => this.pushEditHistory(label, cap));
  }

  /** What the Coaster Designer's Place button will charge the chosen city, and why it cannot be used yet. */
  public customCoasterQuote(): {
    woodCost: number;
    stoneCost: number;
    goldCost: number;
    lockedReason: string | null;
    affordable: boolean;
  } {
    return customCoasterQuoteInWorld(this);
  }

  /** Validates whether a 4x4 Custom 3D Roller Coaster can be built at top-left `(ox, oy)` for `civId`. */
  public validateCustomCoasterPlacement(
    civId: number,
    ox: number,
    oy: number
  ): {
    ok: boolean;
    reason?: string;
    padElev: number;
    woodCost: number;
    stoneCost: number;
    goldCost: number;
  } {
    return validateCustomCoasterPlacementInWorld(this, civId, ox, oy);
  }

  public buildCustomCoasterAt(
    civId: number,
    rawDesign: Partial<CustomCoasterDesign>,
    ox: number,
    oy: number,
    rot: 0 | 1 | 2 | 3 = 0
  ): { ok: boolean; reason?: string; origin?: Coord; design?: CustomCoasterDesign } {
    return buildCustomCoasterAtInWorld(this, civId, rawDesign, ox, oy, rot, (label, cap) => this.pushEditHistory(label, cap));
  }

  public validateThemeParkBlueprintPlacement(
    civId: number,
    design: ThemeParkMiniGameData,
    ox: number,
    oy: number,
    rot: 0 | 1 | 2 | 3 = 0,
    precompiledPlan?: CompiledParkBlueprint
  ): {
    ok: boolean;
    reason?: string;
    plan: CompiledParkBlueprint;
    padElev: number;
    ownedCount: number;
    flat: boolean;
  } {
    return validateThemeParkBlueprintPlacementInWorld(this, civId, design, ox, oy, rot, precompiledPlan);
  }

  public buildThemeParkBlueprintAt(
    civId: number,
    design: ThemeParkMiniGameData,
    ox: number,
    oy: number,
    rot: 0 | 1 | 2 | 3 = 0,
    opts?: { connectRoad?: boolean }
  ): {
    ok: boolean;
    reason?: string;
    placedCount: number;
    roadConnectedTiles: number;
    center: Coord | null;
    focusTile: Coord | null;
    plan: CompiledParkBlueprint;
  } {
    return buildThemeParkBlueprintAtInWorld(this, civId, design, ox, oy, rot, opts, (label, cap) =>
      this.pushEditHistory(label, cap)
    );
  }

  public autoBuildThemeParkBlueprint(
    civId: number,
    design: ThemeParkMiniGameData
  ): {
    ok: boolean;
    reason?: string;
    placedCount: number;
    roadConnectedTiles: number;
    center: Coord | null;
    focusTile: Coord | null;
    plan: CompiledParkBlueprint;
  } {
    return autoBuildThemeParkBlueprintInWorld(this, civId, design, (label, cap) => this.pushEditHistory(label, cap));
  }

  public setBridgeKind(kind: BridgeKind): void {
    this.activeBridgeKind = kind;
  }

  public setAutoApproveTunnels(val: boolean): void {
    this.autoApproveTunnels = val;
  }

  public rotateActiveDecree(autoBaseRot?: 0 | 1 | 2 | 3): void {
    const base = !this.activeDecreeRotationManual && autoBaseRot !== undefined ? autoBaseRot : this._activeDecreeRotation;
    this._activeDecreeRotation = (((base + 1) % 4) as 0 | 1 | 2 | 3);
    this.activeDecreeRotationManual = true;
  }

  public resetActiveDecreeRotation(): void {
    this._activeDecreeRotation = 0;
    this.activeDecreeRotationManual = false;
  }

  public getEffectiveDecreeRotation(
    st: StructureType,
    ox: number,
    oy: number,
    mw = 1,
    mh = 1
  ): 0 | 1 | 2 | 3 {
    if (this.activeDecreeRotationManual) return this._activeDecreeRotation;
    return resolveBuildingPlacementRot(this.tiles, st, ox, oy, mw, mh, null);
  }

  public reverseOneWayAt(x: number, y: number): boolean {
    const t = this.tiles[y]?.[x];
    if (!t) return false;
    const isOneWay =
      (t.structure === 'road' || t.structure === 'bridge') && getEffectiveRoadStyle(t) === 'one_way';
    const isHwy = t.elevatedDeck?.kind === 'highway';
    if (!isOneWay && !isHwy) return false;
    const cur = (t.elevatedDeck?.kind === 'highway' ? t.elevatedDeck.roadDir : t.roadDir) ?? 2;
    const next = (((cur + 4) % 8) as CardinalDir8);
    if (isOneWay) {
      t.roadDir = next;
    }
    if (t.elevatedDeck?.kind === 'highway') {
      t.elevatedDeck = { ...t.elevatedDeck, roadDir: next };
    }
    this.markTileDirty(x, y);
    return true;
  }

  /**
   * Paid Upgrade of one of the chosen civ's service buildings (police, fire, school family, hospital): level + 1, up
   * to SERVICE_MAX_LEVEL; each level serves base x level residents. Costs serviceUpgradeCost gold.
   */
  public upgradeServiceBuilding(
    x: number,
    y: number
  ): { ok: true; level: number; cost: number } | { ok: false; reason: string } {
    return upgradeServiceBuildingInWorld(this, x, y, (label, cap) => this.pushEditHistory(label, cap));
  }

  public upgradeTransitBuilding(
    x: number,
    y: number
  ): { ok: true; level: number; cost: number } | { ok: false; reason: string } {
    return upgradeTransitBuildingInWorld(this, x, y);
  }

  public upgradeCorridorCapacity(
    x: number,
    y: number,
    preferredKind?: 'road' | TransitCorridorKind
  ): { ok: true; level: number; cost: number; kind: 'road' | TransitCorridorKind } | { ok: false; reason: string } {
    return upgradeCorridorCapacityInWorld(this, x, y, preferredKind);
  }

  public upgradeCorridorSegment(
    x: number,
    y: number,
    kind: TransitCorridorKind
  ):
    | { ok: true; tiles: number; cost: number; kind: TransitCorridorKind }
    | { ok: false; reason: string } {
    return upgradeCorridorSegmentInWorld(this, x, y, kind);
  }

  public upgradeTransitLineCapacity(
    lineId: string
  ): { ok: true; level: number; cost: number } | { ok: false; reason: string } {
    return upgradeTransitLineCapacityInWorld(this, lineId);
  }

  public setTollFee(x: number, y: number, fee: 1 | 2 | 4): boolean {
    return setTollFeeInWorld(this, x, y, fee);
  }

  public setIntersectionControl(
    x: number,
    y: number,
    mode: import('../types.ts').IntersectionControlMode
  ): boolean {
    if (!inBounds(x, y)) return false;
    const t = this.tiles[y][x];
    if (t.structure !== 'road' && t.structure !== 'toll_booth') return false;
    t.intersectionControl = mode === 'auto' ? undefined : mode;
    this.markTileDirty(x, y);
    evaluateCitySystems(this);
    return true;
  }

  public toggleDedicatedBusLane(x: number, y: number, applyBlock = false): number {
    if (!inBounds(x, y)) return 0;
    const origin = this.tiles[y][x];
    if (origin.structure !== 'road' && origin.structure !== 'bridge') return 0;
    const origStyle = getEffectiveRoadStyle(origin);
    if (origStyle === 'highway' || origStyle === 'highway_elevated' || origStyle === 'dirt') return 0;
    const targetVal = !origin.hasBusLane;
    let changed = 0;
    const applyOne = (tx: number, ty: number): void => {
      const tile = this.tiles[ty]?.[tx];
      if (!tile || (tile.structure !== 'road' && tile.structure !== 'bridge')) return;
      const rs = getEffectiveRoadStyle(tile);
      if (rs === 'highway' || rs === 'highway_elevated' || rs === 'dirt') return;
      tile.hasBusLane = targetVal ? true : undefined;
      this.markTileDirty(tx, ty);
      changed++;
    };
    if (!applyBlock) {
      applyOne(x, y);
    } else {
      const queue: Array<[number, number]> = [[x, y]];
      const seen = new Set<number>([y * MAP_SIZE + x]);
      while (queue.length > 0 && changed < 18) {
        const [cx, cy] = queue.shift()!;
        applyOne(cx, cy);
        for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
          const nx = cx + dx;
          const ny = cy + dy;
          const k = ny * MAP_SIZE + nx;
          if (!inBounds(nx, ny) || seen.has(k)) continue;
          const nt = this.tiles[ny][nx];
          if (nt.structure !== 'road' && nt.structure !== 'bridge') continue;
          const nrs = getEffectiveRoadStyle(nt);
          if (nrs === 'highway' || nrs === 'highway_elevated' || nrs === 'dirt') continue;
          seen.add(k);
          queue.push([nx, ny]);
        }
      }
    }
    if (changed > 0) evaluateCitySystems(this);
    return changed;
  }

  public setEdgeTradePolicy(
    civId: number,
    utility: 'power' | 'water',
    mode: import('../types.ts').EdgeTradeUtilityMode
  ): boolean {
    const civ = this.getCiv(civId);
    if (!civ) return false;
    const cur = civ.edgeTradePolicy ?? { power: 'auto', water: 'auto' };
    civ.edgeTradePolicy = { ...cur, [utility]: mode };
    evaluateCitySystems(this);
    return true;
  }

  public previewTransitLineRoute(
    mode: TransitMode,
    orderedStops: readonly Coord[],
    loop = false
  ): {
    valid: boolean;
    path: Coord[];
    legPaths: Coord[][];
    failedLeg: number;
    totalTiles: number;
    reason?: string;
  } {
    return previewTransitLineRouteInWorld(this, mode, orderedStops, loop);
  }

  public createTransitLine(opts: {
    civId?: number;
    mode: TransitMode;
    from: Coord;
    to: Coord;
    stops?: Coord[];
    loop?: boolean;
    name?: string;
    color?: string;
    fleetSize?: number;
    fareTier?: 'free' | 'standard' | 'premium';
    schedule?: TransitScheduleMode;
  }): TransitLine | null {
    return createTransitLineInWorld(this, opts);
  }

  public updateTransitLine(
    lineId: string,
    patch: Partial<
      Pick<
        TransitLine,
        'name' | 'color' | 'fleetSize' | 'fareTier' | 'from' | 'to' | 'stops' | 'loop' | 'schedule' | 'capacityLevel'
      >
    >
  ): boolean {
    return updateTransitLineInWorld(this, lineId, patch);
  }

  public cycleTransitLineSchedule(lineId: string): TransitScheduleMode | null {
    return cycleTransitLineScheduleInWorld(this, lineId);
  }

  public deleteTransitLine(lineId: string): boolean {
    return deleteTransitLineInWorld(this, lineId);
  }

  /** Gold to run `cabins` cabins on this line: only cabins above the most ever paid for cost anything. */
  public aerialCabinCost(line: Pick<AerialTransitLine, 'cabins' | 'paidCabins'>, cabins: number): number {
    return aerialCabinCostInWorld(this, line, cabins);
  }

  public updateAerialLine(
    lineId: string,
    patch: Partial<Pick<AerialTransitLine, 'name' | 'color' | 'cabins' | 'fareTier' | 'capacityLevel'>>
  ): boolean {
    return updateAerialLineInWorld(this, lineId, patch);
  }

  public upgradeAerialLineCapacity(lineId: string):
    | { ok: true; level: 1 | 2 | 3 | 4; cost: number }
    | { ok: false; reason: string } {
    return upgradeAerialLineCapacityInWorld(this, lineId);
  }

  /**
   * Takes a line down as one undo step. Its stations stay for a new line unless `removeStations` is set, which also
   * demolishes the ones no other line uses.
   */
  public deleteAerialLine(lineId: string, opts: { removeStations?: boolean } = {}): boolean {
    return deleteAerialLineInWorld(this, lineId, opts);
  }

  public planCorridor(req: Omit<CorridorDragRequest, 'roadStyle' | 'bridgeKind' | 'autoApproveTunnels'> & Partial<Pick<CorridorDragRequest, 'roadStyle' | 'bridgeKind' | 'autoApproveTunnels'>>): CorridorDragPlan {
    return planCorridorDrag(this, {
      roadStyle: this.activeRoadStyle,
      bridgeKind: this.activeBridgeKind,
      autoApproveTunnels: this.autoApproveTunnels,
      ...req,
    });
  }

  public canUndo(): boolean {
    return this.undoStack.length > 0;
  }

  public canRedo(): boolean {
    return this.redoStack.length > 0;
  }

  public peekUndoLabel(): string | null {
    return this.undoStack.length > 0 ? this.undoStack[this.undoStack.length - 1].label : null;
  }

  public peekRedoLabel(): string | null {
    return this.redoStack.length > 0 ? this.redoStack[this.redoStack.length - 1].label : null;
  }

  /** Record the edit made since `cap` as one undo step (nothing is recorded when it changed nothing). */
  private pushEditHistory(label: string, cap: EditCapture): void {
    const patch = diffSinceCapture(this, cap);
    if (isEmptyPatch(patch)) return;
    this.undoStack.push({ label, patch });
    if (this.undoStack.length > this.maxHistory) this.undoStack.shift();
    this.redoStack = [];
  }

  // [feat-blueprints]
  /**
   * Run `body` (any number of tool applications) and record everything it changed as ONE undo step named `label`.
   * The steps the individual tool calls would have recorded are dropped, so a single Undo reverses the whole run.
   * When `keep(result)` is false (or `body` throws) every tile, stockpile and unit is put back as it was and nothing
   * is recorded. Used by sim/blueprints.ts to stamp a whole blueprint as one edit.
   */
  public runAsOneEdit<T>(
    label: string,
    body: () => T,
    keep: (result: T) => boolean = () => true
  ): { result: T; kept: boolean } {
    this.finishWorldTick(); // a tick finished inside the edit would be recorded as part of it, and undone with it
    const cap = captureForEdit(this, undefined);
    const undoBefore = this.undoStack.slice();
    const redoBefore = this.redoStack.slice();
    const putBack = (): void => {
      const patch = diffSinceCapture(this, cap);
      if (!isEmptyPatch(patch)) this.applyHistoryPatch(patch, 'before');
    };
    let result: T;
    try {
      result = body();
    } catch (err) {
      this.undoStack = undoBefore;
      this.redoStack = redoBefore;
      putBack();
      throw err;
    }
    this.undoStack = undoBefore;
    this.redoStack = redoBefore;
    if (!keep(result)) {
      putBack();
      return { result, kept: false };
    }
    this.pushEditHistory(label, cap);
    return { result, kept: true };
  }

  /** Attaches draft-plan before/after snapshots to the most recent undo entry (used by `commitDraftPlan`). */
  public attachLastUndoDraftPlan(before: DraftPlan, after: DraftPlan): void {
    const top = this.undoStack[this.undoStack.length - 1];
    if (!top) return;
    top.draftBefore = cloneDraftPlan(before);
    top.draftAfter = cloneDraftPlan(after);
  }
  // [/feat-blueprints]

  /** Write one side of an edit diff and bring the derived city state, render caches and trade routes up to date. */
  private applyHistoryPatch(patch: EditPatch, side: 'before' | 'after'): void {
    applyEditPatch(this, patch, side);
    for (const ch of patch.tiles) {
      this.markTileDirty(ch.x, ch.y);
      // Undoing a road build or redoing a demolition leaves the tile empty: keep the city AI from re-laying it.
      const now = this.tiles[ch.y]?.[ch.x];
      const had = side === 'before' ? ch.after : ch.before;
      if (now && 'structure' in had && now.structure === 'none') stampPlayerCleared(this, ch.x, ch.y);
    }
    if (patch.tiles.length > 0) this.railTopologyVersion++;
    if (patch.transitLines) this.transitLinesVersion++;
    if (patch.aerialLines) this.aerialLinesVersion++;
    if (this.activeDistrictId !== null && !this.districts.some((d) => d.id === this.activeDistrictId)) {
      this.activeDistrictId = null;
    }
    recalculateTerritories(this);
    recomputeAllHydroReservoirs(this);
    evaluateCitySystems(this);
    this.recalculatePopAndCap();
    const TRADE_STRUCTS = new Set<string>([
      'dock',
      'ferry_terminal',
      'cargo_seaport',
      'cruise_terminal',
      'sea_fort',
      'canal',
      'drawbridge',
      'town_hall',
      'airdock',
      'regional_airport',
      'international_airport',
      'market',
      'bank',
      'emporium',
      'grocer',
      'boutique_arcade',
      'department_store',
      'business_park',
      'showroom',
      'data_center',
      'logistics_hub',
    ]);
    let needsTradeRebuild = false;
    for (let i = 0; i < patch.tiles.length; i++) {
      const ch = patch.tiles[i];
      const bSt = ch.before.structure as string | undefined;
      const aSt = ch.after.structure as string | undefined;
      if ((bSt && TRADE_STRUCTS.has(bSt)) || (aSt && TRADE_STRUCTS.has(aSt))) {
        needsTradeRebuild = true;
        break;
      }
    }
    if (needsTradeRebuild) this.rebuildTradeRoutes();
    this.pendingCitySystemsSync = false;
    this.syncChosenPantheonState();
  }

  /** Restore a whole-world snapshot entry, keeping the player's settings and the history stacks. */
  private restoreHistorySnapshot(snapshot: WorldSnapshot): void {
    const preservedAutoBuild = new Map(this.civs.map((c) => [c.id, c.autoBuild]));
    const preservedCrisis = { ...this.crisisSettings };
    const preservedYearLength = this.yearLengthTicks;
    const preservedDraftPlan = cloneDraftPlan(this.draftPlan);
    const undoStack = this.undoStack;
    const redoStack = this.redoStack;
    this.restoreFromSnapshot(snapshot);
    this.undoStack = undoStack;
    this.redoStack = redoStack;
    this.crisisSettings = preservedCrisis;
    this.draftPlan = preservedDraftPlan;
    this.setYearLengthTicks(preservedYearLength); // a player setting, like the crisis switches: undo keeps it
    for (const c of this.civs) {
      const saved = preservedAutoBuild.get(c.id);
      if (typeof saved === 'boolean') c.autoBuild = saved;
    }
  }

  /**
   * Reverse the last edit only: what it built, removed or spent. Sim time and everything else keep running. A step that
   * would now lose burials or copy a traded relic is refused with `reason` and stays where it is: an older step would
   * write over whatever this one built, and a second press must not quietly take something else.
   */
  public undo(): { restored: boolean; label?: string; reason?: string } {
    this.finishWorldTick(); // never record or edit a world whose macro tick is half done
    const top = this.undoStack[this.undoStack.length - 1];
    const reason = top?.patch ? editPatchRefusal(this, top.patch, 'before') : null;
    if (reason) return { restored: false, label: top.label, reason };
    const entry = this.undoStack.pop();
    if (!entry) return { restored: false };
    if (entry.patch) {
      this.applyHistoryPatch(entry.patch, 'before');
      if (entry.draftBefore && entry.draftAfter) {
        this.draftPlan = mergeDraftPlanAfterUndo(this.draftPlan, entry.draftBefore, entry.draftAfter);
      }
      this.redoStack.push(entry);
    } else if (entry.snapshot) {
      this.redoStack.push({ label: entry.label, snapshot: this.toSnapshot() });
      this.restoreHistorySnapshot(entry.snapshot);
    }
    if (this.redoStack.length > this.maxHistory) this.redoStack.shift();
    return { restored: true, label: entry.label };
  }

  public redo(): { restored: boolean; label?: string; reason?: string } {
    this.finishWorldTick(); // never record or edit a world whose macro tick is half done
    const top = this.redoStack[this.redoStack.length - 1];
    const reason = top?.patch ? editPatchRefusal(this, top.patch, 'after') : null;
    if (reason) return { restored: false, label: top.label, reason };
    const entry = this.redoStack.pop();
    if (!entry) return { restored: false };
    if (entry.patch) {
      this.applyHistoryPatch(entry.patch, 'after');
      if (entry.draftBefore && entry.draftAfter) {
        this.draftPlan = mergeDraftPlanAfterRedo(this.draftPlan, entry.draftBefore, entry.draftAfter);
      }
      this.undoStack.push(entry);
    } else if (entry.snapshot) {
      this.undoStack.push({ label: entry.label, snapshot: this.toSnapshot() });
      this.restoreHistorySnapshot(entry.snapshot);
    }
    if (this.undoStack.length > this.maxHistory) this.undoStack.shift();
    return { restored: true, label: entry.label };
  }

  public recalculatePopAndCap(): void {
    // getCiv() is a linear find; this runs for every built tile, so look civs up by id once (first match wins, as
    // in getCiv).
    const civById = new Map<number, Civilization>();
    for (const civ of this.civs) {
      civ.housingCap = 0;
      civ.population = 0;
      civ.wonderBuilt = false;
      if (!civById.has(civ.id)) civById.set(civ.id, civ);
    }

    for (let y = 0; y < MAP_SIZE; y++) {
      const row = this.tiles[y];
      for (let x = 0; x < MAP_SIZE; x++) {
        const t = row[x];
        // Cheap ownership / empty-lot test first: most of the map is unowned wilderness.
        if (t.ownerCivId === null || t.structure === 'none') continue;
        // One formula for housing, shared with the service-capacity occupancy (serviceCapacity.ts).
        if (!countsTowardHousing(t)) continue;
        const civ = civById.get(t.ownerCivId);
        if (!civ) continue;
        const houseCap = tileHousingCapacity(t);
        civ.housingCap += houseCap;
        if (t.structure === 'wonder') civ.wonderBuilt = true;
      }
    }
    this.recalculatePopulation();
  }

  /** The agents-and-residents half of recalculatePopAndCap, for when no tile changed since the last full pass. */
  public recalculatePopulation(): void {
    const agentsByCiv = new Map<number, number>();
    for (const civ of this.civs) agentsByCiv.set(civ.id, 0);
    for (const u of this.units) {
      if (u.hp <= 0 || u.civId === null) continue;
      if (
        u.role === 'avatar' ||
        u.role === 'wildlife' ||
        u.role === 'train' ||
        u.role === 'ferry' ||
        u.role === 'cargo_ship' ||
        u.role === 'cruise_ship' ||
        u.role === 'water_taxi' ||
        u.role === 'freight_truck' ||
        u.role === 'parade_float' ||
        isMunicipalVehicleRole(u.role)
      ) {
        continue;
      }
      agentsByCiv.set(u.civId, (agentsByCiv.get(u.civId) ?? 0) + 1);
    }

    for (const civ of this.civs) {
      const agentPop = agentsByCiv.get(civ.id) ?? 0;
      if (!Number.isFinite(civ.residents) || civ.residents < agentPop) {
        civ.residents = agentPop;
      }
      civ.population = Math.max(agentPop, Math.floor(civ.residents));
      syncCivCohortsToPopulation(civ);
    }
  }

  public getSeasonForMonth(m: number): Season {
    return seasonForMonth(m);
  }

  /** 0..1 through the current calendar season (for gradual seasonal visuals). Pure: the renderer calls it per frame. */
  public getSeasonProgress(): number {
    return seasonProgress(this.effectiveCalendarTick(), this.yearLengthTicks);
  }

  /**
   * Whether the winter this moment belongs to is a snowy one (visual only; see sim/seasons.ts). The one place the
   * renderers read it: the Autumn build-up, Winter itself and the early-Spring melt all share one winter's answer, and it
   * only changes together with a season change (Summer to Autumn).
   */
  public getSnowyWinter(): boolean {
    return isSnowyWinter(this.worldSeed, winterYearAt(this.year, this.getYearFraction()));
  }

  /** 0..1 through the calendar year (0 = first day of Spring). Pure: the renderer calls it per frame. */
  public getYearFraction(): number {
    return yearFraction(this.effectiveCalendarTick(), this.yearLengthTicks);
  }

  /**
   * `calendarTick` when it agrees with `month`; otherwise (`month` written directly by tests or tooling) the start of
   * that month. Reads only: `syncCalendarTickFromMonth` makes the same correction for real on the next tick.
   */
  private effectiveCalendarTick(): number {
    const len = this.yearLengthTicks;
    const ct = this.calendarTick;
    if (Number.isInteger(ct) && ct >= 0 && ct < len && monthForCalendarTick(ct, len) === this.month) return ct;
    return calendarTickForMonthStart(this.month, len);
  }

  /** Put the visible calendar at the start of `month` (1..12) of `year`. The pace clock is not touched. */
  public setCalendarDate(year: number, month: number): void {
    this.year = year;
    this.month = Math.max(1, Math.min(12, Math.floor(month) || 1));
    this.calendarTick = calendarTickForMonthStart(this.month, this.yearLengthTicks);
    this.applyCalendarTick();
  }

  /**
   * Change the calendar year length (player setting). The position within the year is kept as a fraction, rounded
   * down and kept inside the current month, so the month and season never jump (`rescaleCalendarTick`); the pace
   * clock and every gameplay timer are untouched.
   */
  public setYearLengthTicks(ticks: number): number {
    const next = normalizeYearLengthTicks(ticks, this.yearLengthTicks);
    if (next === this.yearLengthTicks) return next;
    this.syncCalendarTickFromMonth();
    this.calendarTick = rescaleCalendarTick(this.calendarTick, this.yearLengthTicks, next);
    this.yearLengthTicks = next;
    this.applyCalendarTick();
    return next;
  }

  /**
   * Change the pace year length (scenario worlds, tests). Keeps the pace year and month and the position inside the
   * month as a fraction (rounded down). No player setting: see CALENDAR_DEFAULTS.paceYearTicks.
   */
  public setPaceYearTicks(ticks: number): number {
    const next = normalizePaceYearTicks(ticks, this.paceYearTicks);
    if (next === this.paceYearTicks) return next;
    const from = paceMonthTicks(this.paceYearTicks);
    const to = paceMonthTicks(next);
    const t = Number.isFinite(this.paceMonthTick) ? Math.max(0, Math.min(from - 1, Math.floor(this.paceMonthTick))) : 0;
    this.paceMonthTick = Math.min(to - 1, Math.floor((t * to) / from));
    this.paceYearTicks = next;
    return next;
  }

  /** Ticks until the pace clock reaches the start of `targetPaceYear` (0 when already there). */
  public ticksUntilPaceYear(targetPaceYear: number): number {
    return ticksUntilPaceYear(this, targetPaceYear);
  }

  /**
   * If `month` was written directly (tests, old tooling), move `calendarTick` to the start of that month. When about
   * to advance, a month below 1 means "just before month 1", as the old `month++` treated it.
   */
  private syncCalendarTickFromMonth(beforeAdvance = false): void {
    const len = this.yearLengthTicks;
    if (beforeAdvance && this.month < 1) {
      this.calendarTick = -1;
      return;
    }
    if (!(this.calendarTick >= 0 && this.calendarTick < len) || !Number.isInteger(this.calendarTick)) {
      this.calendarTick = 0;
    }
    if (monthForCalendarTick(this.calendarTick, len) !== this.month) {
      this.calendarTick = calendarTickForMonthStart(this.month, len);
    }
  }

  /** Derive month and season from `calendarTick`; a season change re-renders the world once. */
  private applyCalendarTick(): void {
    this.month = monthForCalendarTick(this.calendarTick, this.yearLengthTicks);
    const prevSeason = this.season;
    this.season = seasonForMonth(this.month);
    if (this.season !== prevSeason) {
      this.markAllRenderDirty();
    }
  }

  /**
   * One macro tick of both clocks. The season cycle moves one tick through a `yearLengthTicks` cycle; the pace clock
   * moves one tick through its month (`paceYearTicks / 12` ticks), rolling month and year. A history sample is taken
   * every HISTORY_SAMPLE_TICKS ticks of the pace year (real time; on a 12-tick pace year that is the year roll, as
   * before).
   */
  private advanceCalendars(): void {
    this.syncCalendarTickFromMonth(true);
    this.calendarTick++;
    if (this.calendarTick >= this.yearLengthTicks) {
      this.calendarTick = 0;
      this.year++;
    }
    this.applyCalendarTick();

    this.paceMonthTick++;
    let newPaceYear = false;
    if (this.paceMonthTick >= paceMonthTicks(this.paceYearTicks)) {
      this.paceMonthTick = 0;
      this.paceMonth++;
      if (this.paceMonth > 12) {
        this.paceMonth = 1;
        this.paceYear++;
        newPaceYear = true;
      }
    }
    if (
      newPaceYear &&
      this.totalTicks > 0 &&
      this.lastNewYearFireworksYear !== this.paceYear &&
      (this.lastNewYearFireworksTick === undefined ||
        this.totalTicks - this.lastNewYearFireworksTick >= HOLIDAY_MIN_GAP_TICKS)
    ) {
      const chosen = this.getChosenCiv();
      if (
        chosen &&
        chosen.isAlive &&
        chosen.population >= 15 &&
        !this.events.some((e) => e.kind === 'harbor_fireworks' && e.phase !== 'done')
      ) {
        const made = triggerCityCelebration(this, `Year ${this.paceYear} New Year's`, {
          parade: false,
          fireworks: true,
          spectacleOnly: true,
        });
        if (made.length > 0) {
          this.lastNewYearFireworksYear = this.paceYear;
          this.lastNewYearFireworksTick = this.totalTicks;
        }
      }
    }
    if (paceTicksIntoYear(this) % HISTORY_SAMPLE_TICKS === 0) this.recordHistorySample();
    // The pace year just rolled over: close the books on the one that ended.
    if (paceTicksIntoYear(this) === 0 && this.totalTicks > 0) this.recordYearLedger();
  }

  /** Appends the closing row for the pace year that just ended (the Chronicle's Trends tab). Cheap: reuses the last city report. */
  public recordYearLedger(): void {
    const chosen = this.getChosenCiv();
    const closing = this.paceYear - 1;
    stepMayorElectionAtPaceYear(this, closing);
    const sys = getLatestCitySystemsReport(this, chosen.id);
    if (!sys) return;
    const row: YearRecord = {
      paceYear: closing,
      pop: chosen.population,
      gold: Math.round(chosen.gold),
      health: Math.round(chosen.health),
      landValue: Math.round(sys.avgLandValue ?? 0),
      pollution: Math.round(sys.avgPollution ?? 0),
      traffic: Math.round(sys.avgTraffic ?? 0),
      transitPct: Math.round(sys.transitPct ?? 0),
      visitors: chosen.tourism?.visitorsTotal ?? 0,
      ordinances: Object.values(chosen.ordinances ?? {}).filter(Boolean).length,
    };
    const last = this.yearLedger[this.yearLedger.length - 1];
    if (last && last.paceYear >= closing) this.yearLedger.pop(); // a reload or replay can revisit a year: keep one row per year
    this.yearLedger.push(row);
    if (this.yearLedger.length > YEAR_LEDGER_MAX) this.yearLedger.shift();
    // Drop markers older than the oldest row so the list cannot grow without bound.
    const oldest = this.yearLedger[0].paceYear;
    if (this.yearEvents.length > 0 && this.yearEvents[0].paceYear < oldest) {
      this.yearEvents = this.yearEvents.filter((e) => e.paceYear >= oldest);
    }
    pushTimelapseFrame(this.timelapseFrames, { ...captureTimelapseFrame(this), paceYear: closing });
  }

  /** Marks a happening on the Chronicle's trend charts at the current pace year. */
  public noteYearEvent(kind: YearEvent['kind'], text: string): void {
    this.yearEvents.push({ paceYear: this.paceYear, kind, text });
    if (this.yearEvents.length > 80) this.yearEvents.shift();
  }

  /**
   * @param visualDt wall-clock seconds this sim step represents (defaults to dt). Miracle highlight fades
   *   are UI feedback and use real time, so they last the same on screen at 1×, 2× and 4× speed.
   */
  public stepRealtime(dt: number, visualDt = dt, unitDt = dt): void {
    if (dt <= 0) return;
    const visualScale = visualDt >= 0 ? visualDt / dt : 1;
    const unitScale = unitDt >= 0 ? unitDt / dt : 1;
    let rem = dt;
    while (rem > 1e-6) {
      const step = Math.min(rem, 0.25);
      rem -= step;
      if (this.autoCycleDay) {
        this.dayTime = (this.dayTime + step * 0.014) % 1;
      }
      stepWeatherRealtime(this, step, step * visualScale);
      this.stepDeferredResults(step);
      stepUnitsRealtime(this, step * unitScale);
      stepIncidentsRealtime(this, step);
      stepEventsRealtime(this, step);
    }
  }

  public stepVisualEffectsRealtime(dt: number): void {
    if (dt <= 0) return;
    let rem = dt;
    while (rem > 1e-6) {
      const step = Math.min(rem, 0.25);
      rem -= step;
      stepMiracleHighlightsRealtime(this, step);
      this.stepDeferredResults(step);
      if (this.effects.length > 0) {
        const liveEffects: VisualEffect[] = [];
        for (const fx of this.effects) {
          fx.timer -= step;
          if (fx.timer > 0) liveEffects.push(fx);
        }
        this.effects = liveEffects;
      }
    }
  }

  /** Flushes any deferred city-systems evaluation after a fast road/rail/zone commit. */
  public flushDeferredCitySystems(): boolean {
    if (!this.pendingCitySystemsSync) return false;
    this.pendingCitySystemsSync = false;
    evaluateCitySystems(this);
    this.recalculatePopAndCap();
    this.rebuildTradeRoutes();
    this.evaluateVictories(true);
    return true;
  }

  /** Runs one whole macro tick now (first finishing a half-done sliced one). */
  public stepWorldTick(): { eraAdvanced: boolean } {
    this.finishWorldTick();
    const steps = this.worldTickSteps();
    let r = steps.next();
    while (!r.done) r = steps.next();
    return r.value;
  }

  /**
   * The live game's way to run the macro tick without one long frame: each call runs the next phase of the tick
   * (starting a new tick when none is under way) and reports whether the tick is now complete. Between phases the
   * tiles are consistent and may be drawn and animated. Anything that edits or records the world calls
   * `finishWorldTick()` first. Draining the phases gives the same world as `stepWorldTick()`.
   */
  public stepWorldTickSlice(): { done: boolean; eraAdvanced: boolean; phase: string } {
    if (this.tickSliceRunning) return { done: false, eraAdvanced: false, phase: 'busy' };
    const steps = (this.tickSteps ??= this.worldTickSteps());
    this.tickSliceRunning = true;
    let ok = false;
    try {
      const r = steps.next();
      ok = true;
      if (!r.done) return { done: false, eraAdvanced: false, phase: r.value };
      this.tickSteps = null;
      this.finishedSliceTick = {
        eraAdvanced: r.value.eraAdvanced || (this.finishedSliceTick?.eraAdvanced ?? false),
      };
      return { done: true, eraAdvanced: r.value.eraAdvanced, phase: 'end' };
    } finally {
      this.tickSliceRunning = false;
      if (!ok) this.tickSteps = null; // a phase threw: the generator is dead, so drop it rather than jam the clock
    }
  }

  /** True while a sliced macro tick has phases left to run. */
  public get worldTickInProgress(): boolean {
    return this.tickSteps !== null;
  }

  /**
   * The result of a sliced tick that completed since the last call (null if none), whichever way it was completed:
   * the frame loop uses it to run its after-tick work (sounds, autosave) exactly once.
   */
  public takeFinishedWorldTick(): { eraAdvanced: boolean } | null {
    const done = this.finishedSliceTick;
    this.finishedSliceTick = null;
    return done;
  }

  /**
   * Completes a half-done sliced tick at once; does nothing otherwise (including when called from inside a phase).
   * Returns the tick's result when this call finished one.
   */
  public finishWorldTick(): { eraAdvanced: boolean } | null {
    if (!this.tickSteps || this.tickSliceRunning) return null;
    let r = this.stepWorldTickSlice();
    while (!r.done) r = this.stepWorldTickSlice();
    return { eraAdvanced: r.eraAdvanced };
  }

  private *worldTickSteps(): Generator<string, { eraAdvanced: boolean }, void> {
    return yield* runWorldTickSteps(this, {
      advanceCalendars: () => this.advanceCalendars(),
      computeDeityPerkTier: (civ) => this.computeDeityPerkTier(civ),
      syncChosenPantheonState: () => this.syncChosenPantheonState(),
    });
  }

  public grantEpiphany(civId = this.chosenCivId): boolean {
    const civ = this.getCiv(civId);
    if (!civ || !civ.isAlive || civ.era >= MAX_ERA) return false;
    const nextEra = (civ.era + 1) as EraId;
    const req = ERA_DEFS[nextEra];
    civ.knowledge = Math.max(civ.knowledge, req.knowledgeReq);
    civ.residents = Math.max(civ.residents ?? 0, req.popReq);
    civ.population = Math.max(civ.population, req.popReq);
    const advanced = checkAndAdvanceEra(this, civ);
    this.recalculatePopAndCap();
    this.syncMaxFaith();
    this.rebuildTradeRoutes();
    this.evaluateVictories(true);
    return advanced;
  }

  public slotArtifact(civId: number, artifactId: string, x: number, y: number): boolean {
    const ok = slotArtifactInWorld(this, civId, artifactId, x, y);
    if (ok) evaluateCitySystems(this);
    return ok;
  }

  public unslotArtifact(civId: number, artifactId: string): boolean {
    const ok = unslotArtifactInWorld(this, civId, artifactId);
    if (ok) evaluateCitySystems(this);
    return ok;
  }

  public autoCurateArtifacts(civId: number): number {
    const placed = autoCurateArtifactsInWorld(this, civId);
    if (placed > 0) evaluateCitySystems(this);
    return placed;
  }

  public fundRuinsDig(
    x: number,
    y: number
  ): { ok: boolean; knowledgeGain?: number; artifactName?: string; message: string } {
    this.finishWorldTick();
    const civ = this.getChosenCiv();
    if (!civ) return { ok: false, message: 'No active civilization.' };
    const cap = captureForEdit(this, undefined);
    const res = fundRuinsDigOnTile(this, civ, x, y);
    if (!res.ok) return { ok: false, message: res.reason };
    recalculateTerritories(this);
    evaluateCitySystems(this);
    this.pushEditHistory('Fund archaeological dig', cap);
    return {
      ok: true,
      knowledgeGain: res.knowledgeGain,
      artifactName: res.artifact.name,
      message: `⛏️ Uncovered ${res.artifact.name} (+${res.knowledgeGain} Lore)!`,
    };
  }

  public preserveArchaeologicalPark(
    x: number,
    y: number
  ): { ok: boolean; message: string } {
    this.finishWorldTick();
    const civ = this.getChosenCiv();
    if (!civ) return { ok: false, message: 'No active civilization.' };
    const cap = captureForEdit(this, undefined);
    const res = preserveArchaeologicalParkOnTile(this, civ, x, y);
    if (!res.ok) return { ok: false, message: res.reason };
    recalculateTerritories(this);
    evaluateCitySystems(this);
    this.pushEditHistory('Preserve archaeological park', cap);
    return {
      ok: true,
      message: `🏛️ Consecrated Historic Archaeological Park (+16 Land Value, +8 Tourism).${res.relicBuried ? ' The relic underneath stays buried for good.' : ''}`,
    };
  }

  public swapDiplomaticRelic(
    targetCivId: number,
    giveId?: string,
    takeId?: string
  ): { ok: boolean; message: string } {
    this.finishWorldTick();
    const res = swapRelicWithCiv(this, this.chosenCivId, targetCivId, giveId, takeId);
    if (!res.ok) return { ok: false, message: res.reason };
    evaluateCitySystems(this, { reuseBorders: true });
    return {
      ok: true,
      message: `🏺 Swapped ${res.given.name} for ${res.received.name} (+4 Trust)!`,
    };
  }

  public computeDragTiles(
    tool: ToolId,
    start: Coord,
    end: Coord,
    opts?: { flipBend?: boolean; blockGrid?: boolean; straightLock?: boolean; allowDiagonal?: boolean }
  ): Coord[] {
    return computeDragTilesInWorld(this as unknown as ToolPreviewHost, tool, start, end, opts);
  }

  private getToolZoneCategory(tool: ToolId): ZoneCategory {
    return getToolZoneCategoryInWorld(this as unknown as ToolPreviewHost, tool);
  }

  private canZoneTile(t: Tile, allowSingleReplace = false): boolean {
    return canZoneTileInWorld(this as unknown as ToolPreviewHost, t, allowSingleReplace);
  }

  private resolveNextZoneDensity(t: Tile, targetZone: Exclude<ZoneCategory, 'none'>, single: boolean): ZoneDensity {
    return resolveNextZoneDensityInWorld(this as unknown as ToolPreviewHost, t, targetZone, single);
  }

  private depositRefusal(tool: ToolId, coords: Coord[]): string | null {
    return depositRefusalInWorld(this as unknown as ToolPreviewHost, tool, coords);
  }

  private resolveDecreeStructure(tool: ToolId, t: Tile): StructureType {
    return resolveDecreeStructureInWorld(this as unknown as ToolPreviewHost, tool, t);
  }

  public previewToolCost(tool: ToolId, coords: Coord[]): { totalFaith: number; validTiles: number; label: string } {
    return previewToolCostInWorld(this as unknown as ToolPreviewHost, tool, coords);
  }

  public previewToolDetails(tool: ToolId, coords: Coord[], opts?: ToolApplyOptions): ToolPreviewDetails {
    return previewToolDetailsInWorld(this as unknown as ToolPreviewHost, tool, coords, opts);
  }

  /** @internal */ wouldClearUnexploredRuin(tool: ToolId, coords: Coord[], opts?: ToolApplyOptions): boolean {
    return wouldClearUnexploredRuinInWorld(this as unknown as ToolPreviewHost, tool, coords, opts);
  }

  /** @internal */ cellsBuiltOn(tool: ToolId, coords: Coord[], opts?: ToolApplyOptions): Coord[] {
    return cellsBuiltOnInWorld(this as unknown as ToolPreviewHost, tool, coords, opts);
  }

  /** @internal */ previewToolBase(tool: ToolId, coords: Coord[], opts?: ToolApplyOptions): ToolPreviewDetails {
    return previewToolBaseInWorld(this as unknown as ToolPreviewHost, tool, coords, opts);
  }

  /** @internal */ lotScaleSuffix(st: StructureType, mw: number, mh: number): string {
    return lotScaleSuffixInWorld(this as unknown as ToolPreviewHost, st, mw, mh);
  }

  private getBoundingRect(coords: Coord[]): { ox: number; oy: number; mw: number; mh: number } {
    return getBoundingRectInWorld(this as unknown as ToolPreviewHost, coords);
  }

  private isUniqueLandmarkAlreadyBuilt(civId: number, st: StructureType): boolean {
    return isUniqueLandmarkAlreadyBuiltInWorld(this as unknown as PlacementValidationHost, civId, st);
  }

  /** @internal */ canOverwriteCellWithDecree(cell: Tile, chosenId: number, st?: StructureType): boolean {
    return canOverwriteCellWithDecreeInWorld(this as unknown as PlacementValidationHost, cell, chosenId, st);
  }

  private clearCellForOverwrite(x: number, y: number, actorCiv?: Civilization) {
    return clearCellForOverwriteInWorld(this as unknown as PlacementValidationHost, x, y, actorCiv);
  }

  public clearCellForStamp(x: number, y: number): void {
    clearCellForStampInWorld(this as unknown as PlacementValidationHost, x, y);
  }

  private resolveDefaultBridgeKind(roadStyle: RoadStyle, era: EraId, deepWater: boolean, preferred?: BridgeKind): BridgeKind {
    return resolveDefaultBridgeKindInWorld(this as unknown as PlacementValidationHost, roadStyle, era, deepWater, preferred);
  }

  private placementVeto(st: StructureType, x: number, y: number, w = 1, h = 1): string | null {
    return placementVetoInWorld(this as unknown as PlacementValidationHost, st, x, y, w, h);
  }

  private canRelaxFootprint(st: StructureType, ox: number, oy: number): boolean {
    return canRelaxFootprintInWorld(this as unknown as PlacementValidationHost, st, ox, oy);
  }

  private placedByRelaxedFootprint(ox: number, oy: number, mw: number, mh: number, st: StructureType): boolean {
    return placedByRelaxedFootprintInWorld(this as unknown as PlacementValidationHost, ox, oy, mw, mh, st);
  }

  /** @internal */ footprintCellsFit(
    ox: number, oy: number, mw: number, mh: number, st: StructureType,
    base: Tile, overWater: boolean, civId: number, relaxed: boolean
  ): boolean {
    return footprintCellsFitInWorld(this as unknown as PlacementValidationHost, ox, oy, mw, mh, st, base, overWater, civId, relaxed);
  }

  private canPlaceMultiTileAt(ox: number, oy: number, mw: number, mh: number, st: StructureType, rot?: 0 | 1 | 2 | 3): boolean {
    return canPlaceMultiTileAtInWorld(this as unknown as PlacementValidationHost, ox, oy, mw, mh, st, rot);
  }

  private roadMaxLevel(): number {
    return roadMaxLevelInWorld(this as unknown as PlacementValidationHost);
  }

  private passesUnderExpressway(t: Tile, roadStyle: RoadStyle, prev: Coord | undefined, next: Coord | undefined): boolean {
    return passesUnderExpresswayInWorld(this as unknown as PlacementValidationHost, t, roadStyle, prev, next);
  }

  /** @internal */ eraAllows(st: StructureType): boolean {
    return eraAllowsInWorld(this as unknown as PlacementValidationHost, st);
  }

  private footprintUnderViaduct(ox: number, oy: number, mw: number, mh: number, st?: StructureType): boolean {
    return footprintUnderViaductInWorld(this as unknown as PlacementValidationHost, ox, oy, mw, mh, st);
  }

  private canPlaceViaductStation(t: Tile): boolean {
    return canPlaceViaductStationInWorld(this as unknown as PlacementValidationHost, t);
  }

  private viaductInTheWay(t: Tile, st: StructureType): boolean {
    return viaductInTheWayInWorld(this as unknown as PlacementValidationHost, t, st);
  }

  private keptCemeteryReason(coords: Coord[]): string | null {
    return keptCemeteryReasonInWorld(this as unknown as PlacementValidationHost, coords);
  }

  private allUnderViaduct(coords: Coord[]): boolean {
    return allUnderViaductInWorld(this as unknown as PlacementValidationHost, coords);
  }

  private canPlaceDecreeAt(t: Tile, st: StructureType): boolean {
    return canPlaceDecreeAtInWorld(this as unknown as PlacementValidationHost, t, st);
  }

  private withTwinRamps(coords: Coord[]): Coord[] {
    const out: Coord[] = [];
    const seen = new Set<string>(coords.map((c) => `${c.x},${c.y}`));
    for (const c of coords) {
      out.push(c);
      const t = this.tiles[c.y]?.[c.x];
      if (!t || !this.canPlaceDecreeAt(t, 'highway_ramp')) continue;
      const dir = chooseRampConnectDir(this.tiles, c.x, c.y, ((this.activeDecreeRotation * 2) % 8) as CardinalDir8);
      if (dir === null) continue;
      const twin = twinRampSite(this.tiles, c.x, c.y, dir);
      if (!twin || seen.has(`${twin.x},${twin.y}`)) continue;
      seen.add(`${twin.x},${twin.y}`);
      out.push(twin);
    }
    return out;
  }

  private canSkipTerritoryRecalc(
    coords: ReadonlyArray<Coord>,
    chosenId: number,
    rTerr: number,
    lostLargerTerrRadius: boolean
  ): boolean {
    if (lostLargerTerrRadius) return false;
    for (let i = 0; i < coords.length; i++) {
      const c = coords[i];
      const y0 = Math.max(0, c.y - rTerr);
      const y1 = Math.min(MAP_SIZE - 1, c.y + rTerr);
      const x0 = Math.max(0, c.x - rTerr);
      const x1 = Math.min(MAP_SIZE - 1, c.x + rTerr);
      for (let y = y0; y <= y1; y++) {
        const row = this.tiles[y];
        for (let x = x0; x <= x1; x++) {
          const nt = row[x];
          if (nt.ownerCivId !== chosenId) return false;
          if (nt.structure === 'ruins' && !nt.excavated) return false;
        }
      }
    }
    return true;
  }

  /**
   * Collects every packed `y * MAP_SIZE + x` coordinate that `applyToolToTiles` or `applyCorridorPlan`
   * can mutate (including multi-tile overwrites, highway partner lanes / ramps / interchanges, auto-zone strips,
   * auto-grid connectors, territory halos, tunnel bores, landfill footprints and local el-rail ramp corridors).
   * Returns `undefined` for global/unbounded edits (`terraform`, `blessing`, `wrath`, `civ_el_rail`,
   * `civ_outpost`, or oversized components > 8192 tiles / > 512 el-rail tiles).
   */
  private collectEditScopeCoords(
    tool: ToolId,
    coords: Coord[],
    plan?: CorridorDragPlan
  ): number[] | undefined {
    const def = TOOL_DEFS[tool];
    // [feat-worldgen-terraform] A sculpt brush can only change its footprint and the ring around it: scope the undo to that.
    if (def && (isSculptTool(tool) || isBeachPaintTool(tool))) return brushScope(coords.map((c) => c.y * MAP_SIZE + c.x));
    // [/feat-worldgen-terraform]
    if (
      !def ||
      def.category === 'terraform' ||
      def.category === 'blessing' ||
      def.category === 'wrath' ||
      tool === 'civ_el_rail' ||
      tool === 'civ_outpost'
    ) {
      return undefined;
    }

    const scope: number[] = [];
    const seen = new Uint8Array(MAP_SIZE * MAP_SIZE);
    let aborted = false;
    const addPacked = (x: number, y: number): void => {
      if (aborted || !inBounds(x, y)) return;
      const p = y * MAP_SIZE + x;
      if (!seen[p]) {
        seen[p] = 1;
        scope.push(p);
        if (scope.length > 8192) aborted = true;
      }
    };
    let elVisited: Uint8Array | null = null;
    let elComponentCount = 0;
    const sbList = skybridgeLinks(this);
    const sbPartners = new Map<number, number[]>();
    for (let i = 0; i < sbList.length; i++) {
      const l = sbList[i];
      const a = l.ay * MAP_SIZE + l.ax;
      const b = l.by * MAP_SIZE + l.bx;
      const arrA = sbPartners.get(a);
      if (arrA) arrA.push(b);
      else sbPartners.set(a, [b]);
      const arrB = sbPartners.get(b);
      if (arrB) arrB.push(a);
      else sbPartners.set(b, [a]);
    }
    const visitedSky = new Set<number>();
    const collectElRailBox = (bx0: number, by0: number, bx1: number, by1: number): void => {
      if (aborted) return;
      const lx0 = Math.max(0, bx0);
      const ly0 = Math.max(0, by0);
      const lx1 = Math.min(MAP_SIZE - 1, bx1);
      const ly1 = Math.min(MAP_SIZE - 1, by1);
      let q: number[] | null = null;
      for (let y = ly0; y <= ly1; y++) {
        const row = this.tiles[y];
        for (let x = lx0; x <= lx1; x++) {
          if (row[x].elevatedDeck?.kind === 'el_rail') {
            if (!elVisited) elVisited = new Uint8Array(MAP_SIZE * MAP_SIZE);
            const p = y * MAP_SIZE + x;
            if (!elVisited[p]) {
              elVisited[p] = 1;
              (q ??= []).push(p);
            }
          }
        }
      }
      if (!q) return;
      while (q.length > 0 && !aborted) {
        const p = q.pop()!;
        elComponentCount++;
        if (elComponentCount > 512) {
          aborted = true;
          return;
        }
        const ex = p % MAP_SIZE;
        const ey = (p - ex) / MAP_SIZE;
        addPacked(ex, ey);
        // Ground rail_track within +/-2 cardinally can receive or lose a ground-origin ramp
        for (const [dx, dy] of [[0, -1], [1, 0], [0, 1], [-1, 0]] as const) {
          for (let k = 1; k <= 2; k++) {
            const gx = ex + k * dx;
            const gy = ey + k * dy;
            if (!inBounds(gx, gy)) break;
            const gt = this.tiles[gy][gx];
            if (gt.structure === 'rail_track' || gt.elevatedDeck?.kind === 'el_rail') {
              addPacked(gx, gy);
            }
          }
        }
        // Coupled el_rail tiles within Manhattan distance <= 4 share the same ramp-planning component
        for (let dy = -4; dy <= 4; dy++) {
          const ny = ey + dy;
          if (ny < 0 || ny >= MAP_SIZE) continue;
          const maxDx = 4 - Math.abs(dy);
          const row = this.tiles[ny];
          for (let dx = -maxDx; dx <= maxDx; dx++) {
            const nx = ex + dx;
            if (nx < 0 || nx >= MAP_SIZE) continue;
            if (row[nx].elevatedDeck?.kind === 'el_rail') {
              const np = ny * MAP_SIZE + nx;
              if (!elVisited![np]) {
                elVisited![np] = 1;
                q.push(np);
              }
            }
          }
        }
      }
    };
    const collectElRailAround = (cx: number, cy: number): void => {
      collectElRailBox(cx - 4, cy - 4, cx + 4, cy + 4);
    };
    const addBox = (x0: number, y0: number, x1: number, y1: number): void => {
      if (aborted) return;
      const lx0 = Math.max(0, x0);
      const ly0 = Math.max(0, y0);
      const lx1 = Math.min(MAP_SIZE - 1, x1);
      const ly1 = Math.min(MAP_SIZE - 1, y1);
      for (let y = ly0; y <= ly1 && !aborted; y++) {
        for (let x = lx0; x <= lx1 && !aborted; x++) {
          addPacked(x, y);
        }
      }
    };
    const includeSkyPartners = (px: number, py: number): void => {
      if (aborted || sbPartners.size === 0) return;
      const pt = this.tiles[py]?.[px];
      if (!pt) return;
      const pKey = (pt.multiTileOrigin?.y ?? py) * MAP_SIZE + (pt.multiTileOrigin?.x ?? px);
      const partners = sbPartners.get(pKey);
      if (!partners || visitedSky.has(pKey)) return;
      visitedSky.add(pKey);
      for (let i = 0; i < partners.length; i++) {
        const bp = partners[i];
        if (visitedSky.has(bp)) continue;
        visitedSky.add(bp);
        const bx = bp % MAP_SIZE;
        const by = (bp - bx) / MAP_SIZE;
        addTileAndTerr(bx, by, 1);
      }
    };
    const addTileAndTerr = (x: number, y: number, newRad: number): void => {
      if (aborted || !inBounds(x, y)) return;
      const t = this.tiles[y]?.[x];
      if (!t) return;
      if (t.multiTileOrigin) {
        const ox = t.multiTileOrigin.x;
        const oy = t.multiTileOrigin.y;
        const origin = this.tiles[oy]?.[ox] ?? t;
        const { w, h } = getMultiTileSize(origin);
        for (let dy = 0; dy < h && !aborted; dy++) {
          for (let dx = 0; dx < w && !aborted; dx++) {
            const cell = this.tiles[oy + dy]?.[ox + dx];
            const cellRad =
              cell && cell.structure !== 'none' && cell.structure !== 'ruins'
                ? STRUCTURE_DEFS[cell.structure].territoryRadius
                : cell && cell.zone !== 'none'
                  ? 2
                  : 0;
            const cr = Math.max(newRad, cellRad);
            addBox(ox + dx - cr, oy + dy - cr, ox + dx + cr, oy + dy + cr);
            collectElRailAround(ox + dx, oy + dy);
          }
        }
        includeSkyPartners(ox, oy);
        return;
      }
      const oldRad =
        t.structure !== 'none' && t.structure !== 'ruins'
          ? STRUCTURE_DEFS[t.structure].territoryRadius
          : t.zone !== 'none'
            ? 2
            : 0;
      const r = Math.max(newRad, oldRad);
      addBox(x - r, y - r, x + r, y + r);
      includeSkyPartners(x, y);
    };

    if (plan) {
      const isHwy2 = plan.mode === 'highway_2wide' || tool === 'civ_highway';
      if (isHwy2) {
        for (const c of plan.coords) {
          const dir = plan.dirByKey.get(`${c.x},${c.y}`) ?? 2;
          const pOff = partnerOffsetFor(dir);
          addBox(c.x - 2, c.y - 2, c.x + 2, c.y + 2);
          addBox(c.x + pOff.x - 2, c.y + pOff.y - 2, c.x + pOff.x + 2, c.y + pOff.y + 2);
          addTileAndTerr(c.x, c.y, 2);
          addTileAndTerr(c.x + pOff.x, c.y + pOff.y, 2);
          collectElRailAround(c.x, c.y);
          collectElRailAround(c.x + pOff.x, c.y + pOff.y);
        }
        for (const bore of plan.tunnelBores) {
          const pOff: Coord = bore.axis === 'NS' ? { x: 1, y: 0 } : { x: 0, y: 1 };
          for (const pt of [bore.entry, ...bore.interior, bore.exit]) {
            addTileAndTerr(pt.x, pt.y, 2);
            addTileAndTerr(pt.x + pOff.x, pt.y + pOff.y, 2);
            collectElRailAround(pt.x, pt.y);
            collectElRailAround(pt.x + pOff.x, pt.y + pOff.y);
          }
        }
        return aborted ? undefined : scope;
      }
      const groundHwy = (tool === 'civ_road') && this.activeRoadStyle === 'highway';
      const newRad = this.activeBridgeKind === 'drawbridge' && plan.bridgeSpans.length > 0 ? 2 : 1;
      const extraPad = groundHwy ? 7 : 0;
      for (const c of plan.coords) {
        addTileAndTerr(c.x, c.y, newRad + extraPad);
        if (groundHwy) collectElRailBox(c.x - 7, c.y - 7, c.x + 7, c.y + 7);
        else collectElRailAround(c.x, c.y);
      }
      for (const span of plan.bridgeSpans) {
        for (const c of span.coords) {
          addTileAndTerr(c.x, c.y, newRad + extraPad);
          collectElRailAround(c.x, c.y);
        }
      }
      for (const bore of plan.tunnelBores) {
        for (const pt of [bore.entry, ...bore.interior, bore.exit]) {
          addTileAndTerr(pt.x, pt.y, newRad + extraPad);
          collectElRailAround(pt.x, pt.y);
        }
      }
      return aborted ? undefined : scope;
    }

    if (tool === 'smite_clear') {
      const seenBores = new Set<number>();
      for (const c of coords) {
        const t = this.tiles[c.y]?.[c.x];
        if (!t) continue;
        addTileAndTerr(c.x, c.y, 0);
        collectElRailAround(c.x, c.y);
        for (let i = 0; i < sbList.length; i++) {
          const sl = sbList[i];
          const onSpan =
            sl.axis === 'EW'
              ? c.y === sl.ay && c.x >= Math.min(sl.ax, sl.bx) && c.x <= Math.max(sl.ax, sl.bx)
              : c.x === sl.ax && c.y >= Math.min(sl.ay, sl.by) && c.y <= Math.max(sl.ay, sl.by);
          if (onSpan) {
            addTileAndTerr(sl.ax, sl.ay, 1);
            addTileAndTerr(sl.bx, sl.by, 1);
          }
        }
        if (t.elevatedDeck) {
          const pOff = partnerOffsetFor(t.elevatedDeck.roadDir ?? 2);
          addTileAndTerr(c.x + pOff.x, c.y + pOff.y, 1);
          addTileAndTerr(c.x - pOff.x, c.y - pOff.y, 1);
          collectElRailAround(c.x + pOff.x, c.y + pOff.y);
          collectElRailAround(c.x - pOff.x, c.y - pOff.y);
        }
        if (t.tunnelTube && !seenBores.has(t.tunnelTube.groupId)) {
          const gid = t.tunnelTube.groupId;
          seenBores.add(gid);
          const q: Coord[] = [{ x: c.x, y: c.y }];
          const qSeen = new Set<number>([c.y * MAP_SIZE + c.x]);
          while (q.length > 0 && !aborted) {
            const cur = q.pop()!;
            addTileAndTerr(cur.x, cur.y, 1);
            collectElRailAround(cur.x, cur.y);
            for (let dy = -1; dy <= 1; dy++) {
              for (let dx = -1; dx <= 1; dx++) {
                const nx = cur.x + dx;
                const ny = cur.y + dy;
                if (!inBounds(nx, ny)) continue;
                const np = ny * MAP_SIZE + nx;
                if (qSeen.has(np)) continue;
                if (this.tiles[ny][nx].tunnelTube?.groupId === gid) {
                  qSeen.add(np);
                  q.push({ x: nx, y: ny });
                }
              }
            }
          }
        }
        const fp = landfillFootprint(this.tiles, t);
        if (fp) {
          for (let dy = 0; dy < fp.h; dy++) {
            for (let dx = 0; dx < fp.w; dx++) {
              addTileAndTerr(fp.ox + dx, fp.oy + dy, STRUCTURE_DEFS.landfill.territoryRadius);
              collectElRailAround(fp.ox + dx, fp.oy + dy);
            }
          }
        }
      }
      return aborted ? undefined : scope;
    }

    if (tool === 'zone_res' || tool === 'zone_com' || tool === 'zone_ind') {
      let minX = MAP_SIZE;
      let maxX = -1;
      let minY = MAP_SIZE;
      let maxY = -1;
      for (const c of coords) {
        if (c.x < minX) minX = c.x;
        if (c.x > maxX) maxX = c.x;
        if (c.y < minY) minY = c.y;
        if (c.y > maxY) maxY = c.y;
        addTileAndTerr(c.x, c.y, 2);
        collectElRailAround(c.x, c.y);
      }
      if (this.autoZoneGridRoads && maxX - minX + 1 >= 5 && maxY - minY + 1 >= 5) {
        addBox(minX - 21, minY - 21, maxX + 21, maxY + 21);
        collectElRailBox(minX - 25, minY - 25, maxX + 25, maxY + 25);
      }
      return aborted ? undefined : scope;
    }

    if (tool === 'paint_district' || tool === 'erase_district' || tool === 'zone_dezone') {
      for (const c of coords) addTileAndTerr(c.x, c.y, tool === 'zone_dezone' ? 2 : 0);
      return aborted ? undefined : scope;
    }

    if (tool === 'civ_highway_ramp') {
      const twinCoords = this.withTwinRamps(coords);
      for (const c of twinCoords) {
        addTileAndTerr(c.x, c.y, 1);
        collectElRailAround(c.x, c.y);
      }
      return aborted ? undefined : scope;
    }

    if (tool === 'civ_highway' || tool === 'civ_sunken_highway') {
      for (let i = 0; i < coords.length; i++) {
        const c = coords[i];
        const next = coords[i + 1];
        const prev = coords[i - 1];
        const dir = next
          ? stepToCardinalDir8(next.x - c.x, next.y - c.y)
          : prev
            ? stepToCardinalDir8(c.x - prev.x, c.y - prev.y)
            : 2;
        const pOff = partnerOffsetFor(dir);
        addTileAndTerr(c.x, c.y, 2);
        addTileAndTerr(c.x + pOff.x, c.y + pOff.y, 2);
        collectElRailAround(c.x, c.y);
        collectElRailAround(c.x + pOff.x, c.y + pOff.y);
      }
      return aborted ? undefined : scope;
    }

    const sampleTile = this.tiles[coords[0].y]?.[coords[0].x];
    const sampleSt = sampleTile ? this.resolveDecreeStructure(tool, sampleTile) : 'none';
    const sampleEffRot =
      sampleTile && sampleSt !== 'none'
        ? this.getEffectiveDecreeRotation(sampleSt, sampleTile.x, sampleTile.y, 1, 1)
        : this.activeDecreeRotation;
    const fixedDims = getFixedMultiTileDims(sampleSt, sampleEffRot);
    const interchangeSz = tool === 'civ_interchange_clover' ? 4 : tool === 'civ_interchange_t' ? 3 : null;
    if (
      interchangeSz !== null ||
      fixedDims !== null ||
      isMultiTile2x2(sampleSt) ||
      (isSizableDecreeTool(tool) && coords.length >= 2)
    ) {
      let effectiveCoords = coords;
      if (fixedDims && coords.length === 1) {
        effectiveCoords = [];
        for (let dy = 0; dy < fixedDims.h; dy++) {
          for (let dx = 0; dx < fixedDims.w; dx++) {
            if (inBounds(coords[0].x + dx, coords[0].y + dy)) {
              effectiveCoords.push({ x: coords[0].x + dx, y: coords[0].y + dy });
            }
          }
        }
      } else if (isMultiTile2x2(sampleSt) && coords.length === 1) {
        effectiveCoords = [];
        for (let dy = 0; dy < 2; dy++) {
          for (let dx = 0; dx < 2; dx++) {
            if (inBounds(coords[0].x + dx, coords[0].y + dy)) {
              effectiveCoords.push({ x: coords[0].x + dx, y: coords[0].y + dy });
            }
          }
        }
      } else if (interchangeSz && coords.length === 1) {
        effectiveCoords = [];
        for (let dy = 0; dy < interchangeSz; dy++) {
          for (let dx = 0; dx < interchangeSz; dx++) {
            if (inBounds(coords[0].x + dx, coords[0].y + dy)) {
              effectiveCoords.push({ x: coords[0].x + dx, y: coords[0].y + dy });
            }
          }
        }
      }
      const { ox, oy, mw, mh } = this.getBoundingRect(effectiveCoords);
      const origin = this.tiles[oy]?.[ox];
      let st = origin ? this.resolveDecreeStructure(tool, origin) : sampleSt;
      if (tool === 'civ_market' && effectiveCoords.length >= 2) st = 'market';
      const rad = st !== 'none' ? STRUCTURE_DEFS[st].territoryRadius : 1;
      for (let dy = 0; dy < mh; dy++) {
        for (let dx = 0; dx < mw; dx++) {
          addTileAndTerr(ox + dx, oy + dy, rad);
          collectElRailAround(ox + dx, oy + dy);
        }
      }
      if (this.autoZoneGridRoads) {
        addBox(ox - 21, oy - 21, ox + mw + 20, oy + mh + 20);
        collectElRailBox(ox - 25, oy - 25, ox + mw + 24, oy + mh + 24);
      }
      return aborted ? undefined : scope;
    }

    const isRoadAutoZone = tool === 'civ_road' && this.roadAutoZone !== 'none';
    const isGroundHwy = tool === 'civ_road' && this.activeRoadStyle === 'highway';
    const extraPad = isGroundHwy ? 7 : isRoadAutoZone ? 4 : 0;
    for (const c of coords) {
      const t = this.tiles[c.y]?.[c.x];
      const st = t ? this.resolveDecreeStructure(tool, t) : sampleSt;
      const newRad = st !== 'none' ? STRUCTURE_DEFS[st].territoryRadius : 0;
      addTileAndTerr(c.x, c.y, newRad + extraPad);
      if (isGroundHwy) collectElRailBox(c.x - 7, c.y - 7, c.x + 7, c.y + 7);
      else collectElRailAround(c.x, c.y);
      if (this.autoZoneGridRoads && requiresRoadConnection(st)) {
        addBox(c.x - 21, c.y - 21, c.x + 21, c.y + 21);
        collectElRailBox(c.x - 25, c.y - 25, c.x + 25, c.y + 25);
      }
    }
    return aborted ? undefined : scope;
  }

  public applyToolToTiles(tool: ToolId, coords: Coord[], opts?: ToolApplyOptions): ToolApplyOutcome {
    this.finishWorldTick(); // never record or edit a world whose macro tick is half done
    if (coords.length === 0 || tool === 'inspect' || tool === 'pan' || tool === 'command_units') {
      return { appliedCount: 0, faithSpent: 0, sound: 'click' };
    }
    if (isRoadStampTool(tool)) {
      return applyRoadStamp(this, tool, coords, this.activeDecreeRotation, opts?.isDrag);
    }
    // [clean-tech] adaptive reuse rewrites a whole lot: undo and the dirty marks below must cover every cell of it
    if (tool === 'civ_adapt_reuse') coords = reuseLotCoords(this, coords);
    const scopeCoords = this.collectEditScopeCoords(tool, coords);
    const beforeCap = captureForEdit(this, scopeCoords);
    const trackRoadDirty =
      (tool === 'civ_road' && this.activeRoadStyle !== 'highway') || tool === 'civ_rail';
    let prevEligible: Uint8Array | null = null;
    let prevElev: Int8Array | null = null;
    let prevWater: Uint8Array | null = null;
    if (trackRoadDirty) {
      prevEligible = new Uint8Array(coords.length);
      prevElev = new Int8Array(coords.length);
      prevWater = new Uint8Array(coords.length);
      for (let i = 0; i < coords.length; i++) {
        const c = coords[i];
        const t = this.tiles[c.y]?.[c.x];
        if (t) {
          prevEligible[i] =
            t.terrain !== 'forest' &&
            (t.structure === 'none' ||
              t.structure === 'road' ||
              t.structure === 'rail_track' ||
              t.structure === 'bridge' ||
              t.structure === 'rail_bridge')
              ? 1
              : 0;
          prevElev[i] = t.elevation;
          prevWater[i] = t.terrain === 'water' || t.terrain === 'deep_water' ? 1 : 0;
        }
      }
    }
    // The tools write tiles and run evaluateCitySystems before the dirty marks below, so the ramp fix-up's
    // version gate would still be closed. Open it up front when a coordinate sits near a viaduct.
    for (const c of coords) {
      if (inBounds(c.x, c.y) && touchesElRail(this.tiles, c.x, c.y)) {
        this.railTopologyVersion++;
        break;
      }
    }
    const outcome = this.applyToolInner(tool, coords, opts);
    if (outcome.appliedCount > 0 && tool === 'civ_road' && this.activeRoadStyle === 'highway') {
      this.noteJunctions(outcome, this.gradeSeparateExpressways(coords));
    }
    if (outcome.appliedCount > 0) {
      for (let i = 0; i < coords.length; i++) {
        const c = coords[i];
        let kind: 'road' | 'rail' | 'full' = 'full';
        if (trackRoadDirty && prevEligible && prevEligible[i] === 1) {
          const t = this.tiles[c.y]?.[c.x];
          const isWaterNow = t && (t.terrain === 'water' || t.terrain === 'deep_water') ? 1 : 0;
          if (t && t.elevation === prevElev![i] && isWaterNow === prevWater![i]) {
            kind = tool === 'civ_rail' ? 'rail' : 'road';
          }
        }
        this.markTileDirty(c.x, c.y, true, kind);
      }
      const def = TOOL_DEFS[tool];
      this.pushEditHistory(def.shortLabel || def.label, beforeCap);
    }
    return outcome;
  }

  /**
   * After tube tiles are cleared, make what is left of each bore consistent. Every surviving run of tube tiles
   * (same bore, touching) gets a mouth at both ends facing the gap it now opens onto, and no mouth anywhere inside;
   * a run of one tile is too short to be a tunnel and reverts to a plain road or rail tile.
   */
  private tidyTunnelsAfterClear(hits: Array<{ x: number; y: number; groupId: number }>): void {
    const seen = new Set<string>();
    const sameBore = (x: number, y: number, groupId: number): boolean =>
      this.tiles[y]?.[x]?.tunnelTube?.groupId === groupId;
    for (const hit of hits) {
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          const sx = hit.x + dx;
          const sy = hit.y + dy;
          if ((dx === 0 && dy === 0) || seen.has(`${sx},${sy}`) || !sameBore(sx, sy, hit.groupId)) continue;
          const run: Coord[] = [];
          const stack: Coord[] = [{ x: sx, y: sy }];
          seen.add(`${sx},${sy}`);
          while (stack.length > 0) {
            const cur = stack.pop()!;
            run.push(cur);
            for (let ny = -1; ny <= 1; ny++) {
              for (let nx = -1; nx <= 1; nx++) {
                const qx = cur.x + nx;
                const qy = cur.y + ny;
                const key = `${qx},${qy}`;
                if ((nx === 0 && ny === 0) || seen.has(key) || !sameBore(qx, qy, hit.groupId)) continue;
                seen.add(key);
                stack.push({ x: qx, y: qy });
              }
            }
          }
          this.tidyTunnelRun(run);
        }
      }
    }
  }

  private tidyTunnelRun(run: Coord[]): void {
    if (run.length === 1) {
      const t = this.tiles[run[0].y][run[0].x];
      t.tunnelTube = undefined;
      t.isTunnel = false;
      this.markTileDirty(run[0].x, run[0].y);
      return;
    }
    const inRun = (x: number, y: number): boolean => run.some((r) => r.x === x && r.y === y);
    for (const c of run) {
      const t = this.tiles[c.y][c.x];
      const tube = t.tunnelTube;
      if (!tube) continue;
      const nbrs: Coord[] = [];
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          if ((dx !== 0 || dy !== 0) && inRun(c.x + dx, c.y + dy)) nbrs.push({ x: c.x + dx, y: c.y + dy });
        }
      }
      if (nbrs.length <= 1) {
        // A run end is a mouth. An existing mouth keeps its facing; a fresh one faces away from the tube.
        if (!tube.isPortal || tube.portalDir === undefined) {
          tube.isPortal = true;
          tube.portalDir = tunnelPortalOutDir(this.tiles, c, nbrs[0], tube.axis);
        }
      } else if (tube.isPortal) {
        tube.isPortal = false;
        tube.portalDir = undefined;
      }
      this.markTileDirty(c.x, c.y);
    }
  }

  private getCorridorApplyHost(): CorridorApplyHost {
    return {
      clearCellForOverwrite: (x, y, actorCiv) => this.clearCellForOverwrite(x, y, actorCiv),
      canPlaceMultiTileAt: (ox, oy, mw, mh, st) => this.canPlaceMultiTileAt(ox, oy, mw, mh, st),
      canPlaceDecreeAt: (t, st) => this.canPlaceDecreeAt(t, st),
      resolveDecreeStructure: (tool, t) => this.resolveDecreeStructure(tool, t),
      resolveDefaultBridgeKind: (roadStyle, era, deepWater, preferred) =>
        this.resolveDefaultBridgeKind(roadStyle, era, deepWater, preferred),
      passesUnderExpressway: (t, roadStyle, prev, next) => this.passesUnderExpressway(t, roadStyle, prev, next),
      canSkipTerritoryRecalc: (coords, chosenId, rTerr, lostLargerTerrRadius) =>
        this.canSkipTerritoryRecalc(coords, chosenId, rTerr, lostLargerTerrRadius),
      collectEditScopeCoords: (tool, coords, plan) => this.collectEditScopeCoords(tool, coords, plan),
      pushEditHistory: (label, cap) => this.pushEditHistory(label, cap),
    };
  }

  public applyTunnelBore(
    bore: { entry: Coord; exit: Coord; interior: Coord[]; axis: 'NS' | 'EW' },
    kind: 'road' | 'rail',
    roadStyle: RoadStyle,
    civId: number,
    plan?: { coords?: Coord[]; dirByKey: Map<string, CardinalDir8>; diagEdgesByKey: Map<string, number>; curveGeomByKey?: Map<string, CurveTileGeom> }
  ): number {
    return applyTunnelBoreInWorld(this, bore, kind, roadStyle, civId, plan);
  }

  public applyBridgeChoice(
    span: { coords: Coord[]; waterDepth: 'shallow' | 'deep'; spanLen: number },
    bridgeKind: BridgeKind,
    civId: number,
    isRail = false,
    plan?: { diagEdgesByKey?: Map<string, number>; curveGeomByKey?: Map<string, CurveTileGeom> },
    canalKeys?: Set<string>
  ): number {
    return applyBridgeChoiceInWorld(this, span, bridgeKind, civId, isRail, plan, canalKeys);
  }

  private noteJunctions(outcome: ToolApplyOutcome, notice: string | undefined): void {
    noteJunctionsOutcome(outcome, notice);
  }

  private gradeSeparateExpressways(drag: Coord[]): string | undefined {
    return gradeSeparateExpresswaysInWorld(this, this.getCorridorApplyHost(), drag);
  }

  /** An auto-built interchange may only take open land and roads, on top of the Interchange decree's site rules. */
  public canAutoInterchangeAt(ox: number, oy: number, sz: number): boolean {
    return canAutoInterchangeAtInWorld(this, this.getCorridorApplyHost(), ox, oy, sz);
  }

  public applyCorridorPlan(
    plan: CorridorDragPlan,
    opts?: { bridgeKind?: BridgeKind; approveTunnel?: boolean; tool?: ToolId; roadStyle?: RoadStyle }
  ): ToolApplyOutcome {
    return applyCorridorPlanInWorld(this, this.getCorridorApplyHost(), plan, opts);
  }

  private applyCorridorInner(
    plan: CorridorDragPlan,
    chosen: Civilization,
    approveTunnel: boolean,
    bridgeKind: BridgeKind = this.activeBridgeKind,
    toolOverride?: ToolId,
    roadStyleOverride?: RoadStyle
  ): ToolApplyOutcome {
    return applyCorridorInnerInWorld(
      this,
      this.getCorridorApplyHost(),
      plan,
      chosen,
      approveTunnel,
      bridgeKind,
      toolOverride,
      roadStyleOverride
    );
  }

  private applyElRail(coords: Coord[], chosen: Civilization): ToolApplyOutcome {
    return applyElRailInWorld(this, this.getCorridorApplyHost(), coords, chosen);
  }

  private applyHsr(coords: Coord[], chosen: Civilization, corridorPlan?: CorridorDragPlan): ToolApplyOutcome {
    return applyHsrInWorld(this, this.getCorridorApplyHost(), coords, chosen, corridorPlan);
  }

  private applyAerialLine(
    tool: 'civ_gondola_line' | 'civ_cable_car_line' | 'civ_funicular_line',
    coords: Coord[],
    chosen: Civilization
  ): ToolApplyOutcome {
    return applyAerialLineInWorld(this, this.getCorridorApplyHost(), tool, coords, chosen);
  }

  private applyExplicitTunnel(
    tool: 'civ_road_tunnel' | 'civ_rail_tunnel',
    coords: Coord[],
    chosen: Civilization
  ): ToolApplyOutcome {
    return applyExplicitTunnelInWorld(this, this.getCorridorApplyHost(), tool, coords, chosen);
  }

  private applySunkenHighway(coords: Coord[], chosen: Civilization): ToolApplyOutcome {
    return applySunkenHighwayInWorld(this, this.getCorridorApplyHost(), coords, chosen);
  }

  private applyParkCap(coords: Coord[], chosen: Civilization): ToolApplyOutcome {
    return applyParkCapInWorld(this, coords, chosen);
  }

  private applyBikeLane(coords: Coord[], chosen: Civilization): ToolApplyOutcome {
    return applyBikeLaneInWorld(this, coords, chosen);
  }

  private getToolApplyHost(): ToolApplyHost {
    return {
      getSculptStroke: () => this.sculptStroke,
      allUnderViaduct: (coords) => this.allUnderViaduct(coords),
      applyAerialLine: (tool, coords, chosen) => this.applyAerialLine(tool, coords, chosen),
      applyBikeLane: (coords, chosen) => this.applyBikeLane(coords, chosen),
      applyCorridorInner: (plan, chosen, approveTunnel, bridgeKind, toolOverride, roadStyleOverride) =>
        this.applyCorridorInner(plan, chosen, approveTunnel, bridgeKind, toolOverride, roadStyleOverride),
      applyElRail: (coords, chosen) => this.applyElRail(coords, chosen),
      applyExplicitTunnel: (tool, coords, chosen) => this.applyExplicitTunnel(tool, coords, chosen),
      applyHsr: (coords, chosen, corridorPlan) => this.applyHsr(coords, chosen, corridorPlan),
      applyParkCap: (coords, chosen) => this.applyParkCap(coords, chosen),
      applySunkenHighway: (coords, chosen) => this.applySunkenHighway(coords, chosen),
      canPlaceDecreeAt: (t, st) => this.canPlaceDecreeAt(t, st),
      canPlaceMultiTileAt: (ox, oy, mw, mh, st, rot) => this.canPlaceMultiTileAt(ox, oy, mw, mh, st, rot),
      canPlaceViaductStation: (t) => this.canPlaceViaductStation(t),
      canRelaxFootprint: (st, ox, oy) => this.canRelaxFootprint(st, ox, oy),
      canSkipTerritoryRecalc: (coords, chosenId, rTerr, lostLargerTerrRadius) =>
        this.canSkipTerritoryRecalc(coords, chosenId, rTerr, lostLargerTerrRadius),
      canZoneTile: (t, allowSingleReplace) => this.canZoneTile(t, allowSingleReplace),
      clearCellForOverwrite: (x, y, actorCiv) => this.clearCellForOverwrite(x, y, actorCiv),
      depositRefusal: (tool, coords) => this.depositRefusal(tool, coords),
      footprintUnderViaduct: (ox, oy, mw, mh, st) => this.footprintUnderViaduct(ox, oy, mw, mh, st),
      getBoundingRect: (coords) => this.getBoundingRect(coords),
      getToolZoneCategory: (tool) => this.getToolZoneCategory(tool),
      isUniqueLandmarkAlreadyBuilt: (civId, st) => this.isUniqueLandmarkAlreadyBuilt(civId, st),
      keptCemeteryReason: (coords) => this.keptCemeteryReason(coords),
      makeSmiteClearPredicate: (chosenId, undergroundOnly) => this.makeSmiteClearPredicate(chosenId, undergroundOnly),
      passesUnderExpressway: (t, roadStyle, prev, next) => this.passesUnderExpressway(t, roadStyle, prev, next),
      placedByRelaxedFootprint: (ox, oy, mw, mh, st) => this.placedByRelaxedFootprint(ox, oy, mw, mh, st),
      placementVeto: (st, x, y, w, h) => this.placementVeto(st, x, y, w, h),
      removePartnerLane: (c, lane, deckTaken, isClearable) => this.removePartnerLane(c, lane, deckTaken, isClearable),
      resolveDecreeStructure: (tool, t) => this.resolveDecreeStructure(tool, t),
      resolveDefaultBridgeKind: (roadStyle, era, deepWater, preferred) =>
        this.resolveDefaultBridgeKind(roadStyle, era, deepWater, preferred),
      resolveNextZoneDensity: (t, targetZone, single) => this.resolveNextZoneDensity(t, targetZone, single),
      roadMaxLevel: () => this.roadMaxLevel(),
      tidyTunnelsAfterClear: (hits) => this.tidyTunnelsAfterClear(hits),
      viaductInTheWay: (t, st) => this.viaductInTheWay(t, st),
      withTwinRamps: (coords) => this.withTwinRamps(coords),
    };
  }

  private applyToolInner(tool: ToolId, coords: Coord[], opts?: ToolApplyOptions): ToolApplyOutcome {
    return applyToolInWorld(this, this.getToolApplyHost(), tool, coords, opts);
  }

  public getOracles(): OracleReport[] {
    return generateOracleReports(this);
  }

  private recordHistorySample(sysOpt?: CitySystemsReport): void {
    const totalPop = this.civs.reduce((s, c) => s + c.population, 0);
    const chosen = this.getChosenCiv();
    const chosenPop = chosen.population;
    const alive = this.civs.filter((c) => c.isAlive);
    const avgEra = alive.length > 0 ? alive.reduce((s, c) => s + c.era, 0) / alive.length : 1;
    // The sample runs at the start of a world tick, so the latest report is the previous tick's last pass. Reusing it
    // spares a third full evaluateCitySystems (~20 ms) on every sample tick. Only right after a load is there none.
    const sys =
      sysOpt ??
      getLatestCitySystemsReport(this, chosen.id) ??
      evaluateCitySystems(this, { reuseBorders: true }).get(chosen.id);
    this.history.push({
      year: this.paceYear, // the year players see (formatGameDate); the season beside it
      season: this.season,
      tick: this.totalTicks,
      totalPop,
      chosenPop,
      faith: Math.round(this.faith),
      avgEra: Number(avgEra.toFixed(2)),
      gold: Math.round(chosen.gold),
      landValue: sys?.avgLandValue ?? 45,
      pollution: sys?.avgPollution ?? 0,
      traffic: sys?.avgTraffic ?? 0,
      transit: sys?.transitPct ?? 0,
      bondDebt: getTotalBondDebt(chosen),
    });
    if (this.history.length > 60) this.history.shift();
  }

  public toSnapshot(): WorldSnapshot {
    return buildWorldSnapshot(this, {
      year: this.year,
      month: this.month,
    });
  }

  public restoreFromSnapshot(snap: WorldSnapshot, skipCityEval = false): void {
    this.finishWorldTick(); // never record or edit a world whose macro tick is half done
    // Edit diffs belong to the world they were recorded in.
    this.undoStack = [];
    this.redoStack = [];
    this.lotPreview = null;
    // Fires, crimes, and non-parade transient events never carry onto another map; active parades persist via `savedParades`.
    // (Venue events are rebuilt from the saved tourism schedule on the next tick.)
    this.incidents = [];
    this.events = sanitizeSavedParades(snap.savedParades, MAP_SIZE);
    this.pendingWarNews = undefined;
    resetIncidentRuntime(this);
    resetEventsRuntime(this);
    this.worldName = snap.worldName ?? 'Restored World';
    this.climate = normalizeWorldClimate(snap.climate);
    this.mapPreset =
      typeof snap.mapPreset === 'string' && snap.mapPreset in MAP_PRESET_INFO
        ? (snap.mapPreset as MapPreset)
        : 'living_pantheon';
    this.lastNewYearFireworksYear = undefined;
    this.lastNewYearFireworksTick = undefined;
    this.year = snap.year ?? 1;
    this.month = typeof snap.month === 'number' && Number.isFinite(snap.month) ? snap.month : 1;
    this.totalTicks = snap.totalTicks ?? 0;
    // Calendar pacing. Saves from before it ran one calendar month per tick, so their year/month *are* the pace
    // clock; the visible calendar resumes from the start of the saved month on the default (~1 h) cycle.
    this.yearLengthTicks = normalizeYearLengthTicks(snap.yearLengthTicks, CALENDAR_DEFAULTS.yearLengthTicks);
    if (typeof snap.worldSeed === 'number' && Number.isFinite(snap.worldSeed)) this.worldSeed = snap.worldSeed;
    this.paceYear = typeof snap.paceYear === 'number' && Number.isFinite(snap.paceYear) ? snap.paceYear : this.year;
    this.paceMonth =
      typeof snap.paceMonth === 'number' && snap.paceMonth >= 1 && snap.paceMonth <= 12
        ? Math.floor(snap.paceMonth)
        : Math.max(1, Math.min(12, Math.floor(this.month) || 1));
    // Pace year length is not saved: scenario worlds run on 12 ticks, every other world on the default (96). Saves
    // from before the sub-month counter resume at the start of their pace month.
    this.paceYearTicks = normalizePaceYearTicks(
      snap.activeScenario ? SCENARIO_PACE_YEAR_TICKS : CALENDAR_DEFAULTS.paceYearTicks
    );
    const pmt = snap.paceMonthTick;
    this.paceMonthTick =
      typeof pmt === 'number' && Number.isInteger(pmt) && pmt >= 0 && pmt < paceMonthTicks(this.paceYearTicks) ? pmt : 0;
    this.calendarTick = typeof snap.calendarTick === 'number' ? snap.calendarTick : -1;
    this.syncCalendarTickFromMonth();
    this.applyCalendarTick();
    // The player's Calendar Pace choice wins over the save's (see CALENDAR_DEFAULTS.playerYearLengthTicks), except for
    // a scenario world, which always runs on the Classic year.
    if (snap.activeScenario) this.setYearLengthTicks(SCENARIO_YEAR_LENGTH_TICKS);
    else if (CALENDAR_DEFAULTS.playerYearLengthTicks !== null) this.setYearLengthTicks(CALENDAR_DEFAULTS.playerYearLengthTicks);

    applyWorldSnapshotBody(this, snap, skipCityEval, {
      setEntityIdCounter: (nextId) => {
        this.entityIdCounter = nextId;
      },
      syncChosenPantheonState: () => {
        this.syncChosenPantheonState();
      },
    });
  }

  public serialize(): string {
    return serializeWorld(this, {
      year: this.year,
      month: this.month,
    });
  }

  public static deserialize(json: string): WorldState {
    return deserializeWorld(
      json,
      (preset, seed) => new WorldState(preset, seed, true),
      (world) => {
        world.deferredResults = [];
        world.deferredIndependent = [];
      }
    );
  }
}
