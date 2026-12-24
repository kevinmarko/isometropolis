import { openArchitectureCatalog } from './ui/architectureCatalog.ts';
import {
  ACHIEVEMENT_STORAGE_KEY,
  evaluateAchievements,
  parseStoredAchievements,
  serializeStoredAchievements,
} from './sim/achievements.ts';
import { formatAchievementToastText } from './ui/achievementsView.ts';
// [feat-budget-emergency]
import type { ServiceFundingId } from './types.ts';
// [/feat-budget-emergency]
import { canLotRedesign, describeLotDesign } from './render3d/buildings/designCatalog.ts';
import { getMultiTileSize } from './sim/constants.ts';
// [feat-worldgen-terraform]
import { isSculptTool } from './sim/terraformBrushes.ts';
// [/feat-worldgen-terraform]
import { effectiveDesignSeed } from './sim/designSeed.ts';
import { RUIN_LOSS_WARNING, isUnexploredRuin } from './sim/tourism.ts';
import { tileStyleEra } from './render/styleEra.ts';
import { openLotDesignPicker } from './ui/lotDesignPicker.ts';
import { startIncident } from './sim/incidents.ts';
import { startCityEvent } from './sim/events.ts';
// [feat-aviation]
import { stampAirportDemo } from './sim/aviationDemo.ts';
import { triggerSpectacle } from './sim/spectacles.ts'; // [feat-living-waterfronts]
import { stampStructure } from './sim/stampStructure.ts'; // [feat-living-waterfronts]
import { stampCleanTechDemo } from './sim/cleanTech/demo.ts';
import { computeAirportTier } from './sim/aviation.ts';
// [/feat-aviation]
import type { AdaptiveReuseChoice, CityEventKind, CivicSpectacleKind, CustomCoasterDesign, DisasterResponseChoice, PlacementSynergy, Season, SpectacleKindId, TelegraphedDisasterKind, ThemeParkMiniGameData, UnitAgent } from './types.ts';
import { compositeTiltShift, effectivePhotoViewYaw, formatPhotoSunTime } from './ui/photoPostcard.ts';
import { evaluatePlacementSynergy } from './sim/placementSynergy.ts';
import {
  addDraftItem,
  DRAFT_CLEAR_CONFIRM_MS,
  evaluateDraftPlan,
  isDraftableTool,
  isDraftClearArmed,
  pressDraftClear,
  removeDraftAt,
  removeDraftItem,
  stageBlueprintIntoDraft,
  STAGED_TWIN_REFUSAL,
  draftStageRefusal,
  draftPlanToBlueprint,
  toDraftCorridorSpec,
  undoLastDraftItem,
  type DraftClearArm,
} from './sim/draftPlan.ts';
import { DraftDrawer } from './ui/draftDrawer.ts';
import { CoasterDesignerModal } from './ui/coasterDesignerModal.ts';
import { SoundEngine } from './audio.ts';
import { CASINO_THEME_DEFS } from './sim/nightlife.ts';
import {
  centerCameraOnTile,
  clampZoom,
  getCameraRotation,
  getCompassHeadingLabel,
  inBounds,
  rotateCameraBy,
  screenToTileElevated,
  tileToScreenElevated,
  zoomAtScreenPoint,
  setCloseZoomAllowed,
} from './render/isoMath.ts';
import { renderMinimap, setLandValueSubMode as setMinimapLandValueSubMode } from './render/minimap.ts';
import { FollowCamController, type FollowFilter, emptyRosterMessage } from './render/followCam.ts';
import { canInspectRoutesOnTile, clearRouteQueryCache, type RouteQueryView } from './render/routeQuery.ts';
import { cardActionsFor, pressInspectorAction, shownUpgrade } from './ui/inspectActions.ts';
import { RouteQueryPanel, flyAlongRoute, routePlaceName } from './ui/routeQueryPanel.ts';
import {
  getTerrainMeshCache,
  renderWorld,
  resolveAutoPreviewRotation,
  type LineBuilderOverlayState,
  type SmartFixMark,
} from './render/sprites.ts';
import { TRANSIT_LINE_COLOR_SWATCHES, transitLineColor } from './render3d/dynamic/transitService.ts';
import { isRotateKeyBlockedTarget } from './ui/keyboardFocus.ts';
import { subwayCurveViewAction } from './ui/subwayCurveView.ts';
import { recommendSmartToolForTile } from './sim/smartTools.ts';
import {
  MAP_PRESET_LABELS,
  createSaveSlots,
  type SaveResult,
  type SlotMeta,
  type StorageLike,
} from './sim/saveSlots.ts';
import { locateSmartFixTarget } from './sim/smartFixTarget.ts';
import type { ProblemKind } from './sim/problemSpots.ts';
import {
  SUBWAY_DEPTH_Y,
  TUNNEL_DEPTH_Y,
  WATER_DEPTH_Y,
  type UndergroundFilters,
  undergroundTrainPose,
} from './render/undergroundRenderer.ts';
import {
  BRIDGE_KIND_DEFS,
  ERA_DEFS,
  MILITARY_STANCE_DEFS,
  MUSTER_ROLE_DEFS,
  ROAD_STYLE_DEFS,
  PARK_STYLE_DEFS,
  PLAZA_STYLE_DEFS,
  CANAL_STYLE_DEFS,
  PARK_CAP_STYLE_DEFS,
  ROAD_STYLE_ORDER,
  STRUCTURE_DEFS,
  TOOL_DEFS,
  WAR_RELIC_DEFS,
  isCombatUnitRole,
  isViaductStation,
  MAX_ERA,
} from './sim/constants.ts';
import { WorldState } from './sim/engine.ts';
import { isRoadStampTool, previewRoadStamp } from './sim/roadStamps.ts';
import { bridgeKindProblem } from './sim/roadPlanner.ts';
import { createShowcaseMetropolis } from './sim/showcaseCity.ts';
import { isUnitGarrisoned } from './sim/units.ts';
import { ZOOM_INTERACTIVE_MS, nextMacroAccum, shouldDeferMacroTick } from './sim/tickDeferral.ts';
import { Renderer3D, surfaceViewTileCorners, type Quality3D } from './render3d/renderer3d.ts';
import { getMegaWonderUnlockStatus, type MegaWonderId } from './sim/pantheon.ts';
import {
  BridgeKind,
  CameraState,
  CivDoctrine,
  Coord,
  CorridorDragPlan,
  MAP_SIZE,
  MilitaryStance,
  MusterRoleChoice,
  OverlayMode,
  RoadAutoZoneChoice,
  ParkStyle,
  ParkCapStyle,
  PlazaStyle,
  CanalStyle,
  CasinoTheme,
  DistrictSpecialization,
  DistrictArchTheme,
  RoadStyle,
  StructureType,
  SurveyGridMode,
  TILE_H,
  Tile,
  ToolId,
  ToolPreviewDetails,
  TransitMode,
  UndergroundClearMask,
  ViewLayerMode,
  WarRelicId,
  ZoneDensity,
} from './types.ts';
import { closeTopLayer, initModernWebFallbacks } from './ui/a11yFallbacks.ts';
import { bindTopMenuPlacement } from './ui/menuPlacement.ts';
import { HudView, canRotateTool } from './ui/hud.ts';
import { UxHud } from './ui/uxTooling.ts';
import { TourController, TOUR_STEPS, hasSeenTour, tourDayOverrideFor, type TourStep } from './ui/tour.ts';
import { DEFAULT_TOOL, escapeAction, keyRepeatAllowed, toolAfterButtonClick } from './ui/toolSelection.ts';
import { pushRecentTool } from './ui/recentTools.ts';
import { keyLetter, mapKeyAction } from './ui/shortcuts.ts';
import { mountShortcutsSheet } from './ui/shortcutsSheet.ts';
import { SpacePanGesture } from './ui/spacePan.ts';
import {
  SERVICE_KIND_LABEL,
  getServiceOverlayKind,
  isServiceOverlayKind,
  nextServiceOverlayKind,
  setServiceOverlayKind,
  type ServiceOverlayKind,
} from './render/serviceOverlay.ts';
import {
  UTILITY_LAYER_LABEL,
  getUtilityLayer,
  isUtilityLayer,
  nextUtilityLayer,
  setUtilityLayer,
  type UtilityLayer,
} from './render/utilityOverlay.ts';
import { DataOverlays3D, type DataOverlayFlags } from './render3d/overlays3d.ts';
import { diagnoseTraffic } from './sim/trafficDiagnosis.ts';
import { type TrafficLens, isAllTraffic, phaseOfDayTime } from './sim/trafficLens.ts';
import { SmartFixMark3D } from './render3d/smartFixMark3d.ts';
import { DefenseOverlay3D } from './render3d/defenseOverlay3d.ts';
import { chokepointScore } from './sim/war/chokepoints.ts';
// [feat-blueprints]
import { BlueprintGhost3D, type GhostInput } from './render3d/blueprintGhost3d.ts';
import {
  canLinkSkybridge,
  canStartSkybridge,
  linkSkybridge,
  resolveSkybridgeGeometry,
  skybridgeFootprintAt,
} from './sim/cleanTech/skybridge.ts';
import { reuseLotCoords } from './sim/cleanTech/adaptiveReuse.ts';
import { BlueprintLibrary, BlueprintPanel, browserStorage as blueprintStorage } from './ui/blueprintPanel.ts';
import {
  IDENTITY_TRANSFORM,
  MAX_CAPTURE_SIDE,
  applyStamp,
  captureBlueprint,
  describeValidation,
  mirrorBlueprint,
  originForCursor,
  rotateBlueprint,
  transformedBlueprint,
  validateStamp,
  type Blueprint,
  type BlueprintAxis,
  type StampValidation,
  type TileRect,
} from './sim/blueprints.ts';
// [/feat-blueprints]
// [feat-district-identity]
import { openDistrictRename } from './ui/districtRenameBox.ts';
import { createElectionNotices } from './ui/electionNotices.ts';
import { districtSpecBlocker } from './sim/districtIdentity.ts';
// [/feat-district-identity]
import { CurvePreview3D } from './render3d/curvePreview3d.ts';
import { findNetworkGaps } from './sim/networkDiagnostics.ts';
import { TransitLineOverlay3D } from './render3d/transitOverlay3d.ts';
import { BuildingHighlight, footprintOf, isInspectableBuilding } from './render3d/inspectHighlight.ts';
import { ROTATION_TWEEN_MS, RotationTween, pickGroundAtScreen, shortestRotationSteps, tweenedCamera, type GroundOffset } from './render3d/cameraTween.ts';
import { ELEV_UNIT, WATER_Y, groundHeightAt } from './render3d/coords3d.ts';
import { getRoadDeckHeightAt } from './render3d/roads/splines.ts';
import { maxSurfaceHeight, surfaceHeightSampler, terrainSurfaceHeightAt } from './render3d/terrainField.ts';
import { OrthographicCamera, Vector3, type Object3D } from 'three';
import { cameraLookTarget } from './render3d/isoCamera.ts';
import { pickDynamicAt, trackDynamic, prettyKind, worldToScreen } from './render3d/dynamicPicker.ts';
import { ModalsController, type ModalsDependencies } from './ui/modals.ts';
import { MapGeneratorModal } from './ui/mapGeneratorModal.ts';
import { ThemeParkMinigameStudio } from './ui/themeParkMinigameModal.ts';
import { isDockTab, mountDockTabs } from './ui/dockTabs.ts';
import { OUTLINE_RING_RADIUS, outlineKeys, ringTileKeys } from './ui/problemsModel.ts';
import {
  compileMiniParkBlueprint,
  type CompiledParkBlueprint,
  type MiniParkCellKind,
} from './sim/themeParkMinigame.ts';
import './style.css';
import { setElementsIndexEnabled } from './sim/elements.ts';
import { TRUSTED_CENSUS_MAX_AGE_S, setRealtimeCensusMaxAge } from './sim/structureCensus.ts';

// The shipping game opts in to two sim shortcuts that tests deliberately leave off (they write tile fields directly):
// the flagged-tile list for the weather / fertility tick, and a longer realtime-census refresh. Both keep a safety net
// (a full resync every few ticks / every macro tick), see sim/elements.ts and sim/structureCensus.ts.
setElementsIndexEnabled(true);
setRealtimeCensusMaxAge(TRUSTED_CENSUS_MAX_AGE_S);

/** The single autosave older builds wrote; moved into a saved-game slot on first start (see sim/saveSlots.ts). */
const STORAGE_KEY = 'isometropolis_autosave_v9';
const PROBLEM_BADGES_KEY = 'isopantheon_problem_badges_v1';

initModernWebFallbacks();
bindTopMenuPlacement();

const canvas = document.getElementById('city-canvas') as HTMLCanvasElement;
const ctx = canvas.getContext('2d')!;
const minimapCanvas = document.getElementById('minimap-canvas') as HTMLCanvasElement;
const canvas3d = document.getElementById('city-canvas-3d') as HTMLCanvasElement;
/** The city is drawn in 3D (WebGL2); the 2D canvas on top only carries overlays and the underground view. */
function createRenderer3D(): Renderer3D | null {
  if (!canvas3d || !Renderer3D.isSupported()) return null;
  try {
    const r = new Renderer3D(canvas3d);
    const rect = canvas3d.getBoundingClientRect();
    r.resize(Math.max(1, rect.width), Math.max(1, rect.height), Math.min(window.devicePixelRatio || 1, 2));
    return r;
  } catch (err) {
    console.warn('[3D] WebGL renderer unavailable', err);
    return null;
  }
}
/** Without WebGL2 there is no way to draw the city: say so on the page instead of starting the frame loop. */
function showWebGLUnavailable(): void {
  if (canvas3d) canvas3d.hidden = true;
  const msg = document.createElement('p');
  msg.id = 'webgl-unavailable';
  msg.className = 'webgl-unavailable';
  msg.setAttribute('role', 'alert');
  msg.textContent =
    "This browser can't run Isometropolis's 3D view — try an up-to-date Chrome, Edge, Safari or Firefox with hardware acceleration on.";
  (document.querySelector('.viewport-wrap') ?? document.body).append(msg);
}
const renderer3d: Renderer3D | null = createRenderer3D();
if (!renderer3d) showWebGLUnavailable();
setCloseZoomAllowed(true);

const sound = new SoundEngine();
const hud = new HudView();
const openShortcutsSheet = mountShortcutsSheet(document);
let activeThemeParkStamp: {
  design: ThemeParkMiniGameData;
  grid: MiniParkCellKind[][];
  rot: 0 | 1 | 2 | 3;
  plan: CompiledParkBlueprint;
} | null = null;

let activeCustomCoasterStamp: {
  design: CustomCoasterDesign;
  rot: 0 | 1 | 2 | 3;
} | null = null;

function syncCustomCoasterStampBanner(): void {
  if (!activeCustomCoasterStamp) return;
  const { design, rot } = activeCustomCoasterStamp;
  const nameEl = document.getElementById('banner-tool-name');
  const descEl = document.getElementById('banner-tool-desc');
  const def = STRUCTURE_DEFS.roller_coaster;
  const costText = state.infiniteMana ? 'Free (Inf. Mana)' : `${def.woodCost}🪵 ${def.stoneCost}🪨 ${def.goldCost}🪙`;
  if (nameEl) nameEl.textContent = `🎢 Place Custom Coaster: ${design.name} (4×4 · ${rot * 90}°)`;
  if (descEl) {
    descEl.textContent = `Custom 3D Roller Coaster (${costText}) — Click flat open land to construct · Press R to rotate · Esc or Right-click to cancel`;
  }
}

function armCustomCoasterStamp(design: CustomCoasterDesign): void {
  if (isPlacingDrag || isBoxSelecting) cancelPointerGestures(false);
  if (lineBuilderSession) closeLineBuilder();
  activeThemeParkStamp = null;
  // [feat-blueprints]
  cancelBlueprintModes(true);
  // [/feat-blueprints]
  syncDraftPlanUI();
  activeCustomCoasterStamp = { design: { ...design }, rot: 0 };
  syncCustomCoasterStampBanner();
  canvas.style.cursor = 'crosshair';
  const clearBtnFocus = () => {
    const el = document.activeElement as HTMLElement | null;
    if (el && el !== document.body && el !== canvas) el.blur();
  };
  clearBtnFocus();
  requestAnimationFrame(clearBtnFocus);
  updatePreview();
  hud.announce(`Armed Custom 3D Coaster "${design.name}" (4×4). Click flat land to build, or press R to rotate.`);
  sound.playClick();
}

function cancelCustomCoasterStamp(silent = false): void {
  if (!activeCustomCoasterStamp) return;
  activeCustomCoasterStamp = null;
  hud.syncToolSelection(activeTool, state);
  canvas.style.cursor = toolCursor();
  updatePreview();
  if (!silent) {
    hud.announce('Cancelled Custom Coaster placement.');
    sound.playClick();
  }
}

function rotateCustomCoasterStamp(): void {
  if (!activeCustomCoasterStamp) return;
  const nextRot = (((activeCustomCoasterStamp.rot + 1) % 4) as 0 | 1 | 2 | 3);
  activeCustomCoasterStamp.rot = nextRot;
  syncCustomCoasterStampBanner();
  updatePreview();
  hud.announce(`Rotated Custom Coaster (${nextRot * 90}°)`);
  sound.playClick();
}

function syncThemeParkStampBanner(): void {
  if (!activeThemeParkStamp) return;
  const { plan, rot } = activeThemeParkStamp;
  const nameEl = document.getElementById('banner-tool-name');
  const descEl = document.getElementById('banner-tool-desc');
  const costText = state.infiniteMana
    ? 'Free (Inf. Mana)'
    : `${plan.woodCost}🪵 ${plan.stoneCost}🪨 ${plan.goldCost}🪙`;
  if (nameEl) nameEl.textContent = `🏗️ Place Mini-Park Blueprint (${plan.width}×${plan.height} · ${rot * 90}°)`;
  if (descEl) {
    descEl.textContent = `${plan.attractionsLabel} (${costText}) — Click flat open land to construct · Press R to rotate · Esc or Right-click to cancel`;
  }
}

function armThemeParkStamp(design: ThemeParkMiniGameData, grid: MiniParkCellKind[][]): void {
  if (isPlacingDrag || isBoxSelecting) cancelPointerGestures(false);
  if (lineBuilderSession) closeLineBuilder();
  // [feat-blueprints]
  cancelBlueprintModes(true);
  // [/feat-blueprints]
  syncDraftPlanUI();
  const plan = compileMiniParkBlueprint(grid, 0);
  activeThemeParkStamp = { design, grid, rot: 0, plan };
  syncThemeParkStampBanner();
  canvas.style.cursor = 'crosshair';
  // Native <dialog>.close() returns focus to the button that opened it; clear it so R / WASD / Esc work right away.
  const clearBtnFocus = () => {
    const el = document.activeElement as HTMLElement | null;
    if (el && el !== document.body && el !== canvas) el.blur();
  };
  clearBtnFocus();
  requestAnimationFrame(clearBtnFocus);
  updatePreview();
  hud.announce(`Armed Mini-Park Blueprint (${plan.width}×${plan.height}). Click open flat land to build, or press R to rotate.`);
  sound.playClick();
}

function cancelThemeParkStamp(silent = false): void {
  if (!activeThemeParkStamp) return;
  activeThemeParkStamp = null;
  hud.syncToolSelection(activeTool, state);
  canvas.style.cursor = toolCursor();
  updatePreview();
  if (!silent) {
    hud.announce('Cancelled Mini-Park Blueprint placement.');
    sound.playClick();
  }
}

function rotateThemeParkStamp(): void {
  if (!activeThemeParkStamp) return;
  const nextRot = (((activeThemeParkStamp.rot + 1) % 4) as 0 | 1 | 2 | 3);
  activeThemeParkStamp.rot = nextRot;
  activeThemeParkStamp.plan = compileMiniParkBlueprint(activeThemeParkStamp.grid, nextRot);
  syncThemeParkStampBanner();
  updatePreview();
  hud.announce(`Rotated Mini-Park Blueprint (${nextRot * 90}°)`);
  sound.playClick();
}

// [feat-blueprints]
/**
 * Blueprints (sim/blueprints.ts): the saved library, the stamp being placed, and the area-capture drag. Stamp keys
 * (Q/E turn, X/Y flip, M mirrored pair, Esc cancel) only act while a stamp is armed, so no other tool changes.
 */
const blueprintLibrary = new BlueprintLibrary(blueprintStorage());
blueprintLibrary.load();
const blueprintPanel = new BlueprintPanel({
  library: blueprintLibrary,
  onStartCapture: () => armBlueprintCapture(),
  onStartStamp: (bp, symmetry) => armBlueprintStamp(bp, symmetry),
  onStageToDraft: (bp, symmetry) => armBlueprintStamp(bp, symmetry, 'stage'),
  announce: (m) => hud.announce(m),
  playClick: () => sound.playClick(),
});
interface BlueprintStampSession {
  /** 'build' stamps on click; 'stage' adds the blueprint to the Master Plan, unpaid. */
  mode: 'build' | 'stage';
  /** The blueprint as saved. */
  bp: Blueprint;
  /** The blueprint as the player has turned and flipped it so far (before any mirrored pair). */
  shown: Blueprint;
  symmetry: BlueprintAxis | null;
  /** Bumped on every change, so the preview is only recomputed when something moved. */
  rev: number;
  validation: StampValidation | null;
  cacheKey: string;
  /** Where the last piece went into the Master Plan: the cursor resting there means success, not a refusal. */
  addedAt?: Coord;
}
let activeBlueprintStamp: BlueprintStampSession | null = null;
let blueprintCapture: { anchor: Coord | null; end: Coord | null; dragging: boolean } | null = null;
/** What the 3D ghost should show; a new object only when it changes (the ghost rebuilds by identity). */
let blueprintGhostInput: GhostInput | null = null;
let blueprintGhost3d: BlueprintGhost3D | null = null;
let blueprintCaptureKey = '';
let draftPlanGhostInput: GhostInput | null = null;
let draftPlanGhost3d: BlueprintGhost3D | null = null;
let lastDraftAffordable = false;
let draftClearArm: DraftClearArm | null = null;
let draftClearTimer: number | null = null;
/** The "List" in the Master Plan bar. */
const draftDrawer = new DraftDrawer({
  onShow: (id) => {
    const item = state.draftPlan.items.find((it) => it.id === id);
    const tiles = item?.tiles.filter((c) => c.x >= 0 && c.y >= 0 && c.x < MAP_SIZE && c.y < MAP_SIZE) ?? [];
    if (!item || tiles.length === 0) return;
    const xs = tiles.map((c) => c.x);
    const ys = tiles.map((c) => c.y);
    const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
    const span = Math.max(x1 - x0, y1 - y0);
    flyTo(Math.round((x0 + x1) / 2), Math.round((y0 + y1) / 2), Math.min(2.2, Math.max(0.9, 18 / (span + 6))), 700);
    hud.announce(`Showing "${item.label}" on the map.`);
    sound.playClick();
  },
  onRemove: (id) => {
    const gone = removeDraftItem(state.draftPlan, id);
    if (!gone) return;
    hasUnsavedChanges = true;
    syncDraftPlanUI();
    if (activeBlueprintStamp) activeBlueprintStamp.cacheKey = ''; // the room left in the plan changed
    updatePreview();
    hud.announce(`Removed "${gone.label}" from the plan.`);
    sound.playClick();
  },
});

/** Show whether the Master Plan's "Clear" button is waiting for its second press. */
function setDraftClearArm(arm: DraftClearArm | null): void {
  draftClearArm = arm;
  if (draftClearTimer !== null) window.clearTimeout(draftClearTimer);
  draftClearTimer = arm ? window.setTimeout(() => setDraftClearArm(null), DRAFT_CLEAR_CONFIRM_MS) : null;
  const btn = document.getElementById('btn-draft-clear');
  if (!btn) return;
  btn.textContent = arm ? '⚠️ Clear all?' : '🗑️ Clear';
  btn.title = arm ? 'Press again to discard every staged piece' : 'Discard all staged ghost items';
}

function syncDraftPlanUI(): void {
  // The question was about the plan as it was: a changed plan has to be asked about again.
  if (draftClearArm && !isDraftClearArmed(state.draftPlan, draftClearArm, performance.now())) setDraftClearArm(null);
  const evalRes = evaluateDraftPlan(state, state.draftPlan);
  const nowReady = evalRes.itemCount > 0 && evalRes.affordable;
  if (nowReady && !lastDraftAffordable && state.draftPlan.items.length > 0) {
    hud.announce('✅ Funds ready! Your Master Plan can now be committed in one click.');
  }
  lastDraftAffordable = nowReady;
  hud.syncDraftPlanBar(state, evalRes);
  draftDrawer.sync(evalRes.items);
  // The ghost is rebuilt whenever this object changes, so keep it while the tiles are the same ones.
  if (evalRes.ghostTiles.length === 0) draftPlanGhostInput = null;
  else if (draftPlanGhostInput?.tiles !== evalRes.ghostTiles) {
    draftPlanGhostInput = { tiles: evalRes.ghostTiles, outline: null };
  }
}

function closeAllPopovers(except?: HTMLElement | null): void {
  const selectors =
    '.top-menu[popover], .rail-flyout[popover], #chronicle-popover, #citizen-pulse-popover, #atmosphere-popover';
  document.querySelectorAll<HTMLElement>(selectors).forEach((el) => {
    if (except && el === except) return;
    try {
      (el as HTMLElement & { hidePopover?: () => void }).hidePopover?.();
    } catch {
      // Already closed or not in top layer.
    }
    el.classList.remove('popover-open');
  });
}

function refreshCityHallIfOpen(): void {
  const dlg = document.getElementById('city-dialog') as HTMLDialogElement | null;
  if (dlg?.open || dlg?.hasAttribute('open')) {
    modals.renderCityHall();
  }
}

function toggleDraftPlanMode(force?: boolean): void {
  const next = force !== undefined ? force : !state.draftPlan.active;
  if (next && blueprintsActive()) cancelBlueprintModes(true);
  if (next) closeAllPopovers();
  state.draftPlan.active = next;
  setDraftClearArm(null);
  syncDraftPlanUI();
  hud.announce(
    next
      ? 'Master Plan Ghost Mode ON — sketch roads, transit, zones & buildings without spending funds yet.'
      : 'Master Plan Ghost Mode paused (staged ghosts remain until committed or cleared).'
  );
  sound.playClick();
}

function blueprintsActive(): boolean {
  return activeBlueprintStamp !== null || blueprintCapture !== null;
}

/** Whether the city can pay `c` right now (same rule as the stamp check's shortfall). */
// [review-fix] U1
function blueprintAffordableNow(c: StampValidation['cost']): boolean {
  if (state.infiniteMana) return true;
  const civ = state.getChosenCiv();
  return c.gold <= civ.gold && c.wood <= civ.wood && c.stone <= civ.stone && c.faith <= state.faith;
}

/** The blueprint with the mirrored pair applied: what a click would stamp. */
function blueprintStampShape(s: BlueprintStampSession): Blueprint {
  return transformedBlueprint(s.shown, { ...IDENTITY_TRANSFORM, symmetry: s.symmetry });
}

function cancelBlueprintModes(silent: boolean): void {
  if (!blueprintsActive()) return;
  const stampMode = activeBlueprintStamp?.mode ?? null;
  activeBlueprintStamp = null;
  blueprintCapture = null;
  blueprintGhostInput = null;
  blueprintCaptureKey = '';
  previewTiles = [];
  previewDetails = null;
  previewLabel = '';
  previewSynergy = null;
  hud.syncToolSelection(activeTool, state);
  canvas.style.cursor = toolCursor();
  updatePreview();
  if (!silent) {
    hud.announce(
      stampMode === 'stage'
        ? 'Finished placing blueprints in the Master Plan.'
        : stampMode === 'build'
          ? 'Cancelled the blueprint stamp.'
          : 'Cancelled the blueprint capture.'
    );
    sound.playClick();
  }
}

function armBlueprintStamp(bp: Blueprint, symmetry: BlueprintAxis | null, mode: BlueprintStampSession['mode'] = 'build'): void {
  if (isPlacingDrag || isBoxSelecting) cancelPointerGestures(false);
  if (lineBuilderSession) closeLineBuilder();
  activeThemeParkStamp = null;
  activeCustomCoasterStamp = null;
  blueprintCapture = null;
  blueprintGhostInput = null;
  activeBlueprintStamp = { mode, bp, shown: bp, symmetry, rev: 0, validation: null, cacheKey: '' };
  canvas.style.cursor = 'crosshair';
  const clearBtnFocus = () => {
    const el = document.activeElement as HTMLElement | null;
    if (el && el !== document.body && el !== canvas) el.blur();
  };
  clearBtnFocus();
  requestAnimationFrame(clearBtnFocus);
  updatePreview();
  hud.announce(
    mode === 'stage'
      ? `Placing "${bp.name}" in the Master Plan. Click to add it; nothing is paid yet. Q and E turn it, X and Y flip it, M adds its mirror image, Esc finishes.`
      : `Armed blueprint "${bp.name}". Click to stamp it. Q and E turn it, X and Y flip it, M adds its mirror image, Esc cancels.`
  );
  sound.playClick();
}

function armBlueprintCapture(): void {
  if (isPlacingDrag || isBoxSelecting) cancelPointerGestures(false);
  if (lineBuilderSession) closeLineBuilder();
  activeThemeParkStamp = null;
  activeCustomCoasterStamp = null;
  activeBlueprintStamp = null;
  blueprintCapture = { anchor: null, end: null, dragging: false };
  blueprintGhostInput = null;
  blueprintCaptureKey = '';
  canvas.style.cursor = 'crosshair';
  updatePreview();
  hud.announce(`Drag across your city to pick the area to copy (up to ${MAX_CAPTURE_SIDE} by ${MAX_CAPTURE_SIDE} tiles). Esc cancels.`);
  sound.playClick();
}

function syncBlueprintBanner(text: string): void {
  const nameEl = document.getElementById('banner-tool-name');
  const descEl = document.getElementById('banner-tool-desc');
  if (nameEl) {
    nameEl.textContent = activeBlueprintStamp
      ? `${activeBlueprintStamp.mode === 'stage' ? '📝 Plan' : '📐 Stamp'}: ${activeBlueprintStamp.bp.name}${activeBlueprintStamp.symmetry ? ' (mirrored pair)' : ''}`
      : '📐 Capture a blueprint';
  }
  if (descEl) descEl.textContent = text;
}

function isUnexploredRuinAt(x: number, y: number): boolean {
  const t = state.tiles[y]?.[x];
  return Boolean(t && isUnexploredRuin(t));
}

/** Rebuild the stamp preview (cost banner and 3D ghost) for the current cursor tile; cheap when nothing changed. */
function updateBlueprintPreview(): void {
  previewTiles = [];
  previewCostFaith = 0;
  currentCorridorPlan = null;
  const cap = blueprintCapture;
  if (cap) {
    previewLabel = '';
    previewDetails = null;
    const a = cap.anchor ?? hoverTile;
    const b = cap.dragging ? (hoverTile ?? cap.end ?? a) : a;
    if (cap.dragging && hoverTile) cap.end = { ...hoverTile };
    if (!a || !b) {
      blueprintGhostInput = null;
      syncBlueprintBanner('Drag across your city to pick the area to copy. Esc or right-click cancels.');
      return;
    }
    const x0 = Math.min(a.x, b.x);
    const y0 = Math.min(a.y, b.y);
    const w = Math.abs(a.x - b.x) + 1;
    const h = Math.abs(a.y - b.y) + 1;
    const tooBig = w > MAX_CAPTURE_SIDE || h > MAX_CAPTURE_SIDE;
    const key = `c${x0},${y0},${w},${h}`;
    if (!blueprintGhostInput || blueprintCaptureKey !== key) {
      const tilesOut: GhostInput['tiles'] = [];
      for (let y = y0; y < y0 + h; y++) {
        for (let x = x0; x < x0 + w; x++) if (inBounds(x, y)) tilesOut.push({ x, y, state: tooBig ? 'blocked' : 'select' });
      }
      blueprintCaptureKey = key;
      blueprintGhostInput = { tiles: tilesOut, outline: { x: x0, y: y0, w, h } };
    }
    syncBlueprintBanner(
      tooBig
        ? `That area is ${w} by ${h}: too big. Keep it within ${MAX_CAPTURE_SIDE} by ${MAX_CAPTURE_SIDE} tiles.`
        : `Area ${w} by ${h}. Release to copy it. Esc or right-click cancels.`
    );
    return;
  }
  const s = activeBlueprintStamp;
  if (!s) return;
  if (!hoverTile) {
    blueprintGhostInput = null;
    s.validation = null;
    s.cacheKey = '';
    previewLabel = '';
    previewDetails = null;
    // [review-fix] U1: replace the old tool's banner ("Inspect World ...") straight away, not on the first mouse move
    syncBlueprintBanner('Move over the map to place it. Click to stamp · Q/E turn · X/Y flip · M mirrored pair · Esc or right-click cancels');
    return;
  }
  const shape = blueprintStampShape(s);
  const origin = originForCursor(shape, hoverTile);
  const key = `${origin.x},${origin.y}|${s.rev}|${s.symmetry ?? ''}|${state.renderDirtyVersion}|${state.chosenCivId}`;
  // [review-fix] U1: the key ignores gold, so also redo the check when what the player can afford has flipped
  if (s.cacheKey !== key || !s.validation || !blueprintGhostInput || blueprintAffordableNow(s.validation.cost) !== s.validation.affordable) {
    s.cacheKey = key;
    const v = validateStamp(state, shape, origin, state.chosenCivId);
    s.validation = v;
    const tilesOut: GhostInput['tiles'] = [];
    for (const t of v.tiles) {
      if (!inBounds(t.x, t.y)) continue;
      tilesOut.push({ x: t.x, y: t.y, state: !t.ok ? 'blocked' : t.noop ? 'noop' : 'ok' });
    }
    blueprintGhostInput = { tiles: tilesOut, outline: { x: origin.x, y: origin.y, w: shape.width, h: shape.height } };
  }
  const v = s.validation!;
  const free = state.infiniteMana;
  // Staging costs nothing yet, so money is no reason to refuse; only the plan's own limits are.
  const staging = s.mode === 'stage';
  const stageRefusal = staging ? draftStageRefusal(state.draftPlan, shape, origin) : null;
  const toBuild = v.blockedTiles > 0 ? `${v.okTiles} tiles to build, ${v.blockedTiles} blocked` : `${v.okTiles} tiles to build`;
  const justAdded = stageRefusal === STAGED_TWIN_REFUSAL && s.addedAt?.x === origin.x && s.addedAt?.y === origin.y;
  previewLabel = staging
    ? justAdded ? '✅ Added to the Master Plan' : stageRefusal ? `⚠️ ${stageRefusal}` : `📝 ${toBuild}`
    : v.canStamp ? `📐 ${describeValidation(v)}` : `⚠️ ${describeValidation(v)}`;
  previewDetails = {
    totalFaith: free ? 0 : v.cost.faith,
    woodCost: free ? 0 : v.cost.wood,
    stoneCost: free ? 0 : v.cost.stone,
    goldCost: free ? 0 : v.cost.gold,
    housingDelta: 0,
    jobsDelta: 0,
    validTiles: v.okTiles,
    label: previewLabel,
    // A blueprint that builds over an unexplored ruin loses its relic, the same as any other build.
    warning: v.tiles.some((t) => t.ok && !t.noop && isUnexploredRuinAt(t.x, t.y)) ? RUIN_LOSS_WARNING : undefined,
  };
  const costText = free
    ? 'Free (Inf. Mana)'
    : `${v.cost.gold} gold, ${v.cost.stone} stone, ${v.cost.wood} wood`;
  // [review-fix] U1: name the most common block reason; and when nothing can be built say so instead of "(0 gold, ...). Click to stamp"
  const topBlock = (v.blockedReasons[0]?.reason ?? '').split(/[.!]\s/)[0].replace(/[.!\s]+$/, '');
  const keys = 'Q/E turn · X/Y flip · M mirrored pair · Esc or right-click cancels';
  if (staging) {
    syncBlueprintBanner(
      justAdded
        ? `Added to the Master Plan. Move the mouse to add another, or press Esc to finish · ${keys}`
        : stageRefusal
        ? `${stageRefusal} ${keys}`
        : `Click to add it to the Master Plan (${toBuild}, ${costText} when you commit). Nothing is built or paid yet · ${keys}`
    );
  } else if (v.canStamp) {
    const why = v.blockedTiles > 0 && topBlock ? `, mostly: ${topBlock}` : '';
    syncBlueprintBanner(`${describeValidation(v)}${why} (${costText}). Click to stamp · ${keys}`);
  } else if (v.okTiles === 0 && v.noopTiles === 0) {
    syncBlueprintBanner(`Nothing here can be built${topBlock ? `: ${topBlock}` : ''}. ${keys}`);
  } else {
    syncBlueprintBanner(`${describeValidation(v).replace(/\s*Nothing was built\.?$/, '')} · ${keys}`);
  }
}

