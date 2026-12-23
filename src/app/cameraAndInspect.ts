import { Object3D, Vector3 } from 'three';
import type { SoundEngine } from '../audio.ts';
import { FollowCamController } from '../render/followCam.ts';
import {
  centerCameraOnTile,
  clampZoom,
  getCameraRotation,
  getCompassHeadingLabel,
  rotateCameraBy,
  tileToScreenElevated,
} from '../render/isoMath.ts';
import { getTerrainMeshCache } from '../render/sprites.ts';
import { tileStyleEra } from '../render/styleEra.ts';
import { canLotRedesign, describeLotDesign } from '../render3d/buildings/designCatalog.ts';
import { ROTATION_TWEEN_MS, RotationTween, shortestRotationSteps } from '../render3d/cameraTween.ts';
import { WATER_Y } from '../render3d/coords3d.ts';
import { pickDynamicAt, prettyKind, trackDynamic, worldToScreen } from '../render3d/dynamicPicker.ts';
import { BuildingHighlight, footprintOf, isInspectableBuilding } from '../render3d/inspectHighlight.ts';
import { cameraLookTarget } from '../render3d/isoCamera.ts';
import type { Renderer3D } from '../render3d/renderer3d.ts';
import { getRoadDeckHeightAt } from '../render3d/roads/splines.ts';
import { terrainSurfaceHeightAt } from '../render3d/terrainField.ts';
import { getMultiTileSize } from '../sim/constants.ts';
import { effectiveDesignSeed } from '../sim/designSeed.ts';
import type { WorldState } from '../sim/engine.ts';
import {
  CameraState,
  Coord,
  MAP_SIZE,
  SurveyGridMode,
  TILE_H,
  Tile,
  UnitAgent,
  ViewLayerMode,
} from '../types.ts';
import type { HudView } from '../ui/hud.ts';
import type { UxHud } from '../ui/uxTooling.ts';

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

export interface CameraAndInspectDeps {
  getState: () => WorldState;
  getCam: () => CameraState;
  getViewport: () => { w: number; h: number };
  getViewLayer: () => ViewLayerMode;
  getGridMode: () => SurveyGridMode;
  getPhotoMode: () => boolean;
  getRenderer3d: () => Renderer3D | null;
  getHud: () => HudView;
  getUx: () => UxHud;
  getSound: () => SoundEngine;
  closeAllPopovers: (except?: HTMLElement | null) => void;
  prefersReducedMotion: () => boolean;
}

