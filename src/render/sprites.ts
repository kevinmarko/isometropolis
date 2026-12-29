/**
 * The 2D canvas layer drawn on top of the 3D (WebGL) city: tile overlays (zoning pads, data tints, grid, borders,
 * hover / selection / placement previews), map labels, effects and HUD cards. The underground view is drawn here in
 * full (undergroundRenderer.ts). The city surface itself is drawn by src/render3d.
 */
import { computeLightingRig } from './lighting.ts';
import { TerrainMeshCache } from './terrainMesh.ts';
import {
  SUBWAY_DEPTH_Y,
  TUNNEL_DEPTH_Y,
  WATER_DEPTH_Y,
  expandSubwayPathPoints,
  renderUndergroundView,
  subwayElevationAt,
  type UndergroundFilters,
} from './undergroundRenderer.ts';
import {
  LANDFILL_MAX_LOT_DIM,
  TOOL_DEFS,
  ZONE_META,
  getFixedMultiTileDims,
  getMultiTileSize,
  getStructureServiceRadius,
  getUnitVeterancyRank,
  hasSubwayStation,
  hasWaterConduit,
  isMultiTile,
  isMultiTile2x2,
  isMultiTileFrontCorner,
  isRotatableBuildingTool,
  isSizableDecreeTool,
  isWaterPipeEra,
} from '../sim/constants.ts';
import { resolveBuildingPlacementRot } from '../sim/stationAlignment.ts';
import { DISTRICT_SPEC_DEFS, computeDistrictSummaries, getDistrictForTile } from '../sim/districts.ts';
import { WorldState } from '../sim/engine.ts';
import { hasStoneDeposit, isReservedDeposit } from '../sim/mineSites.ts';
import { isFishShoal } from '../sim/fishing.ts';
import { fishShoalColors } from '../ui/fishGameDisplay.ts';
import { networkGapMap } from '../sim/networkDiagnostics.ts';
import { BUSY_TRAFFIC_LOAD, CONGESTED_TRAFFIC_LOAD, TRAFFIC_ROAD_STRUCTURES } from '../sim/trafficThresholds.ts';
import { isUnitGarrisoned } from '../sim/units.ts';
import { drawnBy3D, drawnTornadoBy3D, drawnWorldFxBy3D, flightEnd, flightProgressAt, hasStarted, pendingHitHp, shownHp, stillDying } from '../render3d/fx/battleFxLogic.ts';
import {
  CameraRotation,
  CameraState,
  Coord,
  CorridorDragPlan,
  ELEVATION_PX,
  FollowTarget,
  MAP_SIZE,
  OverlayMode,
  PlacementSynergy,
  Season,
  StructureType,
  SurveyGridMode,
  TILE_H,
  TILE_W,
  Tile,
  ToolId,
  ToolPreviewDetails,
  TransitMode,
  UnitAgent,
  ViewLayerMode,
  getSubwayCurveGeom,
} from '../types.ts';
import {
  type ViewCornerProvider,
  computeVisibleViewBounds,
  getCameraRotation,
  inBounds,
  rotateGridCoord,
  tileToScreenElevated,
  unrotateTileIndex,
  viewStepToWorldDelta,
} from './isoMath.ts';
import { drawRouteQueryOverlay, type RouteQueryView } from './routeQuery.ts';
import { getUtilityLayer, utilityLayerTint, utilityTintCss } from './utilityOverlay.ts';
import { fmtResidents, forecastText, getServiceOverlayKind, serviceOverlayTint, tintToCss } from './serviceOverlay.ts';
import { forecastServiceStation, getStationLoad, type StationLoad } from '../sim/serviceCapacity.ts';
import { getStationExtensionBonus } from '../sim/serviceExtensions.ts';
import type { Civilization } from '../types.ts';

let activeRenderRot: CameraRotation = 0;

const terrainMeshCache = new TerrainMeshCache();

/** The shared terrain height mesh (3D terrain, picking and overlay placement all read it). */
export function getTerrainMeshCache(): TerrainMeshCache {
  return terrainMeshCache;
}

export interface LineBuilderOverlayState {
  mode: TransitMode;
  color: string;
  stops: Coord[];
  loop: boolean;
  previewPath: Coord[];
  legPaths: Coord[][];
  failedLeg: number;
  hoverStation: Coord | null;
  candidateStations: Coord[];
  hoverPreviewPath?: Coord[];
  insertAt?: number | null;
  hoverLegIndex?: number;
}

export interface RenderInteractionState {
  hoverTile: Coord | null;
  selectedTile: Coord | null;
  previewTiles: Coord[];
  previewCostFaith: number;
  previewLabel: string;
  activeTool: ToolId;
  overlay: OverlayMode;
  timeSec: number;
  /** The clock X-Ray trains run on, which stops while the game is paused (default `timeSec`). */
  vehicleTimeSec?: number;
  gridMode?: SurveyGridMode;
  routeQueryActive?: boolean;
  routeQueryView?: RouteQueryView;
  /** A hovered lot whose arcs stay up while the pointer is off the map (`RouteHover`). */
  routeKeptLot?: Coord | null;
  selectedUnitIds?: ReadonlySet<number>;
  selectionScreenRect?: { x0: number; y0: number; x1: number; y1: number } | null;
  showProblemBadges?: boolean;
  previewDetails?: ToolPreviewDetails | null;
  placementSynergy?: PlacementSynergy | null;
  viewLayer?: ViewLayerMode;
  undergroundFilters?: UndergroundFilters;
  followTarget?: FollowTarget | null;
  photoModeClean?: boolean;
  photoDayTimeOverride?: number | null;
  photoSeasonOverride?: Season | null;
  corridorPlan?: CorridorDragPlan | null;
  decreeRotation?: 0 | 1 | 2 | 3;
  lineBuilder?: LineBuilderOverlayState | null;
  /**
   * Rendered (relief-lifted/terraced) view-corner heights, so tile overlays (hover, previews, zone pads, grid) hug
   * the visible 3D surface instead of the unlifted tile elevation. Unset: overlays sit at the tile elevation.
   */
  overlayCornerProvider?: ViewCornerProvider;
  /** True when the WebGL 3D scene is actively rendered under this 2D overlay pass. */
  draw3D?: boolean;
}

/** Smart Fix target: the problem area (amber outline) and where to act (pulsing cyan). Keys are "x,y". Drawn in 3D. */
export interface SmartFixMark {
  area: ReadonlySet<string>;
  spot: ReadonlySet<string>;
}

/**
 * Affine screen transform that maps a flat overlay diamond drawn at the tile's (unlifted) elevation onto the
 * plane through the rendered N/E/W corner heights. Returns null when the surface is already flat at `t.elevation`.
 */
