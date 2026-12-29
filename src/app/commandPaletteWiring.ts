/**
 * Extracted Command Palette provider registration and top-bar Why? chip wiring from main.ts.
 */
import { registerDefaultProviders, type CommandRegistry, type PaletteLensId } from './commandRegistry.ts';
import { WHY_METRIC_IDS, WHY_METRIC_META, type WhyMetricId } from '../sim/causality/index.ts';
import { findRideableCoaster } from '../render3d/coasterCityRide.ts';
import { OUTLINE_RING_RADIUS, outlineKeys, ringTileKeys } from '../ui/problemsModel.ts';
import type { WorldState } from '../sim/engine.ts';
import type { Coord, OverlayMode, ToolId } from '../types.ts';
import type { HeatmapLensId } from '../sim/heatmapMetrics.ts';

export interface CommandWiringDeps {
  appCommandRegistry: CommandRegistry;
  getState: () => WorldState;
  getOverlay: () => OverlayMode;
  getActiveTool: () => ToolId;
  getSelectedTile: () => Coord | null;
  setSelectedTile: (c: Coord | null) => void;
  setSmartFixMark: (m: any) => void;
  smartFixMarkMs: number;
  selectTool: (tool: ToolId) => void;
  selectOverlay: (mode: OverlayMode) => void;
  ux: any;
  hud: any;
  modals: any;
  sound: any;
  cam: any;
  flyTo: (x: number, y: number, zoom: number, ms: number) => void;
  refreshInspector: () => void;
  openBuildingInspect: (x: number, y: number) => void;
  dockTabs: any;
  mapGeneratorModal: any;
  blueprintPanel: any;
  photoModeCtrl: any;
  sculptMode: any;
  whyPanel?: any;
  dialogsCtrl?: any;
  getWhyPanel: () => any;
  getDialogsCtrl: () => any;
  watchCardsHud: any;
  saveWorld: (silent: boolean) => void;
  toggleFollowCam: () => void;
  toggleUndergroundMode: () => void;
  openLineBuilder: (opts: any) => void;
  toggleDraftPlanMode: () => void;
  startTour: () => void;
  performUndo: () => void;
  performRedo: () => void;
  rideCoaster: (x: number, y: number) => void;
  rideTransitCab: () => void;
  applyHeatmapLens: (lens: HeatmapLensId) => void;
  openCityArcs: () => void;
  openJointProjects: () => void;
  openTreasurySinks: () => void;
}