function commitBlueprintStamp(): void {
  const s = activeBlueprintStamp;
  if (!s || !hoverTile) return;
  const shape = blueprintStampShape(s);
  const origin = originForCursor(shape, hoverTile);
  if (s.mode === 'stage') {
    // What goes into the plan is the shape on screen, already turned, flipped and mirrored.
    const refusal = draftStageRefusal(state.draftPlan, shape, origin);
    if (refusal) {
      hud.announceFailure(refusal);
      sound.playAlert();
      return;
    }
    stageBlueprintIntoDraft(state.draftPlan, shape, origin);
    s.addedAt = { x: origin.x, y: origin.y };
    state.draftPlan.active = true;
    hasUnsavedChanges = true;
    syncDraftPlanUI();
    updatePreview();
    hud.announce(`Added "${s.bp.name}" to the Master Plan. Click to add another, or press Esc to finish.`);
    sound.playClick();
    return;
  }
  const res = applyStamp(state, shape, origin, state.chosenCivId, { label: `Blueprint: ${s.bp.name}` });
  if (!res.ok) {
    hud.announceFailure(res.message);
    sound.playAlert();
    return;
  }
  hasUnsavedChanges = true;
  pendingInteractiveCommit = true;
  renderer3d?.markInteractiveCommit();
  sound.playPlace(Math.max(1, res.placedTiles));
  hud.updateMetrics(state, true);
  refreshInspector();
  s.cacheKey = '';
  updatePreview();
  hud.announce(res.message);
  hud.showToast(res.message, 3600);
}

function finishBlueprintCapture(): void {
  const cap = blueprintCapture;
  if (!cap || !cap.anchor) return;
  const b = cap.end ?? cap.anchor;
  const rect: TileRect = {
    x: Math.min(cap.anchor.x, b.x),
    y: Math.min(cap.anchor.y, b.y),
    w: Math.abs(cap.anchor.x - b.x) + 1,
    h: Math.abs(cap.anchor.y - b.y) + 1,
  };
  blueprintCapture = null;
  blueprintGhostInput = null;
  blueprintCaptureKey = '';
  canvas.style.cursor = toolCursor();
  hud.syncToolSelection(activeTool, state);
  updatePreview();
  const result = captureBlueprint(state, rect, state.chosenCivId, {
    name: `Block ${blueprintLibrary.size + 1}`,
    createdAt: Date.now(),
  });
  if (!result.ok) {
    hud.announceFailure(result.summary);
    sound.playAlert();
  } else {
    sound.playBlessing();
  }
  // [review-fix] U1: open the result on the next tick, not inside the pointerup/click that ended the drag (that click used
  // to light-dismiss the dialog about a second later, so the player never saw "Copied N tiles" or the name box).
  window.setTimeout(() => blueprintPanel.showCapture(result), 60);
}

/** Stamp keys. Returns true when the key was a blueprint key (only while a stamp is armed). */
function handleBlueprintKey(e: KeyboardEvent): boolean {
  if (!blueprintsActive()) return false;
  if (e.key === 'Escape') {
    e.preventDefault();
    cancelBlueprintModes(false);
    return true;
  }
  const s = activeBlueprintStamp;
  if (!s || e.shiftKey || e.altKey || e.ctrlKey || e.metaKey) return false;
  // Q/E by where they sit, so on AZERTY the turn keys stay next to each other and A is not a turn
  const k = keyLetter(e);
  if (k === 'Q' || k === 'E') {
    s.shown = rotateBlueprint(s.shown, k === 'E' ? 1 : -1);
    hud.announce(k === 'E' ? 'Turned the blueprint right.' : 'Turned the blueprint left.');
  } else if (k === 'X' || k === 'Y') {
    s.shown = mirrorBlueprint(s.shown, k === 'X' ? 'x' : 'y');
    hud.announce(k === 'X' ? 'Flipped the blueprint left to right.' : 'Flipped the blueprint top to bottom.');
  } else if (k === 'M') {
    s.symmetry = s.symmetry === null ? 'x' : s.symmetry === 'x' ? 'y' : null;
    hud.announce(
      s.symmetry === null
        ? 'Placing the blueprint on its own.'
        : s.symmetry === 'x'
          ? 'Placing the blueprint with its mirror image on the right.'
          : 'Placing the blueprint with its mirror image below.'
    );
  } else {
    return false;
  }
  e.preventDefault();
  s.rev++;
  sound.playClick();
  updatePreview();
  return true;
}
// [/feat-blueprints]

const coasterDesigner = new CoasterDesignerModal({
  getState: () => state,
  onUpdateExisting: (coord, design) => {
    const res = state.applyCustomCoasterDesign(coord.x, coord.y, design);
    if (!res.ok) return { ok: false, reason: res.reason };
    hasUnsavedChanges = true;
    pendingInteractiveCommit = true;
    hud.updateMetrics(state, true);
    refreshInspector();
    refreshCityHallIfOpen();
    const msg = `🎢 Updated 3D Coaster to "${design.name}"!`;
    hud.announce(msg);
    hud.showToast(msg, 3400);
    return { ok: true, summary: msg };
  },
  onStartPlaceOnMap: (design) => {
    const cd = document.getElementById('city-dialog') as HTMLDialogElement | null;
    if (cd?.open) cd.close();
    armCustomCoasterStamp(design);
  },
  playClick: () => sound.playClick(),
  playSuccess: () => sound.playBlessing(),
  playAlert: () => sound.playAlert(),
});

const themeParkStudio = new ThemeParkMinigameStudio({
  getState: () => state,
  onApplied: (design) => {
    hasUnsavedChanges = true;
    hud.updateMetrics(state, true);
    refreshInspector();
    refreshCityHallIfOpen();
    hud.announce(`Mini-Park Blueprint (★${design.stars} · ${design.rating}/100) applied to 3D city!`);
  },
  onStartMapPlace: (design, grid) => {
    const cd = document.getElementById('city-dialog') as HTMLDialogElement | null;
    if (cd?.open) cd.close();
    armThemeParkStamp(design, grid);
  },
  onAutoBuild: (design) => {
    const cd = document.getElementById('city-dialog') as HTMLDialogElement | null;
    if (cd?.open) cd.close();
    const civ = state.getChosenCiv();
    const res = state.autoBuildThemeParkBlueprint(civ.id, design);
    if (!res.ok) {
      return { ok: false, reason: res.reason };
    }
    activeThemeParkStamp = null;
    hasUnsavedChanges = true;
    pendingInteractiveCommit = true;
    if (res.center) {
      centerCameraOnTile(cam, res.center.x + 0.5, res.center.y + 0.5);
      cam.zoom = Math.max(cam.zoom, 1.5);
    }
    if (res.focusTile) {
      selectedTile = { ...res.focusTile };
    }
    hud.updateMetrics(state, true);
    refreshInspector();
    refreshCityHallIfOpen();
    updatePreview();
    requestAnimationFrame(() => {
      const el = document.activeElement as HTMLElement | null;
      if (el && el !== document.body && el !== canvas) el.blur();
    });
    sound.playBlessing();
    const roadNote = res.roadConnectedTiles > 0 ? ' + street link' : '';
    const msg = `⚡ Built Mini-Park Blueprint (${res.placedCount} structures${roadNote}) in ${civ.name}!`;
    hud.announce(msg);
    hud.showToast(msg, 3800);
    return { ok: true, summary: msg };
  },
  playClick: () => sound.playClick(),
  playSuccess: () => sound.playBlessing(),
  playAlert: () => sound.playAlert(),
});

let startedFreshShowcase = false; // set by loadInitialWorld (function hoisting) when no autosave exists
/** Browser storage for saved games; a blocked/unavailable localStorage degrades to "saving fails with a message". */
function browserStorage(): StorageLike {
  try {
    return localStorage;
  } catch {
    const no = (): never => {
      throw new Error('storage unavailable');
    };
    return { length: 0, key: no, getItem: no, setItem: no, removeItem: no };
  }
}
const saveSlots = createSaveSlots(browserStorage());
/** The saved-game slot the running world autosaves into; null until the world has been saved once. */
let activeSlotId: string | null = null;
/** Which map the running world came from (a preset or the showcase), recorded with each save for the list. */
let currentMap: { key?: string; label?: string } = {};
let state = loadInitialWorld();
// Elections speak up with one toast each (a pledge waiting, a ballot result); City Hall has the button. No dialogs.
const electionNotices = createElectionNotices(state);
function announceElectionNews(): void {
  const msg = electionNotices.next(state);
  if (!msg) return;
  hud.showToast(msg, 8000);
  hud.announce(msg);
}
let activeTool: ToolId = 'inspect';
let overlay: OverlayMode = 'none';
let simSpeed: 0 | 1 | 2 | 4 = 1;
let visualTimeSec = 0;

/** Tick phases to run in one frame once the next tick is already due (a tick has about a dozen). */
const OVERDUE_PHASES_PER_FRAME = 4;
// The macro tick runs in phases, one per frame (engine.stepWorldTickSlice), so no single frame carries all of it.
// Anything the player does must see a whole tick: these listeners are registered first, in the capture phase, so a
// half-done tick completes before any button, shortcut or dialog handler reads or edits the world.
const CAMERA_KEYS = new Set(['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight']);
for (const type of ['pointerdown', 'pointerup', 'click', 'dblclick', 'contextmenu', 'keydown', 'input', 'change', 'drop']) {
  window.addEventListener(type, finishTickForInput, true);
}
function finishTickForInput(e: Event): void {
  if (!state.worldTickInProgress) return;
  // Starting a camera move must not stall: pan keys, and a press on the map (tools that build on press go through
  // engine methods, which finish the tick themselves).
  if (e.type === 'pointerdown' && e.target === canvas) return;
  if (e instanceof KeyboardEvent && !e.ctrlKey && !e.metaKey && !e.altKey && e.target === document.body && CAMERA_KEYS.has(e.code)) return;
  settleWorldTick();
}

/** Complete a half-done macro tick now (before recording or swapping the world) and run its after-tick work. */
function settleWorldTick(): void {
  state.finishWorldTick();
  followUpWorldTick();
}

/** After-tick work, run once for each finished sliced tick, however it was finished. */
function followUpWorldTick(): void {
  const done = state.takeFinishedWorldTick();
  if (!done) return;
  hasUnsavedChanges = true;
  if (done.eraAdvanced) {
    sound.playEraAdvance();
    syncBridgeKindToolbar();
    hud.syncRoadStyleSelection(state.activeRoadStyle, state);
  }
  if (state.totalTicks % 5 === 0) {
    checkAndUnlockAchievements();
  }
  if (state.totalTicks % 45 === 0) {
    scheduleBackgroundAutosave();
  }
  if (state.draftPlan.items.length > 0) {
    syncDraftPlanUI();
  }
}

let unlockedAchievements = (() => {
  try {
    return parseStoredAchievements(typeof localStorage !== 'undefined' ? localStorage.getItem(ACHIEVEMENT_STORAGE_KEY) : null);
  } catch {
    return new Map();
  }
})();
let achievementToastTimer: number | null = null;

function checkAndUnlockAchievements(): void {
  const newly = evaluateAchievements(state, unlockedAchievements);
  if (newly.length === 0) return;
  for (const a of newly) unlockedAchievements.set(a.id, a);
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(ACHIEVEMENT_STORAGE_KEY, serializeStoredAchievements(unlockedAchievements));
    }
  } catch {
    // Ignore storage errors in private browsing.
  }
  const toastEl = document.getElementById('achievement-toast');
  const msg = formatAchievementToastText(newly);
  if (toastEl && msg) {
    toastEl.textContent = msg;
    toastEl.hidden = false;
    if (achievementToastTimer !== null) window.clearTimeout(achievementToastTimer);
    achievementToastTimer = window.setTimeout(() => {
      toastEl.hidden = true;
    }, 5000);
  }
  if (msg) hud.announce(msg);
  sound.playBlessing();
}

const cam: CameraState = { x: 0, y: 0, zoom: 1.38, rotation: 0 };
const initialCap = state.getChosenCiv().capital ?? { x: MAP_SIZE / 2, y: MAP_SIZE / 2 };
centerCameraOnTile(cam, initialCap.x, initialCap.y);

let viewportW = 800;
let viewportH = 600;
let hoverTile: Coord | null = null;
let selectedTile: Coord | null = null;
let routeQueryActive = false;
/** Route Query's rows live in the Inspect tab, so turning it on brings that tab forward. */
function setRouteQuery(on: boolean): void {
  routeQueryActive = on;
  if (on) dockTabs?.select('inspect');
  refreshInspector();
}
/** Which route arcs to draw: the hovered or focused row of the Route Query panel, and its kind chips. */
let routeQueryView: RouteQueryView = {};
let routeQueryPanel: RouteQueryPanel | null = null;
let gridMode: SurveyGridMode = 'off';
let dragFlipBend = false;
let dragBlockGrid = false;
let dragStraightLock = false;
let currentCorridorPlan: CorridorDragPlan | null = null;
let bridgeRemembered = false;
let pendingInteractiveCommit = false;
let forceBlockRing = false;
let dragCurveMode = false;
let curvePendingStart: Coord | null = null;
let curvePendingControl: Coord | null = null;
let viewLayer: ViewLayerMode = 'surface';
const undergroundFilters: UndergroundFilters = {
  water: true,
  subway: true,
  tunnels: true,
  power: true,
};
let photoMode = false;
let photoTiltShift = false;
let photoOrbitActive = false;
let photoOrbitAngle = 0;
let photoBarHidden = false;
let photoSeasonOverride: Season | null = null;
type PhotoFilterPreset = 'none' | 'golden' | 'noir' | 'vintage' | 'blueprint';
let photoFilter: PhotoFilterPreset = 'none';
const PHOTO_FILTER_CSS: Record<PhotoFilterPreset, string> = {
  none: 'none',
  golden: 'sepia(0.22) saturate(1.25) contrast(1.06)',
  noir: 'grayscale(1) contrast(1.22)',
  vintage: 'sepia(0.32) contrast(0.96) brightness(1.04)',
  blueprint: 'hue-rotate(185deg) saturate(1.4) contrast(1.15)',
};
function syncPhotoModeControls(): void {
  const tsBtn = document.getElementById('btn-photo-tiltshift');
  const tsOverlay = document.getElementById('photo-tiltshift-overlay');
  if (tsBtn) tsBtn.setAttribute('aria-pressed', String(photoMode && photoTiltShift));
  if (tsOverlay) tsOverlay.hidden = !(photoMode && photoTiltShift);
  const orbBtn = document.getElementById('btn-photo-orbit');
  if (orbBtn) {
    orbBtn.setAttribute('aria-pressed', String(photoMode && photoOrbitActive));
    orbBtn.textContent = photoMode && photoOrbitActive ? '⏸ Orbit' : '🔄 Orbit';
  }
  const yawResetBtn = document.getElementById('btn-photo-yaw-reset');
  if (yawResetBtn) {
    const hasYaw = photoMode && Math.abs(photoOrbitAngle) > 1e-3;
    yawResetBtn.hidden = !hasYaw;
    if (hasYaw) {
      const deg = Math.round(((photoOrbitAngle * 180) / Math.PI) % 360);
      yawResetBtn.textContent = `↺ ${deg}°`;
    }
  }
  const hideBtn = document.getElementById('btn-photo-hide-bar');
  if (hideBtn) hideBtn.setAttribute('aria-pressed', String(photoMode && photoBarHidden));
  const bar = document.getElementById('photo-mode-bar');
  if (bar) bar.classList.toggle('controls-hidden', photoMode && photoBarHidden);
  const seasonSel = document.getElementById('photo-season-select') as HTMLSelectElement | null;
  const wantSeason = photoSeasonOverride ?? 'live';
  if (seasonSel && seasonSel.value !== wantSeason) seasonSel.value = wantSeason;
  const sunSlider = document.getElementById('photo-sun-slider') as HTMLInputElement | null;
  const sunVal = photoDayTimeOverride ?? state.dayTime;
  if (sunSlider && Math.abs(Number(sunSlider.value) - sunVal) > 1e-4) {
    sunSlider.value = String(sunVal);
  }
  const sunLabel = document.getElementById('photo-sun-label');
  if (sunLabel) sunLabel.textContent = formatPhotoSunTime(photoDayTimeOverride);
  const filterSel = document.getElementById('photo-filter-select') as HTMLSelectElement | null;
  if (filterSel && filterSel.value !== photoFilter) filterSel.value = photoFilter;
  for (const k of ['golden', 'noir', 'vintage', 'blueprint'] as const) {
    document.body.classList.toggle(`photo-filter-${k}`, photoMode && photoFilter === k);
  }
}
let photoDayTimeOverride: number | null = null;
const followCam = new FollowCamController();
let dynamicRootCache: Object3D | null = null;
/** The cars/people layer root (cached): picking and per-frame tracking walk ~35 pools, not the whole scene. */
function dynamicRoot(): Object3D | null {
  if (!renderer3d) return null;
  if (!dynamicRootCache || dynamicRootCache.parent !== renderer3d.scene) {
    dynamicRootCache = renderer3d.scene.getObjectByName('dynamic-layer-3d') ?? renderer3d.scene;
  }
  return dynamicRootCache;
}
followCam.setProceduralTracker((kind, x, z) => {
  const root = dynamicRoot();
  return root ? trackDynamic(root, kind, x, z) : null;
});
followCam.setUnitHeight((u) => unitDrawHeight(u));
/** The clock the drawn vehicles run on: it stops while the game is paused and in Photo Mode. */
const vehicleClock = (): number => frozenTimeSec ?? visualTimeSec;
// Ride: where the current view draws a line's vehicle. An underground line is ridden from above until X-Ray is on.
followCam.setLineSampler((lineId, idx) => {
  if (viewLayer === 'underground') return undergroundTrainPose(state, lineId, idx, vehicleClock(), true);
  const drawn = renderer3d?.lineVehiclePose(lineId, idx);
  if (drawn) return drawn;
  const line = state.transitLines.find((l) => l.id === lineId);
  return line?.mode === 'metro' ? undergroundTrainPose(state, lineId, idx, vehicleClock(), false) : null;
});

// ---- ux-tooling state: smooth rotation, day speed, 3D overlays, click inspection, tour
const rotTween = new RotationTween();
const viewOffsetScratch: GroundOffset = { x: 0, z: 0 };
let rotTweenMs = ROTATION_TWEEN_MS; // debug: __isoDebug.ux.setRotateMs() stretches it for tests
let daySpeed = 1;
let dataOverlays: DataOverlays3D | null = null;
/** Which trips the 3D traffic heatmap shows (the Traffic Diagnosis lens chips). */
let trafficLens: TrafficLens = { purpose: 'all', atPeak: false };
const dataOverlayFlags: DataOverlayFlags = { traffic: false, landValue: false, pollution: false, tourism: false };
let transitOverlay: TransitLineOverlay3D | null = null;
let buildingHighlight: BuildingHighlight | null = null;
/** Smart Fix outline in the 3D scene (draped, depth-tested so buildings occlude it). */
let smartFixMark3d: SmartFixMark3D | null = null;
let defenseOverlay3d: DefenseOverlay3D | null = null; // [feat-terrain-combat]
let curvePreview3d: CurvePreview3D | null = null;
let inspectedBuilding: { x: number; y: number } | null = null;
let inspectedBuildingSig = '';
const unitProjVec = new Vector3();
let tourDayOverride: number | null = null;
let wasFollowing = false;
let lastVehicleClock = 0;
let flight: { sx: number; sy: number; sz: number; tx: number; ty: number; tz: number; t0: number; dur: number } | null = null;
let preTourOverlays: DataOverlayFlags | null = null;
/** Smart Fix outline: where the recommended action belongs. Cleared on a new tool, a new selection or after a while. */
let smartFixMark: (SmartFixMark & { tool: ToolId; until: number }) | null = null;
const SMART_FIX_MARK_MS = 45000;
/** Debug/visual-regression: pin the renderer's animation clock (water, traffic, people) to a fixed second. */
let frozenTimeSec: number | null = null;
const prefersReducedMotion = (): boolean => {
  try {
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  } catch {
    return false;
  }
};
let showProblemBadges = true;
try {
  if (localStorage.getItem(PROBLEM_BADGES_KEY) === 'false') {
    showProblemBadges = false;
  }
} catch {
  // Ignore storage read failures
}

function syncHudPlannerToggles(): void {
  hud.autoGridSwitch.checked = state.autoZoneGridRoads;
  hud.syncRoadAutoZoneSelection(state.roadAutoZone);
  hud.syncRoadCurveMode(dragCurveMode, activeTool);
  hud.syncCompassAndGrid(getCameraRotation(cam), gridMode, rotTween.yawAt(performance.now()));
}

/**
 * Screen → tile pick. In 3D the natural relief is rendered lifted/terraced, so feed the picker the
 * rendered surface corners instead of the linear 2D mesh corners (otherwise hills mis-pick).
 */
const tweenPickCamera = new OrthographicCamera(-1, 1, 1, -1, 1, 1000);

function isSubwayOnlyFocus(): boolean {
  return Boolean(
    undergroundFilters.subway &&
      !undergroundFilters.water &&
      !undergroundFilters.tunnels &&
      undergroundFilters.power === false
  );
}

function getActiveUndergroundClearMask(): UndergroundClearMask | undefined {
  if (viewLayer !== 'underground') return undefined;
  return {
    subway: undergroundFilters.subway,
    water: undergroundFilters.water,
    tunnels: undergroundFilters.tunnels,
  };
}

function syncUndergroundBarUI(): void {
  const pipesEl = document.getElementById('ug-filter-pipes') as HTMLInputElement | null;
  const subEl = document.getElementById('ug-filter-subway') as HTMLInputElement | null;
  const tunEl = document.getElementById('ug-filter-tunnels') as HTMLInputElement | null;
  const powEl = document.getElementById('ug-filter-power') as HTMLInputElement | null;
  if (pipesEl) pipesEl.checked = undergroundFilters.water;
  if (subEl) subEl.checked = undergroundFilters.subway;
  if (tunEl) tunEl.checked = undergroundFilters.tunnels;
  if (powEl) powEl.checked = undergroundFilters.power !== false;

  const subOnly = isSubwayOnlyFocus();
  const subOnlyBtn = document.getElementById('btn-ug-subway-only');
  if (subOnlyBtn) subOnlyBtn.setAttribute('aria-pressed', String(subOnly));

  const boreBtn = document.getElementById('btn-ug-bore-subway');
  if (boreBtn) boreBtn.setAttribute('aria-pressed', String(activeTool === 'civ_subway'));
  const curveBtn = document.getElementById('btn-ug-curve-subway');
  if (curveBtn) curveBtn.setAttribute('aria-pressed', String(dragCurveMode && activeTool === 'civ_subway'));
  const stnBtn = document.getElementById('btn-ug-metro-station');
  if (stnBtn) stnBtn.setAttribute('aria-pressed', String(activeTool === 'civ_metro'));
  const pipeBtn = document.getElementById('btn-ug-water-pipe');
  if (pipeBtn) pipeBtn.setAttribute('aria-pressed', String(activeTool === 'civ_aqueduct'));
  const portalBtn = document.getElementById('btn-ug-portal');
  if (portalBtn) portalBtn.setAttribute('aria-pressed', String(activeTool === 'civ_transit_portal'));
  const eraseBtn = document.getElementById('btn-ug-erase');
  if (eraseBtn) {
    eraseBtn.setAttribute('aria-pressed', String(activeTool === 'smite_clear'));
    eraseBtn.textContent = subOnly ? '🗑️ Erase Tunnels' : '🗑️ Erase Underground';
  }
}

function setSubwayOnlyFocus(on: boolean): void {
  if (on) {
    undergroundFilters.subway = true;
    undergroundFilters.water = false;
    undergroundFilters.tunnels = false;
    undergroundFilters.power = false;
  } else {
    undergroundFilters.subway = true;
    undergroundFilters.water = true;
    undergroundFilters.tunnels = true;
    undergroundFilters.power = true;
  }
  syncUndergroundBarUI();
  updatePreview();
}

function pickTileAtScreen(sx: number, sy: number): { tx: number; ty: number } {
  const mesh = getTerrainMeshCache();
  const in3D = renderer3d !== null && viewLayer === 'surface';
  // The time the frame on screen was drawn with, not the event's: see RotationTween.drawnMs.
  const drawnMs = rotTween.drawnMs;
  if (in3D && rotTween.active(drawnMs)) {
    // Mid-rotation the picture is drawn by a swung camera, not the one `cam` describes: cast the real view ray.
    tweenedCamera(tweenPickCamera, cam, viewportW, viewportH, rotTween.yawAt(drawnMs), rotTween.offsetAt(drawnMs));
    // Memoised per tile (the march takes ~12 samples per tile) and started just above the highest ground.
    const hit = pickGroundAtScreen(tweenPickCamera, sx, sy, viewportW, viewportH, surfaceHeightSampler(mesh, state.tiles), {
      maxY: maxSurfaceHeight(mesh, state.tiles),
    });
    return { tx: Math.floor(hit.x), ty: Math.floor(hit.z) };
  }
  if (viewLayer === 'underground') {
    const pickAtDepth = (depthPx: number) =>
      screenToTileElevated(sx, sy - depthPx, state.tiles, cam, viewportW, viewportH, mesh, undefined);
    const lockSubwayPlane =
      activeTool === 'civ_subway' ||
      lineBuilderSession?.mode === 'metro' ||
      (activeTool === 'smite_clear' && isSubwayOnlyFocus());
    if (lockSubwayPlane) {
      return pickAtDepth(SUBWAY_DEPTH_Y * cam.zoom);
    }
    if (activeTool === 'smite_clear') {
      const chosenId = state.getChosenCiv().id;
      if (undergroundFilters.subway) {
        const subHit = pickAtDepth(SUBWAY_DEPTH_Y * cam.zoom);
        const st = state.tiles[subHit.ty]?.[subHit.tx];
        if (
          st &&
          (st.ownerCivId === null || st.ownerCivId === chosenId) &&
          (st.subwayTunnel || st.hasSubwayStation || st.structure === 'metro_station')
        ) {
          return subHit;
        }
      }
      if (undergroundFilters.tunnels) {
        const tunHit = pickAtDepth(TUNNEL_DEPTH_Y * cam.zoom);
        const tt = state.tiles[tunHit.ty]?.[tunHit.tx];
        if (tt && (tt.ownerCivId === null || tt.ownerCivId === chosenId) && (tt.tunnelTube || tt.isTunnel)) {
          return tunHit;
        }
      }
      if (undergroundFilters.water) {
        const watHit = pickAtDepth(WATER_DEPTH_Y * cam.zoom);
        const wt = state.tiles[watHit.ty]?.[watHit.tx];
        if (wt && (wt.ownerCivId === null || wt.ownerCivId === chosenId) && wt.waterPipe) {
          return watHit;
        }
      }
    }
  }
  return screenToTileElevated(
    sx,
    sy,
    state.tiles,
    cam,
    viewportW,
    viewportH,
    mesh,
    in3D ? (tiles, tx, ty, rot) => surfaceViewTileCorners(mesh, tiles, tx, ty, rot) : undefined
  );
}

function rotateCamera(deltaSteps: -1 | 1, quiet = false): void {
  // Cancel any active camera flight before rotating: flight endpoints live in the old rotation's view-grid space
  // and would otherwise yank the camera away on the next frame.
  flight = null;
  const prevRot = getCameraRotation(cam);
  const prevTarget = cameraLookTarget(cam);
  const nextRot = rotateCameraBy(cam, deltaSteps, state.tiles, viewportW, viewportH, getTerrainMeshCache());
  // cam.rotation is already final (state + 2D maths exact); the 3D view swings (and pans) there over ~340 ms.
  if (renderer3d && viewLayer === 'surface' && !prefersReducedMotion()) {
    rotTween.start(prevRot, nextRot, performance.now(), rotTweenMs, prevTarget, cameraLookTarget(cam));
  } else rotTween.cancel();
  if (quiet) return;
  hud.syncCompassAndGrid(nextRot, gridMode, rotTween.yawAt(performance.now()));
  const heading = getCompassHeadingLabel(nextRot);
  hud.announce(`Rotated camera 90° — Compass ${heading.full}`);
  sound.playClick();
}

function resetCameraNorth(): void {
  const curRot = getCameraRotation(cam);
  const steps = shortestRotationSteps(curRot, 0);
  if (steps === 0) {
    // Already logically at North: let any in-progress swing finish, or give gentle feedback if settled.
    if (!rotTween.active(performance.now())) {
      hud.nudgeCompass();
      hud.announce('Compass already facing North');
      sound.playClick();
    }
    return;
  }
  if (steps === -1) {
    rotateCamera(-1, true);
  } else if (steps === 1) {
    rotateCamera(1, true);
  } else {
    // 180° return: if already mid-swing, unwind in the direction that takes the shorter arc back to North.
    const dir: -1 | 1 = rotTween.yawAt(performance.now()) < 0 ? -1 : 1;
    rotateCamera(dir, true);
    rotateCamera(dir, true);
  }
  hud.syncCompassAndGrid(getCameraRotation(cam), gridMode, rotTween.yawAt(performance.now()));
  hud.announce('Reset camera — Compass North-Top (0°)');
  sound.playClick();
}

function cycleSurveyGrid(): void {
  gridMode = gridMode === 'build' ? 'full' : gridMode === 'full' ? 'off' : 'build';
  hud.syncCompassAndGrid(getCameraRotation(cam), gridMode, rotTween.yawAt(performance.now()));
  const label =
    gridMode === 'off' ? 'Survey grid off' : gridMode === 'full' ? 'Full survey grid on' : 'Build halo survey grid';
  hud.announce(label);
  sound.playClick();
}

function refreshInspector(): void {
  const focus = selectedTile ?? hoverTile;
  hud.updateInspector(focus ? state.tiles[focus.y]?.[focus.x] ?? null : null, state, routeQueryActive);
  syncBuildingInspectCard();
}

// Drag / Pan / Tactical Squad Selection state
let isPanning = false;
/** Space: tap pauses on release, hold + left drag pans (see ui/spacePan.ts). */
const spacePan = new SpacePanGesture();
let panLastX = 0;
let panLastY = 0;
let panStartClientX = 0;
let panStartClientY = 0;
let panButton = 0;
let isPlacingDrag = false;
let isBoxSelecting = false;
let selectionScreenRect: { x0: number; y0: number; x1: number; y1: number } | null = null;
const selectedUnitIds = new Set<number>();
let dragStartTile: Coord | null = null;
let previewTiles: Coord[] = [];
let previewCostFaith = 0;
let previewLabel = '';
let previewDetails: ToolPreviewDetails | null = null;
let previewSynergy: PlacementSynergy | null = null;
const keysPressed = new Set<string>();

function pruneSelectedUnits(): void {
  const living = new Set(
    state.units
      .filter((u) => u.hp > 0 && u.civId === state.chosenCivId && isCombatUnitRole(u.role))
      .map((u) => u.id)
  );
  for (const id of [...selectedUnitIds]) {
    if (!living.has(id)) selectedUnitIds.delete(id);
  }
  hud.setSelectedSquadCount(selectedUnitIds.size, state);
}

function loadInitialWorld(): WorldState {
  try {
    saveSlots.migrateLegacy(STORAGE_KEY, { name: 'Autosave' });
    const slots = saveSlots.list();
    const lastId = saveSlots.getActiveId();
    // Last-played slot first, then the rest newest-first, so one damaged save never blocks the others.
    const order = [...slots].sort((a, b) => Number(b.id === lastId) - Number(a.id === lastId));
    for (const slot of order) {
      const raw = saveSlots.load(slot.id);
      if (!raw) continue;
      try {
        const world = WorldState.deserialize(raw);
        if (slot.era == null) {
          // A save from before slots existed: record its facts now so the list can describe it.
          const chosen = world.getChosenCiv();
          saveSlots.updateMeta(slot.id, {
            seed: world.worldSeed,
            era: chosen.era,
            population: chosen.population,
            year: world.paceYear,
          });
        }
        activeSlotId = slot.id;
        currentMap = { key: slot.mapKey, label: slot.mapLabel };
        saveSlots.setActiveId(slot.id);
        return world;
      } catch {
        // Stale/invalid slot: leave it in the list (never delete a player's save) and try the next.
      }
    }
  } catch {
    // Ignore unreadable storage and start fresh Simtropolis Bay
  }
  startedFreshShowcase = true;
  currentMap = { key: 'showcase', label: MAP_PRESET_LABELS.showcase };
  return createShowcaseMetropolis();
}

let hasUnsavedChanges = false;
let autosaveScheduled = false;

function currentSlotMeta(): SlotMeta {
  const chosen = state.getChosenCiv();
  return {
    mapKey: currentMap.key,
    mapLabel: currentMap.label,
    seed: state.worldSeed,
    era: chosen.era,
    population: chosen.population,
    year: state.paceYear,
  };
}

let autosaveFailureShown = false;

/**
 * Write the running world to browser storage. By default into the active slot (a first save, or `asNew`, makes a
 * new one named `name` or after the world). `intoId` writes into another existing slot and makes it the active one.
 */
function saveWorld(
  silent = false,
  opts: { asNew?: boolean; name?: string; intoId?: string } = {}
): SaveResult {
  let res: SaveResult;
  settleWorldTick();
  try {
    const targetId = opts.asNew ? null : (opts.intoId ?? activeSlotId);
    res = saveSlots.saveSlot({
      id: targetId,
      // New slots are named after the world; overwrites keep their (possibly renamed) name unless asked.
      name: opts.name,
      nameIfNew: state.worldName,
      data: state.serialize(),
      meta: currentSlotMeta(),
    });
  } catch {
    res = { ok: false, reason: 'unavailable', message: 'Could not save the world.' };
  }
  if (res.ok) {
    activeSlotId = res.slot.id;
    saveSlots.setActiveId(res.slot.id);
    hasUnsavedChanges = false;
    autosaveFailureShown = false;
    if (!silent) {
      state.addChronicle(`World "${state.worldName}" saved as "${res.slot.name}".`, 'good');
      hud.updateMetrics(state, true);
      hud.announce(`Saved "${res.slot.name}"`);
    }
  } else if (!silent) {
    hud.announceFailure(res.message);
  } else if (!autosaveFailureShown) {
    // A failing background autosave must not go unnoticed (progress would be lost), but say it once, not per tick.
    autosaveFailureShown = true;
    hud.announceFailure(`Autosave failed. ${res.message}`);
  }
  return res;
}

/** Keep the running world's unsaved progress in its slot before it is swapped for another world. */
function flushBeforeWorldSwap(): void {
  settleWorldTick();
  if (hasUnsavedChanges) saveWorld(true);
}

function enterSlot(id: string, map: { key?: string; label?: string }): void {
  activeSlotId = id;
  currentMap = map;
  saveSlots.setActiveId(id);
}

/** Load a saved game into the running session. The world being left keeps its own slot, so nothing is lost. */
function loadWorldFromSlot(id: string): boolean {
  const raw = saveSlots.load(id);
  const info = saveSlots.list().find((s) => s.id === id);
  if (!raw || !info) {
    hud.announceFailure('That saved game could not be found');
    return false;
  }
  try {
    flushBeforeWorldSwap();
    state = WorldState.deserialize(raw);
    resetUiForNewWorld();
    enterSlot(id, { key: info.mapKey, label: info.mapLabel });
    hud.updateInspector(null, state, routeQueryActive);
    const cap = state.getChosenCiv().capital ?? { x: MAP_SIZE / 2, y: MAP_SIZE / 2 };
    cam.rotation = 0;
    centerCameraOnTile(cam, cap.x, cap.y);
    syncHudPlannerToggles();
    hasUnsavedChanges = false;
    hud.updateMetrics(state, true);
    hud.announce(`Loaded "${info.name}"`);
    sound.playBlessing();
    maybeOpenPendingDilemma();
    return true;
  } catch {
    hud.announceFailure('Failed to load that saved game. It may be damaged; it was not deleted.');
    return false;
  }
}

function safeFileStem(name: string): string {
  return name.replace(/[^\w\- ]+/g, '').trim().replace(/\s+/g, '-').slice(0, 40) || 'isometropolis-save';
}

