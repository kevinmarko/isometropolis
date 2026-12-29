/**
 * Extracted canvas pointer, wheel, drag-pan, box-select, tool-drag, and minimap drag handlers from main.ts.
 */
import type { WorldState } from '../sim/engine.ts';
import type { HudView } from '../ui/hud.ts';
import type { ModalsController } from '../ui/modals.ts';
import type { SoundEngine } from '../audio.ts';
import { MAP_SIZE, TILE_H, type BridgeKind, type ParallelRoadMode, type RoadModifierKind, type ToolId } from '../types.ts';
import { TOOL_DEFS, isCombatUnitRole } from '../sim/constants.ts';
import { addDraftItem, isDraftableTool, removeDraftAt, toDraftCorridorSpec } from '../sim/draftPlan.ts';
import { bridgeKindProblem } from '../sim/roadPlanner.ts';
import { ROAD_MODIFIER_DEFS, toggleRoadModifier } from '../sim/roadModifiers.ts';
import { applyParallelCorridorDrag } from '../sim/parallelRoadDrag.ts';
import { toolBuildMaterial } from '../audio.ts';
import { tweenedCamera } from '../render3d/cameraTween.ts';
import { inBounds, centerCameraOnTile, zoomAtScreenPoint, tileToScreenElevated } from '../render/isoMath.ts';
import { getTerrainMeshCache } from '../render/sprites.ts';
import { openDistrictRename } from '../ui/districtRenameBox.ts';
import { worldToScreen } from '../render3d/dynamicPicker.ts';

export interface CanvasPointerDeps {
  readonly state: WorldState;
  readonly activeTool: ToolId;
  readonly activeRoadModifier: RoadModifierKind | null;
  readonly parallelRoadMode: ParallelRoadMode;
  readonly parallelRoadSpacing: 1 | 2;
  readonly clearSecondaryCorridorPreview: () => void;
  readonly viewLayer: any;
  readonly viewportW: any;
  readonly viewportH: any;
  readonly routeQueryActive: any;
  readonly forceBlockRing: any;
  readonly blueprintsActive: any;
  readonly cam: any;
  readonly camCtrl: any;
  readonly cancelBlueprintModes: any;
  readonly cancelCustomCoasterStamp: any;
  readonly cancelThemeParkStamp: any;
  readonly canvas: HTMLCanvasElement;
  readonly closeBuildingInspect: any;
  readonly commitBlueprintStamp: any;
  readonly commitSkybridgeClick: any;
  readonly dockTabs: any;
  readonly finishBlueprintCapture: any;
  readonly followCam: any;
  readonly getActiveUndergroundClearMask: any;
  readonly hud: HudView;
  readonly isCurveCapableTool: any;
  readonly lineBuilder: any;
  readonly markUnsaved: any;
  readonly minimapCanvas: HTMLCanvasElement;
  readonly modals: ModalsController;
  readonly openBuildingInspect: any;
  readonly photoModeCtrl: any;
  readonly pickTileAtScreen: any;
  readonly pruneSelectedUnits: any;
  readonly refreshCityHallIfOpen: any;
  readonly refreshInspector: any;
  readonly renderer3d: any;
  readonly rotTween: any;
  readonly routeHover: any;
  readonly sculptMode: any;
  readonly selectedUnitIds: any;
  readonly sound: SoundEngine;
  readonly spacePan: any;
  readonly stamps: any;
  readonly syncBridgeKindToolbar: any;
  readonly syncDraftPlanUI: any;
  readonly syncFollowCamUI: any;
  readonly toolCursor: any;
  readonly tryFollowDynamicAt: any;
  readonly tryFollowSimUnitAt: any;
  readonly unitDrawHeight: any;
  readonly unitProjVec: any;
  readonly updatePreview: any;
  bridgeRemembered: any;
  currentCorridorPlan: any;
  curvePendingControl: any;
  curvePendingStart: any;
  dragBlockGrid: any;
  dragFlipBend: any;
  dragStartTile: any;
  dragStraightLock: any;
  dragCurveMode: any;
  hoverTile: any;
  isBoxSelecting: any;
  isPanning: any;
  isPlacingDrag: any;
  lastWheelAt: any;
  panButton: any;
  panLastX: any;
  panLastY: any;
  panStartClientX: any;
  panStartClientY: any;
  pendingInteractiveCommit: any;
  previewTiles: any;
  selectedTile: any;
  selectionScreenRect: any;
}

export interface CanvasPointerController {
  cancelDragOnRightClick: () => boolean;
  cancelPointerGestures: (includePan: boolean) => void;
  clearMinimapDrag: () => void;
}

