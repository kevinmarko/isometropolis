import { ZONE_META, getEffectiveRoadStyle, hasSubwayStation, isMegaWonder, isViaductStation } from '../sim/constants.ts';
import { WorldState } from '../sim/engine.ts';
import { CameraState, CityIncident, MAP_SIZE, OverlayMode } from '../types.ts';
import { screenToTile } from './isoMath.ts';
import { getServiceOverlayKind, serviceOverlayTint } from './serviceOverlay.ts';
import { getUtilityLayer, utilityLayerMinimapHex } from './utilityOverlay.ts';
import type { StructureType } from '../types.ts';
import { isAviationPiece } from '../sim/aviation.ts'; // [feat-aviation]
import { isFishShoal } from '../sim/fishing.ts';
import { fishShoalColors } from '../ui/fishGameDisplay.ts';
import { CLIMATE_MINIMAP_COLORS, normalizeWorldClimate } from '../sim/climates.ts';
import type { WorldClimate } from '../types.ts';

type ScratchCanvas = OffscreenCanvas | HTMLCanvasElement;

function createScratchCanvas(w: number, h: number): ScratchCanvas | null {
  const cw = Math.max(1, Math.floor(w));
  const ch = Math.max(1, Math.floor(h));
  if (typeof OffscreenCanvas !== 'undefined') {
    try {
      return new OffscreenCanvas(cw, ch);
    } catch {
      // Fall through to DOM canvas
    }
  }
  if (typeof document !== 'undefined' && typeof document.createElement === 'function') {
    const c = document.createElement('canvas');
    c.width = cw;
    c.height = ch;
    return c;
  }
  return null;
}

function getScratch2D(canvas: ScratchCanvas | null): CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D | null {
  if (!canvas) return null;
  try {
    return canvas.getContext('2d') as CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D | null;
  } catch {
    return null;
  }
}

export type LandValueSubMode = 'landValue' | 'pollution';
let activeLandValueSubMode: LandValueSubMode = 'landValue';

export function getLandValueSubMode(): LandValueSubMode {
  return activeLandValueSubMode;
}

export function setLandValueSubMode(sub: LandValueSubMode): void {
  activeLandValueSubMode = sub;
}

const abgrCache = new Map<string, number>();

function hexToAbgr(hex: string): number {
  let cached = abgrCache.get(hex);
  if (cached !== undefined) return cached;
  let clean = hex.startsWith('#') ? hex.slice(1) : hex;
  if (clean.length === 3) {
    clean = clean[0] + clean[0] + clean[1] + clean[1] + clean[2] + clean[2];
  }
  const r = parseInt(clean.slice(0, 2), 16) || 0;
  const g = parseInt(clean.slice(2, 4), 16) || 0;
  const b = parseInt(clean.slice(4, 6), 16) || 0;
  cached = ((255 << 24) | (b << 16) | (g << 8) | r) >>> 0;
  abgrCache.set(hex, cached);
  return cached;
}

let minimapScratch: ScratchCanvas | null = null;
let minimapImageData: ImageData | null = null;
let minimapPixels: Uint32Array | null = null;
let lastMinimapDirtyVersion = -1;
let lastMinimapTotalTicks = -1;
let lastMinimapOverlay: OverlayMode | null = null;
let lastMinimapServiceKind = '';
let lastMinimapUtilityLayer = '';
let lastMinimapLandValueSubMode = '';
let lastMinimapClimate: WorldClimate | null = null;

/** Utilities overhaul: the new power / water / sewage / trash buildings read at a glance on the minimap. */
export const UTILITY_MINIMAP_COLOR: Partial<Record<StructureType, string>> = {
  power_plant: '#facc15',
  gas_plant: '#fb923c',
  wind_turbine: '#e5e7eb',
  solar_farm: '#1d4ed8',
  offshore_wind: '#67e8f9',
  heliostat_tower: '#f59e0b',
  battery_park: '#84cc16',
  nuclear_plant: '#a3e635',
  water_well: '#7dd3fc',
  water_pump: '#0ea5e9',
  water_tower: '#38bdf8',
  water_treatment: '#0369a1',
  sewage_outfall: '#a16207',
  sewage_plant: '#854d0e',
  landfill: '#78716c',
  incinerator: '#c2410c',
  compost_yard: '#65a30d',
  plasma_gasifier: '#2dd4bf',
};
let lastMinimapTilesRef: WorldState['tiles'] | null = null;

