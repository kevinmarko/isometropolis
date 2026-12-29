/**
 * Photo Mode state, tunable tilt-shift, cinematic flyover, DOM controls, orbit camera sync,
 * and lazy-loaded postcard PNG exporter.
 */
import { renderWorld } from '../render/sprites.ts';
import type { UndergroundFilters } from '../render/undergroundRenderer.ts';
import {
  CinematicFlyover,
  TILT_SHIFT_PRESETS,
  tiltShiftGradientStops,
  type TiltShiftPresetId,
} from '../render3d/cinematicCamera.ts';
import type { PerspectiveCameraPose } from '../render3d/coasterCityRide.ts';
import type { Renderer3D } from '../render3d/renderer3d.ts';
import type { WorldState } from '../sim/engine.ts';
import { getCachedHappiness } from '../sim/happiness.ts';
import { encodeMapSeedCode, extractMapSeedConfig } from '../sim/seedCodes.ts';
import type { CameraState, Coord, Season, ToolId, ViewLayerMode } from '../types.ts';
import { effectivePhotoViewYaw, formatPhotoSunTime } from '../ui/photoModeClock.ts';
import type { PostcardMetadata } from '../ui/photoPostcard.ts';

export type PhotoFilterPreset = 'none' | 'golden' | 'noir' | 'vintage' | 'blueprint';

export const PHOTO_FILTER_CSS: Record<PhotoFilterPreset, string> = {
  none: 'none',
  golden: 'sepia(0.22) saturate(1.25) contrast(1.06)',
  noir: 'grayscale(1) contrast(1.22)',
  vintage: 'sepia(0.32) contrast(0.96) brightness(1.04)',
  blueprint: 'hue-rotate(185deg) saturate(1.4) contrast(1.15)',
};

export interface PhotoOverlayHandles {
  dataOverlays: { group: { visible: boolean } } | null;
  transitOverlay: { mesh: { visible: boolean } } | null;
  buildingHighlight: { group: { visible: boolean }; visible: boolean } | null;
  smartFixMark3d: { group: { visible: boolean }; active: boolean } | null;
  industryLinks3d?: { group: { visible: boolean }; active: boolean } | null;
  disasterTrack3d?: { group: { visible: boolean }; active: boolean } | null;
  defenseOverlay3d: { group: { visible: boolean }; active: boolean } | null;
  curvePreview3d: { group: { visible: boolean }; active: boolean } | null;
  blueprintGhost3d: { group: { visible: boolean }; active: boolean } | null;
  draftPlanGhost3d: { group: { visible: boolean }; active: boolean } | null;
}

export interface PhotoModeControllerDeps {
  getState: () => WorldState;
  getCam: () => CameraState;
  getViewport: () => { width: number; height: number };
  getCanvas: () => HTMLCanvasElement;
  getCtx: () => CanvasRenderingContext2D;
  getCanvas3d: () => HTMLCanvasElement;
  getRenderer3d: () => Renderer3D | null;
  getViewLayer: () => ViewLayerMode;
  getUndergroundFilters: () => UndergroundFilters;
  getActiveTool: () => ToolId;
  getVehicleClock: () => number;
  getFrozenTimeSec: () => number | null;
  getOverlays: () => PhotoOverlayHandles;
  getActiveRidePose: () => PerspectiveCameraPose | null;
  stopCoasterRide: (silent?: boolean) => void;
  prefersReducedMotion: () => boolean;
  closeTransientUi: () => void;
  syncFollowCamUI: () => void;
  announce: (msg: string) => void;
  playClick: () => void;
  playBlessing: () => void;
}

export interface PhotoModeController {
  isActive: () => boolean;
  isDomPhotoMode: () => boolean;
  getDayTimeOverride: () => number | null;
  getSeasonOverride: () => Season | null;
  getOrbitAngle: () => number;
  getEffectiveViewYaw: (isPhotoMode: boolean) => number;
  toggle: (force?: boolean) => void;
  toggleBarHidden: () => void;
  syncControls: () => void;
  stepFrame: (isPhotoMode: boolean, dt: number, manualPanning: boolean, swinging: boolean) => number;
  startFlyover: () => boolean;
  stopFlyover: () => void;
  getFlyoverState: () => { active: boolean; index: number; total: number; label: string };
  setTiltShift: (opts: { enabled?: boolean; focusPct?: number; bandPct?: number; blurPx?: number }) => void;
  toggleTiltShift: () => void;
  exportPostcard: () => Promise<void>;
  bindControls: () => void;
}

