import type { WorldState } from '../sim/engine.ts';
import { startIncident } from '../sim/incidents.ts';
import { startCityEvent } from '../sim/events.ts';
import { triggerSpectacle } from '../sim/spectacles.ts';
import { stampStructure } from '../sim/stampStructure.ts';
import { computeAirportTier } from '../sim/aviation.ts';
import { createShowcaseMetropolis } from '../sim/showcaseCity.ts';
import { MAP_PRESET_LABELS } from '../sim/saveSlots.ts';
import { centerCameraOnTile, clampZoom } from '../render/isoMath.ts';
import { getTerrainMeshCache } from '../render/sprites.ts';
import { terrainSurfaceHeightAt } from '../render3d/terrainField.ts';
import type { Renderer3D, Quality3D } from '../render3d/renderer3d.ts';
import type { DataOverlays3D, DataOverlayFlags } from '../render3d/overlays3d.ts';
import type { CommandPaletteController } from '../ui/commandPalette.ts';
import type { CommandProvider, CommandRegistry } from './commandRegistry.ts';
import type { WhyPanelController } from '../ui/whyPanel.ts';
import type { WhyMetricId } from '../sim/causality/index.ts';
import type { MapSeedConfig } from '../sim/seedCodes.ts';
import { encodeMapSeedCode, decodeMapSeedCode } from '../sim/seedCodes.ts';
import type { HeatmapLensId } from '../sim/heatmapMetrics.ts';
import type { CoasterRideTelemetry } from '../render3d/coasterCityRide.ts';
import type { WatchCardPin } from '../sim/watchCards.ts';
import { normalizeWorldClimate } from '../sim/climates.ts';
import type { SimWorkerStats } from '../sim/worker/simWorkerClient.ts';
import type {
  CameraState,
  CityEventKind,
  CivicSpectacleKind,
  CustomCoasterDesign,
  Season,
  ServiceFundingId,
  SpectacleKindId,
  StructureType,
  TelegraphedDisasterKind,
  WorldClimate,
} from '../types.ts';
import { MAP_SIZE } from '../types.ts';

export interface DebugBridgeDeps {
  getState: () => WorldState;
  setState: (next: WorldState) => void;
  cam: CameraState;
  settleWorldTick: () => void;
  jumpCamera: (x: number, y: number) => void;
  updateMetrics: () => void;
  toggleUndergroundMode: (mode: 'underground' | 'surface') => void;
  getRenderer3D: () => Renderer3D | null;
  getDataOverlays: () => DataOverlays3D | null;
  getViewport: () => { w: number; h: number };
  startTour: () => void;
  tourNext: () => void;
  tourSkip: () => void;
  getTourStepsLength: () => number;
  isTourActive: () => boolean;
  setOverlays: (f: Partial<DataOverlayFlags>) => void;
  getOverlayFlags: () => DataOverlayFlags;
  rotateCamera: (dir: -1 | 1) => void;
  isRotating: () => boolean;
  setRotTweenMs: (ms: number) => void;
  openBuildingInspect: (x: number, y: number) => void;
  closeBuildingInspect: () => void;
  openThemeParkStudio: () => void;
  openCoasterDesigner: (x?: number, y?: number) => void;
  tryFollowAtScreen: (sx: number, sy: number) => boolean;
  getFollowState: () => Record<string, unknown> | null;
  pickTileAtScreen: (sx: number, sy: number) => { tx: number; ty: number };
  commandPalette: CommandPaletteController;
  appCommandRegistry: CommandRegistry;
  whyPanel: WhyPanelController;
  openHistoryCharts: () => void;
  openTreasurySinks: () => void;
  openCityArcs: () => void;
  openJointProjects: () => void;
  enterSculptMode: (opts?: { seedConfig?: MapSeedConfig }) => void;
  exitSculptMode: (startYear1?: boolean) => void;
  setFrozenTimeSec: (sec: number | null) => void;
  setDebugNoDilemmas: (on: boolean) => void;
  setSimSpeed: (speed: 0 | 1 | 2 | 4) => void;
  flushBeforeWorldSwap: () => void;
  clearActiveSlot: () => void;
  setCurrentMap: (map: { key: string; label: string }) => void;
  resetUiForNewWorld: () => void;
  onShowcaseLoaded?: () => void;
  syncHudPlannerToggles: () => void;
  resetInspector: () => void;
  rideCoaster: (x: number, y: number) => boolean;
  exitCoasterRide: () => void;
  getCoasterRideState: () => CoasterRideTelemetry | null;
  setCoasterRideSeat: (mode: 'front' | 'chase') => CoasterRideTelemetry | null;
  rideTransitCab: (lineId?: string) => boolean;
  stopTransitCab: () => void;
  getTransitRideState: () => import('../render3d/transitCityRide.ts').TransitRideTelemetry | null;
  setTransitRideSeat: (mode: 'front' | 'chase') => import('../render3d/transitCityRide.ts').TransitRideTelemetry | null;
  startFlyover: () => boolean;
  stopFlyover: () => void;
  getFlyoverState: () => { active: boolean; index: number; total: number; label: string };
  setTiltShift: (opts: { enabled?: boolean; focusPct?: number; bandPct?: number; blurPx?: number }) => void;
  setHeatmapLens: (lens: HeatmapLensId) => void;
  getHeatmapLens: () => HeatmapLensId;
  pinWatchCard: (x: number, y: number) => unknown;
  unpinWatchCard: (id: string) => void;
  clearWatchCards: () => void;
  getWatchCards: () => readonly WatchCardPin[];
  simWorkerStats?: () => SimWorkerStats | null;
}