function exportSlotToFile(id: string): boolean {
  const raw = saveSlots.load(id);
  const info = saveSlots.list().find((s) => s.id === id);
  if (!raw || !info) return false;
  const url = URL.createObjectURL(new Blob([raw], { type: 'application/json' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = `${safeFileStem(info.name)}.isometropolis.json`;
  a.click();
  URL.revokeObjectURL(url);
  return true;
}

async function importSlotFromFile(file: File): Promise<SaveResult> {
  let raw = '';
  let world: WorldState;
  try {
    raw = await file.text();
    world = WorldState.deserialize(raw);
  } catch {
    return { ok: false, reason: 'invalid', message: 'That file is not an Isometropolis saved game.' };
  }
  return saveSlots.saveSlot({
    name: world.worldName || file.name.replace(/\.[^.]*$/, ''),
    data: raw,
    meta: {
      mapLabel: 'Imported',
      seed: world.worldSeed,
      era: world.getChosenCiv().era,
      population: world.getChosenCiv().population,
      year: world.paceYear,
    },
  });
}

function scheduleBackgroundAutosave(): void {
  if (autosaveScheduled) return;
  autosaveScheduled = true;
  const run = () => {
    autosaveScheduled = false;
    // Mid-tick: saving now would force the rest of the tick into this frame. Try again in a moment.
    if (state.worldTickInProgress) return scheduleBackgroundAutosave();
    if (!hasUnsavedChanges) return;
    saveWorld(true);
  };
  const ric = (window as unknown as { requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number }).requestIdleCallback;
  if (typeof ric === 'function') {
    ric(run, { timeout: 5000 });
  } else {
    setTimeout(run, 150);
  }
}

/**
 * Call right after `state` is swapped for another world (new game, browser-save load, showcase): the old world's
 * pinned tile, ghost preview, squad ids, follow-cam target and dismissed raid banner mean nothing in the new one
 * (a kept squad or unit id could point at a different unit; a kept dismissal could hide the loaded world's raid).
 */
function resetUiForNewWorld(): void {
  pendingInteractiveCommit = false;
  activeThemeParkStamp = null;
  activeCustomCoasterStamp = null;
  // [feat-blueprints]
  cancelBlueprintModes(true);
  // [/feat-blueprints]
  syncDraftPlanUI();
  cancelPointerGestures(true);
  hoverTile = null;
  selectedTile = null;
  previewTiles = [];
  previewCostFaith = 0;
  previewLabel = '';
  previewDetails = null;
  currentCorridorPlan = null;
  curvePendingStart = null;
  curvePendingControl = null;
  selectedUnitIds.clear();
  clearRouteQueryCache();
  closeLineBuilder();
  closeBuildingInspect();
  modals.resetTransientModals();
  electionNotices.reset(state);
  rotTween.cancel();
  flight = null;
  followCam.stop();
  syncFollowCamUI();
  hud.resetInvasionDismissal();
  hud.resetDisasterCardState();
  hud.stopTimelapse();
  if (tour.active) tour.skip();
  hud.syncThemeParkFlyoutButton(state);
  lastDraftAffordable = false;
  hud.setSelectedSquadCount(0, state);
  hud.syncBrushSizeSelection(state.getBrushSize());
  hud.syncToolSelection(activeTool, state);
  hud.syncDensitySelection(state.activeZoneDensity);
  hud.syncRoadStyleSelection(state.activeRoadStyle, state);
  syncBridgeKindToolbar();
}

const modalsDeps: ModalsDependencies = {
  getState: () => state,
  replaceState: (nextState, presetUsed, mapLabel) => {
    // The old city stays in its slot; the new world gets a slot of its own on its first save.
    flushBeforeWorldSwap();
    activeSlotId = null;
    saveSlots.setActiveId(null);
    currentMap = {
      key: presetUsed,
      label: mapLabel ?? (presetUsed ? MAP_PRESET_LABELS[presetUsed] : undefined),
    };
    state = nextState;
    resetUiForNewWorld();
    const cap = state.getChosenCiv().capital ?? { x: MAP_SIZE / 2, y: MAP_SIZE / 2 };
    cam.rotation = 0;
    centerCameraOnTile(cam, cap.x, cap.y);
    cam.zoom = 1.38;
    syncHudPlannerToggles();
    hasUnsavedChanges = true;
    hud.updateMetrics(state, true);
    hud.updateInspector(null, state, routeQueryActive);
    hud.announce(`Loaded ${state.worldName}`, true);
    sound.playBlessing();
    maybeOpenPendingDilemma();
  },
  openMapGenerator: () => mapGeneratorModal.open(),
  focusTile: (coord) => {
    centerCameraOnTile(cam, coord.x, coord.y);
    selectedTile = coord;
    refreshInspector();
  },
  selectTool: (tool) => {
    selectTool(tool);
  },
  onOpenLineBuilder: (opts) => {
    openLineBuilder(opts);
  },
  onRideLine: (lineId) => rideLine(lineId),
  onStateMutated: (msg, sfx) => {
    hasUnsavedChanges = true;
    pruneSelectedUnits();
    syncBridgeKindToolbar();
    hud.syncRoadStyleSelection(state.activeRoadStyle, state);
    hud.updateMetrics(state, true);
    refreshInspector();
    if (msg) hud.announce(msg, true);
    if (sfx === 'blessing') sound.playBlessing();
    else if (sfx === 'thunder') sound.playThunder();
    else if (sfx === 'era') sound.playEraAdvance();
    else if (sfx === 'roar') sound.playRoar();
    else if (sfx === 'place') sound.playPlace(1);
    else if (sfx === 'click') sound.playClick();
  },
  onUiFeedback: (msg, sfx) => {
    if (msg) hud.announceFailure(msg);
    if (sfx === 'alert') sound.playAlert();
    else if (sfx === 'click') sound.playClick();
  },
  saveToLocalStorage: () => {
    saveWorld(false);
  },
  getSecondsPerTick: () => (simSpeed === 0 ? null : secondsPerWorldTick(simSpeed)),
  loadFromLocalStorage: () => {
    const id = activeSlotId ?? saveSlots.list()[0]?.id;
    if (!id) {
      hud.announce('No saved game found');
      return false;
    }
    return loadWorldFromSlot(id);
  },
  saveSlots: {
    list: () => saveSlots.list(),
    activeId: () => activeSlotId,
    totalBytes: () => saveSlots.totalBytes(),
    saveAsNew: (name) => saveWorld(false, { asNew: true, name }),
    saveInto: (id) => saveWorld(false, { intoId: id }),
    load: (id) => loadWorldFromSlot(id),
    rename: (id, name) => saveSlots.rename(id, name),
    duplicate: (id) => saveSlots.duplicate(id),
    remove: (id) => {
      const gone = saveSlots.remove(id);
      // Deleting the slot being played: the open game stays as it is and starts a new slot when next saved.
      if (gone && id === activeSlotId) {
        activeSlotId = null;
        saveSlots.setActiveId(null);
      }
      return gone;
    },
    exportToFile: (id) => exportSlotToFile(id),
    importFromFile: (file) => importSlotFromFile(file),
  },
};

const modals = new ModalsController(modalsDeps);
const mapGeneratorModal = new MapGeneratorModal({
  getState: () => state,
  replaceState: modalsDeps.replaceState,
  onUiFeedback: modalsDeps.onUiFeedback,
});

/** True while the underground view was opened by the subway-curve auto-switch (so only that switch closes it again). */
let undergroundAutoForSubwayCurve = false;

function syncSubwayCurveView(): void {
  const action = subwayCurveViewAction(activeTool, dragCurveMode, viewLayer, undergroundAutoForSubwayCurve);
  if (action === 'enter') {
    toggleUndergroundMode('underground');
    undergroundAutoForSubwayCurve = true;
  } else if (action === 'leave') {
    toggleUndergroundMode('surface');
  }
}

function toggleUndergroundMode(force?: ViewLayerMode): void {
  undergroundAutoForSubwayCurve = false;
  viewLayer = force ?? (viewLayer === 'surface' ? 'underground' : 'surface');
  if (viewLayer === 'underground') {
    closeAllPopovers();
    if (curvePreview3d) curvePreview3d.group.visible = false;
  }
  closeBuildingInspect();
  routeQueryPanel?.setUnderground(viewLayer === 'underground');
  const btn = document.getElementById('btn-underground-toggle');
  if (btn) btn.setAttribute('aria-pressed', String(viewLayer === 'underground'));
  const ugBar = document.getElementById('underground-bar') as (HTMLElement & { showPopover?: () => void; hidePopover?: () => void }) | null;
  if (ugBar) {
    try {
      if (viewLayer === 'underground' && !photoMode && !document.body.classList.contains('photo-mode')) {
        ugBar.showPopover?.();
        const focused = document.activeElement as HTMLElement | null;
        if (focused && ugBar.contains(focused)) focused.blur();
      } else {
        ugBar.hidePopover?.();
      }
    } catch {
      // Ignore already open/closed state
    }
  }
  syncUndergroundBarUI();
  hud.announce(
    viewLayer === 'underground'
      ? 'Underground X-Ray Cutaway active (Demolish here only erases checked underground layers — surface safe)'
      : 'Returned to surface view'
  );
  sound.playClick();
  updatePreview();
  if (followCam.isActive) syncFollowCamUI();
}

/** The follow card's chips and switches, and what the photo bar's way out is called while following. */
function syncFollowCamControls(): void {
  for (const chip of document.querySelectorAll<HTMLButtonElement>('#follow-cam-filters button[data-follow-filter]')) {
    chip.setAttribute('aria-pressed', String(chip.dataset.followFilter === followCam.filter));
  }
  document.getElementById('btn-follow-cities')?.setAttribute('aria-pressed', String(followCam.allCities));
  document.getElementById('btn-follow-zoom')?.setAttribute('aria-pressed', String(followCam.streetZoom));
  const xrayBtn = document.getElementById('btn-follow-xray');
  if (xrayBtn) {
    const offer = followCam.xrayOffer(state, viewLayer === 'underground');
    xrayBtn.hidden = offer === null;
    xrayBtn.setAttribute('aria-pressed', String(offer === 'leave'));
  }
  const photoExit = document.getElementById('btn-photo-exit');
  const photoExitLabel = followCam.isActive ? '✕ Back to Follow-Cam (Esc)' : '✕ Exit (⇧C)';
  if (photoExit && photoExit.textContent !== photoExitLabel) photoExit.textContent = photoExitLabel;
}

/** City Hall's Ride: the camera follows a vehicle of this line. False, saying why, when nothing runs on it. */
function rideLine(lineId: string): boolean {
  followCam.preferDrawn = viewLayer === 'underground';
  if (followCam.followLine(state, lineId) === 'none') {
    const why = followCam.whyNoRide(state, lineId);
    hud.announce(why, true);
    hud.showToast(why, 5000);
    sound.playAlert();
    return false;
  }
  flight = null;
  closeAllPopovers();
  closeBuildingInspect();
  syncFollowCamUI();
  hud.announce(`${followCam.describeCommuteDiary(state, viewLayer === 'underground').title.replace('🎥 ', '')}. Esc to stop.`, true);
  sound.playClick();
  return true;
}

function syncFollowCamUI(): void {
  const btn = document.getElementById('btn-follow-cam');
  if (btn) btn.setAttribute('aria-pressed', String(followCam.isActive));
  syncFollowCamControls();
  const card = document.getElementById('follow-cam-card') as (HTMLElement & { showPopover?: () => void; hidePopover?: () => void }) | null;
  if (followCam.isActive) {
    const info = followCam.describeCommuteDiary(state, viewLayer === 'underground');
    hud.updateFollowCamCard(info.title, info.html);
    if (photoMode || document.body.classList.contains('photo-mode')) {
      try {
        card?.hidePopover?.();
      } catch {
        // Ignore if already hidden
      }
    } else {
      try {
        // Opening the card must not take the keyboard; stepping through it from the keyboard keeps its place
        const before = document.activeElement;
        card?.showPopover?.();
        const focused = document.activeElement as HTMLElement | null;
        if (focused && focused !== before && card?.contains(focused)) focused.blur();
      } catch {
        // Ignore if already open
      }
    }
  } else {
    try {
      card?.hidePopover?.();
    } catch {
      // Ignore if already hidden
    }
  }
}

function toggleFollowCam(nearCoord?: Coord): void {
  if (followCam.isActive && !nearCoord) {
    followCam.stop();
    syncFollowCamUI();
    hud.announce('Exited Follow-Cam');
    sound.playClick();
    return;
  }
  const target = followCam.pickTarget(state, nearCoord);
  if (!target) {
    hud.announce('No moving transit or municipal units in world yet');
    sound.playAlert();
    return;
  }
  closeAllPopovers();
  syncFollowCamUI();
  hud.announce('Follow-Cam locked onto active commuter unit');
  sound.playClick();
}

// [review-fix] U1: closing a top-bar dialog (Blueprints, City Hall, World, ...) hands focus back to the button that opened
// it, and the "keys belong to a focused control" rule below then muted every hotkey until the map was clicked. Drop that
// focus once the dialog is gone. Only buttons: a text box the player is typing in keeps its keys.
document.addEventListener(
  'close',
  (e) => {
    if (!(e.target instanceof HTMLDialogElement)) return;
    const blurOpener = (): void => {
      const el = document.activeElement;
      if (el instanceof HTMLButtonElement && !document.querySelector('dialog[open]')) el.blur();
    };
    blurOpener();
    requestAnimationFrame(blurOpener);
  },
  true
);

function togglePhotoMode(force?: boolean): void {
  photoMode = force ?? !photoMode;
  // [review-fix] U1: the Photo button keeps focus after a click, which muted the hotkeys (Q/E, ...) until the map was clicked
  {
    const photoBtn = document.getElementById('btn-photo-mode');
    if (photoBtn && document.activeElement === photoBtn) photoBtn.blur();
  }
  if (renderer3d) renderer3d.districtLabelsHidden = photoMode; // [feat-district-identity]
  document.body.classList.toggle('photo-mode', photoMode);
  if (photoMode) {
    // An open top menu or floating popover would otherwise sit over the clean shot and come back afterwards.
    closeAllPopovers();
  }
  const bar = document.getElementById('photo-mode-bar');
  if (bar) bar.hidden = !photoMode;
  const btn = document.getElementById('btn-photo-mode');
  if (btn) btn.setAttribute('aria-pressed', String(photoMode));
  const ugBar = document.getElementById('underground-bar') as (HTMLElement & { showPopover?: () => void; hidePopover?: () => void }) | null;
  if (photoMode) {
    if (dataOverlays) dataOverlays.group.visible = false;
    if (transitOverlay) transitOverlay.mesh.visible = false;
    if (buildingHighlight) buildingHighlight.group.visible = false;
    if (smartFixMark3d) smartFixMark3d.group.visible = false;
    if (defenseOverlay3d) defenseOverlay3d.group.visible = false;
    if (curvePreview3d) curvePreview3d.group.visible = false;
    // [feat-blueprints]
    if (blueprintGhost3d) blueprintGhost3d.group.visible = false;
    // [/feat-blueprints]
    if (draftPlanGhost3d) draftPlanGhost3d.group.visible = false;
    try {
      ugBar?.hidePopover?.();
    } catch {
      // Ignore if already hidden
    }
    syncFollowCamUI();
  } else {
    photoDayTimeOverride = null;
    photoSeasonOverride = null;
    photoTiltShift = false;
    photoOrbitActive = false;
    photoOrbitAngle = 0;
    photoBarHidden = false;
    photoFilter = 'none';
    if (dataOverlays) dataOverlays.group.visible = true;
    if (buildingHighlight) buildingHighlight.group.visible = buildingHighlight.visible;
    if (smartFixMark3d) smartFixMark3d.group.visible = smartFixMark3d.active;
    if (defenseOverlay3d) defenseOverlay3d.group.visible = defenseOverlay3d.active;
    // [feat-blueprints]
    if (blueprintGhost3d) blueprintGhost3d.group.visible = blueprintGhost3d.active;
    // [/feat-blueprints]
    if (draftPlanGhost3d) draftPlanGhost3d.group.visible = draftPlanGhost3d.active;
    if (curvePreview3d) curvePreview3d.group.visible = curvePreview3d.active && viewLayer === 'surface';
    if (viewLayer === 'underground') {
      try {
        ugBar?.showPopover?.();
      } catch {
        // Ignore if already open
      }
    }
    syncFollowCamUI();
  }
  syncPhotoModeControls();
  hud.announce(photoMode ? 'Photo Mode enabled — HUD hidden (Shift+C to exit)' : 'Exited Photo Mode');
  sound.playClick();
}

function exportPhotoPostcard(): void {
  const outCanvas = document.createElement('canvas');
  const dpr = Math.max(1, canvas.width / Math.max(1, viewportW));
  const pad = Math.round(24 * dpr);
  const footer = Math.round(44 * dpr);
  outCanvas.width = canvas.width + pad * 2;
  outCanvas.height = canvas.height + pad + footer;
  const octx = outCanvas.getContext('2d');
  if (!octx) return;
  octx.fillStyle = '#15171a';
  octx.fillRect(0, 0, outCanvas.width, outCanvas.height);
  octx.strokeStyle = '#c89b3c';
  octx.lineWidth = Math.round(4 * dpr);
  const inset = Math.round(8 * dpr);
  octx.strokeRect(inset, inset, outCanvas.width - inset * 2, outCanvas.height - inset * 2);
  const sceneCanvas = document.createElement('canvas');
  sceneCanvas.width = canvas.width;
  sceneCanvas.height = canvas.height;
  const sctx = sceneCanvas.getContext('2d');
  if (!sctx) return;

  const draw3DSurface = renderer3d !== null && viewLayer === 'surface';
  if (draw3DSurface && renderer3d) {
    const prevDataVis = dataOverlays?.group.visible ?? false;
    const prevTransitVis = transitOverlay?.mesh.visible ?? false;
    const prevBldgVis = buildingHighlight?.group.visible ?? false;
    const prevSmartFixVis = smartFixMark3d?.group.visible ?? false;
    const prevCurveVis = curvePreview3d?.group.visible ?? false;
    const prevDefenseVis = defenseOverlay3d?.group.visible ?? false;
    if (defenseOverlay3d) defenseOverlay3d.group.visible = false;
    // [feat-blueprints]
    const prevBlueprintVis = blueprintGhost3d?.group.visible ?? false;
    if (blueprintGhost3d) blueprintGhost3d.group.visible = false;
    // [/feat-blueprints]
    const prevDraftPlanVis = draftPlanGhost3d?.group.visible ?? false;
    if (draftPlanGhost3d) draftPlanGhost3d.group.visible = false;
    if (dataOverlays) dataOverlays.group.visible = false;
    if (transitOverlay) transitOverlay.mesh.visible = false;
    if (buildingHighlight) buildingHighlight.group.visible = false;
    if (smartFixMark3d) smartFixMark3d.group.visible = false;
    if (curvePreview3d) curvePreview3d.group.visible = false;
    renderer3d.districtLabelsHidden = true; // [feat-district-identity] postcards never carry the district names
    renderer3d.render(state, cam, viewportW, viewportH, {
      timeSec: vehicleClock(), // as on screen, so the vehicle being followed is where the player framed it
      dayTimeOverride: photoDayTimeOverride,
      seasonOverride: photoMode ? photoSeasonOverride : null,
      focusDimTarget: 0,
      viewYaw: effectivePhotoViewYaw(photoMode, photoOrbitAngle),
    });
    renderer3d.districtLabelsHidden = photoMode; // [feat-district-identity]
    sctx.save();
    sctx.filter = PHOTO_FILTER_CSS[photoFilter];
    sctx.drawImage(canvas3d, 0, 0, canvas.width, canvas.height);
    sctx.restore();
    if (!photoMode && !document.body.classList.contains('photo-mode')) {
      if (dataOverlays) dataOverlays.group.visible = prevDataVis;
      if (transitOverlay) transitOverlay.mesh.visible = prevTransitVis;
      if (buildingHighlight) buildingHighlight.group.visible = prevBldgVis;
      if (smartFixMark3d) smartFixMark3d.group.visible = prevSmartFixVis;
      if (defenseOverlay3d) defenseOverlay3d.group.visible = prevDefenseVis;
      if (curvePreview3d) curvePreview3d.group.visible = prevCurveVis;
      // [feat-blueprints]
      if (blueprintGhost3d) blueprintGhost3d.group.visible = prevBlueprintVis;
      // [/feat-blueprints]
      if (draftPlanGhost3d) draftPlanGhost3d.group.visible = prevDraftPlanVis;
    }
  }
  renderWorld(ctx, state, cam, viewportW, viewportH, {
    hoverTile: null,
    selectedTile: null,
    previewTiles: [],
    previewCostFaith: 0,
    previewLabel: '',
    activeTool,
    overlay: 'none',
    timeSec: frozenTimeSec ?? performance.now() / 1000,
    vehicleTimeSec: vehicleClock(),
    routeQueryActive: false,
    selectedUnitIds: undefined,
    selectionScreenRect: null,
    gridMode: 'off',
    showProblemBadges: false,
    previewDetails: null,
    corridorPlan: null,
    viewLayer,
    undergroundFilters,
    followTarget: null,
    photoModeClean: true,
    photoDayTimeOverride,
    photoSeasonOverride: photoMode ? photoSeasonOverride : null,
    draw3D: draw3DSurface,
  });
  sctx.save();
  sctx.filter = PHOTO_FILTER_CSS[photoFilter];
  sctx.drawImage(canvas, 0, 0);
  sctx.restore();
  octx.drawImage(sceneCanvas, pad, pad, canvas.width, canvas.height);
  if (photoMode && photoTiltShift) {
    compositeTiltShift(octx, sceneCanvas, pad, pad, canvas.width, canvas.height, dpr);
  }
  const chosen = state.getChosenCiv();
  octx.fillStyle = '#e5b454';
  octx.font = `700 ${Math.round(18 * dpr)}px Inter, system-ui, sans-serif`;
  octx.textAlign = 'left';
  octx.fillText(
    `${state.worldName} · Year ${state.paceYear} · ${chosen.name} (Pop ${chosen.population})`,
    pad,
    outCanvas.height - Math.round(16 * dpr)
  );
  outCanvas.toBlob((blob) => {
    if (!blob) return;
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `isometropolis-yr${state.paceYear}.png`;
    a.click();
    URL.revokeObjectURL(url);
    hud.announce('Saved Isometric Postcard PNG');
    sound.playBlessing();
  }, 'image/png');
}

let debugNoDilemmas = false;
function maybeOpenPendingDilemma(): void {
  // Dilemmas stay queued quietly under Oracles instead of auto-opening blocking modals at startup/play.
  if (debugNoDilemmas || !state.activeDilemma) return;
  return;
}

/** The canvas cursor for the armed tool (a held Space shows the pan hand over any tool). */
function toolCursor(): string {
  if (spacePan.held || activeTool === 'pan') return 'grab';
  if (activeThemeParkStamp || activeCustomCoasterStamp) return 'crosshair';
  // [feat-blueprints]
  if (blueprintsActive()) return 'crosshair';
  // [/feat-blueprints]
  return activeTool === 'inspect' ? 'help' : 'crosshair';
}

// [feat-worldgen-terraform] Sculpt brush sliders (width in tiles, strength in percent) -> the world's brush settings.
function syncSculptBrushFromSliders(): void {
  const radius = document.getElementById('sculpt-radius') as HTMLInputElement | null;
  const strength = document.getElementById('sculpt-strength') as HTMLInputElement | null;
  if (!radius || !strength) return;
  state.setSculptBrush(Number(radius.value), Number(strength.value) / 100);
  const rOut = document.getElementById('sculpt-radius-out');
  const sOut = document.getElementById('sculpt-strength-out');
  if (rOut) rOut.textContent = String(state.sculptRadius);
  if (sOut) sOut.textContent = String(Math.round(state.sculptStrength * 100));
}
// [/feat-worldgen-terraform]

function selectTool(tool: ToolId): void {
  if (activeThemeParkStamp) activeThemeParkStamp = null;
  if (activeCustomCoasterStamp) activeCustomCoasterStamp = null;
  // [feat-blueprints]
  cancelBlueprintModes(true);
  // [/feat-blueprints]
  syncDraftPlanUI();
  if (smartFixMark && tool !== smartFixMark.tool) smartFixMark = null;
  // [review-fix] U1: the floating building card covered the map once a build tool was armed
  if (tool !== 'inspect' && tool !== 'pan' && inspectedBuilding) closeBuildingInspect();
  // A shortcut pressed mid-drag must not hand the dragged path to the new tool (X would demolish a road drag).
  if (isPlacingDrag && tool !== activeTool) cancelPointerGestures(false);
  if (curvePendingStart !== null && tool !== activeTool) cancelPointerGestures(false);
  if (tool !== activeTool) state.resetActiveDecreeRotation();
  activeTool = tool;
  // [feat-worldgen-terraform] a sculpt brush starts with whatever the width and strength sliders show
  if (isSculptTool(tool)) syncSculptBrushFromSliders();
  // [/feat-worldgen-terraform]
  // Close any open rail flyout popover so the active tool banner & R hotkey are immediately unblocked.
  for (const pop of document.querySelectorAll<HTMLElement & { hidePopover?: () => void }>('.rail-flyout[popover="auto"]')) {
    try {
      if (pop.matches(':popover-open')) pop.hidePopover?.();
    } catch {
      // Ignore environments without :popover-open support
    }
  }
  const activeEl = document.activeElement as HTMLElement | null;
  if (activeEl?.closest('.rail-flyout, #build-toolbar')) {
    activeEl.blur();
  }
  hud.syncToolSelection(tool, state);
  if (tool === 'civ_road') {
    hud.syncRoadStyleSelection(state.activeRoadStyle, state);
    syncBridgeKindToolbar();
  }
  canvas.style.cursor = toolCursor();
  syncSubwayCurveView();
  syncUndergroundBarUI();
  updatePreview();
  sound.playClick();
  pushRecentTool(browserStorage(), tool);
}

type LandValueSubMode = 'landValue' | 'pollution';
let landValueSubMode: LandValueSubMode = 'landValue';

function selectLandValueSubMode(sub: LandValueSubMode): void {
  landValueSubMode = sub;
  setMinimapLandValueSubMode(sub);
  hud.syncLandValueSubMode(sub);
  hud.announce(sub === 'pollution' ? 'Land Value overlay: Smog & Pollution' : 'Land Value overlay: Land Value');
  sound.playClick();
}

function selectOverlay(mode: OverlayMode): void {
  // Choosing Services while it is already shown (its key 8 or its button again) steps to the next service kind.
  if (mode === 'services' && overlay === 'services') {
    selectServiceOverlayKind(nextServiceOverlayKind(getServiceOverlayKind()));
    return;
  }
  // Likewise the Utilities overlay steps through its layers (overview, power, water, contamination, trash).
  if (mode === 'utilities' && overlay === 'utilities') {
    selectUtilityLayer(nextUtilityLayer(getUtilityLayer()));
    return;
  }
  // Clicking Land value again toggles between Land Value and Smog.
  if (mode === 'land_value' && overlay === 'land_value') {
    selectLandValueSubMode(landValueSubMode === 'landValue' ? 'pollution' : 'landValue');
    return;
  }
  if (mode === 'none') {
    ux.setOverlays({ traffic: false, landValue: false, pollution: false, transit: false });
  }
  overlay = mode;
  hud.syncOverlaySelection(mode);
  ux.setTrafficShown(mode === 'traffic'); // the trip-purpose chips belong to the Traffic view
  if (mode === 'utilities') hud.announce(`Utilities overlay: ${UTILITY_LAYER_LABEL[getUtilityLayer()]}`);
  if (mode === 'services') hud.announce(`Services overlay: ${SERVICE_KIND_LABEL[getServiceOverlayKind()]}`);
  if (mode === 'land_value') {
    hud.announce(
      landValueSubMode === 'pollution' ? 'Land Value overlay: Smog & Pollution' : 'Land Value overlay: Land Value'
    );
  }
  if (mode === 'network_gaps') {
    const gaps = findNetworkGaps(state.tiles);
    hud.announce(`Gaps overlay: ${gaps.deadEnds.length} dead-end roads (amber), ${gaps.disconnected.length} buildings with no road (red)`);
  }
  if (mode === 'defense') {
    hud.announce('Defense overlay: green is high ground, teal is forest cover, amber is a narrow pass where held units take less damage');
  }
  if (mode === 'tourism') {
    const tour = state.getChosenCiv().tourism;
    hud.announce(
      `Tourism overlay: ${tour?.visitorsTotal ?? 0} visitors · gateways, hotels, tour bus corridors & sightseeing spend`
    );
  }
  sound.playClick();
}

function selectUtilityLayer(layer: UtilityLayer): void {
  setUtilityLayer(layer);
  hud.syncUtilityLayerSelection(layer);
  hud.announce(`Utilities overlay: ${UTILITY_LAYER_LABEL[layer]}`);
  sound.playClick();
}

function selectServiceOverlayKind(kind: ServiceOverlayKind): void {
  setServiceOverlayKind(kind);
  hud.syncServiceKindSelection(kind);
  hud.announce(`Services overlay: ${SERVICE_KIND_LABEL[kind]}`);
  sound.playClick();
}

/** Wall-clock seconds per world (macro) tick at a running sim speed (no ticks run at speed 0). */
function secondsPerWorldTick(speed: typeof simSpeed): number {
  return speed === 1 ? 1.35 : speed === 2 ? 0.68 : 0.34;
}

function setSpeed(speed: 0 | 1 | 2 | 4): void {
  simSpeed = speed;
  hud.syncSpeedSelection(speed);
  sound.playClick();
}

/** An Undo or Redo step the world does not allow right now: say why. The step stays on its button. */
function refuseHistoryStep(message: string): void {
  hud.syncHistoryButtons(state);
  hud.announceFailure(message);
  sound.playAlert();
}

function performUndo(): void {
  const res = state.undo();
  if (!res.restored) {
    if (res.reason) refuseHistoryStep(`Can't undo ${res.label}. ${res.reason}`);
    return;
  }
  hasUnsavedChanges = true;
  pruneSelectedUnits();
  hud.syncBrushSizeSelection(state.getBrushSize());
  hud.syncToolSelection(activeTool, state);
  hud.syncDensitySelection(state.activeZoneDensity);
  hud.syncRoadStyleSelection(state.activeRoadStyle, state);
  syncBridgeKindToolbar();
  syncHudPlannerToggles();
  syncDraftPlanUI();
  hud.updateMetrics(state, true);
  refreshInspector();
  updatePreview();
  hud.announce(`Undid ${res.label ?? 'last action'}`);
  sound.playClick();
}

function performRedo(): void {
  const res = state.redo();
  if (!res.restored) {
    if (res.reason) refuseHistoryStep(`Can't redo ${res.label}. ${res.reason}`);
    return;
  }
  hasUnsavedChanges = true;
  pruneSelectedUnits();
  hud.syncBrushSizeSelection(state.getBrushSize());
  hud.syncToolSelection(activeTool, state);
  hud.syncDensitySelection(state.activeZoneDensity);
  hud.syncRoadStyleSelection(state.activeRoadStyle, state);
  syncBridgeKindToolbar();
  syncHudPlannerToggles();
  syncDraftPlanUI();
  hud.updateMetrics(state, true);
  refreshInspector();
  updatePreview();
  hud.announce(`Redid ${res.label ?? 'action'}`);
  sound.playClick();
}

/**
 * Skybridge tool (`civ_skybridge`): a two-click tool. The first click (or the press of a press-drag) picks a tower; the
 * first tower waits in `curvePendingStart` (so Esc, a right click or another tool cancels it like any pending tool); the
 * second click picks the tower across the street. This draws the ghost: both towers in blue, the street tiles between
 * them green when the bridge can be built and red when not, with the reason in the tooltip.
 */
function updateSkybridgePreview(): void {
  currentCorridorPlan = null;
  blueprintGhostInput = null;
  previewTiles = [];
  previewCostFaith = 0;
  previewLabel = '';
  previewDetails = null;
  previewSynergy = null;
  if (!hoverTile) return;
  const civ = state.getChosenCiv();
  const dragged = isPlacingDrag && dragStartTile && (dragStartTile.x !== hoverTile.x || dragStartTile.y !== hoverTile.y);
  const first: Coord | null = curvePendingStart ?? (dragged ? dragStartTile : null);
  const tilesOut: GhostInput['tiles'] = [];
  type GState = GhostInput['tiles'][number]['state'];
  const addFootprint = (at: Coord, st: GState): void => {
    const fp = skybridgeFootprintAt(state.tiles, at.x, at.y);
    if (!fp) return;
    for (let y = fp.y0; y <= fp.y1; y++) for (let x = fp.x0; x <= fp.x1; x++) tilesOut.push({ x, y, state: st });
  };
  const finish = (label: string, validTiles: number, goldCost: number): void => {
    previewLabel = label;
    previewDetails = {
      totalFaith: 0,
      woodCost: 0,
      stoneCost: 0,
      goldCost,
      housingDelta: 0,
      jobsDelta: 0,
      validTiles,
      label,
    };
    if (tilesOut.length > 0) {
      let minX = MAP_SIZE;
      let minY = MAP_SIZE;
      let maxX = -1;
      let maxY = -1;
      for (const c of tilesOut) {
        if (c.x < minX) minX = c.x;
        if (c.y < minY) minY = c.y;
        if (c.x > maxX) maxX = c.x;
        if (c.y > maxY) maxY = c.y;
      }
      blueprintGhostInput = { tiles: tilesOut, outline: { x: minX, y: minY, w: maxX - minX + 1, h: maxY - minY + 1 } };
    }
  };

  if (!first) {
    const fp = skybridgeFootprintAt(state.tiles, hoverTile.x, hoverTile.y);
    const t = fp ? state.tiles[fp.py]?.[fp.px] : undefined;
    if (!t || t.structure === 'none' || t.structure === 'road') {
      finish('🌉 Skybridge: click a high-rise tower to start', 0, 0);
      return;
    }
    const can = canStartSkybridge(state, civ.id, hoverTile);
    addFootprint(hoverTile, can.ok ? 'select' : 'blocked');
    finish(can.ok ? '🌉 Click this tower to start a skybridge' : `⚠️ ${can.reason}`, can.ok ? 1 : 0, 0);
    return;
  }

  const a = skybridgeFootprintAt(state.tiles, first.x, first.y);
  const b = skybridgeFootprintAt(state.tiles, hoverTile.x, hoverTile.y);
  addFootprint(first, 'select');
  if (a && b && a.px === b.px && a.py === b.py) {
    finish('🌉 Now click the tower across the street (Esc cancels)', 0, 0);
    return;
  }
  const check = canLinkSkybridge(state, civ.id, first, hoverTile);
  addFootprint(hoverTile, check.ok ? 'select' : 'blocked');
  const geo = resolveSkybridgeGeometry(state.tiles, first, hoverTile);
  let gap = 0;
  if (geo.ok && geo.span > 0 && geo.span <= 12) {
    for (let k = geo.from; k <= geo.to; k++) {
      const gx = geo.axis === 'EW' ? k : geo.line;
      const gy = geo.axis === 'EW' ? geo.line : k;
      tilesOut.push({ x: gx, y: gy, state: check.ok ? 'ok' : 'blocked' });
      previewTiles.push({ x: gx, y: gy });
      gap++;
    }
  }
  if (check.ok) {
    const cost = state.infiniteMana ? 0 : check.cost;
    finish(`🌉 Skybridge (span ${check.span} · ${cost} gold)`, gap, cost);
  } else {
    finish(`⚠️ ${check.reason}`, 0, 0);
  }
}

/** Skybridge tool: a click (or the release of a press-drag between two towers) picks a tower, then builds the bridge. */
function commitSkybridgeClick(e: PointerEvent): void {
  const startSnap = dragStartTile;
  const endSnap = hoverTile ?? startSnap;
  dragStartTile = null;
  if (canvas.hasPointerCapture(e.pointerId)) canvas.releasePointerCapture(e.pointerId);
  if (!startSnap || !endSnap) {
    updatePreview();
    return;
  }
  const civ = state.getChosenCiv();
  const dragged = startSnap.x !== endSnap.x || startSnap.y !== endSnap.y;
  const pending = curvePendingStart;
  if (pending === null && !dragged) {
    const can = canStartSkybridge(state, civ.id, startSnap);
    if (!can.ok) {
      hud.announceFailure(can.reason);
      sound.playAlert();
    } else {
      curvePendingStart = { ...startSnap };
      hud.announce('First tower set. Now click the tower across the street (Esc cancels).');
      sound.playClick();
    }
    updatePreview();
    return;
  }
  const from: Coord = pending ?? startSnap;
  const to: Coord = pending !== null && !dragged ? startSnap : endSnap;
  const check = canLinkSkybridge(state, civ.id, from, to);
  if (!check.ok) {
    hud.announceFailure(check.reason);
    sound.playAlert();
    updatePreview(); // a pending first tower stays picked, so another second tower can be tried
    return;
  }
  curvePendingStart = null;
  if (!linkSkybridge(state, civ, from, to)) {
    hud.announceFailure('The skybridge could not be built.');
    sound.playAlert();
    updatePreview();
    return;
  }
  hasUnsavedChanges = true;
  pendingInteractiveCommit = true;
  renderer3d?.markInteractiveCommit();
  sound.playPlace(1);
  hud.updateMetrics(state, true);
  refreshInspector();
  hud.announce(`Skybridge built: ${check.span} tiles${state.infiniteMana ? '' : `, ${check.cost} gold`}.`);
  updatePreview();
}

function updatePreview(): void {
  // [feat-blueprints]
  if (blueprintsActive()) {
    updateBlueprintPreview();
    return;
  }
  // [/feat-blueprints]
  if (!isRoadStampTool(activeTool)) {
    blueprintGhostInput = null;
  }
  if (activeCustomCoasterStamp) {
    currentCorridorPlan = null;
    if (!hoverTile) {
      previewTiles = [];
      previewCostFaith = 0;
      previewLabel = '';
      previewDetails = null;
      return;
    }
    const { design } = activeCustomCoasterStamp;
    const ox = hoverTile.x - 2;
    const oy = hoverTile.y - 2;
    const tilesOut: Coord[] = [];
    for (let dy = 0; dy < 4; dy++) {
      for (let dx = 0; dx < 4; dx++) {
        const tx = ox + dx;
        const ty = oy + dy;
        if (inBounds(tx, ty)) tilesOut.push({ x: tx, y: ty });
      }
    }
    const check = state.validateCustomCoasterPlacement(state.chosenCivId, ox, oy);
    previewTiles = tilesOut;
    previewCostFaith = 0;
    const lbl = check.ok
      ? `🎢 Build ${design.name} (4×4 · R: Rotate)`
      : `⚠️ ${check.reason ?? 'Blocked'}`;
    previewLabel = lbl;
    previewDetails = {
      totalFaith: 0,
      woodCost: state.infiniteMana ? 0 : check.woodCost,
      stoneCost: state.infiniteMana ? 0 : check.stoneCost,
      goldCost: state.infiniteMana ? 0 : check.goldCost,
      housingDelta: 0,
      jobsDelta: 0,
      validTiles: check.ok ? tilesOut.length : 0,
      label: lbl,
    };
    return;
  }
  if (activeThemeParkStamp) {
    currentCorridorPlan = null;
    if (!hoverTile) {
      previewTiles = [];
      previewCostFaith = 0;
      previewLabel = '';
      previewDetails = null;
      return;
    }
    const { design, rot, plan } = activeThemeParkStamp;
    const ox = hoverTile.x - Math.floor(plan.width / 2);
    const oy = hoverTile.y - Math.floor(plan.height / 2);
    const tilesOut: Coord[] = [];
    for (const p of plan.pieces) {
      for (let dy = 0; dy < p.h; dy++) {
        for (let dx = 0; dx < p.w; dx++) {
          const tx = ox + p.dx + dx;
          const ty = oy + p.dy + dy;
          if (inBounds(tx, ty)) tilesOut.push({ x: tx, y: ty });
        }
      }
    }
    const check = state.validateThemeParkBlueprintPlacement(state.chosenCivId, design, ox, oy, rot, plan);
    previewTiles = tilesOut;
    previewCostFaith = 0;
    const lbl = check.ok
      ? `🏗️ Build ${plan.attractionsLabel} (${plan.width}×${plan.height} · R: Rotate)`
      : `⚠️ ${check.reason ?? 'Blocked'}`;
    previewLabel = lbl;
    previewDetails = {
      totalFaith: 0,
      woodCost: state.infiniteMana ? 0 : plan.woodCost,
      stoneCost: state.infiniteMana ? 0 : plan.stoneCost,
      goldCost: state.infiniteMana ? 0 : plan.goldCost,
      housingDelta: 0,
      jobsDelta: 0,
      validTiles: check.ok ? tilesOut.length : 0,
      label: lbl,
    };
    return;
  }
  if (!hoverTile || activeTool === 'inspect' || activeTool === 'pan' || activeTool === 'command_units') {
    previewTiles = [];
    previewCostFaith = 0;
    previewLabel = '';
    previewDetails = null;
    currentCorridorPlan = null;
    blueprintGhostInput = null;
    return;
  }
  if (activeTool === 'civ_skybridge') {
    updateSkybridgePreview();
    return;
  }
  const start = isPlacingDrag && dragStartTile ? dragStartTile : hoverTile;
  // Block Ring is a Smart Road mode: left on, it must not switch off end-snapping for rail and highway drags.
  const effectiveBlockRing = dragBlockGrid || (forceBlockRing && activeTool === 'civ_road');
  const isCorridor =
    activeTool === 'civ_road' ||
    activeTool === 'civ_rail' ||
    activeTool === 'civ_highway' ||
    activeTool === 'civ_el_rail' ||
    activeTool === 'civ_hsr' ||
    activeTool === 'civ_subway';
  const isCurveActive =
    dragCurveMode &&
    (activeTool === 'civ_road' ||
      activeTool === 'civ_rail' ||
      activeTool === 'civ_el_rail' ||
      activeTool === 'civ_hsr' ||
      activeTool === 'civ_subway') &&
    !dragStraightLock &&
    !effectiveBlockRing;
  if ((isPlacingDrag || (isCurveActive && curvePendingStart !== null)) && isCorridor) {
    if (isCurveActive) {
      currentCorridorPlan = state.planCorridor({
        tool: activeTool,
        mode: 'curve',
        start: curvePendingStart ?? start,
        control: curvePendingStart ? (curvePendingControl ?? hoverTile) : undefined,
        end: hoverTile,
        flipBend: dragFlipBend,
        snap: false,
      });
    } else {
      currentCorridorPlan = state.planCorridor({
        tool: activeTool,
        start,
        end: hoverTile,
        flipBend: dragFlipBend,
        straightLock: dragStraightLock,
        blockRing: effectiveBlockRing,
        snap: !dragStraightLock && !effectiveBlockRing,
        allowDiagonal:
          activeTool === 'civ_road' ||
          activeTool === 'civ_rail' ||
          activeTool === 'civ_el_rail' ||
          activeTool === 'civ_hsr' ||
          activeTool === 'civ_subway',
      });
    }
    previewTiles = currentCorridorPlan.coords;
  } else {
    currentCorridorPlan = null;
    previewTiles = state.computeDragTiles(activeTool, start, hoverTile, {
      flipBend: dragFlipBend,
      blockGrid: effectiveBlockRing,
      straightLock: dragStraightLock,
      allowDiagonal:
        activeTool === 'civ_road' ||
        activeTool === 'civ_rail' ||
        activeTool === 'civ_el_rail' ||
        activeTool === 'civ_hsr' ||
        activeTool === 'civ_subway',
    });
  }
  if (activeTool === 'civ_adapt_reuse' && previewTiles.length > 0) {
    previewTiles = reuseLotCoords(state, previewTiles);
  }
  const isDragPreview = Boolean(
    isPlacingDrag && dragStartTile && (dragStartTile.x !== hoverTile.x || dragStartTile.y !== hoverTile.y)
  );
  const res = state.previewToolDetails(activeTool, previewTiles, {
    undergroundOnly: getActiveUndergroundClearMask(),
    isDrag: isDragPreview,
  });
  previewDetails = res;
  previewCostFaith = res.totalFaith;
  previewLabel = res.label;
  previewSynergy =
    !isDragPreview && hoverTile && res.validTiles > 0
      ? evaluatePlacementSynergy(state, activeTool, hoverTile.x, hoverTile.y)
      : null;
  if (isRoadStampTool(activeTool)) {
    const sp = previewRoadStamp(state, activeTool, previewTiles, state.activeDecreeRotation, isDragPreview);
    const tilesOut: GhostInput['tiles'] = [];
    const validSet = new Set(sp.validCoords.map((c) => `${c.x},${c.y}`));
    let minX = MAP_SIZE;
    let minY = MAP_SIZE;
    let maxX = -1;
    let maxY = -1;
    for (const c of sp.coords) {
      if (c.x < minX) minX = c.x;
      if (c.y < minY) minY = c.y;
      if (c.x > maxX) maxX = c.x;
      if (c.y > maxY) maxY = c.y;
      tilesOut.push({ x: c.x, y: c.y, state: validSet.has(`${c.x},${c.y}`) ? 'ok' : 'blocked' });
    }
    blueprintGhostInput =
      maxX >= minX
        ? { tiles: tilesOut, outline: { x: minX, y: minY, w: maxX - minX + 1, h: maxY - minY + 1 } }
        : null;
  }
  syncRotateLabel();
}

/** Keep #btn-rotate-building live: under Auto it shows the angle the hovered placement will really resolve to. */
function syncRotateLabel(): void {
  if (!canRotateTool(activeTool)) return;
  if (state.activeDecreeRotationManual) {
    hud.syncToolRotation(state.activeDecreeRotation, activeTool, false);
    return;
  }
  const auto = hoverTile
    ? resolveAutoPreviewRotation(state, activeTool, previewTiles.length > 0 ? previewTiles : [hoverTile])
    : null;
  hud.syncToolRotation(auto?.rot ?? state.activeDecreeRotation, activeTool, true);
}

const resizeObserver = new ResizeObserver((entries) => {
  for (const entry of entries) {
    const rect = entry.contentRect;
    if (rect.width <= 0 || rect.height <= 0) continue;
    viewportW = rect.width;
    viewportH = rect.height;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.floor(rect.width * dpr);
    canvas.height = Math.floor(rect.height * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    renderer3d?.resize(rect.width, rect.height, dpr);
  }
});
resizeObserver.observe(canvas);

// Wire Top HUD & Toolbars
document.getElementById('build-toolbar')!.addEventListener('click', (e) => {
  const btn = (e.target as HTMLElement).closest<HTMLButtonElement>('button[data-tool]');
  if (!btn?.dataset.tool) return;
  const tid = btn.dataset.tool as ToolId;
  if (btn.getAttribute('aria-disabled') === 'true') {
    const megaWonderMap: Partial<Record<ToolId, MegaWonderId>> = {
      civ_solar_colossus: 'solar_colossus',
      civ_poseidon_harbor: 'poseidon_harbor',
      civ_titan_foundry: 'titan_foundry',
      civ_world_tree_sanctum: 'world_tree_sanctum',
    };
    const mwId = megaWonderMap[tid];
    const chosen = state.getChosenCiv();
    const reason = mwId
      ? getMegaWonderUnlockStatus(state, chosen, mwId, chosen.deityAspect ?? state.deityAspect ?? null).reason
      : `${TOOL_DEFS[tid].label} is currently locked.`;
    hud.announce(reason);
    sound.playAlert();
    return;
  }
  selectTool(toolAfterButtonClick(activeTool, tid));
});

// [feat-worldgen-terraform]
for (const id of ['sculpt-radius', 'sculpt-strength']) {
  document.getElementById(id)?.addEventListener('input', () => {
    syncSculptBrushFromSliders();
    updatePreview();
  });
}
// [/feat-worldgen-terraform]

document.getElementById('brush-size-toolbar')?.addEventListener('click', (e) => {
  const btn = (e.target as HTMLElement).closest<HTMLButtonElement>('button[data-brush-size]');
  if (!btn?.dataset.brushSize) return;
  const sz = Number(btn.dataset.brushSize) as 1 | 3 | 5;
  state.setBrushSize(sz);
  hud.syncBrushSizeSelection(sz);
  updatePreview();
  hud.announce(`Terraform brush set to ${sz}×${sz}`);
  sound.playClick();
});

document.getElementById('btn-road-ring-mode')?.addEventListener('click', (e) => {
  forceBlockRing = !forceBlockRing;
  if (forceBlockRing) {
    dragCurveMode = false;
    curvePendingStart = null;
    curvePendingControl = null;
  }
  (e.currentTarget as HTMLButtonElement).setAttribute('aria-pressed', String(forceBlockRing));
  if (activeTool !== 'civ_road') selectTool('civ_road');
  syncHudPlannerToggles();
  updatePreview();
  hud.announce(forceBlockRing ? 'Block Ring road mode enabled' : 'Standard road bend mode');
  sound.playClick();
});

function isCurveCapableTool(tool: ToolId): boolean {
  return tool === 'civ_road' || tool === 'civ_rail' || tool === 'civ_el_rail' || tool === 'civ_hsr' || tool === 'civ_subway';
}

function toggleCurveDragMode(fallbackTool: 'civ_road' | 'civ_rail' = 'civ_road'): void {
  dragCurveMode = !dragCurveMode;
  curvePendingStart = null;
  curvePendingControl = null;
  if (dragCurveMode) {
    forceBlockRing = false;
    const ringBtn = document.getElementById('btn-road-ring-mode');
    if (ringBtn) ringBtn.setAttribute('aria-pressed', 'false');
    if (!isCurveCapableTool(activeTool)) {
      selectTool(fallbackTool);
    }
  }
  syncSubwayCurveView();
  syncUndergroundBarUI();
  syncHudPlannerToggles();
  updatePreview();
  hud.announce(
    dragCurveMode
      ? 'Curved Road / Rail / El-Rail / Subway mode enabled — drag or click Start → Bend → End'
      : 'Standard corridor mode'
  );
  sound.playClick();
}

function rotateActiveBuildingTool(): void {
  if (!canRotateTool(activeTool)) return;
  // First R from Auto steps from the angle the ghost is currently showing, for every rotatable tool, resolved against
  // the real footprint exactly as placement does.
  let autoBase: (0 | 1 | 2 | 3) | undefined;
  if (!state.activeDecreeRotationManual && hoverTile) {
    autoBase = resolveAutoPreviewRotation(state, activeTool, previewTiles.length > 0 ? previewTiles : [hoverTile])?.rot;
  }
  state.rotateActiveDecree(autoBase);
  hud.syncToolRotation(state.activeDecreeRotation, activeTool, false);
  updatePreview();
  hud.announce(`Rotated building (${state.activeDecreeRotation * 90}°)`);
  sound.playClick();
}

for (const [id, fallback] of [
  ['btn-road-curve-mode', 'civ_road'],
  ['btn-flyout-road-curve', 'civ_road'],
  ['btn-flyout-transit-curve', 'civ_rail'],
] as const) {
  document.getElementById(id)?.addEventListener('click', (e) => {
    toggleCurveDragMode(fallback);
    (e.currentTarget as HTMLElement | null)?.blur();
  });
}

// Blur after click so focus never lingers on the button: R / Space / WASD keep reaching the game.
document.getElementById('btn-rotate-building')?.addEventListener('click', (e) => {
  rotateActiveBuildingTool();
  (e.currentTarget as HTMLElement | null)?.blur();
});
document.getElementById('btn-flyout-transit-rotate')?.addEventListener('click', (e) => {
  if (!canRotateTool(activeTool)) {
    selectTool('civ_train_station');
  }
  rotateActiveBuildingTool();
  (e.currentTarget as HTMLElement | null)?.blur();
});
document.getElementById('btn-flyout-new-line')?.addEventListener('click', (e) => {
  for (const el of document.querySelectorAll<HTMLElement>('.rail-flyout[popover="auto"]')) {
    try {
      if (el.matches(':popover-open')) el.hidePopover();
    } catch {
      /* ignore */
    }
  }
  const preferredMode: TransitMode =
    activeTool === 'civ_rail' || activeTool === 'civ_train_station'
      ? 'rail'
      : activeTool === 'civ_el_rail'
        ? 'el_rail'
        : activeTool === 'civ_hsr'
          ? 'hsr'
          : activeTool === 'civ_tram_stop'
          ? 'tram'
          : activeTool === 'civ_tour_bus_depot' || activeTool === 'civ_tour_bus_stop'
            ? 'tour_bus'
            : activeTool === 'civ_bus_stop' || activeTool === 'civ_transit'
              ? 'bus'
              : 'metro';
  openLineBuilder({ mode: preferredMode, editLineId: null });
  (e.currentTarget as HTMLElement | null)?.blur();
});
document.getElementById('btn-flyout-new-tour-line')?.addEventListener('click', (e) => {
  for (const el of document.querySelectorAll<HTMLElement>('.rail-flyout[popover="auto"]')) {
    try {
      if (el.matches(':popover-open')) el.hidePopover();
    } catch {
      /* ignore */
    }
  }
  openLineBuilder({ mode: 'tour_bus', editLineId: null });
  (e.currentTarget as HTMLElement | null)?.blur();
});
document.getElementById('btn-flyout-manage-lines')?.addEventListener('click', (e) => {
  closeAllPopovers();
  modals.openCityHall();
  modals.selectCityHallTab('transit', 'city-transit-section');
  (e.currentTarget as HTMLElement | null)?.blur();
});
document.getElementById('btn-flyout-erase-subway')?.addEventListener('click', (e) => {
  closeAllPopovers();
  toggleUndergroundMode('underground');
  setSubwayOnlyFocus(true);
  selectTool('smite_clear');
  hud.announce('Subway-Only X-Ray Erase — drag over tunnels to delete them (surface buildings protected).', true);
  (e.currentTarget as HTMLElement | null)?.blur();
});
document.getElementById('btn-flyout-theme-park-studio')?.addEventListener('click', (e) => {
  closeAllPopovers();
  themeParkStudio.open();
  (e.currentTarget as HTMLElement | null)?.blur();
});
document.getElementById('btn-flyout-coaster-designer')?.addEventListener('click', (e) => {
  closeAllPopovers();
  coasterDesigner.open(null);
  (e.currentTarget as HTMLElement | null)?.blur();
});
document.getElementById('tp-mg-open-coaster-btn')?.addEventListener('click', () => {
  const cd = document.getElementById('city-dialog') as HTMLDialogElement | null;
  if (cd?.open) cd.close();
  const mini = state.getChosenCiv()?.themeParkMiniGame;
  themeParkStudio.close();
  coasterDesigner.open(
    null,
    mini?.coasterClosed && mini.gridCode
      ? {
          name: 'Mini-Park Signature Coaster',
          archetype: 'steel_looper',
          preset: 'mini_park_custom',
          gridCode: mini.gridCode,
        }
      : undefined
  );
  sound.playClick();
});
document.getElementById('city-dialog')?.addEventListener('click', (e) => {
  const openBtn = (e.target as HTMLElement).closest<HTMLButtonElement>('button[data-open-theme-park-minigame]');
  if (!openBtn) return;
  const cd = document.getElementById('city-dialog') as HTMLDialogElement | null;
  if (cd?.open) cd.close();
  themeParkStudio.open();
  sound.playClick();
});

// ---------------- Interactive Metro & Rail Map Line Builder ----------------
interface LineBuilderSession {
  mode: TransitMode;
  editLineId: string | null;
  name: string;
  nameUserEdited: boolean;
  color: string;
  stops: Coord[];
  loop: boolean;
  previewPath: Coord[];
  legPaths: Coord[][];
  failedLeg: number;
  valid: boolean;
  reason?: string;
  candidateStations: Coord[];
}

let lineBuilderSession: LineBuilderSession | null = null;

function civHasTransitPortal(civId: number): boolean {
  for (let y = 0; y < MAP_SIZE; y++) {
    const row = state.tiles[y];
    for (let x = 0; x < MAP_SIZE; x++) {
      const t = row[x];
      if (t.structure === 'transit_portal' && (t.ownerCivId === null || t.ownerCivId === civId)) return true;
    }
  }
  return false;
}

const TOUR_BUS_STOP_STRUCTURES: ReadonlySet<StructureType> = new Set<StructureType>([
  'tour_bus_depot',
  'regional_airport',
  'international_airport',
  'cruise_terminal',
  'airdock',
  'grand_central',
  'ferry_terminal',
  'grand_hotel',
  'beach_resort',
  'museum',
  'art_museum',
  'natural_history_museum',
  'opera_house',
  'stadium',
  'arena',
  'zoo',
  'theme_park_gate',
  'roller_coaster',
  'ferris_wheel',
  'water_park',
  'neon_casino',
  'department_store',
  'boutique_arcade',
  'emporium',
  'market',
  'observation_tower',
  'cathedral',
  'botanical_dome',
  'wonder',
  'town_hall',
]);

function isStationForBuilderMode(t: Tile | undefined, mode: TransitMode, civId: number, hasPortal = false): boolean {
  if (!t) return false;
  if (t.ownerCivId !== null && t.ownerCivId !== civId) return false;
  if (mode === 'metro') {
    if (
      t.hasSubwayStation ||
      t.structure === 'metro_station' ||
      t.structure === 'grand_central' ||
      t.structure === 'grand_central_hall' ||
      t.structure === 'transit_portal'
    ) {
      return true;
    }
    return hasPortal && (t.structure === 'train_station' || isViaductStation(t));
  }
  if (mode === 'rail' || mode === 'el_rail' || mode === 'hsr') {
    if (
      t.structure === 'train_station' ||
      t.structure === 'grand_central' ||
      t.structure === 'grand_central_hall' ||
      t.structure === 'transit_portal' ||
      isViaductStation(t)
    ) {
      return true;
    }
    return hasPortal && Boolean(t.hasSubwayStation || t.structure === 'metro_station');
  }
  if (mode === 'tram') {
    return (
      t.manualStopKind === 'tram' ||
      t.structure === 'transit_depot' ||
      t.structure === 'train_station' ||
      t.structure === 'grand_central' ||
      t.structure === 'grand_central_hall'
    );
  }
  if (mode === 'tour_bus') {
    return Boolean(
      t.hasTourBusStop ||
        t.manualStopKind === 'tour_bus' ||
        TOUR_BUS_STOP_STRUCTURES.has(t.structure)
    );
  }
  if (mode === 'bus') {
    return Boolean(
      t.hasBusStop ||
        t.manualStopKind === 'bus' ||
        t.structure === 'transit_depot' ||
        t.structure === 'train_station' ||
        t.structure === 'grand_central' ||
        t.structure === 'grand_central_hall' ||
        t.structure === 'metro_station' ||
        t.structure === 'ferry_terminal' ||
        t.structure === 'town_hall'
    );
  }
  return false;
}

function collectBuilderCandidateStations(mode: TransitMode): Coord[] {
  const civId = state.chosenCivId;
  const hasPortal = (mode === 'metro' || mode === 'rail' || mode === 'el_rail') && civHasTransitPortal(civId);
  const out: Coord[] = [];
  for (let y = 0; y < MAP_SIZE; y++) {
    const row = state.tiles[y];
    for (let x = 0; x < MAP_SIZE; x++) {
      const t = row[x];
      if (!t || (t.multiTileOrigin && (t.multiTileOrigin.x !== x || t.multiTileOrigin.y !== y))) continue;
      if (isStationForBuilderMode(t, mode, civId, hasPortal)) out.push({ x, y });
    }
  }
  return out;
}

function findBuilderStationNear(tile: Coord | null, candidates: readonly Coord[]): Coord | null {
  if (!tile) return null;
  const clicked = state.tiles[tile.y]?.[tile.x];
  const anchor = clicked?.multiTileOrigin ?? tile;
  let best: Coord | null = null;
  let bestD = 1.6;
  for (const c of candidates) {
    if (c.x === anchor.x && c.y === anchor.y) return c;
    const d = Math.hypot(c.x - tile.x, c.y - tile.y);
    if (d < bestD) {
      bestD = d;
      best = c;
    }
  }
  return best;
}

function suggestLineBuilderNameAndColor(mode: TransitMode): { name: string; color: string } {
  const existing = state.transitLines.filter((l) => l.civId === state.chosenCivId && l.mode === mode);
  const used = new Set(existing.map((l) => (l.color ?? '').toLowerCase()));
  const swatch =
    TRANSIT_LINE_COLOR_SWATCHES.find((s) => !used.has(s.hex.toLowerCase())) ??
    TRANSIT_LINE_COLOR_SWATCHES[existing.length % TRANSIT_LINE_COLOR_SWATCHES.length];
  const prefix =
    mode === 'metro'
      ? 'M'
      : mode === 'rail'
        ? 'R'
        : mode === 'el_rail'
          ? 'E'
          : mode === 'hsr'
            ? 'H'
            : mode === 'tram'
            ? 'T'
            : mode === 'tour_bus'
              ? 'TB'
              : 'B';
  const suffix = mode === 'tour_bus' ? 'Sightseeing Loop' : 'Line';
  return { name: `${prefix}${existing.length + 1} ${swatch.name} ${suffix}`, color: swatch.hex };
}

function refreshLineBuilderPreview(): void {
  const s = lineBuilderSession;
  if (!s) return;
  s.candidateStations = collectBuilderCandidateStations(s.mode);
  const prev = state.previewTransitLineRoute(s.mode, s.stops, s.loop);
  s.previewPath = prev.path;
  s.legPaths = prev.legPaths;
  s.failedLeg = prev.failedLeg;
  s.valid = prev.valid;
  s.reason = prev.reason;
  syncLineBuilderDom();
}

function syncLineBuilderDom(): void {
  const bar = document.getElementById('line-builder-bar');
  if (!bar) return;
  const s = lineBuilderSession;
  bar.hidden = !s;
  if (!s) return;
  const titleEl = document.getElementById('lb-title');
  if (titleEl) titleEl.textContent = s.editLineId ? '🗺️ Edit Transit Line' : '🗺️ Build Transit Line';
  for (const btn of bar.querySelectorAll<HTMLButtonElement>('.lb-mode-btn')) {
    btn.setAttribute('aria-pressed', String(btn.dataset.lbMode === s.mode));
    btn.disabled = Boolean(s.editLineId);
  }
  const nameInput = document.getElementById('lb-name-input') as HTMLInputElement | null;
  if (nameInput && nameInput.value !== s.name) nameInput.value = s.name;

  const swWrap = document.getElementById('lb-color-swatches');
  if (swWrap) {
    if (swWrap.childElementCount === 0) {
      swWrap.innerHTML = TRANSIT_LINE_COLOR_SWATCHES.map(
        (sw) =>
          `<button type="button" class="lb-swatch" data-lb-color="${sw.hex}" style="background:${sw.hex}" title="${sw.name}" aria-label="${sw.name}" aria-pressed="false"></button>`
      ).join('');
    }
    for (const swBtn of swWrap.querySelectorAll<HTMLButtonElement>('.lb-swatch')) {
      swBtn.setAttribute('aria-pressed', String(swBtn.dataset.lbColor?.toLowerCase() === s.color.toLowerCase()));
    }
  }

  const loopBtn = document.getElementById('lb-loop-btn') as HTMLButtonElement | null;
  if (loopBtn) {
    loopBtn.setAttribute('aria-pressed', String(s.loop));
    loopBtn.textContent = s.loop ? '🔄 Circle Loop' : '⇄ End-to-End';
  }
  const undoBtn = document.getElementById('lb-undo-btn') as HTMLButtonElement | null;
  if (undoBtn) undoBtn.disabled = s.stops.length === 0;
  const saveBtn = document.getElementById('lb-save-btn') as HTMLButtonElement | null;
  if (saveBtn) {
    saveBtn.disabled = !s.valid || s.stops.length < 2;
    saveBtn.textContent = s.editLineId ? '✓ Update Line' : '✓ Save Line';
  }

  const stopsEl = document.getElementById('lb-stops-list');
  if (stopsEl) {
    stopsEl.innerHTML = s.stops
      .map(
        (st, idx) =>
          `<span class="lb-chip"><span class="lb-chip-num" style="background:${s.color}">${idx + 1}</span>(${st.x},${st.y})<button type="button" class="lb-chip-rm" data-lb-rm="${idx}" aria-label="Remove stop ${idx + 1}">✕</button></span>`
      )
      .join('<span style="color:#64748b;">→</span>') +
      (s.loop && s.stops.length >= 2
        ? `<span style="color:#64748b;">→</span><span class="lb-chip"><span class="lb-chip-num" style="background:${s.color}">1</span>🔄 Loop</span>`
        : '');
  }

  const statusEl = document.getElementById('lb-status');
  if (statusEl) {
    statusEl.classList.remove('lb-err', 'lb-ok');
    if (s.candidateStations.length < 2) {
      statusEl.classList.add('lb-err');
      statusEl.textContent =
        s.mode === 'tour_bus'
          ? 'Build at least 2 Tour Bus stops, Gateways (Airports / Cruise Pier), Hotels, or Sightseeing landmarks connected by roads first.'
          : `Build at least 2 ${s.mode === 'metro' ? 'Subway' : s.mode.toUpperCase()} stations connected by tunnels/tracks first.`;
    } else if (s.stops.length < 2) {
      statusEl.textContent =
        s.stops.length === 0
          ? `Click highlighted stations on the map in order (1 → 2 → 3...). ${s.candidateStations.length} stations found.`
          : 'Click the next station along the route...';
    } else if (!s.valid) {
      statusEl.classList.add('lb-err');
      statusEl.textContent = `⚠️ ${s.reason ?? 'Route disconnected'}`;
    } else {
      statusEl.classList.add('lb-ok');
      statusEl.textContent = `✅ ${s.stops.length} stops · ${s.previewPath.length} tiles${s.loop ? ' (Circle Loop)' : ''} — click more stations or Save Line`;
    }
  }
}

function openLineBuilder(opts?: { mode?: TransitMode; editLineId?: string | null }): void {
  const editLine = opts?.editLineId
    ? state.transitLines.find((l) => l.id === opts.editLineId) ?? null
    : null;
  const mode: TransitMode = editLine?.mode ?? opts?.mode ?? 'metro';
  const def = suggestLineBuilderNameAndColor(mode);
  const stops: Coord[] = editLine
    ? [{ ...editLine.from }, ...(editLine.stops ?? []).map((st) => ({ ...st })), { ...editLine.to }]
    : [];
  lineBuilderSession = {
    mode,
    editLineId: editLine?.id ?? null,
    name: editLine?.name ?? def.name,
    nameUserEdited: Boolean(editLine?.name),
    color: editLine ? transitLineColor(editLine) : def.color,
    stops,
    loop: Boolean(editLine?.loop),
    previewPath: [],
    legPaths: [],
    failedLeg: -1,
    valid: false,
    candidateStations: [],
  };
  if (mode === 'metro') {
    toggleUndergroundMode('underground');
  } else {
    if (viewLayer === 'underground') toggleUndergroundMode('surface');
    ux.setOverlays({ transit: true });
  }
  refreshLineBuilderPreview();
  hud.announce(
    editLine
      ? `Editing ${editLine.name ?? editLine.id} — click stations on the map to add or adjust stops.`
      : `Line Builder (${mode.toUpperCase()}) — click stations on the map in order.`,
    true
  );
}

function closeLineBuilder(): void {
  if (!lineBuilderSession) return;
  lineBuilderSession = null;
  syncLineBuilderDom();
}

function getLineBuilderOverlayState(): LineBuilderOverlayState | null {
  const s = lineBuilderSession;
  if (!s) return null;
  return {
    mode: s.mode,
    color: s.color,
    stops: s.stops,
    loop: s.loop,
    previewPath: s.previewPath,
    legPaths: s.legPaths,
    failedLeg: s.failedLeg,
    hoverStation: findBuilderStationNear(hoverTile, s.candidateStations),
    candidateStations: s.candidateStations,
  };
}

document.getElementById('lb-mode-group')?.addEventListener('click', (e) => {
  const btn = (e.target as HTMLElement | null)?.closest<HTMLButtonElement>('.lb-mode-btn');
  const nextMode = (btn?.dataset.lbMode ?? btn?.dataset.lineMode) as TransitMode | undefined;
  if (!btn || !nextMode || !lineBuilderSession || lineBuilderSession.editLineId) return;
  lineBuilderSession.mode = nextMode;
  lineBuilderSession.stops = [];
  lineBuilderSession.loop = false;
  if (!lineBuilderSession.nameUserEdited) {
    const def = suggestLineBuilderNameAndColor(nextMode);
    lineBuilderSession.name = def.name;
    lineBuilderSession.color = def.color;
  }
  if (nextMode === 'metro') toggleUndergroundMode('underground');
  else {
    if (viewLayer === 'underground') toggleUndergroundMode('surface');
    ux.setOverlays({ transit: true });
  }
  refreshLineBuilderPreview();
  sound.playClick();
});
document.getElementById('lb-name-input')?.addEventListener('input', (e) => {
  if (!lineBuilderSession) return;
  lineBuilderSession.name = (e.target as HTMLInputElement).value;
  lineBuilderSession.nameUserEdited = true;
});
document.getElementById('lb-color-swatches')?.addEventListener('click', (e) => {
  const btn = (e.target as HTMLElement | null)?.closest<HTMLButtonElement>('.lb-swatch');
  const col = btn?.dataset.lbColor;
  if (!col || !lineBuilderSession) return;
  lineBuilderSession.color = col;
  syncLineBuilderDom();
  sound.playClick();
});
document.getElementById('lb-loop-btn')?.addEventListener('click', () => {
  if (!lineBuilderSession) return;
  lineBuilderSession.loop = !lineBuilderSession.loop;
  refreshLineBuilderPreview();
  sound.playClick();
});
document.getElementById('lb-undo-btn')?.addEventListener('click', () => {
  if (!lineBuilderSession || lineBuilderSession.stops.length === 0) return;
  lineBuilderSession.stops.pop();
  if (lineBuilderSession.stops.length < 3) lineBuilderSession.loop = false;
  refreshLineBuilderPreview();
  sound.playClick();
});
document.getElementById('lb-stops-list')?.addEventListener('click', (e) => {
  const btn = (e.target as HTMLElement | null)?.closest<HTMLButtonElement>('.lb-chip-rm');
  if (!btn || !lineBuilderSession) return;
  const idx = Number(btn.dataset.lbRm);
  if (Number.isFinite(idx) && idx >= 0 && idx < lineBuilderSession.stops.length) {
    lineBuilderSession.stops.splice(idx, 1);
    if (lineBuilderSession.stops.length < 3) lineBuilderSession.loop = false;
    refreshLineBuilderPreview();
    sound.playClick();
  }
});
document.getElementById('lb-save-btn')?.addEventListener('click', () => {
  const s = lineBuilderSession;
  if (!s || !s.valid || s.stops.length < 2) return;
  const from = s.stops[0];
  const to = s.stops[s.stops.length - 1];
  const midStops = s.stops.slice(1, -1);
  if (s.editLineId) {
    state.updateTransitLine(s.editLineId, {
      name: s.name.trim() || undefined,
      color: s.color,
      from,
      to,
      stops: midStops,
      loop: s.loop,
    });
    hud.announce(`Updated ${s.name} (${s.stops.length} stops${s.loop ? ', Circle Loop' : ''}).`, true);
  } else {
    state.createTransitLine({
      civId: state.chosenCivId,
      mode: s.mode,
      from,
      to,
      stops: midStops,
      loop: s.loop,
      name: s.name.trim() || undefined,
      color: s.color,
    });
    hud.announce(`Created ${s.name} (${s.stops.length} stops${s.loop ? ', Circle Loop' : ''})!`, true);
  }
  hasUnsavedChanges = true;
  sound.playPlace(1);
  closeLineBuilder();
  hud.updateMetrics(state, true);
  refreshInspector();
});
document.getElementById('lb-cancel-btn')?.addEventListener('click', () => {
  closeLineBuilder();
  sound.playClick();
});

document.getElementById('btn-underground-toggle')?.addEventListener('click', () => toggleUndergroundMode());
document.getElementById('btn-ug-close')?.addEventListener('click', () => toggleUndergroundMode('surface'));
document.getElementById('btn-ug-subway-only')?.addEventListener('click', (e) => {
  const next = !isSubwayOnlyFocus();
  setSubwayOnlyFocus(next);
  hud.announce(next ? 'Subway-Only X-Ray focus — only subway tunnels shown & targetable.' : 'All underground layers visible.');
  sound.playClick();
  (e.currentTarget as HTMLElement | null)?.blur();
});
document.getElementById('btn-ug-bore-subway')?.addEventListener('click', (e) => {
  selectTool('civ_subway');
  (e.currentTarget as HTMLElement | null)?.blur();
});
document.getElementById('btn-ug-curve-subway')?.addEventListener('click', (e) => {
  if (activeTool !== 'civ_subway') selectTool('civ_subway');
  toggleCurveDragMode('civ_rail');
  (e.currentTarget as HTMLElement | null)?.blur();
});
document.getElementById('btn-ug-metro-station')?.addEventListener('click', (e) => {
  selectTool('civ_metro');
  (e.currentTarget as HTMLElement | null)?.blur();
});
document.getElementById('btn-ug-water-pipe')?.addEventListener('click', (e) => {
  // pipes laid while the Water layer is hidden (Subway Only) would be invisible: show it again
  undergroundFilters.water = true;
  selectTool('civ_aqueduct');
  (e.currentTarget as HTMLElement | null)?.blur();
});
document.getElementById('btn-ug-portal')?.addEventListener('click', (e) => {
  selectTool('civ_transit_portal');
  hud.announce('Rail ↔ Subway Portal — click on or beside surface rail / elevated viaduct to dive underground into subway tunnels (NYC style).');
  (e.currentTarget as HTMLElement | null)?.blur();
});
document.getElementById('btn-ug-new-line')?.addEventListener('click', (e) => {
  openLineBuilder({ mode: 'metro', editLineId: null });
  (e.currentTarget as HTMLElement | null)?.blur();
});
document.getElementById('btn-ug-erase')?.addEventListener('click', (e) => {
  if (activeTool === 'smite_clear') {
    selectTool('civ_subway');
  } else {
    selectTool('smite_clear');
    hud.announce(
      isSubwayOnlyFocus()
        ? 'Erase Tunnels active — drag over subway tunnels (surface buildings protected).'
        : 'Underground Erase active — only deletes checked underground layers (surface protected).',
      true
    );
  }
  (e.currentTarget as HTMLElement | null)?.blur();
});
document.getElementById('ug-filter-pipes')?.addEventListener('change', (e) => {
  undergroundFilters.water = (e.currentTarget as HTMLInputElement).checked;
  syncUndergroundBarUI();
  updatePreview();
});
document.getElementById('ug-filter-subway')?.addEventListener('change', (e) => {
  undergroundFilters.subway = (e.currentTarget as HTMLInputElement).checked;
  syncUndergroundBarUI();
  updatePreview();
});
document.getElementById('ug-filter-tunnels')?.addEventListener('change', (e) => {
  undergroundFilters.tunnels = (e.currentTarget as HTMLInputElement).checked;
  syncUndergroundBarUI();
  updatePreview();
});
document.getElementById('ug-filter-power')?.addEventListener('change', (e) => {
  undergroundFilters.power = (e.currentTarget as HTMLInputElement).checked;
  syncUndergroundBarUI();
  updatePreview();
});

document.getElementById('btn-follow-cam')?.addEventListener('click', () => toggleFollowCam());
document.getElementById('flyout-btn-follow-cam')?.addEventListener('click', () => toggleFollowCam());
function stepFollowCam(delta: 1 | -1): void {
  if (!followCam.cycleTarget(state, delta)) {
    hud.announceFailure(emptyRosterMessage(followCam.filter, followCam.allCities));
    sound.playAlert();
    return;
  }
  syncFollowCamUI();
  sound.playClick();
}
document.getElementById('btn-follow-prev')?.addEventListener('click', () => stepFollowCam(-1));
document.getElementById('btn-follow-next')?.addEventListener('click', () => stepFollowCam(1));
document.getElementById('follow-cam-filters')?.addEventListener('click', (e) => {
  const chip = (e.target as HTMLElement).closest<HTMLButtonElement>('button[data-follow-filter]');
  if (!chip) return;
  const filter = chip.dataset.followFilter as FollowFilter;
  if (followCam.selectFilter(state, filter) === 'empty') {
    hud.announceFailure(emptyRosterMessage(filter, followCam.allCities));
    sound.playAlert();
    return;
  }
  syncFollowCamUI();
  sound.playClick();
});
document.getElementById('btn-follow-cities')?.addEventListener('click', () => {
  followCam.allCities = !followCam.allCities;
  syncFollowCamControls();
  hud.announce(followCam.allCities ? 'Prev and Next now visit every city.' : 'Prev and Next now stay in your city.');
  sound.playClick();
});
document.getElementById('btn-follow-zoom')?.addEventListener('click', () => {
  flight = null;
  const close = followCam.toggleStreetZoom(cam, prefersReducedMotion());
  syncFollowCamControls();
  hud.announce(close ? 'Zoomed in to the street, still following.' : 'Zoomed back out, still following.');
  sound.playClick();
});
document.getElementById('btn-follow-xray')?.addEventListener('click', () => toggleUndergroundMode());
document.getElementById('btn-follow-photo')?.addEventListener('click', () => {
  togglePhotoMode(true);
  hud.showToast('Photo Mode, still following. Press Esc to go back to Follow-Cam.', 5000);
  hud.announce('Photo Mode, still following. Press Escape to go back to Follow-Cam.');
});
// After a mouse click the card's buttons give the keyboard back to the map; a keyboard press keeps its place on the card
document.getElementById('follow-cam-card')?.addEventListener('click', (e) => {
  if (e.detail > 0) (e.target as HTMLElement).closest<HTMLButtonElement>('button')?.blur();
});
document.getElementById('btn-follow-exit')?.addEventListener('click', () => {
  followCam.stop();
  syncFollowCamUI();
  sound.playClick();
});
document.getElementById('follow-cam-body')?.addEventListener('click', (e) => {
  const btn = (e.target as HTMLElement).closest<HTMLButtonElement>('button[data-story-jump]');
  if (!btn?.dataset.storyJump) return;
  const parts = btn.dataset.storyJump.split(',').map(Number);
  if (parts.length !== 2 || !Number.isFinite(parts[0]) || !Number.isFinite(parts[1])) return;
  const [jx, jy] = parts;
  followCam.stop();
  syncFollowCamUI();
  centerCameraOnTile(cam, jx, jy);
  selectedTile = { x: jx, y: jy };
  refreshInspector();
  sound.playClick();
});
document.getElementById('disaster-alert-pill')?.addEventListener('click', () => {
  const dis = state.activeDisaster;
  if (dis) {
    followCam.stop();
    syncFollowCamUI();
    rotTween.cancel();
    flight = null;
    centerCameraOnTile(cam, dis.center.x, dis.center.y);
    selectedTile = { ...dis.center };
    refreshInspector();
  }
  hud.toggleDisasterQuickCard(state);
  sound.playClick();
});
document.getElementById('disaster-quick-card')?.addEventListener('click', (e) => {
  const target = e.target as HTMLElement;
  const choiceBtn = target.closest<HTMLButtonElement>('button[data-disaster-quick-choice]');
  if (choiceBtn?.dataset.disasterQuickChoice) {
    const choice = choiceBtn.dataset.disasterQuickChoice as DisasterResponseChoice;
    const res = state.chooseDisasterResponse(choice);
    if (res.ok) hasUnsavedChanges = true;
    hud.updateMetrics(state, true);
    refreshCityHallIfOpen();
    hud.announce(res.message);
    if (res.ok) sound.playThunder();
    else sound.playAlert();
    return;
  }
  if (target.closest('button[data-disaster-jump]')) {
    const dis = state.activeDisaster;
    if (dis) {
      followCam.stop();
      syncFollowCamUI();
      rotTween.cancel();
      flight = null;
      centerCameraOnTile(cam, dis.center.x, dis.center.y);
      selectedTile = { ...dis.center };
      refreshInspector();
      sound.playClick();
    }
    return;
  }
  if (target.closest('button[data-disaster-dismiss]')) {
    hud.dismissDisasterQuickCard(state);
    sound.playClick();
  }
});
document.getElementById('megaproject-pill')?.addEventListener('click', () => {
  modals.openPantheon('pantheon-megaprojects-section');
  sound.playClick();
});
document.getElementById('btn-draft-plan')?.addEventListener('click', () => toggleDraftPlanMode());
document.getElementById('btn-draft-exit')?.addEventListener('click', () => toggleDraftPlanMode());
document.getElementById('btn-draft-undo')?.addEventListener('click', () => {
  const popped = undoLastDraftItem(state.draftPlan);
  if (!popped) return;
  hasUnsavedChanges = true;
  syncDraftPlanUI();
  hud.announce(`Removed staged ghost "${popped.label}".`);
  sound.playClick();
});
document.getElementById('btn-draft-clear')?.addEventListener('click', () => {
  if (state.draftPlan.items.length === 0) return;
  const press = pressDraftClear(state.draftPlan, draftClearArm, performance.now());
  setDraftClearArm(press.arm);
  if (!press.clear) {
    const n = state.draftPlan.items.length;
    hud.announce(`Press Clear again to discard ${n} staged piece${n === 1 ? '' : 's'}. This cannot be undone.`);
    sound.playClick();
    return;
  }
  state.draftPlan.items = [];
  hasUnsavedChanges = true;
  syncDraftPlanUI();
  hud.announce('Cleared all staged Master Plan ghosts.');
  sound.playClick();
});
document.getElementById('btn-draft-commit')?.addEventListener('click', () => {
  const res = state.commitDraftPlan();
  syncDraftPlanUI();
  if (res.ok) {
    hasUnsavedChanges = true;
    pendingInteractiveCommit = true;
    renderer3d?.markInteractiveCommit();
    hud.updateMetrics(state, true);
    hud.syncHistoryButtons(state);
    refreshInspector();
    refreshCityHallIfOpen();
    sound.playBlessing();
  } else {
    sound.playAlert();
  }
  hud.announce(res.message);
});
// Keeping the plan as a blueprint costs nothing: the name is asked for in the Blueprints panel.
document.getElementById('btn-draft-save')?.addEventListener('click', () => {
  const res = draftPlanToBlueprint(state, state.draftPlan, `Plan ${blueprintLibrary.size + 1}`);
  if (!res.ok || !res.blueprint) {
    hud.announceFailure(res.message);
    sound.playAlert();
    return;
  }
  const { cells } = res.blueprint;
  blueprintPanel.showCapture({
    ok: true,
    blueprint: res.blueprint,
    copied: {
      roads: cells.filter((c) => c.road).length,
      rails: cells.filter((c) => c.rail).length,
      pipes: cells.filter((c) => c.pipe).length,
      zones: cells.filter((c) => c.zone).length,
      buildings: cells.filter((c) => c.building).length,
    },
    skipped: res.skipped.map((s) => ({ reason: s.reason, count: 1 })),
    summary: res.message,
  });
  sound.playClick();
});

document.getElementById('btn-photo-mode')?.addEventListener('click', () => togglePhotoMode());
document.getElementById('flyout-btn-photo-mode')?.addEventListener('click', () => togglePhotoMode());
document.getElementById('btn-photo-exit')?.addEventListener('click', () => togglePhotoMode(false));
document.getElementById('btn-photo-tiltshift')?.addEventListener('click', () => {
  photoTiltShift = !photoTiltShift;
  syncPhotoModeControls();
  sound.playClick();
});
document.getElementById('btn-photo-orbit')?.addEventListener('click', () => {
  photoOrbitActive = !photoOrbitActive;
  syncPhotoModeControls();
  sound.playClick();
});
document.getElementById('btn-photo-yaw-reset')?.addEventListener('click', () => {
  photoOrbitActive = false;
  photoOrbitAngle = 0;
  syncPhotoModeControls();
  sound.playClick();
});
document.getElementById('photo-sun-label')?.addEventListener('click', (e) => {
  e.preventDefault();
  photoDayTimeOverride = null;
  syncPhotoModeControls();
  sound.playClick();
});
document.getElementById('btn-photo-hide-bar')?.addEventListener('click', () => {
  photoBarHidden = !photoBarHidden;
  syncPhotoModeControls();
  hud.announce(photoBarHidden ? 'Photo controls hidden — press H to restore' : 'Photo controls shown');
  sound.playClick();
});
document.getElementById('photo-season-select')?.addEventListener('change', (e) => {
  const val = (e.currentTarget as HTMLSelectElement).value;
  photoSeasonOverride = val === 'Spring' || val === 'Summer' || val === 'Autumn' || val === 'Winter' ? val : null;
  syncPhotoModeControls();
  sound.playClick();
});
document.getElementById('photo-sun-slider')?.addEventListener('input', (e) => {
  const val = Number((e.currentTarget as HTMLInputElement).value);
  if (!Number.isFinite(val)) return;
  photoDayTimeOverride = Math.max(0, Math.min(1, val));
  const sunLabel = document.getElementById('photo-sun-label');
  if (sunLabel) sunLabel.textContent = formatPhotoSunTime(photoDayTimeOverride);
});
document.getElementById('photo-filter-select')?.addEventListener('change', (e) => {
  const val = (e.target as HTMLSelectElement).value as PhotoFilterPreset;
  photoFilter = val in PHOTO_FILTER_CSS ? val : 'none';
  syncPhotoModeControls();
  sound.playClick();
});
document.getElementById('btn-trophy-room')?.addEventListener('click', () => {
  closeAllPopovers();
  modals.openCityHall();
  modals.selectCityHallTab('council', 'city-achievements-section');
  const achSection = document.getElementById('city-achievements-section');
  const achDetails = achSection?.querySelector<HTMLDetailsElement>('details.achievement-fold');
  if (achDetails) achDetails.open = true;
});
for (const chipId of ['hud-coal-chip', 'hud-oil-chip']) {
  const chip = document.getElementById(chipId);
  const openSupply = () => {
    closeAllPopovers();
    modals.openCityHall();
    modals.selectCityHallTab('economy', 'city-supply-chain-section');
  };
  chip?.addEventListener('click', openSupply);
}
document.getElementById('btn-photo-export')?.addEventListener('click', exportPhotoPostcard);
document.getElementById('photo-mode-bar')?.addEventListener('click', (e) => {
  const btn = (e.target as HTMLElement).closest<HTMLButtonElement>('button[data-photo-time]');
  if (!btn?.dataset.photoTime) return;
  photoDayTimeOverride = Number(btn.dataset.photoTime);
  syncPhotoModeControls();
  sound.playClick();
});

document.getElementById('density-toolbar')!.addEventListener('click', (e) => {
  const btn = (e.target as HTMLElement).closest<HTMLButtonElement>('button[data-density]');
  if (!btn?.dataset.density) return;
  const density = Number(btn.dataset.density) as ZoneDensity;
  state.setZoneDensity(density);
  hud.syncDensitySelection(density);
  updatePreview();
  const labels: Record<ZoneDensity, string> = { 1: 'Light I', 2: 'Med II', 3: 'High III' };
  hud.announce(`Zone density set to ${labels[density]}`);
  sound.playClick();
});

document.getElementById('road-style-toolbar')!.addEventListener('click', (e) => {
  const btn = (e.target as HTMLElement).closest<HTMLButtonElement>('button[data-road-style]');
  if (!btn?.dataset.roadStyle) return;
  const style = btn.dataset.roadStyle as RoadStyle;
  state.setRoadStyle(style);
  if (activeTool !== 'civ_road') {
    selectTool('civ_road');
  } else {
    hud.syncToolSelection(activeTool, state);
  }
  hud.syncRoadStyleSelection(style, state);
  updatePreview();
  hud.announce(`Road type set to ${ROAD_STYLE_DEFS[style].label}`);
  sound.playClick();
});

{
  const dsel = document.getElementById('district-brush-select') as HTMLSelectElement;
  const dname = document.getElementById('district-brush-name') as HTMLInputElement;
  const dspec = document.getElementById('district-brush-spec') as HTMLSelectElement;
  const dtheme = document.getElementById('district-brush-theme') as HTMLSelectElement;
  const activeId = (): number => Number(dsel.value) || (state.activeDistrictId ?? 0);
  const done = (msg: string, sfx: 'click' | 'place' = 'click'): void => {
    hud.syncDistrictBrush(state);
    hasUnsavedChanges = true;
    hud.announce(msg);
    if (sfx === 'place') sound.playPlace(1);
    else sound.playClick();
  };
  dsel.addEventListener('change', () => {
    const id = Number(dsel.value);
    state.selectActiveDistrict(id > 0 ? id : null);
    hud.syncDistrictBrush(state);
    sound.playClick();
  });
  document.getElementById('district-brush-new')!.addEventListener('click', () => {
    const d = state.createDistrict(state.chosenCivId);
    state.selectActiveDistrict(d.id);
    done(`Created district "${d.name}": paint to fill it.`, 'place');
    dname.focus();
    dname.select();
  });
  dname.addEventListener('change', () => {
    if (state.renameDistrict(activeId(), dname.value)) done('District renamed.');
    else hud.syncDistrictBrush(state);
  });
  dname.addEventListener('keydown', (e) => {
    e.stopPropagation(); // single letters are tool hotkeys
    if (e.key === 'Enter') dname.blur();
  });
  dspec.addEventListener('change', () => {
    if (state.setDistrictSpecialization(activeId(), dspec.value as DistrictSpecialization)) done('District specialization updated.');
    // [feat-district-identity] say why a newer specialty was refused, then put the picker back
    else {
      const d = state.districts.find((x) => x.id === activeId());
      // [review-fix] U1: a visible toast, not only the sr-only status line (which is mute while a dialog is open)
      if (d) hud.announceFailure(districtSpecBlocker(state, d, state.getChosenCiv(), dspec.value as DistrictSpecialization) ?? 'That specialization cannot be set.');
      hud.syncDistrictBrush(state);
    }
    // [/feat-district-identity]
  });
  dtheme.addEventListener('change', () => {
    if (state.setDistrictTheme(activeId(), dtheme.value as DistrictArchTheme)) done('District architectural theme updated.');
  });
  document.getElementById('district-brush-more')!.addEventListener('click', () => {
    modals.openCityHall();
  });
}

document.getElementById('casino-theme-toolbar')!.addEventListener('click', (e) => {
  const btn = (e.target as HTMLElement).closest<HTMLButtonElement>('button[data-casino-theme]');
  const theme = btn?.dataset.casinoTheme as CasinoTheme | 'random' | undefined;
  if (!theme || (theme !== 'random' && !(theme in CASINO_THEME_DEFS))) return;
  state.setCasinoTheme(theme);
  if (activeTool !== 'civ_neon_casino') selectTool('civ_neon_casino');
  else hud.syncToolSelection(activeTool, state);
  hud.syncCasinoThemeSelection(theme);
  updatePreview();
  hud.announce(theme === 'random' ? 'Casino design: surprise me' : `Casino design set to ${CASINO_THEME_DEFS[theme].label}`);
  sound.playClick();
});

document.getElementById('park-style-toolbar')!.addEventListener('click', (e) => {
  const btn = (e.target as HTMLElement).closest<HTMLButtonElement>('button[data-park-style]');
  const style = btn?.dataset.parkStyle as ParkStyle | undefined;
  if (!style || !(style in PARK_STYLE_DEFS)) return;
  state.setParkStyle(style);
  if (activeTool !== 'civ_park') selectTool('civ_park');
  else hud.syncToolSelection(activeTool, state);
  hud.syncParkStyleSelection(style);
  updatePreview();
  hud.announce(`Park style set to ${PARK_STYLE_DEFS[style].label}`);
  sound.playClick();
});

document.getElementById('plaza-style-toolbar')?.addEventListener('click', (e) => {
  const btn = (e.target as HTMLElement).closest<HTMLButtonElement>('button[data-plaza-style]');
  const style = btn?.dataset.plazaStyle as PlazaStyle | undefined;
  if (!style || !(style in PLAZA_STYLE_DEFS)) return;
  state.setPlazaStyle(style);
  if (activeTool !== 'civ_plaza') selectTool('civ_plaza');
  else hud.syncToolSelection(activeTool, state);
  hud.syncPlazaStyleSelection(style, state.activePlazaBrushSize);
  updatePreview();
  hud.announce(`Plaza style set to ${PLAZA_STYLE_DEFS[style].label}`);
  sound.playClick();
});

document.getElementById('plaza-brush-toolbar')?.addEventListener('click', (e) => {
  const btn = (e.target as HTMLElement).closest<HTMLButtonElement>('button[data-plaza-brush]');
  const sz = Number(btn?.dataset.plazaBrush);
  if (sz !== 1 && sz !== 2 && sz !== 3) return;
  state.setPlazaBrushSize(sz);
  if (activeTool !== 'civ_plaza') selectTool('civ_plaza');
  else hud.syncToolSelection(activeTool, state);
  hud.syncPlazaStyleSelection(state.activePlazaStyle, sz);
  updatePreview();
  hud.announce(`Plaza brush set to ${sz}×${sz}`);
  sound.playClick();
});

document.getElementById('canal-style-toolbar')?.addEventListener('click', (e) => {
  const btn = (e.target as HTMLElement).closest<HTMLButtonElement>('button[data-canal-style]');
  const style = btn?.dataset.canalStyle as CanalStyle | undefined;
  if (!style || !(style in CANAL_STYLE_DEFS)) return;
  state.setCanalStyle(style);
  if (activeTool !== 'civ_canal' && activeTool !== 'civ_canal_footbridge') selectTool('civ_canal');
  else hud.syncToolSelection(activeTool, state);
  hud.syncCanalStyleSelection(style);
  updatePreview();
  hud.announce(`Canal style: ${CANAL_STYLE_DEFS[style].label}`);
  sound.playClick();
});

document.getElementById('park-cap-style-toolbar')?.addEventListener('click', (e) => {
  const btn = (e.target as HTMLElement).closest<HTMLButtonElement>('button[data-park-cap-style]');
  const style = btn?.dataset.parkCapStyle as ParkCapStyle | undefined;
  if (!style || !(style in PARK_CAP_STYLE_DEFS)) return;
  state.setParkCapStyle(style);
  if (activeTool !== 'civ_park_cap') selectTool('civ_park_cap');
  else hud.syncToolSelection(activeTool, state);
  hud.syncParkCapStyleSelection(style);
  updatePreview();
  hud.announce(`Park Cap style: ${PARK_CAP_STYLE_DEFS[style].label}`);
  sound.playClick();
});

document.getElementById('reuse-target-toolbar')?.addEventListener('click', (e) => {
  const btn = (e.target as HTMLElement).closest<HTMLButtonElement>('button[data-reuse-target]');
  const target = btn?.dataset.reuseTarget as AdaptiveReuseChoice | undefined;
  if (!target || (target !== 'auto' && target !== 'loft_apartments' && target !== 'gallery_loft' && target !== 'craft_market')) return;
  state.setReuseTarget(target);
  if (activeTool !== 'civ_adapt_reuse') selectTool('civ_adapt_reuse');
  else hud.syncToolSelection(activeTool, state);
  hud.syncReuseTargetSelection(target);
  updatePreview();
  const label =
    target === 'auto'
      ? 'Context Auto'
      : target === 'loft_apartments'
        ? 'Loft Apartments'
        : target === 'gallery_loft'
          ? 'Warehouse Gallery'
          : 'Craft Market';
  hud.announce(`Adapt Old Building target: ${label}`);
  sound.playClick();
});

/** Bridge kind row beside Road Type: shows the armed kind (also after "remember") and era locks. */
function syncBridgeKindToolbar(): void {
  const civ = state.getChosenCiv();
  const btns = document.querySelectorAll<HTMLButtonElement>('#bridge-kind-toolbar button[data-bridge-kind]');
  for (const btn of btns) {
    const kind = btn.dataset.bridgeKind as BridgeKind | undefined;
    if (!kind || !BRIDGE_KIND_DEFS[kind]) continue;
    const def = BRIDGE_KIND_DEFS[kind];
    const locked = !state.infiniteMana && civ.era < def.minEra;
    btn.setAttribute('aria-pressed', String(kind === state.activeBridgeKind));
    btn.dataset.eraLocked = String(locked);
    btn.title = `${def.label} (${locked ? `Requires ${ERA_DEFS[def.minEra].name}` : `max ${def.maxSpan} tiles${def.allowDeepWater ? ', deep water' : ', shallow only'}`}) · ${def.woodCost}🪵 ${def.stoneCost}🪨 ${def.goldCost}🪙 per tile — ${def.summary}`;
  }
}

document.getElementById('bridge-kind-toolbar')?.addEventListener('click', (e) => {
  const btn = (e.target as HTMLElement).closest<HTMLButtonElement>('button[data-bridge-kind]');
  const kind = btn?.dataset.bridgeKind as BridgeKind | undefined;
  if (!kind || !BRIDGE_KIND_DEFS[kind]) return;
  const def = BRIDGE_KIND_DEFS[kind];
  const lockReason = bridgeKindProblem(kind, { spanLen: 1, waterDepth: 'shallow' }, {
    era: state.getChosenCiv().era,
    infiniteMana: state.infiniteMana,
  });
  if (lockReason) {
    hud.announce(lockReason);
    sound.playAlert();
    return;
  }
  state.setBridgeKind(kind);
  // Picking a kind here arms it for the next crossings without asking again (the picker still opens when it can't span one).
  bridgeRemembered = true;
  syncBridgeKindToolbar();
  updatePreview();
  hud.announce(`Bridge type set to ${def.label}`);
  sound.playClick();
});
syncBridgeKindToolbar();

document.getElementById('road-autozone-toolbar')!.addEventListener('click', (e) => {
  const btn = (e.target as HTMLElement).closest<HTMLButtonElement>('button[data-road-zone]');
  if (!btn?.dataset.roadZone) return;
  const choice = btn.dataset.roadZone as RoadAutoZoneChoice;
  state.roadAutoZone = choice;
  hud.syncRoadAutoZoneSelection(choice);
  const zoneLabels: Record<RoadAutoZoneChoice, string> = {
    none: 'Off',
    residential: 'Residential',
    commercial: 'Commercial',
    industrial: 'Industrial',
  };
  hud.announce(`Roadside auto-zone set to ${zoneLabels[choice]}`);
  sound.playClick();
});

document.getElementById('military-toolbar')!.addEventListener('click', (e) => {
  const stanceBtn = (e.target as HTMLElement).closest<HTMLButtonElement>('button[data-mil-stance]');
  if (stanceBtn?.dataset.milStance) {
    const stance = stanceBtn.dataset.milStance as MilitaryStance;
    state.setMilitaryStance(state.chosenCivId, stance);
    hasUnsavedChanges = true;
    hud.syncMilitaryCommand(state);
    hud.syncToolSelection(activeTool, state);
    hud.updateMetrics(state, true);
    hud.announce(`Army stance set to ${MILITARY_STANCE_DEFS[stance].label}`);
    sound.playClick();
    return;
  }

  const roleBtn = (e.target as HTMLElement).closest<HTMLButtonElement>('button[data-muster-role]');
  if (roleBtn?.dataset.musterRole) {
    const role = roleBtn.dataset.musterRole as MusterRoleChoice;
    if (roleBtn.getAttribute('aria-disabled') === 'true') {
      const gate = state.isMusterRoleUnlocked(state.chosenCivId, role);
      hud.announce(gate.reason);
      sound.playAlert();
      return;
    }
    state.setMusterRole(role);
    if (activeTool !== 'civ_muster') {
      selectTool('civ_muster');
    } else {
      hud.syncToolSelection(activeTool, state);
    }
    hud.syncMilitaryCommand(state);
    updatePreview();
    hud.announce(`Regiment set to ${MUSTER_ROLE_DEFS[role].label}`);
    sound.playClick();
    return;
  }

  const squadBtn = (e.target as HTMLElement).closest<HTMLButtonElement>('button[data-squad-action]');
  if (squadBtn?.dataset.squadAction) {
    if (squadBtn.getAttribute('aria-disabled') === 'true') {
      hud.announce('Select combat regiments first using Drag Box or Select All.');
      sound.playAlert();
      return;
    }
    const action = squadBtn.dataset.squadAction;
    if (action === 'select-all') {
      selectedUnitIds.clear();
      for (const id of state.getAllChosenCombatUnitIds()) {
        selectedUnitIds.add(id);
      }
      hud.setSelectedSquadCount(selectedUnitIds.size, state);
      if (selectedUnitIds.size > 0) {
        if (activeTool !== 'command_units') selectTool('command_units');
        hud.announce(`Selected ${selectedUnitIds.size} combat regiment(s). Right-click map to issue orders.`);
      } else {
        hud.announce('No combat regiments active yet — Muster troops first!');
      }
      sound.playClick();
    } else if (action === 'hold') {
      pruneSelectedUnits();
      const firstUnit = state.units.find((u) => selectedUnitIds.has(u.id));
      const holdTile = firstUnit
        ? { x: Math.floor(firstUnit.x), y: Math.floor(firstUnit.y) }
        : (state.getChosenCiv().capital ?? { x: Math.floor(MAP_SIZE / 2), y: Math.floor(MAP_SIZE / 2) });
      const res = state.issueTacticalOrder([...selectedUnitIds], holdTile, 'hold');
      hud.announce(res.label);
      sound.playClick();
    } else if (action === 'clear') {
      pruneSelectedUnits();
      state.clearTacticalOrders([...selectedUnitIds]);
      selectedUnitIds.clear();
      hud.setSelectedSquadCount(0, state);
      hud.announce('Cleared custom squad orders.');
      sound.playClick();
    }
  }
});

document.getElementById('mil-relics-toolbar')!.addEventListener('click', (e) => {
  const btn = (e.target as HTMLElement).closest<HTMLButtonElement>('button[data-relic-id]');
  if (!btn?.dataset.relicId) return;
  const rid = btn.dataset.relicId as WarRelicId;
  if (btn.getAttribute('aria-disabled') === 'true') {
    hud.announce(`Relic locked: slay a Mythic Boss or Invasion Warlord to claim ${WAR_RELIC_DEFS[rid].name}.`);
    sound.playAlert();
    return;
  }
  const res = state.toggleWarRelic(rid);
  if (res.ok) hasUnsavedChanges = true;
  hud.updateMetrics(state, true);
  hud.announce(res.message);
  if (res.ok) sound.playBlessing();
  else sound.playAlert();
});

document.getElementById('btn-invasion-jump')!.addEventListener('click', () => {
  const bar = document.getElementById('invasion-alert-bar')!;
  const ix = Number(bar.dataset.invX);
  const iy = Number(bar.dataset.invY);
  if (Number.isFinite(ix) && Number.isFinite(iy)) {
    centerCameraOnTile(cam, ix, iy);
    selectedTile = { x: ix, y: iy };
    refreshInspector();
    sound.playClick();
  }
});

document.getElementById('btn-invasion-dismiss')!.addEventListener('click', () => {
  hud.dismissCurrentInvasion();
  sound.playClick();
});

document.getElementById('speed-toolbar')!.addEventListener('click', (e) => {
  const btn = (e.target as HTMLElement).closest<HTMLButtonElement>('button[data-speed]');
  if (btn?.dataset.speed !== undefined) setSpeed(Number(btn.dataset.speed) as 0 | 1 | 2 | 4);
});

document.getElementById('btn-undo')!.addEventListener('click', performUndo);
document.getElementById('btn-redo')!.addEventListener('click', performRedo);

document.getElementById('overlay-toolbar')!.addEventListener('click', (e) => {
  const btn = (e.target as HTMLElement).closest<HTMLButtonElement>('button[data-overlay]');
  if (btn?.dataset.overlay) selectOverlay(btn.dataset.overlay as OverlayMode);
});

document.getElementById('service-kind-picker')?.addEventListener('click', (e) => {
  const btn = (e.target as HTMLElement).closest<HTMLButtonElement>('button[data-service-kind]');
  const kind = btn?.dataset.serviceKind;
  if (isServiceOverlayKind(kind)) selectServiceOverlayKind(kind);
});

document.getElementById('utility-layer-picker')?.addEventListener('click', (e) => {
  const btn = (e.target as HTMLElement).closest<HTMLButtonElement>('button[data-utility-layer]');
  const layer = btn?.dataset.utilityLayer;
  if (isUtilityLayer(layer)) selectUtilityLayer(layer);
});

document.getElementById('land-value-layer-picker')?.addEventListener('click', (e) => {
  const btn = (e.target as HTMLElement).closest<HTMLButtonElement>('button[data-land-value-mode]');
  const mode = btn?.dataset.landValueMode;
  if (mode === 'landValue' || mode === 'pollution') selectLandValueSubMode(mode);
});

document.getElementById('civ-selector')!.addEventListener('click', (e) => {
  const btn = (e.target as HTMLElement).closest<HTMLButtonElement>('button[data-civ]');
  if (btn?.dataset.civ) {
    const id = Number(btn.dataset.civ);
    state.setChosenCiv(id);
    selectedUnitIds.clear();
    hud.setSelectedSquadCount(0, state);
    syncBridgeKindToolbar();
    hud.syncRoadStyleSelection(state.activeRoadStyle, state);
    hud.syncToolSelection(activeTool, state);
    const cap = state.getChosenCiv().capital;
    if (cap) centerCameraOnTile(cam, cap.x, cap.y);
    hasUnsavedChanges = true;
    hud.updateMetrics(state, true);
    sound.playClick();
  }
});

document.getElementById('doctrine-toolbar')!.addEventListener('click', (e) => {
  const btn = (e.target as HTMLElement).closest<HTMLButtonElement>('button[data-doctrine]');
  if (btn?.dataset.doctrine) {
    state.setCivDoctrine(state.chosenCivId, btn.dataset.doctrine as CivDoctrine);
    hasUnsavedChanges = true;
    hud.updateMetrics(state, true);
    sound.playClick();
  }
});

// The dock's long stat sections start closed; remember which ones the player opens (per browser, best effort).
for (const id of ['census-details', 'standings-details', 'regional-details', 'city-details']) {
  const el = document.getElementById(id) as HTMLDetailsElement | null;
  if (!el) continue;
  const key = `isometropolis.dock.${id}`;
  try {
    if (localStorage.getItem(key) === 'open') el.open = true;
  } catch {
    // Storage blocked (private window): sections just start closed.
  }
  el.addEventListener('toggle', () => {
    try {
      localStorage.setItem(key, el.open ? 'open' : 'closed');
    } catch {
      // Ignore: remembering is a convenience.
    }
  });
}

// The dock's Problems / Layers / Inspect tabs, opened on the tab the player left selected last time. `dockTabs` is null
// when the dock markup is missing; the Fix handler below uses it to bring the Inspect tab forward.
const dockTabs = mountDockTabs(document.querySelector('.right-dock'), browserStorage());
document.getElementById('dock-tab-problems')?.addEventListener('click', () => hud.flushProblemsPanel());
document.querySelector('.dock-tabs')?.addEventListener('keydown', () => {
  setTimeout(() => {
    if (document.getElementById('dock-tab-problems')?.getAttribute('aria-selected') === 'true') {
      hud.flushProblemsPanel();
    }
  }, 0);
});

/**
 * Show, Fix and minimap-pin clicks on the Problems list (`#city-growth-advisor`) and the pins over the minimap
 * (`#minimap-pins`). Rebuild rows are not handled here: they carry `data-smart-tool`, no focus attributes, and are read
 * by `HudView.onSmartToolClick`.
 *
 * Button                                  | Arms tool          | Flies to focus                   | Outline (`smartFixMark`)
 * ----------------------------------------|--------------------|----------------------------------|----------------------------------
 * Fix with `data-suggest-tool` and a focus | `selectTool(tool)` | yes                              | `outlineKeys(...)`, tied to `tool`
 * Fix with `data-suggest-tool`, no focus   | `selectTool(tool)` | no                               | none
 * Fix with `data-advisor-select`           | no                 | yes, then selects the tile and   | none
 *                                          |                    | opens the Inspect tab            |
 * Show or pin (`data-advisor-mode="show"`) | never              | yes                              | same outline, tied to `activeTool`
 * Show or pin with no focus                | never              | no                               | none (nothing happens)
 *
 * `outlineKeys` falls back to a ring round the spot when it finds no tiles, so a click never outlines nothing. The tool
 * is armed before the mark is set because `selectTool` clears a mark that belongs to another tool.
 */
function onAdvisorClick(e: Event): void {
  const btn = (e.target as HTMLElement).closest<HTMLButtonElement>('button[data-suggest-tool], button[data-advisor-focus-x]');
  if (!btn) return;
  const isShow = btn.dataset.advisorMode === 'show';
  const tool = isShow ? undefined : (btn.dataset.suggestTool as ToolId | undefined);
  // Recommendations tied to a place (an underserved area, an overloaded station) jump the camera there.
  const fx = Number(btn.dataset.advisorFocusX);
  const fy = Number(btn.dataset.advisorFocusY);
  const hasFocus = btn.dataset.advisorFocusX !== undefined && Number.isFinite(fx) && Number.isFinite(fy);
  if (isShow && !hasFocus) return;
  if (tool) selectTool(tool);
  if (!hasFocus) return;
  flyTo(fx, fy, Math.max(cam.zoom, 1.1), 700);
  if (btn.dataset.advisorSelect) {
    // "Select the building": the Inspector lives in its own tab now, so bring that tab forward.
    selectedTile = { x: fx, y: fy };
    refreshInspector();
    dockTabs?.select('inspect');
    return;
  }
  const markTool = isShow ? activeTool : tool;
  if (!markTool) return;
  // Outline the problem tiles around the landing spot, so it is clear what the row meant.
  const focus = { x: fx, y: fy };
  const problem = btn.dataset.advisorProblem as ProblemKind | undefined;
  let area = outlineKeys({ problem, focus, tiles: state.tiles, civId: state.getChosenCiv().id });
  if (area.size === 0) area = ringTileKeys(focus, OUTLINE_RING_RADIUS);
  smartFixMark = { area, spot: new Set(), tool: markTool, until: performance.now() + SMART_FIX_MARK_MS };
}
document.getElementById('city-growth-advisor')!.addEventListener('click', onAdvisorClick);
document.getElementById('minimap-pins')?.addEventListener('click', onAdvisorClick);
document.getElementById('layers-fix-slot')?.addEventListener('click', onAdvisorClick);

/** Drop stale pointer focus from a HUD switch so Space pauses the sim; keep keyboard (Tab) focus intact. */
function blurSwitchIfPointerFocused(el: HTMLInputElement | null | undefined): void {
  if (!el) return;
  let keyboardFocused = false;
  try {
    keyboardFocused = el.matches(':focus-visible');
  } catch {
    keyboardFocused = false;
  }
  if (!keyboardFocused) el.blur();
}

hud.manaSwitch.addEventListener('change', () => {
  state.infiniteMana = hud.manaSwitch.checked;
  hasUnsavedChanges = true;
  syncBridgeKindToolbar();
  hud.syncRoadStyleSelection(state.activeRoadStyle, state);
  hud.syncToolSelection(activeTool, state);
  hud.updateMetrics(state, true);
  blurSwitchIfPointerFocused(hud.manaSwitch);
  sound.playClick();
});

hud.cycleSwitch.addEventListener('change', () => {
  state.autoCycleDay = hud.cycleSwitch.checked;
  hasUnsavedChanges = true;
  blurSwitchIfPointerFocused(hud.cycleSwitch);
  sound.playClick();
});

hud.audioSwitch.addEventListener('change', () => {
  sound.muted = !hud.audioSwitch.checked;
  hud.syncAudioControls(sound, state);
  blurSwitchIfPointerFocused(hud.audioSwitch);
  if (!sound.muted) sound.playClick();
});

document.getElementById('btn-atmosphere')?.addEventListener('click', (e) => {
  e.preventDefault();
  const atmo = document.getElementById('atmosphere-popover') as
    | (HTMLElement & { showPopover?: () => void; hidePopover?: () => void })
    | null;
  let wasOpen = false;
  try {
    wasOpen = !!atmo?.matches(':popover-open');
  } catch {
    wasOpen = !!atmo?.classList.contains(':popover-open');
  }
  closeAllPopovers();
  if (!wasOpen) {
    try {
      atmo?.showPopover?.();
    } catch {
      // Ignore if popover API is unsupported.
    }
  }
  sound.playClick();
  hud.syncAudioControls(sound, state);
});

if (hud.masterVolumeSlider) {
  hud.masterVolumeSlider.addEventListener('input', () => {
    const pct = Math.max(0, Math.min(100, Number(hud.masterVolumeSlider!.value)));
    sound.setMasterVolume(pct / 100);
    hud.masterVolumeSlider!.style.setProperty('--control-value', String(pct));
    if (hud.masterVolumeOutput) {
      hud.masterVolumeOutput.textContent = `${pct}%`;
    }
  });
  hud.masterVolumeSlider.addEventListener('change', () => {
    sound.playClick();
  });
}

if (hud.sfxMutedSwitch) {
  hud.sfxMutedSwitch.addEventListener('change', () => {
    sound.setSfxMuted(hud.sfxMutedSwitch!.checked);
    if (!sound.sfxMuted) sound.playClick();
    hud.syncAudioControls(sound, state);
    blurSwitchIfPointerFocused(hud.sfxMutedSwitch);
  });
}

document.getElementById('atmosphere-popover')?.addEventListener('click', (e) => {
  const btn = (e.target as HTMLElement).closest<HTMLButtonElement>('button[data-atmo-day]');
  if (!btn?.dataset.atmoDay) return;
  state.dayTime = Number(btn.dataset.atmoDay);
  state.autoCycleDay = false;
  hasUnsavedChanges = true;
  hud.updateMetrics(state, true);
  hud.syncAudioControls(sound, state);
  sound.playClick();
});

if (hud.problemBadgesSwitch) {
  hud.problemBadgesSwitch.checked = showProblemBadges;
  hud.problemBadgesSwitch.addEventListener('change', () => {
    showProblemBadges = Boolean(hud.problemBadgesSwitch?.checked);
    try {
      localStorage.setItem(PROBLEM_BADGES_KEY, String(showProblemBadges));
    } catch {
      // Ignore storage write failures
    }
    hud.announce(showProblemBadges ? 'Problem badges shown on map' : 'Problem badges hidden');
    blurSwitchIfPointerFocused(hud.problemBadgesSwitch);
    sound.playClick();
  });
}

hud.autoBuildSwitch.addEventListener('change', () => {
  state.getChosenCiv().autoBuild = hud.autoBuildSwitch.checked;
  hasUnsavedChanges = true;
  hud.updateMetrics(state, true);
  blurSwitchIfPointerFocused(hud.autoBuildSwitch);
  sound.playClick();
});

hud.autoGridSwitch.addEventListener('change', () => {
  state.autoZoneGridRoads = hud.autoGridSwitch.checked;
  hasUnsavedChanges = true;
  hud.announce(
    state.autoZoneGridRoads
      ? 'Auto-Grid Streets enabled inside large zones'
      : 'Auto-Grid Streets off — pure 3×3 & 4×4 blocks'
  );
  blurSwitchIfPointerFocused(hud.autoGridSwitch);
  sound.playClick();
});

document.getElementById('btn-focus-capital')!.addEventListener('click', () => {
  const cap = state.getChosenCiv().capital;
  if (cap) {
    centerCameraOnTile(cam, cap.x, cap.y);
    selectedTile = cap;
    refreshInspector();
    sound.playClick();
  }
});

document.getElementById('tile-inspector')!.addEventListener('click', (e) => {
  const btn = (e.target as HTMLElement).closest<HTMLButtonElement>('button[data-inspector-action]');
  if (!btn) return;
  const action = btn.dataset.inspectorAction;
  if (action === 'district-manage') {
    const did = Number(btn.dataset.districtId);
    if (Number.isFinite(did) && did > 0) {
      state.selectActiveDistrict(did);
      selectTool('paint_district');
      hud.syncDistrictBrush(state);
      hud.announce('District brush ready: paint to extend it, or edit its settings.');
      sound.playClick();
    }
    return;
  }
  if (action === 'open-coaster-designer') {
    const wrap = btn.closest<HTMLElement>('[data-tile-x]');
    const tx = wrap ? Number(wrap.dataset.tileX) : selectedTile?.x;
    const ty = wrap ? Number(wrap.dataset.tileY) : selectedTile?.y;
    coasterDesigner.open(
      tx !== undefined && ty !== undefined && Number.isFinite(tx) && Number.isFinite(ty) ? { x: tx, y: ty } : null
    );
    sound.playClick();
    return;
  }
  if (action === 'open-theme-park-minigame') {
    themeParkStudio.open();
    sound.playClick();
    return;
  }
  if (action === 'new-tour-bus-line') {
    openLineBuilder({ mode: 'tour_bus', editLineId: null });
    sound.playClick();
    return;
  }
  if (action === 'manage-aerial-line') {
    if (btn.dataset.lineId) modals.openAerialLine(btn.dataset.lineId);
    sound.playClick();
    return;
  }
  if (action === 'route-query') {
    setRouteQuery(!routeQueryActive);
    hud.announce(routeQueryActive ? 'Route Query overlay enabled' : 'Route Query overlay hidden');
    sound.playClick();
    return;
  }
  if (action === 'curate-here') {
    const wrap = btn.closest<HTMLElement>('[data-tile-x]');
    const tx = wrap ? Number(wrap.dataset.tileX) : selectedTile?.x;
    const ty = wrap ? Number(wrap.dataset.tileY) : selectedTile?.y;
    if (tx !== undefined && ty !== undefined && Number.isFinite(tx) && Number.isFinite(ty)) {
      const chosen = state.getChosenCiv();
      const arch = chosen.archaeology;
      const anchor = state.tiles[ty]?.[tx];
      const ax = anchor?.multiTileOrigin?.x ?? tx;
      const ay = anchor?.multiTileOrigin?.y ?? ty;
      const unslotted = (arch?.artifacts ?? []).filter((a) => !a.slottedAt);
      const slottedHere = (arch?.artifacts ?? []).filter(
        (a) => a.slottedAt && a.slottedAt.x === ax && a.slottedAt.y === ay
      );
      const preferredTheme = slottedHere[0]?.theme;
      const pick =
        (preferredTheme ? unslotted.find((a) => a.theme === preferredTheme) : undefined) ??
        unslotted[0];
      if (pick && state.slotArtifact(chosen.id, pick.id, ax, ay)) {
        hasUnsavedChanges = true;
        hud.updateMetrics(state, true);
        refreshInspector();
        hud.announce(`Exhibited ${pick.name} at (${ax}, ${ay})`);
        sound.playBlessing();
      }
    }
    return;
  }
  if (action === 'quick-muster') {
    const wrap = btn.closest<HTMLElement>('[data-tile-x]');
    const tx = wrap ? Number(wrap.dataset.tileX) : selectedTile?.x;
    const ty = wrap ? Number(wrap.dataset.tileY) : selectedTile?.y;
    if (tx !== undefined && ty !== undefined && Number.isFinite(tx) && Number.isFinite(ty)) {
      const res = state.applyToolToTiles('civ_muster', [{ x: tx, y: ty }]);
      if (res.appliedCount > 0) hasUnsavedChanges = true;
      hud.updateMetrics(state, true);
      refreshInspector();
      if (res.appliedCount > 0) {
        hud.announce(`Mustered ${MUSTER_ROLE_DEFS[state.activeMusterRole].label} at (${tx}, ${ty})`);
        sound.playBlessing();
      } else if (res.reason) {
        state.addChronicle(res.reason, 'warn');
        hud.updateMetrics(state, true);
        hud.announceFailure(res.reason);
        sound.playAlert();
      }
    }
    return;
  }
  if (action === 'reverse-oneway') {
    const wrap = btn.closest<HTMLElement>('[data-tile-x]');
    const tx = wrap ? Number(wrap.dataset.tileX) : selectedTile?.x;
    const ty = wrap ? Number(wrap.dataset.tileY) : selectedTile?.y;
    if (tx !== undefined && ty !== undefined && state.reverseOneWayAt(tx, ty)) {
      hasUnsavedChanges = true;
      hud.updateMetrics(state, true);
      refreshInspector();
      hud.announce(`Reversed lane direction at (${tx}, ${ty})`);
      sound.playClick();
    }
    return;
  }
  if (action === 'upgrade-service') {
    const wrap = btn.closest<HTMLElement>('[data-tile-x]');
    const tx = wrap ? Number(wrap.dataset.tileX) : selectedTile?.x;
    const ty = wrap ? Number(wrap.dataset.tileY) : selectedTile?.y;
    if (tx === undefined || ty === undefined) return;
    const res = state.upgradeServiceBuilding(tx, ty);
    if (res.ok) {
      hasUnsavedChanges = true;
      hud.updateMetrics(state, true);
      refreshInspector();
      hud.announce(`Upgraded to level ${res.level} for ${res.cost} gold`);
      sound.playClick();
    } else {
      hud.announce(res.reason);
    }
    return;
  }
  if (action === 'upgrade-transit-station') {
    const wrap = btn.closest<HTMLElement>('[data-tile-x]');
    const tx = wrap ? Number(wrap.dataset.tileX) : selectedTile?.x;
    const ty = wrap ? Number(wrap.dataset.tileY) : selectedTile?.y;
    if (tx === undefined || ty === undefined) return;
    const res = state.upgradeTransitBuilding(tx, ty);
    if (res.ok) {
      hasUnsavedChanges = true;
      hud.updateMetrics(state, true);
      refreshInspector();
      hud.announce(`Upgraded transit hub to Level ${res.level} for ${res.cost} gold`);
      sound.playBlessing();
    } else {
      hud.announce(res.reason);
      sound.playAlert();
    }
    return;
  }
  if (action === 'upgrade-corridor') {
    const wrap = btn.closest<HTMLElement>('[data-tile-x]');
    const tx = wrap ? Number(wrap.dataset.tileX) : selectedTile?.x;
    const ty = wrap ? Number(wrap.dataset.tileY) : selectedTile?.y;
    if (tx === undefined || ty === undefined) return;
    const kindAttr = btn.dataset.corridorKind;
    const preferredKind =
      kindAttr === 'road' || kindAttr === 'rail_track' || kindAttr === 'el_rail' || kindAttr === 'subway'
        ? kindAttr
        : undefined;
    const res = state.upgradeCorridorCapacity(tx, ty, preferredKind);
    if (res.ok) {
      hasUnsavedChanges = true;
      hud.updateMetrics(state, true);
      refreshInspector();
      hud.announce(`Upgraded corridor to Level ${res.level} for ${res.cost} gold`);
      sound.playClick();
    } else {
      hud.announce(res.reason);
      sound.playAlert();
    }
    return;
  }
  if (action === 'upgrade-corridor-segment') {
    const wrap = btn.closest<HTMLElement>('[data-tile-x]');
    const tx = wrap ? Number(wrap.dataset.tileX) : selectedTile?.x;
    const ty = wrap ? Number(wrap.dataset.tileY) : selectedTile?.y;
    const kindAttr = btn.dataset.corridorKind;
    if (
      tx === undefined ||
      ty === undefined ||
      (kindAttr !== 'rail_track' && kindAttr !== 'el_rail' && kindAttr !== 'subway')
    ) {
      return;
    }
    const res = state.upgradeCorridorSegment(tx, ty, kindAttr);
    if (res.ok) {
      hasUnsavedChanges = true;
      hud.updateMetrics(state, true);
      refreshInspector();
      hud.announce(`Upgraded ${res.tiles} corridor tiles for ${res.cost} gold`);
      sound.playClick();
    } else {
      hud.announce(res.reason);
      sound.playAlert();
    }
    return;
  }
  if (action === 'set-toll') {
    const wrap = btn.closest<HTMLElement>('[data-tile-x]');
    const tx = wrap ? Number(wrap.dataset.tileX) : selectedTile?.x;
    const ty = wrap ? Number(wrap.dataset.tileY) : selectedTile?.y;
    const fee = Number(btn.dataset.tollFee) as 1 | 2 | 4;
    if (tx !== undefined && ty !== undefined && (fee === 1 || fee === 2 || fee === 4) && state.setTollFee(tx, ty, fee)) {
      hasUnsavedChanges = true;
      hud.updateMetrics(state, true);
      refreshInspector();
      hud.announce(`Toll fee set to ${fee} gold`);
      sound.playClick();
    }
    return;
  }
  if (action === 'follow-unit') {
    const wrap = btn.closest<HTMLElement>('[data-tile-x]');
    const tx = wrap ? Number(wrap.dataset.tileX) : selectedTile?.x;
    const ty = wrap ? Number(wrap.dataset.tileY) : selectedTile?.y;
    if (tx !== undefined && ty !== undefined) {
      toggleFollowCam({ x: tx, y: ty });
    }
    return;
  }
  if (action === 'cemetery-transfer') {
    const wrap = btn.closest<HTMLElement>('[data-tile-x]');
    const tx = wrap ? Number(wrap.dataset.tileX) : selectedTile?.x;
    const ty = wrap ? Number(wrap.dataset.tileY) : selectedTile?.y;
    if (tx !== undefined && ty !== undefined && Number.isFinite(tx) && Number.isFinite(ty)) {
      const res = state.toggleCemeteryTransfer(tx, ty);
      if (res.ok) hasUnsavedChanges = true;
      hud.updateMetrics(state, true);
      refreshInspector();
      if (res.ok) {
        hud.announce(res.message);
        sound.playClick();
      } else {
        hud.announceFailure(res.message);
      }
    }
    return;
  }
  if (action === 'cemetery-consecrate') {
    const wrap = btn.closest<HTMLElement>('[data-tile-x]');
    const tx = wrap ? Number(wrap.dataset.tileX) : selectedTile?.x;
    const ty = wrap ? Number(wrap.dataset.tileY) : selectedTile?.y;
    if (tx !== undefined && ty !== undefined && Number.isFinite(tx) && Number.isFinite(ty)) {
      const res = state.consecrateCemeteryMemorial(tx, ty);
      if (res.ok) {
        hasUnsavedChanges = true;
        hud.syncHistoryButtons(state);
        sound.playBlessing();
        hud.announce(res.message);
      } else {
        hud.announceFailure(res.message);
      }
      hud.updateMetrics(state, true);
      refreshInspector();
    }
    return;
  }
  if (action === 'ruins-dig') {
    const wrap = btn.closest<HTMLElement>('[data-tile-x]');
    const tx = wrap ? Number(wrap.dataset.tileX) : selectedTile?.x;
    const ty = wrap ? Number(wrap.dataset.tileY) : selectedTile?.y;
    if (tx !== undefined && ty !== undefined && Number.isFinite(tx) && Number.isFinite(ty)) {
      const res = state.fundRuinsDig(tx, ty);
      if (res.ok) {
        hasUnsavedChanges = true;
        hud.syncHistoryButtons(state);
        sound.playBlessing();
      }
      hud.updateMetrics(state, true);
      refreshInspector();
      hud.announce(res.message);
    }
    return;
  }
  if (action === 'ruins-preserve') {
    const wrap = btn.closest<HTMLElement>('[data-tile-x]');
    const tx = wrap ? Number(wrap.dataset.tileX) : selectedTile?.x;
    const ty = wrap ? Number(wrap.dataset.tileY) : selectedTile?.y;
    if (tx !== undefined && ty !== undefined && Number.isFinite(tx) && Number.isFinite(ty)) {
      const res = state.preserveArchaeologicalPark(tx, ty);
      if (res.ok) {
        hasUnsavedChanges = true;
        hud.syncHistoryButtons(state);
        sound.playBlessing();
      }
      hud.updateMetrics(state, true);
      refreshInspector();
      hud.announce(res.message);
    }
    return;
  }
  if (action === 'toggle-historic') {
    const wrap = btn.closest<HTMLElement>('[data-tile-x]');
    const tx = wrap ? Number(wrap.dataset.tileX) : selectedTile?.x;
    const ty = wrap ? Number(wrap.dataset.tileY) : selectedTile?.y;
    if (tx !== undefined && ty !== undefined && Number.isFinite(tx) && Number.isFinite(ty)) {
      const nextVal = state.toggleTileHistoric(tx, ty);
      if (nextVal !== null) {
        hasUnsavedChanges = true;
        hud.syncHistoryButtons(state);
        hud.updateMetrics(state, true);
        refreshInspector();
        hud.announce(
          nextVal
            ? 'Designated Historic Landmark (+6 Land Value, protected from redevelopment)'
            : 'Removed Historic Landmark lock'
        );
        sound.playBlessing();
      }
    }
  }
});

// Delegated Chronicle Ledger jump-to-site inside #chronicle-popover
document.getElementById('chronicle-history-list')!.addEventListener('click', (e) => {
  const btn = (e.target as HTMLElement).closest<HTMLButtonElement>('button[data-chronicle-x]');
  if (!btn) return;
  const x = Number(btn.dataset.chronicleX);
  const y = Number(btn.dataset.chronicleY);
  if (!Number.isFinite(x) || !Number.isFinite(y)) return;
  centerCameraOnTile(cam, x, y);
  selectedTile = { x, y };
  refreshInspector();
  const pop = document.getElementById('chronicle-popover');
  if (pop) void closeTopLayer(pop);
  sound.playClick();
});

// Delegated clickable City Pulse citizen feed jump-to-tile inside #citizen-pulse-popover
document.getElementById('citizen-pulse-body')?.addEventListener('click', (e) => {
  const btn = (e.target as HTMLElement).closest<HTMLButtonElement>('button[data-focus-x]');
  if (!btn) return;
  const x = Number(btn.dataset.focusX);
  const y = Number(btn.dataset.focusY);
  if (!Number.isFinite(x) || !Number.isFinite(y)) return;
  centerCameraOnTile(cam, x, y);
  selectedTile = { x, y };
  refreshInspector();
  const pop = document.getElementById('citizen-pulse-popover');
  if (pop) void closeTopLayer(pop);
  sound.playClick();
});

let tickerPausedState = false;
document.getElementById('ticker-pause')?.addEventListener('click', () => {
  tickerPausedState = !tickerPausedState;
  hud.setTickerPaused(tickerPausedState);
  sound.playClick();
});
document.getElementById('ticker-prev')?.addEventListener('click', () => {
  hud.stepHeadline(state, -1);
  sound.playClick();
});
document.getElementById('ticker-next')?.addEventListener('click', () => {
  hud.stepHeadline(state, 1);
  sound.playClick();
});
document.getElementById('ticker-track')?.addEventListener('click', (e) => {
  const btn = (e.target as HTMLElement).closest<HTMLButtonElement>('button[data-headline-idx]');
  if (!btn) return;
  const fx = btn.dataset.focusX;
  const fy = btn.dataset.focusY;
  if (fx && fy) {
    const x = Number(fx);
    const y = Number(fy);
    centerCameraOnTile(cam, x, y);
    selectedTile = { x, y };
    refreshInspector();
  }
  const act = btn.dataset.actionKind;
  if (act === 'route_query') {
    setRouteQuery(true);
  } else if (act === 'city_hall') {
    modals.openCityHall();
  } else if (act === 'petition') {
    modals.openOracles();
  } else if (act === 'peace') {
    modals.openPeaceOffer();
  }
  sound.playClick();
});

document.getElementById('ticker-msg-btn')!.addEventListener('click', (e) => {
  const el = e.currentTarget as HTMLButtonElement;
  const fx = el.dataset.focusX;
  const fy = el.dataset.focusY;
  if (fx && fy) {
    const x = Number(fx);
    const y = Number(fy);
    centerCameraOnTile(cam, x, y);
    selectedTile = { x, y };
    refreshInspector();
  }
});

const blurIfPointerClick = (e: MouseEvent): void => {
  // Pointer clicks (detail > 0) release focus back to the map so WASD / Q / E / Space stay live;
  // keyboard activation (Enter / Space -> detail === 0) preserves toolbar focus.
  if (e.detail > 0) (e.currentTarget as HTMLElement | null)?.blur();
};
document.getElementById('btn-rot-left')!.addEventListener('click', (e) => {
  rotateCamera(-1);
  blurIfPointerClick(e);
});
document.getElementById('compass-readout')?.addEventListener('click', (e) => {
  resetCameraNorth();
  blurIfPointerClick(e);
});
document.getElementById('btn-rot-right')!.addEventListener('click', (e) => {
  rotateCamera(1);
  blurIfPointerClick(e);
});
document.getElementById('btn-grid-mode')!.addEventListener('click', (e) => {
  cycleSurveyGrid();
  blurIfPointerClick(e);
});

document.getElementById('btn-zoom-in')!.addEventListener('click', (e) => {
  flight = null;
  zoomAtScreenPoint(cam, cam.zoom * 1.2, viewportW / 2, viewportH / 2, viewportW, viewportH);
  blurIfPointerClick(e);
});
document.getElementById('btn-zoom-out')!.addEventListener('click', (e) => {
  flight = null;
  zoomAtScreenPoint(cam, cam.zoom / 1.2, viewportW / 2, viewportH / 2, viewportW, viewportH);
  blurIfPointerClick(e);
});
document.getElementById('btn-recenter')!.addEventListener('click', (e) => {
  flight = null;
  rotTween.cancel();
  const cap = state.getChosenCiv().capital ?? { x: MAP_SIZE / 2, y: MAP_SIZE / 2 };
  centerCameraOnTile(cam, cap.x, cap.y);
  cam.zoom = 1.38;
  blurIfPointerClick(e);
});

// Canvas Pointer Interaction
// Right-click while a build drag (or box-select) is in progress cancels it instead of committing. Browsers report a
// chorded right button as `contextmenu` (not a second pointerdown), so this is the reliable place to catch it.
function cancelDragOnRightClick(): boolean {
  if (!isPlacingDrag && !isBoxSelecting && curvePendingStart === null) return false;
  cancelPointerGestures(false);
  hud.announce('Cancelled');
  return true;
}
canvas.addEventListener('contextmenu', (e) => {
  e.preventDefault();
  cancelDragOnRightClick();
});

function getCanvasCoords(e: PointerEvent | WheelEvent): { sx: number; sy: number } {
  const rect = canvas.getBoundingClientRect();
  return { sx: e.clientX - rect.left, sy: e.clientY - rect.top };
}

// [feat-district-identity] Click a district's floating name to rename it. Goes through the same
// `state.renameDistrict` as the District panel and City Hall, so the name is validated and saved the same way.
canvas.addEventListener(
  'pointerdown',
  (e) => {
    const labels = renderer3d?.districtLabels;
    // the underground view does not redraw the 3D labels, so the last drawn ones must not stay clickable
    if (e.button !== 0 || photoMode || viewLayer !== 'surface' || !labels || spacePan.held) return;
    // [review-fix] U1: with Zones, Roads, a stamp or a blueprint capture armed the click belongs to that tool, not the label
    if (activeTool !== 'inspect' || blueprintsActive() || activeThemeParkStamp || activeCustomCoasterStamp || lineBuilderSession) return;
    const { sx, sy } = getCanvasCoords(e);
    const id = labels.pick(sx, sy);
    if (id === null) return;
    const district = state.districts.find((d) => d.id === id);
    if (!district) return;
    e.stopImmediatePropagation();
    e.preventDefault();
    state.selectActiveDistrict(id);
    const rect = canvas.getBoundingClientRect();
    const box = labels.labelRect(id);
    openDistrictRename({
      x: rect.left + (box?.cx ?? sx),
      y: rect.top + (box?.cy ?? sy),
      width: Math.max(170, box?.w ?? 170),
      initial: district.name,
      onCommit: (name) => {
        if (!state.renameDistrict(id, name)) return false;
        hasUnsavedChanges = true;
        hud.syncDistrictBrush(state);
        hud.announce('District renamed.');
        sound.playClick();
        return true;
      },
    });
  },
  { capture: true }
);
// [/feat-district-identity]

canvas.addEventListener('pointerdown', (e) => {
  flight = null;
  // [feat-blueprints]
  if (e.button === 2 && blueprintsActive()) {
    cancelBlueprintModes(false);
    return;
  }
  // [/feat-blueprints]
  if (e.button === 2 && activeCustomCoasterStamp) {
    cancelCustomCoasterStamp(false);
    return;
  }
  if (e.button === 2 && activeThemeParkStamp) {
    cancelThemeParkStamp(false);
    return;
  }
  if (e.button === 2 && cancelDragOnRightClick()) return;
  const { sx, sy } = getCanvasCoords(e);
  const picked = pickTileAtScreen(sx, sy);
  const onMap = inBounds(picked.tx, picked.ty);

  // [feat-blueprints]
  if (e.button === 0 && onMap && blueprintCapture && !photoMode && !spacePan.held) {
    hoverTile = { x: picked.tx, y: picked.ty };
    blueprintCapture.anchor = { ...hoverTile };
    blueprintCapture.end = { ...hoverTile };
    blueprintCapture.dragging = true;
    canvas.setPointerCapture(e.pointerId);
    updatePreview();
    return;
  }
  if (e.button === 0 && onMap && activeBlueprintStamp && !photoMode && !spacePan.held) {
    hoverTile = { x: picked.tx, y: picked.ty };
    commitBlueprintStamp();
    return;
  }
  // [/feat-blueprints]
  if (e.button === 0 && onMap && activeCustomCoasterStamp && !photoMode && !spacePan.held) {
    const stamp = activeCustomCoasterStamp;
    const ox = picked.tx - 2;
    const oy = picked.ty - 2;
    const res = state.buildCustomCoasterAt(state.chosenCivId, stamp.design, ox, oy, stamp.rot);
    if (!res.ok) {
      hud.announceFailure(res.reason ?? 'Cannot build Custom Roller Coaster here.');
      sound.playAlert();
      return;
    }
    activeCustomCoasterStamp = null;
    hasUnsavedChanges = true;
    pendingInteractiveCommit = true;
    if (res.origin) selectedTile = { ...res.origin };
    hud.syncToolSelection(activeTool, state);
    canvas.style.cursor = toolCursor();
    hud.updateMetrics(state, true);
    refreshInspector();
    refreshCityHallIfOpen();
    updatePreview();
    sound.playBlessing();
    const msg = `🎢 Built Custom 3D Coaster "${stamp.design.name}"!`;
    hud.announce(msg);
    hud.showToast(msg, 3600);
    return;
  }

  if (e.button === 0 && onMap && activeThemeParkStamp && !photoMode && !spacePan.held) {
    const stamp = activeThemeParkStamp;
    const ox = picked.tx - Math.floor(stamp.plan.width / 2);
    const oy = picked.ty - Math.floor(stamp.plan.height / 2);
    const res = state.buildThemeParkBlueprintAt(state.chosenCivId, stamp.design, ox, oy, stamp.rot, {
      connectRoad: true,
    });
    if (!res.ok) {
      hud.announceFailure(res.reason ?? 'Cannot build Mini-Park Blueprint here.');
      sound.playAlert();
      return;
    }
    activeThemeParkStamp = null;
    hasUnsavedChanges = true;
    pendingInteractiveCommit = true;
    if (res.focusTile) {
      selectedTile = { ...res.focusTile };
    }
    hud.syncToolSelection(activeTool, state);
    canvas.style.cursor = toolCursor();
    hud.updateMetrics(state, true);
    refreshInspector();
    refreshCityHallIfOpen();
    updatePreview();
    requestAnimationFrame(() => {
      const el = document.activeElement as HTMLElement | null;
      if (el && el !== document.body && el !== canvas) el.blur();
    });
    sound.playBlessing();
    const roadNote = res.roadConnectedTiles > 0 ? ' + street link' : '';
    const msg = `🎢 Built Mini-Park Blueprint (${res.placedCount} structures${roadNote})!`;
    hud.announce(msg);
    hud.showToast(msg, 3600);
    return;
  }

  // Photo Mode hides the banner and every ghost preview, so a left drag frames the shot instead of building blind
  // with whatever tool was armed before it.
  if (
    e.button === 1 ||
    e.button === 2 ||
    (e.button === 0 && (activeTool === 'pan' || photoMode || spacePan.held))
  ) {
    if (isPlacingDrag || isBoxSelecting) cancelPointerGestures(false);
    isPanning = true;
    spacePan.notePan(); // a Space-held drag: releasing Space must not pause
    // Pan deltas apply in the final heading: snap any rotation swing there so the drag matches the picture.
    rotTween.cancel();
    panButton = e.button;
    panStartClientX = e.clientX;
    panStartClientY = e.clientY;
    panLastX = e.clientX;
    panLastY = e.clientY;
    canvas.style.cursor = 'grabbing';
    canvas.setPointerCapture(e.pointerId);
    return;
  }

  const isCorridorTool =
    activeTool === 'civ_road' ||
    activeTool === 'civ_rail' ||
    activeTool === 'civ_highway' ||
    activeTool === 'civ_el_rail' ||
    activeTool === 'civ_hsr' ||
    activeTool === 'civ_subway' ||
    activeTool === 'civ_canal';

  if (e.button === 0 && (activeTool === 'command_units' || (e.shiftKey && !isCorridorTool))) {
    isBoxSelecting = true;
    selectionScreenRect = { x0: sx, y0: sy, x1: sx, y1: sy };
    canvas.setPointerCapture(e.pointerId);
    return;
  }

  if (e.button === 0 && activeTool === 'inspect' && !lineBuilderSession && (tryFollowDynamicAt(sx, sy) || tryFollowSimUnitAt(sx, sy))) return;

  if (e.button === 0 && onMap && lineBuilderSession) {
    const s = lineBuilderSession;
    const hit = findBuilderStationNear({ x: picked.tx, y: picked.ty }, s.candidateStations);
    if (!hit) {
      hud.announce(`Click a highlighted ${s.mode === 'metro' ? 'Subway' : s.mode.toUpperCase()} station to add it to ${s.name}.`, true);
      sound.playClick();
      return;
    }
    const existingIdx = s.stops.findIndex((st) => st.x === hit.x && st.y === hit.y);
    if (existingIdx === 0 && s.stops.length >= 3) {
      s.loop = !s.loop;
      refreshLineBuilderPreview();
      hud.announce(s.loop ? `Closed ${s.name} into a 🔄 Circle Loop!` : `Switched ${s.name} to End-to-End.`, true);
      sound.playPlace(1);
      return;
    }
    if (existingIdx >= 0) {
      s.stops.splice(existingIdx, 1);
      if (s.stops.length < 3) s.loop = false;
      refreshLineBuilderPreview();
      sound.playClick();
      return;
    }
    s.stops.push({ x: hit.x, y: hit.y });
    refreshLineBuilderPreview();
    sound.playPlace(1);
    return;
  }

  if (e.button === 0 && onMap) {
    hoverTile = { x: picked.tx, y: picked.ty };
    selectedTile = { x: picked.tx, y: picked.ty };
    refreshInspector();
    if (activeTool === 'inspect') {
      openBuildingInspect(picked.tx, picked.ty);
      dockTabs?.select('inspect');
    } else closeBuildingInspect();

    if (activeTool === 'inspect') {
      const unitNear = state.selectCombatUnitNear(picked.tx + 0.5, picked.ty + 0.5, 1.4);
      selectedUnitIds.clear();
      if (unitNear !== null) {
        selectedUnitIds.add(unitNear);
      }
      hud.setSelectedSquadCount(selectedUnitIds.size, state);
      sound.playClick();
      return;
    }

    isPlacingDrag = true;
    dragFlipBend = false;
    dragStraightLock = isCorridorTool && e.shiftKey;
    dragBlockGrid = activeTool === 'civ_road' && e.altKey;
    dragStartTile = { x: picked.tx, y: picked.ty };
    updatePreview();
    canvas.setPointerCapture(e.pointerId);
  }
});

let districtLabelHoverActive = false; // [review-fix] X
canvas.addEventListener('pointermove', (e) => {
  if (isBoxSelecting && selectionScreenRect) {
    const { sx, sy } = getCanvasCoords(e);
    selectionScreenRect.x1 = sx;
    selectionScreenRect.y1 = sy;
    return;
  }

  if (isPanning) {
    const dx = e.clientX - panLastX;
    const dy = e.clientY - panLastY;
    panLastX = e.clientX;
    panLastY = e.clientY;
    cam.x -= dx / cam.zoom;
    cam.y -= dy / cam.zoom;
    return;
  }

  const { sx, sy } = getCanvasCoords(e);
  // [review-fix] X: over a district's floating name with the Inspect tool the cursor is a pointer ("Click to rename")
  {
    const overLabel =
      activeTool === 'inspect' &&
      !photoMode &&
      viewLayer === 'surface' &&
      !spacePan.held &&
      !blueprintsActive() &&
      !activeThemeParkStamp &&
      !activeCustomCoasterStamp &&
      !lineBuilderSession &&
      renderer3d !== null &&
      renderer3d.districtLabels.pick(sx, sy) !== null;
    if (overLabel) {
      canvas.style.cursor = 'pointer';
      canvas.title = 'Click to rename';
      districtLabelHoverActive = true;
    } else if (districtLabelHoverActive) {
      districtLabelHoverActive = false;
      canvas.style.cursor = toolCursor();
      canvas.removeAttribute('title');
    }
  }
  const picked = pickTileAtScreen(sx, sy);
  if (inBounds(picked.tx, picked.ty)) {
    hoverTile = { x: picked.tx, y: picked.ty };
    if (isPlacingDrag) {
      dragStraightLock =
        (activeTool === 'civ_road' || activeTool === 'civ_rail' || activeTool === 'civ_highway' || activeTool === 'civ_el_rail' || activeTool === 'civ_hsr' || activeTool === 'civ_subway' || activeTool === 'civ_canal') &&
        e.shiftKey;
      dragBlockGrid = activeTool === 'civ_road' && e.altKey;
    } else if (!selectedTile) {
      hud.updateInspector(state.tiles[picked.ty][picked.tx], state, routeQueryActive);
    }
    updatePreview();
  } else {
    hoverTile = null;
    if (!isPlacingDrag) previewTiles = [];
  }
});

function finishPointerInteraction(e: PointerEvent): void {
  // [feat-blueprints]
  if (blueprintCapture?.dragging) {
    blueprintCapture.dragging = false;
    if (canvas.hasPointerCapture(e.pointerId)) canvas.releasePointerCapture(e.pointerId);
    finishBlueprintCapture();
    return;
  }
  // [/feat-blueprints]
  if (isBoxSelecting && selectionScreenRect) {
    isBoxSelecting = false;
    const { x0, y0, x1, y1 } = selectionScreenRect;
    selectionScreenRect = null;
    if (canvas.hasPointerCapture(e.pointerId)) canvas.releasePointerCapture(e.pointerId);

    const distPx = Math.hypot(x1 - x0, y1 - y0);
    if (!e.shiftKey) {
      selectedUnitIds.clear();
    }
    if (distPx < 6) {
      const picked = pickTileAtScreen(x1, y1);
      if (inBounds(picked.tx, picked.ty)) {
        selectedTile = { x: picked.tx, y: picked.ty };
        refreshInspector();
        const uid = state.selectCombatUnitNear(picked.tx + 0.5, picked.ty + 0.5, 1.8);
        if (uid !== null) {
          if (e.shiftKey && selectedUnitIds.has(uid)) selectedUnitIds.delete(uid);
          else selectedUnitIds.add(uid);
        }
      }
    } else {
      const rx0 = Math.min(x0, x1);
      const rx1 = Math.max(x0, x1);
      const ry0 = Math.min(y0, y1);
      const ry1 = Math.max(y0, y1);
      const use3DRenderer = renderer3d !== null && viewLayer === 'surface';
      const mesh3d = use3DRenderer ? getTerrainMeshCache() : null;
      if (renderer3d && mesh3d) {
        mesh3d.rebuildIfNeeded(state.tiles, state.renderDirtyVersion);
        const drawnMs = rotTween.drawnMs;
        const swinging = rotTween.active(drawnMs);
        tweenedCamera(
          renderer3d.camera,
          cam,
          viewportW,
          viewportH,
          swinging ? rotTween.yawAt(drawnMs) : 0,
          swinging ? rotTween.offsetAt(drawnMs) : undefined
        );
      }
      for (const u of state.units) {
        if (u.hp <= 0 || u.civId !== state.chosenCivId || !isCombatUnitRole(u.role)) continue;
        const tx = Math.max(0, Math.min(MAP_SIZE - 1, Math.floor(u.x)));
        const ty = Math.max(0, Math.min(MAP_SIZE - 1, Math.floor(u.y)));
        const tile = state.tiles[ty]?.[tx];
        let uScreenX: number;
        let uScreenY: number;
        if (renderer3d && mesh3d) {
          let unitY: number;
          if (u.role === 'warship') {
            unitY = WATER_Y;
          } else if (u.role === 'airship') {
            unitY = groundHeightAt(mesh3d, state.tiles, u.x, u.y) + 1.45;
          } else if (u.role === 'dragon') {
            unitY = terrainSurfaceHeightAt(mesh3d, state.tiles, u.x, u.y) + 0.95;
          } else if (
            tile &&
            (tile.structure === 'bridge' ||
              tile.structure === 'drawbridge' ||
              tile.structure === 'highway_ramp' ||
              tile.structure === 'highway_interchange' ||
              tile.elevatedDeck)
          ) {
            unitY = getRoadDeckHeightAt(mesh3d, state.tiles, u.x, u.y, 'auto') + 0.05;
          } else {
            const baseY = terrainSurfaceHeightAt(mesh3d, state.tiles, u.x, u.y);
            const garLift =
              tile && isUnitGarrisoned(state.tiles, u)
                ? tile.structure === 'citadel'
                  ? 0.45
                  : tile.structure === 'watchtower'
                    ? 0.42
                    : tile.structure === 'sea_fort'
                      ? 0.36
                      : 0.28
                : 0;
            unitY = baseY + garLift + 0.05;
          }
          unitProjVec.set(u.x, unitY, u.y);
          const sp = worldToScreen(renderer3d.camera, unitProjVec, viewportW, viewportH);
          uScreenX = sp.x;
          uScreenY = sp.y;
        } else {
          const elev = tile?.elevation ?? 0;
          const sp = tileToScreenElevated(u.x - 0.5, u.y - 0.5, elev, cam, viewportW, viewportH);
          uScreenX = sp.x;
          uScreenY = sp.y + (TILE_H * cam.zoom) / 2 - 4 * cam.zoom;
        }
        if (uScreenX >= rx0 && uScreenX <= rx1 && uScreenY >= ry0 && uScreenY <= ry1) {
          selectedUnitIds.add(u.id);
        }
      }
    }
    hud.setSelectedSquadCount(selectedUnitIds.size, state);
    if (selectedUnitIds.size > 0) {
      hud.announce(`Selected ${selectedUnitIds.size} combat regiment(s). Right-click map to issue orders.`);
    }
    sound.playClick();
    return;
  }

  if (isPanning) {
    isPanning = false;
    const dragDist = Math.hypot(e.clientX - panStartClientX, e.clientY - panStartClientY);
    canvas.style.cursor = toolCursor();
    if (canvas.hasPointerCapture(e.pointerId)) canvas.releasePointerCapture(e.pointerId);

    if (e.type === 'pointerup' && panButton === 2 && dragDist <= 6) {
      if (state.draftPlan.active) {
        const { sx, sy } = getCanvasCoords(e);
        const picked = pickTileAtScreen(sx, sy);
        if (inBounds(picked.tx, picked.ty)) {
          const removed = removeDraftAt(state.draftPlan, { x: picked.tx, y: picked.ty });
          if (removed > 0) {
            hasUnsavedChanges = true;
            syncDraftPlanUI();
            hud.announce(`Removed ${removed} staged ghost tile(s) at (${picked.tx}, ${picked.ty}).`);
            sound.playClick();
            panButton = 0;
            return;
          }
        }
      }
      pruneSelectedUnits();
      if (selectedUnitIds.size > 0) {
        const { sx, sy } = getCanvasCoords(e);
        const picked = pickTileAtScreen(sx, sy);
        if (inBounds(picked.tx, picked.ty)) {
          const res = state.issueTacticalOrder([...selectedUnitIds], { x: picked.tx, y: picked.ty }, 'auto');
          if (res.orderedCount > 0) {
            hasUnsavedChanges = true;
            hud.updateMetrics(state, true);
            hud.announce(res.label);
            if (res.orderKind === 'attack_unit' || res.orderKind === 'attack_tile') {
              sound.playThunder();
            } else {
              sound.playBlessing();
            }
          }
        }
      }
    }
    panButton = 0;
    return;
  }

  if (isPlacingDrag) {
    isPlacingDrag = false;
    if (activeTool === 'civ_skybridge') {
      commitSkybridgeClick(e);
      return;
    }
    let planSnap = currentCorridorPlan;
    const startSnap = dragStartTile;
    const endSnap = hoverTile ?? startSnap;
    const coords = previewTiles.length > 0 ? previewTiles : startSnap ? [startSnap] : [];
    const effectiveBlockRing = dragBlockGrid || (forceBlockRing && activeTool === 'civ_road');
    const isCurveActive =
      dragCurveMode &&
      isCurveCapableTool(activeTool) &&
      !dragStraightLock &&
      !effectiveBlockRing;

    const finishCommit = (res: { appliedCount: number; sound: string; reason?: string }) => {
      if (res.appliedCount > 0) {
        hasUnsavedChanges = true;
        pendingInteractiveCommit = true;
        renderer3d?.markInteractiveCommit();
        if (res.sound === 'bulldoze') sound.playBulldoze();
        else if (res.sound === 'blessing') sound.playBlessing();
        else if (res.sound === 'thunder') sound.playThunder();
        else if (res.sound === 'roar') sound.playRoar();
        else sound.playPlace(res.appliedCount);

        if (state.pendingCitySystemsSync) {
          hud.syncHistoryButtons(state);
        } else {
          hud.updateMetrics(state, true);
          refreshInspector();
        }
        if (state.draftPlan.items.length > 0) syncDraftPlanUI();
        if (res.reason) hud.announce(res.reason);
      } else if (res.reason) {
        state.addChronicle(res.reason, 'warn');
        hud.updateMetrics(state, true);
        hud.announceFailure(res.reason);
        sound.playAlert();
      }
    };

    const isOneWayReverseClick =
      activeTool === 'civ_road' &&
      state.activeRoadStyle === 'one_way' &&
      coords.length === 1 &&
      state.tiles[coords[0].y]?.[coords[0].x]?.roadStyle === 'one_way';

    // Optional 2-step click-control-end curve shaping when clicking single tiles in Curve Mode
    if (isCurveActive && !isOneWayReverseClick && startSnap && endSnap) {
      if (curvePendingStart !== null) {
        if (curvePendingControl === null) {
          curvePendingControl = { ...endSnap };
          dragStartTile = null;
          updatePreview();
          hud.announce('Bend point set — click end tile to place curve (Esc cancels)');
          sound.playClick();
          if (canvas.hasPointerCapture(e.pointerId)) canvas.releasePointerCapture(e.pointerId);
          return;
        }
        planSnap = state.planCorridor({
          tool: activeTool,
          mode: 'curve',
          start: curvePendingStart,
          control: curvePendingControl,
          end: endSnap,
          flipBend: dragFlipBend,
          snap: false,
        });
        curvePendingStart = null;
        curvePendingControl = null;
      } else if (startSnap.x === endSnap.x && startSnap.y === endSnap.y) {
        curvePendingStart = { ...startSnap };
        curvePendingControl = null;
        dragStartTile = null;
        updatePreview();
        hud.announce('Curve start set — click bend point, then end tile (Esc cancels)');
        sound.playClick();
        if (canvas.hasPointerCapture(e.pointerId)) canvas.releasePointerCapture(e.pointerId);
        return;
      }
    }

    if (state.draftPlan.active && isDraftableTool(activeTool) && !isOneWayReverseClick) {
      const hasCorridor = Boolean(
        planSnap &&
          (activeTool === 'civ_road' ||
            activeTool === 'civ_rail' ||
            activeTool === 'civ_highway' ||
            activeTool === 'civ_el_rail' ||
            activeTool === 'civ_subway') &&
          (planSnap.bridgeSpans.length > 0 ||
            planSnap.tunnelBores.length > 0 ||
            planSnap.mode === 'diagonal_45' ||
            planSnap.mode === 'highway_2wide' ||
            planSnap.mode === 'curve')
      );
      const targetTiles = planSnap?.coords && planSnap.coords.length > 0 ? planSnap.coords : coords;
      const added = addDraftItem(state.draftPlan, {
        tool: activeTool,
        tiles: targetTiles,
        label: TOOL_DEFS[activeTool].label,
        roadStyle: state.activeRoadStyle,
        bridgeKind: state.activeBridgeKind,
        zoneDensity: state.activeZoneDensity,
        districtId: state.activeDistrictId ?? undefined,
        buildingRot: state.activeDecreeRotationManual ? state.activeDecreeRotation : undefined,
        parkStyle: state.activeParkStyle,
        casinoTheme: state.activeCasinoTheme === 'random' ? undefined : state.activeCasinoTheme,
        ...(hasCorridor && planSnap ? { corridorPlan: toDraftCorridorSpec(planSnap) } : {}),
      });
      if (added) {
        hasUnsavedChanges = true;
        syncDraftPlanUI();
        hud.announce(`Staged "${added.label}" (${added.tiles.length}t) into Master Plan.`);
        sound.playClick();
      } else {
        sound.playClick();
      }
    } else if (isOneWayReverseClick) {
      if (state.reverseOneWayAt(coords[0].x, coords[0].y)) {
        hasUnsavedChanges = true;
        pendingInteractiveCommit = true;
        renderer3d?.markInteractiveCommit();
        hud.updateMetrics(state, true);
        hud.announce('Reversed One-Way street direction');
        sound.playClick();
        refreshInspector();
      }
    } else if (
      planSnap &&
      (activeTool === 'civ_road' ||
        activeTool === 'civ_rail' ||
        activeTool === 'civ_highway' ||
        activeTool === 'civ_el_rail' ||
        activeTool === 'civ_subway') &&
      (planSnap.bridgeSpans.length > 0 ||
        planSnap.tunnelBores.length > 0 ||
        planSnap.mode === 'diagonal_45' ||
        planSnap.mode === 'highway_2wide' ||
        planSnap.mode === 'curve')
    ) {
      const commitTool = activeTool;
      const cancelCommit = (reason: string) => {
        hud.announce(reason);
        sound.playClick();
      };
      const commitWithPrompts = (chosenBridge: BridgeKind, tunnelOk: boolean) => {
        if (planSnap.tunnelBores.length > 0 && !tunnelOk && !state.autoApproveTunnels) {
          modals.openTunnelConfirmDialog(
            planSnap.tunnelBores,
            commitTool === 'civ_rail' ? 'rail' : 'road',
            (autoChk) => {
              if (autoChk) state.setAutoApproveTunnels(true);
              finishCommit(state.applyCorridorPlan(planSnap, { bridgeKind: chosenBridge, approveTunnel: true, tool: commitTool }));
            },
            cancelCommit
          );
          return;
        }
        finishCommit(state.applyCorridorPlan(planSnap, { bridgeKind: chosenBridge, approveTunnel: tunnelOk || state.autoApproveTunnels, tool: commitTool }));
      };

      // A remembered kind is reused only while it can carry every span of this drag; otherwise ask again.
      const civNow = state.getChosenCiv();
      const rememberedFits = planSnap.bridgeSpans.every(
        (span) =>
          !bridgeKindProblem(state.activeBridgeKind, span, {
            era: civNow.era,
            infiniteMana: state.infiniteMana,
            isRail: commitTool === 'civ_rail',
          })
      );
      if (planSnap.bridgeSpans.length > 0 && commitTool !== 'civ_highway' && (!bridgeRemembered || !rememberedFits)) {
        modals.openBridgePickerDialog(
          planSnap.bridgeSpans,
          (bk, remember) => {
            state.setBridgeKind(bk);
            syncBridgeKindToolbar();
            if (remember) bridgeRemembered = true;
            commitWithPrompts(bk, false);
          },
          cancelCommit,
          { isRail: commitTool === 'civ_rail' }
        );
      } else {
        commitWithPrompts(state.activeBridgeKind, false);
      }
    } else {
      finishCommit(
        state.applyToolToTiles(activeTool, coords, {
          undergroundOnly: getActiveUndergroundClearMask(),
          isDrag: Boolean(startSnap && endSnap && (startSnap.x !== endSnap.x || startSnap.y !== endSnap.y)),
        })
      );
    }

    dragStartTile = null;
    dragFlipBend = false;
    dragBlockGrid = false;
    dragStraightLock = false;
    currentCorridorPlan = null;
    updatePreview();
    if (activeTool === 'paint_district' || activeTool === 'erase_district') hud.syncDistrictBrush(state);
    if (canvas.hasPointerCapture(e.pointerId)) canvas.releasePointerCapture(e.pointerId);
  }
}

canvas.addEventListener('pointerup', finishPointerInteraction);
// A cancelled pointer (touch interrupted, system gesture, lost capture) must drop the drag, never build it.
canvas.addEventListener('pointercancel', (e) => {
  if (isPlacingDrag || isBoxSelecting) {
    cancelPointerGestures(false);
    if (canvas.hasPointerCapture(e.pointerId)) canvas.releasePointerCapture(e.pointerId);
    return;
  }
  finishPointerInteraction(e);
});
window.addEventListener('pointerup', (e) => {
  if (e.target !== canvas && (isPlacingDrag || isPanning || isBoxSelecting)) {
    cancelPointerGestures(true);
  }
});

/**
 * Drop an in-progress build drag or squad box-select without committing it (Escape), and with `includePan` a pan
 * too (window blur: the matching pointerup may never arrive). A later pointerup then finds nothing to finish.
 */
function cancelPointerGestures(includePan: boolean): void {
  pendingInteractiveCommit = false;
  isPlacingDrag = false;
  isBoxSelecting = false;
  selectionScreenRect = null;
  dragStartTile = null;
  dragFlipBend = false;
  dragBlockGrid = false;
  dragStraightLock = false;
  curvePendingStart = null;
  curvePendingControl = null;
  currentCorridorPlan = null;
  if (includePan && isPanning) {
    isPanning = false;
    panButton = 0;
    canvas.style.cursor = toolCursor();
  }
  updatePreview();
}
canvas.addEventListener('pointerleave', () => {
  if (!isPlacingDrag && !isPanning && !isBoxSelecting) {
    hoverTile = null;
    updatePreview();
    refreshInspector();
  }
});

canvas.addEventListener(
  'wheel',
  (e) => {
    e.preventDefault();
    flight = null;
    lastWheelAt = performance.now();
    const { sx, sy } = getCanvasCoords(e);
    const factor = e.deltaY < 0 ? 1.12 : 1 / 1.12;
    // Zoom-at-cursor works in the final heading: snap any rotation swing there first, as a drag-pan does, so the
    // point under the cursor stays put.
    rotTween.cancel();
    zoomAtScreenPoint(cam, cam.zoom * factor, sx, sy, viewportW, viewportH);
  },
  { passive: false }
);

// Interactive Minimap Panning
let minimapDragging = false;
function panFromMinimapEvent(e: PointerEvent): void {
  flight = null;
  rotTween.cancel();
  if (followCam.isActive) {
    followCam.stop();
    syncFollowCamUI();
  }
  const rect = minimapCanvas.getBoundingClientRect();
  const nx = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
  const ny = Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height));
  centerCameraOnTile(cam, nx * MAP_SIZE, ny * MAP_SIZE);
}

minimapCanvas.addEventListener('pointerdown', (e) => {
  minimapDragging = true;
  minimapCanvas.setPointerCapture(e.pointerId);
  panFromMinimapEvent(e);
});
minimapCanvas.addEventListener('pointermove', (e) => {
  if (minimapDragging) panFromMinimapEvent(e);
});
function endMinimapDrag(e: PointerEvent): void {
  minimapDragging = false;
  if (minimapCanvas.hasPointerCapture(e.pointerId)) minimapCanvas.releasePointerCapture(e.pointerId);
}
minimapCanvas.addEventListener('pointerup', endMinimapDrag);
// Without this a cancelled touch / pen drag left minimapDragging set, and plain hovering kept moving the camera.
minimapCanvas.addEventListener('pointercancel', endMinimapDrag);

// Keyboard Shortcuts (WASD free for camera!)
window.addEventListener('keydown', (e) => {
  const activeEl = document.activeElement as HTMLElement | null;
  const isTextEntry =
    !!activeEl &&
    (activeEl.tagName === 'TEXTAREA' ||
      activeEl.isContentEditable ||
      (activeEl.tagName === 'INPUT' &&
        !['checkbox', 'radio', 'button', 'range'].includes((activeEl as HTMLInputElement).type.toLowerCase())));
  // Escape with focus on a tool button inside a rail flyout still reaches the game (the flyout closes natively too),
  // or the first Escape after picking a tool would only close the flyout and leave the tool armed.
  // Likewise R rotates the armed building even if focus still sits on a rail-flyout or toolbar button.
  const escapeFromFlyout = e.key === 'Escape' && !!activeEl?.closest('.rail-flyout');
  const rotateBuildingKey =
    !e.shiftKey &&
    !e.altKey &&
    !e.ctrlKey &&
    !e.metaKey &&
    e.key.toUpperCase() === 'R' &&
    canRotateTool(activeTool);
  if (
    modals.isDilemmaActive() ||
    document.querySelector('dialog[open]:not([popover])') ||
    isTextEntry ||
    activeEl?.closest('dialog:not([popover])') ||
    (activeEl?.closest('[popover]:not([popover="manual"])') && !escapeFromFlyout && !rotateBuildingKey)
  ) {
    return;
  }

  if ((e.metaKey || e.ctrlKey) && !e.altKey) {
    const key = e.key.toLowerCase();
    if (key === 'z' && !e.shiftKey) {
      e.preventDefault();
      performUndo();
    } else if ((key === 'z' && e.shiftKey) || key === 'y') {
      e.preventDefault();
      performRedo();
    } else if (key === 's' && !e.shiftKey) {
      // Quicksave into the current saved game (the browser's own "Save page" would be useless here).
      e.preventDefault();
      if (!e.repeat) saveWorld(false);
    }
    return;
  }

  // With focus on a control, keys belong to it: no game shortcuts and no WASD pan.
  const focusOnControl =
    !!activeEl &&
    (activeEl.tagName === 'INPUT' || !!activeEl.closest('button, a[href], summary, select, [role="toolbar"]'));

  // A held toggle key auto-repeats: Space would flip pause on and off, Escape would peel every layer at once.
  if (e.repeat && !keyRepeatAllowed(e.key)) {
    if (e.code === 'Space' && (!activeEl || activeEl === document.body)) e.preventDefault();
    // Still note the key as held (without re-running its one-shot action): blur forgets held keys, and a key held
    // across alt-tab only sends repeats on return. Matters for pan keys whose e.key is not repeatable, such as KeyW
    // on AZERTY ('z') or a Cyrillic layout ('ц'). Space stays out: its held state lives in spacePan, armed by the first keydown only.
    if (e.code !== 'Space' && !focusOnControl) keysPressed.add(e.code);
    return;
  }

  const isCorridorDragActive =
    (isPlacingDrag || curvePendingStart !== null) &&
    (activeTool === 'civ_road' ||
      activeTool === 'civ_rail' ||
      activeTool === 'civ_highway' ||
      activeTool === 'civ_el_rail' ||
      activeTool === 'civ_subway' ||
      activeTool === 'civ_canal');
  if (!focusOnControl && isCorridorDragActive && (e.key === 'Tab' || e.key.toUpperCase() === 'R')) {
    e.preventDefault();
    dragFlipBend = !dragFlipBend;
    updatePreview();
    hud.announce('Flipped corner bend');
    sound.playClick();
    return;
  }
  // [feat-blueprints]
  if (!focusOnControl && handleBlueprintKey(e)) return;
  // [/feat-blueprints]
  if (!focusOnControl && activeCustomCoasterStamp && e.key.toUpperCase() === 'R' && !e.shiftKey && !e.altKey && !e.ctrlKey && !e.metaKey) {
    e.preventDefault();
    rotateCustomCoasterStamp();
    return;
  }
  if (e.key === 'Escape' && activeCustomCoasterStamp) {
    e.preventDefault();
    cancelCustomCoasterStamp(false);
    return;
  }
  if (!focusOnControl && activeThemeParkStamp && e.key.toUpperCase() === 'R' && !e.shiftKey && !e.altKey && !e.ctrlKey && !e.metaKey) {
    e.preventDefault();
    rotateThemeParkStamp();
    return;
  }
  if (e.key === 'Escape' && activeThemeParkStamp) {
    e.preventDefault();
    cancelThemeParkStamp(false);
    return;
  }
  if (rotateBuildingKey && !isRotateKeyBlockedTarget(activeEl)) {
    e.preventDefault();
    rotateActiveBuildingTool();
    return;
  }

  const keyUpper = e.key.toUpperCase();
  if (!focusOnControl && e.key === '\\') {
    e.preventDefault();
    toggleUndergroundMode();
    return;
  }
  if (!focusOnControl && e.shiftKey && keyUpper === 'F') {
    e.preventDefault();
    toggleFollowCam();
    return;
  }
  if (!focusOnControl && e.shiftKey && keyUpper === 'C') {
    e.preventDefault();
    togglePhotoMode();
    return;
  }
  if (!focusOnControl && photoMode && !e.shiftKey && !e.ctrlKey && !e.metaKey && !e.altKey && keyUpper === 'H') {
    e.preventDefault();
    photoBarHidden = !photoBarHidden;
    syncPhotoModeControls();
    hud.announce(photoBarHidden ? 'Photo controls hidden — press H to restore' : 'Photo controls shown');
    return;
  }
  if (!focusOnControl && e.shiftKey && keyUpper === 'P' && !photoMode) {
    e.preventDefault();
    toggleDraftPlanMode();
    return;
  }
  if (e.key === 'Escape' && lineBuilderSession && !photoMode) {
    closeLineBuilder();
    hud.announce('Closed Line Builder.');
    sound.playClick();
    return;
  }
  if (e.key === 'Escape') {
    const escAction = escapeAction({
      photoMode,
      tourActive: tour.active,
      following: followCam.isActive,
      dragging: isPlacingDrag || isBoxSelecting || curvePendingStart !== null,
      cardVisible: ux.cardVisible,
      activeTool,
      hasSelection: selectedTile !== null || selectedUnitIds.size > 0,
    });
    switch (escAction) {
      case 'exit-photo':
        togglePhotoMode(false);
        return;
      case 'release-follow':
      case 'stop-follow':
        followCam.stop();
        syncFollowCamUI();
        return;
      case 'skip-tour':
        tour.skip();
        return;
      case 'cancel-drag':
        cancelPointerGestures(false);
        hud.announce('Cancelled');
        return;
      case 'close-card':
        closeBuildingInspect();
        return;
      case 'deselect-tool':
        selectTool(DEFAULT_TOOL);
        return;
      case 'clear-selection':
        selectedTile = null;
        selectedUnitIds.clear();
        hud.setSelectedSquadCount(0, state);
        refreshInspector();
        return;
      case 'none':
        if (state.draftPlan.active) {
          toggleDraftPlanMode(false);
          return;
        }
        break;
    }
  }

  const isHudSwitch =
    activeEl instanceof HTMLInputElement &&
    activeEl.type === 'checkbox' &&
    activeEl.hasAttribute('switch') &&
    !activeEl.closest('dialog, [popover]');
  // Only steal Space from a switch that was focused by pointer (stale focus after a click). A switch the
  // user Tabbed to (:focus-visible) must keep native Space-to-toggle or it becomes keyboard-inoperable.
  let switchKeyboardFocused = false;
  if (isHudSwitch) {
    try {
      switchKeyboardFocused = activeEl.matches(':focus-visible');
    } catch {
      switchKeyboardFocused = false;
    }
  }
  if (e.code === 'Space' && isHudSwitch && !switchKeyboardFocused) {
    e.preventDefault();
    activeEl.blur();
    pressSpace();
    return;
  }

  if (focusOnControl || e.key === 'Tab') {
    return;
  }

  if (e.code === 'Space') {
    e.preventDefault();
    pressSpace();
    return;
  }

  keysPressed.add(e.code);

  // Camera keys (by position), survey grid, tools, `/`, `?` and overlays: the rules are in ui/shortcuts.ts
  const action = mapKeyAction(e);
  if (action?.kind === 'camera') {
    if (action.turn !== 0 && !e.repeat) rotateCamera(action.turn);
    return;
  }
  if (action?.kind === 'grid') {
    cycleSurveyGrid();
    return;
  }
  if (action?.kind === 'tool') {
    if (!e.repeat) selectTool(action.tool);
    return;
  }
  if (action?.kind === 'route') {
    e.preventDefault();
    setRouteQuery(!routeQueryActive);
    hud.announce(routeQueryActive ? 'Route Query overlay enabled' : 'Route Query overlay hidden');
    sound.playClick();
    return;
  }
  if (action?.kind === 'sheet') {
    e.preventDefault();
    closeAllPopovers();
    openShortcutsSheet();
    return;
  }
  if (action?.kind === 'overlay') {
    selectOverlay(action.overlay);
    return;
  }
  if (e.key === '[' || e.key === ']') {
    const idx = ROAD_STYLE_ORDER.indexOf(state.activeRoadStyle);
    const step = e.key === ']' ? 1 : -1;
    const nextStyle = ROAD_STYLE_ORDER[(idx + step + ROAD_STYLE_ORDER.length) % ROAD_STYLE_ORDER.length];
    state.setRoadStyle(nextStyle);
    if (activeTool !== 'civ_road') {
      selectTool('civ_road');
    } else {
      hud.syncToolSelection(activeTool, state);
    }
    hud.syncRoadStyleSelection(nextStyle, state);
    updatePreview();
    hud.announce(`Road type set to ${ROAD_STYLE_DEFS[nextStyle].label}`);
    sound.playClick();
    return;
  }
  if (e.key === '+' || e.key === '=') {
    zoomAtScreenPoint(cam, cam.zoom * 1.15, viewportW / 2, viewportH / 2, viewportW, viewportH);
  } else if (e.key === '-' || e.key === '_') {
    zoomAtScreenPoint(cam, cam.zoom / 1.15, viewportW / 2, viewportH / 2, viewportW, viewportH);
  }
});

/** Space went down on the map (not on a control): arm the pan hand; the pause waits for the release. */
function pressSpace(): void {
  spacePan.down();
  if (!isPanning) canvas.style.cursor = toolCursor();
}

window.addEventListener('keyup', (e) => {
  keysPressed.delete(e.code);
  if (e.code === 'Space') {
    // A tap toggles pause; a hold that panned does not. Space released over a control it never pressed does nothing.
    if (spacePan.up()) setSpeed(simSpeed === 0 ? 1 : 0);
    if (!isPanning) canvas.style.cursor = toolCursor();
  }
});
// Keys released while the window is unfocused never send keyup: forget them, or WASD keeps panning on return.
window.addEventListener('blur', () => {
  keysPressed.clear();
  spacePan.cancel();
  cancelPointerGestures(true);
  minimapDragging = false;
});

// Initial HUD Sync & 60 FPS Game Loop
hud.syncBrushSizeSelection(state.getBrushSize());
hud.syncToolSelection(activeTool, state);
hud.syncDensitySelection(state.activeZoneDensity);
hud.syncRoadStyleSelection(state.activeRoadStyle, state);
hud.syncSpeedSelection(simSpeed);
hud.syncOverlaySelection(overlay);
syncHudPlannerToggles();
hud.syncAudioControls(sound, state);
syncDraftPlanUI();
hud.updateMetrics(state, true);
maybeOpenPendingDilemma();

let lastTime = performance.now();
let macroAccum = 0;
let lastWheelAt = -Infinity; // tick() `now` timebase (rAF timestamp) of the last wheel zoom
let hudAccum = 0;
let minimapFrame = 0;
let peakLightningAudio = 0;
let lastDisasterAudioKey = '';
let rafId: number | null = null;
let isViewportSkipped = false;

function stopRenderLoop(): void {
  if (rafId !== null) {
    cancelAnimationFrame(rafId);
    rafId = null;
  }
}

function startRenderLoop(fromTick = false): void {
  if (!renderer3d) return; // no WebGL2: the page shows why instead of drawing
  if (rafId === null && !isViewportSkipped && !document.hidden) {
    if (!fromTick) lastTime = performance.now();
    rafId = requestAnimationFrame(tick);
  }
}

// ---------------------------------------------------------------- ux-tooling: HUD, tour, click inspection
const ux = new UxHud({
  getDayTime: () => state.dayTime,
  setDayTime: (t) => {
    state.dayTime = t;
    tourDayOverride = null; // the user took over the sun: stop pinning it
    hasUnsavedChanges = true;
  },
  setDaySpeed: (m) => {
    daySpeed = m;
  },
  onOverlays: () => {
    sound.playClick();
  },
  onTrafficLens: (lens) => {
    trafficLens = lens;
    sound.playClick();
  },
  onShowTrafficOverlay: () => selectOverlay('traffic'),
  getTrafficDiagnosis: () => {
    const civ = state.getChosenCiv();
    return diagnoseTraffic(state, civ.id, civ.commuteStats ?? state.commuteStatsByCiv.get(civ.id));
  },
  onFocusTile: (x, y) => {
    centerCameraOnTile(cam, x, y);
    selectedTile = { x, y };
    refreshInspector();
  },
  onReplayTour: () => startTour(),
  onTourNext: () => tour.next(),
  onTourBack: () => tour.back(),
  onTourSkip: () => tour.skip(),
  onCardClose: () => closeBuildingInspect(),
  // A tour anchor inside a hidden dock tab (the overlay toolbar lives in Layers) needs its tab brought forward first.
  // `dockTabs` is declared above this object and only read when a tour step runs, so it is always initialised.
  onRevealAnchor: (el) => {
    const pane = el.closest('[role="tabpanel"]');
    const tab = pane?.id.startsWith('dock-pane-') ? pane.id.slice('dock-pane-'.length) : null;
    if (isDockTab(tab)) dockTabs?.select(tab, { persist: false });
  },
  onLotDesign: (action, x, y) => hud.onLotDesign?.(action, x, y),
  onCardAction: (action, x, y) => {
    // press the Inspector's own button, so the card and the Inspector do exactly the same thing
    const t = selectedTile ? state.tiles[selectedTile.y]?.[selectedTile.x] : undefined;
    if ((t?.multiTileOrigin?.x ?? t?.x) !== x || (t?.multiTileOrigin?.y ?? t?.y) !== y) selectedTile = { x, y };
    refreshInspector();
    pressInspectorAction(action, document, (m) => hud.announce(m));
  },
});

hud.onLotDesign = (action, x, y) => {
  const refresh = (): void => {
    hasUnsavedChanges = true;
    hud.updateMetrics(state, true);
    hud.syncHistoryButtons(state);
    hud.updateInspector(state.tiles[y]?.[x] ?? null, state, routeQueryActive);
    syncBuildingInspectCard();
  };
  if (action === 'pick') {
    openLotDesignPicker(() => state, x, y, refresh);
    return;
  }
  const res = state.setLotDesignSeed(x, y, action === 'reset' ? 0 : undefined);
  if (!res.ok && res.reason) state.addChronicle(res.reason, 'warn', { x, y });
  refresh();
};
// [feat-blueprints]
document.getElementById('btn-blueprints')?.addEventListener('click', () => {
  closeAllPopovers();
  blueprintPanel.open();
});
// [/feat-blueprints]
document.getElementById('btn-arch-catalog')?.addEventListener('click', () => {
  closeAllPopovers();
  openArchitectureCatalog(state, (x, y) => {
    centerCameraOnTile(cam, x, y);
    selectedTile = { x, y };
    openBuildingInspect(x, y);
    refreshInspector();
  }, (tool) => {
    if (!hud.activateSmartToolChoice(tool)) selectTool(tool);
  });
});

const routePanelEl = document.getElementById('route-query-panel');
if (routePanelEl) {
  routeQueryPanel = new RouteQueryPanel(routePanelEl, {
    onHover: (focusKey) => {
      routeQueryView = { ...routeQueryView, focusKey };
    },
    onFilter: (categories) => {
      routeQueryView = { ...routeQueryView, categories };
      sound.playClick();
    },
    onFly: (to, origin) => {
      flyAlongRoute(to, origin, {
        selected: () => selectedTile,
        select: (c) => {
          selectedTile = { ...c };
          refreshInspector();
        },
        flyTo: (c) => flyTo(c.x, c.y, cam.zoom, 700),
      });
      hud.announce(`Showing the other end: ${routePlaceName(state.tiles, to)} (${to.x}, ${to.y}).`);
      sound.playClick();
    },
    onInspect: ({ x, y }) => {
      flyTo(x, y, cam.zoom, 700);
      selectedTile = { x, y };
      openBuildingInspect(x, y);
      refreshInspector();
      hud.announce(`Inspecting ${routePlaceName(state.tiles, { x, y })} (${x}, ${y}).`);
      sound.playClick();
    },
    placeName: (c) => routePlaceName(state.tiles, c),
  });
  hud.routePanel = routeQueryPanel;
}

hud.onSmartFix = (x, y) => {
  const tile = state.tiles[y]?.[x];
  if (!tile) return;
  const era = state.infiniteMana ? MAX_ERA : state.getChosenCiv().era;
  const rec = recommendSmartToolForTile(tile, era);
  const target = locateSmartFixTarget(state.tiles, x, y, rec);
  if (!target) {
    smartFixMark = null;
    return;
  }
  smartFixMark = {
    area: new Set(target.area.map((c) => `${c.x},${c.y}`)),
    spot: new Set(target.spot.map((c) => `${c.x},${c.y}`)),
    tool: rec.tool,
    until: performance.now() + SMART_FIX_MARK_MS,
  };
  const all = [...target.area, ...target.spot];
  const span = Math.max(
    Math.max(...all.map((c) => c.x)) - Math.min(...all.map((c) => c.x)),
    Math.max(...all.map((c) => c.y)) - Math.min(...all.map((c) => c.y))
  );
  flyTo(target.focus.x, target.focus.y, Math.min(2.2, Math.max(0.9, 18 / (span + 6))), 900);
  hud.announce(`${rec.label}: ${target.hint}`);
};

function flyTo(x: number, y: number, zoom: number, ms = 1400): void {
  if (followCam.isActive) {
    // a flight and the follow camera would fight: the follow pulls the camera back once the flight ends
    followCam.stop();
    syncFollowCamUI();
  }
  const scratch: CameraState = { x: cam.x, y: cam.y, zoom: cam.zoom, rotation: cam.rotation };
  centerCameraOnTile(scratch, x, y);
  const tz = clampZoom(zoom);
  if (prefersReducedMotion() || ms <= 0) {
    cam.x = scratch.x;
    cam.y = scratch.y;
    cam.zoom = tz;
    flight = null;
    rotTween.cancel();
    return;
  }
  flight = { sx: cam.x, sy: cam.y, sz: cam.zoom, tx: scratch.x, ty: scratch.y, tz, t0: performance.now(), dur: ms };
}

function stepFlight(nowMs: number): void {
  if (!flight) return;
  const t = Math.min(1, (nowMs - flight.t0) / flight.dur);
  const e = t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
  cam.x = flight.sx + (flight.tx - flight.sx) * e;
  cam.y = flight.sy + (flight.ty - flight.sy) * e;
  cam.zoom = flight.sz + (flight.tz - flight.sz) * e;
  if (t >= 1) flight = null;
}

const tour: TourController = new TourController({
  onStep: (step: TourStep, i: number, total: number) => {
    if (!preTourOverlays) preTourOverlays = { ...ux.flags };
    ux.showTourStep(step, i, total);
    if (step.rot !== undefined) {
      const steps = shortestRotationSteps(getCameraRotation(cam), step.rot);
      if (steps === -1) rotateCamera(-1, true);
      else for (let k = 0; k < steps; k++) rotateCamera(1, true);
      hud.syncCompassAndGrid(getCameraRotation(cam), gridMode, rotTween.yawAt(performance.now()));
    }
    flyTo(step.focus.x, step.focus.y, step.focus.zoom);
    tourDayOverride = tourDayOverrideFor(step);
    if (step.overlays) ux.setOverlays({ traffic: false, landValue: false, pollution: false, ...step.overlays });
    else if (preTourOverlays) ux.setOverlays(preTourOverlays);
  },
  onEnd: () => {
    ux.hideTour();
    tourDayOverride = null;
    if (preTourOverlays) ux.setOverlays(preTourOverlays);
    preTourOverlays = null;
    (document.activeElement as HTMLElement | null)?.blur?.();
    hud.announce('Tour finished');
  },
});

function startTour(): void {
  if (tour.active) return;
  closeBuildingInspect();
  tour.start();
}

function inspectedTileSig(t: Tile): string {
  const dist = t.districtId != null ? state.districts.find((d) => d.id === t.districtId) : undefined;
  return `${t.structure}|${t.level}|${Math.round(t.hp)}|${t.maxHp}|${Math.round(t.buildProgress ?? 100)}|${t.zone}|${t.zoneDensity}|${t.powered}|${t.watered}|${Math.round(t.landValue ?? 0)}|${Math.round(t.pollution ?? 0)}|${Math.round(t.noiseLevel ?? 0)}|${Math.round(t.crimeRisk ?? 0)}|${t.historic ? 1 : 0}|${t.hasTourBusStop ? 1 : 0}|${t.manualStopKind ?? ''}|${t.districtId ?? ''}|${dist?.archTheme ?? ''}|${t.ownerCivId ?? ''}|${state.chosenCivId}|${t.structureEra}|${effectiveDesignSeed(t)}|${t.multiTileOrigin?.x ?? t.x},${t.multiTileOrigin?.y ?? t.y}|${t.multiTileSize?.w ?? 1}x${t.multiTileSize?.h ?? 1}`;
}

function buildingCardPayload(anchorTile: Tile, ax: number, ay: number) {
  const sz = getMultiTileSize(anchorTile);
  const owner = state.getCiv(anchorTile.ownerCivId);
  const era = tileStyleEra(anchorTile.structureEra || owner?.era || 1, ax, ay);
  const dist = anchorTile.districtId != null ? state.districts.find((d) => d.id === anchorTile.districtId) : undefined;
  const seed = effectiveDesignSeed(anchorTile);
  const d =
    anchorTile.buildProgress >= 100
      ? describeLotDesign(anchorTile.structure, state.tiles, ax, ay, sz.w, sz.h, era, anchorTile.level, dist?.archTheme ?? 'auto_era', seed)
      : null;
  const canRedesign =
    anchorTile.ownerCivId === state.chosenCivId &&
    anchorTile.buildProgress >= 100 &&
    canLotRedesign(anchorTile.structure, state.tiles, ax, ay, sz.w, sz.h, era, anchorTile.level, dist?.archTheme ?? 'auto_era', seed);
  return {
    tile: anchorTile,
    x: ax,
    y: ay,
    architectureLabel: d?.label ?? null,
    canRedesign,
    pinned: seed > 0,
    ...buildingCardActions(anchorTile, ax, ay),
  };
}

/** The card's quick actions are the Inspector's, for the tile it shows when that tile is part of this building. */
function buildingCardActions(anchorTile: Tile, ax: number, ay: number) {
  const focus = selectedTile ?? hoverTile;
  const shown = focus ? state.tiles[focus.y]?.[focus.x] : undefined;
  const onLot = shown && (shown.multiTileOrigin?.x ?? shown.x) === ax && (shown.multiTileOrigin?.y ?? shown.y) === ay;
  const chosen = state.getChosenCiv();
  return {
    actions: cardActionsFor({
      tile: onLot ? shown : anchorTile,
      era: state.infiniteMana ? MAX_ERA : chosen.era,
      playerCivId: chosen.id,
      upgrade: onLot ? shownUpgrade(document) : undefined,
    }),
    canRouteQuery: canInspectRoutesOnTile(anchorTile),
    routeQueryOn: routeQueryActive,
  };
}

/** Changes when anything the building card draws changes. */
function buildingCardSig(anchorTile: Tile, ax: number, ay: number): string {
  return `${inspectedTileSig(anchorTile)}|${JSON.stringify(buildingCardActions(anchorTile, ax, ay))}`;
}

function closeBuildingInspect(): void {
  inspectedBuilding = null;
  inspectedBuildingSig = '';
  ux?.hideBuildingCard();
  buildingHighlight?.hide();
}

function openBuildingInspect(tx: number, ty: number): void {
  const t = state.tiles[ty]?.[tx];
  const in3D = renderer3d !== null && viewLayer === 'surface';
  if (!t || !in3D || !isInspectableBuilding(t)) {
    closeBuildingInspect();
    return;
  }
  const r = renderer3d!;
  if (!buildingHighlight) buildingHighlight = new BuildingHighlight(r.scene);
  const o = t.multiTileOrigin;
  const ax = o ? o.x : tx;
  const ay = o ? o.y : ty;
  const anchorTile = state.tiles[ay]?.[ax] ?? t;
  const fp = footprintOf(anchorTile, ax, ay);
  buildingHighlight.show(r.scene, fp);
  inspectedBuilding = { x: ax, y: ay };
  inspectedBuildingSig = buildingCardSig(anchorTile, ax, ay);
  ux.showBuildingCard(buildingCardPayload(anchorTile, ax, ay));
}

function syncBuildingInspectCard(): void {
  if (!inspectedBuilding) return;
  if (!renderer3d || viewLayer !== 'surface') {
    closeBuildingInspect();
    return;
  }
  const bt = state.tiles[inspectedBuilding.y]?.[inspectedBuilding.x];
  if (!bt || !isInspectableBuilding(bt)) {
    closeBuildingInspect();
    return;
  }
  const ax = bt.multiTileOrigin ? bt.multiTileOrigin.x : inspectedBuilding.x;
  const ay = bt.multiTileOrigin ? bt.multiTileOrigin.y : inspectedBuilding.y;
  const anchorTile = state.tiles[ay]?.[ax] ?? bt;
  if (!isInspectableBuilding(anchorTile)) {
    closeBuildingInspect();
    return;
  }
  const nextSig = buildingCardSig(anchorTile, ax, ay);
  if (nextSig !== inspectedBuildingSig || ax !== inspectedBuilding.x || ay !== inspectedBuilding.y) {
    inspectedBuilding = { x: ax, y: ay };
    inspectedBuildingSig = nextSig;
    buildingHighlight?.show(renderer3d.scene, footprintOf(anchorTile, ax, ay));
    ux.showBuildingCard(buildingCardPayload(anchorTile, ax, ay));
  }
}

const CLICKABLE_LIFE_ROLES: ReadonlySet<UnitAgent['role']> = new Set([
  'hunter',
  'boat',
  'villager',
  'freight_truck',
  'bus',
  'tram',
  'train',
  'freight_train',
  'ferry',
  'water_taxi',
  'cargo_ship',
  'trader',
]);

/** World height a sim unit is drawn at: on the water, on the deck of a bridge or viaduct, else on the ground. */
function unitDrawHeight(u: UnitAgent): number {
  const tx = Math.max(0, Math.min(MAP_SIZE - 1, Math.floor(u.x)));
  const ty = Math.max(0, Math.min(MAP_SIZE - 1, Math.floor(u.y)));
  const tile = state.tiles[ty]?.[tx];
  if (!renderer3d || viewLayer !== 'surface') return (tile?.elevation ?? 0) * ELEV_UNIT;
  if (u.role === 'boat' || u.role === 'ferry' || u.role === 'water_taxi' || u.role === 'cargo_ship' || u.role === 'cruise_ship' || u.role === 'warship') {
    return WATER_Y;
  }
  const mesh3d = getTerrainMeshCache();
  if (u.role === 'airship') return groundHeightAt(mesh3d, state.tiles, u.x, u.y) + 1.45;
  if (u.role === 'dragon') return terrainSurfaceHeightAt(mesh3d, state.tiles, u.x, u.y) + 0.95;
  return tile &&
    (tile.structure === 'bridge' ||
      tile.structure === 'drawbridge' ||
      tile.structure === 'highway_ramp' ||
      tile.structure === 'highway_interchange' ||
      tile.elevatedDeck)
    ? getRoadDeckHeightAt(mesh3d, state.tiles, u.x, u.y, 'auto') + 0.05
    : terrainSurfaceHeightAt(mesh3d, state.tiles, u.x, u.y) + 0.1;
}

/** Click a live sim citizen/hunter/boat/freight/transit unit in Inspect mode to open its Follow & Life Story. */
function tryFollowSimUnitAt(sx: number, sy: number): boolean {
  if (viewLayer !== 'surface') return false;
  let best: UnitAgent | null = null;
  let bestPx = 18;
  for (const u of state.units) {
    if (u.hp <= 0 || !CLICKABLE_LIFE_ROLES.has(u.role)) continue;
    let uScreenX: number;
    let uScreenY: number;
    if (renderer3d) {
      unitProjVec.set(u.x, unitDrawHeight(u), u.y);
      const sp = worldToScreen(renderer3d.camera, unitProjVec, viewportW, viewportH);
      uScreenX = sp.x;
      uScreenY = sp.y;
    } else {
      const tx = Math.max(0, Math.min(MAP_SIZE - 1, Math.floor(u.x)));
      const ty = Math.max(0, Math.min(MAP_SIZE - 1, Math.floor(u.y)));
      const elev = state.tiles[ty]?.[tx]?.elevation ?? 0;
      const sp = tileToScreenElevated(u.x - 0.5, u.y - 0.5, elev, cam, viewportW, viewportH);
      uScreenX = sp.x;
      uScreenY = sp.y + (TILE_H * cam.zoom) / 2 - 4 * cam.zoom;
    }
    const px = Math.hypot(uScreenX - sx, uScreenY - sy);
    if (px < bestPx) {
      bestPx = px;
      best = u;
    }
  }
  if (!best) return false;
  closeBuildingInspect();
  followCam.followUnit(best.id);
  syncFollowCamUI();
  hud.announce(`Following ${best.role.replace(/_/g, ' ')} #${best.id} — Esc to stop`);
  sound.playClick();
  return true;
}

/** Click a 3D car / pedestrian (inspect tool): lock the follow camera onto it. Returns true when one was hit. */
function tryFollowDynamicAt(sx: number, sy: number): boolean {
  if (!(renderer3d && viewLayer === 'surface')) return false;
  const hit = pickDynamicAt(dynamicRoot() ?? renderer3d.scene, renderer3d.camera, sx, sy, viewportW, viewportH);
  if (!hit) return false;
  closeBuildingInspect();
  followCam.followProcedural(hit);
  syncFollowCamUI();
  hud.announce(`Following ${prettyKind(hit.kind)} — Esc to stop`);
  sound.playClick();
  return true;
}

if (!startedFreshShowcase || hasSeenTour() || (typeof navigator !== 'undefined' && navigator.webdriver)) {
  // no auto tour: returning players, already-seen, or automation (keeps capture/test runs clean)
} else {
  setTimeout(() => {
    if (!tour.active && !document.querySelector('dialog[open]:not([popover])')) startTour();
  }, 2200);
}

function tick(now: number): void {
  rafId = null;
  if (isViewportSkipped || document.hidden) return;

  const dt = Math.max(0, Math.min(0.1, (now - lastTime) / 1000));
  lastTime = now;

  // WASD / Arrow smooth camera pan
  const activeEl = document.activeElement as HTMLElement | null;
  const allowCameraKeys =
    !modals.isDilemmaActive() &&
    !document.querySelector('dialog[open]:not([popover])') &&
    (!activeEl ||
      (!activeEl.closest('dialog:not([popover])') &&
        !activeEl.closest('[popover="auto"]') &&
        !activeEl.closest('[role="toolbar"]') &&
        activeEl.tagName !== 'SUMMARY' &&
        activeEl.tagName !== 'INPUT'));

  let manualPanning = isPanning;
  if (allowCameraKeys) {
    const panSpeed = (520 / cam.zoom) * dt;
    if (keysPressed.has('KeyW') || keysPressed.has('ArrowUp')) {
      cam.y -= panSpeed;
      manualPanning = true;
    }
    if (keysPressed.has('KeyS') || keysPressed.has('ArrowDown')) {
      cam.y += panSpeed;
      manualPanning = true;
    }
    if (keysPressed.has('KeyA') || keysPressed.has('ArrowLeft')) {
      cam.x -= panSpeed;
      manualPanning = true;
    }
    if (keysPressed.has('KeyD') || keysPressed.has('ArrowRight')) {
      cam.x += panSpeed;
      manualPanning = true;
    }
  }
  // Key pans move the camera in the final heading's screen axes: snap any rotation swing there (as a drag-pan does)
  // so the picture moves the way the key points.
  if (manualPanning) rotTween.cancel();
  if (manualPanning && followCam.isActive) {
    followCam.stop();
    syncFollowCamUI();
  }
  if (manualPanning) flight = null;
  // Time that has passed for the drawn vehicles since the last frame: none while paused
  const vehicleNow = vehicleClock();
  const rideDt = Math.max(0, Math.min(0.2, vehicleNow - lastVehicleClock));
  lastVehicleClock = vehicleNow;
  if (flight) stepFlight(performance.now());
  else if (!manualPanning && followCam.isActive) {
    const wasStreetZoom = followCam.streetZoom;
    followCam.preferDrawn = viewLayer === 'underground';
    followCam.updateCamera(cam, state, dt, rideDt);
    if (followCam.streetZoom !== wasStreetZoom) syncFollowCamControls(); // zoomed by hand
  }
  if (wasFollowing && !followCam.isActive) {
    syncFollowCamUI(); // tracked car/pedestrian despawned, or the line was removed
    const why = followCam.takeEndNotice();
    if (why) hud.announceFailure(why);
  }
  wasFollowing = followCam.isActive;

  const isPhotoMode = photoMode || document.body.classList.contains('photo-mode');

  // [review-fix] U1: gold arrived or was spent while the cursor sat still on a stamp: refresh the banner without a mouse move
  {
    const bs = activeBlueprintStamp;
    if (bs?.validation && blueprintAffordableNow(bs.validation.cost) !== bs.validation.affordable) updatePreview();
  }

  const draw3D = renderer3d !== null && viewLayer === 'surface';
  const hasUrgent3D = draw3D && Boolean(renderer3d?.hasUrgentWork());

  // Real-time Living Agents + Weather + Macro Civ/Elemental Ticks
  let didMacroTick = false;
  let didHudUpdate = false;
  if (simSpeed > 0) {
    const simDt = dt * (simSpeed === 1 ? 1.0 : simSpeed === 2 ? 2.0 : 3.6);
    const unitDt = dt * (simSpeed === 1 ? 1.0 : simSpeed === 2 ? 1.25 : 1.5);
    if (!isPhotoMode) {
      visualTimeSec += dt * (simSpeed === 1 ? 1.0 : simSpeed === 2 ? 1.15 : 1.3);
    }
    state.stepRealtime(simDt, dt, unitDt);
    if (daySpeed !== 1 && state.autoCycleDay) {
      state.dayTime = (((state.dayTime + simDt * 0.014 * (daySpeed - 1)) % 1) + 1) % 1; // engine already advanced 1x
    }

    const tickDuration = secondsPerWorldTick(simSpeed);
    // Hold a due macro tick while the player pans, zooms, or swings a 90° turn;
    // time keeps accumulating, then one tick per frame catches up (sim/tickDeferral.ts).
    const camInteractive = manualPanning || rotTween.active(performance.now()) || now - lastWheelAt < ZOOM_INTERACTIVE_MS;
    macroAccum = nextMacroAccum(macroAccum, dt, tickDuration, camInteractive);
    if (
      !state.worldTickInProgress &&
      !pendingInteractiveCommit &&
      !hasUrgent3D &&
      !isPlacingDrag &&
      macroAccum >= tickDuration &&
      !shouldDeferMacroTick(camInteractive, macroAccum, tickDuration)
    ) {
      macroAccum -= tickDuration;
      didMacroTick = true;
      state.stepWorldTickSlice();
    } else if (state.worldTickInProgress) {
      didMacroTick = true;
      // Next phase of the tick under way. Several when the following tick is already due (low frame rates at a fast
      // speed), so the city keeps its pace.
      let phasesLeft = macroAccum >= tickDuration ? OVERDUE_PHASES_PER_FRAME : 1;
      while (phasesLeft-- > 0 && !state.stepWorldTickSlice().done);
    }

    hudAccum += dt;
    // The HUD normally waits for a frame without tick work, but not for long: at a fast speed and a low frame rate
    // nearly every frame has some.
    if ((!didMacroTick || hudAccum >= 1) && !pendingInteractiveCommit && !hasUrgent3D && !isPlacingDrag && !isPhotoMode && hudAccum >= 0.5 && (minimapFrame + 1) % 6 !== 0) {
      hudAccum = 0;
      didHudUpdate = true;
      pruneSelectedUnits();
      hud.updateMetrics(state);
      if (followCam.isActive) {
        const diary = followCam.describeCommuteDiary(state, viewLayer === 'underground');
        hud.updateFollowCamCard(diary.title, diary.html);
      }
      if (selectedTile) {
        refreshInspector();
      }
    }
  } else {
    state.stepVisualEffectsRealtime(dt);
    // Paused with a tick half done: finish it, so a paused city is never left between phases.
    if (state.worldTickInProgress) state.finishWorldTick();
  }
  followUpWorldTick();
  announceElectionNews();

  maybeOpenPendingDilemma();

  const wasInteractiveCommit = pendingInteractiveCommit;
  if (canvas3d) canvas3d.hidden = !draw3D;
  const nowPerf = performance.now();
  const swinging = draw3D && rotTween.active(nowPerf);
  if (isPhotoMode && photoOrbitActive && !manualPanning && !swinging) {
    photoOrbitAngle = (photoOrbitAngle + dt * 0.14) % (Math.PI * 2);
    const yawResetBtn = document.getElementById('btn-photo-yaw-reset');
    if (yawResetBtn) {
      const hasYaw = Math.abs(photoOrbitAngle) > 1e-3;
      yawResetBtn.hidden = !hasYaw;
      if (hasYaw) {
        const deg = Math.round(((photoOrbitAngle * 180) / Math.PI) % 360);
        const nextTxt = `↺ ${deg}°`;
        if (yawResetBtn.textContent !== nextTxt) yawResetBtn.textContent = nextTxt;
      }
    }
  }
  if (isPhotoMode && photoDayTimeOverride === null) {
    const sunSlider = document.getElementById('photo-sun-slider') as HTMLInputElement | null;
    if (sunSlider && document.activeElement !== sunSlider && Math.abs(Number(sunSlider.value) - state.dayTime) > 0.005) {
      sunSlider.value = String(state.dayTime);
    }
  }
  const viewYaw = (swinging ? rotTween.yawAt(nowPerf) : 0) + effectivePhotoViewYaw(isPhotoMode, photoOrbitAngle);
  const viewOffset = swinging ? rotTween.offsetAtInto(nowPerf, viewOffsetScratch) : undefined;
  if (draw3D) rotTween.markDrawn(nowPerf); // picking between now and the next frame uses this frame's camera
  hud.syncCompassYaw(getCameraRotation(cam), viewYaw);
  if (draw3D) {
    const r3 = renderer3d!;
    syncBuildingInspectCard();
    // [review-fix] X: hide the 3D district pills while the old 2D centroid labels are drawn (same condition as render/sprites.ts)
    r3.districtLabelsLegacyShown = !isPhotoMode && (overlay === 'zoning' || activeTool === 'paint_district' || activeTool === 'erase_district');
    if (isPhotoMode) {
      dataOverlayFlags.tourism = false;
      if (dataOverlays) dataOverlays.group.visible = false;
      if (transitOverlay) transitOverlay.mesh.visible = false;
      if (buildingHighlight) buildingHighlight.group.visible = false;
      if (smartFixMark3d) smartFixMark3d.group.visible = false;
      if (defenseOverlay3d) defenseOverlay3d.group.visible = false;
      if (curvePreview3d) curvePreview3d.group.visible = false;
      // [feat-blueprints]
      if (blueprintGhost3d) blueprintGhost3d.group.visible = false;
      // [/feat-blueprints]
      if (draftPlanGhost3d) draftPlanGhost3d.group.visible = false;
    } else {
      if (!dataOverlays) dataOverlays = new DataOverlays3D(r3.scene);
      dataOverlays.group.visible = true;
      const lookAt = cameraLookTarget(cam);
      // The World Overlays "Traffic" button shows the road heatmap in 3D (the 2D tile tint is skipped there)
      dataOverlayFlags.traffic = ux.flags.traffic || overlay === 'traffic';
      dataOverlayFlags.landValue = ux.flags.landValue || (overlay === 'land_value' && landValueSubMode === 'landValue');
      dataOverlayFlags.pollution = ux.flags.pollution || (overlay === 'land_value' && landValueSubMode === 'pollution');
      dataOverlayFlags.network_gaps = overlay === 'network_gaps';
      dataOverlayFlags.tourism = overlay === 'tourism';
      // All-traffic (the default) needs no phase lookup or per-frame object: null means "all".
      dataOverlays.setTrafficLens(
        isAllTraffic(trafficLens) ? null : { lens: trafficLens, volumes: state.roadVolumeByPurpose, phase: phaseOfDayTime(state.dayTime) }
      );
      dataOverlays.update(state.tiles, getTerrainMeshCache(), state.renderDirtyVersion, dataOverlayFlags, now / 1000, dt, lookAt.x, lookAt.z, state);
      if (ux.flags.transit || transitOverlay) {
        if (!transitOverlay) transitOverlay = new TransitLineOverlay3D(r3.scene);
        transitOverlay.update(state, getTerrainMeshCache(), Boolean(ux.flags.transit), now / 1000);
      }
      if (buildingHighlight) {
        buildingHighlight.group.visible = buildingHighlight.visible;
        buildingHighlight.update(nowPerf);
      }
      // Smart Fix outline lives in the scene (occluded by buildings) until it expires.
      const liveSmartFix = !smartFixMark || now > smartFixMark.until ? null : smartFixMark;
      if (liveSmartFix || smartFixMark3d) {
        if (!smartFixMark3d) smartFixMark3d = new SmartFixMark3D(r3.scene);
        smartFixMark3d.set(liveSmartFix, state.tiles, getTerrainMeshCache());
        smartFixMark3d.group.visible = smartFixMark3d.active;
        smartFixMark3d.update(frozenTimeSec ?? now / 1000);
      }
      // [feat-terrain-combat] Defense map: only built while its overlay mode is selected, then it costs nothing.
      if (overlay === 'defense' || defenseOverlay3d) {
        if (!defenseOverlay3d) defenseOverlay3d = new DefenseOverlay3D(r3.scene);
        defenseOverlay3d.setVisible(overlay === 'defense');
        defenseOverlay3d.set(
          state.tiles,
          getTerrainMeshCache(),
          state.chosenCivId,
          state.renderDirtyVersion,
          (x, y) => chokepointScore(state, x, y),
          lookAt.x,
          lookAt.z,
          now / 1000
        );
        defenseOverlay3d.update(frozenTimeSec ?? now / 1000);
      }
      // [feat-blueprints] stamp ghost / capture selection, draped and depth-tested like the Smart Fix mark
      if (blueprintGhostInput || blueprintGhost3d) {
        if (!blueprintGhost3d) blueprintGhost3d = new BlueprintGhost3D(r3.scene);
        blueprintGhost3d.set(blueprintGhostInput, state.tiles, getTerrainMeshCache());
        blueprintGhost3d.group.visible = blueprintGhost3d.active;
        blueprintGhost3d.update(frozenTimeSec ?? now / 1000);
      }
      // [/feat-blueprints]
      if (draftPlanGhostInput || draftPlanGhost3d) {
        if (!draftPlanGhost3d) draftPlanGhost3d = new BlueprintGhost3D(r3.scene, -4);
        draftPlanGhost3d.set(draftPlanGhostInput, state.tiles, getTerrainMeshCache());
        draftPlanGhost3d.group.visible = draftPlanGhost3d.active;
        draftPlanGhost3d.update(frozenTimeSec ?? now / 1000);
      }
      // 3D curve preview ribbon (depth-tested so buildings occlude it, hidden in photo/underground modes)
      const activeCurvePlan =
        (isPlacingDrag || (dragCurveMode && curvePendingStart !== null)) && currentCorridorPlan?.mode === 'curve'
          ? currentCorridorPlan
          : null;
      if (activeCurvePlan || curvePreview3d) {
        if (!curvePreview3d) curvePreview3d = new CurvePreview3D(r3.scene);
        const curveValid = Boolean(activeCurvePlan && activeCurvePlan.valid && (!previewDetails || previewDetails.validTiles > 0));
        const previewHalfW =
          activeTool === 'civ_rail'
            ? 0.28
            : activeTool === 'civ_el_rail' || activeTool === 'civ_hsr'
              ? 0.29
              : activeTool === 'civ_subway'
                ? 0.26
                : 0.33;
        curvePreview3d.set(
          activeCurvePlan,
          state.tiles,
          getTerrainMeshCache(),
          curveValid,
          previewHalfW,
          activeTool
        );
        curvePreview3d.group.visible = curvePreview3d.active;
        curvePreview3d.update(frozenTimeSec ?? now / 1000);
      }
    }
    const overlayFocusActive =
      !isPhotoMode &&
      (dataOverlayFlags.traffic ||
        dataOverlayFlags.landValue ||
        dataOverlayFlags.pollution ||
        dataOverlayFlags.network_gaps ||
        dataOverlayFlags.tourism ||
        Boolean(ux.flags.transit) ||
        overlay === 'defense');
    const focusDimTarget = isPhotoMode ? 0 : overlayFocusActive ? 0.72 : smartFixMark3d?.active ? 0.58 : 0;
    r3.districtLabelsHidden = isPhotoMode; // [feat-district-identity]
    r3.render(state, cam, viewportW, viewportH, {
      timeSec: frozenTimeSec ?? visualTimeSec,
      dayTimeOverride: photoDayTimeOverride ?? tourDayOverride,
      seasonOverride: isPhotoMode ? photoSeasonOverride : null,
      deferChunkSync: (didMacroTick || swinging) && !pendingInteractiveCommit && !hasUrgent3D,
      deferShadowRefresh: didMacroTick && !pendingInteractiveCommit && !hasUrgent3D,
      viewYaw,
      viewOffset,
      interactiveCamera: manualPanning || swinging || nowPerf - lastWheelAt < ZOOM_INTERACTIVE_MS,
      focusDimTarget,
      paused: simSpeed === 0 || isPhotoMode,
    });
    if (!isPhotoMode && buildingHighlight?.visible && ux.cardVisible) {
      const sp = worldToScreen(r3.camera, buildingHighlight.anchor, viewportW, viewportH);
      ux.placeBuildingCard(sp.x, sp.y, viewportW, viewportH);
    }
  }
  pendingInteractiveCommit = false;
  if (
    !didMacroTick &&
    state.pendingCitySystemsSync &&
    (!draw3D || (!renderer3d?.hasPendingWork() && (renderer3d?.lastBuildMs ?? 0) === 0))
  ) {
    if (state.flushDeferredCitySystems()) {
      hud.updateMetrics(state, true);
      refreshInspector();
    }
  }
  ux.syncTime(photoDayTimeOverride ?? tourDayOverride ?? state.dayTime);
  ux.syncTraffic(Date.now());
  if (swinging) {
    // the 2D overlay layer is drawn for the final heading; hide it while the 3D view swings there
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.restore();
  } else
  renderWorld(ctx, state, cam, viewportW, viewportH, {
    // Overlays (tool highlight, hover) sit on a bridge/elevated deck where one is drawn, so the player
    // sees the deck they are targeting rather than the water or ground under it.
    overlayCornerProvider: draw3D
      ? (tiles, tx, ty, rot) => {
          const c = surfaceViewTileCorners(getTerrainMeshCache(), tiles, tx, ty, rot);
          if (!c.deck) return c;
          const { hN, hE, hS, hW } = c.deck;
          const maxH = Math.max(hN, hE, hS, hW);
          const minH = Math.min(hN, hE, hS, hW);
          return { hN, hE, hS, hW, planar: maxH - minH < 1e-6, maxDelta: maxH - minH };
        }
      : undefined,
    hoverTile: isPhotoMode ? null : hoverTile,
    selectedTile: isPhotoMode ? null : selectedTile,
    previewTiles: isPhotoMode ? [] : previewTiles,
    previewCostFaith,
    previewLabel,
    activeTool,
    overlay: isPhotoMode ? 'none' : overlay,
    timeSec: frozenTimeSec ?? now / 1000,
    vehicleTimeSec: vehicleClock(),
    routeQueryActive: isPhotoMode ? false : routeQueryActive,
    routeQueryView,
    selectedUnitIds: isPhotoMode ? undefined : selectedUnitIds,
    selectionScreenRect: isPhotoMode ? null : selectionScreenRect,
    gridMode: isPhotoMode ? 'off' : gridMode,
    showProblemBadges: isPhotoMode ? false : showProblemBadges,
    previewDetails,
    placementSynergy: isPhotoMode ? null : previewSynergy,
    corridorPlan: isPhotoMode ? null : (isPlacingDrag || (dragCurveMode && curvePendingStart !== null) ? currentCorridorPlan : null),
    decreeRotation: state.activeDecreeRotation,
    viewLayer,
    undergroundFilters,
    followTarget: followCam.target,
    photoModeClean: isPhotoMode,
    photoDayTimeOverride,
    photoSeasonOverride: isPhotoMode ? photoSeasonOverride : null,
    draw3D,
    lineBuilder: isPhotoMode ? null : getLineBuilderOverlayState(),
  });

  minimapFrame++;
  if (!didMacroTick && !didHudUpdate && !wasInteractiveCommit && !hasUrgent3D && !isPlacingDrag && !isPhotoMode && minimapFrame % 6 === 0) {
    renderMinimap(minimapCanvas, state, cam, viewportW, viewportH, overlay);
  }
  if (draw3D && simSpeed > 0 && !isPhotoMode) {
    peakLightningAudio = Math.max(peakLightningAudio, renderer3d?.getAudioWeatherSnapshot().lightning ?? 0);
  }
  // One-shot audio telegraph stings on disaster stage transitions
  {
    const disNow = state.activeDisaster;
    const disKey = disNow ? `${disNow.id}:${disNow.stage}` : '';
    if (simSpeed > 0 && !isPhotoMode && disNow && disKey !== lastDisasterAudioKey) {
      if (disNow.stage === 'warning') sound.playAlert();
      else if (disNow.stage === 'impact') {
        if (disNow.kind === 'earthquake') sound.playRoar();
        else sound.playThunder();
      } else if (disNow.stage === 'recovery') sound.playBlessing();
    }
    lastDisasterAudioKey = disKey;
  }
  if (!didMacroTick && minimapFrame % 12 === 0) {
    const center = screenToTileElevated(viewportW / 2, viewportH / 2, state.tiles, cam, viewportW, viewportH, getTerrainMeshCache());
    let waterSamples = 0;
    let urbanSamples = 0;
    let totalSamples = 0;
    let hasHarbor = false;
    for (let dy = -6; dy <= 6; dy += 3) {
      for (let dx = -6; dx <= 6; dx += 3) {
        const stTile = state.tiles[center.ty + dy]?.[center.tx + dx];
        if (!stTile) continue;
        totalSamples++;
        if (stTile.elevation === 0) waterSamples++;
        else if (stTile.structure !== 'none') urbanSamples++;
        const st = stTile.structure;
        if (
          st === 'dock' ||
          st === 'cargo_seaport' ||
          st === 'ferry_terminal' ||
          st === 'cruise_terminal' ||
          st === 'poseidon_harbor'
        ) {
          hasHarbor = true;
        }
      }
    }
    const denom = Math.max(1, totalSamples);
    const wxAudio = renderer3d?.getAudioWeatherSnapshot();
    const dis = state.activeDisaster;
    const audioPaused = simSpeed === 0 || isPhotoMode;
    const earthquake =
      wxAudio?.quakeShake ??
      (dis?.kind === 'earthquake' ? (dis.stage === 'impact' ? 1.0 : dis.stage === 'recovery' ? 0.25 : 0.35) : 0);
    const cueDist = 28;
    const activeFireworks =
      state.effects.some(
        (e) => e.type === 'fireworks' && Math.hypot(e.x - center.tx, e.y - center.ty) <= cueDist
      ) ||
      (state.events ?? []).some(
        (e) => e.kind === 'harbor_fireworks' && e.phase === 'live' && Math.hypot(e.x - center.tx, e.y - center.ty) <= cueDist
      );
    const activeEmergency =
      (state.incidents ?? []).some(
        (inc) => inc.phase !== 'resolved' && Math.hypot(inc.x - center.tx, inc.y - center.ty) <= cueDist
      ) ||
      state.units.some(
        (u) =>
          u.hp > 0 &&
          (u.role === 'fire_engine' || u.role === 'police_car' || u.role === 'medic_cart') &&
          u.orderTargetId !== undefined &&
          Math.hypot(u.x - center.tx, u.y - center.ty) <= cueDist
      );
    const lightning = peakLightningAudio;
    peakLightningAudio = 0;
    sound.updateAmbience(cam.zoom, waterSamples / denom, urbanSamples / denom, {
      rain: wxAudio?.rain ?? 0,
      snow: wxAudio?.snow ?? 0,
      wind: wxAudio?.wind ?? 0.24,
      lightning,
      dayTime: photoDayTimeOverride ?? tourDayOverride ?? state.dayTime,
      nightFactor: wxAudio?.nightFactor ?? 0,
      season: isPhotoMode && photoSeasonOverride ? photoSeasonOverride : state.season,
      earthquake,
      activeFireworks,
      activeEmergency,
      hasHarbor,
      paused: audioPaused,
    });
  }

  startRenderLoop(true);
}

// Pause heavy canvas & simulation work when off-screen (content-visibility) or backgrounded
const viewportWrap = document.querySelector<HTMLElement>('.viewport-wrap');
if (viewportWrap) {
  viewportWrap.addEventListener('contentvisibilityautostatechange', (event) => {
    isViewportSkipped = Boolean((event as { skipped?: boolean }).skipped);
    if (isViewportSkipped) stopRenderLoop();
    else startRenderLoop();
  });

  if (!('contentVisibility' in document.documentElement.style)) {
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          isViewportSkipped = !entry.isIntersecting;
          if (isViewportSkipped) stopRenderLoop();
          else startRenderLoop();
        }
      },
      { rootMargin: '200px' }
    );
    observer.observe(viewportWrap);
  }
}