export function getMinimapColor(state: WorldState, x: number, y: number, overlay: OverlayMode): string {
  const t = state.tiles[y][x];
  if (t.terrain === 'lava') return '#ef4444';
  if (t.onFire > 0) return '#f97316';

  if (overlay === 'zoning' && t.zone !== 'none') {
    return ZONE_META[t.zone].solid;
  }
  if (overlay === 'realms' && t.ownerCivId !== null) {
    return state.getCiv(t.ownerCivId)?.color ?? '#94a3b8';
  }
  if (overlay === 'fertility' && t.elevation > 0) {
    return t.fertility > 70 ? '#22c55e' : t.fertility > 40 ? '#eab308' : '#78350f';
  }
  if (overlay === 'resources' && t.resourceNode !== 'none' && (t.resourceNode !== 'fish' || isFishShoal(t))) {
    // A fish shoal is pale teal (a dimmer shade while it is below one worthwhile catch): nothing like the greens, greys and darks below.
    if (t.resourceNode === 'fish') return fishShoalColors(t).minimap;
    // Coal is dark charcoal: nothing like the stone grey, the gold yellow or the green of timber and berries.
    if (t.resourceNode === 'coal') return '#26262a';
    // Oil is blue-black, a shade bluer than coal's charcoal.
    if (t.resourceNode === 'oil') return '#141c30';
    return t.resourceNode === 'gold_ore' ? '#facc15' : t.resourceNode === 'stone' ? '#cbd5e1' : '#16a34a';
  }
  if (overlay === 'threats') {
    if (t.blockaded) return '#ef4444';
    if (t.breached) return '#f97316';
    if (t.structure === 'sea_fort' || t.structure === 'citadel' || t.structure === 'watchtower') return '#38bdf8';
    if (t.elevation > 0) return t.plagueTimer > 0 ? '#a855f7' : '#1e293b';
  }
  if (overlay === 'civic' && t.elevation > 0) {
    if (t.plagueTimer > 0) return '#dc2626';
    if (
      t.structure === 'hospital' ||
      t.structure === 'neighborhood_clinic' ||
      t.structure === 'medical_research_center' ||
      t.structure === 'emergency_ops_center' ||
      t.structure === 'fire_aviation_base' ||
      t.structure === 'police_hq' ||
      t.structure === 'broadcast_tower' ||
      t.structure === 'embassy' ||
      t.structure === 'aquatics_center' ||
      t.structure === 'public_bathhouse' ||
      t.structure === 'botanical_conservatory' ||
      t.structure === 'granary' ||
      t.structure === 'cemetery' ||
      t.structure === 'crematorium' ||
      t.structure === 'homeless_shelter' ||
      t.structure === 'cell_tower' ||
      t.structure === 'fiber_hub' ||
      t.structure === 'prison' ||
      t.structure === 'rehab_center' ||
      t.structure === 'early_warning_radar' ||
      t.structure === 'tsunami_buoy' ||
      t.structure === 'emergency_shelter' ||
      t.structure === 'mayors_statue'
    ) {
      return '#34d399';
    }
    if (t.structure === 'aqueduct' || t.moisture >= 58) return '#0ea5e9';
  }
  if (overlay === 'trade' && t.ownerCivId !== null) {
    if (
      t.structure === 'market' ||
      t.structure === 'bank' ||
      t.structure === 'emporium' ||
      t.structure === 'department_store' ||
      t.structure === 'boutique_arcade' ||
      t.structure === 'business_park' ||
      t.structure === 'showroom' ||
      t.structure === 'data_center' ||
      t.structure === 'logistics_hub' ||
      t.structure === 'grocer' ||
      t.structure === 'bistro' ||
      t.structure === 'taproom' ||
      t.structure === 'cocktail_bar' ||
      t.structure === 'warehouse' ||
      t.structure === 'town_hall' ||
      t.structure === 'dock' ||
      t.structure === 'airdock' ||
      t.structure === 'granary' ||
      t.structure === 'gate' ||
      t.structure === 'cargo_seaport' ||
      t.structure === 'ferry_terminal' ||
      t.structure === 'freight_depot' ||
      t.structure === 'toll_booth'
    ) {
      return '#facc15';
    }
    if (t.structure === 'canal' || t.structure === 'drawbridge') return '#38bdf8';
    if (t.structure === 'road' || t.structure === 'bridge' || t.elevatedDeck?.kind === 'highway') return '#a855f7';
  }
  if (overlay === 'traffic') {
    if (
      t.structure === 'transit_depot' ||
      t.structure === 'tour_bus_depot' ||
      hasSubwayStation(t) ||
      t.structure === 'train_station' ||
      isViaductStation(t) ||
      t.structure === 'ferry_terminal' ||
      t.structure === 'parking_garage' ||
      t.structure === 'grand_central_hall' ||
      t.structure === 'gondola_station' ||
      t.structure === 'funicular_station' ||
      t.structure === 'bike_share_dock' ||
      t.structure === 'transit_portal'
    ) {
      return '#22d3ee';
    }
    if (t.structure === 'cargo_seaport') return '#38bdf8';
    if (t.structure === 'canal') return '#0284c7';
    if (t.elevatedDeck?.kind === 'hsr') return '#0284c7';
    if (t.structure === 'rail_track' || t.structure === 'rail_bridge' || t.elevatedDeck?.kind === 'el_rail') return '#f59e0b';
    if (t.structure === 'pedestrian_street' || (t.sunkenHighway && t.parkCapStyle) || t.hasBikeLane) return '#10b981';
    if (t.subwayTunnel && t.structure === 'none') return '#06b6d4';
    if (
      t.structure === 'road' ||
      t.structure === 'bridge' ||
      t.structure === 'gate' ||
      t.structure === 'drawbridge' ||
      t.structure === 'roundabout' ||
      t.structure === 'toll_booth' ||
      t.structure === 'highway_ramp' ||
      t.structure === 'highway_interchange' ||
      t.elevatedDeck?.kind === 'highway'
    ) {
      const tl = t.trafficLoad ?? 0;
      return tl >= 68 ? '#ef4444' : tl >= 38 ? '#eab308' : '#22c55e';
    }
    if (t.structure !== 'none' && t.ownerCivId !== null) {
      return t.roadConnected ? '#38bdf8' : '#f97316';
    }
  }
  if (overlay === 'tourism') {
    if (t.structure === 'regional_airport' || t.structure === 'international_airport') return '#38bdf8';
    if (isAviationPiece(t.structure)) return '#38bdf8'; // [feat-aviation]
    if (t.structure === 'cruise_terminal') return '#06b6d4';
    if (t.structure === 'tour_bus_depot' || t.hasTourBusStop || t.manualStopKind === 'tour_bus') return '#fb923c';
    if (t.structure === 'grand_hotel' || t.structure === 'beach_resort') return '#facc15';
    const ownerCiv = t.ownerCivId !== null ? state.getCiv(t.ownerCivId) : undefined;
    const ax = t.multiTileOrigin?.x ?? x;
    const ay = t.multiTileOrigin?.y ?? y;
    const metric =
      ownerCiv?.tourismTileMetrics?.get(y * MAP_SIZE + x) ??
      ownerCiv?.tourismTileMetrics?.get(ay * MAP_SIZE + ax);
    if (metric) {
      if (metric.role === 'gateway') return '#38bdf8';
      if (metric.role === 'tour_hub') return '#fb923c';
      if (metric.role === 'lodging') return '#facc15';
      if (metric.role === 'nightlife' || metric.role === 'theme_park') return '#ec4899';
      if (metric.goldPerTick >= 3 || metric.visitors >= 20 || metric.tourBusServed) return '#f43f5e';
      return '#f59e0b';
    }
    if (
      t.structure === 'airdock' ||
      t.structure === 'ferry_terminal' ||
      t.structure === 'grand_central' ||
      t.structure === 'grand_central_hall'
    ) {
      return '#38bdf8';
    }
    if (
      t.structure === 'museum' ||
      t.structure === 'art_museum' ||
      t.structure === 'natural_history_museum' ||
      t.structure === 'opera_house' ||
      t.structure === 'stadium' ||
      t.structure === 'arena' ||
      t.structure === 'zoo' ||
      t.structure === 'theme_park_gate' ||
      t.structure === 'roller_coaster' ||
      t.structure === 'ferris_wheel' ||
      t.structure === 'water_park' ||
      t.structure === 'neon_casino' ||
      t.structure === 'observation_tower' ||
      t.structure === 'cathedral' ||
      t.structure === 'botanical_dome' ||
      t.structure === 'wonder'
    ) {
      return '#ec4899';
    }
  }
  if (overlay === 'noise' && t.elevation > 0) {
    const nl = t.noiseLevel ?? 0;
    if (nl >= 52) return '#ef4444';
    if (nl >= 26) return '#f59e0b';
    if (t.structure !== 'none') return '#22c55e';
  }
  if (overlay === 'services') {
    const c = serviceOverlayTint(state, t, getServiceOverlayKind());
    // Minimap pixels are opaque: painting every served tile green would hide the terrain, so only problems and
    // stations show (served land keeps its normal colour).
    if (c && c.level !== 'full') return c.hex;
  }
  if (overlay === 'land_value' && t.elevation > 0) {
    if (activeLandValueSubMode === 'pollution') {
      const pol = t.pollution ?? 0;
      if (pol >= 65) return '#eb2e8f';
      if (pol >= 32) return '#f56b24';
      if (pol >= 10) return '#f2c738';
    } else {
      const lv = t.landValue ?? 40;
      if ((t.pollution ?? 0) >= 45 || lv < 35) return '#b45309';
      if (lv >= 70) return '#a855f7';
      if (lv >= 52) return '#38bdf8';
    }
  }
  if (overlay === 'utilities' && getUtilityLayer() !== 'overview') {
    const hex = utilityLayerMinimapHex(t, getUtilityLayer());
    if (hex) return hex;
  } else if (overlay === 'utilities') {
    if (t.structure === 'power_plant' || t.structure === 'substation') return '#facc15';
    if (t.structure === 'aqueduct') return '#0ea5e9';
    const uc = UTILITY_MINIMAP_COLOR[t.structure];
    if (uc) return uc;
    if (
      t.structure === 'road' ||
      t.structure === 'bridge' ||
      t.structure === 'gate' ||
      t.structure === 'pedestrian_street' ||
      t.structure === 'transit_depot' ||
      t.structure === 'metro_station' ||
      t.structure === 'drawbridge' ||
      t.structure === 'ferry_terminal' ||
      t.structure === 'roundabout'
    ) {
      if (!t.roadConnected) return '#ef4444';
      if (t.powered && t.watered) return '#22c55e';
      if (t.watered) return '#38bdf8';
      return t.powered ? '#a855f7' : '#94a3b8';
    }
    if (t.structure !== 'none' && t.ownerCivId !== null) {
      if (t.missingUtility === 'road') return '#ef4444';
      if (t.missingUtility === 'job') return '#fb923c';
      if (t.missingUtility === 'water' || t.missingUtility === 'power') return '#eab308';
      if (t.powered && t.watered) return '#22c55e';
      if (t.watered) return '#38bdf8';
    }
  }

  if (t.elevatedDeck?.kind === 'highway') return '#334155';
  if (t.elevatedDeck?.kind === 'hsr') return '#0284c7';
  if (t.elevatedDeck?.kind === 'el_rail') return '#b45309';
  if (t.sunkenHighway && t.parkCapStyle) return '#34d399';
  if (t.structure === 'grand_central_hall') return '#fbbf24';
  if (t.structure === 'rail_track' || t.structure === 'rail_bridge') {
    return '#78350f';
  }
  if (t.structure === 'train_station' || t.structure === 'freight_depot' || isViaductStation(t)) {
    return state.getCiv(t.ownerCivId)?.color ?? '#38bdf8';
  }
  if (t.structure === 'canal') return '#0284c7';
  if (t.structure === 'drawbridge') return '#38bdf8';
  if (t.structure === 'ferry_terminal') return '#14b8a6';
  if (t.structure === 'cargo_seaport') return '#f59e0b';
  if (t.structure === 'regional_airport' || t.structure === 'international_airport') return '#38bdf8';
  if (isAviationPiece(t.structure)) return '#38bdf8'; // [feat-aviation]
  if (t.structure === 'cruise_terminal') return '#06b6d4';
  if (t.structure === 'tour_bus_depot') return '#fb923c';
  if (t.structure === 'grand_hotel') return '#facc15';
  if (isMegaWonder(t.structure)) return '#fde047';
  if (
    t.structure === 'road' ||
    t.structure === 'bridge' ||
    t.structure === 'roundabout' ||
    t.structure === 'toll_booth' ||
    t.structure === 'highway_ramp' ||
    t.structure === 'highway_interchange'
  ) {
    const rStyle = getEffectiveRoadStyle(t);
    if (rStyle === 'highway' || rStyle === 'highway_elevated') return '#334155';
    if (rStyle === 'avenue_4lane') return '#475569';
    if (rStyle === 'one_way') return '#6366f1';
    if (rStyle === 'street') return '#64748b';
    if (rStyle === 'bus_tram' || rStyle === 'bus_lane') return '#be123c';
    if (rStyle === 'bike_green' || t.hasBikeLane) return '#10b981';
    if (rStyle === 'tree_avenue') return '#65a30d';
    if (rStyle === 'dirt') return '#a16207';
    return '#cbd5e1';
  }
  if (t.structure === 'town_hall' || t.structure === 'wonder') return '#ffffff';
  const utilityColor = UTILITY_MINIMAP_COLOR[t.structure];
  if (utilityColor && t.ownerCivId !== null) return utilityColor;
  if (t.structure !== 'none' && t.structure !== 'ruins') {
    return state.getCiv(t.ownerCivId)?.color ?? '#cbd5e1';
  }

  const mc = CLIMATE_MINIMAP_COLORS[normalizeWorldClimate(state.climate)];
  if (t.terrain === 'deep_water') return mc.deepWater;
  if (t.terrain === 'water') return mc.water;
  if (t.terrain === 'sand') return mc.sand;
  if (t.terrain === 'mountain') return t.elevation >= 4 ? mc.mountainHigh : mc.mountain;
  if (t.terrain === 'hill') return mc.hill;
  if (t.terrain === 'forest') return mc.forest;
  if (t.terrain === 'fertile') return mc.fertile;
  if (t.terrain === 'scorched') return mc.scorched;
  return mc.grass;
}

