import { type CityHallTabsHost, buildFactionStandingsGridHtmlImpl, renderCityAchievementsSectionImpl, renderCityAnnualGazetteSectionImpl, renderCityCouncilSectionImpl, renderCityEventsSectionImpl, renderCityHappinessSectionImpl, renderCityMayorClimateSectionImpl, renderCityMilestonesSectionImpl, renderCitySocialServicesSectionImpl, renderCitySupplyChainSectionImpl, renderCityTourismCurationSectionImpl, renderCityWorkforceSectionImpl, renderGridPrioritySectionImpl, renderHistoryChartImpl } from './modals/cityHallTabs.ts';
import { type WorldSavesHost, openWorldImpl, renderWorldImpl } from './modals/worldSavesDialog.ts';
import { applyStopEdit, type StopEdit } from '../render/routeQuery.ts';
// [feat-budget-emergency]
import { bindBudgetPanel, ratingAfterBondTier, ratingAfterText, ratingDrops, renderBudgetPanel } from './budgetPanel.ts';
// [/feat-budget-emergency]
import { TRANSIT_LINE_COLOR_SWATCHES, transitLineColor } from '../render3d/dynamic/transitService.ts';
import { AERIAL_COLORS, AERIAL_MODE_SPECS } from '../sim/aerialTransit.ts';
import { aiAcceptsPeaceOffer } from '../sim/aiRivalry.ts';
import { computeCityAttractiveness, computeEconomyBreakdown } from '../sim/civAi.ts';
import { CitySystemsReport, ORDINANCE_DEFS, findShortestGridPath, getLatestCitySystemsReport } from '../sim/citySystems.ts';
import { MANDATE_PERK_DEFS, refreshCampaignPledgeOffer } from '../sim/mayor.ts';
import { climateOfferBlock, climateOfferFrom, refreshClimateOffer } from '../sim/climateDiplomacy.ts';
import { findRailRoute } from '../sim/railRouting.ts';
import { isNavigableWater } from '../sim/maritime.ts';
import { GRID_PRIORITY_DEFS } from '../sim/gridCrises.ts';
import { BRIDGE_KIND_DEFS, BRIDGE_KIND_ORDER, ERA_DEFS, isViaductStation } from '../sim/constants.ts';
import {
  DISTRICT_POLICY_DEFS,
  DISTRICT_POLICY_ORDER,
  DISTRICT_SPEC_DEFS,
  DISTRICT_PARKING_FEE_DEFS,
  DISTRICT_PARKING_FEE_ORDER,
  DISTRICT_THEME_DEFS,
  computeDistrictSummaries,
} from '../sim/districts.ts';
// [feat-district-identity]
import { districtSpecBlocker } from '../sim/districtIdentity.ts';
// [/feat-district-identity]
import { BUSINESS_DEAL_DEFS } from '../sim/deals.ts';
import { bridgeKindProblem } from '../sim/roadPlanner.ts';
import {
  TRADE_PACT_TRUST_REQ,
  computeRegionalCompetition,
  getStandingWith,
} from '../sim/diplomacy.ts';
import {
  computeRegionalPrices,
  evaluateOffMapCommuters,
  getOffMapNeighbors,
} from '../sim/regional.ts';
import { FACTION_DEFS, FACTION_ORDER, isDilemmaChoiceAffordable } from '../sim/factions.ts';
import {
  BOND_TIERS,
  canIssueDisasterReliefBond,
  canRefinanceBond,
  computeCreditRating,
  getEffectiveBondInterestPct,
  getTotalBondDebt,
} from '../sim/finance.ts';
import { RELIEF_CONFIG } from '../sim/disasterRecovery.ts';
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
import { EMERGENCY_MODE_DEFS } from '../sim/disasters.ts';
import {
  COLONY_CHARTER_DEFS,
} from '../sim/envoysAndCharters.ts';
import { BATTERY_MAX_MW, countBatteryYards, storageCapacityMwh } from '../sim/cleanTech/storage.ts';
import type { SaveResult, SaveSlotInfo } from '../sim/saveSlots.ts';
import { describeCalendarSpan } from '../sim/calendar.ts';
import {
  historyHoverText,
  historyX,
  historyY,
  pickHistoryIndex,
  type HoverValues,
} from './historyChartMath.ts';
import { peaceCountdownText, peaceOfferDialogStatus, peaceResolvedMessage } from './peaceOfferStatus.ts';
import { buildResourceDepositsLedger } from '../sim/resourceLedger.ts';
import { renderResourceDepositsLedgerHtml } from './resourceLedgerView.ts';
import { renderCityPillarsHtml, renderCityRecommendationsHtml } from './cityHallOverviewView.ts';
import { historyAgoLabel, historyDateLabel } from './cityHallHistoryView.ts';
import { WorldState } from '../sim/engine.ts';
// [feat-worldgen-terraform]
import { createWorldMap } from '../sim/mapGen.ts';
import { MAP_PRESET_INFO, MAP_PRESET_ORDER, previewPixels } from '../sim/mapPresetInfo.ts';
// [/feat-worldgen-terraform]
import {
  DEITY_ASPECT_DEFS,
  MEGA_WONDER_DEFS,
  MEGA_WONDER_ORDER,
  getMegaWonderUnlockStatus,
} from '../sim/pantheon.ts';
import { getNightModifiers, getSeasonalModifiers } from '../sim/seasons.ts';
import {
  CONGESTION_TIER_DEFS,
  CONGESTION_TIER_ORDER,
  MAX_TRANSIT_FLEET,
  TRANSIT_SCHEDULE_DEFS,
} from '../sim/transitEconomics.ts';
import {
  acceptExportContract,
  cancelExportContract,
  hasExportPort,
  type PortImportChannel,
} from '../sim/exportContracts.ts';
import { relicSwapSummary } from './relicSwapView.ts';
import { previewRelicSwap } from '../sim/tourism.ts';
import { hostSpectacleFromButton } from './eventsView.ts';
import type {
  Civilization,
  ColonyCharterKind,
  EmergencyResponseMode,
  EnvoyMissionKind,
  TaxPolicy,
} from '../types.ts';
import { BridgeKind, BusinessDealId, CityOrdinanceId, CivicDilemma, CongestionPricingTier, Coord, DeityAspectId, DistrictArchTheme, DistrictPolicies, DistrictSpecialization, EraId, FactionId, GridPriorityMode, HistorySample, InvasionKind, MAP_SIZE, MapPreset, MunicipalBond, RelationState, ToolId, TransitLine, TransitMode, WarRelicId, DisasterResponseChoice, RegionalMegaprojectKind } from '../types.ts';
import { closeTopLayer } from './a11yFallbacks.ts';
import { UtilityReportView } from './utilityReport.ts';
import { renderCityTransitManagerHtml } from './transitManagerView.ts';
import { renderMiraclesViewHtml, renderOraclesViewHtml, renderPantheonViewHtml } from './pantheonModalView.ts';
import { renderTechTreeHtml, wireTechTreeInteractions } from './techTreeView.ts';
import { computeDevPointsBreakdown } from '../sim/techTree.ts';
import {
  applyTransitFleetBalancePlan,
  computeTransitFleetBalancePlan,
} from '../sim/transitAutoBalance.ts';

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
  /** Another world was asked for, but the city being played could not be saved, so it is still open. */
  unsavedSwap?: {
    /** Why it could not be saved, or null when no world is waiting. */
    problem(): string | null;
    /** Download the city being played as it is now. */
    exportCity(): boolean;
    /** Open the waiting world and lose what is not saved. */
    leave(): boolean;
    /** Forget the waiting world. */
    stay(): void;
  };
}