document.addEventListener('visibilitychange', () => {
  sound.setPageHidden(document.hidden);
  if (document.hidden) {
    stopRenderLoop();
    settleWorldTick();
    if (hasUnsavedChanges) saveWorld(true);
  } else {
    startRenderLoop();
  }
});

window.addEventListener('pagehide', () => {
  settleWorldTick();
  if (hasUnsavedChanges) saveWorld(true);
});

if (typeof window !== 'undefined' && (window.location.hostname === '127.0.0.1' || window.location.hostname === 'localhost')) {
  (window as unknown as Record<string, unknown>).__isoDebug = {
    getState: () => {
      settleWorldTick();
      return state;
    },
    cam,
    /** Starts a fire or crime at the building on (x, y) so dispatch and visuals can be watched (sim/incidents.ts). */
    startIncident: (kind: 'fire' | 'crime', x: number, y: number, severity: 1 | 2 | 3 = 2) => {
      settleWorldTick();
      const t = state.tiles[y]?.[x];
      const o = t?.multiTileOrigin ? state.tiles[t.multiTileOrigin.y]?.[t.multiTileOrigin.x] : t;
      return o ? startIncident(state, kind, o, severity) : null;
    },
    // [feat-budget-emergency]
    /**
     * Starts a power cut, flood or medical call at the building on (x, y) (sim/incidents.ts); a repair crew or an
     * ambulance is dispatched. `fund(id, pct)` sets a service funding slider (sim/budget.ts) for before/after shots.
     */
    startHazard: (kind: 'blackout' | 'flood' | 'medical', x: number, y: number, severity: 1 | 2 | 3 = 2) => {
      const t = state.tiles[y]?.[x];
      const o = t?.multiTileOrigin ? state.tiles[t.multiTileOrigin.y]?.[t.multiTileOrigin.x] : t;
      return o ? startIncident(state, kind, o, severity) : null;
    },
    fund: (id: ServiceFundingId, pct: number) => state.setServiceFunding(id, pct),
    // [/feat-budget-emergency]
    /** Starts a game, concert, parade or exhibition at the venue (or parade start road) on (x, y) (sim/events.ts). */
    startCityEvent: (kind: CityEventKind, x: number, y: number) => {
      settleWorldTick();
      const t = state.tiles[y]?.[x];
      const o = t?.multiTileOrigin ? state.tiles[t.multiTileOrigin.y]?.[t.multiTileOrigin.x] : t;
      return o ? startCityEvent(state, kind, o) : null;
    },
    startCivicSpectacle: (kind: CivicSpectacleKind) => {
      settleWorldTick();
      return state.launchCivicSpectacle(kind);
    },
    // [feat-living-waterfronts]
    /** Starts a regatta, drone show, parade or harbor fireworks around (x, y); returns `{ ok, event | reason }` (sim/spectacles.ts). */
    triggerSpectacle: (kind: SpectacleKindId, x: number, y: number) => {
      settleWorldTick();
      return triggerSpectacle(state, state.chosenCivId, kind, x, y);
    },
    /** Stamps one finished, powered structure (cost and placement rules skipped) so a look can be checked before its sim exists. */
    setStructure: (type: StructureType, x: number, y: number, rot: 0 | 1 | 2 | 3 = 0) => {
      settleWorldTick();
      const r = stampStructure(state, type, x, y, rot);
      if (r) state.markAllRenderDirty();
      return r;
    },
    // [/feat-living-waterfronts]
    // [feat-aviation] stamp a finished, powered modular airport (tier 1..3) at (x, y) for captures; returns its tier
    aviationDemo: (x: number, y: number, tier: 1 | 2 | 3 = 3) => {
      stampAirportDemo(state, x, y, tier);
      state.markAllRenderDirty();
      return computeAirportTier(state.tiles, state.chosenCivId);
    },
    // [/feat-aviation]
    /** Stamps finished offshore wind, heliostat, batteries, arcology, a skybridge and reuse lots at (x, y) for captures. */
    cleanTechDemo: (x: number, y: number) => {
      settleWorldTick();
      return stampCleanTechDemo(state, x, y);
    },
    focusTile: (x: number, y: number, zoom?: number) => {
      centerCameraOnTile(cam, x, y);
      if (typeof zoom === 'number' && Number.isFinite(zoom)) {
        cam.zoom = clampZoom(zoom);
      }
    },
    setDayTime: (t: number) => {
      state.dayTime = t;
      state.autoCycleDay = false;
      hud.updateMetrics(state, true);
    },
    setUnderground: (on: boolean) => toggleUndergroundMode(on ? 'underground' : 'surface'),
    /** 3D is the only renderer now; kept so older capture scripts calling setRenderer3D(true) still run. */
    setRenderer3D: (_on: boolean) => undefined,
    setQuality3D: (q: Quality3D) => renderer3d?.setQuality(q),
    stats3D: () => renderer3d?.getStats() ?? null,
    r3d: () => renderer3d,
    /** ux-tooling hooks for captures/tests. */
    ux: {
      startTour: () => startTour(),
      tourStep: (i: number) => {
        startTour();
        for (let k = 0; k < i; k++) tour.next();
      },
      endTour: () => tour.skip(),
      setOverlays: (f: Partial<DataOverlayFlags>) => ux.setOverlays(f),
      flags: () => ({ ...ux.flags }),
      rotate: (d: -1 | 1) => rotateCamera(d),
      rotating: () => rotTween.active(performance.now()),
      setRotateMs: (ms: number) => {
        rotTweenMs = Math.max(1, ms);
      },
      /** Viewport (canvas) size in CSS px: the space pickAt / followAtScreen coordinates live in. */
      viewport: () => ({ w: viewportW, h: viewportH }),
      inspectBuilding: (x: number, y: number) => openBuildingInspect(x, y),
      closeInspect: () => closeBuildingInspect(),
      openThemeParkStudio: () => themeParkStudio.open(),
      openCoasterDesigner: (x?: number, y?: number) =>
        coasterDesigner.open(x !== undefined && y !== undefined ? { x, y } : null),
      applyCustomCoaster: (x: number, y: number, design: Partial<CustomCoasterDesign>) =>
        state.applyCustomCoasterDesign(x, y, design),
      followAtScreen: (sx: number, sy: number) => tryFollowDynamicAt(sx, sy) || tryFollowSimUnitAt(sx, sy),
      followState: () => (followCam.procedural ? { ...followCam.procedural } : followCam.target ? { ...followCam.target } : null),
      startTelegraphedDisaster: (kind: TelegraphedDisasterKind) => state.startTelegraphedDisaster(kind),
      draftPlanState: () => ({ ...state.draftPlan, itemsCount: state.draftPlan.items.length }),
      overlayTris: () => (dataOverlays ? { traffic: dataOverlays.triangleCount('traffic'), landValue: dataOverlays.triangleCount('landValue'), pollution: dataOverlays.triangleCount('pollution'), buildMs: dataOverlays.lastBuildMs } : null),
      tourSteps: TOUR_STEPS.length,
      /** Screen -> tile exactly as a click would resolve it (honours the rotation tween). */
      pickAt: (sx: number, sy: number) => pickTileAtScreen(sx, sy),
      surfaceHeight: (x: number, z: number) => terrainSurfaceHeightAt(getTerrainMeshCache(), state.tiles, x, z),
    },
    /** Freeze (seconds) or release (null) the visual animation clock so repeated captures match pixel for pixel. */
    freezeTime: (sec: number | null) => {
      frozenTimeSec = sec;
    },
    /** Screenshot prep: pause sim, suppress & close dialogs. */
    shotMode: (on = true) => {
      if (on && tour.active) tour.skip();
      debugNoDilemmas = on;
      simSpeed = on ? 0 : 1;
      // hold the adaptive 3D resolution steady while capturing (slow capture frames would otherwise step it down)
      if (renderer3d) renderer3d.resolutionHold = on;
      if (on) document.querySelector<HTMLButtonElement>('#milestone-banner [aria-label^="Dismiss"]')?.click();
      document.querySelectorAll<HTMLDialogElement>('dialog[open]').forEach((dlg) => dlg.close());
    },
    loadShowcase: () => {
      const next = createShowcaseMetropolis();
      flushBeforeWorldSwap();
      activeSlotId = null;
      saveSlots.setActiveId(null);
      currentMap = { key: 'showcase', label: MAP_PRESET_LABELS.showcase };
      state = next;
      resetUiForNewWorld();
      cam.rotation = 0;
      const cap = state.getChosenCiv().capital ?? { x: Math.floor(MAP_SIZE / 2), y: Math.floor(MAP_SIZE / 2) };
      centerCameraOnTile(cam, cap.x, cap.y);
      cam.zoom = 1.38;
      syncHudPlannerToggles();
      hud.updateMetrics(state, true);
      hud.updateInspector(null, state, routeQueryActive);
    },
  };
}

startRenderLoop();