export function createPhotoModeController(deps: PhotoModeControllerDeps): PhotoModeController {
  let photoMode = false;
  let photoTiltShift = false;
  let photoTiltShiftFocus = 50;
  let photoTiltShiftBand = 36;
  let photoTiltShiftBlur = 4.5;
  let photoOrbitActive = false;
  let photoOrbitSpeed = 1;
  let photoOrbitAngle = 0;
  const cinematicFlyover = new CinematicFlyover();
  let lastFlyoverLabel = '';
  let photoBarHidden = false;
  let photoPostcardStamp = true;
  let photoSeasonOverride: Season | null = null;
  let photoDayTimeOverride: number | null = null;
  let photoFilter: PhotoFilterPreset = 'none';
  let exportingPostcard = false;

  const syncControls = (): void => {
    const state = deps.getState();
    const tsBtn = document.getElementById('btn-photo-tiltshift');
    const tsOverlay = document.getElementById('photo-tiltshift-overlay');
    const tsControls = document.getElementById('photo-tiltshift-controls');
    if (tsBtn) tsBtn.setAttribute('aria-pressed', String(photoMode && photoTiltShift));
    if (tsOverlay) {
      tsOverlay.hidden = !(photoMode && photoTiltShift);
      const stops = tiltShiftGradientStops(photoTiltShiftFocus, photoTiltShiftBand);
      tsOverlay.style.setProperty('--ts-blur', `${photoTiltShiftBlur}px`);
      tsOverlay.style.setProperty('--ts-top', `${Math.round(stops.topClear * 100)}%`);
      tsOverlay.style.setProperty('--ts-bot', `${Math.round(stops.botClear * 100)}%`);
    }
    if (tsControls) tsControls.hidden = !(photoMode && photoTiltShift);
    const orbBtn = document.getElementById('btn-photo-orbit');
    if (orbBtn) {
      orbBtn.setAttribute('aria-pressed', String(photoMode && photoOrbitActive));
      orbBtn.textContent = photoMode && photoOrbitActive ? '⏸ Orbit' : '🔄 Orbit';
    }
    const flyBtn = document.getElementById('btn-photo-flyover');
    if (flyBtn) {
      flyBtn.setAttribute('aria-pressed', String(photoMode && cinematicFlyover.isActive));
      flyBtn.textContent = photoMode && cinematicFlyover.isActive ? '⏹ Flyover' : '🎬 Flyover';
    }
    const flyNav = document.getElementById('photo-flyover-nav');
    if (flyNav) flyNav.hidden = !(photoMode && cinematicFlyover.isActive);
    const flyLabel = document.getElementById('photo-flyover-label');
    if (flyLabel && cinematicFlyover.isActive) {
      flyLabel.textContent = `${cinematicFlyover.currentStopIndex + 1}/${cinematicFlyover.stopCount} · ${cinematicFlyover.currentLabel}`;
    }
    const orbSpeedSel = document.getElementById('photo-orbit-speed') as HTMLSelectElement | null;
    if (orbSpeedSel && orbSpeedSel.value !== String(photoOrbitSpeed)) orbSpeedSel.value = String(photoOrbitSpeed);
    const tsFocusEl = document.getElementById('photo-ts-focus') as HTMLInputElement | null;
    if (tsFocusEl && tsFocusEl.value !== String(photoTiltShiftFocus)) tsFocusEl.value = String(photoTiltShiftFocus);
    const tsBlurEl = document.getElementById('photo-ts-blur') as HTMLInputElement | null;
    if (tsBlurEl && tsBlurEl.value !== String(photoTiltShiftBlur)) tsBlurEl.value = String(photoTiltShiftBlur);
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
    const stampBtn = document.getElementById('btn-photo-stamp');
    if (stampBtn) stampBtn.setAttribute('aria-pressed', String(photoPostcardStamp));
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
  };

  const toggle = (force?: boolean): void => {
    photoMode = force ?? !photoMode;
    // [review-fix] U1: the Photo button keeps focus after a click, which muted the hotkeys (Q/E, ...) until the map was clicked
    {
      const photoBtn = document.getElementById('btn-photo-mode');
      if (photoBtn && document.activeElement === photoBtn) photoBtn.blur();
    }
    const renderer3d = deps.getRenderer3d();
    if (renderer3d) renderer3d.districtLabelsHidden = photoMode; // [feat-district-identity]
    document.body.classList.toggle('photo-mode', photoMode);
    if (photoMode) {
      deps.stopCoasterRide(true);
      // An open top menu, floating popover, or command palette would otherwise sit over the clean shot and come back afterwards.
      deps.closeTransientUi();
    }
    const bar = document.getElementById('photo-mode-bar');
    if (bar) bar.hidden = !photoMode;
    const btn = document.getElementById('btn-photo-mode');
    if (btn) btn.setAttribute('aria-pressed', String(photoMode));
    document.getElementById('flyout-btn-photo-mode')?.setAttribute('aria-pressed', String(photoMode));
    const ugBar = document.getElementById('underground-bar') as (HTMLElement & { showPopover?: () => void; hidePopover?: () => void }) | null;
    const overlays = deps.getOverlays();
    if (photoMode) {
      if (overlays.dataOverlays) overlays.dataOverlays.group.visible = false;
      if (overlays.transitOverlay) overlays.transitOverlay.mesh.visible = false;
      if (overlays.buildingHighlight) overlays.buildingHighlight.group.visible = false;
      if (overlays.smartFixMark3d) overlays.smartFixMark3d.group.visible = false;
      if (overlays.industryLinks3d) overlays.industryLinks3d.group.visible = false;
      if (overlays.disasterTrack3d) overlays.disasterTrack3d.group.visible = false;
      if (overlays.defenseOverlay3d) overlays.defenseOverlay3d.group.visible = false;
      if (overlays.curvePreview3d) overlays.curvePreview3d.group.visible = false;
      if (overlays.blueprintGhost3d) overlays.blueprintGhost3d.group.visible = false;
      if (overlays.draftPlanGhost3d) overlays.draftPlanGhost3d.group.visible = false;
      try {
        ugBar?.hidePopover?.();
      } catch {
        // Ignore if already hidden
      }
      deps.syncFollowCamUI();
    } else {
      photoDayTimeOverride = null;
      photoSeasonOverride = null;
      photoTiltShift = false;
      photoOrbitActive = false;
      photoOrbitAngle = 0;
      cinematicFlyover.stop();
      photoBarHidden = false;
      photoFilter = 'none';
      if (overlays.dataOverlays) overlays.dataOverlays.group.visible = true;
      if (overlays.buildingHighlight) overlays.buildingHighlight.group.visible = overlays.buildingHighlight.visible;
      if (overlays.smartFixMark3d) overlays.smartFixMark3d.group.visible = overlays.smartFixMark3d.active;
      if (overlays.industryLinks3d) overlays.industryLinks3d.group.visible = overlays.industryLinks3d.active;
      if (overlays.disasterTrack3d) overlays.disasterTrack3d.group.visible = overlays.disasterTrack3d.active;
      if (overlays.defenseOverlay3d) overlays.defenseOverlay3d.group.visible = overlays.defenseOverlay3d.active;
      if (overlays.blueprintGhost3d) overlays.blueprintGhost3d.group.visible = overlays.blueprintGhost3d.active;
      if (overlays.draftPlanGhost3d) overlays.draftPlanGhost3d.group.visible = overlays.draftPlanGhost3d.active;
      if (overlays.curvePreview3d) {
        overlays.curvePreview3d.group.visible = overlays.curvePreview3d.active && deps.getViewLayer() === 'surface';
      }
      if (deps.getViewLayer() === 'underground') {
        try {
          ugBar?.showPopover?.();
        } catch {
          // Ignore if already open
        }
      }
      deps.syncFollowCamUI();
    }
    syncControls();
    deps.announce(photoMode ? 'Photo Mode enabled — HUD hidden (Shift+C to exit)' : 'Exited Photo Mode');
    deps.playClick();
  };

  const toggleBarHidden = (): void => {
    photoBarHidden = !photoBarHidden;
    syncControls();
    deps.announce(photoBarHidden ? 'Photo controls hidden — press H to restore' : 'Photo controls shown');
  };

  const startFlyover = (): boolean => {
    photoOrbitActive = false;
    photoOrbitAngle = 0;
    if (!photoMode) toggle(true);
    const cam = deps.getCam();
    const ok = cinematicFlyover.start(deps.getState(), { x: cam.x, y: cam.y, zoom: cam.zoom, rotation: cam.rotation });
    lastFlyoverLabel = '';
    syncControls();
    return ok;
  };

  const stopFlyover = (): void => {
    cinematicFlyover.stop();
    syncControls();
  };

  const setTiltShift = (opts: { enabled?: boolean; focusPct?: number; bandPct?: number; blurPx?: number }): void => {
    if (opts.enabled !== undefined) photoTiltShift = opts.enabled;
    if (opts.focusPct !== undefined) photoTiltShiftFocus = opts.focusPct;
    if (opts.bandPct !== undefined) photoTiltShiftBand = opts.bandPct;
    if (opts.blurPx !== undefined) photoTiltShiftBlur = opts.blurPx;
    syncControls();
  };

  const toggleTiltShift = (): void => {
    if (!photoMode) toggle(true);
    photoTiltShift = !photoTiltShift;
    syncControls();
  };

  /** Advances flyover/orbit camera motion and returns the active photo-mode yaw offset for this frame. */
  const stepFrame = (isPhotoMode: boolean, dt: number, manualPanning: boolean, swinging: boolean): number => {
    let flyoverYaw = 0;
    if (isPhotoMode && cinematicFlyover.isActive) {
      if (manualPanning) {
        cinematicFlyover.stop();
        syncControls();
      } else if (!swinging) {
        const fRes = cinematicFlyover.step(dt, deps.getCam(), deps.prefersReducedMotion());
        flyoverYaw = fRes.yaw;
        if (fRes.label !== lastFlyoverLabel) {
          lastFlyoverLabel = fRes.label;
          syncControls();
        }
      }
    } else if (isPhotoMode && photoOrbitActive && !manualPanning && !swinging) {
      photoOrbitAngle = (photoOrbitAngle + dt * 0.14 * photoOrbitSpeed + Math.PI * 2) % (Math.PI * 2);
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
      const state = deps.getState();
      const sunSlider = document.getElementById('photo-sun-slider') as HTMLInputElement | null;
      if (sunSlider && document.activeElement !== sunSlider && Math.abs(Number(sunSlider.value) - state.dayTime) > 0.005) {
        sunSlider.value = String(state.dayTime);
      }
    }
    return isPhotoMode && cinematicFlyover.isActive ? flyoverYaw : effectivePhotoViewYaw(isPhotoMode, photoOrbitAngle);
  };

  const exportPostcard = async (): Promise<void> => {
    if (exportingPostcard) return;
    exportingPostcard = true;
    let mod: typeof import('../ui/photoPostcard.ts');
    try {
      mod = await import('../ui/photoPostcard.ts');
    } catch (err) {
      exportingPostcard = false;
      console.error('[photoPostcard] failed to load', err);
      deps.announce('Postcard exporter failed to load. Please retry.');
      return;
    }
    try {
      const { POSTCARD_FOOTER_PX, compositeTiltShift, drawPostcardFrame, formatPostcardFooter } = mod;
      const canvas = deps.getCanvas();
      const canvas3d = deps.getCanvas3d();
      const { width: viewportW, height: viewportH } = deps.getViewport();
      const state = deps.getState();
      const cam = deps.getCam();
      const renderer3d = deps.getRenderer3d();
      const viewLayer = deps.getViewLayer();
      const overlays = deps.getOverlays();

      const outCanvas = document.createElement('canvas');
      const dpr = Math.max(1, canvas.width / Math.max(1, viewportW));
      const pad = Math.round(24 * dpr);
      const footer = Math.round(POSTCARD_FOOTER_PX * dpr);
      outCanvas.width = canvas.width + pad * 2;
      outCanvas.height = canvas.height + pad * 2 + footer;
      const octx = outCanvas.getContext('2d');
      if (!octx) return;
      octx.fillStyle = '#15171a';
      octx.fillRect(0, 0, outCanvas.width, outCanvas.height);
      const sceneCanvas = document.createElement('canvas');
      sceneCanvas.width = canvas.width;
      sceneCanvas.height = canvas.height;
      const sctx = sceneCanvas.getContext('2d');
      if (!sctx) return;

      const draw3DSurface = renderer3d !== null && viewLayer === 'surface';
      if (draw3DSurface && renderer3d) {
        const bh = overlays.buildingHighlight;
        const prevDataVis = overlays.dataOverlays?.group.visible ?? false;
        const prevTransitVis = overlays.transitOverlay?.mesh.visible ?? false;
        const prevBldgVis = bh?.group.visible ?? false;
        const prevSmartFixVis = overlays.smartFixMark3d?.group.visible ?? false;
        const prevIndustryLinksVis = overlays.industryLinks3d?.group.visible ?? false;
        const prevDisasterTrackVis = overlays.disasterTrack3d?.group.visible ?? false;
        const prevCurveVis = overlays.curvePreview3d?.group.visible ?? false;
        const prevDefenseVis = overlays.defenseOverlay3d?.group.visible ?? false;
        const prevBlueprintVis = overlays.blueprintGhost3d?.group.visible ?? false;
        const prevDraftPlanVis = overlays.draftPlanGhost3d?.group.visible ?? false;
        if (overlays.defenseOverlay3d) overlays.defenseOverlay3d.group.visible = false;
        if (overlays.blueprintGhost3d) overlays.blueprintGhost3d.group.visible = false;
        if (overlays.draftPlanGhost3d) overlays.draftPlanGhost3d.group.visible = false;
        if (overlays.dataOverlays) overlays.dataOverlays.group.visible = false;
        if (overlays.transitOverlay) overlays.transitOverlay.mesh.visible = false;
        if (bh) bh.group.visible = false;
        if (overlays.smartFixMark3d) overlays.smartFixMark3d.group.visible = false;
      if (overlays.industryLinks3d) overlays.industryLinks3d.group.visible = false;
        if (overlays.disasterTrack3d) overlays.disasterTrack3d.group.visible = false;
        if (overlays.curvePreview3d) overlays.curvePreview3d.group.visible = false;
        renderer3d.districtLabelsHidden = true; // [feat-district-identity] postcards never carry the district names
        const activeRidePose = deps.getActiveRidePose();
        renderer3d.render(state, cam, viewportW, viewportH, {
          timeSec: deps.getVehicleClock(),
          dayTimeOverride: photoDayTimeOverride,
          seasonOverride: photoMode ? photoSeasonOverride : null,
          focusDimTarget: 0,
          viewYaw: activeRidePose ? 0 : effectivePhotoViewYaw(photoMode, photoOrbitAngle),
          perspectiveCam: activeRidePose,
        });
        renderer3d.districtLabelsHidden = photoMode; // [feat-district-identity]
        sctx.save();
        sctx.filter = PHOTO_FILTER_CSS[photoFilter];
        sctx.drawImage(canvas3d, 0, 0, canvas.width, canvas.height);
        sctx.restore();
        if (!photoMode && !document.body.classList.contains('photo-mode')) {
          if (overlays.dataOverlays) overlays.dataOverlays.group.visible = prevDataVis;
          if (overlays.transitOverlay) overlays.transitOverlay.mesh.visible = prevTransitVis;
          if (bh) bh.group.visible = prevBldgVis;
          if (overlays.smartFixMark3d) overlays.smartFixMark3d.group.visible = prevSmartFixVis;
          if (overlays.industryLinks3d) overlays.industryLinks3d.group.visible = prevIndustryLinksVis;
          if (overlays.disasterTrack3d) overlays.disasterTrack3d.group.visible = prevDisasterTrackVis;
          if (overlays.defenseOverlay3d) overlays.defenseOverlay3d.group.visible = prevDefenseVis;
          if (overlays.curvePreview3d) overlays.curvePreview3d.group.visible = prevCurveVis;
          if (overlays.blueprintGhost3d) overlays.blueprintGhost3d.group.visible = prevBlueprintVis;
          if (overlays.draftPlanGhost3d) overlays.draftPlanGhost3d.group.visible = prevDraftPlanVis;
        }
      }
      renderWorld(deps.getCtx(), state, cam, viewportW, viewportH, {
        hoverTile: null as Coord | null,
        selectedTile: null,
        previewTiles: [],
        previewCostFaith: 0,
        previewLabel: '',
        activeTool: deps.getActiveTool(),
        overlay: 'none',
        timeSec: deps.getFrozenTimeSec() ?? performance.now() / 1000,
        vehicleTimeSec: deps.getVehicleClock(),
        routeQueryActive: false,
        selectedUnitIds: undefined,
        selectionScreenRect: null,
        gridMode: 'off',
        showProblemBadges: false,
        previewDetails: null,
        corridorPlan: null,
        viewLayer,
        undergroundFilters: deps.getUndergroundFilters(),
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
        compositeTiltShift(octx, sceneCanvas, pad, pad, canvas.width, canvas.height, dpr, {
          focusPct: photoTiltShiftFocus,
          bandPct: photoTiltShiftBand,
          blurPx: photoTiltShiftBlur,
        });
      }
      const chosen = state.getChosenCiv();
      const meta: PostcardMetadata = {
        worldName: state.worldName,
        civName: chosen.name,
        year: state.paceYear,
        season: photoMode && photoSeasonOverride ? photoSeasonOverride : state.season,
        era: chosen.era,
        population: chosen.population,
        happinessPct: getCachedHappiness(state, chosen.id)?.score,
        seedCode: encodeMapSeedCode(extractMapSeedConfig(state)),
      };
      drawPostcardFrame(octx, outCanvas.width, outCanvas.height, pad, dpr, meta, photoPostcardStamp);
      const postcardInfo = formatPostcardFooter(meta);
      await new Promise<void>((resolve) => {
        outCanvas.toBlob((blob) => {
          try {
            if (!blob) return;
            const url = URL.createObjectURL(blob);
            const a = document.createElement('a');
            a.href = url;
            a.download = postcardInfo.filename;
            a.click();
            URL.revokeObjectURL(url);
            deps.announce('Saved Isometric Postcard PNG');
            deps.playBlessing();
          } finally {
            resolve();
          }
        }, 'image/png');
      });
    } finally {
      exportingPostcard = false;
    }
  };

  const bindControls = (): void => {
    document.getElementById('btn-photo-mode')?.addEventListener('click', () => toggle());
    document.getElementById('flyout-btn-photo-mode')?.addEventListener('click', () => toggle());
    document.getElementById('btn-photo-exit')?.addEventListener('click', () => toggle(false));
    document.getElementById('btn-photo-tiltshift')?.addEventListener('click', () => {
      photoTiltShift = !photoTiltShift;
      syncControls();
      deps.playClick();
    });
    document.getElementById('btn-photo-orbit')?.addEventListener('click', () => {
      photoOrbitActive = !photoOrbitActive;
      if (photoOrbitActive) cinematicFlyover.stop();
      syncControls();
      deps.playClick();
    });
    document.getElementById('photo-orbit-speed')?.addEventListener('change', (e) => {
      const val = Number((e.target as HTMLSelectElement).value);
      if (Number.isFinite(val) && val !== 0) photoOrbitSpeed = val;
      syncControls();
      deps.playClick();
    });
    document.getElementById('btn-photo-flyover')?.addEventListener('click', () => {
      if (cinematicFlyover.isActive) {
        cinematicFlyover.stop();
        deps.announce('Stopped cinematic flyover');
      } else {
        startFlyover();
        deps.announce(`Cinematic flyover started (${cinematicFlyover.stopCount} stops)`);
      }
      syncControls();
      deps.playClick();
    });
    document.getElementById('btn-flyover-prev')?.addEventListener('click', () => {
      cinematicFlyover.prevStop(deps.getCam());
      syncControls();
      deps.playClick();
    });
    document.getElementById('btn-flyover-next')?.addEventListener('click', () => {
      cinematicFlyover.nextStop(deps.getCam());
      syncControls();
      deps.playClick();
    });
    document.getElementById('photo-ts-preset')?.addEventListener('change', (e) => {
      const presetId = (e.target as HTMLSelectElement).value as TiltShiftPresetId;
      const preset = TILT_SHIFT_PRESETS[presetId];
      if (preset) {
        photoTiltShiftFocus = preset.focusPct;
        photoTiltShiftBand = preset.bandPct;
        photoTiltShiftBlur = preset.blurPx;
        syncControls();
        deps.playClick();
      }
    });
    document.getElementById('photo-ts-focus')?.addEventListener('input', (e) => {
      const val = Number((e.target as HTMLInputElement).value);
      if (Number.isFinite(val)) {
        photoTiltShiftFocus = Math.max(15, Math.min(85, val));
        syncControls();
      }
    });
    document.getElementById('photo-ts-blur')?.addEventListener('input', (e) => {
      const val = Number((e.target as HTMLInputElement).value);
      if (Number.isFinite(val)) {
        photoTiltShiftBlur = Math.max(2, Math.min(8, val));
        syncControls();
      }
    });
    document.getElementById('btn-photo-yaw-reset')?.addEventListener('click', () => {
      photoOrbitActive = false;
      photoOrbitAngle = 0;
      cinematicFlyover.stop();
      syncControls();
      deps.playClick();
    });
    document.getElementById('photo-sun-label')?.addEventListener('click', (e) => {
      e.preventDefault();
      photoDayTimeOverride = null;
      syncControls();
      deps.playClick();
    });
    document.getElementById('btn-photo-hide-bar')?.addEventListener('click', (e) => {
      (e.currentTarget as HTMLButtonElement | null)?.blur();
      toggleBarHidden();
      deps.playClick();
    });
    document.getElementById('photo-season-select')?.addEventListener('change', (e) => {
      const val = (e.currentTarget as HTMLSelectElement).value;
      photoSeasonOverride = val === 'Spring' || val === 'Summer' || val === 'Autumn' || val === 'Winter' ? val : null;
      syncControls();
      deps.playClick();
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
      syncControls();
      deps.playClick();
    });
    document.getElementById('btn-photo-stamp')?.addEventListener('click', () => {
      photoPostcardStamp = !photoPostcardStamp;
      syncControls();
      deps.playClick();
    });
    document.getElementById('btn-photo-export')?.addEventListener('click', exportPostcard);
    document.getElementById('photo-mode-bar')?.addEventListener('click', (e) => {
      const btn = (e.target as HTMLElement).closest<HTMLButtonElement>('button[data-photo-time]');
      if (!btn?.dataset.photoTime) return;
      btn.blur();
      photoDayTimeOverride = Number(btn.dataset.photoTime);
      syncControls();
      deps.playClick();
    });
  };

  return {
    isActive: () => photoMode,
    isDomPhotoMode: () => photoMode || document.body.classList.contains('photo-mode'),
    getDayTimeOverride: () => photoDayTimeOverride,
    getSeasonOverride: () => photoSeasonOverride,
    getOrbitAngle: () => photoOrbitAngle,
    getEffectiveViewYaw: (isPhotoMode) => effectivePhotoViewYaw(isPhotoMode, photoOrbitAngle),
    toggle,
    toggleBarHidden,
    syncControls,
    stepFrame,
    startFlyover,
    stopFlyover,
    getFlyoverState: () => ({
      active: cinematicFlyover.isActive,
      index: cinematicFlyover.currentStopIndex,
      total: cinematicFlyover.stopCount,
      label: cinematicFlyover.currentLabel,
    }),
    setTiltShift,
    toggleTiltShift,
    exportPostcard,
    bindControls,
  };
}
