import { effectiveDesignSeed } from '../sim/designSeed.ts';
import { LOT_DESIGN_COST } from '../sim/engine.ts';
import { SoundEngine } from '../audio.ts';
import { CASINO_THEME_DEFS } from '../sim/nightlife.ts';
import {
  REZONE_CONVERSION_MIN_DEMAND,
  SKYSCRAPER_UPGRADE_MIN_DEMAND,
  ZONE_UPGRADE_MIN_DEMAND,
  computeCityAttractiveness,
  computeEconomyBreakdown,
  diagnoseTileUpgrade,
  highestSupportedTier,
  isProtectedSkyscraper,
} from '../sim/civAi.ts';
import { getCompassHeadingLabel } from '../render/isoMath.ts';
import { formatChipRate, formatPopCount, formatPopGrowth } from './rateText.ts';
import { installMetricsOverflowArrows } from './topBarOverflow.ts';
import { canInspectRoutesOnTile, computeRouteQueryLinks, renderRouteViewHtml } from '../render/routeQuery.ts';
import { isManagedIntersection } from '../sim/trafficSolver.ts';
import type { RouteQueryPanel } from './routeQueryPanel.ts';
import { getLatestCitySystemsReport, getRushHourPhase, jobsProvidedBy } from '../sim/citySystems.ts';
import {
  BRIDGE_KIND_DEFS,
  CAMPUS_STRUCTURES,
  ERA_DEFS,
  LANDFILL_MAX_LOT_DIM,
  MAX_ERA,
  MAX_UPGRADE_LEVEL,
  MILITARY_STANCE_DEFS,
  MUSTER_ROLE_DEFS,
  OVERLAY_DEFS,
  ROAD_STYLE_DEFS,
  PARK_STYLE_DEFS,
  PLAZA_STYLE_DEFS,
  CANAL_STYLE_DEFS,
  PARK_CAP_STYLE_DEFS,
  STRUCTURE_DEFS,
  THEME_PARK_STRUCTURES,
  TOOL_DEFS,
  WAR_RELIC_DEFS,
  WAR_RELIC_ORDER,
  ZONE_META,
  getEffectiveRoadStyle,
  getFixedMultiTileDims,
  getStructureDensityTier,
  getLandmarkUnlockStatus,
  getMultiTileSize,
  getStructureServiceRadius,
  getStructureZoneCategory,
  getUnitVeterancyRank,
  lotAreaRatio,
  isMilitaryTool,
  isMultiTile,
  isMultiTile2x2,
  isRotatableBuildingTool,
  isSizableDecreeTool,
  isSizableLandfillTool,
  isWaterPipeEra,
  SERVICE_RADIUS_GROWTH_PER_LEVEL,
  isViaductStation,
  ruinsLabel,
} from '../sim/constants.ts';
import { tileStyleEra } from '../render/styleEra.ts';
import { describeExplicitWorldStyleBuilding } from '../render3d/buildings/worldStyles.ts';
import { describeCivicWaterfrontBuilding, describeRciExpansionBuilding, describeRealWorldBuilding } from '../render3d/buildings/registry.ts';
import { canLotRedesign } from '../render3d/buildings/designCatalog.ts';
import { computeDistrictSummaries, getDistrictForTile, DISTRICT_POLICY_DEFS, DISTRICT_POLICY_ORDER, DISTRICT_SPEC_DEFS, DISTRICT_THEME_DEFS } from '../sim/districts.ts';
import { RELIEF_CONFIG, activeReliefSitesForCiv, getRestorableDisasterLosses } from '../sim/disasterRecovery.ts';
import { canIssueDisasterReliefBond } from '../sim/finance.ts';
import {
  computeDesirability,
  declineScoreThreshold,
  isInDeclineGrace,
  isInUpgradeGrace,
  shouldDecline,
} from '../sim/desirability.ts';
import { canRedevelopTile } from '../sim/neighborhoods.ts';
import { densityHeadline, explainTierDemand, getCivTierMix } from '../sim/densityDemand.ts';
import { getCachedHappiness } from '../sim/happiness.ts';
import { getStandingWith } from '../sim/diplomacy.ts';
import { WorldState } from '../sim/engine.ts';
import { generateCityHeadlines } from '../sim/newsTicker.ts';
import { computeConstructionRate, formatConstructionInspectorSummary } from '../sim/construction.ts';
import { isVacant, vacantBuildingNotice } from '../sim/vacancy.ts';
import {
  DEITY_ASPECT_DEFS,
  MEGA_WONDER_DEFS,
  getAspectMiracleBonus,
  getMegaWonderUnlockStatus,
  isMegaWonder,
  type MegaWonderId,
  miracleFaithCost,
  miracleCooldownMessage,
  miracleRechargeRemaining,
} from '../sim/pantheon.ts';
import { getNightModifiers, getSeasonalModifiers } from '../sim/seasons.ts';
import { formatGameDate } from '../sim/calendar.ts';
import { aerialLinesAtStation } from '../sim/aerialTransit.ts';
import { SCENARIO_DEFS, scenarioTimeLeftLabel } from '../sim/scenarios.ts';
import { DISASTER_DEFS, hurricaneExposure, hurricaneExposureText } from '../sim/telegraphedDisasters.ts';
import { getSeaLevelSurgeProfile } from '../sim/seaLevel.ts';
import { REGIONAL_MEGAPROJECT_DEFS } from '../sim/regionalMegaprojects.ts';
import type { DraftPlanEvaluation } from '../sim/draftPlan.ts';
import { BATTERY_MAX_MW, BATTERY_YARD_MWH, storageCapacityMwh } from '../sim/cleanTech/storage.ts';
import { ecoArcologyYield } from '../sim/cleanTech/ecoArcology.ts';
import { skybridgeLinks } from '../sim/cleanTech/skybridge.ts';
import {
  HELIO_MW,
  HELIO_NIGHT_FRAC,
  HELIO_WINTER_MULT,
  OFFSHORE_MW,
  OFFSHORE_SUMMER_MULT,
  OFFSHORE_WINTER_MULT,
  heliostatClimateMult,
  powerSourceCapacityMw,
} from '../sim/utilities/power.ts';
import { renderTrendsPanel, trendsKey } from './chronicleDashboard.ts';
import { TimelapsePlayer } from './timelapsePlayer.ts';
import { cemeteryLotCapacity, hasDeathcareRoadAccess } from '../sim/deathcare.ts';
import { hasShelterUtilityAccess, homelessnessRemedy, shelterLotCapacity } from '../sim/homelessness.ts';
import { getDepartmentBudgetMult } from '../sim/constants.ts';
import { citizenFeedKey, renderCitizenFeedHtml } from './citizenFeedView.ts';
import { generateCitizenFeed } from '../sim/citizenFeed.ts';
import { isCoastalLowlandTile, isTileProtectedFromSeaLevel } from '../sim/seaLevel.ts';
import { isCrisisEnabled } from '../sim/crisisSettings.ts';
import {
  getSmartCategoryForTool,
  getToolMinEra,
  recommendSmartToolForTile,
} from '../sim/smartTools.ts';
import { ToolPalette, isPaletteBlockedByScreen } from './toolPalette.ts';
import { toolCostForState } from './toolCost.ts';
import { browserStorage } from './blueprintStorage.ts';
import { readRecentTools } from './recentTools.ts';
import { getEffectiveMilitaryStance } from '../sim/units.ts';
import { isCoalMineToolVisible, isOilToolVisible, isWorkingRefinery } from '../sim/mineSites.ts';
import { coalChipView, coalInspectorText, coalStockKey, displayedGoldRate, goldLedgerHtml, goldRateTooltip } from './coalDisplay.ts';
import { oilChipView, oilInspectorText, oilStockKey, refineryInspectorText } from './oilDisplay.ts';
import { dockInspectorText, foodChipTitle, foodNetWithSources, foodStoresFull, lodgeInspectorText, shoalInspectorText } from './fishGameDisplay.ts';
import { docksNearShoals, nearestFinishedDock, nearestShoalDistance } from '../sim/fishing.ts';
import { HUNT_RANGE, deerNear, habitatCount, herdCap } from '../sim/hunting.ts';
import { isStage3Commercial } from '../sim/supplyChain.ts';
import { computeTreasuryPensionDrag } from '../sim/workforce.ts';
import {
  SERVICE_MAX_LEVEL,
  type TransitCorridorKind,
  corridorUpgradeCost,
  getServiceCoverage,
  getServiceReach,
  getServiceStrength,
  getStationLoad,
  isCapacityService,
  isUpgradeableCampusBuilding,
  isUpgradeableSocialFacility,
  campusLevelScale,
  tileHousingCapacity,
  isResidentialServiceTarget,
  isUpgradeableTransitBuilding,
  isUpgradeableWasteFacility,
  roadUpgradeCost,
  serviceLevel,
  serviceUpgradeCost,
  transitBuildingUpgradeCost,
  type ServiceKind,
} from '../sim/serviceCapacity.ts';
import { protectionStatus } from '../sim/incidents.ts';
import { eventAtTile, isEventVenue } from '../sim/events.ts';
import { venueEventDetailHtml } from './eventsView.ts';
import { campusSynergyInspectorText } from '../sim/campusSynergy.ts';
import { REUSE_SOURCES, reuseFee } from '../sim/cleanTech/adaptiveReuse.ts';
import { themeParkSynergyInspectorText } from '../sim/themeParkSynergy.ts';
import { getTourismInfrastructureUpkeep, isUnexploredRuin } from '../sim/tourism.ts';
// [feat-aviation]
import { aviationInspectorHtml } from './aviationInspector.ts';
import { seaportInspectorHtml } from './seaportInspector.ts';
import { reserveInspectorForTile } from './reserveInspector.ts';
import { waterfrontInspectorHtml } from './waterfrontInspector.ts';
import { stackInspectorCards } from './inspectorCards.ts';
// [/feat-aviation]
// [review-fix] one-line incident / airport notes for the dock's Living Inspector and the floating Inspect card
import { inspectNotes, type InspectNote } from './inspectNotes.ts';
import { parseSmartToolClick } from './smartToolClick.ts';
import { inspectActionsFor, renderInspectActionsHtml } from './inspectActions.ts';
import { buildProblemGroups, createRuinLotCache, weakestServiceGap, type ProblemGroups } from './problemsModel.ts';
import { renderLayerFixHtml } from './problemsView.ts';
import { getServiceOverlayKind } from '../render/serviceOverlay.ts';
import { ProblemsPanel } from './problemsPanel.ts';
import { findUpgradeButton, forwardInspectorAction } from './upgradeButton.ts';
import './reviewFixes.css';
import './panel.css';
import { OVERLAY_COPY, showsTrafficTools } from './overlayGroups.ts';
import { terrainEffectsText } from './terrainCombatTips.ts';
import { disposalCapacityPerTick } from '../sim/utilities/waste.ts';
import { educationInspectorText } from '../sim/education.ts';
import { UTILITY_LAYER_LEGEND, getUtilityLayer, type UtilityLayer } from '../render/utilityOverlay.ts';
import { utilityInspectorInfo } from './utilityReport.ts';
import { MilestoneBanner } from './milestoneBanner.ts';
import {
  AdaptiveReuseChoice,
  ArtifactTheme,
  CameraRotation,
  CivDoctrine,
  EraId,
  MAP_SIZE,
  MusterRoleChoice,
  OverlayMode,
  RoadAutoZoneChoice,
  ParkStyle,
  ParkCapStyle,
  PlazaStyle,
  CanalStyle,
  CasinoTheme,
  RoadStyle,
  StructureType,
  SurveyGridMode,
  Tile,
  ToolId,
  ZoneDensity,
} from '../types.ts';

function formatArtifactThemeLabel(theme: ArtifactTheme | string): string {
  switch (theme) {
    case 'ancient_solar':
      return 'Ancient Solar';
    case 'sunken_maritime':
      return 'Sunken Maritime';
    case 'arcane_astral':
      return 'Arcane Astral';
    case 'imperial_civic':
      return 'Imperial Civic';
    default:
      return String(theme ?? 'Unknown');
  }
}