/**
 * Installs the localhost-only `window.__isoDebug` handle (playtest, capture, and automated checks).
 * Demo stampers are lazy-loaded on call so they stay out of the main bundle.
 */
export function installDebugBridge(deps: DebugBridgeDeps): void {
  if (typeof window === 'undefined') return;
  if (window.location.hostname !== '127.0.0.1' && window.location.hostname !== 'localhost') return;

  (window as unknown as Record<string, unknown>).__isoDebug = {
    getState: () => {
      deps.settleWorldTick();
      return deps.getState();
    },
    cam: deps.cam,
    startIncident: (kind: 'fire' | 'crime', x: number, y: number, severity: 1 | 2 | 3 = 2) => {
      deps.settleWorldTick();
      const state = deps.getState();
      const t = state.tiles[y]?.[x];
      const o = t?.multiTileOrigin ? state.tiles[t.multiTileOrigin.y]?.[t.multiTileOrigin.x] : t;
      return o ? startIncident(state, kind, o, severity) : null;
    },
    startHazard: (kind: 'blackout' | 'flood' | 'medical', x: number, y: number, severity: 1 | 2 | 3 = 2) => {
      const state = deps.getState();
      const t = state.tiles[y]?.[x];
      const o = t?.multiTileOrigin ? state.tiles[t.multiTileOrigin.y]?.[t.multiTileOrigin.x] : t;
      return o ? startIncident(state, kind, o, severity) : null;
    },
    fund: (id: ServiceFundingId, pct: number) => deps.getState().setServiceFunding(id, pct),
    startCityEvent: (kind: CityEventKind, x: number, y: number) => {
      deps.settleWorldTick();
      const state = deps.getState();
      const t = state.tiles[y]?.[x];
      const o = t?.multiTileOrigin ? state.tiles[t.multiTileOrigin.y]?.[t.multiTileOrigin.x] : t;
      return o ? startCityEvent(state, kind, o) : null;
    },
    startCivicSpectacle: (kind: CivicSpectacleKind) => {
      deps.settleWorldTick();
      return deps.getState().launchCivicSpectacle(kind);
    },
    triggerSpectacle: (kind: SpectacleKindId, x: number, y: number) => {
      deps.settleWorldTick();
      const state = deps.getState();
      return triggerSpectacle(state, state.chosenCivId, kind, x, y);
    },
    setStructure: (type: StructureType, x: number, y: number, rot: 0 | 1 | 2 | 3 = 0) => {
      deps.settleWorldTick();
      const state = deps.getState();
      const r = stampStructure(state, type, x, y, rot);
      if (r) state.markAllRenderDirty();
      return r;
    },
    aviationDemo: async (x: number, y: number, tier: 1 | 2 | 3 = 3) => {
      const { stampAirportDemo } = await import('../sim/aviationDemo.ts');
      const state = deps.getState();
      stampAirportDemo(state, x, y, tier);
      state.markAllRenderDirty();
      return computeAirportTier(state.tiles, state.chosenCivId);
    },
    cleanTechDemo: async (x: number, y: number) => {
      deps.settleWorldTick();
      const { stampCleanTechDemo } = await import('../sim/cleanTech/demo.ts');
      return stampCleanTechDemo(deps.getState(), x, y);
    },
    focusTile: (x: number, y: number, zoom?: number) => {
      deps.jumpCamera(x, y);
      if (typeof zoom === 'number' && Number.isFinite(zoom)) {
        deps.cam.zoom = clampZoom(zoom);
      }
    },
    setDayTime: (t: number) => {
      const state = deps.getState();
      state.dayTime = t;
      state.autoCycleDay = false;
      deps.updateMetrics();
    },
    setSeason: (season: Season) => {
      const state = deps.getState();
      const midMonth: Record<Season, number> = { Spring: 4, Summer: 7, Autumn: 10, Winter: 1 };
      state.setCalendarDate(state.year, midMonth[season] ?? 4);
      state.season = season;
      state.markAllRenderDirty();
      deps.getRenderer3D()?.invalidateAll();
      deps.updateMetrics();
    },
    setClimate: (climate: WorldClimate) => {
      const state = deps.getState();
      state.climate = normalizeWorldClimate(climate);
      state.markAllRenderDirty();
      deps.getRenderer3D()?.invalidateAll();
      deps.updateMetrics();
    },
    setWeatherOverride: (wx: Record<string, unknown> | null) => {
      const g = globalThis as { __wx?: Record<string, unknown> };
      if (wx && typeof wx === 'object') g.__wx = { ...wx };
      else delete g.__wx;
      deps.getRenderer3D()?.invalidateAll();
    },
    simWorkerStats: () => deps.simWorkerStats?.() ?? null,
    setUnderground: (on: boolean) => deps.toggleUndergroundMode(on ? 'underground' : 'surface'),
    setRenderer3D: (_on: boolean) => undefined,
    setQuality3D: (q: Quality3D) => deps.getRenderer3D()?.setQuality(q),
    stats3D: () => deps.getRenderer3D()?.getStats() ?? null,
    r3d: () => deps.getRenderer3D(),
    ux: {
      startTour: () => deps.startTour(),
      tourStep: (i: number) => {
        deps.startTour();
        for (let k = 0; k < i; k++) deps.tourNext();
      },
      endTour: () => deps.tourSkip(),
      setOverlays: (f: Partial<DataOverlayFlags>) => deps.setOverlays(f),
      flags: () => ({ ...deps.getOverlayFlags() }),
      rotate: (d: -1 | 1) => deps.rotateCamera(d),
      rotating: () => deps.isRotating(),
      setRotateMs: (ms: number) => deps.setRotTweenMs(ms),
      viewport: () => deps.getViewport(),
      inspectBuilding: (x: number, y: number) => deps.openBuildingInspect(x, y),
      closeInspect: () => deps.closeBuildingInspect(),
      openThemeParkStudio: () => deps.openThemeParkStudio(),
      openCoasterDesigner: (x?: number, y?: number) => deps.openCoasterDesigner(x, y),
      applyCustomCoaster: (x: number, y: number, design: Partial<CustomCoasterDesign>) =>
        deps.getState().applyCustomCoasterDesign(x, y, design),
      followAtScreen: (sx: number, sy: number) => deps.tryFollowAtScreen(sx, sy),
      followState: () => deps.getFollowState(),
      startTelegraphedDisaster: (kind: TelegraphedDisasterKind) =>
        deps.getState().startTelegraphedDisaster(kind),
      toggleEvacuation: (active?: boolean) =>
        deps.getState().toggleEvacuation(active),
      unlockTechNode: (nodeId: string) =>
        deps.getState().unlockTechNode(nodeId as import('../types.ts').TechNodeId),
      setTechTreeEnabled: (enabled: boolean) =>
        deps.getState().setTechTreeEnabled(enabled),
      techTreeState: () =>
        deps.getState().getTechTreeState(),
      draftPlanState: () => {
        const dp = deps.getState().draftPlan;
        return { ...dp, itemsCount: dp.items.length };
      },
      overlayTris: () => {
        const d = deps.getDataOverlays();
        return d
          ? {
              traffic: d.triangleCount('traffic'),
              landValue: d.triangleCount('landValue'),
              pollution: d.triangleCount('pollution'),
              rent: d.triangleCount('rent'),
              coverageGaps: d.triangleCount('coverageGaps'),
              parking: d.triangleCount('parking'),
              telecom: d.triangleCount('telecom'),
              resources: d.triangleCount('resources'),
              buildMs: d.lastBuildMs,
            }
          : null;
      },
      rideCoaster: (x: number, y: number) => deps.rideCoaster(x, y),
      exitCoasterRide: () => deps.exitCoasterRide(),
      coasterRideState: () => deps.getCoasterRideState(),
      coasterRideSeat: (mode: 'front' | 'chase') => deps.setCoasterRideSeat(mode),
      rideTransitCab: (lineId?: string) => deps.rideTransitCab(lineId),
      stopTransitCab: () => deps.stopTransitCab(),
      transitRideState: () => deps.getTransitRideState(),
      transitRideSeat: (mode: 'front' | 'chase') => deps.setTransitRideSeat(mode),
      startFlyover: () => deps.startFlyover(),
      stopFlyover: () => deps.stopFlyover(),
      flyoverState: () => deps.getFlyoverState(),
      setTiltShift: (opts: { enabled?: boolean; focusPct?: number; bandPct?: number; blurPx?: number }) =>
        deps.setTiltShift(opts),
      setHeatmapLens: (lens: HeatmapLensId) => deps.setHeatmapLens(lens),
      heatmapLens: () => deps.getHeatmapLens(),
      pinWatchCard: (x: number, y: number) => deps.pinWatchCard(x, y),
      unpinWatchCard: (id: string) => deps.unpinWatchCard(id),
      clearWatchCards: () => deps.clearWatchCards(),
      watchCards: () => deps.getWatchCards(),
      tourSteps: deps.getTourStepsLength(),
      pickAt: (sx: number, sy: number) => deps.pickTileAtScreen(sx, sy),
      surfaceHeight: (x: number, z: number) =>
        terrainSurfaceHeightAt(getTerrainMeshCache(), deps.getState().tiles, x, z),
      openCommandPalette: (initialQuery?: string) => deps.commandPalette.open(initialQuery),
      closeCommandPalette: () => deps.commandPalette.close(),
      searchCommands: (query: string, limit = 50) =>
        deps.appCommandRegistry
          .search(query, limit)
          .map(({ id, label, category, subtitle, shortcut, badge }) => ({
            id,
            label,
            category,
            subtitle,
            shortcut,
            badge,
          })),
      runCommand: (id: string) => deps.commandPalette.runById(id),
      registerCommandProvider: (provider: CommandProvider) => deps.appCommandRegistry.registerProvider(provider),
      openWhyPanel: (metric: WhyMetricId) => deps.whyPanel.openForMetric(deps.getState(), metric),
      openWhyTile: (tx: number, ty: number) => deps.whyPanel.openForTile(deps.getState(), tx, ty),
      openHistoryCharts: () => deps.openHistoryCharts(),
      openTreasurySinks: () => deps.openTreasurySinks(),
      openCityArcs: () => deps.openCityArcs(),
      openJointProjects: () => deps.openJointProjects(),
      enterSculptMode: (opts?: { seedConfig?: MapSeedConfig }) => deps.enterSculptMode(opts),
      exitSculptMode: (startYear1 = true) => deps.exitSculptMode(startYear1),
      encodeSeedCode: (config: MapSeedConfig) => encodeMapSeedCode(config),
      decodeSeedCode: (code: string) => decodeMapSeedCode(code),
    },
    freezeTime: (sec: number | null) => deps.setFrozenTimeSec(sec),
    shotMode: (on = true) => {
      if (on && deps.isTourActive()) deps.tourSkip();
      deps.setDebugNoDilemmas(on);
      deps.setSimSpeed(on ? 0 : 1);
      const r3d = deps.getRenderer3D();
      if (r3d) r3d.resolutionHold = on;
      if (on) document.body.classList.add('shot-mode');
      else document.body.classList.remove('shot-mode');
      if (on) document.querySelector<HTMLButtonElement>('#milestone-banner [aria-label^="Dismiss"]')?.click();
      document.querySelectorAll<HTMLDialogElement>('dialog[open]').forEach((dlg) => dlg.close());
    },
    loadShowcase: () => {
      const next = createShowcaseMetropolis();
      deps.flushBeforeWorldSwap();
      deps.clearActiveSlot();
      deps.setCurrentMap({ key: 'showcase', label: MAP_PRESET_LABELS.showcase });
      deps.setState(next);
      deps.resetUiForNewWorld();
      deps.onShowcaseLoaded?.();
      deps.cam.rotation = 0;
      const cap = next.getChosenCiv().capital ?? { x: Math.floor(MAP_SIZE / 2), y: Math.floor(MAP_SIZE / 2) };
      centerCameraOnTile(deps.cam, cap.x, cap.y);
      deps.cam.zoom = 1.38;
      deps.syncHudPlannerToggles();
      deps.updateMetrics();
      deps.resetInspector();
    },
  };
}
