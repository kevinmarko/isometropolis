import { applyStopEdit, renderStopEditorHtml, type StopEdit } from '../render/routeQuery.ts';
// [feat-budget-emergency]
import { bindBudgetPanel, ratingAfterBondTier, ratingAfterText, ratingDrops, renderBudgetPanel } from './budgetPanel.ts';
// [/feat-budget-emergency]
import { TRANSIT_LINE_COLOR_SWATCHES, TRANSIT_MODE_ICON, planLineRoute, transitLineColor } from '../render3d/dynamic/transitService.ts';
import { AERIAL_COLORS, AERIAL_MODE_SPECS } from '../sim/aerialTransit.ts';
import { aiAcceptsPeaceOffer } from '../sim/aiRivalry.ts';
import { computeCityAttractiveness, computeEconomyBreakdown } from '../sim/civAi.ts';
import { CitySystemsReport, ORDINANCE_DEFS, findShortestGridPath, getLatestCitySystemsReport } from '../sim/citySystems.ts';
import {
  CONFIDENCE_CONCESSION_DEFS,
  MANDATE_PERK_DEFS,
  MANDATE_PERK_ORDER,
  challengerStandDownHint,
  evaluateMayorApproval,
  refreshCampaignPledgeOffer,
} from '../sim/mayor.ts';
import { mayorElectionCardHtml, pledgeLineHtml } from './electionNotices.ts';
import { climateOfferBlock, climateOfferFrom, refreshClimateOffer } from '../sim/climateDiplomacy.ts';
import { accordButton, climateCardHtml } from './climateAccordView.ts';
import { climateCauseLines, getSeaLevelSurgeProfile, stepSeaLevelTick } from '../sim/seaLevel.ts';
import { findRailRoute } from '../sim/railRouting.ts';
import { isNavigableWater } from '../sim/maritime.ts';
import {
  GRID_PRIORITY_DEFS,
  GRID_PRIORITY_ORDER,
  evaluateUtilityPeakCrises,
  formatGridStatusLabel,
  formatWaterStatusLabel,
} from '../sim/gridCrises.ts';
import {
  BRIDGE_KIND_DEFS,
  BRIDGE_KIND_ORDER,
  ERA_DEFS,
  MILITARY_STANCE_DEFS,
  STRUCTURE_DEFS,
  TOOL_DEFS,
  WAR_RELIC_DEFS,
  WAR_RELIC_ORDER,
  getUnitVeterancyRank,
  isViaductStation,
} from '../sim/constants.ts';
import {
  DISTRICT_POLICY_DEFS,
  DISTRICT_SPEC_DEFS,
  DISTRICT_THEME_DEFS,
  computeDistrictSummaries,
} from '../sim/districts.ts';
// [feat-district-identity]
import { districtSpecBlocker } from '../sim/districtIdentity.ts';
// [/feat-district-identity]
import { BUSINESS_DEAL_DEFS, BUSINESS_DEAL_ORDER, computeActiveDealsEffects } from '../sim/deals.ts';
import { bridgeKindProblem } from '../sim/roadPlanner.ts';
import {
  ALLIANCE_TRUST_REQ,
  COMPACT_TRUST_REQ,
  CULTURAL_ENVOY_FAITH_COST,
  REGIONAL_BID_BOOST_FAITH_COST,
  REGIONAL_BID_BOOST_GOLD_COST,
  REGIONAL_BID_DEFS,
  SISTER_CITY_COMPACT_GOLD_COST,
  TOURISM_CAMPAIGN_FAITH_COST,
  TOURISM_CAMPAIGN_GOLD_COST,
  TRADE_PACT_TRUST_REQ,
  carbonTariffEffect,
  computeRegionalCompetition,
  getStandingWith,
} from '../sim/diplomacy.ts';
import {
  FACTION_DEFS,
  FACTION_ORDER,
  createInitialFactions,
  formatFactionStatusLabel,
  isDilemmaChoiceAffordable,
} from '../sim/factions.ts';
import {
  BOND_TIERS,
  canRefinanceBond,
  computeCreditRating,
  getEffectiveBondInterestPct,
  getTotalBondDebt,
} from '../sim/finance.ts';
import {
  MACRO_CYCLE_DEFS,
  RESERVE_FUND_INTEREST_RATE,
  RESERVE_FUND_MAX_INTEREST_PER_TICK,
  RESERVE_FUND_WITHDRAWAL_FEE_PCT,
  createInitialMacroCycle,
  getReserveWithdrawStepAmount,
  normalizeTaxPolicy,
} from '../sim/macroFinance.ts';
import {
  DISTRICT_RENEWAL_GRANT_GOLD_COST,
  evaluateNeighborhoods,
  formatNeighborhoodStatusLabel,
} from '../sim/neighborhoods.ts';
import {
  EMERGENCY_MODE_DEFS,
  EMERGENCY_MODE_ORDER,
  evaluateHazardResilience,
} from '../sim/disasters.ts';
import { DISASTER_DEFS, hurricaneExposure, hurricaneExposureText } from '../sim/telegraphedDisasters.ts';
import {
  MEGAPROJECT_CONTRIB_GOLD_COST,
  MEGAPROJECT_CONTRIB_LORE_COST,
  MEGAPROJECT_CONTRIB_STONE_COST,
  MEGAPROJECT_CONTRIB_WOOD_COST,
  MEGAPROJECT_JOINT_TRUST_REQ,
  REGIONAL_MEGAPROJECT_DEFS,
  REGIONAL_MEGAPROJECT_ORDER,
} from '../sim/regionalMegaprojects.ts';
import {
  COLONY_CHARTER_DEFS,
  COLONY_CHARTER_ORDER,
  ENVOY_MISSION_DEFS,
  ENVOY_MISSION_ORDER,
} from '../sim/envoysAndCharters.ts';
import { SCENARIO_DEFS, SCENARIO_ORDER, scenarioDurationLabel } from '../sim/scenarios.ts';
import { ACHIEVEMENT_STORAGE_KEY, parseStoredAchievements } from '../sim/achievements.ts';
import { renderAchievementsSection } from './achievementsView.ts';
import { BATTERY_MAX_MW, countBatteryYards, storageCapacityMwh } from '../sim/cleanTech/storage.ts';
import type { SaveResult, SaveSlotInfo } from '../sim/saveSlots.ts';
import { computeTreasuryPensionDrag } from '../sim/workforce.ts';
import {
  CALENDAR_DEFAULTS,
  HISTORY_SAMPLE_TICKS,
  YEAR_LENGTH_PRESETS,
  describeCalendarSpan, // [review-fix]
  formatGameDate,
  formatTicksAsRealTime,
  seasonForMonth,
  presetForYearLength,
  setYearLengthPreference,
} from '../sim/calendar.ts';
import {
  HISTORY_CHART,
  HISTORY_PLOT_H,
  HISTORY_MAX_POINTS,
  axisTicks,
  formatAxisValue,
  historyHoverText,
  historyPath,
  historyX,
  historyY,
  maxOf,
  niceCeil,
  pickHistoryIndex,
  thinIndices,
  type HoverValues,
} from './historyChartMath.ts';
import { peaceCountdownText, peaceOfferDialogStatus, peaceResolvedMessage } from './peaceOfferStatus.ts';

/**
 * Chart / table label for a history sample, in the one date format (`formatGameDate`, "Year 42 · ❄️ Winter"): the
 * pace year with the season. Samples saved with a season-cycle month and no season get the season from that month;
 * samples from before calendar pacing just say "Year N".
 */
function historyDateLabel(s: HistorySample): string {
  const season = s.season ?? (s.month !== undefined ? seasonForMonth(s.month) : undefined);
  return season ? formatGameDate(s.year, season) : `Year ${s.year}`;
}

/** "1 min 04 s ago" for a sample taken at `s.tick`; empty for samples from old saves. */
function historyAgoLabel(s: HistorySample, nowTick: number): string {
  if (s.tick === undefined) return '';
  const ago = nowTick - s.tick;
  return ago <= 0 ? 'now' : `${formatTicksAsRealTime(ago)} ago`;
}
import { createShowcaseMetropolis } from '../sim/showcaseCity.ts';
import { WorldState } from '../sim/engine.ts';
// [feat-worldgen-terraform]
import { createWorldMap } from '../sim/mapGen.ts';
import { MAP_PRESET_INFO, MAP_PRESET_ORDER, previewPixels } from '../sim/mapPresetInfo.ts';
import {
  getNewWorldSetup,
  renderPlayModePickerHtml,
  toWorldOptions,
  wirePlayModePicker,
} from './newWorldSetup.ts';
// [/feat-worldgen-terraform]
import {
  ASPECT_MIRACLE_NOTES,
  DEITY_ASPECT_DEFS,
  DEITY_ASPECT_ORDER,
  DEITY_SWITCH_FAITH_COST,
  MEGA_WONDER_DEFS,
  MEGA_WONDER_ORDER,
  STREET_FESTIVAL_FAITH_COST,
  canTriggerStreetFestival,
  evaluateDeityPerkTier,
  getAspectMiracleBonus,
  getDeityModifiers,
  getMegaWonderUnlockStatus,
  miracleFaithCost,
  miracleRechargeRemaining,
} from '../sim/pantheon.ts';
import { getNightModifiers, getSeasonalModifiers } from '../sim/seasons.ts';
import {
  CONGESTION_TIER_DEFS,
  CONGESTION_TIER_ORDER,
  MAX_TRANSIT_CAPACITY_LEVEL,
  MAX_TRANSIT_FLEET,
  TRANSIT_SCHEDULE_DEFS,
  getTransitCapacityLevelMult,
  transitLineUpgradeCost,
} from '../sim/transitEconomics.ts';
import { getEffectiveMilitaryStance } from '../sim/units.ts';
import { evaluateSpatialSupplyChain } from '../sim/supplyChain.ts';
import {
  acceptExportContract,
  cancelExportContract,
  hasExportPort,
  type PortImportChannel,
} from '../sim/exportContracts.ts';
import { renderSupplyChain } from './supplyChainView.ts';
import { relicSwapChooserHtml, relicSwapSummary } from './relicSwapView.ts';
import { previewRelicSwap } from '../sim/tourism.ts';
import { hostSpectacleFromButton, renderEvents } from './eventsView.ts';
import { renderHappiness } from './happinessView.ts';
import { renderMilestonesSection } from './milestonesView.ts';
import { getMilestoneProgress } from '../sim/milestones.ts';
import { computeHappiness } from '../sim/happiness.ts';
import { CRISIS_DEFS, CRISIS_KINDS, anyCrisisDisabled, isCrisisEnabled } from '../sim/crisisSettings.ts';
import type {
  Civilization,
  ColonyCharterKind,
  EmergencyResponseMode,
  EnvoyMissionKind,
  TaxPolicy,
} from '../types.ts';
import {
  ArtifactTheme,
  BridgeKind,
  BusinessDealId,
  CityOrdinanceId,
  CivicDilemma,
  CongestionPricingTier,
  Coord,
  DeityAspectId,
  DistrictArchTheme,
  DistrictPolicies,
  DistrictSpecialization,
  EraId,
  FactionId,
  GridPriorityMode,
  HistorySample,
  InvasionKind,
  MAP_SIZE,
  MapPreset,
  MunicipalBond,
  RelationState,
  ScenarioId,
  StaffingBottleneckStructure,
  ToolId,
  TransitLine,
  Tile,
  TransitMode,
  WarRelicId,
  DisasterResponseChoice,
  RegionalMegaprojectKind,
} from '../types.ts';
import { closeTopLayer } from './a11yFallbacks.ts';
import { UtilityReportView } from './utilityReport.ts';
import { countLineStops, formatAvgCommute } from '../sim/trafficThresholds.ts';
import { renderCivWarEconomyCard } from './warEconomyPanel.ts';
import {
  applyTransitFleetBalancePlan,
  computeTransitFleetBalancePlan,
  formatLineFleetBadgeHtml,
  renderTransitBalanceBannerHtml,
} from '../sim/transitAutoBalance.ts';
import { buildAnnualGazetteReport, renderAnnualGazetteCardHtml } from '../sim/annualGazette.ts';

/** planLineRoute result per line object, valid while the line keeps the same path array (lines are rebuilt as new objects). */
const lineRoutedCache = new WeakMap<TransitLine, { path: TransitLine['path']; routed: boolean }>();
function isLineRoutedCached(l: TransitLine, tiles: Tile[][]): boolean {
  const hit = lineRoutedCache.get(l);
  if (hit && hit.path === l.path) return hit.routed;
  const routed = planLineRoute(l, tiles) !== null;
  lineRoutedCache.set(l, { path: l.path, routed });
  return routed;
}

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

function formatBottleneckStructureLabel(s: StaffingBottleneckStructure | string): string {
  switch (s) {
    case 'office_tower':
      return 'Office Tower';
    case 'mage_tower':
      return 'Mage Tower';
    case 'botanical_dome':
      return 'Biodome';
    case 'spaceport':
      return 'Spaceport';
    case 'data_center':
      return 'Data Center';
    case 'pharma_lab':
      return 'Pharma Lab';
    case 'electronics_plant':
      return 'Electronics Plant';
    default:
      return String(s ?? 'Unknown');
  }
}

function formatMigrationDriverLabel(driver: string): string {
  switch (driver) {
    case 'high_tax':
      return '⚠️ High Taxes';
    case 'smog':
      return '⚠️ Industrial Smog';
    case 'housing_squeeze':
      return '⚠️ Housing Squeeze';
    case 'high_livability':
      return '✨ High Livability';
    case 'university_magnet':
      return '🎓 University Magnet';
    default:
      return driver;
  }
}

/** "just now" / "5 min ago" / "3 h ago" / a date, for the Saved Games list. */
function formatSavedAt(ms: number): string {
  if (!ms) return 'time unknown';
  const secs = Math.max(0, Math.round((Date.now() - ms) / 1000));
  if (secs < 60) return 'saved just now';
  if (secs < 3600) return `saved ${Math.round(secs / 60)} min ago`;
  if (secs < 86_400) return `saved ${Math.round(secs / 3600)} h ago`;
  return `saved ${new Date(ms).toLocaleDateString()}`;
}

function esc(str: unknown): string {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/**
 * The city power panel's battery bar: how much energy the grid's battery parks hold. Empty text when the city has no
 * finished battery park, so the panel stays as it was. Pure; the caller puts the markup in the panel.
 */
export function gridStorageBarHtml(state: WorldState, chosen: Civilization): string {
  const cap = storageCapacityMwh(state, chosen);
  if (!(cap > 0)) return '';
  const stored = Math.max(0, Math.min(cap, chosen.gridStorageMwh ?? 0));
  const pct = Math.round((stored / cap) * 100);
  const yards = countBatteryYards(state, chosen);
  const moved = chosen.gridStorageTick === state.totalTicks ? stored - (chosen.gridStorageBaseMwh ?? stored) : 0;
  const flow = moved > 0.5 ? 'Charging from spare power' : moved < -0.5 ? 'Covering a shortfall' : 'Holding steady';
  const fill = pct >= 50 ? 'linear-gradient(90deg, #22c55e, #4ade80)' : pct >= 20 ? 'linear-gradient(90deg, #38bdf8, #4ade80)' : 'linear-gradient(90deg, #f59e0b, #ef4444)';
  const fmt = (n: number): string => Math.round(n).toLocaleString('en-US');
  return `<div class="meter-card" style="margin-top:8px;" data-grid-storage>
        <div class="meter-head">
          <label for="grid-storage-bar">🔋 Battery Storage</label>
          <span class="meter-val">Stored ${fmt(stored)} / ${fmt(cap)} MWh</span>
        </div>
        <progress id="grid-storage-bar" class="sys-progress" max="${Math.round(cap)}" value="${Math.round(stored)}" style="--progress-bar-fill: ${fill}"></progress>
        <p class="city-subhint">${yards} battery park${yards === 1 ? '' : 's'} · ${esc(flow)} · each moves up to ${fmt(BATTERY_MAX_MW)} MW. Spare power fills them; they cover night and winter shortfalls.</p>
      </div>`;
}

/** The Saved Games list in the World dialog talks to browser storage only through this (see main.ts). */
export interface SavedGamesApi {
  /** Newest first. */
  list(): SaveSlotInfo[];
  /** The slot the running world autosaves into, or null before its first save. */
  activeId(): string | null;
  totalBytes(): number;
  /** Save the running world into a brand-new slot with this name. */
  saveAsNew(name: string): SaveResult;
  /** Save the running world into this existing slot (it becomes the active one). */
  saveInto(id: string): SaveResult;
  load(id: string): boolean;
  rename(id: string, name: string): SaveResult;
  duplicate(id: string): SaveResult;
  remove(id: string): boolean;
  exportToFile(id: string): boolean;
  importFromFile(file: File): Promise<SaveResult>;
}

export interface ModalsDependencies {
  getState: () => WorldState;
  /** `mapLabel` names the map for the saved-games list when it is not simply the preset's own name. */
  replaceState: (nextState: WorldState, presetUsed?: MapPreset, mapLabel?: string) => void;
  focusTile: (coord: Coord) => void;
  selectTool?: (tool: ToolId) => void;
  onOpenLineBuilder?: (opts: { mode?: TransitMode; editLineId?: string | null }) => void;
  /** Rides a transit or aerial line with the follow camera. False when nothing runs on it (the player is told why). */
  onRideLine?: (lineId: string) => boolean;
  onStateMutated: (announcement?: string, sound?: 'click' | 'place' | 'blessing' | 'thunder' | 'era' | 'roar') => void;
  onUiFeedback?: (announcement?: string, sound?: 'click' | 'alert') => void;
  saveToLocalStorage: () => void;
  loadFromLocalStorage: () => boolean;
  /** Multiple saved games. Without it the World dialog falls back to the single Save / Load buttons. */
  saveSlots?: SavedGamesApi;
  /** Wall-clock seconds per world tick at the current sim speed, or null while paused (peace-offer countdown). */
  getSecondsPerTick?: () => number | null;
  /** Opens the full Map Generator Studio modal with custom seeds & terrain sliders. */
  openMapGenerator?: () => void;
  /** Saves a framed City Postcard PNG of the current viewport. */
  onExportPostcard?: () => void;
}


// [feat-worldgen-terraform] New-world picker: the thumbnails and the world you start share one seed, so what you see is what you get.
let pickerSeed = Math.floor(Date.now() % 100000);
const PREVIEW_PX = 64;
const presetPreviewCache = new Map<string, Uint8ClampedArray>();
function presetPreview(preset: MapPreset): Uint8ClampedArray {
  const key = `${preset}:${pickerSeed}`;
  let px = presetPreviewCache.get(key);
  if (!px) {
    const map = createWorldMap(preset, pickerSeed);
    px = previewPixels(map.tiles, map.spawns, PREVIEW_PX);
    presetPreviewCache.set(key, px);
  }
  return px;
}
function renderPresetCards(): string {
  return MAP_PRESET_ORDER.map((id) => {
    const info = MAP_PRESET_INFO[id];
    return `<button type="button" class="secondary-btn preset-card" data-preset="${id}" title="${esc(info.blurb)}">
      <canvas class="preset-thumb" width="${PREVIEW_PX}" height="${PREVIEW_PX}" data-preset-thumb="${id}" aria-hidden="true"></canvas>
      <span class="preset-card-text"><strong>${info.icon} ${esc(info.label)}</strong><span class="insp-k">${esc(info.blurb)}</span></span>
    </button>`;
  }).join('');
}
/** Paint the thumbnails one per timer tick, so opening the dialog never freezes on seven map generations at once. */
let presetThumbsGen = 0;
let presetThumbsTimer: ReturnType<typeof setTimeout> | null = null;
function stopPresetThumbs(): void {
  presetThumbsGen++;
  if (presetThumbsTimer !== null) {
    clearTimeout(presetThumbsTimer);
    presetThumbsTimer = null;
  }
}
function paintPresetThumbs(root: ParentNode, isOpen: () => boolean = () => true): void {
  stopPresetThumbs();
  const gen = presetThumbsGen;
  const canvases = [...root.querySelectorAll<HTMLCanvasElement>('canvas[data-preset-thumb]')];
  let i = 0;
  const step = (): void => {
    presetThumbsTimer = null;
    if (gen !== presetThumbsGen || !isOpen()) return;
    const cv = canvases[i++];
    if (!cv || !cv.isConnected) return;
    const ctx2d = cv.getContext('2d');
    if (ctx2d) {
      const px = presetPreview(cv.dataset.presetThumb as MapPreset);
      ctx2d.putImageData(new ImageData(new Uint8ClampedArray(px), PREVIEW_PX, PREVIEW_PX), 0, 0);
    }
    if (i < canvases.length) {
      presetThumbsTimer = setTimeout(step, 0);
    }
  };
  presetThumbsTimer = setTimeout(step, 0);
}
function rerollPickerSeed(): void {
  pickerSeed = (pickerSeed * 7919 + 104729 + Math.floor(Date.now() % 997)) % 100000;
  presetPreviewCache.clear();
}
// [/feat-worldgen-terraform]

export class ModalsController {
  private pantheonDialog = document.getElementById('pantheon-dialog') as HTMLDialogElement;
  private pantheonBody = document.getElementById('pantheon-dialog-body')!;

  private agesDialog = document.getElementById('ages-dialog') as HTMLDialogElement;
  private agesBody = document.getElementById('ages-dialog-body')!;

  private oraclesDialog = document.getElementById('oracles-dialog') as HTMLDialogElement;
  private oraclesBody = document.getElementById('oracles-dialog-body')!;

  private miraclesDialog = document.getElementById('miracles-dialog') as HTMLDialogElement;
  private miraclesBody = document.getElementById('miracles-dialog-body')!;

  private utilitiesDialog = document.getElementById('utilities-dialog') as HTMLDialogElement | null;
  private utilityReport: UtilityReportView | null = null;
  private utilityReportTimer: ReturnType<typeof setInterval> | null = null;

  private worldDialog = document.getElementById('world-dialog') as HTMLDialogElement;
  private worldBody = document.getElementById('world-dialog-body')!;
  /** Which Saved Games row is mid-rename / awaiting a delete or overwrite confirmation, and the last result text. */
  private savesEditing: { id: string; mode: 'rename' | 'delete' | 'overwrite' } | null = null;
  private savesNote = '';
  private savesNoteBad = false;
  private saveNameDirty = false;
  private cityTab: 'overview' | 'economy' | 'transit' | 'civic' | 'council' = 'overview';
  private transitRenamingId: string | null = null;
  private aerialRenamingId: string | null = null;
  /** The aerial line whose card is asking whether to keep or demolish its stations. */
  private aerialDeletingId: string | null = null;
  private shelterLocateIdx = 0;
  private deathcareLocateIdx = 0;
  /** The relic swap being chosen in the Pantheon dialog, if any. */
  private relicSwapDraft: { civId: number; giveId: string; takeId: string } | null = null;

  private cityDialog = document.getElementById('city-dialog') as HTMLDialogElement;
  private cityAppealBadge = document.getElementById('city-appeal-badge')!;
  private cityAppealSummary = document.getElementById('city-appeal-summary')!;
  private cityPillarsGrid = document.getElementById('city-pillars-grid')!;
  private cityRecommendationsList = document.getElementById('city-recommendations-list')!;
  private progEmployment = document.getElementById('prog-employment') as HTMLProgressElement;
  private valEmployment = document.getElementById('val-employment')!;
  private progSupply = document.getElementById('prog-supply') as HTMLProgressElement;
  private valSupply = document.getElementById('val-supply')!;
  private progPower = document.getElementById('prog-power') as HTMLProgressElement;
  private valPower = document.getElementById('val-power')!;
  private progWater = document.getElementById('prog-water') as HTMLProgressElement;
  private valWater = document.getElementById('val-water')!;
  private progRoads = document.getElementById('prog-roads') as HTMLProgressElement;
  private valRoads = document.getElementById('val-roads')!;
  private progLandval = document.getElementById('prog-landval') as HTMLProgressElement;
  private valLandval = document.getElementById('val-landval')!;
  private progEducation = document.getElementById('prog-education') as HTMLProgressElement;
  private valEducation = document.getElementById('val-education')!;
  private progTransit = document.getElementById('prog-transit') as HTMLProgressElement;
  private valTransit = document.getElementById('val-transit')!;
  private districtSelect = document.getElementById('city-district-select') as HTMLSelectElement;
  private btnNewDistrict = document.getElementById('btn-new-district') as HTMLButtonElement;
  private btnPaintDistrict = document.getElementById('btn-paint-district') as HTMLButtonElement | null;
  private districtEmpty = document.getElementById('city-district-empty')!;
  private districtEditor = document.getElementById('city-district-editor')!;
  private districtNameInput = document.getElementById('city-district-name') as HTMLInputElement;
  private districtSpecSelect = document.getElementById('city-district-spec') as HTMLSelectElement;
  private districtSpecHint = document.getElementById('city-district-spec-hint')!;
  private citySectorTbody = document.getElementById('city-sector-tbody')!;
  private cityHistorySvg = document.getElementById('city-history-svg') as unknown as SVGSVGElement;
  private cityHistoryCaption = document.getElementById('city-history-caption')!;
  private cityHistoryTbody = document.getElementById('city-history-tbody')!;
  private cityRegionalBody = document.getElementById('city-regional-body');
  private cityTransitBody = document.getElementById('city-transit-manager-body');
  private cityFinanceBody = document.getElementById('city-finance-body');
  // [feat-budget-emergency]
  private cityBudgetBody = document.getElementById('city-budget-body');
  // [review-fix] the static "Loans and bonds" fold under City Budget (megaproject rows + the older bonds)
  private cityLoansFold = document.getElementById('city-loans-fold');
  // [/feat-budget-emergency]
  private cityWorkforceBody = document.getElementById('city-workforce-body');
  private cityTourismBody = document.getElementById('city-tourism-curation-body');
  private districtThemeSelect = document.getElementById('city-district-theme') as HTMLSelectElement | null;
  private visibleHistorySeries = new Set<string>(['pop', 'gold', 'lv', 'poll', 'transit']);
  private lastHistorySamples: HistorySample[] = [];
  /** Key of the data the history SVG was last built from; an unchanged key means the markup is reused as is. */
  private historySvgKey = '';
  /** Hover state for the history chart: the plotted samples, per-series values and the cursor elements. */
  private historyHover: {
    fallback: HoverValues;
    series: Map<string, { vals: number[]; max: number }>;
    cursor: SVGGElement | null;
    line: SVGLineElement | null;
    dots: Map<string, SVGCircleElement>;
    idx: number;
    baseCaption: string;
  } | null = null;
  private handledCurationEvents = new WeakSet<Event>();
  private boundCurationContainers = new WeakSet<object>();

  private dilemmaDialog = document.getElementById('dilemma-dialog') as HTMLDialogElement | null;
  private dilemmaForm = document.getElementById('dilemma-form') as HTMLFormElement | null;
  private dilemmaTitle = document.getElementById('dilemma-dialog-title');
  private dilemmaDesc = document.getElementById('dilemma-desc');
  private dilemmaChoices = document.getElementById('dilemma-choices');
  private activeDilemmaId: string | null = null;

  private peaceDialog = document.getElementById('peace-dialog') as HTMLDialogElement | null;
  private peaceCountdownTimer: ReturnType<typeof setInterval> | null = null;

  private deps: ModalsDependencies;

  constructor(deps: ModalsDependencies) {
    this.deps = deps;

    // Listen directly on each <dialog> because native 'command' events do not bubble
    const dialogRenders: Array<[HTMLDialogElement, () => void]> = [
      [this.pantheonDialog, () => this.renderPantheon()],
      [this.agesDialog, () => this.renderAges()],
      [this.oraclesDialog, () => this.renderOracles()],
      [this.miraclesDialog, () => this.renderMiracles()],
      [this.worldDialog, () => this.renderWorld()],
      [this.cityDialog, () => this.renderCityHall()],
    ];
    for (const [dialog, renderFn] of dialogRenders) {
      dialog.addEventListener('command', (event) => {
        if ((event as { command?: string }).command === 'show-modal') {
          if (typeof document.querySelectorAll === 'function') {
            for (const el of document.querySelectorAll<HTMLElement>('.top-menu[popover], .rail-flyout[popover]')) {
              try {
                (el as HTMLElement & { hidePopover?: () => void }).hidePopover?.();
              } catch {
                // Already closed or not in top layer.
              }
              el.classList?.remove?.('popover-open');
            }
          }
          renderFn();
          this.deps.onUiFeedback?.(undefined, 'click');
        }
      });
    }
    this.worldDialog.addEventListener('close', () => stopPresetThumbs());
    this.pantheonDialog.addEventListener('close', () => {
      this.relicSwapDraft = null;
    });
    this.worldDialog.addEventListener(
      'cancel',
      (ev) => {
        if (this.savesEditing) {
          ev.preventDefault();
          ev.stopImmediatePropagation();
          const slotId = this.savesEditing.id;
          this.savesEditing = null;
          this.renderWorld();
          const safeId = typeof CSS !== 'undefined' && typeof CSS.escape === 'function' ? CSS.escape(slotId) : slotId.replace(/["\\]/g, '\\$&');
          this.worldBody.querySelector<HTMLButtonElement>(`[data-save-act="rename"][data-slot-id="${safeId}"]`)?.focus();
        }
      },
      true
    );

    // Utilities report: power / water / sewage / trash tabs from civ.utilityLedger (ui/utilityReport.ts)
    // (minimal test stubs have no querySelector: skip the report there)
    if (this.utilitiesDialog && typeof this.utilitiesDialog.querySelector === 'function' && typeof this.utilitiesDialog.addEventListener === 'function') {
      const dlg = this.utilitiesDialog;
      this.utilityReport = new UtilityReportView(dlg);
      const refresh = (): void => {
        const st = this.deps.getState();
        this.utilityReport?.update(st.getChosenCiv().utilityLedger, st.season);
      };
      dlg.addEventListener('command', (event) => {
        if ((event as { command?: string }).command !== 'show-modal') return;
        refresh();
        this.deps.onUiFeedback?.(undefined, 'click');
        if (this.utilityReportTimer === null) this.utilityReportTimer = setInterval(refresh, 1000);
      });
      dlg.addEventListener('close', () => {
        if (this.utilityReportTimer !== null) clearInterval(this.utilityReportTimer);
        this.utilityReportTimer = null;
      });
      // the Jump button on a landfill row (Trash tab)
      dlg.addEventListener('click', (e) => {
        const btn = (e.target as HTMLElement).closest<HTMLButtonElement>('button[data-landfill-x][data-landfill-y]');
        if (!btn) return;
        const x = Number(btn.dataset.landfillX);
        const y = Number(btn.dataset.landfillY);
        if (!Number.isFinite(x) || !Number.isFinite(y)) return;
        void closeTopLayer(dlg).then(() => this.deps.focusTile({ x, y }));
      });
    }

    if (typeof document.getElementById === 'function') {
      const gazetteSec = document.getElementById('city-annual-gazette-section');
      if (gazetteSec && typeof gazetteSec.addEventListener === 'function') {
        gazetteSec.addEventListener('click', (e) => {
          const btn = (e.target as HTMLElement | null)?.closest?.<HTMLButtonElement>('[data-gazette-action="save-postcard"]');
          if (!btn) return;
          void closeTopLayer(this.cityDialog).then(() => this.deps.onExportPostcard?.());
        });
      }
    }

    this.cityRecommendationsList.addEventListener('click', (e) => {
      const btn = (e.target as HTMLElement).closest<HTMLButtonElement>('button[data-suggest-tool]');
      const tid = btn?.dataset.suggestTool as ToolId | undefined;
      if (!tid || !this.deps.selectTool) return;
      const selectFn = this.deps.selectTool;
      void closeTopLayer(this.cityDialog).then(() => {
        selectFn(tid);
      });
    });

    const mayorClimateSection = document.getElementById('city-mayor-climate-section');
    mayorClimateSection?.addEventListener('click', (e) => {
      const toolBtn = (e.target as HTMLElement).closest<HTMLButtonElement>('button[data-suggest-tool]');
      const tid = toolBtn?.dataset.suggestTool as ToolId | undefined;
      if (tid && this.deps.selectTool) {
        const selectFn = this.deps.selectTool;
        void closeTopLayer(this.cityDialog).then(() => {
          selectFn(tid);
        });
        return;
      }
      const actionBtn = (e.target as HTMLElement).closest<HTMLButtonElement>('button[data-mayor-action]');
      if (actionBtn) {
        const state = this.deps.getState();
        const chosen = state.getChosenCiv();
        const act = actionBtn.dataset.mayorAction;
        if (act === 'open-dilemma') {
          const waiting = state.pendingDilemmas.find((d) => d.id === actionBtn.dataset.mayorDilemma);
          if (!waiting) {
            this.renderCityHall(); // withdrawn or answered since the card was drawn
            return;
          }
          this.cityDialog.close('');
          this.openDilemma(waiting);
        } else if (act === 'confidence-vote') {
          const factionId = actionBtn.dataset.mayorConcession as FactionId | undefined;
          const res = state.callMayorConfidenceVote(chosen.id, factionId);
          this.renderCityHall();
          this.deps.onStateMutated(res.message, res.won ? 'blessing' : 'click');
        } else if (act === 'select-perk') {
          const perkId = actionBtn.dataset.mayorPerk as import('../types.ts').MandatePerkId | undefined;
          if (!perkId) return;
          if (state.selectMayorMandatePerk(perkId, chosen.id)) {
            this.renderCityHall();
            this.deps.onStateMutated(`Mandate Perk set: ${MANDATE_PERK_DEFS[perkId].label}`, 'blessing');
          } else {
            const locked = (chosen.mayorMandatePerkLockedUntilYear ?? 0) > state.paceYear;
            const msg = locked && !state.infiniteMana && chosen.gold < 60
              ? 'Need 60🪙 to revise Mandate Perk mid-term.'
              : 'Mandate Perk could not be changed right now.';
            if (this.deps.onUiFeedback) this.deps.onUiFeedback(msg, 'alert');
            else this.deps.onStateMutated(msg, 'click');
          }
        }
      }
    });

    const socialServicesSection = document.getElementById('city-social-services-section');
    socialServicesSection?.addEventListener('click', (e) => {
      const locateBtn = (e.target as HTMLElement).closest<HTMLButtonElement>('button[data-locate-list]');
      if (locateBtn) {
        const listKind = locateBtn.dataset.locateList;
        const chosen = this.deps.getState().getChosenCiv();
        const coords =
          listKind === 'unserviced-deathcare'
            ? chosen.deathcareReport?.unservicedFacilityCoords
            : listKind === 'unserviced-shelters'
              ? chosen.homelessnessReport?.unservicedShelterCoords
              : undefined;
        if (coords && coords.length > 0) {
          const idx =
            listKind === 'unserviced-deathcare'
              ? this.deathcareLocateIdx++ % coords.length
              : this.shelterLocateIdx++ % coords.length;
          const pt = coords[idx];
          void closeTopLayer(this.cityDialog).then(() => {
            this.deps.focusTile({ x: pt.x, y: pt.y });
          });
          return;
        }
      }
      const jumpBtn = (e.target as HTMLElement).closest<HTMLButtonElement>('button[data-jump-x][data-jump-y]');
      if (jumpBtn) {
        const jx = Number(jumpBtn.dataset.jumpX);
        const jy = Number(jumpBtn.dataset.jumpY);
        if (Number.isFinite(jx) && Number.isFinite(jy)) {
          void closeTopLayer(this.cityDialog).then(() => {
            this.deps.focusTile({ x: jx, y: jy });
          });
          return;
        }
      }
      const toolBtn = (e.target as HTMLElement).closest<HTMLButtonElement>('button[data-suggest-tool]');
      const tid = toolBtn?.dataset.suggestTool as ToolId | undefined;
      if (tid && this.deps.selectTool) {
        const selectFn = this.deps.selectTool;
        void closeTopLayer(this.cityDialog).then(() => {
          selectFn(tid);
        });
      }
    });

    // [review-fix] The old flat tax slider and the old department sliders were removed from City Hall: City Budget (budgetPanel.ts) is the one place.

    for (const toggle of this.cityDialog.querySelectorAll<HTMLInputElement>('input[data-ordinance]')) {
      toggle.addEventListener('change', () => {
        const ordId = toggle.dataset.ordinance as CityOrdinanceId | undefined;
        if (!ordId) return;
        const state = this.deps.getState();
        const chosen = state.getChosenCiv();
        const active = state.toggleOrdinance(chosen.id, ordId);
        this.renderCityHall();
        this.deps.onStateMutated(
          `${ORDINANCE_DEFS[ordId].label} ${active ? 'enacted' : 'repealed'}.`,
          'click'
        );
      });
    }

    this.btnNewDistrict.addEventListener('click', () => {
      const state = this.deps.getState();
      const d = state.createDistrict(state.chosenCivId);
      state.selectActiveDistrict(d.id);
      this.deps.onStateMutated(`Created district "${d.name}". Drag on the map to paint it.`, 'place');
      this.startPaintingDistrict();
    });

    this.btnPaintDistrict?.addEventListener('click', () => {
      const state = this.deps.getState();
      const id = Number(this.districtSelect.value);
      if (Number.isFinite(id) && id > 0) state.selectActiveDistrict(id);
      this.deps.onUiFeedback?.('District brush ready: drag on the map to paint.', 'click');
      this.startPaintingDistrict();
    });

    this.cityDialog.addEventListener(
      'cancel',
      (ev) => {
        if (this.transitRenamingId || this.aerialRenamingId || this.aerialDeletingId) {
          ev.preventDefault();
          ev.stopImmediatePropagation();
          if (this.aerialDeletingId) {
            const lineId = this.aerialDeletingId;
            this.aerialDeletingId = null;
            this.renderCityHall();
            this.focusAerialButton('delete', lineId);
          } else if (this.transitRenamingId) {
            const lineId = this.transitRenamingId;
            this.transitRenamingId = null;
            this.renderCityHall();
            const safeId = typeof CSS !== 'undefined' && typeof CSS.escape === 'function' ? CSS.escape(lineId) : lineId.replace(/["\\]/g, '\\$&');
            this.cityTransitBody?.querySelector<HTMLButtonElement>(`[data-transit-op="rename"][data-line-id="${safeId}"]`)?.focus();
          } else if (this.aerialRenamingId) {
            const lineId = this.aerialRenamingId;
            this.aerialRenamingId = null;
            this.renderCityHall();
            const safeId = typeof CSS !== 'undefined' && typeof CSS.escape === 'function' ? CSS.escape(lineId) : lineId.replace(/["\\]/g, '\\$&');
            this.cityTransitBody?.querySelector<HTMLButtonElement>(`[data-aerial-op="rename"][data-line-id="${safeId}"]`)?.focus();
          }
        }
      },
      true
    );
    if (typeof this.cityDialog?.addEventListener === 'function') {
      this.cityDialog.addEventListener('click', (e) => {
        const tabBtn = (e.target as HTMLElement).closest<HTMLButtonElement>('.city-hall-tab[data-city-tab]');
        const nextTab = tabBtn?.dataset.cityTab as 'overview' | 'economy' | 'transit' | 'civic' | 'council' | undefined;
        if (nextTab) this.selectCityHallTab(nextTab);
      });
      this.cityDialog.addEventListener('keydown', (e) => {
        const tabBtn = (e.target as HTMLElement).closest<HTMLButtonElement>('.city-hall-tab[data-city-tab]');
        if (!tabBtn) return;
        const tabs = Array.from(this.cityDialog.querySelectorAll<HTMLButtonElement>('.city-hall-tab[data-city-tab]'));
        const idx = tabs.indexOf(tabBtn);
        if (idx < 0 || tabs.length === 0) return;
        let nextIdx = -1;
        if (e.key === 'ArrowRight') nextIdx = (idx + 1) % tabs.length;
        else if (e.key === 'ArrowLeft') nextIdx = (idx - 1 + tabs.length) % tabs.length;
        else if (e.key === 'Home') nextIdx = 0;
        else if (e.key === 'End') nextIdx = tabs.length - 1;
        if (nextIdx >= 0) {
          e.preventDefault();
          const t = tabs[nextIdx].dataset.cityTab as 'overview' | 'economy' | 'transit' | 'civic' | 'council';
          this.selectCityHallTab(t);
          tabs[nextIdx].focus();
        }
      });
    }

    if (typeof this.cityTransitBody?.addEventListener === 'function') {
      this.cityTransitBody.addEventListener('keydown', (ev) => {
        const aerialInp = (ev.target as HTMLElement).closest<HTMLInputElement>('[data-aerial-rename-input]');
        if (aerialInp) {
          const lineId = aerialInp.dataset.aerialRenameInput ?? '';
          if (ev.key === 'Enter') {
            ev.preventDefault();
            const safeId = typeof CSS !== 'undefined' && typeof CSS.escape === 'function' ? CSS.escape(lineId) : lineId.replace(/["\\]/g, '\\$&');
            this.cityTransitBody?.querySelector<HTMLButtonElement>(`[data-aerial-op="rename-ok"][data-line-id="${safeId}"]`)?.click();
          } else if (ev.key === 'Escape') {
            ev.preventDefault();
            ev.stopPropagation();
            this.aerialRenamingId = null;
            this.renderCityHall();
            const safeId = typeof CSS !== 'undefined' && typeof CSS.escape === 'function' ? CSS.escape(lineId) : lineId.replace(/["\\]/g, '\\$&');
            this.cityTransitBody?.querySelector<HTMLButtonElement>(`[data-aerial-op="rename"][data-line-id="${safeId}"]`)?.focus();
          }
          return;
        }
        const inp = (ev.target as HTMLElement).closest<HTMLInputElement>('[data-transit-rename-input]');
        if (!inp) return;
        const lineId = inp.dataset.transitRenameInput ?? '';
        if (ev.key === 'Enter') {
          ev.preventDefault();
          const safeId = typeof CSS !== 'undefined' && typeof CSS.escape === 'function' ? CSS.escape(lineId) : lineId.replace(/["\\]/g, '\\$&');
          this.cityTransitBody?.querySelector<HTMLButtonElement>(`[data-transit-op="rename-ok"][data-line-id="${safeId}"]`)?.click();
        } else if (ev.key === 'Escape') {
          ev.preventDefault();
          ev.stopPropagation();
          this.transitRenamingId = null;
          this.renderCityHall();
          const safeId = typeof CSS !== 'undefined' && typeof CSS.escape === 'function' ? CSS.escape(lineId) : lineId.replace(/["\\]/g, '\\$&');
          this.cityTransitBody?.querySelector<HTMLButtonElement>(`[data-transit-op="rename"][data-line-id="${safeId}"]`)?.focus();
        }
      });
    }

    if (this.cityTourismBody && typeof this.cityTourismBody.addEventListener === 'function') {
      this.cityTourismBody.addEventListener('click', this.handleCurationClick);
      this.boundCurationContainers.add(this.cityTourismBody);
    }

    this.cityTransitBody?.addEventListener('click', (e) => {
      const focusBtn = (e.target as HTMLElement).closest<HTMLButtonElement>('button[data-focus-x]');
      if (focusBtn) {
        const fx = Number(focusBtn.dataset.focusX);
        const fy = Number(focusBtn.dataset.focusY);
        if (Number.isFinite(fx) && Number.isFinite(fy)) {
          this.cityDialog?.close?.();
          this.deps.focusTile({ x: fx, y: fy });
        }
        return;
      }
      const aerialBtn = (e.target as HTMLElement).closest<HTMLButtonElement>('button[data-aerial-op]');
      if (aerialBtn) {
        const aOp = aerialBtn.dataset.aerialOp;
        const aLineId = aerialBtn.dataset.lineId;
        const state = this.deps.getState();
        const aLine = aLineId ? (state.aerialLines ?? []).find((l) => l.id === aLineId) : undefined;
        if (!aLineId || !aLine) return;
        const spec = AERIAL_MODE_SPECS[aLine.kind] ?? AERIAL_MODE_SPECS.gondola;
        if (aOp === 'ride') {
          this.rideLine(aLineId, aerialBtn);
          return;
        }
        if (aOp === 'cabins-up' || aOp === 'cabins-down') {
          const cur = aLine.cabins ?? spec.minCabins;
          const next =
            aOp === 'cabins-up'
              ? Math.min(spec.maxCabins, cur + (aLine.kind === 'gondola' ? 2 : 1))
              : Math.max(spec.minCabins, cur - (aLine.kind === 'gondola' ? 2 : 1));
          if (next !== cur && state.updateAerialLine(aLineId, { cabins: next })) {
            this.renderCityHall();
            this.deps.onStateMutated(`${aLine.name ?? spec.label} cabins set to ${next}.`, 'click');
          }
          return;
        }
        if (aOp === 'fare-cycle') {
          const order: Array<'free' | 'standard' | 'premium'> = ['free', 'standard', 'premium'];
          const nextFare = order[(order.indexOf(aLine.fareTier ?? 'standard') + 1) % order.length];
          if (state.updateAerialLine(aLineId, { fareTier: nextFare })) {
            this.renderCityHall();
            this.deps.onStateMutated(`${aLine.name ?? spec.label} fare set to ${nextFare}.`, 'click');
          }
          return;
        }
        if (aOp === 'cap-upgrade') {
          const res = state.upgradeAerialLineCapacity(aLineId);
          if (res.ok) {
            this.renderCityHall();
            this.deps.onStateMutated(
              `${aLine.name ?? spec.label} upgraded to Cap Lv.${res.level}${res.cost ? ` (-${res.cost}🪙)` : ''}.`,
              'place'
            );
          } else if (this.deps.onUiFeedback) {
            this.deps.onUiFeedback(res.reason, 'alert');
          } else {
            this.deps.onStateMutated(res.reason, 'click');
          }
          return;
        }
        if (aOp === 'color-cycle') {
          const palette = AERIAL_COLORS[aLine.kind] ?? AERIAL_COLORS.gondola;
          const curIdx = palette.findIndex((hex) => hex.toLowerCase() === (aLine.color ?? '').toLowerCase());
          const nextHex = palette[(curIdx + 1) % palette.length];
          if (state.updateAerialLine(aLineId, { color: nextHex })) {
            this.renderCityHall();
            this.deps.onStateMutated(`${aLine.name ?? spec.label} color updated.`, 'click');
          }
          return;
        }
        if (aOp === 'rename') {
          this.transitRenamingId = null;
          this.aerialRenamingId = aLineId;
          this.renderCityHall();
          const safeId = typeof CSS !== 'undefined' && typeof CSS.escape === 'function' ? CSS.escape(aLineId) : aLineId.replace(/["\\]/g, '\\$&');
          const inp = this.cityTransitBody?.querySelector<HTMLInputElement>(`[data-aerial-rename-input="${safeId}"]`);
          inp?.focus();
          inp?.select();
          return;
        }
        if (aOp === 'rename-ok') {
          const safeId = typeof CSS !== 'undefined' && typeof CSS.escape === 'function' ? CSS.escape(aLineId) : aLineId.replace(/["\\]/g, '\\$&');
          const nextName =
            this.cityTransitBody?.querySelector<HTMLInputElement>(`[data-aerial-rename-input="${safeId}"]`)?.value.trim() ?? '';
          this.aerialRenamingId = null;
          if (nextName && state.updateAerialLine(aLineId, { name: nextName })) {
            this.renderCityHall();
            this.deps.onStateMutated(`Renamed aerial line to ${nextName}.`, 'click');
          } else {
            this.renderCityHall();
          }
          return;
        }
        if (aOp === 'rename-cancel') {
          this.aerialRenamingId = null;
          this.renderCityHall();
          return;
        }
        if (aOp === 'delete') {
          this.aerialRenamingId = null;
          this.aerialDeletingId = aLineId;
          this.renderCityHall();
          this.focusAerialButton('delete-keep', aLineId);
          return;
        }
        if (aOp === 'delete-cancel') {
          this.aerialDeletingId = null;
          this.renderCityHall();
          this.focusAerialButton('delete', aLineId);
          return;
        }
        if (aOp === 'delete-keep' || aOp === 'delete-all') {
          const removeStations = aOp === 'delete-all';
          const name = aLine.name ?? spec.label;
          this.aerialDeletingId = null;
          if (state.deleteAerialLine(aLineId, { removeStations })) {
            const shared =
              removeStations &&
              [aLine.from, aLine.to].some((c) => state.tiles[c.y]?.[c.x]?.structure.endsWith('_station'));
            const outcome = !removeStations
              ? ' (stations kept)'
              : shared
                ? ' and kept a station another line uses'
                : ' and its stations';
            this.renderCityHall();
            this.deps.onStateMutated(`Removed ${name}${outcome}. Undo brings it back.`, 'click');
          }
          return;
        }
        return;
      }

      const btn = (e.target as HTMLElement).closest<HTMLButtonElement>('button[data-transit-op]');
      if (!btn) return;
      const op = btn.dataset.transitOp;
      const lineId = btn.dataset.lineId;
      const state = this.deps.getState();
      const chosen = state.getChosenCiv();

      if (op === 'toggle-surge-tolls') {
        const active = state.toggleRushHourSurgeTolls(chosen.id);
        this.renderCityHall();
        this.deps.onStateMutated(
          `Rush-Hour Surge Tolls ${active ? 'enabled (1.75× peak)' : 'disabled'}.`,
          'click'
        );
        return;
      }

      if (op === 'auto-balance-fleet') {
        const civLines = state.transitLines.filter((l) => l.civId === chosen.id);
        const plan = computeTransitFleetBalancePlan(civLines);
        const result = applyTransitFleetBalancePlan(state, plan);
        this.renderCityHall();
        const summary =
          result.applied > 0
            ? `Balanced ${result.applied} transit line${result.applied === 1 ? '' : 's'} (+${result.addedVehicles} / -${result.trimmedVehicles} veh).`
            : 'Transit fleet is already balanced.';
        this.deps.onStateMutated(summary, 'click');
        return;
      }

      if (op === 'open-builder') {
        const mode = (btn.dataset.lineMode as TransitMode | undefined) ?? 'metro';
        void closeTopLayer(this.cityDialog).then(() => {
          this.deps.onOpenLineBuilder?.({ mode, editLineId: null });
        });
        return;
      }

      if (op === 'auto-line') {
        const modeMinEra: Record<TransitMode, EraId> = {
          bus: 2,
          tour_bus: 2,
          tram: 2,
          ferry: 2,
          water_taxi: 1,
          rail: 2,
          freight_rail: 2,
          metro: 3,
          el_rail: 3,
          hsr: 3,
          gondola: 2,
        };
        if (!state.infiniteMana && chosen.era < 2) {
          const msg = `Custom transit lines unlock in ${ERA_DEFS[2].name}.`;
          if (this.deps.onUiFeedback) this.deps.onUiFeedback(msg, 'alert');
          else this.deps.onStateMutated(msg, 'click');
          return;
        }
        const hubs: Coord[] = [];
        const candidates: Coord[] = [];
        for (let y = 0; y < MAP_SIZE; y++) {
          for (let x = 0; x < MAP_SIZE; x++) {
            const t = state.tiles[y][x];
            if (t.ownerCivId !== chosen.id || t.buildProgress < 100) continue;
            if (t.multiTileOrigin && (t.multiTileOrigin.x !== x || t.multiTileOrigin.y !== y)) continue;
            if (
              t.structure === 'transit_depot' ||
              t.structure === 'tour_bus_depot' ||
              t.structure === 'train_station' ||
              t.structure === 'grand_central' ||
              t.structure === 'grand_central_hall' ||
              t.structure === 'gondola_station' ||
              t.structure === 'funicular_station' ||
              t.structure === 'metro_station' ||
              t.structure === 'transit_portal' ||
              t.structure === 'ferry_terminal' ||
              t.structure === 'dock' ||
              t.structure === 'freight_depot' ||
              t.hasSubwayStation ||
              t.hasTourBusStop ||
              isViaductStation(t) ||
              t.manualStopKind
            ) {
              hubs.push({ x, y });
            } else if (
              t.structure === 'road' &&
              candidates.length < 8 &&
              Math.hypot(x - (chosen.capital?.x ?? x), y - (chosen.capital?.y ?? y)) >= 4
            ) {
              candidates.push({ x, y });
            }
          }
        }

        const isWaterHub = (st: string | undefined) => st === 'ferry_terminal' || st === 'dock';
        const isRailHub = (st: string | undefined) =>
          st === 'train_station' || st === 'grand_central' || st === 'freight_depot' || st === 'transit_portal';
        const isRailHubTile = (t: (typeof state.tiles)[number][number] | undefined) =>
          Boolean(t && (isRailHub(t.structure) || isViaductStation(t)));
        const isMetroHub = (t: (typeof state.tiles)[number][number] | undefined) =>
          Boolean(t && (t.structure === 'metro_station' || t.structure === 'transit_portal' || t.hasSubwayStation));
        const isTourBusHub = (t: (typeof state.tiles)[number][number] | undefined) =>
          Boolean(t && (t.structure === 'tour_bus_depot' || t.hasTourBusStop || t.manualStopKind === 'tour_bus'));

        const inferModesForPair = (a: Coord, b: Coord): TransitMode[] => {
          const at = state.tiles[a.y]?.[a.x];
          const bt = state.tiles[b.y]?.[b.x];
          const modes: TransitMode[] = [];
          if (isWaterHub(at?.structure) && isWaterHub(bt?.structure)) {
            modes.push('ferry');
          }
          if (
            (at?.structure === 'freight_depot' || bt?.structure === 'freight_depot') &&
            (isRailHubTile(at) || at?.structure === 'rail_track') &&
            (isRailHubTile(bt) || bt?.structure === 'rail_track')
          ) {
            modes.push('freight_rail');
          }
          if (isRailHubTile(at) && isRailHubTile(bt)) {
            modes.push('rail');
          }
          if (isMetroHub(at) && isMetroHub(bt)) {
            modes.push('metro');
          }
          if (at?.manualStopKind === 'tram' || bt?.manualStopKind === 'tram') {
            modes.push('tram');
          }
          if (!isWaterHub(at?.structure) && !isWaterHub(bt?.structure)) {
            if (isTourBusHub(at) || isTourBusHub(bt)) {
              modes.push('tour_bus');
            }
            modes.push('bus');
          }
          return modes;
        };

        const isDuplicateLine = (a: Coord, b: Coord, mode: TransitMode): boolean =>
          state.transitLines.some(
            (l) =>
              l.civId === chosen.id &&
              l.mode === mode &&
              ((l.from.x === a.x && l.from.y === a.y && l.to.x === b.x && l.to.y === b.y) ||
                (l.from.x === b.x && l.from.y === b.y && l.to.x === a.x && l.to.y === a.y))
          );

        const isReachable = (a: Coord, b: Coord, mode: TransitMode): boolean => {
          const passable = (px: number, py: number): boolean => {
            if ((px === a.x && py === a.y) || (px === b.x && py === b.y)) return true;
            const pt = state.tiles[py]?.[px];
            if (!pt) return false;
            if (mode === 'ferry') return isNavigableWater(pt);
            if (mode === 'rail' || mode === 'el_rail' || mode === 'hsr' || mode === 'freight_rail') {
              return Boolean(
                pt.structure === 'rail_track' ||
                  pt.structure === 'rail_bridge' ||
                  pt.structure === 'train_station' ||
                  pt.structure === 'grand_central' ||
                  pt.structure === 'grand_central_hall' ||
                  pt.structure === 'freight_depot' ||
                  pt.structure === 'transit_portal' ||
                  pt.elevatedDeck?.kind === 'el_rail' ||
                  pt.elevatedDeck?.kind === 'hsr'
              );
            }
            if (mode === 'metro') {
              return Boolean(
                pt.subwayTunnel ||
                  pt.hasSubwayStation ||
                  pt.structure === 'metro_station' ||
                  pt.structure === 'transit_portal'
              );
            }
            return Boolean(
              pt.structure === 'road' ||
                pt.structure === 'bridge' ||
                pt.structure === 'drawbridge' ||
                pt.structure === 'roundabout' ||
                pt.structure === 'toll_booth' ||
                pt.structure === 'transit_depot' ||
                pt.structure === 'tour_bus_depot' ||
                pt.structure === 'town_hall'
            );
          };
          const path =
            mode === 'rail' || mode === 'el_rail' || mode === 'hsr' || mode === 'freight_rail'
              ? findRailRoute(state.tiles, a, b, { maxSteps: 200, passable })?.path
              : findShortestGridPath(
                  a,
                  b,
                  passable,
                  200,
                  state.tiles,
                  mode === 'metro' ? { mode: 'subway' } : undefined
                );
          return Boolean(path && path.length >= 2);
        };

        const pool: Coord[] = [...hubs];
        if (chosen.capital && !pool.some((p) => p.x === chosen.capital!.x && p.y === chosen.capital!.y)) {
          pool.push(chosen.capital);
        }
        for (const c of candidates) pool.push(c);

        for (let i = 0; i < pool.length; i++) {
          for (let j = i + 1; j < pool.length; j++) {
            const a = pool[i];
            const b = pool[j];
            if (Math.hypot(b.x - a.x, b.y - a.y) < 3) continue;
            for (const mode of inferModesForPair(a, b)) {
              if (!state.infiniteMana && chosen.era < modeMinEra[mode]) continue;
              if (isDuplicateLine(a, b, mode)) continue;
              if (!isReachable(a, b, mode)) continue;
              if (state.createTransitLine({ civId: chosen.id, mode, from: a, to: b })) {
                this.renderCityHall();
                const modeLabel = mode === 'tour_bus' ? 'Tour Bus' : mode.toUpperCase();
                this.deps.onStateMutated(`Created custom ${modeLabel} line.`, 'place');
                return;
              }
            }
          }
        }

        const failMsg = 'No unlinked transit hubs with a connected corridor or waterway found.';
        if (this.deps.onUiFeedback) this.deps.onUiFeedback(failMsg, 'alert');
        else this.deps.onStateMutated(failMsg, 'click');
        return;
      }

      if (!lineId) return;
      const line = state.transitLines.find((l) => l.id === lineId);
      if (!line) return;

      if (op === 'ride') {
        this.rideLine(line.id, btn);
        return;
      }
      if (op === 'edit-on-map') {
        closeTopLayer(this.cityDialog);
        this.deps.onOpenLineBuilder?.({ mode: line.mode, editLineId: line.id });
        return;
      }
      if (op === 'color-cycle') {
        const curHex = transitLineColor(line).toLowerCase();
        const curIdx = TRANSIT_LINE_COLOR_SWATCHES.findIndex((s) => s.hex.toLowerCase() === curHex);
        const nextSwatch = TRANSIT_LINE_COLOR_SWATCHES[(curIdx + 1) % TRANSIT_LINE_COLOR_SWATCHES.length];
        if (state.updateTransitLine(lineId, { color: nextSwatch.hex })) {
          this.renderCityHall();
          this.deps.onStateMutated(`${line.name ?? line.id} color set to ${nextSwatch.name}.`, 'click');
        }
        return;
      }
      if (op === 'toggle-loop') {
        const nextLoop = !line.loop;
        const stops = [line.from, ...(line.stops ?? []), line.to];
        const preview = state.previewTransitLineRoute(line.mode, stops, nextLoop);
        if (nextLoop && !preview.valid) {
          const msg = preview.reason ?? 'Cannot close loop: no tunnel/track returning to Stop 1.';
          if (this.deps.onUiFeedback) this.deps.onUiFeedback(msg, 'alert');
          else this.deps.onStateMutated(msg, 'click');
          return;
        }
        if (state.updateTransitLine(lineId, { loop: nextLoop })) {
          this.renderCityHall();
          this.deps.onStateMutated(
            `${line.name ?? line.id} set to ${nextLoop ? '🔄 Circle Loop' : '⇄ End-to-End'}.`,
            'click'
          );
        }
        return;
      }
      if (op === 'rename') {
        this.transitRenamingId = line.id;
        this.renderCityHall();
        const safeId = typeof CSS !== 'undefined' && typeof CSS.escape === 'function' ? CSS.escape(line.id) : line.id.replace(/["\\]/g, '\\$&');
        const inp = this.cityTransitBody?.querySelector<HTMLInputElement>(`[data-transit-rename-input="${safeId}"]`);
        inp?.focus();
        inp?.select();
        return;
      }
      if (op === 'rename-ok') {
        const safeId = typeof CSS !== 'undefined' && typeof CSS.escape === 'function' ? CSS.escape(line.id) : line.id.replace(/["\\]/g, '\\$&');
        const inp = this.cityTransitBody?.querySelector<HTMLInputElement>(`[data-transit-rename-input="${safeId}"]`);
        const nextName = inp?.value.trim() ?? '';
        this.transitRenamingId = null;
        if (nextName && state.updateTransitLine(lineId, { name: nextName })) {
          this.renderCityHall();
          this.deps.onStateMutated(`Renamed line to ${nextName}.`, 'click');
        } else {
          this.renderCityHall();
        }
        return;
      }
      if (op === 'rename-cancel') {
        this.transitRenamingId = null;
        this.renderCityHall();
        return;
      }
      if (op === 'fleet-up' || op === 'fleet-down') {
        const curFleet = line.fleetSize ?? 1;
        const nextFleet =
          op === 'fleet-up' ? Math.min(MAX_TRANSIT_FLEET, curFleet + 1) : Math.max(1, curFleet - 1);
        if (nextFleet !== curFleet && state.updateTransitLine(lineId, { fleetSize: nextFleet })) {
          this.renderCityHall();
          this.deps.onStateMutated(`${line.name ?? line.id} fleet set to ${nextFleet} vehicles.`, 'click');
        }
      } else if (op === 'cap-upgrade') {
        const res = state.upgradeTransitLineCapacity(lineId);
        if (res.ok) {
          this.renderCityHall();
          this.deps.onStateMutated(
            `${line.name ?? line.id} upgraded to Cap Lv.${res.level}${res.cost ? ` (-${res.cost}🪙)` : ''}.`,
            'place'
          );
        } else if (this.deps.onUiFeedback) {
          this.deps.onUiFeedback(res.reason, 'alert');
        } else {
          this.deps.onStateMutated(res.reason, 'click');
        }
      } else if (op === 'fare-cycle') {
        const order: Array<NonNullable<TransitLine['fareTier']>> = ['free', 'standard', 'premium'];
        const curIdx = order.indexOf(line.fareTier ?? 'standard');
        const nextFare = order[(curIdx + 1) % order.length];
        if (state.updateTransitLine(lineId, { fareTier: nextFare })) {
          this.renderCityHall();
          this.deps.onStateMutated(`${line.name ?? line.id} fare set to ${nextFare}.`, 'click');
        }
      } else if (op === 'schedule-cycle') {
        const nextSched = state.cycleTransitLineSchedule(lineId);
        if (nextSched) {
          this.renderCityHall();
          this.deps.onStateMutated(
            `${line.name ?? line.id} schedule set to ${TRANSIT_SCHEDULE_DEFS[nextSched].shortLabel}.`,
            'click'
          );
        }
      } else if (op === 'stop-add' || op === 'stop-remove' || op === 'stop-up' || op === 'stop-down') {
        let edit: StopEdit | null = null;
        const idx = Number(btn.dataset.stopIndex);
        if (op === 'stop-add') {
          const sel = btn.parentElement?.querySelector<HTMLSelectElement>('select[data-stop-pick]');
          const [sx, sy] = (sel?.value ?? '').split(',').map(Number);
          if (Number.isFinite(sx) && Number.isFinite(sy)) edit = { kind: 'add', stop: { x: sx, y: sy } };
        } else if (op === 'stop-remove') edit = { kind: 'remove', index: idx };
        else edit = { kind: 'move', index: idx, delta: op === 'stop-up' ? -1 : 1 };
        const next = edit ? applyStopEdit(line, edit) : null;
        if (next && state.updateTransitLine(lineId, { stops: next })) {
          this.renderCityHall();
          this.deps.onStateMutated(`${line.name ?? line.id} stops updated.`, 'click');
        }
      } else if (op === 'delete') {
        if (state.deleteTransitLine(lineId)) {
          this.renderCityHall();
          this.deps.onStateMutated(`Removed transit line.`, 'click');
        }
      }
    });

    this.districtSelect.addEventListener('change', () => {
      const state = this.deps.getState();
      const id = Number(this.districtSelect.value);
      state.selectActiveDistrict(Number.isFinite(id) && id > 0 ? id : null);
      this.renderCityHall();
      this.deps.onStateMutated(undefined, 'click');
    });

    this.districtNameInput.addEventListener('change', () => {
      const state = this.deps.getState();
      const activeId = Number(this.districtSelect.value);
      if (state.renameDistrict(activeId, this.districtNameInput.value)) {
        this.renderCityHall();
        this.deps.onStateMutated('District renamed.', 'click');
      }
    });

    this.districtSpecSelect.addEventListener('change', () => {
      const state = this.deps.getState();
      const activeId = Number(this.districtSelect.value);
      const spec = this.districtSpecSelect.value as DistrictSpecialization;
      if (state.setDistrictSpecialization(activeId, spec)) {
        this.renderCityHall();
        this.deps.onStateMutated(`District specialization updated.`, 'click');
      } else {
        // [feat-district-identity] a newer specialty with a requirement: put the picker back and say what is missing
        const dist = state.districts.find((d) => d.id === activeId);
        const why = dist ? districtSpecBlocker(state, dist, state.getChosenCiv(), spec) : null;
        this.renderCityHall();
        if (why) this.districtSpecHint.textContent = why;
        // [/feat-district-identity]
      }
    });

    this.districtThemeSelect?.addEventListener('change', () => {
      const state = this.deps.getState();
      const activeId = Number(this.districtSelect.value);
      const theme = this.districtThemeSelect!.value as DistrictArchTheme;
      if (state.setDistrictTheme(activeId, theme)) {
        this.renderCityHall();
        this.deps.onStateMutated(`District architectural theme updated.`, 'click');
      }
    });

    this.districtEditor.addEventListener('click', (e) => {
      const target = e.target as HTMLElement | null;
      if (!target || typeof target.closest !== 'function') return;
      const renewBtn = target.closest<HTMLButtonElement>('button[data-district-renewal]');
      if (renewBtn) {
        const activeId = Number(this.districtSelect.value);
        if (!activeId) return;
        const state = this.deps.getState();
        const res = state.triggerDistrictRenewal(activeId);
        this.renderCityHall();
        this.deps.onStateMutated(
          res.ok
            ? `Awarded District Renewal Grant (-${res.goldCost}🪙 · ${res.clearedTiles} tiles revitalized).`
            : res.reason,
          res.ok ? 'blessing' : 'click'
        );
        return;
      }
      const btn = target.closest<HTMLButtonElement>('button[data-congestion-tier]');
      if (!btn) return;
      const tier = btn.dataset.congestionTier as CongestionPricingTier | undefined;
      const activeId = Number(this.districtSelect.value);
      if (!tier || !activeId) return;
      const state = this.deps.getState();
      if (state.setDistrictCongestionTier(activeId, tier)) {
        this.renderCityHall();
        this.deps.onStateMutated(
          `District congestion cordon set to ${CONGESTION_TIER_DEFS[tier].label}.`,
          'click'
        );
      }
    });

// [feat-budget-emergency]
    bindBudgetPanel(
      this.cityBudgetBody,
      {
        getState: () => this.deps.getState(),
        onChanged: (message, good) => {
          this.renderCityHall();
          this.deps.onStateMutated(message, good ? 'blessing' : 'click');
        },
      },
      this.cityLoansFold
    );
    // [/feat-budget-emergency]

    this.cityFinanceBody?.addEventListener('click', (e) => {
      const target = e.target as HTMLElement | null;
      if (!target || typeof target.closest !== 'function') return;
      const issueBtn = target.closest<HTMLButtonElement>('button[data-bond-issue]');
      if (issueBtn?.dataset.bondIssue) {
        const tier = issueBtn.dataset.bondIssue as MunicipalBond['tier'];
        const state = this.deps.getState();
        const res = state.issueMunicipalBond(tier);
        this.renderCityHall();
        this.deps.onStateMutated(
          res.ok ? `Issued ${BOND_TIERS[tier].label} (+${BOND_TIERS[tier].principal}🪙).` : res.reason,
          res.ok ? 'blessing' : 'click'
        );
        return;
      }
      const refiBtn = target.closest<HTMLButtonElement>('button[data-bond-refinance]');
      if (refiBtn?.dataset.bondRefinance) {
        const state = this.deps.getState();
        const res = state.refinanceMunicipalBond(refiBtn.dataset.bondRefinance);
        this.renderCityHall();
        this.deps.onStateMutated(
          res.ok
            ? `Refinanced bond to ${res.newRatePct}% (-${res.savingsPerTick?.toFixed(2)}🪙/t saved · ${res.closingFeeGold}🪙 fee).`
            : res.reason,
          res.ok ? 'blessing' : 'click'
        );
        return;
      }
      const payBtn = target.closest<HTMLButtonElement>('button[data-bond-payoff]');
      if (payBtn?.dataset.bondPayoff) {
        const state = this.deps.getState();
        const res = state.retireMunicipalBond(payBtn.dataset.bondPayoff);
        this.renderCityHall();
        this.deps.onStateMutated(res.ok ? 'Retired municipal bond early.' : res.reason, 'click');
        return;
      }
      const resBtn = target.closest<HTMLButtonElement>('button[data-reserve-op]');
      if (resBtn?.dataset.reserveOp) {
        const state = this.deps.getState();
        const op = resBtn.dataset.reserveOp;
        // Withdraw takes 100, or whatever is left when the reserve holds less (so it can always be emptied)
        const withdrawAmt = getReserveWithdrawStepAmount(state.getChosenCiv().reserveFundGold);
        const res =
          op === 'deposit' ? state.depositToReserve(100) : state.withdrawFromReserve(withdrawAmt);
        this.renderCityHall();
        this.deps.onStateMutated(
          res.ok
            ? `${op === 'deposit' ? 'Deposited 100🪙 into' : `Withdrew ${withdrawAmt}🪙 (${RESERVE_FUND_WITHDRAWAL_FEE_PCT}% early-withdrawal fee) from`} Sovereign Reserve (Balance: ${Math.round(res.balance)}🪙).`
            : res.reason,
          res.ok ? 'blessing' : 'click'
        );
        return;
      }
      const taxBtn = target.closest<HTMLButtonElement>('button[data-tax-field]');
      if (taxBtn?.dataset.taxField) {
        const field = taxBtn.dataset.taxField as keyof TaxPolicy;
        const delta = Number(taxBtn.dataset.taxDelta ?? 0);
        const state = this.deps.getState();
        const chosen = state.getChosenCiv();
        const cur = normalizeTaxPolicy(chosen.taxPolicy, chosen.taxRate ?? 9);
        const updated = state.setTaxPolicy({ [field]: cur[field] + delta });
        this.renderCityHall();
        this.deps.onStateMutated(
          `Updated tax schedule (R ${updated.residentialTaxPct}% · C ${updated.commercialTaxPct}% · I ${updated.industrialTaxPct}% · LVT ${updated.landValueTaxPct}%).`,
          'click'
        );
      }
    });

    this.cityDialog.addEventListener('click', (e) => {
      const target = e.target as HTMLElement | null;
      if (!target || typeof target.closest !== 'function') return;

      if (this.handleCurationClick(e)) return;

      const eventJump = target.closest<HTMLElement>('[data-event-jump]');
      if (eventJump?.dataset.eventJump) {
        const [ex, ey] = eventJump.dataset.eventJump.split(',').map(Number);
        if (Number.isFinite(ex) && Number.isFinite(ey)) {
          this.cityDialog.close?.();
          this.deps.focusTile({ x: ex, y: ey });
        }
        return;
      }

      // [feat-living-waterfronts] "Host a spectacle" buttons in City Hall > Events
      const spectacleBtn = target.closest<HTMLElement>('[data-spectacle]');
      if (spectacleBtn) {
        const st = this.deps.getState();
        const civ = st.getChosenCiv();
        const res = hostSpectacleFromButton(st, civ.id, spectacleBtn.dataset);
        if (res) {
          st.addChronicle(res.message, res.ok ? 'good' : 'warn', civ.capital ?? undefined);
          this.renderCityEventsSection(st, civ);
          this.renderCityMayorClimateSection(st, civ);
          if (res.ok) this.deps.onStateMutated(res.message, 'blessing');
          else if (this.deps.onUiFeedback) this.deps.onUiFeedback(res.message, 'alert');
          else this.deps.onStateMutated(res.message, 'click');
        }
        return;
      }

      const civicLaunchBtn = target.closest<HTMLElement>('[data-civic-spectacle-launch]');
      if (civicLaunchBtn?.dataset.civicSpectacleLaunch) {
        const st = this.deps.getState();
        const civ = st.getChosenCiv();
        const kind = civicLaunchBtn.dataset.civicSpectacleLaunch as import('../types.ts').CivicSpectacleKind;
        const res = st.launchCivicSpectacle(kind);
        this.renderCityEventsSection(st, civ);
        this.renderCityMayorClimateSection(st, civ);
        if (res.ok) this.deps.onStateMutated(res.message, 'blessing');
        else if (this.deps.onUiFeedback) this.deps.onUiFeedback(res.message, 'alert');
        else this.deps.onStateMutated(res.message, 'click');
        return;
      }

      const civicInvestBtn = target.closest<HTMLElement>('[data-civic-spectacle-invest]');
      if (civicInvestBtn?.dataset.civicSpectacleInvest) {
        const st = this.deps.getState();
        const civ = st.getChosenCiv();
        const mode = civicInvestBtn.dataset.civicSpectacleInvest as 'gold' | 'faith';
        const res = st.investCivicSpectacle(mode);
        this.renderCityEventsSection(st, civ);
        this.renderCityMayorClimateSection(st, civ);
        if (res.ok) this.deps.onStateMutated(res.message, 'blessing');
        else if (this.deps.onUiFeedback) this.deps.onUiFeedback(res.message, 'alert');
        else this.deps.onStateMutated(res.message, 'click');
        return;
      }

      const supplyJump = target.closest<HTMLElement>('[data-supply-jump]');
      if (supplyJump?.dataset.supplyJump) {
        const [jx, jy] = supplyJump.dataset.supplyJump.split(',').map(Number);
        if (Number.isFinite(jx) && Number.isFinite(jy)) {
          this.cityDialog.close?.();
          this.deps.focusTile({ x: jx, y: jy });
        }
        return;
      }

      const resPolicyBtn = target.closest<HTMLButtonElement>('button[data-resource-policy]');
      if (resPolicyBtn?.dataset.resourcePolicy) {
        const [resKind, pol] = resPolicyBtn.dataset.resourcePolicy.split(':') as ['coal' | 'oil', import('../types.ts').ResourceTradePolicy];
        const state = this.deps.getState();
        if (state.setResourceTradePolicy(resKind, pol)) {
          this.renderCityHall();
          this.deps.onStateMutated(`${resKind === 'coal' ? 'Coal' : 'Oil'} trade policy set to ${pol}.`);
        }
        return;
      }

      const importBtn = target.closest<HTMLButtonElement>('button[data-port-import]');
      if (importBtn?.dataset.portImport) {
        const channel = importBtn.dataset.portImport as PortImportChannel;
        const state = this.deps.getState();
        const chosen = state.getChosenCiv();
        const curOn = Boolean(chosen.portImports?.[channel]);
        state.setPortImport(channel, !curOn);
        this.renderCityHall();
        this.deps.onStateMutated(`Port Import ${channel} ${!curOn ? 'enabled' : 'disabled'}.`);
        return;
      }

      const acceptContractBtn = target.closest<HTMLButtonElement>('button[data-accept-contract]');
      if (acceptContractBtn?.dataset.acceptContract) {
        const state = this.deps.getState();
        const chosen = state.getChosenCiv();
        const id = acceptContractBtn.dataset.acceptContract;
        if (acceptExportContract(chosen, id, state.totalTicks, hasExportPort(chosen))) {
          this.renderCityHall();
          this.deps.onStateMutated('Accepted new Export Contract.');
        }
        return;
      }

      const cancelContractBtn = target.closest<HTMLButtonElement>('button[data-cancel-contract]');
      if (cancelContractBtn?.dataset.cancelContract) {
        const state = this.deps.getState();
        const chosen = state.getChosenCiv();
        const goldBefore = chosen.gold;
        if (cancelExportContract(chosen, cancelContractBtn.dataset.cancelContract)) {
          this.renderCityHall();
          const paid = Math.round(goldBefore - chosen.gold);
          this.deps.onStateMutated(`Cancelled Export Contract.${paid > 0 ? ` You paid ${paid} gold.` : ''}`);
        }
        return;
      }

      const emergBtn = target.closest<HTMLButtonElement>('button[data-emergency-mode]');
      if (emergBtn?.dataset.emergencyMode) {
        const mode = emergBtn.dataset.emergencyMode as EmergencyResponseMode;
        const state = this.deps.getState();
        const chosen = state.getChosenCiv();
        if (state.setEmergencyResponseMode(mode, chosen.id)) {
          this.renderCityHall();
          this.deps.onStateMutated(
            `Emergency dispatch set to ${EMERGENCY_MODE_DEFS[mode].label}.`,
            mode === 'standby' ? 'click' : 'thunder'
          );
        }
        return;
      }

      const disChoiceBtn = target.closest<HTMLButtonElement>('button[data-disaster-choice]');
      if (disChoiceBtn?.dataset.disasterChoice) {
        const choice = disChoiceBtn.dataset.disasterChoice as DisasterResponseChoice;
        const res = this.deps.getState().chooseDisasterResponse(choice);
        this.renderCityHall();
        this.deps.onStateMutated(res.message, res.ok ? 'thunder' : 'click');
        return;
      }

      const gridBtn = target.closest<HTMLButtonElement>('button[data-grid-priority]');
      if (gridBtn?.dataset.gridPriority) {
        const mode = gridBtn.dataset.gridPriority as GridPriorityMode;
        const state = this.deps.getState();
        const chosen = state.getChosenCiv();
        if (state.setGridPriorityMode(mode, chosen.id)) {
          this.renderCityHall();
          this.deps.onStateMutated(
            `Grid load policy set to ${GRID_PRIORITY_DEFS[mode].label}.`,
            mode === 'emergency_peaking' ? 'thunder' : 'click'
          );
        }
        return;
      }

      const lobbyBtn = target.closest<HTMLButtonElement>('button[data-lobby-faction]');
      if (lobbyBtn?.dataset.lobbyFaction) {
        const fid = lobbyBtn.dataset.lobbyFaction as FactionId;
        const state = this.deps.getState();
        const res = state.lobbyFaction(fid);
        this.renderCityHall();
        this.deps.onStateMutated(res.message, res.ok ? 'blessing' : 'click');
        return;
      }

      const acceptBtn = target.closest<HTMLButtonElement>('button[data-council-deal-accept]');
      if (acceptBtn?.dataset.councilDealAccept) {
        const dealId = acceptBtn.dataset.councilDealAccept as BusinessDealId;
        const state = this.deps.getState();
        if (state.acceptDeal(dealId)) {
          this.renderCityHall();
          this.deps.onStateMutated(
            `Signed "${BUSINESS_DEAL_DEFS[dealId].title}" charter!`,
            'blessing'
          );
        }
        return;
      }

      const cancelBtn = target.closest<HTMLButtonElement>('button[data-council-deal-cancel]');
      if (cancelBtn?.dataset.councilDealCancel) {
        const dealId = cancelBtn.dataset.councilDealCancel as BusinessDealId;
        const state = this.deps.getState();
        if (state.cancelDeal(dealId)) {
          this.renderCityHall();
          this.deps.onStateMutated(
            `Repealed "${BUSINESS_DEAL_DEFS[dealId].title}".`,
            'click'
          );
        }
        return;
      }

      const crisisBtn = target.closest<HTMLButtonElement>('button[data-open-council-crisis]');
      if (crisisBtn) {
        const state = this.deps.getState();
        const pending = state.activeDilemma;
        if (!pending) return;
        if (this.cityDialog.open) this.cityDialog.close('');
        this.openDilemma(pending);
      }
    });

    const toggleHistorySeries = (series: string): void => {
      if (this.visibleHistorySeries.has(series) && this.visibleHistorySeries.size > 1) {
        this.visibleHistorySeries.delete(series);
      } else {
        this.visibleHistorySeries.add(series);
      }
      this.renderCityHall();
      // The chart is rebuilt, so put keyboard focus back on the legend item that was used.
      this.cityHistorySvg.querySelector<SVGElement>(`[data-series="${series}"]`)?.focus();
    };
    this.cityHistorySvg.addEventListener('click', (e) => {
      const txt = (e.target as SVGElement).closest<SVGElement>('[data-series]');
      const s = txt?.getAttribute('data-series');
      if (s) toggleHistorySeries(s);
    });
    this.cityHistorySvg.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter' && e.key !== ' ') return;
      const txt = (e.target as SVGElement).closest<SVGElement>('[data-series]');
      const s = txt?.getAttribute('data-series');
      if (!s) return;
      e.preventDefault();
      toggleHistorySeries(s);
    });

    this.cityHistorySvg.addEventListener('pointermove', (e) => {
      const hover = this.historyHover;
      const samples = this.lastHistorySamples;
      if (!hover || samples.length < 2) return;
      const rect = (this.cityHistorySvg as unknown as Element).getBoundingClientRect();
      const idx = pickHistoryIndex(e.clientX, rect.left, rect.width, samples.length);
      // Only touch the DOM when the pointer moves to a different checkpoint.
      if (idx < 0 || idx === hover.idx) return;
      const pt = samples[idx];
      if (!pt) return;
      hover.idx = idx;
      const x = historyX(idx, samples.length).toFixed(1);
      hover.line?.setAttribute('x1', x);
      hover.line?.setAttribute('x2', x);
      for (const [key, dot] of hover.dots) {
        const ser = hover.series.get(key);
        if (!ser) continue;
        dot.setAttribute('cx', x);
        dot.setAttribute('cy', historyY(ser.vals[idx], ser.max).toFixed(1));
      }
      hover.cursor?.setAttribute('visibility', 'visible');
      const fb = hover.fallback;
      const ago = historyAgoLabel(pt, this.deps.getState().totalTicks);
      this.cityHistoryCaption.textContent = historyHoverText(historyDateLabel(pt), ago, {
        chosenPop: pt.chosenPop,
        gold: pt.gold ?? fb.gold,
        landValue: pt.landValue ?? fb.landValue,
        pollution: pt.pollution ?? fb.pollution,
        traffic: pt.traffic ?? fb.traffic,
        transit: pt.transit ?? fb.transit,
        bondDebt: pt.bondDebt ?? fb.bondDebt,
      });
    });
    this.cityHistorySvg.addEventListener('pointerleave', () => {
      const hover = this.historyHover;
      if (!hover || hover.idx < 0) return;
      hover.idx = -1;
      hover.cursor?.setAttribute('visibility', 'hidden');
      this.cityHistoryCaption.textContent = hover.baseCaption;
    });

    for (const toggle of this.cityDialog.querySelectorAll<HTMLInputElement>('input[data-district-policy]')) {
      toggle.addEventListener('change', () => {
        const pol = toggle.dataset.districtPolicy as keyof DistrictPolicies | undefined;
        const activeId = Number(this.districtSelect.value);
        if (!pol || !activeId) return;
        statePolicyUpdate: {
          const state = this.deps.getState();
          const active = state.toggleDistrictPolicy(activeId, pol);
          this.renderCityHall();
          this.deps.onStateMutated(`District policy ${active ? 'enabled' : 'disabled'}.`, 'click');
          break statePolicyUpdate;
        }
      });
    }

    if (this.dilemmaDialog) {
      this.dilemmaForm?.addEventListener('submit', (event) => {
        const submitter = (event as SubmitEvent).submitter;
        const choiceId =
          submitter?.getAttribute('value') ||
          (submitter instanceof HTMLButtonElement ? submitter.value : '') ||
          this.dilemmaDialog?.returnValue ||
          '';
        const dilemmaId = this.activeDilemmaId;
        if (!dilemmaId) return;
        const state = this.deps.getState();
        if (!choiceId) {
          event.preventDefault?.();
          return;
        }
        const overtaken = this.climateSignBlock(state, dilemmaId, choiceId);
        if (state.resolveCivicDilemma(dilemmaId, choiceId)) {
          this.activeDilemmaId = null;
          this.deps.onStateMutated('Civic dilemma resolved!', 'blessing');
          return;
        }
        // Sign on an offer that war or an embargo overtook: the attempt took it back, so close and say why.
        if (overtaken) {
          this.activeDilemmaId = null;
          if (this.deps.onUiFeedback) this.deps.onUiFeedback(overtaken, 'alert');
          else this.deps.onStateMutated(overtaken, 'click');
          return;
        }
        // A ballot can close an election question while its dialog is open: let it close and say why.
        if (!state.pendingDilemmas.some((d) => d.id === dilemmaId) && /^(campaign_plank|mandate_perk):/.test(dilemmaId)) {
          this.activeDilemmaId = null;
          const msg = 'The ballot has closed, so that choice is no longer open.';
          if (this.deps.onUiFeedback) this.deps.onUiFeedback(msg, 'alert');
          else this.deps.onStateMutated(msg, 'click');
          return;
        }
        if (!state.pendingDilemmas.some((d) => d.id === dilemmaId) && dilemmaId.startsWith('climate_offer:')) {
          this.activeDilemmaId = null;
          const msg = 'That climate offer has lapsed. You can still propose an accord yourself.';
          if (this.deps.onUiFeedback) this.deps.onUiFeedback(msg, 'alert');
          else this.deps.onStateMutated(msg, 'click');
          return;
        }
        event.preventDefault?.();
        const pending = state.pendingDilemmas.find((d) => d.id === dilemmaId) ?? state.activeDilemma;
        if (pending) {
          this.activeDilemmaId = pending.id;
          this.renderDilemmaContent(pending);
          const msg = 'Cannot afford that option right now — treasury or Faith changed. Choose an available decree.';
          if (this.deps.onUiFeedback) this.deps.onUiFeedback(msg, 'alert');
          else this.deps.onStateMutated(msg, 'click');
        } else {
          this.activeDilemmaId = null;
        }
      });

      // "Not now" on a pledge offer: close without answering (the close handler below reopens anything else).
      this.dilemmaChoices?.addEventListener('click', (event) => {
        if (!(event.target as HTMLElement).closest?.('[data-dilemma-later]')) return;
        this.activeDilemmaId = null;
        this.dilemmaDialog?.close('');
      });

      this.dilemmaDialog.addEventListener('close', () => {
        if (!this.dilemmaDialog || this.dilemmaDialog.open) return;
        const choiceId = this.dilemmaDialog.returnValue ?? '';
        const dilemmaId = this.activeDilemmaId;
        this.dilemmaDialog.returnValue = '';
        if (!dilemmaId) return;
        const state = this.deps.getState();
        const overtaken = this.climateSignBlock(state, dilemmaId, choiceId);
        if (choiceId && state.resolveCivicDilemma(dilemmaId, choiceId)) {
          this.activeDilemmaId = null;
          this.deps.onStateMutated('Civic dilemma resolved!', 'blessing');
          return;
        }
        if (overtaken) {
          this.activeDilemmaId = null;
          if (this.deps.onUiFeedback) this.deps.onUiFeedback(overtaken, 'alert');
          else this.deps.onStateMutated(overtaken, 'click');
          return;
        }
        // Still waiting (not only the first in the queue: City Hall can open a pledge queued behind another question).
        const pending = state.activeDilemma?.id === dilemmaId ? state.activeDilemma : state.pendingDilemmas.find((d) => d.id === dilemmaId);
        if (pending) {
          this.renderDilemmaContent(pending);
          this.dilemmaDialog.showModal();
          const msg = 'Council dilemma still requires a decision — options refreshed for current treasury and Faith.';
          if (this.deps.onUiFeedback) this.deps.onUiFeedback(msg, 'alert');
          else this.deps.onStateMutated(msg, 'click');
          return;
        }
        this.activeDilemmaId = null;
      });
    }
  }

  /**
   * Show the pending peace offer (Accept / Refuse). Opened from the news ticker; never pops up by itself.
   * The sim keeps running behind it, so the countdown is refreshed while it is open, and an offer that is settled
   * meanwhile (auto-accepted on expiry, or voided) turns the dialog into a notice instead of a dead Accept / Refuse.
   */
  public openPeaceOffer(): void {
    const dlg = this.peaceDialog;
    const state = this.deps.getState();
    const offer = state.pendingPeaceOffer;
    if (!dlg || !offer || dlg.open || document.querySelector('dialog[open]')) return;
    this.stopPeaceCountdown();
    const offerRef = { id: offer.id, fromCivId: offer.fromCivId };
    const from = state.getCiv(offer.fromCivId);
    const name = esc(from?.name ?? 'The enemy');
    const desc = document.getElementById('peace-desc');
    const terms = document.getElementById('peace-terms');
    const accept = document.getElementById('btn-accept-peace');
    const refuse = document.getElementById('btn-refuse-peace');
    // The dialog is reused: undo a previous "settled" notice.
    if (accept) accept.textContent = 'Accept peace';
    if (refuse) refuse.hidden = false;
    if (desc) {
      desc.innerHTML =
        offer.kind === 'sues'
          ? `<strong>${name}</strong> is losing the war and sues for peace.`
          : `<strong>${name}</strong> and your realm are both worn out. They propose a white peace.`;
    }
    const termsLead =
      (offer.indemnity > 0 ? `Terms: they pay you <strong>${offer.indemnity} 🪙</strong>. ` : 'Terms: no payment either way. ') +
      'A truce follows. If you refuse, the war continues. ';
    const close = (): void => {
      this.stopPeaceCountdown();
      if (dlg.open) dlg.close('');
    };
    /** Replace Accept / Refuse with an honest notice of how the offer was settled. */
    const showSettled = (message: string): void => {
      this.stopPeaceCountdown();
      if (desc) desc.textContent = message;
      if (terms) terms.textContent = '';
      if (refuse) refuse.hidden = true;
      if (accept) {
        accept.textContent = 'OK';
        accept.onclick = close;
      }
      this.deps.onStateMutated(message);
    };
    /** Refresh the countdown, or switch to a notice once the offer is no longer pending. */
    const refresh = (): void => {
      const status = peaceOfferDialogStatus(this.deps.getState(), offerRef);
      const settled = peaceResolvedMessage(status);
      if (settled !== null) {
        showSettled(settled);
      } else if (terms && status.kind === 'pending') {
        const secondsPerTick = this.deps.getSecondsPerTick ? this.deps.getSecondsPerTick() : 1.35;
        terms.innerHTML = termsLead + peaceCountdownText(status.ticksLeft, secondsPerTick);
      }
    };
    /** Accept / Refuse found the offer gone (or void): say what happened rather than closing silently. */
    const explainFailure = (): void => {
      const status = peaceOfferDialogStatus(this.deps.getState(), offerRef);
      showSettled(peaceResolvedMessage(status) ?? 'The peace offer could not be answered.');
    };
    if (accept) {
      accept.onclick = () => {
        if (this.deps.getState().acceptPeaceOffer()) {
          close();
          this.deps.onStateMutated('Peace signed.', 'blessing');
        } else {
          explainFailure();
        }
      };
    }
    if (refuse) {
      refuse.onclick = () => {
        if (this.deps.getState().refusePeaceOffer()) {
          close();
          this.deps.onStateMutated('Peace refused. The war goes on.', 'click');
        } else {
          explainFailure();
        }
      };
    }
    refresh();
    const timer = setInterval(() => {
      if (!dlg.open) {
        if (this.peaceCountdownTimer === timer) this.stopPeaceCountdown();
        return;
      }
      refresh();
    }, 250);
    this.peaceCountdownTimer = timer;
    dlg.addEventListener(
      'close',
      () => {
        if (this.peaceCountdownTimer === timer) this.stopPeaceCountdown();
      },
      { once: true }
    );
    dlg.showModal();
  }

  private stopPeaceCountdown(): void {
    if (this.peaceCountdownTimer !== null) {
      clearInterval(this.peaceCountdownTimer);
      this.peaceCountdownTimer = null;
    }
  }

  public isDilemmaActive(): boolean {
    return Boolean(this.dilemmaDialog?.open || this.activeDilemmaId !== null);
  }

  public resetTransientModals(): void {
    this.activeDilemmaId = null;
    this.stopPeaceCountdown();
    if (this.dilemmaDialog?.open) this.dilemmaDialog.close('');
    if (this.peaceDialog?.open) this.peaceDialog.close('');
  }

  private renderDilemmaContent(dilemma: CivicDilemma): void {
    if (!this.dilemmaTitle || !this.dilemmaDesc || !this.dilemmaChoices) return;
    const crisisPrefix = dilemma.isCrisis
      ? dilemma.severity === 'urgent'
        ? '🚨 URGENT COUNCIL CRISIS · '
        : '⚠️ CITY COUNCIL CRISIS · '
      : dilemma.kind === 'campaign_plank'
        ? '🗳️ ELECTION CAMPAIGN · '
        : dilemma.kind === 'mandate_perk'
          ? '🏛️ MANDATE CHARTER · '
          : '';
    this.dilemmaTitle.textContent = `${crisisPrefix}${dilemma.title}`;
    if (dilemma.isCrisis) {
      const sevLabel = dilemma.severity === 'urgent' ? 'URGENT EMERGENCY' : 'COUNCIL ALERT';
      const sevBg =
        dilemma.severity === 'urgent'
          ? 'rgba(239,68,68,0.22);border:1px solid #f87171;color:#fecaca'
          : 'rgba(245,158,11,0.22);border:1px solid #fbbf24;color:#fde68a';
      const facNote =
        dilemma.factionId && FACTION_DEFS[dilemma.factionId]
          ? ` · ${FACTION_DEFS[dilemma.factionId].icon} ${esc(FACTION_DEFS[dilemma.factionId].name)}`
          : '';
      this.dilemmaDesc.innerHTML = `<span style="display:inline-block;padding:2px 7px;border-radius:999px;font-size:10.5px;font-weight:700;margin-bottom:6px;background:${sevBg}">${sevLabel}${facNote}</span><br />${esc(dilemma.description)}`;
    } else {
      this.dilemmaDesc.textContent = dilemma.description;
    }

    const dState = this.deps.getState();
    const dChosen = dState.getChosenCiv();
    const affordable = dilemma.choices.map((c) =>
      isDilemmaChoiceAffordable(c, dChosen.gold, dState.faith, dState.infiniteMana)
    );
    const firstOk = Math.max(0, affordable.indexOf(true));
    this.dilemmaChoices.innerHTML = dilemma.choices
      .map((c, idx) => {
        const canPay = affordable[idx];
        const costBadges: string[] = [];
        if (c.goldCost && c.goldCost > 0) costBadges.push(`${c.goldCost}🪙`);
        if (c.faithCost && c.faithCost > 0) costBadges.push(`${c.faithCost}⚡`);
        const deltaPills = c.factionDeltas
          ? FACTION_ORDER.filter((fid) => typeof c.factionDeltas?.[fid] === 'number' && c.factionDeltas[fid] !== 0)
              .map((fid) => {
                const delta = c.factionDeltas![fid]!;
                const fdef = FACTION_DEFS[fid];
                const pos = delta > 0;
                const style = pos
                  ? 'background:rgba(34,197,94,0.18);border:1px solid rgba(74,222,128,0.55);color:#bbf7d0;'
                  : 'background:rgba(239,68,68,0.18);border:1px solid rgba(248,113,113,0.55);color:#fecaca;';
                return `<span class="faction-delta-pill" style="display:inline-block;padding:1px 6px;border-radius:999px;font-size:10.5px;font-weight:700;${style}">${pos ? '+' : ''}${delta} ${fdef.icon} ${esc(fdef.shortName)}</span>`;
              })
              .join('')
          : '';
        return `<button type="submit" value="${esc(c.id)}" class="dilemma-choice-btn" ${idx === firstOk ? 'autofocus' : ''}${canPay ? '' : ` disabled aria-disabled="true" title="Can't afford: need ${costBadges.join(' + ')}"`}>
          <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;width:100%;">
            <strong>${esc(c.label)}</strong>
            ${costBadges.length > 0 ? `<span class="insp-k" style="font-weight:700;color:#fde047;">${costBadges.join(' · ')}</span>` : ''}
          </div>
          <span>${esc(c.summary)}</span>
          ${deltaPills ? `<div style="display:flex;flex-wrap:wrap;gap:5px;margin-top:4px;">${deltaPills}</div>` : ''}
        </button>`;
      })
      .join('');
    // A pledge can wait: the offer stays in the queue and the Mayor card button brings it back.
    if (dilemma.kind === 'campaign_plank') {
      this.dilemmaChoices.innerHTML +=
        '<button type="button" class="dilemma-choice-btn" data-dilemma-later="1"><strong>Not now</strong><span>Decide later from the Mayor card in City Hall. The offer closes at the ballot.</span></button>';
    } else if (dilemma.kind === 'climate_offer') {
      this.dilemmaChoices.innerHTML +=
        '<button type="button" class="dilemma-choice-btn" data-dilemma-later="1"><strong>Not now</strong><span>Decide later from its card under Rival Civilizations. The offer lapses if you wait too long.</span></button>';
    }
  }

  /** Why this Sign can no longer sign a rival's offer, asked before the attempt takes the offer back. */
  private climateSignBlock(state: WorldState, dilemmaId: string, choiceId: string): string | null {
    const offer = state.pendingDilemmas.find((d) => d.id === dilemmaId);
    return offer ? climateOfferBlock(state, offer, choiceId) : null;
  }

  public openDilemma(dilemma: CivicDilemma): void {
    if (!this.dilemmaDialog || !this.dilemmaTitle || !this.dilemmaDesc || !this.dilemmaChoices) return;
    if (this.dilemmaDialog.open || this.activeDilemmaId !== null || document.querySelector('dialog[open]')) return;
    // A pledge or climate offer may have waited unopened while the city changed: ask from where it stands now.
    const current = refreshCampaignPledgeOffer(this.deps.getState(), refreshClimateOffer(this.deps.getState(), dilemma));
    if (!current) {
      const msg = 'Your city already does everything those pledges asked, so there is nothing to promise right now.';
      if (this.deps.onUiFeedback) this.deps.onUiFeedback(msg, 'click');
      else this.deps.onStateMutated(msg, 'click');
      return;
    }
    dilemma = current;
    this.activeDilemmaId = dilemma.id;
    this.renderDilemmaContent(dilemma);
    this.dilemmaDialog.returnValue = '';
    this.dilemmaDialog.showModal();
  }

  public openPantheon(focusSectionId?: string): void {
    this.renderPantheon();
    if (!this.pantheonDialog.open) this.pantheonDialog.showModal();
    if (focusSectionId) {
      document.getElementById(focusSectionId)?.scrollIntoView({ block: 'start' });
    }
  }

  /** Close City Hall and arm the District+ brush so the player can paint the active district on the map. */
  private startPaintingDistrict(): void {
    if (this.cityDialog.open) this.cityDialog.close();
    this.deps.selectTool?.('paint_district');
  }

  public selectCityHallTab(
    tab: 'overview' | 'economy' | 'transit' | 'civic' | 'council',
    scrollTargetId?: string
  ): void {
    this.cityTab = tab;
    this.applyCityHallTabVisibility();
    if (scrollTargetId) {
      document.getElementById(scrollTargetId)?.scrollIntoView?.({ behavior: 'smooth', block: 'start' });
    }
  }

  private applyCityHallTabVisibility(): void {
    if (typeof this.cityDialog?.querySelectorAll !== 'function') return;
    const tabs = this.cityDialog.querySelectorAll<HTMLButtonElement>('.city-hall-tab[data-city-tab]');
    for (const btn of tabs) {
      const selected = btn.dataset.cityTab === this.cityTab;
      btn.setAttribute('aria-selected', selected ? 'true' : 'false');
      btn.tabIndex = selected ? 0 : -1;
    }
    const sections = this.cityDialog.querySelectorAll<HTMLElement>('section.modal-section[data-city-section-tab]');
    for (const sec of sections) {
      sec.classList.toggle('city-tab-hidden', sec.dataset?.citySectionTab !== this.cityTab);
    }
  }

  /** Ride: closes City Hall to show the ride, or says on the button itself that there is nothing to ride. */
  private rideLine(lineId: string, btn: HTMLButtonElement): void {
    if (this.deps.onRideLine?.(lineId)) {
      closeTopLayer(this.cityDialog);
      return;
    }
    btn.disabled = true;
    btn.textContent = 'Nothing to ride yet';
  }

  private focusAerialButton(op: string, lineId: string): void {
    const safeId = typeof CSS !== 'undefined' && typeof CSS.escape === 'function' ? CSS.escape(lineId) : lineId.replace(/["\\]/g, '\\$&');
    this.cityTransitBody?.querySelector<HTMLButtonElement>(`[data-aerial-op="${op}"][data-line-id="${safeId}"]`)?.focus();
  }

  public openCityHall(): void {
    this.transitRenamingId = null;
    this.aerialRenamingId = null;
    this.aerialDeletingId = null;
    this.renderCityHall();
    this.applyCityHallTabVisibility();
    if (!this.cityDialog.open) this.cityDialog.showModal();
  }

  /** A station's "Manage line": City Hall on the Transit tab, scrolled to that line's card with the keyboard on it. */
  public openAerialLine(lineId: string): void {
    this.openCityHall();
    this.selectCityHallTab('transit');
    const safeId = typeof CSS !== 'undefined' && typeof CSS.escape === 'function' ? CSS.escape(lineId) : lineId.replace(/["\\]/g, '\\$&');
    const card = this.cityTransitBody?.querySelector<HTMLElement>(`[data-aerial-card="${safeId}"]`);
    card?.scrollIntoView?.({ block: 'center' });
    card?.focus({ preventScroll: true });
  }

  public renderCityHall(): void {
    const state = this.deps.getState();
    const chosen = state.getChosenCiv();
    const econ = computeEconomyBreakdown(state, chosen, getLatestCitySystemsReport(state, chosen.id));
    const attract = computeCityAttractiveness(state, chosen, econ, undefined, undefined, { serviceGaps: true });
    const sys = econ.systems;

    this.cityAppealBadge.textContent = `${attract.tierLabel} · ${attract.score}/100`;
    const moveInPhrase =
      attract.vacancy <= 0
        ? `Housing is currently full (${chosen.population}/${chosen.housingCap}) — add homes to unlock ~+${attract.potentialGrowthIfHoused.toFixed(1)}/tick immigration!`
        : attract.projectedGrowthPerTick >= 0
          ? `Projected Move-In: +${attract.projectedGrowthPerTick.toFixed(1)} citizens/tick into ${attract.vacancy} open beds.`
          : `Population is shrinking (${attract.projectedGrowthPerTick.toFixed(1)}/tick) — address food/health alerts first!`;
    this.cityAppealSummary.textContent = `${moveInPhrase} RCI Demand: Res ${attract.rci.residential}% (${attract.rci.resReason}) · Com ${attract.rci.commercial}% (${attract.rci.comReason}) · Ind ${attract.rci.industrial}% (${attract.rci.indReason}).`;

    this.cityPillarsGrid.innerHTML = attract.pillars
      .map((p) => {
        const pid = `prog-pillar-${p.id}`;
        const fill =
          p.score >= 75
            ? 'linear-gradient(90deg, #22c55e, #fde047)'
            : p.score >= 48
              ? 'linear-gradient(90deg, #38bdf8, #4ade80)'
              : 'linear-gradient(90deg, #f59e0b, #ef4444)';
        return `<div class="meter-card">
          <div class="meter-head">
            <label for="${pid}">${p.icon} ${esc(p.label)}</label>
            <span class="meter-val">${p.score}/100</span>
          </div>
          <progress id="${pid}" class="sys-progress" max="100" value="${p.score}" style="--progress-bar-fill: ${fill}"></progress>
          <p class="city-subhint">${esc(p.summary)}</p>
        </div>`;
      })
      .join('');

    this.cityRecommendationsList.innerHTML = attract.recommendations
      .slice(0, 4)
      .map(
        (rec) => `<li class="growth-rec-item" data-priority="${rec.priority}">
          <div class="growth-rec-copy">
            <span class="growth-rec-title">${rec.icon} ${esc(rec.headline)}</span>
            <span class="growth-rec-sub">${esc(rec.detail)}</span>
          </div>
          ${
            rec.selectAtFocus && rec.focus
              ? `<button
            type="button"
            class="mini-btn advisor-act-btn"
            data-advisor-select="1"
            data-advisor-focus-x="${rec.focus.x}"
            data-advisor-focus-y="${rec.focus.y}"
            title="Jump to (${rec.focus.x}, ${rec.focus.y}) and select building to upgrade"
          >${esc(rec.buttonLabel)}</button>`
              : `<button
            type="button"
            class="mini-btn advisor-act-btn"
            data-suggest-tool="${rec.toolId}"
            title="Close City Hall and select ${esc(TOOL_DEFS[rec.toolId].label)}"
          >${esc(rec.buttonLabel)}</button>`
          }
        </li>`
      )
      .join('');

    this.renderHistoryChart(state, chosen.name, sys.avgLandValue, sys.avgPollution, sys.avgTraffic, sys.transitPct);

    this.progEmployment.value = Math.min(100, sys.employmentPct);
    const jobBalanceTxt =
      attract.openJobs >= 8
        ? `+${attract.openJobs} open jobs`
        : attract.unemployed >= 8
          ? `${attract.unemployed} need work`
          : 'balanced';
    const wf = chosen.workforce ?? sys.workforceTiers;
    const tierSuffix = wf ? ` · ${wf.laborers}L/${wf.artisans}A/${wf.scholarsEngineers}S` : '';
    this.valEmployment.textContent = `${sys.workforce} workers / ${sys.jobsAvailable} jobs (${jobBalanceTxt}${tierSuffix})`;

    this.progSupply.value = Math.min(100, sys.supplyChainPct);
    this.valSupply.textContent = `${Math.round(sys.goodsProduced)}/${sys.goodsDemanded} goods · ${sys.supplyChainPct}% (×${sys.retailMult.toFixed(2)})`;

    this.progPower.value = Math.min(100, sys.poweredPct);
    this.valPower.textContent = `${sys.poweredPct}% grid (${sys.unpoweredBuildings} unpowered)`;

    this.progWater.value = Math.min(100, sys.wateredPct);
    this.valWater.textContent = `${sys.wateredPct}% watered (${sys.unwateredBuildings} dry)`;

    this.progRoads.value = Math.min(100, sys.connectedRoadPct);
    this.valRoads.textContent = `${sys.connectedRoadPct}% linked · ${sys.avgTraffic}% load`;

    this.progLandval.value = Math.min(100, sys.avgLandValue);
    this.valLandval.textContent = `${sys.avgLandValue} LV · ${sys.avgPollution} smog`;

    this.progEducation.value = Math.min(100, sys.educationLevel);
    const eduRep = chosen.educationReport ?? sys.educationReport;
    const hsNote = eduRep && eduRep.highSchoolCount > 0 ? ` · ${eduRep.highSchoolCount} HS` : '';
    const eduSuffix = wf ? ` · ${wf.artisanSharePct}% Art · ${wf.scholarSharePct}% Sch${hsNote}` : hsNote;
    this.valEducation.textContent = `${sys.educationLevel}% Edu (${sys.officeCount} off.${eduSuffix})`;

    this.progTransit.value = Math.min(100, sys.transitPct);
    this.valTransit.textContent = `${sys.transitPct}% Transit · ${sys.servicePct}% Svc`;

    this.renderGridPrioritySection(state, chosen, sys);
    this.renderCityWorkforceSection(state, chosen, sys);
    this.renderCityTourismCurationSection(state, chosen, sys);

    if (this.cityTransitBody) {
      const cStats = chosen.commuteStats ?? state.commuteStatsByCiv.get(chosen.id);
      const civLines = state.transitLines.filter((l) => l.civId === chosen.id);
      const ms = cStats?.modeSplitPct;
      const surgeOn = Boolean(chosen.rushHourSurgeTolls);
      const cordonGold = cStats?.congestionZoneGold ?? 0;
      const expressCount =
        cStats?.expressLineCount ?? civLines.filter((l) => l.schedule === 'rush_express').length;
      const crowdedCount =
        cStats?.overcrowdedLineCount ?? civLines.filter((l) => l.overcrowded).length;
      const surgeBtnHtml = `<button type="button" class="mini-btn" data-transit-op="toggle-surge-tolls" aria-pressed="${surgeOn ? 'true' : 'false'}" title="Scale Toll Booth fees 1.75x in Morning/Evening Rush and 0.85x at Quiet Night">${surgeOn ? '⚡ Surge Tolls: ON (1.75×)' : '🛣️ Surge Tolls: OFF'}</button>`;
      const unreachable = (cStats as { unreachableTrips?: number } | undefined)?.unreachableTrips ?? 0;
      const unreachableHtml =
        unreachable > 0
          ? `<div class="insp-k" style="margin-top:4px;color:#fca5a5;">⚠️ ${unreachable} trip${unreachable === 1 ? '' : 's'} can't reach work</div>`
          : '';
      const bottlenecks = cStats?.topBottlenecks ?? [];
      const bottleneckHtml =
        bottlenecks.length > 0
          ? `<div class="insp-k" style="margin-top:4px;">🚧 Bottlenecks: ${bottlenecks
              .map(
                (b) =>
                  `<button type="button" class="mini-btn" data-focus-x="${b.x}" data-focus-y="${b.y}" title="Jump to this junction">(${b.x},${b.y}) +${Math.round(b.delaySec)}s · v/c ${b.vcRatio.toFixed(2)}</button>`
              )
              .join(' ')}</div>`
          : '';
      const splitHtml = cStats && ms
        ? `<div class="regional-card" style="margin-bottom:8px;">
            <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;">
              <strong>🚦 Mode Split &amp; Network Performance</strong>
              <div style="display:flex;gap:6px;flex-wrap:wrap;">
                ${surgeBtnHtml}
                <button type="button" class="mini-btn" data-transit-op="open-builder" data-line-mode="tour_bus" title="Click Tour Bus stops, Airports, Cruise Piers, Hotels &amp; Sightseeing landmarks to build a Tour Bus loop">🚍 + New Tour Bus</button>
                <button type="button" class="mini-btn" data-transit-op="auto-line">+ Connect Custom Line</button>
              </div>
            </div>
            <div class="insp-k" style="margin-top:4px;">
              Avg Commute: <strong>${formatAvgCommute(cStats)}</strong> · Ridership: <strong>${cStats.transitRidership}</strong> · Farebox: <strong>+${cStats.transitFareGold}🪙 / -${cStats.transitUpkeepGold}🪙 (${cStats.fareboxRecoveryPct}%)</strong> · Tolls: <strong>+${cStats.totalTollGold}🪙${cStats.rushSurgeActive ? ' ⚡' : ''}</strong> · Cordon: <strong>+${cordonGold}🪙</strong> · Express: <strong>${expressCount}</strong> · Overcrowded: <strong>${crowdedCount > 0 ? `⚠️ ${crowdedCount} &gt;90% load` : '0 (&le;90% load)'}</strong>
            </div>
            ${unreachableHtml}${bottleneckHtml}
            <div class="insp-k" style="margin-top:4px;">
              Pavement: <strong>${cStats.avgRoadCondition}%</strong> (${cStats.potholedRoadCount} potholes) · Avg Noise: <strong>${cStats.avgNoise} dB</strong>
            </div>
            <div class="insp-k" style="margin-top:4px;">
              🚶 Walk <strong>${ms.walk}%</strong> · 🚗 Car <strong>${ms.car}%</strong> · 🛣️ Hwy <strong>${ms.highway}%</strong> · 🅿️ P&amp;R <strong>${ms.park_and_ride}%</strong> · 🚌 Bus <strong>${ms.bus}%</strong> · 🚋 Tram <strong>${ms.tram}%</strong> · 🚇 Sub <strong>${ms.subway}%</strong> · 🚆 Rail <strong>${ms.rail}%</strong> · ⛴️ Ferry <strong>${ms.ferry}%</strong>
            </div>
          </div>`
        : `<div class="regional-card" style="margin-bottom:8px;">
            <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;">
              <span class="insp-k">Build Roads, Transit Depots, Tour Bus Hubs, Rail Stations, Tram Stops, or Ferry Terminals to track OD Mode Split.</span>
              <div style="display:flex;gap:6px;flex-wrap:wrap;">
                ${surgeBtnHtml}
                <button type="button" class="mini-btn" data-transit-op="open-builder" data-line-mode="metro" title="Click subway stations on the map to build a custom Metro line">🗺️ + New Metro Line</button>
                <button type="button" class="mini-btn" data-transit-op="open-builder" data-line-mode="rail" title="Click train stations on the map to build a custom Rail line">🚆 + New Rail Line</button>
                <button type="button" class="mini-btn" data-transit-op="open-builder" data-line-mode="tour_bus" title="Click Tour Bus stops, Airports, Cruise Piers, Hotels &amp; Sightseeing landmarks to build a Tour Bus loop">🚍 + New Tour Bus</button>
                <button type="button" class="mini-btn" data-transit-op="auto-line" title="Auto-connect the next unlinked corridor">+ Quick Auto-Link</button>
              </div>
            </div>
          </div>`;
      // Map each stop coordinate to all passenger lines serving it so cards show real Transfer Interchanges
      const linesAtStop = new Map<string, TransitLine[]>();
      for (const cl of civLines) {
        if (cl.serviceKind === 'freight' || cl.mode === 'freight_rail') continue;
        const seen = new Set<string>();
        for (const pt of [cl.from, ...(cl.stops ?? []), cl.to]) {
          const k = `${pt.x},${pt.y}`;
          if (seen.has(k)) continue;
          seen.add(k);
          let arr = linesAtStop.get(k);
          if (!arr) {
            arr = [];
            linesAtStop.set(k, arr);
          }
          arr.push(cl);
        }
      }
      const civAerial = (state.aerialLines ?? []).filter((a) => a.ownerCivId === chosen.id);
      const fleetPlan = computeTransitFleetBalancePlan(civLines);
      const fleetActionById = new Map(fleetPlan.actions.map((a) => [a.lineId, a]));
      const fleetBannerHtml = civLines.length > 0 ? renderTransitBalanceBannerHtml(fleetPlan) : '';
      const linesHtml =
        civLines.length > 0
          ? `<div class="regional-grid" style="max-height:420px;overflow-y:auto;">${civLines
              .map((l) => {
                const fleet = l.fleetSize ?? 1;
                const capLv = Math.max(
                  1,
                  Math.min(MAX_TRANSIT_CAPACITY_LEVEL, Math.round(l.capacityLevel || 1))
                );
                const capCost = transitLineUpgradeCost(l.mode, capLv);
                const capMultPct = Math.round(getTransitCapacityLevelMult(capLv) * 100);
                const capBtnHtml =
                  capLv < MAX_TRANSIT_CAPACITY_LEVEL
                    ? `<button type="button" class="mini-btn" data-transit-op="cap-upgrade" data-line-id="${esc(l.id)}" ${!state.infiniteMana && chosen.gold < capCost ? 'disabled' : ''} title="Upgrade vehicle/consist capacity (${Math.round(getTransitCapacityLevelMult(capLv + 1) * 100)}% cap${capLv + 1 === 4 ? ', -15% headway' : ''})">⬆ Cap Lv ${capLv}->${capLv + 1} (${capCost}🪙)</button>`
                    : `<button type="button" class="mini-btn" disabled title="Maximum automated express capacity reached">✦ Cap Lv ${MAX_TRANSIT_CAPACITY_LEVEL} Max</button>`;
                const fare = l.fareTier ?? 'standard';
                const sched = l.schedule ?? 'all_day';
                const schedLabel = TRANSIT_SCHEDULE_DEFS[sched]?.shortLabel ?? '🕒 All-Day';
                const headway = l.headwayMin ?? 10;
                const hasHubBonus = (l.stationTransferBonus ?? 0) > 0 || Boolean(l.isTransferHub);
                const modeIcon = (l.mode === 'tour_bus' ? '🚍' : TRANSIT_MODE_ICON[l.mode]) ?? '';
                const modeLabel =
                  l.mode === 'tour_bus'
                    ? 'Tour Bus'
                    : l.mode === 'el_rail'
                      ? 'El-Rail'
                      : l.mode === 'freight_rail'
                        ? 'Freight Rail'
                        : l.mode.charAt(0).toUpperCase() + l.mode.slice(1);
                const label = l.name ?? `${modeLabel} (${l.from.x},${l.from.y}→${l.to.x},${l.to.y})`;
                const lineCol = transitLineColor(l);
                const transfers = new Map<string, TransitLine>();
                for (const pt of [l.from, ...(l.stops ?? []), l.to]) {
                  for (const other of linesAtStop.get(`${pt.x},${pt.y}`) ?? []) {
                    if (other.id !== l.id) transfers.set(other.id, other);
                  }
                }
                const transferHtml =
                  transfers.size > 0
                    ? ` · ⇄ ${[...transfers.values()]
                        .slice(0, 3)
                        .map(
                          (o) =>
                            `<span style="display:inline-flex;align-items:center;gap:3px;"><span class="civ-dot" style="background:${transitLineColor(o)};width:7px;height:7px;"></span>${esc(
                              o.name ??
                                (o.mode === 'tour_bus'
                                  ? 'Tour Bus'
                                  : o.mode === 'el_rail'
                                    ? 'El-Rail'
                                    : o.mode === 'freight_rail'
                                      ? 'Freight Rail'
                                      : o.mode.charAt(0).toUpperCase() + o.mode.slice(1))
                            )}</span>`
                        )
                        .join(' ')}`
                    : '';
                // Per-line economics from the traffic solver (trafficSolver.ts): fares in, running cost out.
                const lineNet = (l.fareRevenue ?? 0) - (l.operatingCost ?? 0);
                const lineEconHtml =
                  l.fareRevenue !== undefined || l.operatingCost !== undefined
                    ? ` · <span style="color:${lineNet >= 0 ? '#86efac' : '#fca5a5'}" title="Fares ${(l.fareRevenue ?? 0).toFixed(1)}🪙/t − running cost ${(l.operatingCost ?? 0).toFixed(1)}🪙/t">${lineNet >= 0 ? '+' : ''}${lineNet.toFixed(1)}🪙/t net</span>`
                    : '';
                // A failed routing falls back to the two anchors as the path, so test the real route, not the path length
                const routed =
                  l.mode === 'ferry' ? Boolean(l.path && l.path.length >= 2) : isLineRoutedCached(l, state.tiles);
                const stopCount = countLineStops(l);
                const routeInfo = routed
                  ? `${l.path!.length} tiles · ${stopCount} stops${l.loop ? ' · 🔄 Loop' : ''}`
                  : l.mode === 'ferry'
                    ? 'open water'
                    : '⚠️ not routed: no connected track or road';
                return `<div class="regional-card">
                  <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;flex-wrap:wrap;">
                    <strong><span class="civ-dot" style="background:${lineCol}"></span>${modeIcon} ${esc(label)}${l.loop ? ' 🔄' : ''}</strong>
                    <span class="insp-k">${esc(routeInfo)} · Every ${headway}m · ${l.riders} riders${(l.eventSurgeRiders ?? 0) > 0 ? ` · 🏟️+${l.eventSurgeRiders} surge` : ''} · ${l.peakLoadPct ?? 0}% load${capLv > 1 ? ` · Cap Lv.${capLv} (${capMultPct}%)` : ''}${hasHubBonus ? ' · 🅿️+Hub' : ''}${l.overcrowded ? ' · ⚠️ Crowded' : ''}${lineEconHtml}${transferHtml} ${formatLineFleetBadgeHtml(fleetActionById.get(l.id))}</span>
                  </div>
                  <div style="display:flex;gap:6px;align-items:center;margin-top:6px;flex-wrap:wrap;">
                    <button type="button" class="mini-btn" data-transit-op="ride" data-line-id="${esc(l.id)}" ${
                      routed || l.mode === 'ferry'
                        ? 'title="Follow a vehicle on this line with the camera"'
                        : 'disabled title="Nothing runs on this line yet: it has no connected track or road"'
                    }>🎥 Ride</button>
                    <button type="button" class="mini-btn" data-transit-op="edit-on-map" data-line-id="${esc(l.id)}" title="Edit this line's stops, color &amp; loop directly on the map">🗺️ Edit Route</button>
                    <button type="button" class="mini-btn" data-transit-op="color-cycle" data-line-id="${esc(l.id)}" title="Cycle line color">🎨 Color</button>
                    ${
                      this.transitRenamingId === l.id
                        ? `<input type="text" class="text-input" style="max-width:160px;padding:2px 6px;" data-transit-rename-input="${esc(l.id)}" maxlength="40" value="${esc(l.name ?? '')}" aria-label="New transit line name" />
                           <button type="button" class="mini-btn" data-transit-op="rename-ok" data-line-id="${esc(l.id)}">Save</button>
                           <button type="button" class="mini-btn" data-transit-op="rename-cancel" data-line-id="${esc(l.id)}">Cancel</button>`
                        : `<button type="button" class="mini-btn" data-transit-op="rename" data-line-id="${esc(l.id)}" title="Rename line">✏️</button>`
                    }
                    <button type="button" class="mini-btn" data-transit-op="toggle-loop" data-line-id="${esc(l.id)}" title="Toggle Circle Loop vs End-to-End route">${l.loop ? '🔄 Loop' : '⇄ Line'}</button>
                    <button type="button" class="mini-btn" data-transit-op="fleet-down" data-line-id="${esc(l.id)}" title="Decrease fleet">− Fleet</button>
                    <span class="insp-k"><strong>${fleet}</strong>/${MAX_TRANSIT_FLEET} veh</span>
                    <button type="button" class="mini-btn" data-transit-op="fleet-up" data-line-id="${esc(l.id)}" title="Increase fleet (up to ${MAX_TRANSIT_FLEET})">+ Fleet</button>
                    ${capBtnHtml}
                    <button type="button" class="mini-btn" data-transit-op="schedule-cycle" data-line-id="${esc(l.id)}" title="Cycle line schedule">${esc(schedLabel)}</button>
                    <button type="button" class="mini-btn" data-transit-op="fare-cycle" data-line-id="${esc(l.id)}" title="Cycle fare tier">Fare: ${esc(fare.charAt(0).toUpperCase() + fare.slice(1))}</button>
                    <button type="button" class="mini-btn" data-transit-op="delete" data-line-id="${esc(l.id)}" title="Delete line">✕</button>
                  </div>
                  ${renderStopEditorHtml(l, state.tiles)}
                </div>`;
              })
              .join('')}</div>`
          : civAerial.length > 0
            ? '<p class="city-subhint">No bus, tram, rail or ferry lines yet. Your aerial lines are below.</p>'
            : '<p class="city-subhint">No active transit lines for this realm yet.</p>';
      const aerialHtml =
        civAerial.length > 0
          ? `<div class="regional-card" style="margin-top:8px;">
              <strong>🚡 Aerial Gondolas, Cable Cars &amp; Funiculars (${civAerial.length})</strong>
              <div style="display:grid;gap:6px;margin-top:6px;">
                ${civAerial
                  .map((al) => {
                    const spec = AERIAL_MODE_SPECS[al.kind] ?? AERIAL_MODE_SPECS.gondola;
                    const icon = al.kind === 'funicular' ? '🚞' : al.kind === 'cable_car' ? '🚠' : '🚡';
                    const capLv = Math.max(1, Math.min(MAX_TRANSIT_CAPACITY_LEVEL, Math.round(al.capacityLevel ?? 1)));
                    const capCost = transitLineUpgradeCost('gondola', capLv);
                    const capMultPct = Math.round(getTransitCapacityLevelMult(capLv) * 100);
                    const fare = al.fareTier ?? 'standard';
                    const safeColor = /^#[0-9a-fA-F]{6}$/.test(al.color ?? '') ? al.color! : '#ea580c';
                    const tFrom = state.tiles[al.from.y]?.[al.from.x];
                    const tTo = state.tiles[al.to.y]?.[al.to.x];
                    const isBuilding = (tFrom?.buildProgress ?? 100) < 80 || (tTo?.buildProgress ?? 100) < 80;
                    const isUnpowered = !isBuilding && (tFrom?.powered === false || tTo?.powered === false);
                    const termBadge = isBuilding
                      ? ' · <strong style="color:#fbbf24;">🚧 Building</strong>'
                      : isUnpowered
                        ? ' · <strong style="color:#f87171;">⚠️ Unpowered</strong>'
                        : '';
                    const netGold = (al.fareRevenue ?? 0) - (al.operatingCost ?? 0);
                    const netStr = `${netGold >= 0 ? '+' : ''}${netGold.toFixed(1)}🪙`;
                    const windBadge = al.windHold ? ' · <strong style="color:#d97706;">⚠️ Wind Hold (Storm Pause)</strong>' : '';
                    const destNames =
                      al.destinationNames && al.destinationNames.length > 0
                        ? ` · 🎯 ${esc(al.destinationNames.join(', '))}`
                        : '';
                    const cabinStep = al.kind === 'gondola' ? 2 : 1;
                    const cabinsCur = al.cabins ?? spec.minCabins;
                    const downDis = cabinsCur <= spec.minCabins;
                    const nextAddStep = Math.min(spec.maxCabins, cabinsCur + cabinStep) - cabinsCur;
                    const addCost = state.aerialCabinCost(al, cabinsCur + nextAddStep);
                    const addPrice = addCost > 0 ? `${addCost}🪙` : state.infiniteMana ? 'free' : 'free, already paid for';
                    const upDis = cabinsCur >= spec.maxCabins || (!state.infiniteMana && chosen.gold < addCost);
                    const capDis = !state.infiniteMana && chosen.gold < capCost;
                    const capBtn =
                      capLv < MAX_TRANSIT_CAPACITY_LEVEL
                        ? `<button type="button" class="mini-btn" data-aerial-op="cap-upgrade" data-line-id="${esc(al.id)}" ${capDis ? 'disabled' : ''} title="Upgrade cabin haul capacity (${capCost}🪙)">⬆️ Cap Lv.${capLv + 1} (${capCost}🪙)</button>`
                        : `<span class="insp-k">★ Max Cap</span>`;
                    return `<div class="regional-card aerial-line-card" data-aerial-card="${esc(al.id)}" tabindex="-1" style="padding:6px 8px;">
                      <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;flex-wrap:wrap;">
                        <strong><span class="civ-dot" style="background:${safeColor}"></span>${icon} ${esc(al.name || spec.label)}</strong>
                        <span class="insp-k">${esc(spec.label)} (${al.from.x},${al.from.y}) → (${al.to.x},${al.to.y}) · Every ${al.headwayMin ?? 0}m · ${al.riders ?? 0} riders · ${al.dailyTourists ?? 0} tourists · ${al.peakLoadPct ?? 0}% load · Net ${netStr}${al.overcrowded ? ' · ⚠️ Crowded' : ''}${termBadge}${windBadge}${destNames}</span>
                      </div>
                      <div style="display:flex;gap:6px;align-items:center;margin-top:6px;flex-wrap:wrap;">
                        <button type="button" class="mini-btn" data-focus-x="${al.from.x}" data-focus-y="${al.from.y}" title="Center camera on aerial terminal">📍</button>
                        <button type="button" class="mini-btn" data-aerial-op="ride" data-line-id="${esc(al.id)}" ${
                          isBuilding
                            ? 'disabled title="You can ride this line once both stations are finished"'
                            : isUnpowered
                              ? 'disabled title="The line has no power: connect both stations to electricity to ride it"'
                              : 'title="Follow a cabin on this line with the camera"'
                        }>🎥 Ride</button>
                        <button type="button" class="mini-btn" data-aerial-op="color-cycle" data-line-id="${esc(al.id)}" title="Cycle cable color">🎨 Color</button>
                        ${
                          this.aerialRenamingId === al.id
                            ? `<input type="text" class="text-input" style="max-width:150px;padding:2px 6px;" data-aerial-rename-input="${esc(al.id)}" maxlength="40" value="${esc(al.name ?? '')}" aria-label="New aerial line name" />
                               <button type="button" class="mini-btn" data-aerial-op="rename-ok" data-line-id="${esc(al.id)}">Save</button>
                               <button type="button" class="mini-btn" data-aerial-op="rename-cancel" data-line-id="${esc(al.id)}">Cancel</button>`
                            : `<button type="button" class="mini-btn" data-aerial-op="rename" data-line-id="${esc(al.id)}" title="Rename line">✏️</button>`
                        }
                        <button type="button" class="mini-btn" data-aerial-op="cabins-down" data-line-id="${esc(al.id)}" ${downDis ? 'disabled' : ''} title="Decrease cabins">− Cabins</button>
                        <span class="insp-k"><strong>${al.cabins}</strong>/${spec.maxCabins} (${capMultPct}%)</span>
                        <button type="button" class="mini-btn" data-aerial-op="cabins-up" data-line-id="${esc(al.id)}" ${upDis ? 'disabled' : ''} title="Add cabin${nextAddStep > 1 ? 's' : ''} (+${nextAddStep} · ${addPrice})">+ Cabins</button>
                        ${capBtn}
                        <button type="button" class="mini-btn" data-aerial-op="fare-cycle" data-line-id="${esc(al.id)}" title="Cycle fare tier">Fare: ${esc(fare.charAt(0).toUpperCase() + fare.slice(1))}</button>
                        ${
                          this.aerialDeletingId === al.id
                            ? `<span class="insp-k">Remove this line? No money is refunded.</span>
                               <button type="button" class="mini-btn" data-aerial-op="delete-keep" data-line-id="${esc(al.id)}" title="Take down the cable; both stations stay for a new line">Keep stations</button>
                               <button type="button" class="mini-btn" data-aerial-op="delete-all" data-line-id="${esc(al.id)}" title="Also demolish the stations no other line uses">Remove stations too</button>
                               <button type="button" class="mini-btn" data-aerial-op="delete-cancel" data-line-id="${esc(al.id)}">Cancel</button>`
                            : `<button type="button" class="mini-btn" data-aerial-op="delete" data-line-id="${esc(al.id)}" title="Remove aerial line">✕</button>`
                        }
                      </div>
                    </div>`;
                  })
                  .join('')}
              </div>
            </div>`
          : '';
      this.cityTransitBody.innerHTML = `${splitHtml}${fleetBannerHtml}${linesHtml}${aerialHtml}`;
    }

    // [feat-budget-emergency]
    renderBudgetPanel(this.cityBudgetBody, state, this.cityLoansFold);
    // [/feat-budget-emergency]

    if (this.cityFinanceBody) {
      const rating = chosen.creditRating ?? computeCreditRating(chosen, sys);
      const bonds = chosen.bonds ?? [];
      const debt = getTotalBondDebt(chosen);
      const macro = state.macroCycle ?? createInitialMacroCycle();
      const macroDef = MACRO_CYCLE_DEFS[macro.current];
      const nextMacroDef = MACRO_CYCLE_DEFS[macro.nextForecast];
      const taxPol = normalizeTaxPolicy(chosen.taxPolicy, chosen.taxRate ?? 9);
      const reserveBal = Math.round(chosen.reserveFundGold ?? 0);
      const issueBtns = (['civic', 'infrastructure', 'megaproject'] as const)
        .map((tier) => {
          const def = BOND_TIERS[tier];
          const effRate = getEffectiveBondInterestPct(state, chosen, tier, sys);
          const disabled = rating === 'Junk' || bonds.length >= 3;
          // [review-fix] preview before the click: the rating the city would have after this loan (same rule as the real issue)
          const after = disabled ? null : ratingAfterBondTier(state, chosen, sys, tier);
          const cls = after === null ? '' : after === 'Junk' ? ' bond-preview--bad' : ratingDrops(rating, after) ? ' bond-preview--drop' : '';
          const previewTxt = after === null ? '' : ratingAfterText(rating, after);
          return `<button type="button" class="secondary-btn bond-btn" data-bond-issue="${tier}" ${disabled ? 'disabled' : ''} title="${esc(previewTxt)}"><span class="bond-btn-main">🏦 +${def.principal}🪙 (${effRate}% interest over ${esc(describeCalendarSpan(def.totalTicks, state.paceYearTicks))})</span>${previewTxt ? `<span class="bond-preview${cls}">${esc(previewTxt)}</span>` : ''}</button>`;
        })
        .join('');
      const bondsHtml =
        bonds.length > 0
          ? bonds
              .map((b) => {
                const refi = canRefinanceBond(state, b, chosen, sys);
                const refiBtn = `<button type="button" class="mini-btn" data-bond-refinance="${esc(b.id)}" ${refi.ok ? '' : 'disabled'} title="${esc(refi.ok ? `Refinance to ${refi.newRatePct}% (-${refi.savingsPerTick.toFixed(2)}🪙/t · ${refi.closingFeeGold}🪙 fee)` : (refi.reason ?? 'Unavailable'))}">Refinance${refi.ok ? ` (${refi.newRatePct}%)` : ''}</button>`;
                return `<div class="regional-card" style="margin-top:6px;">
                  <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;">
                    <strong>${esc(b.label)}</strong>
                    <div style="display:flex;gap:6px;">
                      ${refiBtn}
                      <button type="button" class="mini-btn" data-bond-payoff="${esc(b.id)}">Pay Off</button>
                    </div>
                  </div>
                  <div class="insp-k">Principal ${b.principal}🪙 · -${b.paymentPerTick}🪙/t · ${b.remainingTicks}/${b.totalTicks}t remaining (${b.interestRatePct}%)</div>
                  ${
                    (b.arrears ?? 0) > 0
                      ? `<div class="insp-k" style="color:#fca5a5;font-weight:700;">⚠️ Arrears ${Math.round(b.arrears ?? 0)}🪙 overdue · ${b.missedPayments ?? 0} missed payment${(b.missedPayments ?? 0) === 1 ? '' : 's'} (5% late penalty)</div>`
                      : ''
                  }
                </div>`;
              })
              .join('')
          : '<div class="insp-k" style="margin-top:4px;">No active municipal bonds. Treasury debt is 0🪙.</div>';
      // [review-fix] the three sector taxes live in City Budget > Taxes only; this card keeps just the land-value tax
      const mkTaxCtrl = (label: string, field: keyof TaxPolicy, val: number) => `
        <span style="display:inline-flex;align-items:center;gap:4px;margin-right:8px;">
          <span class="insp-k">${esc(label)}: <strong>${val}%</strong></span>
          <button type="button" class="mini-btn" data-tax-field="${field}" data-tax-delta="-1">−</button>
          <button type="button" class="mini-btn" data-tax-field="${field}" data-tax-delta="1">+</button>
        </span>`;
      this.cityFinanceBody.innerHTML = `
        <div class="regional-card" style="margin-bottom:8px;">
          <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px;">
            <strong>${macroDef.icon} Macro Cycle: ${esc(macroDef.label)} (${macro.remainingTicks}t left)</strong>
            <span class="insp-k">Next Forecast: <strong>${nextMacroDef.icon} ${esc(nextMacroDef.label)}</strong></span>
          </div>
          <div class="insp-k" style="margin-top:4px;">${esc(macroDef.summary)}</div>
        </div>
        <div class="regional-card" style="margin-bottom:8px;">
          <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px;">
            <strong>🗺️ Land-Value Tax (LVT)</strong>
            <span class="insp-k">Home, shop and factory tax rates are set under Taxes, above.</span>
          </div>
          <div style="display:flex;flex-wrap:wrap;gap:6px;margin-top:6px;">
            ${mkTaxCtrl('🗺️ LVT', 'landValueTaxPct', taxPol.landValueTaxPct)}
          </div>
        </div>
        <div class="regional-card" style="margin-bottom:8px;">
          <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px;">
            <span>🏛️ Sovereign Rainy-Day Reserve: <strong>${reserveBal}🪙</strong> (+${(RESERVE_FUND_INTEREST_RATE * 100).toFixed(1)}%/t up to +${RESERVE_FUND_MAX_INTEREST_PER_TICK}🪙/t, covers treasury deficits automatically, ${RESERVE_FUND_WITHDRAWAL_FEE_PCT}% fee on withdrawals, boosts Credit Rating)</span>
            <div style="display:flex;gap:6px;">
              <button type="button" class="mini-btn" data-reserve-op="deposit" ${!state.infiniteMana && chosen.gold < 100 ? 'disabled' : ''}>+100🪙 Deposit</button>
              <button type="button" class="mini-btn" data-reserve-op="withdraw" ${(chosen.reserveFundGold ?? 0) <= 0 ? 'disabled' : ''}>−${Math.round(getReserveWithdrawStepAmount(chosen.reserveFundGold))}🪙 Withdraw</button>
            </div>
          </div>
        </div>
        <div class="regional-card">
          <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px;">
            <span>Credit Rating: <strong style="color:${rating === 'AAA' || rating === 'AA' ? '#4ade80' : rating === 'Junk' ? '#ef4444' : '#fbbf24'}">${esc(rating)}</strong> · Debt Owed: <strong>${debt}🪙</strong> (${bonds.length}/3 active)</span>
            <div style="display:flex;gap:6px;flex-wrap:wrap;">${issueBtns}</div>
          </div>
          ${bondsHtml}
        </div>
      `;
    }

    this.renderCityAnnualGazetteSection(state, chosen);
    this.renderCityMilestonesSection(state, chosen);
    this.renderCityMayorClimateSection(state, chosen);
    this.renderCitySocialServicesSection(chosen);
    this.renderCityAchievementsSection();
    this.renderCityHappinessSection(state, chosen);
    this.renderCityEventsSection(state, chosen);
    this.renderCitySupplyChainSection(state, chosen);

    if (this.cityRegionalBody) {
      const seasonMods = getSeasonalModifiers(state.season);
      const nightMods = getNightModifiers(state.dayTime);
      const borders = (state.borderConnections ?? []).filter((b) => b.civId === chosen.id);
      const contracts = (sys.neighborContracts ?? chosen.neighborContracts ?? []).filter((c) => c.active);
      const labor = sys.crossCivLabor ?? state.crossCivLabor;
      const seaport = sys.seaportExport ?? {
        civId: chosen.id,
        seaportCount: 0,
        activeSeaports: 0,
        blockadedSeaports: 0,
        activeCargoShips: 0,
        surplusGoods: 0,
        exportedGoods: 0,
        goldPerTick: 0,
      };
      const ferryLinesCount = sys.ferryLinesCount ?? 0;
      const powerLoadPct = sys.powerLoadPct ?? 0;
      const compMap = computeRegionalCompetition(state);
      const rComp = compMap.get(chosen.id) ?? chosen.regionalCompetition;
      const tourReg = chosen.tourism ?? sys.tourism;
      const migReg = chosen.migration ?? sys.migration;
      const poachTxt = rComp
        ? rComp.poachedWorkersDelta > 0
          ? `+${rComp.poachedWorkersDelta} attracted`
          : rComp.poachedWorkersDelta < 0
            ? `${rComp.poachedWorkersDelta} poached by rivals`
            : 'Balanced (0)'
        : 'Balanced';
      this.cityRegionalBody.innerHTML = `
        <div class="regional-grid">
          <div class="regional-card">
            <strong>⚓ Maritime &amp; Ferry Network</strong>
            <div class="insp-k">Ferry Lines: <strong>${ferryLinesCount}</strong> · Seaports: <strong>${seaport.activeSeaports}/${seaport.seaportCount}</strong>${seaport.blockadedSeaports > 0 ? ` (${seaport.blockadedSeaports} blockaded)` : ''}</div>
            <div class="insp-k">Surplus Goods: <strong>${seaport.surplusGoods}</strong> · Exported: <strong>${seaport.exportedGoods}</strong> (+${seaport.goldPerTick.toFixed(1)}🪙/t · ${seaport.activeCargoShips} ships)</div>
            <div class="insp-k">Grid Load: <strong>${powerLoadPct}%</strong> (${esc(seasonMods.label)} · ${esc(nightMods.label)})</div>
          </div>
          <div class="regional-card">
            <strong>🗺️ Map-Edge Borders (${borders.length}) &amp; Contracts</strong>
            <div class="insp-k">${
              borders.length > 0
                ? borders.slice(0, 4).map((b) => `${esc(b.side)} ${esc(b.kind)} (${b.x},${b.y})`).join(' · ')
                : `Extend a Highway, Rail, or Canal/Sea Lane to the ${MAP_SIZE}×${MAP_SIZE} edge to unlock Neighbor Contracts.`
            }</div>
            <div class="insp-k">${
              contracts.length > 0
                ? contracts
                    .map(
                      (c) =>
                        `${esc(c.kindLabel)} (${esc(c.connectedBy)}, ${c.goldDeltaPerTick >= 0 ? '+' : ''}${c.goldDeltaPerTick.toFixed(1)}🪙/t)`
                    )
                    .join(' · ')
                : 'No active off-map neighbor contracts yet.'
            }</div>
          </div>
          <div class="regional-card">
            <strong>🤝 Cross-Civ Residency &amp; Commuters</strong>
            <div class="insp-k">Abroad: <strong>${labor.residentsWorkingAbroad}</strong> · Foreign Workers In: <strong>${labor.foreignWorkersIn}</strong></div>
            <div class="insp-k">Road: <strong>${labor.roadCommuters}</strong> · Rail: <strong>${labor.railCommuters}</strong> · Ferry: <strong>${labor.ferryCommuters}</strong></div>
            <div class="insp-k">Shared Pool: <strong>${labor.sharedLaborPool}</strong> · Net Wage/Tax: <strong>${labor.netWageTaxGold >= 0 ? '+' : ''}${labor.netWageTaxGold.toFixed(1)}🪙/t</strong></div>
          </div>
          <div class="regional-card">
            <strong>🏆 Regional Competition &amp; Tourism</strong>
            <div class="insp-k">Rank: <strong>#${rComp?.rank ?? 1}</strong> (Score ${rComp?.competitivenessScore ?? 50}) · Trophies: <strong>${chosen.regionalTrophies ?? 0}</strong></div>
            <div class="insp-k">Visitor Share: <strong>${rComp?.tourismSharePct ?? 25}%</strong> · Tourists: <strong>${tourReg?.visitorsTotal ?? 0}</strong> (+${(tourReg?.totalTourismGold ?? 0).toFixed(1)}🪙/t)</div>
            <div class="insp-k">Commuter Poaching: <strong>${esc(poachTxt)}</strong> · Talent Flow: <strong>${(migReg?.netSkilledDelta ?? 0) >= 0 ? '+' : ''}${migReg?.netSkilledDelta ?? 0}</strong></div>
            <div class="insp-k">Competition Net: <strong>${(rComp?.competitionGoldPerTick ?? 0) >= 0 ? '+' : ''}${(rComp?.competitionGoldPerTick ?? 0).toFixed(1)}🪙/t</strong> · Border Smog Sent/Rcvd: <strong>${rComp?.transboundarySmogSent ?? 0} / ${rComp?.transboundarySmogReceived ?? 0}</strong></div>
          </div>
        </div>
      `;
    }

    this.renderCityCouncilSection(state, chosen);


    for (const toggle of this.cityDialog.querySelectorAll<HTMLInputElement>('input[data-ordinance]')) {
      const ordId = toggle.dataset.ordinance as CityOrdinanceId | undefined;
      if (!ordId) continue;
      toggle.checked = Boolean(chosen.ordinances?.[ordId]);
      const locked =
        ordId === 'clean_air' &&
        Boolean(chosen.ordinances?.clean_air) &&
        (chosen.concessionCleanAirLockTicks ?? 0) > 0;
      toggle.disabled = locked;
      toggle.title = locked
        ? `Clean Air Control is locked by coalition concession (${chosen.concessionCleanAirLockTicks} ticks remaining).`
        : '';
    }
    this.applyCityHallTabVisibility();

    const distSummaries = computeDistrictSummaries(state, chosen.id);
    if (distSummaries.length === 0) {
      this.districtSelect.innerHTML = '<option value="0">None yet</option>';
      this.districtSelect.disabled = true;
      this.districtEmpty.hidden = false;
      this.districtEditor.hidden = true;
    } else {
      this.districtSelect.disabled = false;
      this.districtEmpty.hidden = true;
      this.districtEditor.hidden = false;
      const activeDist =
        distSummaries.find((s) => s.district.id === state.activeDistrictId)?.district ??
        distSummaries[0].district;
      state.selectActiveDistrict(activeDist.id);
      this.districtSelect.innerHTML = distSummaries
        .map(
          ({ district, tileCount }) =>
            `<option value="${district.id}" ${district.id === activeDist.id ? 'selected' : ''}>${esc(district.name)} (${tileCount} tiles · ${esc(DISTRICT_SPEC_DEFS[district.specialization].badge)})</option>`
        )
        .join('');
      this.districtNameInput.value = activeDist.name;
      this.districtSpecSelect.value = activeDist.specialization;
      if (this.districtThemeSelect) {
        this.districtThemeSelect.value = activeDist.archTheme ?? 'auto_era';
      }
      const themeDesc = DISTRICT_THEME_DEFS[activeDist.archTheme ?? 'auto_era']?.summary ?? '';
      this.districtSpecHint.textContent = `${DISTRICT_SPEC_DEFS[activeDist.specialization].summary} Theme: ${themeDesc}`;
      for (const toggle of this.cityDialog.querySelectorAll<HTMLInputElement>('input[data-district-policy]')) {
        const pol = toggle.dataset.districtPolicy as keyof DistrictPolicies | undefined;
        if (pol) toggle.checked = Boolean(activeDist.policies?.[pol]);
      }

      let congRow = document.getElementById('city-district-congestion-row');
      if (!congRow) {
        congRow = document.createElement('div');
        congRow.id = 'city-district-congestion-row';
        congRow.className = 'ord-row';
        congRow.style.marginTop = '8px';
        congRow.style.flexWrap = 'wrap';
        congRow.style.gap = '8px';
        this.districtEditor.appendChild(congRow);
      }
      const curCongTier: CongestionPricingTier = activeDist.congestionTier ?? 'off';
      const curCongDef = CONGESTION_TIER_DEFS[curCongTier] ?? CONGESTION_TIER_DEFS.off;
      const tierBtnsHtml = CONGESTION_TIER_ORDER.map((tier) => {
        const def = CONGESTION_TIER_DEFS[tier];
        const active = tier === curCongTier;
        return `<button type="button" class="${active ? 'primary-btn' : 'mini-btn'}" data-congestion-tier="${tier}" aria-pressed="${active ? 'true' : 'false'}">${esc(def.shortLabel)}</button>`;
      }).join('');
      congRow.innerHTML = `
        <div>
          <strong>Congestion Pricing Cordon</strong>
          <div class="city-subhint">${esc(curCongDef.summary)}</div>
        </div>
        <div style="display:flex;gap:6px;flex-wrap:wrap;align-items:center;">${tierBtnsHtml}</div>
      `;

      let neighBox = document.getElementById('city-district-neighborhood-box');
      if (!neighBox && typeof document.createElement === 'function') {
        neighBox = document.createElement('div');
        neighBox.id = 'city-district-neighborhood-box';
        neighBox.style.marginTop = '8px';
        this.districtEditor.appendChild(neighBox);
        neighBox.addEventListener('change', (ev) => {
          const inp = (ev.target as HTMLElement | null)?.closest<HTMLInputElement>('input[data-district-policy-w3]');
          if (!inp?.dataset.districtPolicyW3) return;
          const pol = inp.dataset.districtPolicyW3 as keyof DistrictPolicies;
          const curId = Number(this.districtSelect.value);
          if (!curId) return;
          const st = this.deps.getState();
          st.toggleDistrictPolicy(curId, pol);
          this.renderCityHall();
          this.deps.onStateMutated(`Updated ${DISTRICT_POLICY_DEFS[pol].label}.`, 'click');
        });
      }
      if (neighBox) {
        const neighCiv = chosen.neighborhoodReport ?? evaluateNeighborhoods(state, chosen);
        const distNeigh = neighCiv.districtReports.find((r) => r.districtId === activeDist.id);
        const stLabel = distNeigh ? formatNeighborhoodStatusLabel(distNeigh.status) : 'Balanced Ward';
        const hpChecked = activeDist.policies?.historicPreservation ? 'checked' : '';
        const izChecked = activeDist.policies?.inclusionaryZoning ? 'checked' : '';
        const rsChecked = activeDist.policies?.rentStabilization ? 'checked' : '';
        const canAffordRenew = state.infiniteMana || chosen.gold >= DISTRICT_RENEWAL_GRANT_GOLD_COST;
        const demoBox = chosen.demographics ?? sys.demographics;
        const distCohort = demoBox?.districtCohorts?.find((dc) => dc.districtId === activeDist.id);
        const cohortBoxHtml = distCohort
          ? `<div class="insp-k" style="margin-top:3px;">Cohorts: <strong>Avg ${distCohort.avgCohortAgeYears}y</strong> · ${distCohort.seniorSharePct}% Seniors (Care ×${distCohort.seniorCareDemandFactor.toFixed(2)} · School ×${distCohort.schoolDemandFactor.toFixed(2)}) · 🏥${distCohort.hospitalAccessPct}% 🌳${distCohort.parkAccessPct}% 🚌${distCohort.transitAccessPct}%</div>`
          : '';
        const traitPillsHtml =
          (distNeigh?.emergentTraits?.length ?? 0) > 0
            ? `<div style="display:flex;flex-wrap:wrap;gap:6px;margin-top:5px;">
                ${distNeigh!.emergentTraits!
                  .map(
                    (tr) =>
                      `<span class="growth-chip" data-tone="good" title="${esc(tr.proSummary)} | Trade-off: ${esc(tr.conSummary)}" style="padding:2px 7px;font-size:11px;">${esc(tr.icon)} <strong>${esc(tr.label)}</strong> (${tr.strength}) — <span style="opacity:0.88">${esc(tr.proSummary)} · <em>${esc(tr.conSummary)}</em></span></span>`
                  )
                  .join('')}
              </div>`
            : `<div class="insp-k" style="margin-top:4px;">Emergent Traits: None yet (grow historic clusters, tech campuses, port quays, or waterfront resorts).</div>`;
        const housingPressure = distNeigh?.housingPressurePct ?? 0;
        const commuterDemand = distNeigh?.commuterDemandMult ?? 1;
        neighBox.innerHTML = `
          <div class="regional-card">
            <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;">
              <strong>🏘️ Neighborhood: ${esc(stLabel)}</strong>
              <button type="button" class="mini-btn" data-district-renewal="1" ${canAffordRenew ? '' : 'disabled'}>✨ Renewal Grant (${DISTRICT_RENEWAL_GRANT_GOLD_COST}🪙)</button>
            </div>
            <div class="insp-k" style="margin-top:4px;">
              Heritage: <strong>${distNeigh?.heritageScore ?? 0}/100</strong> (${distNeigh?.historicLotCount ?? 0} historic · ×${(distNeigh?.tourismHeritageMult ?? 1).toFixed(2)} tourism) · Affordability: <strong>${distNeigh?.affordabilityPct ?? 75}%</strong> (×${(distNeigh?.laborStaffingMult ?? 1).toFixed(2)} labor) · Blight: <strong>${distNeigh?.blightPct ?? 0}%</strong>
            </div>
            <div class="insp-k" style="margin-top:3px;">
              Housing Pressure: <strong style="color:${housingPressure >= 65 ? '#f87171' : housingPressure >= 40 ? '#fbbf24' : '#4ade80'}">${housingPressure}%</strong> · Commuter Demand: <strong>×${commuterDemand.toFixed(2)}</strong>
              ${housingPressure >= 60 ? ' · Tip: enable Rent Stabilization / Inclusionary Zoning here, turn a warehouse or workshop into lofts with Adapt Old Building (Age II+), or add a Homeless Shelter nearby.' : ''}
            </div>
            ${traitPillsHtml}
            ${cohortBoxHtml}
            <div style="display:flex;gap:14px;flex-wrap:wrap;margin-top:6px;">
              <label class="insp-k" style="display:inline-flex;align-items:center;gap:5px;cursor:pointer;">
                <input type="checkbox" data-district-policy-w3="historicPreservation" ${hpChecked} />
                <span>🏛️ Historic Preservation</span>
              </label>
              <label class="insp-k" style="display:inline-flex;align-items:center;gap:5px;cursor:pointer;">
                <input type="checkbox" data-district-policy-w3="inclusionaryZoning" ${izChecked} />
                <span>🏘️ Inclusionary Zoning (+28 Affordability, −8% Tax)</span>
              </label>
              <label class="insp-k" style="display:inline-flex;align-items:center;gap:5px;cursor:pointer;">
                <input type="checkbox" data-district-policy-w3="rentStabilization" ${rsChecked} />
                <span>🛡️ Rent Stabilization (-26 Pressure, +22 Affordability, −6% Tax)</span>
              </label>
            </div>
          </div>
        `;
      }
    }

    this.citySectorTbody.innerHTML = sys.sectors
      .map(
        (row) => `<tr>
          <th scope="row">${esc(row.sector)}</th>
          <td>${row.structures}</td>
          <td>${esc(row.jobsOrCap)}</td>
          <td>${esc(row.utilityPct)}</td>
          <td>${esc(row.efficiency)}</td>
        </tr>`
      )
      .join('');
  }

  private handleCurationClick = (e: Event): boolean => {
    if (this.handledCurationEvents.has(e)) return false;
    const target = e.target as HTMLElement | null;
    if (!target || typeof target.closest !== 'function') return false;

    const autoBtn = target.closest<HTMLButtonElement>('button[data-curation-auto]');
    if (autoBtn) {
      this.handledCurationEvents.add(e);
      const state = this.deps.getState();
      const chosen = state.getChosenCiv();
      const placed = state.autoCurateArtifacts(chosen.id);
      this.renderCityHall();
      this.deps.onStateMutated(
        placed > 0
          ? `Auto-curated ${placed} artifact(s) into Museums & Cathedrals.`
          : 'No unslotted artifacts could be placed (need open Museum/Cathedral slots).',
        placed > 0 ? 'blessing' : 'click'
      );
      return true;
    }

    const slotBtn = target.closest<HTMLButtonElement>('button[data-curation-slot]');
    if (slotBtn) {
      this.handledCurationEvents.add(e);
      const artId = slotBtn.dataset?.curationSlot;
      const rawX = slotBtn.dataset?.slotX;
      const rawY = slotBtn.dataset?.slotY;
      const sx = rawX !== undefined && rawX !== null && String(rawX).trim() !== '' ? Number(rawX) : Number.NaN;
      const sy = rawY !== undefined && rawY !== null && String(rawY).trim() !== '' ? Number(rawY) : Number.NaN;
      if (artId && Number.isInteger(sx) && Number.isInteger(sy)) {
        const state = this.deps.getState();
        const chosen = state.getChosenCiv();
        if (state.slotArtifact(chosen.id, artId, sx, sy)) {
          this.renderCityHall();
          this.deps.onStateMutated('Artifact curated for exhibition.', 'blessing');
        }
      }
      return true;
    }

    const unslotBtn = target.closest<HTMLButtonElement>('button[data-curation-unslot]');
    if (unslotBtn) {
      this.handledCurationEvents.add(e);
      const artId = unslotBtn.dataset?.curationUnslot;
      if (artId) {
        const state = this.deps.getState();
        const chosen = state.getChosenCiv();
        if (state.unslotArtifact(chosen.id, artId)) {
          this.renderCityHall();
          this.deps.onStateMutated('Artifact returned to vault.', 'click');
        }
      }
      return true;
    }

    const tourBuilderBtn = target.closest<HTMLButtonElement>('button[data-open-tour-bus-builder]');
    if (tourBuilderBtn) {
      this.handledCurationEvents.add(e);
      closeTopLayer(this.cityDialog);
      this.deps.onOpenLineBuilder?.({ mode: 'tour_bus', editLineId: null });
      return true;
    }

    const focusBtn = target.closest<HTMLButtonElement>('button[data-curation-focus-x]');
    if (focusBtn) {
      this.handledCurationEvents.add(e);
      const fx = Number(focusBtn.dataset?.curationFocusX);
      const fy = Number(focusBtn.dataset?.curationFocusY);
      if (Number.isInteger(fx) && Number.isInteger(fy)) {
        this.cityDialog?.close?.();
        this.deps.focusTile({ x: fx, y: fy });
      }
      return true;
    }

    return false;
  };

  private renderCityWorkforceSection(
    state: WorldState,
    chosen = state.getChosenCiv(),
    sys?: CitySystemsReport
  ): void {
    let body = (this.cityWorkforceBody ?? document.getElementById('city-workforce-body')) as HTMLElement | null;
    if (!body && typeof document.createElement === 'function') {
      const section = document.createElement('section');
      section.id = 'city-workforce-section';
      section.className = 'modal-section';
      if (section.dataset) section.dataset.citySectionTab = 'economy';
      const inner = document.createElement('div');
      inner.id = 'city-workforce-body';
      if (typeof section.appendChild === 'function') {
        section.appendChild(inner);
        body = inner;
      } else {
        section.id = 'city-workforce-body';
        body = section;
      }
      const gridSection = document.getElementById('city-grid-priority-section');
      const transitSection = document.getElementById('city-transit-section');
      if (gridSection?.parentElement) {
        gridSection.parentElement.insertBefore(section, gridSection);
      } else if (transitSection?.parentElement) {
        transitSection.parentElement.insertBefore(section, transitSection);
      } else {
        const dlgBody =
          typeof this.cityDialog?.querySelector === 'function'
            ? this.cityDialog.querySelector('.dialog-body')
            : null;
        (dlgBody ?? this.cityDialog)?.appendChild?.(section);
      }
    }
    if (!body) return;
    this.cityWorkforceBody = body;

    const wf = chosen.workforce ?? sys?.workforceTiers;
    const demo = chosen.demographics ?? sys?.demographics;
    const mig = chosen.migration ?? sys?.migration;
    const activeBottlenecks = (wf?.staffingBottlenecks ?? []).filter((b) => b.buildingCount > 0);
    const bottlenecksHtml =
      activeBottlenecks.length > 0
        ? activeBottlenecks
            .map(
              (b) =>
                `<div class="insp-k">${esc(formatBottleneckStructureLabel(b.structure))} ×${b.buildingCount}: <strong>${Math.round(b.staffingRatio * 100)}%</strong> (Sch ${b.assignedScholars}/${b.requiredScholars} · Art ${b.assignedArtisans}/${b.requiredArtisans}) ${b.bottlenecked ? '⚠️' : '✅'}</div>`
            )
            .join('')
        : '<div class="insp-k">No high-era complexes built yet (Office Tower, Data Center, Pharma Lab, Electronics Plant, Semiconductor Fab, Mage Tower, Biodome, Spaceport).</div>';

    const distCohortsHtml =
      demo?.districtCohorts && demo.districtCohorts.length > 0
        ? demo.districtCohorts
            .slice(0, 4)
            .map(
              (dc) =>
                `<div class="insp-k">${esc(dc.districtName)}: <strong>${dc.avgCohortAgeYears}y</strong> (${dc.seniorSharePct}% S · Care ×${dc.seniorCareDemandFactor.toFixed(2)} · 🏥${dc.hospitalAccessPct}% 🌳${dc.parkAccessPct}% 🚌${dc.transitAccessPct}%)</div>`
            )
            .join('')
        : '';

    const driversText =
      mig && mig.drivers.length > 0
        ? mig.drivers.map(formatMigrationDriverLabel).join(' · ')
        : 'Balanced civic push/pull';
    const netDelta = mig?.netSkilledDelta ?? 0;
    const edu = chosen.educationReport ?? sys?.educationReport;
    const eduCardHtml = `
        <div class="regional-card">
          <strong>🎓 Education System Ladder</strong>
          <div class="insp-k">Pipeline: <strong>${esc(edu?.ladderLabel ?? 'Unorganized')}</strong> · Literacy <strong>${edu?.literacyIndex ?? sys?.educationLevel ?? 15}%</strong></div>
          <div class="insp-k">Elem: <strong>${edu?.elementaryCount ?? 0}</strong> (${edu?.elementarySeats ?? 0} seats) · HS: <strong>${edu?.highSchoolCount ?? 0}</strong> (${edu?.highSchoolSeats ?? 0} seats) · Higher: <strong>${edu?.higherEdCount ?? 0}</strong> (${edu?.higherEdSeats ?? 0} seats)</div>
          <div class="insp-k">Enrollment: <strong>${edu?.enrollmentPct ?? 0}%</strong> of ${edu?.schoolAgeYouth ?? demo?.youth ?? 0} youth · Grad <strong>${edu?.graduationRatePct ?? 0}%</strong> · 🚌 <strong>${edu?.activeSchoolBuses ?? 0}</strong> buses · Youth Crime <strong>-${edu?.crimeReductionPct ?? 0}%</strong></div>
        </div>`;

    body.innerHTML = `
      <div class="regional-grid">
        <div class="regional-card">
          <strong>🛠️ 3-Tier Workforce Pipeline</strong>
          <div class="insp-k">Laborers: <strong>${wf?.laborers ?? sys?.workforce ?? 0}</strong> · Artisans: <strong>${wf?.artisans ?? 0}/${wf?.artisanCapacity ?? 0}</strong> (${wf?.artisanSharePct ?? 0}%)</div>
          <div class="insp-k">Scholars &amp; Engineers: <strong>${wf?.scholarsEngineers ?? 0}/${wf?.scholarCapacity ?? 0}</strong> (${wf?.scholarSharePct ?? 0}%)</div>
          <div class="insp-k">High-Era Yield Mult: <strong>×${(wf?.highEraStaffingMult ?? 1).toFixed(2)}</strong> (Schools/High Schools/Workshops → Artisans · High Schools/Academies/Universities → Scholars)</div>
        </div>
        <div class="regional-card">
          <strong>⚙️ High-Era Staffing Bottlenecks</strong>
          ${bottlenecksHtml}
        </div>
        <div class="regional-card">
          <strong>🧬 Generational Cohorts &amp; Pensions</strong>
          <div class="insp-k">Youth: <strong>${demo?.youth ?? 0}</strong> (${demo?.youthSharePct ?? 28}%) · Working: <strong>${demo?.workingAge ?? 0}</strong> (${demo?.workingSharePct ?? 60}%) · Seniors: <strong>${demo?.seniors ?? 0}</strong> (${demo?.seniorSharePct ?? 12}%) · Avg <strong>${demo?.avgCohortAgeYears ?? 33}y</strong></div>
          <div class="insp-k">Demand: School <strong>×${(demo?.schoolDemandFactor ?? 1).toFixed(2)}</strong> · Senior Care <strong>×${(demo?.seniorCareDemandFactor ?? 1).toFixed(2)}</strong> (🏥${demo?.hospitalAccessPct ?? 50}% 🌳${demo?.parkAccessPct ?? 50}% 🚌${demo?.transitAccessPct ?? 0}%)</div>
          <div class="insp-k">Pensions: Treasury <strong>-${computeTreasuryPensionDrag(demo).toFixed(1)}🪙/t</strong> · Gross <strong>-${(demo?.pensionCostGold ?? 0).toFixed(1)}🪙/t</strong> (Payroll Net <strong>${(demo?.netPensionBalanceGold ?? 0) >= 0 ? '+' : ''}${(demo?.netPensionBalanceGold ?? 0).toFixed(1)}🪙/t</strong>)</div>
          ${distCohortsHtml}
        </div>
        <div class="regional-card">
          <strong>🧭 Brain Drain &amp; Talent Migration</strong>
          <div class="insp-k">Net Skilled Flow: <strong>${netDelta >= 0 ? '+' : ''}${netDelta}</strong> (Inflow <strong>+${mig?.talentInflow ?? 0}</strong> · Brain Drain <strong>-${mig?.brainDrainOut ?? 0}</strong>)</div>
          <div class="insp-k">Push Score: <strong>${mig?.pushScore ?? 0}</strong> · Pull Score: <strong>${mig?.pullScore ?? 0}</strong></div>
          <div class="insp-k">Drivers: ${esc(driversText)}</div>
        </div>
        ${eduCardHtml}
      </div>
    `;
  }

  private renderCityTourismCurationSection(
    state: WorldState,
    chosen = state.getChosenCiv(),
    sys?: CitySystemsReport
  ): void {
    let body = (this.cityTourismBody ?? document.getElementById('city-tourism-curation-body')) as HTMLElement | null;
    if (!body && typeof document.createElement === 'function') {
      const section = document.createElement('section');
      section.id = 'city-tourism-curation-section';
      section.className = 'modal-section';
      if (section.dataset) section.dataset.citySectionTab = 'economy';
      const inner = document.createElement('div');
      inner.id = 'city-tourism-curation-body';
      if (typeof section.appendChild === 'function') {
        section.appendChild(inner);
        body = inner;
      } else {
        section.id = 'city-tourism-curation-body';
        body = section;
      }
      const transitSection = document.getElementById('city-transit-section');
      if (transitSection?.parentElement) {
        transitSection.parentElement.insertBefore(section, transitSection);
      } else {
        const dlgBody =
          typeof this.cityDialog?.querySelector === 'function'
            ? this.cityDialog.querySelector('.dialog-body')
            : null;
        (dlgBody ?? this.cityDialog)?.appendChild?.(section);
      }
    }
    if (!body) return;
    this.cityTourismBody = body;
    if (!this.boundCurationContainers.has(body) && typeof body.addEventListener === 'function') {
      body.addEventListener('click', this.handleCurationClick);
      this.boundCurationContainers.add(body);
    }

    const tour = chosen.tourism ?? sys?.tourism;
    const arch = chosen.archaeology ?? sys?.archaeology;
    const econ = tour?.economy;
    const gw = tour?.arrivalsByGateway ?? { ferry: 0, grandCentral: 0, highway: 0, airdock: 0, airport: 0, cruise: 0 };
    const activeTourBusLines =
      econ?.activeTourBusLines ??
      state.transitLines.filter((l) => l.civId === chosen.id && l.mode === 'tour_bus').length;
    const activeAirports = econ?.activeAirports ?? 0;
    const activeCruiseShips = econ?.activeCruiseShips ?? 0;
    const transitReachMult = econ?.transitReachMult ?? 1;
    const spendQualityMult = econ?.spendQualityMult ?? 1;
    const seasonalMult = econ?.seasonalMult ?? 1;
    const lodgingCapacity = econ?.lodgingCapacity ?? 0;
    const hotelOccupancyPct = Math.round(econ?.hotelOccupancyPct ?? 0);
    const overnightVisitors = econ?.overnightVisitors ?? 0;
    const dayTripVisitors = econ?.dayTripVisitors ?? Math.max(0, (tour?.visitorsTotal ?? 0) - overnightVisitors);
    const lodgingGold = econ?.lodgingGold ?? 0;
    const sightseeingGold = econ?.sightseeingGold ?? tour?.leisureDistrictGold ?? 0;
    const sightseeingVisitors = econ?.sightseeingVisitors ?? 0;
    const themeParkGold = econ?.themeParkGold ?? chosen.themeParkSynergy?.tourismGoldBonus ?? 0;
    const themeParkVisitors = econ?.themeParkVisitors ?? 0;
    const nightlifeGold = econ?.nightlifeGold ?? tour?.nightlifeGold ?? 0;
    const nightlifeVisitors = econ?.nightlifeVisitors ?? 0;
    const retailTourismGold = econ?.retailTourismGold ?? 0;
    const retailBoostPct = Math.round(econ?.retailBoostPct ?? 0);
    const retailVisitors = econ?.retailVisitors ?? 0;
    const tourBusFareGold = econ?.tourBusFareGold ?? 0;
    const upkeepGold = econ?.infrastructureUpkeepGold ?? 0;
    const grossGold = econ?.grossTourismGold ?? tour?.totalTourismGold ?? 0;
    const netGold = econ?.netTourismGold ?? grossGold - upkeepGold;

    const formatVenueLabel = (st: string): string => {
      switch (st) {
        case 'stadium':
          return '🏟️ Stadium';
        case 'opera_house':
          return '🎼 Opera House';
        case 'arena':
          return '🏟️ Indoor Arena';
        case 'amphitheater':
          return '🎭 Amphitheater';
        case 'zoo':
          return '🦁 City Zoo';
        case 'museum':
          return '🏺 City Museum';
        case 'art_museum':
          return '🖼️ Art Gallery';
        case 'natural_history_museum':
          return '🦖 Nat. History';
        case 'theme_park_gate':
          return '🏰 Theme Park';
        default:
          return `🎪 ${st.replace(/_/g, ' ')}`;
      }
    };
    const formatCurationTitle = (st: 'museum' | 'art_museum' | 'natural_history_museum' | 'cathedral'): string => {
      switch (st) {
        case 'cathedral':
          return '⛪ Cathedral';
        case 'art_museum':
          return '🖼️ Art Gallery';
        case 'natural_history_museum':
          return '🦖 Nat. History Museum';
        default:
          return '🏛️ Museum';
      }
    };
    const formatCurationShort = (st: 'museum' | 'art_museum' | 'natural_history_museum' | 'cathedral'): string => {
      switch (st) {
        case 'cathedral':
          return 'Cathedral';
        case 'art_museum':
          return 'Art Gallery';
        case 'natural_history_museum':
          return 'Nat. History';
        default:
          return 'Museum';
      }
    };

    const surges = tour?.activeEventSurges ?? [];
    const surgeLinesHtml =
      surges.length > 0
        ? surges
            .map((v) => {
              const phaseLabel =
                v.phase === 'post_event_surge'
                  ? 'Post-Event Surge'
                  : v.phase === 'event'
                    ? 'Event Live'
                    : 'Idle';
              return `<div class="insp-k">${formatVenueLabel(v.structure)} (${v.x},${v.y}): <strong>${phaseLabel}</strong> (${v.ticksRemaining}t · +${v.roadSurgeLoad}% road · +${v.transitRidershipBoost} transit)</div>`;
            })
            .join('')
        : '<div class="insp-k">No active event surges right now.</div>';

    const artifacts = arch?.artifacts ?? [];
    const artById = new Map(artifacts.map((a) => [a.id, a]));
    const slots = arch?.slots ?? [];
    const openSlots = slots.filter((s) => s.slottedArtifactIds.length < s.capacity);
    const unslotted = artifacts.filter((a) => !a.slottedAt);

    const slotsHtml =
      slots.length > 0
        ? slots
            .map((s) => {
              const title = formatCurationTitle(s.structure);
              const itemsHtml =
                s.slottedArtifactIds.length > 0
                  ? s.slottedArtifactIds
                      .map((id) => {
                        const a = artById.get(id);
                        const label = a ? `${a.name} (${formatArtifactThemeLabel(a.theme)})` : id;
                        return `<div style="display:flex;justify-content:space-between;align-items:center;gap:6px;margin-top:3px;">
                          <span class="insp-k">• ${esc(label)}</span>
                          <button type="button" class="mini-btn" data-curation-unslot="${esc(id)}">Unslot</button>
                        </div>`;
                      })
                      .join('')
                  : '<div class="insp-k">Empty — slot uncovered artifacts below.</div>';
              const setLabel =
                s.setBonusActive && s.activeThemeSet
                  ? `✨ ${formatArtifactThemeLabel(s.activeThemeSet)} Set Bonus (+${s.tourismBonus} Tour · +${s.loreBonus} Lore · +${s.faithBonus} Faith · +${s.lvBonus} LV)`
                  : `Bonus: +${s.tourismBonus} Tour · +${s.loreBonus} Lore · +${s.faithBonus} Faith · +${s.lvBonus} LV`;
              return `<div class="regional-card" style="${s.setBonusActive ? 'border-color:var(--gold);' : ''}">
                <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;">
                  <strong>${title} (${s.x},${s.y})</strong>
                  <span style="display:inline-flex;align-items:center;gap:4px;">
                    <span class="insp-k">${s.slottedArtifactIds.length}/${s.capacity}</span>
                    <button type="button" class="mini-btn" data-curation-focus-x="${s.x}" data-curation-focus-y="${s.y}" title="Focus camera on landmark">🔍</button>
                  </span>
                </div>
                <div class="insp-k">${esc(setLabel)}</div>
                ${itemsHtml}
              </div>`;
            })
            .join('')
        : '<div class="insp-k">Build a City Museum, Art Gallery, Natural History Museum, or Cathedral to exhibit uncovered archaeological relics.</div>';

    const shownUnslotted = unslotted.slice(0, 12);
    const hiddenUnslottedCount = Math.max(0, unslotted.length - shownUnslotted.length);
    const unslottedHtml =
      shownUnslotted.length > 0
        ? shownUnslotted
            .map((a) => {
              const slotBtns =
                openSlots.length > 0
                  ? openSlots
                      .map(
                        (s) =>
                          `<button type="button" class="mini-btn" data-curation-slot="${esc(a.id)}" data-slot-x="${s.x}" data-slot-y="${s.y}">Slot in ${esc(formatCurationShort(s.structure))} (${s.x},${s.y})</button>`
                      )
                      .join('')
                  : '<span class="insp-k">No open slots</span>';
              return `<div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;margin-top:4px;">
                <span class="insp-k">🏺 <strong>${esc(a.name)}</strong> (${esc(formatArtifactThemeLabel(a.theme))} · ${a.source === 'tunnel' ? '🚇 Tunnel' : '🏚️ Ruins'})</span>
                <div style="display:flex;gap:4px;flex-wrap:wrap;">${slotBtns}</div>
              </div>`;
            })
            .join('') +
          (hiddenUnslottedCount > 0
            ? `<div class="insp-k" style="margin-top:4px;">…plus ${hiddenUnslottedCount} more relic(s) in Vault (use ✨ Auto-Curate to slot best matches).</div>`
            : '')
        : artifacts.length > 0
          ? '<div class="insp-k">All discovered artifacts are currently exhibited!</div>'
          : '<div class="insp-k">Excavate ancient ruins or bore tunnels to uncover Relics &amp; Artifacts.</div>';

    body.innerHTML = `
      <div class="tourism-summary-grid">
        <div class="regional-card">
          <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;flex-wrap:wrap;">
            <strong>🧳 Multi-Gateway Visitor Arrivals</strong>
            <button type="button" class="mini-btn" data-open-tour-bus-builder="1" title="Draw a sightseeing Tour Bus loop linking gateways, hotels &amp; attractions">🚍 + Tour Bus Loop</button>
          </div>
          <div class="insp-k">Visitors: <strong>${tour?.visitorsTotal ?? 0}</strong> · Cultural Appeal: <strong>${tour?.culturalAppealScore ?? 0}</strong> · Heritage: <strong>×${(tour?.heritageBoostMult ?? 1).toFixed(2)}</strong></div>
          <div class="insp-k" style="display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:2px 10px;">
            <span>✈️ Airports: <strong>${gw.airport ?? 0}</strong>${activeAirports > 0 ? ` (${activeAirports} active)` : ''}</span>
            <span>🛳️ Cruise Ships: <strong>${gw.cruise ?? 0}</strong>${activeCruiseShips > 0 ? ` (${activeCruiseShips} active)` : ''}</span>
            <span>⛴️ Ferries: <strong>${gw.ferry}</strong></span>
            <span>🚉 Rail: <strong>${gw.grandCentral}</strong></span>
            <span>🛣️ Highways: <strong>${gw.highway}</strong></span>
            <span>🎈 Skyport: <strong>${gw.airdock}</strong></span>
            ${gw.nature ? `<span>🌿 Nature reserves: <strong>${gw.nature}</strong></span>` : ''}
          </div>
          <div class="insp-k">
            🚍 <strong>×${transitReachMult.toFixed(2)} Reach</strong> · <strong>${activeTourBusLines}</strong> Tour Bus Loop${activeTourBusLines === 1 ? '' : 's'} · Spend Quality <strong>×${spendQualityMult.toFixed(2)}</strong> · Season <strong>×${seasonalMult.toFixed(2)}</strong>
          </div>
        </div>
        <div class="regional-card">
          <strong>🏨 Hospitality &amp; Lodging</strong>
          <div class="insp-k">Room Capacity: <strong>${lodgingCapacity}</strong> rooms · Occupancy: <strong>${hotelOccupancyPct}%</strong></div>
          <div class="insp-k">Guests: 🛏️ <strong>${overnightVisitors}</strong> Overnight vs. ☀️ <strong>${dayTripVisitors}</strong> Day-Trippers</div>
          <div class="insp-k">Hotel Room Tax: <strong style="color:#86efac;">+${lodgingGold.toFixed(1)}🪙/t</strong></div>
          <div class="insp-k">${lodgingCapacity === 0 ? 'Build a Grand Hotel (2×2) or Beach Resort to keep visitors overnight and boost dining, retail &amp; nightlife spend.' : hotelOccupancyPct >= 85 ? 'High hotel demand! Add Grand Hotels to capture more overnight visitors.' : 'Hotels are welcoming overnight travelers from your gateways.'}</div>
        </div>
        <div class="regional-card">
          <strong>💰 Tourism &amp; Sightseeing Economy P&amp;L</strong>
          <div class="insp-k">🏛️ Sightseeing &amp; Culture: <strong>+${sightseeingGold.toFixed(1)}🪙/t</strong> · ${sightseeingVisitors} visitors</div>
          <div class="insp-k">🎢 Theme Parks &amp; Resorts: <strong>+${themeParkGold.toFixed(1)}🪙/t</strong> · ${themeParkVisitors} visitors</div>
          <div class="insp-k">🌃 Nightlife &amp; Casinos: <strong>+${nightlifeGold.toFixed(1)}🪙/t</strong> · ${nightlifeVisitors} visitors · crime damping <strong>×${(tour?.crimeNightlifeDamping ?? 1).toFixed(2)}</strong></div>
          <div class="insp-k">🛍️ Retail &amp; Dining Spend: <strong>+${retailTourismGold.toFixed(1)}🪙/t</strong> · <strong>+${retailBoostPct}%</strong> retail lift · ${retailVisitors} shoppers</div>
          <div class="insp-k">🏨 Hotels &amp; Lodging: <strong>+${lodgingGold.toFixed(1)}🪙/t</strong> · 🚍 Tour Bus Passes: <strong>+${tourBusFareGold.toFixed(1)}🪙/t</strong></div>
          <div class="insp-k">🛠️ Gateway &amp; Hub Upkeep: <strong style="color:#fca5a5;">−${upkeepGold.toFixed(1)}🪙/t</strong></div>
          <div class="insp-k" style="margin-top:auto;padding-top:6px;border-top:1px solid var(--border-subtle);">
            Net Tourism Economy Profit: <strong style="color:${netGold >= 0 ? '#86efac' : '#fca5a5'};">${netGold >= 0 ? '+' : ''}${netGold.toFixed(1)}🪙/t</strong> (Gross +${grossGold.toFixed(1)}🪙/t)
          </div>
        </div>
        <div class="regional-card">
          <strong>🌙 Leisure, Nightlife &amp; Event Surges</strong>
          <div class="insp-k">Tourism Revenue: <strong>+${(tour?.totalTourismGold ?? 0).toFixed(1)}🪙/t</strong> (Leisure +${(tour?.leisureDistrictGold ?? 0).toFixed(1)} · Nightlife +${(tour?.nightlifeGold ?? 0).toFixed(1)})</div>
          ${chosen.themeParkSynergy && (chosen.themeParkSynergy.attractionsCount > 0 || chosen.themeParkMiniGame) ? `<div class="insp-k">🎢 Theme Park: <strong>${chosen.themeParkSynergy.attractionsCount > 0 ? `Tier ${chosen.themeParkSynergy.tier} (${esc(chosen.themeParkSynergy.tierLabel)})` : 'Mini-Park Ready'}</strong>${chosen.themeParkMiniGame ? ` · <strong>★${chosen.themeParkMiniGame.stars}</strong> (${chosen.themeParkMiniGame.rating}/100)` : ''} · ×${chosen.themeParkSynergy.attendanceMult.toFixed(2)} attendance${chosen.themeParkSynergy.seasonMult !== undefined && Math.abs(chosen.themeParkSynergy.seasonMult - 1) >= 0.005 ? ` (×${chosen.themeParkSynergy.seasonMult.toFixed(2)} ${esc(state.season.toLowerCase())})` : ''} (+${chosen.themeParkSynergy.tourismGoldBonus}🪙/t) <button type="button" class="mini-btn" data-open-theme-park-minigame="1">🎨 Studio</button></div>` : `<div class="insp-k">🎢 Mini-Park Studio: <button type="button" class="mini-btn" data-open-theme-park-minigame="1">🎨 Design Mini Theme Park</button></div>`}
          <div class="insp-k">Nightlife: <strong>${tour?.isNightlifeActive ? '🌙 Active' : '☀️ Daytime'}</strong> · Crime/Blight Damping: <strong>×${(tour?.crimeNightlifeDamping ?? 1).toFixed(2)}</strong></div>
          <div class="insp-k">Event Transit Boost: <strong>+${tour?.eventTransitRidershipBoost ?? 0}</strong> riders · Surge Roads: <strong>${tour?.eventSurgeCongestionTiles ?? 0}</strong></div>
          ${surgeLinesHtml}
        </div>
      </div>
      <div class="regional-card" style="margin-top:8px;">
        <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;">
          <strong>🏺 Archaeology &amp; Museum/Cathedral Curation (${artifacts.length} Relics · ${arch?.activeSetCount ?? 0} Set Bonus(es))</strong>
          <button type="button" class="mini-btn" data-curation-auto="1" ${unslotted.length > 0 && openSlots.length > 0 ? '' : 'disabled'}>✨ Auto-Curate</button>
        </div>
        <div class="insp-k" style="margin-top:3px;">Active Curation Totals: +${arch?.totalTourismBonus ?? 0} Tourism · +${arch?.totalLoreBonus ?? 0} Lore · +${arch?.totalFaithBonus ?? 0} Faith · Supports City Museum, Art Gallery, Natural History Museum &amp; Cathedral</div>
        <div class="regional-grid" style="margin-top:6px;">${slotsHtml}</div>
        <div style="margin-top:6px;">
          <strong class="insp-k">Discovered Vault (${unslotted.length} unslotted):</strong>
          ${unslottedHtml}
        </div>
      </div>
    `;
  }

  private renderGridPrioritySection(
    state: WorldState,
    chosen = state.getChosenCiv(),
    sys?: CitySystemsReport
  ): void {
    let section = document.getElementById('city-grid-priority-section') as HTMLElement | null;
    if (!section && typeof document.createElement === 'function') {
      section = document.createElement('section');
      section.id = 'city-grid-priority-section';
      section.className = 'modal-section';
      if (section.dataset) section.dataset.citySectionTab = 'transit';
      const metersEl =
        typeof this.progPower?.closest === 'function'
          ? this.progPower.closest('.city-meters-grid')
          : null;
      const metersSection =
        metersEl && typeof metersEl.closest === 'function' ? metersEl.closest('section') : null;
      const transitSection = document.getElementById('city-transit-section');
      if (metersSection?.parentElement) {
        metersSection.parentElement.insertBefore(section, metersSection.nextSibling);
      } else if (transitSection?.parentElement) {
        transitSection.parentElement.insertBefore(section, transitSection);
      } else {
        const dlgBody =
          typeof this.cityDialog.querySelector === 'function'
            ? this.cityDialog.querySelector('.dialog-body')
            : null;
        dlgBody?.appendChild(section);
      }
    }
    if (!section) return;

    const seasonMods = getSeasonalModifiers(state.season);
    const nightMods = getNightModifiers(state.dayTime);
    const peak =
      chosen.utilityPeakReport ??
      evaluateUtilityPeakCrises(state, chosen, {
        basePowerCapacity: sys?.powerCapacity ?? 0,
        powerDemand: sys?.powerDemand ?? 1,
        powerPlants: (sys?.powerCapacity ?? 0) > 0 ? 1 : 0,
        powerStageActive: sys?.powerStageActive ?? (chosen.era >= 2 && chosen.population >= 40),
        buildingsTotal: Math.max(1, chosen.cities.length),
      });

    const statusLabel = formatGridStatusLabel(peak.gridStatus);
    const statusColor =
      peak.gridStatus === 'nominal'
        ? '#4ade80'
        : peak.gridStatus === 'peaking_strain'
          ? '#fbbf24'
          : peak.gridStatus === 'rolling_brownouts'
            ? '#fb923c'
            : '#f87171';
    const waterLabel = formatWaterStatusLabel(peak.waterStatus);
    const waterColor =
      peak.waterStatus === 'pressurized'
        ? '#38bdf8'
        : peak.waterStatus === 'summer_drawdown'
          ? '#fbbf24'
          : '#f87171';
    const dayPhaseWord = nightMods.isNight
      ? 'Night'
      : nightMods.nightFactor > 0
        ? 'Dusk/Dawn'
        : 'Day';
    const curDef = GRID_PRIORITY_DEFS[peak.priorityMode];
    const modeBtnsHtml = GRID_PRIORITY_ORDER.map((mode) => {
      const def = GRID_PRIORITY_DEFS[mode];
      const active = mode === peak.priorityMode;
      return `<button type="button" class="${active ? 'primary-btn' : 'mini-btn'}" data-grid-priority="${mode}" aria-pressed="${active ? 'true' : 'false'}" title="${esc(def.summary)}">${esc(def.label)}</button>`;
    }).join('');

    section.innerHTML = `
      <div class="slider-header">
        <h3>⚡ Peak-Load Grid &amp; Seasonal Pressure</h3>
        <span class="tax-output" style="color:${statusColor};">${esc(statusLabel)} · ${peak.powerLoadPct}% Load</span>
      </div>
      <div class="regional-card" style="margin-top:6px;">
        <div class="insp-k">
          Grid Status: <strong style="color:${statusColor};">${esc(statusLabel)}</strong> (${(sys?.powerDemand ?? 0).toFixed(1)} / ${peak.effectivePowerCap.toFixed(1)} MW${peak.brownoutBuildingCount > 0 ? ` · ${peak.brownoutBuildingCount} brownouts` : ''}) · Multipliers: <strong>${esc(state.season)} ×${seasonMods.powerDemandMult.toFixed(2)} · ${dayPhaseWord} ×${nightMods.powerDemandMult.toFixed(2)}</strong>
        </div>
        <div class="insp-k" style="margin-top:4px;">
          Substation Buffer: <strong>+${peak.substationBufferBonusPct}%</strong> (${peak.substationCount} relay${peak.substationCount === 1 ? '' : 's'}) · Water Pressure: <strong style="color:${waterColor};">${esc(waterLabel)}</strong>${peak.lowPressureBuildingCount > 0 ? ` (${peak.lowPressureBuildingCount} bldgs · Water ×${seasonMods.waterDemandMult.toFixed(2)})` : ` (Water ×${seasonMods.waterDemandMult.toFixed(2)})`} · Peaking Fuel: <strong>${peak.peakingFuelCostGold > 0 ? `-${peak.peakingFuelCostGold}🪙/t` : '0🪙/t'}</strong>
        </div>
        <div class="insp-k" style="margin-top:4px;">
          Active Policy: <strong>${esc(curDef.label)}</strong> — Ind Output <strong>${Math.round(peak.industrialOutputMult * 100)}%</strong> · Res Health <strong>${peak.residentialHealthDelta >= 0 ? `+${peak.residentialHealthDelta}` : `${peak.residentialHealthDelta}`}</strong> · ${esc(curDef.summary)}
        </div>
        <div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:8px;">${modeBtnsHtml}</div>
      </div>
      ${gridStorageBarHtml(state, chosen)}
      ${(() => {
        const haz = chosen.hazardReport ?? evaluateHazardResilience(state, chosen);
        const emDef = EMERGENCY_MODE_DEFS[haz.emergencyMode];
        const emBtns = EMERGENCY_MODE_ORDER.map((em) => {
          const d = EMERGENCY_MODE_DEFS[em];
          const isAct = em === haz.emergencyMode;
          return `<button type="button" class="${isAct ? 'primary-btn' : 'mini-btn'}" data-emergency-mode="${em}" aria-pressed="${isAct ? 'true' : 'false'}" title="${esc(d.summary)}">${esc(d.shortLabel)}</button>`;
        }).join('');
        return `<div class="regional-card" style="margin-top:8px;">
          <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;">
            <strong>🌊 Flood Resilience &amp; Emergency Dispatch</strong>
            <span class="insp-k">Flood Shield: <strong>${haz.floodResiliencePct}%</strong> (${haz.seawallProtectedTiles}/${haz.vulnerableLowlandTiles} shore) · Epidemic Risk: <strong>${haz.epidemicRiskPct}%</strong>${haz.substationOutageTicks > 0 ? ` · ⚠️ Fire Outage ${haz.substationOutageTicks}t` : ''}</span>
          </div>
          <div class="insp-k" style="margin-top:4px;">
            Active Dispatch: <strong>${esc(emDef.label)}</strong> (${haz.mobilizationUpkeepGold > 0 ? `-${haz.mobilizationUpkeepGold}🪙/t` : '0🪙/t'}) — ${esc(emDef.summary)}
          </div>
          <div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:8px;">${emBtns}</div>
        </div>
        ${(() => {
          const dis = state.activeDisaster;
          if (!dis || dis.targetCivId !== chosen.id) {
            return `<div class="insp-k" style="margin-top:6px;">🌦️ Weather &amp; Hazard Forecast: Clear — major storms and extremes are forecast before they hit, with response options.</div>`;
          }
          const dDef = DISASTER_DEFS[dis.kind];
          const stageLabel =
            dis.stage === 'warning'
              ? `⚠️ Early Warning (${dis.ticksRemainingInStage}t until impact)`
              : dis.stage === 'impact'
                ? `🚨 Active Impact (${dis.ticksRemainingInStage}t left)`
                : `🛠️ Recovery (${dis.ticksRemainingInStage}t left)`;
          const priorCost = dis.responseCostGold ?? 0;
          const choiceBtns = dDef.choices
            .map((ch) => {
              const selected = dis.chosenResponse === ch.id;
              const netCost = Math.max(0, ch.costGold - priorCost);
              const disabled = dis.stage !== 'warning' || (netCost > chosen.gold && !state.infiniteMana && !selected);
              return `<button type="button" class="${selected ? 'primary-btn' : 'mini-btn'}" data-disaster-choice="${ch.id}" ${disabled ? 'disabled' : ''} title="${esc(ch.proSummary)} | ${esc(ch.conSummary)}">${esc(ch.label)}${ch.costGold > 0 ? ` (${ch.costGold}🪙)` : ' (Free)'}</button>`;
            })
            .join('');
          const chosenOpt = dDef.choices.find((c) => c.id === dis.chosenResponse);
          const surgeInfo = dis.kind === 'hurricane' ? getSeaLevelSurgeProfile(state.seaLevelCm ?? 0) : null;
          return `<div class="regional-card" style="margin-top:8px;border-color:${dis.stage === 'impact' ? '#f87171' : '#fbbf24'};">
            <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;">
              <strong>${dDef.icon} ${esc(dDef.title)} · ${esc(stageLabel)}</strong>
              <span class="insp-k">Center: (${dis.center.x}, ${dis.center.y})${surgeInfo && surgeInfo.surgeMult > 1 ? ` · 🌊 ${esc(surgeInfo.label)}` : ''}</span>
            </div>
            <div class="insp-k" style="margin-top:4px;">${esc(dis.summary ?? dDef.warningHeadline)}</div>
            ${dis.kind === 'hurricane' && dis.stage !== 'recovery' ? `<div class="insp-k" style="margin-top:4px;">🏘️ ${esc(hurricaneExposureText(hurricaneExposure(state, dis)))}</div>` : ''}
            ${
              chosenOpt
                ? `<div class="insp-k" style="margin-top:4px;">Active Plan: <strong>${esc(chosenOpt.label)}</strong> · ✅ ${esc(chosenOpt.proSummary)} · ⚠️ ${esc(chosenOpt.conSummary)}</div>`
                : `<div class="insp-k" style="margin-top:4px;">Select a pre-impact response before landfall (${dis.ticksRemainingInStage}t):</div>`
            }
            <div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:8px;">${choiceBtns}</div>
          </div>`;
        })()}`;
      })()}
    `;
  }

  private formatCharterBuffSummary(buff: {
    goldMult?: number;
    transitBoost?: number;
    pollDelta?: number;
    faithMult?: number;
    healthBonus?: number;
  }): string {
    const parts: string[] = [];
    if (buff.goldMult !== undefined && buff.goldMult !== 1) {
      const pct = Math.round((buff.goldMult - 1) * 100);
      parts.push(`${pct >= 0 ? '+' : ''}${pct}% Gold`);
    }
    if (buff.transitBoost !== undefined && buff.transitBoost !== 0) {
      parts.push(`${buff.transitBoost >= 0 ? '+' : ''}${buff.transitBoost}% Transit`);
    }
    if (buff.pollDelta !== undefined && buff.pollDelta !== 0) {
      parts.push(`${buff.pollDelta >= 0 ? '+' : ''}${buff.pollDelta} Smog`);
    }
    if (buff.faithMult !== undefined && buff.faithMult !== 1) {
      const pct = Math.round((buff.faithMult - 1) * 100);
      parts.push(`${pct >= 0 ? '+' : ''}${pct}% Faith`);
    }
    if (buff.healthBonus !== undefined && buff.healthBonus !== 0) {
      parts.push(`${buff.healthBonus >= 0 ? '+' : ''}${buff.healthBonus} Health`);
    }
    return parts.join(' · ') || 'Civic decree';
  }

  private buildFactionStandingsGridHtml(state: WorldState, buttonAttr: string): string {
    const chosen = state.getChosenCiv();
    const factions = chosen.factions ?? createInitialFactions();
    return `<div class="city-meters-grid" style="margin-top:6px;">
      ${FACTION_ORDER.map((fid) => {
        const def = FACTION_DEFS[fid];
        const st = factions[fid] ?? createInitialFactions()[fid];
        const statusColor =
          st.status === 'exalted'
            ? '#fde047'
            : st.status === 'pleased'
              ? '#4ade80'
              : st.status === 'neutral'
                ? '#94a3b8'
                : st.status === 'angry'
                  ? '#fb923c'
                  : '#f87171';
        const barFill =
          st.status === 'exalted'
            ? 'linear-gradient(90deg, #22c55e, #fde047)'
            : st.status === 'pleased'
              ? 'linear-gradient(90deg, #38bdf8, #4ade80)'
              : st.status === 'neutral'
                ? 'linear-gradient(90deg, #64748b, #38bdf8)'
                : 'linear-gradient(90deg, #f97316, #ef4444)';
        const trendStr = st.trend > 0 ? `+${st.trend}` : st.trend < 0 ? `${st.trend}` : '±0';
        const activeModLine =
          st.status === 'exalted'
            ? `<span style="color:#fde047;font-weight:700;">★ Active Perk: ${esc(def.exaltedPerkSummary)}</span>`
            : st.status === 'revolt'
              ? `<span style="color:#fca5a5;font-weight:700;">⚠️ Revolt Penalty: ${esc(def.revoltPenaltySummary)}</span>`
              : `<span>Exalted (83+): ${esc(def.exaltedPerkSummary)} · Revolt (&lt;25): ${esc(def.revoltPenaltySummary)}</span>`;
        return `<div class="meter-card" data-faction-card="${fid}" style="border-color:${st.status === 'revolt' ? '#ef4444' : st.status === 'exalted' ? '#eab308' : 'var(--border-subtle)'};">
          <div class="meter-head">
            <strong>${def.icon} ${esc(def.name)}</strong>
            <span class="meter-val" style="color:${statusColor};">${formatFactionStatusLabel(st.status)} · ${st.approval}/100 (${trendStr})</span>
          </div>
          <progress class="sys-progress" max="100" value="${st.approval}" style="--progress-bar-fill: ${barFill}"></progress>
          <div class="city-subhint" style="margin-top:4px;">${activeModLine}</div>
          <div class="city-subhint">${esc(st.driverSummary)}</div>
          <div style="margin-top:6px;display:flex;justify-content:flex-end;">
            <button type="button" class="mini-btn" ${buttonAttr}="${fid}">🤝 Lobby · ${esc(def.lobbyLabel)}</button>
          </div>
        </div>`;
      }).join('')}
    </div>`;
  }

  /** Annual Isometropolis Gazette city recap card at the top of City Hall Overview. */
  private renderCityAnnualGazetteSection(state: WorldState, chosen = state.getChosenCiv()): void {
    const section = document.getElementById('city-annual-gazette-section');
    if (!section) return;
    section.innerHTML = renderAnnualGazetteCardHtml(buildAnnualGazetteReport(state, chosen));
    section.hidden = false;
  }

  /** City milestones: what has been earned, and how close the open ones are. */
  private renderCityMilestonesSection(state: WorldState, chosen = state.getChosenCiv()): void {
    const section = document.getElementById('city-milestones-section');
    if (!section) return;
    const moreOpen = Boolean(section.querySelector?.('details.milestone-more[open]'));
    const html = renderMilestonesSection(getMilestoneProgress(state, chosen), moreOpen);
    section.innerHTML = html;
    section.hidden = html === '';
  }

  private renderCityMayorClimateSection(
    state: WorldState,
    chosen: ReturnType<WorldState['getChosenCiv']>
  ): void {
    const section = document.getElementById('city-mayor-climate-section');
    if (!section || !chosen) return;
    const mayor = chosen.mayorReport ?? evaluateMayorApproval(state, chosen, [], false);
    const sea = state.seaLevelReport ?? stepSeaLevelTick(state, false);
    section.hidden = false;

    const perkShort = mayor.mandatePerk ? MANDATE_PERK_DEFS[mayor.mandatePerk].shortLabel : '+10% tax';
    const termLabel =
      mayor.termStatus === 'mandate'
        ? `Mandate (${perkShort})`
        : mayor.termStatus === 'probation'
          ? 'Probation (-5% tax)'
          : 'Serving';
    const statueBtnHtml =
      mayor.statueUnlocked || state.infiniteMana
        ? `<button type="button" class="mini-btn" data-suggest-tool="civ_mayors_statue" style="margin-top:4px;">🗽 Build Mayor's Statue</button>`
        : '';
    const voteCd = chosen.confidenceVoteCooldown ?? 0;
    const voteBtnHtml =
      mayor.termStatus === 'probation'
        ? `<div style="margin-top:6px;display:flex;flex-direction:column;gap:4px;">
            <div class="city-subhint">Coalition Confidence Vote${voteCd > 0 ? ` (Cooldown: ${voteCd} ticks)` : ' (50% threshold to restore Mandate)'}:</div>
            <div style="display:flex;gap:4px;flex-wrap:wrap;">
              ${FACTION_ORDER.map((fid) => {
                const cdef = CONFIDENCE_CONCESSION_DEFS[fid];
                const fdef = FACTION_DEFS[fid];
                const pApp = chosen.factions?.[fid]?.approval ?? 62;
                const cBoost = pApp >= 70 ? 12 : pApp >= 55 ? 8 : 4;
                const cDrag = mayor.challenger ? Math.round(mayor.challenger.strength * 0.4) : 0;
                const estVote = Math.max(5, Math.min(98, Math.round(mayor.approval + cBoost - cDrag)));
                return `<button type="button" class="mini-btn" data-mayor-action="confidence-vote" data-mayor-concession="${fid}" ${voteCd > 0 ? 'disabled' : ''} title="${esc(cdef.summary)}">${fdef.icon} ${esc(cdef.label)} (~${estVote}%)</button>`;
              }).join('')}
            </div>
          </div>`
        : '';
    const charterLocked = (chosen.mayorMandatePerkLockedUntilYear ?? 0) > state.paceYear;
    const mandatePerkHtml =
      mayor.termStatus === 'mandate'
        ? `<div style="margin-top:6px;display:flex;flex-direction:column;gap:4px;">
            <div class="city-subhint">Mandate Perk${charterLocked ? ' (60🪙 charter revision fee mid-term)' : ''}:</div>
            <div style="display:flex;gap:4px;flex-wrap:wrap;">
              ${MANDATE_PERK_ORDER.map((pid) => {
                const pdef = MANDATE_PERK_DEFS[pid];
                const active = (mayor.mandatePerk ?? 'tax_dividend') === pid;
                const revCost = charterLocked && !active ? ' · 60🪙' : '';
                return `<button type="button" class="mini-btn${active ? ' active' : ''}" data-mayor-action="select-perk" data-mayor-perk="${pid}" title="${esc(pdef.summary)}${charterLocked && !active ? ' (Mid-term revision costs 60🪙)' : ''}"${active ? ' aria-pressed="true"' : ''}>${esc(pdef.label)} (${esc(pdef.shortLabel)}${revCost})</button>`;
              }).join('')}
            </div>
          </div>`
        : '';
    const concessionNotes: string[] = [];
    if (chosen.concessionTaxCap && chosen.concessionTaxCap.remainingTicks > 0) {
      concessionNotes.push(`🤝 Tax cap ≤${chosen.concessionTaxCap.maxRate}% (${chosen.concessionTaxCap.remainingTicks}t)`);
    }
    if ((chosen.concessionCleanAirLockTicks ?? 0) > 0) {
      concessionNotes.push(`🌿 Clean Air locked (${chosen.concessionCleanAirLockTicks}t)`);
    }
    const concessionHtml =
      concessionNotes.length > 0
        ? `<div class="city-subhint" style="color:#fbbf24;">Active Coalition Concessions: ${concessionNotes.join(' · ')}</div>`
        : '';
    const promiseHtml = mayor.activePromise ? pledgeLineHtml(state, mayor.activePromise) : '';
    const challengerHtml = mayor.challenger
      ? `<div class="city-subhint" style="color:#fca5a5;">⚔️ Opposition Challenger: <strong>${esc(mayor.challenger.name)}</strong> (${esc(mayor.challenger.title)}, ${FACTION_DEFS[mayor.challenger.factionId].icon} ${esc(mayor.challenger.grievance)}, -${mayor.challenger.strength}% vote)</div>
        <div class="city-subhint">${esc(challengerStandDownHint(chosen, state))}</div>`
      : '';

    const stageLabel =
      sea.stage === 'surge'
        ? 'Coastal Surge'
        : sea.stage === 'king_tide'
          ? 'King Tides'
          : sea.stage === 'advisory'
            ? 'Advisory'
            : 'Stable';
    const netSign = sea.netCarbonPerTick > 0 ? `+${sea.netCarbonPerTick.toFixed(1)}` : sea.netCarbonPerTick.toFixed(1);

    const mayorHtml = `<div class="social-service-card">
      <strong>🗳️ Mayor's Office &amp; Elections (${esc(termLabel)})</strong>
      <div>Approval: <strong>${mayor.approval}%</strong> · Elections Won: <strong>${mayor.electionsWon}</strong> · Next Ballot: <strong>Year ${mayor.nextElectionPaceYear}</strong></div>
      <progress value="${mayor.approval}" max="100" aria-label="Mayor approval" style="width:100%;height:7px;margin:4px 0;"></progress>
      <div>Reward Statue: <strong>${mayor.statueUnlocked ? 'Unlocked' : 'Locked'}</strong></div>
      <div class="city-subhint">${esc(mayor.unlockReason)}</div>
      ${concessionHtml}
      ${promiseHtml}
      ${challengerHtml}
      ${mayorElectionCardHtml(chosen, state.pendingDilemmas)}
      <div style="display:flex;gap:6px;flex-wrap:wrap;">${statueBtnHtml}</div>
      ${mandatePerkHtml}
      ${voteBtnHtml}
    </div>`;

    const seaHtml = `<div class="social-service-card">
      <strong>🌊 Coastal Climate &amp; Sea Level (${esc(stageLabel)})</strong>
      <div>Sea Rise: <strong>+${sea.seaLevelCm.toFixed(1)} cm</strong> / 150 cm · Net Carbon: <strong>${netSign}/t</strong> (${sea.fossilEmitters} fossil · ${sea.zeroCarbonGenerators ?? 0} zero-carbon · ${sea.sequestrationSites ?? sea.cleanOffsetCount} sinks)</div>
      <div>Coastal Lowlands: <strong>${sea.shieldedCoastalTiles} shielded</strong> · <strong>${sea.vulnerableCoastalTiles} exposed</strong>${sea.activeTideFloodedTiles > 0 ? ` (${sea.activeTideFloodedTiles} flooded)` : ''}${(sea.surgeMultiplier ?? 1) > 1 ? ` · Storm Surge: <strong>${esc(sea.surgeLabel ?? '')}</strong>` : ''}</div>
      <div class="city-subhint">${esc(sea.summary)}</div>
      ${climateCauseLines(sea, chosen.id, chosen.ordinances?.clean_air).map((line) => `<div class="city-subhint">${esc(line)}</div>`).join('')}
    </div>`;

    section.innerHTML = `<div class="slider-header">
      <h3>🏛️ Mayor's Office &amp; Coastal Climate</h3>
    </div>
    <div class="social-services-grid">${mayorHtml}${seaHtml}</div>`;
  }

  private renderCitySocialServicesSection(chosen: ReturnType<WorldState['getChosenCiv']>): void {
    const section = document.getElementById('city-social-services-section');
    if (!section || !chosen) return;
    const death = chosen.deathcareReport;
    const home = chosen.homelessnessReport;
    if (!death && !home) {
      section.hidden = true;
      return;
    }
    section.hidden = false;
    const deathExtras: string[] = [];
    if (death?.disconnectedFacilities) deathExtras.push(`${death.disconnectedFacilities} roadless`);
    if (death?.unservicedUtilities) deathExtras.push(`${death.unservicedUtilities} unpowered/dry`);
    if (death?.transferringCemeteries) deathExtras.push(`${death.transferringCemeteries} transferring`);
    if (death?.consecratedCemeteries) deathExtras.push(`${death.consecratedCemeteries} memorial parks`);
    if (death?.hotspotDistrictName) deathExtras.push(`aging: ${esc(death.hotspotDistrictName)}`);
    const unservicedDeathCoord = death?.unservicedFacilityCoords?.[0];
    // A cemetery or crematorium that only lacks road, power or water wants connecting, not a second one beside it.
    const deathSuggestBtn =
      death && death.status !== 'healthy' && !unservicedDeathCoord
        ? (() => {
            const useCrem =
              chosen.era >= 3 && death.cemeteryCapacity > 0 && death.cemeteryUsed >= death.cemeteryCapacity * 0.85;
            return `<button type="button" class="mini-btn" data-suggest-tool="${
              useCrem ? 'civ_crematorium' : 'civ_cemetery'
            }">${useCrem ? '⚱️ Build Crematorium' : '🪦 Build Cemetery'}</button>`;
          })()
        : '';
    const deathLocateBtn = unservicedDeathCoord
      ? `<button type="button" class="mini-btn" data-locate-list="unserviced-deathcare" data-jump-x="${unservicedDeathCoord.x}" data-jump-y="${unservicedDeathCoord.y}">📍 Locate Unserviced</button>`
      : '';
    const deathBtnHtml =
      deathSuggestBtn || deathLocateBtn
        ? `<div style="margin-top:6px;display:flex;gap:6px;flex-wrap:wrap;">${deathSuggestBtn}${deathLocateBtn}</div>`
        : '';
    const deathHtml = death
      ? `<div class="social-service-card">
          <strong>🪦 Deathcare (${esc(death.status.replace(/_/g, ' ').replace(/\b\w/g, (m) => m.toUpperCase()))})</strong>
          <div>Coverage: <strong>${death.coveragePct}%</strong> · Pending: <strong>${death.pendingDeceased}</strong> · Hearses: <strong>${death.activeHearses}</strong></div>
          <div>Cemetery Plots: <strong>${death.cemeteryUsed} / ${death.cemeteryCapacity}</strong> · Cremation: <strong>${death.crematoriumCapacityPerYear}/yr</strong>${
            deathExtras.length > 0 ? ` · ${deathExtras.join(', ')}` : ''
          }</div>
          <div class="city-subhint">${esc(death.summary)}</div>
          ${deathBtnHtml}
        </div>`
      : '';
    const homeExtras: string[] = [];
    if (home?.localCoveragePct !== undefined) homeExtras.push(`Reach: ${home.localCoveragePct}%`);
    if (home?.rentStabilizedCoveredPct) homeExtras.push(`Rent Stabilized: ${home.rentStabilizedCoveredPct}%`);
    if (home?.loftCount) homeExtras.push(`${home.loftCount} lofts`);
    if (home?.hotspotDistrictName) homeExtras.push(`Hotspot: ${esc(home.hotspotDistrictName)}`);
    if (home?.inactiveShelterCount) homeExtras.push(`${home.inactiveShelterCount} unserviced shelters`);
    const unservicedCoord = home?.unservicedShelterCoords?.[0];
    const homeBtnHtml = `${
      home && home.status !== 'stable' && chosen.era >= STRUCTURE_DEFS.homeless_shelter.minEra && !home.inactiveShelterCount
        ? `<button type="button" class="mini-btn" data-suggest-tool="civ_homeless_shelter">🏚️ Build Homeless Shelter</button>`
        : ''
    }${
      unservicedCoord
        ? `<button type="button" class="mini-btn" data-locate-list="unserviced-shelters" data-jump-x="${unservicedCoord.x}" data-jump-y="${unservicedCoord.y}">📍 Locate Unserviced Shelter</button>`
        : ''
    }`;
    const homeBtnWrap = homeBtnHtml ? `<div style="margin-top:6px;display:flex;gap:6px;flex-wrap:wrap;">${homeBtnHtml}</div>` : '';
    const homeHtml = home
      ? `<div class="social-service-card">
          <strong>🏚️ Housing Affordability (${esc(home.status.replace(/_/g, ' ').replace(/\b\w/g, (m) => m.toUpperCase()))})</strong>
          <div>Rent Burden: <strong>${home.rentBurdenPct}%</strong> · Unhoused: <strong>${home.homelessCount}</strong> (${home.homelessnessRatePct}%)</div>
          <div>Sheltered: <strong>${home.shelteredCount} / ${home.shelterCapacity}</strong> · Camps: <strong>${home.encampmentCount}</strong> · Inclusionary: <strong>${home.inclusionaryCoveredPct}%</strong>${
            homeExtras.length > 0 ? ` · ${homeExtras.join(' · ')}` : ''
          }</div>
          <div class="city-subhint">${esc(home.summary)}</div>
          ${homeBtnWrap}
        </div>`
      : '';
    section.innerHTML = `<div class="slider-header">
        <h3>🏥 Deathcare &amp; Housing Affordability</h3>
      </div>
      <div class="social-services-grid">${deathHtml}${homeHtml}</div>`;
  }

  private renderCityAchievementsSection(): void {
    const section = document.getElementById('city-achievements-section');
    if (!section) return;
    let raw: string | null = null;
    try {
      raw = typeof localStorage !== 'undefined' ? localStorage.getItem(ACHIEVEMENT_STORAGE_KEY) : null;
    } catch {
      raw = null;
    }
    const unlocked = parseStoredAchievements(raw);
    section.innerHTML = renderAchievementsSection(unlocked);
  }

  /** "What citizens want": overall mood, the top unmet wants with what to build and where, and what is going well. */
  private renderCityHappinessSection(state: WorldState, chosen = state.getChosenCiv()): void {
    let section = document.getElementById('city-happiness-section') as HTMLElement | null;
    if (!section && typeof document.createElement === 'function') {
      section = document.createElement('section');
      section.id = 'city-happiness-section';
      section.className = 'modal-section';
      if (section.dataset) section.dataset.citySectionTab = 'civic';
      const supplySection = document.getElementById('city-supply-chain-section');
      if (supplySection?.parentElement) {
        supplySection.parentElement.insertBefore(section, supplySection);
      } else {
        const dlgBody =
          typeof this.cityDialog?.querySelector === 'function'
            ? this.cityDialog.querySelector('.dialog-body')
            : null;
        (dlgBody ?? this.cityDialog)?.appendChild(section);
      }
    }
    if (!section) return;
    section.innerHTML = renderHappiness(computeHappiness(state, chosen));
  }

  private renderCityEventsSection(state: WorldState, chosen = state.getChosenCiv()): void {
    let section = document.getElementById('city-events-section') as HTMLElement | null;
    if (!section && typeof document.createElement === 'function') {
      section = document.createElement('section');
      section.id = 'city-events-section';
      section.className = 'modal-section';
      if (section.dataset) section.dataset.citySectionTab = 'civic';
      const supplySection = document.getElementById('city-supply-chain-section');
      if (supplySection?.parentElement) {
        supplySection.parentElement.insertBefore(section, supplySection);
      } else {
        const dlgBody =
          typeof this.cityDialog?.querySelector === 'function'
            ? this.cityDialog.querySelector('.dialog-body')
            : null;
        (dlgBody ?? this.cityDialog)?.appendChild(section);
      }
    }
    if (!section) return;
    section.innerHTML = renderEvents(state.events, chosen.tourism?.activeEventSurges, chosen.id, state);
  }

  private renderCitySupplyChainSection(state: WorldState, chosen = state.getChosenCiv()): void {
    let section = document.getElementById('city-supply-chain-section') as HTMLElement | null;
    if (!section && typeof document.createElement === 'function') {
      section = document.createElement('section');
      section.id = 'city-supply-chain-section';
      section.className = 'modal-section';
      if (section.dataset) section.dataset.citySectionTab = 'economy';
      const regionalSection = document.getElementById('city-regional-section');
      if (regionalSection?.parentElement) {
        regionalSection.parentElement.insertBefore(section, regionalSection);
      } else {
        const dlgBody =
          typeof this.cityDialog?.querySelector === 'function'
            ? this.cityDialog.querySelector('.dialog-body')
            : null;
        (dlgBody ?? this.cityDialog)?.appendChild(section);
      }
    }
    if (!section) return;

    const sp = chosen.supplyChainReport ?? evaluateSpatialSupplyChain(state, chosen);
    section.innerHTML = renderSupplyChain(sp, chosen.businessEcosystem, chosen);
  }

  private renderCityCouncilSection(state: WorldState, chosen = state.getChosenCiv()): void {
    let section = document.getElementById('city-council-factions-section') as HTMLElement | null;
    if (!section && typeof document.createElement === 'function') {
      section = document.createElement('section');
      section.id = 'city-council-factions-section';
      section.className = 'modal-section';
      if (section.dataset) section.dataset.citySectionTab = 'council';
      const ordInput =
        typeof this.cityDialog.querySelector === 'function'
          ? this.cityDialog.querySelector('input[data-ordinance]')
          : null;
      const ordSection = ordInput && typeof ordInput.closest === 'function' ? ordInput.closest('section') : null;
      if (ordSection?.parentElement) {
        ordSection.parentElement.insertBefore(section, ordSection);
      } else {
        const dlgBody =
          typeof this.cityDialog.querySelector === 'function'
            ? this.cityDialog.querySelector('.dialog-body')
            : null;
        dlgBody?.appendChild(section);
      }
    }
    if (!section) return;

    const charterBuffs = (chosen.activeCharterBuffs ?? []).filter((b) => b.remainingTicks > 0);
    const dealsEff = computeActiveDealsEffects(chosen);
    const activeDeals = new Set(dealsEff.activeIds);
    const pendingDilemma = state.activeDilemma;

    const crisisBannerHtml = pendingDilemma
      ? `<div class="ord-row" style="margin-bottom:8px;border-color:${pendingDilemma.isCrisis ? '#f87171' : '#fbbf24'};background:${pendingDilemma.isCrisis ? 'rgba(127,29,29,0.32)' : 'rgba(120,53,15,0.28)'};">
          <div>
            <strong>${pendingDilemma.isCrisis ? '🚨 Active Council Crisis' : '⚖️ Pending Civic Dilemma'}: ${esc(pendingDilemma.title)}</strong>
            <div class="city-subhint">${esc(pendingDilemma.description)}</div>
          </div>
          <button type="button" class="primary-btn" data-open-council-crisis="1">Convene Council</button>
        </div>`
      : '';

    const charterPillsHtml =
      charterBuffs.length > 0
        ? `<div style="display:flex;flex-wrap:wrap;gap:6px;margin-top:8px;">
            ${charterBuffs
              .map(
                (b) =>
                  `<span class="growth-chip" data-tone="good" style="padding:3px 8px;font-size:11px;">📜 <strong>${esc(b.label)}</strong> · ${esc(this.formatCharterBuffSummary(b))} (${b.remainingTicks}t)</span>`
              )
              .join('')}
          </div>`
        : `<p class="city-subhint" style="margin-top:8px;">Active Council Charters: None currently enacted (lobby a faction or resolve a Council Crisis to enact timed charters).</p>`;

    const councilDealsHtml = `
      <div style="margin-top:10px;">
        <div class="advisor-top" style="margin-bottom:6px;">
          <strong>💼 Council Business Deals &amp; Municipal Charters (${activeDeals.size}/6 signed · ${dealsEff.goldPerTick >= 0 ? '+' : ''}${dealsEff.goldPerTick.toFixed(1)}🪙/t)</strong>
        </div>
        <div class="regional-grid">
          ${BUSINESS_DEAL_ORDER.map((id) => {
            const def = BUSINESS_DEAL_DEFS[id];
            const isActive = activeDeals.has(id);
            const eraOk = state.infiniteMana || chosen.era >= def.minEra;
            return `<div class="regional-card" style="${isActive ? 'border-color:var(--gold);' : ''}">
              <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;">
                <strong>${esc(def.title)}</strong>
                ${
                  isActive
                    ? `<button type="button" class="mini-btn" data-council-deal-cancel="${id}">Repeal (-25%)</button>`
                    : `<button type="button" class="mini-btn" data-council-deal-accept="${id}" ${eraOk ? '' : 'disabled'}>${eraOk ? `Sign (+${def.upfrontGold}🪙)` : `Age ${def.minEra}+`}</button>`
                }
              </div>
              <div class="insp-k" style="color:#86efac;margin-top:3px;">${esc(def.upsideSummary)}</div>
              <div class="insp-k" style="color:#fdba74;">${esc(def.downsideSummary)}</div>
            </div>`;
          }).join('')}
        </div>
      </div>
    `;

    section.innerHTML = `
      <div class="slider-header">
        <h3>🏛️ City Council, Living Factions &amp; Charters</h3>
        <span class="insp-k">${charterBuffs.length} Charter Buff(s)${(chosen.crisisCooldown ?? 0) > 0 ? ` · Council Truce ${chosen.crisisCooldown}t` : ''}</span>
      </div>
      ${crisisBannerHtml}
      ${this.buildFactionStandingsGridHtml(state, 'data-lobby-faction')}
      ${charterPillsHtml}
      ${councilDealsHtml}
    `;
  }

  private renderHistoryChart(
    state: WorldState,
    civName: string,
    liveLandVal: number,
    livePollution: number,
    liveTraffic: number,
    liveTransitPct = 0
  ): void {
    const chosen = state.getChosenCiv();
    const liveDebt = getTotalBondDebt(chosen);
    const livePoint: HistorySample = {
      year: state.paceYear,
      season: state.season,
      tick: state.totalTicks,
      totalPop: state.civs.reduce((s, c) => s + c.population, 0),
      chosenPop: chosen.population,
      faith: Math.round(state.faith),
      avgEra: chosen.era,
      gold: Math.round(chosen.gold),
      landValue: liveLandVal,
      pollution: livePollution,
      traffic: liveTraffic,
      transit: liveTransitPct,
      bondDebt: liveDebt,
    };

    // Samples land every HISTORY_SAMPLE_TICKS (12) ticks, ~16 s at 1x, whatever the pace year or season cycle length.
    const raw = state.history.slice(-24);
    const lastRaw = raw[raw.length - 1];
    const lastIsLive =
      lastRaw !== undefined &&
      (lastRaw.tick !== undefined ? lastRaw.tick === state.totalTicks : lastRaw.year === state.paceYear);
    const samples: HistorySample[] =
      raw.length >= 2
        ? [...raw, ...(lastIsLive ? [] : [livePoint])]
        : [
            {
              ...livePoint,
              tick: Math.max(0, state.totalTicks - HISTORY_SAMPLE_TICKS),
              chosenPop: Math.max(6, chosen.population - 2),
              gold: Math.max(20, Math.round(chosen.gold * 0.9)),
            },
            livePoint,
          ];
    // Samples are capped (24 today); thin anyway if the cap is ever raised, keeping the first and the latest.
    const plotted =
      samples.length > HISTORY_MAX_POINTS ? thinIndices(samples.length).map((i) => samples[i]) : samples;
    this.lastHistorySamples = plotted;

    const { W, H, padL, padR, padT } = HISTORY_CHART;
    const plotH = HISTORY_PLOT_H;
    const n = plotted.length;

    // One pass over the samples collects every series; the two count scales (people, gold and debt) get nice tops.
    const popVals = new Array<number>(n);
    const goldVals = new Array<number>(n);
    const lvVals = new Array<number>(n);
    const pollVals = new Array<number>(n);
    const trafficVals = new Array<number>(n);
    const transitVals = new Array<number>(n);
    const debtVals = new Array<number>(n);
    let rawMaxPop = 25;
    let rawMaxGold = 60;
    for (let i = 0; i < n; i++) {
      const sm = plotted[i];
      const pop = sm.chosenPop;
      const gold = sm.gold ?? 40;
      const debt = sm.bondDebt ?? liveDebt;
      popVals[i] = pop;
      goldVals[i] = gold;
      lvVals[i] = sm.landValue ?? liveLandVal;
      pollVals[i] = sm.pollution ?? livePollution;
      trafficVals[i] = sm.traffic ?? liveTraffic;
      transitVals[i] = sm.transit ?? liveTransitPct;
      debtVals[i] = debt;
      if (pop > rawMaxPop) rawMaxPop = pop;
      const g = gold > debt ? gold : debt;
      if (g > rawMaxGold) rawMaxGold = g;
    }
    const maxPop = niceCeil(maxOf(popVals, rawMaxPop));
    const maxGold = niceCeil(rawMaxGold);

    const startYr = historyDateLabel(plotted[0]);
    const endYr = historyDateLabel(plotted[n - 1]);
    const spanAgo = historyAgoLabel(plotted[0], state.totalTicks);
    const titleText = `${civName} Trends (${startYr} – ${endYr}): Pop ${chosen.population}, Gold ${Math.round(chosen.gold)}, Transit ${liveTransitPct}%, Debt ${liveDebt}`;

    const show = (id: string) => this.visibleHistorySeries.has(id);
    // [key, legend text, full name for the tooltip, colour, legend x offset, values, scale max, line style]
    const seriesDefs: Array<[string, string, string, string, number, number[], number, string]> = [
      ['pop', `Pop ${chosen.population}`, 'Population', '#4ade80', 0, popVals, maxPop, 'stroke-width="2.4" stroke-linecap="round"'],
      ['gold', `Gold ${Math.round(chosen.gold)}`, 'Gold', '#fbbf24', 70, goldVals, maxGold, 'stroke-width="2.2" stroke-linecap="round"'],
      ['lv', `LV ${liveLandVal}`, 'Land value (out of 100)', '#38bdf8', 152, lvVals, 100, 'stroke-width="2.0" stroke-linecap="round"'],
      ['poll', `Smog ${livePollution}`, 'Smog (out of 100)', '#f97316', 210, pollVals, 100, 'stroke-width="1.8" stroke-dasharray="4,3"'],
      ['traffic', `Trf ${liveTraffic}%`, 'Traffic jam level', '#ef4444', 278, trafficVals, 100, 'stroke-width="1.6" stroke-dasharray="2,2"'],
      ['transit', `Trn ${liveTransitPct}%`, 'Transit use', '#22d3ee', 344, transitVals, 100, 'stroke-width="1.8"'],
      ['debt', `Debt ${liveDebt}`, 'Bond debt', '#c084fc', 416, debtVals, maxGold, 'stroke-width="1.6" stroke-dasharray="5,2"'],
    ];

    // Left axis: the 0 to 100 scale when any of those series is shown, otherwise the first visible count series.
    const percentShown = seriesDefs.some((d) => d[6] === 100 && show(d[0]));
    const countDef = seriesDefs.find((d) => d[6] !== 100 && show(d[0]));
    const axisTop = percentShown || !countDef ? 100 : countDef[6];
    const axisColor = percentShown || !countDef ? '#94a3b8' : countDef[3];

    // Rebuild the SVG only when something it draws changed. The live checkpoint moves every tick, but the
    // markup depends only on values, the visible series and the labels, so most refreshes stop at the key compare.
    const keyParts: Array<string | number> = [civName, titleText, spanAgo, endYr, [...this.visibleHistorySeries].sort().join(','), n];
    for (const d of seriesDefs) keyParts.push(d[1], d[5].join(','));
    const key = keyParts.join('|');
    if (key !== this.historySvgKey) {
      this.historySvgKey = key;
      const seriesMap = new Map<string, { vals: number[]; max: number }>();
      const paths: string[] = [];
      const dotMarkup: string[] = [];
      for (const [k, , , color, , vals, max, style] of seriesDefs) {
        if (!show(k)) continue;
        seriesMap.set(k, { vals, max });
        paths.push(`<path d="${historyPath(vals, max)}" fill="none" stroke="${color}" ${style} />`);
        dotMarkup.push(`<circle data-dot="${k}" r="3" cx="${padL}" cy="${padT + plotH}" fill="${color}" stroke="#0f172a" stroke-width="1" />`);
      }
      const gridLines = axisTicks(axisTop, 2)
        .map((v) => {
          const y = historyY(v, axisTop);
          const base = v === 0;
          return (
            `<line x1="${padL}" y1="${y}" x2="${W - padR}" y2="${y}" stroke="${base ? '#475569' : '#334155'}"${base ? '' : ' stroke-dasharray="3,3"'} />` +
            `<text x="${padL - 4}" y="${y + 3}" fill="${axisColor}" font-size="9" text-anchor="end">${esc(formatAxisValue(v))}</text>`
          );
        })
        .join('');
      const legend = seriesDefs
        .map(
          ([k, label, fullName, color, ox]) =>
            `<text x="${padL + ox}" y="14" fill="${color}" opacity="${show(k) ? '1' : '0.35'}" font-size="10.5" font-weight="600" style="cursor:pointer" data-series="${k}" tabindex="0" role="button" aria-pressed="${show(k)}" aria-label="${esc(`${fullName}: ${show(k) ? 'shown' : 'hidden'}. Press Enter to ${show(k) ? 'hide' : 'show'}.`)}"><title>${esc(fullName)}</title>● ${esc(label)}</text>`
        )
        .join('');
      this.cityHistorySvg.innerHTML =
        `<title>${esc(titleText)}</title>` +
        gridLines +
        paths.join('') +
        `<g data-cursor visibility="hidden" pointer-events="none"><line x1="${padL}" y1="${padT}" x2="${padL}" y2="${padT + plotH}" stroke="#e2e8f0" stroke-opacity="0.6" />${dotMarkup.join('')}</g>` +
        legend +
        `<text x="${padL}" y="${H - 6}" fill="#94a3b8" font-size="10">${esc(spanAgo || startYr)}</text>` +
        `<text x="${W - padR}" y="${H - 6}" fill="#94a3b8" font-size="10" text-anchor="end">${esc(endYr)}</text>`;
      const dots = new Map<string, SVGCircleElement>();
      for (const c of this.cityHistorySvg.querySelectorAll<SVGCircleElement>('circle[data-dot]')) {
        dots.set(c.getAttribute('data-dot') ?? '', c);
      }
      this.historyHover = {
        fallback: { chosenPop: 0, gold: 0, landValue: 45, pollution: 0, traffic: 0, transit: 0, bondDebt: 0 },
        series: seriesMap,
        cursor: this.cityHistorySvg.querySelector<SVGGElement>('g[data-cursor]'),
        line: this.cityHistorySvg.querySelector<SVGLineElement>('g[data-cursor] > line'),
        dots,
        idx: -1,
        baseCaption: '',
      };
    }
    if (this.historyHover) {
      this.historyHover.fallback = {
        chosenPop: chosen.population,
        gold: Math.round(chosen.gold),
        landValue: liveLandVal,
        pollution: livePollution,
        traffic: liveTraffic,
        transit: liveTransitPct,
        bondDebt: liveDebt,
      };
    }
    // Checkpoints are 12 ticks apart while a season lasts yearLengthTicks / 4, so on the slow season cycles
    // the chart covers only part of a season: say so, so a flat line is not read as "no seasonal effect".
    const firstTick = samples[0]?.tick;
    const spanTicks = firstTick !== undefined ? Math.max(0, state.totalTicks - firstTick) : 0;
    const seasonTicks = Math.floor(state.yearLengthTicks / 4);
    const seasonNote =
      spanTicks > 0 && spanTicks < seasonTicks
        ? ` · Covers ${formatTicksAsRealTime(spanTicks)} of play; one season lasts ${formatTicksAsRealTime(seasonTicks)}.`
        : '';
    const baseCaption = `Showing ${samples.length} checkpoints (${startYr}${spanAgo ? `, ${spanAgo}` : ''} – ${endYr}) for ${civName}${seasonNote} · Hover the graph to read a checkpoint; click or press Enter on a legend item to show or hide it.`;
    this.cityHistoryCaption.textContent = baseCaption;
    if (this.historyHover) {
      this.historyHover.baseCaption = baseCaption;
      this.historyHover.idx = -1;
      this.historyHover.cursor?.setAttribute('visibility', 'hidden');
    }

    const recentRows = samples.slice(-5).reverse();
    this.cityHistoryTbody.innerHTML = recentRows
      .map(
        (s) => `<tr>
          <th scope="row">${esc(historyDateLabel(s))}${s.tick !== undefined && s.tick !== state.totalTicks ? `<div class="insp-k">${esc(historyAgoLabel(s, state.totalTicks))}</div>` : ''}</th>
          <td>${s.chosenPop}</td>
          <td>${s.gold ?? Math.round(chosen.gold)}🪙</td>
          <td>${s.landValue ?? liveLandVal} LV</td>
          <td>${s.pollution ?? livePollution} smog · ${s.traffic ?? liveTraffic}% trf</td>
        </tr>`
      )
      .join('');
  }

  private renderPantheon(): void {
    const state = this.deps.getState();
    const chosen = state.getChosenCiv();
    const tracks = state.evaluateVictories(false);

    const victorySection = `
      <section class="modal-section">
        <div class="advisor-top">
          <strong>Pantheon Victory Conditions (${esc(chosen.name)})</strong>
          <span class="insp-v">${
            state.victory
              ? `🏆 ${esc(state.victory.winnerName)} (${esc(state.victory.type.toUpperCase())}, Yr ${state.victory.year})`
              : `${state.tradeRoutes.length} Active Trade Route(s)`
          }</span>
        </div>
        <div class="victory-grid">
          ${tracks
            .map(
              (tr) => `<div class="victory-track">
                <div class="advisor-top">
                  <span class="insp-k">${esc(tr.label)}</span>
                  <span class="insp-v">${tr.achieved ? 'ACHIEVED' : `${tr.current}/${tr.target} (${tr.pct}%)`}</span>
                </div>
                <div class="victory-bar"><div class="victory-fill" style="width:${tr.pct}%"></div></div>
              </div>`
            )
            .join('')}
        </div>
      </section>
    `;

    const relicMap = new Map(state.relics.map((r) => [r.id, r]));
    const equippedRelicCount = state.relics.filter((r) => r.unlocked && r.equipped).length;
    const relicSection = `
      <section class="modal-section">
        <div class="advisor-top">
          <strong>🏆 Champion War Relics Vault (${equippedRelicCount}/3 Active Slots)</strong>
          <span class="insp-k">Dropped by slain Mythic Bosses &amp; Invasion Warlords</span>
        </div>
        <div class="relic-vault-grid">
          ${WAR_RELIC_ORDER.map((rid) => {
            const rd = WAR_RELIC_DEFS[rid];
            const st = relicMap.get(rid);
            const unlocked = Boolean(st?.unlocked);
            const equipped = Boolean(st?.unlocked && st?.equipped);
            return `<div class="relic-card ${equipped ? 'equipped' : unlocked ? '' : 'locked'}">
              <div>
                <strong>${rd.icon} ${esc(rd.name)}</strong>
                <div class="insp-k">${esc(rd.summary)}</div>
              </div>
              <div class="advisor-top">
                <span class="insp-k">${
                  equipped
                    ? '★ Slotted'
                    : unlocked
                      ? `Unlocked${st?.foundYear ? ` Yr ${st.foundYear}` : ''}`
                      : '🔒 Unclaimed'
                }</span>
                ${
                  unlocked
                    ? `<button type="button" class="${equipped ? 'primary-btn' : 'secondary-btn'}" data-toggle-relic="${rid}">${equipped ? 'Unequip' : 'Equip'}</button>`
                    : ''
                }
              </div>
            </div>`;
          }).join('')}
        </div>
      </section>
    `;

    const civSections = state.civs
      .map((civ) => {
        const isChosen = civ.id === chosen.id;
        const rel = isChosen ? null : chosen.relations[civ.id] ?? 'neutral';
        const suzerain = civ.vassalOf != null ? state.getCiv(civ.vassalOf) : undefined;
        const soldiers = state.units.filter(
          (u) =>
            u.civId === civ.id &&
            (u.role === 'soldier' ||
              u.role === 'archer' ||
              u.role === 'ranger' ||
              u.role === 'sapper' ||
              u.role === 'cavalry' ||
              u.role === 'paladin' ||
              u.role === 'siege' ||
              u.role === 'mage')
        ).length;
        const scholars = state.units.filter((u) => u.civId === civ.id && u.role === 'scholar').length;
        const ships = state.units.filter(
          (u) => u.civId === civ.id && (u.role === 'boat' || u.role === 'warship')
        ).length;
        const skyships = state.units.filter((u) => u.civId === civ.id && u.role === 'airship').length;
        const veterans = state.units.filter(
          (u) => u.civId === civ.id && u.hp > 0 && getUnitVeterancyRank(u.xp ?? 0) >= 1
        ).length;
        const stDef = MILITARY_STANCE_DEFS[getEffectiveMilitaryStance(civ)];
        const vassalBadge = suzerain
          ? ` · <strong style="color:#fde047">👑 Vassal of ${esc(suzerain.name)}</strong>`
          : '';
        const standing = !isChosen ? getStandingWith(chosen, civ.id) : null;
        const civComp = civ.regionalCompetition;
        const standingColor =
          !standing
            ? '#94a3b8'
            : standing.trust >= 70
              ? '#4ade80'
              : standing.trust >= 45
                ? '#38bdf8'
                : '#f87171';
        const standingHtml = standing
          ? `<div class="insp-k" style="margin-top:4px;">
              Standing: <strong style="color:${standingColor}">${standing.trust}/100 (${esc(standing.tier.replace('_', ' ').toUpperCase())})</strong>
              · ${esc(standing.driverSummary)}
              ${standing.embargoActive && !standing.playerEmbargoActive ? ' · <strong style="color:#f87171">🚫 Tariff Embargo (-45% trade)</strong>' : ''}
              ${standing.playerEmbargoActive ? ' · <strong style="color:#ef4444">⛔ Player Trade Embargo (-65% trade)</strong>' : ''}
              ${standing.tourismRivalryActive ? ' · <strong style="color:#f59e0b">✈️ Tourism Rivalry</strong>' : ''}
              ${standing.tourismCampaignTicks && standing.tourismCampaignTicks > 0 ? ` · <strong style="color:#38bdf8">📣 Campaign (${standing.tourismCampaignTicks}t)</strong>` : ''}
              ${standing.sisterCityCompact ? ' · <strong style="color:#4ade80">📜 Sister-City Compact (+25% trade &amp; commuters)</strong>' : ''}
              ${standing.climateAccordActive ? ' · <strong style="color:#34d399">🌿 Climate Accord (-15% emissions, +8% trade)</strong>' : ''}
              ${standing.carbonTariffActive ? ' · <strong style="color:#fb923c">🏭 Carbon Tariff Active</strong>' : ''}
              ${standing.borderSmogSpillover > 0 ? ` · 💨 Smog Spillover: ${standing.borderSmogSpillover}` : ''}
              ${(standing.resourceFriction ?? 0) > 0 ? ` · <span style="color:#fbbf24">⛏️ Contested Resources: -${standing.resourceFriction}</span>` : ''}
              ${standing.resourceLeverage ? ` · <span style="color:#38bdf8">🔗 ${esc(standing.resourceLeverage)}</span>` : ''}
            </div>${climateCardHtml(state, chosen, civ)}`
          : '';
        const compBadge = civComp
          ? ` · Rank #${civComp.rank} (${civComp.tourismSharePct}% Visitors · Tax ${civ.taxRate ?? 9}%)`
          : '';
        const peaceRefused =
          !isChosen &&
          !state.infiniteMana &&
          rel === 'war' &&
          civ.isAlive &&
          civ.vassalOf !== chosen.id &&
          state.pendingPeaceOffer?.fromCivId !== civ.id &&
          !aiAcceptsPeaceOffer(state, civ, chosen, 0);
        const peaceTooltip = peaceRefused
          ? 'Enemy refuses unilateral peace — send a Cultural Envoy, Diplomatic Gift, or turn the tide of battle'
          : 'Sign bilateral neutrality';
        return `<section class="modal-section">
          <div class="advisor-top">
            <div>
              <strong style="color:${esc(civ.color)}">${esc(civ.name)}</strong>
              <span class="insp-k"> · ${esc(ERA_DEFS[civ.era].name)} · ${civ.cities.length || 1} Cities · ${civ.health}% Health · ${stDef.icon} ${esc(stDef.label)}${esc(compBadge)}${vassalBadge}</span>
            </div>
            <div>
              ${
                isChosen
                  ? '<span class="era-badge">Chosen Civ</span>'
                  : `<button type="button" class="secondary-btn" data-guide-civ="${civ.id}">Guide Civ</button>`
              }
              ${
                civ.capital
                  ? `<button type="button" class="secondary-btn" data-jump-x="${civ.capital.x}" data-jump-y="${civ.capital.y}">Focus</button>`
                  : ''
              }
            </div>
          </div>
          <div class="insp-k">
            Pop: <strong>${civ.population}/${civ.housingCap}</strong> · Lore: <strong>${Math.floor(civ.knowledge)}</strong> ·
            🌾 ${Math.floor(civ.food)} · 🪵 ${Math.floor(civ.wood)} · 🪨 ${Math.floor(civ.stone)} · 🪙 ${Math.floor(civ.gold)} ·
            ⚔️ ${soldiers} Forces (${veterans}★ Vet) · 📚 ${scholars} Scholars · ⛵ ${ships} Ships · 🎈 ${skyships} Skyships${
              state.seaLevelReport?.byCiv?.[civ.id]
                ? ` · 💨 CO₂: <strong>${state.seaLevelReport.byCiv[civ.id].netCarbonPerTick >= 0 ? '+' : ''}${state.seaLevelReport.byCiv[civ.id].netCarbonPerTick.toFixed(1)}/t</strong>`
                : ''
            }
          </div>
          ${isChosen ? renderCivWarEconomyCard(civ) : ''}
          ${standingHtml}
          ${
            !isChosen
              ? `<div class="diplo-row">
                  <span class="insp-k">Treaty:</span>
                  <button type="button" class="${rel === 'alliance' ? 'primary-btn' : 'secondary-btn'}" data-diplo-civ="${civ.id}" data-diplo-rel="alliance" title="Requires ${ALLIANCE_TRUST_REQ}+ Trust &amp; 25⚡ Faith">Alliance</button>
                  <button type="button" class="${rel === 'trade' ? 'primary-btn' : 'secondary-btn'}" data-diplo-civ="${civ.id}" data-diplo-rel="trade" title="Requires ${TRADE_PACT_TRUST_REQ}+ Trust &amp; no Embargo">Trade Pact</button>
                  <button type="button" class="${rel === 'neutral' ? 'primary-btn' : 'secondary-btn'}" data-diplo-civ="${civ.id}" data-diplo-rel="neutral" ${peaceRefused ? 'disabled aria-disabled="true"' : ''} title="${esc(peaceTooltip)}">Peace</button>
                  <button type="button" class="${rel === 'war' ? 'danger-action-btn' : 'secondary-btn'}" data-diplo-civ="${civ.id}" data-diplo-rel="war">Rivalry War</button>
                </div>
                <div class="diplo-row">
                  <span class="insp-k">Envoys:</span>
                  <button type="button" class="secondary-btn" data-action-civ="${civ.id}" data-diplo-action="alliance">Bless Alliance (25⚡)</button>
                  <button type="button" class="secondary-btn" data-action-civ="${civ.id}" data-diplo-action="gift">Send Gift (30🪙 · +18♥)</button>
                  <button type="button" class="secondary-btn" data-action-civ="${civ.id}" data-diplo-action="envoy">🕊️ Cultural Envoy (${CULTURAL_ENVOY_FAITH_COST}⚡ · +16♥)</button>
                  <button type="button" class="${standing?.sisterCityCompact ? 'primary-btn' : 'secondary-btn'}" data-action-civ="${civ.id}" data-diplo-action="compact" ${standing?.sisterCityCompact ? 'disabled' : ''}>📜 ${standing?.sisterCityCompact ? 'Compact Active' : `Sister-City (${SISTER_CITY_COMPACT_GOLD_COST}🪙 · ${COMPACT_TRUST_REQ}♥)`}</button>
                  <button type="button" class="secondary-btn" data-action-civ="${civ.id}" data-diplo-action="tribute">Demand Tribute (-18♥)</button>
                  ${
                    civ.vassalOf === chosen.id
                      ? `<button type="button" class="primary-btn" data-action-civ="${civ.id}" data-diplo-action="annex_vassal">🏛️ Annex Vassal (40⚡)</button>`
                      : civ.isAlive
                        ? `<button type="button" class="secondary-btn" data-action-civ="${civ.id}" data-diplo-action="vassalize">👑 Subjugate Vassal</button>`
                        : ''
                  }
                  <button type="button" class="${standing?.sanctionActive ? 'danger-action-btn' : 'secondary-btn'}" data-sanction-civ="${civ.id}">🚫 ${standing?.sanctionActive ? 'Lift Sanction' : 'Trade Sanction'}</button>
                  ${(() => {
                    const accordActive = Boolean(standing?.climateAccordActive);
                    const accord = accordButton(state, chosen, civ);
                    const actorNet = state.seaLevelReport?.byCiv?.[chosen.id]?.netCarbonPerTick ?? 0;
                    const targetNet = state.seaLevelReport?.byCiv?.[civ.id]?.netCarbonPerTick ?? 0;
                    // The same rule the world tick and the economy panel pay by
                    const tariff = carbonTariffEffect(actorNet, targetNet);
                    const gain = `${Number(tariff.imposerBonusPct.toFixed(1))}%`;
                    const loss = `${Number(tariff.targetCutPct.toFixed(1))}%`;
                    const tariffOn = Boolean(standing?.carbonTariffActive);
                    const tariffBlocked = !tariffOn && (rel === 'war' || civ.relations[chosen.id] === 'war');
                    const tariffWorth =
                      tariff.imposerBonusPct > 0
                        ? `you +${gain}, them -${loss}`
                        : tariff.targetCutPct > 0
                          ? `them -${loss}`
                          : 'no effect';
                    const tariffDetail =
                      tariff.imposerBonusPct > 0
                        ? `On trade routes you share, you earn an extra ${gain} of each route's gold and ${civ.name} loses ${loss} of its take.`
                        : tariff.targetCutPct > 0
                          ? `${civ.name} loses ${loss} of its take from your shared trade routes, but you collect nothing: it emits no more CO₂ than you.`
                          : `No effect: ${civ.name} has no net CO₂ emissions.`;
                    const tariffTitle = tariffBlocked
                      ? 'Cannot start a Carbon Tariff during war'
                      : `${tariffOn ? 'Lift Carbon Tariff' : 'Levy Carbon Tariff'}. ${tariffDetail}`;
                    const myArts = chosen.archaeology?.artifacts ?? [];
                    const theirArts = civ.archaeology?.artifacts ?? [];
                    const lowTrustSwap = (standing?.trust ?? 50) < 35;
                    const swapCd = standing?.relicSwapCooldown ?? 0;
                    const swapDis = swapCd > 0 || myArts.length === 0 || theirArts.length === 0 || lowTrustSwap;
                    const swapTitle =
                      swapCd > 0
                        ? `Relic swap on cooldown (${swapCd}t left)`
                        : myArts.length === 0
                          ? 'You hold 0 museum relics (Fund Dig on ancient ruins first)'
                          : theirArts.length === 0
                            ? `${esc(civ.name)} holds 0 museum relics`
                            : lowTrustSwap
                              ? 'Need 35+ Trust for Cultural Relic Swap'
                              : `Choose which relics to trade with ${esc(civ.name)} (${theirArts.length} held · 25🪙 envoy · +4 Trust)`;
                    return `<button type="button" class="${accordActive ? 'primary-btn' : 'secondary-btn'}" data-climate-accord="${civ.id}" ${accord.disabled ? 'disabled' : ''} title="${esc(accord.title)}">🌿 ${accord.label}</button>
                      <button type="button" class="${standing?.carbonTariffActive ? 'danger-action-btn' : 'secondary-btn'}" data-carbon-tariff="${civ.id}" title="${esc(tariffTitle)}"${tariffBlocked ? ' disabled' : ''}>🏭 ${tariffOn ? 'Lift Tariff' : 'Carbon Tariff'} (${tariffWorth})</button>
                      <button type="button" class="secondary-btn" data-relic-swap="${civ.id}" ${swapDis ? 'disabled' : ''} title="${swapTitle}">🏺 ${swapCd > 0 ? `Relic Swap (${swapCd}t)` : `Relic Swap (25🪙 · ${theirArts.length})`}</button>
                      <button type="button" class="${standing?.playerEmbargoActive ? 'danger-action-btn' : 'secondary-btn'}" data-player-embargo="${civ.id}" title="Explicit bilateral Trade Embargo (-65% route value, suspends new Trade Pacts)">⛔ ${standing?.playerEmbargoActive ? 'Lift Embargo' : 'Trade Embargo'}</button>
                      <button type="button" class="${(standing?.tourismCampaignTicks ?? 0) > 0 ? 'primary-btn' : 'secondary-btn'}" data-tourism-campaign="${civ.id}" ${(standing?.tourismCampaignTicks ?? 0) > 0 || rel === 'war' ? 'disabled' : ''} title="Launch an 8-tick promotional push to win tourists from ${esc(civ.name)} (${TOURISM_CAMPAIGN_GOLD_COST}🪙 + ${TOURISM_CAMPAIGN_FAITH_COST}⚡)">📣 ${(standing?.tourismCampaignTicks ?? 0) > 0 ? `Campaign (${standing?.tourismCampaignTicks}t)` : `Tourism Push (${TOURISM_CAMPAIGN_GOLD_COST}🪙+${TOURISM_CAMPAIGN_FAITH_COST}⚡)`}</button>`;
                  })()}
                </div>
                ${this.relicSwapDraft?.civId === civ.id ? relicSwapChooserHtml(state, chosen.id, civ.id, this.relicSwapDraft) : ''}
                <div class="diplo-row" style="margin-top:4px;">
                  <span class="insp-k">Ops${(standing?.envoyCooldown ?? 0) > 0 ? ` (${standing!.envoyCooldown}t cd)` : ''}:</span>
                  ${ENVOY_MISSION_ORDER.map((m) => {
                    const md = ENVOY_MISSION_DEFS[m];
                    const cd = (standing?.envoyCooldown ?? 0) > 0;
                    const costLabel = `${md.goldCost > 0 ? `${md.goldCost}🪙` : ''}${md.goldCost > 0 && md.faithCost > 0 ? '+' : ''}${md.faithCost > 0 ? `${md.faithCost}⚡` : ''}`;
                    return `<button type="button" class="mini-btn" data-envoy-civ="${civ.id}" data-envoy-mission="${m}" ${cd ? 'disabled' : ''} title="${esc(md.summary)}">${md.icon} ${esc(md.shortLabel)} (${costLabel})</button>`;
                  }).join('')}
                </div>`
              : `<div style="display:flex;gap:6px;margin-top:8px;flex-wrap:wrap;align-items:center;">
                  <button type="button" class="primary-btn" data-bless-supply="${civ.id}">Bestow Harvest &amp; Timber (20 ⚡)</button>
                  ${(() => {
                    const cols = state.getManageableColonies(chosen.id);
                    if (cols.length === 0) return '<span class="insp-k">Found a 2nd Town Hall or subjugate a Vassal to assign Colony Charters.</span>';
                    return cols
                      .map((col) => {
                        // An unchartered colony pays no tribute until a charter is picked
                        const chartered = Boolean(chosen.colonyCharters?.[col.key]);
                        const opts =
                          (chartered ? '' : '<option value="" selected disabled>— No charter (no tribute) —</option>') +
                          COLONY_CHARTER_ORDER.map((ck) => {
                            const cd = COLONY_CHARTER_DEFS[ck];
                            return `<option value="${ck}" ${chartered && ck === col.kind ? 'selected' : ''} title="${esc(cd.summary)}">${cd.icon} ${esc(cd.shortLabel)}</option>`;
                          }).join('');
                        return `<label class="insp-k" style="display:inline-flex;align-items:center;gap:4px;"><strong>${esc(col.label)}:</strong><select data-colony-charter-key="${esc(col.key)}">${opts}</select></label>`;
                      })
                      .join('');
                  })()}
                </div>`
          }
        </section>`;
      })
      .join('');

    const activeAspect = chosen.deityAspect ?? state.deityAspect ?? null;
    const activeTier = chosen.deityPerkTier ?? state.deityPerkTier ?? (activeAspect ? 1 : 0);
    const festTimer = chosen.festivalTimer ?? state.activeFestivalTimer ?? 0;
    const festCheck = canTriggerStreetFestival(state, chosen);
    const deityMods = getDeityModifiers(activeAspect, activeTier, festTimer > 0);
    const featEval = evaluateDeityPerkTier(state, chosen);
    const econ = computeEconomyBreakdown(state, chosen, getLatestCitySystemsReport(state, chosen.id));
    const borders = (state.borderConnections ?? []).filter((b) => b.civId === chosen.id);
    const contracts = (econ.systems.neighborContracts ?? chosen.neighborContracts ?? []).filter((c) => c.active);
    const labor = econ.systems.crossCivLabor ?? state.crossCivLabor;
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

    const patronSection = `
      <section class="modal-section" id="pantheon-deity-section">
        <div class="advisor-top">
          <strong>✨ Patron Deity Domain &amp; Street Festivals</strong>
          <span class="insp-v">${
            activeAspect
              ? `${DEITY_ASPECT_DEFS[activeAspect].icon} ${esc(DEITY_ASPECT_DEFS[activeAspect].name)} · Tier ${activeTier}${festTimer > 0 ? ` · 🎉 Festival ${festTimer}t` : ''}`
              : 'No Patron Chosen (First Consecration Free)'
          }</span>
        </div>
        <div class="insp-k">
          ${
            activeAspect
              ? `Active Bonuses: Faith ×${deityMods.faithRateMult.toFixed(2)} · Lore ×${deityMods.knowledgeMult.toFixed(2)} · Harvest ×${deityMods.harvestMult.toFixed(2)} · Goods ×${deityMods.goodsOutputMult.toFixed(2)} · Seaport ×${deityMods.seaportGoldMult.toFixed(2)} · Ferry ×${deityMods.ferrySpeedMult.toFixed(2)}${festTimer > 0 ? ' (Festival +35% Amplified!)' : ''}
                 <br/>Miracles: ${esc(ASPECT_MIRACLE_NOTES[activeAspect])}
                 <br/>Tier 3 Feat: <strong>${esc(featEval.tier3FeatTitle)}</strong> (${featEval.tier3Unlocked ? 'Completed ✓' : esc(featEval.tier3FeatProgress)})`
              : 'Consecrate a Patron Deity Aspect to unlock passive domain tiers, empowered divine miracles, and -20% affinity cost on its favored Mega-Wonder.'
          }
        </div>
        <div class="ord-row" style="margin-top:8px;">
          <div>
            <strong>🎉 Grand Street Festival &amp; Parade</strong>
            <div class="insp-k">${esc(festCheck.reason)} · Spawns Parade Floats, +Gold, +Faith, +Health &amp; +35% Deity Aspect amplification.</div>
          </div>
          <button
            type="button"
            id="btn-trigger-festival"
            class="primary-btn"
            ${festCheck.ok ? '' : 'disabled'}
          >Launch Festival (${STREET_FESTIVAL_FAITH_COST} ⚡)</button>
        </div>
        <div class="deity-aspect-grid">
          ${DEITY_ASPECT_ORDER.map((aid) => {
            const adef = DEITY_ASPECT_DEFS[aid];
            const isActive = activeAspect === aid;
            const mwName = MEGA_WONDER_DEFS[adef.favoredWonder].name;
            const switchNote = !activeAspect
              ? 'Consecrate (Free)'
              : isActive
                ? 'Active Patron'
                : `Switch (${DEITY_SWITCH_FAITH_COST} ⚡)`;
            return `<div class="deity-card ${isActive ? 'active' : ''}">
              <div>
                <div class="advisor-top">
                  <strong>${adef.icon} ${esc(adef.name)}</strong>
                  <span class="insp-k">${esc(adef.title)}</span>
                </div>
                <div class="insp-k">${esc(adef.summary)}</div>
                <div class="insp-k" style="margin-top:2px;">Miracles: ${esc(ASPECT_MIRACLE_NOTES[aid])}</div>
                <div class="insp-k" style="margin-top:3px;">Favored Wonder: <strong>${esc(mwName)}</strong> (-20% cost)</div>
                <ul class="perk-tier-list">
                  ${adef.perks
                    .map(
                      (p, idx) =>
                        `<li class="${isActive && activeTier >= idx + 1 ? 'unlocked' : ''}">${esc(p)}</li>`
                    )
                    .join('')}
                </ul>
              </div>
              <button
                type="button"
                class="${isActive ? 'primary-btn' : 'secondary-btn'}"
                data-select-deity="${aid}"
                ${isActive ? 'disabled' : ''}
              >${esc(switchNote)}</button>
            </div>`;
          }).join('')}
        </div>
      </section>
    `;

    const regionalSection = `
      <section class="modal-section" id="pantheon-regional-section">
        <div class="advisor-top">
          <strong>🌐 Map-Edge Borders, Contracts &amp; Cross-Civ Labor</strong>
          <span class="insp-v">${borders.length} Border Link(s) · ${contracts.length} Contract(s)</span>
        </div>
        <div class="regional-grid">
          <div class="regional-card">
            <strong>Borders &amp; Contracts</strong>
            <div class="insp-k">${
              borders.length > 0
                ? borders.map((b) => `${esc(b.side)} ${esc(b.kind)} (${b.x},${b.y})`).join(' · ')
                : `None at ${MAP_SIZE}×${MAP_SIZE} edge yet`
            }</div>
            <div class="insp-k">${
              contracts.length > 0
                ? contracts.map((c) => `${esc(c.kindLabel)} (${c.goldDeltaPerTick >= 0 ? '+' : ''}${c.goldDeltaPerTick.toFixed(1)}🪙/t)`).join(' · ')
                : 'No neighbor contracts active'
            }</div>
          </div>
          <div class="regional-card">
            <strong>Cross-Civ Commuters &amp; Seaports</strong>
            <div class="insp-k">Abroad: <strong>${labor.residentsWorkingAbroad}</strong> · Guest Workers: <strong>${labor.foreignWorkersIn}</strong> · Shared Pool: <strong>${labor.sharedLaborPool}</strong></div>
            <div class="insp-k">Road: ${labor.roadCommuters} · Rail: ${labor.railCommuters} · Ferry: ${labor.ferryCommuters} · Net Wage/Tax: ${labor.netWageTaxGold >= 0 ? '+' : ''}${labor.netWageTaxGold.toFixed(1)}🪙/t</div>
            <div class="insp-k">Seaport Exports: ${seaport.exportedGoods} goods (+${seaport.goldPerTick.toFixed(1)}🪙/t · ${seaport.activeCargoShips} cargo ships)</div>
          </div>
        </div>
      </section>
    `;

    const compMap = computeRegionalCompetition(state);
    const activeBid = state.activeRegionalBid;
    const bidDef = activeBid ? REGIONAL_BID_DEFS[activeBid.kind] : null;
    const rankedRealms = state.civs
      .filter((c) => c.isAlive)
      .sort(
        (a, b) =>
          (compMap.get(b.id)?.competitivenessScore ?? 0) -
          (compMap.get(a.id)?.competitivenessScore ?? 0)
      );
    const competitionBannerHtml = `
      <section class="modal-section" id="pantheon-competition-section">
        <div class="advisor-top">
          <strong>🏆 Continental Competitiveness &amp; Summit Bidding</strong>
          <span class="insp-v">Trophies Won: ${chosen.regionalTrophies ?? 0}</span>
        </div>
        <div class="regional-grid" style="margin-top:6px;">
          ${rankedRealms
            .map((rciv) => {
              const p = compMap.get(rciv.id);
              return `<div class="regional-card" style="${rciv.id === chosen.id ? 'border-color:var(--gold);' : ''}">
                <strong>#${p?.rank ?? 1} <span style="color:${esc(rciv.color)}">${esc(rciv.name)}</span></strong>
                <div class="insp-k">Score: <strong>${p?.competitivenessScore ?? 50}</strong> · Visitors: <strong>${p?.tourismSharePct ?? 25}%</strong> (${rciv.tourism?.visitorsTotal ?? 0} tourists) · Scholars: <strong>${rciv.workforce?.scholarsEngineers ?? 0}</strong> · Tax: <strong>${rciv.taxRate ?? 9}%</strong></div>
                <div class="insp-k">Commuter Poaching: <strong>${(p?.poachedWorkersDelta ?? 0) >= 0 ? '+' : ''}${p?.poachedWorkersDelta ?? 0}</strong> (${(p?.competitionGoldPerTick ?? 0) >= 0 ? '+' : ''}${(p?.competitionGoldPerTick ?? 0).toFixed(1)}🪙/t)</div>
              </div>`;
            })
            .join('')}
        </div>
        ${
          activeBid && bidDef
            ? `<div class="regional-card" style="margin-top:8px;border-color:var(--gold);">
                <div class="advisor-top">
                  <strong>${bidDef.icon} Active Bid: ${esc(activeBid.title)} (${activeBid.remainingTicks}t left)</strong>
                  <span class="insp-v">Leader: ${esc(state.getCiv(activeBid.leaderCivId ?? 0)?.name ?? 'None')}</span>
                </div>
                <div class="insp-k">${esc(activeBid.summary)}</div>
                <div class="insp-k" style="margin-top:4px;">
                  Scores: ${rankedRealms.map((rc) => `${esc(rc.name)}: <strong>${activeBid.scoresByCiv[rc.id] ?? 0}</strong>`).join(' · ')}
                </div>
                <div style="display:flex;gap:8px;margin-top:6px;flex-wrap:wrap;">
                  <button type="button" class="primary-btn" data-boost-bid="gold">🏗️ Sponsor Pavilion (+25 pts · ${REGIONAL_BID_BOOST_GOLD_COST}🪙)</button>
                  <button type="button" class="secondary-btn" data-boost-bid="faith">✨ Bless Delegation (+25 pts · ${REGIONAL_BID_BOOST_FAITH_COST}⚡)</button>
                </div>
              </div>`
            : `<div class="insp-k" style="margin-top:6px;">Next Continental Summit Bid opens automatically in Age II+ every 18 ticks — keep Land Value, Transit &amp; Seaports competitive!</div>`
        }
      </section>
    `;

    const activeMp = state.activeRegionalMegaproject;
    const completedMps = state.completedRegionalMegaprojects ?? [];
    const livingRivals = state.civs.filter((c) => c.isAlive && c.id !== chosen.id);
    const megaprojectSectionHtml = `
      <section class="modal-section" id="pantheon-megaprojects-section">
        <div class="advisor-top">
          <strong>🌍 Regional Megaprojects &amp; International Initiatives</strong>
          <span class="insp-v">Completed: ${completedMps.length}</span>
        </div>
        ${
          activeMp
            ? (() => {
                const mpDef = REGIONAL_MEGAPROJECT_DEFS[activeMp.kind];
                const myProg = activeMp.progressByCiv[chosen.id] ?? 0;
                const totalProg =
                  activeMp.mode === 'cooperative'
                    ? Object.values(activeMp.progressByCiv).reduce((s, v) => s + v, 0)
                    : myProg;
                const pactSet = new Set(activeMp.jointPactCivIds ?? []);
                const pactNames = activeMp.jointPactCivIds
                  .map((id) => state.getCiv(id)?.name)
                  .filter(Boolean)
                  .join(', ');
                const milestonesHtml = mpDef.milestones
                  ? `<div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:6px;">
                      ${mpDef.milestones
                        .map((m) => {
                          const claimantId = activeMp.milestonesClaimedBy[m.key];
                          const claimant = claimantId !== undefined ? state.getCiv(claimantId)?.name : null;
                          return `<span class="growth-chip" data-tone="${claimant ? 'good' : 'neutral'}" style="padding:2px 7px;font-size:11px;">${claimant ? '✅' : '🎯'} ${esc(m.label)} (${m.threshold}): ${claimant ? esc(claimant) : 'Unclaimed'}</span>`;
                        })
                        .join('')}
                    </div>`
                  : '';
                const pactBtnsHtml =
                  activeMp.mode === 'contested' && livingRivals.length > 0
                    ? `<div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:6px;align-items:center;">
                        <span class="insp-k">Joint Pact (${MEGAPROJECT_JOINT_TRUST_REQ}+♥ or Alliance):</span>
                        ${livingRivals
                          .map((r) => {
                            const hasPact = pactSet.has(r.id);
                            const st = getStandingWith(chosen, r.id);
                            const rel = chosen.relations[r.id] ?? 'neutral';
                            const okTrust =
                              rel !== 'war' &&
                              ((st?.trust ?? 50) >= MEGAPROJECT_JOINT_TRUST_REQ ||
                                rel === 'alliance' ||
                                state.infiniteMana);
                            return `<button type="button" class="${hasPact ? 'primary-btn' : 'mini-btn'}" data-mp-pact="${r.id}" ${!hasPact && !okTrust ? 'disabled' : ''}>🤝 ${esc(r.name)}${hasPact ? ' (Joined)' : rel === 'war' ? ' (War)' : ''}</button>`;
                          })
                          .join('')}
                      </div>`
                    : '';
                const progressBarsHtml = state.civs
                  .filter((c) => c.isAlive)
                  .map((c) => {
                    const raw = Math.round(activeMp.progressByCiv[c.id] ?? 0);
                    const pct = Math.min(100, Math.round((raw / Math.max(1, activeMp.targetProgress)) * 100));
                    return `<div class="mp-bar-row">
                      <span style="min-width:96px;color:${esc(c.color)};font-weight:700;">${esc(c.name)}${pactSet.has(c.id) ? ' 🤝' : ''}</span>
                      <div class="mp-bar-track"><div class="mp-bar-fill" style="width:${pct}%;background:${esc(c.color)};"></div></div>
                      <strong>${raw}/${activeMp.targetProgress}</strong>
                    </div>`;
                  })
                  .join('');
                const canFundGold = state.infiniteMana || chosen.gold >= MEGAPROJECT_CONTRIB_GOLD_COST;
                const canFundMat =
                  state.infiniteMana ||
                  (chosen.wood >= MEGAPROJECT_CONTRIB_WOOD_COST && chosen.stone >= MEGAPROJECT_CONTRIB_STONE_COST);
                const canFundLore = state.infiniteMana || chosen.knowledge >= MEGAPROJECT_CONTRIB_LORE_COST;
                return `<div class="regional-card" style="margin-top:6px;border-color:#38bdf8;">
                  <div class="advisor-top">
                    <strong>${mpDef.icon} ${esc(activeMp.title)} · ${activeMp.mode === 'cooperative' ? 'Cooperative Build' : 'International Race'}</strong>
                    <span class="insp-v">${activeMp.remainingTicks}t remaining · Target ${activeMp.targetProgress}</span>
                  </div>
                  <div class="insp-k">${esc(activeMp.summary)}${pactNames ? ` · Joint Pact: <strong>${esc(pactNames)}</strong>` : ''}</div>
                  ${progressBarsHtml}
                  ${activeMp.mode === 'cooperative' ? `<div class="insp-k" style="margin-top:4px;">Joint Combined Total: <strong>${Math.min(activeMp.targetProgress, Math.round(totalProg))}/${activeMp.targetProgress}</strong></div>` : ''}
                  ${milestonesHtml}
                  <div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:8px;">
                    <button type="button" class="primary-btn" data-mp-contrib="gold" ${canFundGold ? '' : 'disabled'}>🪙 Fund Engineering (${MEGAPROJECT_CONTRIB_GOLD_COST}🪙 · +18 prog)</button>
                    <button type="button" class="secondary-btn" data-mp-contrib="materials" ${canFundMat ? '' : 'disabled'}>🧱 Ship Materials (${MEGAPROJECT_CONTRIB_WOOD_COST}🪵/${MEGAPROJECT_CONTRIB_STONE_COST}🪨 · +22 prog)</button>
                    <button type="button" class="secondary-btn" data-mp-contrib="lore" ${canFundLore ? '' : 'disabled'}>🔬 Commit Research (${MEGAPROJECT_CONTRIB_LORE_COST}📚 · +20 prog)</button>
                  </div>
                  ${pactBtnsHtml}
                </div>`;
              })()
            : `<div class="regional-grid" style="margin-top:6px;">
                ${REGIONAL_MEGAPROJECT_ORDER.map((kind) => {
                  const def = REGIONAL_MEGAPROJECT_DEFS[kind];
                  const eraOk = chosen.era >= def.minEra || state.infiniteMana;
                  const canLaunch = eraOk && livingRivals.length > 0;
                  const rewardHint =
                    kind === 'worlds_fair_expo'
                      ? 'Reward: +140🪙, +55📚, +25⚡, +8t Street Festival & +16% Expo Charter'
                      : kind === 'cross_border_hsr'
                        ? 'Reward: +85🪙, +30📚, +10♥ Trust, +12% Transit Charter & lasting Corridor Trade boost'
                        : kind === 'clean_energy_grid'
                          ? 'Reward: +120🪙, +45📚, +12♥ Trust, +14% Green Grid Charter & carbon reduction boost'
                          : kind === 'continental_games'
                            ? 'Reward: +160🪙, +45📚, +25⚡, +10t Street Festival & +18% Tourism Magnet boost'
                            : 'Milestones: Orbital (+45🪙/+25📚) · Lunar (+70🪙/+40📚) · Station (+130🪙/+65📚)';
                  return `<div class="regional-card">
                    <strong>${def.icon} ${esc(def.title)}</strong>
                    <div class="insp-k">${esc(def.summary)}</div>
                    <div class="insp-k" style="margin-top:3px;color:#93c5fd;">${esc(rewardHint)}</div>
                    <div class="insp-k" style="margin-top:4px;">Mode: <strong>${def.mode === 'cooperative' ? 'Cooperative' : 'Contested'}</strong> · Min Era: Age ${def.minEra} · ${def.totalTicks}t${livingRivals.length === 0 ? ' · Requires ≥1 living rival' : ''}</div>
                    <button type="button" class="primary-btn" style="margin-top:6px;" data-mp-launch="${kind}" ${canLaunch ? '' : 'disabled'}>Launch Initiative</button>
                  </div>`;
                }).join('')}
              </div>`
        }
        ${
          completedMps.length > 0
            ? `<div class="insp-k" style="margin-top:6px;">Archive: ${completedMps
                .slice(-3)
                .map((c) => `${REGIONAL_MEGAPROJECT_DEFS[c.kind].icon} ${esc(c.title)} (${c.succeeded ? (c.winnerCivId ? esc(state.getCiv(c.winnerCivId)?.name ?? 'Complete') : 'Completed') : 'Expired'}, Yr ${c.completedYear})`)
                .join(' · ')}</div>`
            : ''
        }
      </section>
    `;

    this.pantheonBody.innerHTML =
      patronSection + victorySection + megaprojectSectionHtml + competitionBannerHtml + regionalSection + relicSection + civSections;

    this.pantheonBody.querySelectorAll<HTMLButtonElement>('[data-mp-launch]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const kind = btn.dataset.mpLaunch as RegionalMegaprojectKind;
        const res = state.launchRegionalMegaproject(kind);
        this.deps.onStateMutated(res.message, res.ok ? 'era' : 'click');
        this.renderPantheon();
      });
    });

    this.pantheonBody.querySelectorAll<HTMLButtonElement>('[data-mp-contrib]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const mode = (btn.dataset.mpContrib as 'gold' | 'materials' | 'lore') || 'gold';
        const res = state.contributeToRegionalMegaproject(mode);
        this.deps.onStateMutated(res.message, res.ok ? 'blessing' : 'click');
        this.renderPantheon();
      });
    });

    this.pantheonBody.querySelectorAll<HTMLButtonElement>('[data-mp-pact]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const pid = Number(btn.dataset.mpPact);
        const res = state.toggleJointMegaprojectPact(pid);
        this.deps.onStateMutated(res.message, res.ok ? 'blessing' : 'click');
        this.renderPantheon();
      });
    });

    this.pantheonBody.querySelectorAll<HTMLButtonElement>('[data-boost-bid]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const mode = (btn.dataset.boostBid as 'gold' | 'faith') || 'gold';
        const res = state.boostRegionalBid(mode);
        this.deps.onStateMutated(res.message, res.ok ? 'blessing' : 'click');
        this.renderPantheon();
      });
    });

    document.getElementById('btn-trigger-festival')?.addEventListener('click', () => {
      if (state.triggerStreetFestival()) {
        this.deps.onStateMutated(`${chosen.name} launched a Grand Street Festival & Parade!`, 'era');
        this.renderPantheon();
      } else {
        this.deps.onStateMutated('Unable to launch Street Festival yet.', 'click');
      }
    });

    this.pantheonBody.querySelectorAll<HTMLButtonElement>('[data-select-deity]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const aspect = btn.dataset.selectDeity as DeityAspectId;
        if (state.selectDeityAspect(aspect)) {
          this.deps.onStateMutated(
            `Consecrated Patron Deity Aspect: ${DEITY_ASPECT_DEFS[aspect].name}!`,
            'blessing'
          );
          this.renderPantheon();
        } else {
          this.deps.onStateMutated('Cannot switch Patron Deity Aspect right now.', 'click');
        }
      });
    });

    this.pantheonBody.querySelectorAll<HTMLButtonElement>('[data-toggle-relic]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const rid = btn.dataset.toggleRelic as WarRelicId;
        const res = state.toggleWarRelic(rid);
        this.deps.onStateMutated(res.message, res.ok ? 'blessing' : 'click');
        this.renderPantheon();
      });
    });

    this.pantheonBody.querySelectorAll<HTMLButtonElement>('[data-guide-civ]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = Number(btn.dataset.guideCiv);
        state.setChosenCiv(id);
        this.deps.onStateMutated(`Chosen Civ switched to ${state.getChosenCiv().name}`, 'click');
        this.renderPantheon();
      });
    });

    this.pantheonBody.querySelectorAll<HTMLButtonElement>('[data-jump-x]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.deps.focusTile({ x: Number(btn.dataset.jumpX), y: Number(btn.dataset.jumpY) });
        void closeTopLayer(this.pantheonDialog);
      });
    });

    this.pantheonBody.querySelectorAll<HTMLButtonElement>('[data-diplo-civ]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const otherId = Number(btn.dataset.diploCiv);
        const rel = btn.dataset.diploRel as RelationState;
        const chosenNow = state.getChosenCiv();
        const targetCiv = state.getCiv(otherId);
        const curRel = chosenNow.relations[otherId] ?? 'neutral';
        if (rel === 'neutral' && curRel === 'war') {
          if (state.pendingPeaceOffer?.fromCivId === otherId && state.acceptPeaceOffer()) {
            this.deps.onStateMutated('Peace signed.', 'blessing');
            this.renderPantheon();
            return;
          }
          if (
            !state.infiniteMana &&
            targetCiv?.isAlive &&
            targetCiv.vassalOf !== chosenNow.id &&
            !aiAcceptsPeaceOffer(state, targetCiv, chosenNow, 0)
          ) {
            const msg = 'Enemy refuses unilateral peace — send a Cultural Envoy, Diplomatic Gift, or turn the tide of battle';
            if (this.deps.onUiFeedback) this.deps.onUiFeedback(msg, 'alert');
            else this.deps.onStateMutated(msg, 'click');
            this.renderPantheon();
            return;
          }
        }
        if (!state.infiniteMana && rel === 'alliance' && curRel !== 'alliance') {
          const res = state.executeDiplomacyAction(otherId, 'alliance');
          this.deps.onStateMutated(res.message, res.ok ? 'blessing' : 'click');
          this.renderPantheon();
          return;
        }
        if (!state.infiniteMana && rel === 'trade' && curRel === 'war') {
          this.deps.onStateMutated('Sign Peace or Send Gift (30🪙) before opening a Trade Pact.', 'click');
          return;
        }
        if (!state.infiniteMana && rel === 'trade' && curRel !== 'trade') {
          const st = getStandingWith(chosenNow, otherId);
          if (st.embargoActive) {
            this.deps.onStateMutated('Lift the rival Tariff Embargo (scrub border smog or send a Cultural Envoy) before trading!', 'click');
            return;
          }
          if (st.trust < TRADE_PACT_TRUST_REQ) {
            this.deps.onStateMutated(`Need ${TRADE_PACT_TRUST_REQ}+ Trust (have ${st.trust}/100) — send a Gift or Cultural Envoy first.`, 'click');
            return;
          }
        }
        state.setDiplomacy(state.chosenCivId, otherId, rel);
        this.deps.onStateMutated(undefined, 'click');
        this.renderPantheon();
      });
    });

    this.pantheonBody.querySelectorAll<HTMLButtonElement>('[data-action-civ]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const otherId = Number(btn.dataset.actionCiv);
        const action = btn.dataset.diploAction as
          | 'alliance'
          | 'gift'
          | 'tribute'
          | 'vassalize'
          | 'annex_vassal'
          | 'envoy'
          | 'compact';
        const res = state.executeDiplomacyAction(otherId, action);
        this.deps.onStateMutated(res.message, res.ok ? 'blessing' : 'click');
        this.renderPantheon();
      });
    });

    this.pantheonBody.querySelectorAll<HTMLButtonElement>('[data-envoy-mission]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const otherId = Number(btn.dataset.envoyCiv);
        const mission = btn.dataset.envoyMission as EnvoyMissionKind;
        const res = state.dispatchEnvoyMission(otherId, mission);
        this.deps.onStateMutated(res.message, res.ok ? 'blessing' : 'click');
        this.renderPantheon();
      });
    });

    this.pantheonBody.querySelectorAll<HTMLButtonElement>('[data-sanction-civ]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const otherId = Number(btn.dataset.sanctionCiv);
        const res = state.toggleRivalSanction(otherId);
        this.deps.onStateMutated(
          res.ok
            ? res.sanctionActive
              ? 'Trade sanctions enacted.'
              : 'Trade sanctions lifted.'
            : res.reason,
          'click'
        );
        this.renderPantheon();
      });
    });

    this.pantheonBody.querySelectorAll<HTMLButtonElement>('[data-climate-accord]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const otherId = Number(btn.dataset.climateAccord);
        const res = state.toggleClimateAccord(otherId);
        if (res.ok) {
          this.deps.onStateMutated(res.message, res.active ? 'blessing' : 'click');
        } else if (this.deps.onUiFeedback) {
          this.deps.onUiFeedback(res.message, 'alert');
        } else {
          this.deps.onStateMutated(res.message, 'click');
        }
        this.renderPantheon();
      });
    });

    this.pantheonBody.querySelectorAll<HTMLButtonElement>('[data-climate-offer]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const offer = climateOfferFrom(state, Number(btn.dataset.climateOffer));
        if (!offer) return this.renderPantheon();
        this.pantheonDialog.close();
        this.openDilemma(offer);
      });
    });

    this.pantheonBody.querySelectorAll<HTMLButtonElement>('[data-carbon-tariff]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const otherId = Number(btn.dataset.carbonTariff);
        const res = state.toggleCarbonTariff(otherId);
        if (res.ok) {
          this.deps.onStateMutated(res.message, 'click');
        } else if (this.deps.onUiFeedback) {
          this.deps.onUiFeedback(res.message, 'alert');
        } else {
          this.deps.onStateMutated(res.message, 'click');
        }
        this.renderPantheon();
      });
    });

    this.pantheonBody.querySelectorAll<HTMLButtonElement>('[data-player-embargo]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const otherId = Number(btn.dataset.playerEmbargo);
        const res = state.togglePlayerTradeEmbargo(otherId);
        if (res.ok) {
          this.deps.onStateMutated(res.message, 'click');
        } else if (this.deps.onUiFeedback) {
          this.deps.onUiFeedback(res.message, 'alert');
        } else {
          this.deps.onStateMutated(res.message, 'click');
        }
        this.renderPantheon();
      });
    });

    this.pantheonBody.querySelectorAll<HTMLButtonElement>('[data-tourism-campaign]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const otherId = Number(btn.dataset.tourismCampaign);
        const res = state.launchTourismRivalryCampaign(otherId);
        if (res.ok) {
          this.deps.onStateMutated(res.message, 'blessing');
        } else if (this.deps.onUiFeedback) {
          this.deps.onUiFeedback(res.message, 'alert');
        } else {
          this.deps.onStateMutated(res.message, 'click');
        }
        this.renderPantheon();
      });
    });

    this.pantheonBody.querySelectorAll<HTMLButtonElement>('[data-relic-swap]').forEach((btn) => {
      btn.addEventListener('click', () => {
        // Nothing moves yet: show both relics (starting from a suggestion) and wait for the player to confirm.
        const otherId = Number(btn.dataset.relicSwap);
        if (this.relicSwapDraft?.civId === otherId) {
          this.relicSwapDraft = null;
        } else {
          const suggested = previewRelicSwap(state, state.chosenCivId, otherId);
          this.relicSwapDraft = {
            civId: otherId,
            giveId: suggested.ok ? suggested.given.id : '',
            takeId: suggested.ok ? suggested.received.id : '',
          };
        }
        this.renderPantheon();
      });
    });

    this.pantheonBody
      .querySelectorAll<HTMLSelectElement>('select[data-relic-swap-give], select[data-relic-swap-take]')
      .forEach((sel) => {
        sel.addEventListener('change', () => {
          const draft = this.relicSwapDraft;
          if (!draft) return;
          if (sel.dataset.relicSwapGive !== undefined) draft.giveId = sel.value;
          else draft.takeId = sel.value;
          // Updated in place, so the other choice and the keyboard focus stay where they are
          const summary = relicSwapSummary(state, state.chosenCivId, draft.civId, draft);
          const line = this.pantheonBody.querySelector('[data-relic-swap-summary]');
          if (line) line.textContent = summary.text;
          const confirm = this.pantheonBody.querySelector<HTMLButtonElement>('[data-relic-swap-confirm]');
          if (confirm) confirm.disabled = !summary.ready;
        });
      });

    this.pantheonBody.querySelectorAll<HTMLButtonElement>('[data-relic-swap-cancel]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.relicSwapDraft = null;
        this.renderPantheon();
      });
    });

    this.pantheonBody.querySelectorAll<HTMLButtonElement>('[data-relic-swap-confirm]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const draft = this.relicSwapDraft;
        if (!draft?.giveId || !draft.takeId) return;
        const res = state.swapDiplomaticRelic(draft.civId, draft.giveId, draft.takeId);
        if (res.ok) {
          this.relicSwapDraft = null;
          this.deps.onStateMutated(res.message, 'blessing');
        } else if (this.deps.onUiFeedback) {
          this.deps.onUiFeedback(res.message, 'alert');
        } else {
          this.deps.onStateMutated(res.message, 'click');
        }
        this.renderPantheon();
      });
    });

    this.pantheonBody.querySelectorAll<HTMLSelectElement>('select[data-colony-charter-key]').forEach((sel) => {
      sel.addEventListener('change', () => {
        const key = sel.dataset.colonyCharterKey!;
        const kind = sel.value as ColonyCharterKind;
        const res = state.assignColonyCharter(key, kind);
        this.deps.onStateMutated(
          res.ok ? `Assigned ${COLONY_CHARTER_DEFS[kind].label}.` : res.reason,
          'click'
        );
        this.renderPantheon();
      });
    });

    this.pantheonBody.querySelectorAll<HTMLButtonElement>('[data-bless-supply]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = Number(btn.dataset.blessSupply);
        const target = state.getCiv(id);
        if (!target) return;
        if (!state.spendFaith(20)) {
          this.deps.onStateMutated('Not enough Faith (need 20 ⚡)');
          return;
        }
        target.food += 60;
        target.wood += 50;
        target.stone += 40;
        target.gold += 30;
        state.addChronicle(`Divine Bounty showered food, timber, stone & gold upon ${target.name}!`, 'good', target.capital ?? undefined);
        this.deps.onStateMutated(`Blessed ${target.name} with stockpiles`, 'blessing');
        this.renderPantheon();
      });
    });
  }

  public openAges(): void {
    this.renderAges();
    if (!this.agesDialog.open) this.agesDialog.showModal();
  }

  private renderAges(): void {
    const state = this.deps.getState();
    const chosen = state.getChosenCiv();
    const eras: EraId[] = [1, 2, 3];

    const cards = eras
      .map((eid) => {
        const def = ERA_DEFS[eid];
        const unlocked = chosen.era >= eid;
        const current = chosen.era === eid;
        return `<section class="modal-section" style="border-color:${current ? '#fbbf24' : unlocked ? '#22c55e' : '#334155'}">
          <div class="advisor-top">
            <strong>${esc(def.name)}</strong>
            <span class="insp-v">${current ? 'CURRENT AGE' : unlocked ? 'Unlocked' : `Need ${def.knowledgeReq} Lore · ${def.popReq} Pop`}</span>
          </div>
          <div class="insp-k">${esc(def.description)}</div>
          <div class="insp-k" style="margin-top:4px;">
            Fleet: <strong>${esc(def.boatName)}</strong> / <strong>${esc(def.warshipName)}</strong> ·
            Sky: <strong>${esc(def.airshipName)}</strong> ·
            Forces: <strong>${esc(def.soldierName)}</strong> &amp; <strong>${esc(def.siegeName)}</strong> ·
            Wonder: <strong>${esc(def.wonderName)}</strong>
          </div>
        </section>`;
      })
      .join('');

    const activeAspect = chosen.deityAspect ?? state.deityAspect ?? null;
    const megaWonderCards = MEGA_WONDER_ORDER.map((mwId) => {
      const mw = MEGA_WONDER_DEFS[mwId];
      const status = getMegaWonderUnlockStatus(state, chosen, mwId, activeAspect);
      const toolId = `civ_${mwId}` as ToolId;
      return `<div class="mega-wonder-card ${status.unlocked ? 'unlocked' : ''}">
        <div>
          <div class="advisor-top">
            <strong>${mw.icon} ${esc(mw.name)} (${mw.width}×${mw.height})</strong>
            <span class="insp-k">${esc(ERA_DEFS[mw.minEra].shortName)}+</span>
          </div>
          <div class="insp-k">${esc(mw.summary)}</div>
          <div class="insp-k" style="margin-top:4px;">Affinity: <strong>${DEITY_ASPECT_DEFS[mw.favoredAspect].icon} ${esc(DEITY_ASPECT_DEFS[mw.favoredAspect].name)}</strong> · Status: <strong>${esc(status.reason)}</strong></div>
        </div>
        ${
          status.unlocked && this.deps.selectTool
            ? `<button type="button" class="primary-btn" data-select-megawonder="${toolId}">Select Blueprint</button>`
            : ''
        }
      </div>`;
    }).join('');

    const canAdvance = chosen.isAlive && chosen.era <= 2;
    this.agesBody.innerHTML = `
      <div class="ord-row">
        <div>
          <strong>${esc(chosen.name)}</strong> is currently in <strong>${esc(ERA_DEFS[chosen.era].name)}</strong>
          <div class="insp-k">Lore: ${Math.floor(chosen.knowledge)} · Population: ${chosen.population}</div>
        </div>
        ${
          canAdvance
            ? `<button type="button" id="btn-grant-epiphany" class="primary-btn">Grant Divine Epiphany (Advance Age · 40 ⚡)</button>`
            : `<span class="era-badge">${chosen.isAlive ? 'Pinnacle Reached!' : 'Realm Fallen'}</span>`
        }
      </div>
      ${cards}
      <section class="modal-section">
        <h3>🏛️ Bespoke 3×3–4×4 Era Mega-Wonders</h3>
        <div class="mega-wonder-grid">${megaWonderCards}</div>
      </section>
    `;

    this.agesBody.querySelectorAll<HTMLButtonElement>('[data-select-megawonder]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const tid = btn.dataset.selectMegawonder as ToolId | undefined;
        if (!tid || !this.deps.selectTool) return;
        const selectFn = this.deps.selectTool;
        void closeTopLayer(this.agesDialog).then(() => {
          selectFn(tid);
        });
      });
    });

    document.getElementById('btn-grant-epiphany')?.addEventListener('click', () => {
      const liveState = this.deps.getState();
      const liveChosen = liveState.getChosenCiv();
      if (!liveChosen.isAlive || liveChosen.era >= 3) {
        this.renderAges();
        const msg = !liveChosen.isAlive
          ? `${liveChosen.name} has fallen and cannot advance.`
          : `${liveChosen.name} has already reached ${ERA_DEFS[3].name}!`;
        if (this.deps.onUiFeedback) this.deps.onUiFeedback(msg, 'alert');
        else this.deps.onStateMutated(msg, 'click');
        return;
      }
      if (!liveState.infiniteMana && liveState.faith < 40) {
        const msg = 'Need 40 Faith (or enable Inf. Mana) to grant Divine Epiphany!';
        if (this.deps.onUiFeedback) this.deps.onUiFeedback(msg, 'alert');
        else this.deps.onStateMutated(msg, 'click');
        return;
      }
      if (liveState.grantEpiphany(liveChosen.id)) {
        liveState.spendFaith(40);
        this.deps.onStateMutated(`${liveChosen.name} advanced to ${ERA_DEFS[liveChosen.era].name}!`, 'era');
        this.renderAges();
      }
    });
  }

  public openOracles(): void {
    this.renderOracles();
    if (!this.oraclesDialog.open) this.oraclesDialog.showModal();
  }

  private renderOracles(): void {
    const state = this.deps.getState();
    const chosen = state.getChosenCiv();
    const reports = state.getOracles();
    const petition = state.pendingPetition;
    const dealsEff = computeActiveDealsEffects(chosen);
    const activeSet = new Set(dealsEff.activeIds);

    const petitionHtml = petition
      ? `<div class="advisor-card deal" style="border:1px solid var(--gold);background:rgba(120,53,15,0.22);margin-bottom:10px;padding:10px;border-radius:8px;">
          <div class="advisor-top">
            <strong>📋 Advisor Petition: ${esc(petition.title)}</strong>
            <span class="insp-k">${esc(petition.advisorName)} (${esc(petition.advisorRole)})</span>
          </div>
          <p style="margin:4px 0;">${esc(petition.description)}</p>
          <div class="insp-k" style="color:#86efac;">Upside: ${esc(petition.upsideSummary)}</div>
          <div class="insp-k" style="color:#fdba74;margin-bottom:6px;">Tradeoff: ${esc(petition.downsideSummary)}</div>
          <div style="display:flex;gap:8px;">
            <button type="button" class="primary-btn" data-deal-accept="${petition.dealId}">Sign Charter</button>
            <button type="button" class="secondary-btn" id="btn-decline-petition">Decline</button>
          </div>
        </div>`
      : '';

    const dealsHtml = `
      <section class="modal-section" style="margin-bottom:10px;">
        <div class="advisor-top" style="margin-bottom:6px;">
          <strong>💼 Municipal Business Deals &amp; Charters (${activeSet.size}/6 active · ${dealsEff.goldPerTick >= 0 ? '+' : ''}${dealsEff.goldPerTick.toFixed(1)}🪙/t)</strong>
        </div>
        <div class="regional-grid">
          ${BUSINESS_DEAL_ORDER.map((id) => {
            const def = BUSINESS_DEAL_DEFS[id];
            const isActive = activeSet.has(id);
            const eraOk = state.infiniteMana || chosen.era >= def.minEra;
            return `<div class="regional-card" style="${isActive ? 'border-color:var(--gold);' : ''}">
              <strong>${esc(def.title)}</strong>
              <div class="insp-k" style="color:#86efac;">${esc(def.upsideSummary)}</div>
              <div class="insp-k" style="color:#fdba74;">${esc(def.downsideSummary)}</div>
              <div style="margin-top:6px;">
                ${
                  isActive
                    ? `<button type="button" class="secondary-btn" data-deal-cancel="${id}">Repeal (-25% buyout)</button>`
                    : `<button type="button" class="primary-btn" data-deal-accept="${id}" ${eraOk ? '' : 'disabled'}>${eraOk ? `Sign (+${def.upfrontGold}🪙)` : `Requires Age ${def.minEra}`}</button>`
                }
              </div>
            </div>`;
          }).join('')}
        </div>
      </section>
    `;

    const dilemma = state.activeDilemma;
    const dilemmaHtml = dilemma
      ? `<div class="advisor-card deal" style="border:1px solid ${dilemma.isCrisis ? '#f87171' : 'var(--gold)'};background:${dilemma.isCrisis ? 'rgba(127,29,29,0.28)' : 'rgba(120,53,15,0.28)'};margin-bottom:10px;padding:10px;border-radius:8px;">
          <div class="advisor-top">
            <strong>${dilemma.isCrisis ? '🚨 Council Crisis' : '⚖️ Civic Dilemma Pending'}: ${esc(dilemma.title)}</strong>
            <span class="insp-k">${dilemma.isCrisis ? (dilemma.severity === 'urgent' ? 'Urgent Crisis' : 'Council Alert') : 'Civic Decree'}</span>
          </div>
          <p style="margin:4px 0;">${esc(dilemma.description)}</p>
          <div style="display:flex;gap:8px;margin-top:6px;">
            <button type="button" class="primary-btn" id="btn-open-pending-dilemma">${dilemma.isCrisis ? 'Convene Council' : 'Address Dilemma'}</button>
          </div>
        </div>`
      : '';

    const charterBuffs = (chosen.activeCharterBuffs ?? []).filter((b) => b.remainingTicks > 0);
    const oraclesFactionsHtml = `
      <section class="modal-section" style="margin-bottom:10px;">
        <div class="advisor-top">
          <strong>🏛️ Living Civic Factions &amp; Council Standing</strong>
          <span class="insp-k">${charterBuffs.length} Active Charter(s)</span>
        </div>
        ${this.buildFactionStandingsGridHtml(state, 'data-oracle-lobby-faction')}
      </section>
    `;

    this.oraclesBody.innerHTML =
      dilemmaHtml +
      petitionHtml +
      oraclesFactionsHtml +
      dealsHtml +
      reports
        .map(
          (r) => `<div class="advisor-card ${r.status}">
            <div class="advisor-top">
              <strong>${esc(r.name)} <span class="insp-k">(${esc(r.role)})</span></strong>
              ${
                r.focusTile
                  ? `<button type="button" class="secondary-btn" data-focus-x="${r.focusTile.x}" data-focus-y="${r.focusTile.y}">Jump to Site</button>`
                  : ''
              }
            </div>
            <p style="margin:4px 0;">${esc(r.summary)}</p>
            <ul style="margin:4px 0 0 18px;padding:0;color:#94a3b8;font-size:12px;">
              ${r.details.map((d) => `<li>${esc(d)}</li>`).join('')}
            </ul>
          </div>`
        )
        .join('');

    this.oraclesBody.querySelectorAll<HTMLButtonElement>('[data-deal-accept]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const dealId = btn.dataset.dealAccept as BusinessDealId;
        if (state.acceptDeal(dealId)) {
          this.renderOracles();
          this.deps.onStateMutated(`Signed "${BUSINESS_DEAL_DEFS[dealId].title}" charter!`, 'blessing');
        }
      });
    });

    this.oraclesBody.querySelectorAll<HTMLButtonElement>('[data-deal-cancel]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const dealId = btn.dataset.dealCancel as BusinessDealId;
        if (state.cancelDeal(dealId)) {
          this.renderOracles();
          this.deps.onStateMutated(`Repealed "${BUSINESS_DEAL_DEFS[dealId].title}".`, 'click');
        }
      });
    });

    this.oraclesBody.querySelectorAll<HTMLButtonElement>('[data-oracle-lobby-faction]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const fid = btn.dataset.oracleLobbyFaction as FactionId;
        const res = state.lobbyFaction(fid);
        this.renderOracles();
        this.deps.onStateMutated(res.message, res.ok ? 'blessing' : 'click');
      });
    });

    document.getElementById('btn-open-pending-dilemma')?.addEventListener('click', () => {
      const pending = state.activeDilemma;
      if (!pending) return;
      if (this.oraclesDialog.open) this.oraclesDialog.close('');
      this.openDilemma(pending);
    });

    document.getElementById('btn-decline-petition')?.addEventListener('click', () => {
      state.declinePetition();
      this.renderOracles();
      this.deps.onStateMutated('Petition archived.', 'click');
    });

    this.oraclesBody.querySelectorAll<HTMLButtonElement>('[data-focus-x]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.deps.focusTile({ x: Number(btn.dataset.focusX), y: Number(btn.dataset.focusY) });
        void closeTopLayer(this.oraclesDialog);
      });
    });
  }

  public openMiracles(): void {
    this.renderMiracles();
    if (!this.miraclesDialog.open) this.miraclesDialog.showModal();
  }

  private renderMiracles(): void {
    const state = this.deps.getState();
    const chosen = state.getChosenCiv();
    const center = chosen.capital ?? { x: Math.floor(MAP_SIZE / 2), y: Math.floor(MAP_SIZE / 2) };
    const bossCount = state.units.filter(
      (u) => u.role === 'dragon' || u.role === 'behemoth' || u.role === 'kraken'
    ).length;
    const tension = state.getWorldTension();
    const tierDef = WorldState.WORLD_TENSION_TIER_DEFS[tension.tier];
    const activePacing = state.warfarePacingMode;
    const activePacingDef = WorldState.WARFARE_PACING_DEFS[activePacing];
    const scoutAlert = state.pendingScoutAlert;

    this.miraclesBody.innerHTML = `
      <p style="margin:0;color:#94a3b8;">
        Channel immediate divine miracles around <strong>${esc(chosen.name)}</strong> (${center.x}, ${center.y}), or unleash mythic trials!
        Current active mythic bosses: <strong>${bossCount}</strong>.
      </p>
      ${
        scoutAlert
          ? `<div class="ord-row" style="border-color:#ef4444;background:rgba(239,68,68,0.14);margin-top:8px;">
              <div>
                <strong style="color:#fca5a5;">🔭 SCOUT WARNING (${esc(scoutAlert.direction)})</strong>
                <div class="insp-k">Hostile <strong>${esc(scoutAlert.kind)}</strong> (~${scoutAlert.estimatedStrength} strength) arriving in <strong>${scoutAlert.ticksUntilArrival} tick(s)</strong>! Raise Garrison Deterrence to push Tension &lt; 25 or rally squads.</div>
              </div>
            </div>`
          : ''
      }
      <section class="modal-section" style="margin-top:10px;">
        <div class="advisor-top">
          <strong>🛡️ Warfare &amp; Threat Pacing Mode</strong>
          <span class="insp-k" style="color:${tierDef.color};font-weight:600;">${tierDef.icon} World Tension: ${tension.score}/100 (${esc(tierDef.label)}) · Deterrence: -${tension.garrisonDeterrence}</span>
        </div>
        <div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:6px;">
          ${WorldState.WARFARE_PACING_ORDER.map((mode) => {
            const def = WorldState.WARFARE_PACING_DEFS[mode];
            const btnClass = mode === activePacing ? 'primary-btn' : 'secondary-btn';
            return `<button type="button" class="${btnClass}" data-miracles-pacing-mode="${mode}">${def.icon} ${esc(def.shortLabel)}</button>`;
          }).join('')}
        </div>
        <div class="insp-k" style="margin-top:6px;">
          <strong>${esc(activePacingDef.label)}:</strong> ${esc(activePacingDef.summary)}
        </div>
        <div class="insp-k" style="margin-top:3px;">
          Wealth Exposure: +${tension.unprotectedWealthFactor} · Diplomatic Friction: +${tension.diplomaticFrictionFactor} · Garrison Deterrence: -${tension.garrisonDeterrence} — ${esc(tension.driverSummary)}
        </div>
      </section>
      <div class="disaster-grid">
        ${(
          [
            { tool: 'summon_avatar', icon: '🪽', cls: 'primary-btn', label: () => 'Summon Divine Avatar' },
            { tool: 'sun_inspire', icon: '☀️', cls: 'primary-btn', label: () => 'Golden Age Inspiration' },
            { tool: 'rain_cloud', icon: '🌧️', cls: 'primary-btn', label: () => 'Quench & Rain Cloud' },
            { tool: 'spark_settlers', icon: '✨', cls: 'primary-btn', label: (b: ReturnType<typeof getAspectMiracleBonus>) => `Spark ${3 + b.extraUnits} Citizens` },
            { tool: 'volcano', icon: '🌋', cls: 'danger-action-btn', label: () => 'Erupt Volcano' },
            { tool: 'meteor_strike', icon: '☄️', cls: 'danger-action-btn', label: () => 'Meteor Impact' },
            { tool: 'spawn_dragon', icon: '🐉', cls: 'danger-action-btn', label: () => 'Elder Fire Drake' },
            { tool: 'spawn_behemoth', icon: '🗿', cls: 'danger-action-btn', label: () => 'Stone Behemoth' },
            { tool: 'spawn_kraken', icon: '🐙', cls: 'danger-action-btn', label: () => 'Abyssal Sea Kraken' },
          ] as const
        )
          .map((item) => {
            const bonus = getAspectMiracleBonus(
              chosen.deityAspect ?? state.deityAspect ?? null,
              chosen.deityPerkTier ?? 1,
              item.tool
            );
            const effCost = miracleFaithCost(chosen, item.tool);
            const recharging = state.infiniteMana ? 0 : miracleRechargeRemaining(state.civs, item.tool, state.totalTicks);
            const price = recharging > 0 ? `⏳ ready in ${recharging} tick${recharging === 1 ? '' : 's'}` : `${effCost} ⚡`;
            return `<button type="button" class="${item.cls}" data-quick-power="${item.tool}" ${
              bonus.empowered ? `title="${esc(bonus.summary)}" style="box-shadow:0 0 0 1px rgba(251,191,36,0.55);"` : ''
            }>${item.icon} ${bonus.empowered ? '✨ ' : ''}${esc(item.label(bonus))} (${price})</button>`;
          })
          .join('')}
      </div>
      <section class="modal-section" style="margin-top:10px;">
        <div class="advisor-top">
          <strong>🚨 Timed Invasion Trials (Drop Champion War Relics)</strong>
          <span class="insp-k">Slay the Warlord / Titan to claim a War Relic!</span>
        </div>
        <div class="disaster-grid" style="margin-top:6px;">
          <button type="button" class="danger-action-btn" data-trigger-invasion="raider_fleet">🏴‍☠️ Corsair Armada Raid</button>
          <button type="button" class="danger-action-btn" data-trigger-invasion="warband">🔥 Iron Horde Warband</button>
          <button type="button" class="danger-action-btn" data-trigger-invasion="titan_siege">⚡ Mythic Titan Siege</button>
        </div>
      </section>
      <div class="ord-row">
        <div>
          <strong>Daylight Time</strong>
          <div class="insp-k">Jump lighting between Dawn, High Noon, Sunset, or Starlit Night.</div>
        </div>
        <div style="display:flex;gap:4px;">
          <button type="button" class="secondary-btn" data-set-day="0.28">Noon</button>
          <button type="button" class="secondary-btn" data-set-day="0.76">Sunset</button>
          <button type="button" class="secondary-btn" data-set-day="0.96">Night</button>
        </div>
      </div>
    `;

    this.miraclesBody
      .querySelectorAll<HTMLButtonElement>('[data-miracles-pacing-mode]')
      .forEach((btn) => {
        btn.addEventListener('click', () => {
          const mode = btn.dataset.miraclesPacingMode as import('../types.ts').WarfarePacingMode;
          state.setWarfarePacingMode(mode);
          this.deps.onStateMutated(
            `Warfare pacing set to ${WorldState.WARFARE_PACING_DEFS[mode].label}`,
            'click'
          );
          this.renderMiracles();
        });
      });

    this.miraclesBody.querySelectorAll<HTMLButtonElement>('[data-quick-power]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const power = btn.dataset.quickPower as
          | 'summon_avatar'
          | 'sun_inspire'
          | 'rain_cloud'
          | 'spark_settlers'
          | 'volcano'
          | 'meteor_strike'
          | 'spawn_dragon'
          | 'spawn_behemoth'
          | 'spawn_kraken';
        const offset: Coord =
          power === 'volcano' ||
          power === 'meteor_strike' ||
          power === 'spawn_dragon' ||
          power === 'spawn_behemoth' ||
          power === 'spawn_kraken'
            ? { x: Math.min(MAP_SIZE - 2, center.x + 6), y: Math.min(MAP_SIZE - 2, center.y + 4) }
            : center;
        const res = state.applyToolToTiles(power, [offset]);
        if (res.appliedCount > 0) {
          this.deps.focusTile(offset);
          this.deps.onStateMutated(
            res.reason,
            res.sound === 'blessing' ? 'blessing' : res.sound === 'roar' ? 'roar' : 'thunder'
          );
          void closeTopLayer(this.miraclesDialog);
        } else {
          this.deps.onStateMutated(res.reason ?? 'Insufficient Faith');
        }
      });
    });

    this.miraclesBody.querySelectorAll<HTMLButtonElement>('[data-trigger-invasion]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const kind = btn.dataset.triggerInvasion as InvasionKind;
        const res = state.triggerTrialInvasion(kind);
        if (res.status === 'spawned') {
          const inv = res.invasion;
          this.deps.focusTile({ x: inv.spawnX, y: inv.spawnY });
          this.deps.onStateMutated(`${inv.title} sighted from the ${inv.direction}!`, 'roar');
          void closeTopLayer(this.miraclesDialog);
        } else if (res.status === 'already_active') {
          // No new raid spawned: show the one already under way instead of announcing a fake one.
          const inv = res.invasion;
          this.deps.focusTile({ x: inv.spawnX, y: inv.spawnY });
          this.deps.onStateMutated(`${inv.title} is already under way. Deal with it first.`, 'click');
          void closeTopLayer(this.miraclesDialog);
        } else {
          this.deps.onStateMutated('No raiders could find a landing site for this trial.', 'click');
        }
      });
    });

    this.miraclesBody.querySelectorAll<HTMLButtonElement>('[data-set-day]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.dayTime = Number(btn.dataset.setDay);
        state.autoCycleDay = false;
        this.deps.onStateMutated('Adjusted celestial time', 'click');
      });
    });
  }

  public openWorld(): void {
    this.saveNameDirty = false;
    this.renderWorld();
    if (!this.worldDialog.open) this.worldDialog.showModal();
  }

  private renderWorld(): void {
    const state = this.deps.getState();
    const tension = state.getWorldTension();
    const tierDef = WorldState.WORLD_TENSION_TIER_DEFS[tension.tier];
    const activePacing = state.warfarePacingMode;
    const activePacingDef = WorldState.WARFARE_PACING_DEFS[activePacing];
    const scoutAlert = state.pendingScoutAlert;
    const crisis = state.getCrisisSettings();
    const crisesMasterOn = crisis.enabled;
    const crisisNote = !crisesMasterOn
      ? 'Crises off — relaxed mode. No blackouts, stockouts, raids, AI wars on you or plagues.'
      : anyCrisisDisabled(state)
        ? `Some crises off — ${CRISIS_KINDS.filter((k) => !isCrisisEnabled(state, k)).length} of ${CRISIS_KINDS.length} disabled.`
        : 'All crises on (default).';
    const yearPreset = presetForYearLength(state.yearLengthTicks);
    const yearNote = yearPreset
      ? yearPreset.summary
      : `Custom: one season cycle every ${formatTicksAsRealTime(state.yearLengthTicks)}.`;

    this.worldBody.innerHTML = `
      <section class="modal-section">
        <h3>World Name</h3>
        <div style="display:flex;gap:8px;">
          <input type="text" id="world-name-input" class="text-input" value="${esc(state.worldName)}" maxlength="32" />
          <button type="button" id="btn-rename-world" class="primary-btn">Rename</button>
        </div>
      </section>

      ${this.renderSavedGamesSection(state)}

      <!-- [review-fix] new-world picker moved up, right under Saved Games and above the pacing, crisis, calendar and scenario sections, so it is not buried at the bottom -->
      <section class="modal-section">
        <h3>Generate New ${MAP_SIZE}×${MAP_SIZE} World (${(MAP_SIZE * MAP_SIZE).toLocaleString()} Tiles)</h3>
        ${renderPlayModePickerHtml('world', getNewWorldSetup())}
        <div class="preset-grid">
          <button type="button" id="btn-load-sc3k-showcase" class="primary-btn">🏙️ SimCity 3000 Showcase Metropolis</button>
          ${renderPresetCards() /* [feat-worldgen-terraform] picker with map thumbnails */}
        </div>
        <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;margin-top:6px;">
          <button type="button" id="btn-reroll-world-seed" class="mini-btn" title="Roll a new map shape for every preset">🎲 New map shapes</button>
          <button type="button" id="btn-open-map-studio" class="primary-btn">🗺️ Open Map Generator Studio…</button>
        </div>
      </section>

      <section class="modal-section">
        <h3>🛡️ Warfare &amp; Threat Pacing Mode</h3>
        ${
          scoutAlert
            ? `<div class="ord-row" style="border-color:#ef4444;background:rgba(239,68,68,0.14);margin-bottom:8px;">
                <div>
                  <strong style="color:#fca5a5;">🔭 SCOUT WARNING (${esc(scoutAlert.direction)})</strong>
                  <div class="insp-k">Hostile <strong>${esc(scoutAlert.kind)}</strong> (~${scoutAlert.estimatedStrength} strength) arriving in <strong>${scoutAlert.ticksUntilArrival} tick(s)</strong>!</div>
                </div>
              </div>`
            : ''
        }
        <div style="display:flex;gap:6px;flex-wrap:wrap;">
          ${WorldState.WARFARE_PACING_ORDER.map((mode) => {
            const def = WorldState.WARFARE_PACING_DEFS[mode];
            const btnClass = mode === activePacing ? 'primary-btn' : 'secondary-btn';
            return `<button type="button" class="${btnClass}" data-world-pacing-mode="${mode}">${def.icon} ${esc(def.shortLabel)}</button>`;
          }).join('')}
        </div>
        <div class="insp-k" style="margin-top:6px;">
          <strong style="color:${tierDef.color};">${tierDef.icon} World Tension: ${tension.score}/100 (${esc(tierDef.label)})</strong>
          · Unprotected Wealth: +${tension.unprotectedWealthFactor}
          · Diplomatic Friction: +${tension.diplomaticFrictionFactor}
          · Garrison Deterrence: -${tension.garrisonDeterrence}
        </div>
        <div class="insp-k" style="margin-top:3px;">
          ${esc(tension.driverSummary)} — <em>${esc(activePacingDef.summary)}</em>
        </div>
      </section>

      <section class="modal-section">
        <h3>🌿 Crises</h3>
        <div class="ord-row">
          <div>
            <strong>All Crises (master switch)</strong>
            <div class="insp-k">Off removes the penalties too, not just the warnings, for every civ. Overrides the switches below.</div>
          </div>
          <button type="button" class="${crisesMasterOn ? 'primary-btn' : 'secondary-btn'}" data-crisis-master="1" aria-pressed="${crisesMasterOn ? 'true' : 'false'}">${crisesMasterOn ? 'On' : 'Off'}</button>
        </div>
        <div class="insp-k" style="margin:4px 0 6px;color:${crisesMasterOn && !anyCrisisDisabled(state) ? '#94a3b8' : '#4ade80'};font-weight:600;">${esc(crisisNote)}</div>
        ${CRISIS_KINDS.map((kind) => {
          const def = CRISIS_DEFS[kind];
          const own = crisis[kind];
          return `<div class="ord-row${crisesMasterOn ? '' : ' crisis-row-muted'}">
            <div>
              <strong>${esc(def.label)}</strong>
              <div class="insp-k">${esc(def.summary)}</div>
            </div>
            <button type="button" class="${own ? 'primary-btn' : 'secondary-btn'}" data-crisis-kind="${kind}" aria-pressed="${own ? 'true' : 'false'}">${own ? 'On' : 'Off'}</button>
          </div>`;
        }).join('')}
      </section>

      <section class="modal-section">
        <h3>📅 Calendar Pace</h3>
        <div class="insp-k">How long one season cycle (Spring → Winter) lasts at 1× speed. A longer cycle makes each season's effects last longer: seasonal power and water demand, harvest and growth bonuses stay in force for the whole season. The year number (one gameplay year every ${esc(formatTicksAsRealTime(state.paceYearTicks))}), raid timers, deal cooldowns and AI rivals keep their usual pace.</div>
        <div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:6px;">
          ${YEAR_LENGTH_PRESETS.map((p) => {
            const on = p.ticks === state.yearLengthTicks;
            return `<button type="button" class="${on ? 'primary-btn' : 'secondary-btn'}" data-year-length="${p.ticks}" aria-pressed="${on ? 'true' : 'false'}"${state.activeScenario ? ' disabled' : ''}>${esc(p.label)}</button>`;
          }).join('')}
        </div>
        <div class="insp-k" style="margin-top:4px;">${esc(yearNote)} Today: <strong>${esc(formatGameDate(state.paceYear, state.season))}</strong>.</div>
        <div class="insp-k">${state.activeScenario ? 'Scenarios always run on the Classic 12-tick season cycle and 12-tick years, so this setting is locked while one is active.' : 'Scenarios always run on the Classic year. Otherwise your choice is remembered on this device and used for every world you start or load, saves included.'}</div>
      </section>

      <section class="modal-section">
        <h3>Curated Urban &amp; Transit Scenarios</h3>
        <div class="regional-grid">
          ${SCENARIO_ORDER.map((sid) => {
            const scDef = SCENARIO_DEFS[sid];
            return `<div class="regional-card">
              <strong>🏆 ${esc(scDef.title)}</strong>
              <div class="insp-k">${esc(scDef.summary)}</div>
              <div class="insp-k" style="margin-top:4px;">${esc(scenarioDurationLabel(scDef))} limit (at 1×) · +${scDef.startingGoldBonus}🪙 Grant</div>
              <button type="button" class="primary-btn" style="margin-top:6px;" data-scenario-id="${sid}">Launch Scenario</button>
            </div>`;
          }).join('')}
        </div>
      </section>


    `;

    const commitWorldRename = (): void => {
      const inp = document.getElementById('world-name-input') as HTMLInputElement | null;
      const val = inp?.value.trim() ?? '';
      if (val) {
        state.worldName = val;
        const saveInp = document.getElementById('save-new-name') as HTMLInputElement | null;
        if (saveInp && !this.saveNameDirty) saveInp.value = val;
        this.deps.onStateMutated(`World renamed to ${val}`, 'click');
      }
    };
    document.getElementById('btn-rename-world')?.addEventListener('click', commitWorldRename);
    const worldNameInp = document.getElementById('world-name-input') as HTMLInputElement | null;
    worldNameInp?.addEventListener('input', () => {
      const saveInp = document.getElementById('save-new-name') as HTMLInputElement | null;
      if (saveInp && !this.saveNameDirty) saveInp.value = worldNameInp.value;
    });
    worldNameInp?.addEventListener('keydown', (ev) => {
      if (ev.key === 'Enter') {
        ev.preventDefault();
        commitWorldRename();
      }
    });

    this.worldBody
      .querySelectorAll<HTMLButtonElement>('[data-world-pacing-mode]')
      .forEach((btn) => {
        btn.addEventListener('click', () => {
          const mode = btn.dataset.worldPacingMode as import('../types.ts').WarfarePacingMode;
          state.setWarfarePacingMode(mode);
          this.deps.onStateMutated(
            `Warfare pacing set to ${WorldState.WARFARE_PACING_DEFS[mode].label}`,
            'click'
          );
          this.renderWorld();
        });
      });

    this.worldBody.querySelectorAll<HTMLButtonElement>('[data-crisis-master]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const next = state.setCrisisSettings({ enabled: !state.getCrisisSettings().enabled });
        this.deps.onStateMutated(next.enabled ? 'Crises switched back on' : 'Crises off — relaxed mode', 'click');
        this.renderWorld();
      });
    });

    this.worldBody.querySelectorAll<HTMLButtonElement>('[data-crisis-kind]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const kind = btn.dataset.crisisKind as (typeof CRISIS_KINDS)[number];
        if (!CRISIS_KINDS.includes(kind)) return;
        const next = state.setCrisisSettings({ [kind]: !state.getCrisisSettings()[kind] });
        this.deps.onStateMutated(
          `${CRISIS_DEFS[kind].label} ${next[kind] ? 'on' : 'off'}${next.enabled ? '' : ' (master switch is off)'}`,
          'click'
        );
        this.renderWorld();
      });
    });

    this.worldBody.querySelectorAll<HTMLButtonElement>('[data-year-length]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const ticks = Number(btn.dataset.yearLength);
        const preset = presetForYearLength(ticks);
        if (!preset || state.activeScenario) return;
        state.setYearLengthTicks(ticks);
        setYearLengthPreference(ticks); // the player's choice wins over a save's (CALENDAR_DEFAULTS)
        this.deps.onStateMutated(`Calendar pace set to ${preset.label} per season cycle`, 'click');
        this.renderWorld();
      });
    });

    // New worlds use the player's calendar pace (not the current world's, which is Classic during a scenario).
    const keepYearLength = CALENDAR_DEFAULTS.playerYearLengthTicks ?? CALENDAR_DEFAULTS.yearLengthTicks;

    wirePlayModePicker(this.worldBody, 'world', () => {
      this.deps.onUiFeedback?.(undefined, 'click');
    });

    this.worldBody.querySelectorAll<HTMLButtonElement>('[data-scenario-id]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const sid = btn.dataset.scenarioId as ScenarioId;
        const scDef = SCENARIO_DEFS[sid];
        const next = new WorldState(scDef.preset, scDef.seed);
        next.startScenario(sid); // runs on the Classic year whatever the player's pace
        this.deps.replaceState(next, scDef.preset, scDef.title);
        void closeTopLayer(this.worldDialog);
      });
    });

    document.getElementById('btn-load-sc3k-showcase')?.addEventListener('click', () => {
      const next = createShowcaseMetropolis();
      next.setYearLengthTicks(keepYearLength);
      this.deps.replaceState(next, 'living_pantheon', 'SimCity 3000 Showcase');
      void closeTopLayer(this.worldDialog);
    });

    this.worldBody.querySelectorAll<HTMLButtonElement>('[data-preset]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const preset = btn.dataset.preset as MapPreset;
        const seed = pickerSeed; // [feat-worldgen-terraform] the seed the thumbnail showed
        const next = new WorldState(preset, seed, false, toWorldOptions(getNewWorldSetup()));
        next.setYearLengthTicks(keepYearLength);
        rerollPickerSeed(); // [feat-worldgen-terraform] next time the picker opens it shows fresh shapes
        this.deps.replaceState(next, preset);
        void closeTopLayer(this.worldDialog);
      });
    });

    // [feat-worldgen-terraform]
    paintPresetThumbs(this.worldBody, () => this.worldDialog.open);
    document.getElementById('btn-reroll-world-seed')?.addEventListener('click', () => {
      rerollPickerSeed();
      paintPresetThumbs(this.worldBody, () => this.worldDialog.open);
    });
    document.getElementById('btn-open-map-studio')?.addEventListener('click', () => {
      const openStudio = this.deps.openMapGenerator;
      if (!openStudio) return;
      void closeTopLayer(this.worldDialog).then(() => {
        openStudio();
      });
    });
    // [/feat-worldgen-terraform]

    this.wireSavedGames();
  }

  // ---- Saved Games (several saves in browser storage) ----

  private renderSavedGamesSection(state: WorldState): string {
    const api = this.deps.saveSlots;
    if (!api) {
      return `<section class="modal-section">
        <h3>Save &amp; Restore</h3>
        <div style="display:flex;gap:8px;flex-wrap:wrap;">
          <button type="button" id="btn-save-local" class="primary-btn">Save to Browser</button>
          <button type="button" id="btn-load-local" class="secondary-btn">Load Browser Save</button>
        </div>
      </section>`;
    }
    const slots = api.list();
    const activeId = api.activeId();
    const usedMb = api.totalBytes() / 1_000_000;
    const rows = slots.map((slot) => this.renderSavedGameRow(slot, slot.id === activeId)).join('');
    return `<section class="modal-section" id="saved-games-section" aria-labelledby="saved-games-title">
      <h3 id="saved-games-title">💾 Saved Games</h3>
      <div class="insp-k">Each saved game keeps its own map and city. Your city autosaves into the slot marked Playing; starting a new world or loading another save never overwrites it.
        <kbd>Ctrl/⌘+S</kbd> saves now.</div>
      <div class="save-new-row">
        <label for="save-new-name" class="sr-only">Name for a new saved game</label>
        <input type="text" id="save-new-name" class="text-input" maxlength="48" value="${esc(state.worldName)}" autocomplete="off" />
        <button type="button" id="btn-save-new" class="primary-btn">Save as new</button>
        <button type="button" id="btn-import-save" class="secondary-btn" title="Load a saved game from a .json file you exported">Import file…</button>
        <input type="file" id="save-import-file" accept=".json,application/json" hidden />
      </div>
      <div id="save-slots-note" class="save-slots-note${this.savesNoteBad ? ' save-slots-note-bad' : ''}" role="status" aria-live="polite">${esc(this.savesNote)}</div>
      ${
        rows
          ? `<ul class="save-slot-list" aria-label="Saved games">${rows}</ul>`
          : `<p class="insp-k">No saved games yet. Press <strong>Save as new</strong>, or just play: your city autosaves.</p>`
      }
      <div class="insp-k">Saved games use about ${usedMb.toFixed(1)} MB of your browser's storage (browsers allow roughly 5–10 MB). If it fills up, export a game to a file and delete it here.</div>
    </section>`;
  }

  private renderSavedGameRow(slot: SaveSlotInfo, isActive: boolean): string {
    const editing = this.savesEditing?.id === slot.id ? this.savesEditing.mode : null;
    const ageRoman = slot.era ? ['I', 'II', 'III'][slot.era - 1] : undefined;
    const bits = [
      slot.mapLabel ? esc(slot.mapLabel) : null,
      slot.seed != null ? `seed ${slot.seed}` : null,
      ageRoman ? `Age ${ageRoman}` : null,
      slot.population != null ? `${slot.population.toLocaleString()} pop` : null,
      slot.year != null ? `Year ${slot.year}` : null,
      formatSavedAt(slot.savedAt),
      `${(slot.bytes / 1_000_000).toFixed(1)} MB`,
    ].filter(Boolean);
    const nameEsc = esc(slot.name);
    const id = esc(slot.id);
    let body: string;
    if (editing === 'rename') {
      body = `<div class="save-slot-edit">
        <label for="save-rename-${id}" class="sr-only">New name for ${nameEsc}</label>
        <input type="text" id="save-rename-${id}" class="text-input" maxlength="48" value="${nameEsc}" data-save-rename-input="${id}" />
        <button type="button" class="primary-btn" data-save-act="rename-ok" data-slot-id="${id}">Rename</button>
        <button type="button" class="secondary-btn" data-save-act="cancel" data-slot-id="${id}">Cancel</button>
      </div>`;
    } else if (editing === 'delete') {
      body = `<div class="save-slot-edit">
        <span class="save-slot-warn">Delete “${nameEsc}”? This cannot be undone.${isActive ? ' The game you are playing stays open and will save to a new slot.' : ''}</span>
        <button type="button" class="danger-action-btn" data-save-act="delete-ok" data-slot-id="${id}">Delete</button>
        <button type="button" class="secondary-btn" data-save-act="cancel" data-slot-id="${id}">Keep it</button>
      </div>`;
    } else if (editing === 'overwrite') {
      body = `<div class="save-slot-edit">
        <span class="save-slot-warn">Replace “${nameEsc}” with the city you are playing now?</span>
        <button type="button" class="danger-action-btn" data-save-act="overwrite-ok" data-slot-id="${id}">Replace</button>
        <button type="button" class="secondary-btn" data-save-act="cancel" data-slot-id="${id}">Cancel</button>
      </div>`;
    } else {
      body = `<div class="save-slot-actions">
        ${isActive ? '' : `<button type="button" class="primary-btn" data-save-act="load" data-slot-id="${id}" aria-label="Load ${nameEsc}">Load</button>`}
        <button type="button" class="${isActive ? 'primary-btn' : 'secondary-btn'}" data-save-act="${isActive ? 'save-now' : 'overwrite'}" data-slot-id="${id}" aria-label="${isActive ? 'Save now to' : 'Save current city over'} ${nameEsc}">${isActive ? 'Save now' : 'Save here'}</button>
        <button type="button" class="secondary-btn" data-save-act="rename" data-slot-id="${id}" aria-label="Rename ${nameEsc}">Rename</button>
        <button type="button" class="secondary-btn" data-save-act="duplicate" data-slot-id="${id}" aria-label="Duplicate ${nameEsc}">Duplicate</button>
        <button type="button" class="secondary-btn" data-save-act="export" data-slot-id="${id}" aria-label="Export ${nameEsc} to a file">Export</button>
        <button type="button" class="secondary-btn" data-save-act="delete" data-slot-id="${id}" aria-label="Delete ${nameEsc}">Delete</button>
      </div>`;
    }
    return `<li class="save-slot${isActive ? ' save-slot-active' : ''}" data-slot-row="${id}">
      <div class="save-slot-main">
        <strong class="save-slot-name">${nameEsc}</strong>${isActive ? ' <span class="save-slot-badge">Playing</span>' : ''}
        <div class="insp-k">${bits.join(' · ')}</div>
      </div>
      ${body}
    </li>`;
  }

  private setSavesNote(text: string, bad = false): void {
    this.savesNote = text;
    this.savesNoteBad = bad;
  }

  private applySaveResult(res: SaveResult, okText: string): boolean {
    if (res.ok) this.setSavesNote(okText);
    else this.setSavesNote(res.message, true);
    return res.ok;
  }

  private wireSavedGames(): void {
    const api = this.deps.saveSlots;
    if (!api) {
      document.getElementById('btn-save-local')?.addEventListener('click', () => {
        this.deps.saveToLocalStorage();
      });
      document.getElementById('btn-load-local')?.addEventListener('click', () => {
        if (this.deps.loadFromLocalStorage()) {
          void closeTopLayer(this.worldDialog);
        }
      });
      return;
    }

    const refocus = (selector: string): void => {
      this.renderWorld();
      (this.worldBody.querySelector(selector) as HTMLElement | null)?.focus();
    };

    const saveNewInput = document.getElementById('save-new-name') as HTMLInputElement | null;
    saveNewInput?.addEventListener('input', () => {
      this.saveNameDirty = true;
    });
    saveNewInput?.addEventListener('keydown', (ev) => {
      if (ev.key === 'Enter') {
        ev.preventDefault();
        document.getElementById('btn-save-new')?.click();
      }
    });
    document.getElementById('btn-save-new')?.addEventListener('click', () => {
      const input = document.getElementById('save-new-name') as HTMLInputElement | null;
      const res = api.saveAsNew((input?.value ?? '').trim() || this.deps.getState().worldName);
      this.saveNameDirty = false;
      this.applySaveResult(res, res.ok ? `Saved as “${res.slot.name}”.` : '');
      this.savesEditing = null;
      refocus('#btn-save-new');
    });

    const fileInput = document.getElementById('save-import-file') as HTMLInputElement | null;
    document.getElementById('btn-import-save')?.addEventListener('click', () => fileInput?.click());
    fileInput?.addEventListener('change', () => {
      const file = fileInput.files?.[0];
      if (!file) return;
      void api.importFromFile(file).then((res) => {
        this.applySaveResult(res, res.ok ? `Imported “${res.slot.name}”. Press Load to play it.` : '');
        refocus('#btn-import-save');
      });
    });

    this.worldBody.querySelectorAll<HTMLButtonElement>('[data-save-act]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = btn.dataset.slotId ?? '';
        const act = btn.dataset.saveAct;
        const slotBtn = `[data-slot-id="${id}"]`;
        const nameOf = (): string => api.list().find((x) => x.id === id)?.name ?? 'saved game';
        switch (act) {
          case 'load':
            if (api.load(id)) void closeTopLayer(this.worldDialog);
            return;
          case 'save-now': {
            const res = api.saveInto(id);
            this.applySaveResult(res, res.ok ? `Saved “${res.slot.name}”.` : '');
            refocus(`[data-save-act="save-now"]${slotBtn}`);
            return;
          }
          case 'overwrite':
            this.savesEditing = { id, mode: 'overwrite' };
            refocus(`[data-save-act="overwrite-ok"]${slotBtn}`);
            return;
          case 'overwrite-ok': {
            const res = api.saveInto(id);
            this.savesEditing = null;
            this.applySaveResult(res, res.ok ? `Replaced “${res.slot.name}” with your current city.` : '');
            refocus(`[data-save-act="save-now"]${slotBtn}`);
            return;
          }
          case 'rename':
            this.savesEditing = { id, mode: 'rename' };
            refocus(`[data-save-rename-input="${id}"]`);
            return;
          case 'rename-ok': {
            const input = this.worldBody.querySelector<HTMLInputElement>(`[data-save-rename-input="${id}"]`);
            const res = api.rename(id, input?.value ?? '');
            if (res.ok) this.savesEditing = null;
            this.applySaveResult(res, res.ok ? `Renamed to “${res.slot.name}”.` : '');
            refocus(res.ok ? `[data-save-act="rename"]${slotBtn}` : `[data-save-rename-input="${id}"]`);
            return;
          }
          case 'duplicate': {
            const res = api.duplicate(id);
            this.applySaveResult(res, res.ok ? `Duplicated as “${res.slot.name}”.` : '');
            refocus('#btn-save-new');
            return;
          }
          case 'export': {
            const ok = api.exportToFile(id);
            this.setSavesNote(ok ? `Exported “${nameOf()}”.` : 'Could not export that saved game.', !ok);
            refocus(`[data-save-act="export"]${slotBtn}`);
            return;
          }
          case 'delete':
            this.savesEditing = { id, mode: 'delete' };
            refocus(`[data-save-act="cancel"]${slotBtn}`);
            return;
          case 'delete-ok': {
            const name = nameOf();
            const gone = api.remove(id);
            this.savesEditing = null;
            this.setSavesNote(gone ? `Deleted “${name}”.` : 'That saved game was already gone.', !gone);
            refocus('#btn-save-new');
            return;
          }
          case 'cancel':
            this.savesEditing = null;
            refocus(`[data-save-act="rename"]${slotBtn}`);
            return;
        }
      });
    });
    this.worldBody.querySelectorAll<HTMLInputElement>('[data-save-rename-input]').forEach((inp) => {
      inp.addEventListener('keydown', (ev) => {
        if (ev.key === 'Enter') {
          ev.preventDefault();
          this.worldBody.querySelector<HTMLButtonElement>('[data-save-act="rename-ok"]')?.click();
        } else if (ev.key === 'Escape') {
          ev.preventDefault();
          ev.stopPropagation();
          const slotId = this.savesEditing?.id ?? '';
          this.savesEditing = null;
          this.renderWorld();
          if (slotId) {
            const safeId = typeof CSS !== 'undefined' && typeof CSS.escape === 'function' ? CSS.escape(slotId) : slotId.replace(/["\\]/g, '\\$&');
            this.worldBody.querySelector<HTMLButtonElement>(`[data-save-act="rename"][data-slot-id="${safeId}"]`)?.focus();
          }
        }
      });
    });
  }

  public openBridgePickerDialog(
    spans: ReadonlyArray<{ spanLen: number; waterDepth: 'shallow' | 'deep' }>,
    onChoose: (kind: BridgeKind, remember: boolean) => void,
    onCancel?: (reason: string) => void,
    opts?: { isRail?: boolean }
  ): void {
    const dlg = document.getElementById('bridge-picker-dialog') as HTMLDialogElement | null;
    const summaryEl = document.getElementById('bridge-picker-summary');
    const optionsEl = document.getElementById('bridge-picker-options');
    const rememberChk = document.getElementById('bridge-remember-chk') as HTMLInputElement | null;
    if (!dlg || !summaryEl || !optionsEl || spans.length === 0) return;

    const state = this.deps.getState();
    const chosen = state.getChosenCiv();
    const ctx = { era: chosen.era, infiniteMana: state.infiniteMana, isRail: Boolean(opts?.isRail) };
    // A kind must carry EVERY span of the drag, not just the first one.
    const problemFor = (bk: BridgeKind): string | null => {
      for (const span of spans) {
        const p = bridgeKindProblem(bk, span, ctx);
        if (p) return p;
      }
      return null;
    };
    const totalTiles = spans.reduce((n, s) => n + s.spanLen, 0);
    const longest = spans.reduce((m, s) => Math.max(m, s.spanLen), 0);
    const anyDeep = spans.some((s) => s.waterDepth === 'deep');
    const problems = new Map<BridgeKind, string | null>(BRIDGE_KIND_ORDER.map((bk) => [bk, problemFor(bk)]));

    if (![...problems.values()].some((p) => p === null)) {
      // Nothing can carry it: say why rather than showing a picker with every button disabled.
      const eraOk = BRIDGE_KIND_ORDER.filter((bk) => state.infiniteMana || chosen.era >= BRIDGE_KIND_DEFS[bk].minEra);
      const best = eraOk[eraOk.length - 1] ?? BRIDGE_KIND_ORDER[0];
      onCancel?.(`No bridge type can make this crossing yet: ${problems.get(best)} Shorten the crossing or advance your era.`);
      return;
    }

    const where =
      spans.length === 1
        ? `${longest}-tile ${anyDeep ? 'Deep Strait' : 'Shallow Bay'}`
        : `${spans.length} water crossings (${totalTiles} tiles, longest ${longest}${anyDeep ? ', deep water' : ''})`;
    summaryEl.textContent = `Crossing ${where} — choose structure engineering (${chosen.name}, ${ERA_DEFS[chosen.era].name}).`;

    optionsEl.innerHTML = BRIDGE_KIND_ORDER.map((bk) => {
      const def = BRIDGE_KIND_DEFS[bk];
      const problem = problems.get(bk) ?? null;
      const shipTag =
        def.shipClearance === 'all'
          ? '⚓ All Ships Pass'
          : def.shipClearance === 'small'
            ? '⛵ Ferries/Boats Pass'
            : '🚫 Blocks Ships';
      const note = problem ?? `${shipTag} · ${Math.round(def.speedMult * 100)}% speed`;
      return `
        <button type="submit" value="${bk}" class="secondary-btn" data-bridge-kind="${bk}" ${problem ? 'disabled' : ''}>
          <strong>${def.icon} ${esc(def.label)}</strong>
          <div class="city-subhint">${def.woodCost * totalTiles}🪵 ${def.stoneCost * totalTiles}🪨 ${def.goldCost * totalTiles}🪙 · ${esc(note)}</div>
        </button>
      `;
    }).join('');

    const onClose = () => {
      const val = dlg.returnValue as BridgeKind | '';
      dlg.returnValue = '';
      if (val && BRIDGE_KIND_DEFS[val]) {
        onChoose(val, Boolean(rememberChk?.checked));
      } else {
        onCancel?.('Bridge cancelled: nothing was built.');
      }
    };
    dlg.addEventListener('close', onClose, { once: true });
    dlg.showModal();
  }

  public openTunnelConfirmDialog(
    bores: ReadonlyArray<{ interior: Coord[]; axis: 'NS' | 'EW' }>,
    kind: 'road' | 'rail',
    onApprove: (autoApprove: boolean) => void,
    onCancel?: (reason: string) => void
  ): void {
    const dlg = document.getElementById('tunnel-confirm-dialog') as HTMLDialogElement | null;
    const summaryEl = document.getElementById('tunnel-confirm-summary');
    const autoChk = document.getElementById('tunnel-auto-chk') as HTMLInputElement | null;
    if (!dlg || !summaryEl || bores.length === 0) return;

    // The rock surcharge per bored tile, matching planCorridorDrag's estimate (+4 stone, and +3 gold for roads).
    const boredTiles = bores.reduce((sum, b) => sum + b.interior.length, 0);
    const surchargeStone = boredTiles * 4;
    const surchargeGold = kind === 'road' ? boredTiles * 3 : 0;
    const what = kind === 'rail' ? 'Rail Tunnel' : 'Road Tunnel';
    const subject =
      bores.length === 1
        ? `a ${boredTiles}-tile ${bores[0].axis === 'NS' ? 'north–south' : 'east–west'} Mountain ${what}`
        : `${bores.length} Mountain ${what}s (${boredTiles} tiles in total)`;
    summaryEl.textContent = `Bore ${subject} through the peaks? The mountains and forests above stay untouched. Tunnel surcharge: ${surchargeStone}🪨${surchargeGold > 0 ? ` ${surchargeGold}🪙` : ''} (included in the corridor cost).`;
    const onClose = () => {
      const val = dlg.returnValue;
      dlg.returnValue = '';
      if (val === 'approve') {
        onApprove(Boolean(autoChk?.checked));
      } else {
        onCancel?.('Tunnel cancelled: nothing was built.');
      }
    };
    dlg.addEventListener('close', onClose, { once: true });
    dlg.showModal();
  }
}