function esc(str: unknown): string {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/** One line of the tile inspector: a short label and a plain-language value (the caller escapes both). */
export interface InspectorTextRow {
  label: string;
  value: string;
}

const fmtNum = (n: number): string => Math.round(n).toLocaleString('en-US');
const signedPct = (mult: number): string => `${mult >= 1 ? '+' : '-'}${Math.abs(Math.round((mult - 1) * 100))}%`;

/**
 * Inspector lines for the clean-tech buildings: battery parks (what the grid has stored), offshore wind and heliostat
 * towers (what they make right now and why), eco-arcologies (what they give the city), skybridge ends (where the walkway
 * goes) and converted warehouses ("Converted from ..."). Returns nothing for any other tile, so the inspector can ask
 * every tile. Pure: it reads the world and changes nothing.
 */
export function cleanTechInspectorRows(state: WorldState, tile: Tile): InspectorTextRow[] {
  const rows: InspectorTextRow[] = [];
  const ax = tile.multiTileOrigin?.x ?? tile.x;
  const ay = tile.multiTileOrigin?.y ?? tile.y;
  const anchor = state.tiles[ay]?.[ax] ?? tile;
  const owner = anchor.ownerCivId !== null ? state.getCiv(anchor.ownerCivId) : undefined;
  const st = tile.structure;
  const finished = anchor.buildProgress >= 100;

  if (tile.adaptedFrom !== undefined) {
    rows.push({ label: '🔄 Reuse', value: `Converted from ${STRUCTURE_DEFS[tile.adaptedFrom]?.label ?? 'an older building'}` });
  }

  if (st === 'battery_park' && owner) {
    if (anchor.buildProgress < 80) {
      rows.push({ label: '🔋 Storage', value: 'Starts storing power when it is finished.' });
    } else {
      const cap = storageCapacityMwh(state, owner);
      const stored = Math.max(0, Math.min(cap, owner.gridStorageMwh ?? 0));
      const moved = owner.gridStorageTick === state.totalTicks ? stored - (owner.gridStorageBaseMwh ?? stored) : 0;
      const flow = moved > 0.5 ? ' · charging' : moved < -0.5 ? ' · discharging' : '';
      rows.push({ label: '🔋 Storage', value: `Stored ${fmtNum(stored)} / ${fmtNum(cap)} MWh${flow}` });
      rows.push({
        label: 'This Yard',
        value: `Holds ${fmtNum(BATTERY_YARD_MWH)} MWh and moves up to ${fmtNum(BATTERY_MAX_MW)} MW. Spare power fills it; it covers shortfalls at night and in winter.`,
      });
    }
  }

  if ((st === 'offshore_wind' || st === 'heliostat_tower') && owner) {
    if (anchor.buildProgress < 80) {
      rows.push({ label: '⚡ Output', value: 'Starts making power when it is finished.' });
    } else {
      const mw = powerSourceCapacityMw(state, owner, anchor);
      if (st === 'offshore_wind') {
        const why =
          state.season === 'Winter'
            ? `winter storms feed it (${signedPct(OFFSHORE_WINTER_MULT)})`
            : state.season === 'Summer'
              ? `calm summer air trims it (${signedPct(OFFSHORE_SUMMER_MULT)})`
              : 'steady sea wind';
        rows.push({ label: '🌬️ Output', value: `${fmtNum(mw)} MW now of ${fmtNum(OFFSHORE_MW)} MW rated · ${why}` });
      } else {
        const sun = heliostatClimateMult(state);
        const climate = sun > 1.05 ? `a sunny climate (${signedPct(sun)})` : sun < 0.95 ? `a cloudy climate (${signedPct(sun)})` : 'an average climate';
        const night = getNightModifiers(state.dayTime).nightFactor;
        const when =
          night >= 0.5
            ? `molten salt keeps ${Math.round(HELIO_NIGHT_FRAC * 100)}% running overnight`
            : state.season === 'Winter'
              ? `short winter days (${signedPct(HELIO_WINTER_MULT)})`
              : 'full daylight';
        rows.push({ label: '☀️ Output', value: `${fmtNum(mw)} MW now of ${fmtNum(HELIO_MW)} MW in full sun · ${climate}, ${when}` });
      }
    }
  }

  if (st === 'eco_arcology') {
    const y = ecoArcologyYield(state, anchor);
    if (y.housing + y.jobs + y.foodUnits + y.powerMw <= 0) {
      rows.push({
        label: '🌿 Arcology',
        value: finished
          ? 'Not running: it needs power to house, employ and feed people.'
          : 'Not running yet: it must be finished and powered.',
      });
    } else {
      rows.push({
        label: '🌿 Arcology',
        value: `Homes ${fmtNum(y.housing)} people · ${fmtNum(y.jobs)} jobs · ${fmtNum(y.foodUnits)} food · ${fmtNum(y.powerMw)} MW of power`,
      });
    }
  }

  // A bridge is held by one tower's tile, so either end can show it; only high-rises can carry one.
  if (anchor.ownerCivId === state.chosenCivId && finished && (anchor.skybridgeTo !== undefined || getStructureDensityTier(st) === 3)) {
    const ends: string[] = [];
    for (const l of skybridgeLinks(state)) {
      let ox: number;
      let oy: number;
      if (l.ax === ax && l.ay === ay) {
        ox = l.bx;
        oy = l.by;
      } else if (l.bx === ax && l.by === ay) {
        ox = l.ax;
        oy = l.ay;
      } else continue;
      const other = state.tiles[oy]?.[ox];
      const label = other && other.structure !== 'none' ? STRUCTURE_DEFS[other.structure].label : 'a tower';
      ends.push(`${label} at (${ox}, ${oy}), ${l.span} tiles across`);
    }
    if (ends.length > 0) {
      rows.push({ label: ends.length > 1 ? '🌉 Skybridges' : '🌉 Skybridge', value: `Glass walkway to ${ends.join('; ')}` });
    }
  }
  return rows;
}

export function canRotateTool(tool: ToolId): boolean {
  return (
    isRotatableBuildingTool(tool) ||
    tool === 'civ_interchange_t' ||
    tool === 'civ_interchange_clover' ||
    tool === 'civ_highway_ramp' ||
    tool === 'civ_roundabout_grand' ||
    tool === 'civ_interchange_diamond' ||
    tool === 'civ_interchange_trumpet' ||
    tool === 'civ_interchange_stack' ||
    tool === 'civ_avenue_tram_corridor'
  );
}

export class HudView {
  private cityNameLabel = document.getElementById('city-name-label')!;
  private dateLabel = document.getElementById('hud-date')!;
  private rushPhaseBadge = document.getElementById('hud-rush-phase')!;
  private seasonModPill = document.getElementById('hud-season-mod');
  private nightModPill = document.getElementById('hud-night-mod');
  private eraBadge = document.getElementById('hud-era-badge')!;
  private patronChipBtn = document.getElementById('hud-patron-chip') as HTMLButtonElement | null;
  private faithLabel = document.getElementById('hud-faith')!;
  private faithBar = document.getElementById('hud-faith-bar')!;
  private foodLabel = document.getElementById('hud-food')!;
  private foodRateLabel = document.getElementById('hud-food-rate')!;
  private woodLabel = document.getElementById('hud-wood')!;
  private woodRateLabel = document.getElementById('hud-wood-rate')!;
  private stoneLabel = document.getElementById('hud-stone')!;
  private stoneRateLabel = document.getElementById('hud-stone-rate')!;
  private coalChip = document.getElementById('hud-coal-chip')!;
  private coalLabel = document.getElementById('hud-coal')!;
  private coalRateLabel = document.getElementById('hud-coal-rate')!;
  private oilChip = document.getElementById('hud-oil-chip')!;
  private oilLabel = document.getElementById('hud-oil')!;
  private oilRateLabel = document.getElementById('hud-oil-rate')!;
  private goldLabel = document.getElementById('hud-gold')!;
  private goldRateLabel = document.getElementById('hud-gold-rate')!;
  private knowLabel = document.getElementById('hud-know')!;
  private knowRateLabel = document.getElementById('hud-know-rate')!;
  private popLabel = document.getElementById('hud-pop')!;
  /** The chip's two parts: the count, and the growth (or "Full") that the narrow top bar drops first. */
  private popCount = document.getElementById('hud-pop-count')!;
  private popGrowth = document.getElementById('hud-pop-growth')!;

  private chosenCardTitle = document.getElementById('chosen-card-title')!;
  private eraProgressLabel = document.getElementById('era-progress-label')!;
  private eraProgressBar = document.getElementById('era-progress-bar')!;
  private rciDemandBar = document.getElementById('rci-demand-bar')!;
  private growthAppealLabel = document.getElementById('growth-appeal-label')!;
  private growthRateBadge = document.getElementById('growth-rate-badge')!;
  private progCityAppeal = document.getElementById('prog-city-appeal') as HTMLProgressElement;
  private growthBalanceStrip = document.getElementById('growth-balance-strip')!;
  private growthBuildList = document.getElementById('growth-build-list')!;
  // Declared after `growthBuildList`: field initialisers run in declaration order.
  private problemsPanel = new ProblemsPanel({
    list: this.growthBuildList,
    badge: document.getElementById('problems-badge'),
    empty: document.getElementById('problems-empty'),
    pins: document.getElementById('minimap-pins'),
  });
  private ruinCache = createRuinLotCache();
  private empireTelemetryRow = document.getElementById('empire-telemetry-row')!;
  private censusPanel = document.getElementById('city-census-panel')!;
  private standingsMini = document.getElementById('civ-standings-mini')!;
  private regionalMini = document.getElementById('regional-telemetry-mini');
  private atmoTimeReadout = document.getElementById('atmo-time-readout');
  private atmoModifiersSummary = document.getElementById('atmo-modifiers-summary');

  private oracleBadge = document.getElementById('oracle-badge')!;
  private bannerToolName = document.getElementById('banner-tool-name')!;
  private bannerToolDesc = document.getElementById('banner-tool-desc')!;
  private rotateBuildingBtn = document.getElementById('btn-rotate-building') as HTMLButtonElement | null;
  private roadCurveModeBtn = document.getElementById('btn-road-curve-mode') as HTMLButtonElement | null;
  private flyoutRoadCurveBtn = document.getElementById('btn-flyout-road-curve') as HTMLButtonElement | null;
  private roadCurveEnabled = false;
  private inspectorEl = document.getElementById('tile-inspector')!;
  /** The Fix / Upgrade / Demolish strip above the inspector; null under the stub documents some tests use. */
  private inspectActionsEl = document.getElementById('inspect-actions');
  private lastInspectActionsHtml = '';
  // [review-fix] floating Inspect card note + dock scroll bookkeeping
  private lastHudState: WorldState | null = null;
  /** The running game, for the prices in the Ctrl+K palette. */
  private paletteState: WorldState | null = null;
  private inspectCardEl: HTMLElement | null = null;
  private inspectCardObserver: MutationObserver | null = null;
  private tickerBtn = document.getElementById('ticker-msg-btn') as HTMLButtonElement;
  private tickerTrack = document.getElementById('ticker-track');
  private tickerPauseBtn = document.getElementById('ticker-pause') as HTMLButtonElement | null;
  private scenarioPill = document.getElementById('scenario-objectives-pill');
  private disasterPill = document.getElementById('disaster-alert-pill') as HTMLButtonElement | null;
  private disasterQuickCard = document.getElementById('disaster-quick-card');
  private megaprojectPill = document.getElementById('megaproject-pill') as HTMLButtonElement | null;
  private disasterQuickDismissedId: string | null = null;
  private disasterQuickPinnedOpen = false;
  private lastQuickCardHtml = '';
  private lastDraftPlanKey = '';
  private lastDistrictBrushKey = '';
  private lastInspectorHtml = '';
  private draftPlanBtn = document.getElementById('btn-draft-plan') as HTMLButtonElement | null;
  private draftPlanBar = document.getElementById('draft-plan-bar');
  private draftPlanTitle = document.getElementById('draft-plan-title');
  private draftPlanSummary = document.getElementById('draft-plan-summary');
  private draftCommitBtn = document.getElementById('btn-draft-commit') as HTMLButtonElement | null;
  private draftUndoBtn = document.getElementById('btn-draft-undo') as HTMLButtonElement | null;
  private draftClearBtn = document.getElementById('btn-draft-clear') as HTMLButtonElement | null;
  private draftSaveBtn = document.getElementById('btn-draft-save') as HTMLButtonElement | null;
  private draftExitBtn = document.getElementById('btn-draft-exit') as HTMLButtonElement | null;
  private followCamTitle = document.getElementById('follow-cam-title');
  private followCamBody = document.getElementById('follow-cam-body');
  private lastFollowBodyHtml = '';
  private activeHeadlineIdx = 0;
  private tickerPaused = false;
  private chronicleCount = document.getElementById('chronicle-count')!;
  private chronicleLedgerSummary = document.getElementById('chronicle-ledger-summary')!;
  private chronicleHistoryList = document.getElementById('chronicle-history-list')!;
  private statusLiveEl = document.getElementById('toolbar-status')!;

  private overlayLegend = document.getElementById('overlay-legend')!;
  private legendLow = document.getElementById('legend-low')!;
  private legendGrad = document.getElementById('legend-grad')!;
  private legendHigh = document.getElementById('legend-high')!;
  private legendTitle = document.getElementById('overlay-legend-title');
  private legendNote = document.getElementById('overlay-legend-note');
  private layersFixSlot = document.getElementById('layers-fix-slot');
  private activeOverlay: OverlayMode = 'none';
  private lastProblemGroups: ProblemGroups | undefined;
  private lastLayerFixHtml = '';
  private trafficLensSlot = document.getElementById('traffic-lens-slot');
  private serviceKindPicker = document.getElementById('service-kind-picker');
  private utilityLayerPicker = document.getElementById('utility-layer-picker');
  private landValueLayerPicker = document.getElementById('land-value-layer-picker');
  private landValueSubMode: 'landValue' | 'pollution' = 'landValue';
  private roadStyleCard = document.getElementById('road-style-card')!;
  private roadPickerMeta = document.getElementById('road-picker-meta')!;
  private militaryCommandCard = document.getElementById('military-command-card')!;
  private parkStyleCard = document.getElementById('park-style-card')!;
  private plazaStyleCard = document.getElementById('plaza-style-card');
  private canalStyleCard = document.getElementById('canal-style-card');
  private parkCapStyleCard = document.getElementById('park-cap-picker-card');
  private reuseTargetCard = document.getElementById('reuse-target-card');
  private casinoThemeCard = document.getElementById('casino-theme-card')!;
  private districtBrushCard = document.getElementById('district-brush-card')!;
  private parkPickerMeta = document.getElementById('park-picker-meta')!;
  private plazaPickerMeta = document.getElementById('plaza-picker-meta');
  private canalPickerMeta = document.getElementById('canal-picker-meta');
  private parkCapPickerMeta = document.getElementById('park-cap-picker-meta');
  private reuseTargetMeta = document.getElementById('reuse-target-meta');
  private militaryPickerMeta = document.getElementById('military-picker-meta')!;
  private milSquadStatus = document.getElementById('mil-squad-status')!;
  private milRelicsCount = document.getElementById('mil-relics-count')!;
  private milRelicsToolbar = document.getElementById('mil-relics-toolbar')!;
  private invasionAlertBar = document.getElementById('invasion-alert-bar')!;
  private invasionAlertText = document.getElementById('invasion-alert-text')!;
  private dismissedInvasionId: number | null = null;
  private lastAnnouncedInvasionId: number | null = null;
  private selectedSquadCount = 0;
  private lastTickerHtml = '';
  private lastTickerBtnText = '';
  private lastTickerBtnClass = '';
  private lastTickerFocusKey = '';
  private lastScenarioHtml = '';
  private lastScenarioHidden: boolean | null = null;
  private lastLedgerHtml = '';
  private lastChronicleHtml = '';
  private lastChronicleCountText = '';
  private chroniclePopover = document.getElementById('chronicle-popover');
  private chronicleLogPanel = document.getElementById('chronicle-log-panel');
  private chronicleTrendsPanel = document.getElementById('chronicle-trends-panel');
  private chronicleTimelapsePanel = document.getElementById('chronicle-timelapse-panel');
  private citizenPulseCount = document.getElementById('citizen-pulse-count');
  private citizenPulseBody = document.getElementById('citizen-pulse-body');
  private lastCitizenPulseKey = '';
  private lastCitizenPulseCountText = '';
  private chronicleTab: 'log' | 'trends' | 'timelapse' = 'log';
  private lastTrendsKey = '';
  private timelapse = this.chronicleTimelapsePanel
    ? new TimelapsePlayer(
        this.chronicleTimelapsePanel,
        () => this.chronicleTab === 'timelapse' && !this.chronicleTimelapsePanel?.hidden
      )
    : null;
  private lastEnvSyncKey = '';
  private lastDoctrineSyncKey = '';
  private lastDensitySyncKey = '';
  private lastRoadSyncKey = '';
  private lastMilSyncKey = '';

  public manaSwitch = document.getElementById('mana-switch') as HTMLInputElement;
  public cycleSwitch = document.getElementById('cycle-switch') as HTMLInputElement;
  public audioSwitch = document.getElementById('audio-switch') as HTMLInputElement;
  public autoBuildSwitch = document.getElementById('autobuild-switch') as HTMLInputElement;
  public autoGridSwitch = document.getElementById('autogrid-switch') as HTMLInputElement;
  public problemBadgesSwitch = document.getElementById('problem-badges-switch') as HTMLInputElement | null;
  public masterVolumeSlider = document.getElementById('master-volume-slider') as HTMLInputElement | null;
  public masterVolumeOutput = document.getElementById('master-volume-output') as HTMLOutputElement | null;
  public sfxMutedSwitch = document.getElementById('sfx-muted-switch') as HTMLInputElement | null;
  private compassReadout = document.getElementById('compass-readout')!;
  private compassNeedle = document.querySelector<SVGGElement>('#compass-readout .compass-needle');
  private compassLabel = document.querySelector<HTMLSpanElement>('#compass-readout .compass-label');
  private lastCompassDeg = NaN;
  private gridModeBtn = document.getElementById('btn-grid-mode') as HTMLButtonElement;
  private undoBtn = document.getElementById('btn-undo') as HTMLButtonElement;
  private redoBtn = document.getElementById('btn-redo') as HTMLButtonElement;
  private currentSearchEra: EraId = 1;
  private toolBtnCache = new Map<ToolId, HTMLButtonElement | null>();
  private lastMetricsKey = '';
  private lastRciHtml = '';
  private lastGrowthStripHtml = '';
  private lastEmpireHtml = '';
  private lastCensusHtml = '';
  private lastRegionalHtml = '';
  private lastStandingsHtml = '';

  constructor() {
    const metricsStrip = document.querySelector<HTMLElement>('#app > .top-bar > .metrics-strip');
    if (metricsStrip) installMetricsOverflowArrows(metricsStrip);
    const paletteInput = document.getElementById('tool-quick-search') as HTMLInputElement | null;
    const paletteResults = document.getElementById('tool-search-results');
    const palettePopover = document.getElementById('flyout-search');
    if (paletteInput && paletteResults && palettePopover) {
      // Quick Tool Finder (Find button, Ctrl/⌘+K): it wires itself up.
      new ToolPalette(palettePopover, paletteInput, paletteResults, {
        era: () => this.currentSearchEra,
        activate: (tool) => void this.activateSmartToolChoice(tool),
        isBlocked: isPaletteBlockedByScreen,
        cost: (tool) => (this.paletteState ? toolCostForState(tool, this.paletteState) : null),
        recent: () => readRecentTools(browserStorage()),
      });
    }
    // Realm Chronicle tabs: Log | Trends | Timelapse (selection follows focus, arrow keys move between tabs).
    const tabs = Array.from(this.chroniclePopover?.querySelectorAll?.<HTMLButtonElement>('[data-chronicle-tab]') ?? []);
    const tabOrder: readonly ('log' | 'trends' | 'timelapse')[] = ['log', 'trends', 'timelapse'];
    const selectChronicleTab = (tab: 'log' | 'trends' | 'timelapse', focus = false): void => {
      this.chronicleTab = tab;
      if (tab !== 'timelapse') this.timelapse?.stop();
      for (const b of tabs) {
        const on = b.dataset.chronicleTab === tab;
        b.setAttribute('aria-selected', on ? 'true' : 'false');
        b.tabIndex = on ? 0 : -1;
        if (on && focus) b.focus();
      }
      if (this.chronicleLogPanel) this.chronicleLogPanel.hidden = tab !== 'log';
      if (this.chronicleTrendsPanel) this.chronicleTrendsPanel.hidden = tab !== 'trends';
      if (this.chronicleTimelapsePanel) this.chronicleTimelapsePanel.hidden = tab !== 'timelapse';
      this.chroniclePopover?.classList?.toggle('show-trends', tab === 'trends');
      this.chroniclePopover?.classList?.toggle('show-timelapse', tab === 'timelapse');
      this.lastTrendsKey = ''; // redraw on the next HUD pass
      if (tab === 'trends' && this.lastHudState && this.chronicleTrendsPanel) {
        const ledger = this.lastHudState.yearLedger ?? [];
        const events = this.lastHudState.yearEvents ?? [];
        this.lastTrendsKey = trendsKey(ledger, events);
        this.chronicleTrendsPanel.innerHTML = renderTrendsPanel(ledger, events);
      }
      if (tab === 'timelapse' && this.lastHudState) {
        this.timelapse?.sync(this.lastHudState.timelapseFrames ?? []);
      }
    };
    for (const b of tabs) {
      b.addEventListener('click', () => {
        const raw = b.dataset.chronicleTab;
        const tab = raw === 'trends' || raw === 'timelapse' ? raw : 'log';
        selectChronicleTab(tab);
      });
      b.addEventListener('keydown', (e: KeyboardEvent) => {
        const idx = tabOrder.indexOf(this.chronicleTab);
        if (e.key === 'Home') {
          e.preventDefault();
          selectChronicleTab('log', true);
        } else if (e.key === 'End') {
          e.preventDefault();
          selectChronicleTab('timelapse', true);
        } else if (e.key === 'ArrowRight') {
          e.preventDefault();
          selectChronicleTab(tabOrder[(idx + 1) % tabOrder.length], true);
        } else if (e.key === 'ArrowLeft') {
          e.preventDefault();
          selectChronicleTab(tabOrder[(idx + tabOrder.length - 1) % tabOrder.length], true);
        }
      });
    }
    this.chroniclePopover?.addEventListener?.('toggle', (e: Event) => {
      const newState = (e as { newState?: string }).newState;
      const isOpen = newState
        ? newState === 'open'
        : Boolean(this.chroniclePopover?.matches?.(':popover-open, .\\:popover-open'));
      if (!isOpen) this.timelapse?.stop();
    });
    // The Living Inspector's lot-design buttons are handled here; Smart Fix buttons are read by `onSmartToolClick`,
    // registered on this same element below. The two never match one click: a lot-design button has no data-smart-tool.
    this.inspectorEl?.addEventListener?.('click', (e: Event) => {
      const target = e.target as HTMLElement | null;
      const designBtn = typeof target?.closest === 'function' ? target.closest<HTMLButtonElement>('button[data-lot-design]') : null;
      if (!designBtn) return;
      const action = designBtn.dataset.lotDesign as 'reroll' | 'pick' | 'reset';
      this.onLotDesign?.(action, Number(designBtn.dataset.lotX), Number(designBtn.dataset.lotY));
    });
    // Smart Fix buttons live in the Inspect tab and in the Problems tab's Rebuild rows.
    this.inspectorEl?.addEventListener?.('click', this.onSmartToolClick);
    this.growthBuildList?.addEventListener?.('click', this.onSmartToolClick);
    this.inspectActionsEl?.addEventListener?.('click', this.onSmartToolClick);
    // Upgrade re-uses the inspector's own upgrade button, so the cost check and the build stay in one place.
    this.inspectActionsEl?.addEventListener?.('click', (e: Event) => {
      const target = e.target as HTMLElement | null;
      const btn = typeof target?.closest === 'function' ? target.closest<HTMLButtonElement>('button[data-forward-action]') : null;
      forwardInspectorAction(btn?.dataset?.forwardAction, document, (m) => this.announce(m));
    });
  }

  /** Set by main: the Living Inspector's Reroll / Pick / Original buttons for the lot whose origin is (x, y). */
  public onLotDesign?: (action: 'reroll' | 'pick' | 'reset', x: number, y: number) => void;

  /** Set by main: after a Smart Fix pill picks its tool, outline where the fix belongs and fly there. */
  public onSmartFix?: (x: number, y: number) => void;

  /** Set by main: the Route Query rows, beside the inspector (src/ui/routeQueryPanel.ts). */
  public routePanel: Pick<RouteQueryPanel, 'update'> | null = null;

  /** A click on any `button[data-smart-tool]`: arm its tool, then (when it names a tile) jump to and outline that tile. */
  private onSmartToolClick = (e: Event): void => {
    const click = parseSmartToolClick(e.target);
    if (!click) return;
    this.activateSmartToolChoice(click.tool, click.roadStyle);
    if (click.tile) this.onSmartFix?.(click.tile.x, click.tile.y);
  };

  public activateSmartToolChoice(tid: ToolId, roadStyle?: RoadStyle): boolean {
    if (roadStyle) {
      const styleBtn = document.querySelector<HTMLButtonElement>(
        `#road-style-toolbar button[data-road-style="${roadStyle}"]`
      );
      if (styleBtn && typeof styleBtn.click === 'function') {
        styleBtn.click();
        return true;
      }
    }
    const toolBtn =
      this.getBuildToolbarBtn(tid) ??
      document.querySelector<HTMLButtonElement>(`#build-toolbar button[data-tool="${tid}"]`);
    if (toolBtn && typeof toolBtn.click === 'function') {
      // A toolbar click on the active tool now turns it off: Quick Find / Smart Fix only ever select, so skip it.
      if (toolBtn.getAttribute?.('aria-pressed') !== 'true') toolBtn.click();
      return true;
    }
    return false;
  }

  private getBuildToolbarBtn(tid: ToolId): HTMLButtonElement | null {
    let btn = this.toolBtnCache.get(tid);
    if (btn === undefined) {
      btn = document.querySelector<HTMLButtonElement>(`#build-toolbar button[data-tool="${tid}"]`);
      this.toolBtnCache.set(tid, btn);
    }
    return btn;
  }

  public syncAudioControls(sound: SoundEngine, state: WorldState): void {
    this.audioSwitch.checked = !sound.muted;
    const volPct = Math.round(sound.masterVolume * 100);
    if (this.masterVolumeSlider) {
      this.masterVolumeSlider.value = String(volPct);
      this.masterVolumeSlider.style.setProperty('--attr-min', '0');
      this.masterVolumeSlider.style.setProperty('--attr-max', '100');
      this.masterVolumeSlider.style.setProperty('--control-value', String(volPct));
    }
    if (this.masterVolumeOutput) {
      this.masterVolumeOutput.textContent = `${volPct}%`;
    }
    if (this.sfxMutedSwitch) {
      this.sfxMutedSwitch.checked = sound.sfxMuted;
    }
    this.syncEnvironmentReadouts(state);
    this.syncThemeParkFlyoutButton(state);
  }

  private lastTpBtnText = '';

  public syncThemeParkFlyoutButton(state: WorldState): void {
    const btn = document.getElementById('btn-flyout-theme-park-studio');
    if (!btn) return;
    const mini = state.getChosenCiv()?.themeParkMiniGame;
    const nextText =
      mini && mini.stars > 0
        ? `🎨 Mini-Park Studio (★${mini.stars} · ${mini.rating}/100)`
        : '🎨 Mini-Park Builder Minigame';
    if (nextText !== this.lastTpBtnText) {
      this.lastTpBtnText = nextText;
      const span = typeof btn.querySelector === 'function' ? btn.querySelector('span') : null;
      if (span) span.textContent = nextText;
      else btn.textContent = nextText;
    }
  }

  /** Another world was loaded: stop the replay and show its newest year. */
  public stopTimelapse(): void {
    this.timelapse?.reset();
  }

  public flushProblemsPanel(): void {
    this.problemsPanel.flushNow();
  }

  public syncEnvironmentReadouts(state: WorldState): void {
    const envHourBucket = Math.round(state.dayTime * 240);
    const envKey = `${state.season}|${envHourBucket}`;
    if (envKey === this.lastEnvSyncKey) return;
    this.lastEnvSyncKey = envKey;
    const seasonMods = getSeasonalModifiers(state.season);
    const nightMods = getNightModifiers(state.dayTime);
    if (this.seasonModPill) {
      const shortSeason =
        state.season === 'Spring'
          ? `🌸 +${Math.round((seasonMods.growthMult - 1) * 100)}% Grw`
          : state.season === 'Summer'
            ? `☀️ +${Math.round((seasonMods.harvestMult - 1) * 100)}% Hrv`
            : state.season === 'Autumn'
              ? `🍂 +${Math.round((seasonMods.harvestMult - 1) * 100)}% Hrv`
              : `❄️ +${Math.round((seasonMods.powerDemandMult - 1) * 100)}% Pwr`;
      if (this.seasonModPill.textContent !== shortSeason) this.seasonModPill.textContent = shortSeason;
      const seasonTitle = `${seasonMods.label} · Water ×${seasonMods.waterDemandMult.toFixed(2)}`;
      if (this.seasonModPill.title !== seasonTitle) this.seasonModPill.title = seasonTitle;
    }
    if (this.nightModPill) {
      const shortNight = nightMods.isNight
        ? `🌙 +${Math.round((nightMods.powerDemandMult - 1) * 100)}% Pwr`
        : nightMods.nightFactor > 0.05
          ? '🌆 Dusk'
          : '☀️ Day';
      if (this.nightModPill.textContent !== shortNight) this.nightModPill.textContent = shortNight;
      const nightTitle = `${nightMods.label} · Power ×${nightMods.powerDemandMult.toFixed(2)} · Commerce ×${nightMods.commercialNightMult.toFixed(2)} · Industry ×${nightMods.industrialDayMult.toFixed(2)}`;
      if (this.nightModPill.title !== nightTitle) this.nightModPill.title = nightTitle;
    }
    if (this.atmoTimeReadout) {
      const nextTimeReadout = `${nightMods.label} (${Math.round(state.dayTime * 24)}:00)`;
      if (this.atmoTimeReadout.textContent !== nextTimeReadout) this.atmoTimeReadout.textContent = nextTimeReadout;
    }
    if (this.atmoModifiersSummary) {
      const nextAtmoHtml = `
        <div><strong>Season (${esc(state.season)}):</strong> ${esc(seasonMods.label)}</div>
        <div><strong>Day/Night:</strong> Power ×${nightMods.powerDemandMult.toFixed(2)} · Commerce ×${nightMods.commercialNightMult.toFixed(2)} · Industry ×${nightMods.industrialDayMult.toFixed(2)}</div>
      `;
      if (this.atmoModifiersSummary.innerHTML !== nextAtmoHtml) this.atmoModifiersSummary.innerHTML = nextAtmoHtml;
    }
  }

  public syncCompassAndGrid(rotation: CameraRotation, gridMode: SurveyGridMode, viewYawRad = 0): void {
    const h = getCompassHeadingLabel(rotation);
    if (this.compassLabel) {
      this.compassLabel.textContent = h.short;
    } else {
      this.compassReadout.textContent = `🧭 ${h.short}`;
    }
    this.syncCompassYaw(rotation, viewYawRad);
    const atNorth = rotation === 0;
    this.compassReadout.setAttribute?.('data-off-north', atNorth ? 'false' : 'true');
    this.compassReadout.title = atNorth
      ? `Compass: ${h.full} · Facing North (Q / E rotates 90°)`
      : `Compass: ${h.full} · Click to face North (Q / E rotates 90°)`;
    this.compassReadout.setAttribute?.(
      'aria-label',
      atNorth ? `${h.short} — Compass ${h.full}, facing North` : `${h.short} — Compass ${h.full}, reset to North`
    );
    this.gridModeBtn.setAttribute('aria-pressed', String(gridMode !== 'off'));
    const modeLabel = gridMode === 'off' ? 'Off' : gridMode === 'full' ? 'Full Survey Grid' : 'Build Halo Grid';
    this.gridModeBtn.title = `Survey Grid: ${modeLabel} (Press G to cycle)`;
  }

  /** Smoothly rotates the HUD compass needle in lockstep with the 3D camera rotation tween. */
  public syncCompassYaw(rotation: CameraRotation, viewYawRad = 0): void {
    if (!this.compassNeedle) return;
    const safeYaw = Number.isFinite(viewYawRad) ? viewYawRad : 0;
    const settled = safeYaw === 0;
    const normRot = (((rotation % 4) + 4) % 4) as CameraRotation;
    // Needle points toward world North: clockwise camera turn (rotation +1) turns North counter-clockwise (-90°).
    const rawDeg = -(normRot * 90 + (safeYaw * 180) / Math.PI);
    const deg = Object.is(rawDeg, -0) ? 0 : rawDeg;
    if (settled) {
      // Always snap to the exact cardinal angle when settled (never leave at e.g. -89.98deg from the penultimate frame).
      if (deg === this.lastCompassDeg) return;
      this.lastCompassDeg = deg;
      this.compassNeedle.style.transform = `rotate(${deg}deg)`;
      return;
    }
    if (Math.abs(deg - this.lastCompassDeg) < 0.05) return;
    this.lastCompassDeg = deg;
    this.compassNeedle.style.transform = `rotate(${deg.toFixed(2)}deg)`;
  }

  /** Subtle compass-rose pulse when clicked while already facing North (respects prefers-reduced-motion in CSS). */
  public nudgeCompass(): void {
    const rose = this.compassReadout.querySelector?.<SVGElement>('.compass-rose');
    if (!rose?.classList) return;
    rose.classList.remove('compass-nudge');
    void rose.getBoundingClientRect?.();
    rose.classList.add('compass-nudge');
    rose.addEventListener?.('animationend', () => rose.classList.remove('compass-nudge'), { once: true });
  }

  public syncRoadAutoZoneSelection(choice: RoadAutoZoneChoice): void {
    const btns = document.querySelectorAll<HTMLButtonElement>('#road-autozone-toolbar button[data-road-zone]');
    for (const btn of btns) {
      btn.setAttribute('aria-pressed', String(btn.dataset.roadZone === choice));
    }
  }

  private milestoneBanner = new MilestoneBanner((message) => this.announce(message));

  public announce(message: string, allowInsideModal = false): void {
    if (!allowInsideModal && document.querySelector('dialog[open]')) {
      return;
    }
    this.statusLiveEl.textContent = message;
  }

  private toastEl: HTMLElement | null = null;
  private toastTimer: number | undefined;

  /**
   * A tool failed or did nothing: announce it to screen readers (as `announce` does) and also flash a short visible
   * notice, because the live region is sr-only and sighted players otherwise see no reason at all.
   */
  public announceFailure(message: string): void {
    this.announce(message);
    this.showToast(message);
  }

  /** Short-lived visible notice near the bottom of the map. aria-hidden: `announce` already voices it. */
  public showToast(message: string, ms = 3200): void {
    if (typeof document === 'undefined' || !message) return;
    let el = this.toastEl;
    if (!el || !el.isConnected) {
      el = document.createElement('div');
      el.className = 'tool-toast';
      el.setAttribute('aria-hidden', 'true');
      document.body.appendChild(el);
      this.toastEl = el;
    }
    el.textContent = message;
    el.classList.add('show');
    if (this.toastTimer !== undefined) window.clearTimeout(this.toastTimer);
    this.toastTimer = window.setTimeout(() => el?.classList.remove('show'), ms);
  }

  public setSelectedSquadCount(count: number, state?: WorldState): void {
    this.selectedSquadCount = count;
    if (state) {
      this.syncMilitaryCommand(state);
    }
  }

  public dismissCurrentInvasion(): void {
    const rawId = Number(this.invasionAlertBar.dataset.invId);
    if (Number.isFinite(rawId) && rawId > 0) {
      this.dismissedInvasionId = rawId;
    }
    this.invasionAlertBar.hidden = true;
  }

  public resetInvasionDismissal(): void {
    this.dismissedInvasionId = null;
    this.lastAnnouncedInvasionId = null;
  }

  public syncToolRotation(rot: 0 | 1 | 2 | 3, tool: ToolId, isAuto = false): void {
    const btn = this.rotateBuildingBtn ?? (document.getElementById('btn-rotate-building') as HTMLButtonElement | null);
    const rotatable = canRotateTool(tool);
    if (btn) {
      this.rotateBuildingBtn = btn;
      btn.hidden = !rotatable;
      btn.dataset.rot = String(rot);
      btn.textContent = isAuto ? `↻ Auto · ${rot * 90}° (R)` : `↻ ${rot * 90}° (R)`;
      btn.title = isAuto
        ? `Auto-aligning to tracks/roads (${rot * 90}°) — press R to rotate manually 90° clockwise`
        : `Rotate building 90° clockwise (R) — currently ${rot * 90}°`;
    }
    const fRotBtn =
      typeof document !== 'undefined'
        ? (document.getElementById('btn-flyout-transit-rotate') as HTMLButtonElement | null)
        : null;
    if (fRotBtn) {
      fRotBtn.dataset.rot = String(rot);
      fRotBtn.setAttribute('aria-pressed', String(!isAuto && rotatable));
      const lbl = fRotBtn.querySelector<HTMLElement>('.t-lbl');
      if (lbl) lbl.textContent = rotatable ? (isAuto ? 'Auto (R)' : `${rot * 90}° (R)`) : 'Rotate (R)';
    }
  }

  public syncRoadCurveMode(enabled: boolean, tool: ToolId): void {
    this.roadCurveEnabled = enabled;
    const isCurveTool =
      tool === 'civ_road' || tool === 'civ_rail' || tool === 'civ_el_rail' || tool === 'civ_subway' || tool === 'civ_hsr';
    const btn = this.roadCurveModeBtn ?? (document.getElementById('btn-road-curve-mode') as HTMLButtonElement | null);
    if (btn) {
      this.roadCurveModeBtn = btn;
      btn.hidden = !isCurveTool;
      btn.setAttribute('aria-pressed', String(enabled));
      btn.textContent = enabled ? '〰️ Curve ON' : '〰️ Curve';
    }
    const fBtn = this.flyoutRoadCurveBtn ?? (document.getElementById('btn-flyout-road-curve') as HTMLButtonElement | null);
    if (fBtn) {
      this.flyoutRoadCurveBtn = fBtn;
      fBtn.setAttribute('aria-pressed', String(enabled));
    }
    const fTransitBtn =
      typeof document !== 'undefined'
        ? (document.getElementById('btn-flyout-transit-curve') as HTMLButtonElement | null)
        : null;
    if (fTransitBtn) {
      fTransitBtn.setAttribute('aria-pressed', String(enabled));
    }
  }

  public syncToolSelection(tool: ToolId, state?: WorldState): void {
    if (state) {
      this.currentSearchEra = state.infiniteMana ? MAX_ERA : state.getChosenCiv().era;
    }
    const buttons = document.querySelectorAll<HTMLButtonElement>('#build-toolbar button[data-tool]');
    const canonicalCat: string = getSmartCategoryForTool(tool);
    let activeCat: string = canonicalCat;
    let matchedCanonicalFlyout = false;
    for (const btn of buttons) {
      const isMatch = btn.dataset.tool === tool;
      btn.setAttribute('aria-pressed', String(isMatch));
      if (isMatch) {
        const subpalette =
          typeof btn.closest === 'function'
            ? btn.closest<HTMLDetailsElement>('details.smart-subpalette')
            : null;
        if (subpalette && !subpalette.open) {
          subpalette.open = true;
        }
        const flyout =
          typeof btn.closest === 'function' ? btn.closest<HTMLElement>('.rail-flyout') : null;
        if (flyout?.id.startsWith('flyout-')) {
          const flyoutCat = flyout.id.replace('flyout-', '');
          if (flyoutCat === canonicalCat) {
            activeCat = flyoutCat;
            matchedCanonicalFlyout = true;
          } else if (!matchedCanonicalFlyout && !canonicalCat) {
            activeCat = flyoutCat;
          }
        }
      }
    }
    for (const rBtn of document.querySelectorAll<HTMLButtonElement>('.icon-rail button[data-rail-cat]')) {
      rBtn.dataset.activeCat = String(rBtn.dataset.railCat === activeCat);
    }
    this.roadStyleCard.hidden = false;
    this.militaryCommandCard.hidden = !isMilitaryTool(tool);
    this.parkStyleCard.hidden = tool !== 'civ_park';
    if (this.plazaStyleCard) this.plazaStyleCard.hidden = tool !== 'civ_plaza';
    if (this.canalStyleCard) this.canalStyleCard.hidden = tool !== 'civ_canal' && tool !== 'civ_canal_footbridge';
    if (this.parkCapStyleCard) this.parkCapStyleCard.hidden = tool !== 'civ_park_cap';
    if (this.reuseTargetCard) this.reuseTargetCard.hidden = tool !== 'civ_adapt_reuse';
    this.casinoThemeCard.hidden = tool !== 'civ_neon_casino';
    this.districtBrushCard.hidden = tool !== 'paint_district' && tool !== 'erase_district';
    if (!this.districtBrushCard.hidden && state) this.syncDistrictBrush(state);
    if (tool === 'civ_neon_casino' && state) this.syncCasinoThemeSelection(state.activeCasinoTheme);
    if (tool === 'civ_park' && state) this.syncParkStyleSelection(state.activeParkStyle);
    if (tool === 'civ_plaza' && state) this.syncPlazaStyleSelection(state.activePlazaStyle, state.activePlazaBrushSize);
    if ((tool === 'civ_canal' || tool === 'civ_canal_footbridge') && state) {
      this.syncCanalStyleSelection(state.activeCanalStyle);
    }
    if (tool === 'civ_park_cap' && state) {
      this.syncParkCapStyleSelection(state.activeParkCapStyle);
    }
    if (tool === 'civ_adapt_reuse' && state) {
      this.syncReuseTargetSelection(state.activeReuseTarget);
    }
    if (state && isMilitaryTool(tool)) {
      this.syncMilitaryCommand(state);
    }
    this.syncToolRotation(state?.activeDecreeRotation ?? 0, tool, state ? !state.activeDecreeRotationManual : true);
    this.syncRoadCurveMode(this.roadCurveEnabled, tool);
    const def = TOOL_DEFS[tool];
    if (tool === 'civ_road' && state) {
      const styleDef = ROAD_STYLE_DEFS[state.activeRoadStyle];
      this.bannerToolName.textContent = `${styleDef.icon} ${styleDef.label}`;
      this.bannerToolDesc.textContent = `${styleDef.summary} (R: Flip Bend · Shift+Drag: Straight · Alt+Drag: Block Ring · [ / ] cycles · Builds over lots, Rail & Hills)`;
      this.syncRoadAutoZoneSelection(state.roadAutoZone);
      this.announce(`Selected ${styleDef.label}`);
      return;
    }
    if (tool === 'civ_muster' && state) {
      const mDef = MUSTER_ROLE_DEFS[state.activeMusterRole];
      const stDef = MILITARY_STANCE_DEFS[getEffectiveMilitaryStance(state.getChosenCiv())];
      this.bannerToolName.textContent = `${mDef.icon} Muster: ${mDef.label}`;
      this.bannerToolDesc.textContent = `${mDef.summary} (${mDef.foodCost}🌾 ${mDef.goldCost}🪙 · Stance: ${stDef.icon} ${stDef.label})`;
      this.announce(`Selected ${mDef.label}`);
      return;
    }
    this.bannerToolName.textContent = def.label;
    const landmarkMap: Partial<Record<ToolId, StructureType>> = {
      civ_manor: 'mayors_manor',
      civ_mayors_statue: 'mayors_statue',
      civ_grand_central: 'grand_central',
      civ_exchange: 'stock_exchange',
      civ_spaceport: 'spaceport',
    };
    const megaWonderMap: Partial<Record<ToolId, MegaWonderId>> = {
      civ_solar_colossus: 'solar_colossus',
      civ_poseidon_harbor: 'poseidon_harbor',
      civ_titan_foundry: 'titan_foundry',
      civ_world_tree_sanctum: 'world_tree_sanctum',
    };
    const maritimeMinEra: Partial<Record<ToolId, EraId>> = {
      civ_rail: 2,
      civ_el_rail: 2,
      civ_ferry_terminal: 2,
      civ_canal: 2,
      civ_drawbridge: 2,
      civ_cargo_seaport: 3,
      civ_road_tunnel: 2,
      civ_rail_tunnel: 2,
      civ_sunken_highway: 2,
      civ_park_cap: 2,
      civ_hsr: 3,
      civ_grand_central_3x3: 2,
      civ_grand_central_4x4: 3,
      civ_gondola_line: 2,
      civ_cable_car_line: 2,
      civ_funicular_line: 2,
      civ_gondola_station: 2,
      civ_funicular_station: 2,
      civ_bike_lane: 2,
    };
    const lSt = landmarkMap[tool];
    const mwSt = megaWonderMap[tool];
    const mEra = maritimeMinEra[tool];
    let gateNote = '';
    if (lSt && state) {
      gateNote = ` — ${getLandmarkUnlockStatus(state, state.getChosenCiv(), lSt).reason}`;
    } else if (mwSt && state) {
      const chosen = state.getChosenCiv();
      gateNote = ` — ${getMegaWonderUnlockStatus(state, chosen, mwSt, chosen.deityAspect ?? state.deityAspect ?? null).reason}`;
    } else if (mEra && state) {
      const chosen = state.getChosenCiv();
      gateNote =
        !state.infiniteMana && chosen.era < mEra
          ? ` (Requires ${ERA_DEFS[mEra].name})`
          : ` (${ERA_DEFS[mEra].shortName}+)`;
    } else if (def.faithCost > 0 && state) {
      const chosen = state.getChosenCiv();
      const aspectBonus = getAspectMiracleBonus(
        chosen.deityAspect ?? state.deityAspect ?? null,
        chosen.deityPerkTier ?? 1,
        tool
      );
      if (aspectBonus.empowered) {
        gateNote = ` · ✨ ${aspectBonus.summary}`;
      }
    }
    this.bannerToolDesc.textContent = isSizableLandfillTool(tool)
      ? `${def.description}${gateNote} · Click for 1×1, or drag up to ${LANDFILL_MAX_LOT_DIM}×${LANDFILL_MAX_LOT_DIM} for a larger landfill zone (naturally biodegrades & reclaimed by incinerators/plasma).`
      : tool === 'civ_plasma_waste' || tool === 'civ_grand_central'
        ? `${def.description}${gateNote} · Click for 2×2, or drag up to 4×4 for greater capacity & reach.`
        : isSizableDecreeTool(tool)
          ? `${def.description}${gateNote} · Click for 1×1, or drag up to 4×4 for greater capacity & reach (builds directly over existing lots).`
          : tool === 'civ_rail' || tool === 'civ_el_rail' || tool === 'civ_subway'
            ? `${def.description}${gateNote} · Toggle Curve (〰️) for smooth bends or Shift+Drag for straight runs.`
            : `${def.description}${gateNote}`;
    this.announce(`Selected ${def.label}`);
  }

  public syncBrushSizeSelection(size: 1 | 3 | 5): void {
    for (const btn of document.querySelectorAll<HTMLButtonElement>('#brush-size-toolbar button[data-brush-size]')) {
      btn.setAttribute('aria-pressed', String(Number(btn.dataset.brushSize) === size));
    }
  }

  public setTickerPaused(paused: boolean): void {
    this.tickerPaused = paused;
    if (this.tickerTrack) {
      this.tickerTrack.classList.toggle('is-paused', paused);
    }
    if (this.tickerPauseBtn) {
      this.tickerPauseBtn.setAttribute('aria-pressed', String(paused));
      this.tickerPauseBtn.textContent = paused ? '▶' : '❚❚';
    }
  }

  public stepHeadline(state: WorldState, delta: number): void {
    const feed = state.newsFeed.length > 0 ? state.newsFeed : generateCityHeadlines(state);
    if (feed.length === 0) return;
    this.activeHeadlineIdx = (this.activeHeadlineIdx + delta + feed.length) % feed.length;
    this.renderTickerTrack(state);
  }

  private renderTickerTrack(state: WorldState): void {
    const headlines = generateCityHeadlines(state);
    state.newsFeed = headlines;
    if (this.activeHeadlineIdx >= headlines.length) this.activeHeadlineIdx = 0;

    const active = headlines[this.activeHeadlineIdx] ?? headlines[0];
    if (active) {
      if (this.lastTickerBtnText !== active.text) {
        this.lastTickerBtnText = active.text;
        this.tickerBtn.textContent = active.text;
      }
      const nextClass = `ticker-msg ${active.severity}`;
      if (this.lastTickerBtnClass !== nextClass) {
        this.lastTickerBtnClass = nextClass;
        this.tickerBtn.className = nextClass;
      }
      const nextFocusKey = active.focusTile ? `${active.focusTile.x},${active.focusTile.y}` : '';
      if (this.lastTickerFocusKey !== nextFocusKey) {
        this.lastTickerFocusKey = nextFocusKey;
        if (active.focusTile) {
          this.tickerBtn.dataset.focusX = String(active.focusTile.x);
          this.tickerBtn.dataset.focusY = String(active.focusTile.y);
        } else {
          delete this.tickerBtn.dataset.focusX;
          delete this.tickerBtn.dataset.focusY;
        }
      }
    }

    if (this.tickerTrack) {
      const renderSlice = (offset: number) =>
        headlines
          .map((h, idx) => {
            const isActive = offset === 0 && idx === this.activeHeadlineIdx;
            const fx = h.focusTile ? ` data-focus-x="${h.focusTile.x}" data-focus-y="${h.focusTile.y}"` : '';
            const act = h.actionKind ? ` data-action-kind="${h.actionKind}"` : '';
            return `<button type="button" class="ticker-item-btn ${h.severity}" data-headline-idx="${idx}" data-active-headline="${isActive}"${fx}${act}>${esc(h.text)}</button>`;
          })
          .join('<span aria-hidden="true" style="color:var(--border-accent)">✦</span>');

      const nextTickerHtml =
        headlines.length >= 2 ? `${renderSlice(0)}<span aria-hidden="true" style="color:var(--border-accent)">✦</span>${renderSlice(1)}` : renderSlice(0);
      if (nextTickerHtml !== this.lastTickerHtml) {
        this.lastTickerHtml = nextTickerHtml;
        this.tickerTrack.innerHTML = nextTickerHtml;
      }
      if (this.tickerTrack.classList.contains('is-paused') !== this.tickerPaused) {
        this.tickerTrack.classList.toggle('is-paused', this.tickerPaused);
      }
    }
  }

  public updateScenarioPill(state: WorldState): void {
    if (!this.scenarioPill) return;
    const sc = state.activeScenario;
    if (!sc) {
      if (this.lastScenarioHidden !== true) {
        this.lastScenarioHidden = true;
        this.scenarioPill.hidden = true;
      }
      return;
    }
    if (this.lastScenarioHidden !== false) {
      this.lastScenarioHidden = false;
      this.scenarioPill.hidden = false;
    }
    const sustainNeed = SCENARIO_DEFS[sc.id]?.sustainYears ?? 2;
    const holdYears =
      !sc.completed && !sc.failed && sc.sustainSinceYear !== undefined
        ? sc.sustainSinceTick !== undefined
          ? Math.min(sustainNeed, Math.floor(Math.max(0, state.totalTicks - sc.sustainSinceTick) / Math.max(1, state.paceYearTicks)))
          : Math.max(0, state.paceYear - sc.sustainSinceYear)
        : null;
    const failBadge = sc.failReason || state.paceYear <= sc.deadlineYear ? '❌ Failed' : '❌ Deadline Expired';
    const badge = sc.completed
      ? `🏅 WON (${(sc.medal ?? 'gold').toUpperCase()})`
      : sc.failed
        ? failBadge
        : holdYears !== null
          ? `⏳ Hold ${holdYears}/${sustainNeed} yrs · ${scenarioTimeLeftLabel(state, sc)}`
          : `⏳ ${scenarioTimeLeftLabel(state, sc)}`;
    const rows = sc.objectives
      .map(
        (o) =>
          `<div style="display:flex;justify-content:space-between;gap:8px;"><span>${o.met ? '✅' : o.bonus ? '☆' : '⬜'} ${esc(o.label)}${o.bonus ? ' <em>(bonus)</em>' : ''}</span><strong>${esc(o.currentText)} / ${esc(o.targetText)}</strong></div>`
      )
      .join('');
    const nextScenarioHtml = `<div style="font-weight:700;color:var(--gold);margin-bottom:4px;display:flex;justify-content:space-between;gap:8px;"><span>🏆 ${esc(sc.title)}</span><span>${esc(badge)}</span></div>${rows}`;
    if (nextScenarioHtml !== this.lastScenarioHtml) {
      this.lastScenarioHtml = nextScenarioHtml;
      this.scenarioPill.innerHTML = nextScenarioHtml;
    }
  }

  public toggleDisasterQuickCard(state: WorldState): void {
    const dis = state.activeDisaster;
    const hasPost =
      getRestorableDisasterLosses(state, state.chosenCivId).length > 0 ||
      activeReliefSitesForCiv(state, state.chosenCivId).length > 0;
    if ((!dis || dis.targetCivId !== state.chosenCivId) && !hasPost) return;
    if (this.disasterQuickCard && !this.disasterQuickCard.hidden) {
      this.disasterQuickPinnedOpen = false;
      this.disasterQuickDismissedId = dis?.id ?? 'post-disaster';
      this.disasterQuickCard.hidden = true;
    } else {
      this.disasterQuickPinnedOpen = true;
      this.disasterQuickDismissedId = null;
      this.updateDisasterPill(state);
    }
  }

  public dismissDisasterQuickCard(state: WorldState): void {
    this.disasterQuickPinnedOpen = false;
    this.disasterQuickDismissedId = state.activeDisaster?.id ?? 'post-disaster';
    if (this.disasterQuickCard) this.disasterQuickCard.hidden = true;
  }

  public resetDisasterCardState(): void {
    this.disasterQuickDismissedId = null;
    this.disasterQuickPinnedOpen = false;
    this.lastQuickCardHtml = '';
    if (this.disasterQuickCard) this.disasterQuickCard.hidden = true;
  }

  public updateDisasterPill(state: WorldState): void {
    if (!this.disasterPill) return;
    const dis = state.activeDisaster;
    const activeForPlayer = Boolean(dis && dis.targetCivId === state.chosenCivId);
    const chosen = state.getChosenCiv();
    const restorable = getRestorableDisasterLosses(state, chosen.id);
    const reliefs = activeReliefSitesForCiv(state, chosen.id);
    const hasRecovery = restorable.length > 0 || reliefs.length > 0;
    if (!activeForPlayer && !hasRecovery) {
      this.disasterPill.hidden = true;
      if (this.disasterQuickCard) this.disasterQuickCard.hidden = true;
      this.disasterQuickPinnedOpen = false;
      return;
    }
    const recoveryButtonsHtml = () => {
      const btns: string[] = [];
      if (restorable.length > 0) {
        btns.push(
          `<button type="button" class="disaster-quick-choice" data-recovery-action="stage-rebuild"><strong>🏗️ Rebuild Damaged Area (${restorable.length} tile${restorable.length === 1 ? '' : 's'})</strong><div style="font-size:11px;opacity:0.85;">Stages destroyed lots into Master Plan ghosts for 1-click rebuild.</div></button>`
        );
      }
      if (canIssueDisasterReliefBond(state, chosen)) {
        btns.push(
          `<button type="button" class="disaster-quick-choice" data-recovery-action="relief-bond"><strong>💸 Issue Relief Bond (+600🪙 · 2% · 12t grace)</strong><div style="font-size:11px;opacity:0.85;">Subsidized post-disaster recovery bond (Junk-exempt).</div></button>`
        );
      }
      btns.push(
        `<div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:4px;">
          <button type="button" class="mini-btn" data-recovery-action="deploy-shelter">⛺ Temp Shelter (${RELIEF_CONFIG.temp_shelter.deployCostGold}🪙 · 120 beds)</button>
          <button type="button" class="mini-btn" data-recovery-action="deploy-field-hospital">🏥 Field Hospital (${RELIEF_CONFIG.field_hospital.deployCostGold}🪙 · 900 triage)</button>
        </div>`
      );
      if (reliefs.length > 0) {
        btns.push(
          `<div style="font-size:11px;opacity:0.85;margin-top:3px;">Active relief sites: ${reliefs.map((r) => `${r.kind === 'field_hospital' ? '🏥' : '⛺'} ${r.ticksRemaining}t`).join(' · ')}</div>`
        );
      }
      return btns.join('');
    };
    if (!activeForPlayer) {
      this.disasterPill.hidden = false;
      const pillTxt =
        restorable.length > 0
          ? `🛠️ Recovery · ${restorable.length} damaged tile${restorable.length === 1 ? '' : 's'}`
          : `⛺ Relief Active (${reliefs.length})`;
      if (this.disasterPill.textContent !== pillTxt) this.disasterPill.textContent = pillTxt;
      if (this.disasterQuickCard) {
        const shouldShow = this.disasterQuickPinnedOpen;
        this.disasterQuickCard.hidden = !shouldShow;
        if (shouldShow) {
          const nextHtml = `
            <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;">
              <strong>🛠️ Post-Disaster Recovery</strong>
              <button type="button" class="mini-btn" data-disaster-dismiss="1" title="Minimize">✕</button>
            </div>
            ${recoveryButtonsHtml()}
          `;
          if (nextHtml !== this.lastQuickCardHtml) {
            this.lastQuickCardHtml = nextHtml;
            this.disasterQuickCard.innerHTML = nextHtml;
          }
        }
      }
      return;
    }
    const def = DISASTER_DEFS[dis!.kind];
    const stageTxt =
      dis!.stage === 'warning'
        ? `⚠️ Incoming in ${dis!.ticksRemainingInStage}t`
        : dis!.stage === 'impact'
          ? `🚨 Impact (${dis!.ticksRemainingInStage}t)`
          : `🛠️ Recovery (${dis!.ticksRemainingInStage}t)`;
    const promptTxt = dis!.stage === 'warning' && dis!.chosenResponse === 'none' ? ' · Choose response!' : '';
    const surgeNote =
      dis!.kind === 'hurricane' && (state.seaLevelCm ?? 0) >= 30
        ? ` · 🌊 ${getSeaLevelSurgeProfile(state.seaLevelCm ?? 0).label}`
        : '';
    this.disasterPill.hidden = false;
    const pillTxt = `${def.icon} ${def.title} · ${stageTxt}${surgeNote}${promptTxt}`;
    if (this.disasterPill.textContent !== pillTxt) this.disasterPill.textContent = pillTxt;

    if (this.disasterQuickCard) {
      const shouldShow =
        (dis!.stage === 'warning' && dis!.chosenResponse === 'none' && this.disasterQuickDismissedId !== dis!.id) ||
        this.disasterQuickPinnedOpen;
      this.disasterQuickCard.hidden = !shouldShow;
      if (shouldShow) {
        const priorCost = dis!.responseCostGold ?? 0;
        const choicesHtml = def.choices
          .map((ch) => {
            const selected = dis!.chosenResponse === ch.id;
            const netCost = Math.max(0, ch.costGold - priorCost);
            const disabled =
              dis!.stage !== 'warning' ||
              (!state.infiniteMana && netCost > chosen.gold && !selected);
            return `<button type="button" class="disaster-quick-choice" data-disaster-quick-choice="${ch.id}" aria-pressed="${selected ? 'true' : 'false'}" ${disabled ? 'disabled' : ''}>
              <div style="display:flex;justify-content:space-between;width:100%;gap:8px;">
                <strong>${esc(ch.label)}</strong>
                <span>${ch.costGold > 0 ? `${ch.costGold}🪙` : 'Free'}</span>
              </div>
              <div style="font-size:11px;opacity:0.9;">✅ ${esc(ch.proSummary)}</div>
              <div style="font-size:11px;opacity:0.78;">⚠️ ${esc(ch.conSummary)}</div>
            </button>`;
          })
          .join('');
        const nextHtml = `
          <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;">
            <strong>${def.icon} ${esc(def.title)} · ${esc(stageTxt)}</strong>
            <div style="display:flex;gap:4px;">
              <button type="button" class="mini-btn" data-disaster-jump="1" title="Center on (${dis!.center.x}, ${dis!.center.y})">📍</button>
              <button type="button" class="mini-btn" data-disaster-dismiss="1" title="Minimize (click warning pill to reopen)">✕</button>
            </div>
          </div>
          ${surgeNote ? `<div style="font-size:11px;color:#38bdf8;font-weight:600;">${esc(surgeNote.replace(/^ · /, ''))}</div>` : ''}
          <div style="font-size:11.5px;opacity:0.9;">${esc(dis!.summary ?? def.warningHeadline)}</div>
          ${dis!.kind === 'hurricane' && dis!.stage !== 'recovery' ? `<div style="font-size:11.5px;font-weight:600;">🏘️ ${esc(hurricaneExposureText(hurricaneExposure(state, dis!)))}</div>` : ''}
          ${choicesHtml}
          ${dis!.stage !== 'warning' || hasRecovery ? `<div style="margin-top:6px;padding-top:6px;border-top:1px solid var(--border-subtle);">${recoveryButtonsHtml()}</div>` : ''}
        `;
        if (nextHtml !== this.lastQuickCardHtml) {
          this.lastQuickCardHtml = nextHtml;
          this.disasterQuickCard.innerHTML = nextHtml;
        }
      }
    }
  }

  public updateMegaprojectPill(state: WorldState): void {
    if (!this.megaprojectPill) return;
    const mp = state.activeRegionalMegaproject;
    if (!mp) {
      this.megaprojectPill.hidden = true;
      return;
    }
    const def = REGIONAL_MEGAPROJECT_DEFS[mp.kind];
    const myProg = Math.round(mp.progressByCiv[state.chosenCivId] ?? 0);
    const total =
      mp.mode === 'cooperative'
        ? Math.min(mp.targetProgress, Math.round(Object.values(mp.progressByCiv).reduce((s, v) => s + v, 0)))
        : myProg;
    this.megaprojectPill.hidden = false;
    const mpTxt = `${def.icon} ${mp.title} · ${total}/${mp.targetProgress} (${mp.remainingTicks}t)`;
    if (this.megaprojectPill.textContent !== mpTxt) this.megaprojectPill.textContent = mpTxt;
  }

  public syncDraftPlanBar(state: WorldState, evalRes: DraftPlanEvaluation): void {
    if (this.draftPlanBtn) {
      this.draftPlanBtn.setAttribute('aria-pressed', state.draftPlan.active ? 'true' : 'false');
    }
    if (!this.draftPlanBar) return;
    const visible = state.draftPlan.active || evalRes.itemCount > 0;
    if (this.draftPlanBar.hidden !== !visible) this.draftPlanBar.hidden = !visible;
    if (!visible) return;

    const nextTitle = state.draftPlan.active ? '📝 Master Plan' : '📝 Master Plan (Paused)';
    const nextExit = state.draftPlan.active ? '✕ Pause (⇧P)' : '✏️ Resume (⇧P)';

    const c = evalRes.totalCost;
    const cat = evalRes.categoryCounts;
    const catBits = [
      cat.roads > 0 ? `🛣️${cat.roads}` : '',
      cat.transit > 0 ? `🚆${cat.transit}` : '',
      cat.zones > 0 ? `🟩${cat.zones}` : '',
      cat.districts > 0 ? `🗺️${cat.districts}` : '',
      cat.buildings > 0 ? `🏛️${cat.buildings}` : '',
      cat.blocks > 0 ? `📐${cat.blocks}` : '',
    ].filter(Boolean);
    const catStr = catBits.length > 0 ? ` (${catBits.join(' ')})` : '';
    const costBits = [
      c.gold > 0 ? `${c.gold}🪙` : '',
      c.wood > 0 ? `${c.wood}🪵` : '',
      c.stone > 0 ? `${c.stone}🪨` : '',
      c.faith > 0 ? `${c.faith}⚡` : '',
    ].filter(Boolean);
    const costStr = costBits.length > 0 ? costBits.join(' ') : 'Free';
    // "Ready" only means the funds are there, so say how much of the plan the ground will refuse.
    const blocked = evalRes.items.reduce((n, item) => n + item.blockedTiles, 0);
    const blockedStr = blocked > 0 ? ` · ⛔ ${blocked} tile${blocked === 1 ? '' : 's'} blocked` : '';
    const statusStr = evalRes.itemCount === 0
      ? 'Sketch roads, zones & buildings as ghosts (0🪙)'
      : evalRes.affordable
        ? `✅ Ready · ${evalRes.itemCount}${catStr} · ${evalRes.tileCount}t · ${costStr}${blockedStr}`
        : `⚠️ ${evalRes.itemCount}${catStr} · ${evalRes.tileCount}t · ${costStr}${blockedStr} · ${evalRes.shortfallText ?? 'Need more funds'}`;
    const draftKey = `${nextTitle}|${nextExit}|${statusStr}|${evalRes.itemCount}|${evalRes.affordable ? 1 : 0}`;
    if (draftKey === this.lastDraftPlanKey) return;
    this.lastDraftPlanKey = draftKey;
    if (this.draftPlanTitle && this.draftPlanTitle.textContent !== nextTitle) this.draftPlanTitle.textContent = nextTitle;
    if (this.draftExitBtn && this.draftExitBtn.textContent !== nextExit) this.draftExitBtn.textContent = nextExit;
    if (this.draftPlanSummary) this.draftPlanSummary.textContent = statusStr;
    if (this.draftCommitBtn) this.draftCommitBtn.disabled = evalRes.itemCount === 0 || !evalRes.affordable;
    if (this.draftUndoBtn) this.draftUndoBtn.disabled = evalRes.itemCount === 0;
    if (this.draftClearBtn) this.draftClearBtn.disabled = evalRes.itemCount === 0;
    if (this.draftSaveBtn) this.draftSaveBtn.disabled = evalRes.itemCount === 0;
  }

  public updateFollowCamCard(title: string, bodyHtml: string): void {
    if (this.followCamTitle && this.followCamTitle.textContent !== title) {
      this.followCamTitle.textContent = title;
    }
    if (this.followCamBody && bodyHtml !== this.lastFollowBodyHtml) {
      this.lastFollowBodyHtml = bodyHtml;
      this.followCamBody.innerHTML = bodyHtml;
    }
  }

  public syncSpeedSelection(speed: 0 | 1 | 2 | 4): void {
    const buttons = document.querySelectorAll<HTMLButtonElement>('#speed-toolbar button[data-speed]');
    for (const btn of buttons) {
      btn.setAttribute('aria-pressed', String(Number(btn.dataset.speed) === speed));
    }
  }

  public syncOverlaySelection(mode: OverlayMode): void {
    this.activeOverlay = mode;
    const buttons = document.querySelectorAll<HTMLButtonElement>('#overlay-toolbar button[data-overlay]');
    for (const btn of buttons) {
      btn.setAttribute('aria-pressed', String(btn.dataset.overlay === mode));
    }
    if (this.serviceKindPicker) this.serviceKindPicker.hidden = mode !== 'services';
    if (this.utilityLayerPicker) this.utilityLayerPicker.hidden = mode !== 'utilities';
    if (this.landValueLayerPicker) this.landValueLayerPicker.hidden = mode !== 'land_value';
    if (this.trafficLensSlot) this.trafficLensSlot.hidden = !showsTrafficTools(mode);
    const copy = mode === 'none' ? undefined : OVERLAY_COPY[mode];
    if (this.legendTitle) this.legendTitle.textContent = copy ? copy.label : '';
    if (this.legendNote) this.legendNote.textContent = copy ? copy.says : '';
    const def = OVERLAY_DEFS.find((d) => d.id === mode);
    if (!def || mode === 'none') {
      this.overlayLegend.hidden = true;
    } else {
      this.overlayLegend.hidden = false;
      this.legendLow.textContent = def.lowLabel;
      this.legendGrad.style.background = def.gradient;
      this.legendHigh.textContent = def.highLabel;
      if (mode === 'utilities') this.syncUtilityLayerSelection(getUtilityLayer());
      if (mode === 'land_value') this.syncLandValueSubMode(this.landValueSubMode);
    }
    this.renderLayerFix();
  }

  /** The Layers tab's "Fix the weakest area" button: only while Services is shown, for the shown kind. Writes on change. */
  private renderLayerFix(): void {
    const slot = this.layersFixSlot;
    if (!slot) return;
    const gap = this.activeOverlay === 'services' && this.lastProblemGroups ? weakestServiceGap(this.lastProblemGroups, getServiceOverlayKind()) : undefined;
    const html = renderLayerFixHtml(gap);
    if (html === this.lastLayerFixHtml) return;
    this.lastLayerFixHtml = html;
    slot.innerHTML = html;
  }

  /** Marks the Land Value / Smog sub-picker and updates the legend ramp and copy. */
  public syncLandValueSubMode(sub: 'landValue' | 'pollution'): void {
    this.landValueSubMode = sub;
    const buttons = document.querySelectorAll<HTMLButtonElement>('#land-value-layer-picker button[data-land-value-mode]');
    for (const btn of buttons) btn.setAttribute('aria-checked', String(btn.dataset.landValueMode === sub));
    if (this.activeOverlay !== 'land_value') return;
    if (sub === 'pollution') {
      if (this.legendTitle) this.legendTitle.textContent = 'Smog & Pollution';
      if (this.legendNote) {
        this.legendNote.textContent = 'Industrial fumes and heavy traffic smog. Parks, clean power and eco districts clear it.';
      }
      this.legendLow.textContent = 'Clean Air';
      this.legendGrad.style.background = 'linear-gradient(90deg, rgba(148,163,184,0.45) 0%, #f2c738 25%, #f56b24 60%, #eb2e8f 100%)';
      this.legendHigh.textContent = 'Heavy Smog';
    } else {
      if (this.legendTitle) this.legendTitle.textContent = OVERLAY_COPY.land_value.label;
      if (this.legendNote) this.legendNote.textContent = OVERLAY_COPY.land_value.says;
      this.legendLow.textContent = 'Low value';
      this.legendGrad.style.background = 'linear-gradient(90deg, #ad4d0f 0%, #c29438 38%, #29bdf5 62%, #a84dfa 100%)';
      this.legendHigh.textContent = 'Prime District';
    }
  }

  /** Marks the Utilities overlay's picked layer and retitles its legend (power / water / contamination / trash). */
  public syncUtilityLayerSelection(layer: UtilityLayer): void {
    const buttons = document.querySelectorAll<HTMLButtonElement>('#utility-layer-picker button[data-utility-layer]');
    for (const btn of buttons) btn.setAttribute('aria-checked', String(btn.dataset.utilityLayer === layer));
    const lg = UTILITY_LAYER_LEGEND[layer];
    this.legendLow.textContent = lg.low;
    this.legendGrad.style.background = lg.gradient;
    this.legendHigh.textContent = lg.high;
  }

  /** Marks the Services overlay's picked kind (police / fire / education / health). */
  public syncServiceKindSelection(kind: string): void {
    const buttons = document.querySelectorAll<HTMLButtonElement>('#service-kind-picker button[data-service-kind]');
    for (const btn of buttons) btn.setAttribute('aria-checked', String(btn.dataset.serviceKind === kind));
    this.renderLayerFix();
  }

  public syncCivSelection(state: WorldState): void {
    const chosen = state.getChosenCiv();
    const civButtons = document.querySelectorAll<HTMLButtonElement>('#civ-selector button[data-civ]');
    for (const btn of civButtons) {
      btn.setAttribute('aria-pressed', String(Number(btn.dataset.civ) === state.chosenCivId));
      // A solo world (no rival civilizations) has no Azurea or Sylvan to switch to.
      btn.hidden = !state.getCiv(Number(btn.dataset.civ));
    }
    this.chosenCardTitle.textContent = `${chosen.name} Patronage`;
    this.autoBuildSwitch.checked = chosen.autoBuild;
    this.syncDoctrineSelection(chosen.doctrine);
  }

  public syncDoctrineSelection(doctrine: CivDoctrine): void {
    if (doctrine === this.lastDoctrineSyncKey) return;
    this.lastDoctrineSyncKey = doctrine;
    const btns = document.querySelectorAll<HTMLButtonElement>('#doctrine-toolbar button[data-doctrine]');
    for (const btn of btns) {
      const next = String(btn.dataset.doctrine === doctrine);
      if (btn.getAttribute('aria-pressed') !== next) btn.setAttribute('aria-pressed', next);
    }
  }

  public syncDensitySelection(density: ZoneDensity): void {
    const k = String(density);
    if (k === this.lastDensitySyncKey) return;
    this.lastDensitySyncKey = k;
    const btns = document.querySelectorAll<HTMLButtonElement>('#density-toolbar button[data-density]');
    for (const btn of btns) {
      const next = String(Number(btn.dataset.density) === density);
      if (btn.getAttribute('aria-pressed') !== next) btn.setAttribute('aria-pressed', next);
    }
  }

  /** District brush card: the districts you can paint into, plus name / specialization / theme of the active one. */
  public syncDistrictBrush(state: WorldState): void {
    const card = this.districtBrushCard;
    if (card.hidden) return;
    const sel = document.getElementById('district-brush-select') as HTMLSelectElement;
    const nameIn = document.getElementById('district-brush-name') as HTMLInputElement;
    const specSel = document.getElementById('district-brush-spec') as HTMLSelectElement;
    const themeSel = document.getElementById('district-brush-theme') as HTMLSelectElement;
    const meta = document.getElementById('district-brush-meta')!;
    if (!specSel.options.length) {
      specSel.innerHTML = (Object.keys(DISTRICT_SPEC_DEFS) as Array<keyof typeof DISTRICT_SPEC_DEFS>)
        .map((k) => `<option value="${k}">${DISTRICT_SPEC_DEFS[k].label}</option>`)
        .join('');
      themeSel.innerHTML = (Object.keys(DISTRICT_THEME_DEFS) as Array<keyof typeof DISTRICT_THEME_DEFS>)
        .map((k) => `<option value="${k}">${DISTRICT_THEME_DEFS[k].label}</option>`)
        .join('');
    }
    const sums = computeDistrictSummaries(state, state.chosenCivId);
    const active = sums.find((s) => s.district.id === state.activeDistrictId) ?? sums[0];
    const editing = document.activeElement === nameIn;
    const brushKey = `${active?.district.id ?? 0}|${active?.district.name ?? ''}|${active?.district.specialization ?? ''}|${active?.district.archTheme ?? ''}|${editing ? 1 : 0}|${sums.map((s) => `${s.district.id}:${s.tileCount}`).join(',')}`;
    if (brushKey === this.lastDistrictBrushKey) return;
    this.lastDistrictBrushKey = brushKey;
    sel.disabled = nameIn.disabled = specSel.disabled = themeSel.disabled = !active;
    if (!active) {
      sel.innerHTML = '<option value="0">First stroke creates a district</option>';
      if (!editing) nameIn.value = '';
      meta.textContent = 'paint to start one';
      return;
    }
    sel.innerHTML = sums
      .map(({ district, tileCount }) => `<option value="${district.id}"${district.id === active.district.id ? ' selected' : ''}>${esc(district.name)} (${tileCount} tiles)</option>`)
      .join('');
    if (!editing) nameIn.value = active.district.name;
    specSel.value = active.district.specialization;
    themeSel.value = active.district.archTheme ?? 'auto_era';
    meta.textContent = DISTRICT_SPEC_DEFS[active.district.specialization].badge;
  }

  /** Casino Resort Design row (shown with the Casino tool): pressed state, tooltips and the summary line. */
  public syncCasinoThemeSelection(theme: CasinoTheme | 'random'): void {
    for (const btn of document.querySelectorAll<HTMLButtonElement>('#casino-theme-toolbar button[data-casino-theme]')) {
      const id = btn.dataset.casinoTheme as CasinoTheme | 'random' | undefined;
      if (!id) continue;
      const pressed = String(id === theme);
      if (btn.getAttribute('aria-pressed') !== pressed) btn.setAttribute('aria-pressed', pressed);
      const title = id === 'random' ? 'Surprise me: each casino rolls its own design' : `${CASINO_THEME_DEFS[id].label}: ${CASINO_THEME_DEFS[id].summary}`;
      if (btn.title !== title) btn.title = title;
    }
    const meta = document.getElementById('casino-picker-meta');
    if (meta) meta.textContent = theme === 'random' ? 'a random design each time' : CASINO_THEME_DEFS[theme].summary;
  }

  /** Park & Plaza Style row (shown with the Park tool): pressed state, tooltips and the effect summary. */
  public syncParkStyleSelection(style: ParkStyle): void {
    for (const btn of document.querySelectorAll<HTMLButtonElement>('#park-style-toolbar button[data-park-style]')) {
      const id = btn.dataset.parkStyle as ParkStyle | undefined;
      if (!id || !(id in PARK_STYLE_DEFS)) continue;
      const def = PARK_STYLE_DEFS[id];
      const pressed = String(id === style);
      if (btn.getAttribute('aria-pressed') !== pressed) btn.setAttribute('aria-pressed', pressed);
      const title = `${def.label}: ${def.summary}`;
      if (btn.title !== title) btn.title = title;
    }
    const d = PARK_STYLE_DEFS[style];
    const meta = `${d.smog} smog · +${d.landValue} LV · r${d.radius}`;
    if (this.parkPickerMeta.textContent !== meta) this.parkPickerMeta.textContent = meta;
  }

  /** Car-Free Plaza Style & Brush row (shown with the Plaza tool). */
  public syncPlazaStyleSelection(style: PlazaStyle, brushSize: 1 | 2 | 3 = 1): void {
    for (const btn of document.querySelectorAll<HTMLButtonElement>('#plaza-style-toolbar button[data-plaza-style]')) {
      const id = btn.dataset.plazaStyle as PlazaStyle | undefined;
      if (!id || !(id in PLAZA_STYLE_DEFS)) continue;
      const def = PLAZA_STYLE_DEFS[id];
      const pressed = String(id === style);
      if (btn.getAttribute('aria-pressed') !== pressed) btn.setAttribute('aria-pressed', pressed);
      const title = `${def.label}: ${def.summary}`;
      if (btn.title !== title) btn.title = title;
    }
    for (const btn of document.querySelectorAll<HTMLButtonElement>('#plaza-brush-toolbar button[data-plaza-brush]')) {
      const sz = Number(btn.dataset.plazaBrush);
      const pressed = String(sz === brushSize);
      if (btn.getAttribute('aria-pressed') !== pressed) btn.setAttribute('aria-pressed', pressed);
    }
    if (this.plazaPickerMeta) {
      const d = PLAZA_STYLE_DEFS[style];
      const meta = `+${d.revenueBonusPct}% shop rev · +${d.landValueBonus} LV · ${brushSize}×${brushSize}`;
      if (this.plazaPickerMeta.textContent !== meta) this.plazaPickerMeta.textContent = meta;
    }
  }

  public syncCanalStyleSelection(style: CanalStyle): void {
    const btns = document.querySelectorAll<HTMLButtonElement>('#canal-style-toolbar button[data-canal-style]');
    for (const btn of btns) {
      const id = btn.dataset.canalStyle as CanalStyle | undefined;
      if (!id || !(id in CANAL_STYLE_DEFS)) continue;
      const def = CANAL_STYLE_DEFS[id];
      const pressed = String(id === style);
      if (btn.getAttribute('aria-pressed') !== pressed) btn.setAttribute('aria-pressed', pressed);
      const title = `${def.label}: ${def.summary}`;
      if (btn.title !== title) btn.title = title;
    }
    if (this.canalPickerMeta) {
      const d = CANAL_STYLE_DEFS[style];
      if (this.canalPickerMeta.textContent !== d.label) this.canalPickerMeta.textContent = d.label;
    }
  }

  public syncParkCapStyleSelection(style: ParkCapStyle): void {
    const btns = document.querySelectorAll<HTMLButtonElement>('#park-cap-style-toolbar button[data-park-cap-style]');
    for (const btn of btns) {
      const id = btn.dataset.parkCapStyle as ParkCapStyle | undefined;
      if (!id || !(id in PARK_CAP_STYLE_DEFS)) continue;
      const def = PARK_CAP_STYLE_DEFS[id];
      const pressed = String(id === style);
      if (btn.getAttribute('aria-pressed') !== pressed) btn.setAttribute('aria-pressed', pressed);
      const title = `${def.label}: ${def.summary}`;
      if (btn.title !== title) btn.title = title;
    }
    if (this.parkCapPickerMeta) {
      const d = PARK_CAP_STYLE_DEFS[style];
      if (this.parkCapPickerMeta.textContent !== d.label) this.parkCapPickerMeta.textContent = d.label;
    }
  }

  public syncReuseTargetSelection(target: AdaptiveReuseChoice): void {
    const btns = document.querySelectorAll<HTMLButtonElement>('#reuse-target-toolbar button[data-reuse-target]');
    for (const btn of btns) {
      const id = btn.dataset.reuseTarget as AdaptiveReuseChoice | undefined;
      if (!id) continue;
      const pressed = String(id === target);
      if (btn.getAttribute('aria-pressed') !== pressed) btn.setAttribute('aria-pressed', pressed);
    }
    if (this.reuseTargetMeta) {
      const label =
        target === 'auto'
          ? 'Context Auto'
          : target === 'loft_apartments'
            ? `${STRUCTURE_DEFS.loft_apartments.label} (${reuseFee('loft_apartments')}🪙)`
            : target === 'gallery_loft'
              ? `${STRUCTURE_DEFS.gallery_loft.label} (${reuseFee('gallery_loft')}🪙)`
              : `${STRUCTURE_DEFS.craft_market.label} (${reuseFee('craft_market')}🪙)`;
      if (this.reuseTargetMeta.textContent !== label) this.reuseTargetMeta.textContent = label;
    }
  }

  public syncRoadStyleSelection(style: RoadStyle, state?: WorldState): void {
    const chosenEra = state ? state.getChosenCiv().era : 1;
    const inf = state ? state.infiniteMana : false;
    const k = `${style}|${chosenEra}|${inf ? 1 : 0}`;
    if (k === this.lastRoadSyncKey) return;
    this.lastRoadSyncKey = k;
    const btns = document.querySelectorAll<HTMLButtonElement>('#road-style-toolbar button[data-road-style]');
    for (const btn of btns) {
      const id = btn.dataset.roadStyle as RoadStyle | undefined;
      if (!id) continue;
      const def = ROAD_STYLE_DEFS[id];
      const locked = !inf && chosenEra < def.minEra;
      const nextPressed = String(id === style);
      if (btn.getAttribute('aria-pressed') !== nextPressed) btn.setAttribute('aria-pressed', nextPressed);
      const nextLocked = String(locked);
      if (btn.dataset.eraLocked !== nextLocked) btn.dataset.eraLocked = nextLocked;
      const eraNote = locked ? `Requires ${ERA_DEFS[def.minEra].name}` : `${ERA_DEFS[def.minEra].shortName}+`;
      const nextTitle = `${def.label} (${eraNote}) · Road: ${def.woodCost}🪵 ${def.stoneCost}🪨 ${def.goldCost}🪙 · Bridge: ${def.bridgeWoodCost}🪵 ${def.bridgeStoneCost}🪨 ${def.bridgeGoldCost}🪙 — ${def.summary}`;
      if (btn.title !== nextTitle) btn.title = nextTitle;
    }
    const activeDef = ROAD_STYLE_DEFS[style];
    const activeLocked = !inf && chosenEra < activeDef.minEra;
    const nextMeta = activeLocked
      ? `Lock ${ERA_DEFS[activeDef.minEra].shortName}+`
      : activeDef.metaBadge;
    if (this.roadPickerMeta.textContent !== nextMeta) this.roadPickerMeta.textContent = nextMeta;
  }

  public syncMilitaryCommand(state: WorldState): void {
    const chosen = state.getChosenCiv();
    const stance = getEffectiveMilitaryStance(chosen);
    let relicBits = 0;
    for (let i = 0; i < state.relics.length; i++) {
      const r = state.relics[i];
      if (r.unlocked) relicBits |= 1 << (i * 2);
      if (r.equipped) relicBits |= 1 << (i * 2 + 1);
    }
    const milKey = `${chosen.id}|${chosen.era}|${state.renderDirtyVersion}|${stance}|${state.activeMusterRole}|${this.selectedSquadCount}|${state.infiniteMana ? 1 : 0}|${relicBits}`;
    if (milKey === this.lastMilSyncKey) return;
    this.lastMilSyncKey = milKey;
    const stanceBtns = document.querySelectorAll<HTMLButtonElement>('#military-toolbar button[data-mil-stance]');
    for (const btn of stanceBtns) {
      const next = String(btn.dataset.milStance === stance);
      if (btn.getAttribute('aria-pressed') !== next) btn.setAttribute('aria-pressed', next);
    }

    const regBtns = document.querySelectorAll<HTMLButtonElement>('#military-toolbar button[data-muster-role]');
    for (const btn of regBtns) {
      const role = btn.dataset.musterRole as MusterRoleChoice | undefined;
      if (!role) continue;
      const mDef = MUSTER_ROLE_DEFS[role];
      const gate = state.isMusterRoleUnlocked(chosen.id, role);
      const nextPressed = String(role === state.activeMusterRole);
      if (btn.getAttribute('aria-pressed') !== nextPressed) btn.setAttribute('aria-pressed', nextPressed);
      if (!gate.unlocked) {
        if (btn.getAttribute('aria-disabled') !== 'true') btn.setAttribute('aria-disabled', 'true');
      } else {
        if (btn.hasAttribute('aria-disabled')) btn.removeAttribute('aria-disabled');
      }
      const nextTitle = `${mDef.label} (${mDef.foodCost}🌾 ${mDef.goldCost}🪙) — ${gate.reason}`;
      if (btn.title !== nextTitle) btn.title = nextTitle;
    }

    const stDef = MILITARY_STANCE_DEFS[stance];
    const rDef = MUSTER_ROLE_DEFS[state.activeMusterRole];
    const nextMilMeta = `${stDef.icon} ${stDef.shortLabel} · ${rDef.icon} ${rDef.shortLabel} (${rDef.foodCost}🌾 ${rDef.goldCost}🪙)`;
    if (this.militaryPickerMeta.textContent !== nextMilMeta) this.militaryPickerMeta.textContent = nextMilMeta;

    const squadBtns = document.querySelectorAll<HTMLButtonElement>('#military-toolbar button[data-squad-action]');
    for (const btn of squadBtns) {
      const act = btn.dataset.squadAction;
      if (act === 'hold' || act === 'clear') {
        if (this.selectedSquadCount <= 0) {
          if (btn.getAttribute('aria-disabled') !== 'true') btn.setAttribute('aria-disabled', 'true');
        } else {
          if (btn.hasAttribute('aria-disabled')) btn.removeAttribute('aria-disabled');
        }
      }
    }
    const nextSquadStatus =
      this.selectedSquadCount > 0
        ? `🎖️ ${this.selectedSquadCount} regiment(s) selected · Right-click map to order`
        : '0 selected · Drag box (🎖️ Command / Shift+Drag), Right-click target';
    if (this.milSquadStatus.textContent !== nextSquadStatus) this.milSquadStatus.textContent = nextSquadStatus;

    if (this.milRelicsToolbar.childElementCount !== WAR_RELIC_ORDER.length) {
      this.milRelicsToolbar.innerHTML = WAR_RELIC_ORDER.map((rid, idx) => {
        const rd = WAR_RELIC_DEFS[rid];
        return `<button type="button" data-relic-id="${rid}" aria-pressed="false" tabindex="${idx === 0 ? '0' : '-1'}"><span aria-hidden="true">${rd.icon}</span> ${esc(rd.shortName)}</button>`;
      }).join('');
    }
    const relicMap = new Map(state.relics.map((r) => [r.id, r]));
    let equippedCount = 0;
    for (const btn of this.milRelicsToolbar.querySelectorAll<HTMLButtonElement>('button[data-relic-id]')) {
      const rid = btn.dataset.relicId as keyof typeof WAR_RELIC_DEFS | undefined;
      if (!rid) continue;
      const rd = WAR_RELIC_DEFS[rid];
      const st = relicMap.get(rid);
      const unlocked = Boolean(st?.unlocked);
      const equipped = Boolean(st?.unlocked && st?.equipped);
      if (equipped) equippedCount++;
      const nextPressed = String(equipped);
      if (btn.getAttribute('aria-pressed') !== nextPressed) btn.setAttribute('aria-pressed', nextPressed);
      if (!unlocked) {
        if (btn.getAttribute('aria-disabled') !== 'true') btn.setAttribute('aria-disabled', 'true');
      } else {
        if (btn.hasAttribute('aria-disabled')) btn.removeAttribute('aria-disabled');
      }
      btn.title = unlocked
        ? `${rd.name} (${equipped ? 'Slotted' : 'Click to slot'}) — ${rd.summary}`
        : `Locked Relic: ${rd.name} — Slay a Mythic Boss or Invasion Warlord (${rd.summary})`;
    }
    this.milRelicsCount.textContent = `${equippedCount}/3`;
  }

  public syncHistoryButtons(state: WorldState): void {
    const canUndo = state.canUndo();
    const canRedo = state.canRedo();
    const uLabel = state.peekUndoLabel();
    const rLabel = state.peekRedoLabel();
    this.undoBtn.disabled = !canUndo;
    this.redoBtn.disabled = !canRedo;
    this.undoBtn.title = uLabel ? `Undo ${uLabel} (Ctrl/⌘+Z)` : 'Undo last action (Ctrl/⌘+Z)';
    this.redoBtn.title = rLabel ? `Redo ${rLabel} (Ctrl/⌘+Shift+Z)` : 'Redo action (Ctrl/⌘+Shift+Z)';
  }

  public updateMetrics(state: WorldState, force = false): void {
    this.milestoneBanner.receive(state.milestoneNotices);
    this.syncThemeParkFlyoutButton(state);
    const chosen = state.getChosenCiv();
    this.currentSearchEra = state.infiniteMana ? MAX_ERA : chosen.era;
    this.paletteState = state;
    const rush = getRushHourPhase(state.dayTime);
    let relicBits = 0;
    for (let i = 0; i < state.relics.length; i++) {
      const r = state.relics[i];
      if (r.unlocked) relicBits |= 1 << (i * 2);
      if (r.equipped) relicBits |= 1 << (i * 2 + 1);
    }
    let activeInvId = 0;
    let activeInvUnits = 0;
    for (let i = 0; i < state.invasions.length; i++) {
      const inv = state.invasions[i];
      if (inv.active) {
        activeInvId = inv.id;
        activeInvUnits = inv.unitIds.length;
        break;
      }
    }
    const ord = chosen.ordinances;
    const ordBits =
      (ord?.transit_subsidy ? 1 : 0) |
      (ord?.clean_air ? 2 : 0) |
      (ord?.night_markets ? 4 : 0) |
      (ord?.free_clinics ? 8 : 0) |
      (ord?.zero_waste ? 16 : 0) |
      (ord?.congestion_pricing ? 32 : 0) |
      (ord?.green_roof_mandate ? 64 : 0) |
      (ord?.nightlife_24h ? 128 : 0) |
      (ord?.historic_zone ? 256 : 0) |
      (ord?.seismic_code ? 512 : 0);
    const b = chosen.budget;
    const budgetMask = b
      ? (b.roadsTransit << 24) | (b.firePolice << 16) | (b.educationHealth << 8) | b.utilities
      : 0;
    let dealBits = 0;
    const deals = chosen.activeDeals;
    if (deals) {
      for (let i = 0; i < deals.length; i++) {
        if (deals[i].active) dealBits |= 1 << (i & 30);
      }
    }
    const sc = state.activeScenario;
    const scKey = sc ? `${sc.id}:${sc.completed ? 1 : 0}:${sc.failed ? 1 : 0}` : '';
    const wfKey = chosen.workforce;
    const dmKey = chosen.demographics;
    const mgKey = chosen.migration;
    const arKey = chosen.archaeology;
    const tmKey = chosen.tourism;
    const gwKey = tmKey?.arrivalsByGateway;
    const rcKey = chosen.regionalCompetition;
    let slottedArtCount = 0;
    if (arKey?.slots) {
      for (let i = 0; i < arKey.slots.length; i++) slottedArtCount += arKey.slots[i].slottedArtifactIds.length;
    }
    const bottleneckCountKey = wfKey?.staffingBottlenecks
      ? wfKey.staffingBottlenecks.filter((b) => b.buildingCount > 0 && b.bottlenecked).length
      : 0;
    const surgeKey = tmKey?.activeEventSurges
      ? tmKey.activeEventSurges.map((v) => `${v.phase[0]}${v.ticksRemaining}`).join('')
      : '';
    const taxPolicyKey = chosen.taxPolicy
      ? `${chosen.taxPolicy.residentialTaxPct}/${chosen.taxPolicy.commercialTaxPct}/${chosen.taxPolicy.industrialTaxPct}/${chosen.taxPolicy.landValueTaxPct ?? 0}`
      : '';
    const fundingKey = chosen.serviceFunding
      ? Object.values(chosen.serviceFunding).join(',')
      : '';
    const tradePolicyKey = `${chosen.coalTradePolicy ?? 'export'}:${chosen.oilTradePolicy ?? 'export'}:${Object.entries(chosen.portImports ?? {})
      .filter(([, on]) => on)
      .map(([k]) => k)
      .join(',')}`;
    const metricsKey =
      `${state.totalTicks}:${state.renderDirtyVersion}:${chosen.id}:${chosen.era}:${chosen.population}:${chosen.housingCap}:` +
      `${Math.floor(chosen.food)}:${Math.floor(chosen.wood)}:${Math.floor(chosen.stone)}:${Math.floor(chosen.gold)}:${Math.floor(chosen.knowledge)}:${Math.floor(state.faith)}:${Math.floor(state.maxFaith)}:${coalStockKey(chosen)}:${oilStockKey(chosen)}:` +
      `${state.infiniteMana ? 1 : 0}:${state.autoCycleDay ? 1 : 0}:${state.activeZoneDensity}:${state.activeRoadStyle}:` +
      `${chosen.deityAspect ?? ''}:${chosen.deityPerkTier ?? 0}:${chosen.festivalTimer ?? 0}:${rush.id}:${state.season}:${state.worldName}:${state.victory?.type ?? ''}:` +
      `${chosen.doctrine}:${chosen.militaryStance ?? ''}:${relicBits}:${state.invasions.length}:${activeInvId}:${activeInvUnits}:` +
      `${chosen.taxRate}:${taxPolicyKey}:${ordBits}:${budgetMask}:${fundingKey}:${tradePolicyKey}:${deals?.length ?? 0}:${dealBits}:${chosen.bonds?.length ?? 0}:` +
      `${state.transitLines.length}:${state.chronicle.length}:${state.chronicle[0]?.id ?? 0}:${state.activeDilemma?.id ?? ''}:${state.pendingPetition?.id ?? ''}:${scKey}:${chosen.autoBuild ? 1 : 0}:` +
      `${wfKey?.laborers ?? 0}:${wfKey?.artisans ?? 0}:${wfKey?.scholarsEngineers ?? 0}:${wfKey?.highEraStaffingMult ?? 1}:${bottleneckCountKey}:` +
      `${dmKey?.youth ?? 0}:${dmKey?.workingAge ?? 0}:${dmKey?.seniors ?? 0}:${Math.round((dmKey?.pensionCostGold ?? 0) * 10)}:${Math.round((dmKey?.seniorCareDemandFactor ?? 1) * 10)}:` +
      `${mgKey?.brainDrainOut ?? 0}:${mgKey?.talentInflow ?? 0}:${mgKey?.pushScore ?? 0}:${mgKey?.pullScore ?? 0}:` +
      `${arKey?.artifacts.length ?? 0}:${slottedArtCount}:${arKey?.activeSetCount ?? 0}:` +
      `${tmKey?.visitorsTotal ?? 0}:${gwKey?.airport ?? 0}:${gwKey?.cruise ?? 0}:${gwKey?.ferry ?? 0}:${gwKey?.grandCentral ?? 0}:${gwKey?.highway ?? 0}:${gwKey?.airdock ?? 0}:${tmKey?.economy?.activeTourBusLines ?? 0}:${Math.round(tmKey?.economy?.hotelOccupancyPct ?? 0)}:${Math.round((tmKey?.economy?.netTourismGold ?? tmKey?.totalTourismGold ?? 0) * 10)}:${tmKey?.isNightlifeActive ? 1 : 0}:${tmKey?.nightlifeVenueCount ?? 0}:${tmKey?.neonDistricts ?? 0}:${Math.round((tmKey?.crimeNightlifeDamping ?? 1) * 100)}:${tmKey?.eventTransitRidershipBoost ?? 0}:${surgeKey}:` +
      `${rcKey?.rank ?? 0}:${rcKey?.tourismSharePct ?? 0}:${Math.round((rcKey?.competitionGoldPerTick ?? 0) * 10)}:` +
      `${state.activeDisaster?.id ?? ''}:${state.activeDisaster?.stage ?? ''}:${state.activeDisaster?.ticksRemainingInStage ?? 0}:${state.activeDisaster?.chosenResponse ?? ''}:` +
      `${state.activeRegionalMegaproject?.id ?? ''}:${state.activeRegionalMegaproject?.remainingTicks ?? 0}:${Math.round(state.activeRegionalMegaproject?.progressByCiv[chosen.id] ?? 0)}:${Math.round(Object.values(state.activeRegionalMegaproject?.progressByCiv ?? {}).reduce((s, v) => s + v, 0))}:${state.activeRegionalMegaproject?.leaderCivId ?? ''}`;
    if (!force && metricsKey === this.lastMetricsKey) {
      this.syncEnvironmentReadouts(state);
      return;
    }
    this.lastMetricsKey = metricsKey;

    const eraDef = ERA_DEFS[chosen.era];
    const setText = (el: HTMLElement, v: string): void => {
      if (el.textContent !== v) el.textContent = v;
    };
    const setTitle = (el: HTMLElement, v: string): void => {
      if (el.title !== v) el.title = v;
    };

    setText(this.cityNameLabel, state.worldName);
    setText(this.dateLabel, formatGameDate(state.paceYear, state.season));
    setText(this.rushPhaseBadge, `${rush.icon} ${rush.label}`);
    setText(this.eraBadge, eraDef.shortName);

    const faithFloor = Math.floor(state.faith);
    const maxFaithFloor = Math.max(1, Math.floor(state.maxFaith));
    const faithOverflow = Math.max(0, faithFloor - maxFaithFloor);
    if (state.infiniteMana) {
      setText(this.faithLabel, '∞ ⚡');
      setTitle(this.faithLabel, 'Infinite Divine Faith enabled');
      if (this.faithBar.style.width !== '100%') this.faithBar.style.width = '100%';
      if (this.faithBar.dataset && 'overflow' in this.faithBar.dataset) delete this.faithBar.dataset.overflow;
      if (this.faithBar.style.background !== '') this.faithBar.style.background = '';
      if (this.faithBar.style.boxShadow !== '') this.faithBar.style.boxShadow = '';
    } else if (faithOverflow > 0) {
      setText(this.faithLabel, `${faithFloor}/${maxFaithFloor} (+${faithOverflow})`);
      setTitle(
        this.faithLabel,
        `Divine Faith: ${faithFloor}/${maxFaithFloor} (+${faithOverflow} overcharged overflow — preserved until spent; passive regen resumes below ${maxFaithFloor})`
      );
      if (this.faithBar.style.width !== '100%') this.faithBar.style.width = '100%';
      if (this.faithBar.dataset && this.faithBar.dataset.overflow !== 'true') this.faithBar.dataset.overflow = 'true';
      const overflowBg = 'linear-gradient(90deg, #a855f7 0%, #f59e0b 65%, #fde047 100%)';
      const overflowShadow = '0 0 8px rgba(250, 204, 21, 0.75)';
      if (this.faithBar.style.background !== overflowBg) this.faithBar.style.background = overflowBg;
      if (this.faithBar.style.boxShadow !== overflowShadow) this.faithBar.style.boxShadow = overflowShadow;
    } else {
      setText(this.faithLabel, `${faithFloor}/${maxFaithFloor}`);
      setTitle(
        this.faithLabel,
        `Divine Faith: ${faithFloor}/${maxFaithFloor} (cap scales up to 1,500 via Ages, Milestones & Sacred Landmarks)`
      );
      const faithPct = Math.min(100, (state.faith / maxFaithFloor) * 100);
      const faithWidth = `${faithPct.toFixed(0)}%`;
      if (this.faithBar.style.width !== faithWidth) this.faithBar.style.width = faithWidth;
      if (this.faithBar.dataset && 'overflow' in this.faithBar.dataset) delete this.faithBar.dataset.overflow;
      if (this.faithBar.style.background !== '') this.faithBar.style.background = '';
      if (this.faithBar.style.boxShadow !== '') this.faithBar.style.boxShadow = '';
    }

    const econ = computeEconomyBreakdown(state, chosen, getLatestCitySystemsReport(state, chosen.id));
    const attract = computeCityAttractiveness(state, chosen, econ, undefined, undefined, { serviceGaps: true });
    const fmtRate = (v: number): string => `${v >= 0 ? '+' : ''}${v.toFixed(1)}/t`;
    const fmtStock = (v: number): string => {
      const n = Math.floor(v);
      const abs = Math.abs(n);
      if (abs >= 1_000_000_000) return `${(n / 1_000_000_000).toFixed(2).replace(/\.?0+$/, '')}B`;
      if (abs >= 1_000_000) return `${(n / 1_000_000).toFixed(abs >= 100_000_000 ? 1 : 2).replace(/\.?0+$/, '')}M`;
      return n.toLocaleString();
    };

    setText(this.foodLabel, fmtStock(chosen.food));
    setTitle(this.foodLabel, Math.floor(chosen.food).toLocaleString());
    // [feat-resource-deposits-fish-game] The Food chip counts what boats and hunters land on top of the buildings' net rate. With
    // nothing landed (a fresh load, or no shoal or lodge) it reads exactly as before. The dock count is worked out only when
    // fishing is landing food, so the common case adds nothing.
    const foodNet = foodNetWithSources(econ);
    setText(this.foodRateLabel, formatChipRate(foodNet));
    this.foodRateLabel.dataset.deficit = String(foodNet < 0 && !foodStoresFull(econ));
    setTitle(this.foodRateLabel, foodChipTitle(econ, econ.fishingPerTick > 0 ? docksNearShoals(state, chosen) : 0, econ.huntingLodges));
    setText(this.woodLabel, fmtStock(chosen.wood));
    setTitle(this.woodLabel, Math.floor(chosen.wood).toLocaleString());
    setText(this.woodRateLabel, formatChipRate(econ.woodPerTick + econ.marketWoodPerTick));
    setTitle(this.woodRateLabel, econ.marketWoodPerTick > 0 ? `Includes +${econ.marketWoodPerTick.toFixed(1)}/t bought with gold` : '');
    setText(this.stoneLabel, fmtStock(chosen.stone));
    setTitle(this.stoneLabel, Math.floor(chosen.stone).toLocaleString());
    setText(this.stoneRateLabel, formatChipRate(econ.stonePerTick + econ.marketStonePerTick));
    setTitle(this.stoneRateLabel, econ.marketStonePerTick > 0 ? `Includes +${econ.marketStonePerTick.toFixed(1)}/t bought with gold` : '');
    // The coal chip: a city from before coal existed has no stock, so no chip.
    const coalView = coalChipView(chosen, econ);
    if (this.coalChip.hidden !== coalView.hidden) this.coalChip.hidden = coalView.hidden;
    setTitle(this.coalChip, coalView.title);
    setText(this.coalLabel, coalView.value);
    setText(this.coalRateLabel, formatChipRate(coalView.netPerTick));
    this.coalRateLabel.dataset.deficit = String(coalView.deficit);
    // The oil chip, the same way: no oil stock, no chip.
    const oilView = oilChipView(chosen, econ);
    if (this.oilChip.hidden !== oilView.hidden) this.oilChip.hidden = oilView.hidden;
    setTitle(this.oilChip, oilView.title);
    setText(this.oilLabel, oilView.value);
    setText(this.oilRateLabel, formatChipRate(oilView.netPerTick));
    this.oilRateLabel.dataset.deficit = String(oilView.deficit);
    setText(this.goldLabel, fmtStock(chosen.gold));
    setTitle(this.goldLabel, Math.floor(chosen.gold).toLocaleString());
    // goldPerTick leaves the coal and oil sales out, so add them: a mining city's rate must match what it really gains.
    setText(this.goldRateLabel, formatChipRate(displayedGoldRate(econ)));
    this.goldRateLabel.dataset.deficit = String(displayedGoldRate(econ) < 0);
    const unitTrips = !state.infiniteMana ? (chosen.unitGoldPerTick ?? 0) : 0;
    const utilityFuel = !state.infiniteMana ? (chosen.utilityLedger?.power.fuelGoldPerTick ?? 0) : 0;
    const goldExtraParts: string[] = [];
    if (unitTrips > 0) goldExtraParts.push(`Boats, buses and trucks: +${unitTrips.toFixed(1)}/t (City Budget)`);
    if (utilityFuel > 0) goldExtraParts.push(`Power & waste plants: -${utilityFuel.toFixed(1)}/t (City Budget)`);
    setTitle(this.goldRateLabel, [goldRateTooltip(econ), ...goldExtraParts].filter(Boolean).join('. '));
    setText(this.knowLabel, fmtStock(chosen.knowledge));
    setTitle(this.knowLabel, Math.floor(chosen.knowledge).toLocaleString());
    setText(this.knowRateLabel, formatChipRate(econ.lorePerTick));
    const liveDelta =
      chosen.lastPopGrowth !== undefined && chosen.lastPopGrowth !== 0
        ? chosen.lastPopGrowth
        : attract.projectedGrowthPerTick;
    const growthTxt = attract.vacancy <= 0 ? ' (Full)' : formatPopGrowth(liveDelta);
    const popText = `${formatPopCount(chosen.population)}/${formatPopCount(chosen.housingCap)}`;
    setText(this.popCount, popText);
    setText(this.popGrowth, growthTxt);
    this.popGrowth.dataset.kind = attract.vacancy <= 0 ? 'full' : 'rate';
    setTitle(
      this.popLabel,
      `Population ${chosen.population.toLocaleString()} of ${chosen.housingCap.toLocaleString()} homes${growthTxt.trim() ? ` ${growthTxt.trim()}` : ''}${
        attract.vacancy <= 0 ? ': every home is taken, so nobody new can move in. Build housing.' : ''
      }`,
    );

    if (this.manaSwitch.checked !== state.infiniteMana) this.manaSwitch.checked = state.infiniteMana;
    if (this.cycleSwitch.checked !== state.autoCycleDay) this.cycleSwitch.checked = state.autoCycleDay;
    this.syncCivSelection(state);
    this.syncDensitySelection(state.activeZoneDensity);
    this.syncRoadStyleSelection(state.activeRoadStyle, state);
    this.syncMilitaryCommand(state);
    this.syncHistoryButtons(state);
    this.syncEnvironmentReadouts(state);

    const activeAspect = chosen.deityAspect ?? state.deityAspect ?? null;
    const activeTier = chosen.deityPerkTier ?? state.deityPerkTier ?? (activeAspect ? 1 : 0);
    const festTimer = chosen.festivalTimer ?? state.activeFestivalTimer ?? 0;
    if (this.patronChipBtn) {
      if (activeAspect) {
        const aDef = DEITY_ASPECT_DEFS[activeAspect];
        this.patronChipBtn.textContent = `${aDef.icon} ${aDef.name} T${activeTier}${festTimer > 0 ? ` · 🎉${festTimer}t` : ''}`;
        this.patronChipBtn.style.borderColor = aDef.color;
      } else {
        this.patronChipBtn.textContent = '✨ Choose Patron';
        this.patronChipBtn.style.borderColor = '';
      }
    }

    const landmarkBtns: Array<[ToolId, StructureType]> = [
      ['civ_manor', 'mayors_manor'],
      ['civ_mayors_statue', 'mayors_statue'],
      ['civ_grand_central', 'grand_central'],
      ['civ_exchange', 'stock_exchange'],
      ['civ_spaceport', 'spaceport'],
    ];
    for (const [tid, st] of landmarkBtns) {
      const btn = this.getBuildToolbarBtn(tid);
      if (!btn) continue;
      const status = getLandmarkUnlockStatus(state, chosen, st);
      btn.dataset.eraLocked = String(!status.unlocked);
      btn.title = `${TOOL_DEFS[tid].description} — ${status.reason}`;
    }

    // A city from before coal existed has no seams to dig and no coal to sell: its toolbar has no Coal Mine button.
    const coalMineBtn = this.getBuildToolbarBtn('civ_coal_mine');
    if (coalMineBtn) coalMineBtn.hidden = !isCoalMineToolVisible(chosen);
    // Same for oil: a city from before oil existed has no fields to pump and no oil to sell.
    const oilDerrickBtn = this.getBuildToolbarBtn('civ_oil_derrick');
    if (oilDerrickBtn) oilDerrickBtn.hidden = !isOilToolVisible(chosen);
    const refineryBtn = this.getBuildToolbarBtn('civ_refinery');
    if (refineryBtn) refineryBtn.hidden = !isOilToolVisible(chosen);

    // Era gates come from the single table behind getToolMinEra (also used by the engine and tool search).
    const maritimeBtns: ToolId[] = ['civ_rail', 'civ_el_rail', 'civ_ferry_terminal', 'civ_canal', 'civ_drawbridge', 'civ_cargo_seaport', 'civ_oil_derrick', 'civ_refinery'];
    for (const tid of maritimeBtns) {
      const minEra = getToolMinEra(tid);
      const btn = this.getBuildToolbarBtn(tid);
      if (!btn) continue;
      const locked = !state.infiniteMana && chosen.era < minEra;
      btn.dataset.eraLocked = String(locked);
      btn.title = locked
        ? `${TOOL_DEFS[tid].description} — Requires ${ERA_DEFS[minEra].name}`
        : `${TOOL_DEFS[tid].description} (${ERA_DEFS[minEra].shortName}+)`;
    }

    // Civic / landmark / highway-services expansion: same era-lock treatment as the maritime buttons
    const civicExpansionBtns: Array<[ToolId, StructureType]> = [
      ['civ_courthouse', 'courthouse'],
      ['civ_post_office', 'post_office'],
      ['civ_war_memorial', 'war_memorial'],
      ['civ_museum', 'museum'],
      ['civ_high_school', 'high_school'],
      ['civ_arena', 'arena'],
      ['civ_art_museum', 'art_museum'],
      ['civ_natural_history_museum', 'natural_history_museum'],
      ['civ_jazz_club', 'jazz_club'],
      ['civ_izakaya_alley', 'izakaya_alley'],
      ['civ_rooftop_bar', 'rooftop_bar'],
      ['civ_karaoke_tower', 'karaoke_tower'],
      ['civ_nightclub', 'nightclub'],
      ['civ_cabaret_theater', 'cabaret_theater'],
      ['civ_night_market', 'night_market'],
      ['civ_neon_casino', 'neon_casino'],
      ['civ_pool_hall', 'pool_hall'],
      ['civ_card_room', 'card_room'],
      ['civ_gay_bar', 'gay_bar'],
      ['civ_lighthouse', 'lighthouse'],
      ['civ_cathedral', 'cathedral'],
      ['civ_observation_tower', 'observation_tower'],
      ['civ_service_plaza', 'service_plaza'],
      ['civ_plasma_waste', 'plasma_gasifier'],
      ['civ_library', 'library'],
      ['civ_campus_dorm', 'campus_dorm'],
      ['civ_science_hall', 'science_hall'],
      ['civ_campus_quad', 'campus_quad'],
      ['civ_campus_field', 'campus_field'],
      ['civ_student_union', 'student_union'],
      ['civ_lecture_hall', 'lecture_hall'],
      ['civ_campus_chapel', 'campus_chapel'],
      ['civ_neighborhood_clinic', 'neighborhood_clinic'],
      ['civ_medical_research_center', 'medical_research_center'],
      ['civ_emergency_ops_center', 'emergency_ops_center'],
      ['civ_fire_aviation_base', 'fire_aviation_base'],
      ['civ_police_hq', 'police_hq'],
      ['civ_ski_resort', 'ski_resort'],
      ['civ_thermal_spa', 'thermal_spa'],
      ['civ_hilltop_observatory', 'hilltop_observatory'],
      ['civ_broadcast_tower', 'broadcast_tower'],
      ['civ_embassy', 'embassy'],
      ['civ_convention_center', 'convention_center'],
      ['civ_vineyard', 'vineyard'],
      ['civ_orchard', 'orchard'],
      ['civ_fishery_cannery', 'fishery_cannery'],
      ['civ_vertical_farm', 'vertical_farm'],
      ['civ_desalination_plant', 'desalination_plant'],
      ['civ_tidal_surge_barrier', 'tidal_surge_barrier'],
      ['civ_fusion_reactor', 'fusion_reactor'],
      ['civ_cinema', 'cinema'],
      ['civ_aquatics_center', 'aquatics_center'],
      ['civ_public_bathhouse', 'public_bathhouse'],
      ['civ_botanical_conservatory', 'botanical_conservatory'],
    ];
    for (const [tid, st] of civicExpansionBtns) {
      const btn = this.getBuildToolbarBtn(tid);
      if (!btn) continue;
      const minEra = STRUCTURE_DEFS[st].minEra;
      const locked = !state.infiniteMana && chosen.era < minEra;
      btn.dataset.eraLocked = String(locked);
      btn.title = locked
        ? `${TOOL_DEFS[tid].description} — Requires ${ERA_DEFS[minEra].name}`
        : `${TOOL_DEFS[tid].description} (${ERA_DEFS[minEra].shortName}+)`;
    }

    const tourismBtns: ToolId[] = [
      'civ_regional_airport',
      'civ_international_airport',
      'civ_cruise_terminal',
      'civ_tour_bus_depot',
      'civ_tour_bus_stop',
      'civ_grand_hotel',
      // [feat-aviation]
      'civ_airfield',
      'civ_control_tower',
      'civ_air_terminal',
      'civ_hangar',
      'civ_jet_bridge',
      // [/feat-aviation]
    ];
    for (const tid of tourismBtns) {
      const btn = this.getBuildToolbarBtn(tid);
      if (!btn) continue;
      const minEra = getToolMinEra(tid);
      const locked = !state.infiniteMana && chosen.era < minEra;
      btn.dataset.eraLocked = String(locked);
      btn.title = locked
        ? `${TOOL_DEFS[tid].description} — Requires ${ERA_DEFS[minEra].name}`
        : `${TOOL_DEFS[tid].description} (${ERA_DEFS[minEra].shortName}+)`;
    }

    const megaWonderBtns: Array<[ToolId, MegaWonderId]> = [
      ['civ_solar_colossus', 'solar_colossus'],
      ['civ_poseidon_harbor', 'poseidon_harbor'],
      ['civ_titan_foundry', 'titan_foundry'],
      ['civ_world_tree_sanctum', 'world_tree_sanctum'],
    ];
    for (const [tid, mwId] of megaWonderBtns) {
      const btn = this.getBuildToolbarBtn(tid);
      if (!btn) continue;
      const status = getMegaWonderUnlockStatus(state, chosen, mwId, activeAspect);
      btn.dataset.eraLocked = String(!status.unlocked);
      if (!status.unlocked) {
        btn.setAttribute('aria-disabled', 'true');
      } else {
        btn.removeAttribute('aria-disabled');
      }
      btn.title = `${MEGA_WONDER_DEFS[mwId].name} (${MEGA_WONDER_DEFS[mwId].width}×${MEGA_WONDER_DEFS[mwId].height}) — ${status.reason}`;
    }

    const miracleBtns: ToolId[] = [
      'rain_cloud',
      'sun_inspire',
      'heal_shield',
      'spark_settlers',
      'lightning_bolt',
      'meteor_strike',
      'volcano',
      'tornado',
      'summon_avatar',
      'spawn_kraken',
    ];
    for (const mid of miracleBtns) {
      const btn = this.getBuildToolbarBtn(mid);
      if (!btn) continue;
      const def = TOOL_DEFS[mid];
      const bonus = getAspectMiracleBonus(activeAspect, chosen.deityPerkTier ?? 1, mid);
      const effectiveCost = miracleFaithCost(
        { deityAspect: activeAspect, deityPerkTier: chosen.deityPerkTier ?? 1 },
        mid
      );
      btn.dataset.empowered = String(bonus.empowered);
      const costText =
        bonus.empowered && effectiveCost < def.faithCost
          ? `${effectiveCost}⚡ (was ${def.faithCost}⚡)`
          : `${effectiveCost}⚡`;
      btn.title = bonus.empowered
        ? `${def.label} — ${costText} · ✨ ${bonus.summary}`
        : `${def.label} (${costText}) — ${def.description}`;
      // A recharging miracle counts down on its button (style.css draws data-cooldown).
      const recharging = state.infiniteMana ? 0 : miracleRechargeRemaining(state.civs, mid, state.totalTicks);
      if (recharging > 0) {
        btn.dataset.cooldown = String(recharging);
        btn.title = `${miracleCooldownMessage(mid, recharging)} (${costText})`;
      } else {
        delete btn.dataset.cooldown;
      }
    }

    if (chosen.era < MAX_ERA) {
      const next = ERA_DEFS[(chosen.era + 1) as EraId];
      const lorePct = Math.min(100, (chosen.knowledge / next.knowledgeReq) * 100);
      const popPct = next.popReq > 0 ? Math.min(100, (chosen.population / next.popReq) * 100) : 100;
      const eraPct = Math.min(lorePct, popPct);
      this.eraProgressLabel.textContent = `Age ${chosen.era}→${next.id}: ${Math.floor(chosen.knowledge)}/${next.knowledgeReq} Lore · ${chosen.population}/${next.popReq} Pop`;
      this.eraProgressBar.style.width = `${eraPct.toFixed(0)}%`;
    } else {
      this.eraProgressLabel.textContent = `Age III Metropolis · Wonder ${chosen.wonderBuilt ? 'Built!' : 'Ready'}`;
      this.eraProgressBar.style.width = '100%';
    }

    const rci = attract.rci;
    const bars: {
      key: 'residential' | 'commercial' | 'industrial';
      tag: string;
      val: number;
      reason: string;
      detail: string;
    }[] = [
      { key: 'residential', tag: 'R', val: rci.residential, reason: rci.resReason, detail: rci.resDetail },
      { key: 'commercial', tag: 'C', val: rci.commercial, reason: rci.comReason, detail: rci.comDetail },
      { key: 'industrial', tag: 'I', val: rci.industrial, reason: rci.indReason, detail: rci.indDetail },
    ];
    const tierMix = getCivTierMix(state, chosen.id);
    const tierMixText = (key: 'residential' | 'commercial' | 'industrial'): string => {
      const m = tierMix?.[key];
      return m && m[0] + m[1] + m[2] > 0 ? ` Mix: ${m[0]} low-rise · ${m[1]} mid-rise · ${m[2]} high-rise.` : '';
    };
    const nextRciHtml = bars
      .map(
        (b) => `<div class="rci-pill" style="--rci-pct:${b.val}%;--rci-accent:${ZONE_META[b.key].solid}" title="${esc(ZONE_META[b.key].label)} (${b.val}%): ${esc(b.detail)}${esc(tierMixText(b.key))}">
          <div class="rci-head"><span class="rci-tag">${b.tag}</span><span>${b.val}%</span></div>
          <div class="rci-track"><div class="rci-fill"></div></div>
          <span class="rci-sub">${esc(b.reason)}</span>
        </div>`
      )
      .join('');
    if (nextRciHtml !== this.lastRciHtml) {
      this.lastRciHtml = nextRciHtml;
      this.rciDemandBar.innerHTML = nextRciHtml;
    }

    // Live City Attractiveness & Actionable "What to Build Next" Advisor
    const mood = getCachedHappiness(state, chosen.id);
    const mayorApp = chosen.mayorReport?.approval;
    this.growthAppealLabel.textContent = `Appeal ${attract.score}/100 · ${attract.tierLabel}${mood ? ` · ${mood.face} Mood ${mood.score}` : ''}${mayorApp !== undefined ? ` · 🗳️ ${mayorApp}%` : ''}`;
    if (mood) this.growthAppealLabel.title = `Citizen mood: ${mood.moodLabel}. Open City Hall to see what they want.`;
    if (attract.projectedGrowthPerTick < 0) {
      this.growthRateBadge.textContent = `${attract.projectedGrowthPerTick.toFixed(1)}/t`;
      this.growthRateBadge.dataset.state = 'shrinking';
    } else if (attract.vacancy <= 0) {
      this.growthRateBadge.textContent = `🏠 Cap Full`;
      this.growthRateBadge.dataset.state = 'capped';
    } else {
      this.growthRateBadge.textContent = `+${attract.projectedGrowthPerTick.toFixed(1)}/t In`;
      this.growthRateBadge.dataset.state = 'growing';
    }
    this.progCityAppeal.value = attract.score;
    const appealFill =
      attract.score >= 76
        ? 'linear-gradient(90deg, #22c55e, #fde047)'
        : attract.score >= 52
          ? 'linear-gradient(90deg, #38bdf8, #4ade80)'
          : 'linear-gradient(90deg, #f59e0b, #ef4444)';
    this.progCityAppeal.style.setProperty('--progress-bar-fill', appealFill);

    const bedsChipTone = attract.vacancy <= 4 ? 'warn' : 'good';
    const bedsChipText =
      attract.vacancy <= 0
        ? `🏠 ${chosen.housingCap} Beds (Full)`
        : `🏠 ${chosen.housingCap} Beds (+${attract.vacancy} Open)`;
    const jobsChipTone = attract.unemployed >= 10 ? 'warn' : attract.openJobs >= 8 ? 'good' : 'neutral';
    const jobsChipText =
      attract.openJobs >= 0
        ? `💼 ${econ.systems.jobsAvailable} Jobs (+${attract.openJobs} Open)`
        : `💼 ${econ.systems.jobsAvailable} Jobs (${attract.unemployed} Need)`;
    const foodChipTone = (foodNet < 0.8 && !foodStoresFull(econ)) || chosen.food < 18 ? 'warn' : 'good';
    const foodChipText = `🌾 ${fmtRate(foodNet)} Food`;

    const nextGrowthStripHtml = `
      <span class="growth-chip" data-tone="${bedsChipTone}">${esc(bedsChipText)}</span>
      <span class="growth-chip" data-tone="${jobsChipTone}">${esc(jobsChipText)}</span>
      <span class="growth-chip" data-tone="${foodChipTone}">${esc(foodChipText)}</span>
    `;
    if (nextGrowthStripHtml !== this.lastGrowthStripHtml) {
      this.lastGrowthStripHtml = nextGrowthStripHtml;
      this.growthBalanceStrip.innerHTML = nextGrowthStripHtml;
    }

    // Every problem, grouped by urgency, plus burned lots to clear. The list diffs its own HTML and keeps open "Why"s.
    const groups = buildProblemGroups({
      recommendations: attract.recommendations,
      ruinLots: this.ruinCache.get(state.tiles, chosen.id, chosen.capital ?? { x: 0, y: 0 }, state.totalTicks),
      ruins: this.ruinCache.explore(state.tiles, chosen.id, chosen.capital ?? { x: 0, y: 0 }, state.totalTicks),
      infiniteMana: state.infiniteMana,
      smartToolFor: (c) => recommendSmartToolForTile(state.tiles[c.y][c.x], this.currentSearchEra).tool,
    });
    this.problemsPanel.render(groups, MAP_SIZE);
    this.lastProblemGroups = groups;
    this.renderLayerFix();

    const activeRoutes = state.tradeRoutes.filter(
      (r) => r.active && (r.fromCivId === chosen.id || r.toCivId === chosen.id)
    ).length;
    const tracks = state.evaluateVictories(false);
    const bestTrack = [...tracks].sort((a, b) => b.pct - a.pct)[0];
    const victoryBadge = state.victory
      ? `🏆 ${state.victory.winnerName}`
      : `${bestTrack?.pct ?? 0}%`;

    // City vitals, always visible: victory and health, how many residents each civic service reaches at full
    // strength (serviceCapacity.ts), and water / power only when they fall short. Under 60% reads as a warning.
    const vital = (icon: string, label: string, pct: number, title: string): string =>
      `<span class="vital-chip" data-tone="${pct < 60 ? 'warn' : pct < 85 ? 'neutral' : 'good'}" title="${esc(title)}">${icon} ${label}${Math.round(pct)}%</span>`;
    const svcVitals = (
      [
        ['health', '🏥', 'Hospital'],
        ['education', '🏫', 'School'],
        ['fire', '🚒', 'Fire'],
        ['police', '🚓', 'Police'],
      ] as const
    )
      .filter(([kind]) => kind !== 'police' || chosen.era >= 2)
      .map(([kind, icon, name]) =>
        vital(icon, '', getServiceCoverage(state, chosen.id, kind) * 100, `${name} coverage: residents-weighted strength (homes far from a station count partly)`)
      )
      .join('');
    const sysV = econ.systems;
    const utilVitals = [
      sysV.waterStageActive && sysV.wateredPct < 90 ? vital('🚰', '', sysV.wateredPct, 'Buildings with water') : '',
      sysV.powerStageActive && sysV.poweredPct < 90 ? vital('⚡', '', sysV.poweredPct, 'Buildings with power') : '',
    ].join('');
    const nextEmpireHtml = `
      <span class="vital-chip" title="Best victory track progress (Pantheon dialog has all tracks)">👑 ${esc(victoryBadge)}</span>
      <span class="vital-chip" data-tone="${chosen.health < 60 ? 'warn' : 'good'}" title="Public health">💚 ${chosen.health}%</span>
      ${svcVitals}${utilVitals}
      <span class="vital-chip" title="Cities and active trade routes">🏙️ ${chosen.cities.length || 1} · 🚂 ${activeRoutes}</span>
    `;
    if (nextEmpireHtml !== this.lastEmpireHtml) {
      this.lastEmpireHtml = nextEmpireHtml;
      this.empireTelemetryRow.innerHTML = nextEmpireHtml;
    }

    const jobsCensusLabel =
      attract.openJobs >= 8
        ? `+${attract.openJobs} open`
        : attract.unemployed >= 8
          ? `${attract.unemployed} idle`
          : `${econ.systems.jobsAvailable} ok`;

    const seaport = econ.systems.seaportExport ?? {
      civId: chosen.id,
      seaportCount: 0,
      activeSeaports: 0,
      blockadedSeaports: 0,
      activeCargoShips: 0,
      surplusGoods: 0,
      exportedGoods: 0,
      goldPerTick: 0,
    };
    const ferryLinesCount = econ.systems.ferryLinesCount ?? 0;
    const powerLoadPct = econ.systems.powerLoadPct ?? 0;
    const wf = chosen.workforce ?? econ.systems.workforceTiers;
    const demo = chosen.demographics ?? econ.systems.demographics;
    const tour = chosen.tourism ?? econ.systems.tourism;
    const arch = chosen.archaeology ?? econ.systems.archaeology;
    const activeBottlenecks = (wf?.staffingBottlenecks ?? []).filter((b) => b.buildingCount > 0 && b.bottlenecked);
    const staffingLabel =
      activeBottlenecks.length > 0
        ? `⚠️ ${Math.round((wf?.highEraStaffingMult ?? 1) * 100)}% (${activeBottlenecks.length} short)`
        : `${Math.round((wf?.highEraStaffingMult ?? 1) * 100)}% ok`;
    const treasuryPension = computeTreasuryPensionDrag(demo);
    const unslottedRelics = arch ? arch.artifacts.filter((a) => !a.slottedAt).length : 0;
    const tourEcon = tour?.economy;
    const tourNetGold = tourEcon ? tourEcon.netTourismGold : (tour?.totalTourismGold ?? 0);
    const tourBusLoops =
      tourEcon?.activeTourBusLines ??
      state.transitLines.filter((l) => l.civId === chosen.id && l.mode === 'tour_bus').length;
    const hotelOccPct = Math.round(tourEcon?.hotelOccupancyPct ?? 0);
    const tourGw = tour?.arrivalsByGateway ?? { ferry: 0, grandCentral: 0, highway: 0, airdock: 0, airport: 0, cruise: 0 };
    const nextCensusHtml = `
      <div class="census-grid">
        <span><span aria-hidden="true">⚡</span> Faith +${econ.faithPerTick.toFixed(1)}/t</span>
        <span><span aria-hidden="true">🚢</span> Trade +${econ.tradeGoldPerTick.toFixed(1)}/t</span>
        <span><span aria-hidden="true">⛴️</span> Ferries: <strong>${ferryLinesCount}</strong></span>
        <span><span aria-hidden="true">📦</span> Seaport: <strong>+${seaport.goldPerTick.toFixed(1)}🪙/t (${seaport.activeCargoShips}🚢)</strong></span>
        <span><span aria-hidden="true">🏘️</span> Res: <strong>${econ.counts.residential}</strong> (${chosen.housingCap}🏠)</span>
        <span><span aria-hidden="true">🏬</span> Com: <strong>${econ.counts.commercial}</strong></span>
        <span><span aria-hidden="true">🏭</span> Ind: <strong>${econ.counts.industrial}</strong></span>
        <span><span aria-hidden="true">🌾</span> Farms: <strong>${econ.counts.farms}</strong></span>
        <span><span aria-hidden="true">🏛️</span> Civic: <strong>${econ.counts.civic}</strong></span>
        <span><span aria-hidden="true">🏰</span> Def: <strong>${econ.counts.defense}</strong></span>
        <span><span aria-hidden="true">🛤️</span> Roads: <strong>${econ.counts.roads}</strong></span>
        <span><span aria-hidden="true">💼</span> Jobs: <strong>${econ.systems.jobsAvailable}</strong> (${esc(jobsCensusLabel)})</span>
        <span title="3-Tier Workforce: Laborers / Artisans (Schools &amp; Workshops) / Scholars &amp; Engineers (Academies &amp; Universities)"><span aria-hidden="true">🛠️</span> Tiers: <strong>${wf ? `${wf.laborers}L/${wf.artisans}A/${wf.scholarsEngineers}S` : `${econ.systems.workforce}W`}</strong></span>
        <span title="High-Era Skilled Staffing (Office Towers, Data Centers, Pharma Labs, Electronics Plants, Semiconductor Fabs, Mage Towers, Biodomes &amp; Spaceports)"><span aria-hidden="true">⚙️</span> Staffing: <strong>${esc(staffingLabel)}</strong></span>
        <span title="Generational Cohorts: Youth / Working-Age / Seniors"><span aria-hidden="true">🧬</span> Cohorts: <strong>${demo ? `${demo.youthSharePct}%Y/${demo.workingSharePct}%W/${demo.seniorSharePct}%S` : '28%Y/60%W/12%S'}</strong></span>
        <span title="Treasury Pension Co-Pay (Gross outlay -${(demo?.pensionCostGold ?? 0).toFixed(1)}🪙/t; worker payroll offsets up to 80% when in surplus)"><span aria-hidden="true">🏦</span> Pensions: <strong>-${treasuryPension.toFixed(1)}🪙/t (${(demo?.netPensionBalanceGold ?? 0) >= 0 ? '+' : ''}${(demo?.netPensionBalanceGold ?? 0).toFixed(1)})</strong></span>
        <span><span aria-hidden="true">📦</span> Supply: <strong>${econ.systems.supplyChainPct}%</strong></span>
        <span><span aria-hidden="true">💧</span> Water: <strong>${econ.systems.wateredPct}%</strong></span>
        <span><span aria-hidden="true">⚡</span> Grid: <strong>${econ.systems.poweredPct}% (${powerLoadPct}% load)</strong></span>
        <span><span aria-hidden="true">🎓</span> Edu: <strong>${econ.systems.educationLevel}%</strong></span>
        <span><span aria-hidden="true">🚌</span> Transit: <strong>${econ.systems.transitPct}%</strong></span>
        <span title="Arriving Visitors &amp; Net Tourism Gold across Airports, Cruise Ships, Ferries, Rail, Highways, Skyports &amp; Nature"><span aria-hidden="true">🧳</span> Tourists: <strong>${tour?.visitorsTotal ?? 0} (${tourNetGold >= 0 ? '+' : ''}${tourNetGold.toFixed(1)}🪙/t)</strong></span>
        <span title="7-Gateway Tourist Arrivals: Airports, Cruise Ships, Ferries, Rail, Highways, Skyports &amp; Nature Reserves"><span aria-hidden="true">✈️</span> Gateways: <strong>✈️${tourGw.airport ?? 0} 🛳️${tourGw.cruise ?? 0} ⛴️${tourGw.ferry} 🚉${tourGw.grandCentral} 🛣️${tourGw.highway} 🎈${tourGw.airdock}${tourGw.nature ? ` 🌿${tourGw.nature}` : ''}</strong></span>
        <span title="Sightseeing Tour Bus Loops &amp; Hotel Occupancy (${tourEcon?.lodgingCapacity ?? 0} rooms)"><span aria-hidden="true">🚍</span> Tour Loops: <strong>${tourBusLoops}</strong> · 🏨 <strong>${hotelOccPct}%</strong></span>
        <span title="Evening Entertainment &amp; Tavern/Venue Spending. Powered clubs, bars, markets and casinos earn a bonus when 3+ stand within 4 tiles of each other (a neon district)."><span aria-hidden="true">🌙</span> Nightlife: <strong>+${(tour?.nightlifeGold ?? 0).toFixed(1)}🪙/t${tour?.isNightlifeActive ? ' (Live)' : ''}</strong>${(tour?.nightlifeVenueCount ?? 0) > 0 ? ` · ${tour?.nightlifeVenueCount} venue${tour?.nightlifeVenueCount === 1 ? '' : 's'}${(tour?.neonDistricts ?? 0) > 0 ? ` · 🌃 ${tour?.neonDistricts} neon district${tour?.neonDistricts === 1 ? '' : 's'}` : ''}` : ''}</span>
        <span title="${unslottedRelics > 0 ? `${unslottedRelics} uncurated Relic(s) ready in Vault — exhibit in a Museum, Art Gallery, Natural History Museum or Cathedral!` : 'Discovered Relics &amp; Active 2+/3-Piece Landmark Set Bonuses'}"><span aria-hidden="true">🏺</span> Relics: <strong>${arch?.artifacts.length ?? 0} (${arch?.activeSetCount ?? 0} sets)</strong>${unslottedRelics > 0 ? ' ✨' : ''}</span>
        <span><span aria-hidden="true">💰</span> Tax: <strong>${chosen.taxRate ?? 9}%</strong></span>
        ${econ.counts.blueprints > 0 ? `<span><span aria-hidden="true">🚧</span> Sites: <strong>${econ.counts.blueprints}</strong></span>` : ''}
      </div>
    `;
    if (nextCensusHtml !== this.lastCensusHtml) {
      this.lastCensusHtml = nextCensusHtml;
      this.censusPanel.innerHTML = nextCensusHtml;
    }

    if (this.regionalMini) {
      const borders = (state.borderConnections ?? []).filter((b) => b.civId === chosen.id);
      const contracts = (econ.systems.neighborContracts ?? chosen.neighborContracts ?? []).filter((c) => c.active);
      const labor = econ.systems.crossCivLabor ?? state.crossCivLabor;
      const borderHwy = borders.filter((b) => b.kind === 'highway').length;
      const borderRail = borders.filter((b) => b.kind === 'rail').length;
      const borderSea = borders.filter((b) => b.kind === 'sea').length;
      const contractGold = contracts.reduce((s, c) => s + c.goldDeltaPerTick, 0);
      const rComp = chosen.regionalCompetition;
      const compRankTxt = rComp
        ? `#${rComp.rank} · ${rComp.tourismSharePct}% tour (${rComp.competitionGoldPerTick >= 0 ? '+' : ''}${rComp.competitionGoldPerTick.toFixed(1)}🪙/t)`
        : 'Evaluating...';
      const mig = chosen.migration ?? econ.systems.migration;
      const talentTxt = mig
        ? mig.netSkilledDelta > 0
          ? `+${mig.netSkilledDelta} inflow (Pull ${mig.pullScore})`
          : mig.netSkilledDelta < 0
            ? `${mig.netSkilledDelta} drain (Push ${mig.pushScore})`
            : `Balanced (Push ${mig.pushScore}/Pull ${mig.pullScore})`
        : 'Balanced';
      const gw = tour?.arrivalsByGateway ?? { ferry: 0, grandCentral: 0, highway: 0, airdock: 0, airport: 0, cruise: 0 };
      const nextRegionalHtml = `
        <div class="standing-line"><span>Regional Rank</span><span class="insp-k">${esc(compRankTxt)}</span></div>
        <div class="standing-line"><span>Border Links (${borders.length})</span><span class="insp-k">🛣️${borderHwy} · 🚆${borderRail} · ⚓${borderSea}</span></div>
        <div class="standing-line"><span>Off-Map Contracts (${contracts.length})</span><span class="insp-k">${contractGold >= 0 ? '+' : ''}${contractGold.toFixed(1)}🪙/t</span></div>
        <div class="standing-line"><span>Seaport Export</span><span class="insp-k">${seaport.exportedGoods} goods · +${seaport.goldPerTick.toFixed(1)}🪙/t</span></div>
        <div class="standing-line"><span>Cross-Civ Labor</span><span class="insp-k">↗${labor.residentsWorkingAbroad} abroad · ↙${labor.foreignWorkersIn} guest</span></div>
        <div class="standing-line"><span>Commuters (R/T/F)</span><span class="insp-k">🚗${labor.roadCommuters} · 🚆${labor.railCommuters} · ⛴️${labor.ferryCommuters}</span></div>
        <div class="standing-line"><span>Talent Flow</span><span class="insp-k">${esc(talentTxt)}</span></div>
        <div class="standing-line"><span>Tourism Gateways (${tour?.visitorsTotal ?? 0})</span><span class="insp-k">✈️${gw.airport ?? 0} · 🛳️${gw.cruise ?? 0} · ⛴️${gw.ferry} · 🚉${gw.grandCentral} · 🛣️${gw.highway} · 🎈${gw.airdock}${gw.nature ? ` · 🌿${gw.nature}` : ''}</span></div>
        <div class="standing-line"><span>Tourism Economy</span><span class="insp-k">🚍${tourBusLoops} loop${tourBusLoops === 1 ? '' : 's'} · 🏨${hotelOccPct}% occ · ${tourNetGold >= 0 ? '+' : ''}${tourNetGold.toFixed(1)}🪙/t net</span></div>
      `;
      if (nextRegionalHtml !== this.lastRegionalHtml) {
        this.lastRegionalHtml = nextRegionalHtml;
        this.regionalMini.innerHTML = nextRegionalHtml;
      }
    }

    // Mini Standings list for all realms
    const nextStandingsHtml = state.civs
      .map((c) => {
        const rel =
          c.id === chosen.id
            ? 'Chosen'
            : c.vassalOf === chosen.id
              ? '👑 Vassal'
              : chosen.relations[c.id] === 'war'
                ? 'War!'
                : chosen.relations[c.id] === 'alliance'
                  ? 'Ally'
                  : chosen.relations[c.id] === 'trade'
                    ? 'Trade'
                    : 'Neutral';
        const standing = c.id !== chosen.id && c.isAlive ? getStandingWith(chosen, c.id) : null;
        const trustTag = standing
          ? ` · ${standing.trust}♥${standing.embargoActive ? '🚫' : standing.sisterCityCompact ? '📜' : ''}`
          : '';
        const status = c.isAlive ? `${ERA_DEFS[c.era].shortName} · ${c.population}👤 · ${rel}${trustTag}` : 'Fallen';
        return `<div class="standing-line">
          <span><span class="civ-dot" style="background:${esc(c.color)}"></span><strong>${esc(c.name)}</strong></span>
          <span class="insp-k">${esc(status)}</span>
        </div>`;
      })
      .join('');
    if (nextStandingsHtml !== this.lastStandingsHtml) {
      this.lastStandingsHtml = nextStandingsHtml;
      this.standingsMini.innerHTML = nextStandingsHtml;
    }

    const activeInv = state.getActiveInvasionEvent();
    if (activeInv && activeInv.id !== this.dismissedInvasionId) {
      this.invasionAlertBar.hidden = false;
      this.invasionAlertBar.dataset.invId = String(activeInv.id);
      this.invasionAlertBar.dataset.invX = String(activeInv.spawnX);
      this.invasionAlertBar.dataset.invY = String(activeInv.spawnY);
      this.invasionAlertText.textContent = `🚨 ${activeInv.title} · ${activeInv.unitIds.length} raider(s)`;
      if (this.lastAnnouncedInvasionId !== activeInv.id) {
        this.lastAnnouncedInvasionId = activeInv.id;
        this.announce(
          `Invasion warning: ${activeInv.title} from the ${activeInv.direction}. Actions available.`
        );
      }
    } else {
      this.invasionAlertBar.hidden = true;
    }

    const alerts = state.getOracles().filter((r) => r.status !== 'good').length + (state.activeDilemma ? 1 : 0);
    const nextAlertText = String(alerts);
    if (alerts > 0) {
      if (this.oracleBadge.hidden) this.oracleBadge.hidden = false;
      if (this.oracleBadge.textContent !== nextAlertText) this.oracleBadge.textContent = nextAlertText;
    } else {
      if (!this.oracleBadge.hidden) this.oracleBadge.hidden = true;
    }

    this.renderTickerTrack(state);
    this.syncCitizenPulsePopover(state);
    this.updateScenarioPill(state);
    this.updateDisasterPill(state);
    this.updateMegaprojectPill(state);

    const nextChronCount = String(state.chronicle.length);
    if (this.lastChronicleCountText !== nextChronCount) {
      this.lastChronicleCountText = nextChronCount;
      this.chronicleCount.textContent = nextChronCount;
    }
    const nextLedgerHtml = `
      <div class="ledger-title">${esc(chosen.name)} Live Yields (Per Tick)</div>
      <div class="ledger-rates">
        <span>Food <strong>${foodNet >= 0 ? '+' : ''}${foodNet.toFixed(1)}</strong></span>
        <span>Wood <strong>+${(econ.woodPerTick + econ.marketWoodPerTick).toFixed(1)}</strong></span>
        <span>Stone <strong>+${(econ.stonePerTick + econ.marketStonePerTick).toFixed(1)}</strong></span>
        ${goldLedgerHtml(econ)}
        <span>Tax <strong>+${econ.taxGoldPerTick.toFixed(1)}</strong></span>
        <span>Lore <strong>+${econ.lorePerTick.toFixed(1)}</strong></span>
        <span>Faith <strong>+${econ.faithPerTick.toFixed(1)}</strong></span>
      </div>
    `;
    if (nextLedgerHtml !== this.lastLedgerHtml) {
      this.lastLedgerHtml = nextLedgerHtml;
      this.chronicleLedgerSummary.innerHTML = nextLedgerHtml;
    }
    const nextChronicleHtml = state.chronicle
      .map(
        (entry) => `<li class="chronicle-item ${entry.severity}">
          <span class="chronicle-text">${esc(entry.text)}</span>
          ${
            entry.focusTile
              ? `<button type="button" class="mini-btn" data-chronicle-x="${entry.focusTile.x}" data-chronicle-y="${entry.focusTile.y}">Jump (${entry.focusTile.x},${entry.focusTile.y})</button>`
              : ''
          }
        </li>`
      )
      .join('');
    if (nextChronicleHtml !== this.lastChronicleHtml) {
      this.lastChronicleHtml = nextChronicleHtml;
      this.chronicleHistoryList.innerHTML = nextChronicleHtml;
    }
    // Trends tab: drawn only while it is showing, and only when a year closes or a marker is added.
    if (this.chronicleTab === 'trends' && this.chronicleTrendsPanel) {
      const ledger = state.yearLedger ?? [];
      const events = state.yearEvents ?? [];
      const key = trendsKey(ledger, events);
      if (key !== this.lastTrendsKey) {
        this.lastTrendsKey = key;
        this.chronicleTrendsPanel.innerHTML = renderTrendsPanel(ledger, events);
      }
    }
    if (this.chronicleTab === 'timelapse') this.timelapse?.sync(state.timelapseFrames ?? []);
  }

  private syncCitizenPulsePopover(state: WorldState): void {
    const chosen = state.getChosenCiv();
    const posts = state.citizenFeed !== undefined ? state.citizenFeed : generateCitizenFeed(state);
    state.citizenFeed = posts;
    const countText = String(posts.length);
    if (this.citizenPulseCount && this.lastCitizenPulseCountText !== countText) {
      this.lastCitizenPulseCountText = countText;
      this.citizenPulseCount.textContent = countText;
    }
    if (!this.citizenPulseBody) return;
    const mr = chosen?.mayorReport;
    const activePet = state.activeDilemma?.kind === 'neighborhood_petition' ? state.activeDilemma : null;
    const key = `${citizenFeedKey(posts)}|${mr?.approval ?? 0}:${mr?.termStatus ?? ''}|${activePet?.id ?? ''}`;
    if (key === this.lastCitizenPulseKey) return;
    this.lastCitizenPulseKey = key;
    this.citizenPulseBody.innerHTML = renderCitizenFeedHtml(posts, mr, activePet);
  }

  public updateInspector(tile: Tile | null, state: WorldState, routeQueryActive = false): void {
    this.lastHudState = state; // [review-fix]
    if (!tile) {
      if (this.lastInspectorHtml !== '') {
        this.lastInspectorHtml = '';
        this.inspectorEl.textContent =
          'Hover or click any tile to inspect elevation, territory owner, fertility, structures, and nearby agents.';
        this.writeInspectActions('');
      }
      this.routePanel?.update(null, []);
      return;
    }

    const owner = tile.ownerCivId !== null ? state.getCiv(tile.ownerCivId)?.name ?? 'Unknown' : 'Wilds';
    const roadStyleDef =
      tile.structure === 'road' || tile.structure === 'bridge'
        ? ROAD_STYLE_DEFS[getEffectiveRoadStyle(tile)]
        : null;
    const roadTierLabel =
      tile.structure === 'road'
        ? `Lv.${Math.max(1, Math.round(tile.level || 1))}`
        : '';
    const tierText =
      tile.level > 1 || tile.structure === 'house' || tile.structure === 'farm' || tile.structure === 'market'
        ? ` · Lv.${tile.level}`
        : '';
    const sidewalkStnSuffix =
      tile.hasSubwayStation && tile.structure !== 'metro_station' ? ' · 🚇 Subway Entrance' : '';
    const infraFeatureSuffix = [
      tile.isTunnel ? '⛰️ Tunnel' : '',
      tile.hasOverpass ? '🛣️ Overpass' : '',
      tile.hasRailCrossing ? '🚂 Rail Crossing' : '',
      tile.hasBusStop ? '🚏 Bus Shelter' : '',
      tile.hasTourBusStop || tile.manualStopKind === 'tour_bus' ? '🚍 Tour Bus Stop' : '',
      tile.transferHub ? '🔁 Transfer Hub' : '',
    ]
      .filter(Boolean)
      .map((s) => ` · ${s}`)
      .join('');
    const mtSz = getMultiTileSize(tile);
    const footprintBadge = mtSz.w * mtSz.h > 1 ? ` [${mtSz.w}×${mtSz.h}]` : '';
    const effPipeEra = Math.max(
      tile.structureEra,
      tile.ownerCivId !== null ? state.getCiv(tile.ownerCivId)?.era ?? tile.structureEra : tile.structureEra
    ) as EraId;
    const pipeModern = isWaterPipeEra(effPipeEra);
    const waterPipeSuffix =
      tile.waterPipe && tile.structure !== 'aqueduct'
        ? pipeModern
          ? ' · 🚰 Water Main Pipe'
          : ' · 🏛️ Aqueduct Overpass'
        : '';
    const structureBaseLabel =
      tile.structure === 'aqueduct'
        ? tileStyleEra(effPipeEra, tile.x, tile.y) >= 5
          ? 'Astral Hydro-Main'
          : pipeModern
            ? 'Water Main & Pump Tower'
            : 'Aqueduct'
        : tile.structure === 'ruins'
          ? ruinsLabel(tile)
          : STRUCTURE_DEFS[tile.structure].label;
    const stName =
      tile.structure === 'none'
        ? tile.waterPipe
          ? pipeModern
            ? 'Underground Water Pipe (Vacant Lot)'
            : 'Stone Aqueduct Channel'
          : 'Natural Terrain'
        : tile.structure === 'road' && roadStyleDef
          ? `${roadStyleDef.icon} ${roadStyleDef.label} (${roadTierLabel} · Age ${tile.structureEra})${sidewalkStnSuffix}${infraFeatureSuffix}${waterPipeSuffix}`
          : tile.structure === 'bridge' && roadStyleDef
            ? `${roadStyleDef.icon} ${roadStyleDef.bridgeLabel} (Age ${tile.structureEra})${sidewalkStnSuffix}${infraFeatureSuffix}${waterPipeSuffix}`
            : tile.structure === 'park' && tile.parkStyle
              ? `${PARK_STYLE_DEFS[tile.parkStyle].icon} ${PARK_STYLE_DEFS[tile.parkStyle].label}${footprintBadge} (Age ${tile.structureEra})${waterPipeSuffix}`
              : `${structureBaseLabel}${footprintBadge} (Age ${tile.structureEra}${tierText})${sidewalkStnSuffix}${infraFeatureSuffix}${waterPipeSuffix}`;
    const densityRoman = tile.zoneDensity === 1 ? 'I' : tile.zoneDensity === 2 ? 'II' : 'III';
    const zoneText =
      tile.zone === 'none' ? 'Unzoned' : `${ZONE_META[tile.zone].label} · Density ${densityRoman}`;
    const perCellHousing = tileHousingCapacity(tile);
    const { w: tileW, h: tileH } = getMultiTileSize(tile);
    const tileArea = tileW * tileH;
    const isMergedMultiHousing =
      tileArea > 1 &&
      isMultiTile(tile) &&
      tile.structure !== 'campus_dorm' &&
      !isMultiTile2x2(tile.structure) &&
      !isMegaWonder(tile.structure) &&
      getFixedMultiTileDims(tile.structure) === null;
    const tileHousing = perCellHousing > 0 ? (isMergedMultiHousing ? perCellHousing * tileArea : perCellHousing) : 0;
    const jobRatio = lotAreaRatio(tile.structure, tileW, tileH);
    const fMult = jobRatio <= 1 ? 1 : jobRatio * (jobRatio >= 16 ? 1.25 : jobRatio >= 9 ? 1.18 : 1.1);
    const baseTileJobs =
      tile.structure === 'none'
        ? 0
        : tile.structure === 'eco_arcology'
          ? ecoArcologyYield(state, tile).jobs
          : Math.round(jobsProvidedBy(tile.structure, tile.level) * fMult);
    const tileJobs = isVacant(tile)
      ? 0
      : baseTileJobs === 0
        ? 0
        : tile.missingUtility === 'road'
          ? Math.max(1, Math.round(baseTileJobs * 0.5))
          : baseTileJobs;
    const housingInfo = tileHousing > 0 ? ` · +${tileHousing} Housing` : '';
    const housingJobsParts: string[] = [];
    if (tileHousing > 0) housingJobsParts.push(`🏠 ${tileHousing} Housing`);
    if (tileJobs > 0) housingJobsParts.push(`💼 ${tileJobs} Jobs`);
    const housingJobsSummary =
      housingJobsParts.length > 0
        ? housingJobsParts.join(' · ')
        : tile.zone !== 'none' && tile.structure === 'none'
          ? 'Zones build free Houses/Jobs near roads'
          : '—';
    const nearbyUnits = state.units.filter(
      (u) => u.hp > 0 && Math.hypot(u.x - (tile.x + 0.5), u.y - (tile.y + 0.5)) <= 1.5
    );
    const unitSummary =
      nearbyUnits.length > 0
        ? nearbyUnits
            .slice(0, 3)
            .map((u) => {
              const ownerName = u.isRaider ? 'Raiders' : u.civId ? state.getCiv(u.civId)?.name ?? '' : 'Wild';
              const rank = getUnitVeterancyRank(u.xp ?? 0);
              const stars = rank >= 2 ? ' ★★' : rank === 1 ? ' ★' : '';
              const supplyTag = u.inSupply === false && !u.isRaider ? ' [Low Supply]' : '';
              const roleLabel = u.role.replace(/_/g, ' ').replace(/\b\w/g, (m) => m.toUpperCase());
              return `${roleLabel}${stars}${ownerName ? ` (${ownerName})` : ''}${supplyTag}`;
            })
            .join(', ')
        : 'None';

    const baseHazard =
      tile.terrain === 'lava'
        ? 'MOLTEN LAVA!'
        : tile.onFire > 0
          ? 'BURNING!'
          : tile.blockaded
            ? 'NAVAL BLOCKADE! (Sea Trade Halted)'
            : tile.breached
              ? 'BREACHED RAMPART! (Seal w/ Sappers or Wall)'
              : tile.plagueTimer > 0
                ? `PLAGUED (${tile.plagueTimer}t)!`
                : tile.blessedTimer > 0
                  ? `Blessed (${tile.blessedTimer}t)`
                  : 'Calm';
    // [review-fix] the Status row says what is going on when a power cut, flood, medical call, fire or crime is live
    // here, instead of "Calm". Notes also feed the alert at the top of this card and the floating Inspect card.
    const tileNotes: InspectNote[] = inspectNotes(state, tile);
    const incidentNote = tileNotes.find((n) => n.kind === 'incident');
    const hazard =
      incidentNote && (baseHazard === 'Calm' || baseHazard.startsWith('Blessed')) ? (incidentNote.label ?? incidentNote.text) : baseHazard;

    const diag = diagnoseTileUpgrade(state, tile);
    const utilityNotice =
      tile.structure !== 'none' &&
      tile.structure !== 'road' &&
      tile.structure !== 'bridge' &&
      tile.structure !== 'gate' &&
      tile.structure !== 'canal' &&
      tile.structure !== 'drawbridge' &&
      tile.structure !== 'ruins' &&
      tile.structure !== 'wall' &&
      tile.structure !== 'rail_track' &&
      tile.structure !== 'rail_bridge' &&
      tile.structure !== 'pedestrian_street' &&
      tile.structure !== 'quay' &&
      tile.buildProgress >= 100
        ? tile.missingUtility === 'road'
          ? tileHousing > 0
            ? '🚫 Disconnected from Road (-45% cap)'
            : tileJobs > 0
              ? '🚫 Disconnected from Road (-50% jobs)'
              : '🚫 Disconnected from Road'
          : tile.missingUtility === 'water'
            ? '💧 Needs Aqueduct / Water Main'
            : tile.missingUtility === 'power'
              ? '⚡ Needs Power Works Conduit'
              : tile.missingUtility === 'job'
                ? '💼 Needs Workers / Open Jobs'
                : '✅ Road · Water · Power OK'
        : '';
    const vacantText = vacantBuildingNotice(tile);
    const vacantHtml = vacantText
      ? `<div class="insp-upgrade"><div class="insp-k">🔒 ${esc(vacantText)}</div></div>`
      : '';
    const diagHtml = diag
      ? `<div class="insp-upgrade">
          <div class="insp-upgrade-flags">
            <span>${diag.hasRoad ? '✅' : '⚪'} Road</span>
            <span>${diag.hasWater ? '✅' : '⚪'} Water</span>
            <span>${diag.hasSupply ? '✅' : '⚪'} Supply</span>
            <span>${diag.hasCivicAura ? '✅' : '⚪'} Aura</span>
            <span>${diag.hasPower ? '⚡' : '⚪'} Power</span>
          </div>
          <div class="insp-k">${esc(diag.nextHint)}${tile.zone === 'industrial' || getStructureZoneCategory(tile.structure) === 'industrial' ? '' : ` (Land Val ${diag.landValue} · Smog ${diag.pollution})`}</div>
          ${tile.missingUtility === 'job' && utilityNotice ? `<div class="insp-k">${esc(utilityNotice)}</div>` : ''}
        </div>`
      : utilityNotice
        ? `<div class="insp-upgrade"><div class="insp-k">${esc(utilityNotice)}</div></div>`
        : '';

    // Market desirability: why this lot grew (or did not grow) into what it is. Zoning is the ceiling, this decides.
    const des = tile.zone !== 'none' && tile.elevation > 0 ? computeDesirability(state, tile, tile.zone) : null;
    const romanOf = (n: number): string => (n === 3 ? 'III' : n === 2 ? 'II' : 'I');
    const curDensityTier = tile.structure !== 'none' ? getStructureDensityTier(tile.structure) : 0;
    const marketRowText = des
      ? `${des.score}/100 · supports ${romanOf(des.tier)}${des.tier < tile.zoneDensity ? ` (zoned ${romanOf(tile.zoneDensity)})` : ''}`
      : '';
    const fmtFactor = (f: { label: string; points: number }): string =>
      `<span class="${f.points > 0 ? 'insp-pos' : 'insp-neg'}">${f.points > 0 ? '+' : ''}${Math.round(f.points)} ${esc(f.label)}</span>`;
    const marketHtml = des
      ? (() => {
          const pulls = des.factors.filter((f) => f.points >= 1).slice(0, 4);
          const drags = des.factors.filter((f) => f.points <= -1).slice(0, 3);
          const tierNow = curDensityTier as 1 | 2 | 3;
          const preserved = tile.structure !== 'none' && !canRedevelopTile(state, tile);
          const skyscraperProtected = tile.structure !== 'none' && isProtectedSkyscraper(tile);
          const poorSpot = curDensityTier >= 2 && !preserved && shouldDecline(des.score, tierNow);
          const inGrace = isInDeclineGrace(tile, state.paceYear, tierNow);
          const inUpgradeHold = tile.structure !== 'none' && isInUpgradeGrace(tile, state.paceYear);
          const declining = poorSpot && !inGrace && shouldDecline(des.score, tierNow, des.inputs.demand);
          const heldByDemand = poorSpot && !inGrace && !declining;
          const tileCat = tile.structure !== 'none' ? getStructureZoneCategory(tile.structure) : 'none';
          const isRezoneHere =
            tileCat !== 'none' &&
            tileCat !== tile.zone &&
            !(tile.zone === 'industrial' && (tileCat === 'commercial' && (tile.structure === 'office_tower' || tile.structure === 'data_center' || tile.structure === 'business_park')));
          const nextUpDemand = isRezoneHere
            ? REZONE_CONVERSION_MIN_DEMAND
            : tierNow >= 2 || tile.structure === 'workshop'
              ? SKYSCRAPER_UPGRADE_MIN_DEMAND
              : ZONE_UPGRADE_MIN_DEMAND;
          const waitingForDemand =
            tile.structure !== 'none' &&
            (isRezoneHere || (curDensityTier > 0 && curDensityTier < tile.zoneDensity && des.tier > curDensityTier)) &&
            des.inputs.demand < nextUpDemand;
          const note = preserved
            ? '🏛️ Historic protection active — shielded from automatic redevelopment.'
            : declining
              ? '📉 Desirability has collapsed here; this building will slowly step down unless conditions recover.'
              : heldByDemand
                ? '⚠️ A poor spot for a building this size; only city-wide demand keeps it standing.'
                : skyscraperProtected
                  ? `🏙️ Skyscraper built-in protection — stays standing unless desirability collapses (< ${declineScoreThreshold(3)}) or disaster strikes.`
                  : inUpgradeHold
                    ? '🛡️ Newly built protection — shielded from automatic redevelopment during its grace period.'
                    : waitingForDemand
                      ? `🛡️ Stable neighborhood — standing buildings won't redevelop until zone demand reaches ${nextUpDemand}+ (now ${Math.round(des.inputs.demand)}).`
                      : des.tier < tile.zoneDensity
                        ? `Zoned ${romanOf(tile.zoneDensity)}, but the market only supports ${romanOf(des.tier)} here: fix the drags to grow taller.`
                        : 'The market supports the zoned density here.';
          // Push and pull between tiers: which size of building this lot actually wants (sim/densityDemand.ts).
          const allowedTier = highestSupportedTier(state, state.getCiv(tile.ownerCivId) ?? state.getChosenCiv(), tile.x, tile.y, tile.zoneDensity);
          const allowed = (des.tier < allowedTier ? des.tier : allowedTier) as 1 | 2 | 3;
          const tiers = explainTierDemand(state, tile, des, allowed, getCivTierMix(state, tile.ownerCivId));
          const tierName = (n: number): string =>
            tile.zone === 'industrial'
              ? n === 3
                ? 'Heavy plants'
                : n === 2
                  ? 'Mid-size plants'
                  : 'Small workshops'
              : n === 3
                ? 'High-rise'
                : n === 2
                  ? 'Mid-rise'
                  : 'Low-rise';
          const tierRows = tiers
            .filter((td) => td.tier <= allowed)
            .map((td) => {
              const topPulls = td.pulls.slice(0, 2).map((p) => `<span class="insp-pos">+${Math.round(p.points)} ${esc(p.label)}</span>`);
              const topPushes = td.pushes.slice(0, 2).map((p) => `<span class="insp-neg">${Math.round(p.points)} ${esc(p.label)}</span>`);
              return `<div class="insp-tier-row"><strong>${tierName(td.tier)}</strong> <span class="insp-k">net ${td.net >= 0 ? '+' : ''}${Math.round(td.net)}</span>
              <div class="insp-upgrade-flags">${[...topPulls, ...topPushes].join('')}</div></div>`;
            })
            .join('');
          const tierHtml =
            allowed >= 2
              ? `<div class="insp-k insp-tier-head">${esc(densityHeadline(tiers, allowed, tile.zoneDensity, des.zone))}</div>${tierRows}`
              : '';
          return `<div class="insp-upgrade insp-market">
          <div class="insp-k">🏙️ Market demand for this lot: <strong>${des.score}</strong>/100</div>
          ${pulls.length ? `<div class="insp-upgrade-flags">${pulls.map(fmtFactor).join('')}</div>` : ''}
          ${drags.length ? `<div class="insp-upgrade-flags">${drags.map(fmtFactor).join('')}</div>` : ''}
          <div class="insp-k">${esc(note)}</div>
          ${tierHtml}
        </div>`;
        })()
      : '';

    const ownerCiv = tile.ownerCivId !== null ? state.getCiv(tile.ownerCivId) : undefined;
    const seaportSummary =
      (tile.structure === 'cargo_seaport' || tile.structure === 'cargo_quay') && ownerCiv
        ? computeEconomyBreakdown(state, ownerCiv, getLatestCitySystemsReport(state, ownerCiv.id)).systems.seaportExport
        : null;
    const megaWonderDef = isMegaWonder(tile.structure) ? MEGA_WONDER_DEFS[tile.structure] : null;

    const isOneWayOrHwy =
      ((tile.structure === 'road' || tile.structure === 'bridge') && roadStyleDef?.id === 'one_way') ||
      tile.elevatedDeck?.kind === 'highway';
    const isTollBooth = tile.structure === 'toll_booth';
    // Service capacity row: "Serving 7,200 of 1,200 residents (17%) · Lv 1". The paid Upgrade is in the action bar.
    const svcAnchorX = tile.multiTileOrigin?.x ?? tile.x;
    const svcAnchorY = tile.multiTileOrigin?.y ?? tile.y;
    const primaryTile = state.tiles[svcAnchorY]?.[svcAnchorX] ?? tile;
    const primaryMt = getMultiTileSize(primaryTile);
    const stationLoad = isCapacityService(primaryTile.structure) ? getStationLoad(state, svcAnchorX, svcAnchorY) : undefined;
    const svcLevel = serviceLevel(primaryTile);
    const isWasteUpgradeable = isUpgradeableWasteFacility(primaryTile.structure);
    const isCampusUpgradeable = isUpgradeableCampusBuilding(primaryTile.structure);
    // A memorial park takes no more burials, so it has nothing to upgrade.
    const isSocialUpgradeable =
      isUpgradeableSocialFacility(primaryTile.structure) && !primaryTile.cemeteryConsecrated;
    const socialUpgradeGain = (): string => {
      const next = { level: (svcLevel + 1) as Tile['level'] };
      if (primaryTile.structure === 'cemetery') return `room for ${cemeteryLotCapacity(next).toLocaleString()} burials`;
      if (primaryTile.structure === 'crematorium') return `cremates ${next.level}x as many as at level 1`;
      return `${shelterLotCapacity(next, getDepartmentBudgetMult(state.getChosenCiv(), 'educationHealth', 'health'))} beds`;
    };
    const canUpgradeService =
      (stationLoad !== undefined || isWasteUpgradeable || isCampusUpgradeable || isSocialUpgradeable) &&
      primaryTile.ownerCivId === state.chosenCivId &&
      primaryTile.buildProgress >= 100 &&
      svcLevel < SERVICE_MAX_LEVEL;
    const upgradeCost = canUpgradeService ? serviceUpgradeCost(primaryTile.structure, svcLevel, primaryMt.w, primaryMt.h) : 0;
    const serviceLoadRow = stationLoad
      ? `<span class="insp-k">Service Load</span><span class="insp-v">Serving ${Math.round(stationLoad.load).toLocaleString()} of ${Math.round(stationLoad.capacity).toLocaleString()} residents (${Math.round(stationLoad.ratio * 100)}%) · Lv ${svcLevel}</span>`
      : isCampusUpgradeable
        ? `<span class="insp-k">Campus Level</span><span class="insp-v">Lv ${svcLevel} · Land Value x${campusLevelScale(svcLevel).toFixed(1)}${primaryTile.structure === 'campus_dorm' ? ` · ${Math.round(tileHousingCapacity(primaryTile))} beds` : ''}</span>`
        : isWasteUpgradeable
        ? `<span class="insp-k">Facility Level</span><span class="insp-v">Lv ${svcLevel} · ${Math.round(disposalCapacityPerTick(primaryTile)).toLocaleString()} t/tick</span>`
        : '';
    const upgradeServiceBtn = canUpgradeService
      ? `<button type="button" class="mini-btn insp-primary-btn" data-inspector-action="upgrade-service" title="${isSocialUpgradeable ? `Upgrade to level ${svcLevel + 1}: ${socialUpgradeGain()}` : isCampusUpgradeable ?`Upgrade to level ${svcLevel + 1}: ${primaryTile.structure === 'campus_dorm' ? 'more student housing, ' : ''}richer grounds and +20% Land Value` : isWasteUpgradeable ? `Upgrade to level ${svcLevel + 1}: processes ${(1 + 0.25 * svcLevel).toFixed(2)}x the base tons per tick` : `Upgrade to level ${svcLevel + 1}: serves ${svcLevel + 1}x the base residents and reaches ${1 + SERVICE_RADIUS_GROWTH_PER_LEVEL * svcLevel}x as far`}">⬆ Upgrade to Lv ${svcLevel + 1} · ${upgradeCost}🪙</button>`
      : '';

    const isSidewalkMetro =
      tile.hasSubwayStation && (tile.structure === 'road' || tile.structure === 'pedestrian_street');
    const isUpgradeableTransit = isSidewalkMetro || isUpgradeableTransitBuilding(primaryTile.structure);
    const transitLv = isSidewalkMetro
      ? Math.max(1, Math.min(SERVICE_MAX_LEVEL, Math.round(tile.subwayLevel || 1)))
      : serviceLevel(primaryTile);
    const canUpgradeTransit =
      isUpgradeableTransit &&
      primaryTile.ownerCivId === state.chosenCivId &&
      (isSidewalkMetro || primaryTile.buildProgress >= 100) &&
      transitLv < SERVICE_MAX_LEVEL;
    const transitUpgCost = canUpgradeTransit
      ? transitBuildingUpgradeCost(
          isSidewalkMetro ? 'metro_station' : primaryTile.structure,
          transitLv,
          isSidewalkMetro ? 1 : primaryMt.w,
          isSidewalkMetro ? 1 : primaryMt.h
        )
      : 0;
    const upgradeTransitBtn = canUpgradeTransit
      ? `<button type="button" class="mini-btn insp-primary-btn" data-inspector-action="upgrade-transit-station" title="Upgrade transit hub capacity &amp; walk catchment to Lv ${transitLv + 1}">⬆ Hub Lv ${transitLv + 1} · ${transitUpgCost}🪙</button>`
      : '';

    // One upgrade button per corridor kind stacked on this tile (el-rail over road over subway, etc.).
    const corridorOwnerOk = tile.ownerCivId === null || tile.ownerCivId === state.chosenCivId;
    const corridorEntries: Array<{ kind: 'road' | TransitCorridorKind; lv: number }> = [];
    if (tile.elevatedDeck?.kind === 'el_rail' || tile.elevatedDeck?.kind === 'hsr') {
      corridorEntries.push({
        kind: 'el_rail',
        lv: Math.max(1, Math.min(MAX_UPGRADE_LEVEL, Math.round(tile.elevatedDeck.level || 1))),
      });
    }
    if (tile.structure === 'rail_track' || tile.structure === 'rail_bridge') {
      corridorEntries.push({
        kind: 'rail_track',
        lv: Math.max(1, Math.min(MAX_UPGRADE_LEVEL, Math.round(tile.level || 1))),
      });
    }
    if (tile.structure === 'road' || tile.structure === 'bridge') {
      corridorEntries.push({
        kind: 'road',
        lv: Math.max(1, Math.min(MAX_UPGRADE_LEVEL, Math.round(tile.level || 1))),
      });
    }
    if (tile.subwayTunnel && !isUpgradeableTransit) {
      corridorEntries.push({
        kind: 'subway',
        lv: Math.max(1, Math.min(MAX_UPGRADE_LEVEL, Math.round(tile.subwayLevel || 1))),
      });
    }
    const corridorLabelOf = (k: 'road' | TransitCorridorKind): string =>
      k === 'el_rail' ? 'El-Rail' : k === 'rail_track' ? 'Track' : k === 'subway' ? 'Subway' : 'Lane';
    const upgradeCorridorBtn = corridorOwnerOk
      ? corridorEntries
          .filter((c) => c.lv < MAX_UPGRADE_LEVEL)
          .map((c) => {
            const label = corridorLabelOf(c.kind);
            const costHtml =
              c.kind === 'road'
                ? (() => {
                    const rc = roadUpgradeCost(c.lv);
                    return `${rc.gold}🪙 ${rc.stone}🪨`;
                  })()
                : `${corridorUpgradeCost(c.kind, c.lv)}🪙`;
            const single = `<button type="button" class="mini-btn insp-primary-btn" data-inspector-action="upgrade-corridor" data-corridor-kind="${c.kind}" title="Upgrade ${label} throughput &amp; speed to Lv ${c.lv + 1}">⬆ ${label} Lv ${c.lv + 1} · ${costHtml}</button>`;
            const segment =
              c.kind === 'road'
                ? ''
                : `<button type="button" class="mini-btn" data-inspector-action="upgrade-corridor-segment" data-corridor-kind="${c.kind}" title="Upgrade every connected ${label} tile one level (charged per tile)">⬆ Whole ${label} line</button>`;
            return single + segment;
          })
          .join('')
      : '';
    // Set while building the Curation card below; shown in the action bar.
    let curateActionBtn = '';
    const roadCond = tile.roadCondition ?? 100;
    const noiseDb = tile.noiseLevel ?? 0;

    const roadHtml =
      tile.structure === 'road' ||
      tile.structure === 'bridge' ||
      tile.structure === 'gate' ||
      tile.structure === 'rail_track' ||
      tile.structure === 'rail_bridge' ||
      tile.structure === 'train_station' ||
      tile.structure === 'grand_central' ||
      tile.structure === 'grand_central_hall' ||
      tile.structure === 'gondola_station' ||
      tile.structure === 'funicular_station' ||
      tile.structure === 'bike_share_dock' ||
      tile.structure === 'ferry_terminal' ||
      tile.structure === 'cargo_seaport' ||
      tile.structure === 'canal' ||
      tile.structure === 'drawbridge' ||
      tile.structure === 'roundabout' ||
      tile.structure === 'toll_booth' ||
      tile.structure === 'highway_ramp' ||
      tile.structure === 'highway_interchange' ||
      tile.structure === 'parking_garage' ||
      tile.structure === 'freight_depot' ||
      tile.structure === 'transit_portal' ||
      tile.structure === 'substation' ||
      Boolean(tile.elevatedDeck) ||
      Boolean(tile.tunnelTube) ||
      megaWonderDef !== null
        ? `<div class="insp-upgrade">
            <div class="insp-upgrade-flags">
              <span>${tile.roadConnected ? '✅' : '⚠️'} ${tile.roadConnected ? 'Capitol Link' : 'Isolated'}</span>
              <span>🚦 ${tile.trafficLoad ?? 0}% Traffic</span>
              ${(tile.eventSurgeLoad ?? 0) > 0 ? `<span>🏟️ +${tile.eventSurgeLoad}% Event Surge</span>` : ''}
              <span>🛣️ ${roadCond}% Cond${roadCond < 60 ? ' (Potholes!)' : ''}</span>
              ${noiseDb > 0 ? `<span>🔊 ${noiseDb} dB</span>` : ''}
              ${tile.bottleneckDelaySec ? `<span>⚠️ +${tile.bottleneckDelaySec}s delay</span>` : ''}
              ${tile.structure === 'parking_garage' ? `<span>🅿️ ${tile.parkingOccupancyPct ?? 0}% Fill</span>` : ''}
              ${isTollBooth ? `<span>🪙 Toll ${tile.tollFee ?? 2} (+${tile.tollRevenue ?? 0}/t)</span>` : ''}
              <span>${tile.watered ? '💧 Water Main' : '⚪ Dry'}</span>
              <span>${tile.powered ? '⚡ Conduit' : '⚪ Unpowered'}</span>
              ${tile.hasBikeLane ? '<span>🚲 Bike Lane</span>' : ''}
              ${tile.hasBusLane ? '<span>🚌 Bus Lane</span>' : ''}
              ${tile.intersectionControl && tile.intersectionControl !== 'auto' ? `<span>🚦 ${tile.intersectionControl === 'transit_priority' ? 'Transit Priority' : tile.intersectionControl === 'ns_priority' ? 'N-S Green' : tile.intersectionControl === 'ew_priority' ? 'E-W Green' : 'All-Way Stop'}</span>` : ''}
              ${tile.sunkenHighway ? `<span>${tile.parkCapStyle ? `🌿 Big Dig (${PARK_CAP_STYLE_DEFS[tile.parkCapStyle]?.label ?? 'Park Cap'})` : '🛣️ Sunken Trench'}</span>` : ''}
              ${tile.structure === 'drawbridge' ? `<span>${tile.drawbridgeOpen ? '⛵ Raised Open' : '🚗 Road Deck'}</span>` : ''}
            </div>
            <div class="insp-k">${
              tile.elevatedDeck?.kind === 'hsr'
                ? '🚅 Shinkansen / TGV Bullet Rail Viaduct — high-speed express rail above city congestion'
                : tile.elevatedDeck?.kind === 'highway'
                  ? `🛣️ Elevated Twin-Deck Highway (2-wide) · ${tile.tunnelTube ? 'Portal' : 'Signal-Free Express'}`
                  : tile.elevatedDeck?.kind === 'el_rail'
                    ? '🚝 Elevated Heavy Rail Viaduct — rapid transit above street congestion'
                    : tile.tunnelTube
                      ? `🕳️ ${tile.tunnelTube.boreKind === 'underwater' ? 'Underwater Floodgate' : 'Mountain Bore'} ${tile.tunnelTube.kind === 'rail' ? 'Rail' : 'Road'} Tunnel (${tile.tunnelTube.axis})`
                      : tile.sunkenHighway
                        ? tile.parkCapStyle
                          ? '🌿 Big Dig Park Cap — buries expressway noise (-90%) & reconnects parks and walkways overhead'
                          : '🛣️ Sunken Highway Trench — depressed below street grade (-35% highway noise; cap with Park Cap Lid)'
                        : tile.structure === 'grand_central_hall'
                          ? `🏛️ Grand Central Multi-Modal Hall — unifies HSR, Rail, El-Rail, Subway, Tram & Bus (${state.getCiv(tile.ownerCivId)?.hsrBorderLinks ?? 0} HSR border links)`
                          : tile.structure === 'gondola_station' || tile.structure === 'funicular_station'
                            ? (() => {
                                const linked = aerialLinesAtStation(state.aerialLines ?? [], tile);
                                if (linked.length === 0) {
                                  const lineTool =
                                    tile.structure === 'funicular_station' ? 'Mountain Funicular' : 'Gondola Line';
                                  return `🚡 Aerial Terminal — ⚠️ Not connected: no riders until you draw a ${lineTool} from here to a second terminal`;
                                }
                                const held = linked.some((al) => al.windHold);
                                // A line runs only when both terminals are powered and at least 80% built
                                const stopped = (al: (typeof linked)[number]): string => {
                                  const why = [al.from, al.to].flatMap((end) => {
                                    const t = state.tiles[end.y]?.[end.x];
                                    const here = end.x === tile.x && end.y === tile.y;
                                    const name = here ? 'this terminal' : `the terminal at (${end.x}, ${end.y})`;
                                    if (!t) return [];
                                    if (t.buildProgress < 80) return [`${name} is still being built`];
                                    if (t.powered === false) return [`${name} has no power (connect it by road to a power plant)`];
                                    return [];
                                  });
                                  return why.length ? ` · ⚠️ Not running: ${why.join(' and ')}` : '';
                                };
                                const summary = linked
                                  .map(
                                    (al) =>
                                      `${esc(al.name || 'Aerial Line')} (${al.cabins} cabins · Cap Lv.${al.capacityLevel ?? 1} · Fare: ${esc(al.fareTier ?? 'standard')}${al.windHold ? ' · ⚠️ Wind Hold' : ''}${stopped(al)})`
                                  )
                                  .join(' | ');
                                return `🚡 Aerial Terminal — ${summary}${held ? ' · ⚠️ High Winds Paused Service' : ''}`;
                              })()
                            : tile.structure === 'bike_share_dock'
                              ? `🚲 Bike-Share Dock — serves cyclists & e-scooters within r=6 (${state.getCiv(tile.ownerCivId)?.emissionsSavedPct ?? 0}% emissions saved citywide)`
                              : tile.structure === 'roundabout'
                      ? '🔄 Traffic Roundabout — yields smoothly without signal stalls (-75% delay)'
                      : tile.structure === 'toll_booth'
                        ? `🚧 Toll Plaza Gantry (${tile.tollFee ?? 2}🪙 fee) — collects road toll & encourages mass transit`
                        : tile.structure === 'highway_ramp'
                          ? '↗️ Highway On-Ramp — links street grid seamlessly to 2-tile Elevated Highways'
                          : tile.structure === 'highway_interchange'
                            ? '🔁 Grade-Separated Highway Interchange — signal-free expressway weave'
                            : tile.structure === 'parking_garage'
                              ? '🅿️ Park-and-Ride Garage — suburban car transfers within r=4 of transit stops'
                              : tile.structure === 'freight_depot'
                                ? '📦 Freight Rail Depot (2×1) — shifts up to 65% of heavy industrial truck loads onto trains'
                                : tile.structure === 'transit_portal'
                                  ? '🚇 Subway-Rail Portal — merges underground Metro tunnels with surface & El-Rail'
                                  : tile.structure === 'substation'
                                    ? '🔌 Municipal Grid Substation — silent 6-tile power transformer relay (zero smog)'
                                    : tile.structure === 'road' && roadStyleDef
                                      ? `${roadStyleDef.label} · Lv ${tile.level} · ${roadStyleDef.speedMult}× speed · ${roadStyleDef.capacityCap}× cap${tile.manualStopKind ? ` · ${tile.manualStopKind === 'tram' ? '🚋 Tram Stop' : tile.manualStopKind === 'tour_bus' ? '🚍 Tour Bus Stop' : '🚌 Manual Bus Stop'}` : tile.hasTourBusStop ? ' · 🚍 Tour Bus Stop' : tile.hasSubwayStation ? ' · 🚇 Sidewalk Subway Station active' : ''} — switch Road Type to repaint in place${tile.level < MAX_UPGRADE_LEVEL ? ' or paint the same type to widen up to Lv 4' : ''}`
                                      : tile.structure === 'bridge' && roadStyleDef
                                        ? `${BRIDGE_KIND_DEFS[tile.bridgeKind ?? 'stone_arch']?.label ?? roadStyleDef.bridgeLabel} · ${roadStyleDef.speedMult}× speed`
                                        : tile.structure === 'rail_track'
                                          ? '🚆 Surface Railroad Corridor — place Train Stations or Freight Depots along connected tracks'
                                          : tile.structure === 'rail_bridge'
                                            ? '🚆 Steel Truss Rail Bridge — carries Trains across waterways'
                                            : tile.structure === 'train_station' || tile.structure === 'grand_central'
                                              ? '🚉 Rail Terminal — dispatches passenger & express trains along connected rails'
                                              : tile.structure === 'ferry_terminal'
                                                ? '⛴️ Passenger Ferry Terminal — links island & waterfront shores into bus, rail & subway transit'
                                                : tile.structure === 'cargo_seaport'
                                                  ? `${tile.blockaded ? '🏴‍☠️ Naval Blockade Halted Exports' : '🚢 Deepwater Cargo Seaport Active'}${seaportSummary ? ` · ${seaportSummary.exportedGoods} goods exported (+${seaportSummary.goldPerTick.toFixed(1)}🪙/t · ${seaportSummary.activeCargoShips} Cargo Ships)` : ''}`
                                                  : tile.structure === 'canal'
                                                    ? '🛶 Navigable Masonry Canal — carries Ferries, Cargo Ships & Warships between seas'
                                                    : tile.structure === 'drawbridge'
                                                      ? `🌉 Bascule Drawbridge (${tile.drawbridgeOpen ? 'Open for Vessel Passage' : 'Closed for Road Traffic'}) — links roads and canals`
                                                      : megaWonderDef
                                                        ? `${megaWonderDef.icon} ${megaWonderDef.name} (${megaWonderDef.width}×${megaWonderDef.height}) · Affinity: ${DEITY_ASPECT_DEFS[megaWonderDef.favoredAspect].name} — ${megaWonderDef.summary}`
                                                        : 'Fortified City Gate conducting streets through ramparts'
            }</div>
          </div>`
        : '';

    const district = getDistrictForTile(state, tile);
    const activeDistrictPolicies = district
      ? DISTRICT_POLICY_ORDER.filter((pk) => Boolean(district.policies?.[pk])).map((pk) => DISTRICT_POLICY_DEFS[pk].shortLabel)
      : [];
    const districtLabel = district
      ? `${district.name} (${DISTRICT_SPEC_DEFS[district.specialization].badge})${activeDistrictPolicies.length > 0 ? ` · ${activeDistrictPolicies.join(', ')}` : ''}`
      : 'None';
    const anchorX = tile.multiTileOrigin?.x ?? tile.x;
    const anchorY = tile.multiTileOrigin?.y ?? tile.y;
    const distCohort =
      district && ownerCiv?.demographics?.districtCohorts
        ? ownerCiv.demographics.districtCohorts.find((dc) => dc.districtId === district.id)
        : undefined;
    const isResTarget = isResidentialServiceTarget(tile);
    const cohortInspectorRow =
      distCohort && isResTarget
        ? `<span class="insp-k">🧬 Cohort / Care</span><span class="insp-v">Avg ${distCohort.avgCohortAgeYears}y · ${distCohort.seniorSharePct}% Seniors (Care ×${distCohort.seniorCareDemandFactor.toFixed(2)} · School ×${distCohort.schoolDemandFactor.toFixed(2)}) · 🏥${distCohort.hospitalAccessPct}% 🌳${distCohort.parkAccessPct}% 🚌${distCohort.transitAccessPct}%</span>`
        : '';
    const ruinsInspectorRow =
      tile.structure === 'ruins'
        ? tile.ruinKind === 'collapsed'
          ? `<span class="insp-k">🏚️ Collapsed Building</span><span class="insp-v">Rubble left by a fire or disaster. Bulldoze it to clear the lot so the zone can rebuild.</span>`
          : tile.ruinKind === 'archaeological_park'
            ? `<span class="insp-k">🏛️ Archaeological Park</span><span class="insp-v">Protected historic sanctuary (+16 Land Value, -6 Smog, +8 Tourism Appeal)</span>`
            : `<span class="insp-k">🏺 Archaeology</span><span class="insp-v">${
              tile.excavated
                ? '⛏️ Excavated Ruins — preserve as an Archaeological Park or redevelop'
                : '🏺 Unexcavated Ancient Ruins — fund a supervised dig (+15 Lore &amp; Relic), or preserve as a Park and the relic stays buried for good. Bulldozing or building over them loses the relic. Your town will not build here until you choose.'
            }</span>`
        : '';
    const nonRoadSurgeRow =
      (tile.eventSurgeLoad ?? 0) > 0 && !roadHtml
        ? `<span class="insp-k">🏟️ Event Surge</span><span class="insp-v">+${tile.eventSurgeLoad}% post-event egress load</span>`
        : '';
    const reliefOnTile = (state.reliefDeployments ?? []).find(
      (r) => r.x === tile.x && r.y === tile.y && r.ticksRemaining > 0
    );
    const reliefInspectorRow = reliefOnTile
      ? reliefOnTile.kind === 'temp_shelter'
        ? `<span class="insp-k">⛺ Temporary Shelter</span><span class="insp-v">${reliefOnTile.ticksRemaining}t left · ${RELIEF_CONFIG.temp_shelter.beds} emergency beds (-${reliefOnTile.upkeepPerTick}🪙/t)</span>`
        : `<span class="insp-k">🏥 Field Hospital</span><span class="insp-v">${reliefOnTile.ticksRemaining}t left · ${RELIEF_CONFIG.field_hospital.healthCapacity} triage cap &amp; plague care (-${reliefOnTile.upkeepPerTick}🪙/t)</span>`
      : '';
    const staffingStructureKey =
      tile.structure === 'business_park'
        ? 'office_tower'
        : tile.structure === 'semiconductor_fab'
          ? 'electronics_plant'
          : tile.structure;
    const staffingEntry = ownerCiv?.workforce?.staffingBottlenecks.find(
      (b) => b.structure === staffingStructureKey
    );
    const staffingCardHtml =
      staffingEntry && staffingEntry.buildingCount > 0
        ? `<div class="insp-upgrade">
            <div class="insp-k"><strong>⚙️ Skilled Staffing (${Math.round(staffingEntry.staffingRatio * 100)}%)</strong> — Scholars ${staffingEntry.assignedScholars}/${staffingEntry.requiredScholars} · Artisans ${staffingEntry.assignedArtisans}/${staffingEntry.requiredArtisans}</div>
            <div class="insp-k">${
              staffingEntry.bottlenecked
                ? '⚠️ Staffing Bottleneck — build School/Workshop &amp; Academy/University to restore full output'
                : '✅ Fully Staffed (100% high-era output)'
            }</div>
          </div>`
        : '';
    const isCuratableLandmark =
      tile.structure === 'museum' ||
      tile.structure === 'art_museum' ||
      tile.structure === 'natural_history_museum' ||
      tile.structure === 'cathedral';
    const curationSlot =
      isCuratableLandmark && ownerCiv?.archaeology?.slots
        ? ownerCiv.archaeology.slots.find((s) => s.x === anchorX && s.y === anchorY)
        : undefined;
    const curationCardHtml =
      isCuratableLandmark
        ? curationSlot
          ? (() => {
              const artMap = new Map(
                (ownerCiv?.archaeology?.artifacts ?? []).map((a) => [a.id, a])
              );
              const slottedNames = curationSlot.slottedArtifactIds
                .map((id) => {
                  const a = artMap.get(id);
                  return a ? `${a.name} (${formatArtifactThemeLabel(a.theme)})` : id;
                })
                .join(' · ');
              const bonusLine =
                curationSlot.setBonusActive && curationSlot.activeThemeSet
                  ? `✨ ${formatArtifactThemeLabel(curationSlot.activeThemeSet)} Set Bonus Active (+${curationSlot.tourismBonus} Tour · +${curationSlot.loreBonus} Lore · +${curationSlot.faithBonus} Faith · +${curationSlot.lvBonus} LV)`
                  : curationSlot.slottedArtifactIds.length > 0
                    ? `Active Exhibit (+${curationSlot.tourismBonus} Tour · +${curationSlot.loreBonus} Lore · +${curationSlot.faithBonus} Faith · +${curationSlot.lvBonus} LV) — slot 2+ matching-theme relics for Set Bonus`
                    : 'No artifacts slotted yet — open City Hall → Artifact Curation to exhibit relics';
              const unslottedVault =
                tile.ownerCivId === state.chosenCivId
                  ? (ownerCiv?.archaeology?.artifacts ?? []).filter((a) => !a.slottedAt).length
                  : 0;
              const canCurateHere =
                unslottedVault > 0 && curationSlot.slottedArtifactIds.length < curationSlot.capacity;
              curateActionBtn = canCurateHere
                ? `<span data-tile-x="${anchorX}" data-tile-y="${anchorY}"><button type="button" class="mini-btn insp-primary-btn" data-inspector-action="curate-here" title="Slot best matching Relic from your Vault into this landmark">✨ Exhibit Relic (${unslottedVault} in Vault)</button></span>`
                : '';
              return `<div class="insp-upgrade">
                <div class="insp-k"><strong>🏺 Curation (${curationSlot.slottedArtifactIds.length}/${curationSlot.capacity})</strong>${slottedNames ? `: ${esc(slottedNames)}` : ''}</div>
                <div class="insp-k">${esc(bonusLine)}</div>
              </div>`;
            })()
          : `<div class="insp-upgrade"><div class="insp-k"><strong>🏺 Curation (0/3)</strong> — Complete construction to exhibit uncovered artifacts in City Hall.</div></div>`
        : '';

    const tileTourismMetric =
      ownerCiv?.tourismTileMetrics?.get(anchorY * MAP_SIZE + anchorX) ??
      ownerCiv?.tourismTileMetrics?.get(tile.y * MAP_SIZE + tile.x);
    const ownerTour = ownerCiv?.tourism;
    const ownerTourEcon = ownerTour?.economy;
    let tourismCardHtml = '';
    if (
      tile.structure === 'regional_airport' ||
      tile.structure === 'international_airport' ||
      tile.structure === 'airdock'
    ) {
      const builtOk = primaryTile.buildProgress >= 100;
      const runwayStatus = !builtOk
        ? `🚧 Under Construction (${Math.round(primaryTile.buildProgress)}%)`
        : primaryTile.missingUtility === 'road'
          ? '⚠️ Needs Road Link'
          : primaryTile.missingUtility === 'power'
            ? '⚠️ Unpowered Terminal'
            : tile.structure === 'airdock'
              ? '✅ Skyport Active'
              : '✅ Runway & ATC Active';
      const airshipUnits = state.units.filter(
        (u) => u.hp > 0 && u.civId === tile.ownerCivId && u.role === 'airship'
      ).length;
      const airportOperating =
        builtOk && primaryTile.missingUtility !== 'road' && primaryTile.missingUtility !== 'power';
      const activeFlights =
        tile.structure === 'airdock'
          ? airshipUnits
          : airportOperating
            ? Math.max(airshipUnits, tile.structure === 'international_airport' ? 3 : 2)
            : 0;
      const airVisitors =
        tileTourismMetric?.visitors ??
        (tile.structure === 'airdock'
          ? ownerTour?.arrivalsByGateway.airdock ?? 0
          : ownerTour?.arrivalsByGateway.airport ?? 0);
      const reachPct = Math.round((ownerTourEcon?.transitReachMult ?? 1) * 100);
      const airportGold = tileTourismMetric?.goldPerTick ?? 0;
      const airportUpkeep = getTourismInfrastructureUpkeep(tile.structure);
      tourismCardHtml = `<div class="insp-upgrade">
        <div class="insp-k"><strong>${tile.structure === 'airdock' ? '🎈 Skyport Hub' : tile.structure === 'international_airport' ? '✈️ International Airport' : '🛩️ Regional Airport'}</strong> — ${esc(runwayStatus)}</div>
        <div class="insp-k">Flights: <strong>${activeFlights}</strong> active · Arriving Air Visitors: <strong>${airVisitors}</strong> · Gateway Reach: <strong>${reachPct}%</strong></div>
        <div class="insp-k">Noise: <strong>${tile.noiseLevel ?? 0} dB</strong> · Tourism Gold: <strong>+${airportGold.toFixed(1)}🪙/t</strong> · Upkeep: <strong>−${airportUpkeep.toFixed(1)}🪙/t</strong>${tileTourismMetric?.tourBusServed ? ' · 🚍 Tour Bus Served' : ''}</div>
      </div>`;
    } else if (tile.structure === 'cruise_terminal') {
      const builtOk = primaryTile.buildProgress >= 100;
      const berthStatus = tile.blockaded
        ? '🏴‍☠️ Blockaded — Cruise Ships Halted!'
        : !builtOk
          ? `🚧 Under Construction (${Math.round(primaryTile.buildProgress)}%)`
          : primaryTile.missingUtility === 'road'
            ? '⚠️ Needs Road Link'
            : '✅ Deepwater Berth Active';
      const activeCruises =
        ownerTourEcon?.activeCruiseShips ??
        state.units.filter((u) => u.hp > 0 && u.civId === tile.ownerCivId && u.role === 'cruise_ship').length;
      const cruiseVisitors = tileTourismMetric?.visitors ?? ownerTour?.arrivalsByGateway.cruise ?? 0;
      const cruiseGold = tileTourismMetric?.goldPerTick ?? 0;
      const cruiseUpkeep = getTourismInfrastructureUpkeep('cruise_terminal');
      tourismCardHtml = `<div class="insp-upgrade">
        <div class="insp-k"><strong>🛳️ Cruise Ship Terminal</strong> — ${esc(berthStatus)}</div>
        ${tile.blockaded ? '<div class="insp-k" style="color:#fca5a5;">⚠️ Naval blockade is stopping ocean cruise arrivals until hostile warships are cleared.</div>' : ''}
        <div class="insp-k">Active Cruise Ships: <strong>${activeCruises}</strong> · Arriving Cruise Visitors: <strong>${cruiseVisitors}</strong></div>
        <div class="insp-k">Tourism Gold: <strong>+${cruiseGold.toFixed(1)}🪙/t</strong> · Upkeep: <strong>−${cruiseUpkeep.toFixed(1)}🪙/t</strong>${tileTourismMetric?.tourBusServed ? ' · 🚍 Tour Bus Served' : ''}</div>
      </div>`;
    } else if (tile.structure === 'tour_bus_depot') {
      const tourLines = state.transitLines.filter(
        (l) => l.civId === tile.ownerCivId && l.mode === 'tour_bus'
      );
      const totalRiders = tourLines.reduce((sum, l) => sum + (l.riders ?? 0), 0);
      const totalStops = tourLines.reduce((sum, l) => sum + 2 + (l.stops?.length ?? 0), 0);
      const passRev =
        ownerTourEcon?.tourBusFareGold ??
        tourLines.reduce((sum, l) => sum + (l.fareRevenue ?? 0), 0);
      const hubUpkeep = getTourismInfrastructureUpkeep('tour_bus_depot');
      tourismCardHtml = `<div class="insp-upgrade">
        <div class="insp-k"><strong>🚍 Tour Bus Sightseeing Hub</strong> — ${tourLines.length > 0 ? `<strong>${tourLines.length}</strong> Active Loop${tourLines.length === 1 ? '' : 's'}` : 'No Tour Bus loops yet (click New Tour Loop above)'}</div>
        <div class="insp-k">Riders: <strong>${totalRiders}/t</strong> · Stops Served: <strong>${totalStops}</strong> · Reach Bonus: <strong>×${(ownerTourEcon?.transitReachMult ?? 1).toFixed(2)}</strong></div>
        <div class="insp-k">Pass Revenue: <strong>+${passRev.toFixed(1)}🪙/t</strong> · Upkeep: <strong>−${hubUpkeep.toFixed(1)}🪙/t</strong></div>
      </div>`;
    } else if (tile.structure === 'grand_hotel') {
      const roomCap = 45 * primaryTile.level;
      const occPct = Math.round(ownerTourEcon?.hotelOccupancyPct ?? 0);
      const cityOvernight = ownerTourEcon?.overnightVisitors ?? 0;
      const localGuests = tileTourismMetric?.visitors ?? Math.round(roomCap * (occPct / 100));
      const roomRev = tileTourismMetric?.goldPerTick ?? ownerTourEcon?.lodgingGold ?? 0;
      const hotelUpkeep = getTourismInfrastructureUpkeep('grand_hotel');
      tourismCardHtml = `<div class="insp-upgrade">
        <div class="insp-k"><strong>🏨 Grand Hotel Hospitality</strong> — Capacity: <strong>${roomCap}</strong> rooms (Lv.${primaryTile.level})</div>
        <div class="insp-k">City Occupancy: <strong>${occPct}%</strong> · Overnight Guests: <strong>${localGuests}</strong> here (${cityOvernight} city-wide)</div>
        <div class="insp-k">Room Revenue: <strong>+${roomRev.toFixed(1)}🪙/t</strong> · Upkeep: <strong>−${hotelUpkeep.toFixed(1)}🪙/t</strong>${tileTourismMetric?.tourBusServed ? ' · 🚍 Tour Bus Served' : ''}</div>
      </div>`;
    } else if (tile.hasTourBusStop || tile.manualStopKind === 'tour_bus') {
      tourismCardHtml = `<div class="insp-upgrade">
        <div class="insp-k"><strong>🚍 Tour Bus Stop</strong> — Curbside hop-on/hop-off sightseeing stop boosting nearby landmarks, theme parks, nightlife &amp; retail.</div>
      </div>`;
    }
    // [feat-aviation] modular airport pieces: tier, what is missing, effects
    const aviationCard = aviationInspectorHtml(state.tiles, tile);
    if (aviationCard) tourismCardHtml = aviationCard;
    const seaportCard = seaportInspectorHtml(state.tiles, tile);
    if (seaportCard) tourismCardHtml = seaportCard;
    // [feat-living-waterfronts] nature reserve and waterfront cards sit below any tourism card instead of replacing it
    tourismCardHtml = stackInspectorCards(
      tourismCardHtml,
      reserveInspectorForTile(state.tiles, tile),
      waterfrontInspectorHtml(state.tiles, tile)
    );
    // [/feat-aviation]
    const surgeVenue =
      isEventVenue(tile.structure) && ownerCiv?.tourism?.activeEventSurges
        ? ownerCiv.tourism.activeEventSurges.find((v) => v.x === anchorX && v.y === anchorY)
        : undefined;
    const surgeCardHtml = surgeVenue
      ? `<div class="insp-upgrade">
          <div class="insp-k"><strong>${
            surgeVenue.phase === 'event'
              ? '🎉 Event Live'
              : surgeVenue.phase === 'post_event_surge'
                ? '🏟️ Post-Event Egress Surge'
                : '⏸️ Venue Idle'
          }</strong> (${surgeVenue.ticksRemaining}t left)</div>
          <div class="insp-k">Road Surge Load: +${surgeVenue.roadSurgeLoad}% · Transit Ridership Boost: +${surgeVenue.transitRidershipBoost} riders</div>
          ${venueEventDetailHtml(eventAtTile(state, anchorX, anchorY), surgeVenue)}
        </div>`
      : '';
    const serviceBadges: string[] = [];
    if (tile.historic) serviceBadges.push('★Historic');
    else if (tile.structure !== 'none' && !canRedevelopTile(state, tile)) serviceBadges.push('🛡️Preserved District');
    else if (tile.structure !== 'none' && isProtectedSkyscraper(tile)) serviceBadges.push('🛡️Tower Protected');
    if (tile.waterPipe || tile.structure === 'aqueduct') {
      serviceBadges.push(pipeModern ? '🚰Water Pipe' : '🏛️Aqueduct');
    }
    if (tile.hasSubwayStation && tile.structure !== 'metro_station') serviceBadges.push('🚇Subway Stn');
    if (tile.hasTourBusStop || tile.manualStopKind === 'tour_bus') serviceBadges.push('🚍Tour Bus Stop');
    if (isViaductStation(tile)) serviceBadges.push('🚉Viaduct Stn');
    if (tile.subwayTunnel) serviceBadges.push('🕳️Subway');
    // Service capacity: an overloaded station shows its strength here ("🚓Safe 17%"); a full one stays plain.
    const pctTag = (kind: 'police' | 'fire'): string => {
      const q = getServiceStrength(state, kind, tile.x, tile.y);
      return q < 100 ? ` ${q}%` : '';
    };
    if (tile.fireCoverage) serviceBadges.push(`🚒Fire${pctTag('fire')}`);
    if (tile.safetyCoverage) serviceBadges.push(`🚓Safe${pctTag('police')}`);
    // Far access: past every station's radius, residents still reach one further away at reduced strength.
    if (tile.ownerCivId !== null) {
      const farIcon: Record<ServiceKind, string> = { police: '🚓', fire: '🚒', education: '🎓', health: '🏥' };
      for (const kind of ['police', 'fire', 'education', 'health'] as const) {
        if ((kind === 'education' || kind === 'health') && !isResTarget) continue;
        if (getServiceReach(state, kind, tile.x, tile.y) !== 'far') continue;
        serviceBadges.push(`${farIcon[kind]}Far ${getServiceStrength(state, kind, tile.x, tile.y)}%`);
      }
    }
    // Shops and factories that no station protects can burn or be robbed (sim/incidents.ts).
    const protection = tile.ownerCivId === state.chosenCivId && tile.buildProgress >= 100 ? protectionStatus(tile) : null;
    if (protection && !protection.fireOk) serviceBadges.push('⚠️No fire cover');
    if (protection && protection.needsPolice && !protection.policeOk) serviceBadges.push('⚠️No police');
    const liveIncident = (state.incidents ?? []).find(
      (i) => i.phase !== 'resolved' && tile.x >= i.x && tile.x < i.x + i.w && tile.y >= i.y && tile.y < i.y + i.h
    );
    if (liveIncident) {
      // [feat-budget-emergency]
      const hazardBadge =
        liveIncident.kind === 'blackout'
          ? `⚡Power cut${liveIncident.phase === 'on_scene' ? ' (repair crew working)' : ' - waiting for a repair crew'}`
          : liveIncident.kind === 'flood'
            ? `🌊Flooded${liveIncident.phase === 'on_scene' ? ' (being pumped out)' : ' - waiting for pumps'}`
            : liveIncident.kind === 'medical'
              ? `🚑Medical call${liveIncident.phase === 'on_scene' ? ' (ambulance here)' : ' - waiting for an ambulance'}`
              : null;
      if (hazardBadge) serviceBadges.push(hazardBadge);
      else
      // [/feat-budget-emergency]
      serviceBadges.push(
        liveIncident.kind === 'fire'
          ? `🔥Fire${liveIncident.phase === 'on_scene' ? ' (being fought)' : ' - no engine yet'}`
          : `🚨Crime${liveIncident.phase === 'on_scene' ? ' (police on scene)' : ''}`
      );
    }
    if (tile.sanitationCoverage) serviceBadges.push('♻️Clean');
    if ((tile.transitCoverage ?? 0) >= 20) serviceBadges.push(`🚌${tile.transitCoverage}%`);
    if (isResTarget && (tile.educationAccess ?? 0) >= 20) serviceBadges.push(`🎓${tile.educationAccess}%`);
    const serviceSummary = serviceBadges.length > 0 ? serviceBadges.join(' ') : 'Basic';
    const isShop = isStage3Commercial(tile.structure);
    const showSupplyStatus = tile.buildProgress >= 80 && isShop;
    const supplyInspectorRow = showSupplyStatus
      ? `<span class="insp-k">📦 Supply:</span><span class="insp-v"> ${
          tile.stockout || tile.blockaded
            ? '⚠️ Stockout (Freight Jam/Cut)'
            : `✅ Stocked (${tile.retailStock ?? 75}%)`
        }</span>`
      : '';
    const mt = getMultiTileSize(tile);
    const monumentNote =
      mt.w * mt.h > 1
        ? ` · ${mt.w}×${mt.h} ${mt.w !== mt.h ? 'Long Block' : mt.w >= 3 ? 'Mega-Complex' : 'Complex'}`
        : '';

    const canQueryRoutes = canInspectRoutesOnTile(tile);
    const canToggleHistoric =
      tile.structure !== 'none' &&
      tile.structure !== 'ruins' &&
      tile.structure !== 'road' &&
      tile.structure !== 'bridge' &&
      tile.structure !== 'rail_track' &&
      tile.structure !== 'rail_bridge' &&
      tile.structure !== 'pedestrian_street' &&
      tile.structure !== 'quay' &&
      tile.structure !== 'wall' &&
      tile.structure !== 'gate' &&
      tile.structure !== 'sea_fort' &&
      tile.structure !== 'aqueduct' &&
      tile.structure !== 'canal' &&
      tile.structure !== 'drawbridge';
    const canQuickMuster =
      tile.ownerCivId === state.chosenCivId &&
      tile.buildProgress >= 100 &&
      (tile.structure === 'barracks' ||
        tile.structure === 'citadel' ||
        tile.structure === 'sea_fort' ||
        tile.structure === 'forge' ||
        tile.structure === 'mage_tower' ||
        tile.structure === 'dock' ||
        tile.structure === 'airdock');
    const routeLinks = canQueryRoutes && routeQueryActive ? computeRouteQueryLinks(state, tile) : [];
    const hasNearbyUnit = state.units.some(
      (u) => u.hp > 0 && Math.hypot(u.x - (tile.x + 0.5), u.y - (tile.y + 0.5)) <= 2.2
    );
    const rideCoasterBtn =
      tile.structure === 'roller_coaster'
        ? `<button type="button" class="mini-btn insp-primary-btn" data-inspector-action="ride-coaster" ${tile.buildProgress < 100 ? 'disabled ' : ''}title="${
            tile.buildProgress < 100
              ? 'Finish building this coaster to ride it'
              : 'Ride this coaster from the front seat through your live 3D city'
          }">🎢 Ride Front Seat</button>`
        : '';
    const watchPinBtn = `<button type="button" class="mini-btn" data-inspector-action="watch-pin" data-watch-x="${tile.multiTileOrigin ? tile.multiTileOrigin.x : tile.x}" data-watch-y="${tile.multiTileOrigin ? tile.multiTileOrigin.y : tile.y}" title="Pin this intersection, mine, station or building to your Watch Cards tray">📌 Watch</button>`;
    const customizeCoasterBtn =
      tile.structure === 'roller_coaster' && tile.ownerCivId === state.chosenCivId
        ? `<button type="button" class="mini-btn insp-primary-btn" data-inspector-action="open-coaster-designer" title="Customize this 3D Roller Coaster's archetype, layout, colors, scenery &amp; night lighting">🛠️ Customize Track</button>`
        : '';
    const themeParkBtn =
      THEME_PARK_STRUCTURES.has(tile.structure) && tile.ownerCivId === state.chosenCivId
        ? `${rideCoasterBtn}${customizeCoasterBtn}<button type="button" class="mini-btn insp-primary-btn" data-inspector-action="open-theme-park-minigame" title="Open Mini-Park Builder Minigame &amp; customize 3D coaster/Ferris wheel theme">🎢 Mini-Park Studio</button>`
        : `${rideCoasterBtn}`;
    const tourBusLineBtn =
      (tile.structure === 'tour_bus_depot' || tile.hasTourBusStop || tile.manualStopKind === 'tour_bus') &&
      tile.ownerCivId === state.chosenCivId
        ? `<button type="button" class="mini-btn insp-primary-btn" data-inspector-action="new-tour-bus-line" title="Open Interactive Line Builder to draw a Sightseeing Tour Bus loop">🚍 New Tour Loop</button>`
        : '';
    // City Hall lists only your own lines, so only they get a button. With several, each button names its line.
    const stationLines =
      tile.structure === 'gondola_station' || tile.structure === 'funicular_station'
        ? aerialLinesAtStation(state.aerialLines ?? [], tile).filter((al) => al.ownerCivId === state.chosenCivId)
        : [];
    const manageAerialBtns = stationLines
      .map(
        (al) =>
          `<button type="button" class="mini-btn insp-primary-btn" data-inspector-action="manage-aerial-line" data-line-id="${esc(al.id)}" title="Open City Hall at this line: cabins, fare, colour and removal">🚡 Manage ${stationLines.length > 1 ? esc(al.name || 'line') : 'line'}</button>`
      )
      .join('');
    const primaryDeathcareTile =
      tile.multiTileOrigin
        ? (state.tiles[tile.multiTileOrigin.y]?.[tile.multiTileOrigin.x] ?? tile)
        : tile;
    const cemeteryActionBtns =
      primaryDeathcareTile.structure === 'cemetery' &&
      primaryDeathcareTile.ownerCivId === state.chosenCivId &&
      primaryDeathcareTile.buildProgress >= 100 &&
      !primaryDeathcareTile.cemeteryConsecrated
        ? `${
            (primaryDeathcareTile.cemeteryUsed ?? 0) > 0
              ? (() => {
                  const isTransfer = Boolean(primaryDeathcareTile.cemeteryTransferring);
                  const hasOpCrem = (ownerCiv?.deathcareReport?.crematoriumCapacityPerYear ?? 0) > 0;
                  const dis = !isTransfer && !hasOpCrem;
                  const tip = dis
                    ? 'Build and power/water a Crematorium with road access first to transfer remains'
                    : 'Transfer burials to an operational Crematorium to reclaim plots';
                  return `<button type="button" class="mini-btn" data-inspector-action="cemetery-transfer" aria-pressed="${isTransfer}" ${dis ? 'disabled' : ''} title="${tip}">${
                    isTransfer ? '⏸️ Pause Transfer' : '⚱️ Transfer to Crematorium'
                  }</button>`;
                })()
              : ''
          }${(() => {
            const usedPlots = Math.round(primaryDeathcareTile.cemeteryUsed ?? 0);
            const capPlots = cemeteryLotCapacity(primaryDeathcareTile);
            const reqPlots = Math.ceil(capPlots * 0.85);
            const ready = usedPlots >= reqPlots;
            return `<button type="button" class="mini-btn" data-inspector-action="cemetery-consecrate" ${ready ? '' : 'disabled'} title="${
              ready
                ? 'Consecrate full cemetery permanently as a Historic Memorial Park (+18 Land Value, -6 Smog)'
                : `Available at 85% fill (${usedPlots}/${reqPlots} plots occupied)`
            }">🏛️ Consecrate Memorial Park${ready ? '' : ` (${usedPlots}/${reqPlots})`}</button>`;
          })()}`
        : '';
    const canActOnAncientRuins =
      tile.structure === 'ruins' &&
      tile.ruinKind !== 'collapsed' &&
      tile.ruinKind !== 'archaeological_park' &&
      (tile.ownerCivId === state.chosenCivId ||
        (tile.ownerCivId === null &&
          (() => {
            const r = 6;
            for (let dy = -r; dy <= r; dy++) {
              const row = state.tiles[tile.y + dy];
              if (!row) continue;
              for (let dx = -r; dx <= r; dx++) {
                if (Math.abs(dx) + Math.abs(dy) <= r && row[tile.x + dx]?.ownerCivId === state.chosenCivId) {
                  return true;
                }
              }
            }
            return false;
          })()));
    const ruinsActionBtns = canActOnAncientRuins
      ? `${
          !tile.excavated
            ? `<button type="button" class="mini-btn insp-primary-btn" data-inspector-action="ruins-dig" title="Fund an archaeological expedition (45🪙 -> Relic + 15 Lore)">⛏️ Fund Dig (45🪙)</button>`
            : ''
        }<button type="button" class="mini-btn" data-inspector-action="ruins-preserve" title="Consecrate ruins into a protected Archaeological Park (30🪙 -> +16 LV, +8 Tourism)${tile.excavated ? '' : '. The relic underneath stays buried for good'}">🏛️ Preserve Park (30🪙)</button>`
      : '';
    const actionsHtml = `<div class="insp-actions" data-tile-x="${tile.x}" data-tile-y="${tile.y}">
            ${watchPinBtn}
            ${themeParkBtn}
            ${tourBusLineBtn}
            ${manageAerialBtns}
            ${cemeteryActionBtns}
            ${ruinsActionBtns}
            ${upgradeServiceBtn}
            ${upgradeTransitBtn}
            ${upgradeCorridorBtn}
            ${curateActionBtn}
            ${
              hasNearbyUnit
                ? `<button type="button" class="mini-btn" data-inspector-action="follow-unit" title="Ride nearby vehicle or unit with Follow-Cam (Shift+F)">🎥 Follow</button>`
                : ''
            }
            ${
              canQuickMuster
                ? `<button type="button" class="mini-btn" data-inspector-action="quick-muster" title="Muster active War Room regiment at this garrison">⚔️ Muster</button>`
                : ''
            }
            ${
              (tile.structure === 'road' || tile.structure === 'bridge') &&
              tile.roadStyle !== 'highway' &&
              tile.roadStyle !== 'highway_elevated' &&
              tile.roadStyle !== 'dirt' &&
              !tile.elevatedDeck
                ? `<button type="button" class="mini-btn" data-inspector-action="toggle-bus-lane" aria-pressed="${Boolean(tile.hasBusLane)}" title="Dedicate curbside lane to buses &amp; trams without changing road type">🚌 Bus Lane</button>
                   <button type="button" class="mini-btn" data-inspector-action="toggle-bus-lane-block" title="Apply dedicated bus lane across connected street block">🚌 Block</button>`
                : ''
            }
            ${
              isManagedIntersection(state.tiles, tile.x, tile.y)
                ? `<div class="insp-signal-group" style="display:flex;flex-wrap:wrap;gap:4px;margin-top:4px;width:100%;">
                    <span class="insp-k" style="align-self:center;">🚦 Signal:</span>
                    ${([
                      ['auto', 'Auto'],
                      ['transit_priority', 'Transit'],
                      ['ns_priority', 'N-S'],
                      ['ew_priority', 'E-W'],
                      ['all_way_stop', 'Stop'],
                    ] as const)
                      .map(
                        ([m, lbl]) =>
                          `<button type="button" class="mini-btn" data-inspector-action="set-intersection-control" data-signal-mode="${m}" aria-pressed="${(tile.intersectionControl ?? 'auto') === m}">${lbl}</button>`
                      )
                      .join('')}
                   </div>`
                : ''
            }
            ${
              isOneWayOrHwy
                ? `<button type="button" class="mini-btn" data-inspector-action="reverse-oneway" title="Reverse traffic direction along this lane">🔁 Reverse</button>`
                : ''
            }
            ${
              isTollBooth
                ? ([1, 2, 4] as const)
                    .map(
                      (f) =>
                        `<button type="button" class="mini-btn" data-inspector-action="set-toll" data-toll-fee="${f}" aria-pressed="${(tile.tollFee ?? 2) === f}">${f}🪙</button>`
                    )
                    .join('')
                : ''
            }
            ${
              canQueryRoutes
                ? `<button type="button" class="mini-btn" data-inspector-action="route-query" aria-pressed="${routeQueryActive}" title="Toggle commuter, retail, freight &amp; transit route arcs (/)">🧭 Route Query</button>`
                : ''
            }
            ${
              canToggleHistoric
                ? `<button type="button" class="mini-btn" data-inspector-action="toggle-historic" aria-pressed="${Boolean(tile.historic)}" title="Preserve historic facade &amp; prevent RCI redevelopment (+6 Land Value)">🏛️ Historic</button>`
                : ''
            }
          </div>`;
    // The route rows sit in their own panel: anything written here is replaced every tick, taking focus with it.
    this.routePanel?.update(
      canQueryRoutes && routeQueryActive
        ? { x: tile.multiTileOrigin?.x ?? tile.x, y: tile.multiTileOrigin?.y ?? tile.y }
        : null,
      routeLinks
    );
    const routeQueryHtml = canQueryRoutes && routeQueryActive ? renderRouteViewHtml(state, tile) : '';

    const chosen = state.getChosenCiv();
    const effectiveEra: EraId = state.infiniteMana ? MAX_ERA : chosen.era;
    const smartRec = recommendSmartToolForTile(tile, effectiveEra);
    // An unexplored ruin has no tool to arm: its choices are the Fund Dig and Preserve Park buttons on this card.
    const smartPillHtml = isUnexploredRuin(tile) && smartRec.tool === 'inspect'
      ? ''
      : `<button
          type="button"
          class="mini-btn smart-fix-pill"
          data-tile-x="${tile.x}" data-tile-y="${tile.y}"
          data-smart-tool="${smartRec.tool}"${smartRec.roadStyle ? ` data-smart-road-style="${smartRec.roadStyle}"` : ''}
          title="Select ${esc(TOOL_DEFS[smartRec.tool].label)} and show where it is needed"
        >${esc(smartRec.label)}</button>`;
    const smartFixHtml = `<div class="insp-smart-fix">
        <div class="insp-smart-copy">
          <span class="insp-smart-tag">✨ Smart Fix / Next Action</span>
          <span class="insp-smart-reason">${esc(smartRec.reason)}</span>
        </div>
        ${smartPillHtml}
      </div>`;

    // Summary first (what this building is doing), the rest folded under Details. Rows that would only read "—"
    // are left out: an empty tile has no housing, build or HP, a tile without a deposit has no Resources row.
    const isBuilt = tile.structure !== 'none';
    const row = (k: string, v: string): string => `<span class="insp-k">${k}</span><span class="insp-v">${v}</span>`;
    const utilityRow = utilityInspectorInfo(tile, (x, y) => state.tiles[y]?.[x]);
    const campusInfo =
      CAMPUS_STRUCTURES.has(tile.structure) && ownerCiv?.campusSynergy
        ? ownerCiv.campusSynergy
        : null;
    const campusInspectorRow = campusInfo
      ? row(
          '🎓 Campus',
          esc(campusSynergyInspectorText(campusInfo))
        )
      : '';
    const themeParkInfo =
      THEME_PARK_STRUCTURES.has(tile.structure) && ownerCiv?.themeParkSynergy
        ? ownerCiv.themeParkSynergy
        : null;
    const themeParkInspectorRow = themeParkInfo
      ? row('🎢 Theme Park', esc(themeParkSynergyInspectorText(themeParkInfo)))
      : '';
    const ecoNote = isBuilt
      ? ownerCiv?.businessEcosystem?.buildingNotes[`${anchorX},${anchorY}`]
      : undefined;
    const ecoInspectorRow = ecoNote ? row('🏪 Supply Link', esc(ecoNote)) : '';
    const tourismImpactRow =
      tileTourismMetric &&
      (tileTourismMetric.role === 'sightseeing' ||
        tileTourismMetric.role === 'theme_park' ||
        tileTourismMetric.role === 'nightlife' ||
        tileTourismMetric.role === 'retail' ||
        (tileTourismMetric.role === 'lodging' && tile.structure !== 'grand_hotel'))
        ? row(
            '🧳 Tourism Impact',
            `${tileTourismMetric.visitors} visitors${tileTourismMetric.tourBusServed ? ' · 🚍 Tour Bus Served' : ''} · +${tileTourismMetric.goldPerTick.toFixed(1)}🪙/t${tileTourismMetric.spendBoostPct > 0 ? ` (+${Math.round(tileTourismMetric.spendBoostPct)}% boost)` : ''}`
          )
        : '';
    const designSeedNow = effectiveDesignSeed(state.tiles[anchorY]?.[anchorX] ?? tile);
    const worldArchInfo =
      district?.archTheme && isBuilt
        ? describeExplicitWorldStyleBuilding(tile.structure, anchorX, anchorY, mt.w, mt.h, tile.level, district.archTheme, designSeedNow)
        : null;
    const styleEra = tileStyleEra(tile.structureEra || ownerCiv?.era || 1, anchorX, anchorY);
    const realWorldInfo =
      !worldArchInfo && isBuilt
        ? describeRealWorldBuilding(tile.structure, state.tiles, anchorX, anchorY, mt.w, mt.h, styleEra, district?.archTheme ?? 'auto_era', designSeedNow)
        : null;
    const rciArchInfo =
      !worldArchInfo && !realWorldInfo && isBuilt
        ? describeRciExpansionBuilding(tile.structure, state.tiles, anchorX, anchorY, mt.w, mt.h, styleEra, tile.level, district?.archTheme ?? 'auto_era', designSeedNow)
        : null;
    const civicArchInfo =
      !worldArchInfo && !realWorldInfo && !rciArchInfo && isBuilt
        ? describeCivicWaterfrontBuilding(tile.structure, state.tiles, anchorX, anchorY, mt.w, mt.h, styleEra, district?.archTheme ?? 'auto_era', designSeedNow)
        : null;
    const worldArchRow = worldArchInfo
      ? row(
          worldArchInfo.skyscraper ? '🏙️ Skyscraper' : '🏛️ Architecture',
          esc(`${worldArchInfo.label} (${worldArchInfo.city})`)
        )
      : realWorldInfo
        ? row('🏛️ Architecture', esc(`${realWorldInfo.label}, after ${realWorldInfo.inspiredBy}`))
        : rciArchInfo
          ? row('🏛️ Architecture', esc(`${rciArchInfo.label} (${rciArchInfo.style})`))
          : civicArchInfo
            ? row('🏛️ Architecture', esc(`${civicArchInfo.label} (${civicArchInfo.style})`))
            : '';
    // Reroll / Pick: keep available whenever the lot has >=2 selectable designs (or is currently pinned) so rerolling never strands a lot.
    const canRedesign =
      isBuilt &&
      tile.ownerCivId === state.chosenCivId &&
      tile.buildProgress >= 100 &&
      canLotRedesign(tile.structure, state.tiles, anchorX, anchorY, mt.w, mt.h, styleEra, tile.level, district?.archTheme ?? 'auto_era', designSeedNow);
    const designActionsRow = canRedesign
      ? `<div class="design-actions" role="group" aria-label="Change this building's architecture">
          <button type="button" class="mini-btn" data-lot-design="reroll" data-lot-x="${anchorX}" data-lot-y="${anchorY}" title="Roll a different design for this lot">🎲 Reroll</button>
          <button type="button" class="mini-btn" data-lot-design="pick" data-lot-x="${anchorX}" data-lot-y="${anchorY}" title="Choose from the designs that fit this lot">📋 Pick…</button>
          ${designSeedNow > 0 ? `<button type="button" class="mini-btn" data-lot-design="reset" data-lot-x="${anchorX}" data-lot-y="${anchorY}" title="Back to the original design">↺ Original</button>` : ''}
          <span class="insp-k">${LOT_DESIGN_COST}🪙 each</span>
        </div>`
      : '';
    const constructionInspectorRow =
      isBuilt && tile.buildProgress < 100
        ? row('🏗️ Construction', esc(formatConstructionInspectorSummary(tile, computeConstructionRate(state, ownerCiv, tile))))
        : '';
    const cleanTechRows = cleanTechInspectorRows(state, tile)
      .map((r) => row(esc(r.label), esc(r.value)))
      .join('');
    const coalSeamText = coalInspectorText(tile);
    const oilFieldText = oilInspectorText(tile);
    // [feat-resource-deposits-fish-game] A fish shoal, and the fishing and hunting lines of the player's own docks and lodges. The
    // dock's reach and the lodge's herd are looked up here, when the card is built for that one tile, never for the map.
    const shoalText = shoalInspectorText(tile);
    const mineFinished = tile.ownerCivId === state.chosenCivId && tile.buildProgress >= 100;
    const dockWater =
      tile.structure === 'dock' && mineFinished
        ? nearestFinishedDock(state, state.getChosenCiv(), tile.x + 0.5, tile.y + 0.5, 0.01)
        : null;
    const fishingText =
      tile.structure === 'dock' && mineFinished
        ? dockInspectorText(dockWater ? nearestShoalDistance(state, dockWater.x, dockWater.y) : null)
        : '';
    const huntingText =
      tile.structure === 'hunting_lodge' && tile.ownerCivId === state.chosenCivId
        ? lodgeInspectorText(
            deerNear(state, tile.x, tile.y, HUNT_RANGE).length,
            herdCap(habitatCount(state, tile.x, tile.y))
          )
        : '';
    const lotHearses = state.units.filter(
      (u) =>
        u.hp > 0 &&
        u.civId === tile.ownerCivId &&
        u.role === 'hearse' &&
        u.homeX === primaryDeathcareTile.x &&
        u.homeY === primaryDeathcareTile.y
    );
    const activeLotHearseDesc =
      lotHearses.length > 0
        ? `${lotHearses.length} local hearse${lotHearses.length === 1 ? '' : 's'} (${lotHearses[0].hearseTask ?? 'standby'})`
        : `${ownerCiv?.deathcareReport?.activeHearses ?? 0} city hearses`;
    const deathcareInspectorRow =
      primaryDeathcareTile.structure === 'cemetery'
        ? (() => {
            const roadOk = hasDeathcareRoadAccess(state.tiles, primaryDeathcareTile);
            const pausedTransfer =
              Boolean(primaryDeathcareTile.cemeteryTransferring) &&
              (ownerCiv?.deathcareReport?.crematoriumCapacityPerYear ?? 0) <= 0;
            return row(
              primaryDeathcareTile.cemeteryConsecrated ? '🏛️ Memorial Park' : '🪦 Burials',
              primaryDeathcareTile.cemeteryConsecrated
                ? `Historic Memorial Park (${Math.round(primaryDeathcareTile.cemeteryUsed ?? 0)} resting · +18 LV aura)`
                : !roadOk
                  ? 'Needs Road Access to dispatch hearses'
                  : `${Math.round(primaryDeathcareTile.cemeteryUsed ?? 0)} / ${cemeteryLotCapacity(primaryDeathcareTile)} plots${
                      pausedTransfer
                        ? ' · ⏸️ Transfer Paused (needs operational Crematorium)'
                        : primaryDeathcareTile.cemeteryTransferring
                          ? ' · Transferring to Crematorium'
                          : ''
                    } (${activeLotHearseDesc})`
            );
          })()
        : primaryDeathcareTile.structure === 'crematorium'
          ? (() => {
              const roadOk = hasDeathcareRoadAccess(state.tiles, primaryDeathcareTile);
              // No report yet means no figure to show, never a made-up one.
              const perYear = ownerCiv?.deathcareReport?.crematoriumCapacityPerYear;
              return row(
                '⚱️ Cremation',
                !roadOk
                  ? 'Needs Road Access'
                  : primaryDeathcareTile.powered && primaryDeathcareTile.watered
                    ? `${perYear === undefined ? 'Active' : `${perYear} / yr active`} (${activeLotHearseDesc})`
                    : 'Needs Power & Water'
              );
            })()
          : '';
    const shelterInspectorRow =
      tile.structure === 'homeless_shelter'
        ? (() => {
            const shelterUtilityOk = ownerCiv
              ? hasShelterUtilityAccess(state.tiles, ownerCiv, tile)
              : Boolean(tile.roadConnected && tile.watered);
            const roadOk = hasDeathcareRoadAccess(state.tiles, tile);
            const { w, h } = getMultiTileSize(tile);
            const radius = getStructureServiceRadius('homeless_shelter', ownerCiv, tile.level ?? 1, w, h) ?? 11;
            const healthMult = getDepartmentBudgetMult(ownerCiv, 'educationHealth', 'health');
            return row(
              '🏚️ Shelter Beds',
              shelterUtilityOk
                ? `${shelterLotCapacity(tile, healthMult)} beds · ${radius}-tile reach (${ownerCiv?.homelessnessReport?.homelessCount ?? 0} unhoused city-wide)`
                : `Inactive — needs ${[
                    !roadOk ? 'Road' : '',
                    !tile.watered ? 'Water' : '',
                    (ownerCiv?.era ?? 1) >= 2 && !tile.powered ? 'Power' : '',
                  ]
                    .filter(Boolean)
                    .join(' & ')}`
            );
          })()
        : tile.hasEncampment
          ? row(
              '⛺ Encampment',
              // Advice is only for the player's own city: another city's policies are not theirs to set
              ownerCiv && ownerCiv.id === state.chosenCivId
                ? `Informal homeless camp. ${
                    ownerCiv.homelessnessReport
                      ? homelessnessRemedy(state, ownerCiv, ownerCiv.homelessnessReport)
                      : 'Zone more homes nearby.'
                  }`
                : 'Informal homeless camp.'
            )
          : '';
    const mayorStatueRow =
      tile.structure === 'mayors_statue'
        ? row(
            "🗽 Mayor's Statue",
            `+16 Land Value r=5 · +5 Mayor Approval · Zero upkeep (${ownerCiv?.mayorReport?.approval ?? 65}% approval)`
          )
        : '';
    const packSpecialRow = (() => {
      switch (tile.structure) {
        case 'ski_resort':
          return row(
            '🎿 Alpine Resort',
            `Elev ${tile.elevation} (${tile.elevation >= 2 ? '+35% mountain' : 'valley'} · 2.0× Winter bonus · pairs with Gondola)`
          );
        case 'thermal_spa':
          return row('♨️ Thermal Springs', `Elev ${tile.elevation} (+3 Health · +40% Winter tourism)`);
        case 'hilltop_observatory':
          return row(
            '🔭 Observatory',
            `Elev ${tile.elevation} (+${tile.elevation >= 3 ? 12 : tile.elevation >= 2 ? 7 : 3} Lore/t · stargazing tourism)`
          );
        case 'broadcast_tower':
          return row('📡 Civic Broadcast', '+4 Mayor Approval · +6% election reach · early disaster alerts');
        case 'embassy':
          return row('🏛️ Diplomatic Mission', '+12% rival trade · +6 Trust · faster Envoy & Relic Swaps');
        case 'convention_center':
          return row("🎪 Expo Center", "Draws business travelers · Business Park & Hotel synergy · World's Fair boost");
        case 'emergency_ops_center':
          return row('🚨 Disaster Command', '-35% earthquake, hurricane, blizzard & heatwave damage');
        case 'tidal_surge_barrier':
          return row('🚧 Surge Barrier', '95% storm-surge & King Tide shield (r=10 coastal lowlands)');
        case 'desalination_plant':
          return row('💧 Desalination', '11,000 residents capacity · immune to water contamination');
        case 'fusion_reactor':
          return row('⚛️ Fusion Core', '4,800 MW clean zero-carbon endgame power · zero meltdown risk');
        case 'fishery_cannery':
          return row('🐟 Fishery & Cannery', 'Harvests nearby fish shoals into food, Gold & preserved seafood');
        case 'vertical_farm':
          return row('🌱 Hydroponic Tower', 'High-density urban food yield with zero smog');
        case 'public_bathhouse':
          return row('🛁 Wellness Bathhouse', `Age ${tile.structureEra} bathhouse (+Health, +Happiness & Land Value)`);
        default:
          return '';
      }
    })();
    const eduSummaryText = educationInspectorText(tile, ownerCiv, (x, y) => state.tiles[y]?.[x]);
    const eduInspectorRow = eduSummaryText ? row('🎓 Education', esc(eduSummaryText)) : '';
    const isWasteFacility =
      tile.structure === 'landfill' ||
      tile.structure === 'recycling_center' ||
      tile.structure === 'compost_yard' ||
      tile.structure === 'incinerator' ||
      tile.structure === 'plasma_gasifier';
    let wasteFleetRow = '';
    if (isWasteFacility && ownerCiv) {
      let compactors = 0;
      let dumpTrucks = 0;
      for (const u of state.units) {
        if (u.hp <= 0 || u.civId !== ownerCiv.id) continue;
        if (u.role === 'sanitation_truck') compactors++;
        else if (u.role === 'dump_truck') dumpTrucks++;
      }
      wasteFleetRow = row('🚛 Sanitation Fleet', `${compactors} Compactor${compactors === 1 ? '' : 's'} · ${dumpTrucks} Dump Truck${dumpTrucks === 1 ? '' : 's'}`);
    }
    const seaRow = isCoastalLowlandTile(state.tiles, tile)
      ? row(
          '🌊 Coastal Tide',
          isTileProtectedFromSeaLevel(state.tiles, tile)
            ? `Shielded (Seawall / Flood Dam / Canal / Quay) · Sea +${(state.seaLevelCm ?? 0).toFixed(1)} cm`
            : `Exposed lowland · Sea +${(state.seaLevelCm ?? 0).toFixed(1)} cm (${
                !isCrisisEnabled(state, 'disasters')
                  ? 'relaxed mode: flooding off'
                  : (state.seaLevelCm ?? 0) >= 60
                    ? 'King Tide flooding active!'
                    : 'build Seawall before 60 cm'
              })`
        )
      : '';
    const distNeighReport =
      district && ownerCiv?.neighborhoodReport?.districtReports
        ? ownerCiv.neighborhoodReport.districtReports.find((r) => r.districtId === district.id)
        : undefined;
    const districtTraitText =
      distNeighReport && ((distNeighReport.emergentTraits?.length ?? 0) > 0 || (distNeighReport.housingPressurePct ?? 0) > 0)
        ? `${(distNeighReport.emergentTraits ?? []).map((tr) => `${tr.icon}${tr.label}`).join(' · ')}${(distNeighReport.emergentTraits?.length ?? 0) > 0 ? ' · ' : ''}Housing Pressure ${distNeighReport.housingPressurePct ?? 0}% (Commute ×${(distNeighReport.commuterDemandMult ?? 1).toFixed(2)})`
        : '';
    const reuseDiscoverRow =
      isBuilt &&
      tile.ownerCivId === state.chosenCivId &&
      tile.buildProgress >= 100 &&
      (ownerCiv?.era ?? 1) >= 2 &&
      REUSE_SOURCES.has(tile.structure)
        ? row('🔄 Adaptive Reuse', 'Eligible — use Adapt Old Building to convert into Lofts, Gallery, or Craft Market.')
        : '';
    const summaryRows = [
      tile.ownerCivId !== state.chosenCivId ? row('Realm', esc(owner)) : '',
      districtTraitText ? row('Ward Identity', esc(districtTraitText)) : '',
      // First in the list for a bare seam and for a Coal Mine alike, so the player always finds it in the same place.
      coalSeamText ? row('Resources', esc(coalSeamText)) : '',
      oilFieldText ? row('Resources', esc(oilFieldText)) : '',
      shoalText ? row('Resources', esc(shoalText)) : '',
      coalSeamText ||
      oilFieldText ||
      shoalText ||
      tile.structure === 'coal_mine' ||
      tile.structure === 'oil_derrick' ||
      tile.structure === 'refinery' ||
      tile.structure === 'hunting_lodge'
        ? row(
            'Deposits Ledger',
            `<button type="button" class="mini-btn" data-inspector-action="open-deposits-ledger" title="Open the Resources & Deposits Ledger in City Hall">View all deposits →</button>`
          )
        : '',
      fishingText ? row('Fishing', esc(fishingText)) : '',
      huntingText ? row('Hunting', esc(huntingText)) : '',
      tile.structure === 'refinery' ? row('Refinery', esc(refineryInspectorText(isWorkingRefinery(tile)))) : '',
      deathcareInspectorRow,
      shelterInspectorRow,
      mayorStatueRow,
      packSpecialRow,
      seaRow,
      worldArchRow,
      designActionsRow,
      campusInspectorRow,
      eduInspectorRow,
      themeParkInspectorRow,
      tourismImpactRow,
      ecoInspectorRow,
      cleanTechRows,
      reuseDiscoverRow,
      cohortInspectorRow,
      ruinsInspectorRow,
      nonRoadSurgeRow,
      isBuilt ? row('Housing / Jobs', esc(housingJobsSummary)) : '',
      des ? row('Market', esc(marketRowText)) : '',
      serviceLoadRow,
      supplyInspectorRow,
      utilityRow ? row(esc(utilityRow.label), esc(utilityRow.value)) : '',
      wasteFleetRow,
      constructionInspectorRow,
      isBuilt
        ? row('Build / HP', `${Math.round(tile.buildProgress)}% · ${Math.ceil(tile.hp)}/${tile.maxHp}${esc(housingInfo)}`)
        : '',
      row('Status', esc(hazard)),
      isBuilt ? row('Services', esc(serviceSummary)) : '',
    ].join('');
    const formatTokenLabel = (raw: string): string =>
      raw.replace(/_/g, ' ').replace(/\b\w/g, (m) => m.toUpperCase());
    const detailRows = [
      row('Terrain / Elev', `${esc(formatTokenLabel(tile.terrain))} · Lv ${tile.elevation}`),
      reliefInspectorRow,
      tile.ownerCivId === state.chosenCivId ? row('Realm', esc(owner)) : '',
      row(
        'District',
        esc(districtLabel) +
          (district
            ? ` <button type="button" class="mini-btn" data-inspector-action="district-manage" data-district-id="${district.id}" title="Make this the active district, arm the District+ brush and show its settings">Manage</button>`
            : '')
      ),
      row('Zone Layer', esc(zoneText)),
      tile.buildingRot !== undefined ? row('Orientation', `${tile.buildingRot * 90}°`) : '',
      row('Fertility / Moist', `${tile.fertility}% / ${tile.moisture}%`),
      row('Land Val / Smog', tile.elevation > 0 ? `${tile.landValue ?? 40} · ${tile.pollution ?? 0} smog` : 'Coast'),
      isBuilt
        ? row(
            'Waste / Crime / Stock',
            `${tile.wasteLoad ?? 0}🗑️ · ${tile.crimeRisk ?? 0}⚖️${isShop ? ` · ${tile.retailStock ?? 0}%📦` : ''}`
          )
        : '',
      // A coal seam or oil field, or the mine or derrick on one, is named in the main list above ("Coal seam (N)" / "Seam exhausted" / "Oil field (N)" / "Field exhausted").
      // (A fish shoal is named in the main list too, and a stray fish node on land is inert, so neither shows a raw "fish (60)" here.)
      tile.resourceNode !== 'none' && tile.resourceNode !== 'fish' && !coalSeamText && !oilFieldText
        ? row('Resources', `${tile.resourceNode} (${tile.resourceAmount})`)
        : '',
      row('Living Nearby', esc(unitSummary)),
      terrainEffectsText(state, nearbyUnits, tile) ? row('Terrain Effects', esc(terrainEffectsText(state, nearbyUnits, tile))) : '',
    ].join('');

    // The inspector re-renders on every refresh: keep the Details fold open if the player opened it.
    const detailsOpen = Boolean(this.inspectorEl.querySelector?.('details.insp-details')?.hasAttribute('open'));
    const inspectorHtml = `
      <div class="insp-head-row">
        <div><strong>${esc(stName)}</strong>${monumentNote} <span class="insp-coord">(${tile.x}, ${tile.y})</span></div>
      </div>
      ${tileNotes.map((n) => `<div class="insp-alert insp-alert--${n.kind}" role="status">${esc(n.text)}</div>`).join('')}
      ${actionsHtml}
      ${smartFixHtml}
      <div class="insp-grid">${summaryRows}</div>
      ${routeQueryHtml}
      ${staffingCardHtml}
      ${tourismCardHtml}
      ${curationCardHtml}
      ${surgeCardHtml}
      ${vacantHtml}
      ${diagHtml}
      ${marketHtml}
      ${roadHtml}
      <details class="hud-disclosure insp-details"${detailsOpen ? ' open' : ''}>
        <summary>Details</summary>
        <div class="insp-grid">${detailRows}</div>
      </details>
    `;
    if (inspectorHtml !== this.lastInspectorHtml) {
      this.lastInspectorHtml = inspectorHtml;
      this.inspectorEl.innerHTML = inspectorHtml;
      // The first upgrade button the inspector just drew becomes the strip's Upgrade.
      const upgrade = findUpgradeButton(inspectorHtml);
      if (this.inspectorEl.dataset) {
        this.inspectorEl.dataset.mirroredUpgrade = upgrade ? upgrade.action : '';
      }
      this.writeInspectActions(
        renderInspectActionsHtml(
          inspectActionsFor({
            tile: { x: tile.x, y: tile.y },
            smartTool: smartRec.tool,
            smartLabel: smartRec.label,
            smartRoadStyle: smartRec.roadStyle,
            hasStructure: tile.structure !== 'none',
            upgradeAction: upgrade?.action,
            upgradeLabel: upgrade?.label,
          })
        )
      );
    }
    this.lastHudState = state;
    this.syncInspectCardNote();
  }

  /** Write the action strip only when its HTML changed (the inspector refreshes every tick). */
  private writeInspectActions(html: string): void {
    if (!this.inspectActionsEl || html === this.lastInspectActionsHtml) return;
    this.lastInspectActionsHtml = html;
    this.inspectActionsEl.innerHTML = html;
  }

  // [review-fix] ---- floating Inspect card: one compact line for an airport piece or a live incident ----------------
  /**
   * The floating card (#ux-building-card, drawn by uxTooling.ts) lists generic rows. This adds one line under them for
   * an airport piece ("Regional airport - tier 2 of 3. Next: add a terminal") or a live incident on the building
   * ("Power cut - a repair crew is on its way"), and scrolls the right dock to the Living Inspector the first time such
   * a note appears. A MutationObserver puts the line back whenever the card redraws its rows.
   */
  private syncInspectCardNote(): void {
    const state = this.lastHudState;
    if (!state || typeof document === 'undefined') return;
    const card = document.getElementById('ux-building-card');
    if (!card || typeof card.querySelector !== 'function') return;
    if (card !== this.inspectCardEl) {
      this.inspectCardObserver?.disconnect();
      this.inspectCardEl = card;
      if (typeof MutationObserver !== 'undefined') {
        this.inspectCardObserver = new MutationObserver(() => this.syncInspectCardNote());
        this.inspectCardObserver.observe(card, { childList: true });
      }
    }
    const existing = card.querySelector<HTMLElement>('.ux-card-note');
    if (card.hidden) return;
    const m = /Lot \((\d+), (\d+)\)/.exec(card.textContent ?? '');
    const tile = m ? state.tiles[Number(m[2])]?.[Number(m[1])] : undefined;
    const notes = tile ? inspectNotes(state, tile) : [];
    if (notes.length === 0) {
      existing?.remove();
      return;
    }
    const sig = notes.map((n) => n.text).join('|');
    if (existing?.dataset.sig === sig) return;
    const el = existing ?? document.createElement('div');
    el.className = 'ux-card-note';
    el.dataset.sig = sig;
    el.innerHTML = notes.map((n) => `<div class="ux-card-note-line ux-card-note-line--${n.kind}">${esc(n.text)}</div>`).join('');
    if (!existing) {
      const dl = card.querySelector('dl');
      if (dl?.parentElement === card) dl.insertAdjacentElement('afterend', el);
      else card.appendChild(el);
    }
  }
}