/** How a live incident is drawn on the minimap: null once it is over (resolved) so the dot disappears with the fire. */
export function incidentMinimapMark(
  inc: Pick<CityIncident, 'kind' | 'phase' | 'severity'>,
  nowMs: number
): { color: string; radius: number; alpha: number } | null {
  if (inc.phase === 'resolved') return null;
  const pulse = 0.5 + 0.5 * Math.sin(nowMs * (inc.kind === 'fire' ? 0.009 : 0.014));
  const onScene = inc.phase === 'on_scene';
  const radius = 2.2 + inc.severity * 0.5 + pulse * 1.6;
  if (inc.kind === 'fire') return { color: onScene ? '#fdba74' : '#f97316', radius, alpha: 0.75 + 0.25 * pulse };
  // [feat-budget-emergency]
  // Power cut: amber; flood: teal; medical call: white with a red pulse
  if (inc.kind === 'blackout') return { color: onScene ? '#fde68a' : '#f59e0b', radius, alpha: 0.75 + 0.25 * pulse };
  if (inc.kind === 'flood') return { color: onScene ? '#99f6e4' : '#14b8a6', radius, alpha: 0.8 };
  if (inc.kind === 'medical') return { color: pulse > 0.5 ? '#ef4444' : '#f8fafc', radius, alpha: 0.85 };
  // [/feat-budget-emergency]
  // Crime: alternates red / blue like a light bar; steady blue once police are on scene
  const flip = Math.sin(nowMs * 0.012) > 0;
  return { color: onScene ? '#3b82f6' : flip ? '#ef4444' : '#3b82f6', radius, alpha: 0.85 };
}

