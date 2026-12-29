import { cleanTechInspectorRows, renderTileInspector, type InspectorTextRow } from './hud/tileInspector.ts';
export { cleanTechInspectorRows, type InspectorTextRow };
import { SoundEngine } from '../audio.ts';
import { CASINO_THEME_DEFS } from '../sim/nightlife.ts';
import { computeCityAttractiveness, computeEconomyBreakdown } from '../sim/civAi.ts';
import { getCompassHeadingLabel } from '../render/isoMath.ts';
import { formatChipRate, formatPopCount, formatPopGrowth } from './rateText.ts';
import { installMetricsOverflowArrows } from './topBarOverflow.ts';
import type { RouteQueryPanel } from './routeQueryPanel.ts';
import { getLatestCitySystemsReport, getRushHourPhase } from '../sim/citySystems.ts';
import { ERA_DEFS, LANDFILL_MAX_LOT_DIM, MAX_ERA, MILITARY_STANCE_DEFS, MUSTER_ROLE_DEFS, OVERLAY_DEFS, ROAD_STYLE_DEFS, PARK_STYLE_DEFS, PLAZA_STYLE_DEFS, CANAL_STYLE_DEFS, PARK_CAP_STYLE_DEFS, STRUCTURE_DEFS, TOOL_DEFS, WAR_RELIC_DEFS, WAR_RELIC_ORDER, ZONE_META, getLandmarkUnlockStatus, isMilitaryTool, isRotatableBuildingTool, isSizableDecreeTool, isSizableLandfillTool } from '../sim/constants.ts';
import { computeDistrictSummaries, DISTRICT_SPEC_DEFS, DISTRICT_THEME_DEFS } from '../sim/districts.ts';
import { RELIEF_CONFIG, activeReliefSitesForCiv, getRestorableDisasterLosses } from '../sim/disasterRecovery.ts';
import { canIssueDisasterReliefBond } from '../sim/finance.ts';
import { getCivTierMix } from '../sim/densityDemand.ts';
import { getCachedHappiness } from '../sim/happiness.ts';
import { getStandingWith } from '../sim/diplomacy.ts';
import { WorldState } from '../sim/engine.ts';
import { generateCityHeadlines } from '../sim/newsTicker.ts';
import { DEITY_ASPECT_DEFS, MEGA_WONDER_DEFS, getAspectMiracleBonus, getMegaWonderUnlockStatus, type MegaWonderId, miracleFaithCost, miracleCooldownMessage, miracleRechargeRemaining } from '../sim/pantheon.ts';
import { getNightModifiers, getSeasonalModifiers } from '../sim/seasons.ts';
import { formatGameDate } from '../sim/calendar.ts';
import { SCENARIO_DEFS, scenarioTimeLeftLabel } from '../sim/scenarios.ts';
import { DISASTER_DEFS, hurricaneExposure, hurricaneExposureText } from '../sim/telegraphedDisasters.ts';
import { getSeaLevelSurgeProfile } from '../sim/seaLevel.ts';
import { computeDevPointsBreakdown, getToolUnlockStatus } from '../sim/techTree.ts';
import { REGIONAL_MEGAPROJECT_DEFS } from '../sim/regionalMegaprojects.ts';
import type { DraftPlanEvaluation } from '../sim/draftPlan.ts';
import { renderTrendsPanel, trendsKey } from './chronicleDashboard.ts';
import { TimelapsePlayer } from './timelapsePlayer.ts';
import { citizenFeedKey, renderCitizenFeedHtml } from './citizenFeedView.ts';
import { generateCitizenFeed } from '../sim/citizenFeed.ts';
import {
  getSmartCategoryForTool,
  recommendSmartToolForTile,
} from '../sim/smartTools.ts';
import { ToolPalette, isPaletteBlockedByScreen } from './toolPalette.ts';
import { toolCostForState } from './toolCost.ts';
import { browserStorage } from './blueprintStorage.ts';
import { readRecentTools } from './recentTools.ts';
import { getEffectiveMilitaryStance } from '../sim/units.ts';
import { isCoalMineToolVisible, isOilToolVisible } from '../sim/mineSites.ts';
import { coalChipView, coalStockKey, displayedGoldRate, goldLedgerHtml, goldRateTooltip } from './coalDisplay.ts';
import { oilChipView, oilStockKey } from './oilDisplay.ts';
import { foodChipTitle, foodNetWithSources, foodStoresFull } from './fishGameDisplay.ts';
import { docksNearShoals } from '../sim/fishing.ts';
import { computeTreasuryPensionDrag } from '../sim/workforce.ts';
import { getServiceCoverage } from '../sim/serviceCapacity.ts';
import { reuseFee } from '../sim/cleanTech/adaptiveReuse.ts';
// [feat-aviation]
// [/feat-aviation]
// [review-fix] one-line incident / airport notes for the dock's Living Inspector and the floating Inspect card
import { inspectNotes } from './inspectNotes.ts';
import { parseSmartToolClick } from './smartToolClick.ts';
import { buildProblemGroups, createRuinLotCache, weakestServiceGap, type ProblemGroups } from './problemsModel.ts';
import { renderLayerFixHtml } from './problemsView.ts';
import { getServiceOverlayKind } from '../render/serviceOverlay.ts';
import { ProblemsPanel } from './problemsPanel.ts';
import { forwardInspectorAction } from './upgradeButton.ts';
import './reviewFixes.css';
import './panel.css';
import { OVERLAY_COPY, showsTrafficTools } from './overlayGroups.ts';
import { UTILITY_LAYER_LEGEND, getUtilityLayer, type UtilityLayer } from '../render/utilityOverlay.ts';
import { MilestoneBanner } from './milestoneBanner.ts';
import { AdaptiveReuseChoice, CameraRotation, CivDoctrine, EraId, MAP_SIZE, MusterRoleChoice, OverlayMode, ParallelRoadMode, RoadAutoZoneChoice, ParkStyle, ParkCapStyle, PlazaStyle, CanalStyle, CasinoTheme, RoadModifierKind, RoadStyle, StructureType, SurveyGridMode, Tile, ToolId, ZoneDensity } from '../types.ts';


