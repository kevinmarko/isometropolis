import type { SoundEngine } from '../audio.ts';
import { centerCameraOnTile, inBounds } from '../render/isoMath.ts';
import type { GhostInput } from '../render3d/blueprintGhost3d.ts';
import { cameraLookTarget } from '../render3d/isoCamera.ts';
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
import { evaluateDraftPlan, stageBlueprintIntoDraft } from '../sim/draftPlan.ts';
import type { WorldState } from '../sim/engine.ts';
import {
  compileMiniParkBlueprint,
  type CompiledParkBlueprint,
  type MiniParkCellKind,
} from '../sim/themeParkMinigame.ts';
import {
  CameraState,
  Coord,
  CustomCoasterDesign,
  MAP_SIZE,
  ThemeParkMiniGameData,
  ToolId,
  ToolPreviewDetails,
} from '../types.ts';
import { BlueprintLibrary, BlueprintPanel, browserStorage as blueprintStorage } from '../ui/blueprintPanel.ts';
import { CoasterDesignerModal } from '../ui/coasterDesignerModal.ts';
import type { HudView } from '../ui/hud.ts';
import { ThemeParkMinigameStudio } from '../ui/themeParkMinigameModal.ts';

export interface BlueprintStampSession {
  bp: Blueprint;
  shown: Blueprint;
  symmetry: BlueprintAxis | null;
  rev: number;
  validation: StampValidation | null;
  cacheKey: string;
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
  markUnsaved: () => void;
  markInteractiveCommit: () => void;
  setPreviewFromBlueprint: (label: string, details: ToolPreviewDetails | null) => void;
}