export function registerAppCommandProviders(d: CommandWiringDeps): void {
d.appCommandRegistry.clearProviders();
registerDefaultProviders(d.appCommandRegistry, {
  getState: d.getState,
  selectTool: d.selectTool,
  toggleOverlay: (mode) => {
    const toggleOff =
      mode !== 'none' &&
      d.getOverlay() === mode &&
      mode !== 'services' &&
      mode !== 'utilities' &&
      mode !== 'land_value';
    d.selectOverlay(toggleOff ? 'none' : mode);
  },
  getCurrentOverlay: d.getOverlay,
  toggle3DLens: (lens: PaletteLensId) => {
    const next = !d.ux.flags[lens];
    d.ux.setOverlay(lens, next);
    d.hud.announce(`${next ? 'Enabled' : 'Disabled'} 3D ${lens} lens`);
  },
  get3DLensFlags: () => ({
    traffic: d.ux.flags.traffic,
    landValue: d.ux.flags.landValue,
    pollution: d.ux.flags.pollution,
    transit: Boolean(d.ux.flags.transit),
  }),
  focusDistrict: (districtId, centroid) => {
    const dist = d.getState().districts.find((d) => d.id === districtId);
    d.getState().selectActiveDistrict(districtId);
    d.hud.syncDistrictBrush(d.getState());
    if (centroid) {
      d.flyTo(centroid.x, centroid.y, Math.max(d.cam.zoom, 1.15), 700);
      d.setSelectedTile({ x: centroid.x, y: centroid.y });
      d.refreshInspector();
    }
    d.hud.announce(dist ? `Focused district: ${dist.name}` : `Selected district #${districtId}`);
    d.sound.playClick();
  },
  focusTile: (x, y, opts) => {
    d.flyTo(x, y, Math.max(d.cam.zoom, 1.25), 700);
    d.setSelectedTile({ x, y });
    d.refreshInspector();
    if (opts?.inspect) {
      d.openBuildingInspect(x, y);
      d.dockTabs?.select('inspect');
    }
    d.sound.playClick();
  },
  focusProblemSpot: (spot) => {
    d.flyTo(spot.coord.x, spot.coord.y, Math.max(d.cam.zoom, 1.2), 700);
    d.setSelectedTile({ x: spot.coord.x, y: spot.coord.y });
    d.refreshInspector();
    d.dockTabs?.select('inspect');
    let area = spot.problemKind
      ? outlineKeys({ problem: spot.problemKind, focus: spot.coord, tiles: d.getState().tiles, civId: d.getState().getChosenCiv().id })
      : ringTileKeys(spot.coord, OUTLINE_RING_RADIUS);
    if (area.size === 0) area = ringTileKeys(spot.coord, OUTLINE_RING_RADIUS);
    d.setSmartFixMark({
      area,
      spot: new Set([`${spot.coord.x},${spot.coord.y}`]),
      tool: d.getActiveTool(),
      until: performance.now() + d.smartFixMarkMs,
    });
    d.hud.announce(spot.label);
    d.sound.playClick();
  },
  actions: {
    openCityHall: () => d.modals.openCityHall(),
    openWorldMap: () => d.modals.openWorld(),
    openMapGenerator: () => d.mapGeneratorModal.open(),
    openBlueprints: () => d.blueprintPanel.open(),
    openUtilities: () => {
      const btn = document.getElementById('btn-utilities') as HTMLButtonElement | null;
      if (btn) btn.click();
      else (document.getElementById('utilities-dialog') as HTMLDialogElement | null)?.showModal();
    },
    openPantheon: () => d.modals.openPantheon(),
    openAges: () => d.modals.openAges(),
    openOracles: () => d.modals.openOracles(),
    openArchCatalog: () => {
      d.getDialogsCtrl().openArchitectureCatalog(false);
    },
    saveWorld: () => d.saveWorld(false),
    togglePhotoMode: () => d.photoModeCtrl.toggle(),
    toggleFollowCam: () => d.toggleFollowCam(),
    toggleUnderground: () => d.toggleUndergroundMode(),
    openLineBuilder: () => d.openLineBuilder({ mode: 'bus', editLineId: null }),
    toggleDraftPlan: () => d.toggleDraftPlanMode(),
    startTour: () => d.startTour(),
    focusCapital: () => {
      const cap = d.getState().getChosenCiv().capital;
      if (cap) {
        d.flyTo(cap.x, cap.y, Math.max(d.cam.zoom, 1.25), 700);
        d.setSelectedTile({ ...cap });
        d.refreshInspector();
        d.sound.playClick();
      }
    },
    undo: () => d.performUndo(),
    redo: () => d.performRedo(),
    rideCoaster: () => {
      const sel = d.getSelectedTile();
      if (sel && d.getState().tiles[sel.y]?.[sel.x]?.structure === 'roller_coaster') {
        d.rideCoaster(sel.x, sel.y);
        return;
      }
      const found = findRideableCoaster(d.getState(), d.getState().chosenCivId);
      if (found) d.rideCoaster(found.x, found.y);
      else d.hud.announceFailure('Build a finished roller coaster first to ride it.');
    },
    rideTransitCab: () => d.rideTransitCab(),
    startFlyover: () => {
      d.photoModeCtrl.startFlyover();
    },
    toggleTiltShift: () => {
      d.photoModeCtrl.toggleTiltShift();
    },
    setHeatmapLens: (lens) => d.applyHeatmapLens(lens),
    pinSelectedWatch: () => {
      const sel = d.getSelectedTile();
      if (sel) d.watchCardsHud.pin(sel.x, sel.y);
      else d.hud.announceFailure('Select a tile, intersection, mine or station first.');
    },
    clearWatchCards: () => d.watchCardsHud.clear(),
  },
});

}