function esc(str: unknown): string {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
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
    tool === 'civ_interchange_ddi' ||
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
    // Relocate picks up the selected building and enters the interactive ghost placement session.
    this.inspectActionsEl?.addEventListener?.('click', (e: Event) => {
      const target = e.target as HTMLElement | null;
      const btn = typeof target?.closest === 'function' ? target.closest<HTMLButtonElement>('button[data-relocate-x]') : null;
      if (!btn || btn.disabled) return;
      const x = Number(btn.dataset.relocateX);
      const y = Number(btn.dataset.relocateY);
      if (Number.isFinite(x) && Number.isFinite(y)) this.onRelocateBuilding?.(x, y);
    });
  }

  /** Set by main: the Living Inspector's Reroll / Pick / Original buttons for the lot whose origin is (x, y). */
  public onLotDesign?: (action: 'reroll' | 'pick' | 'reset', x: number, y: number) => void;

  /** Set by main: after a Smart Fix pill picks its tool, outline where the fix belongs and fly there. */
  public onSmartFix?: (x: number, y: number) => void;

  /** Set by main: enter Relocate mode for the building anchored at (x, y). */
  public onRelocateBuilding?: (x: number, y: number) => void;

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

  public syncParallelRoadMode(mode: ParallelRoadMode, spacing: 1 | 2): void {
    const modeBtns = document.querySelectorAll<HTMLButtonElement>('#road-parallel-toolbar button[data-parallel-mode]');
    for (const btn of modeBtns) {
      btn.setAttribute('aria-pressed', String(btn.dataset.parallelMode === mode));
    }
    const active = mode !== 'off';
    const gapWrap = document.querySelector<HTMLElement>('#road-parallel-toolbar .road-parallel-gap');
    if (gapWrap) {
      gapWrap.dataset.active = String(active);
      gapWrap.hidden = !active;
    }
    const spBtns = document.querySelectorAll<HTMLButtonElement>('#road-parallel-toolbar button[data-parallel-spacing]');
    for (const btn of spBtns) {
      btn.disabled = !active;
      btn.setAttribute('aria-pressed', String(Number(btn.dataset.parallelSpacing) === spacing));
    }
  }

  public syncRoadModifierBrush(mod: RoadModifierKind | null): void {
    const btns = document.querySelectorAll<HTMLButtonElement>('#road-modifier-toolbar button[data-road-modifier]');
    for (const btn of btns) {
      btn.setAttribute('aria-pressed', String(btn.dataset.roadModifier === mod));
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
    const evacOn = Boolean(chosen.evacuationActive && state.crisisSettings?.enabled !== false && state.crisisSettings?.disasters !== false);
    const evacRep = chosen.evacuationReport;
    const disastersEnabled = state.crisisSettings?.enabled !== false && state.crisisSettings?.disasters !== false;
    const evacButtonHtml = () => {
      if (!disastersEnabled && !evacOn) return '';
      const beds = evacRep?.shelterBeds ?? 0;
      const pop = Math.max(0, Math.round(chosen.population || 0));
      const sheltered = evacRep?.shelteredCitizens ?? Math.min(pop, beds);
      const casPct = evacRep?.casualtyReductionPct ?? (pop > 0 ? Math.round(85 * Math.min(1, beds / pop)) : 0);
      const btnCls = evacOn ? 'dq-evac-btn active' : 'dq-evac-btn';
      const label = evacOn ? '● All Clear (Lift Evacuation)' : '🚨 Evacuate City to Shelters';
      const sub = evacOn
        ? `${sheltered.toLocaleString()} / ${pop.toLocaleString()} sheltered · -${casPct}% casualties · -35% C/I · <span class="dq-gold">8g/t</span>`
        : beds > 0
          ? `${beds.toLocaleString()} shelter beds ready (-${casPct}% casualties · -35% C/I · <span class="dq-gold">8g/t</span>)`
          : 'No Emergency Shelters built yet — build a 2×2 shelter to protect citizens.';
      return `<button type="button" class="${btnCls}" data-evacuate-toggle="1"><strong>${label}</strong><div style="font-size:11px;opacity:0.95;">${sub}</div></button>`;
    };
    if (!activeForPlayer && !hasRecovery && !evacOn) {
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
      const pillTxt = evacOn
        ? `🚨 Evacuation Active · ${(evacRep?.shelteredCitizens ?? 0).toLocaleString()} sheltered`
        : restorable.length > 0
          ? `🛠️ Recovery · ${restorable.length} damaged tile${restorable.length === 1 ? '' : 's'}`
          : `⛺ Relief Active (${reliefs.length})`;
      if (this.disasterPill.textContent !== pillTxt) this.disasterPill.textContent = pillTxt;
      if (this.disasterQuickCard) {
        const shouldShow = this.disasterQuickPinnedOpen || evacOn;
        this.disasterQuickCard.hidden = !shouldShow;
        if (shouldShow) {
          const nextHtml = `
            <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;">
              <strong>${evacOn ? '🚨 Citywide Evacuation' : '🛠️ Post-Disaster Recovery'}</strong>
              <button type="button" class="mini-btn" data-disaster-dismiss="1" title="Minimize">✕</button>
            </div>
            ${evacButtonHtml()}
            ${hasRecovery ? recoveryButtonsHtml() : ''}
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
                <span class="dq-gold" style="white-space:nowrap;">${ch.costGold > 0 ? `${ch.costGold}g` : 'Free'}</span>
              </div>
              <div style="font-size:11px;opacity:0.92;">✅ ${esc(ch.proSummary.replace(/🪙/g, 'g'))}</div>
              <div style="font-size:11px;opacity:0.8;">⚠️ ${esc(ch.conSummary.replace(/🪙/g, 'g'))}</div>
            </button>`;
          })
          .join('');
        const nextHtml = `
          <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;">
            <strong style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;"><span>${def.icon} ${esc(def.title)}</span><span class="dq-badge">${esc(stageTxt)}</span></strong>
            <div style="display:flex;gap:4px;flex-shrink:0;">
              <button type="button" class="mini-btn" data-disaster-jump="1" title="Center on (${dis!.center.x}, ${dis!.center.y})">📍</button>
              <button type="button" class="mini-btn" data-disaster-dismiss="1" title="Minimize (click warning pill to reopen)">✕</button>
            </div>
          </div>
          ${surgeNote ? `<div style="font-size:11px;color:#38bdf8;font-weight:600;">${esc(surgeNote.replace(/^ · /, ''))}</div>` : ''}
          <div style="font-size:11.5px;opacity:0.92;">${esc(dis!.summary ?? def.warningHeadline)}</div>
          ${dis!.kind === 'hurricane' && dis!.stage !== 'recovery' ? `<div style="font-size:11.5px;font-weight:600;">🏘️ ${esc(hurricaneExposureText(hurricaneExposure(state, dis!)))}</div>` : ''}
          ${evacButtonHtml()}
          <div class="dq-section-label">Pre-Impact Response</div>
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
    setText(this.eraBadge.querySelector?.('#hud-era-text') ?? this.eraBadge, eraDef.shortName);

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

    // Era gates come from the single table behind getToolMinEra + Civic Tech Tree early rush unlocks.
    const techRep = computeDevPointsBreakdown(chosen);
    const showDp = Boolean(chosen.techTreeEnabled && !state.infiniteMana && techRep.available > 0);
    const dpPill = document.getElementById('hud-dp-pill');
    if (dpPill) {
      dpPill.hidden = !showDp;
      if (showDp) {
        const nextTxt = `${techRep.available} DP`;
        if (dpPill.textContent !== nextTxt) dpPill.textContent = nextTxt;
      }
    }
    this.eraBadge.title = chosen.techTreeEnabled && !state.infiniteMana
      ? `Ages & Civic Tech Tree — ${techRep.available} Development Point${techRep.available === 1 ? '' : 's'} ready`
      : 'Open Ages & Civic Tech Tree';
    const agesNavBtn = document.getElementById('btn-ages');
    if (agesNavBtn) {
      const badge = showDp ? ` <span class="nav-dp-badge">${techRep.available} DP</span>` : '';
      const nextHtml = `Ages${badge}`;
      if (agesNavBtn.innerHTML !== nextHtml) agesNavBtn.innerHTML = nextHtml;
    }

    const maritimeBtns: ToolId[] = ['civ_rail', 'civ_el_rail', 'civ_ferry_terminal', 'civ_canal', 'civ_drawbridge', 'civ_cargo_seaport', 'civ_oil_derrick', 'civ_refinery'];
    for (const tid of maritimeBtns) {
      const btn = this.getBuildToolbarBtn(tid);
      if (!btn) continue;
      const stUnlock = getToolUnlockStatus(state, chosen, tid);
      const locked = !stUnlock.unlocked;
      btn.dataset.eraLocked = String(locked);
      btn.title = locked
        ? `${TOOL_DEFS[tid].description} — Requires ${ERA_DEFS[stUnlock.minEra].name}${stUnlock.rushableBy && chosen.techTreeEnabled ? ` (or Tech: ${stUnlock.rushableBy.name})` : ''}`
        : stUnlock.viaTech
          ? `${TOOL_DEFS[tid].description} (Unlocked via ${stUnlock.viaTech.name})`
          : `${TOOL_DEFS[tid].description} (${ERA_DEFS[stUnlock.minEra].shortName}+)`;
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
      const stUnlock = getToolUnlockStatus(state, chosen, tid, st);
      const locked = !stUnlock.unlocked;
      btn.dataset.eraLocked = String(locked);
      btn.title = locked
        ? `${TOOL_DEFS[tid].description} — Requires ${ERA_DEFS[stUnlock.minEra].name}${stUnlock.rushableBy && chosen.techTreeEnabled ? ` (or Tech: ${stUnlock.rushableBy.name})` : ''}`
        : stUnlock.viaTech
          ? `${TOOL_DEFS[tid].description} (Unlocked via ${stUnlock.viaTech.name})`
          : `${TOOL_DEFS[tid].description} (${ERA_DEFS[stUnlock.minEra].shortName}+)`;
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
      const stUnlock = getToolUnlockStatus(state, chosen, tid);
      const locked = !stUnlock.unlocked;
      btn.dataset.eraLocked = String(locked);
      btn.title = locked
        ? `${TOOL_DEFS[tid].description} — Requires ${ERA_DEFS[stUnlock.minEra].name}${stUnlock.rushableBy && chosen.techTreeEnabled ? ` (or Tech: ${stUnlock.rushableBy.name})` : ''}`
        : stUnlock.viaTech
          ? `${TOOL_DEFS[tid].description} (Unlocked via ${stUnlock.viaTech.name})`
          : `${TOOL_DEFS[tid].description} (${ERA_DEFS[stUnlock.minEra].shortName}+)`;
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
    const mixedTip = (key: 'residential' | 'commercial' | 'industrial'): string =>
      key === 'residential' || key === 'commercial' ? ' Mixed-Use fills both R and C demand.' : '';
    const nextRciHtml = bars
      .map(
        (b) => `<div class="rci-pill" style="--rci-pct:${b.val}%;--rci-accent:${ZONE_META[b.key].solid}" title="${esc(ZONE_META[b.key].label)} (${b.val}%): ${esc(b.detail)}${esc(tierMixText(b.key))}${esc(mixedTip(b.key))}">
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
    const self = this;
    renderTileInspector(
      {
        inspectorEl: self.inspectorEl,
        get lastInspectorHtml() { return self.lastInspectorHtml; },
        set lastInspectorHtml(v: string) { self.lastInspectorHtml = v; },
        routePanel: self.routePanel,
        setLastHudState: (st) => { self.lastHudState = st; },
        writeInspectActions: (html) => self.writeInspectActions(html),
        syncInspectCardNote: () => self.syncInspectCardNote(),
      },
      tile,
      state,
      routeQueryActive
    );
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