export interface ModalsDependencies {
  getState: () => WorldState;
  /**
   * `mapLabel` names the map for the saved-games list when it is not simply the preset's own name. Returns false when
   * the city being played could not be saved: it stays open and Saved Games asks what to do (`unsavedSwap`).
   */
  replaceState: (nextState: WorldState, presetUsed?: MapPreset, mapLabel?: string) => boolean | void;
  focusTile: (coord: Coord) => void;
  selectTool?: (tool: ToolId) => void;
  onOpenLineBuilder?: (opts: { mode?: TransitMode; editLineId?: string | null }) => void;
  /** Rides a transit or aerial line with the follow camera. False when nothing runs on it (the player is told why). */
  onRideLine?: (lineId: string) => boolean;
  /** Enters first-person cab view on a transit or aerial line. False when not rideable. */
  onRideTransitCab?: (lineId: string) => boolean;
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
  private agesTab: 'ages' | 'tech' = 'ages';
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
  private cityResourcesLedgerBody = document.getElementById('city-resources-ledger-body');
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
    this.worldDialog.addEventListener('close', () => {
      stopPresetThumbs();
      this.deps.saveSlots?.unsavedSwap?.stay(); // closing the dialog is "keep playing"
    });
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

    // Utilities report: power / water / sewage / trash tabs from civ.utilityLedger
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
      const ledgerSec = document.getElementById('city-resources-ledger-section');
      if (ledgerSec && typeof ledgerSec.addEventListener === 'function') {
        ledgerSec.addEventListener('click', (e) => {
          const btn = (e.target as HTMLElement | null)?.closest?.<HTMLButtonElement>(
            'button[data-resource-jump-x][data-resource-jump-y]'
          );
          if (!btn) return;
          const x = Number(btn.dataset.resourceJumpX);
          const y = Number(btn.dataset.resourceJumpY);
          const label = btn.dataset.resourceJumpLabel || `deposit (${x},${y})`;
          if (!Number.isFinite(x) || !Number.isFinite(y)) return;
          void closeTopLayer(this.cityDialog).then(() => {
            this.deps.focusTile({ x, y });
            if (this.deps.onUiFeedback) this.deps.onUiFeedback(`Focused ${label}.`, 'click');
          });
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
        if (aOp === 'ride-cab') {
          if (this.deps.onRideTransitCab?.(aLineId)) closeTopLayer(this.cityDialog);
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

      if (op === 'toggle-seasonal-autobalance') {
        const nextVal = !chosen.autoBalanceTransitSeasonal;
        state.setAutoBalanceTransitSeasonal(nextVal, chosen.id);
        this.renderCityHall();
        this.deps.onStateMutated(
          `Automatic seasonal transit rebalancing ${nextVal ? 'enabled' : 'disabled'}.`,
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
              t.structure === 'transit_hub' ||
              t.structure === 'gondola_station' ||
              t.structure === 'funicular_station' ||
              t.structure === 'metro_station' ||
              t.structure === 'transit_portal' ||
              t.structure === 'ferry_terminal' ||
              t.structure === 'ferry_transit_hub' ||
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

        const isWaterHub = (st: string | undefined) =>
          st === 'ferry_terminal' || st === 'ferry_transit_hub' || st === 'dock';
        const isPureWaterHub = (st: string | undefined) => st === 'ferry_terminal' || st === 'dock';
        const isRailHub = (st: string | undefined) =>
          st === 'train_station' ||
          st === 'grand_central' ||
          st === 'grand_central_hall' ||
          st === 'transit_hub' ||
          st === 'freight_depot' ||
          st === 'transit_portal';
        const isRailHubTile = (t: (typeof state.tiles)[number][number] | undefined) =>
          Boolean(t && (isRailHub(t.structure) || isViaductStation(t)));
        const isMetroHub = (t: (typeof state.tiles)[number][number] | undefined) =>
          Boolean(
            t &&
              (t.structure === 'metro_station' ||
                t.structure === 'transit_portal' ||
                t.structure === 'grand_central' ||
                t.structure === 'grand_central_hall' ||
                t.structure === 'transit_hub' ||
                t.hasSubwayStation)
          );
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
          if (!isPureWaterHub(at?.structure) && !isPureWaterHub(bt?.structure)) {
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
            if (mode === 'ferry') return isNavigableWater(pt) || pt.structure === 'ferry_transit_hub';
            if (mode === 'rail' || mode === 'el_rail' || mode === 'hsr' || mode === 'freight_rail') {
              return Boolean(
                pt.structure === 'rail_track' ||
                  pt.structure === 'rail_bridge' ||
                  pt.structure === 'train_station' ||
                  pt.structure === 'grand_central' ||
                  pt.structure === 'grand_central_hall' ||
                  pt.structure === 'transit_hub' ||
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
                  pt.structure === 'grand_central' ||
                  pt.structure === 'grand_central_hall' ||
                  pt.structure === 'transit_hub' ||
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
                pt.structure === 'ferry_transit_hub' ||
                pt.structure === 'transit_hub' ||
                pt.structure === 'grand_central' ||
                pt.structure === 'grand_central_hall' ||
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
      if (op === 'ride-cab') {
        if (this.deps.onRideTransitCab?.(line.id)) closeTopLayer(this.cityDialog);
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
      const parkBtn = target.closest<HTMLButtonElement>('button[data-parking-tier]');
      if (parkBtn) {
        const tier = parkBtn.dataset.parkingTier as import('../types.ts').DistrictParkingFeeTier | undefined;
        const activeId = Number(this.districtSelect.value);
        if (!tier || !activeId) return;
        const state = this.deps.getState();
        if (state.setDistrictParkingTier(activeId, tier)) {
          this.renderCityHall();
          this.deps.onStateMutated(
            `District parking fee set to ${DISTRICT_PARKING_FEE_DEFS[tier].label}.`,
            'click'
          );
        }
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
      const edgeBtn = target.closest<HTMLButtonElement>('button[data-edge-trade-utility]');
      if (edgeBtn?.dataset.edgeTradeUtility && edgeBtn.dataset.edgeTradeMode) {
        const state = this.deps.getState();
        const util = edgeBtn.dataset.edgeTradeUtility as 'power' | 'water';
        const mode = edgeBtn.dataset.edgeTradeMode as 'auto' | 'export' | 'import' | 'off';
        if (state.setEdgeTradePolicy(state.chosenCivId, util, mode)) {
          this.renderCityHall();
          this.deps.onStateMutated(`Border ${util} policy set to ${mode}.`, 'click');
        }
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

      const autoImportBtn = target.closest<HTMLButtonElement>('button[data-auto-import-fuel]');
      if (autoImportBtn?.dataset.autoImportFuel !== undefined) {
        const enable = autoImportBtn.dataset.autoImportFuel === '1';
        const state = this.deps.getState();
        if (state.setAutoImportFuel(enable)) {
          this.renderCityHall();
          this.deps.onStateMutated(`Dry-seam fuel auto-import ${enable ? 'enabled' : 'paused'}.`);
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

      const reliefStandDownBtn = target.closest<HTMLButtonElement>('button[data-relief-standdown]');
      if (reliefStandDownBtn?.dataset.reliefStanddown) {
        const state = this.deps.getState();
        const id = Number(reliefStandDownBtn.dataset.reliefStanddown);
        if (state.standDownTemporaryRelief(id)) {
          this.renderCityHall();
          this.deps.onStateMutated('Temporary relief site stood down.');
        }
        return;
      }

      const evacBtn = target.closest<HTMLButtonElement>('button[data-evacuate-toggle]');
      if (evacBtn) {
        const state = this.deps.getState();
        const res = state.toggleEvacuation();
        this.renderCityHall();
        this.deps.onStateMutated(res.message);
        return;
      }

      const recoveryBtn = target.closest<HTMLButtonElement>('button[data-recovery-action]');
      if (recoveryBtn?.dataset.recoveryAction) {
        const action = recoveryBtn.dataset.recoveryAction;
        const state = this.deps.getState();
        if (action === 'stage-rebuild') {
          const res = state.stageDisasterRebuild();
          if (res.center) this.deps.focusTile(res.center);
          this.renderCityHall();
          this.deps.onStateMutated(
            res.stagedCount > 0
              ? `Staged ${res.stagedCount} destroyed tile(s) into Master Plan ghosts.`
              : 'No destroyed tiles waiting for rebuild.'
          );
        } else if (action === 'relief-bond') {
          const res = state.issueMunicipalBond('disaster_relief');
          this.renderCityHall();
          this.deps.onStateMutated(res.ok ? 'Issued Emergency Relief Bond (+600🪙 · 2% · 12t grace).' : res.reason);
        } else if (action === 'deploy-shelter' || action === 'deploy-field-hospital') {
          const kind = action === 'deploy-shelter' ? 'temp_shelter' : 'field_hospital';
          const res = state.deployTemporaryRelief(kind);
          if (res.ok && res.deployment) this.deps.focusTile({ x: res.deployment.x, y: res.deployment.y });
          this.renderCityHall();
          this.deps.onStateMutated(res.ok ? `Deployed ${RELIEF_CONFIG[kind].label}.` : res.reason);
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

      // "Not now" on a pledge/offer/petition: close without answering (stays in queue).
      this.dilemmaChoices?.addEventListener('click', (event) => {
        if (!(event.target as HTMLElement).closest?.('[data-dilemma-later]')) return;
        this.activeDilemmaId = null;
        this.dilemmaDialog?.close('');
      });

      this.dilemmaDesc?.addEventListener('click', (event) => {
        const btn = (event.target as HTMLElement).closest?.<HTMLButtonElement>('button[data-focus-x]');
        if (!btn) return;
        const x = Number(btn.dataset.focusX);
        const y = Number(btn.dataset.focusY);
        if (!Number.isFinite(x) || !Number.isFinite(y)) return;
        this.activeDilemmaId = null;
        this.dilemmaDialog?.close('');
        this.deps.focusTile({ x, y });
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
      : dilemma.kind === 'neighborhood_petition'
        ? '📣 MAYOR PETITION · '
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
    } else if (dilemma.kind === 'neighborhood_petition') {
      const badge = `<span style="display:inline-block;padding:2px 7px;border-radius:999px;font-size:10.5px;font-weight:700;margin-bottom:6px;background:rgba(56,189,248,0.2);border:1px solid #38bdf8;color:#bae6fd;">🏘️ ${esc(dilemma.districtName ?? 'Neighborhood')}${dilemma.gazetteTag ? ` · ${esc(dilemma.gazetteTag)}` : ''}</span>`;
      const zoomBtn = dilemma.focusTile
        ? ` <button type="button" class="mini-btn" data-focus-x="${dilemma.focusTile.x}" data-focus-y="${dilemma.focusTile.y}" style="margin-left:6px;">📍 Zoom to Neighborhood (${dilemma.focusTile.x}, ${dilemma.focusTile.y})</button>`
        : '';
      this.dilemmaDesc.innerHTML = `${badge}${zoomBtn}<br />${esc(dilemma.description)}`;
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
        if (c.goldCost && c.goldCost > 0) costBadges.push(`-${c.goldCost}🪙`);
        if (c.goldReward && c.goldReward > 0) costBadges.push(`+${c.goldReward}🪙`);
        if (c.faithCost && c.faithCost > 0) costBadges.push(`-${c.faithCost}⚡`);
        if (typeof c.approvalDelta === 'number' && c.approvalDelta !== 0) {
          costBadges.push(`${c.approvalDelta > 0 ? '+' : ''}${c.approvalDelta}% Approval`);
        }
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
    } else if (dilemma.kind === 'neighborhood_petition') {
      this.dilemmaChoices.innerHTML +=
        '<button type="button" class="dilemma-choice-btn" data-dilemma-later="1"><strong>Not now</strong><span>Keep this petition open in City Pulse &amp; City Hall while you inspect the neighborhood.</span></button>';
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

    this.cityPillarsGrid.innerHTML = renderCityPillarsHtml(attract.pillars);

    this.cityRecommendationsList.innerHTML = renderCityRecommendationsHtml(attract.recommendations);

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
    const resourcesLedgerEl = this.cityResourcesLedgerBody ?? document.getElementById('city-resources-ledger-body');
    if (resourcesLedgerEl) {
      resourcesLedgerEl.innerHTML = renderResourceDepositsLedgerHtml(buildResourceDepositsLedger(state, chosen.id, econ));
    }

    if (this.cityTransitBody) {
      this.cityTransitBody.innerHTML = renderCityTransitManagerHtml({
        state,
        chosen,
        transitRenamingId: this.transitRenamingId,
        aerialRenamingId: this.aerialRenamingId,
        aerialDeletingId: this.aerialDeletingId,
      });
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
      const reliefBondBtn = canIssueDisasterReliefBond(state, chosen)
        ? `<button type="button" class="secondary-btn bond-btn" data-bond-issue="disaster_relief"><span class="bond-btn-main">🆘 +600🪙 Emergency Relief Bond (2% · 12t grace · Junk-exempt)</span></button>`
        : '';
      const issueBtns =
        reliefBondBtn +
        (['civic', 'infrastructure', 'megaproject'] as const)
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
                  <div class="insp-k">Principal ${b.principal}🪙 · -${b.paymentPerTick}🪙/t · ${b.remainingTicks}/${b.totalTicks}t remaining (${b.interestRatePct}%)${(b.graceTicks ?? 0) > 0 ? ` · <strong>${b.graceTicks}t grace</strong>` : ''}</div>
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
      const regPrices = computeRegionalPrices(
        (state as { worldSeed?: number }).worldSeed ?? 1,
        state.paceYear,
        state.totalTicks,
        state.season
      );
      const offMapNeighbors = getOffMapNeighbors((state as { worldSeed?: number }).worldSeed ?? 1);
      const edgeCommuters = evaluateOffMapCommuters(state.borderConnections ?? [], chosen, {
        stations: (state.transitLines ?? []).filter((l) => l.civId === chosen.id && (l.mode === 'rail' || l.mode === 'el_rail')).length,
        ports: seaport.activeSeaports,
        airports: chosen.aviation?.operatingAirports ?? 0,
      });
      const regionalTrains = state.units.filter((u) => u.civId === chosen.id && u.role === 'train' && u.lineId?.startsWith('regional_edge:')).length;
      const edgePol = chosen.edgeTradePolicy ?? { power: 'auto', water: 'auto' };
      const pricePill = (lbl: string, p: { mult: number; trend: 'up' | 'down' | 'flat' }): string => {
        const pct = Math.round((p.mult - 1) * 100);
        const arrow = p.trend === 'up' ? '▲' : p.trend === 'down' ? '▼' : '•';
        const col = p.trend === 'up' ? '#4ade80' : p.trend === 'down' ? '#f87171' : '#cbd5e1';
        return `<span style="display:inline-block;padding:1px 6px;border-radius:999px;font-size:10.5px;border:1px solid rgba(148,163,184,0.35);">${esc(lbl)} <strong style="color:${col};">${arrow} ${pct >= 0 ? '+' : ''}${pct}%</strong></span>`;
      };
      const edgeBtns = (util: 'power' | 'water', cur: string): string =>
        (['auto', 'export', 'import', 'off'] as const)
          .map(
            (m) =>
              `<button type="button" class="mini-btn" data-edge-trade-utility="${util}" data-edge-trade-mode="${m}" aria-pressed="${cur === m}">${m}</button>`
          )
          .join(' ');
      this.cityRegionalBody.innerHTML = `
        <div class="regional-grid">
          <div class="regional-card">
            <strong>⚓ Maritime &amp; Ferry Network</strong>
            <div class="insp-k">Ferry Lines: <strong>${ferryLinesCount}</strong> · Seaports: <strong>${seaport.activeSeaports}/${seaport.seaportCount}</strong>${seaport.blockadedSeaports > 0 ? ` (${seaport.blockadedSeaports} blockaded)` : ''}</div>
            <div class="insp-k">Surplus Goods: <strong>${seaport.surplusGoods}</strong> · Exported: <strong>${seaport.exportedGoods}</strong> (+${seaport.goldPerTick.toFixed(1)}🪙/t · ${seaport.activeCargoShips} ships)</div>
            <div class="insp-k">Grid Load: <strong>${powerLoadPct}%</strong> (${esc(seasonMods.label)} · ${esc(nightMods.label)})</div>
          </div>
          <div class="regional-card">
            <strong>🗺️ Off-Map Neighbors &amp; Border Links (${borders.length})</strong>
            <div class="insp-k" style="display:flex;flex-wrap:wrap;gap:6px;margin-top:3px;">
              ${offMapNeighbors
                .map((n) => {
                  const link = borders.find((b) => b.side === n.side);
                  const zoom = link
                    ? ` <button type="button" class="mini-btn" data-focus-x="${link.x}" data-focus-y="${link.y}" title="Jump to ${esc(n.side)} border link">📍 ${esc(link.kind)}</button>`
                    : ' <span style="opacity:0.65;">unlinked</span>';
                  return `<span><strong>${esc(n.side)}</strong> ${esc(n.name)}${zoom}</span>`;
                })
                .join(' · ')}
            </div>
            <div class="insp-k" style="margin-top:4px;display:flex;flex-wrap:wrap;gap:4px;">
              ${pricePill('Goods', regPrices.goods)} ${pricePill('Food', regPrices.food)} ${pricePill('Energy', regPrices.energy)} ${pricePill('Water', regPrices.water)} ${pricePill('Stone', regPrices.stone)}
            </div>
            <div class="insp-k" style="margin-top:4px;">Power Contract: ${edgeBtns('power', edgePol.power)} · Water: ${edgeBtns('water', edgePol.water)}</div>
            <div class="insp-k" style="margin-top:3px;">${
              contracts.length > 0
                ? contracts
                    .map(
                      (c) =>
                        `${esc(c.kindLabel)} (${esc(c.connectedBy)}, ${c.goldDeltaPerTick >= 0 ? '+' : ''}${c.goldDeltaPerTick.toFixed(1)}🪙/t)`
                    )
                    .join(' · ')
                : 'No active off-map neighbor contracts yet.'
            }</div>
            <div class="insp-k" style="margin-top:3px;">🚆 Regional Commuters: <strong>${edgeCommuters.totalCommuters}</strong> (+${edgeCommuters.fareGoldPerTick.toFixed(1)}🪙/t · ${regionalTrains} active border train${regionalTrains === 1 ? '' : 's'})</div>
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

      let parkRow = document.getElementById('city-district-parking-row');
      if (!parkRow) {
        parkRow = document.createElement('div');
        parkRow.id = 'city-district-parking-row';
        parkRow.className = 'ord-row';
        parkRow.style.marginTop = '8px';
        parkRow.style.flexWrap = 'wrap';
        parkRow.style.gap = '8px';
        this.districtEditor.appendChild(parkRow);
      }
      const curParkTier = activeDist.parkingFeeTier ?? 'free';
      const curParkDef = DISTRICT_PARKING_FEE_DEFS[curParkTier] ?? DISTRICT_PARKING_FEE_DEFS.free;
      const parkBtnsHtml = DISTRICT_PARKING_FEE_ORDER.map((tier) => {
        const def = DISTRICT_PARKING_FEE_DEFS[tier];
        const active = tier === curParkTier;
        return `<button type="button" class="${active ? 'primary-btn' : 'mini-btn'}" data-parking-tier="${tier}" aria-pressed="${active ? 'true' : 'false'}">${esc(def.label)}</button>`;
      }).join('');
      parkRow.innerHTML = `
        <div style="flex:1 1 200px;min-width:0;">
          <strong>District Parking Fees</strong>
          <div class="city-subhint">${esc(curParkDef.summary)}</div>
        </div>
        <div style="display:flex;gap:6px;flex-wrap:wrap;align-items:center;margin-left:auto;">${parkBtnsHtml}</div>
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
            <div style="display:flex;gap:14px;flex-wrap:wrap;margin-top:6px;padding-top:6px;border-top:1px solid var(--border-subtle);">
              ${DISTRICT_POLICY_ORDER.filter(
                (pk) =>
                  pk !== 'highRiseBan' &&
                  pk !== 'ecoDistrict' &&
                  pk !== 'freeTransitPass' &&
                  pk !== 'taxRelief' &&
                  pk !== 'historicPreservation' &&
                  pk !== 'inclusionaryZoning' &&
                  pk !== 'rentStabilization'
              )
                .map((pk) => {
                  const def = DISTRICT_POLICY_DEFS[pk];
                  if (!def) return '';
                  const chk = activeDist.policies?.[pk] ? 'checked' : '';
                  return `<label class="insp-k" style="display:inline-flex;align-items:center;gap:5px;cursor:pointer;" title="${esc(def.summary)}">
                    <input type="checkbox" data-district-policy-w3="${pk}" ${chk} />
                    <span>${esc(def.label)}</span>
                  </label>`;
                })
                .join('')}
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

  private get cityHallTabsHost(): CityHallTabsHost {
    const self = this;
    return {
      cityDialog: self.cityDialog,
      cityWorkforceBody: self.cityWorkforceBody,
      cityTourismBody: self.cityTourismBody,
      progPower: self.progPower,
      cityHistorySvg: self.cityHistorySvg,
      cityHistoryCaption: self.cityHistoryCaption,
      cityHistoryTbody: self.cityHistoryTbody,
      boundCurationContainers: self.boundCurationContainers,
      handleCurationClick: self.handleCurationClick,
      visibleHistorySeries: self.visibleHistorySeries,
      get lastHistorySamples() { return self.lastHistorySamples; },
      set lastHistorySamples(v) { self.lastHistorySamples = v; },
      get historySvgKey() { return self.historySvgKey; },
      set historySvgKey(v) { self.historySvgKey = v; },
      get historyHover() { return self.historyHover; },
      set historyHover(v) { self.historyHover = v; },
    };
  }

  private renderCityWorkforceSection(state: WorldState, chosen = state.getChosenCiv(), report?: CitySystemsReport): void { renderCityWorkforceSectionImpl(this.cityHallTabsHost, state, chosen, report); }
  private renderCityTourismCurationSection(state: WorldState, chosen = state.getChosenCiv(), report?: CitySystemsReport): void { renderCityTourismCurationSectionImpl(this.cityHallTabsHost, state, chosen, report); }
  private renderGridPrioritySection(state: WorldState, chosen = state.getChosenCiv(), report?: CitySystemsReport): void { renderGridPrioritySectionImpl(this.cityHallTabsHost, state, chosen, report); }
  private buildFactionStandingsGridHtml(state: WorldState, buttonAttr: string): string { return buildFactionStandingsGridHtmlImpl(this.cityHallTabsHost, state, buttonAttr); }
  private renderCityAnnualGazetteSection(state: WorldState, chosen = state.getChosenCiv()): void { renderCityAnnualGazetteSectionImpl(this.cityHallTabsHost, state, chosen); }
  private renderCityMilestonesSection(state: WorldState, chosen = state.getChosenCiv()): void { renderCityMilestonesSectionImpl(this.cityHallTabsHost, state, chosen); }
  private renderCityMayorClimateSection(state: WorldState, chosen = state.getChosenCiv()): void { renderCityMayorClimateSectionImpl(this.cityHallTabsHost, state, chosen); }
  private renderCitySocialServicesSection(chosen: ReturnType<WorldState['getChosenCiv']>): void { renderCitySocialServicesSectionImpl(this.cityHallTabsHost, chosen); }
  private renderCityAchievementsSection(): void { renderCityAchievementsSectionImpl(this.cityHallTabsHost); }
  private renderCityHappinessSection(state: WorldState, chosen = state.getChosenCiv()): void { renderCityHappinessSectionImpl(this.cityHallTabsHost, state, chosen); }
  private renderCityEventsSection(state: WorldState, chosen = state.getChosenCiv()): void { renderCityEventsSectionImpl(this.cityHallTabsHost, state, chosen); }
  private renderCitySupplyChainSection(state: WorldState, chosen = state.getChosenCiv()): void { renderCitySupplyChainSectionImpl(this.cityHallTabsHost, state, chosen); }
  private renderCityCouncilSection(state: WorldState, chosen = state.getChosenCiv()): void { renderCityCouncilSectionImpl(this.cityHallTabsHost, state, chosen); }
  private renderHistoryChart(state: WorldState, civName: string, liveLandVal: number, livePollution: number, liveTraffic: number, liveTransitPct = 0): void { renderHistoryChartImpl(this.cityHallTabsHost, state, civName, liveLandVal, livePollution, liveTraffic, liveTransitPct); }
  private renderPantheon(): void {
    const state = this.deps.getState();
    const chosen = state.getChosenCiv();
    const victoryLabelHtml = state.victory
      ? `🏆 ${esc(state.victory.winnerName)} (${esc(state.victory.type.toUpperCase())}, Yr ${state.victory.year})`
      : `${state.tradeRoutes.length} Active Trade Route(s)`;

    this.pantheonBody.innerHTML = renderPantheonViewHtml({
      state,
      chosen,
      victoryLabelHtml,
      relicSwapDraft: this.relicSwapDraft,
    });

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

  public openAges(tab: 'ages' | 'tech' = 'ages'): void {
    this.agesTab = tab;
    this.renderAges();
    if (!this.agesDialog.open) this.agesDialog.showModal();
  }

  public openTechTree(): void {
    this.openAges('tech');
  }

  private renderAges(): void {
    const state = this.deps.getState();
    const chosen = state.getChosenCiv();
    const techRep = computeDevPointsBreakdown(chosen);
    const techBadge =
      chosen.techTreeEnabled && techRep.available > 0
        ? `<span class="ages-tab-dp">${techRep.available} DP</span>`
        : '';
    const tabBarHtml = `
      <div class="ages-tab-bar" role="tablist" aria-label="Ages and Civic Tech Tree">
        <button type="button" class="ages-tab-btn" role="tab" data-ages-tab="ages" aria-selected="${this.agesTab === 'ages'}">🏛️ Ages &amp; Mega-Wonders</button>
        <button type="button" class="ages-tab-btn" role="tab" data-ages-tab="tech" aria-selected="${this.agesTab === 'tech'}">🌳 Civic Tech Tree ${techBadge}</button>
      </div>
    `;

    if (this.agesTab === 'tech') {
      this.agesDialog.classList.add('ages-dialog--tech');
      this.agesBody.innerHTML = `${tabBarHtml}${renderTechTreeHtml(state)}`;
      this.agesBody.querySelectorAll<HTMLButtonElement>('[data-ages-tab]').forEach((btn) => {
        btn.addEventListener('click', () => {
          this.agesTab = btn.dataset.agesTab === 'tech' ? 'tech' : 'ages';
          this.renderAges();
        });
      });
      wireTechTreeInteractions(this.agesBody, {
        getState: () => this.deps.getState(),
        onMutated: (msg) => this.deps.onStateMutated(msg, 'click'),
        rerender: () => this.renderAges(),
      });
      return;
    }

    this.agesDialog.classList.remove('ages-dialog--tech');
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
      ${tabBarHtml}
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

    this.agesBody.querySelectorAll<HTMLButtonElement>('[data-ages-tab]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.agesTab = btn.dataset.agesTab === 'tech' ? 'tech' : 'ages';
        this.renderAges();
      });
    });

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

    this.oraclesBody.innerHTML = renderOraclesViewHtml({
      state,
      chosen,
      factionStandingsHtml: this.buildFactionStandingsGridHtml(state, 'data-oracle-lobby-faction'),
    });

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

    this.miraclesBody.innerHTML = renderMiraclesViewHtml({ state, chosen });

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

  private get worldSavesHost(): WorldSavesHost {
    const self = this;
    return {
      deps: self.deps,
      worldDialog: self.worldDialog,
      worldBody: self.worldBody,
      get savesEditing() { return self.savesEditing; },
      set savesEditing(v) { self.savesEditing = v; },
      get savesNote() { return self.savesNote; },
      set savesNote(v) { self.savesNote = v; },
      get savesNoteBad() { return self.savesNoteBad; },
      set savesNoteBad(v) { self.savesNoteBad = v; },
      get saveNameDirty() { return self.saveNameDirty; },
      set saveNameDirty(v) { self.saveNameDirty = v; },
      renderPresetCards,
      paintPresetThumbs,
      getPickerSeed: () => pickerSeed,
      rerollPickerSeed,
    };
  }

  public openWorld(): void { openWorldImpl(this.worldSavesHost); }
  private renderWorld(): void { renderWorldImpl(this.worldSavesHost); }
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