export function wireWhyChipsAndExtraCommands(d: CommandWiringDeps): void {
const CHIP_WHY_MAP: Record<string, WhyMetricId> = {
  'hud-faith': 'faith',
  'hud-food': 'food',
  'hud-wood': 'wood',
  'hud-stone': 'stone',
  'hud-gold': 'gold',
  'hud-pop': 'population',
};
for (const [elId, metric] of Object.entries(CHIP_WHY_MAP)) {
  const chip = document.getElementById(elId)?.closest<HTMLElement>('.metric-chip');
  if (chip) {
    chip.style.cursor = 'pointer';
    chip.addEventListener('click', (e) => {
      if ((e.target as HTMLElement | null)?.closest('button, a, input, select')) return;
      d.getWhyPanel().openForMetric(d.getState(), metric);
      d.sound.playClick();
    });
  }
}

d.appCommandRegistry.registerProvider(() => [
  {
    id: 'panel:tech-tree',
    label: 'Open Civic Tech Tree (Development Points)',
    category: 'panel',
    icon: '🌳',
    subtitle: 'Spend Development Points to rush Metro, Bullet Rail, Clean Fusion, Gigafactories & Resilience early',
    keywords: ['tech', 'tree', 'development', 'points', 'dp', 'progression', 'unlock', 'specialize', 'metro', 'fusion'],
    badge: 'Ages',
    priority: 68,
    run: () => {
      d.modals.openTechTree();
      d.sound.playClick();
    },
  },
  {
    id: 'action:toggle-evacuation',
    label: d.getState().getChosenCiv().evacuationActive ? 'All Clear (Lift Evacuation Order)' : 'Evacuate City to Shelters',
    category: 'action',
    icon: d.getState().getChosenCiv().evacuationActive ? '✅' : '🚨',
    subtitle: 'Route citizens to Emergency Shelters (-85% casualties max · -35% C/I · 8🪙/t)',
    keywords: ['evacuate', 'evacuation', 'shelter', 'disaster', 'tornado', 'tsunami', 'siren', 'all clear'],
    badge: 'Disaster',
    priority: 65,
    run: () => {
      const res = d.getState().toggleEvacuation();
      d.hud.updateMetrics(d.getState(), true);
      d.hud.updateDisasterPill(d.getState());
      d.hud.announce(res.message);
      d.sound.playClick();
    },
  },
  {
    id: 'action:sculpt-and-seed-code',
    label: 'Map Seed Share Code & Pre-Game Sculpt Mode',
    category: 'action',
    icon: '🏔️',
    subtitle: 'Enter Year 0 free terrain/deposit sculptor & copy or apply compact map share codes',
    keywords: ['seed', 'share code', 'sculpt', 'year 0', 'terrain', 'brush', 'deposits', 'coal', 'oil', 'fish', 'map generator'],
    badge: 'Year 0',
    priority: 60,
    run: () => {
      if (d.sculptMode.isActive()) {
        d.sculptMode.exit({ startYear1: true });
      } else {
        d.sculptMode.enter();
      }
    },
  },
  {
    id: 'panel:map-generator-share-codes',
    label: 'Open Map Generator Studio (Share Codes)',
    category: 'panel',
    icon: '🗺️',
    subtitle: 'Generate maps, copy/paste ISO1 share codes, or launch into Year 0 Sculpt Mode',
    keywords: ['map generator', 'share code', 'seed', 'preset', 'climate', 'sculpt', 'new world'],
    badge: 'Maps',
    priority: 58,
    run: () => d.mapGeneratorModal.open(),
  },
  {
    id: 'panel:city-arcs',
    label: 'City Arcs & World Event Bids',
    category: 'panel',
    icon: '🏆',
    subtitle: 'World Expo / Summer Games Bid, Waterfront Revival & Zero-Carbon Grid Pact',
    keywords: ['arcs', 'bids', 'world expo', 'summer games', 'waterfront', 'zero carbon', 'storyline'],
    badge: 'Arcs',
    priority: 59,
    run: () => d.openCityArcs(),
  },
  {
    id: 'panel:joint-projects',
    label: 'Joint International Infrastructure',
    category: 'panel',
    icon: '🌐',
    subtitle: 'Co-funded Cross-Border HSR, International Crossings & Shared Tidal Barriers',
    keywords: ['joint', 'international', 'hsr', 'bridge', 'tunnel', 'tidal', 'barrier', 'diplomacy', 'sabotage'],
    badge: 'Diplomacy',
    priority: 57,
    run: () => d.openJointProjects(),
  },
  {
    id: 'panel:city-history-charts',
    label: 'City History & Policy Impact Charts',
    category: 'panel',
    icon: '📈',
    subtitle: 'Population, modal split, treasury breakdown & emissions vs sea-level rise',
    keywords: ['history', 'charts', 'sparklines', 'trends', 'modal split', 'emissions', 'sea level', 'policy impact'],
    badge: 'Charts',
    priority: 58,
    run: () => d.getDialogsCtrl().openHistoryCharts(),
  },
  {
    id: 'panel:treasury-sinks',
    label: 'Late-Game Treasury Sinks',
    category: 'panel',
    icon: '👑',
    subtitle: 'Sovereign Monuments, Foreign Aid Grants & Bespoke District Commissions',
    keywords: ['treasury', 'sinks', 'sovereign', 'monument', 'foreign aid', 'marshall', 'district', 'commission'],
    badge: 'Treasury',
    priority: 56,
    run: () => d.openTreasurySinks(),
  },
  ...WHY_METRIC_IDS.map((metric) => {
    const meta = WHY_METRIC_META[metric];
    return {
      id: `why:${metric}`,
      label: `Why? ${meta.label}`,
      category: 'problem' as const,
      icon: meta.icon,
      subtitle: `Causal drill-down for ${meta.label} drivers & quick fixes`,
      keywords: ['why', 'diagnose', 'cause', 'explain', 'fix', metric, meta.label.toLowerCase()],
      badge: 'Why?',
      priority: 44,
      run: () => d.whyPanel.openForMetric(d.getState(), metric),
    };
  }),
]);

}