export function overlaySurfaceTransform(
  corners: { hN: number; hE: number; hS: number; hW: number },
  elevation: number,
  sx: number,
  sy: number,
  tileW: number,
  tileH: number,
  zoom: number
): [number, number, number, number, number, number] | null {
  const dN = corners.hN - elevation;
  const dEp = corners.hE - corners.hN;
  const dWp = corners.hW - corners.hN;
  if (Math.abs(dN) < 1e-4 && Math.abs(dEp) < 1e-4 && Math.abs(dWp) < 1e-4) return null;
  const K = ELEVATION_PX * zoom;
  const hw = tileW * 0.5;
  const hh = tileH * 0.5;
  const C = dN + (dEp + dWp) / 2;
  const kx = (K * (dEp - dWp)) / (2 * hw);
  const ky = (K * (dEp + dWp)) / (2 * hh);
  const d = Math.max(0.25, 1 - ky);
  const kyEff = 1 - d;
  return [1, -kx, 0, d, 0, -K * C + kx * sx + kyEff * (sy + hh)];
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

function drawDiamond(
  ctx: CanvasRenderingContext2D,
  sx: number,
  sy: number,
  w: number,
  h: number,
  fill: string,
  stroke?: string,
  lineWidth = 1
): void {
  ctx.beginPath();
  ctx.moveTo(sx, sy);
  ctx.lineTo(sx + w / 2, sy + h / 2);
  ctx.lineTo(sx, sy + h);
  ctx.lineTo(sx - w / 2, sy + h / 2);
  ctx.closePath();
  ctx.fillStyle = fill;
  ctx.fill();
  if (stroke) {
    ctx.strokeStyle = stroke;
    ctx.lineWidth = lineWidth;
    ctx.stroke();
  }
}

function getViewNeighbor(
  state: Pick<WorldState, 'tiles'>,
  tx: number,
  ty: number,
  du: number,
  dv: number,
  rot: CameraRotation
): Tile | undefined {
  const { dx, dy } = viewStepToWorldDelta(du, dv, rot);
  const nx = tx + dx;
  const ny = ty + dy;
  return inBounds(nx, ny) ? state.tiles[ny][nx] : undefined;
}

function computeSurveyGridAlpha(
  gridMode: SurveyGridMode,
  activeTool: ToolId,
  t: Tile,
  hoverTile: Coord | null
): { alpha: number; isMajor4x4: boolean } {
  const isMajor4x4 = t.x % 4 === 0 || t.y % 4 === 0;
  if (gridMode === 'off') {
    return { alpha: 0, isMajor4x4 };
  }
  const isWater = t.terrain === 'water' || t.terrain === 'deep_water';
  if (gridMode === 'full') {
    return { alpha: isWater ? 0.06 : isMajor4x4 ? 0.34 : 0.2, isMajor4x4 };
  }

  // 'build' mode: clean organic landscape normally; crisp cursor halo when building/zoning!
  const isBuildOrZoneTool =
    activeTool !== 'inspect' && activeTool !== 'pan' && activeTool !== 'command_units';
  if (!isBuildOrZoneTool) {
    return { alpha: 0, isMajor4x4: false };
  }
  if (!hoverTile) {
    return { alpha: isWater ? 0.03 : 0.1, isMajor4x4 };
  }
  const dist = Math.hypot(t.x - hoverTile.x, t.y - hoverTile.y);
  if (dist > 14) return { alpha: 0, isMajor4x4: false };
  const falloff = Math.max(0, 1 - dist / 14);
  const base = isWater ? 0.08 : isMajor4x4 ? 0.44 : 0.24;
  return { alpha: base * falloff, isMajor4x4 };
}

function drawDistrictBorders(
  ctx: CanvasRenderingContext2D,
  state: WorldState,
  t: Tile,
  sx: number,
  sy: number,
  w: number,
  h: number,
  z: number
): void {
  if (!t.districtId) return;
  const district = getDistrictForTile(state, t);
  if (!district) return;
  const hw = w / 2;
  const hh = h / 2;

  drawDiamond(ctx, sx, sy, w, h, `${district.color}26`);
  ctx.strokeStyle = district.color;
  ctx.lineWidth = Math.max(1.6, 2.2 * z);
  ctx.beginPath();
  if (getViewNeighbor(state, t.x, t.y, 0, -1, activeRenderRot)?.districtId !== t.districtId) {
    ctx.moveTo(sx, sy);
    ctx.lineTo(sx + hw, sy + hh);
  }
  if (getViewNeighbor(state, t.x, t.y, 1, 0, activeRenderRot)?.districtId !== t.districtId) {
    ctx.moveTo(sx + hw, sy + hh);
    ctx.lineTo(sx, sy + h);
  }
  if (getViewNeighbor(state, t.x, t.y, 0, 1, activeRenderRot)?.districtId !== t.districtId) {
    ctx.moveTo(sx, sy + h);
    ctx.lineTo(sx - hw, sy + hh);
  }
  if (getViewNeighbor(state, t.x, t.y, -1, 0, activeRenderRot)?.districtId !== t.districtId) {
    ctx.moveTo(sx - hw, sy + hh);
    ctx.lineTo(sx, sy);
  }
  ctx.stroke();
}

function drawTerritoryBorders(
  ctx: CanvasRenderingContext2D,
  state: WorldState,
  t: Tile,
  sx: number,
  sy: number,
  w: number,
  h: number,
  z: number
): void {
  if (t.ownerCivId === null) return;
  const civ = state.getCiv(t.ownerCivId);
  if (!civ) return;
  const hw = w / 2;
  const hh = h / 2;

  ctx.strokeStyle = civ.color;
  ctx.lineWidth = Math.max(1.5, 2.3 * z);
  ctx.beginPath();

  if (getViewNeighbor(state, t.x, t.y, 0, -1, activeRenderRot)?.ownerCivId !== t.ownerCivId) {
    ctx.moveTo(sx, sy);
    ctx.lineTo(sx + hw, sy + hh);
  }
  if (getViewNeighbor(state, t.x, t.y, 1, 0, activeRenderRot)?.ownerCivId !== t.ownerCivId) {
    ctx.moveTo(sx + hw, sy + hh);
    ctx.lineTo(sx, sy + h);
  }
  if (getViewNeighbor(state, t.x, t.y, 0, 1, activeRenderRot)?.ownerCivId !== t.ownerCivId) {
    ctx.moveTo(sx, sy + h);
    ctx.lineTo(sx - hw, sy + hh);
  }
  if (getViewNeighbor(state, t.x, t.y, -1, 0, activeRenderRot)?.ownerCivId !== t.ownerCivId) {
    ctx.moveTo(sx - hw, sy + hh);
    ctx.lineTo(sx, sy);
  }
  ctx.stroke();
}


function isoCenterPt(
  sx: number,
  sy: number,
  w: number,
  h: number,
  u: number,
  v: number,
  yShift = 0
): [number, number] {
  return [sx + (u - v) * (w * 0.5), sy + h * 0.5 + (u + v) * (h * 0.5) + yShift];
}


/** The capacity line under a service ring: text plus the colour of its strength. */
interface ServiceLoadLine {
  text: string;
  color: string;
}

function strengthColor(ratio: number): string {
  return ratio >= 0.999 ? '#4ade80' : ratio >= 0.5 ? '#facc15' : '#f87171';
}

// The forecast walks the ring's tiles (~1,000 for a university) and every same-kind station: cheap, but not per
// frame. It only changes when the hover moves or a city-systems pass lands (a world tick).
let forecastKey = '';
let forecastMemo: ServiceLoadLine | null = null;

function forecastLine(
  state: WorldState,
  civ: Civilization,
  st: StructureType,
  x: number,
  y: number,
  lotW = 1,
  lotH = 1
): ServiceLoadLine | null {
  const key = `${st}|${x}|${y}|${lotW}x${lotH}|${civ.id}|${state.totalTicks}|${state.renderDirtyVersion}`;
  if (key === forecastKey) return forecastMemo;
  forecastKey = key;
  const f = forecastServiceStation(state, civ, st, x, y, lotW, lotH);
  forecastMemo = f ? { text: forecastText(f), color: strengthColor(f.ratio) } : null;
  return forecastMemo;
}

function liveLoadLine(l: StationLoad): ServiceLoadLine {
  const pct = Math.round(l.ratio * 100);
  return { text: `Serving ≈${fmtResidents(l.load)} / cap ${fmtResidents(l.capacity)} → ${pct}%`, color: strengthColor(l.ratio) };
}

export function drawOverlayTint(
  ctx: CanvasRenderingContext2D,
  state: WorldState,
  t: Tile,
  sx: number,
  sy: number,
  w: number,
  h: number,
  overlay: OverlayMode
): void {
  if (overlay === 'none' || overlay === 'tourism' || overlay === 'defense') return;
  let fill: string | null = null;
  if (overlay === 'realms' && t.ownerCivId !== null) {
    const c = state.getCiv(t.ownerCivId)?.color ?? '#ffffff';
    fill = `${c}66`;
  } else if (overlay === 'fertility' && t.elevation > 0) {
    fill =
      t.fertility > 75
        ? 'rgba(34, 197, 94, 0.45)'
        : t.fertility > 45
          ? 'rgba(234, 179, 8, 0.35)'
          : 'rgba(120, 53, 15, 0.45)';
  } else if (overlay === 'resources' && t.resourceNode !== 'none' && (t.resourceNode !== 'fish' || isFishShoal(t))) {
    fill =
      t.resourceNode === 'gold_ore'
        ? 'rgba(250, 204, 21, 0.65)'
        : t.resourceNode === 'stone'
          ? 'rgba(203, 213, 225, 0.55)'
          : t.resourceNode === 'coal'
            ? 'rgba(38, 38, 42, 0.8)' // dark charcoal: nothing like stone grey, gold yellow or the green of timber and berries
            : t.resourceNode === 'oil'
              ? 'rgba(20, 28, 48, 0.82)' // blue-black: darker and bluer than coal's charcoal
              : t.resourceNode === 'fish'
                ? fishShoalColors(t).overlay // pale teal on the water; a dimmer shade while the shoal is below one worthwhile catch
                : 'rgba(34, 197, 94, 0.48)';
  } else if (
    overlay === 'faith' &&
    (t.blessedTimer > 0 || t.structure === 'shrine' || t.structure === 'wonder' || t.structure === 'mage_tower' || t.structure === 'amphitheater')
  ) {
    fill = 'rgba(253, 224, 71, 0.55)';
  } else if (overlay === 'threats' && (t.terrain === 'lava' || t.onFire > 0 || t.plagueTimer > 0)) {
    fill = t.plagueTimer > 0 ? 'rgba(168, 85, 247, 0.65)' : 'rgba(239, 68, 68, 0.68)';
  } else if (overlay === 'civic' && t.elevation > 0) {
    if (t.plagueTimer > 0) fill = 'rgba(220, 38, 38, 0.72)';
    else if (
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
      fill = 'rgba(52, 211, 153, 0.65)';
    }
    else if (t.structure === 'aqueduct' || t.moisture >= 58) fill = 'rgba(14, 165, 233, 0.42)';
  } else if (overlay === 'trade' && t.ownerCivId !== null) {
    if (
      t.structure === 'market' ||
      t.structure === 'tavern' ||
      t.structure === 'bank' ||
      t.structure === 'emporium' ||
      t.structure === 'warehouse' ||
      t.structure === 'town_hall' ||
      t.structure === 'dock' ||
      t.structure === 'airdock' ||
      t.structure === 'granary' ||
      t.structure === 'gate' ||
      t.structure === 'cargo_seaport' ||
      t.structure === 'ferry_terminal'
    ) {
      fill = 'rgba(250, 204, 21, 0.62)';
    } else if (t.structure === 'canal') {
      fill = 'rgba(56, 189, 248, 0.44)';
    } else if (t.structure === 'drawbridge') {
      fill = 'rgba(168, 85, 247, 0.42)';
    } else if (t.structure === 'road' || t.structure === 'bridge') {
      fill = 'rgba(168, 85, 247, 0.35)';
    }
  } else if (overlay === 'zoning' && t.zone !== 'none') {
    const base =
      t.zone === 'residential'
        ? '34, 197, 94'
        : t.zone === 'commercial'
          ? '56, 189, 248'
          : t.zone === 'mixed'
            ? '20, 184, 166'
            : '249, 115, 22';
    const alpha = t.zoneDensity === 3 ? 0.58 : t.zoneDensity === 2 ? 0.42 : 0.28;
    fill = `rgba(${base}, ${alpha})`;
  } else if (overlay === 'traffic') {
    if (TRAFFIC_ROAD_STRUCTURES.has(t.structure)) {
      const tl = t.trafficLoad ?? 0;
      fill =
        tl >= CONGESTED_TRAFFIC_LOAD
          ? 'rgba(239, 68, 68, 0.68)'
          : tl >= BUSY_TRAFFIC_LOAD
            ? 'rgba(234, 179, 8, 0.58)'
            : 'rgba(34, 197, 94, 0.48)';
    } else if (t.structure === 'canal') {
      fill = 'rgba(14, 165, 233, 0.36)';
    } else if (t.structure !== 'none' && t.ownerCivId !== null) {
      fill = t.roadConnected ? 'rgba(56, 189, 248, 0.24)' : 'rgba(249, 115, 22, 0.35)';
    }
    if (t.structure === 'transit_depot' || hasSubwayStation(t) || t.structure === 'ferry_terminal') {
      fill = 'rgba(34, 211, 238, 0.65)';
    } else if (t.structure === 'cargo_seaport') {
      fill = 'rgba(56, 189, 248, 0.55)';
    } else if (t.structure === 'pedestrian_street') {
      fill = 'rgba(74, 222, 128, 0.45)';
    }
  } else if (overlay === 'land_value' && t.elevation > 0) {
    const lv = t.landValue ?? 40;
    const poll = t.pollution ?? 0;
    if (poll >= 45 || lv < 35) fill = 'rgba(180, 83, 9, 0.52)';
    else if (lv >= 70) fill = 'rgba(168, 85, 247, 0.56)';
    else if (lv >= 52) fill = 'rgba(56, 189, 248, 0.44)';
  } else if (overlay === 'utilities' && getUtilityLayer() !== 'overview') {
    // picked layer (power / water / contamination / trash): see utilityOverlay.ts
    const c = utilityLayerTint(t, getUtilityLayer());
    if (c) fill = utilityTintCss(c);
  } else if (overlay === 'utilities') {
    if (t.structure === 'power_plant') {
      fill = 'rgba(250, 204, 21, 0.78)';
    } else if (hasWaterConduit(t)) {
      fill = 'rgba(14, 165, 233, 0.78)';
    } else if (
      t.structure === 'road' ||
      t.structure === 'bridge' ||
      t.structure === 'gate' ||
      t.structure === 'pedestrian_street' ||
      t.structure === 'drawbridge' ||
      t.structure === 'ferry_terminal'
    ) {
      if (!t.roadConnected) fill = 'rgba(239, 68, 68, 0.7)';
      else if (t.powered && t.watered) fill = 'rgba(34, 197, 94, 0.58)';
      else if (t.watered) fill = 'rgba(56, 189, 248, 0.55)';
      else if (t.powered) fill = 'rgba(168, 85, 247, 0.55)';
      else fill = 'rgba(148, 163, 184, 0.48)';
    } else if (t.structure !== 'none' && t.ownerCivId !== null) {
      if (t.missingUtility === 'road') fill = 'rgba(239, 68, 68, 0.72)';
      else if (t.missingUtility === 'job') fill = 'rgba(251, 146, 60, 0.54)';
      else if (t.missingUtility === 'water' || t.missingUtility === 'power') fill = 'rgba(234, 179, 8, 0.62)';
      else if (t.powered && t.watered) fill = 'rgba(34, 197, 94, 0.54)';
      else if (t.watered) fill = 'rgba(56, 189, 248, 0.44)';
      else if (t.roadConnected) fill = 'rgba(163, 230, 53, 0.34)';
    } else if (t.elevation > 0 && t.ownerCivId !== null) {
      if (t.powered && t.watered) fill = 'rgba(34, 197, 94, 0.24)';
      else if (t.watered) fill = 'rgba(56, 189, 248, 0.2)';
    }
  } else if (overlay === 'noise' && t.elevation > 0) {
    const n = t.noiseLevel ?? 0;
    if (n >= 70) fill = 'rgba(239, 68, 68, 0.65)';
    else if (n >= 45) fill = 'rgba(245, 158, 11, 0.5)';
    else if (n >= 20) fill = 'rgba(34, 197, 94, 0.34)';
  } else if (overlay === 'services') {
    const c = serviceOverlayTint(state, t, getServiceOverlayKind());
    if (c) fill = tintToCss(c);
  } else if (overlay === 'network_gaps') {
    const gap = networkGapMap(state.tiles, state.renderDirtyVersion).get(t.y * MAP_SIZE + t.x);
    if (gap === 'dead_end') fill = 'rgba(245, 158, 11, 0.8)';
    else if (gap === 'disconnected') fill = 'rgba(239, 68, 68, 0.75)';
    else if (TRAFFIC_ROAD_STRUCTURES.has(t.structure)) fill = 'rgba(148, 163, 184, 0.22)';
  }
  if (fill) drawDiamond(ctx, sx, sy, w, h, fill);

  // Transit coverage is a subtle secondary cue on roads: it never replaces the congestion colour.
  if (overlay === 'traffic' && (t.transitCoverage ?? 0) >= 30 && TRAFFIC_ROAD_STRUCTURES.has(t.structure)) {
    // No save/restore: only fillStyle changes, and every caller sets its own fillStyle before drawing.
    ctx.fillStyle = 'rgba(34, 211, 238, 0.9)';
    ctx.beginPath();
    ctx.arc(sx, sy + h * 0.5, Math.max(1.2, w * 0.035), 0, Math.PI * 2);
    ctx.fill();
  }

  if (overlay === 'utilities' && getUtilityLayer() === 'overview') {
    const isWaterRoad =
      Boolean(t.watered) &&
      (t.structure === 'road' ||
        t.structure === 'bridge' ||
        t.structure === 'drawbridge' ||
        t.structure === 'gate' ||
        t.structure === 'pedestrian_street');
    if (hasWaterConduit(t) || isWaterRoad) {
      const [cx, cy] = [sx, sy + h * 0.5];
      ctx.save();
      ctx.strokeStyle = hasWaterConduit(t) ? '#bae6fd' : '#38bdf8';
      ctx.lineWidth = Math.max(1.8, w * 0.055);
      ctx.lineCap = 'round';
      for (const [du, dv] of [
        [1, 0],
        [-1, 0],
        [0, 1],
        [0, -1],
      ] as const) {
        const nt = getViewNeighbor(state, t.x, t.y, du, dv, activeRenderRot);
        if (!nt) continue;
        const nWaterRoad =
          Boolean(nt.watered) &&
          (nt.structure === 'road' ||
            nt.structure === 'bridge' ||
            nt.structure === 'drawbridge' ||
            nt.structure === 'gate' ||
            nt.structure === 'pedestrian_street' ||
            nt.structure === 'roundabout' ||
            nt.structure === 'toll_booth');
        if (hasWaterConduit(nt) || nWaterRoad || nt.elevation === 0) {
          const [ex, ey] = isoCenterPt(sx, sy, w, h, du * 0.5, dv * 0.5);
          ctx.beginPath();
          ctx.moveTo(cx, cy);
          ctx.lineTo(ex, ey);
          ctx.stroke();
        }
      }
      ctx.fillStyle = hasWaterConduit(t) ? '#e0f2fe' : '#38bdf8';
      ctx.beginPath();
      ctx.arc(cx, cy, Math.max(1.8, w * 0.048), 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  }
}

function drawUtilityAlertBadge(
  ctx: CanvasRenderingContext2D,
  t: Tile,
  sx: number,
  sy: number,
  z: number,
  timeSec: number,
  overlay: OverlayMode = 'none'
): void {
  const shortage = t.missingUtility;
  if (!shortage || shortage === 'none' || t.buildProgress < 100 || z < 0.55) return;
  if (isMultiTile(t) && !isMultiTileFrontCorner(t, activeRenderRot)) return;

  const tallOffset =
    t.structure === 'apartment' || t.structure === 'emporium' || t.structure === 'office_tower' || t.structure === 'department_store'
      ? isMultiTile(t)
        ? -44 * z
        : -32 * z
      : t.structure === 'factory' ||
          t.structure === 'airdock' ||
          t.structure === 'bank' ||
          t.structure === 'electronics_plant' ||
          t.structure === 'business_park' ||
          t.structure === 'data_center' ||
          t.structure === 'pharma_lab' ||
          t.structure === 'auto_plant' ||
          t.structure === 'logistics_hub' ||
          isMultiTile2x2(t.structure) ||
          isMultiTile(t)
        ? -26 * z
        : -15 * z;
  const bob = Math.sin(timeSec * 4.5 + t.x * 0.7 + t.y * 0.9) * 1.4 * z;
  const bx = sx;
  const by = sy + tallOffset + bob;

  const ringCol =
    shortage === 'road'
      ? '#ef4444'
      : shortage === 'water'
        ? '#38bdf8'
        : shortage === 'job'
          ? '#fb923c'
          : '#facc15';

  // In normal view, draw only a discreet 2.5px indicator dot so giant circles never obscure architecture
  // (the traffic overlay keeps the full badge only for buildings cut off from the road network)
  if (overlay !== 'utilities' && overlay !== 'civic' && !(overlay === 'traffic' && shortage === 'road')) {
    ctx.save();
    ctx.globalAlpha = 0.78;
    ctx.fillStyle = ringCol;
    ctx.beginPath();
    ctx.arc(bx, by, Math.min(3.2, 2.5 * z), 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
    return;
  }

  const r = 5.2 * z;

  ctx.save();
  ctx.fillStyle = 'rgba(9, 13, 22, 0.9)';
  ctx.strokeStyle = ringCol;
  ctx.lineWidth = Math.max(1.1, 1.3 * z);
  ctx.beginPath();
  ctx.arc(bx, by, r, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  if (shortage === 'road') {
    // Crisp road bar + missing warning slash
    ctx.strokeStyle = '#f8fafc';
    ctx.lineWidth = Math.max(1.0, 1.3 * z);
    ctx.beginPath();
    ctx.moveTo(bx - 2.3 * z, by + 2.3 * z);
    ctx.lineTo(bx + 2.3 * z, by - 2.3 * z);
    ctx.stroke();
    ctx.strokeStyle = '#ef4444';
    ctx.beginPath();
    ctx.moveTo(bx - 2.4 * z, by - 2.4 * z);
    ctx.lineTo(bx + 2.4 * z, by + 2.4 * z);
    ctx.stroke();
  } else if (shortage === 'water') {
    // Water droplet vector path
    ctx.fillStyle = '#38bdf8';
    ctx.beginPath();
    ctx.moveTo(bx, by - 3.3 * z);
    ctx.quadraticCurveTo(bx + 2.9 * z, by + 0.6 * z, bx, by + 3 * z);
    ctx.quadraticCurveTo(bx - 2.9 * z, by + 0.6 * z, bx, by - 3.3 * z);
    ctx.fill();
  } else if (shortage === 'job') {
    // Crisp vector briefcase (💼) for missing workers / open jobs
    ctx.strokeStyle = '#fed7aa';
    ctx.lineWidth = Math.max(0.85, 1.0 * z);
    ctx.beginPath();
    ctx.moveTo(bx - 1.2 * z, by - 1.4 * z);
    ctx.lineTo(bx - 1.2 * z, by - 2.5 * z);
    ctx.lineTo(bx + 1.2 * z, by - 2.5 * z);
    ctx.lineTo(bx + 1.2 * z, by - 1.4 * z);
    ctx.stroke();
    ctx.fillStyle = '#fb923c';
    ctx.beginPath();
    ctx.roundRect(bx - 2.7 * z, by - 1.4 * z, 5.4 * z, 3.8 * z, 0.9 * z);
    ctx.fill();
    ctx.fillStyle = '#ea580c';
    ctx.fillRect(bx - 2.7 * z, by + 0.1 * z, 5.4 * z, 0.7 * z);
    ctx.fillStyle = '#fef3c7';
    ctx.fillRect(bx - 0.65 * z, by - 0.25 * z, 1.3 * z, 1.2 * z);
  } else {
    // Power lightning bolt polygon
    ctx.fillStyle = '#facc15';
    ctx.beginPath();
    ctx.moveTo(bx + 0.8 * z, by - 3.4 * z);
    ctx.lineTo(bx - 2.2 * z, by + 0.4 * z);
    ctx.lineTo(bx + 0.1 * z, by + 0.4 * z);
    ctx.lineTo(bx - 0.8 * z, by + 3.4 * z);
    ctx.lineTo(bx + 2.3 * z, by - 0.4 * z);
    ctx.lineTo(bx - 0.1 * z, by - 0.4 * z);
    ctx.closePath();
    ctx.fill();
  }
  ctx.restore();
}

function drawZonePips(ctx: CanvasRenderingContext2D, t: Tile, sx: number, sy: number, h: number, z: number, color: string): void {
  const pips = t.zoneDensity;
  const dotR = Math.max(1.4, 1.9 * z);
  const startX = sx - ((pips - 1) * 5.2 * z) / 2;
  const pipY = sy + h * 0.72;
  ctx.fillStyle = color;
  for (let i = 0; i < pips; i++) {
    ctx.beginPath();
    ctx.arc(startX + i * 5.2 * z, pipY, dotR, 0, Math.PI * 2);
    ctx.fill();
  }
}

function drawZonePad(
  ctx: CanvasRenderingContext2D,
  state: WorldState,
  t: Tile,
  sx: number,
  sy: number,
  w: number,
  h: number,
  z: number,
  overlay: OverlayMode,
  activeTool: ToolId
): void {
  if (t.zone === 'none') return;
  const meta = ZONE_META[t.zone];
  const emptyLot = t.structure === 'none' || t.structure === 'ruins';
  // Built buildings must never be covered by 2D zoning diamonds or 3x3 parcel gridlines.
  if (!emptyLot) return;
  // AD5: empty zoned lots are real 3D geometry (buildEmptyLot); the translucent pad + parcel lines read as brown
  // "cracked ground" decals over the grass, so the full pad is only drawn while zoning (overlay or zone tool active).
  // Otherwise only the signals the 3D lot cannot show remain: the orange "no road nearby" outline and the density
  // pips (PR #3 review F3).
  const signalsOnly = overlay !== 'zoning' && !activeTool.startsWith('zone_');
  const hw = w * 0.44;
  const hh = h * 0.44;

  let needsRoadWarning = false;
  if (!t.roadConnected) {
    if (typeof t.roadWithin4 === 'boolean') {
      needsRoadWarning = !t.roadWithin4;
    } else {
      let hasRoadWithin4 = false;
      for (let dy = -4; dy <= 4 && !hasRoadWithin4; dy++) {
        for (let dx = -4; dx <= 4 && !hasRoadWithin4; dx++) {
          const nt = state.tiles[t.y + dy]?.[t.x + dx];
          if (!nt) continue;
          if (
            nt.structure === 'road' ||
            nt.structure === 'bridge' ||
            nt.structure === 'pedestrian_street' ||
            nt.structure === 'gate' ||
            nt.structure === 'town_hall' ||
            nt.structure === 'roundabout' ||
            nt.structure === 'toll_booth' ||
            (nt.zone !== 'none' && nt.roadConnected)
          ) {
            hasRoadWithin4 = true;
          }
        }
      }
      needsRoadWarning = !hasRoadWithin4;
    }
  }

  ctx.save();
  ctx.beginPath();
  ctx.moveTo(sx, sy + (h / 2 - hh));
  ctx.lineTo(sx + hw, sy + h / 2);
  ctx.lineTo(sx, sy + (h / 2 + hh));
  ctx.lineTo(sx - hw, sy + h / 2);
  ctx.closePath();

  if (signalsOnly) {
    if (needsRoadWarning) {
      ctx.strokeStyle = '#f97316';
      ctx.lineWidth = (t.zoneDensity === 3 ? 1.8 : t.zoneDensity === 2 ? 1.4 : 1.05) * z;
      ctx.stroke();
    }
    drawZonePips(ctx, t, sx, sy, h, z, needsRoadWarning ? '#f97316' : meta.solid);
  } else {
    ctx.fillStyle = meta.fill;
    ctx.fill();
    ctx.strokeStyle = needsRoadWarning ? '#f97316' : meta.stroke;
    ctx.lineWidth = (t.zoneDensity === 3 ? 1.8 : t.zoneDensity === 2 ? 1.4 : 1.05) * z;
    ctx.stroke();

    // Classic SC2K/SC3K 3x3 internal parcel lot gridlines
    if (z >= 0.45) {
      ctx.globalAlpha = 0.42;
      ctx.lineWidth = Math.max(0.55, 0.7 * z);
      ctx.beginPath();
      for (const off of [-0.145, 0.145]) {
        const [ux0, uy0] = isoCenterPt(sx, sy, w, h, off, -0.44);
        const [ux1, uy1] = isoCenterPt(sx, sy, w, h, off, 0.44);
        ctx.moveTo(ux0, uy0);
        ctx.lineTo(ux1, uy1);
        const [vx0, vy0] = isoCenterPt(sx, sy, w, h, -0.44, off);
        const [vx1, vy1] = isoCenterPt(sx, sy, w, h, 0.44, off);
        ctx.moveTo(vx0, vy0);
        ctx.lineTo(vx1, vy1);
      }
      ctx.stroke();
      ctx.globalAlpha = 1;
    }

    drawZonePips(ctx, t, sx, sy, h, z, needsRoadWarning ? '#f97316' : meta.solid);
  }
  ctx.restore();
}

/**
 * `hp` is the hit points the bar shows, not always `u.hp`: the sim takes a hit off the moment a shot is fired, and the
 * bar waits until the shot lands (`pendingHitHp`, render3d/fx/battleFxLogic.ts).
 */
function drawUnitCombatHud(
  ctx: CanvasRenderingContext2D,
  u: UnitAgent,
  hp: number,
  cx: number,
  topY: number,
  z: number
): void {
  if (z < 0.42) return;
  const rank = getUnitVeterancyRank(u.xp ?? 0);
  if (hp < u.maxHp || u.isInvasionLeader) {
    const bw = (u.isInvasionLeader ? 18 : 13) * z;
    const bh = (u.isInvasionLeader ? 3.0 : 2.4) * z;
    const pct = clamp(hp / Math.max(1, u.maxHp), 0, 1);
    ctx.fillStyle = 'rgba(15, 23, 42, 0.85)';
    ctx.fillRect(cx - bw * 0.5, topY - bh, bw, bh);
    ctx.fillStyle = u.isRaider
      ? '#f43f5e'
      : pct > 0.55
        ? '#4ade80'
        : pct > 0.28
          ? '#fbbf24'
          : '#ef4444';
    ctx.fillRect(cx - bw * 0.5, topY - bh, bw * pct, bh);
  }
  if (u.isInvasionLeader) {
    const crownY = topY - 5.8 * z;
    ctx.fillStyle = '#fde047';
    ctx.strokeStyle = '#991b1b';
    ctx.lineWidth = Math.max(0.7, 0.9 * z);
    ctx.beginPath();
    ctx.moveTo(cx - 3.6 * z, crownY + 1.8 * z);
    ctx.lineTo(cx - 3.6 * z, crownY - 1.5 * z);
    ctx.lineTo(cx - 1.2 * z, crownY + 0.3 * z);
    ctx.lineTo(cx, crownY - 2.4 * z);
    ctx.lineTo(cx + 1.2 * z, crownY + 0.3 * z);
    ctx.lineTo(cx + 3.6 * z, crownY - 1.5 * z);
    ctx.lineTo(cx + 3.6 * z, crownY + 1.8 * z);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  } else if (rank >= 1) {
    const starY = hp < u.maxHp ? topY - 4.8 * z : topY - 1.8 * z;
    ctx.fillStyle = '#fde047';
    ctx.strokeStyle = '#78350f';
    ctx.lineWidth = Math.max(0.6, 0.8 * z);
    const xs = rank >= 2 ? [-2.2 * z, 2.2 * z] : [0];
    for (const dx of xs) {
      ctx.beginPath();
      ctx.arc(cx + dx, starY, 1.7 * z, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }
  }
  if (u.inSupply === false && !u.isRaider) {
    const supY = topY - (hp < u.maxHp || rank >= 1 ? 8.2 * z : 4.2 * z);
    ctx.fillStyle = 'rgba(124, 45, 18, 0.92)';
    ctx.strokeStyle = '#fb923c';
    ctx.lineWidth = Math.max(0.8, 1.0 * z);
    ctx.beginPath();
    ctx.arc(cx + 5.5 * z, supY, 2.6 * z, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#fef3c7';
    ctx.fillRect(cx + 5.0 * z, supY - 1.5 * z, 1.0 * z, 1.9 * z);
  }
}

/**
 * The orientation Auto will pick for the hovered placement, resolved against the REAL footprint (the bounding rect
 * of a dragged selection, or the fixed/2x2 footprint a single click expands to) exactly as the engine does at
 * placement time. Returns null when the tool places nothing that resolves a rotation (or nothing is hovered).
 * Shared by the ghost, the live #btn-rotate-building label and the first R press from Auto.
 */
export function resolveAutoPreviewRotation(
  state: WorldState,
  tool: ToolId,
  tiles: ReadonlyArray<Coord>
): { st: StructureType; rot: 0 | 1 | 2 | 3; ox: number; oy: number; w: number; h: number } | null {
  if (tiles.length === 0 || TOOL_DEFS[tool].category !== 'decree') return null;
  const first = state.tiles[tiles[0].y]?.[tiles[0].x];
  if (!first) return null;
  let st = resolvePreviewStructure(state, tool, first);
  if (tool === 'civ_market' && tiles.length >= 2) st = 'market';
  if (st === 'none') return null;
  let ox = tiles[0].x;
  let oy = tiles[0].y;
  let w = 1;
  let h = 1;
  if (tiles.length >= 2) {
    let maxX = ox;
    let maxY = oy;
    for (const c of tiles) {
      if (c.x < ox) ox = c.x;
      if (c.y < oy) oy = c.y;
      if (c.x > maxX) maxX = c.x;
      if (c.y > maxY) maxY = c.y;
    }
    w = maxX - ox + 1;
    h = maxY - oy + 1;
  }
  let rot = resolveBuildingPlacementRot(state.tiles, st, ox, oy, w, h, null);
  if (tiles.length < 2) {
    // A single click expands to the structure's footprint, whose shape depends on the rotation: settle in two passes.
    for (let pass = 0; pass < 2; pass++) {
      const dims = getFixedMultiTileDims(st, rot) ?? (isMultiTile2x2(st) ? { w: 2, h: 2 } : null);
      if (!dims || (dims.w === w && dims.h === h)) break;
      w = dims.w;
      h = dims.h;
      rot = resolveBuildingPlacementRot(state.tiles, st, ox, oy, w, h, null);
    }
  }
  return { st, rot, ox, oy, w, h };
}

export function resolvePreviewStructure(state: WorldState, tool: ToolId, t: Tile): StructureType {
  const chosen = state.getChosenCiv();
  if (tool === 'civ_road') {
    if (t.elevation > 0 && t.structure === 'wall' && t.ownerCivId === chosen.id) return 'gate';
    if (t.structure === 'drawbridge') return 'drawbridge';
    if (t.structure === 'canal' && (chosen.era >= 2 || state.infiniteMana)) return 'drawbridge';
    return t.elevation === 0 ? 'bridge' : 'road';
  }
  if (tool === 'civ_rail') return t.elevation === 0 ? 'rail_bridge' : 'rail_track';
  if (tool === 'civ_train_station' || tool === 'civ_viaduct_station') return 'train_station';
  if (tool === 'civ_house') return 'house';
  if (tool === 'civ_townhouse') return 'townhouse';
  if (tool === 'civ_villa') return 'villa';
  if (tool === 'civ_apartment') return 'apartment';
  if (tool === 'civ_farm') return 'farm';
  if (tool === 'civ_workshop') return 'workshop';
  if (tool === 'civ_warehouse') return 'warehouse';
  if (tool === 'civ_factory') return 'factory';
  if (tool === 'civ_shrine') return 'shrine';
  if (tool === 'civ_wonder') return 'wonder';
  if (tool === 'civ_tavern') return 'tavern';
  if (tool === 'civ_bank') return 'bank';
  if (tool === 'civ_emporium') return 'emporium';
  if (tool === 'civ_office') return 'office_tower';
  if (tool === 'civ_wall') {
    if (t.elevation > 0 && t.structure === 'road' && (t.ownerCivId === null || t.ownerCivId === chosen.id)) {
      return 'gate';
    }
    return 'wall';
  }
  if (tool === 'civ_academy') return 'academy';
  if (tool === 'civ_library') return 'library';
  if (tool === 'civ_campus_dorm') return 'campus_dorm';
  if (tool === 'civ_science_hall') return 'science_hall';
  if (tool === 'civ_campus_quad') return 'campus_quad';
  if (tool === 'civ_campus_field') return 'campus_field';
  if (tool === 'civ_student_union') return 'student_union';
  if (tool === 'civ_lecture_hall') return 'lecture_hall';
  if (tool === 'civ_campus_chapel') return 'campus_chapel';
  if (tool === 'civ_forge') return 'forge';
  if (tool === 'civ_culture') return 'amphitheater';
  if (tool === 'civ_arcane') return 'mage_tower';
  if (tool === 'civ_aqueduct') return 'aqueduct';
  if (tool === 'civ_granary') return 'granary';
  if (tool === 'civ_hospital') return 'hospital';
  if (tool === 'civ_neighborhood_clinic') return 'neighborhood_clinic';
  if (tool === 'civ_medical_research_center') return 'medical_research_center';
  if (tool === 'civ_emergency_ops_center') return 'emergency_ops_center';
  if (tool === 'civ_fire_aviation_base') return 'fire_aviation_base';
  if (tool === 'civ_police_hq') return 'police_hq';
  if (tool === 'civ_ski_resort') return 'ski_resort';
  if (tool === 'civ_thermal_spa') return 'thermal_spa';
  if (tool === 'civ_hilltop_observatory') return 'hilltop_observatory';
  if (tool === 'civ_broadcast_tower') return 'broadcast_tower';
  if (tool === 'civ_embassy') return 'embassy';
  if (tool === 'civ_convention_center') return 'convention_center';
  if (tool === 'civ_vineyard') return 'vineyard';
  if (tool === 'civ_orchard') return 'orchard';
  if (tool === 'civ_fishery_cannery') return 'fishery_cannery';
  if (tool === 'civ_vertical_farm') return 'vertical_farm';
  if (tool === 'civ_desalination_plant') return 'desalination_plant';
  if (tool === 'civ_tidal_surge_barrier') return 'tidal_surge_barrier';
  if (tool === 'civ_fusion_reactor') return 'fusion_reactor';
  if (tool === 'civ_cinema') return 'cinema';
  if (tool === 'civ_aquatics_center') return 'aquatics_center';
  if (tool === 'civ_public_bathhouse') return 'public_bathhouse';
  if (tool === 'civ_botanical_conservatory') return 'botanical_conservatory';
  if (tool === 'civ_cemetery') return 'cemetery';
  if (tool === 'civ_crematorium') return 'crematorium';
  if (tool === 'civ_homeless_shelter') return 'homeless_shelter';
  if (tool === 'civ_cell_tower') return 'cell_tower';
  if (tool === 'civ_fiber_hub') return 'fiber_hub';
  if (tool === 'civ_prison') return 'prison';
  if (tool === 'civ_rehab_center') return 'rehab_center';
  if (tool === 'civ_early_warning_radar') return 'early_warning_radar';
  if (tool === 'civ_tsunami_buoy') return 'tsunami_buoy';
  if (tool === 'civ_emergency_shelter') return 'emergency_shelter';
  if (tool === 'civ_gate') return 'gate';
  if (tool === 'civ_outpost') return 'town_hall';
  if (tool === 'civ_airdock') return 'airdock';
  if (tool === 'civ_park') return 'park';
  if (tool === 'civ_power') return 'power_plant';
  if (tool === 'civ_transit') return 'transit_depot';
  if (tool === 'civ_metro') return 'metro_station';
  if (tool === 'civ_fire') return 'fire_station';
  if (tool === 'civ_police') return 'police_station';
  if (tool === 'civ_sanitation') return 'recycling_center';
  if (tool === 'civ_school') return 'school';
  if (tool === 'civ_high_school') return 'high_school';
  if (tool === 'civ_university') return 'university';
  if (tool === 'civ_quay') return 'quay';
  if (tool === 'civ_plaza') return 'pedestrian_street';
  if (tool === 'civ_stadium') return 'stadium';
  if (tool === 'civ_opera') return 'opera_house';
  if (tool === 'civ_biodome') return 'botanical_dome';
  if (tool === 'civ_manor') return 'mayors_manor';
  if (tool === 'civ_mayors_statue') return 'mayors_statue';
  if (tool === 'civ_sovereign_monument') return 'sovereign_monument';
  if (tool === 'civ_fishing_wharf') return 'fishing_wharf';
  if (tool === 'civ_cannery') return 'cannery';
  if (tool === 'civ_sawmill') return 'sawmill';
  if (tool === 'civ_paper_mill') return 'paper_mill';
  if (tool === 'civ_ore_extractor') return 'ore_extractor';
  if (tool === 'civ_grand_bakery') return 'grand_bakery';
  if (tool === 'civ_printing_press_works') return 'printing_press_works';
  if (tool === 'civ_mega_gigafactory') return 'mega_gigafactory';
  if (tool === 'civ_commemorative_plaza') return 'commemorative_plaza';
  if (tool === 'civ_grand_central') return 'grand_central';
  if (tool === 'civ_grand_central_3x3' || tool === 'civ_grand_central_4x4') return 'grand_central_hall';
  if (tool === 'civ_gondola_station') return 'gondola_station';
  if (tool === 'civ_funicular_station') return 'funicular_station';
  if (tool === 'civ_bike_share') return 'bike_share_dock';
  if (tool === 'civ_road_tunnel' || tool === 'civ_sunken_highway' || tool === 'civ_park_cap' || tool === 'civ_bike_lane') return 'road';
  if (tool === 'civ_rail_tunnel' || tool === 'civ_hsr') return 'rail_track';
  if (tool === 'civ_exchange') return 'stock_exchange';
  if (tool === 'civ_spaceport') return 'spaceport';
  if (tool === 'civ_coal_mine') return 'coal_mine';
  if (tool === 'civ_oil_derrick') return 'oil_derrick';
  if (tool === 'civ_refinery') return 'refinery';
  // The Hunting Lodge, like the Refinery, is refused on a coal seam or oil field. [feat-resource-deposits-fish-game]
  if (tool === 'civ_hunting_lodge') return isReservedDeposit(t) ? 'none' : 'hunting_lodge';
  if (tool === 'civ_industry') {
    // Same rule as WorldState.resolveDecreeStructure: a mine needs a stone or gold-ore deposit, a coal seam or oil field
    // is refused.
    if (isReservedDeposit(t)) return 'none';
    return hasStoneDeposit(t) ? 'mine' : 'lumber_camp';
  }
  if (tool === 'civ_market') {
    const hasWaterNeighbor = [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ].some(([dx, dy]) => inBounds(t.x + dx, t.y + dy) && state.tiles[t.y + dy][t.x + dx].elevation === 0);
    return hasWaterNeighbor ? 'dock' : 'market';
  }
  if (tool === 'civ_barracks') return 'barracks';
  if (tool === 'civ_defense') return 'watchtower';
  if (tool === 'civ_citadel') return 'citadel';
  if (tool === 'civ_sea_fort') return 'sea_fort';
  if (tool === 'civ_ferry_terminal') return 'ferry_terminal';
  if (tool === 'civ_cargo_seaport') return 'cargo_seaport';
  if (tool === 'civ_canal') return 'canal';
  if (tool === 'civ_drawbridge') return 'drawbridge';
  if (tool === 'civ_solar_colossus') return 'solar_colossus';
  if (tool === 'civ_poseidon_harbor') return 'poseidon_harbor';
  if (tool === 'civ_titan_foundry') return 'titan_foundry';
  if (tool === 'civ_world_tree_sanctum') return 'world_tree_sanctum';
  if (tool === 'civ_highway_ramp') return 'highway_ramp';
  if (tool === 'civ_interchange_t' || tool === 'civ_interchange_clover') return 'highway_interchange';
  if (tool === 'civ_roundabout') return 'roundabout';
  if (tool === 'civ_toll_booth') return 'toll_booth';
  if (tool === 'civ_parking') return 'parking_garage';
  if (tool === 'civ_transit_portal') return 'transit_portal';
  if (tool === 'civ_freight_depot') return 'freight_depot';
  if (tool === 'civ_substation') return 'substation';
  if (tool === 'civ_courthouse') return 'courthouse';
  if (tool === 'civ_post_office') return 'post_office';
  if (tool === 'civ_war_memorial') return 'war_memorial';
  if (tool === 'civ_museum') return 'museum';
  if (tool === 'civ_arena') return 'arena';
  if (tool === 'civ_art_museum') return 'art_museum';
  if (tool === 'civ_natural_history_museum') return 'natural_history_museum';
  if (tool === 'civ_jazz_club') return 'jazz_club';
  if (tool === 'civ_izakaya_alley') return 'izakaya_alley';
  if (tool === 'civ_rooftop_bar') return 'rooftop_bar';
  if (tool === 'civ_karaoke_tower') return 'karaoke_tower';
  if (tool === 'civ_nightclub') return 'nightclub';
  if (tool === 'civ_cabaret_theater') return 'cabaret_theater';
  if (tool === 'civ_night_market') return 'night_market';
  if (tool === 'civ_neon_casino') return 'neon_casino';
  if (tool === 'civ_pool_hall') return 'pool_hall';
  if (tool === 'civ_card_room') return 'card_room';
  if (tool === 'civ_gay_bar') return 'gay_bar';
  if (tool === 'civ_lighthouse') return 'lighthouse';
  if (tool === 'civ_cathedral') return 'cathedral';
  if (tool === 'civ_observation_tower') return 'observation_tower';
  if (tool === 'civ_service_plaza') return 'service_plaza';
  if (tool === 'civ_gas_plant') return 'gas_plant';
  if (tool === 'civ_wind_turbine') return 'wind_turbine';
  if (tool === 'civ_solar_farm') return 'solar_farm';
  if (tool === 'civ_nuclear_plant') return 'nuclear_plant';
  if (tool === 'civ_offshore_wind') return 'offshore_wind';
  if (tool === 'civ_heliostat_tower') return 'heliostat_tower';
  if (tool === 'civ_hydro_dam') return 'hydro_dam';
  if (tool === 'civ_battery_park') return 'battery_park';
  if (tool === 'civ_eco_arcology') return 'eco_arcology';
  if (tool === 'civ_water_well') return 'water_well';
  if (tool === 'civ_water_pump') return 'water_pump';
  if (tool === 'civ_water_tower') return 'water_tower';
  if (tool === 'civ_water_treatment') return 'water_treatment';
  if (tool === 'civ_sewage_outfall') return 'sewage_outfall';
  if (tool === 'civ_sewage_plant') return 'sewage_plant';
  if (tool === 'civ_landfill') return 'landfill';
  if (tool === 'civ_incinerator') return 'incinerator';
  if (tool === 'civ_compost') return 'compost_yard';
  if (tool === 'civ_plasma_waste') return 'plasma_gasifier';
  if (tool === 'civ_bistro') return 'bistro';
  if (tool === 'civ_grocer') return 'grocer';
  if (tool === 'civ_taproom') return 'taproom';
  if (tool === 'civ_cocktail_bar') return 'cocktail_bar';
  if (tool === 'civ_boutique_arcade') return 'boutique_arcade';
  if (tool === 'civ_department_store') return 'department_store';
  if (tool === 'civ_food_plant') return 'food_plant';
  if (tool === 'civ_brewery') return 'brewery';
  if (tool === 'civ_furniture_mill') return 'furniture_mill';
  if (tool === 'civ_textile_plant') return 'textile_plant';
  if (tool === 'civ_electronics_plant') return 'electronics_plant';
  if (tool === 'civ_business_park') return 'business_park';
  if (tool === 'civ_showroom') return 'showroom';
  if (tool === 'civ_data_center') return 'data_center';
  if (tool === 'civ_logistics_hub') return 'logistics_hub';
  if (tool === 'civ_pharma_lab') return 'pharma_lab';
  if (tool === 'civ_auto_plant') return 'auto_plant';
  if (tool === 'civ_campsite') return 'campsite';
  if (tool === 'civ_naturist_camp') return 'naturist_camp';
  if (tool === 'civ_beach_resort') return 'beach_resort';
  if (tool === 'civ_zoo') return 'zoo';
  if (tool === 'civ_theme_park_gate') return 'theme_park_gate';
  if (tool === 'civ_roller_coaster') return 'roller_coaster';
  if (tool === 'civ_ferris_wheel') return 'ferris_wheel';
  if (tool === 'civ_water_park') return 'water_park';
  if (tool === 'civ_theme_plaza') return 'theme_plaza';
  return 'none';
}

/** Screen lift (px at zoom 1) of an elevated highway / el-rail deck above its tile. */
const ELEVATED_DECK_LIFT = 13.5;

/** Structures that lie flat on the ground: their placement preview is the footprint tint alone, no ghost block. */
const FLAT_GHOST_STRUCTURES: ReadonlySet<StructureType> = new Set<StructureType>([
  'none',
  'road',
  'bridge',
  'rail_track',
  'rail_bridge',
  'canal',
  'drawbridge',
  'pedestrian_street',
  'highway_ramp',
  'highway_interchange',
  'roundabout',
  'quay',
  'park',
  'farm',
]);

/**
 * Placement ghost: a translucent block standing on a w x h footprint (cyan when it fits, red when it does not). The 3D
 * scene has no ghost models, so this is what shows where a building will stand before it is placed.
 */
function drawGhostMassing(
  ctx: CanvasRenderingContext2D,
  cam: CameraState,
  vw: number,
  vh: number,
  minX: number,
  minY: number,
  w: number,
  h: number,
  elevation: number,
  heightPx: number,
  valid: boolean
): void {
  const z = cam.zoom;
  const c = tileToScreenElevated(minX + (w - 1) / 2, minY + (h - 1) / 2, elevation, cam, vw, vh);
  const cx = c.x;
  const cy = c.y + (TILE_H * z) / 2;
  // tileToScreen is affine: one world step along x / y is a fixed screen vector at this rotation and zoom.
  const o = tileToScreenElevated(0, 0, 0, cam, vw, vh);
  const ex = tileToScreenElevated(1, 0, 0, cam, vw, vh);
  const ey = tileToScreenElevated(0, 1, 0, cam, vw, vh);
  const ux = ((ex.x - o.x) * w) / 2;
  const uy = ((ex.y - o.y) * w) / 2;
  const vx = ((ey.x - o.x) * h) / 2;
  const vy = ((ey.y - o.y) * h) / 2;
  const pts: [number, number][] = [
    [cx - ux - vx, cy - uy - vy],
    [cx + ux - vx, cy + uy - vy],
    [cx + ux + vx, cy + uy + vy],
    [cx - ux + vx, cy - uy + vy],
  ];
  const [top, left, right, line] = valid
    ? ['rgba(103, 232, 249, 0.5)', 'rgba(34, 211, 238, 0.42)', 'rgba(8, 145, 178, 0.5)', '#67e8f9']
    : ['rgba(252, 165, 165, 0.42)', 'rgba(248, 113, 113, 0.36)', 'rgba(185, 28, 28, 0.42)', '#f87171'];
  ctx.save();
  ctx.strokeStyle = line;
  ctx.lineWidth = 1.1;
  for (let i = 0; i < 4; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % 4];
    if ((a[1] + b[1]) / 2 <= cy) continue; // a back wall: hidden behind the block
    ctx.beginPath();
    ctx.moveTo(a[0], a[1]);
    ctx.lineTo(b[0], b[1]);
    ctx.lineTo(b[0], b[1] - heightPx);
    ctx.lineTo(a[0], a[1] - heightPx);
    ctx.closePath();
    ctx.fillStyle = (a[0] + b[0]) / 2 < cx ? left : right;
    ctx.fill();
    ctx.stroke();
  }
  ctx.beginPath();
  for (let i = 0; i < 4; i++) {
    if (i === 0) ctx.moveTo(pts[i][0], pts[i][1] - heightPx);
    else ctx.lineTo(pts[i][0], pts[i][1] - heightPx);
  }
  ctx.closePath();
  ctx.fillStyle = top;
  ctx.fill();
  ctx.stroke();
  ctx.restore();
}

/**
 * Highlights the active front-facing edge (+v in `kit.ts` Frame: 0=+Z, 1=+X, 2=-Z, 3=-X) and draws an outward
 * directional arrow on the ground footprint so players can see building orientation before clicking.
 */
function drawBuildingFacingIndicator(
  ctx: CanvasRenderingContext2D,
  cam: CameraState,
  vw: number,
  vh: number,
  minX: number,
  minY: number,
  w: number,
  h: number,
  elevation: number,
  rot: 0 | 1 | 2 | 3,
  valid: boolean
): void {
  const z = cam.zoom;
  const c = tileToScreenElevated(minX + (w - 1) / 2, minY + (h - 1) / 2, elevation, cam, vw, vh);
  const cx = c.x;
  const cy = c.y + (TILE_H * z) / 2;
  const o = tileToScreenElevated(0, 0, 0, cam, vw, vh);
  const ex = tileToScreenElevated(1, 0, 0, cam, vw, vh);
  const ey = tileToScreenElevated(0, 1, 0, cam, vw, vh);
  const ux = ((ex.x - o.x) * w) / 2;
  const uy = ((ex.y - o.y) * w) / 2;
  const vx = ((ey.x - o.x) * h) / 2;
  const vy = ((ey.y - o.y) * h) / 2;
  const pts: [number, number][] = [
    [cx - ux - vx, cy - uy - vy],
    [cx + ux - vx, cy + uy - vy],
    [cx + ux + vx, cy + uy + vy],
    [cx - ux + vx, cy - uy + vy],
  ];

  // Match kit.ts Frame basis: 0=+Z (pts[2]-pts[3]), 1=+X (pts[1]-pts[2]), 2=-Z (pts[0]-pts[1]), 3=-X (pts[3]-pts[0])
  let a: [number, number];
  let b: [number, number];
  let outX: number;
  let outY: number;
  if (rot === 0) {
    a = pts[2];
    b = pts[3];
    outX = vx;
    outY = vy;
  } else if (rot === 1) {
    a = pts[1];
    b = pts[2];
    outX = ux;
    outY = uy;
  } else if (rot === 2) {
    a = pts[0];
    b = pts[1];
    outX = -vx;
    outY = -vy;
  } else {
    a = pts[3];
    b = pts[0];
    outX = -ux;
    outY = -uy;
  }

  const len = Math.hypot(outX, outY) || 1;
  const nx = outX / len;
  const ny = outY / len;
  const px = -ny;
  const py = nx;

  const mx = (a[0] + b[0]) * 0.5;
  const my = (a[1] + b[1]) * 0.5;
  const scale = clamp(z, 0.7, 1.45);
  const stemStart = 2 * scale;
  const tipDist = 11 * scale;
  const wingBase = 5 * scale;
  const wingHalf = 4.5 * scale;
  const color = valid ? '#fde047' : '#f87171';

  ctx.save();
  ctx.strokeStyle = color;
  ctx.fillStyle = color;
  ctx.lineWidth = Math.max(2, 2.4 * scale);
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(a[0], a[1]);
  ctx.lineTo(b[0], b[1]);
  ctx.stroke();

  // Outward directional arrowhead from front edge midpoint
  ctx.beginPath();
  ctx.moveTo(mx + nx * tipDist, my + ny * tipDist);
  ctx.lineTo(mx + nx * wingBase + px * wingHalf, my + ny * wingBase + py * wingHalf);
  ctx.lineTo(mx + nx * stemStart, my + ny * stemStart);
  ctx.lineTo(mx + nx * wingBase - px * wingHalf, my + ny * wingBase - py * wingHalf);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = 'rgba(15, 23, 42, 0.85)';
  ctx.lineWidth = 1;
  ctx.stroke();
  ctx.restore();
}

export function renderWorld(
  ctx: CanvasRenderingContext2D,
  state: WorldState,
  cam: CameraState,
  vw: number,
  vh: number,
  interaction: RenderInteractionState
): void {
  if (vw <= 0 || vh <= 0) return;
  const effectiveDayTime = interaction.photoDayTimeOverride ?? state.dayTime;
  const effectiveSeason = interaction.photoSeasonOverride ?? state.season;
  const nightFactor = computeLightingRig(effectiveDayTime, effectiveSeason).nightFactor;

  activeRenderRot = getCameraRotation(cam);
  const bounds = computeVisibleViewBounds(cam, vw, vh, 5);

  terrainMeshCache.rebuildIfNeeded(state.tiles, state.renderDirtyVersion);

  if (interaction.viewLayer === 'underground') {
    // The 3D view is paused underground and reads no dirty list meanwhile: trim the stream so it never overflows.
    // Back on the surface the 3D renderer then takes its full path once (docs/reviews/calendar-r2-review.md #3).
    state.trimRenderDirtyTiles();
    renderUndergroundView(
      ctx,
      state,
      cam,
      activeRenderRot,
      bounds,
      vw,
      vh,
      interaction.vehicleTimeSec ?? interaction.timeSec,
      interaction.undergroundFilters ?? { water: true, subway: true, tunnels: true }
    );
    const zUg = cam.zoom;
    const ugFilters = interaction.undergroundFilters ?? { water: true, subway: true, tunnels: true };
    const subDepthPx = SUBWAY_DEPTH_Y * zUg;
    const tunDepthPx = TUNNEL_DEPTH_Y * zUg;
    const watDepthPx = WATER_DEPTH_Y * zUg;
    const tileWUg = TILE_W * zUg;
    const tileHUg = TILE_H * zUg;
    const chosenIdUg = state.getChosenCiv().id;
    const toolUg = interaction.activeTool;

    if (toolUg === 'smite_clear') {
      // Surface-safe Underground Erase preview: highlight ONLY matching underground items at their exact depth in glowing red.
      for (const c of interaction.previewTiles) {
        const pt = state.tiles[c.y]?.[c.x];
        if (!pt) continue;
        const ownedOk = pt.ownerCivId === null || pt.ownerCivId === chosenIdUg;
        const sp = tileToScreenElevated(pt.x, pt.y, pt.elevation, cam, vw, vh);
        const hitsSubway = Boolean(
          ownedOk && ugFilters.subway && (pt.subwayTunnel || pt.hasSubwayStation || pt.structure === 'metro_station')
        );
        const hitsBore = Boolean(!hitsSubway && ownedOk && ugFilters.tunnels && (pt.tunnelTube || pt.isTunnel));
        const hitsWater = Boolean(!hitsSubway && !hitsBore && ownedOk && ugFilters.water && pt.waterPipe);
        if (hitsSubway || hitsBore || hitsWater) {
          const depthY = hitsSubway ? subDepthPx : hitsBore ? tunDepthPx : watDepthPx;
          drawDiamond(ctx, sp.x, sp.y + depthY, tileWUg, tileHUg, 'rgba(239, 68, 68, 0.42)', '#f87171', 1.8);
          // Crisp X mark on the targeted underground tile
          const cx = sp.x;
          const cy = sp.y + tileHUg * 0.5 + depthY;
          const r = Math.max(3, 5.2 * zUg);
          ctx.save();
          ctx.strokeStyle = '#fee2e2';
          ctx.lineWidth = Math.max(1.3, 1.8 * zUg);
          ctx.beginPath();
          ctx.moveTo(cx - r, cy - r * 0.65);
          ctx.lineTo(cx + r, cy + r * 0.65);
          ctx.moveTo(cx + r, cy - r * 0.65);
          ctx.lineTo(cx - r, cy + r * 0.65);
          ctx.stroke();
          ctx.restore();
        } else {
          // Subtle dim footprint at active target depth so user sees brush bounds without implying surface deletion
          const fallbackDepth = ugFilters.subway ? subDepthPx : ugFilters.tunnels ? tunDepthPx : ugFilters.water ? watDepthPx : 0;
          drawDiamond(
            ctx,
            sp.x,
            sp.y + fallbackDepth,
            tileWUg,
            tileHUg,
            'rgba(148, 163, 184, 0.08)',
            'rgba(148, 163, 184, 0.35)',
            1.0
          );
        }
      }
    } else if (toolUg === 'civ_subway') {
      // Subway Bore preview: render directly at subway depth (54*z) right onto the tunnel stratum, with faint surface guides.
      const prevLen = interaction.previewTiles.length;
      for (let idx = 0; idx < prevLen; idx++) {
        const c = interaction.previewTiles[idx];
        const pt = state.tiles[c.y]?.[c.x];
        if (!pt) continue;
        const sp = tileToScreenElevated(pt.x, pt.y, pt.elevation, cam, vw, vh);
        const blocked = pt.terrain === 'lava' || (pt.ownerCivId !== null && pt.ownerCivId !== chosenIdUg);
        const existing = Boolean(pt.subwayTunnel);
        const fill = blocked
          ? 'rgba(239, 68, 68, 0.36)'
          : existing
            ? 'rgba(148, 163, 184, 0.24)'
            : 'rgba(34, 211, 238, 0.38)';
        const stroke = blocked ? '#f87171' : existing ? '#94a3b8' : '#22d3ee';
        drawDiamond(ctx, sp.x, sp.y + subDepthPx, tileWUg, tileHUg, fill, stroke, 1.6);
        if (idx === 0 || idx === prevLen - 1) {
          // Faint vertical alignment guide up to the surface tile directly overhead
          ctx.save();
          ctx.strokeStyle = 'rgba(125, 211, 252, 0.38)';
          ctx.lineWidth = 1;
          ctx.setLineDash([3, 3]);
          ctx.beginPath();
          ctx.moveTo(sp.x, sp.y + tileHUg * 0.5);
          ctx.lineTo(sp.x, sp.y + tileHUg * 0.5 + subDepthPx);
          ctx.stroke();
          ctx.setLineDash([]);
          drawDiamond(ctx, sp.x, sp.y, tileWUg, tileHUg, 'rgba(56, 189, 248, 0.07)', 'rgba(125, 211, 252, 0.32)', 0.9);
          ctx.restore();
        }
      }
      // Glowing center bore preview line at subway depth
      if (prevLen >= 2 && interaction.corridorPlan?.mode !== 'curve') {
        ctx.save();
        ctx.strokeStyle = '#22d3ee';
        ctx.lineWidth = Math.max(2, 3.2 * zUg);
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        ctx.beginPath();
        for (let i = 0; i < prevLen; i++) {
          const c = interaction.previewTiles[i];
          const el = state.tiles[c.y]?.[c.x]?.elevation ?? 1;
          const sp = tileToScreenElevated(c.x, c.y, el, cam, vw, vh);
          const px = sp.x;
          const py = sp.y + tileHUg * 0.5 + subDepthPx;
          if (i === 0) ctx.moveTo(px, py);
          else ctx.lineTo(px, py);
        }
        ctx.stroke();
        ctx.restore();
      }
    } else if (toolUg === 'civ_metro') {
      // Subway Station preview in X-Ray: show surface entrance, vertical escalator shaft, AND deep subway chamber alignment.
      const valid = (interaction.previewDetails?.validTiles ?? 0) > 0;
      for (const c of interaction.previewTiles) {
        const pt = state.tiles[c.y]?.[c.x];
        if (!pt) continue;
        const sp = tileToScreenElevated(pt.x, pt.y, pt.elevation, cam, vw, vh);
        const fillSurf = valid ? 'rgba(52, 211, 153, 0.34)' : 'rgba(239, 68, 68, 0.34)';
        const strokeSurf = valid ? '#34d399' : '#f87171';
        drawDiamond(ctx, sp.x, sp.y, tileWUg, tileHUg, fillSurf, strokeSurf, 1.6);
        ctx.save();
        ctx.strokeStyle = valid ? '#34d399' : '#f87171';
        ctx.lineWidth = Math.max(2, 3 * zUg);
        ctx.beginPath();
        ctx.moveTo(sp.x, sp.y + tileHUg * 0.5);
        ctx.lineTo(sp.x, sp.y + tileHUg * 0.5 + subDepthPx);
        ctx.stroke();
        ctx.restore();
        drawDiamond(
          ctx,
          sp.x,
          sp.y + subDepthPx,
          tileWUg,
          tileHUg,
          valid ? 'rgba(34, 211, 238, 0.40)' : 'rgba(239, 68, 68, 0.30)',
          valid ? '#38bdf8' : '#f87171',
          1.7
        );
      }
    } else {
      for (const c of interaction.previewTiles) {
        const pt = state.tiles[c.y]?.[c.x];
        if (!pt) continue;
        const sp = tileToScreenElevated(pt.x, pt.y, pt.elevation, cam, vw, vh);
        drawDiamond(ctx, sp.x, sp.y, tileWUg, tileHUg, 'rgba(34, 211, 238, 0.28)', '#38bdf8', 1.4);
      }
    }
    if (interaction.corridorPlan?.mode === 'curve' && interaction.corridorPlan.curve) {
      const { start, control, end } = interaction.corridorPlan.curve;
      const curveDepthY = toolUg === 'civ_subway' ? subDepthPx : 0;
      const toPt = (c: Coord) => {
        const el = state.tiles[c.y]?.[c.x]?.elevation ?? 0;
        const sp = tileToScreenElevated(c.x, c.y, el, cam, vw, vh);
        return { x: sp.x, y: sp.y + tileHUg * 0.5 + curveDepthY };
      };
      const p0 = toPt(start);
      const p1 = toPt(control);
      const p2 = toPt(end);
      ctx.save();
      ctx.strokeStyle = 'rgba(250, 204, 21, 0.85)';
      ctx.lineWidth = 1.4;
      ctx.setLineDash([4, 4]);
      ctx.beginPath();
      ctx.moveTo(p0.x, p0.y);
      ctx.lineTo(p1.x, p1.y);
      ctx.lineTo(p2.x, p2.y);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.strokeStyle = '#22d3ee';
      ctx.lineWidth = 2.8;
      ctx.beginPath();
      ctx.moveTo(p0.x, p0.y);
      ctx.quadraticCurveTo(p1.x, p1.y, p2.x, p2.y);
      ctx.stroke();
      ctx.restore();
    }
    // Floating X-Ray cursor pill showing clear/bore count & cost
    if (interaction.previewTiles.length > 0 && interaction.previewLabel && !interaction.lineBuilder) {
      const anchor = interaction.previewTiles[interaction.previewTiles.length - 1];
      const at = state.tiles[anchor.y]?.[anchor.x];
      if (at) {
        const sp = tileToScreenElevated(at.x, at.y, at.elevation, cam, vw, vh);
        const depthOffset =
          toolUg === 'civ_subway' || (toolUg === 'smite_clear' && ugFilters.subway) ? subDepthPx : 0;
        const d = interaction.previewDetails;
        const costParts: string[] = [];
        if (d && d.woodCost > 0) costParts.push(`${d.woodCost}🪵`);
        if (d && d.stoneCost > 0) costParts.push(`${d.stoneCost}🪨`);
        if (d && d.goldCost > 0) costParts.push(`${d.goldCost}🪙`);
        const text = costParts.length > 0 ? `${interaction.previewLabel} · ${costParts.join(' ')}` : interaction.previewLabel;
        ctx.save();
        ctx.font = '600 11px system-ui, -apple-system, sans-serif';
        // The surface card's second warning line (a ruin's relic), for what is placed from down here
        const warning = d?.warning ?? '';
        const tw = Math.max(ctx.measureText(text).width, warning ? ctx.measureText(warning).width : 0);
        const boxH = warning ? 36 : 20;
        const bx = clamp(sp.x - tw * 0.5 - 8, 8, Math.max(8, vw - tw - 24));
        const by = clamp(sp.y + depthOffset - 6 - boxH, 8, Math.max(8, vh - 10 - boxH));
        ctx.fillStyle = toolUg === 'smite_clear' ? 'rgba(69, 10, 10, 0.90)' : 'rgba(15, 23, 42, 0.90)';
        ctx.strokeStyle = toolUg === 'smite_clear' ? '#f87171' : '#38bdf8';
        ctx.lineWidth = 1.1;
        ctx.beginPath();
        ctx.roundRect(bx, by, tw + 16, boxH, 6);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = '#f8fafc';
        ctx.textAlign = 'left';
        ctx.textBaseline = 'middle';
        ctx.fillText(text, bx + 8, by + 10);
        if (warning) {
          ctx.fillStyle = '#fdba74';
          ctx.fillText(warning, bx + 8, by + 26);
        }
        ctx.restore();
      }
    }
    if (interaction.lineBuilder) {
      drawLineBuilderOverlay(ctx, state, cam, vw, vh, interaction.lineBuilder, interaction.timeSec, true);
    }
    return;
  }

  // The 3D canvas underneath draws the world: this layer starts transparent every frame.
  ctx.clearRect(0, 0, vw, vh);

  const z = cam.zoom;
  const tileW = TILE_W * z;
  const tileH = TILE_H * z;

  const chosen = state.getChosenCiv();
  let effectivePreviewTiles = interaction.previewTiles;
  const firstPrevTile =
    effectivePreviewTiles.length > 0
      ? state.tiles[effectivePreviewTiles[0].y]?.[effectivePreviewTiles[0].x]
      : undefined;
  let samplePreviewSt: StructureType =
    firstPrevTile && TOOL_DEFS[interaction.activeTool].category === 'decree'
      ? resolvePreviewStructure(state, interaction.activeTool, firstPrevTile)
      : 'none';
  if (interaction.activeTool === 'civ_market' && effectivePreviewTiles.length >= 2) {
    samplePreviewSt = 'market';
  }
  const decRot: 0 | 1 | 2 | 3 =
    !state.activeDecreeRotationManual && firstPrevTile && samplePreviewSt !== 'none'
      ? (resolveAutoPreviewRotation(state, interaction.activeTool, effectivePreviewTiles)?.rot ??
        resolveBuildingPlacementRot(state.tiles, samplePreviewSt, firstPrevTile.x, firstPrevTile.y, 1, 1, null))
      : (interaction.decreeRotation ?? state.activeDecreeRotation);
  const fixedPreviewDims = getFixedMultiTileDims(samplePreviewSt, decRot);
  const expandDims =
    effectivePreviewTiles.length === 1 && samplePreviewSt !== 'none'
      ? fixedPreviewDims ?? (isMultiTile2x2(samplePreviewSt) ? { w: 2, h: 2 } : null)
      : null;
  if (expandDims && firstPrevTile) {
    const expanded: Coord[] = [];
    for (let dy = 0; dy < expandDims.h; dy++) {
      for (let dx = 0; dx < expandDims.w; dx++) {
        const nx = firstPrevTile.x + dx;
        const ny = firstPrevTile.y + dy;
        if (inBounds(nx, ny)) expanded.push({ x: nx, y: ny });
      }
    }
    if (expanded.length > 0) effectivePreviewTiles = expanded;
  }

  const effectivePreviewSet = new Set(effectivePreviewTiles.map((c) => `${c.x},${c.y}`));
  const previewDetails: ToolPreviewDetails | null =
    effectivePreviewTiles.length > 0
      ? effectivePreviewTiles.length > interaction.previewTiles.length || !interaction.previewDetails
        ? state.previewToolDetails(interaction.activeTool, effectivePreviewTiles)
        : interaction.previewDetails
      : null;
  const previewValidTiles = previewDetails?.validTiles ?? 0;

  const pmClean = Boolean(interaction.photoModeClean);
  let activeServicePreview: {
    centerX: number;
    centerY: number;
    baseElev: number;
    radius: number;
    footprintSet: Set<string>;
    label: string;
    /** Second line: the capacity forecast (placing) or the live load (inspecting) of a capacity service. */
    load?: ServiceLoadLine | null;
  } | null = null;

  if (!pmClean &&
    interaction.hoverTile &&
    TOOL_DEFS[interaction.activeTool].category === 'decree' &&
    samplePreviewSt !== 'none'
  ) {
    const pts = effectivePreviewTiles.length > 0 ? effectivePreviewTiles : [interaction.hoverTile];
    let pMinX = Infinity;
    let pMaxX = -Infinity;
    let pMinY = Infinity;
    let pMaxY = -Infinity;
    let sumX = 0;
    let sumY = 0;
    for (const p of pts) {
      sumX += p.x;
      sumY += p.y;
      if (p.x < pMinX) pMinX = p.x;
      if (p.x > pMaxX) pMaxX = p.x;
      if (p.y < pMinY) pMinY = p.y;
      if (p.y > pMaxY) pMaxY = p.y;
    }
    const pLotW = Math.max(1, pMaxX - pMinX + 1);
    const pLotH = Math.max(1, pMaxY - pMinY + 1);
    const sr = getStructureServiceRadius(samplePreviewSt, chosen, 1, pLotW, pLotH);
    if (sr !== null) {
      const ht = state.tiles[interaction.hoverTile.y]?.[interaction.hoverTile.x];
      activeServicePreview = {
        centerX: sumX / pts.length,
        centerY: sumY / pts.length,
        baseElev: ht?.elevation ?? 1,
        radius: sr,
        footprintSet: effectivePreviewSet,
        label: TOOL_DEFS[interaction.activeTool].shortLabel,
        load: forecastLine(state, chosen, samplePreviewSt, sumX / pts.length, sumY / pts.length, pLotW, pLotH),
      };
    }
  } else if (!pmClean) {
    const inspectCoord =
      interaction.selectedTile ?? (interaction.activeTool === 'inspect' ? interaction.hoverTile : null);
    if (inspectCoord) {
      const selT = state.tiles[inspectCoord.y]?.[inspectCoord.x];
      if (selT && selT.structure !== 'none') {
        const svcSt: StructureType = hasSubwayStation(selT) ? 'metro_station' : selT.structure;
        const ownerCiv = state.getCiv(selT.ownerCivId) ?? chosen;
        const selPrimary =
          selT.multiTileOrigin ? (state.tiles[selT.multiTileOrigin.y]?.[selT.multiTileOrigin.x] ?? selT) : selT;
        const selSz = isMultiTile(selPrimary) ? getMultiTileSize(selPrimary) : { w: 1, h: 1 };
        const baseSr = getStructureServiceRadius(svcSt, ownerCiv, selPrimary.level, selSz.w, selSz.h);
        const sr = baseSr !== null ? baseSr + (getStationExtensionBonus(state, selT)?.radiusAdd ?? 0) : null;
        if (sr !== null) {
          const fp = new Set<string>();
          let cxSvc = selT.x;
          let cySvc = selT.y;
          if (isMultiTile(selT) && selT.multiTileOrigin) {
            const sz = getMultiTileSize(selT);
            cxSvc = selT.multiTileOrigin.x + (sz.w - 1) * 0.5;
            cySvc = selT.multiTileOrigin.y + (sz.h - 1) * 0.5;
            for (let dy = 0; dy < sz.h; dy++) {
              for (let dx = 0; dx < sz.w; dx++) {
                fp.add(`${selT.multiTileOrigin.x + dx},${selT.multiTileOrigin.y + dy}`);
              }
            }
          } else {
            fp.add(`${selT.x},${selT.y}`);
          }
          const live = getStationLoad(state, selT.multiTileOrigin?.x ?? selT.x, selT.multiTileOrigin?.y ?? selT.y);
          activeServicePreview = {
            centerX: cxSvc,
            centerY: cySvc,
            baseElev: selT.elevation,
            radius: sr,
            footprintSet: fp,
            label: svcSt.replace(/_/g, ' '),
            load: live ? liveLoadLine(live) : null,
          };
        }
      }
    }
  }

  const gridMode: SurveyGridMode = interaction.gridMode ?? 'build';

  // Hit points that shots still in the air have not taken yet: a health bar waits for the shot to land
  const heldHits = pendingHitHp(state.effects);

  // Bucket active units by rotated isometric diagonal sum for clean occlusion behind tall structures
  const unitBuckets = new Map<number, UnitAgent[]>();
  const bucketUnit = (u: UnitAgent): void => {
    const { rx: urx, ry: ury } = rotateGridCoord(Math.round(u.x - 0.5), Math.round(u.y - 0.5), activeRenderRot);
    const sum = clamp(urx + ury, 0, 2 * (MAP_SIZE - 1));
    let arr = unitBuckets.get(sum);
    if (!arr) {
      arr = [];
      unitBuckets.set(sum, arr);
    }
    arr.push(u);
  };
  for (const u of state.units) {
    if (u.hp > 0) bucketUnit(u);
  }
  // Casualties of a shot that has not landed keep their bar until it does (sim/war/hitHold.ts)
  for (const u of state.dyingUnits) {
    if (stillDying(u, heldHits)) bucketUnit(u);
  }

  // Viewport-Culled Painter's Diagonal Loop in Rotated View Space
  const minSum = bounds.minRx + bounds.minRy;
  const maxSum = bounds.maxRx + bounds.maxRy;
  for (let sum = minSum; sum <= maxSum; sum++) {
    const startRx = Math.max(bounds.minRx, sum - bounds.maxRy);
    const endRx = Math.min(bounds.maxRx, sum - bounds.minRy);

    for (let rx = startRx; rx <= endRx; rx++) {
      const ry = sum - rx;
      const { tx: x, ty: y } = unrotateTileIndex(rx, ry, activeRenderRot);
      const t = state.tiles[y][x];
      const screen = tileToScreenElevated(x, y, t.elevation, cam, vw, vh);
      const sx = screen.x;
      const sy = screen.y;

      // Frustum cull
      if (sx + tileW * 2 < -60 || sx - tileW * 2 > vw + 60 || sy + tileH * 2 + 120 * z < -60 || sy - 120 * z > vh + 60) {
        continue;
      }

      // Lay the tile's overlays on the rendered (lifted) 3D surface, not the flat unlifted one.
      let overlayLiftPx = 0;
      let overlayLifted = false;
      if (interaction.overlayCornerProvider) {
        const oc = interaction.overlayCornerProvider(state.tiles, x, y, activeRenderRot);
        const m = overlaySurfaceTransform(oc, t.elevation, sx, sy, tileW, tileH, z);
        if (m) {
          ctx.save();
          ctx.transform(m[0], m[1], m[2], m[3], m[4], m[5]);
          overlayLifted = true;
        }
        overlayLiftPx = ((oc.hN + oc.hE + oc.hS + oc.hW) / 4 - t.elevation) * ELEVATION_PX * z;
      }

      // Survey Grid stroke (never draw water diamond gridlines unless gridMode === 'full')
      const isWaterTile = t.terrain === 'water' || t.terrain === 'deep_water';
      const gridSpec = computeSurveyGridAlpha(gridMode, interaction.activeTool, t, interaction.hoverTile);
      if (!pmClean && gridSpec.alpha > 0.01 && (!isWaterTile || gridMode === 'full')) {
        const gridStroke = isWaterTile
          ? `rgba(255, 255, 255, ${gridSpec.alpha.toFixed(2)})`
          : gridSpec.isMajor4x4
            ? `rgba(250, 204, 21, ${gridSpec.alpha.toFixed(2)})`
            : `rgba(20, 36, 18, ${gridSpec.alpha.toFixed(2)})`;
        drawDiamond(ctx, sx, sy, tileW, tileH, 'rgba(0,0,0,0)', gridStroke, gridSpec.isMajor4x4 ? 0.95 : 0.65);
      }

      // Colored Civ Territory Borders (only shown in Realms overlay so beaches/forests stay clean) & District Borders
      if (!pmClean && interaction.overlay === 'realms') {
        drawTerritoryBorders(ctx, state, t, sx, sy, tileW, tileH, z);
      }
      if (
        !pmClean &&
        t.districtId &&
        (interaction.overlay === 'zoning' ||
          interaction.activeTool === 'paint_district' ||
          interaction.activeTool === 'erase_district')
      ) {
        drawDistrictBorders(ctx, state, t, sx, sy, tileW, tileH, z);
      }

      // Data Overlays & RCI Zone Pads
      if (!pmClean) {
        // The traffic, tourism, defense, and (in 3D) land_value / network_gaps / resources overlays live in 3D (overlays3d.ts);
        // painting 2D diamonds here would float over skyscrapers and double-draw.
        const suppress2DOverlay =
          interaction.overlay === 'traffic' ||
          interaction.overlay === 'tourism' ||
          interaction.overlay === 'defense' ||
          (Boolean(interaction.draw3D) &&
            (interaction.overlay === 'land_value' || interaction.overlay === 'network_gaps' || interaction.overlay === 'resources'));
        drawOverlayTint(
          ctx,
          state,
          t,
          sx,
          sy,
          tileW,
          tileH,
          suppress2DOverlay ? 'none' : interaction.overlay
        );
        drawZonePad(ctx, state, t, sx, sy, tileW, tileH, z, interaction.overlay, interaction.activeTool);
      }

      // Interactive Brush / Blueprint Preview Highlight + Service Coverage Highlights
      // size check first: the key string would otherwise be built for every visible tile every frame
      const suppress2DCurveDiamonds =
        interaction.corridorPlan?.mode === 'curve' &&
        Boolean(interaction.overlayCornerProvider);
      if (!pmClean && !suppress2DCurveDiamonds && effectivePreviewSet.size > 0 && effectivePreviewSet.has(`${x},${y}`)) {
        const isWrath = TOOL_DEFS[interaction.activeTool].category === 'wrath';
        const color = isWrath
          ? 'rgba(239, 68, 68, 0.55)'
          : previewValidTiles > 0
            ? 'rgba(34, 211, 238, 0.36)'
            : 'rgba(239, 68, 68, 0.42)';
        const stroke = isWrath
          ? '#f87171'
          : previewValidTiles > 0
            ? '#4ade80'
            : '#f87171';
        drawDiamond(ctx, sx, sy, tileW, tileH, color, stroke, 1.7);
      } else if (
        activeServicePreview &&
        !activeServicePreview.footprintSet.has(`${x},${y}`) &&
        t.elevation > 0 &&
        t.structure !== 'none' &&
        t.structure !== 'ruins' &&
        t.structure !== 'road' &&
        t.structure !== 'bridge' &&
        t.structure !== 'rail_track' &&
        t.structure !== 'rail_bridge' &&
        t.structure !== 'canal' &&
        t.structure !== 'drawbridge' &&
        t.structure !== 'wall' &&
        t.structure !== 'gate'
      ) {
        const svcDist = Math.hypot(x - activeServicePreview.centerX, y - activeServicePreview.centerY);
        if (svcDist <= activeServicePreview.radius + 0.35) {
          drawDiamond(ctx, sx, sy, tileW, tileH, 'rgba(52, 211, 153, 0.34)', '#34d399', 1.25);
        } else if (svcDist <= activeServicePreview.radius + 4.5) {
          drawDiamond(ctx, sx, sy, tileW, tileH, 'rgba(248, 113, 113, 0.24)', '#fb7185', 1.05);
        }
      } else if (
        !pmClean &&
        ((interaction.hoverTile && interaction.hoverTile.x === x && interaction.hoverTile.y === y) ||
          (interaction.selectedTile && interaction.selectedTile.x === x && interaction.selectedTile.y === y))
      ) {
        drawDiamond(ctx, sx, sy, tileW, tileH, 'rgba(255,255,255,0.14)', '#facc15', 1.6);
      }
      if (overlayLifted) ctx.restore();
      if (!pmClean && interaction.showProblemBadges !== false) {
        // The badge uses sy only as a y position, so lifting it onto the 3D surface is a plain offset (no
        // save/translate/restore for every visible tile: the badge returns early for almost all of them).
        drawUtilityAlertBadge(ctx, t, sx, sy - overlayLiftPx, z, interaction.timeSec, interaction.overlay);
      }
    }

    // Draw Living Units in this isometric diagonal
    const bucket = unitBuckets.get(sum);
    if (bucket) {
      bucket.sort(
        (a, b) =>
          (a.role === 'dragon' || a.role === 'airship' ? 1 : 0) -
          (b.role === 'dragon' || b.role === 'airship' ? 1 : 0)
      );
      for (const u of bucket) {
        if (pmClean) continue;
        const shownUnitHp = shownHp(u.hp, u.maxHp, heldHits.get(u.id));
        const isSel = Boolean(interaction.selectedUnitIds?.has(u.id));
        const isCombatRole =
          u.role === 'soldier' ||
          u.role === 'archer' ||
          u.role === 'ranger' ||
          u.role === 'sapper' ||
          u.role === 'mage' ||
          u.role === 'cavalry' ||
          u.role === 'paladin' ||
          u.role === 'avatar' ||
          u.role === 'siege' ||
          u.role === 'warship' ||
          u.role === 'dragon' ||
          u.role === 'behemoth' ||
          u.role === 'kraken' ||
          u.role === 'airship';
        const showHud =
          isSel ||
          (isCombatRole &&
            (shownUnitHp < u.maxHp ||
              u.isInvasionLeader ||
              getUnitVeterancyRank(u.xp ?? 0) >= 1 ||
              u.inSupply === false));
        if (!showHud) continue;

        const tx = clamp(Math.floor(u.x), 0, MAP_SIZE - 1);
        const ty = clamp(Math.floor(u.y), 0, MAP_SIZE - 1);
        const tile = state.tiles[ty]?.[tx];
        const elev = tile?.elevation ?? 0;
        const screen = tileToScreenElevated(u.x - 0.5, u.y - 0.5, elev, cam, vw, vh);
        const uz = cam.zoom * 0.78;
        const garrisoned = isUnitGarrisoned(state.tiles, u);
        const battlementLift = garrisoned
          ? tile?.structure === 'citadel'
            ? 15 * uz
            : tile?.structure === 'watchtower'
              ? 14 * uz
              : tile?.structure === 'sea_fort'
                ? 12 * uz
                : 9 * uz
          : 0;
        const cy = screen.y + (TILE_H * cam.zoom) / 2 - battlementLift;
        if (isSel) {
          const selR =
            u.role === 'warship' ||
            u.role === 'airship' ||
            u.role === 'siege' ||
            u.role === 'cargo_ship' ||
            u.role === 'ferry' ||
            u.role === 'dragon' ||
            u.role === 'behemoth' ||
            u.role === 'kraken'
              ? 12 * uz
              : 7.8 * uz;
          ctx.save();
          ctx.strokeStyle = '#4ade80';
          ctx.lineWidth = Math.max(1.4, 1.9 * uz);
          ctx.beginPath();
          ctx.ellipse(screen.x, cy + 1.6 * uz, selR, selR * 0.48, 0, 0, Math.PI * 2);
          ctx.stroke();
          ctx.fillStyle = 'rgba(74, 222, 128, 0.16)';
          ctx.fill();
          ctx.restore();
        }
        const hudOffset =
          u.role === 'airship'
            ? 38 * uz + Math.sin(interaction.timeSec * 3.6 + u.animPhase) * 3 * uz
            : u.role === 'dragon'
              ? 44 * uz + Math.sin(interaction.timeSec * 4 + u.animPhase) * 5 * uz
              : u.role === 'behemoth' || u.role === 'kraken'
                ? 25 * uz
                : u.role === 'avatar'
                  ? 23 * uz
                  : u.role === 'cavalry' || u.role === 'paladin'
                    ? 19 * uz
                    : 15 * uz;
        drawUnitCombatHud(ctx, u, shownUnitHp, screen.x, cy - hudOffset, uz);
      }
    }
  }

  // Translucent placement ghosts (1x1 & 2x2..4x4 multi-tile footprints)
  if (
    !pmClean &&
    !interaction.lineBuilder &&
    effectivePreviewTiles.length > 0 &&
    TOOL_DEFS[interaction.activeTool].category === 'decree' &&
    samplePreviewSt !== 'none' &&
    !interaction.selectionScreenRect
  ) {
    const isValidGhost = previewValidTiles > 0;
    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;
    for (const c of effectivePreviewTiles) {
      if (c.x < minX) minX = c.x;
      if (c.x > maxX) maxX = c.x;
      if (c.y < minY) minY = c.y;
      if (c.y > maxY) maxY = c.y;
    }
    const mwRaw = maxX - minX + 1;
    const mhRaw = maxY - minY + 1;
    const maxRectDim = Math.max(
      4,
      samplePreviewSt === 'landfill' ? LANDFILL_MAX_LOT_DIM : 0,
      fixedPreviewDims?.w ?? 0,
      fixedPreviewDims?.h ?? 0
    );
    const isRectMulti =
      mwRaw >= 1 &&
      mhRaw >= 1 &&
      mwRaw <= maxRectDim &&
      mhRaw <= maxRectDim &&
      effectivePreviewTiles.length === mwRaw * mhRaw &&
      (mwRaw * mhRaw > 1 || fixedPreviewDims !== null || isMultiTile2x2(samplePreviewSt)) &&
      (fixedPreviewDims !== null || isMultiTile2x2(samplePreviewSt) || isSizableDecreeTool(interaction.activeTool));

    const drawInvalidWarningBadge = (bx: number, by: number): void => {
      ctx.save();
      ctx.fillStyle = 'rgba(127, 29, 29, 0.92)';
      ctx.strokeStyle = '#f87171';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.arc(bx, by, 7.5 * clamp(z, 0.65, 1.3), 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      const cr = 3.2 * clamp(z, 0.65, 1.3);
      ctx.strokeStyle = '#fecaca';
      ctx.lineWidth = 1.9;
      ctx.beginPath();
      ctx.moveTo(bx - cr, by - cr);
      ctx.lineTo(bx + cr, by + cr);
      ctx.moveTo(bx + cr, by - cr);
      ctx.lineTo(bx - cr, by + cr);
      ctx.stroke();
      ctx.restore();
    };

    if (isRectMulti) {
      const fx = activeRenderRot === 1 || activeRenderRot === 0 ? minX + mwRaw - 1 : minX;
      const fy = activeRenderRot === 3 || activeRenderRot === 0 ? minY + mhRaw - 1 : minY;
      const frontTile = state.tiles[fy]?.[fx];
      const originTile = state.tiles[minY]?.[minX];
      if (frontTile && originTile) {
        const baseElev = frontTile.elevation;
        if (!FLAT_GHOST_STRUCTURES.has(samplePreviewSt)) {
          const blockH = (10 + 4 * Math.min(mwRaw, mhRaw)) * z;
          drawGhostMassing(ctx, cam, vw, vh, minX, minY, mwRaw, mhRaw, baseElev, blockH, isValidGhost);
        }
        if (isRotatableBuildingTool(interaction.activeTool)) {
          drawBuildingFacingIndicator(ctx, cam, vw, vh, minX, minY, mwRaw, mhRaw, baseElev, decRot, isValidGhost);
        }
        if (!isValidGhost) {
          const midP = tileToScreenElevated(minX + (mwRaw - 1) * 0.5, minY + (mhRaw - 1) * 0.5, baseElev, cam, vw, vh);
          drawInvalidWarningBadge(midP.x, midP.y + tileH * 0.5 - 10 * z);
        }
      }
    } else {
      for (const c of effectivePreviewTiles) {
        const pt = state.tiles[c.y]?.[c.x];
        if (!pt) continue;
        const sp = tileToScreenElevated(pt.x, pt.y, pt.elevation, cam, vw, vh);
        if (
          interaction.activeTool === 'civ_highway' ||
          interaction.activeTool === 'civ_el_rail' ||
          interaction.activeTool === 'civ_hsr'
        ) {
          // The elevated deck, lifted to where the 3D deck will run
          const isHsrTool = interaction.activeTool === 'civ_hsr';
          drawDiamond(
            ctx,
            sp.x,
            sp.y - ELEVATED_DECK_LIFT * z,
            tileW,
            tileH,
            isValidGhost ? (isHsrTool ? 'rgba(14, 165, 233, 0.45)' : 'rgba(148, 163, 184, 0.5)') : 'rgba(248, 113, 113, 0.4)',
            isValidGhost ? (isHsrTool ? '#38bdf8' : '#e2e8f0') : '#f87171',
            1.2
          );
          continue;
        }
        if (
          interaction.activeTool === 'civ_gondola_line' ||
          interaction.activeTool === 'civ_cable_car_line' ||
          interaction.activeTool === 'civ_funicular_line'
        ) {
          drawDiamond(
            ctx,
            sp.x,
            sp.y - 6 * z,
            tileW,
            tileH,
            isValidGhost ? 'rgba(244, 63, 94, 0.35)' : 'rgba(248, 113, 113, 0.4)',
            isValidGhost ? '#fb7185' : '#f87171',
            1.2
          );
          continue;
        }
        if (
          (interaction.activeTool === 'civ_bus_stop' || interaction.activeTool === 'civ_tram_stop') &&
          (pt.structure === 'road' || pt.structure === 'bridge' || pt.structure === 'roundabout')
        ) {
          ctx.save();
          ctx.globalAlpha = isValidGhost ? 0.85 : 0.45;
          ctx.fillStyle = interaction.activeTool === 'civ_tram_stop' ? '#f59e0b' : '#2563eb';
          ctx.fillRect(sp.x - 4 * z, sp.y + tileH * 0.5 - 8 * z, 8 * z, 5 * z);
          ctx.restore();
          continue;
        }
        const st = resolvePreviewStructure(state, interaction.activeTool, pt);
        if (st === 'none') continue;

        // Underground water pipe or sidewalk subway entrance preview when placed onto existing road/building
        if (
          interaction.activeTool === 'civ_aqueduct' &&
          isWaterPipeEra(chosen.era) &&
          pt.structure !== 'none' &&
          pt.structure !== 'ruins'
        ) {
          ctx.save();
          ctx.strokeStyle = isValidGhost ? '#38bdf8' : '#ef4444';
          ctx.lineWidth = Math.max(1.4, 2.0 * z);
          ctx.beginPath();
          ctx.ellipse(sp.x, sp.y + tileH * 0.5, 6.5 * z, 3.2 * z, 0, 0, Math.PI * 2);
          ctx.stroke();
          ctx.restore();
          continue;
        }
        if (
          interaction.activeTool === 'civ_metro' &&
          (pt.structure === 'road' || pt.structure === 'pedestrian_street')
        ) {
          ctx.save();
          ctx.globalAlpha = isValidGhost ? 0.8 : 0.45;
          ctx.fillStyle = isValidGhost ? '#22d3ee' : '#ef4444';
          ctx.beginPath();
          ctx.arc(sp.x, sp.y + tileH * 0.5 - 6 * z, 4.5 * clamp(z, 0.7, 1.3), 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();
          continue;
        }

        if (!FLAT_GHOST_STRUCTURES.has(st)) drawGhostMassing(ctx, cam, vw, vh, pt.x, pt.y, 1, 1, pt.elevation, 12 * z, isValidGhost);
        if (isRotatableBuildingTool(interaction.activeTool)) {
          drawBuildingFacingIndicator(ctx, cam, vw, vh, pt.x, pt.y, 1, 1, pt.elevation, decRot, isValidGhost);
        }
      }
      if (!isValidGhost && interaction.hoverTile) {
        const ht = state.tiles[interaction.hoverTile.y]?.[interaction.hoverTile.x];
        if (ht) {
          const hp = tileToScreenElevated(ht.x, ht.y, ht.elevation, cam, vw, vh);
          drawInvalidWarningBadge(hp.x, hp.y + tileH * 0.5 - 10 * z);
        }
      }
    }
  }

  // Live Isometric Service-Radius Ring (Placement Hover OR Structure Inspection)
  if (!pmClean && activeServicePreview) {
    const ringScreen = tileToScreenElevated(
      activeServicePreview.centerX,
      activeServicePreview.centerY,
      activeServicePreview.baseElev,
      cam,
      vw,
      vh
    );
    const ringCx = ringScreen.x;
    const ringCy = ringScreen.y + tileH * 0.5;
    const rx = activeServicePreview.radius * tileW * Math.SQRT1_2;
    const ry = activeServicePreview.radius * tileH * Math.SQRT1_2;
    ctx.save();
    ctx.fillStyle = 'rgba(56, 189, 248, 0.08)';
    ctx.beginPath();
    ctx.ellipse(ringCx, ringCy, rx, ry, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = 'rgba(52, 211, 153, 0.45)';
    ctx.lineWidth = Math.max(1.2, 1.6 * z);
    ctx.stroke();
    ctx.setLineDash([7 * clamp(z, 0.6, 1.4), 5 * clamp(z, 0.6, 1.4)]);
    ctx.lineDashOffset = -interaction.timeSec * 18 * clamp(z, 0.6, 1.4);
    ctx.strokeStyle = '#38bdf8';
    ctx.lineWidth = Math.max(1.5, 2.0 * z);
    ctx.beginPath();
    ctx.ellipse(ringCx, ringCy, rx, ry, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);

    const rText = `${activeServicePreview.label} · R=${activeServicePreview.radius}`;
    const loadLine = activeServicePreview.load ?? null;
    ctx.font = '700 11px Inter, sans-serif';
    let rTw = ctx.measureText(rText).width + 14;
    if (loadLine) {
      ctx.font = '600 10.5px Inter, sans-serif';
      rTw = Math.max(rTw, ctx.measureText(loadLine.text).width + 14);
    }
    const boxH = loadLine ? 34 : 20;
    const rBx = clamp(ringCx - rTw * 0.5, 8, vw - rTw - 8);
    // Above the ring; when that is off the top (a big ring, zoomed in), just under the building instead, so the label
    // stays next to the cursor rather than pinned under the tool banner at the top of the view.
    const aboveY = ringCy - ry - boxH - 4;
    const rBy = clamp(aboveY >= 64 ? aboveY : ringCy + tileH * 0.9, 8, vh - boxH - 6);
    ctx.fillStyle = 'rgba(9, 13, 22, 0.9)';
    ctx.strokeStyle = loadLine?.color ?? '#38bdf8';
    ctx.lineWidth = 1.1;
    ctx.beginPath();
    ctx.roundRect(rBx, rBy, rTw, boxH, 6);
    ctx.fill();
    ctx.stroke();
    ctx.textAlign = 'center';
    ctx.font = '700 11px Inter, sans-serif';
    ctx.fillStyle = '#e0f2fe';
    ctx.fillText(rText, rBx + rTw * 0.5, rBy + 13.5);
    if (loadLine) {
      ctx.font = '600 10.5px Inter, sans-serif';
      ctx.fillStyle = loadLine.color;
      ctx.fillText(loadLine.text, rBx + rTw * 0.5, rBy + 27.5);
    }
    ctx.restore();
  }

  // Islanders-style Placement Synergy Hover Badge (+/- score + top factors)
  if (
    !pmClean &&
    interaction.placementSynergy &&
    interaction.placementSynergy.factors.length > 0 &&
    interaction.hoverTile &&
    interaction.previewTiles.length > 0 &&
    !interaction.selectionScreenRect &&
    !interaction.lineBuilder
  ) {
    const syn = interaction.placementSynergy;
    const ht = state.tiles[interaction.hoverTile.y]?.[interaction.hoverTile.x];
    if (ht) {
      const hp = tileToScreenElevated(ht.x, ht.y, ht.elevation, cam, vw, vh);
      const sign = syn.total >= 0 ? `+${syn.total}` : `${syn.total}`;
      const gradeLabel =
        syn.grade === 'great'
          ? 'Great Fit'
          : syn.grade === 'good'
            ? 'Good Fit'
            : syn.grade === 'poor'
              ? 'Poor Fit'
              : 'Neutral';
      const headText = `★ ${sign} ${gradeLabel}`;
      const subText = syn.factors
        .map((f) => `${f.delta >= 0 ? '+' : ''}${f.delta} ${f.label}`)
        .join(' · ');
      const borderCol =
        syn.grade === 'great'
          ? '#10b981'
          : syn.grade === 'good'
            ? '#38bdf8'
            : syn.grade === 'poor'
              ? '#f59e0b'
              : '#94a3b8';

      ctx.save();
      ctx.font = '700 11px Inter, sans-serif';
      const hw = ctx.measureText(headText).width;
      ctx.font = '600 10px Inter, sans-serif';
      const sw = ctx.measureText(subText).width;
      const boxW = Math.max(hw, sw) + 18;
      const boxH = 36;
      const bx = clamp(hp.x - boxW * 0.5, 8, Math.max(8, vw - boxW - 8));
      const baseBelowY = hp.y + tileH * 1.05 + 6;
      const by = clamp(
        baseBelowY + boxH > vh - 46 ? hp.y - boxH - 12 : baseBelowY,
        62,
        Math.max(62, vh - boxH - 46)
      );

      ctx.fillStyle = 'rgba(9, 13, 22, 0.92)';
      ctx.strokeStyle = borderCol;
      ctx.lineWidth = 1.3;
      ctx.beginPath();
      ctx.roundRect(bx, by, boxW, boxH, 7);
      ctx.fill();
      ctx.stroke();

      ctx.textAlign = 'center';
      ctx.font = '700 11px Inter, sans-serif';
      ctx.fillStyle = borderCol;
      ctx.fillText(headText, bx + boxW * 0.5, by + 13.5);
      ctx.font = '600 10px Inter, sans-serif';
      ctx.fillStyle = '#cbd5e1';
      ctx.fillText(subText, bx + boxW * 0.5, by + 27.5);
      ctx.restore();
    }
  }

  // Animated Trade Routes (land / sea / air): the dashed arcs float over the buildings, so only in the Trade overlay
  if (!pmClean && state.tradeRoutes.length > 0 && interaction.overlay === 'trade') {
    ctx.save();
    ctx.setLineDash([8 * z, 6 * z]);
    ctx.lineDashOffset = -interaction.timeSec * 28 * z;
    for (const r of state.tradeRoutes) {
      if (!r.active) continue;
      const t1 = state.tiles[r.fromCity.y]?.[r.fromCity.x];
      const t2 = state.tiles[r.toCity.y]?.[r.toCity.x];
      const p1 = tileToScreenElevated(r.fromCity.x, r.fromCity.y, t1?.elevation ?? 1, cam, vw, vh);
      const p2 = tileToScreenElevated(r.toCity.x, r.toCity.y, t2?.elevation ?? 1, cam, vw, vh);
      const y1 = p1.y + (TILE_H * z) / 2;
      const y2 = p2.y + (TILE_H * z) / 2;
      const midX = (p1.x + p2.x) / 2;
      const arcLift = r.mode === 'air' ? 38 * z : r.mode === 'sea' ? 16 * z : 10 * z;
      const midY = (y1 + y2) / 2 - arcLift;

      ctx.strokeStyle =
        r.mode === 'air' ? 'rgba(192, 132, 252, 0.92)' : r.mode === 'sea' ? 'rgba(56, 189, 248, 0.92)' : 'rgba(250, 204, 21, 0.92)';
      ctx.lineWidth = 2.6 * z;
      ctx.beginPath();
      ctx.moveTo(p1.x, y1);
      ctx.quadraticCurveTo(midX, midY, p2.x, y2);
      ctx.stroke();
    }
    ctx.setLineDash([]);
    ctx.restore();
  }

  // Subterranean Subway Tunnel X-Ray Cutaway & Animated Subway Trains
  const showSubwayXray =
    !pmClean &&
    (interaction.overlay === 'traffic' ||
      interaction.activeTool === 'civ_subway' ||
      interaction.activeTool === 'civ_metro');
  if (showSubwayXray) {
    ctx.save();
    ctx.lineCap = 'round';
    const sb0 = unrotateTileIndex(bounds.minRx, bounds.minRy, activeRenderRot);
    const sb1 = unrotateTileIndex(bounds.maxRx, bounds.minRy, activeRenderRot);
    const sb2 = unrotateTileIndex(bounds.minRx, bounds.maxRy, activeRenderRot);
    const sb3 = unrotateTileIndex(bounds.maxRx, bounds.maxRy, activeRenderRot);
    const txMin = clamp(Math.min(sb0.tx, sb1.tx, sb2.tx, sb3.tx), 0, MAP_SIZE - 1);
    const txMax = clamp(Math.max(sb0.tx, sb1.tx, sb2.tx, sb3.tx), 0, MAP_SIZE - 1);
    const tyMin = clamp(Math.min(sb0.ty, sb1.ty, sb2.ty, sb3.ty), 0, MAP_SIZE - 1);
    const tyMax = clamp(Math.max(sb0.ty, sb1.ty, sb2.ty, sb3.ty), 0, MAP_SIZE - 1);
    for (let ty = tyMin; ty <= tyMax; ty++) {
      for (let tx = txMin; tx <= txMax; tx++) {
        const t = state.tiles[ty][tx];
        const isHub = hasSubwayStation(t);
        if (!t.subwayTunnel && !isHub) continue;
        const p = tileToScreenElevated(tx, ty, t.elevation, cam, vw, vh);
        const mx = p.x;
        const my = p.y + (TILE_H * z) / 2;
        const cg = getSubwayCurveGeom(t);
        if (cg) {
          const toScr = (lx: number, lz: number): { x: number; y: number } => {
            const sp = tileToScreenElevated(
              tx + lx - 0.5,
              ty + lz - 0.5,
              subwayElevationAt(state.tiles, tx + lx, ty + lz),
              cam,
              vw,
              vh
            );
            return { x: sp.x, y: sp.y + (TILE_H * z) / 2 };
          };
          const p0 = toScr(cg.inPt[0], cg.inPt[1]);
          const pc = toScr(cg.ctrlPt[0], cg.ctrlPt[1]);
          const p1 = toScr(cg.outPt[0], cg.outPt[1]);
          ctx.strokeStyle = 'rgba(6, 182, 212, 0.36)';
          ctx.lineWidth = 6.2 * z;
          ctx.beginPath();
          ctx.moveTo(p0.x, p0.y);
          ctx.quadraticCurveTo(pc.x, pc.y, p1.x, p1.y);
          ctx.stroke();
          ctx.strokeStyle = '#22d3ee';
          ctx.lineWidth = 2.0 * z;
          ctx.beginPath();
          ctx.moveTo(p0.x, p0.y);
          ctx.quadraticCurveTo(pc.x, pc.y, p1.x, p1.y);
          ctx.stroke();
        } else {
          const right = state.tiles[ty]?.[tx + 1];
          if (right && (right.subwayTunnel || hasSubwayStation(right)) && !getSubwayCurveGeom(right)) {
            const rp = tileToScreenElevated(tx + 1, ty, right.elevation, cam, vw, vh);
            ctx.strokeStyle = 'rgba(6, 182, 212, 0.36)';
            ctx.lineWidth = 6.2 * z;
            ctx.beginPath();
            ctx.moveTo(mx, my);
            ctx.lineTo(rp.x, rp.y + (TILE_H * z) / 2);
            ctx.stroke();
            ctx.strokeStyle = '#22d3ee';
            ctx.lineWidth = 2.0 * z;
            ctx.beginPath();
            ctx.moveTo(mx, my);
            ctx.lineTo(rp.x, rp.y + (TILE_H * z) / 2);
            ctx.stroke();
          }
          const down = state.tiles[ty + 1]?.[tx];
          if (down && (down.subwayTunnel || hasSubwayStation(down)) && !getSubwayCurveGeom(down)) {
            const dp = tileToScreenElevated(tx, ty + 1, down.elevation, cam, vw, vh);
            ctx.strokeStyle = 'rgba(6, 182, 212, 0.36)';
            ctx.lineWidth = 6.2 * z;
            ctx.beginPath();
            ctx.moveTo(mx, my);
            ctx.lineTo(dp.x, dp.y + (TILE_H * z) / 2);
            ctx.stroke();
            ctx.strokeStyle = '#22d3ee';
            ctx.lineWidth = 2.0 * z;
            ctx.beginPath();
            ctx.moveTo(mx, my);
            ctx.lineTo(dp.x, dp.y + (TILE_H * z) / 2);
            ctx.stroke();
          }
        }
        const sde = t.subwayDiagEdges ?? 0;
        if (sde & 1) {
          const ne = state.tiles[ty - 1]?.[tx + 1];
          if (ne && (ne.subwayTunnel || hasSubwayStation(ne)) && (!cg || !getSubwayCurveGeom(ne))) {
            const np = tileToScreenElevated(tx + 1, ty - 1, ne.elevation, cam, vw, vh);
            ctx.strokeStyle = 'rgba(6, 182, 212, 0.36)';
            ctx.lineWidth = 6.2 * z;
            ctx.beginPath();
            ctx.moveTo(mx, my);
            ctx.lineTo(np.x, np.y + (TILE_H * z) / 2);
            ctx.stroke();
            ctx.strokeStyle = '#22d3ee';
            ctx.lineWidth = 2.0 * z;
            ctx.beginPath();
            ctx.moveTo(mx, my);
            ctx.lineTo(np.x, np.y + (TILE_H * z) / 2);
            ctx.stroke();
          }
        }
        if (sde & 2) {
          const se = state.tiles[ty + 1]?.[tx + 1];
          if (se && (se.subwayTunnel || hasSubwayStation(se)) && (!cg || !getSubwayCurveGeom(se))) {
            const sp = tileToScreenElevated(tx + 1, ty + 1, se.elevation, cam, vw, vh);
            ctx.strokeStyle = 'rgba(6, 182, 212, 0.36)';
            ctx.lineWidth = 6.2 * z;
            ctx.beginPath();
            ctx.moveTo(mx, my);
            ctx.lineTo(sp.x, sp.y + (TILE_H * z) / 2);
            ctx.stroke();
            ctx.strokeStyle = '#22d3ee';
            ctx.lineWidth = 2.0 * z;
            ctx.beginPath();
            ctx.moveTo(mx, my);
            ctx.lineTo(sp.x, sp.y + (TILE_H * z) / 2);
            ctx.stroke();
          }
        }

        // Hub dot or isolated tunnel marker
        ctx.fillStyle = isHub ? '#cffafe' : 'rgba(34, 211, 238, 0.8)';
        ctx.beginPath();
        ctx.arc(mx, my, (isHub ? 4.4 : 2.1) * z, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    if (state.transitLines.length > 0) {
      ctx.setLineDash([6 * z, 5 * z]);
      ctx.lineDashOffset = -interaction.timeSec * 24 * z;
      for (const line of state.transitLines) {
        if (line.mode !== 'metro') continue;
        if (!line.path || line.path.length < 2) {
          const t1 = state.tiles[line.from.y]?.[line.from.x];
          const t2 = state.tiles[line.to.y]?.[line.to.x];
          const p1 = tileToScreenElevated(line.from.x, line.from.y, t1?.elevation ?? 1, cam, vw, vh);
          const p2 = tileToScreenElevated(line.to.x, line.to.y, t2?.elevation ?? 1, cam, vw, vh);
          ctx.strokeStyle = 'rgba(34, 211, 238, 0.85)';
          ctx.lineWidth = 2.4 * z;
          ctx.beginPath();
          ctx.moveTo(p1.x, p1.y + (TILE_H * z) / 2);
          ctx.lineTo(p2.x, p2.y + (TILE_H * z) / 2);
          ctx.stroke();
        }
      }
      ctx.setLineDash([]);

      // Animate glowing 3-car underground Subway Trains along each metro line!
      state.transitLines.forEach((line, lIdx) => {
        if (line.mode !== 'metro') return;
        const rawPts = line.path && line.path.length >= 2 ? line.path : [line.from, line.to];
        const { pts: smoothPts } = expandSubwayPathPoints(state.tiles, rawPts, 6);
        const pts =
          smoothPts.length >= 2
            ? smoothPts
            : rawPts.map((pt) => ({ x: pt.x, y: pt.y, elev: state.tiles[pt.y]?.[pt.x]?.elevation ?? 1 }));
        const raw = ((interaction.timeSec * 0.22 + lIdx * 0.37) % 1 + 1) % 1;
        const tri = raw < 0.5 ? raw * 2 : (1 - raw) * 2;
        const samplePt = (uPos: number): { sx: number; sy: number } => {
          const scaled = uPos * (pts.length - 1);
          const i0 = clamp(Math.floor(scaled), 0, pts.length - 2);
          const frac = scaled - i0;
          const a = pts[i0];
          const b = pts[i0 + 1];
          const px = a.x + (b.x - a.x) * frac;
          const py = a.y + (b.y - a.y) * frac;
          const el = a.elev + (b.elev - a.elev) * frac;
          const sp = tileToScreenElevated(px, py, el, cam, vw, vh);
          return {
            sx: sp.x,
            sy: sp.y + (TILE_H * z) / 2,
          };
        };
        const dirSign = raw < 0.5 ? 1 : -1;
        for (let car = 0; car < 3; car++) {
          const cPos = clamp(tri - dirSign * car * (0.35 / Math.max(1, rawPts.length - 1)), 0, 1);
          const pos = samplePt(cPos);
          ctx.fillStyle = car === 0 ? '#fef08a' : '#e0f2fe';
          ctx.beginPath();
          ctx.arc(pos.sx, pos.sy, 2.8 * z, 0, Math.PI * 2);
          ctx.fill();
          ctx.strokeStyle = '#0891b2';
          ctx.lineWidth = 1.0 * z;
          ctx.stroke();
        }
      });
    }
    ctx.restore();
  }

  // Highlight active Rail Lines in Traffic Overlay or Rail / Train Station mode
  if (
    !pmClean &&
    state.transitLines.length > 0 &&
    (interaction.overlay === 'traffic' ||
      interaction.activeTool === 'civ_rail' ||
      interaction.activeTool === 'civ_train_station' ||
      interaction.activeTool === 'civ_viaduct_station')
  ) {
    ctx.save();
    ctx.setLineDash([7 * z, 5 * z]);
    ctx.lineDashOffset = -interaction.timeSec * 22 * z;
    ctx.strokeStyle = 'rgba(250, 204, 21, 0.85)';
    ctx.lineWidth = 2.2 * z;
    for (const line of state.transitLines) {
      if (line.mode !== 'rail') continue;
      const pts = line.path && line.path.length >= 2 ? line.path : [line.from, line.to];
      ctx.beginPath();
      pts.forEach((pt, idx) => {
        const elev = state.tiles[pt.y]?.[pt.x]?.elevation ?? 1;
        const sp = tileToScreenElevated(pt.x, pt.y, elev, cam, vw, vh);
        if (idx === 0) ctx.moveTo(sp.x, sp.y + (TILE_H * z) / 2);
        else ctx.lineTo(sp.x, sp.y + (TILE_H * z) / 2);
      });
      ctx.stroke();
    }
    ctx.setLineDash([]);
    ctx.restore();
  }


  // Named District Centroid Map Labels in Zones / District Paint Mode
  if (
    !pmClean &&
    state.districts.length > 0 &&
    (interaction.overlay === 'zoning' ||
      interaction.activeTool === 'paint_district' ||
      interaction.activeTool === 'erase_district')
  ) {
    const summaries = computeDistrictSummaries(state);
    ctx.save();
    ctx.font = `700 ${Math.round(clamp(11 * z, 10, 14))}px Inter, sans-serif`;
    ctx.textAlign = 'center';
    for (const { district, centroid } of summaries) {
      if (!centroid) continue;
      const ct = state.tiles[centroid.y]?.[centroid.x];
      const p = tileToScreenElevated(centroid.x, centroid.y, ct?.elevation ?? 1, cam, vw, vh);
      const specBadge = DISTRICT_SPEC_DEFS[district.specialization].badge;
      const label = `${district.name} · ${specBadge}`;
      const tw = ctx.measureText(label).width + 14;
      const bx = p.x - tw / 2;
      const by = p.y - 18 * z;
      if (bx + tw < 0 || bx > vw || by + 22 < 0 || by > vh) continue;
      ctx.fillStyle = 'rgba(9, 13, 22, 0.88)';
      ctx.strokeStyle = district.color;
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.roundRect(bx, by, tw, 20, 6);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#f8fafc';
      ctx.fillText(label, p.x, by + 13.5);
    }
    ctx.restore();
  }

  // Draw Chosen Civ Rally Banner Flag (on top of ground)
  if (!pmClean && chosen.rallyPoint) {
    const rp = chosen.rallyPoint;
    const rt = state.tiles[rp.y]?.[rp.x];
    if (rt) {
      const p = tileToScreenElevated(rp.x, rp.y, rt.elevation, cam, vw, vh);
      const cy = p.y + (TILE_H * z) / 2;
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 2 * z;
      ctx.beginPath();
      ctx.moveTo(p.x, cy);
      ctx.lineTo(p.x, cy - 26 * z);
      ctx.stroke();
      const wave = Math.sin(interaction.timeSec * 6) * 2 * z;
      ctx.fillStyle = chosen.color;
      ctx.beginPath();
      ctx.moveTo(p.x, cy - 26 * z);
      ctx.lineTo(p.x + 15 * z, cy - 22 * z + wave);
      ctx.lineTo(p.x, cy - 17 * z);
      ctx.closePath();
      ctx.fill();
    }
  }


  // Atmospheric Ambient Bird Flocks gliding smoothly across world (2D mode only; 3D has its own birds)
  if (!pmClean && !interaction.draw3D) {
    ctx.strokeStyle = nightFactor > 0.5 ? 'rgba(226, 232, 240, 0.35)' : 'rgba(248, 250, 252, 0.8)';
    ctx.lineWidth = 1.4;
    for (let i = 0; i < 4; i++) {
      const fx = ((interaction.timeSec * (18 + i * 5) + i * 240) % (vw + 160)) - 80;
      const fy = 70 + i * 95 + Math.sin(interaction.timeSec + i) * 18;
      for (let b = 0; b < 3; b++) {
        const bx = fx - b * 14;
        const by = fy + Math.abs(b - 1) * 7;
        const wing = Math.sin(interaction.timeSec * 8 + b) * 3;
        ctx.beginPath();
        ctx.moveTo(bx - 5, by - wing);
        ctx.lineTo(bx, by);
        ctx.lineTo(bx + 5, by - wing);
        ctx.stroke();
      }
    }
  }

  // Visual Effects (Lightning, Meteors, Shockwaves, Faith Motes, Steam, Fire Breath)
  if (!pmClean) for (const fx of state.effects) {
    // Arrows, impacts and combat sparks are real 3D objects now (render3d/fx); the flat versions below are only for
    // the zoomed-out view, where the 3D layers draw nothing.
    if (drawnBy3D(fx, z, Boolean(interaction.draw3D))) continue;
    if (!hasStarted(fx)) continue; // waiting for its shell (a siege shockwave): not there yet
    const alpha = clamp(fx.timer / fx.maxTimer, 0, 1);
    const elev = state.tiles[clamp(Math.floor(fx.y), 0, MAP_SIZE - 1)]?.[clamp(Math.floor(fx.x), 0, MAP_SIZE - 1)]?.elevation ?? 1;
    const p1 = tileToScreenElevated(fx.x - 0.5, fx.y - 0.5, elev, cam, vw, vh);
    const y1 = p1.y + (TILE_H * z) / 2;

    const worldFx3D = drawnWorldFxBy3D(fx, z, Boolean(interaction.draw3D));

    if (fx.type === 'lightning' && fx.x2 !== undefined && fx.y2 !== undefined) {
      if (worldFx3D) continue;
      const p2 = tileToScreenElevated(fx.x2 - 0.5, fx.y2 - 0.5, elev, cam, vw, vh);
      const y2 = p2.y + (TILE_H * z) / 2 - 22 * z;
      ctx.strokeStyle = fx.color ?? `rgba(186, 230, 253, ${alpha})`;
      ctx.lineWidth = 3 * z * alpha + 1;
      ctx.beginPath();
      ctx.moveTo(p1.x, y1);
      ctx.lineTo((p1.x + p2.x) / 2 + 8 * z, (y1 + y2) / 2);
      ctx.lineTo(p2.x, y2);
      ctx.stroke();
    } else if (fx.type === 'meteor' && fx.x2 !== undefined && fx.y2 !== undefined) {
      if (!worldFx3D) {
        const tProg = 1 - alpha;
        const skyP = tileToScreenElevated(fx.x2, fx.y2, 6, cam, vw, vh);
        const mx = skyP.x + (p1.x - skyP.x) * tProg;
        const my = skyP.y + (y1 - skyP.y) * tProg;
        ctx.strokeStyle = `rgba(251, 146, 60, ${alpha})`;
        ctx.lineWidth = 7 * z;
        ctx.beginPath();
        ctx.moveTo(skyP.x, skyP.y);
        ctx.lineTo(mx, my);
        ctx.stroke();
        ctx.fillStyle = '#fef08a';
        ctx.beginPath();
        ctx.arc(mx, my, 8 * z, 0, Math.PI * 2);
        ctx.fill();
      }
      if (fx.label) {
        ctx.save();
        ctx.globalAlpha = alpha;
        ctx.font = `700 ${Math.round(12 * clamp(z, 0.85, 1.4))}px Inter, sans-serif`;
        ctx.textAlign = 'center';
        const ly = y1 - 36 * z - (1 - alpha) * 18 * z;
        ctx.strokeStyle = 'rgba(6, 11, 22, 0.88)';
        ctx.lineWidth = 3;
        ctx.strokeText(fx.label, p1.x, ly);
        ctx.fillStyle = fx.color ?? '#fb923c';
        ctx.fillText(fx.label, p1.x, ly);
        ctx.restore();
      }
    } else if (fx.type === 'shockwave' || fx.type === 'banner_pulse') {
      const r = (1 - alpha) * 44 * z + 8 * z;
      ctx.save();
      ctx.globalAlpha = alpha;
      if (!worldFx3D) {
        ctx.strokeStyle = fx.color ?? '#fde047';
        ctx.lineWidth = 2.5 * z;
        ctx.beginPath();
        ctx.ellipse(p1.x, y1, r, r * 0.52, 0, 0, Math.PI * 2);
        ctx.stroke();
      }
      if (fx.label) {
        ctx.font = `700 ${Math.round(12 * clamp(z, 0.85, 1.4))}px Inter, sans-serif`;
        ctx.textAlign = 'center';
        const ly = y1 - 36 * z - (1 - alpha) * 18 * z;
        ctx.strokeStyle = 'rgba(6, 11, 22, 0.88)';
        ctx.lineWidth = 3;
        ctx.strokeText(fx.label, p1.x, ly);
        ctx.fillStyle = fx.color ?? '#fde047';
        ctx.fillText(fx.label, p1.x, ly);
      }
      ctx.restore();
    } else if (fx.type === 'faith_mote' || fx.type === 'spark') {
      const rise = (1 - alpha) * 28 * z;
      ctx.save();
      ctx.globalAlpha = alpha;
      if (!worldFx3D) {
        ctx.fillStyle = fx.color ?? '#fde047';
        ctx.beginPath();
        ctx.arc(p1.x, y1 - 12 * z - rise, 3.2 * z, 0, Math.PI * 2);
        ctx.fill();
      }
      if (fx.label) {
        ctx.font = `700 ${Math.round(11 * clamp(z, 0.85, 1.3))}px Inter, sans-serif`;
        ctx.textAlign = 'center';
        const ly = y1 - 20 * z - rise;
        ctx.strokeStyle = 'rgba(6, 11, 22, 0.88)';
        ctx.lineWidth = 2.5;
        ctx.strokeText(fx.label, p1.x, ly);
        ctx.fillText(fx.label, p1.x, ly);
      }
      ctx.restore();
    } else if (fx.type === 'steam') {
      const rise = (1 - alpha) * 24 * z;
      ctx.fillStyle = `rgba(226, 232, 240, ${alpha * 0.65})`;
      ctx.beginPath();
      ctx.arc(p1.x, y1 - 10 * z - rise, (5 + (1 - alpha) * 7) * z, 0, Math.PI * 2);
      ctx.fill();
    } else if (fx.type === 'fire_breath' && fx.x2 !== undefined && fx.y2 !== undefined) {
      const p2 = tileToScreenElevated(fx.x2 - 0.5, fx.y2 - 0.5, elev, cam, vw, vh);
      ctx.strokeStyle = `rgba(249, 115, 22, ${alpha})`;
      ctx.lineWidth = 6 * z;
      ctx.beginPath();
      ctx.moveTo(p1.x, y1 - 20 * z);
      ctx.lineTo(p2.x, p2.y + (TILE_H * z) / 2);
      ctx.stroke();
    } else if (fx.type === 'projectile' && fx.x2 !== undefined && fx.y2 !== undefined) {
      const elev2 =
        state.tiles[clamp(Math.floor(fx.y2), 0, MAP_SIZE - 1)]?.[clamp(Math.floor(fx.x2), 0, MAP_SIZE - 1)]?.elevation ??
        elev;
      const p2 = tileToScreenElevated(fx.x2 - 0.5, fx.y2 - 0.5, elev2, cam, vw, vh);
      const y2 = p2.y + (TILE_H * z) / 2 - 4 * z;
      // the last part of a shot's life is its landing, drawn in 3D only: here the streak flies, then is gone
      if (1 - alpha >= flightEnd(fx)) continue;
      const tProg = flightProgressAt(fx, 1 - alpha);
      const arc = Math.sin(tProg * Math.PI) * 20 * z;
      const px = p1.x + (p2.x - p1.x) * tProg;
      const py = y1 - 6 * z + (y2 - (y1 - 6 * z)) * tProg - arc;
      const prevProg = Math.max(0, tProg - 0.18);
      const prevArc = Math.sin(prevProg * Math.PI) * 20 * z;
      const px0 = p1.x + (p2.x - p1.x) * prevProg;
      const py0 = y1 - 6 * z + (y2 - (y1 - 6 * z)) * prevProg - prevArc;

      ctx.strokeStyle = fx.color ?? '#fde047';
      ctx.lineWidth = 2.2 * z;
      ctx.beginPath();
      ctx.moveTo(px0, py0);
      ctx.lineTo(px, py);
      ctx.stroke();
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.arc(px, py, 2.5 * z, 0, Math.PI * 2);
      ctx.fill();
    } else if (fx.type === 'fireworks') {
      const burstColors = ['#fde047', '#38bdf8', '#f43f5e', '#a855f7', '#4ade80'];
      for (let b = 0; b < 3; b++) {
        const localPhase = ((1 - alpha) * 2.4 + b * 0.33) % 1;
        const burstAlpha = Math.max(0, 1 - localPhase);
        const rad = (6 + localPhase * 26) * z;
        const bx = p1.x + (b - 1) * 14 * z;
        const by = y1 - (34 + (b % 2) * 12) * z;
        const col = burstColors[(fx.id + b) % burstColors.length];
        ctx.save();
        ctx.globalAlpha = burstAlpha;
        ctx.fillStyle = col;
        ctx.strokeStyle = col;
        ctx.lineWidth = Math.max(1.0, 1.4 * z);
        for (let r = 0; r < 10; r++) {
          const ang = (r / 10) * Math.PI * 2 + b * 0.4;
          const rx = bx + Math.cos(ang) * rad;
          const ry = by + Math.sin(ang) * rad * 0.72 + localPhase * localPhase * 6 * z;
          ctx.beginPath();
          ctx.moveTo(bx + Math.cos(ang) * rad * 0.45, by + Math.sin(ang) * rad * 0.32);
          ctx.lineTo(rx, ry);
          ctx.stroke();
          ctx.beginPath();
          ctx.arc(rx, ry, 1.6 * z, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.restore();
      }
      if (fx.label) {
        ctx.save();
        ctx.globalAlpha = Math.min(1, alpha * 1.4);
        ctx.font = `700 ${Math.round(12 * clamp(z, 0.85, 1.3))}px Inter, sans-serif`;
        ctx.textAlign = 'center';
        ctx.strokeStyle = 'rgba(6, 11, 22, 0.9)';
        ctx.lineWidth = 3;
        ctx.strokeText(`🎆 ${fx.label}`, p1.x, y1 - 54 * z);
        ctx.fillStyle = '#fef08a';
        ctx.fillText(`🎆 ${fx.label}`, p1.x, y1 - 54 * z);
        ctx.restore();
      }
    }
  }

  // Drifting Weather Cells (Rain Clouds, Tornados — solar_blessing uses transient miracleHighlights)
  if (!pmClean) for (const w of state.weather) {
    const sc = tileToScreenElevated(w.x - 0.5, w.y - 0.5, 4, cam, vw, vh);
    const cy = sc.y - 16 * z;
    if (w.type === 'rain' || w.type === 'storm') {
      if (interaction.draw3D) continue;
      const rx = w.radius * 18 * z;
      ctx.fillStyle = w.type === 'storm' ? 'rgba(51, 65, 85, 0.72)' : 'rgba(203, 213, 225, 0.66)';
      ctx.beginPath();
      ctx.ellipse(sc.x, cy, rx, rx * 0.42, 0, 0, Math.PI * 2);
      ctx.ellipse(sc.x - rx * 0.4, cy + 4 * z, rx * 0.65, rx * 0.35, 0, 0, Math.PI * 2);
      ctx.ellipse(sc.x + rx * 0.45, cy + 4 * z, rx * 0.65, rx * 0.35, 0, 0, Math.PI * 2);
      ctx.fill();

      // Diagonal falling rain streaks
      ctx.strokeStyle = 'rgba(125, 211, 252, 0.65)';
      ctx.lineWidth = 1.3;
      for (let i = -3; i <= 3; i++) {
        const dropOffset = ((interaction.timeSec * 90 + i * 19) % 34) * z;
        const dx = sc.x + i * 11 * z;
        const dy = cy + 6 * z + dropOffset;
        ctx.beginPath();
        ctx.moveTo(dx, dy);
        ctx.lineTo(dx - 4 * z, dy + 10 * z);
        ctx.stroke();
      }
    } else if (w.type === 'tornado' && !drawnTornadoBy3D(z, Boolean(interaction.draw3D))) {
      const spin = Math.sin(interaction.timeSec * 15) * 6 * z;
      ctx.strokeStyle = 'rgba(226, 232, 240, 0.78)';
      for (let i = 0; i < 6; i++) {
        const yOff = i * 9 * z;
        const rad = (5 + i * 3.5) * z;
        ctx.lineWidth = (2.2 + i * 0.4) * z;
        ctx.beginPath();
        ctx.ellipse(sc.x + spin * (1 - i * 0.14), cy + 36 * z - yOff, rad, rad * 0.4, 0, 0, Math.PI * 2);
        ctx.stroke();
      }
    }
  }


  // Route Query Overlay (Commute, Retail, Freight & Transit Arcs)
  if (!pmClean && interaction.routeQueryActive) {
    const queryCoord = interaction.selectedTile ?? interaction.hoverTile ?? interaction.routeKeptLot;
    if (queryCoord) {
      drawRouteQueryOverlay(ctx, state, cam, vw, vh, queryCoord, interaction.timeSec, interaction.routeQueryView);
    }
  }

  // Tactical Squad Order Waypoints & Box-Select Marquee
  if (!pmClean && interaction.selectedUnitIds && interaction.selectedUnitIds.size > 0) {
    ctx.save();
    ctx.setLineDash([5 * z, 4 * z]);
    ctx.lineDashOffset = -interaction.timeSec * 20 * z;
    for (const u of state.units) {
      if (u.hp <= 0 || !interaction.selectedUnitIds.has(u.id) || !u.orderType) continue;
      const uElev = state.tiles[clamp(Math.floor(u.y), 0, MAP_SIZE - 1)]?.[clamp(Math.floor(u.x), 0, MAP_SIZE - 1)]?.elevation ?? 1;
      const p0 = tileToScreenElevated(u.x - 0.5, u.y - 0.5, uElev, cam, vw, vh);
      const y0 = p0.y + (TILE_H * z) / 2;
      if (u.orderType === 'hold') {
        ctx.setLineDash([]);
        ctx.strokeStyle = 'rgba(250, 204, 21, 0.85)';
        ctx.lineWidth = Math.max(1.2, 1.6 * z);
        ctx.beginPath();
        ctx.ellipse(p0.x, y0 + 1.5 * z, 9.2 * z, 4.4 * z, 0, 0, Math.PI * 2);
        ctx.stroke();
        ctx.setLineDash([5 * z, 4 * z]);
        continue;
      }
      let tx = u.orderX ?? u.tx;
      let ty = u.orderY ?? u.ty;
      if (u.orderType === 'attack_unit' && u.orderTargetId !== undefined) {
        const tgt = state.units.find((o) => o.id === u.orderTargetId && o.hp > 0);
        if (tgt) {
          tx = tgt.x;
          ty = tgt.y;
        }
      }
      const tElev = state.tiles[clamp(Math.floor(ty), 0, MAP_SIZE - 1)]?.[clamp(Math.floor(tx), 0, MAP_SIZE - 1)]?.elevation ?? 1;
      const p1 = tileToScreenElevated(tx - 0.5, ty - 0.5, tElev, cam, vw, vh);
      const y1 = p1.y + (TILE_H * z) / 2;
      const col = u.orderType === 'move' ? 'rgba(74, 222, 128, 0.78)' : 'rgba(248, 113, 113, 0.85)';
      ctx.strokeStyle = col;
      ctx.lineWidth = Math.max(1.1, 1.5 * z);
      ctx.beginPath();
      ctx.moveTo(p0.x, y0);
      ctx.lineTo(p1.x, y1);
      ctx.stroke();
      ctx.fillStyle = u.orderType === 'move' ? '#4ade80' : '#f87171';
      ctx.beginPath();
      ctx.arc(p1.x, y1, 2.4 * z, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.setLineDash([]);
    ctx.restore();
  }

  if (!pmClean && interaction.selectionScreenRect) {
    const { x0, y0, x1, y1 } = interaction.selectionScreenRect;
    const rx = Math.min(x0, x1);
    const ry = Math.min(y0, y1);
    const rw = Math.abs(x1 - x0);
    const rh = Math.abs(y1 - y0);
    if (rw >= 3 || rh >= 3) {
      ctx.save();
      ctx.fillStyle = 'rgba(74, 222, 128, 0.14)';
      ctx.strokeStyle = '#4ade80';
      ctx.lineWidth = 1.6;
      ctx.fillRect(rx, ry, rw, rh);
      ctx.strokeRect(rx, ry, rw, rh);
      ctx.restore();
    }
  }

  // Floating Cursor Cost / Bed / Job Tooltip Card near Hovered Tile
  if (
    !interaction.photoModeClean &&
    !interaction.lineBuilder &&
    interaction.hoverTile &&
    interaction.activeTool !== 'inspect' &&
    interaction.activeTool !== 'pan' &&
    !interaction.selectionScreenRect
  ) {
    const ht = state.tiles[interaction.hoverTile.y]?.[interaction.hoverTile.x];
    if (ht) {
      let hoverElev = ht.elevation;
      if (interaction.overlayCornerProvider) {
        const hc = interaction.overlayCornerProvider(state.tiles, ht.x, ht.y, activeRenderRot);
        hoverElev = (hc.hN + hc.hE + hc.hS + hc.hW) / 4;
      }
      const hp = tileToScreenElevated(ht.x, ht.y, hoverElev, cam, vw, vh);
      const selCount = interaction.selectedUnitIds?.size ?? 0;
      const toolShort = TOOL_DEFS[interaction.activeTool].shortLabel;
      const previewLabelText = previewDetails?.label ?? interaction.previewLabel;
      const rotSuffix =
        isRotatableBuildingTool(interaction.activeTool) && previewDetails !== null
          ? ` · ${decRot * 90}° (R)`
          : '';
      const line1 =
        interaction.activeTool === 'command_units'
          ? selCount > 0
            ? `${selCount} squad unit(s) · Right-click target`
            : 'Drag box to select regiments'
          : previewLabelText
            ? `${toolShort} · ${previewLabelText}${rotSuffix}`
            : `${toolShort}${rotSuffix}`;

      const statParts: string[] = [];
      if (previewDetails && interaction.activeTool !== 'command_units') {
        if (previewDetails.totalFaith > 0) statParts.push(`⚡${previewDetails.totalFaith}`);
        if (previewDetails.woodCost > 0) statParts.push(`🪵${previewDetails.woodCost}`);
        if (previewDetails.stoneCost > 0) statParts.push(`🪨${previewDetails.stoneCost}`);
        if (previewDetails.goldCost > 0) statParts.push(`🪙${previewDetails.goldCost}`);
        if (previewDetails.housingDelta !== 0) {
          statParts.push(`🏠${previewDetails.housingDelta > 0 ? '+' : ''}${previewDetails.housingDelta}`);
        }
        if (previewDetails.jobsDelta !== 0) {
          statParts.push(`💼${previewDetails.jobsDelta > 0 ? '+' : ''}${previewDetails.jobsDelta}`);
        }
      }
      const line2 = statParts.join(' · ');
      const isInvalidPlacement =
        interaction.activeTool !== 'command_units' &&
        previewDetails !== null &&
        previewDetails.validTiles === 0;

      const maxTextW = 292;
      const fitText = (text: string): string => {
        if (!text || ctx.measureText(text).width <= maxTextW) return text;
        let out = text;
        while (out.length > 4 && ctx.measureText(`${out}…`).width > maxTextW) {
          out = out.slice(0, -1);
        }
        return `${out.trimEnd()}…`;
      };
      ctx.save();
      ctx.font = '600 12px Inter, sans-serif';
      const drawLine1 = fitText(line1);
      const w1 = ctx.measureText(drawLine1).width;
      ctx.font = '500 11px Inter, sans-serif';
      const drawLine2 = line2 ? fitText(line2) : '';
      const w2 = drawLine2 ? ctx.measureText(drawLine2).width : 0;
      // A third line for a cost the price does not show, such as losing a ruin's relic
      const drawWarn = interaction.activeTool !== 'command_units' && previewDetails?.warning ? fitText(previewDetails.warning) : '';
      const w3 = drawWarn ? ctx.measureText(drawWarn).width : 0;
      const padX = 10;
      const tw = Math.max(w1, w2, w3) + padX * 2;
      const warnH = drawWarn ? 16 : 0;
      const boxH = (drawLine2 ? 38 : 22) + warnH;
      const bx = clamp(hp.x - tw / 2, 8, vw - tw - 8);
      const by = clamp(hp.y - (drawLine2 ? 44 : 28) - warnH, 8, vh - boxH - 8);
      ctx.fillStyle = isInvalidPlacement ? 'rgba(69, 10, 10, 0.92)' : 'rgba(9, 13, 22, 0.92)';
      ctx.strokeStyle = isInvalidPlacement ? '#ef4444' : '#fbbf24';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.roundRect(bx, by, tw, boxH, 6);
      ctx.fill();
      ctx.stroke();
      ctx.textAlign = 'left';
      ctx.font = '600 12px Inter, sans-serif';
      ctx.fillStyle = isInvalidPlacement ? '#fecaca' : '#fef08a';
      ctx.fillText(drawLine1, bx + padX, by + 15);
      if (drawLine2) {
        ctx.font = '500 11px Inter, sans-serif';
        ctx.fillStyle = isInvalidPlacement ? '#fca5a5' : '#cbd5e1';
        ctx.fillText(drawLine2, bx + padX, by + 31);
      }
      if (drawWarn) {
        ctx.font = '600 11px Inter, sans-serif';
        ctx.fillStyle = '#fdba74';
        ctx.fillText(drawWarn, bx + padX, by + boxH - 7);
      }
      ctx.restore();
    }
  }
  if (interaction.lineBuilder) {
    drawLineBuilderOverlay(ctx, state, cam, vw, vh, interaction.lineBuilder, interaction.timeSec, false);
  }
}

function drawLineBuilderOverlay(
  ctx: CanvasRenderingContext2D,
  state: WorldState,
  cam: CameraState,
  vw: number,
  vh: number,
  lb: LineBuilderOverlayState,
  timeSec: number,
  isUnderground: boolean
): void {
  const z = cam.zoom;
  const hh = (TILE_H * z) / 2;
  const depthY = isUnderground && lb.mode === 'metro' ? 54 * z : 0;
  const toScreen = (c: Coord): { x: number; y: number } => {
    const elev = state.tiles[c.y]?.[c.x]?.elevation ?? 1;
    const sp = tileToScreenElevated(c.x, c.y, elev, cam, vw, vh);
    return { x: sp.x, y: sp.y + hh + depthY };
  };
  const pulse = 0.5 + 0.5 * Math.sin(timeSec * 5.2);

  ctx.save();
  // 1. Highlight all valid clickable stations for this mode with pulsing halos
  for (const st of lb.candidateStations) {
    const sp = toScreen(st);
    if (sp.x < -40 || sp.x > vw + 40 || sp.y < -40 || sp.y > vh + 40) continue;
    const isHovered = lb.hoverStation && lb.hoverStation.x === st.x && lb.hoverStation.y === st.y;
    const r = Math.max(6, (isHovered ? 12 : 8.5 + pulse * 2.2) * z);
    ctx.beginPath();
    ctx.arc(sp.x, sp.y, r, 0, Math.PI * 2);
    ctx.fillStyle = isHovered ? 'rgba(250, 204, 21, 0.35)' : 'rgba(56, 189, 248, 0.16)';
    ctx.fill();
    ctx.strokeStyle = isHovered ? '#fde047' : 'rgba(125, 211, 252, 0.85)';
    ctx.lineWidth = isHovered ? 2.4 : 1.5;
    ctx.stroke();
  }

  // 2. Draw routed preview ribbon for connected legs (curved & diagonal subways expanded cleanly!)
  const strokePath = (pts: ReadonlyArray<{ x: number; y: number }>, col: string, dashed = false) => {
    if (pts.length < 2) return;
    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    if (dashed) ctx.setLineDash([7, 6]);
    ctx.strokeStyle = 'rgba(8, 13, 22, 0.85)';
    ctx.lineWidth = Math.max(4.5, 8.2 * z);
    ctx.beginPath();
    for (let i = 0; i < pts.length; i++) {
      if (i === 0) ctx.moveTo(pts[i].x, pts[i].y);
      else ctx.lineTo(pts[i].x, pts[i].y);
    }
    ctx.stroke();
    ctx.strokeStyle = col;
    ctx.lineWidth = Math.max(2.6, 5.0 * z);
    ctx.stroke();
    ctx.restore();
  };

  const seq = lb.loop && lb.stops.length >= 2 ? [...lb.stops, lb.stops[0]] : lb.stops;
  for (let i = 0; i < seq.length - 1; i++) {
    const leg = lb.legPaths[i];
    const isArmedLeg = lb.insertAt === i + 1;
    const isHoverLeg = lb.hoverLegIndex === i;
    if (leg && leg.length >= 2) {
      const screenPts =
        lb.mode === 'metro'
          ? expandSubwayPathPoints(state.tiles, leg, 6).pts.map((pt) => {
              const sp = tileToScreenElevated(pt.x, pt.y, pt.elev, cam, vw, vh);
              return { x: sp.x, y: sp.y + hh + depthY };
            })
          : leg.map((c) => toScreen(c));
      strokePath(screenPts, isArmedLeg ? '#fde047' : isHoverLeg ? '#fef08a' : lb.color, isArmedLeg);
    } else {
      // Disconnected leg: red dashed warning between stops
      strokePath([toScreen(seq[i]), toScreen(seq[i + 1])], isArmedLeg ? '#fde047' : '#f87171', true);
    }
  }

  // 3. Soft dashed preview of the hovered candidate insertion or extension
  if (lb.hoverPreviewPath && lb.hoverPreviewPath.length >= 2) {
    const prevPts =
      lb.mode === 'metro'
        ? expandSubwayPathPoints(state.tiles, lb.hoverPreviewPath, 6).pts.map((pt) => {
            const sp = tileToScreenElevated(pt.x, pt.y, pt.elev, cam, vw, vh);
            return { x: sp.x, y: sp.y + hh + depthY };
          })
        : lb.hoverPreviewPath.map((c) => toScreen(c));
    strokePath(prevPts, lb.color, true);
  } else if (lb.stops.length >= 1 && lb.hoverStation && (!lb.loop || lb.insertAt != null)) {
    const anchorIdx = lb.insertAt != null ? Math.max(0, Math.min(lb.stops.length - 1, lb.insertAt - 1)) : lb.stops.length - 1;
    const anchor = lb.stops[anchorIdx];
    if (anchor.x !== lb.hoverStation.x || anchor.y !== lb.hoverStation.y) {
      strokePath([toScreen(anchor), toScreen(lb.hoverStation)], lb.color, true);
    }
  }

  // 4. Numbered circular stop badges (1, 2, 3, 4...)
  for (let i = 0; i < lb.stops.length; i++) {
    const sp = toScreen(lb.stops[i]);
    const rad = Math.max(8, 10.5 * z);
    ctx.fillStyle = lb.color;
    ctx.strokeStyle = '#f8fafc';
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.arc(sp.x, sp.y, rad, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#ffffff';
    ctx.font = `700 ${Math.max(10, Math.round(11 * z))}px Inter, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(String(i + 1), sp.x, sp.y + 0.5);
  }
  ctx.restore();
}