export function createCameraAndInspectController(deps: CameraAndInspectDeps) {
  const rotTween = new RotationTween();
  const followCam = new FollowCamController();
  let rotTweenMs = ROTATION_TWEEN_MS;
  let dynamicRootCache: Object3D | null = null;
  let inspectedBuilding: { x: number; y: number } | null = null;
  let inspectedBuildingSig = '';
  let buildingHighlight: BuildingHighlight | null = null;
  let flight: { sx: number; sy: number; sz: number; tx: number; ty: number; tz: number; t0: number; dur: number } | null = null;
  let wasFollowing = false;
  const unitProjVec = new Vector3();

  function dynamicRoot(): Object3D | null {
    const renderer3d = deps.getRenderer3d();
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

  function syncFollowCamUI(): void {
    const btn = document.getElementById('btn-follow-cam');
    if (btn) btn.setAttribute('aria-pressed', String(followCam.isActive));
    const card = document.getElementById('follow-cam-card') as (HTMLElement & { showPopover?: () => void; hidePopover?: () => void }) | null;
    if (followCam.isActive) {
      const info = followCam.describeCommuteDiary(deps.getState());
      deps.getHud().updateFollowCamCard(info.title, info.html);
      if (deps.getPhotoMode() || document.body.classList.contains('photo-mode')) {
        try {
          card?.hidePopover?.();
        } catch {
          // Ignore if already hidden
        }
      } else {
        try {
          card?.showPopover?.();
          const focused = document.activeElement as HTMLElement | null;
          if (focused && card?.contains(focused)) focused.blur();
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
    const hud = deps.getHud();
    const sound = deps.getSound();
    if (followCam.isActive && !nearCoord) {
      followCam.stop();
      syncFollowCamUI();
      hud.announce('Exited Follow-Cam');
      sound.playClick();
      return;
    }
    const target = followCam.pickTarget(deps.getState(), nearCoord);
    if (!target) {
      hud.announce('No moving transit or municipal units in world yet');
      sound.playAlert();
      return;
    }
    deps.closeAllPopovers();
    syncFollowCamUI();
    hud.announce('Follow-Cam locked onto active commuter unit');
    sound.playClick();
  }

  function rotateCamera(deltaSteps: -1 | 1, quiet = false): void {
    flight = null;
    const cam = deps.getCam();
    const { w, h } = deps.getViewport();
    const prevRot = getCameraRotation(cam);
    const prevTarget = cameraLookTarget(cam);
    const mesh = getTerrainMeshCache();
    const state = deps.getState();
    const nextRot = rotateCameraBy(cam, deltaSteps, state.tiles, w, h, mesh);
    if (deps.getRenderer3d() && deps.getViewLayer() === 'surface' && !deps.prefersReducedMotion()) {
      rotTween.start(prevRot, nextRot, performance.now(), rotTweenMs, prevTarget, cameraLookTarget(cam));
    } else {
      rotTween.cancel();
    }
    if (quiet) return;
    deps.getHud().syncCompassAndGrid(nextRot, deps.getGridMode(), rotTween.yawAt(performance.now()));
    const heading = getCompassHeadingLabel(nextRot);
    deps.getHud().announce(`Rotated camera 90° — Compass ${heading.full}`);
    deps.getSound().playClick();
  }

  function flyTo(x: number, y: number, zoom: number, ms = 1400): void {
    if (followCam.isActive) {
      followCam.stop();
      syncFollowCamUI();
    }
    const cam = deps.getCam();
    const scratch: CameraState = { x: cam.x, y: cam.y, zoom: cam.zoom, rotation: cam.rotation };
    centerCameraOnTile(scratch, x, y);
    const tz = clampZoom(zoom);
    if (deps.prefersReducedMotion() || ms <= 0) {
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
    const cam = deps.getCam();
    const t = Math.min(1, (nowMs - flight.t0) / flight.dur);
    const e = t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
    cam.x = flight.sx + (flight.tx - flight.sx) * e;
    cam.y = flight.sy + (flight.ty - flight.sy) * e;
    cam.zoom = flight.sz + (flight.tz - flight.sz) * e;
    if (t >= 1) flight = null;
  }

  function inspectedTileSig(t: Tile): string {
    const state = deps.getState();
    const dist = t.districtId != null ? state.districts.find((d) => d.id === t.districtId) : undefined;
    return `${t.structure}|${t.level}|${Math.round(t.hp)}|${t.maxHp}|${Math.round(t.buildProgress ?? 100)}|${t.zone}|${t.zoneDensity}|${t.powered}|${t.watered}|${Math.round(t.landValue ?? 0)}|${Math.round(t.pollution ?? 0)}|${Math.round(t.noiseLevel ?? 0)}|${Math.round(t.crimeRisk ?? 0)}|${t.historic ? 1 : 0}|${t.hasTourBusStop ? 1 : 0}|${t.manualStopKind ?? ''}|${t.districtId ?? ''}|${dist?.archTheme ?? ''}|${t.ownerCivId ?? ''}|${state.chosenCivId}|${t.structureEra}|${effectiveDesignSeed(t)}|${t.multiTileOrigin?.x ?? t.x},${t.multiTileOrigin?.y ?? t.y}|${t.multiTileSize?.w ?? 1}x${t.multiTileSize?.h ?? 1}`;
  }

  function buildingCardPayload(anchorTile: Tile, ax: number, ay: number) {
    const state = deps.getState();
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
    };
  }

  function closeBuildingInspect(): void {
    inspectedBuilding = null;
    inspectedBuildingSig = '';
    deps.getUx()?.hideBuildingCard();
    buildingHighlight?.hide();
  }

  function openBuildingInspect(tx: number, ty: number): void {
    const state = deps.getState();
    const renderer3d = deps.getRenderer3d();
    const t = state.tiles[ty]?.[tx];
    const in3D = renderer3d !== null && deps.getViewLayer() === 'surface';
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
    inspectedBuildingSig = inspectedTileSig(anchorTile);
    deps.getUx().showBuildingCard(buildingCardPayload(anchorTile, ax, ay));
  }

  function syncBuildingInspectCard(): void {
    if (!inspectedBuilding) return;
    const renderer3d = deps.getRenderer3d();
    if (!renderer3d || deps.getViewLayer() !== 'surface') {
      closeBuildingInspect();
      return;
    }
    const state = deps.getState();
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
    const nextSig = inspectedTileSig(anchorTile);
    if (nextSig !== inspectedBuildingSig || ax !== inspectedBuilding.x || ay !== inspectedBuilding.y) {
      inspectedBuilding = { x: ax, y: ay };
      inspectedBuildingSig = nextSig;
      buildingHighlight?.show(renderer3d.scene, footprintOf(anchorTile, ax, ay));
      deps.getUx().showBuildingCard(buildingCardPayload(anchorTile, ax, ay));
    }
  }

  function tryFollowSimUnitAt(sx: number, sy: number): boolean {
    if (deps.getViewLayer() !== 'surface') return false;
    const state = deps.getState();
    const renderer3d = deps.getRenderer3d();
    const cam = deps.getCam();
    const { w: viewportW, h: viewportH } = deps.getViewport();
    const mesh3d = renderer3d ? getTerrainMeshCache() : null;
    let best: UnitAgent | null = null;
    let bestPx = 18;
    for (const u of state.units) {
      if (u.hp <= 0 || !CLICKABLE_LIFE_ROLES.has(u.role)) continue;
      const tx = Math.max(0, Math.min(MAP_SIZE - 1, Math.floor(u.x)));
      const ty = Math.max(0, Math.min(MAP_SIZE - 1, Math.floor(u.y)));
      const tile = state.tiles[ty]?.[tx];
      let uScreenX: number;
      let uScreenY: number;
      if (renderer3d && mesh3d) {
        const unitY =
          u.role === 'boat' || u.role === 'ferry' || u.role === 'water_taxi' || u.role === 'cargo_ship'
            ? WATER_Y
            : tile &&
                (tile.structure === 'bridge' ||
                  tile.structure === 'drawbridge' ||
                  tile.structure === 'highway_ramp' ||
                  tile.structure === 'highway_interchange' ||
                  tile.elevatedDeck)
              ? getRoadDeckHeightAt(mesh3d, state.tiles, u.x, u.y, 'auto') + 0.05
              : terrainSurfaceHeightAt(mesh3d, state.tiles, u.x, u.y) + 0.1;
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
    deps.getHud().announce(`Following ${best.role.replace(/_/g, ' ')} #${best.id} — Esc to stop`);
    deps.getSound().playClick();
    return true;
  }

  function tryFollowDynamicAt(sx: number, sy: number): boolean {
    const renderer3d = deps.getRenderer3d();
    if (!(renderer3d && deps.getViewLayer() === 'surface')) return false;
    const { w: viewportW, h: viewportH } = deps.getViewport();
    const hit = pickDynamicAt(dynamicRoot() ?? renderer3d.scene, renderer3d.camera, sx, sy, viewportW, viewportH);
    if (!hit) return false;
    closeBuildingInspect();
    followCam.followProcedural(hit);
    syncFollowCamUI();
    deps.getHud().announce(`Following ${prettyKind(hit.kind)} — Esc to stop`);
    deps.getSound().playClick();
    return true;
  }

  function resetCameraNorth(): void {
    const cam = deps.getCam();
    const curRot = getCameraRotation(cam);
    const steps = shortestRotationSteps(curRot, 0);
    if (steps === 0) {
      if (!rotTween.active(performance.now())) {
        deps.getHud().nudgeCompass();
        deps.getHud().announce('Compass already facing North');
        deps.getSound().playClick();
      }
      return;
    }
    if (steps === -1) rotateCamera(-1, true);
    else if (steps === 1) rotateCamera(1, true);
    else {
      const dir: -1 | 1 = rotTween.yawAt(performance.now()) < 0 ? -1 : 1;
      rotateCamera(dir, true);
      rotateCamera(dir, true);
    }
    deps.getHud().syncCompassAndGrid(getCameraRotation(cam), deps.getGridMode(), rotTween.yawAt(performance.now()));
    deps.getHud().announce('Reset camera — Compass North-Top (0°)');
    deps.getSound().playClick();
  }

  return {
    rotTween,
    followCam,
    dynamicRoot,
    getRotTweenMs: () => rotTweenMs,
    setRotTweenMs: (ms: number) => {
      rotTweenMs = Math.max(1, ms);
    },
    hasFlight: () => flight !== null,
    clearFlight: () => {
      flight = null;
    },
    flyTo,
    stepFlight,
    rotateCamera,
    resetCameraNorth,
    syncFollowCamUI,
    toggleFollowCam,
    openBuildingInspect,
    closeBuildingInspect,
    syncBuildingInspectCard,
    getInspectedBuilding: () => inspectedBuilding,
    getBuildingHighlight: () => buildingHighlight,
    tryFollowSimUnitAt,
    tryFollowDynamicAt,
    isWasFollowing: () => wasFollowing,
    setWasFollowing: (v: boolean) => {
      wasFollowing = v;
    },
  };
}