export function installCanvasPointerController(deps: CanvasPointerDeps): CanvasPointerController {
function cancelDragOnRightClick(): boolean {
  if (!deps.isPlacingDrag && !deps.isBoxSelecting && deps.curvePendingStart === null && !deps.sculptMode.isStrokeDragging()) return false;
  cancelPointerGestures(false);
  deps.hud.announce('Cancelled');
  return true;
}
deps.canvas.addEventListener('contextmenu', (e) => {
  e.preventDefault();
  cancelDragOnRightClick();
});

function getCanvasCoords(e: PointerEvent | WheelEvent): { sx: number; sy: number } {
  const rect = deps.canvas.getBoundingClientRect();
  return { sx: e.clientX - rect.left, sy: e.clientY - rect.top };
}

// [feat-district-identity] Click a district's floating name to rename it. Goes through the same
// `state.renameDistrict` as the District panel and City Hall, so the name is validated and saved the same way.
deps.canvas.addEventListener(
  'pointerdown',
  (e) => {
    const labels = deps.renderer3d?.districtLabels;
    // the underground view does not redraw the 3D labels, so the last drawn ones must not stay clickable
    if (e.button !== 0 || deps.photoModeCtrl.isActive() || deps.viewLayer !== 'surface' || !labels || deps.spacePan.held) return;
    // [review-fix] U1: with Zones, Roads, a stamp, relocate, or a blueprint capture armed the click belongs to that tool, not the label
    if (deps.activeTool !== 'inspect' || deps.sculptMode.isActive() || deps.blueprintsActive() || deps.stamps.getActiveThemeParkStamp() || deps.stamps.getActiveCustomCoasterStamp() || deps.stamps.isRelocateActive() || deps.lineBuilder.isActive()) return;
    const { sx, sy } = getCanvasCoords(e);
    const id = labels.pick(sx, sy);
    if (id === null) return;
    const district = deps.state.districts.find((d) => d.id === id);
    if (!district) return;
    e.stopImmediatePropagation();
    e.preventDefault();
    deps.state.selectActiveDistrict(id);
    const rect = deps.canvas.getBoundingClientRect();
    const box = labels.labelRect(id);
    openDistrictRename({
      x: rect.left + (box?.cx ?? sx),
      y: rect.top + (box?.cy ?? sy),
      width: Math.max(170, box?.w ?? 170),
      initial: district.name,
      onCommit: (name) => {
        if (!deps.state.renameDistrict(id, name)) return false;
        deps.markUnsaved();
        deps.hud.syncDistrictBrush(deps.state);
        deps.hud.announce('District renamed.');
        deps.sound.playClick();
        return true;
      },
    });
  },
  { capture: true }
);
// [/feat-district-identity]

deps.canvas.addEventListener('pointerdown', (e) => {
  deps.camCtrl.clearFlight();
  // [feat-blueprints]
  if (e.button === 2 && deps.blueprintsActive()) {
    deps.cancelBlueprintModes(false);
    return;
  }
  // [/feat-blueprints]
  if (e.button === 2 && deps.stamps.isRelocateActive()) {
    deps.stamps.cancelRelocateSession(false);
    return;
  }
  if (e.button === 2 && deps.stamps.getActiveCustomCoasterStamp()) {
    deps.cancelCustomCoasterStamp(false);
    return;
  }
  if (e.button === 2 && deps.stamps.getActiveThemeParkStamp()) {
    deps.cancelThemeParkStamp(false);
    return;
  }
  if (e.button === 2 && cancelDragOnRightClick()) return;
  const { sx, sy } = getCanvasCoords(e);
  const picked = deps.pickTileAtScreen(sx, sy);
  const onMap = inBounds(picked.tx, picked.ty);

  // [feat-blueprints]
  if (e.button === 0 && onMap && deps.lineBuilder.isActive() && !deps.photoModeCtrl.isActive() && !deps.spacePan.held) {
    deps.lineBuilder.handleMapClick({ x: picked.tx, y: picked.ty });
    return;
  }
  const bpCapDown = deps.stamps.getBlueprintCapture();
  if (e.button === 0 && onMap && bpCapDown && !deps.photoModeCtrl.isActive() && !deps.spacePan.held) {
    deps.hoverTile = { x: picked.tx, y: picked.ty };
    bpCapDown.anchor = { ...deps.hoverTile };
    bpCapDown.end = { ...deps.hoverTile };
    bpCapDown.dragging = true;
    deps.canvas.setPointerCapture(e.pointerId);
    deps.updatePreview();
    return;
  }
  if (e.button === 0 && onMap && deps.stamps.getActiveBlueprintStamp() && !deps.photoModeCtrl.isActive() && !deps.spacePan.held) {
    deps.hoverTile = { x: picked.tx, y: picked.ty };
    deps.commitBlueprintStamp();
    return;
  }
  // [/feat-blueprints]
  if (e.button === 0 && onMap && deps.stamps.isRelocateActive() && !deps.photoModeCtrl.isActive() && !deps.spacePan.held) {
    deps.stamps.handleRelocateClick(picked.tx, picked.ty);
    return;
  }
  const coasterStampDown = deps.stamps.getActiveCustomCoasterStamp();
  if (e.button === 0 && onMap && coasterStampDown && !deps.photoModeCtrl.isActive() && !deps.spacePan.held) {
    const stamp = coasterStampDown;
    const ox = picked.tx - 2;
    const oy = picked.ty - 2;
    const res = deps.state.buildCustomCoasterAt(deps.state.chosenCivId, stamp.design, ox, oy, stamp.rot);
    if (!res.ok) {
      deps.hud.announceFailure(res.reason ?? 'Cannot build Custom Roller Coaster here.');
      deps.sound.playAlert();
      return;
    }
    deps.stamps.clearActiveCustomCoasterStamp();
    deps.markUnsaved();
    deps.pendingInteractiveCommit = true;
    if (res.origin) deps.selectedTile = { ...res.origin };
    deps.hud.syncToolSelection(deps.activeTool, deps.state);
    deps.canvas.style.cursor = deps.toolCursor();
    deps.hud.updateMetrics(deps.state, true);
    deps.refreshInspector();
    deps.refreshCityHallIfOpen();
    deps.updatePreview();
    deps.sound.playBlessing();
    const msg = `🎢 Built Custom 3D Coaster "${stamp.design.name}"!`;
    deps.hud.announce(msg);
    deps.hud.showToast(msg, 3600);
    return;
  }

  const parkStampDown = deps.stamps.getActiveThemeParkStamp();
  if (e.button === 0 && onMap && parkStampDown && !deps.photoModeCtrl.isActive() && !deps.spacePan.held) {
    const stamp = parkStampDown;
    const ox = picked.tx - Math.floor(stamp.plan.width / 2);
    const oy = picked.ty - Math.floor(stamp.plan.height / 2);
    const res = deps.state.buildThemeParkBlueprintAt(deps.state.chosenCivId, stamp.design, ox, oy, stamp.rot, {
      connectRoad: true,
    });
    if (!res.ok) {
      deps.hud.announceFailure(res.reason ?? 'Cannot build Mini-Park Blueprint here.');
      deps.sound.playAlert();
      return;
    }
    deps.stamps.clearActiveThemeParkStamp();
    deps.markUnsaved();
    deps.pendingInteractiveCommit = true;
    if (res.focusTile) {
      deps.selectedTile = { ...res.focusTile };
    }
    deps.hud.syncToolSelection(deps.activeTool, deps.state);
    deps.canvas.style.cursor = deps.toolCursor();
    deps.hud.updateMetrics(deps.state, true);
    deps.refreshInspector();
    deps.refreshCityHallIfOpen();
    deps.updatePreview();
    requestAnimationFrame(() => {
      const el = document.activeElement as HTMLElement | null;
      if (el && el !== document.body && el !== deps.canvas) el.blur();
    });
    deps.sound.playBlessing();
    const roadNote = res.roadConnectedTiles > 0 ? ' + street link' : '';
    const msg = `🎢 Built Mini-Park Blueprint (${res.placedCount} structures${roadNote})!`;
    deps.hud.announce(msg);
    deps.hud.showToast(msg, 3600);
    return;
  }

  // Year 0 Pre-Game Sculpt Mode takes precedence over the armed toolbar tool (including Pan) on left-click,
  // while Space-drag, right/middle-drag, and Photo Mode panning continue to work normally below.
  if (e.button === 0 && onMap && deps.sculptMode.isActive() && !deps.photoModeCtrl.isActive() && !deps.spacePan.held) {
    deps.hoverTile = { x: picked.tx, y: picked.ty };
    deps.selectedTile = { x: picked.tx, y: picked.ty };
    deps.sculptMode.beginStroke({ x: picked.tx, y: picked.ty });
    deps.canvas.setPointerCapture(e.pointerId);
    deps.updatePreview();
    return;
  }

  // Photo Mode hides the banner and every ghost preview, so a left drag frames the shot instead of building blind
  // with whatever tool was armed before it.
  if (
    e.button === 1 ||
    e.button === 2 ||
    (e.button === 0 && (deps.activeTool === 'pan' || deps.photoModeCtrl.isActive() || deps.spacePan.held))
  ) {
    if (deps.isPlacingDrag || deps.isBoxSelecting) cancelPointerGestures(false);
    deps.isPanning = true;
    deps.spacePan.notePan(); // a Space-held drag: releasing Space must not pause
    // Pan deltas apply in the final heading: snap any rotation swing there so the drag matches the picture.
    deps.rotTween.cancel();
    deps.panButton = e.button;
    deps.panStartClientX = e.clientX;
    deps.panStartClientY = e.clientY;
    deps.panLastX = e.clientX;
    deps.panLastY = e.clientY;
    deps.canvas.style.cursor = 'grabbing';
    deps.canvas.setPointerCapture(e.pointerId);
    return;
  }

  const isCorridorTool =
    deps.activeTool === 'civ_road' ||
    deps.activeTool === 'civ_rail' ||
    deps.activeTool === 'civ_highway' ||
    deps.activeTool === 'civ_el_rail' ||
    deps.activeTool === 'civ_hsr' ||
    deps.activeTool === 'civ_subway' ||
    deps.activeTool === 'civ_canal';

  if (e.button === 0 && (deps.activeTool === 'command_units' || (e.shiftKey && !isCorridorTool))) {
    deps.isBoxSelecting = true;
    deps.selectionScreenRect = { x0: sx, y0: sy, x1: sx, y1: sy };
    deps.canvas.setPointerCapture(e.pointerId);
    return;
  }

  if (e.button === 0 && deps.activeTool === 'inspect' && !deps.lineBuilder.isActive() && (deps.tryFollowDynamicAt(sx, sy) || deps.tryFollowSimUnitAt(sx, sy))) return;

  if (e.button === 0 && onMap) {
    deps.hoverTile = { x: picked.tx, y: picked.ty };
    deps.selectedTile = { x: picked.tx, y: picked.ty };
    deps.refreshInspector();
    if (deps.activeTool === 'inspect') {
      deps.openBuildingInspect(picked.tx, picked.ty);
      deps.dockTabs?.select('inspect');
    } else deps.closeBuildingInspect();

    if (deps.activeTool === 'inspect') {
      const unitNear = deps.state.selectCombatUnitNear(picked.tx + 0.5, picked.ty + 0.5, 1.4);
      deps.selectedUnitIds.clear();
      if (unitNear !== null) {
        deps.selectedUnitIds.add(unitNear);
      }
      deps.hud.setSelectedSquadCount(deps.selectedUnitIds.size, deps.state);
      deps.sound.playClick();
      return;
    }

    deps.isPlacingDrag = true;
    deps.dragFlipBend = false;
    deps.dragStraightLock = isCorridorTool && e.shiftKey;
    deps.dragBlockGrid = deps.activeTool === 'civ_road' && e.altKey;
    deps.dragStartTile = { x: picked.tx, y: picked.ty };
    deps.updatePreview();
    deps.canvas.setPointerCapture(e.pointerId);
  }
});

let districtLabelHoverActive = false; // [review-fix] X
deps.canvas.addEventListener('pointermove', (e) => {
  if (deps.isBoxSelecting && deps.selectionScreenRect) {
    const { sx, sy } = getCanvasCoords(e);
    deps.selectionScreenRect.x1 = sx;
    deps.selectionScreenRect.y1 = sy;
    return;
  }

  if (deps.isPanning) {
    const dx = e.clientX - deps.panLastX;
    const dy = e.clientY - deps.panLastY;
    deps.panLastX = e.clientX;
    deps.panLastY = e.clientY;
    deps.cam.x -= dx / deps.cam.zoom;
    deps.cam.y -= dy / deps.cam.zoom;
    return;
  }

  const { sx, sy } = getCanvasCoords(e);
  // [review-fix] X: over a district's floating name with the Inspect tool the cursor is a pointer ("Click to rename")
  {
    const overLabel =
      deps.activeTool === 'inspect' &&
      !deps.photoModeCtrl.isActive() &&
      deps.viewLayer === 'surface' &&
      !deps.spacePan.held &&
      !deps.blueprintsActive() &&
      !deps.stamps.getActiveThemeParkStamp() &&
      !deps.stamps.getActiveCustomCoasterStamp() &&
      !deps.stamps.isRelocateActive() &&
      !deps.lineBuilder.isActive() &&
      deps.renderer3d !== null &&
      deps.renderer3d.districtLabels.pick(sx, sy) !== null;
    if (overLabel) {
      deps.canvas.style.cursor = 'pointer';
      deps.canvas.title = 'Click to rename';
      districtLabelHoverActive = true;
    } else if (districtLabelHoverActive) {
      districtLabelHoverActive = false;
      deps.canvas.style.cursor = deps.toolCursor();
      deps.canvas.removeAttribute('title');
    }
  }
  const picked = deps.pickTileAtScreen(sx, sy);
  if (inBounds(picked.tx, picked.ty)) {
    deps.hoverTile = { x: picked.tx, y: picked.ty };
    if (deps.sculptMode.isActive() && deps.sculptMode.isStrokeDragging()) {
      deps.sculptMode.continueStroke(deps.hoverTile);
      deps.updatePreview();
      return;
    }
    deps.routeHover.over(deps.state.tiles[picked.ty][picked.tx], performance.now(), { x: e.clientX, y: e.clientY });
    if (deps.isPlacingDrag) {
      deps.dragStraightLock =
        (deps.activeTool === 'civ_road' || deps.activeTool === 'civ_rail' || deps.activeTool === 'civ_highway' || deps.activeTool === 'civ_el_rail' || deps.activeTool === 'civ_hsr' || deps.activeTool === 'civ_subway' || deps.activeTool === 'civ_canal') &&
        e.shiftKey;
      deps.dragBlockGrid = deps.activeTool === 'civ_road' && e.altKey;
    } else if (!deps.selectedTile) {
      deps.hud.updateInspector(deps.state.tiles[picked.ty][picked.tx], deps.state, deps.routeQueryActive);
    }
    deps.updatePreview();
  } else {
    const wasOnMap = deps.hoverTile !== null;
    deps.hoverTile = null;
    if (!deps.isPlacingDrag) deps.previewTiles = [];
    deps.routeHover.leave(deps.routeQueryActive && !deps.selectedTile, performance.now());
    if (wasOnMap && deps.routeQueryActive) deps.refreshInspector();
  }
});

function finishPointerInteraction(e: PointerEvent): void {
  if (deps.sculptMode.isStrokeDragging()) {
    deps.sculptMode.endStroke();
    if (deps.canvas.hasPointerCapture(e.pointerId)) deps.canvas.releasePointerCapture(e.pointerId);
    deps.updatePreview();
    return;
  }
  // [feat-blueprints]
  const bpCapFinish = deps.stamps.getBlueprintCapture();
  if (bpCapFinish?.dragging) {
    bpCapFinish.dragging = false;
    if (deps.canvas.hasPointerCapture(e.pointerId)) deps.canvas.releasePointerCapture(e.pointerId);
    deps.finishBlueprintCapture();
    return;
  }
  // [/feat-blueprints]
  if (deps.isBoxSelecting && deps.selectionScreenRect) {
    deps.isBoxSelecting = false;
    const { x0, y0, x1, y1 } = deps.selectionScreenRect;
    deps.selectionScreenRect = null;
    if (deps.canvas.hasPointerCapture(e.pointerId)) deps.canvas.releasePointerCapture(e.pointerId);

    const distPx = Math.hypot(x1 - x0, y1 - y0);
    if (!e.shiftKey) {
      deps.selectedUnitIds.clear();
    }
    if (distPx < 6) {
      const picked = deps.pickTileAtScreen(x1, y1);
      if (inBounds(picked.tx, picked.ty)) {
        deps.selectedTile = { x: picked.tx, y: picked.ty };
        deps.refreshInspector();
        const uid = deps.state.selectCombatUnitNear(picked.tx + 0.5, picked.ty + 0.5, 1.8);
        if (uid !== null) {
          if (e.shiftKey && deps.selectedUnitIds.has(uid)) deps.selectedUnitIds.delete(uid);
          else deps.selectedUnitIds.add(uid);
        }
      }
    } else {
      const rx0 = Math.min(x0, x1);
      const rx1 = Math.max(x0, x1);
      const ry0 = Math.min(y0, y1);
      const ry1 = Math.max(y0, y1);
      const use3DRenderer = deps.renderer3d !== null && deps.viewLayer === 'surface';
      const mesh3d = use3DRenderer ? getTerrainMeshCache() : null;
      if (deps.renderer3d && mesh3d) {
        mesh3d.rebuildIfNeeded(deps.state.tiles, deps.state.renderDirtyVersion);
        const drawnMs = deps.rotTween.drawnMs;
        const swinging = deps.rotTween.active(drawnMs);
        tweenedCamera(
          deps.renderer3d.camera,
          deps.cam,
          deps.viewportW,
          deps.viewportH,
          swinging ? deps.rotTween.yawAt(drawnMs) : 0,
          swinging ? deps.rotTween.offsetAt(drawnMs) : undefined
        );
      }
      for (const u of deps.state.units) {
        if (u.hp <= 0 || u.civId !== deps.state.chosenCivId || !isCombatUnitRole(u.role)) continue;
        const tx = Math.max(0, Math.min(MAP_SIZE - 1, Math.floor(u.x)));
        const ty = Math.max(0, Math.min(MAP_SIZE - 1, Math.floor(u.y)));
        const tile = deps.state.tiles[ty]?.[tx];
        let uScreenX: number;
        let uScreenY: number;
        if (deps.renderer3d && mesh3d) {
          deps.unitProjVec.set(u.x, deps.unitDrawHeight(u), u.y);
          const sp = worldToScreen(deps.renderer3d.camera, deps.unitProjVec, deps.viewportW, deps.viewportH);
          uScreenX = sp.x;
          uScreenY = sp.y;
        } else {
          const elev = tile?.elevation ?? 0;
          const sp = tileToScreenElevated(u.x - 0.5, u.y - 0.5, elev, deps.cam, deps.viewportW, deps.viewportH);
          uScreenX = sp.x;
          uScreenY = sp.y + (TILE_H * deps.cam.zoom) / 2 - 4 * deps.cam.zoom;
        }
        if (uScreenX >= rx0 && uScreenX <= rx1 && uScreenY >= ry0 && uScreenY <= ry1) {
          deps.selectedUnitIds.add(u.id);
        }
      }
    }
    deps.hud.setSelectedSquadCount(deps.selectedUnitIds.size, deps.state);
    if (deps.selectedUnitIds.size > 0) {
      deps.hud.announce(`Selected ${deps.selectedUnitIds.size} combat regiment(s). Right-click map to issue orders.`);
    }
    deps.sound.playClick();
    return;
  }

  if (deps.isPanning) {
    deps.isPanning = false;
    const dragDist = Math.hypot(e.clientX - deps.panStartClientX, e.clientY - deps.panStartClientY);
    deps.canvas.style.cursor = deps.toolCursor();
    if (deps.canvas.hasPointerCapture(e.pointerId)) deps.canvas.releasePointerCapture(e.pointerId);

    if (e.type === 'pointerup' && deps.panButton === 2 && dragDist <= 6) {
      if (deps.state.draftPlan.active) {
        const { sx, sy } = getCanvasCoords(e);
        const picked = deps.pickTileAtScreen(sx, sy);
        if (inBounds(picked.tx, picked.ty)) {
          const removed = removeDraftAt(deps.state.draftPlan, { x: picked.tx, y: picked.ty });
          if (removed > 0) {
            deps.markUnsaved();
            deps.syncDraftPlanUI();
            deps.hud.announce(`Removed ${removed} staged ghost tile(s) at (${picked.tx}, ${picked.ty}).`);
            deps.sound.playClick();
            deps.panButton = 0;
            return;
          }
        }
      }
      deps.pruneSelectedUnits();
      if (deps.selectedUnitIds.size > 0) {
        const { sx, sy } = getCanvasCoords(e);
        const picked = deps.pickTileAtScreen(sx, sy);
        if (inBounds(picked.tx, picked.ty)) {
          const res = deps.state.issueTacticalOrder([...deps.selectedUnitIds], { x: picked.tx, y: picked.ty }, 'auto');
          if (res.orderedCount > 0) {
            deps.markUnsaved();
            deps.hud.updateMetrics(deps.state, true);
            deps.hud.announce(res.label);
            if (res.orderKind === 'attack_unit' || res.orderKind === 'attack_tile') {
              deps.sound.playThunder();
            } else {
              deps.sound.playBlessing();
            }
          }
        }
      }
    }
    deps.panButton = 0;
    return;
  }

  if (deps.isPlacingDrag) {
    deps.isPlacingDrag = false;
    if (deps.activeTool === 'civ_skybridge') {
      deps.commitSkybridgeClick(e);
      return;
    }
    let planSnap = deps.currentCorridorPlan;
    const startSnap = deps.dragStartTile;
    const endSnap = deps.hoverTile ?? startSnap;
    const coords = deps.previewTiles.length > 0 ? deps.previewTiles : startSnap ? [startSnap] : [];

    if (deps.activeTool === 'civ_road' && deps.activeRoadModifier !== null) {
      const mod = deps.activeRoadModifier;
      const res = toggleRoadModifier(deps.state, coords, mod) as
        | number
        | { appliedCount?: number; changed?: number; reason?: string; message?: string };
      const changed = typeof res === 'number' ? res : (res.appliedCount ?? res.changed ?? 0);
      if (changed > 0) {
        deps.markUnsaved();
        deps.pendingInteractiveCommit = true;
        deps.renderer3d?.markInteractiveCommit();
        deps.hud.updateMetrics(deps.state, true);
        deps.refreshInspector();
        const modLabel = ROAD_MODIFIER_DEFS[mod]?.label ?? mod.replace(/_/g, ' ');
        const msg =
          typeof res === 'object' && (res.message || res.reason)
            ? (res.message ?? res.reason!)
            : `Updated ${modLabel} on ${changed} road tile${changed === 1 ? '' : 's'}.`;
        deps.hud.announce(msg);
        deps.sound.playClick();
      } else {
        const failMsg =
          typeof res === 'object' && (res.reason || res.message)
            ? (res.reason ?? res.message!)
            : 'Click or drag across existing road tiles to apply that upgrade.';
        deps.hud.announceFailure(failMsg);
        deps.sound.playAlert();
      }
      deps.clearSecondaryCorridorPreview();
      deps.dragStartTile = null;
      deps.dragFlipBend = false;
      deps.dragBlockGrid = false;
      deps.dragStraightLock = false;
      deps.currentCorridorPlan = null;
      deps.updatePreview();
      if (deps.canvas.hasPointerCapture(e.pointerId)) deps.canvas.releasePointerCapture(e.pointerId);
      return;
    }

    const effectiveBlockRing = deps.dragBlockGrid || (deps.forceBlockRing && deps.activeTool === 'civ_road');
    const isCurveActive =
      deps.dragCurveMode &&
      deps.isCurveCapableTool(deps.activeTool) &&
      !deps.dragStraightLock &&
      !effectiveBlockRing;

    const finishCommit = (res: { appliedCount: number; sound: string; reason?: string }) => {
      if (res.appliedCount > 0) {
        deps.markUnsaved();
        deps.pendingInteractiveCommit = true;
        deps.renderer3d?.markInteractiveCommit();
        if (res.sound === 'bulldoze') deps.sound.playBulldoze(res.appliedCount >= 4);
        else if (res.sound === 'blessing') deps.sound.playBlessing();
        else if (res.sound === 'thunder') deps.sound.playThunder();
        else if (res.sound === 'roar') deps.sound.playRoar();
        else deps.sound.playPlace(res.appliedCount, toolBuildMaterial(deps.activeTool));

        if (deps.state.pendingCitySystemsSync) {
          deps.hud.syncHistoryButtons(deps.state);
        } else {
          deps.hud.updateMetrics(deps.state, true);
          deps.refreshInspector();
        }
        if (deps.state.draftPlan.items.length > 0) deps.syncDraftPlanUI();
        if (res.reason) deps.hud.announce(res.reason);
      } else if (res.reason) {
        deps.state.addChronicle(res.reason, 'warn');
        deps.hud.updateMetrics(deps.state, true);
        deps.hud.announceFailure(res.reason);
        deps.sound.playAlert();
      }
    };

    const isOneWayReverseClick =
      deps.activeTool === 'civ_road' &&
      deps.state.activeRoadStyle === 'one_way' &&
      coords.length === 1 &&
      deps.state.tiles[coords[0].y]?.[coords[0].x]?.roadStyle === 'one_way';

    // Optional 2-step click-control-end curve shaping when clicking single tiles in Curve Mode
    if (isCurveActive && !isOneWayReverseClick && startSnap && endSnap) {
      if (deps.curvePendingStart !== null) {
        if (deps.curvePendingControl === null) {
          deps.curvePendingControl = { ...endSnap };
          deps.dragStartTile = null;
          deps.updatePreview();
          deps.hud.announce('Bend point set — click end tile to place curve (Esc cancels)');
          deps.sound.playClick();
          if (deps.canvas.hasPointerCapture(e.pointerId)) deps.canvas.releasePointerCapture(e.pointerId);
          return;
        }
        planSnap = deps.state.planCorridor({
          tool: deps.activeTool,
          mode: 'curve',
          start: deps.curvePendingStart,
          control: deps.curvePendingControl,
          end: endSnap,
          flipBend: deps.dragFlipBend,
          snap: false,
        });
        deps.curvePendingStart = null;
        deps.curvePendingControl = null;
      } else if (startSnap.x === endSnap.x && startSnap.y === endSnap.y) {
        deps.curvePendingStart = { ...startSnap };
        deps.curvePendingControl = null;
        deps.dragStartTile = null;
        deps.updatePreview();
        deps.hud.announce('Curve start set — click bend point, then end tile (Esc cancels)');
        deps.sound.playClick();
        if (deps.canvas.hasPointerCapture(e.pointerId)) deps.canvas.releasePointerCapture(e.pointerId);
        return;
      }
    }

    if (deps.state.draftPlan.active && isDraftableTool(deps.activeTool) && !isOneWayReverseClick) {
      const hasCorridor = Boolean(
        planSnap &&
          (deps.activeTool === 'civ_road' ||
            deps.activeTool === 'civ_rail' ||
            deps.activeTool === 'civ_highway' ||
            deps.activeTool === 'civ_el_rail' ||
            deps.activeTool === 'civ_subway') &&
          (planSnap.bridgeSpans.length > 0 ||
            planSnap.tunnelBores.length > 0 ||
            planSnap.mode === 'diagonal_45' ||
            planSnap.mode === 'highway_2wide' ||
            planSnap.mode === 'curve')
      );
      const targetTiles = planSnap?.coords && planSnap.coords.length > 0 ? planSnap.coords : coords;
      const added = addDraftItem(deps.state.draftPlan, {
        tool: deps.activeTool,
        tiles: targetTiles,
        label: TOOL_DEFS[deps.activeTool].label,
        roadStyle: deps.state.activeRoadStyle,
        bridgeKind: deps.state.activeBridgeKind,
        zoneDensity: deps.state.activeZoneDensity,
        districtId: deps.state.activeDistrictId ?? undefined,
        buildingRot: deps.state.activeDecreeRotationManual ? deps.state.activeDecreeRotation : undefined,
        parkStyle: deps.state.activeParkStyle,
        casinoTheme: deps.state.activeCasinoTheme === 'random' ? undefined : deps.state.activeCasinoTheme,
        ...(hasCorridor && planSnap ? { corridorPlan: toDraftCorridorSpec(planSnap) } : {}),
      });
      if (added) {
        deps.markUnsaved();
        deps.syncDraftPlanUI();
        const parallelSkippedNote =
          deps.activeTool === 'civ_road' &&
          deps.activeRoadModifier === null &&
          deps.parallelRoadMode !== 'off' &&
          targetTiles.length >= 2
            ? ' (single corridor — parallel mode applies outside Draft Plan)'
            : '';
        deps.hud.announce(`Staged "${added.label}" (${added.tiles.length}t) into Master Plan${parallelSkippedNote}.`);
        deps.sound.playClick();
      } else {
        deps.sound.playClick();
      }
    } else if (isOneWayReverseClick) {
      if (deps.state.reverseOneWayAt(coords[0].x, coords[0].y)) {
        deps.markUnsaved();
        deps.pendingInteractiveCommit = true;
        deps.renderer3d?.markInteractiveCommit();
        deps.hud.updateMetrics(deps.state, true);
        deps.hud.announce('Reversed One-Way street direction');
        deps.sound.playClick();
        deps.refreshInspector();
      }
    } else if (
      deps.activeTool === 'civ_road' &&
      deps.activeRoadModifier === null &&
      deps.parallelRoadMode !== 'off' &&
      coords.length >= 2
    ) {
      const cancelCommit = (reason: string) => {
        deps.hud.announce(reason);
        deps.sound.playClick();
      };
      const commitParallel = (chosenBridge: BridgeKind, approveTunnel: boolean) =>
        applyParallelCorridorDrag(deps.state, startSnap ?? coords[0], endSnap ?? coords[coords.length - 1], {
          tool: deps.activeTool,
          roadStyle: deps.state.activeRoadStyle,
          mode: deps.parallelRoadMode,
          offsetTiles: deps.parallelRoadSpacing,
          side: deps.state.parallelRoadSide,
          flipBend: deps.dragFlipBend,
          straightLock: deps.dragStraightLock,
          snap: !deps.dragStraightLock && !effectiveBlockRing,
          allowDiagonal: true,
          blockRing: effectiveBlockRing,
          primaryPlan: planSnap ?? undefined,
          primaryCoords: coords,
          bridgeKind: chosenBridge,
          approveTunnel,
        });
      const commitParallelWithPrompts = (chosenBridge: BridgeKind, tunnelOk: boolean) => {
        if (planSnap && planSnap.tunnelBores.length > 0 && !tunnelOk && !deps.state.autoApproveTunnels) {
          deps.modals.openTunnelConfirmDialog(
            planSnap.tunnelBores,
            'road',
            (autoChk) => {
              if (autoChk) deps.state.setAutoApproveTunnels(true);
              finishCommit(commitParallel(chosenBridge, true));
            },
            cancelCommit
          );
          return;
        }
        finishCommit(commitParallel(chosenBridge, tunnelOk || deps.state.autoApproveTunnels));
      };
      const civNow = deps.state.getChosenCiv();
      const bridgeSpans = planSnap?.bridgeSpans ?? [];
      const rememberedFits = bridgeSpans.every(
        (span: Parameters<typeof bridgeKindProblem>[1]) =>
          !bridgeKindProblem(deps.state.activeBridgeKind, span, {
            era: civNow.era,
            infiniteMana: deps.state.infiniteMana,
            isRail: false,
          })
      );
      if (bridgeSpans.length > 0 && (!deps.bridgeRemembered || !rememberedFits)) {
        deps.modals.openBridgePickerDialog(
          bridgeSpans,
          (bk, remember) => {
            deps.state.setBridgeKind(bk);
            deps.syncBridgeKindToolbar();
            if (remember) deps.bridgeRemembered = true;
            commitParallelWithPrompts(bk, false);
          },
          cancelCommit,
          { isRail: false }
        );
      } else {
        commitParallelWithPrompts(deps.state.activeBridgeKind, false);
      }
    } else if (
      planSnap &&
      (deps.activeTool === 'civ_road' ||
        deps.activeTool === 'civ_rail' ||
        deps.activeTool === 'civ_highway' ||
        deps.activeTool === 'civ_el_rail' ||
        deps.activeTool === 'civ_subway') &&
      (planSnap.bridgeSpans.length > 0 ||
        planSnap.tunnelBores.length > 0 ||
        planSnap.mode === 'diagonal_45' ||
        planSnap.mode === 'highway_2wide' ||
        planSnap.mode === 'curve')
    ) {
      const commitTool = deps.activeTool;
      const cancelCommit = (reason: string) => {
        deps.hud.announce(reason);
        deps.sound.playClick();
      };
      const commitWithPrompts = (chosenBridge: BridgeKind, tunnelOk: boolean) => {
        if (planSnap.tunnelBores.length > 0 && !tunnelOk && !deps.state.autoApproveTunnels) {
          deps.modals.openTunnelConfirmDialog(
            planSnap.tunnelBores,
            commitTool === 'civ_rail' ? 'rail' : 'road',
            (autoChk) => {
              if (autoChk) deps.state.setAutoApproveTunnels(true);
              finishCommit(deps.state.applyCorridorPlan(planSnap, { bridgeKind: chosenBridge, approveTunnel: true, tool: commitTool }));
            },
            cancelCommit
          );
          return;
        }
        finishCommit(deps.state.applyCorridorPlan(planSnap, { bridgeKind: chosenBridge, approveTunnel: tunnelOk || deps.state.autoApproveTunnels, tool: commitTool }));
      };

      // A remembered kind is reused only while it can carry every span of this drag; otherwise ask again.
      const civNow = deps.state.getChosenCiv();
      const rememberedFits = planSnap.bridgeSpans.every(
        (span: Parameters<typeof bridgeKindProblem>[1]) =>
          !bridgeKindProblem(deps.state.activeBridgeKind, span, {
            era: civNow.era,
            infiniteMana: deps.state.infiniteMana,
            isRail: commitTool === 'civ_rail',
          })
      );
      if (planSnap.bridgeSpans.length > 0 && commitTool !== 'civ_highway' && (!deps.bridgeRemembered || !rememberedFits)) {
        deps.modals.openBridgePickerDialog(
          planSnap.bridgeSpans,
          (bk, remember) => {
            deps.state.setBridgeKind(bk);
            deps.syncBridgeKindToolbar();
            if (remember) deps.bridgeRemembered = true;
            commitWithPrompts(bk, false);
          },
          cancelCommit,
          { isRail: commitTool === 'civ_rail' }
        );
      } else {
        commitWithPrompts(deps.state.activeBridgeKind, false);
      }
    } else {
      finishCommit(
        deps.state.applyToolToTiles(deps.activeTool, coords, {
          undergroundOnly: deps.getActiveUndergroundClearMask(),
          isDrag: Boolean(startSnap && endSnap && (startSnap.x !== endSnap.x || startSnap.y !== endSnap.y)),
        })
      );
    }

    deps.clearSecondaryCorridorPreview();
    deps.dragStartTile = null;
    deps.dragFlipBend = false;
    deps.dragBlockGrid = false;
    deps.dragStraightLock = false;
    deps.currentCorridorPlan = null;
    deps.updatePreview();
    if (deps.activeTool === 'paint_district' || deps.activeTool === 'erase_district') deps.hud.syncDistrictBrush(deps.state);
    if (deps.canvas.hasPointerCapture(e.pointerId)) deps.canvas.releasePointerCapture(e.pointerId);
  }
}

deps.canvas.addEventListener('pointerup', finishPointerInteraction);
// A cancelled pointer (touch interrupted, system gesture, lost capture) must drop the drag, never build it.
deps.canvas.addEventListener('pointercancel', (e) => {
  if (deps.isPlacingDrag || deps.isBoxSelecting) {
    cancelPointerGestures(false);
    if (deps.canvas.hasPointerCapture(e.pointerId)) deps.canvas.releasePointerCapture(e.pointerId);
    return;
  }
  finishPointerInteraction(e);
});
window.addEventListener('pointerup', (e) => {
  if (e.target !== deps.canvas && (deps.isPlacingDrag || deps.isPanning || deps.isBoxSelecting)) {
    cancelPointerGestures(true);
  }
});

/**
 * Drop an in-progress build drag or squad box-select without committing it (Escape), and with `includePan` a pan
 * too (window blur: the matching pointerup may never arrive). A later pointerup then finds nothing to finish.
 */
function cancelPointerGestures(includePan: boolean): void {
  deps.sculptMode.endStroke();
  deps.pendingInteractiveCommit = false;
  deps.isPlacingDrag = false;
  deps.isBoxSelecting = false;
  deps.selectionScreenRect = null;
  deps.dragStartTile = null;
  deps.dragFlipBend = false;
  deps.dragBlockGrid = false;
  deps.dragStraightLock = false;
  deps.curvePendingStart = null;
  deps.curvePendingControl = null;
  deps.currentCorridorPlan = null;
  deps.clearSecondaryCorridorPreview();
  if (includePan && deps.isPanning) {
    deps.isPanning = false;
    deps.panButton = 0;
    deps.canvas.style.cursor = deps.toolCursor();
  }
  deps.updatePreview();
}
deps.canvas.addEventListener('pointerleave', () => {
  if (!deps.isPlacingDrag && !deps.isPanning && !deps.isBoxSelecting) {
    deps.hoverTile = null;
    deps.routeHover.leave(deps.routeQueryActive && !deps.selectedTile, performance.now());
    deps.updatePreview();
    deps.refreshInspector();
  }
});

deps.canvas.addEventListener(
  'wheel',
  (e) => {
    e.preventDefault();
    deps.camCtrl.clearFlight();
    deps.lastWheelAt = performance.now();
    const { sx, sy } = getCanvasCoords(e);
    const factor = e.deltaY < 0 ? 1.12 : 1 / 1.12;
    // Zoom-at-cursor works in the final heading: snap any rotation swing there first, as a drag-pan does, so the
    // point under the cursor stays put.
    deps.rotTween.cancel();
    zoomAtScreenPoint(deps.cam, deps.cam.zoom * factor, sx, sy, deps.viewportW, deps.viewportH);
  },
  { passive: false }
);

// Interactive Minimap Panning
let minimapDragging = false;
function panFromMinimapEvent(e: PointerEvent): void {
  deps.camCtrl.clearFlight();
  deps.rotTween.cancel();
  if (deps.followCam.isActive) {
    deps.followCam.stop();
    deps.syncFollowCamUI();
  }
  const rect = deps.minimapCanvas.getBoundingClientRect();
  const nx = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
  const ny = Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height));
  centerCameraOnTile(deps.cam, nx * MAP_SIZE, ny * MAP_SIZE);
}

deps.minimapCanvas.addEventListener('pointerdown', (e) => {
  minimapDragging = true;
  deps.minimapCanvas.setPointerCapture(e.pointerId);
  panFromMinimapEvent(e);
});
deps.minimapCanvas.addEventListener('pointermove', (e) => {
  if (minimapDragging) panFromMinimapEvent(e);
});
function endMinimapDrag(e: PointerEvent): void {
  minimapDragging = false;
  if (deps.minimapCanvas.hasPointerCapture(e.pointerId)) deps.minimapCanvas.releasePointerCapture(e.pointerId);
}
deps.minimapCanvas.addEventListener('pointerup', endMinimapDrag);
// Without this a cancelled touch / pen drag left minimapDragging set, and plain hovering kept moving the camera.
deps.minimapCanvas.addEventListener('pointercancel', endMinimapDrag);

// Keyboard Shortcuts (WASD free for camera!)

  return {
    cancelDragOnRightClick,
    cancelPointerGestures,
    clearMinimapDrag: () => { minimapDragging = false; },
  };
}
