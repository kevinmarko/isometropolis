import type { SoundEngine } from '../audio.ts';
import { inBounds } from '../render/isoMath.ts';
import type { GhostInput } from '../render3d/blueprintGhost3d.ts';
import type { Renderer3D } from '../render3d/renderer3d.ts';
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
} from '../sim/blueprints.ts';
import { STRUCTURE_DEFS } from '../sim/constants.ts';
import {
  DRAFT_CLEAR_CONFIRM_MS,
  STAGED_TWIN_REFUSAL,
  draftStageRefusal,
  evaluateDraftPlan,
  isDraftClearArmed,
  pressDraftClear,
  removeDraftItem,
  stageBlueprintIntoDraft,
  type DraftClearArm,
} from '../sim/draftPlan.ts';
import type { WorldState } from '../sim/engine.ts';
import {
  compileMiniParkBlueprint,
  type CompiledParkBlueprint,
  type MiniParkCellKind,
} from '../sim/themeParkMinigame.ts';
import { RUIN_LOSS_WARNING, isUnexploredRuin } from '../sim/tourism.ts';
import {
  CameraState,
  Coord,
  CustomCoasterDesign,
  MAP_SIZE,
  StructureType,
  ThemeParkMiniGameData,
  ToolId,
  ToolPreviewDetails,
} from '../types.ts';
import { BlueprintLibrary, browserStorage as blueprintStorage } from '../ui/blueprintStorage.ts';
import type { BlueprintPanel } from '../ui/blueprintPanel.ts';
import type { CoasterDesignerModal } from '../ui/coasterDesignerModal.ts';
import { DraftDrawer } from '../ui/draftDrawer.ts';
import type { HudView } from '../ui/hud.ts';
import { formatRelocateCost } from '../ui/hud/tileInspector.ts';
import { keyLetter } from '../ui/shortcuts.ts';
import type { ThemeParkMinigameStudio } from '../ui/themeParkMinigameModal.ts';

export interface BlueprintStampSession {
  /** 'build' stamps on click; 'stage' adds the blueprint to the Master Plan, unpaid. */
  mode: 'build' | 'stage';
  bp: Blueprint;
  shown: Blueprint;
  symmetry: BlueprintAxis | null;
  rev: number;
  validation: StampValidation | null;
  cacheKey: string;
  /** Where the last piece went into the Master Plan: the cursor resting there means success, not a refusal. */
  addedAt?: Coord;
}

export interface CustomCoasterStamp {
  design: CustomCoasterDesign;
  rot: 0 | 1 | 2 | 3;
}

export interface ThemeParkStamp {
  design: ThemeParkMiniGameData;
  grid: MiniParkCellKind[][];
  rot: 0 | 1 | 2 | 3;
  plan: CompiledParkBlueprint;
}

export interface RelocateSession {
  srcOrigin: Coord;
  srcW: number;
  srcH: number;
  structure: StructureType;
  label: string;
  rot: 0 | 1 | 2 | 3;
}

export interface StampSessionsDeps {
  getState: () => WorldState;
  getCam: () => CameraState;
  getCanvas: () => HTMLCanvasElement;
  getRenderer3d: () => Renderer3D | null;
  getHud: () => HudView;
  getSound: () => SoundEngine;
  getActiveTool: () => ToolId;
  getHoverTile: () => Coord | null;
  isDraggingOrBoxSelecting: () => boolean;
  cancelPointerGestures: (includePan: boolean) => void;
  closeLineBuilder: () => void;
  closeAllPopovers: (except?: HTMLElement | null) => void;
  toolCursor: () => string;
  updatePreview: () => void;
  refreshInspector: () => void;
  refreshCityHallIfOpen: () => void;
  setSelectedTile: (c: Coord | null) => void;
  openBuildingInspect?: (x: number, y: number) => void;
  closeBuildingInspect?: () => void;
  markUnsaved: () => void;
  markInteractiveCommit: () => void;
  flyTo: (x: number, y: number, zoom: number, ms?: number) => void;
  jumpCamera: (x: number, y: number) => void;
  setPreviewFromBlueprint: (label: string, details: ToolPreviewDetails | null) => void;
}