export function renderMinimap(
  canvas: HTMLCanvasElement,
  state: WorldState,
  cam: CameraState,
  viewportW: number,
  viewportH: number,
  overlay: OverlayMode
): void {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const size = canvas.width;
  const cell = size / MAP_SIZE;

  if (!minimapScratch) {
    minimapScratch = createScratchCanvas(MAP_SIZE, MAP_SIZE);
  }
  const sctx = getScratch2D(minimapScratch);
  if (sctx && typeof sctx.createImageData === 'function') {
    if (!minimapImageData) {
      minimapImageData = sctx.createImageData(MAP_SIZE, MAP_SIZE);
      minimapPixels = new Uint32Array(minimapImageData.data.buffer);
    }
    const dirtyVer = state.renderDirtyVersion;
    const isSimOverlay =
      overlay === 'traffic' ||
      overlay === 'utilities' ||
      overlay === 'land_value' ||
      overlay === 'noise' ||
      overlay === 'threats' ||
      overlay === 'civic' ||
      overlay === 'services' ||
      overlay === 'tourism';
    const simTickKey = isSimOverlay ? state.totalTicks : -1;
    const climate = normalizeWorldClimate(state.climate);
    if (
      lastMinimapTilesRef !== state.tiles ||
      lastMinimapDirtyVersion !== dirtyVer ||
      lastMinimapOverlay !== overlay ||
      lastMinimapTotalTicks !== simTickKey ||
      lastMinimapClimate !== climate ||
      (overlay === 'services' && lastMinimapServiceKind !== getServiceOverlayKind()) ||
      (overlay === 'utilities' && lastMinimapUtilityLayer !== getUtilityLayer()) ||
      (overlay === 'land_value' && lastMinimapLandValueSubMode !== activeLandValueSubMode)
    ) {
      lastMinimapServiceKind = getServiceOverlayKind();
      lastMinimapUtilityLayer = getUtilityLayer();
      lastMinimapLandValueSubMode = activeLandValueSubMode;
      lastMinimapClimate = climate;
      lastMinimapTilesRef = state.tiles;
      lastMinimapDirtyVersion = dirtyVer;
      lastMinimapOverlay = overlay;
      lastMinimapTotalTicks = simTickKey;
      const pix = minimapPixels!;
      let idx = 0;
      for (let y = 0; y < MAP_SIZE; y++) {
        for (let x = 0; x < MAP_SIZE; x++) {
          pix[idx++] = hexToAbgr(getMinimapColor(state, x, y, overlay));
        }
      }
      sctx.putImageData(minimapImageData, 0, 0);
    }
    ctx.save();
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(minimapScratch!, 0, 0, size, size);
    ctx.restore();
  } else {
    for (let y = 0; y < MAP_SIZE; y++) {
      for (let x = 0; x < MAP_SIZE; x++) {
        ctx.fillStyle = getMinimapColor(state, x, y, overlay);
        ctx.fillRect(x * cell, y * cell, Math.ceil(cell), Math.ceil(cell));
      }
    }
  }

  // Draw active Trade Routes
  if (state.tradeRoutes.length > 0) {
    ctx.save();
    ctx.setLineDash([4, 3]);
    ctx.lineWidth = overlay === 'trade' ? 1.8 : 1.1;
    for (const r of state.tradeRoutes) {
      if (!r.active) continue;
      ctx.strokeStyle =
        r.mode === 'air' ? '#c084fc' : r.mode === 'sea' ? '#38bdf8' : '#fbbf24';
      ctx.beginPath();
      ctx.moveTo((r.fromCity.x + 0.5) * cell, (r.fromCity.y + 0.5) * cell);
      ctx.lineTo((r.toCity.x + 0.5) * cell, (r.toCity.y + 0.5) * cell);
      ctx.stroke();
    }
    ctx.setLineDash([]);
    ctx.restore();
  }

  // Highlight active Avatars, Skyships, Raiders & Mythic Bosses on minimap
  for (const u of state.units) {
    if (u.hp <= 0) continue;
    if (u.role === 'dragon' || u.role === 'behemoth' || u.role === 'kraken') {
      ctx.fillStyle = u.role === 'kraken' ? '#2dd4bf' : '#ef4444';
      ctx.fillRect(u.x * cell - 2.5, u.y * cell - 2.5, 5, 5);
    } else if (u.isRaider) {
      ctx.fillStyle = u.isInvasionLeader ? '#fde047' : '#f43f5e';
      const sz = u.isInvasionLeader ? 4.2 : 2.8;
      ctx.fillRect(u.x * cell - sz * 0.5, u.y * cell - sz * 0.5, sz, sz);
    } else if (u.role === 'avatar') {
      ctx.fillStyle = '#fde047';
      ctx.fillRect(u.x * cell - 2, u.y * cell - 2, 4, 4);
    } else if (u.role === 'airship') {
      ctx.fillStyle = '#38bdf8';
      ctx.fillRect(u.x * cell - 1.5, u.y * cell - 1.5, 3, 3);
    } else if (u.role === 'ferry') {
      ctx.fillStyle = '#2dd4bf';
      ctx.fillRect(u.x * cell - 1.5, u.y * cell - 1.5, 3, 3);
    } else if (u.role === 'cargo_ship') {
      ctx.fillStyle = '#fbbf24';
      ctx.fillRect(u.x * cell - 1.75, u.y * cell - 1.75, 3.5, 3.5);
    } else if (u.role === 'cruise_ship') {
      ctx.fillStyle = '#67e8f9';
      ctx.fillRect(u.x * cell - 1.75, u.y * cell - 1.75, 3.5, 3.5);
    } else if (u.role === 'water_taxi') {
      ctx.fillStyle = '#22d3ee';
      ctx.fillRect(u.x * cell - 1.25, u.y * cell - 1.25, 2.5, 2.5);
    } else if (u.role === 'freight_truck') {
      ctx.fillStyle = '#f59e0b';
      ctx.fillRect(u.x * cell - 1.25, u.y * cell - 1.25, 2.5, 2.5);
    } else if (u.role === 'tour_bus') {
      ctx.fillStyle = '#fb7185';
      ctx.fillRect(u.x * cell - 1.25, u.y * cell - 1.25, 2.5, 2.5);
    } else if (u.role === 'parade_float') {
      ctx.fillStyle = '#f472b6';
      ctx.fillRect(u.x * cell - 1.5, u.y * cell - 1.5, 3, 3);
    }
    // [feat-budget-emergency]
    else if (u.role === 'repair_crew') {
      ctx.fillStyle = '#fb923c';
      ctx.fillRect(u.x * cell - 1.25, u.y * cell - 1.25, 2.5, 2.5);
    } else if (u.role === 'hearse') {
      ctx.fillStyle = '#94a3b8';
      ctx.fillRect(u.x * cell - 1.25, u.y * cell - 1.25, 2.5, 2.5);
    } else if (u.role === 'dump_truck') {
      ctx.fillStyle = '#f59e0b';
      ctx.fillRect(u.x * cell - 1.25, u.y * cell - 1.25, 2.5, 2.5);
    } else if (u.role === 'school_bus') {
      ctx.fillStyle = '#facc15';
      ctx.fillRect(u.x * cell - 1.25, u.y * cell - 1.25, 2.5, 2.5);
    }
    // [/feat-budget-emergency]
    // [feat-resource-deposits-fish-game] The Hunting Lodge's hunter out after deer (villagers and boats have no dot).
    else if (u.role === 'hunter') {
      ctx.fillStyle = '#84cc16';
      ctx.fillRect(u.x * cell - 1.25, u.y * cell - 1.25, 2.5, 2.5);
    }
  }

  // Fires (orange) and crimes (red / blue) in progress: a pulsing dot per live incident, nothing when there are none.
  const incidents = state.incidents;
  if (incidents && incidents.length > 0) {
    const nowMs = typeof performance !== 'undefined' ? performance.now() : 0;
    for (let i = 0; i < incidents.length; i++) {
      const inc = incidents[i];
      const m = incidentMinimapMark(inc, nowMs);
      if (!m) continue;
      const cx = (inc.x + inc.w * 0.5) * cell;
      const cy = (inc.y + inc.h * 0.5) * cell;
      ctx.fillStyle = m.color;
      ctx.globalAlpha = m.alpha;
      ctx.beginPath();
      ctx.arc(cx, cy, m.radius, 0, Math.PI * 2);
      ctx.fill();
      ctx.globalAlpha = 1;
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 0.8;
      ctx.stroke();
    }
  }

  // Pulsing Invasion Warning Beacon on minimap
  const activeInv = state.getActiveInvasionEvent();
  if (activeInv) {
    const pulseR = 4.5 + (Math.sin(performance.now() * 0.007) * 0.5 + 0.5) * 4.5;
    ctx.save();
    ctx.strokeStyle = '#f43f5e';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.arc((activeInv.spawnX + 0.5) * cell, (activeInv.spawnY + 0.5) * cell, pulseR, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }

  // Camera viewport trapezoid
  const corners = [
    screenToTile(0, 0, cam, viewportW, viewportH),
    screenToTile(viewportW, 0, cam, viewportW, viewportH),
    screenToTile(viewportW, viewportH, cam, viewportW, viewportH),
    screenToTile(0, viewportH, cam, viewportW, viewportH),
  ];

  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  corners.forEach((c, idx) => {
    const mx = c.tx * cell;
    const my = c.ty * cell;
    if (idx === 0) ctx.moveTo(mx, my);
    else ctx.lineTo(mx, my);
  });
  ctx.closePath();
  ctx.stroke();
}