export function createStampSessionsController(deps: StampSessionsDeps) {
  let activeThemeParkStamp: ThemeParkStamp | null = null;
  let activeCustomCoasterStamp: CustomCoasterStamp | null = null;
  let activeBlueprintStamp: BlueprintStampSession | null = null;
  let blueprintCapture: { anchor: Coord | null; end: Coord | null; dragging: boolean } | null = null;
  let blueprintGhostInput: GhostInput | null = null;
  let blueprintCaptureKey = '';
  let draftPlanGhostInput: GhostInput | null = null;
  let lastDraftAffordable = false;

  const blueprintLibrary = new BlueprintLibrary(blueprintStorage());
  blueprintLibrary.load();
  const blueprintPanel = new BlueprintPanel({
    library: blueprintLibrary,
    onStartCapture: () => armBlueprintCapture(),
    onStartStamp: (bp, symmetry) => armBlueprintStamp(bp, symmetry),
    onStageToDraft: (bp) => {
      if (blueprintsActive()) cancelBlueprintModes(true);
      const state = deps.getState();
      state.draftPlan.active = true;
      const look = deps.getRenderer3d() ? cameraLookTarget(deps.getCam()) : null;
      const rawX = Math.floor(look?.x ?? MAP_SIZE / 2) - Math.floor(bp.width / 2);
      const rawY = Math.floor(look?.z ?? MAP_SIZE / 2) - Math.floor(bp.height / 2);
      const maxX = Math.max(0, MAP_SIZE - bp.width);
      const maxY = Math.max(0, MAP_SIZE - bp.height);
      const origin = {
        x: Math.max(0, Math.min(maxX, rawX)),
        y: Math.max(0, Math.min(maxY, rawY)),
      };
      const staged = stageBlueprintIntoDraft(state.draftPlan, bp, origin);
      deps.markUnsaved();
      syncDraftPlanUI();
      deps.getHud().announce(`Staged ${staged} ghost piece(s) from "${bp.name}" into Master Plan at (${origin.x}, ${origin.y}).`);
      deps.getSound().playClick();
    },
    announce: (m) => deps.getHud().announce(m),
    playClick: () => deps.getSound().playClick(),
  });

  function syncDraftPlanUI(): void {
    const state = deps.getState();
    const hud = deps.getHud();
    const evalRes = evaluateDraftPlan(state, state.draftPlan);
    const nowReady = evalRes.itemCount > 0 && evalRes.affordable;
    if (nowReady && !lastDraftAffordable && state.draftPlan.items.length > 0) {
      hud.announce('✅ Funds ready! Your Master Plan can now be committed in one click.');
    }
    lastDraftAffordable = nowReady;
    hud.syncDraftPlanBar(state, evalRes);
    draftPlanGhostInput = evalRes.ghostTiles.length > 0 ? { tiles: evalRes.ghostTiles, outline: null } : null;
  }

  function toggleDraftPlanMode(force?: boolean): void {
    const state = deps.getState();
    const next = force !== undefined ? force : !state.draftPlan.active;
    if (next && blueprintsActive()) cancelBlueprintModes(true);
    if (next) deps.closeAllPopovers();
    state.draftPlan.active = next;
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
    const wasStamp = activeBlueprintStamp !== null;
    activeBlueprintStamp = null;
    blueprintCapture = null;
    blueprintGhostInput = null;
    blueprintCaptureKey = '';
    deps.setPreviewFromBlueprint('', null);
    deps.getHud().syncToolSelection(deps.getActiveTool(), deps.getState());
    deps.getCanvas().style.cursor = deps.toolCursor();
    deps.updatePreview();
    if (!silent) {
      deps.getHud().announce(wasStamp ? 'Cancelled the blueprint stamp.' : 'Cancelled the blueprint capture.');
      deps.getSound().playClick();
    }
  }

  function armBlueprintStamp(bp: Blueprint, symmetry: BlueprintAxis | null): void {
    if (deps.isDraggingOrBoxSelecting()) deps.cancelPointerGestures(false);
    deps.closeLineBuilder();
    activeThemeParkStamp = null;
    activeCustomCoasterStamp = null;
    blueprintCapture = null;
    blueprintGhostInput = null;
    activeBlueprintStamp = { bp, shown: bp, symmetry, rev: 0, validation: null, cacheKey: '' };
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
      `Armed blueprint "${bp.name}". Click to stamp it. Q and E turn it, X and Y flip it, M adds its mirror image, Esc cancels.`
    );
    deps.getSound().playClick();
  }

  function armBlueprintCapture(): void {
    if (deps.isDraggingOrBoxSelecting()) deps.cancelPointerGestures(false);
    deps.closeLineBuilder();
    activeThemeParkStamp = null;
    activeCustomCoasterStamp = null;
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
        ? `📐 Stamp: ${activeBlueprintStamp.bp.name}${activeBlueprintStamp.symmetry ? ' (mirrored pair)' : ''}`
        : '📐 Capture a blueprint';
    }
    if (descEl) descEl.textContent = text;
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
    const label = v.canStamp ? `📐 ${describeValidation(v)}` : `⚠️ ${describeValidation(v)}`;
    deps.setPreviewFromBlueprint(label, {
      totalFaith: free ? 0 : v.cost.faith,
      woodCost: free ? 0 : v.cost.wood,
      stoneCost: free ? 0 : v.cost.stone,
      goldCost: free ? 0 : v.cost.gold,
      housingDelta: 0,
      jobsDelta: 0,
      validTiles: v.okTiles,
      label,
    });
    const costText = free ? 'Free (Inf. Mana)' : `${v.cost.gold} gold, ${v.cost.stone} stone, ${v.cost.wood} wood`;
    const topBlock = (v.blockedReasons[0]?.reason ?? '').split(/[.!]\s/)[0].replace(/[.!\s]+$/, '');
    const keys = 'Q/E turn · X/Y flip · M mirrored pair · Esc or right-click cancels';
    if (v.canStamp) {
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
    const k = e.key.toUpperCase();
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
          ? 'Stamping the blueprint on its own.'
          : s.symmetry === 'x'
            ? 'Stamping the blueprint with its mirror image on the right.'
            : 'Stamping the blueprint with its mirror image below.'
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

  const coasterDesigner = new CoasterDesignerModal({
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

  const themeParkStudio = new ThemeParkMinigameStudio({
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
        centerCameraOnTile(cam, res.center.x + 0.5, res.center.y + 0.5);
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
    getBlueprintCapture: () => blueprintCapture,
    getBlueprintGhostInput: () => blueprintGhostInput,
    setBlueprintGhostInput: (g: GhostInput | null) => {
      blueprintGhostInput = g;
    },
    getDraftPlanGhostInput: () => draftPlanGhostInput,
    resetLastDraftAffordable: () => {
      lastDraftAffordable = false;
    },
    syncDraftPlanUI,
    toggleDraftPlanMode,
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