export function createStampSessionsController(deps: StampSessionsDeps) {
  let activeThemeParkStamp: ThemeParkStamp | null = null;
  let activeCustomCoasterStamp: CustomCoasterStamp | null = null;
  let activeBlueprintStamp: BlueprintStampSession | null = null;
  let activeRelocate: RelocateSession | null = null;
  let blueprintCapture: { anchor: Coord | null; end: Coord | null; dragging: boolean } | null = null;
  let blueprintGhostInput: GhostInput | null = null;
  let relocateGhostInput: GhostInput | null = null;
  let blueprintCaptureKey = '';
  let draftPlanGhostInput: GhostInput | null = null;
  let lastDraftAffordable = false;
  let draftClearArm: DraftClearArm | null = null;
  let draftClearTimer: number | null = null;

  const blueprintLibrary = new BlueprintLibrary(blueprintStorage());
  blueprintLibrary.load();
  let blueprintPanelInst: BlueprintPanel | null = null;
  let blueprintPanelLoading: Promise<BlueprintPanel> | null = null;
  const loadBlueprintPanel = (): Promise<BlueprintPanel> => {
    if (blueprintPanelInst) return Promise.resolve(blueprintPanelInst);
    if (!blueprintPanelLoading) {
      blueprintPanelLoading = import('../ui/blueprintPanel.ts')
        .then(({ BlueprintPanel: Ctor }) => {
          blueprintPanelInst = new Ctor({
            library: blueprintLibrary,
            onStartCapture: () => armBlueprintCapture(),
            onStartStamp: (bp, symmetry) => armBlueprintStamp(bp, symmetry),
            onStageToDraft: (bp, symmetry) => armBlueprintStamp(bp, symmetry, 'stage'),
            announce: (m) => deps.getHud().announce(m),
            playClick: () => deps.getSound().playClick(),
          });
          return blueprintPanelInst;
        })
        .catch((err) => {
          blueprintPanelLoading = null;
          throw err;
        });
    }
    return blueprintPanelLoading;
  };
  let blueprintOpenSeq = 0;
  const blueprintPanel = {
    open: () => {
      const seq = ++blueprintOpenSeq;
      void loadBlueprintPanel()
        .then((p) => {
          if (seq === blueprintOpenSeq) p.open();
        })
        .catch((err) => {
          console.error('[blueprintPanel] failed to load', err);
          deps.getHud().announce('Blueprint Library failed to load. Please retry.');
        });
    },
    showCapture: (result: Parameters<BlueprintPanel['showCapture']>[0]) => {
      void loadBlueprintPanel()
        .then((p) => p.showCapture(result))
        .catch((err) => {
          console.error('[blueprintPanel] failed to load', err);
          deps.getHud().announce('Blueprint Library failed to load. Please retry.');
        });
    },
  };

  /** The "List" in the Master Plan bar. */
  const draftDrawer = new DraftDrawer({
    onShow: (id) => {
      const state = deps.getState();
      const item = state.draftPlan.items.find((it) => it.id === id);
      const tiles = item?.tiles.filter((c) => c.x >= 0 && c.y >= 0 && c.x < MAP_SIZE && c.y < MAP_SIZE) ?? [];
      if (!item || tiles.length === 0) return;
      const xs = tiles.map((c) => c.x);
      const ys = tiles.map((c) => c.y);
      const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
      const span = Math.max(x1 - x0, y1 - y0);
      deps.flyTo(Math.round((x0 + x1) / 2), Math.round((y0 + y1) / 2), Math.min(2.2, Math.max(0.9, 18 / (span + 6))), 700);
      deps.getHud().announce(`Showing "${item.label}" on the map.`);
      deps.getSound().playClick();
    },
    onRemove: (id) => {
      const state = deps.getState();
      const gone = removeDraftItem(state.draftPlan, id);
      if (!gone) return;
      deps.markUnsaved();
      syncDraftPlanUI();
      if (activeBlueprintStamp) activeBlueprintStamp.cacheKey = ''; // the room left in the plan changed
      deps.updatePreview();
      deps.getHud().announce(`Removed "${gone.label}" from the plan.`);
      deps.getSound().playClick();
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

  function handleDraftClearClick(): void {
    const state = deps.getState();
    const hud = deps.getHud();
    const sound = deps.getSound();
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
    deps.markUnsaved();
    syncDraftPlanUI();
    hud.announce('Cleared all staged Master Plan ghosts.');
    sound.playClick();
  }

  function syncDraftPlanUI(): void {
    const state = deps.getState();
    const hud = deps.getHud();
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

  function toggleDraftPlanMode(force?: boolean): void {
    const state = deps.getState();
    const next = force !== undefined ? force : !state.draftPlan.active;
    if (next && blueprintsActive()) cancelBlueprintModes(true);
    if (next) deps.closeAllPopovers();
    state.draftPlan.active = next;
    setDraftClearArm(null);
    syncDraftPlanUI();
    deps.getHud().announce(
      next
        ? 'Master Plan Ghost Mode ON — sketch roads, transit, zones & buildings without spending funds yet.'
        : 'Master Plan Ghost Mode paused (staged ghosts remain until committed or cleared).'
    );
    deps.getSound().playClick();
  }

  function syncCustomCoasterStampBanner(): void {
    if (!activeCustomCoasterStamp) return;
    const { design, rot } = activeCustomCoasterStamp;
    const nameEl = document.getElementById('banner-tool-name');
    const descEl = document.getElementById('banner-tool-desc');
    const def = STRUCTURE_DEFS.roller_coaster;
    const costText = deps.getState().infiniteMana
      ? 'Free (Inf. Mana)'
      : `${def.woodCost}🪵 ${def.stoneCost}🪨 ${def.goldCost}🪙`;
    if (nameEl) nameEl.textContent = `🎢 Place Custom Coaster: ${design.name} (4×4 · ${rot * 90}°)`;
    if (descEl) {
      descEl.textContent = `Custom 3D Roller Coaster (${costText}) — Click flat open land to construct · Press R to rotate · Esc or Right-click to cancel`;
    }
  }

  function armCustomCoasterStamp(design: CustomCoasterDesign): void {
    if (deps.isDraggingOrBoxSelecting()) deps.cancelPointerGestures(false);
    deps.closeLineBuilder();
    activeThemeParkStamp = null;
    activeRelocate = null;
    relocateGhostInput = null;
    cancelBlueprintModes(true);
    syncDraftPlanUI();
    activeCustomCoasterStamp = { design: { ...design }, rot: 0 };
    syncCustomCoasterStampBanner();
    const canvas = deps.getCanvas();
    canvas.style.cursor = 'crosshair';
    const clearBtnFocus = () => {
      const el = document.activeElement as HTMLElement | null;
      if (el && el !== document.body && el !== canvas) el.blur();
    };
    clearBtnFocus();
    requestAnimationFrame(clearBtnFocus);
    deps.updatePreview();
    deps.getHud().announce(`Armed Custom 3D Coaster "${design.name}" (4×4). Click flat land to build, or press R to rotate.`);
    deps.getSound().playClick();
  }

  function cancelCustomCoasterStamp(silent = false): void {
    if (!activeCustomCoasterStamp) return;
    activeCustomCoasterStamp = null;
    deps.getHud().syncToolSelection(deps.getActiveTool(), deps.getState());
    deps.getCanvas().style.cursor = deps.toolCursor();
    deps.updatePreview();
    if (!silent) {
      deps.getHud().announce('Cancelled Custom Coaster placement.');
      deps.getSound().playClick();
    }
  }

  function rotateCustomCoasterStamp(): void {
    if (!activeCustomCoasterStamp) return;
    const nextRot = ((activeCustomCoasterStamp.rot + 1) % 4) as 0 | 1 | 2 | 3;
    activeCustomCoasterStamp.rot = nextRot;
    syncCustomCoasterStampBanner();
    deps.updatePreview();
    deps.getHud().announce(`Rotated Custom Coaster (${nextRot * 90}°)`);
    deps.getSound().playClick();
  }

  function syncThemeParkStampBanner(): void {
    if (!activeThemeParkStamp) return;
    const { plan, rot } = activeThemeParkStamp;
    const nameEl = document.getElementById('banner-tool-name');
    const descEl = document.getElementById('banner-tool-desc');
    const costText = deps.getState().infiniteMana
      ? 'Free (Inf. Mana)'
      : `${plan.woodCost}🪵 ${plan.stoneCost}🪨 ${plan.goldCost}🪙`;
    if (nameEl) nameEl.textContent = `🏗️ Place Mini-Park Blueprint (${plan.width}×${plan.height} · ${rot * 90}°)`;
    if (descEl) {
      descEl.textContent = `${plan.attractionsLabel} (${costText}) — Click flat open land to construct · Press R to rotate · Esc or Right-click to cancel`;
    }
  }

  function armThemeParkStamp(design: ThemeParkMiniGameData, grid: MiniParkCellKind[][]): void {
    if (deps.isDraggingOrBoxSelecting()) deps.cancelPointerGestures(false);
    deps.closeLineBuilder();
    activeRelocate = null;
    relocateGhostInput = null;
    cancelBlueprintModes(true);
    syncDraftPlanUI();
    const plan = compileMiniParkBlueprint(grid, 0);
    activeThemeParkStamp = { design, grid, rot: 0, plan };
    syncThemeParkStampBanner();
    const canvas = deps.getCanvas();
    canvas.style.cursor = 'crosshair';
    const clearBtnFocus = () => {
      const el = document.activeElement as HTMLElement | null;
      if (el && el !== document.body && el !== canvas) el.blur();
    };
    clearBtnFocus();
    requestAnimationFrame(clearBtnFocus);
    deps.updatePreview();
    deps.getHud().announce(`Armed Mini-Park Blueprint (${plan.width}×${plan.height}). Click open flat land to build, or press R to rotate.`);
    deps.getSound().playClick();
  }

  function cancelThemeParkStamp(silent = false): void {
    if (!activeThemeParkStamp) return;
    activeThemeParkStamp = null;
    deps.getHud().syncToolSelection(deps.getActiveTool(), deps.getState());
    deps.getCanvas().style.cursor = deps.toolCursor();
    deps.updatePreview();
    if (!silent) {
      deps.getHud().announce('Cancelled Mini-Park Blueprint placement.');
      deps.getSound().playClick();
    }
  }

  function rotateThemeParkStamp(): void {
    if (!activeThemeParkStamp) return;
    const nextRot = ((activeThemeParkStamp.rot + 1) % 4) as 0 | 1 | 2 | 3;
    activeThemeParkStamp.rot = nextRot;
    activeThemeParkStamp.plan = compileMiniParkBlueprint(activeThemeParkStamp.grid, nextRot);
    syncThemeParkStampBanner();
    deps.updatePreview();
    deps.getHud().announce(`Rotated Mini-Park Blueprint (${nextRot * 90}°)`);
    deps.getSound().playClick();
  }

  function blueprintsActive(): boolean {
    return activeBlueprintStamp !== null || blueprintCapture !== null;
  }

  function blueprintAffordableNow(c: StampValidation['cost']): boolean {
    const state = deps.getState();
    if (state.infiniteMana) return true;
    const civ = state.getChosenCiv();
    return c.gold <= civ.gold && c.wood <= civ.wood && c.stone <= civ.stone && c.faith <= state.faith;
  }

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
    deps.setPreviewFromBlueprint('', null);
    deps.getHud().syncToolSelection(deps.getActiveTool(), deps.getState());
    deps.getCanvas().style.cursor = deps.toolCursor();
    deps.updatePreview();
    if (!silent) {
      deps.getHud().announce(
        stampMode === 'stage'
          ? 'Finished placing blueprints in the Master Plan.'
          : stampMode === 'build'
            ? 'Cancelled the blueprint stamp.'
            : 'Cancelled the blueprint capture.'
      );
      deps.getSound().playClick();
    }
  }

  function armBlueprintStamp(bp: Blueprint, symmetry: BlueprintAxis | null, mode: BlueprintStampSession['mode'] = 'build'): void {
    if (deps.isDraggingOrBoxSelecting()) deps.cancelPointerGestures(false);
    deps.closeLineBuilder();
    activeThemeParkStamp = null;
    activeCustomCoasterStamp = null;
    activeRelocate = null;
    relocateGhostInput = null;
    blueprintCapture = null;
    blueprintGhostInput = null;
    activeBlueprintStamp = { mode, bp, shown: bp, symmetry, rev: 0, validation: null, cacheKey: '' };
    const canvas = deps.getCanvas();
    canvas.style.cursor = 'crosshair';
    const clearBtnFocus = () => {
      const el = document.activeElement as HTMLElement | null;
      if (el && el !== document.body && el !== canvas) el.blur();
    };
    clearBtnFocus();
    requestAnimationFrame(clearBtnFocus);
    deps.updatePreview();
    deps.getHud().announce(
      mode === 'stage'
        ? `Placing "${bp.name}" in the Master Plan. Click to add it; nothing is paid yet. Q and E turn it, X and Y flip it, M adds its mirror image, Esc finishes.`
        : `Armed blueprint "${bp.name}". Click to stamp it. Q and E turn it, X and Y flip it, M adds its mirror image, Esc cancels.`
    );
    deps.getSound().playClick();
  }

  function armBlueprintCapture(): void {
    if (deps.isDraggingOrBoxSelecting()) deps.cancelPointerGestures(false);
    deps.closeLineBuilder();
    activeThemeParkStamp = null;
    activeCustomCoasterStamp = null;
    activeRelocate = null;
    relocateGhostInput = null;
    activeBlueprintStamp = null;
    blueprintCapture = { anchor: null, end: null, dragging: false };
    blueprintGhostInput = null;
    blueprintCaptureKey = '';
    deps.getCanvas().style.cursor = 'crosshair';
    deps.updatePreview();
    deps.getHud().announce(`Drag across your city to pick the area to copy (up to ${MAX_CAPTURE_SIDE} by ${MAX_CAPTURE_SIDE} tiles). Esc cancels.`);
    deps.getSound().playClick();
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

  function syncRelocateBanner(desc?: string): void {
    if (!activeRelocate) return;
    const nameEl = document.getElementById('banner-tool-name');
    const descEl = document.getElementById('banner-tool-desc');
    if (nameEl) {
      nameEl.textContent = `Relocating ${activeRelocate.label} (${activeRelocate.rot * 90}°)`;
    }
    if (descEl) {
      descEl.textContent =
        desc ??
        `Click a new spot · R rotate · Esc/right-click cancel`;
    }
  }

  function startRelocateSession(x: number, y: number): boolean {
    const state = deps.getState();
    const hud = deps.getHud();
    const sound = deps.getSound();
    const src = state.canRelocateSource(x, y);
    if (!src.ok) {
      hud.announceFailure(src.reason ?? 'This building cannot be relocated.');
      sound.playAlert();
      return false;
    }
    if (deps.isDraggingOrBoxSelecting()) deps.cancelPointerGestures(false);
    deps.closeLineBuilder();
    deps.closeAllPopovers();
    deps.closeBuildingInspect?.();
    activeThemeParkStamp = null;
    activeCustomCoasterStamp = null;
    cancelBlueprintModes(true);
    syncDraftPlanUI();
    activeRelocate = {
      srcOrigin: { ...src.origin },
      srcW: src.w,
      srcH: src.h,
      structure: src.structure,
      label: src.label,
      rot: src.rot,
    };
    relocateGhostInput = null;
    const canvas = deps.getCanvas();
    canvas.style.cursor = 'crosshair';
    const clearBtnFocus = () => {
      const el = document.activeElement as HTMLElement | null;
      if (el && el !== document.body && el !== canvas) el.blur();
    };
    clearBtnFocus();
    requestAnimationFrame(clearBtnFocus);
    deps.updatePreview();
    hud.announce(`Relocating ${src.label} — click a new spot · R to rotate · Esc or right-click to cancel`);
    sound.playClick();
    return true;
  }

  function cancelRelocateSession(silent = false): void {
    if (!activeRelocate) return;
    activeRelocate = null;
    relocateGhostInput = null;
    deps.setPreviewFromBlueprint('', null);
    deps.getHud().syncToolSelection(deps.getActiveTool(), deps.getState());
    deps.getCanvas().style.cursor = deps.toolCursor();
    deps.updatePreview();
    if (!silent) {
      deps.getHud().announce('Cancelled building relocation.');
      deps.getSound().playClick();
    }
  }

  function rotateRelocateSession(): void {
    if (!activeRelocate) return;
    activeRelocate.rot = ((activeRelocate.rot + 1) % 4) as 0 | 1 | 2 | 3;
    deps.updatePreview();
    deps.getHud().announce(`Rotated ${activeRelocate.label} (${activeRelocate.rot * 90}°)`);
    deps.getSound().playClick();
  }

  function isRelocateActive(): boolean {
    return activeRelocate !== null;
  }

  function updateRelocatePreview(hoverTile?: Coord | null): void {
    const session = activeRelocate;
    if (!session) return;
    const state = deps.getState();
    const cursor = hoverTile === undefined ? deps.getHoverTile() : hoverTile;
    const cellMap = new Map<string, GhostInput['tiles'][number]>();
    for (let dy = 0; dy < session.srcH; dy++) {
      for (let dx = 0; dx < session.srcW; dx++) {
        const sx = session.srcOrigin.x + dx;
        const sy = session.srcOrigin.y + dy;
        if (inBounds(sx, sy)) {
          cellMap.set(`${sx},${sy}`, { x: sx, y: sy, state: 'select' });
        }
      }
    }
    if (!cursor) {
      relocateGhostInput = { tiles: [...cellMap.values()], outline: null };
      deps.setPreviewFromBlueprint('', null);
      syncRelocateBanner();
      return;
    }
    const preview = state.canRelocateTo(
      session.srcOrigin.x,
      session.srcOrigin.y,
      cursor.x,
      cursor.y,
      session.rot
    );
    let validTiles = 0;
    for (const c of preview.cells) {
      if (!inBounds(c.x, c.y)) continue;
      if (c.ok) validTiles++;
      // Overwrite overlapping source cells so green/red target feedback takes priority over cyan select highlight.
      cellMap.set(`${c.x},${c.y}`, { x: c.x, y: c.y, state: c.ok ? 'ok' : 'blocked' });
    }
    relocateGhostInput = {
      tiles: [...cellMap.values()],
      outline: { x: preview.origin.x, y: preview.origin.y, w: preview.w, h: preview.h },
    };
    const free = state.infiniteMana;
    const label = preview.ok
      ? `Relocate ${session.label}`
      : `⚠️ ${preview.reason ?? `Cannot place ${session.label} here`}`;
    deps.setPreviewFromBlueprint(label, {
      totalFaith: 0,
      woodCost: free ? 0 : preview.cost.wood,
      stoneCost: free ? 0 : preview.cost.stone,
      goldCost: free ? 0 : preview.cost.gold,
      housingDelta: 0,
      jobsDelta: 0,
      validTiles,
      label,
      warning: preview.ok ? undefined : preview.reason,
    });
    const costText = free ? 'Free (Inf. Mana)' : formatRelocateCost(preview.cost);
    syncRelocateBanner(
      preview.ok
        ? `Click to move here (${costText}) · R rotate · Esc/right-click cancel`
        : `${preview.reason ?? 'Blocked here'} · R rotate · Esc/right-click cancel`
    );
  }

  function handleRelocateClick(tx: number, ty: number): void {
    const session = activeRelocate;
    if (!session) return;
    const state = deps.getState();
    const hud = deps.getHud();
    const sound = deps.getSound();
    const res = state.relocateBuilding(session.srcOrigin.x, session.srcOrigin.y, tx, ty, session.rot);
    if (!res.ok) {
      sound.playClick();
      hud.announceFailure(res.reason ?? 'Cannot relocate this building here.');
      return;
    }
    sound.playPlace(Math.max(1, session.srcW * session.srcH));
    activeRelocate = null;
    relocateGhostInput = null;
    deps.setPreviewFromBlueprint('', null);
    if (res.newOrigin) deps.setSelectedTile({ ...res.newOrigin });
    deps.markUnsaved();
    deps.markInteractiveCommit();
    deps.getRenderer3d()?.markInteractiveCommit();
    hud.syncToolSelection(deps.getActiveTool(), state);
    deps.getCanvas().style.cursor = deps.toolCursor();
    hud.updateMetrics(state, true);
    deps.refreshInspector();
    deps.refreshCityHallIfOpen();
    if (res.newOrigin) deps.openBuildingInspect?.(res.newOrigin.x, res.newOrigin.y);
    deps.updatePreview();
    const dest = res.newOrigin ?? { x: tx, y: ty };
    const paid = res.cost && !state.infiniteMana ? formatRelocateCost(res.cost) : 'Free';
    const msg = paid === 'Free' ? `Moved ${session.label} to (${dest.x}, ${dest.y}) (free).` : `Moved ${session.label} to (${dest.x}, ${dest.y}) for ${paid}.`;
    hud.announce(msg);
    hud.showToast(msg, 3200);
  }

  function isUnexploredRuinAt(x: number, y: number): boolean {
    const t = deps.getState().tiles[y]?.[x];
    return Boolean(t && isUnexploredRuin(t));
  }

  function updateBlueprintPreview(): void {
    const state = deps.getState();
    const hoverTile = deps.getHoverTile();
    const cap = blueprintCapture;
    if (cap) {
      deps.setPreviewFromBlueprint('', null);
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
      deps.setPreviewFromBlueprint('', null);
      syncBlueprintBanner('Move over the map to place it. Click to stamp · Q/E turn · X/Y flip · M mirrored pair · Esc or right-click cancels');
      return;
    }
    const shape = blueprintStampShape(s);
    const origin = originForCursor(shape, hoverTile);
    const key = `${origin.x},${origin.y}|${s.rev}|${s.symmetry ?? ''}|${state.renderDirtyVersion}|${state.chosenCivId}`;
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
    const label = staging
      ? justAdded ? '✅ Added to the Master Plan' : stageRefusal ? `⚠️ ${stageRefusal}` : `📝 ${toBuild}`
      : v.canStamp ? `📐 ${describeValidation(v)}` : `⚠️ ${describeValidation(v)}`;
    deps.setPreviewFromBlueprint(label, {
      totalFaith: free ? 0 : v.cost.faith,
      woodCost: free ? 0 : v.cost.wood,
      stoneCost: free ? 0 : v.cost.stone,
      goldCost: free ? 0 : v.cost.gold,
      housingDelta: 0,
      jobsDelta: 0,
      validTiles: v.okTiles,
      label,
      // A blueprint that builds over an unexplored ruin loses its relic, the same as any other build.
      warning: v.tiles.some((t) => t.ok && !t.noop && isUnexploredRuinAt(t.x, t.y)) ? RUIN_LOSS_WARNING : undefined,
    });
    const costText = free ? 'Free (Inf. Mana)' : `${v.cost.gold} gold, ${v.cost.stone} stone, ${v.cost.wood} wood`;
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
    const hoverTile = deps.getHoverTile();
    if (!s || !hoverTile) return;
    const state = deps.getState();
    const hud = deps.getHud();
    const shape = blueprintStampShape(s);
    const origin = originForCursor(shape, hoverTile);
    if (s.mode === 'stage') {
      // What goes into the plan is the shape on screen, already turned, flipped and mirrored.
      const refusal = draftStageRefusal(state.draftPlan, shape, origin);
      if (refusal) {
        hud.announceFailure(refusal);
        deps.getSound().playAlert();
        return;
      }
      stageBlueprintIntoDraft(state.draftPlan, shape, origin);
      s.addedAt = { x: origin.x, y: origin.y };
      state.draftPlan.active = true;
      deps.markUnsaved();
      syncDraftPlanUI();
      deps.updatePreview();
      hud.announce(`Added "${s.bp.name}" to the Master Plan. Click to add another, or press Esc to finish.`);
      deps.getSound().playClick();
      return;
    }
    const res = applyStamp(state, shape, origin, state.chosenCivId, { label: `Blueprint: ${s.bp.name}` });
    if (!res.ok) {
      hud.announceFailure(res.message);
      deps.getSound().playAlert();
      return;
    }
    deps.markUnsaved();
    deps.markInteractiveCommit();
    deps.getRenderer3d()?.markInteractiveCommit();
    deps.getSound().playPlace(Math.max(1, res.placedTiles));
    hud.updateMetrics(state, true);
    deps.refreshInspector();
    s.cacheKey = '';
    deps.updatePreview();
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
    deps.getCanvas().style.cursor = deps.toolCursor();
    const state = deps.getState();
    deps.getHud().syncToolSelection(deps.getActiveTool(), state);
    deps.updatePreview();
    const result = captureBlueprint(state, rect, state.chosenCivId, {
      name: `Block ${blueprintLibrary.size + 1}`,
      createdAt: Date.now(),
    });
    if (!result.ok) {
      deps.getHud().announceFailure(result.summary);
      deps.getSound().playAlert();
    } else {
      deps.getSound().playBlessing();
    }
    window.setTimeout(() => blueprintPanel.showCapture(result), 60);
  }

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
    const hud = deps.getHud();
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
    deps.getSound().playClick();
    deps.updatePreview();
    return true;
  }

  let coasterDesignerInst: CoasterDesignerModal | null = null;
  let coasterDesignerLoading: Promise<CoasterDesignerModal> | null = null;
  const loadCoasterDesigner = (): Promise<CoasterDesignerModal> => {
    if (coasterDesignerInst) return Promise.resolve(coasterDesignerInst);
    if (!coasterDesignerLoading) {
      coasterDesignerLoading = import('../ui/coasterDesignerModal.ts')
        .then(({ CoasterDesignerModal: Ctor }) => {
          coasterDesignerInst = new Ctor({
            getState: deps.getState,
            onUpdateExisting: (coord, design) => {
              const state = deps.getState();
              const hud = deps.getHud();
              const res = state.applyCustomCoasterDesign(coord.x, coord.y, design);
              if (!res.ok) return { ok: false, reason: res.reason };
              deps.markUnsaved();
              deps.markInteractiveCommit();
              hud.updateMetrics(state, true);
              deps.refreshInspector();
              deps.refreshCityHallIfOpen();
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
            playClick: () => deps.getSound().playClick(),
            playSuccess: () => deps.getSound().playBlessing(),
            playAlert: () => deps.getSound().playAlert(),
          });
          return coasterDesignerInst;
        })
        .catch((err) => {
          coasterDesignerLoading = null;
          throw err;
        });
    }
    return coasterDesignerLoading;
  };
  let coasterOpenSeq = 0;
  const coasterDesigner = {
    open: (coord: Coord | null, seed?: Parameters<CoasterDesignerModal['open']>[1]) => {
      const seq = ++coasterOpenSeq;
      void loadCoasterDesigner()
        .then((m) => {
          if (seq === coasterOpenSeq) m.open(coord, seed);
        })
        .catch((err) => {
          console.error('[coasterDesigner] failed to load', err);
          deps.getHud().announce('Coaster Designer failed to load. Please retry.');
        });
    },
    close: () => {
      coasterOpenSeq++;
      coasterDesignerInst?.close();
    },
  };

  let themeParkStudioInst: ThemeParkMinigameStudio | null = null;
  let themeParkStudioLoading: Promise<ThemeParkMinigameStudio> | null = null;
  const loadThemeParkStudio = (): Promise<ThemeParkMinigameStudio> => {
    if (themeParkStudioInst) return Promise.resolve(themeParkStudioInst);
    if (!themeParkStudioLoading) {
      themeParkStudioLoading = import('../ui/themeParkMinigameModal.ts')
        .then(({ ThemeParkMinigameStudio: Ctor }) => {
          themeParkStudioInst = new Ctor({
            getState: deps.getState,
            onApplied: (design) => {
              const state = deps.getState();
              deps.markUnsaved();
              deps.getHud().updateMetrics(state, true);
              deps.refreshInspector();
              deps.refreshCityHallIfOpen();
              deps.getHud().announce(`Mini-Park Blueprint (★${design.stars} · ${design.rating}/100) applied to 3D city!`);
            },
            onStartMapPlace: (design, grid) => {
              const cd = document.getElementById('city-dialog') as HTMLDialogElement | null;
              if (cd?.open) cd.close();
              armThemeParkStamp(design, grid);
            },
            onAutoBuild: (design) => {
              const cd = document.getElementById('city-dialog') as HTMLDialogElement | null;
              if (cd?.open) cd.close();
              const state = deps.getState();
              const hud = deps.getHud();
              const civ = state.getChosenCiv();
              const res = state.autoBuildThemeParkBlueprint(civ.id, design);
              if (!res.ok) {
                return { ok: false, reason: res.reason };
              }
              activeThemeParkStamp = null;
              deps.markUnsaved();
              deps.markInteractiveCommit();
              const cam = deps.getCam();
              if (res.center) {
                deps.jumpCamera(res.center.x + 0.5, res.center.y + 0.5);
                cam.zoom = Math.max(cam.zoom, 1.5);
              }
              if (res.focusTile) {
                deps.setSelectedTile({ ...res.focusTile });
              }
              hud.updateMetrics(state, true);
              deps.refreshInspector();
              deps.refreshCityHallIfOpen();
              deps.updatePreview();
              requestAnimationFrame(() => {
                const el = document.activeElement as HTMLElement | null;
                if (el && el !== document.body && el !== deps.getCanvas()) el.blur();
              });
              deps.getSound().playBlessing();
              const roadNote = res.roadConnectedTiles > 0 ? ' + street link' : '';
              const msg = `⚡ Built Mini-Park Blueprint (${res.placedCount} structures${roadNote}) in ${civ.name}!`;
              hud.announce(msg);
              hud.showToast(msg, 3800);
              return { ok: true, summary: msg };
            },
            playClick: () => deps.getSound().playClick(),
            playSuccess: () => deps.getSound().playBlessing(),
            playAlert: () => deps.getSound().playAlert(),
          });
          return themeParkStudioInst;
        })
        .catch((err) => {
          themeParkStudioLoading = null;
          throw err;
        });
    }
    return themeParkStudioLoading;
  };
  let themeParkOpenSeq = 0;
  const themeParkStudio = {
    open: () => {
      const seq = ++themeParkOpenSeq;
      void loadThemeParkStudio()
        .then((m) => {
          if (seq === themeParkOpenSeq) m.open();
        })
        .catch((err) => {
          console.error('[themeParkStudio] failed to load', err);
          deps.getHud().announce('Mini-Park Studio failed to load. Please retry.');
        });
    },
    close: () => {
      themeParkOpenSeq++;
      themeParkStudioInst?.close();
    },
  };

  return {
    blueprintLibrary,
    blueprintPanel,
    coasterDesigner,
    themeParkStudio,
    getActiveThemeParkStamp: () => activeThemeParkStamp,
    clearActiveThemeParkStamp: () => {
      activeThemeParkStamp = null;
    },
    getActiveCustomCoasterStamp: () => activeCustomCoasterStamp,
    clearActiveCustomCoasterStamp: () => {
      activeCustomCoasterStamp = null;
    },
    getActiveBlueprintStamp: () => activeBlueprintStamp,
    getActiveRelocate: () => activeRelocate,
    clearActiveRelocate: () => {
      activeRelocate = null;
      relocateGhostInput = null;
    },
    isRelocateActive,
    startRelocateSession,
    cancelRelocateSession,
    rotateRelocateSession,
    handleRelocateClick,
    updateRelocatePreview,
    hasActiveStamp: () => Boolean(activeThemeParkStamp || activeCustomCoasterStamp || blueprintsActive() || activeRelocate),
    cancelAll: () => {
      activeThemeParkStamp = null;
      activeCustomCoasterStamp = null;
      activeRelocate = null;
      relocateGhostInput = null;
      cancelBlueprintModes(true);
    },
    getBlueprintCapture: () => blueprintCapture,
    getBlueprintGhostInput: () => relocateGhostInput ?? blueprintGhostInput,
    setBlueprintGhostInput: (g: GhostInput | null) => {
      blueprintGhostInput = g;
    },
    getDraftPlanGhostInput: () => draftPlanGhostInput,
    resetLastDraftAffordable: () => {
      lastDraftAffordable = false;
    },
    syncDraftPlanUI,
    toggleDraftPlanMode,
    handleDraftClearClick,
    setDraftClearArm,
    armCustomCoasterStamp,
    cancelCustomCoasterStamp,
    rotateCustomCoasterStamp,
    armThemeParkStamp,
    cancelThemeParkStamp,
    rotateThemeParkStamp,
    blueprintAffordableNow,
    checkBlueprintAffordabilityChanged: () => {
      const bs = activeBlueprintStamp;
      return Boolean(bs?.validation && blueprintAffordableNow(bs.validation.cost) !== bs.validation.affordable);
    },
    blueprintsActive,
    cancelBlueprintModes,
    armBlueprintStamp,
    armBlueprintCapture,
    updateBlueprintPreview,
    commitBlueprintStamp,
    finishBlueprintCapture,
    handleBlueprintKey,
  };
}
