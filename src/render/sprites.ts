import { ArchLotContext, drawDistrictThemeAccent } from './architecture/archPrimitives.ts';
import { BuildingStampCache } from './buildingCache.ts';
import { LightingCompositor, computeLightingRig } from './lighting.ts';
import { drawViewportMicroLife } from './microProps.ts';
import {
  computeRoadBitmask8,
  drawBridgeArchetype,
  drawDiagonalRoadRibbon,
  drawElevatedDeckOverlay,
  drawNewTransportStructure,
  drawSpecialRoadDetails,
  drawTunnelPortalFace,
} from './roadGeometry.ts';
import { TerrainMeshCache, drawSlopedTerrainTile, drawStratifiedCliffEdge } from './terrainMesh.ts';
import { drawAtlasGlow, getTextureAtlas } from './textureAtlas.ts';
import { renderUndergroundView, type UndergroundFilters } from './undergroundRenderer.ts';
import { renderCommercialArchitecture } from './architecture/commercialArch.ts';
import { renderIndustrialArchitecture } from './architecture/industrialArch.ts';
import { drawFestivalPlazaOverlay, renderLandmarkFaithDefenseArchitecture } from './architecture/landmarksArch.ts';
import { renderResidentialArchitecture } from './architecture/residentialArch.ts';
import {
  drawBuildingTechAndSignage,
  drawCornerTurret,
  drawFacadeCoursesAndQuoins,
  drawMultiTileLotMicroProps,
  drawStreetWalkwayOrDrive,
  getRoadFacingInfo,
} from './buildingDetails.ts';
import {
  TOOL_DEFS,
  ZONE_META,
  getEffectiveRoadStyle,
  getFixedMultiTileDims,
  getMultiTileSize,
  getRotatedMultiTileDims,
  getStructureServiceRadius,
  getUnitVeterancyRank,
  hasSubwayStation,
  hasWaterConduit,
  isMultiTile,
  isMultiTile2x2,
  isMultiTileFrontCorner,
  isSizableDecreeTool,
  isWaterPipeEra,
} from '../sim/constants.ts';
import { DISTRICT_SPEC_DEFS, computeDistrictSummaries, getDistrictForTile } from '../sim/districts.ts';
import { WorldState } from '../sim/engine.ts';
import { networkGapMap } from '../sim/networkDiagnostics.ts';
import { BUSY_TRAFFIC_LOAD, CONGESTED_TRAFFIC_LOAD, TRAFFIC_ROAD_STRUCTURES } from '../sim/trafficThresholds.ts';
import { isUnitGarrisoned } from '../sim/units.ts';
import {
  CameraRotation,
  CameraState,
  Coord,
  CorridorDragPlan,
  ELEVATION_PX,
  EraId,
  FollowTarget,
  MAP_SIZE,
  OverlayMode,
  Season,
  StructureType,
  SurveyGridMode,
  TILE_H,
  TILE_W,
  Tile,
  ToolId,
  ToolPreviewDetails,
  UnitAgent,
  ViewLayerMode,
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
import { drawRouteQueryOverlay } from './routeQuery.ts';
import {
  computeSurveyGridAlpha,
  drawContinuousTransitAndPedestrians,
  drawRoadCurvesAndSpecialInfra,
  drawUrbanLotApronAndPocketInfill,
  getViewNeighbor,
} from './urbanFabric.ts';
import { tileStyleEra, unitStyleEra } from './styleEra.ts';
import { getUtilityLayer, utilityLayerTint, utilityTintCss } from './utilityOverlay.ts';
import { fmtResidents, forecastText, getServiceOverlayKind, serviceOverlayTint, tintToCss } from './serviceOverlay.ts';
import { forecastServiceStation, getStationLoad, type StationLoad } from '../sim/serviceCapacity.ts';
import type { Civilization } from '../types.ts';

let activeRenderRot: CameraRotation = 0;
let activeVirtualTileLookup: ((x: number, y: number) => Tile | null) | undefined;

const terrainMeshCache = new TerrainMeshCache();
const buildingStampCache = new BuildingStampCache();
const lightingCompositor = new LightingCompositor();

export function getTerrainMeshCache(): TerrainMeshCache {
  return terrainMeshCache;
}

export function getBuildingStampCache(): BuildingStampCache {
  return buildingStampCache;
}

export function resetRenderCaches(): void {
  terrainMeshCache.invalidate();
  buildingStampCache.clear();
}

type PostVeilEmissive =
  | {
      kind: 'vehicle';
      x: number;
      y: number;
      hx: number;
      hy: number;
      z: number;
      scale: number;
      emergency?: 'fire' | 'medic';
      emergencyPhase?: number;
    }
  | {
      kind: 'lamp';
      x: number;
      y: number;
      poleY: number;
      z: number;
      cool?: boolean;
      doubleArm?: boolean;
    }
  | {
      kind: 'neon';
      x: number;
      y: number;
      w: number;
      h: number;
      color: string;
      z: number;
    }
  | {
      kind: 'beacon';
      x: number;
      y: number;
      color: string;
      z: number;
    };

let activeEmissiveQueue: PostVeilEmissive[] | null = null;

export interface RenderInteractionState {
  hoverTile: Coord | null;
  selectedTile: Coord | null;
  previewTiles: Coord[];
  previewCostFaith: number;
  previewLabel: string;
  activeTool: ToolId;
  overlay: OverlayMode;
  timeSec: number;
  gridMode?: SurveyGridMode;
  routeQueryActive?: boolean;
  selectedUnitIds?: ReadonlySet<number>;
  selectionScreenRect?: { x0: number; y0: number; x1: number; y1: number } | null;
  showProblemBadges?: boolean;
  previewDetails?: ToolPreviewDetails | null;
  viewLayer?: ViewLayerMode;
  undergroundFilters?: UndergroundFilters;
  followTarget?: FollowTarget | null;
  photoModeClean?: boolean;
  photoDayTimeOverride?: number | null;
  photoSeasonOverride?: Season | null;
  corridorPlan?: CorridorDragPlan | null;
  virtualTileLookup?: (x: number, y: number) => Tile | null;
  /** 3D mode: the WebGL renderer draws the world; draw only UI overlays on a transparent canvas. */
  overlayOnly?: boolean;
  /**
   * 3D mode: rendered (relief-lifted/terraced) view-corner heights, so tile overlays (hover, previews,
   * zone pads, grid) hug the visible surface instead of the unlifted tile elevation. Unset in 2D.
   */
  overlayCornerProvider?: ViewCornerProvider;
  /** Smart Fix target: the problem area (amber outline) and where to act (pulsing cyan). Keys are "x,y". */
  smartFix?: SmartFixMark | null;
}

export interface SmartFixMark {
  area: ReadonlySet<string>;
  spot: ReadonlySet<string>;
}

/** Diamond edges in draw order (top→right, right→bottom, bottom→left, left→top) and the view step across each. */
const DIAMOND_EDGE_STEPS: readonly [number, number][] = [
  [0, -1],
  [1, 0],
  [0, 1],
  [-1, 0],
];

/**
 * Outlines a Smart Fix region: only the edges facing tiles outside the set are stroked, so a corridor or block reads
 * as one shape instead of a grid of diamonds.
 */
function drawSmartFixMark(
  ctx: CanvasRenderingContext2D,
  mark: SmartFixMark,
  x: number,
  y: number,
  sx: number,
  sy: number,
  w: number,
  h: number,
  timeSec: number
): void {
  if (mark.area.size === 0 && mark.spot.size === 0) return;
  const key = `${x},${y}`;
  const inSpot = mark.spot.has(key);
  const inArea = !inSpot && mark.area.has(key);
  if (!inSpot && !inArea) return;
  const set = inSpot ? mark.spot : mark.area;
  const pulse = 0.5 + 0.5 * Math.sin(timeSec * 4);
  const pts: [number, number][] = [
    [sx, sy],
    [sx + w / 2, sy + h / 2],
    [sx, sy + h],
    [sx - w / 2, sy + h / 2],
  ];
  ctx.beginPath();
  ctx.moveTo(pts[0][0], pts[0][1]);
  for (let i = 1; i < 4; i++) ctx.lineTo(pts[i][0], pts[i][1]);
  ctx.closePath();
  ctx.fillStyle = inSpot ? `rgba(34, 211, 238, ${0.18 + 0.22 * pulse})` : 'rgba(251, 191, 36, 0.12)';
  ctx.fill();
  ctx.beginPath();
  for (let i = 0; i < 4; i++) {
    const [du, dv] = DIAMOND_EDGE_STEPS[i];
    const d = viewStepToWorldDelta(du, dv, activeRenderRot);
    if (set.has(`${x + d.dx},${y + d.dy}`)) continue;
    const a = pts[i];
    const b = pts[(i + 1) % 4];
    ctx.moveTo(a[0], a[1]);
    ctx.lineTo(b[0], b[1]);
  }
  ctx.strokeStyle = inSpot ? '#22d3ee' : '#fbbf24';
  ctx.lineWidth = inSpot ? 2 + 1.2 * pulse : 2;
  ctx.stroke();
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

function drawIsoBox(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  w: number,
  h: number,
  height: number,
  topColor: string,
  leftColor: string,
  rightColor: string,
  outline?: string
): void {
  const hw = w / 2;
  const hh = h / 2;

  // Sunlit SW (left) wall
  ctx.beginPath();
  ctx.moveTo(cx - hw, cy + hh);
  ctx.lineTo(cx, cy + h);
  ctx.lineTo(cx, cy + h - height);
  ctx.lineTo(cx - hw, cy + hh - height);
  ctx.closePath();
  ctx.fillStyle = leftColor;
  ctx.fill();

  // Deep-shadowed SE (right) wall
  ctx.beginPath();
  ctx.moveTo(cx, cy + h);
  ctx.lineTo(cx + hw, cy + hh);
  ctx.lineTo(cx + hw, cy + hh - height);
  ctx.lineTo(cx, cy + h - height);
  ctx.closePath();
  ctx.fillStyle = rightColor;
  ctx.fill();

  // Roof plane
  ctx.beginPath();
  ctx.moveTo(cx, cy - height);
  ctx.lineTo(cx + hw, cy + hh - height);
  ctx.lineTo(cx, cy + h - height);
  ctx.lineTo(cx - hw, cy + hh - height);
  ctx.closePath();
  ctx.fillStyle = topColor;
  ctx.fill();

  // Crisp Maxis SC2K/SC3K architectural ink silhouette + front creases + NW bevel highlight
  ctx.strokeStyle = outline ?? 'rgba(15, 23, 42, 0.48)';
  ctx.lineWidth = 0.85;
  ctx.beginPath();
  ctx.moveTo(cx, cy - height);
  ctx.lineTo(cx + hw, cy + hh - height);
  ctx.lineTo(cx + hw, cy + hh);
  ctx.lineTo(cx, cy + h);
  ctx.lineTo(cx - hw, cy + hh);
  ctx.lineTo(cx - hw, cy + hh - height);
  ctx.closePath();
  ctx.moveTo(cx - hw, cy + hh - height);
  ctx.lineTo(cx, cy + h - height);
  ctx.lineTo(cx + hw, cy + hh - height);
  ctx.moveTo(cx, cy + h - height);
  ctx.lineTo(cx, cy + h);
  ctx.stroke();

  if (w >= 6 && height >= 3) {
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.26)';
    ctx.lineWidth = 0.75;
    ctx.beginPath();
    ctx.moveTo(cx - hw + 0.5, cy + hh - height);
    ctx.lineTo(cx, cy - height + 0.4);
    ctx.lineTo(cx + hw - 0.5, cy + hh - height);
    ctx.stroke();
  }
}

function drawBuildingShadow(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  w: number,
  h: number,
  height: number,
  nightFactor: number
): void {
  if (height < 2.5 || w < 4) return;
  const hw = w * 0.5;
  const hh = h * 0.5;
  const sxOff = clamp(height * 0.44, 2.5, w * 0.78);
  const syOff = sxOff * 0.34;
  const alpha = 0.26 * (1 - nightFactor * 0.55);

  ctx.fillStyle = `rgba(9, 14, 24, ${alpha.toFixed(2)})`;
  ctx.beginPath();
  ctx.moveTo(cx, cy);
  ctx.lineTo(cx + sxOff, cy + syOff);
  ctx.lineTo(cx + hw + sxOff, cy + hh + syOff);
  ctx.lineTo(cx + sxOff * 0.6, cy + h + syOff * 0.9);
  ctx.lineTo(cx, cy + h);
  ctx.lineTo(cx + hw, cy + hh);
  ctx.closePath();
  ctx.fill();
}

function drawIsoWindowGrid(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  w: number,
  h: number,
  height: number,
  floors: number,
  cols: number,
  z: number,
  opts: {
    litWin: boolean;
    nightFactor: number;
    seed: number;
    dayGlassL?: string;
    dayGlassR?: string;
    spandrelCol?: string;
    topPadFrac?: number;
    botPadFrac?: number;
  }
): void {
  if (height < 4.5 * z || floors <= 0 || cols <= 0) return;
  const hw = w * 0.5;
  const hh = h * 0.5;
  const topFrac = opts.topPadFrac ?? 0.1;
  const botFrac = opts.botPadFrac ?? 0.12;
  const usableFrac = 1 - topFrac - botFrac;

  if (opts.spandrelCol && z >= 0.65) {
    ctx.strokeStyle = opts.spandrelCol;
    ctx.lineWidth = Math.max(0.6, 0.75 * z);
    ctx.beginPath();
    for (let f = 1; f < floors; f++) {
      const vf = topFrac + (f / floors) * usableFrac;
      const yDrop = height * (1 - vf);
      ctx.moveTo(cx - hw, cy + hh - yDrop);
      ctx.lineTo(cx, cy + h - yDrop);
      ctx.lineTo(cx + hw, cy + hh - yDrop);
    }
    ctx.stroke();
  }

  // LOD ribbon strips when zoomed far out
  if (z < 0.52) {
    const bandL = opts.litWin ? 'rgba(253, 224, 71, 0.72)' : (opts.dayGlassL ?? '#5b87ab');
    const bandR = opts.litWin ? 'rgba(250, 204, 21, 0.55)' : (opts.dayGlassR ?? '#345878');
    const paneH = (height * usableFrac) / floors;
    const hPane = paneH * 0.52;

    ctx.fillStyle = bandL;
    ctx.beginPath();
    for (let f = 0; f < floors; f++) {
      const yTop = height * (1 - (topFrac + ((f + 0.18) / floors) * usableFrac));
      const yBot = yTop - hPane;
      ctx.moveTo(cx - hw * 0.88, cy + hh + hh * 0.12 - yTop);
      ctx.lineTo(cx - hw * 0.12, cy + hh + hh * 0.88 - yTop);
      ctx.lineTo(cx - hw * 0.12, cy + hh + hh * 0.88 - yBot);
      ctx.lineTo(cx - hw * 0.88, cy + hh + hh * 0.12 - yBot);
      ctx.closePath();
    }
    ctx.fill();

    ctx.fillStyle = bandR;
    ctx.beginPath();
    for (let f = 0; f < floors; f++) {
      const yTop = height * (1 - (topFrac + ((f + 0.18) / floors) * usableFrac));
      const yBot = yTop - hPane;
      ctx.moveTo(cx + hw * 0.12, cy + h - hh * 0.12 - yTop);
      ctx.lineTo(cx + hw * 0.88, cy + h - hh * 0.88 - yTop);
      ctx.lineTo(cx + hw * 0.88, cy + h - hh * 0.88 - yBot);
      ctx.lineTo(cx + hw * 0.12, cy + h - hh * 0.12 - yBot);
      ctx.closePath();
    }
    ctx.fill();
    return;
  }

  // Batched isometric window panes (at most 3 fills total for day or night checkerboard)
  const addLeftPane = (u0: number, u1: number, yTop: number, yBot: number): void => {
    ctx.moveTo(cx - hw + hw * u0, cy + hh + hh * u0 - yTop);
    ctx.lineTo(cx - hw + hw * u1, cy + hh + hh * u1 - yTop);
    ctx.lineTo(cx - hw + hw * u1, cy + hh + hh * u1 - yBot);
    ctx.lineTo(cx - hw + hw * u0, cy + hh + hh * u0 - yBot);
    ctx.closePath();
  };
  const addRightPane = (u0: number, u1: number, yTop: number, yBot: number): void => {
    ctx.moveTo(cx + hw * u0, cy + h - hh * u0 - yTop);
    ctx.lineTo(cx + hw * u1, cy + h - hh * u1 - yTop);
    ctx.lineTo(cx + hw * u1, cy + h - hh * u1 - yBot);
    ctx.lineTo(cx + hw * u0, cy + h - hh * u0 - yBot);
    ctx.closePath();
  };

  if (!opts.litWin) {
    ctx.fillStyle = opts.dayGlassL ?? '#6290b8';
    ctx.beginPath();
    for (let f = 0; f < floors; f++) {
      const yTop = height * (1 - (topFrac + ((f + 0.16) / floors) * usableFrac));
      const yBot = height * (1 - (topFrac + ((f + 0.72) / floors) * usableFrac));
      for (let c = 0; c < cols; c++) {
        const u0 = 0.08 + ((c + 0.16) / cols) * 0.84;
        const u1 = 0.08 + ((c + 0.84) / cols) * 0.84;
        addLeftPane(u0, u1, yTop, yBot);
      }
    }
    ctx.fill();

    ctx.fillStyle = opts.dayGlassR ?? '#345878';
    ctx.beginPath();
    for (let f = 0; f < floors; f++) {
      const yTop = height * (1 - (topFrac + ((f + 0.16) / floors) * usableFrac));
      const yBot = height * (1 - (topFrac + ((f + 0.72) / floors) * usableFrac));
      for (let c = 0; c < cols; c++) {
        const u0 = 0.08 + ((c + 0.16) / cols) * 0.84;
        const u1 = 0.08 + ((c + 0.84) / cols) * 0.84;
        addRightPane(u0, u1, yTop, yBot);
      }
    }
    ctx.fill();
  } else {
    const warmCol = `rgba(253, 230, 138, ${clamp(0.72 + opts.nightFactor * 0.25, 0.7, 0.96).toFixed(2)})`;
    const coolCol = `rgba(186, 230, 253, ${clamp(0.58 + opts.nightFactor * 0.28, 0.58, 0.88).toFixed(2)})`;
    const darkCol = '#1e293b';

    for (const [bucket, col] of [
      [0, darkCol],
      [1, warmCol],
      [2, coolCol],
    ] as const) {
      ctx.fillStyle = col;
      ctx.beginPath();
      for (let f = 0; f < floors; f++) {
        const yTop = height * (1 - (topFrac + ((f + 0.16) / floors) * usableFrac));
        const yBot = height * (1 - (topFrac + ((f + 0.72) / floors) * usableFrac));
        for (let c = 0; c < cols; c++) {
          const u0 = 0.08 + ((c + 0.16) / cols) * 0.84;
          const u1 = 0.08 + ((c + 0.84) / cols) * 0.84;
          const hL = ((opts.seed * 31 + f * 17 + c * 13) >>> 0) % 7;
          const bL = hL <= 1 ? 0 : hL === 2 ? 2 : 1;
          if (bL === bucket) addLeftPane(u0, u1, yTop, yBot);

          const hR = ((opts.seed * 37 + f * 23 + c * 19 + 5) >>> 0) % 7;
          const bR = hR <= 2 ? 0 : hR === 3 ? 2 : 1;
          if (bR === bucket) addRightPane(u0, u1, yTop, yBot);
        }
      }
      ctx.fill();
    }
  }
}

function drawRoofDetails(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  w: number,
  h: number,
  height: number,
  z: number,
  kind: 'water_tank' | 'hvac' | 'penthouse' | 'industrial',
  nightFactor = 0,
  deckCol = '#3b424c'
): void {
  if (w < 6 || z < 0.45) return;
  const topY = cy - height;
  const insetScale = 0.76;
  const pw = w * insetScale;
  const ph = h * insetScale;
  const py = topY + (h - ph) * 0.5;

  // Recessed gravel/tar roof inside outer masonry parapet
  drawDiamond(ctx, cx, py, pw, ph, deckCol, 'rgba(15, 23, 42, 0.45)', 0.65);

  const rCy = topY + h * 0.34;
  if (kind === 'water_tank') {
    // Classic SC2K/SC3K rooftop elevator bulkhead + cedar water barrel
    drawIsoBox(ctx, cx - w * 0.14, rCy, w * 0.24, h * 0.24, 2.2 * z, '#94a3b8', '#cbd5e1', '#64748b');
    const tx = cx + w * 0.16;
    const ty = rCy + h * 0.14;
    ctx.fillStyle = '#1e293b';
    ctx.fillRect(tx - 1.2 * z, ty - 1.6 * z, 0.7 * z, 1.8 * z);
    ctx.fillRect(tx + 0.5 * z, ty - 1.6 * z, 0.7 * z, 1.8 * z);
    ctx.fillStyle = '#8c5832';
    ctx.fillRect(tx - 1.5 * z, ty - 4.2 * z, 3.0 * z, 2.7 * z);
    ctx.fillStyle = '#b57d4e';
    ctx.fillRect(tx - 1.2 * z, ty - 4.2 * z, 1.0 * z, 2.7 * z);
    ctx.fillStyle = '#334155';
    ctx.beginPath();
    ctx.moveTo(tx - 1.8 * z, ty - 4.2 * z);
    ctx.lineTo(tx, ty - 5.6 * z);
    ctx.lineTo(tx + 1.8 * z, ty - 4.2 * z);
    ctx.closePath();
    ctx.fill();
  } else if (kind === 'hvac') {
    drawIsoBox(ctx, cx - w * 0.13, rCy - h * 0.04, w * 0.22, h * 0.22, 1.8 * z, '#e2e8f0', '#cbd5e1', '#64748b');
    drawIsoBox(ctx, cx + w * 0.14, rCy + h * 0.08, w * 0.18, h * 0.18, 1.5 * z, '#cbd5e1', '#94a3b8', '#475569');
    ctx.fillStyle = '#1e293b';
    ctx.fillRect(cx - w * 0.13 - 0.8 * z, rCy - 1.3 * z, 1.6 * z, 0.9 * z);
  } else if (kind === 'penthouse') {
    drawIsoBox(ctx, cx, rCy, w * 0.42, h * 0.42, 3.2 * z, '#cbd5e1', '#94a3b8', '#475569');
    ctx.strokeStyle = '#cbd5e1';
    ctx.lineWidth = Math.max(0.8, 1.0 * z);
    ctx.beginPath();
    ctx.moveTo(cx, topY + h * 0.5 - 3.2 * z);
    ctx.lineTo(cx, topY + h * 0.5 - 8.5 * z);
    ctx.stroke();
    ctx.fillStyle = nightFactor > 0.25 ? '#fb7185' : '#e11d48';
    ctx.beginPath();
    ctx.arc(cx, topY + h * 0.5 - 8.8 * z, 1.15 * z, 0, Math.PI * 2);
    ctx.fill();
  } else {
    drawIsoBox(ctx, cx - w * 0.16, rCy, w * 0.28, h * 0.28, 2.2 * z, '#94a3b8', '#64748b', '#334155');
    drawIsoBox(ctx, cx + w * 0.15, rCy + h * 0.1, w * 0.2, h * 0.2, 2.4 * z, '#64748b', '#475569', '#1e293b');
  }
}

function drawPyramidRoof(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  w: number,
  h: number,
  wallH: number,
  roofH: number,
  lightCol: string,
  darkCol: string,
  outlineCol?: string
): void {
  const hw = w * 0.5;
  const hh = h * 0.5;
  const nx = cx;
  const ny = cy - wallH;
  const ex = cx + hw;
  const ey = cy + hh - wallH;
  const sxPt = cx;
  const syPt = cy + h - wallH;
  const wx = cx - hw;
  const wy = cy + hh - wallH;
  const ax = cx;
  const ay = cy + hh - wallH - roofH;

  // Back NW & NE faces first
  ctx.fillStyle = lightCol;
  ctx.beginPath();
  ctx.moveTo(nx, ny);
  ctx.lineTo(wx, wy);
  ctx.lineTo(ax, ay);
  ctx.closePath();
  ctx.fill();

  ctx.fillStyle = darkCol;
  ctx.beginPath();
  ctx.moveTo(nx, ny);
  ctx.lineTo(ax, ay);
  ctx.lineTo(ex, ey);
  ctx.closePath();
  ctx.fill();

  // Front sunlit SW face
  ctx.fillStyle = lightCol;
  ctx.beginPath();
  ctx.moveTo(wx, wy);
  ctx.lineTo(sxPt, syPt);
  ctx.lineTo(ax, ay);
  ctx.closePath();
  ctx.fill();

  // Front shaded SE face
  ctx.fillStyle = darkCol;
  ctx.beginPath();
  ctx.moveTo(sxPt, syPt);
  ctx.lineTo(ex, ey);
  ctx.lineTo(ax, ay);
  ctx.closePath();
  ctx.fill();

  // Crisp ink silhouette + front hip crease
  ctx.strokeStyle = outlineCol ?? 'rgba(15, 23, 42, 0.45)';
  ctx.lineWidth = 0.8;
  ctx.beginPath();
  ctx.moveTo(wx, wy);
  ctx.lineTo(ax, ay);
  ctx.lineTo(ex, ey);
  ctx.lineTo(sxPt, syPt);
  ctx.closePath();
  ctx.moveTo(sxPt, syPt);
  ctx.lineTo(ax, ay);
  ctx.stroke();

  if (w >= 5 && roofH >= 2) {
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.28)';
    ctx.lineWidth = 0.7;
    ctx.beginPath();
    ctx.moveTo(wx, wy);
    ctx.lineTo(ax, ay);
    ctx.stroke();
  }
}

function drawIsoDome(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  w: number,
  h: number,
  wallH: number,
  domeR: number,
  domeCol: string,
  shadeCol: string,
  finialCol?: string
): void {
  const r = Math.min(domeR, w * 0.46, h * 0.92);
  if (r < 1.8) return;
  const ry = r * 0.46;
  const drumH = Math.max(1.2, r * 0.26);
  const baseY = cy + h * 0.5 - wallH;
  const capY = baseY - drumH * 0.45;

  // Stone drum base
  ctx.fillStyle = shadeCol;
  ctx.beginPath();
  ctx.ellipse(cx, baseY, r * 1.04, ry * 1.04, 0, 0, Math.PI * 2);
  ctx.fill();

  // Lit hemisphere dome cap
  ctx.fillStyle = domeCol;
  ctx.beginPath();
  ctx.arc(cx, capY, r, Math.PI, 0);
  ctx.ellipse(cx, capY, r, ry, 0, 0, Math.PI);
  ctx.closePath();
  ctx.fill();

  // SE shaded crescent
  ctx.fillStyle = shadeCol;
  ctx.beginPath();
  ctx.moveTo(cx, capY - r);
  ctx.arc(cx, capY, r, -Math.PI * 0.5, 0);
  ctx.ellipse(cx, capY, r, ry, 0, 0, Math.PI * 0.45);
  ctx.quadraticCurveTo(cx + r * 0.28, capY - r * 0.35, cx, capY - r);
  ctx.closePath();
  ctx.fill();

  // NW specular highlight
  ctx.fillStyle = 'rgba(255, 255, 255, 0.42)';
  ctx.beginPath();
  ctx.ellipse(cx - r * 0.35, capY - r * 0.4, r * 0.22, r * 0.14, -0.45, 0, Math.PI * 2);
  ctx.fill();

  // Crisp ink silhouette
  ctx.strokeStyle = 'rgba(15, 23, 42, 0.45)';
  ctx.lineWidth = 0.75;
  ctx.beginPath();
  ctx.arc(cx, capY, r, Math.PI, 0);
  ctx.ellipse(cx, capY, r, ry, 0, 0, Math.PI);
  ctx.stroke();

  if (finialCol) {
    ctx.strokeStyle = finialCol;
    ctx.lineWidth = Math.max(0.85, r * 0.16);
    ctx.beginPath();
    ctx.moveTo(cx, capY - r);
    ctx.lineTo(cx, capY - r - r * 0.65);
    ctx.stroke();
    ctx.fillStyle = finialCol;
    ctx.beginPath();
    ctx.arc(cx, capY - r - r * 0.7, Math.max(0.9, r * 0.14), 0, Math.PI * 2);
    ctx.fill();
  }
}

function drawIsoCylinder(
  ctx: CanvasRenderingContext2D,
  cx: number,
  baseCenterY: number,
  rx: number,
  ry: number,
  height: number,
  topCol: string,
  leftCol: string,
  rightCol: string
): void {
  if (rx < 1 || height < 1) return;
  const topY = baseCenterY - height;

  // Lit left body
  ctx.fillStyle = leftCol;
  ctx.beginPath();
  ctx.moveTo(cx - rx, topY);
  ctx.lineTo(cx - rx, baseCenterY);
  ctx.ellipse(cx, baseCenterY, rx, ry, 0, Math.PI, 0, true);
  ctx.lineTo(cx + rx, topY);
  ctx.closePath();
  ctx.fill();

  // Shaded right half
  ctx.fillStyle = rightCol;
  ctx.beginPath();
  ctx.moveTo(cx + rx * 0.12, topY);
  ctx.lineTo(cx + rx * 0.12, baseCenterY + ry * 0.98);
  ctx.ellipse(cx, baseCenterY, rx, ry, 0, Math.PI * 0.46, 0, true);
  ctx.lineTo(cx + rx, topY);
  ctx.closePath();
  ctx.fill();

  // Top ellipse cap
  ctx.fillStyle = topCol;
  ctx.beginPath();
  ctx.ellipse(cx, topY, rx, ry, 0, 0, Math.PI * 2);
  ctx.fill();

  // Crisp silhouette outline + NW roof highlight
  ctx.strokeStyle = 'rgba(15, 23, 42, 0.48)';
  ctx.lineWidth = 0.8;
  ctx.beginPath();
  ctx.moveTo(cx - rx, topY);
  ctx.lineTo(cx - rx, baseCenterY);
  ctx.ellipse(cx, baseCenterY, rx, ry, 0, Math.PI, 0, true);
  ctx.lineTo(cx + rx, topY);
  ctx.stroke();

  ctx.beginPath();
  ctx.ellipse(cx, topY, rx, ry, 0, 0, Math.PI * 2);
  ctx.stroke();

  ctx.strokeStyle = 'rgba(255, 255, 255, 0.28)';
  ctx.lineWidth = 0.65;
  ctx.beginPath();
  ctx.ellipse(cx, topY, Math.max(0.5, rx - 0.5), Math.max(0.3, ry - 0.3), 0, Math.PI * 0.9, Math.PI * 1.85);
  ctx.stroke();
}

function drawIsoArchRow(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  w: number,
  h: number,
  yBaseOff: number,
  archH: number,
  cols: number,
  z: number,
  side: 'left' | 'right' | 'both',
  fillCol = '#1e293b',
  trimCol?: string
): void {
  if (cols <= 0 || archH < 1.5 * z) return;
  const hw = w * 0.5;
  const hh = h * 0.5;

  ctx.fillStyle = fillCol;
  ctx.beginPath();
  for (let c = 0; c < cols; c++) {
    const u0 = 0.09 + ((c + 0.14) / cols) * 0.82;
    const u1 = 0.09 + ((c + 0.86) / cols) * 0.82;
    if (side === 'left' || side === 'both') {
      const x0 = cx - hw + hw * u0;
      const x1 = cx - hw + hw * u1;
      const y0 = cy + hh + hh * u0 - yBaseOff;
      const y1 = cy + hh + hh * u1 - yBaseOff;
      ctx.moveTo(x0, y0);
      ctx.lineTo(x0, y0 - archH * 0.62);
      ctx.quadraticCurveTo((x0 + x1) * 0.5, (y0 + y1) * 0.5 - archH * 1.15, x1, y1 - archH * 0.62);
      ctx.lineTo(x1, y1);
      ctx.closePath();
    }
    if (side === 'right' || side === 'both') {
      const x0 = cx + hw * u0;
      const x1 = cx + hw * u1;
      const y0 = cy + h - hh * u0 - yBaseOff;
      const y1 = cy + h - hh * u1 - yBaseOff;
      ctx.moveTo(x0, y0);
      ctx.lineTo(x0, y0 - archH * 0.62);
      ctx.quadraticCurveTo((x0 + x1) * 0.5, (y0 + y1) * 0.5 - archH * 1.15, x1, y1 - archH * 0.62);
      ctx.lineTo(x1, y1);
      ctx.closePath();
    }
  }
  ctx.fill();

  if (trimCol && z >= 0.55) {
    ctx.strokeStyle = trimCol;
    ctx.lineWidth = Math.max(0.55, 0.7 * z);
    ctx.stroke();
  }
}

function drawIsoAwningAndLobby(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  w: number,
  h: number,
  z: number,
  opts: { side?: 'left' | 'right' | 'both'; awningCol?: string; doorCol?: string } = {}
): void {
  if (z < 0.48 || w < 8) return;
  const hw = w * 0.5;
  const hh = h * 0.5;
  const side = opts.side ?? 'right';
  const doorH = 2.8 * z;
  const awnH = 1.15 * z;
  const awnTop = doorH + 0.55 * z;

  const drawSide = (isLeft: boolean): void => {
    const du0 = 0.3;
    const du1 = 0.68;
    const x0 = isLeft ? cx - hw + hw * du0 : cx + hw * du0;
    const x1 = isLeft ? cx - hw + hw * du1 : cx + hw * du1;
    const y0 = isLeft ? cy + hh + hh * du0 : cy + h - hh * du0;
    const y1 = isLeft ? cy + hh + hh * du1 : cy + h - hh * du1;

    // Recessed dark glass lobby entrance
    ctx.fillStyle = opts.doorCol ?? '#1e293b';
    ctx.beginPath();
    ctx.moveTo(x0, y0);
    ctx.lineTo(x1, y1);
    ctx.lineTo(x1, y1 - doorH);
    ctx.lineTo(x0, y0 - doorH);
    ctx.closePath();
    ctx.fill();

    // Projecting sloped 2:1 storefront canopy
    const au0 = 0.22;
    const au1 = 0.76;
    const ax0 = isLeft ? cx - hw + hw * au0 : cx + hw * au0;
    const ax1 = isLeft ? cx - hw + hw * au1 : cx + hw * au1;
    const ay0 = (isLeft ? cy + hh + hh * au0 : cy + h - hh * au0) - awnTop;
    const ay1 = (isLeft ? cy + hh + hh * au1 : cy + h - hh * au1) - awnTop;
    const outX = isLeft ? -1.1 * z : 1.1 * z;
    const outY = 0.85 * z;

    ctx.fillStyle = opts.awningCol ?? '#dc2626';
    ctx.beginPath();
    ctx.moveTo(ax0, ay0);
    ctx.lineTo(ax1, ay1);
    ctx.lineTo(ax1 + outX, ay1 + outY);
    ctx.lineTo(ax0 + outX, ay0 + outY);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = 'rgba(255, 255, 255, 0.55)';
    ctx.beginPath();
    ctx.moveTo(ax0 + outX, ay0 + outY);
    ctx.lineTo(ax1 + outX, ay1 + outY);
    ctx.lineTo(ax1 + outX, ay1 + outY + awnH * 0.42);
    ctx.lineTo(ax0 + outX, ay0 + outY + awnH * 0.42);
    ctx.closePath();
    ctx.fill();
  };

  if (side === 'left' || side === 'both') drawSide(true);
  if (side === 'right' || side === 'both') drawSide(false);
}

type LotProj = (u: number, v: number, yLift?: number) => [number, number];

function makeLotProjector(
  sx: number,
  sy: number,
  w: number,
  h: number,
  mw: number,
  mh: number
): LotProj {
  const hw = w * 0.5;
  const hh = h * 0.5;
  const nx = sx + (mh - mw) * hw;
  const ny = sy - (mw + mh - 2) * hh;
  return (u: number, v: number, yLift = 0) => [
    nx + (u - v) * hw,
    ny + (u + v) * hh + yLift,
  ];
}

function fillQuad(
  ctx: CanvasRenderingContext2D,
  p0: [number, number],
  p1: [number, number],
  p2: [number, number],
  p3: [number, number],
  fill: string,
  stroke?: string,
  lineWidth = 0.8
): void {
  ctx.beginPath();
  ctx.moveTo(p0[0], p0[1]);
  ctx.lineTo(p1[0], p1[1]);
  ctx.lineTo(p2[0], p2[1]);
  ctx.lineTo(p3[0], p3[1]);
  ctx.closePath();
  ctx.fillStyle = fill;
  ctx.fill();
  if (stroke) {
    ctx.strokeStyle = stroke;
    ctx.lineWidth = lineWidth;
    ctx.stroke();
  }
}

interface LotPrismOpts {
  yBaseOff?: number;
  floors?: number;
  winDensity?: number;
  litWin?: boolean;
  nightFactor?: number;
  seed?: number;
  dayGlassL?: string;
  dayGlassR?: string;
  spandrelCol?: string;
  trimCol?: string;
  arches?: boolean;
  archFill?: string;
  awningCol?: string;
  parapetDeckCol?: string;
  shadow?: boolean;
}

function drawIsoLotPrism(
  ctx: CanvasRenderingContext2D,
  proj: LotProj,
  u0: number,
  v0: number,
  u1: number,
  v1: number,
  heightPx: number,
  z: number,
  topCol: string,
  leftCol: string,
  rightCol: string,
  opts: LotPrismOpts = {}
): void {
  const yBase = -(opts.yBaseOff ?? 0);
  const yTop = yBase - heightPx;
  const nightFactor = opts.nightFactor ?? 0;

  const bR = proj(u1, v0, yBase);
  const bF = proj(u1, v1, yBase);
  const bL = proj(u0, v1, yBase);

  const tB = proj(u0, v0, yTop);
  const tR = proj(u1, v0, yTop);
  const tF = proj(u1, v1, yTop);
  const tL = proj(u0, v1, yTop);

  // Soft SE ground shadow on grounded prisms
  if (opts.shadow !== false && (opts.yBaseOff ?? 0) < 2 * z) {
    const shOffU = clamp(heightPx * 0.022, 0.14, 0.55);
    const shOffV = clamp(heightPx * 0.012, 0.08, 0.32);
    const s1 = proj(u1, v0, 0);
    const s2 = proj(u1 + shOffU, v0 + shOffV, 0);
    const s3 = proj(u1 + shOffU, v1 + shOffV, 0);
    const s4 = proj(u1, v1, 0);
    fillQuad(ctx, s1, s2, s3, s4, `rgba(15, 23, 42, ${(0.2 + nightFactor * 0.08).toFixed(2)})`);
  }

  // Shaded faces + crisp outline
  fillQuad(ctx, tL, tF, bF, bL, leftCol);
  fillQuad(ctx, tF, tR, bR, bF, rightCol);
  fillQuad(ctx, tB, tR, tF, tL, topCol, opts.trimCol);

  ctx.strokeStyle = 'rgba(15, 23, 42, 0.42)';
  ctx.lineWidth = Math.max(0.75, 0.9 * z);
  ctx.beginPath();
  ctx.moveTo(tB[0], tB[1]);
  ctx.lineTo(tR[0], tR[1]);
  ctx.lineTo(bR[0], bR[1]);
  ctx.lineTo(bF[0], bF[1]);
  ctx.lineTo(bL[0], bL[1]);
  ctx.lineTo(tL[0], tL[1]);
  ctx.closePath();
  ctx.stroke();

  const du = Math.max(0.2, u1 - u0);
  const dv = Math.max(0.2, v1 - v0);

  // Recessed parapet tar/gravel inset inside roof
  if (opts.parapetDeckCol && du >= 0.45 && dv >= 0.45 && z >= 0.45) {
    const insU = Math.min(0.14, du * 0.14);
    const insV = Math.min(0.14, dv * 0.14);
    fillQuad(
      ctx,
      proj(u0 + insU, v0 + insV, yTop),
      proj(u1 - insU, v0 + insV, yTop),
      proj(u1 - insU, v1 - insV, yTop),
      proj(u0 + insU, v1 - insV, yTop),
      opts.parapetDeckCol,
      'rgba(15, 23, 42, 0.35)',
      0.65
    );
  }

  // Batched 2:1 sheared floor spandrels + windows
  const floors = opts.floors ?? 0;
  if (floors > 0 && heightPx >= 6 * z && z >= 0.45) {
    const density = opts.winDensity ?? 3.6;
    const colsL = Math.max(1, Math.round(du * density));
    const colsR = Math.max(1, Math.round(dv * density));
    const botPad = opts.arches || opts.awningCol ? 0.28 : 0.14;
    const topPad = 0.12;
    const usable = Math.max(0.25, 1 - topPad - botPad);

    if (opts.spandrelCol && floors >= 2) {
      ctx.strokeStyle = opts.spandrelCol;
      ctx.lineWidth = Math.max(0.55, 0.7 * z);
      ctx.beginPath();
      for (let f = 1; f < floors; f++) {
        const fy = yBase - heightPx * (botPad + (f / floors) * usable);
        const sL = proj(u0 + 0.03, v1, fy);
        const sF = proj(u1, v1, fy);
        const sR = proj(u1, v0 + 0.03, fy);
        ctx.moveTo(sL[0], sL[1]);
        ctx.lineTo(sF[0], sF[1]);
        ctx.lineTo(sR[0], sR[1]);
      }
      ctx.stroke();
    }

    const pushWinL = (wa: number, wb: number, wTop: number, wBot: number) => {
      const p0 = proj(wa, v1, wTop);
      const p1 = proj(wb, v1, wTop);
      const p2 = proj(wb, v1, wBot);
      const p3 = proj(wa, v1, wBot);
      ctx.moveTo(p0[0], p0[1]);
      ctx.lineTo(p1[0], p1[1]);
      ctx.lineTo(p2[0], p2[1]);
      ctx.lineTo(p3[0], p3[1]);
      ctx.closePath();
    };
    const pushWinR = (wa: number, wb: number, wTop: number, wBot: number) => {
      const p0 = proj(u1, wa, wTop);
      const p1 = proj(u1, wb, wTop);
      const p2 = proj(u1, wb, wBot);
      const p3 = proj(u1, wa, wBot);
      ctx.moveTo(p0[0], p0[1]);
      ctx.lineTo(p1[0], p1[1]);
      ctx.lineTo(p2[0], p2[1]);
      ctx.lineTo(p3[0], p3[1]);
      ctx.closePath();
    };

    const seed = opts.seed ?? 17;
    if (!opts.litWin) {
      ctx.fillStyle = opts.dayGlassL ?? '#3b6a94';
      ctx.beginPath();
      for (let f = 0; f < floors; f++) {
        const wBot = yBase - heightPx * (botPad + ((f + 0.18) / floors) * usable);
        const wTop = yBase - heightPx * (botPad + ((f + 0.78) / floors) * usable);
        for (let c = 0; c < colsL; c++) {
          const wa = u0 + ((c + 0.2) / colsL) * du;
          const wb = u0 + ((c + 0.8) / colsL) * du;
          pushWinL(wa, wb, wTop, wBot);
        }
      }
      ctx.fill();

      ctx.fillStyle = opts.dayGlassR ?? '#1e3a5f';
      ctx.beginPath();
      for (let f = 0; f < floors; f++) {
        const wBot = yBase - heightPx * (botPad + ((f + 0.18) / floors) * usable);
        const wTop = yBase - heightPx * (botPad + ((f + 0.78) / floors) * usable);
        for (let c = 0; c < colsR; c++) {
          const wa = v0 + ((c + 0.2) / colsR) * dv;
          const wb = v0 + ((c + 0.8) / colsR) * dv;
          pushWinR(wa, wb, wTop, wBot);
        }
      }
      ctx.fill();
    } else {
      const warmCol = `rgba(253, 230, 138, ${clamp(0.74 + nightFactor * 0.24, 0.72, 0.96).toFixed(2)})`;
      const coolCol = `rgba(186, 230, 253, ${clamp(0.6 + nightFactor * 0.26, 0.58, 0.88).toFixed(2)})`;
      const darkCol = '#1e293b';
      for (const [bucket, col] of [
        [0, darkCol],
        [1, warmCol],
        [2, coolCol],
      ] as const) {
        ctx.fillStyle = col;
        ctx.beginPath();
        for (let f = 0; f < floors; f++) {
          const wBot = yBase - heightPx * (botPad + ((f + 0.18) / floors) * usable);
          const wTop = yBase - heightPx * (botPad + ((f + 0.78) / floors) * usable);
          for (let c = 0; c < colsL; c++) {
            const hL = ((seed * 31 + f * 17 + c * 13) >>> 0) % 7;
            const bL = hL <= 1 ? 0 : hL === 2 ? 2 : 1;
            if (bL === bucket) {
              pushWinL(u0 + ((c + 0.2) / colsL) * du, u0 + ((c + 0.8) / colsL) * du, wTop, wBot);
            }
          }
          for (let c = 0; c < colsR; c++) {
            const hR = ((seed * 37 + f * 23 + c * 19 + 5) >>> 0) % 7;
            const bR = hR <= 2 ? 0 : hR === 3 ? 2 : 1;
            if (bR === bucket) {
              pushWinR(v0 + ((c + 0.2) / colsR) * dv, v0 + ((c + 0.8) / colsR) * dv, wTop, wBot);
            }
          }
        }
        ctx.fill();
      }
    }
  }

  // Ground-floor classical colonnade / garage bays
  if (opts.arches && z >= 0.45) {
    const aH = Math.min(heightPx * 0.26, 5.2 * z);
    const colsAL = Math.max(1, Math.round(du * 2.5));
    const colsAR = Math.max(1, Math.round(dv * 2.5));
    ctx.fillStyle = opts.archFill ?? (opts.litWin ? 'rgba(253, 224, 71, 0.78)' : '#0f172a');
    for (let c = 0; c < colsAL; c++) {
      const ua = u0 + ((c + 0.18) / colsAL) * du;
      const ub = u0 + ((c + 0.82) / colsAL) * du;
      const um = (ua + ub) * 0.5;
      const p0 = proj(ua, v1, yBase);
      const p1 = proj(ua, v1, yBase - aH * 0.65);
      const pm = proj(um, v1, yBase - aH * 1.15);
      const p2 = proj(ub, v1, yBase - aH * 0.65);
      const p3 = proj(ub, v1, yBase);
      ctx.beginPath();
      ctx.moveTo(p0[0], p0[1]);
      ctx.lineTo(p1[0], p1[1]);
      ctx.quadraticCurveTo(pm[0], pm[1], p2[0], p2[1]);
      ctx.lineTo(p3[0], p3[1]);
      ctx.closePath();
      ctx.fill();
    }
    for (let c = 0; c < colsAR; c++) {
      const va = v0 + ((c + 0.18) / colsAR) * dv;
      const vb = v0 + ((c + 0.82) / colsAR) * dv;
      const vm = (va + vb) * 0.5;
      const p0 = proj(u1, va, yBase);
      const p1 = proj(u1, va, yBase - aH * 0.65);
      const pm = proj(u1, vm, yBase - aH * 1.15);
      const p2 = proj(u1, vb, yBase - aH * 0.65);
      const p3 = proj(u1, vb, yBase);
      ctx.beginPath();
      ctx.moveTo(p0[0], p0[1]);
      ctx.lineTo(p1[0], p1[1]);
      ctx.quadraticCurveTo(pm[0], pm[1], p2[0], p2[1]);
      ctx.lineTo(p3[0], p3[1]);
      ctx.closePath();
      ctx.fill();
    }
  }

  // Street-level protruding awning canopy + lobby glow
  if (opts.awningCol && z >= 0.45) {
    const aH = Math.min(heightPx * 0.25, 4.4 * z);
    const out = 0.09;
    const ua0 = u0 + du * 0.15;
    const ua1 = u1 - du * 0.15;
    fillQuad(
      ctx,
      proj(ua0, v1, yBase - aH),
      proj(ua1, v1, yBase - aH),
      proj(ua1, v1 + out, yBase - aH * 0.7),
      proj(ua0, v1 + out, yBase - aH * 0.7),
      opts.awningCol,
      'rgba(248, 250, 252, 0.7)',
      0.7
    );
    const va0 = v0 + dv * 0.15;
    const va1 = v1 - dv * 0.15;
    fillQuad(
      ctx,
      proj(u1, va0, yBase - aH),
      proj(u1, va1, yBase - aH),
      proj(u1 + out, va1, yBase - aH * 0.7),
      proj(u1 + out, va0, yBase - aH * 0.7),
      opts.awningCol,
      'rgba(248, 250, 252, 0.7)',
      0.7
    );
  }
}

function drawIsoLotGable(
  ctx: CanvasRenderingContext2D,
  proj: LotProj,
  u0: number,
  v0: number,
  u1: number,
  v1: number,
  wallH: number,
  roofH: number,
  z: number,
  roofLightCol: string,
  roofDarkCol: string,
  wallLeftCol: string,
  wallRightCol: string,
  opts: LotPrismOpts & { chimney?: boolean } = {}
): void {
  drawIsoLotPrism(ctx, proj, u0, v0, u1, v1, wallH, z, wallLeftCol, wallLeftCol, wallRightCol, {
    ...opts,
    shadow: opts.shadow,
  });
  const du = u1 - u0;
  const dv = v1 - v0;
  const yWall = -(opts.yBaseOff ?? 0) - wallH;
  const yRidge = yWall - roofH;

  if (du >= dv) {
    const vm = (v0 + v1) * 0.5;
    const r0 = proj(u0, vm, yRidge);
    const r1 = proj(u1, vm, yRidge);
    // Visible front-left roof slope (facing +v / SW)
    fillQuad(ctx, r0, r1, proj(u1, v1, yWall), proj(u0, v1, yWall), roofLightCol, 'rgba(15,23,42,0.45)', 0.8);
    // Back-right slope partially visible if steep
    fillQuad(ctx, proj(u0, v0, yWall), proj(u1, v0, yWall), r1, r0, roofDarkCol);
    // Front gable triangle on u1 side
    ctx.beginPath();
    const gF0 = proj(u1, v0, yWall);
    const gF1 = proj(u1, v1, yWall);
    ctx.moveTo(gF0[0], gF0[1]);
    ctx.lineTo(r1[0], r1[1]);
    ctx.lineTo(gF1[0], gF1[1]);
    ctx.closePath();
    ctx.fillStyle = wallRightCol;
    ctx.fill();
    ctx.strokeStyle = 'rgba(15,23,42,0.45)';
    ctx.lineWidth = Math.max(0.7, 0.8 * z);
    ctx.stroke();
    // Standing seam / shingle ribs
    if (z >= 0.6 && du >= 0.7) {
      ctx.strokeStyle = 'rgba(15, 23, 42, 0.2)';
      ctx.lineWidth = 0.65;
      const steps = Math.max(2, Math.round(du * 3));
      ctx.beginPath();
      for (let i = 1; i < steps; i++) {
        const ui = u0 + (i / steps) * du;
        const pTop = proj(ui, vm, yRidge);
        const pEave = proj(ui, v1, yWall);
        ctx.moveTo(pTop[0], pTop[1]);
        ctx.lineTo(pEave[0], pEave[1]);
      }
      ctx.stroke();
    }
  } else {
    const um = (u0 + u1) * 0.5;
    const r0 = proj(um, v0, yRidge);
    const r1 = proj(um, v1, yRidge);
    fillQuad(ctx, r0, proj(u1, v0, yWall), proj(u1, v1, yWall), r1, roofDarkCol, 'rgba(15,23,42,0.45)', 0.8);
    fillQuad(ctx, proj(u0, v0, yWall), r0, r1, proj(u0, v1, yWall), roofLightCol);
    ctx.beginPath();
    const gL0 = proj(u0, v1, yWall);
    const gL1 = proj(u1, v1, yWall);
    ctx.moveTo(gL0[0], gL0[1]);
    ctx.lineTo(r1[0], r1[1]);
    ctx.lineTo(gL1[0], gL1[1]);
    ctx.closePath();
    ctx.fillStyle = wallLeftCol;
    ctx.fill();
    ctx.strokeStyle = 'rgba(15,23,42,0.45)';
    ctx.lineWidth = Math.max(0.7, 0.8 * z);
    ctx.stroke();
    if (z >= 0.6 && dv >= 0.7) {
      ctx.strokeStyle = 'rgba(15, 23, 42, 0.2)';
      ctx.lineWidth = 0.65;
      const steps = Math.max(2, Math.round(dv * 3));
      ctx.beginPath();
      for (let i = 1; i < steps; i++) {
        const vi = v0 + (i / steps) * dv;
        const pTop = proj(um, vi, yRidge);
        const pEave = proj(u1, vi, yWall);
        ctx.moveTo(pTop[0], pTop[1]);
        ctx.lineTo(pEave[0], pEave[1]);
      }
      ctx.stroke();
    }
  }

  if (opts.chimney) {
    drawIsoLotPrism(
      ctx,
      proj,
      u0 + du * 0.2,
      v0 + dv * 0.2,
      u0 + du * 0.2 + Math.min(0.18, du * 0.18),
      v0 + dv * 0.2 + Math.min(0.18, dv * 0.18),
      roofH * 0.95,
      z,
      '#cbd5e1',
      '#78350f',
      '#451a03',
      { yBaseOff: (opts.yBaseOff ?? 0) + wallH + roofH * 0.45, shadow: false }
    );
  }
}

function drawFountain(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  z: number,
  timeSec: number,
  nightFactor: number
): void {
  ctx.fillStyle = '#cbd5e1';
  ctx.beginPath();
  ctx.ellipse(cx, cy, 5.4 * z, 2.7 * z, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = '#64748b';
  ctx.lineWidth = Math.max(0.7, 0.9 * z);
  ctx.stroke();

  ctx.fillStyle = nightFactor > 0.25 ? '#7dd3fc' : '#0ea5e9';
  ctx.beginPath();
  ctx.ellipse(cx, cy - 0.3 * z, 4.1 * z, 2.0 * z, 0, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = '#e2e8f0';
  ctx.fillRect(cx - 0.8 * z, cy - 3.6 * z, 1.6 * z, 3.3 * z);
  ctx.beginPath();
  ctx.ellipse(cx, cy - 3.6 * z, 2.1 * z, 1.0 * z, 0, 0, Math.PI * 2);
  ctx.fill();

  const sprayH = (2.6 + Math.sin(timeSec * 4.2) * 0.5) * z;
  ctx.strokeStyle = 'rgba(224, 242, 254, 0.88)';
  ctx.lineWidth = Math.max(0.8, 1.0 * z);
  ctx.beginPath();
  ctx.moveTo(cx, cy - 3.8 * z);
  ctx.quadraticCurveTo(cx - 2.0 * z, cy - 3.8 * z - sprayH, cx - 2.6 * z, cy - 0.5 * z);
  ctx.moveTo(cx, cy - 3.8 * z);
  ctx.quadraticCurveTo(cx + 2.0 * z, cy - 3.8 * z - sprayH, cx + 2.6 * z, cy - 0.5 * z);
  ctx.stroke();
}

function drawWindmill(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  z: number,
  timeSec: number
): void {
  drawIsoCylinder(ctx, cx, cy, 2.8 * z, 1.4 * z, 10 * z, '#f1f5f9', '#e2e8f0', '#94a3b8');
  drawPyramidRoof(ctx, cx, cy - 1.4 * z, 6 * z, 3 * z, 10 * z, 3 * z, '#dc2626', '#991b1b');
  ctx.save();
  ctx.translate(cx, cy - 10.6 * z);
  ctx.rotate(timeSec * 1.6);
  ctx.strokeStyle = '#fde68a';
  ctx.lineWidth = Math.max(1.0, 1.25 * z);
  ctx.beginPath();
  ctx.moveTo(-4.8 * z, 0);
  ctx.lineTo(4.8 * z, 0);
  ctx.moveTo(0, -4.8 * z);
  ctx.lineTo(0, 4.8 * z);
  ctx.stroke();
  ctx.restore();
}

function drawMultiTileComplex(
  ctx: CanvasRenderingContext2D,
  state: WorldState,
  t: Tile,
  proj: LotProj,
  mw: number,
  mh: number,
  z: number,
  nightFactor: number,
  timeSec: number,
  litWin: boolean,
  archStyle: number,
  bSeed: number,
  civColor: string,
  civAccent: string,
  smokeStrength: number
): void {
  const st = t.structure;
  const era = tileStyleEra(t.structureEra, t.x, t.y);
  const isSquareBig = mw >= 2 && mh >= 2;
  const scaleFactor = clamp(Math.sqrt(mw * mh), 1.3, 3.2);

  // Helper to stamp a water tank / bulkhead / helipad on any lot sub-rect
  const addRoofPenthouse = (u0: number, v0: number, u1: number, v1: number, roofY: number, kind: 'tank' | 'hvac' | 'helipad' | 'spire') => {
    const cu = (u0 + u1) * 0.5;
    const cv = (v0 + v1) * 0.5;
    if (kind === 'tank') {
      drawIsoLotPrism(ctx, proj, u0 + 0.12, v0 + 0.12, u0 + 0.36, v0 + 0.36, 3.4 * z, z, '#cbd5e1', '#94a3b8', '#64748b', {
        yBaseOff: roofY,
        shadow: false,
      });
      const [tx, ty] = proj(u1 - 0.24, v1 - 0.24, -roofY);
      ctx.fillStyle = '#8c5832';
      ctx.fillRect(tx - 2.2 * z, ty - 5 * z, 4.4 * z, 3.8 * z);
      ctx.fillStyle = '#334155';
      ctx.beginPath();
      ctx.moveTo(tx - 2.6 * z, ty - 5 * z);
      ctx.lineTo(tx, ty - 7 * z);
      ctx.lineTo(tx + 2.6 * z, ty - 5 * z);
      ctx.closePath();
      ctx.fill();
    } else if (kind === 'hvac') {
      drawIsoLotPrism(ctx, proj, cu - 0.2, cv - 0.2, cu + 0.2, cv + 0.2, 2.4 * z, z, '#e2e8f0', '#cbd5e1', '#64748b', {
        yBaseOff: roofY,
        shadow: false,
      });
    } else if (kind === 'helipad') {
      const [hx, hy] = proj(cu, cv, -roofY);
      ctx.strokeStyle = '#facc15';
      ctx.lineWidth = Math.max(1.0, 1.3 * z);
      ctx.beginPath();
      ctx.ellipse(hx, hy, 8.5 * z, 4.2 * z, 0, 0, Math.PI * 2);
      ctx.stroke();
      ctx.strokeStyle = '#f8fafc';
      ctx.beginPath();
      ctx.moveTo(hx - 2.4 * z, hy - 1.5 * z);
      ctx.lineTo(hx - 2.4 * z, hy + 1.5 * z);
      ctx.moveTo(hx + 2.4 * z, hy - 1.5 * z);
      ctx.lineTo(hx + 2.4 * z, hy + 1.5 * z);
      ctx.moveTo(hx - 2.4 * z, hy);
      ctx.lineTo(hx + 2.4 * z, hy);
      ctx.stroke();
    } else {
      drawIsoLotPrism(ctx, proj, cu - 0.16, cv - 0.16, cu + 0.16, cv + 0.16, 4.5 * z, z, '#e2e8f0', '#94a3b8', '#475569', {
        yBaseOff: roofY,
        shadow: false,
      });
      const [sx0, sy0] = proj(cu, cv, -roofY - 4.5 * z);
      ctx.strokeStyle = '#e2e8f0';
      ctx.lineWidth = Math.max(0.9, 1.2 * z);
      ctx.beginPath();
      ctx.moveTo(sx0, sy0);
      ctx.lineTo(sx0, sy0 - 11 * z);
      ctx.stroke();
      ctx.fillStyle = nightFactor > 0.2 ? '#fb7185' : '#e11d48';
      ctx.beginPath();
      ctx.arc(sx0, sy0 - 11.4 * z, 1.4 * z, 0, Math.PI * 2);
      ctx.fill();
    }
  };

  if (st === 'house' || st === 'townhouse') {
    if (isSquareBig) {
      // Courtyard Tudor / Brownstone Manor Complex around a central fountain garden
      const hW = (9.5 + (t.level - 1) * 2.2) * z;
      drawIsoLotGable(ctx, proj, 0.12, 0.12, mw - 0.12, 0.82, hW, 4.6 * z, z, '#b45309', '#78350f', '#ede0c8', '#b89f82', {
        floors: 2,
        litWin,
        nightFactor,
        seed: bSeed,
        chimney: true,
      });
      drawIsoLotGable(ctx, proj, 0.12, 0.85, 0.78, mh - 0.14, hW * 0.9, 4.2 * z, z, '#9a3412', '#6b210d', '#f5ebd9', '#c2aa8d', {
        floors: 2,
        litWin,
        nightFactor,
        seed: bSeed + 17,
      });
      // Lush interior garden court + trees + stone fountain
      const [fx, fy] = proj(mw * 0.62, mh * 0.62);
      drawFountain(ctx, fx, fy - 1 * z, z * 0.95, timeSec, nightFactor);
      const [t1x, t1y] = proj(mw - 0.42, mh - 0.45);
      drawMiniTree(ctx, t1x, t1y, 2.3, z, state.season, bSeed);
      const [t2x, t2y] = proj(0.42, mh - 0.35);
      drawMiniTree(ctx, t2x, t2y, 2.1, z, state.season, bSeed + 3);
    } else {
      // Long 2x1 / 3x1 / 1x2 / 1x3 Rowhouses & Brownstones
      const alongU = mw >= mh;
      const count = Math.max(mw, mh);
      const pal = [
        ['#9a3412', '#7c2d12', '#e7d5be', '#bfa98d'],
        ['#334155', '#1e293b', '#c26b4a', '#8c442d'],
        ['#0f766e', '#115e59', '#f1f5f9', '#cbd5e1'],
      ];
      for (let i = 0; i < count; i++) {
        const [rL, rD, wL, wR] = pal[(bSeed + i) % pal.length];
        const a0 = i + 0.08;
        const a1 = i + 0.92;
        const hRow = (10 + ((bSeed + i * 7) % 3) * 1.6 + (t.level - 1) * 2.5) * z;
        const u0 = alongU ? a0 : 0.14;
        const v0 = alongU ? 0.14 : a0;
        const u1 = alongU ? a1 : 0.86;
        const v1 = alongU ? 0.86 : a1;
        drawIsoLotGable(ctx, proj, u0, v0, u1, v1, hRow, 4.2 * z, z, rL, rD, wL, wR, {
          floors: t.level >= 2 ? 3 : 2,
          winDensity: 3.4,
          litWin,
          nightFactor,
          seed: bSeed + i * 19,
          awningCol: i % 2 === 0 ? '#0369a1' : '#b91c1c',
          chimney: i % 2 === 0,
        });
      }
    }
    return;
  }

  if (st === 'villa') {
    // Landscaped Italianate / Mediterranean Estate Compound
    drawIsoLotGable(ctx, proj, 0.14, 0.14, mw * 0.65, mh * 0.52, 11.5 * z, 5.2 * z, z, '#c2410c', '#9a3412', '#fef3c7', '#fde68a', {
      floors: 2,
      arches: true,
      litWin,
      nightFactor,
      seed: bSeed,
      chimney: true,
    });
    if (isSquareBig) {
      drawIsoLotGable(ctx, proj, mw * 0.62, 0.18, mw - 0.16, mh * 0.48, 8.5 * z, 3.8 * z, z, '#b45309', '#78350f', '#fef9c3', '#e7d5a8', {
        floors: 1,
        litWin,
        nightFactor,
        seed: bSeed + 21,
      });
      const [px, py] = proj(mw * 0.66, mh * 0.72);
      drawDiamond(ctx, px, py - 2 * z, 18 * z, 9 * z, '#0ea5e9', '#e2e8f0', 1.2);
      drawFountain(ctx, px - 14 * z, py - 2 * z, z * 0.85, timeSec, nightFactor);
    } else {
      const [fx, fy] = proj(mw >= mh ? mw - 0.4 : 0.5, mw >= mh ? 0.5 : mh - 0.4);
      drawFountain(ctx, fx, fy - 1 * z, z * 0.8, timeSec, nightFactor);
    }
    const [tx, ty] = proj(0.28, mh - 0.28);
    drawMiniTree(ctx, tx, ty, 2.3, z, state.season, bSeed);
    return;
  }

  if (st === 'apartment') {
    const hTall = (22 + Math.max(mw, mh) * 5.2 + (t.level - 1) * 5.5) * z;
    const style = archStyle % 3;
    if (style === 0 && isSquareBig) {
      // Classic SC3K Courtyard H-Block High-Rise
      drawIsoLotPrism(ctx, proj, 0.1, 0.1, mw - 0.1, mh - 0.1, 7.5 * z, z, '#64748b', '#9a3412', '#7c2d12', {
        floors: 1,
        arches: true,
        awningCol: '#1e3a5f',
        litWin,
        nightFactor,
        seed: bSeed,
      });
      drawIsoLotPrism(ctx, proj, 0.14, 0.14, 0.92, mh - 0.16, hTall, z, '#475569', '#c26b4a', '#7c2d12', {
        yBaseOff: 7.5 * z,
        floors: 7,
        litWin,
        nightFactor,
        seed: bSeed + 11,
        spandrelCol: 'rgba(15,23,42,0.22)',
        parapetDeckCol: '#334155',
      });
      drawIsoLotPrism(ctx, proj, mw - 0.92, 0.14, mw - 0.14, mh - 0.16, hTall * 0.9, z, '#475569', '#c26b4a', '#7c2d12', {
        yBaseOff: 7.5 * z,
        floors: 6,
        litWin,
        nightFactor,
        seed: bSeed + 23,
        spandrelCol: 'rgba(15,23,42,0.22)',
        parapetDeckCol: '#334155',
      });
      addRoofPenthouse(0.14, 0.14, 0.92, mh - 0.16, 7.5 * z + hTall, 'tank');
      addRoofPenthouse(mw - 0.92, 0.14, mw - 0.14, mh - 0.16, 7.5 * z + hTall * 0.9, 'hvac');
    } else if (style === 1) {
      // Stepped Art-Deco Sandstone Slab Tower on Brick Arcade Podium
      drawIsoLotPrism(ctx, proj, 0.08, 0.08, mw - 0.08, mh - 0.08, 8.2 * z, z, '#94a3b8', '#b45309', '#78350f', {
        floors: 1,
        arches: true,
        awningCol: '#0f766e',
        litWin,
        nightFactor,
        seed: bSeed,
      });
      const ins = isSquareBig ? 0.28 : 0.16;
      drawIsoLotPrism(ctx, proj, ins, ins, mw - ins, mh - ins, hTall * 0.85, z, '#cbd5e1', '#e2c79d', '#a68961', {
        yBaseOff: 8.2 * z,
        floors: 7 + Math.round(scaleFactor),
        litWin,
        nightFactor,
        seed: bSeed + 31,
        spandrelCol: 'rgba(15,23,42,0.24)',
        parapetDeckCol: '#475569',
      });
      addRoofPenthouse(ins, ins, mw - ins, mh - ins, 8.2 * z + hTall * 0.85, isSquareBig ? 'spire' : 'tank');
    } else {
      // Twin Staggered Neo-Modernist Residential Towers + Skybridge
      drawIsoLotPrism(ctx, proj, 0.12, 0.12, mw * 0.48, mh - 0.14, hTall * 0.95, z, '#cbd5e1', '#e2e8f0', '#64748b', {
        floors: 8,
        litWin,
        nightFactor,
        seed: bSeed,
        dayGlassL: '#7dd3fc',
        dayGlassR: '#0284c7',
        spandrelCol: 'rgba(15,23,42,0.22)',
        parapetDeckCol: '#334155',
      });
      drawIsoLotPrism(ctx, proj, mw * 0.54, 0.14, mw - 0.12, mh - 0.12, hTall * 0.78, z, '#cbd5e1', '#cbd5e1', '#475569', {
        floors: 7,
        litWin,
        nightFactor,
        seed: bSeed + 41,
        dayGlassL: '#7dd3fc',
        dayGlassR: '#0369a1',
        spandrelCol: 'rgba(15,23,42,0.22)',
        parapetDeckCol: '#334155',
      });
      drawIsoLotPrism(ctx, proj, mw * 0.42, mh * 0.34, mw * 0.62, mh * 0.66, 3.6 * z, z, '#f8fafc', '#bae6fd', '#38bdf8', {
        yBaseOff: hTall * 0.48,
        floors: 1,
        litWin,
        nightFactor,
        seed: bSeed + 53,
        shadow: false,
      });
      addRoofPenthouse(0.12, 0.12, mw * 0.48, mh - 0.14, hTall * 0.95, 'hvac');
    }
    return;
  }

  if (st === 'office_tower') {
    const hTower = (28 + mw * 7 + mh * 7 + era * 2.5 + (t.level - 1) * 5) * z;
    if (archStyle % 2 === 0 && isSquareBig) {
      // Supertall Stepped Glass Corporate HQ + Pyramid Beacon Crown + Helipad
      drawIsoLotPrism(ctx, proj, 0.08, 0.08, mw - 0.08, mh - 0.08, 9.5 * z, z, '#64748b', '#94a3b8', '#334155', {
        floors: 2,
        arches: true,
        awningCol: '#0284c7',
        litWin,
        nightFactor,
        seed: bSeed,
        dayGlassL: '#7dd3fc',
        dayGlassR: '#0284c7',
      });
      drawIsoLotPrism(ctx, proj, 0.25, 0.25, mw - 0.25, mh - 0.25, hTower * 0.65, z, '#475569', '#5b8fb8', '#1e3a5f', {
        yBaseOff: 9.5 * z,
        floors: 9,
        litWin,
        nightFactor,
        seed: bSeed + 13,
        dayGlassL: '#7dd3fc',
        dayGlassR: '#0369a1',
        spandrelCol: 'rgba(15,23,42,0.3)',
      });
      const cOff = Math.min(0.65, Math.min(mw, mh) * 0.34);
      drawIsoLotPrism(ctx, proj, cOff, cOff, mw - cOff, mh - cOff, hTower * 0.4, z, '#bae6fd', '#38bdf8', '#0f172a', {
        yBaseOff: 9.5 * z + hTower * 0.65,
        floors: 5,
        litWin,
        nightFactor,
        seed: bSeed + 29,
        dayGlassL: '#bae6fd',
        dayGlassR: '#0284c7',
        spandrelCol: 'rgba(15,23,42,0.3)',
      });
      addRoofPenthouse(cOff, cOff, mw - cOff, mh - cOff, 9.5 * z + hTower * 1.05, 'spire');
      const [hx, hy] = proj(mw * 0.5, mh * 0.5, -(9.5 * z + hTower * 1.05));
      drawPyramidRoof(ctx, hx, hy, 18 * z, 9 * z, 0, 8 * z, '#bae6fd', '#0284c7');
    } else {
      // Grand Obsidian/Steel Commercial Slab with Illuminated Lobby & Helipad
      drawIsoLotPrism(ctx, proj, 0.1, 0.1, mw - 0.1, mh - 0.1, 7.5 * z, z, '#475569', '#64748b', '#1e293b', {
        floors: 1,
        awningCol: '#0284c7',
        litWin,
        nightFactor,
        seed: bSeed,
        dayGlassL: '#93c5fd',
        dayGlassR: '#1e3a8a',
      });
      drawIsoLotPrism(ctx, proj, 0.18, 0.18, mw - 0.18, mh - 0.18, hTower * 0.8, z, '#334155', '#3b6a94', '#0f172a', {
        yBaseOff: 7.5 * z,
        floors: 10 + Math.round(scaleFactor),
        litWin,
        nightFactor,
        seed: bSeed + 17,
        dayGlassL: '#7dd3fc',
        dayGlassR: '#0369a1',
        spandrelCol: 'rgba(15,23,42,0.32)',
        parapetDeckCol: '#1e293b',
      });
      addRoofPenthouse(0.18, 0.18, mw - 0.18, mh - 0.18, 7.5 * z + hTower * 0.8, isSquareBig ? 'helipad' : 'spire');
    }
    return;
  }

  if (st === 'emporium' || st === 'market' || st === 'tavern' || st === 'bank') {
    if (st === 'bank') {
      // Grand Neoclassical Exchange & Gold-Domed Rotunda
      drawIsoLotPrism(ctx, proj, 0.1, 0.1, mw - 0.1, mh - 0.1, 16 * z, z, '#f1f5f9', '#e2e8f0', '#94a3b8', {
        floors: 3,
        arches: true,
        archFill: litWin ? '#fde68a' : '#1e293b',
        litWin,
        nightFactor,
        seed: bSeed,
        parapetDeckCol: '#cbd5e1',
      });
      const [dx, dy] = proj(mw * 0.5, mh * 0.5, -16 * z);
      drawIsoDome(ctx, dx, dy, 18 * z * scaleFactor * 0.65, 9 * z * scaleFactor * 0.65, 0, 8.5 * z * scaleFactor * 0.55, '#10b981', '#065f46', '#facc15');
    } else if (st === 'market') {
      // Grand Striped Arcade Market Hall + Stalls
      drawIsoLotGable(ctx, proj, 0.12, 0.12, mw - 0.12, mh - 0.12, 8.8 * z, 5.2 * z, z, '#dc2626', '#991b1b', '#fef3c7', '#d6b384', {
        floors: 1,
        arches: true,
        awningCol: '#ea580c',
        litWin,
        nightFactor,
        seed: bSeed,
      });
    } else if (st === 'tavern') {
      // Timber-Framed Grand Coaching Inn + Copper Turret
      drawIsoLotGable(ctx, proj, 0.12, 0.14, mw - 0.14, mh - 0.12, 10.5 * z, 5.4 * z, z, '#78350f', '#451a03', '#f5deb3', '#c8a675', {
        floors: 2,
        awningCol: '#b45309',
        litWin: true,
        nightFactor: Math.max(nightFactor, 0.55),
        seed: bSeed,
        chimney: true,
      });
      const [cx0, cy0] = proj(mw - 0.25, mh - 0.25);
      drawIsoCylinder(ctx, cx0, cy0, 3.6 * z, 1.8 * z, 15 * z, '#0f766e', '#fef3c7', '#c8a675');
    } else {
      // Emporium / Grand Galleria Mall with Central Glass Atrium Barrel Roof
      drawIsoLotPrism(ctx, proj, 0.08, 0.08, mw - 0.08, mh - 0.08, 17 * z, z, '#e2e8f0', '#f1f5f9', '#cbd5e1', {
        floors: 3,
        arches: true,
        awningCol: '#e11d48',
        litWin,
        nightFactor,
        seed: bSeed,
        dayGlassL: '#bae6fd',
        dayGlassR: '#38bdf8',
        parapetDeckCol: '#475569',
      });
      drawIsoLotGable(ctx, proj, 0.28, 0.28, mw - 0.28, mh - 0.28, 2.5 * z, 5.5 * z, z, '#bae6fd', '#38bdf8', '#e0f2fe', '#7dd3fc', {
        yBaseOff: 17 * z,
        shadow: false,
      });
    }
    return;
  }

  if (st === 'hospital' || st === 'school' || st === 'academy' || st === 'university' || st === 'town_hall' || st === 'fire_station' || st === 'police_station') {
    if (st === 'hospital') {
      // Modern Clinical Hospital Campus + Ambulance Bay + Crimson Helipad
      drawIsoLotPrism(ctx, proj, 0.1, 0.1, mw - 0.1, mh - 0.1, 9 * z, z, '#f8fafc', '#f1f5f9', '#cbd5e1', {
        floors: 2,
        arches: true,
        awningCol: '#dc2626',
        litWin,
        nightFactor,
        seed: bSeed,
        dayGlassL: '#7dd3fc',
        dayGlassR: '#0284c7',
        parapetDeckCol: '#64748b',
      });
      drawIsoLotPrism(ctx, proj, 0.28, 0.22, mw - 0.28, mh - 0.34, 19 * z, z, '#94a3b8', '#e2e8f0', '#64748b', {
        yBaseOff: 9 * z,
        floors: 5,
        litWin,
        nightFactor,
        seed: bSeed + 11,
        dayGlassL: '#38bdf8',
        dayGlassR: '#0369a1',
        parapetDeckCol: '#475569',
      });
      addRoofPenthouse(0.28, 0.22, mw - 0.28, mh - 0.34, 28 * z, 'helipad');
      const [rx, ry] = proj(mw * 0.5, mh - 0.2, -9 * z);
      ctx.fillStyle = '#dc2626';
      ctx.fillRect(rx - 3.6 * z, ry - 1.1 * z, 7.2 * z, 2.2 * z);
      ctx.fillRect(rx - 1.1 * z, ry - 3.6 * z, 2.2 * z, 7.2 * z);
    } else if (st === 'fire_station') {
      drawIsoLotPrism(ctx, proj, 0.1, 0.1, mw - 0.1, mh - 0.1, 10 * z, z, '#cbd5e1', '#b91c1c', '#7f1d1d', {
        floors: 1,
        arches: true,
        archFill: '#dc2626',
        litWin,
        nightFactor,
        seed: bSeed,
        parapetDeckCol: '#475569',
      });
      drawIsoLotPrism(ctx, proj, 0.14, 0.14, 0.45, 0.45, 19 * z, z, '#f8fafc', '#dc2626', '#991b1b', {
        floors: 3,
        litWin,
        nightFactor,
        seed: bSeed + 5,
      });
    } else if (st === 'police_station') {
      drawIsoLotPrism(ctx, proj, 0.1, 0.1, mw - 0.1, mh - 0.1, 13 * z, z, '#1e3a8a', '#cbd5e1', '#64748b', {
        floors: 2,
        arches: true,
        awningCol: '#1d4ed8',
        litWin,
        nightFactor,
        seed: bSeed,
        parapetDeckCol: '#334155',
      });
      addRoofPenthouse(0.1, 0.1, mw - 0.1, mh - 0.1, 13 * z, 'spire');
    } else {
      // Town Hall / University / Academy / School Winged Brick/Limestone Campus + Dome
      const domeL = st === 'town_hall' ? '#eab308' : '#0d9488';
      const domeD = st === 'town_hall' ? '#a16207' : '#115e59';
      if (isSquareBig) {
        // Articulated U-Wing Collegiate / Civic Quadrangle + Rear Great Hall Dome + Corner Clocktower + Fountain Court
        drawIsoLotPrism(ctx, proj, 0.12, 0.12, mw - 0.12, mh * 0.48, 17 * z, z, '#94a3b8', '#c26b4a', '#7c2d12', {
          floors: 3,
          arches: true,
          awningCol: '#0f172a',
          litWin,
          nightFactor,
          seed: bSeed,
          parapetDeckCol: '#334155',
        });
        drawIsoLotGable(ctx, proj, 0.12, mh * 0.46, mw * 0.36, mh - 0.14, 12.5 * z, 5 * z, z, '#334155', '#1e293b', '#d4a373', '#9a6b48', {
          floors: 2,
          arches: true,
          litWin,
          nightFactor,
          seed: bSeed + 7,
        });
        drawIsoLotGable(ctx, proj, mw * 0.64, mh * 0.46, mw - 0.12, mh - 0.14, 12.5 * z, 5 * z, z, '#334155', '#1e293b', '#c26b4a', '#7c2d12', {
          floors: 2,
          arches: true,
          litWin,
          nightFactor,
          seed: bSeed + 19,
        });
        // Tall Brick & Limestone Belfry Clocktower
        drawIsoLotPrism(ctx, proj, mw - 0.56, 0.12, mw - 0.14, 0.54, 14 * z, z, '#cbd5e1', '#e2c79d', '#a68961', {
          yBaseOff: 17 * z,
          floors: 2,
          litWin,
          nightFactor,
          seed: bSeed + 29,
          shadow: false,
        });
        const [bx0, by0] = proj(mw - 0.35, 0.33, -31 * z);
        drawPyramidRoof(ctx, bx0, by0, 11 * z, 5.5 * z, 0, 7.5 * z, domeL, domeD);
        // Rotunda Dome centered on Rear Great Hall
        const [dx, dy] = proj(mw * 0.5, mh * 0.3, -17 * z);
        drawIsoDome(ctx, dx, dy, 16 * z * scaleFactor * 0.6, 8 * z * scaleFactor * 0.6, 0, 8.2 * z * scaleFactor * 0.52, domeL, domeD, '#fef08a');
        // Central Quad Fountain + Trees
        const [fx, fy] = proj(mw * 0.5, mh * 0.72);
        drawFountain(ctx, fx, fy - 1 * z, z * 0.9, timeSec, nightFactor);
        const [t1x, t1y] = proj(mw * 0.42, mh - 0.24);
        drawMiniTree(ctx, t1x, t1y, 2.2, z, state.season, bSeed);
        const [t2x, t2y] = proj(mw * 0.58, mh - 0.24);
        drawMiniTree(ctx, t2x, t2y, 2.2, z, state.season, bSeed + 5);
      } else {
        drawIsoLotGable(ctx, proj, 0.1, 0.12, mw - 0.1, mh - 0.12, 13 * z, 5 * z, z, '#334155', '#1e293b', '#c26b4a', '#7c2d12', {
          floors: 2,
          arches: true,
          awningCol: '#0f172a',
          litWin,
          nightFactor,
          seed: bSeed,
        });
        const [dx, dy] = proj(mw * 0.5, mh * 0.5, -18 * z);
        drawIsoDome(ctx, dx, dy, 14 * z, 7 * z, 0, 6.8 * z, domeL, domeD, '#fef08a');
      }
    }
    return;
  }

  if (st === 'warehouse' || st === 'workshop' || st === 'factory' || st === 'recycling_center' || st === 'power_plant') {
    if (st === 'power_plant') {
      drawIsoLotPrism(ctx, proj, 0.1, 0.12, mw * 0.56, mh - 0.14, 13 * z, z, '#64748b', '#475569', '#1e293b', {
        floors: 2,
        litWin,
        nightFactor,
        seed: bSeed,
        dayGlassL: '#38bdf8',
        dayGlassR: '#0369a1',
        parapetDeckCol: '#334155',
      });
      // Twin cooling towers / fusion containment domes
      for (let i = 0; i < 2; i++) {
        const [cx0, cy0] = proj(mw * 0.72, mh * (0.28 + i * 0.44));
        if (era >= 4) {
          drawIsoDome(ctx, cx0, cy0, 12 * z, 6 * z, 2 * z, 6.8 * z, '#e0f2fe', '#0284c7', '#c084fc');
        } else {
          drawIsoCylinder(ctx, cx0, cy0, 5.2 * z, 2.6 * z, 16 * z, '#94a3b8', '#cbd5e1', '#64748b');
        }
      }
      return;
    }

    if (st === 'recycling_center') {
      drawIsoLotGable(ctx, proj, 0.1, 0.1, mw * 0.64, mh - 0.1, 10 * z, 4.5 * z, z, '#16a34a', '#166534', '#e2e8f0', '#94a3b8', {
        floors: 1,
        arches: true,
        litWin,
        nightFactor,
        seed: bSeed,
      });
      const binCols: [string, string, string][] = [
        ['#38bdf8', '#0284c7', '#0369a1'],
        ['#4ade80', '#16a34a', '#15803d'],
        ['#fbbf24', '#d97706', '#b45309'],
      ];
      for (let i = 0; i < 3; i++) {
        const [bx, by] = proj(mw * 0.78, mh * (0.22 + i * 0.28));
        drawIsoCylinder(ctx, bx, by, 3.2 * z, 1.6 * z, 8 * z, binCols[i][0], binCols[i][1], binCols[i][2]);
      }
      return;
    }

    // Factory / Workshop / Warehouse with sawtooth bays, pressurized silos & smokestacks
    const bays = Math.max(1, Math.min(3, mw));
    for (let b = 0; b < bays; b++) {
      const u0 = 0.08 + b * ((mw - 0.16) / bays);
      const u1 = 0.08 + (b + 1) * ((mw - 0.16) / bays) - 0.03;
      drawIsoLotGable(
        ctx,
        proj,
        u0,
        0.12,
        u1,
        mh - 0.26,
        st === 'warehouse' ? 10.5 * z : 12.5 * z,
        4.4 * z,
        z,
        st === 'warehouse' ? '#475569' : '#78350f',
        '#334155',
        st === 'warehouse' ? '#cbd5e1' : '#9a3412',
        st === 'warehouse' ? '#64748b' : '#572814',
        { floors: 1, arches: st === 'warehouse', litWin, nightFactor, seed: bSeed + b * 9 }
      );
    }
    if (st === 'factory' || st === 'workshop') {
      for (let i = 0; i < 2; i++) {
        const [sx0, sy0] = proj(0.24 + i * (mw * 0.35), 0.2);
        drawIsoCylinder(ctx, sx0, sy0 - 10 * z, 2.2 * z, 1.1 * z, 14 * z, '#dc2626', '#9a3412', '#451a03');
        if (smokeStrength > 0.2 && z >= 0.5) {
          const puff = (timeSec * 0.8 + i * 0.45) % 1;
          ctx.fillStyle = `rgba(226, 232, 240, ${(0.45 * (1 - puff)).toFixed(2)})`;
          ctx.beginPath();
          ctx.arc(sx0 + puff * 5 * z, sy0 - (25 + puff * 9) * z, (2.2 + puff * 2.8) * z, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    } else {
      // Parked cargo containers at warehouse apron
      drawIsoLotPrism(ctx, proj, 0.2, mh - 0.22, mw * 0.55, mh - 0.08, 3.6 * z, z, '#38bdf8', '#0284c7', '#0369a1');
      drawIsoLotPrism(ctx, proj, mw * 0.6, mh - 0.22, mw - 0.14, mh - 0.08, 3.6 * z, z, '#fb923c', '#ea580c', '#9a3412');
    }
    return;
  }

  if (st === 'train_station' || st === 'transit_depot') {
    // Arched Masonry Headhouse + Frosted Iron-and-Glass Vaulted Train Shed
    drawIsoLotPrism(ctx, proj, 0.08, 0.08, mw - 0.08, mh * 0.38, 12 * z, z, '#cbd5e1', '#b45309', '#78350f', {
      floors: 2,
      arches: true,
      awningCol: '#0f766e',
      litWin,
      nightFactor,
      seed: bSeed,
    });
    drawIsoLotGable(ctx, proj, 0.12, mh * 0.36, mw - 0.12, mh - 0.1, 7.2 * z, 6.2 * z, z, '#bae6fd', '#38bdf8', '#475569', '#1e293b', {
      arches: true,
      litWin,
      nightFactor,
      seed: bSeed + 19,
    });
    return;
  }

  if (st === 'park') {
    // Grand Central Park Plaza with Central Fountain, Gazebo, Winding Paths & Blossoming Trees
    const [fx, fy] = proj(mw * 0.5, mh * 0.5);
    drawFountain(ctx, fx, fy - 1 * z, z * Math.min(1.3, scaleFactor * 0.72), timeSec, nightFactor);
    const [gx, gy] = proj(0.32, 0.32);
    drawPyramidRoof(ctx, gx, gy, 11 * z, 5.5 * z, 4.5 * z, 4 * z, '#f59e0b', '#b45309');
    for (const [tu, tv] of [
      [0.24, mh - 0.26],
      [mw - 0.26, 0.24],
      [mw - 0.26, mh - 0.26],
    ]) {
      const [tx, ty] = proj(tu, tv);
      drawMiniTree(ctx, tx, ty, 2.4, z, state.season, Math.round(tu * 7 + tv * 13));
    }
    return;
  }

  if (st === 'mayors_manor' || st === 'grand_central' || st === 'stock_exchange' || st === 'spaceport') {
    if (st === 'mayors_manor') {
      // Regal Georgian Crimson-Brick & Ivory-Quoin Governor's Mansion w/ Slate Mansard Roof, Twin Chimneys, Wrought-Iron Fence & Forecourt Fountain
      // Manicured emerald lawn + wrought-iron perimeter fence posts
      fillQuad(
        ctx,
        proj(0.08, 0.08),
        proj(mw - 0.08, 0.08),
        proj(mw - 0.08, mh - 0.08),
        proj(0.08, mh - 0.08),
        'rgba(22, 163, 74, 0.34)',
        '#1e293b',
        1.1 * z
      );
      const wallH = 12 * z;
      drawIsoLotGable(ctx, proj, 0.16, 0.14, mw - 0.16, mh * 0.62, wallH, 5.2 * z, z, '#1e293b', '#0f172a', '#b91c1c', '#7f1d1d', {
        floors: 3,
        arches: true,
        litWin: true,
        nightFactor: Math.max(0.35, nightFactor),
        seed: bSeed,
        awningCol: '#f8fafc',
        chimney: true,
      });
      // Symmetrical second red-brick chimney + golden rooftop cupola
      drawIsoLotPrism(ctx, proj, mw - 0.34, 0.18, mw - 0.2, 0.32, 5.5 * z, z, '#cbd5e1', '#991b1b', '#7f1d1d', {
        yBaseOff: wallH + 2 * z,
        shadow: false,
      });
      const [cupX, cupY] = proj(mw * 0.5, mh * 0.38, -(wallH + 5.2 * z));
      drawPyramidRoof(ctx, cupX, cupY, 8.5 * z, 4.2 * z, 0, 5.5 * z, '#eab308', '#a16207');
      // White classical pediment portico + semicircular gravel carriage drive & fountain
      const [portX, portY] = proj(mw * 0.5, mh * 0.65);
      drawGableHouse(ctx, portX, portY, 9.5 * z, 4.8 * z, 6.5 * z, 3.2 * z, '#334155', '#1e293b', '#ffffff', '#e2e8f0', {
        doorColor: '#78350f',
      });
      const [fx, fy] = proj(mw * 0.5, mh - 0.22);
      drawFountain(ctx, fx, fy, z * 0.95, timeSec, nightFactor);
      for (const [tu, tv] of [
        [0.2, mh - 0.2],
        [mw - 0.2, mh - 0.2],
      ]) {
        const [tx, ty] = proj(tu, tv);
        drawMiniTree(ctx, tx, ty, 2.3, z, state.season, 2);
      }
      return;
    }
    if (st === 'grand_central') {
      // Beaux-Arts Sandstone Headhouse + Wide Verdigris-Copper & Glass Barrel-Vaulted Train Shed + Golden Station Clock
      const headH = 13.5 * z;
      drawIsoLotPrism(ctx, proj, 0.08, mh * 0.44, mw - 0.08, mh - 0.1, headH, z, '#0f766e', '#ede0c8', '#bfa988', {
        floors: 2,
        arches: true,
        archFill: litWin ? '#fde68a' : '#38bdf8',
        litWin: true,
        nightFactor: Math.max(0.45, nightFactor),
        seed: bSeed,
        awningCol: '#0d9488',
      });
      // Arched Copper & Skylight Barrel-Vaulted Train Shed behind headhouse
      const [shX, shY] = proj(mw * 0.5, mh * 0.28);
      const shedW = 19 * z * Math.min(1.6, mw * 0.65);
      drawBuildingShadow(ctx, shX, shY, shedW, shedW * 0.5, 13 * z, nightFactor);
      drawIsoBox(ctx, shX, shY, shedW, shedW * 0.5, 8.5 * z, '#115e59', '#cbd5e1', '#64748b', '#14b8a6');
      ctx.fillStyle = '#0d9488';
      ctx.strokeStyle = '#99f6e4';
      ctx.lineWidth = Math.max(1.0, 1.3 * z);
      ctx.beginPath();
      ctx.ellipse(shX, shY - 8.5 * z, shedW * 0.48, 6.8 * z, 0, Math.PI, 0);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      // Gleaming departure rail tracks emerging at rear edge
      for (const trU of [mw * 0.35, mw * 0.65]) {
        const [r0x, r0y] = proj(trU, 0.03);
        const [r1x, r1y] = proj(trU, 0.2);
        ctx.strokeStyle = '#94a3b8';
        ctx.lineWidth = 1.4 * z;
        ctx.beginPath();
        ctx.moveTo(r0x, r0y);
        ctx.lineTo(r1x, r1y);
        ctx.stroke();
      }
      // Signature Illuminated Tiffany Gold Clock & Winged Pediment on front cornice
      const [clkX, clkY] = proj(mw * 0.5, mh - 0.1, -headH);
      drawPyramidRoof(ctx, clkX, clkY + 2 * z, 11 * z, 5.5 * z, 0, 4.5 * z, '#14b8a6', '#115e59');
      ctx.fillStyle = '#fef08a';
      ctx.strokeStyle = '#b45309';
      ctx.lineWidth = 1.2 * z;
      ctx.beginPath();
      ctx.arc(clkX, clkY - 0.5 * z, 3.0 * z, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.strokeStyle = '#78350f';
      ctx.lineWidth = 0.9 * z;
      ctx.beginPath();
      ctx.moveTo(clkX, clkY - 0.5 * z);
      ctx.lineTo(clkX, clkY - 2.4 * z);
      ctx.moveTo(clkX, clkY - 0.5 * z);
      ctx.lineTo(clkX + 1.6 * z, clkY - 0.5 * z);
      ctx.stroke();
      return;
    }
    if (st === 'stock_exchange') {
      // Stepped Obsidian & Champagne-Gold Bullion Skyscraper + Classical Marble Temple Portico + Stock Ticker + Charging Bull
      const podiumH = 10.5 * z;
      const towerH = 23 * z;
      drawIsoLotPrism(ctx, proj, 0.12, 0.12, mw - 0.12, mh * 0.78, podiumH, z, '#ca8a04', '#f8fafc', '#cbd5e1', {
        floors: 2,
        arches: true,
        litWin,
        nightFactor,
        seed: bSeed,
      });
      drawIsoLotPrism(ctx, proj, 0.24, 0.18, mw - 0.24, mh * 0.62, towerH, z, '#eab308', '#0f172a', '#020617', {
        yBaseOff: podiumH,
        floors: 7,
        litWin: true,
        nightFactor: Math.max(0.45, nightFactor),
        seed: bSeed + 19,
        dayGlassL: '#fde047',
        dayGlassR: '#b45309',
      });
      const [tx0, ty0] = proj(mw * 0.5, mh * 0.4, -(podiumH + towerH));
      drawPyramidRoof(ctx, tx0, ty0, 13 * z, 6.5 * z, 0, 6.5 * z, '#fde047', '#b45309');
      // Glowing Emerald & Gold LED Stock Ticker Ribbon across mezzanine
      const [tkL, tkLY] = proj(0.12, mh * 0.78, -podiumH * 0.72);
      const [tkF, tkFY] = proj(mw - 0.12, mh * 0.78, -podiumH * 0.72);
      ctx.strokeStyle = '#090d16';
      ctx.lineWidth = Math.max(2.2, 3.0 * z);
      ctx.beginPath();
      ctx.moveTo(tkL, tkLY);
      ctx.lineTo(tkF, tkFY);
      ctx.stroke();
      ctx.strokeStyle = Math.floor(timeSec * 3) % 2 === 0 ? '#4ade80' : '#fbbf24';
      ctx.lineWidth = Math.max(1.0, 1.4 * z);
      ctx.setLineDash([2.2 * z, 1.6 * z]);
      ctx.beginPath();
      ctx.moveTo(tkL, tkLY);
      ctx.lineTo(tkF, tkFY);
      ctx.stroke();
      ctx.setLineDash([]);
      // Classical White Marble Pediment Temple Front + Golden Charging Bull Statue
      const [ptX, ptY] = proj(mw * 0.45, mh * 0.82);
      drawGableHouse(ctx, ptX, ptY, 12 * z, 6 * z, 7.5 * z, 3.8 * z, '#eab308', '#a16207', '#ffffff', '#e2e8f0', {
        doorColor: '#0f172a',
      });
      const [bullX, bullY] = proj(mw * 0.78, mh * 0.86);
      drawIsoBox(ctx, bullX, bullY, 5.5 * z, 2.8 * z, 2.2 * z, '#64748b', '#475569', '#1e293b');
      ctx.fillStyle = '#fbbf24';
      ctx.beginPath();
      ctx.ellipse(bullX, bullY - 3.6 * z, 2.8 * z, 1.6 * z, -0.15, 0, Math.PI * 2);
      ctx.fill();
      return;
    }
    // Astral Spaceport: Scorched Flame-Trench Pad + Crimson Umbilical Gantry + Starship + LOX Spheres + Deep-Space Dish
    drawIsoLotPrism(ctx, proj, 0.1, 0.14, mw * 0.48, mh * 0.68, 9.5 * z, z, '#38bdf8', '#e2e8f0', '#64748b', {
      floors: 2,
      litWin: true,
      nightFactor: Math.max(0.5, nightFactor),
      seed: bSeed,
      dayGlassL: '#7dd3fc',
      dayGlassR: '#0284c7',
    });
    // White Deep-Space Parabolic Radar Dish on Mission Control roof
    const [radX, radY] = proj(mw * 0.28, mh * 0.38, -9.5 * z);
    ctx.strokeStyle = '#f8fafc';
    ctx.fillStyle = '#e0f2fe';
    ctx.lineWidth = 1.2 * z;
    ctx.beginPath();
    ctx.arc(radX, radY - 3.5 * z, 4.2 * z, Math.PI * 0.85, Math.PI * 1.95);
    ctx.fill();
    ctx.stroke();
    // Twin Spherical White LOX Propellant Tanks
    for (const tankV of [0.76, 0.9]) {
      const [tx, ty] = proj(0.24, mh * tankV);
      ctx.fillStyle = '#f8fafc';
      ctx.strokeStyle = '#94a3b8';
      ctx.lineWidth = 0.9 * z;
      ctx.beginPath();
      ctx.arc(tx, ty - 3.2 * z, 3.2 * z, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }
    const [rx, ry] = proj(mw * 0.74, mh * 0.56);
    // Scorched octagonal launch flame-trench apron
    drawDiamond(ctx, rx, ry - 4.5 * z, 18 * z, 9 * z, '#334155', '#f59e0b', 1.0 * z);
    // Steel launch umbilical gantry
    ctx.strokeStyle = '#ef4444';
    ctx.lineWidth = Math.max(1.1, 1.5 * z);
    ctx.beginPath();
    ctx.moveTo(rx - 6 * z, ry);
    ctx.lineTo(rx - 6 * z, ry - 32 * z);
    ctx.moveTo(rx - 6 * z, ry - 18 * z);
    ctx.lineTo(rx - 1 * z, ry - 18 * z);
    ctx.moveTo(rx - 6 * z, ry - 27 * z);
    ctx.lineTo(rx - 1 * z, ry - 27 * z);
    ctx.stroke();
    // Reusable White & Black Orbital Starship + Cryogenic Vapor Plume
    drawIsoCylinder(ctx, rx, ry, 3.8 * z, 1.9 * z, 29 * z, '#f8fafc', '#ffffff', '#1e293b');
    drawPyramidRoof(ctx, rx, ry - 1.9 * z, 7.6 * z, 3.8 * z, 29 * z, 8 * z, '#38bdf8', '#0f172a');
    const glow = 2.6 + 0.9 * Math.sin(timeSec * 5);
    ctx.fillStyle = 'rgba(56, 189, 248, 0.82)';
    ctx.beginPath();
    ctx.arc(rx, ry + 1 * z, glow * z, 0, Math.PI * 2);
    ctx.fill();
    const vap = (timeSec * 1.1) % 1;
    ctx.fillStyle = `rgba(241, 245, 249, ${(0.55 * (1 - vap)).toFixed(2)})`;
    ctx.beginPath();
    ctx.arc(rx + (2.5 + vap * 5) * z, ry - (4 + vap * 5) * z, (2.2 + vap * 2.5) * z, 0, Math.PI * 2);
    ctx.fill();
    return;
  }

  if (st === 'wonder') {
    // Monumental 3-Tier Hanging Gardens & Golden Sun Ziggurat w/ Waterfalls, 4 Obelisks & Solar Astrolabe Crown
    const t1H = 8.5 * z * Math.min(1.35, scaleFactor * 0.72);
    const t2H = 7.5 * z * Math.min(1.35, scaleFactor * 0.72);
    const t3H = 6.5 * z * Math.min(1.35, scaleFactor * 0.72);
    drawIsoLotPrism(ctx, proj, 0.08, 0.08, mw - 0.08, mh - 0.08, t1H, z, '#16a34a', '#f8fafc', '#cbd5e1', {
      arches: true,
      archFill: '#1d4ed8',
      trimCol: '#eab308',
    });
    drawIsoLotPrism(ctx, proj, 0.22, 0.22, mw - 0.22, mh - 0.22, t2H, z, '#22c55e', '#fef9c3', '#fde047', {
      yBaseOff: t1H,
      arches: true,
      archFill: '#0284c7',
      trimCol: '#ca8a04',
      shadow: false,
    });
    drawIsoLotPrism(ctx, proj, 0.34, 0.34, mw - 0.34, mh - 0.34, t3H, z, '#fde047', '#ffffff', '#e2e8f0', {
      yBaseOff: t1H + t2H,
      shadow: false,
      trimCol: '#b45309',
    });
    // Cascading azure waterfall ribbons down front terraces
    const [wfTopX, wfTopY] = proj(mw * 0.5, mh - 0.22, -(t1H + t2H));
    const [wfBotX, wfBotY] = proj(mw * 0.5, mh - 0.06, 0);
    ctx.strokeStyle = '#38bdf8';
    ctx.lineWidth = Math.max(1.8, 2.6 * z);
    ctx.beginPath();
    ctx.moveTo(wfTopX, wfTopY);
    ctx.lineTo(wfBotX, wfBotY);
    ctx.stroke();
    // 4 Corner Golden Obelisks + Eternal Braziers
    for (const [ou, ov] of [
      [0.12, 0.12],
      [mw - 0.12, 0.12],
      [0.12, mh - 0.12],
      [mw - 0.12, mh - 0.12],
    ]) {
      const [ox, oy] = proj(ou, ov, -t1H);
      drawPyramidRoof(ctx, ox, oy, 4.6 * z, 2.3 * z, 0, 9.5 * z, '#fde047', '#b45309');
    }
    // Levitating Radiant Solar Astrolabe Crown
    const [crX, crY] = proj(mw * 0.5, mh * 0.5, -(t1H + t2H + t3H + 6.5 * z));
    const pulse = 5.5 * z + Math.sin(timeSec * 3.5) * 1.6 * z;
    ctx.strokeStyle = '#fde047';
    ctx.lineWidth = 1.5 * z;
    ctx.beginPath();
    ctx.arc(crX, crY, pulse, 0, Math.PI * 2);
    ctx.stroke();
    ctx.fillStyle = '#fef08a';
    ctx.beginPath();
    ctx.arc(crX, crY, 3.2 * z, 0, Math.PI * 2);
    ctx.fill();
    return;
  }

  if (st === 'shrine') {
    // Sacred Sun-Sanctuary Precinct w/ Stepped Marble Colonnade, Crimson-Gold Sanctuary Hall, Torii Gate & Blazing Altar
    const roofL = era >= 5 ? '#a855f7' : '#dc2626';
    const roofD = era >= 5 ? '#6b21a8' : '#991b1b';
    drawIsoLotPrism(ctx, proj, 0.12, 0.12, mw - 0.12, mh * 0.68, 3.8 * z, z, '#f8fafc', '#e2e8f0', '#cbd5e1', {
      trimCol: '#facc15',
    });
    drawIsoLotGable(ctx, proj, 0.2, 0.18, mw - 0.2, mh * 0.62, 9.5 * z, 5.8 * z, z, roofL, roofD, '#ffffff', '#e2e8f0', {
      yBaseOff: 3.8 * z,
      floors: 1,
      arches: true,
      archFill: '#facc15',
      litWin: true,
      nightFactor: Math.max(0.5, nightFactor),
      seed: bSeed,
      shadow: false,
    });
    // Sacred Blazing Courtyard Altar Brazier + Ceremonial Crimson Torii Gate
    const [altX, altY] = proj(mw * 0.5, mh * 0.8);
    drawIsoCylinder(ctx, altX, altY, 3.2 * z, 1.6 * z, 3.4 * z, '#facc15', '#fde047', '#b45309');
    ctx.fillStyle = '#f97316';
    ctx.beginPath();
    ctx.arc(altX, altY - 4.5 * z, (2.2 + Math.sin(timeSec * 8) * 0.4) * z, 0, Math.PI * 2);
    ctx.fill();
    const [gL, gLY] = proj(mw * 0.36, mh - 0.08);
    const [gR, gRY] = proj(mw * 0.64, mh - 0.08);
    ctx.strokeStyle = '#dc2626';
    ctx.lineWidth = Math.max(1.4, 2.0 * z);
    ctx.beginPath();
    ctx.moveTo(gL, gLY);
    ctx.lineTo(gL, gLY - 9.5 * z);
    ctx.moveTo(gR, gRY);
    ctx.lineTo(gR, gRY - 9.5 * z);
    ctx.moveTo(gL - 2.2 * z, gLY - 9.5 * z);
    ctx.lineTo(gR + 2.2 * z, gRY - 9.5 * z);
    ctx.stroke();
    return;
  }

  if (st === 'amphitheater') {
    // True Open-Air Semicircular Greco-Roman Stepped Stone Seating Bowl + Mosaic Stage + Crimson Velarium Sails
    const [cx0, cy0] = proj(mw * 0.5, mh * 0.54);
    const rx = 18 * z * Math.min(1.65, mw * 0.65);
    const ry = rx * 0.52;
    // Outer curved travertine retaining wall + 3 stepped concentric seating tiers
    for (let tier = 0; tier < 4; tier++) {
      const frac = 1 - tier * 0.17;
      ctx.fillStyle = tier === 0 ? '#bfa988' : tier % 2 === 1 ? '#f5ebd6' : '#e2d2b5';
      ctx.strokeStyle = '#78350f';
      ctx.lineWidth = Math.max(0.7, 0.95 * z);
      ctx.beginPath();
      ctx.ellipse(cx0, cy0 - (4 - tier) * 2.1 * z, rx * frac, ry * frac, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }
    // Circular Terracotta & Gold Mosaic Orchestra Stage Floor
    ctx.fillStyle = '#d97706';
    ctx.strokeStyle = '#fef08a';
    ctx.lineWidth = 1.1 * z;
    ctx.beginPath();
    ctx.ellipse(cx0, cy0 - 1.5 * z, rx * 0.34, ry * 0.34, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    // Rear Columned Roman Scaenae Stage Wall + Crimson Velarium Canopy
    drawIsoLotPrism(ctx, proj, 0.2, 0.1, mw - 0.2, 0.34, 11.5 * z, z, '#b91c1c', '#ede0c8', '#bfa988', {
      arches: true,
      archFill: '#fde047',
      awningCol: '#dc2626',
    });
    return;
  }

  if (st === 'mage_tower') {
    // Obsidian & Amethyst Conclave Spire encircled by Glowing Arcane Rune Ring & 3 Orbiting Mana Crystals
    const [cx0, cy0] = proj(mw * 0.5, mh * 0.52);
    const ringR = 15 * z * Math.min(1.5, Math.min(mw, mh) * 0.62);
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.8)';
    ctx.lineWidth = Math.max(1.1, 1.5 * z);
    ctx.beginPath();
    ctx.ellipse(cx0, cy0, ringR, ringR * 0.5, 0, 0, Math.PI * 2);
    ctx.stroke();
    const spireH = (20 + era * 2.5) * z;
    drawIsoCylinder(ctx, cx0, cy0, 6.2 * z, 3.1 * z, spireH, '#c084fc', '#312e81', '#1e1b4b');
    drawPyramidRoof(ctx, cx0, cy0 - 3.1 * z, 13 * z, 6.5 * z, spireH, 8.5 * z, '#a855f7', '#4c1d95');
    // 3 Orbiting Levitating Mana Crystals
    for (let i = 0; i < 3; i++) {
      const ang = timeSec * 1.4 + (i * Math.PI * 2) / 3;
      const kx = cx0 + Math.cos(ang) * ringR * 0.78;
      const ky = cy0 + Math.sin(ang) * ringR * 0.39 - (6 + Math.sin(timeSec * 3 + i) * 1.8) * z;
      drawPyramidRoof(ctx, kx, ky, 4.2 * z, 2.1 * z, 0, 5.2 * z, i % 2 === 0 ? '#38bdf8' : '#e879f9', '#581c87');
    }
    const orbY = cy0 - spireH - 10.5 * z + Math.sin(timeSec * 4) * 1.6 * z;
    ctx.fillStyle = '#e879f9';
    ctx.beginPath();
    ctx.arc(cx0, orbY, 2.8 * z, 0, Math.PI * 2);
    ctx.fill();
    return;
  }

  if (st === 'forge') {
    // Heavy Basalt & Iron Siege Foundry w/ Molten Lava Smelting Channel, Twin Blast Furnaces & Siege Arsenal Yard
    const ember = 0.78 + Math.sin(timeSec * 9 + t.x) * 0.22;
    drawIsoLotPrism(ctx, proj, 0.1, 0.12, mw * 0.62, mh * 0.68, 11.5 * z, z, '#292524', '#57534e', '#1c1917', {
      floors: 1,
      arches: true,
      archFill: `rgba(249, 115, 22, ${ember.toFixed(2)})`,
      litWin: true,
      nightFactor: 0.75,
      seed: bSeed,
    });
    // Twin Banded Iron Blast Furnaces belching smoke & glowing slag
    for (let i = 0; i < 2; i++) {
      const [fx0, fy0] = proj(0.24 + i * (mw * 0.24), 0.24, -11.5 * z);
      drawIsoCylinder(ctx, fx0, fy0, 3.2 * z, 1.6 * z, 11 * z, '#ea580c', '#44403c', '#1c1917');
      drawChimneySmoke(ctx, fx0, fy0 - 11.5 * z, z, timeSec, i * 0.4 + t.x * 0.15, 1.35);
    }
    // Open Molten-Orange Lava Smelting Trough + Iron Anvil & Cannonball Stack in Arsenal Yard
    fillQuad(
      ctx,
      proj(mw * 0.64, 0.22),
      proj(mw - 0.12, 0.22),
      proj(mw - 0.12, mh * 0.56),
      proj(mw * 0.64, mh * 0.56),
      `rgba(249, 115, 22, ${ember.toFixed(2)})`,
      '#44403c',
      1.2 * z
    );
    const [anvX, anvY] = proj(mw * 0.5, mh * 0.82);
    drawIsoBox(ctx, anvX, anvY, 6.5 * z, 3.2 * z, 3.5 * z, '#94a3b8', '#475569', '#0f172a');
    return;
  }

  if (st === 'barracks') {
    // Crenellated Crimson-and-Slate Garrison Compound + Sandy Parade Drill Ground w/ Archery Targets & War Standards
    fillQuad(
      ctx,
      proj(0.1, mh * 0.48),
      proj(mw - 0.1, mh * 0.48),
      proj(mw - 0.1, mh - 0.08),
      proj(0.1, mh - 0.08),
      'rgba(217, 179, 130, 0.78)',
      '#78350f',
      0.9 * z
    );
    drawIsoLotGable(ctx, proj, 0.1, 0.1, mw - 0.1, mh * 0.5, 11.5 * z, 4.8 * z, z, '#b91c1c', '#7f1d1d', '#cbd5e1', '#64748b', {
      floors: 2,
      arches: true,
      awningCol: civColor,
      litWin,
      nightFactor,
      seed: bSeed,
    });
    // Corner crenellated guard turret + fluttering realm war banner
    drawIsoLotPrism(ctx, proj, 0.1, 0.1, 0.42, 0.42, 16.5 * z, z, civColor, '#e2e8f0', '#64748b', {
      floors: 2,
      litWin,
      nightFactor,
      seed: bSeed + 5,
    });
    const [flgX, flgY] = proj(0.26, 0.26, -16.5 * z);
    ctx.strokeStyle = '#f8fafc';
    ctx.lineWidth = 1.1 * z;
    ctx.beginPath();
    ctx.moveTo(flgX, flgY);
    ctx.lineTo(flgX, flgY - 7 * z);
    ctx.stroke();
    ctx.fillStyle = civColor;
    ctx.fillRect(flgX, flgY - 7 * z, 5.5 * z, 3.2 * z);
    // Bullseye Archery Targets & Striped Command Tent on the drill yard
    for (const tu of [0.3, 0.55]) {
      const [tgX, tgY] = proj(mw * tu, mh * 0.78);
      ctx.fillStyle = '#ef4444';
      ctx.beginPath();
      ctx.arc(tgX, tgY - 2.6 * z, 2.5 * z, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.arc(tgX, tgY - 2.6 * z, 1.4 * z, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#ef4444';
      ctx.beginPath();
      ctx.arc(tgX, tgY - 2.6 * z, 0.65 * z, 0, Math.PI * 2);
      ctx.fill();
    }
    const [tntX, tntY] = proj(mw * 0.8, mh * 0.76);
    drawPyramidRoof(ctx, tntX, tntY, 8.5 * z, 4.2 * z, 0, 5.2 * z, civColor, '#991b1b');
    return;
  }

  if (st === 'watchtower') {
    // Fortified Bastion Watchtower Battery w/ Machicolated Corbels, Beacon Brazier & Rooftop Ballista / Laser Turrets
    drawIsoLotPrism(ctx, proj, 0.14, 0.14, mw - 0.14, mh - 0.14, 7.5 * z, z, '#475569', '#94a3b8', '#334155', {
      arches: true,
    });
    const towers: Array<[number, number]> = isSquareBig
      ? [
          [0.28, 0.28],
          [mw - 0.28, mh - 0.28],
        ]
      : [[mw * 0.5, mh * 0.5]];
    for (const [tu, tv] of towers) {
      const [tx, ty] = proj(tu, tv, -7.5 * z);
      drawIsoCylinder(ctx, tx, ty, 5.2 * z, 2.6 * z, 15 * z, '#64748b', '#cbd5e1', '#475569');
      drawIsoBox(ctx, tx, ty - 15 * z, 12.5 * z, 6.2 * z, 2.8 * z, '#334155', '#94a3b8', '#475569', civColor);
      ctx.strokeStyle = era >= 4 ? '#38bdf8' : '#fde047';
      ctx.lineWidth = Math.max(1.3, 1.8 * z);
      ctx.beginPath();
      ctx.moveTo(tx, ty - 18.2 * z);
      ctx.lineTo(tx + 6.5 * z, ty - 21 * z);
      ctx.stroke();
    }
    return;
  }

  if (st === 'citadel') {
    // Vauban Angled Star-Bastion Fortress w/ 4 Diamond Corner Bastions, Central Command Keep & Dual Heavy Artillery
    drawIsoLotPrism(ctx, proj, 0.16, 0.16, mw - 0.16, mh - 0.16, 10.5 * z, z, '#334155', '#94a3b8', '#475569', {
      arches: true,
      trimCol: '#eab308',
    });
    // 4 Projecting Diamond Star-Bastions at corners
    for (const [bu, bv] of [
      [0.06, 0.06],
      [mw - 0.34, 0.06],
      [0.06, mh - 0.34],
      [mw - 0.34, mh - 0.34],
    ]) {
      drawIsoLotPrism(ctx, proj, bu, bv, bu + 0.28, bv + 0.28, 12 * z, z, civColor, '#cbd5e1', '#475569', {
        trimCol: '#fde047',
      });
    }
    // Central Armored Command Keep + Dual Heavy Artillery Barrels + Golden Pennant
    drawIsoLotPrism(ctx, proj, mw * 0.3, mh * 0.3, mw * 0.7, mh * 0.7, 13 * z, z, '#1e293b', '#e2e8f0', '#64748b', {
      yBaseOff: 10.5 * z,
      floors: 2,
      litWin: true,
      nightFactor: Math.max(0.45, nightFactor),
      seed: bSeed,
      shadow: false,
      trimCol: '#fde047',
    });
    const [kpX, kpY] = proj(mw * 0.5, mh * 0.5, -23.5 * z);
    ctx.strokeStyle = era >= 4 ? '#38bdf8' : '#f59e0b';
    ctx.lineWidth = Math.max(1.5, 2.2 * z);
    ctx.beginPath();
    ctx.moveTo(kpX - 2 * z, kpY);
    ctx.lineTo(kpX - 9 * z, kpY - 3 * z);
    ctx.moveTo(kpX + 2 * z, kpY);
    ctx.lineTo(kpX + 9 * z, kpY - 3 * z);
    ctx.stroke();
    ctx.strokeStyle = '#fde047';
    ctx.lineWidth = 1.2 * z;
    ctx.beginPath();
    ctx.moveTo(kpX, kpY);
    ctx.lineTo(kpX, kpY - 9 * z);
    ctx.stroke();
    ctx.fillStyle = civColor;
    ctx.fillRect(kpX, kpY - 9 * z, 6.5 * z, 3.6 * z);
    return;
  }

  // Fallback unified complex (farm, granary, harbor)
  drawIsoLotGable(ctx, proj, 0.12, 0.12, mw - 0.12, mh - 0.12, 12 * z, 5 * z, z, civColor, civAccent, '#e2e8f0', '#94a3b8', {
    floors: 2,
    arches: true,
    litWin,
    nightFactor,
    seed: bSeed,
    chimney: st === 'farm',
  });
  if (st === 'farm') {
    const [wx, wy] = proj(mw - 0.28, mh - 0.28);
    drawWindmill(ctx, wx, wy, z, timeSec);
  }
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

function drawParcelPad(
  ctx: CanvasRenderingContext2D,
  sx: number,
  sy: number,
  w: number,
  h: number,
  fill: string,
  trim?: string,
  scale = 0.78
): void {
  const pw = w * scale;
  const ph = h * scale;
  const py = sy + (h - ph) * 0.5;
  drawDiamond(ctx, sx, py, pw, ph, fill, trim ?? 'rgba(30, 41, 59, 0.58)', 0.9);
  const hw = pw * 0.5;
  const hh = ph * 0.5;
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.28)';
  ctx.lineWidth = Math.max(0.55, pw * 0.015);
  ctx.beginPath();
  ctx.moveTo(sx - hw * 0.9, py + hh);
  ctx.lineTo(sx, py + hh * 0.1);
  ctx.lineTo(sx + hw * 0.9, py + hh);
  ctx.stroke();
}

function drawMiniTree(
  ctx: CanvasRenderingContext2D,
  tx: number,
  ty: number,
  r: number,
  z: number,
  season: string,
  variant: number
): void {
  const cr = r * z;
  // SE directional cast shadow
  ctx.fillStyle = 'rgba(10, 18, 12, 0.24)';
  ctx.beginPath();
  ctx.ellipse(tx + cr * 0.45, ty + 1.1 * z, cr * 0.95, cr * 0.44, 0.18, 0, Math.PI * 2);
  ctx.fill();

  // Two-tone bark trunk
  ctx.fillStyle = '#4a3222';
  ctx.fillRect(tx - 0.85 * z, ty - 2.4 * z, 1.7 * z, 3.4 * z);
  ctx.fillStyle = '#2d1c12';
  ctx.fillRect(tx, ty - 2.4 * z, 0.85 * z, 3.4 * z);

  if (variant % 3 === 1) {
    const cDark =
      season === 'Winter' ? '#25423b' : season === 'Autumn' ? '#1f4428' : '#153a21';
    const cLight =
      season === 'Winter' ? '#4f7a6f' : season === 'Autumn' ? '#33693c' : '#286438';
    const tierH = cr * 1.15;
    for (let t = 0; t < 2; t++) {
      const baseY = ty - (1.8 + t * r * 0.72) * z;
      const topY = baseY - tierH * (t === 0 ? 1.15 : 1.05);
      const halfW = cr * (t === 0 ? 0.95 : 0.72);
      ctx.beginPath();
      ctx.moveTo(tx, topY);
      ctx.lineTo(tx - halfW, baseY);
      ctx.lineTo(tx, baseY + halfW * 0.18);
      ctx.closePath();
      ctx.fillStyle = cLight;
      ctx.fill();

      ctx.beginPath();
      ctx.moveTo(tx, topY);
      ctx.lineTo(tx, baseY + halfW * 0.18);
      ctx.lineTo(tx + halfW, baseY);
      ctx.closePath();
      ctx.fillStyle = cDark;
      ctx.fill();
    }
    return;
  }

  // Multi-lobed painterly SC3K deciduous crown (6 soft overlapping puffs, NO black circle outline)
  const palettes: [string, string, string, string, string][] =
    season === 'Autumn'
      ? [
          ['#1b401e', '#2f6b2b', '#4d8838', '#76aa46', '#98c860'],
          ['#1d4420', '#336e2f', '#528e3c', '#7ab04a', '#a2d068'],
          ['#183a22', '#2a5f32', '#478042', '#6da252', '#8ec26c'],
          ['#6e2c14', '#9c4218', '#c66824', '#de8d32', '#f0b24a'],
        ]
      : season === 'Winter'
        ? [
            ['#1e3a34', '#335c52', '#4c786e', '#7da89c', '#cbd5e1'],
            ['#243b4a', '#44687d', '#5c8298', '#93c5fd', '#e2e8f0'],
            ['#1f3c32', '#3d665b', '#578276', '#a7f3d0', '#e2e8f0'],
            ['#2c3e50', '#506b82', '#6a869c', '#cbd5e1', '#f1f5f9'],
          ]
        : [
            ['#1b401e', '#2f6b2b', '#55963c', '#8bc34a', '#b2df6b'],
            ['#1e451e', '#34742e', '#5ca042', '#8cc24c', '#b4de70'],
            ['#173a21', '#286032', '#498642', '#7ab852', '#a6d672'],
            ['#224a1c', '#3c782a', '#63a03e', '#94ca52', '#bce478'],
          ];

  const [cDeep, cDark, cMid, cHi, cTip] = palettes[variant % palettes.length];
  const cy = ty - 4.0 * z;
  const puff = (dx: number, dy: number, radFrac: number, col: string) => {
    ctx.fillStyle = col;
    ctx.beginPath();
    ctx.arc(tx + cr * dx, cy + cr * dy, cr * radFrac, 0, Math.PI * 2);
    ctx.fill();
  };
  puff(0.18, 0.16, 0.94, cDeep);
  puff(-0.18, 0.08, 0.86, cDark);
  puff(0.32, -0.05, 0.72, cDark);
  puff(-0.04, -0.14, 0.84, cMid);
  puff(-0.24, -0.26, 0.62, cHi);
  puff(-0.34, -0.38, 0.38, cTip);
}

function drawChimneySmoke(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  z: number,
  timeSec: number,
  seed: number,
  strength = 1
): void {
  for (let i = 0; i < 2; i++) {
    const phase = (((timeSec * 0.55 + i * 0.48 + seed) % 1) + 1) % 1;
    const alpha = clamp(0.34 * strength * (1 - phase), 0, 0.75);
    ctx.fillStyle = `rgba(226, 232, 240, ${alpha.toFixed(2)})`;
    ctx.beginPath();
    ctx.arc(x + phase * 4.5 * z, y - phase * 8.5 * z, Math.max(0.4, (1.2 + phase * 1.9) * z), 0, Math.PI * 2);
    ctx.fill();
  }
}

function drawWaterMicroLife(
  ctx: CanvasRenderingContext2D,
  state: WorldState,
  t: Tile,
  sx: number,
  sy: number,
  w: number,
  h: number,
  z: number,
  nightFactor: number,
  timeSec: number
): void {
  if (
    t.elevation > 0 ||
    t.structure === 'drawbridge' ||
    t.structure === 'canal' ||
    (t.terrain !== 'water' && t.terrain !== 'deep_water')
  ) {
    return;
  }
  const hw = w * 0.5;
  const hh = h * 0.5;
  const alpha = 0.24 + 0.18 * Math.sin(timeSec * 2.8 + t.x * 1.1 + t.y * 0.9);
  const edges: Array<[number, number, number, number, number, number]> = [
    [0, -1, sx, sy + 1.5 * z, sx + hw - 2 * z, sy + hh],
    [1, 0, sx + hw - 2 * z, sy + hh, sx, sy + h - 1.5 * z],
    [0, 1, sx, sy + h - 1.5 * z, sx - hw + 2 * z, sy + hh],
    [-1, 0, sx - hw + 2 * z, sy + hh, sx, sy + 1.5 * z],
  ];

  let touchesLand = false;
  let hasAdjacentDock = false;
  ctx.save();
  ctx.strokeStyle = `rgba(224, 242, 254, ${alpha.toFixed(2)})`;
  ctx.lineWidth = Math.max(0.9, 1.3 * z);
  for (const [du, dv, x1, y1, x2, y2] of edges) {
    const nt = getViewNeighbor(state, t.x, t.y, du, dv, activeRenderRot);
    if (!nt || nt.elevation <= 0) continue;
    touchesLand = true;
    if ((nt.structure === 'dock' || nt.structure === 'ferry_terminal') && nt.buildProgress >= 100) {
      hasAdjacentDock = true;
    }
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.stroke();
  }
  ctx.restore();

  if (!touchesLand) {
    if ((t.x * 13 + t.y * 7) % 4 === 0 && z >= 0.45) {
      const glintPhase = 0.5 + 0.5 * Math.sin(timeSec * 2.2 + t.x * 0.9 + t.y * 0.6);
      const glintAlpha = 0.14 + glintPhase * 0.22;
      const centerY = sy + hh;
      ctx.strokeStyle = `rgba(186, 230, 253, ${glintAlpha.toFixed(2)})`;
      ctx.lineWidth = Math.max(0.7, 0.95 * z);
      ctx.beginPath();
      ctx.moveTo(sx - 4.5 * z, centerY - 1.2 * z);
      ctx.lineTo(sx - 1.2 * z, centerY - 2.3 * z);
      ctx.lineTo(sx + 2.2 * z, centerY - 1.2 * z);
      ctx.moveTo(sx - 0.5 * z, centerY + 1.8 * z);
      ctx.lineTo(sx + 4.2 * z, centerY + 0.6 * z);
      ctx.stroke();
    }
    return;
  }
  if (t.terrain !== 'water') return;
  const centerY = sy + hh;
  if (hasAdjacentDock && (t.x + t.y) % 2 === 0) {
    const bob = Math.sin(timeSec * 2.4 + t.x) * 1.1 * z;
    ctx.fillStyle = 'rgba(186, 230, 253, 0.36)';
    ctx.beginPath();
    ctx.ellipse(sx, centerY + 1.5 * z, 5.2 * z, 2.2 * z, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#92400e';
    ctx.beginPath();
    ctx.moveTo(sx - 4.8 * z, centerY - bob);
    ctx.lineTo(sx + 4.8 * z, centerY - bob);
    ctx.lineTo(sx + 2.8 * z, centerY + 2.6 * z - bob);
    ctx.lineTo(sx - 2.8 * z, centerY + 2.6 * z - bob);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#fde68a';
    ctx.fillRect(sx - 2 * z, centerY - 0.5 * z - bob, 4 * z, 1.4 * z);
    if (nightFactor > 0.2) {
      ctx.fillStyle = '#fde047';
      ctx.beginPath();
      ctx.arc(sx + 3.2 * z, centerY - 1.2 * z - bob, 1.3 * z, 0, Math.PI * 2);
      ctx.fill();
    }
  } else if ((t.x * 7 + t.y * 13) % 5 === 0 && state.season !== 'Winter') {
    ctx.fillStyle = '#22c55e';
    ctx.beginPath();
    ctx.arc(sx - 3.5 * z, centerY - 1 * z, 1.6 * z, 0, Math.PI * 2);
    ctx.arc(sx + 2.8 * z, centerY + 1.2 * z, 1.5 * z, 0, Math.PI * 2);
    ctx.fill();
    if (state.season === 'Spring' || state.season === 'Summer') {
      ctx.fillStyle = '#f9a8d4';
      ctx.fillRect(sx - 4.1 * z, centerY - 1.6 * z, 1.2 * z, 1.2 * z);
    }
  }
}

function drawGableHouse(
  ctx: CanvasRenderingContext2D,
  cx: number,
  centerY: number,
  bw: number,
  bh: number,
  wallH: number,
  roofH: number,
  roofLight: string,
  roofDark: string,
  wallL: string,
  wallR: string,
  opts: { litWin?: boolean; chimney?: boolean; doorColor?: string; snowCap?: boolean } = {}
): void {
  const cy = centerY - bh * 0.5;
  const hw = bw * 0.5;
  const hh = bh * 0.5;

  // Directional SE cast shadow for SC2K/SC3K miniature depth
  drawBuildingShadow(ctx, cx, cy, bw, bh, wallH + roofH * 0.55, opts.litWin ? 0.6 : 0);

  // Main body walls
  drawIsoBox(ctx, cx, cy, bw, bh, wallH, wallL, wallL, wallR, 'rgba(15, 23, 42, 0.34)');

  // Subtle masonry foundation plinth around base edges
  if (wallH >= 3) {
    const ph = Math.min(1.3, wallH * 0.18);
    ctx.strokeStyle = 'rgba(30, 41, 59, 0.36)';
    ctx.lineWidth = ph;
    ctx.beginPath();
    ctx.moveTo(cx - hw, cy + hh - ph * 0.5);
    ctx.lineTo(cx, cy + bh - ph * 0.5);
    ctx.lineTo(cx + hw, cy + hh - ph * 0.5);
    ctx.stroke();
  }

  // Gable ridge vertices (NE–SW aligned)
  const r1x = cx + hw * 0.5;
  const r1y = cy + hh * 0.5 - wallH - roofH;
  const r2x = cx - hw * 0.5;
  const r2y = cy + hh * 1.5 - wallH - roofH;

  // Back NE gable fill to close top-back silhouette cleanly
  ctx.beginPath();
  ctx.moveTo(cx, cy - wallH);
  ctx.lineTo(cx + hw, cy + hh - wallH);
  ctx.lineTo(r1x, r1y);
  ctx.closePath();
  ctx.fillStyle = roofLight;
  ctx.fill();

  // NW–SW top roof slope
  ctx.beginPath();
  ctx.moveTo(cx, cy - wallH);
  ctx.lineTo(cx - hw, cy + hh - wallH);
  ctx.lineTo(r2x, r2y);
  ctx.lineTo(r1x, r1y);
  ctx.closePath();
  ctx.fillStyle = roofLight;
  ctx.fill();

  // SW triangular gable end above wallL
  ctx.beginPath();
  ctx.moveTo(cx - hw, cy + hh - wallH);
  ctx.lineTo(cx, cy + bh - wallH);
  ctx.lineTo(r2x, r2y);
  ctx.closePath();
  ctx.fillStyle = wallL;
  ctx.fill();

  // SE front-facing pitched roof slope
  ctx.beginPath();
  ctx.moveTo(cx + hw, cy + hh - wallH);
  ctx.lineTo(cx, cy + bh - wallH);
  ctx.lineTo(r2x, r2y);
  ctx.lineTo(r1x, r1y);
  ctx.closePath();
  ctx.fillStyle = roofDark;
  ctx.fill();

  // Subtle horizontal shingle/tile courses on SE pitched roof
  if (bw >= 9 && !opts.snowCap) {
    ctx.strokeStyle = 'rgba(15, 23, 42, 0.16)';
    ctx.lineWidth = 0.6;
    ctx.beginPath();
    for (const frac of [0.35, 0.68]) {
      const lx = r2x + (cx - r2x) * frac;
      const ly = r2y + (cy + bh - wallH - r2y) * frac;
      const rx = r1x + (cx + hw - r1x) * frac;
      const ry = r1y + (cy + hh - wallH - r1y) * frac;
      ctx.moveTo(lx, ly);
      ctx.lineTo(rx, ry);
    }
    ctx.stroke();
  }

  // Crisp ink edges around gable triangle, roof slopes & sunlit ridge highlight
  ctx.strokeStyle = 'rgba(15, 23, 42, 0.42)';
  ctx.lineWidth = 0.75;
  ctx.beginPath();
  ctx.moveTo(cx - hw, cy + hh - wallH);
  ctx.lineTo(r2x, r2y);
  ctx.lineTo(cx, cy + bh - wallH);
  ctx.lineTo(cx + hw, cy + hh - wallH);
  ctx.lineTo(r1x, r1y);
  ctx.lineTo(r2x, r2y);
  ctx.stroke();

  ctx.strokeStyle = 'rgba(255, 255, 255, 0.34)';
  ctx.lineWidth = 0.65;
  ctx.beginPath();
  ctx.moveTo(r1x, r1y);
  ctx.lineTo(r2x, r2y);
  ctx.stroke();

  if (opts.snowCap) {
    ctx.strokeStyle = 'rgba(248, 250, 252, 0.72)';
    ctx.lineWidth = Math.max(1.0, bw * 0.12);
    ctx.beginPath();
    ctx.moveTo(r1x, r1y);
    ctx.lineTo(r2x, r2y);
    ctx.moveTo(cx, cy + bh - wallH);
    ctx.lineTo(cx + hw, cy + hh - wallH);
    ctx.stroke();
  }

  if (opts.chimney) {
    const chW = Math.max(1.5, bw * 0.14);
    const chH = Math.max(2.2, roofH * 0.75);
    ctx.fillStyle = '#9a3412';
    ctx.fillRect(cx + hw * 0.1, r1y - chH * 0.4, chW, chH);
    ctx.fillStyle = '#cbd5e1';
    ctx.fillRect(cx + hw * 0.08, r1y - chH * 0.4, chW * 1.15, chH * 0.28);
  }

  // 2:1 isometric-sheared timber doorway on SE wall
  const du0 = 0.18;
  const du1 = 0.38;
  const doorH = Math.max(2.0, wallH * 0.44);
  ctx.fillStyle = opts.doorColor ?? '#78350f';
  ctx.beginPath();
  ctx.moveTo(cx + hw * du0, cy + bh - hh * du0);
  ctx.lineTo(cx + hw * du1, cy + bh - hh * du1);
  ctx.lineTo(cx + hw * du1, cy + bh - hh * du1 - doorH);
  ctx.lineTo(cx + hw * du0, cy + bh - hh * du0 - doorH);
  ctx.closePath();
  ctx.fill();

  // 2:1 isometric-sheared framed windowpanes on SW & SE walls
  const wTop = wallH * 0.72;
  const wBot = Math.max(wallH * 0.36, 1.6);
  const drawWallPane = (isLeft: boolean, u0: number, u1: number): void => {
    const x0 = isLeft ? cx - hw + hw * u0 : cx + hw * u0;
    const x1 = isLeft ? cx - hw + hw * u1 : cx + hw * u1;
    const y0 = isLeft ? cy + hh + hh * u0 : cy + bh - hh * u0;
    const y1 = isLeft ? cy + hh + hh * u1 : cy + bh - hh * u1;
    ctx.beginPath();
    ctx.moveTo(x0, y0 - wTop);
    ctx.lineTo(x1, y1 - wTop);
    ctx.lineTo(x1, y1 - wBot);
    ctx.lineTo(x0, y0 - wBot);
    ctx.closePath();
    ctx.fillStyle = opts.litWin ? '#fde047' : isLeft ? '#7dd3fc' : '#38bdf8';
    ctx.fill();
    ctx.strokeStyle = 'rgba(15, 23, 42, 0.55)';
    ctx.lineWidth = 0.5;
    ctx.stroke();
  };
  drawWallPane(true, 0.28, 0.54);
  drawWallPane(false, 0.52, 0.76);
}

function drawNatureProp(
  ctx: CanvasRenderingContext2D,
  state: WorldState,
  t: Tile,
  cx: number,
  cy: number,
  z: number,
  season: string,
  nightFactor: number,
  timeSec: number
): void {
  if (t.structure !== 'none') return;
  const w = TILE_W * z;
  const h = TILE_H * z;
  const centerY = cy + h * 0.5;

  if (t.terrain === 'forest') {
    const sway = Math.sin(timeSec * 1.8 + t.x * 0.8 + t.y) * 0.9 * z;
    const h0 = ((t.x * 37 + t.y * 91) >>> 0) % 100;
    const jx = ((h0 % 5) - 2) * 0.95;
    const jy = ((Math.floor(h0 / 7) % 5) - 2) * 0.5;
    const offsets = [
      [-11.5 + jx, -1.6 + jy, 3.8 + (h0 % 3) * 0.25],
      [0.4 + jy, -4.8 + jx * 0.4, 3.6 + ((h0 + 1) % 3) * 0.2],
      [11.2 - jx, -1.0 - jy, 3.7 + ((h0 + 2) % 3) * 0.25],
      [-5.8 - jy * 0.5, 1.4 + jx * 0.4, 4.3 + (h0 % 2) * 0.3],
      [5.5 + jx * 0.5, 1.8 - jy * 0.6, 4.0 + ((h0 + 1) % 2) * 0.3],
      [-2.2 + jx * 0.3, 5.2 - jy * 0.4, 4.2 + (h0 % 3) * 0.2],
      [2.6 - jy * 0.4, -0.4 + jx * 0.3, 4.5 + ((h0 + 2) % 2) * 0.3],
    ];
    for (let i = 0; i < offsets.length; i++) {
      const [ox, oy, rad] = offsets[i];
      drawMiniTree(ctx, cx + ox * z + sway * (i % 2 ? 0.5 : 1), centerY + oy * z, rad, z, season, t.variant + i);
    }
    return;
  }

  if (t.resourceNode === 'gold_ore' || t.resourceNode === 'stone') {
    const baseY = centerY + 2 * z;
    ctx.fillStyle = t.resourceNode === 'gold_ore' ? '#78716c' : '#94a3b8';
    ctx.beginPath();
    ctx.moveTo(cx - 5.5 * z, baseY);
    ctx.lineTo(cx - 1.5 * z, baseY - 7 * z);
    ctx.lineTo(cx + 5 * z, baseY - 3 * z);
    ctx.lineTo(cx + 5.5 * z, baseY + 1.5 * z);
    ctx.closePath();
    ctx.fill();
    if (t.resourceNode === 'gold_ore') {
      ctx.fillStyle = '#facc15';
      ctx.fillRect(cx - 2 * z, baseY - 4 * z, 2.5 * z, 2.5 * z);
      ctx.fillRect(cx + 1.5 * z, baseY - 2 * z, 2.2 * z, 2.2 * z);
    }
    return;
  }

  if (t.resourceNode === 'berries') {
    ctx.fillStyle = '#15803d';
    ctx.beginPath();
    ctx.arc(cx, centerY + 1 * z, 3.6 * z, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#f43f5e';
    ctx.fillRect(cx - 1.5 * z, centerY - 0.5 * z, 1.4 * z, 1.4 * z);
    ctx.fillRect(cx + 0.8 * z, centerY + 0.8 * z, 1.4 * z, 1.4 * z);
    return;
  }

  // Pocket Village Park inside spread-out town greens beside streets/buildings
  if (t.elevation > 0 && t.elevation <= 2 && t.terrain !== 'lava' && t.terrain !== 'sand' && t.terrain !== 'scorched') {
    if (t.ownerCivId !== null && t.zone === 'none') {
      let nearUrban = false;
      for (const [dx, dy] of [
        [1, 0],
        [-1, 0],
        [0, 1],
        [0, -1],
      ]) {
        const st = state.tiles[t.y + dy]?.[t.x + dx]?.structure;
        if (st && st !== 'none' && st !== 'ruins') {
          nearUrban = true;
          break;
        }
      }
      if (nearUrban) {
        drawParcelPad(ctx, cx, cy, w, h, 'rgba(74, 222, 128, 0.22)', 'rgba(134, 239, 172, 0.25)', 0.72);
        drawMiniTree(ctx, cx - 4.5 * z, centerY - 0.5 * z, 3.1, z, season, t.variant + 2);
        if (t.variant % 2 === 0) {
          drawMiniTree(ctx, cx + 5.5 * z, centerY + 1.2 * z, 2.4, z, season, t.variant);
        }
        // Tiny stone path stone, flowerbed dot, park bench & warm park lantern
        ctx.fillStyle = '#d6d3d1';
        ctx.fillRect(cx - 1 * z, centerY + 1 * z, 3.5 * z, 1.8 * z);
        ctx.fillStyle = '#92400e';
        ctx.fillRect(cx - 0.5 * z, centerY - 1.2 * z, 3.2 * z, 1.3 * z);
        ctx.fillStyle = t.variant % 2 === 0 ? '#f472b6' : '#facc15';
        ctx.fillRect(cx + 2.5 * z, centerY - 2 * z, 1.6 * z, 1.6 * z);
        ctx.fillRect(cx + 4.5 * z, centerY - 1 * z, 1.6 * z, 1.6 * z);
        ctx.fillStyle = '#475569';
        ctx.fillRect(cx - 6.8 * z, centerY - 3.6 * z, 0.9 * z, 3.2 * z);
        ctx.fillStyle = nightFactor > 0.2 ? '#fde047' : '#cbd5e1';
        ctx.beginPath();
        ctx.arc(cx - 6.35 * z, centerY - 3.8 * z, 1.15 * z, 0, Math.PI * 2);
        ctx.fill();
        return;
      }
    }

    // Subtle meadow wildflowers on untouched grass/fertile land
    if ((t.terrain === 'fertile' || (t.terrain === 'grass' && t.variant === 0)) && (t.x + t.y) % 3 === 0) {
      ctx.fillStyle = t.terrain === 'fertile' ? 'rgba(253, 224, 71, 0.75)' : 'rgba(248, 250, 252, 0.6)';
      ctx.fillRect(cx - 4 * z, centerY - 1 * z, 1.3 * z, 1.3 * z);
      ctx.fillRect(cx + 3 * z, centerY + 1.5 * z, 1.3 * z, 1.3 * z);
    }
  }
}

function isStreetConnectable(t: Tile | undefined): boolean {
  if (!t) return false;
  return (
    t.structure === 'road' ||
    t.structure === 'bridge' ||
    t.structure === 'drawbridge' ||
    t.structure === 'gate' ||
    t.structure === 'town_hall' ||
    t.structure === 'dock' ||
    t.structure === 'airdock' ||
    t.structure === 'ferry_terminal' ||
    t.structure === 'cargo_seaport' ||
    t.structure === 'pedestrian_street' ||
    t.structure === 'transit_depot' ||
    t.structure === 'metro_station'
  );
}

function isoQuad(
  ctx: CanvasRenderingContext2D,
  sx: number,
  sy: number,
  w: number,
  h: number,
  u0: number,
  u1: number,
  v0: number,
  v1: number,
  fill: string,
  y00 = 0,
  y10 = 0,
  y11 = 0,
  y01 = 0
): void {
  const pt = (u: number, v: number, ys: number): [number, number] => [
    sx + (u - v) * (w * 0.5),
    sy + h * 0.5 + (u + v) * (h * 0.5) + ys,
  ];
  const [x0, y0] = pt(u0, v0, y00);
  const [x1, y1] = pt(u1, v0, y10);
  const [x2, y2] = pt(u1, v1, y11);
  const [x3, y3] = pt(u0, v1, y01);
  ctx.fillStyle = fill;
  ctx.beginPath();
  ctx.moveTo(x0, y0);
  ctx.lineTo(x1, y1);
  ctx.lineTo(x2, y2);
  ctx.lineTo(x3, y3);
  ctx.closePath();
  ctx.fill();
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

function drawRoadSurfaceBand(
  ctx: CanvasRenderingContext2D,
  sx: number,
  sy: number,
  w: number,
  h: number,
  k: number,
  nN: boolean,
  nS: boolean,
  nW: boolean,
  nE: boolean,
  sN: number,
  sS: number,
  sW: number,
  sE: number,
  color: string,
  yCenter = 0
): void {
  isoQuad(ctx, sx, sy, w, h, -k, k, -k, k, color, yCenter, yCenter, yCenter, yCenter);
  if (nN) isoQuad(ctx, sx, sy, w, h, -k, k, -0.5, 0, color, sN, sN, yCenter, yCenter);
  if (nS) isoQuad(ctx, sx, sy, w, h, -k, k, 0, 0.5, color, yCenter, yCenter, sS, sS);
  if (nW) isoQuad(ctx, sx, sy, w, h, -0.5, 0, -k, k, color, sW, yCenter, yCenter, sW);
  if (nE) isoQuad(ctx, sx, sy, w, h, 0, 0.5, -k, k, color, yCenter, sE, sE, yCenter);
}

function isRailConnectable(t: Tile | undefined): boolean {
  if (!t) return false;
  return (
    t.structure === 'rail_track' ||
    t.structure === 'rail_bridge' ||
    t.structure === 'train_station' ||
    t.structure === 'grand_central' ||
    Boolean(t.hasRailCrossing)
  );
}

function drawRailOrBridge(
  ctx: CanvasRenderingContext2D,
  state: WorldState,
  t: Tile,
  sx: number,
  sy: number,
  w: number,
  h: number,
  z: number
): void {
  const tN = getViewNeighbor(state, t.x, t.y, 0, -1, activeRenderRot);
  const tS = getViewNeighbor(state, t.x, t.y, 0, 1, activeRenderRot);
  const tW = getViewNeighbor(state, t.x, t.y, -1, 0, activeRenderRot);
  const tE = getViewNeighbor(state, t.x, t.y, 1, 0, activeRenderRot);

  let rN = isRailConnectable(tN);
  let rS = isRailConnectable(tS);
  let rW = isRailConnectable(tW);
  let rE = isRailConnectable(tE);

  if (t.structure === 'rail_bridge') {
    if (!rN && !rS && !rW && !rE) {
      rW = true;
      rE = true;
    }
    const yLift = -1.9 * z;
    isoQuad(ctx, sx, sy + 4.5 * z, w, h, -0.28, 0.28, -0.28, 0.28, 'rgba(15, 23, 42, 0.32)');
    for (const [pxOff, pyOff] of [
      [-0.22, 0.22],
      [0.22, -0.22],
    ]) {
      const [px, py] = isoCenterPt(sx, sy, w, h, pxOff, pyOff);
      ctx.fillStyle = '#1e293b';
      ctx.fillRect(px - 1.3 * z, py, 2.6 * z, 5.2 * z);
    }
    drawRoadSurfaceBand(ctx, sx, sy, w, h, 0.27, rN, rS, rW, rE, yLift, yLift, yLift, yLift, '#94a3b8', yLift);
    drawRoadSurfaceBand(ctx, sx, sy, w, h, 0.20, rN, rS, rW, rE, yLift, yLift, yLift, yLift, '#334155', yLift);

    // Steel truss side girders on open sides
    const trussH = yLift - 3.6 * z;
    ctx.strokeStyle = '#cbd5e1';
    ctx.lineWidth = Math.max(0.9, 1.15 * z);
    if (!rN && (rW || rE)) {
      const [a1x, a1y] = isoCenterPt(sx, sy, w, h, -0.46, -0.25, yLift);
      const [a2x, a2y] = isoCenterPt(sx, sy, w, h, 0.46, -0.25, yLift);
      const [b1x, b1y] = isoCenterPt(sx, sy, w, h, -0.46, -0.25, trussH);
      const [b2x, b2y] = isoCenterPt(sx, sy, w, h, 0.46, -0.25, trussH);
      ctx.beginPath();
      ctx.moveTo(b1x, b1y);
      ctx.lineTo(b2x, b2y);
      ctx.moveTo(a1x, a1y);
      ctx.lineTo(b1x, b1y);
      ctx.lineTo((a1x + a2x) * 0.5, (a1y + a2y) * 0.5);
      ctx.lineTo(b2x, b2y);
      ctx.lineTo(a2x, a2y);
      ctx.stroke();
    }
    if (!rW && (rN || rS)) {
      const [a1x, a1y] = isoCenterPt(sx, sy, w, h, -0.25, -0.46, yLift);
      const [a2x, a2y] = isoCenterPt(sx, sy, w, h, -0.25, 0.46, yLift);
      const [b1x, b1y] = isoCenterPt(sx, sy, w, h, -0.25, -0.46, trussH);
      const [b2x, b2y] = isoCenterPt(sx, sy, w, h, -0.25, 0.46, trussH);
      ctx.beginPath();
      ctx.moveTo(b1x, b1y);
      ctx.lineTo(b2x, b2y);
      ctx.moveTo(a1x, a1y);
      ctx.lineTo(b1x, b1y);
      ctx.lineTo((a1x + a2x) * 0.5, (a1y + a2y) * 0.5);
      ctx.lineTo(b2x, b2y);
      ctx.lineTo(a2x, a2y);
      ctx.stroke();
    }

    // Bridge ties + gleaming twin steel rails
    ctx.strokeStyle = '#78350f';
    ctx.lineWidth = Math.max(0.8, 1.0 * z);
    for (const off of [-0.36, -0.18, 0, 0.18, 0.36]) {
      if (rW || rE) {
        const [p1x, p1y] = isoCenterPt(sx, sy, w, h, off, -0.13, yLift);
        const [p2x, p2y] = isoCenterPt(sx, sy, w, h, off, 0.13, yLift);
        ctx.beginPath();
        ctx.moveTo(p1x, p1y);
        ctx.lineTo(p2x, p2y);
        ctx.stroke();
      }
      if (rN || rS) {
        const [p1x, p1y] = isoCenterPt(sx, sy, w, h, -0.13, off, yLift);
        const [p2x, p2y] = isoCenterPt(sx, sy, w, h, 0.13, off, yLift);
        ctx.beginPath();
        ctx.moveTo(p1x, p1y);
        ctx.lineTo(p2x, p2y);
        ctx.stroke();
      }
    }
    ctx.strokeStyle = '#e2e8f0';
    ctx.lineWidth = Math.max(0.95, 1.15 * z);
    for (const ro of [-0.068, 0.068]) {
      if (rW || rE) {
        const [l1x, l1y] = isoCenterPt(sx, sy, w, h, rW ? -0.5 : 0, ro, yLift);
        const [l2x, l2y] = isoCenterPt(sx, sy, w, h, rE ? 0.5 : 0, ro, yLift);
        ctx.beginPath();
        ctx.moveTo(l1x, l1y);
        ctx.lineTo(l2x, l2y);
        ctx.stroke();
      }
      if (rN || rS) {
        const [l1x, l1y] = isoCenterPt(sx, sy, w, h, ro, rN ? -0.5 : 0, yLift);
        const [l2x, l2y] = isoCenterPt(sx, sy, w, h, ro, rS ? 0.5 : 0, yLift);
        ctx.beginPath();
        ctx.moveTo(l1x, l1y);
        ctx.lineTo(l2x, l2y);
        ctx.stroke();
      }
    }
    return;
  }

  if (!rN && !rS && !rW && !rE) {
    rW = true;
    rE = true;
  }

  const seamShift = (nt: Tile | undefined): number => {
    if (!nt || nt.elevation === 0) return 0;
    return -clamp(nt.elevation - t.elevation, -1, 1) * ELEVATION_PX * z * 0.5;
  };
  const sN = rN ? seamShift(tN) : 0;
  const sS = rS ? seamShift(tS) : 0;
  const sW = rW ? seamShift(tW) : 0;
  const sE = rE ? seamShift(tE) : 0;

  // Crushed stone ballast embankment & inner bed
  drawRoadSurfaceBand(ctx, sx, sy, w, h, 0.24, rN, rS, rW, rE, sN, sS, sW, sE, '#64748b');
  drawRoadSurfaceBand(ctx, sx, sy, w, h, 0.17, rN, rS, rW, rE, sN, sS, sW, sE, '#475569');

  // Timber crossties / sleepers
  ctx.strokeStyle = '#5c3a21';
  ctx.lineWidth = Math.max(0.85, 1.15 * z);
  for (const off of [-0.40, -0.24, -0.08, 0.08, 0.24, 0.40]) {
    const shWe = off < 0 ? sW * Math.abs(off) : sE * off;
    const shNs = off < 0 ? sN * Math.abs(off) : sS * off;
    if ((rW && off <= 0) || (rE && off >= 0)) {
      const [p1x, p1y] = isoCenterPt(sx, sy, w, h, off, -0.135, shWe);
      const [p2x, p2y] = isoCenterPt(sx, sy, w, h, off, 0.135, shWe);
      ctx.beginPath();
      ctx.moveTo(p1x, p1y);
      ctx.lineTo(p2x, p2y);
      ctx.stroke();
    }
    if ((rN && off <= 0) || (rS && off >= 0)) {
      const [p1x, p1y] = isoCenterPt(sx, sy, w, h, -0.135, off, shNs);
      const [p2x, p2y] = isoCenterPt(sx, sy, w, h, 0.135, off, shNs);
      ctx.beginPath();
      ctx.moveTo(p1x, p1y);
      ctx.lineTo(p2x, p2y);
      ctx.stroke();
    }
  }

  // Twin parallel steel rails
  ctx.strokeStyle = '#e2e8f0';
  ctx.lineWidth = Math.max(0.9, 1.1 * z);
  for (const ro of [-0.068, 0.068]) {
    if (rW || rE) {
      const [l1x, l1y] = isoCenterPt(sx, sy, w, h, rW ? -0.5 : -0.068, ro, rW ? sW : 0);
      const [l2x, l2y] = isoCenterPt(sx, sy, w, h, rE ? 0.5 : 0.068, ro, rE ? sE : 0);
      ctx.beginPath();
      ctx.moveTo(l1x, l1y);
      ctx.lineTo(l2x, l2y);
      ctx.stroke();
    }
    if (rN || rS) {
      const [l1x, l1y] = isoCenterPt(sx, sy, w, h, ro, rN ? -0.5 : -0.068, rN ? sN : 0);
      const [l2x, l2y] = isoCenterPt(sx, sy, w, h, ro, rS ? 0.5 : 0.068, rS ? sS : 0);
      ctx.beginPath();
      ctx.moveTo(l1x, l1y);
      ctx.lineTo(l2x, l2y);
      ctx.stroke();
    }
  }

  // Level-crossing warning posts when bordering a road tile
  if ([tN, tS, tW, tE].some((nt) => nt?.structure === 'road')) {
    for (const [cu, cv] of [
      [-0.26, -0.26],
      [0.26, 0.26],
    ]) {
      const [gx, gy] = isoCenterPt(sx, sy, w, h, cu, cv);
      ctx.fillStyle = '#f8fafc';
      ctx.fillRect(gx - 0.5 * z, gy - 4.2 * z, 1.0 * z, 4.2 * z);
      ctx.fillStyle = '#ef4444';
      ctx.beginPath();
      ctx.arc(gx, gy - 4.4 * z, 1.25 * z, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  if (t.isTunnel) {
    drawRoadCurvesAndSpecialInfra(ctx, state, t, sx, sy, w, h, z, activeRenderRot, rN, rS, rW, rE, 0.24, 0.17, '#64748b', '#475569', 0, 0);
  }
  if (t.waterPipe) {
    drawRoadWaterConduit(ctx, state, t, sx, sy, w, h, z, 0);
  }
}

function drawRoadWaterConduit(
  ctx: CanvasRenderingContext2D,
  state: WorldState,
  t: Tile,
  sx: number,
  sy: number,
  w: number,
  h: number,
  z: number,
  nightFactor: number
): void {
  if (!t.waterPipe || t.structure === 'aqueduct') return;
  const ownerEra = state.getCiv(t.ownerCivId)?.era ?? t.structureEra;
  const effEra = Math.max(t.structureEra, ownerEra) as EraId;
  const tN = getViewNeighbor(state, t.x, t.y, 0, -1, activeRenderRot);
  const tS = getViewNeighbor(state, t.x, t.y, 0, 1, activeRenderRot);
  const tW = getViewNeighbor(state, t.x, t.y, -1, 0, activeRenderRot);
  const tE = getViewNeighbor(state, t.x, t.y, 1, 0, activeRenderRot);

  if (!isWaterPipeEra(effEra)) {
    // Ages I-III: Elevated Carved Limestone Aqueduct Overpass spanning over road/plaza/rail
    const aqTop = '#38bdf8';
    const aqStoneL = '#e2e8f0';
    const aqStoneR = '#94a3b8';
    const pierSpanH = 8.4 * z;
    const connW = hasWaterConduit(tW) || Boolean(tW && tW.elevation === 0);
    const connE = hasWaterConduit(tE) || Boolean(tE && tE.elevation === 0);
    const connN = hasWaterConduit(tN) || Boolean(tN && tN.elevation === 0);
    const connS = hasWaterConduit(tS) || Boolean(tS && tS.elevation === 0);
    const acrossU = connW || connE || !(connN || connS);

    if (acrossU) {
      const [p1x, p1y] = isoCenterPt(sx, sy, w, h, -0.34, 0);
      const [p2x, p2y] = isoCenterPt(sx, sy, w, h, 0.34, 0);
      const spanY = sy + h * 0.5 - 2.6 * z - pierSpanH;
      drawIsoBox(ctx, p1x, p1y - 1.1 * z, 4.2 * z, 2.2 * z, pierSpanH, '#cbd5e1', aqStoneL, aqStoneR);
      drawIsoBox(ctx, sx, spanY, 19.5 * z, 5.2 * z, 3.2 * z, aqTop, aqStoneL, aqStoneR, '#475569');
      drawIsoArchRow(ctx, sx, spanY, 19.5 * z, 5.2 * z, 0, 2.2 * z, 2, z, 'left', '#1e293b', '#64748b');
      drawIsoBox(ctx, p2x, p2y - 1.1 * z, 4.2 * z, 2.2 * z, pierSpanH, '#cbd5e1', aqStoneL, aqStoneR);
    } else {
      const [p1x, p1y] = isoCenterPt(sx, sy, w, h, 0, -0.34);
      const [p2x, p2y] = isoCenterPt(sx, sy, w, h, 0, 0.34);
      const spanY = sy + h * 0.5 - 5.2 * z - pierSpanH;
      drawIsoBox(ctx, p1x, p1y - 1.1 * z, 4.2 * z, 2.2 * z, pierSpanH, '#cbd5e1', aqStoneL, aqStoneR);
      drawIsoBox(ctx, sx, spanY, 5.2 * z, 19.5 * z, 3.2 * z, aqTop, aqStoneL, aqStoneR, '#475569');
      drawIsoArchRow(ctx, sx, spanY, 5.2 * z, 19.5 * z, 0, 2.2 * z, 2, z, 'right', '#1e293b', '#64748b');
      drawIsoBox(ctx, p2x, p2y - 1.1 * z, 4.2 * z, 2.2 * z, pierSpanH, '#cbd5e1', aqStoneL, aqStoneR);
    }
    const [wc1x, wc1y] = acrossU
      ? isoCenterPt(sx, sy, w, h, -0.45, 0, -pierSpanH - 3.2 * z)
      : isoCenterPt(sx, sy, w, h, 0, -0.45, -pierSpanH - 3.2 * z);
    const [wc2x, wc2y] = acrossU
      ? isoCenterPt(sx, sy, w, h, 0.45, 0, -pierSpanH - 3.2 * z)
      : isoCenterPt(sx, sy, w, h, 0, 0.45, -pierSpanH - 3.2 * z);
    ctx.strokeStyle = nightFactor > 0.25 ? '#7dd3fc' : '#0284c7';
    ctx.lineWidth = Math.max(1.2, 2.0 * z);
    ctx.beginPath();
    ctx.moveTo(wc1x, wc1y);
    ctx.lineTo(wc2x, wc2y);
    ctx.stroke();
    return;
  }

  // Ages IV-V: Buried Municipal Water Main + Curbside Access Plate & Fire Hydrant
  if ((t.x * 3 + t.y * 7) % 5 === 0) {
    const [hx, hy] = isoCenterPt(sx, sy, w, h, -0.22, -0.34);
    ctx.fillStyle = '#0f172a';
    ctx.beginPath();
    ctx.ellipse(hx + 0.6 * z, hy + 0.3 * z, 1.4 * z, 0.7 * z, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#dc2626';
    ctx.fillRect(hx - 0.9 * z, hy - 2.8 * z, 1.8 * z, 2.7 * z);
    ctx.fillStyle = '#f8fafc';
    ctx.fillRect(hx - 1.15 * z, hy - 2.2 * z, 2.3 * z, 0.7 * z);
    ctx.beginPath();
    ctx.arc(hx, hy - 3.0 * z, 0.95 * z, Math.PI, 0);
    ctx.fill();
  }
}

function drawSidewalkSubwayEntrance(
  ctx: CanvasRenderingContext2D,
  sx: number,
  sy: number,
  w: number,
  h: number,
  z: number,
  kCurb: number,
  kRoad: number,
  nightFactor: number
): void {
  const cOff = clamp(Math.max(kCurb * 0.92, kRoad + 0.04), 0.25, 0.42);
  const [kx, ky] = isoCenterPt(sx, sy, w, h, cOff, cOff);

  // Sidewalk curb apron pad + recessed dark staircase opening
  ctx.fillStyle = '#cbd5e1';
  ctx.fillRect(kx - 3.6 * z, ky - 1.6 * z, 7.2 * z, 3.6 * z);
  ctx.fillStyle = '#020617';
  ctx.fillRect(kx - 2.6 * z, ky - 1.0 * z, 5.2 * z, 2.4 * z);
  ctx.fillStyle = '#94a3b8';
  for (let s = 0; s < 3; s++) {
    ctx.fillRect(kx - 2.2 * z, ky - 0.7 * z + s * 0.65 * z, 4.4 * z, 0.38 * z);
  }

  // Translucent cyan glass subway canopy hood
  drawIsoBox(
    ctx,
    kx,
    ky - 0.8 * z,
    6.4 * z,
    3.4 * z,
    3.2 * z,
    'rgba(56, 189, 248, 0.88)',
    'rgba(14, 165, 233, 0.82)',
    'rgba(3, 105, 161, 0.88)',
    '#e0f2fe'
  );

  // Night glow + 'M' transit pylon
  if (nightFactor > 0.15) {
    ctx.fillStyle = `rgba(34, 211, 238, ${(0.24 * nightFactor).toFixed(2)})`;
    ctx.beginPath();
    ctx.ellipse(kx, ky, 6.2 * z, 3.1 * z, 0, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.fillStyle = '#0f172a';
  ctx.fillRect(kx + 2.6 * z, ky - 8.2 * z, 1.3 * z, 6.8 * z);
  ctx.fillStyle = '#22d3ee';
  ctx.beginPath();
  ctx.arc(kx + 3.25 * z, ky - 8.8 * z, 2.35 * z, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#0f172a';
  ctx.font = `800 ${Math.max(6, Math.round(4.2 * z))}px Inter, sans-serif`;
  ctx.textAlign = 'center';
  ctx.fillText('M', kx + 3.25 * z, ky - 7.45 * z);
}

function drawRoadOrBridge(
  ctx: CanvasRenderingContext2D,
  state: WorldState,
  t: Tile,
  sx: number,
  sy: number,
  w: number,
  h: number,
  z: number,
  nightFactor: number,
  timeSec: number,
  collectEmissives = true
): void {
  const era = tileStyleEra(t.structureEra, t.x, t.y);
  const style = getEffectiveRoadStyle(t);
  const cx = sx;
  const cy = sy + h * 0.5;

  const tN = getViewNeighbor(state, t.x, t.y, 0, -1, activeRenderRot);
  const tS = getViewNeighbor(state, t.x, t.y, 0, 1, activeRenderRot);
  const tW = getViewNeighbor(state, t.x, t.y, -1, 0, activeRenderRot);
  const tE = getViewNeighbor(state, t.x, t.y, 1, 0, activeRenderRot);

  if (t.structure === 'bridge') {
    let bN = isStreetConnectable(tN) || Boolean(tN && tN.elevation > 0 && tN.terrain !== 'lava');
    let bS = isStreetConnectable(tS) || Boolean(tS && tS.elevation > 0 && tS.terrain !== 'lava');
    let bW = isStreetConnectable(tW) || Boolean(tW && tW.elevation > 0 && tW.terrain !== 'lava');
    let bE = isStreetConnectable(tE) || Boolean(tE && tE.elevation > 0 && tE.terrain !== 'lava');
    if (!bN && !bS && !bW && !bE) {
      bW = true;
      bE = true;
    }
    if (t.bridgeKind) {
      drawBridgeArchetype(
        ctx,
        sx,
        sy,
        w,
        h,
        z,
        t.bridgeKind,
        bN,
        bS,
        bW,
        bE,
        nightFactor,
        Boolean(t.drawbridgeOpen)
      );
      if (t.manualStopKind || t.tollFee) {
        drawSpecialRoadDetails(
          ctx,
          t,
          sx,
          sy,
          w,
          h,
          z,
          activeRenderRot,
          nightFactor,
          state.season,
          (bN ? 1 : 0) | (bE ? 2 : 0) | (bS ? 4 : 0) | (bW ? 8 : 0)
        );
      }
      return;
    }

    if (t.tunnelTube && !t.tunnelTube.isPortal) return;

    const kc =
      style === 'highway'
        ? 0.41
        : style === 'bus_tram'
          ? 0.37
          : style === 'tree_avenue' || style === 'bike_green'
            ? 0.34
            : style === 'street'
              ? 0.28
              : style === 'dirt'
                ? 0.23
                : 0.29;
    const kr =
      style === 'highway'
        ? 0.34
        : style === 'bus_tram'
          ? 0.29
          : style === 'tree_avenue' || style === 'bike_green'
            ? 0.25
            : style === 'street'
              ? 0.21
              : style === 'dirt'
                ? 0.17
                : 0.22;

    const railCol =
      style === 'dirt'
        ? '#713f12'
        : style === 'street'
          ? '#cbd5e1'
          : style === 'cobble'
            ? '#e2e8f0'
            : style === 'tree_avenue'
              ? '#f1f5f9'
              : style === 'bike_green'
                ? '#e2e8f0'
                : style === 'bus_tram'
                  ? '#cbd5e1'
                  : '#94a3b8';
    const deckCol =
      style === 'dirt'
        ? '#92400e'
        : style === 'street'
          ? '#334155'
          : style === 'cobble'
            ? '#78716c'
            : style === 'tree_avenue'
              ? '#475569'
              : style === 'bike_green'
                ? '#334155'
                : style === 'bus_tram'
                  ? '#be123c'
                  : '#0f172a';
    const pileCol =
      style === 'dirt' ? '#451a03' : style === 'highway' || style === 'bus_tram' ? '#1e293b' : '#64748b';

    // Water reflection shadow
    isoQuad(ctx, sx, sy + 4.5 * z, w, h, -kc, kc, -kc, kc, 'rgba(15, 23, 42, 0.3)');

    // Bridge structural support piers
    for (const [pxOff, pyOff] of [
      [-0.22, 0.22],
      [0.22, -0.22],
    ]) {
      const [px, py] = isoCenterPt(sx, sy, w, h, pxOff, pyOff);
      ctx.fillStyle = pileCol;
      ctx.fillRect(px - (style === 'dirt' ? 0.9 : 1.3) * z, py, (style === 'dirt' ? 1.8 : 2.6) * z, 5 * z);
    }

    const yLift = style === 'highway' ? -2.2 * z : -1.6 * z;
    drawRoadSurfaceBand(ctx, sx, sy, w, h, kc, bN, bS, bW, bE, yLift, yLift, yLift, yLift, railCol, yLift);
    drawRoadSurfaceBand(ctx, sx, sy, w, h, kr, bN, bS, bW, bE, yLift, yLift, yLift, yLift, deckCol, yLift);

    // Style-specific bridge deck overlays
    if (style === 'dirt') {
      // Timber trestle cross-planks
      ctx.strokeStyle = 'rgba(69, 26, 3, 0.55)';
      ctx.lineWidth = Math.max(0.7, 0.9 * z);
      for (const off of [-0.36, -0.18, 0, 0.18, 0.36]) {
        if ((bW || bE) && !(bN && bS && !bW && !bE)) {
          const [p1x, p1y] = isoCenterPt(sx, sy, w, h, off, -kr, yLift);
          const [p2x, p2y] = isoCenterPt(sx, sy, w, h, off, kr, yLift);
          ctx.beginPath();
          ctx.moveTo(p1x, p1y);
          ctx.lineTo(p2x, p2y);
          ctx.stroke();
        }
        if (bN || bS) {
          const [p1x, p1y] = isoCenterPt(sx, sy, w, h, -kr, off, yLift);
          const [p2x, p2y] = isoCenterPt(sx, sy, w, h, kr, off, yLift);
          ctx.beginPath();
          ctx.moveTo(p1x, p1y);
          ctx.lineTo(p2x, p2y);
          ctx.stroke();
        }
      }
    } else if (style === 'bike_green') {
      drawRoadSurfaceBand(ctx, sx, sy, w, h, 0.25, bN, bS, bW, bE, yLift, yLift, yLift, yLift, '#10b981', yLift);
      drawRoadSurfaceBand(ctx, sx, sy, w, h, 0.18, bN, bS, bW, bE, yLift, yLift, yLift, yLift, '#334155', yLift);
    } else if (style === 'bus_tram') {
      drawRoadSurfaceBand(ctx, sx, sy, w, h, 0.15, bN, bS, bW, bE, yLift, yLift, yLift, yLift, '#f8fafc', yLift);
      drawRoadSurfaceBand(ctx, sx, sy, w, h, 0.135, bN, bS, bW, bE, yLift, yLift, yLift, yLift, '#1e293b', yLift);
      ctx.strokeStyle = '#e2e8f0';
      ctx.lineWidth = Math.max(0.7, 0.85 * z);
      for (const ro of [-0.045, 0.045]) {
        if (bN || bS) {
          const [r1x, r1y] = isoCenterPt(sx, sy, w, h, ro, bN ? -0.5 : 0, yLift);
          const [r2x, r2y] = isoCenterPt(sx, sy, w, h, ro, bS ? 0.5 : 0, yLift);
          ctx.beginPath();
          ctx.moveTo(r1x, r1y);
          ctx.lineTo(r2x, r2y);
          ctx.stroke();
        }
        if (bW || bE) {
          const [r1x, r1y] = isoCenterPt(sx, sy, w, h, bW ? -0.5 : 0, ro, yLift);
          const [r2x, r2y] = isoCenterPt(sx, sy, w, h, bE ? 0.5 : 0, ro, yLift);
          ctx.beginPath();
          ctx.moveTo(r1x, r1y);
          ctx.lineTo(r2x, r2y);
          ctx.stroke();
        }
      }
    } else if (style === 'tree_avenue' && ((bW && bE && !bN && !bS) || (bN && bS && !bW && !bE))) {
      const mLift = yLift - 0.6 * z;
      if (bW && bE) {
        isoQuad(ctx, sx, sy, w, h, -0.35, 0.35, -0.05, 0.05, '#16a34a', mLift, mLift, mLift, mLift);
      } else {
        isoQuad(ctx, sx, sy, w, h, -0.05, 0.05, -0.35, 0.35, '#16a34a', mLift, mLift, mLift, mLift);
      }
    }

    // Raised parapet rails along unconnected sides
    const rShift = yLift - (style === 'highway' ? 2.6 : 2.1) * z;
    if (!bN) isoQuad(ctx, sx, sy, w, h, -kc, kc, -kc, -kr, railCol, rShift, rShift, yLift, yLift);
    if (!bS) isoQuad(ctx, sx, sy, w, h, -kc, kc, kr, kc, railCol, yLift, yLift, rShift, rShift);
    if (!bW) isoQuad(ctx, sx, sy, w, h, -kc, -kr, -kc, kc, railCol, rShift, yLift, yLift, rShift);
    if (!bE) isoQuad(ctx, sx, sy, w, h, kr, kc, -kc, kc, railCol, yLift, rShift, rShift, yLift);

    if (style === 'tree_avenue') {
      const [tr1x, tr1y] = isoCenterPt(sx, sy, w, h, -0.28, -0.28, yLift);
      const [tr2x, tr2y] = isoCenterPt(sx, sy, w, h, 0.28, 0.28, yLift);
      drawMiniTree(ctx, tr1x, tr1y, 1.55, z, state.season, t.variant);
      drawMiniTree(ctx, tr2x, tr2y, 1.55, z, state.season, t.variant + 1);
    }

    // Center dashed lane markings (Cobble Era 3+, Bike, Tree Avenue) or Highway barrier + stay towers
    if (style === 'highway') {
      // Concrete median barrier + dashed lanes
      if (bW || bE) {
        isoQuad(ctx, sx, sy, w, h, -0.46, 0.46, -0.035, 0.035, '#cbd5e1', yLift - 1.1 * z, yLift - 1.1 * z, yLift - 1.1 * z, yLift - 1.1 * z);
      }
      if (bN || bS) {
        isoQuad(ctx, sx, sy, w, h, -0.035, 0.035, -0.46, 0.46, '#cbd5e1', yLift - 1.1 * z, yLift - 1.1 * z, yLift - 1.1 * z, yLift - 1.1 * z);
      }
      ctx.strokeStyle = '#f8fafc';
      ctx.lineWidth = Math.max(0.75, 0.9 * z);
      ctx.setLineDash([2.0 * z, 2.0 * z]);
      for (const laneOff of [-0.18, 0.18]) {
        if (bW || bE) {
          const [l1x, l1y] = isoCenterPt(sx, sy, w, h, bW ? -0.48 : 0, laneOff, yLift);
          const [l2x, l2y] = isoCenterPt(sx, sy, w, h, bE ? 0.48 : 0, laneOff, yLift);
          ctx.beginPath();
          ctx.moveTo(l1x, l1y);
          ctx.lineTo(l2x, l2y);
          ctx.stroke();
        }
        if (bN || bS) {
          const [l1x, l1y] = isoCenterPt(sx, sy, w, h, laneOff, bN ? -0.48 : 0, yLift);
          const [l2x, l2y] = isoCenterPt(sx, sy, w, h, laneOff, bS ? 0.48 : 0, yLift);
          ctx.beginPath();
          ctx.moveTo(l1x, l1y);
          ctx.lineTo(l2x, l2y);
          ctx.stroke();
        }
      }
      ctx.setLineDash([]);

      // Signature Cable-Stayed Pylon & Stay Cables
      const spanWE = bW || bE;
      const [pAx, pAy] = isoCenterPt(sx, sy, w, h, spanWE ? 0 : -0.35, spanWE ? -0.35 : 0, yLift);
      const [pBx, pBy] = isoCenterPt(sx, sy, w, h, spanWE ? 0 : 0.35, spanWE ? 0.35 : 0, yLift);
      const pylonH = 15.5 * z;
      ctx.strokeStyle = '#f8fafc';
      ctx.lineWidth = Math.max(1.2, 1.8 * z);
      ctx.beginPath();
      ctx.moveTo(pAx, pAy);
      ctx.lineTo(pAx, pAy - pylonH);
      ctx.moveTo(pBx, pBy);
      ctx.lineTo(pBx, pBy - pylonH);
      ctx.moveTo(pAx, pAy - pylonH * 0.72);
      ctx.lineTo(pBx, pBy - pylonH * 0.72);
      ctx.stroke();

      // Diagonal fan of steel stay cables anchored to bridge edges
      ctx.strokeStyle = 'rgba(226, 232, 240, 0.72)';
      ctx.lineWidth = Math.max(0.55, 0.7 * z);
      for (const anchor of [-0.46, -0.26, 0.26, 0.46]) {
        const [aAx, aAy] = isoCenterPt(sx, sy, w, h, spanWE ? anchor : -0.3, spanWE ? -0.3 : anchor, yLift);
        const [aBx, aBy] = isoCenterPt(sx, sy, w, h, spanWE ? anchor : 0.3, spanWE ? 0.3 : anchor, yLift);
        ctx.beginPath();
        ctx.moveTo(pAx, pAy - pylonH * 0.92);
        ctx.lineTo(aAx, aAy);
        ctx.moveTo(pBx, pBy - pylonH * 0.92);
        ctx.lineTo(aBx, aBy);
        ctx.stroke();
      }
      // Aviation beacon lights on twin pylon tops
      ctx.fillStyle = nightFactor > 0.2 ? '#fb7185' : '#e11d48';
      ctx.beginPath();
      ctx.arc(pAx, pAy - pylonH - 0.8 * z, 1.3 * z, 0, Math.PI * 2);
      ctx.arc(pBx, pBy - pylonH - 0.8 * z, 1.3 * z, 0, Math.PI * 2);
      ctx.fill();
    } else if (style === 'street' || style === 'bike_green' || style === 'tree_avenue' || (style === 'cobble' && era >= 3)) {
      ctx.strokeStyle = '#fde047';
      ctx.lineWidth = Math.max(0.8, 1.0 * z);
      ctx.setLineDash([2.2 * z, 2.2 * z]);
      ctx.beginPath();
      if (bN) {
        ctx.moveTo(cx, cy + yLift);
        ctx.lineTo(...isoCenterPt(sx, sy, w, h, 0, -0.45, yLift));
      }
      if (bS) {
        ctx.moveTo(cx, cy + yLift);
        ctx.lineTo(...isoCenterPt(sx, sy, w, h, 0, 0.45, yLift));
      }
      if (bW) {
        ctx.moveTo(cx, cy + yLift);
        ctx.lineTo(...isoCenterPt(sx, sy, w, h, -0.45, 0, yLift));
      }
      if (bE) {
        ctx.moveTo(cx, cy + yLift);
        ctx.lineTo(...isoCenterPt(sx, sy, w, h, 0.45, 0, yLift));
      }
      ctx.stroke();
      ctx.setLineDash([]);
    }
    return;
  }

  const tier = clamp(t.level ?? 1, 1, 3);
  const kCurb =
    style === 'highway'
      ? 0.46
      : style === 'bus_tram'
        ? 0.44
        : style === 'tree_avenue' || style === 'bike_green'
          ? 0.42
          : style === 'street'
            ? tier === 3
              ? 0.44
              : tier === 2
                ? 0.40
                : 0.36
            : style === 'dirt'
              ? tier >= 2
                ? 0.32
                : 0.28
              : tier === 3
                ? 0.44
                : tier === 2
                  ? 0.40
                  : 0.36;
  const kRoad =
    style === 'highway'
      ? 0.38
      : style === 'bus_tram'
        ? 0.34
        : style === 'tree_avenue'
          ? 0.32
          : style === 'bike_green'
            ? 0.31
            : style === 'street'
              ? tier === 3
                ? 0.34
                : tier === 2
                  ? 0.29
                  : 0.25
              : style === 'dirt'
                ? tier >= 2
                  ? 0.24
                  : 0.20
                : tier === 3
                  ? 0.34
                  : tier === 2
                    ? 0.30
                    : 0.26;

  const curbCol =
    style === 'dirt'
      ? '#6a8f42'
      : style === 'street'
        ? '#dbd2c2'
        : style === 'highway'
          ? '#cbd5e1'
          : style === 'tree_avenue'
            ? '#dfd4be'
            : style === 'bike_green'
              ? '#3c7a38'
              : style === 'bus_tram'
                ? '#e2ddd3'
                : tier >= 3
                  ? '#dde5ef'
                  : '#dfd4be';

  const roadColor =
    style === 'dirt'
      ? tier >= 2
        ? '#b8803c'
        : '#d49b54'
      : style === 'street'
        ? '#4c525a'
        : style === 'cobble'
          ? era >= 4 && tier >= 2
            ? '#a89a82'
            : '#c4b598'
          : style === 'tree_avenue'
            ? '#48505a'
            : style === 'bike_green'
              ? '#3c7a38'
              : style === 'bus_tram'
                ? '#7a8492'
                : '#3a414a';

  const nN = isStreetConnectable(tN);
  const nE = isStreetConnectable(tE);
  const nS = isStreetConnectable(tS);
  const nW = isStreetConnectable(tW);
  const armCount = (nN ? 1 : 0) + (nE ? 1 : 0) + (nS ? 1 : 0) + (nW ? 1 : 0);
  const straightNS = nN && nS && !nW && !nE;
  const straightWE = nW && nE && !nN && !nS;

  const seamShift = (nt: Tile | undefined): number => {
    if (!nt || nt.elevation === 0) return 0;
    return -clamp(nt.elevation - t.elevation, -1, 1) * ELEVATION_PX * z * 0.5;
  };
  const sN = nN ? seamShift(tN) : 0;
  const sS = nS ? seamShift(tS) : 0;
  const sW = nW ? seamShift(tW) : 0;
  const sE = nE ? seamShift(tE) : 0;

  // Base isometric curb/shoulder & primary roadbed
  drawRoadSurfaceBand(ctx, sx, sy, w, h, kCurb, nN, nS, nW, nE, sN, sS, sW, sE, curbCol);
  drawRoadSurfaceBand(ctx, sx, sy, w, h, kRoad, nN, nS, nW, nE, sN, sS, sW, sE, roadColor);

  // Inner layered bands & surface textures per road style
  if (style === 'dirt') {
    ctx.strokeStyle = 'rgba(110, 62, 22, 0.52)';
    ctx.lineWidth = Math.max(0.7, 0.9 * z);
    for (const ro of [-0.055, 0.055]) {
      if (nN || nS) {
        const [r1x, r1y] = isoCenterPt(sx, sy, w, h, ro, nN ? -0.48 : 0, nN ? sN * 0.95 : 0);
        const [r2x, r2y] = isoCenterPt(sx, sy, w, h, ro, nS ? 0.48 : 0, nS ? sS * 0.95 : 0);
        ctx.beginPath();
        ctx.moveTo(r1x, r1y);
        ctx.lineTo(r2x, r2y);
        ctx.stroke();
      }
      if (nW || nE) {
        const [r1x, r1y] = isoCenterPt(sx, sy, w, h, nW ? -0.48 : 0, ro, nW ? sW * 0.95 : 0);
        const [r2x, r2y] = isoCenterPt(sx, sy, w, h, nE ? 0.48 : 0, ro, nE ? sE * 0.95 : 0);
        ctx.beginPath();
        ctx.moveTo(r1x, r1y);
        ctx.lineTo(r2x, r2y);
        ctx.stroke();
      }
    }
    // Split-rail timber fence posts on rural shoulders
    if ((straightNS || straightWE) && z >= 0.72) {
      ctx.fillStyle = '#78350f';
      ctx.strokeStyle = '#92400e';
      ctx.lineWidth = Math.max(0.6, 0.8 * z);
      for (const sgn of [-1, 1]) {
        const u0 = straightNS ? sgn * 0.24 : -0.26;
        const v0 = straightNS ? -0.26 : sgn * 0.24;
        const u1 = straightNS ? sgn * 0.24 : 0.26;
        const v1 = straightNS ? 0.26 : sgn * 0.24;
        const [p0x, p0y] = isoCenterPt(sx, sy, w, h, u0, v0);
        const [p1x, p1y] = isoCenterPt(sx, sy, w, h, u1, v1);
        ctx.fillRect(p0x - 0.5 * z, p0y - 2.3 * z, 1.0 * z, 2.3 * z);
        ctx.fillRect(p1x - 0.5 * z, p1y - 2.3 * z, 1.0 * z, 2.3 * z);
        ctx.beginPath();
        ctx.moveTo(p0x, p0y - 1.5 * z);
        ctx.lineTo(p1x, p1y - 1.5 * z);
        ctx.stroke();
      }
    }
  } else if (style === 'cobble') {
    // Warm tan sandstone cobblestone pavers & wrought-iron corner lamps
    ctx.fillStyle = 'rgba(244, 232, 208, 0.55)';
    for (let i = 0; i < 6; i++) {
      const pu = (((t.x * 13 + i * 7) % 11) - 5) * 0.028;
      const pv = (((t.y * 17 + i * 5) % 11) - 5) * 0.028;
      const [px, py] = isoCenterPt(sx, sy, w, h, pu, pv);
      ctx.fillRect(px - 0.9 * z, py - 0.5 * z, 1.8 * z, 1.0 * z);
    }
    ctx.fillStyle = 'rgba(92, 78, 58, 0.35)';
    for (let i = 0; i < 5; i++) {
      const pu = (((t.x * 7 + i * 11) % 9) - 4) * 0.032;
      const pv = (((t.y * 19 + i * 3) % 9) - 4) * 0.032;
      const [px, py] = isoCenterPt(sx, sy, w, h, pu, pv);
      ctx.fillRect(px - 0.8 * z, py - 0.45 * z, 1.6 * z, 0.9 * z);
    }
    if (z >= 0.75 && (t.x + t.y) % 2 === 0) {
      const [lx, ly] = isoCenterPt(sx, sy, w, h, -0.29, -0.29);
      ctx.fillStyle = '#1e293b';
      ctx.fillRect(lx - 0.45 * z, ly - 5.0 * z, 0.9 * z, 5.0 * z);
      ctx.fillStyle = nightFactor > 0.2 ? '#fde047' : '#f8fafc';
      ctx.beginPath();
      ctx.arc(lx, ly - 5.2 * z, 1.1 * z, 0, Math.PI * 2);
      ctx.fill();
    }
  } else if (style === 'bus_lane') {
    // Terracotta bus lane each side of a slate general-traffic centre
    drawRoadSurfaceBand(ctx, sx, sy, w, h, 0.215, nN, nS, nW, nE, sN, sS, sW, sE, '#b8453a');
    drawRoadSurfaceBand(ctx, sx, sy, w, h, 0.095, nN, nS, nW, nE, sN, sS, sW, sE, '#475569');
  } else if (style === 'bike_green') {
    // Landscaped green verge, crisp white border, terracotta-red cycle track & center dashes
    drawRoadSurfaceBand(ctx, sx, sy, w, h, 0.22, nN, nS, nW, nE, sN, sS, sW, sE, '#f8fafc');
    drawRoadSurfaceBand(ctx, sx, sy, w, h, 0.195, nN, nS, nW, nE, sN, sS, sW, sE, '#c45d3c');
    if (z >= 0.6 && armCount >= 1) {
      ctx.save();
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.88)';
      ctx.lineWidth = Math.max(0.7, 0.85 * z);
      ctx.setLineDash([2.0 * z, 2.0 * z]);
      for (const [has, u, v, sh] of [
        [nN, 0, -0.5, sN],
        [nE, 0.5, 0, sE],
        [nS, 0, 0.5, sS],
        [nW, -0.5, 0, sW],
      ] as const) {
        if (!has) continue;
        const [ex, ey] = isoCenterPt(sx, sy, w, h, u, v, sh);
        ctx.beginPath();
        ctx.moveTo(cx, cy);
        ctx.lineTo(ex, ey);
        ctx.stroke();
      }
      ctx.restore();
    }
    if ((straightNS || straightWE) && z >= 0.78) {
      const [bx, by] = isoCenterPt(sx, sy, w, h, straightNS ? 0.25 : 0, straightNS ? 0 : -0.25);
      ctx.fillStyle = '#92400e';
      ctx.fillRect(bx - 1.8 * z, by - 1.0 * z, 3.6 * z, 1.3 * z);
    }
  } else if (style === 'bus_tram') {
    drawRoadSurfaceBand(ctx, sx, sy, w, h, 0.26, nN, nS, nW, nE, sN, sS, sW, sE, '#94a3b8');
    drawRoadSurfaceBand(ctx, sx, sy, w, h, 0.145, nN, nS, nW, nE, sN, sS, sW, sE, '#475569');
    ctx.strokeStyle = '#e2e8f0';
    ctx.lineWidth = Math.max(0.75, 0.9 * z);
    for (const ro of [-0.048, 0.048]) {
      if (nN || nS) {
        const [r1x, r1y] = isoCenterPt(sx, sy, w, h, ro, nN ? -0.5 : 0, nN ? sN : 0);
        const [r2x, r2y] = isoCenterPt(sx, sy, w, h, ro, nS ? 0.5 : 0, nS ? sS : 0);
        ctx.beginPath();
        ctx.moveTo(r1x, r1y);
        ctx.lineTo(r2x, r2y);
        ctx.stroke();
      }
      if (nW || nE) {
        const [r1x, r1y] = isoCenterPt(sx, sy, w, h, nW ? -0.5 : 0, ro, nW ? sW : 0);
        const [r2x, r2y] = isoCenterPt(sx, sy, w, h, nE ? 0.5 : 0, ro, nE ? sE : 0);
        ctx.beginPath();
        ctx.moveTo(r1x, r1y);
        ctx.lineTo(r2x, r2y);
        ctx.stroke();
      }
    }
    // Overhead steel catenary poles & cross-wire span
    if ((straightNS || straightWE) && z >= 0.72) {
      const [p1x, p1y] = isoCenterPt(sx, sy, w, h, straightNS ? -0.26 : -0.1, straightNS ? -0.1 : -0.26);
      const [p2x, p2y] = isoCenterPt(sx, sy, w, h, straightNS ? 0.26 : 0.1, straightNS ? 0.1 : 0.26);
      ctx.strokeStyle = '#94a3b8';
      ctx.lineWidth = Math.max(0.75, 0.95 * z);
      ctx.beginPath();
      ctx.moveTo(p1x, p1y);
      ctx.lineTo(p1x, p1y - 8.5 * z);
      ctx.lineTo(p2x, p2y - 8.5 * z);
      ctx.lineTo(p2x, p2y);
      ctx.stroke();
    }
  }

  // Planted center median for Tree-Lined Avenues or Cobble Lv.3 Boulevards
  if (
    (style === 'tree_avenue' && (straightNS || straightWE)) ||
    (style === 'cobble' && tier >= 3 && (straightNS || straightWE))
  ) {
    const mk = 0.06;
    if (straightNS) {
      isoQuad(ctx, sx, sy, w, h, -mk, mk, -0.42, 0.42, '#15803d', sN * 0.5, sN * 0.5, sS * 0.5, sS * 0.5);
      isoQuad(ctx, sx, sy, w, h, -0.03, 0.03, -0.35, 0.35, '#4ade80', sN * 0.4, sN * 0.4, sS * 0.4, sS * 0.4);
    } else {
      isoQuad(ctx, sx, sy, w, h, -0.42, 0.42, -mk, mk, '#15803d', sW * 0.5, sE * 0.5, sE * 0.5, sW * 0.5);
      isoQuad(ctx, sx, sy, w, h, -0.35, 0.35, -0.03, 0.03, '#4ade80', sW * 0.4, sE * 0.4, sE * 0.4, sW * 0.4);
    }
  }

  // Highway rigid concrete center Jersey barrier with amber reflectors
  if (style === 'highway') {
    if (nN || nS) {
      isoQuad(ctx, sx, sy, w, h, -0.042, 0.042, nN ? -0.48 : -0.05, nS ? 0.48 : 0.05, '#94a3b8');
      isoQuad(
        ctx,
        sx,
        sy,
        w,
        h,
        -0.022,
        0.022,
        nN ? -0.48 : -0.04,
        nS ? 0.48 : 0.04,
        '#f1f5f9',
        -1.2 * z,
        -1.2 * z,
        -1.2 * z,
        -1.2 * z
      );
    }
    if (nW || nE) {
      isoQuad(ctx, sx, sy, w, h, nW ? -0.48 : -0.05, nE ? 0.48 : 0.05, -0.042, 0.042, '#94a3b8');
      isoQuad(
        ctx,
        sx,
        sy,
        w,
        h,
        nW ? -0.48 : -0.04,
        nE ? 0.48 : 0.04,
        -0.022,
        0.022,
        '#f1f5f9',
        -1.2 * z,
        -1.2 * z,
        -1.2 * z,
        -1.2 * z
      );
    }
  }

  ctx.save();
  // Bright white zebra crosswalk stripes on connected street/avenue/transit intersections
  if (
    style !== 'dirt' &&
    style !== 'highway' &&
    style !== 'bike_green' &&
    (style !== 'cobble' || era >= 3) &&
    (armCount >= 2 && z >= 0.65)
  ) {
    const cw = 'rgba(248, 250, 252, 0.88)';
    for (const sOff of [-0.11, -0.025, 0.06]) {
      if (nN) isoQuad(ctx, sx, sy, w, h, sOff, sOff + 0.04, -0.34, -0.26, cw, sN * 0.55, sN * 0.55, sN * 0.45, sN * 0.45);
      if (nS) isoQuad(ctx, sx, sy, w, h, sOff, sOff + 0.04, 0.26, 0.34, cw, sS * 0.45, sS * 0.45, sS * 0.55, sS * 0.55);
      if (nW) isoQuad(ctx, sx, sy, w, h, -0.34, -0.26, sOff, sOff + 0.04, cw, sW * 0.55, sW * 0.45, sW * 0.45, sW * 0.55);
      if (nE) isoQuad(ctx, sx, sy, w, h, 0.26, 0.34, sOff, sOff + 0.04, cw, sE * 0.45, sE * 0.55, sE * 0.55, sE * 0.45);
    }
  }

  // Lane markings: Highway white multi-lane dashes OR yellow center dashed markings
  if (style === 'highway' && armCount >= 1) {
    ctx.strokeStyle = '#f8fafc';
    ctx.lineWidth = Math.max(0.75, 0.9 * z);
    ctx.setLineDash([2.1 * z, 2.1 * z]);
    for (const laneOff of [-0.19, 0.19]) {
      if (nN || nS) {
        const [l1x, l1y] = isoCenterPt(sx, sy, w, h, laneOff, nN ? -0.49 : -0.05, nN ? sN : 0);
        const [l2x, l2y] = isoCenterPt(sx, sy, w, h, laneOff, nS ? 0.49 : 0.05, nS ? sS : 0);
        ctx.beginPath();
        ctx.moveTo(l1x, l1y);
        ctx.lineTo(l2x, l2y);
        ctx.stroke();
      }
      if (nW || nE) {
        const [l1x, l1y] = isoCenterPt(sx, sy, w, h, nW ? -0.49 : -0.05, laneOff, nW ? sW : 0);
        const [l2x, l2y] = isoCenterPt(sx, sy, w, h, nE ? 0.49 : 0.05, laneOff, nE ? sE : 0);
        ctx.beginPath();
        ctx.moveTo(l1x, l1y);
        ctx.lineTo(l2x, l2y);
        ctx.stroke();
      }
    }
    ctx.setLineDash([]);
  } else if (
    (style === 'street' ||
      style === 'bike_green' ||
      (style === 'tree_avenue' && !straightNS && !straightWE) ||
      (style === 'cobble' && (era >= 4 || tier >= 2) && tier < 3)) &&
    armCount >= 1
  ) {
    ctx.strokeStyle = '#fde047';
    ctx.lineWidth = Math.max(0.8, 1.05 * z);
    ctx.setLineDash([2.3 * z, 2.3 * z]);
    const arms: Array<[boolean, number, number, number]> = [
      [nN, 0, -0.5, sN],
      [nE, 0.5, 0, sE],
      [nS, 0, 0.5, sS],
      [nW, -0.5, 0, sW],
    ];
    for (const [has, u, v, sh] of arms) {
      if (!has) continue;
      const [ex, ey] = isoCenterPt(sx, sy, w, h, u, v, sh);
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.lineTo(ex, ey);
      ctx.stroke();
    }
    ctx.setLineDash([]);
  }

  // Phase 4: Intersection Zebra Crosswalks & Cycling Traffic Signals on 3+ Arm Paved Intersections
  if (armCount >= 3 && style !== 'dirt' && style !== 'highway' && t.structure === 'road' && z >= 0.52) {
    const crossArms: Array<[boolean, number, number]> = [
      [nN, 0, -0.34],
      [nE, 0.34, 0],
      [nS, 0, 0.34],
      [nW, -0.34, 0],
    ];
    ctx.strokeStyle = 'rgba(248, 250, 252, 0.85)';
    ctx.lineWidth = Math.max(0.75, 1.0 * z);
    for (const [has, cu, cv] of crossArms) {
      if (!has) continue;
      for (const sOff of [-0.09, 0, 0.09]) {
        const pu = cu !== 0 ? cu : sOff;
        const pv = cv !== 0 ? cv : sOff;
        const du = cu !== 0 ? 0.045 : 0;
        const dv = cv !== 0 ? 0.045 : 0;
        const [x0, y0] = isoCenterPt(sx, sy, w, h, pu - du, pv - dv);
        const [x1, y1] = isoCenterPt(sx, sy, w, h, pu + du, pv + dv);
        ctx.beginPath();
        ctx.moveTo(x0, y0);
        ctx.lineTo(x1, y1);
        ctx.stroke();
      }
    }

    if (era >= 3) {
      const sigCycle = (timeSec * 0.38 + (t.x + t.y) * 0.25) % 1;
      const nsCol = sigCycle < 0.42 ? '#22c55e' : sigCycle < 0.5 ? '#facc15' : '#ef4444';
      const ewCol = sigCycle >= 0.5 && sigCycle < 0.92 ? '#22c55e' : sigCycle >= 0.92 ? '#facc15' : '#ef4444';
      const posts: Array<[number, number, string]> = [
        [-0.28, -0.28, nsCol],
        [0.28, 0.28, ewCol],
      ];
      for (const [pu, pv, lightCol] of posts) {
        const [px, py] = isoCenterPt(sx, sy, w, h, pu, pv);
        ctx.fillStyle = '#1e293b';
        ctx.fillRect(px - 0.55 * z, py - 4.6 * z, 1.1 * z, 4.6 * z);
        ctx.fillStyle = '#0f172a';
        ctx.fillRect(px - 1.0 * z, py - 5.6 * z, 2.0 * z, 1.8 * z);
        ctx.fillStyle = lightCol;
        ctx.beginPath();
        ctx.arc(px, py - 4.7 * z, Math.max(0.8, 1.05 * z), 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }

  // Ambient Street Micro-Vehicles scaled by trafficLoad and road style
  const traffic = t.trafficLoad ?? 25;
  const armPts: Array<[number, number]> = [];
  if (nN) armPts.push(isoCenterPt(sx, sy, w, h, 0, -0.5, sN));
  if (nE) armPts.push(isoCenterPt(sx, sy, w, h, 0.5, 0, sE));
  if (nS) armPts.push(isoCenterPt(sx, sy, w, h, 0, 0.5, sS));
  if (nW) armPts.push(isoCenterPt(sx, sy, w, h, -0.5, 0, sW));

  const showPrimaryCar =
    armPts.length >= 2 &&
    (style === 'highway' || style === 'bus_tram' || traffic >= 55 || (t.x * 3 + t.y * 5) % 3 === 0);
  if (showPrimaryCar) {
    const vehicleCount = style === 'highway' ? 2 : traffic >= 62 ? 2 : 1;
    for (let vIdx = 0; vIdx < vehicleCount; vIdx++) {
      const [ax1, ay1] = armPts[vIdx === 0 ? 0 : armPts.length - 1];
      const [ax2, ay2] = armPts[vIdx === 0 ? armPts.length - 1 : 0];
      const baseSpeed = style === 'highway' ? 0.85 : style === 'bus_tram' ? 0.62 : style === 'dirt' ? 0.25 : era >= 4 ? 0.65 : 0.36;
      const phase = (timeSec * baseSpeed + (t.x * 0.19 + t.y * 0.31 + vIdx * 0.48)) % 1;
      const vx = phase < 0.5 ? ax1 + (cx - ax1) * (phase * 2) : cx + (ax2 - cx) * ((phase - 0.5) * 2);
      const vy = phase < 0.5 ? ay1 + (cy - ay1) * (phase * 2) : cy + (ay2 - cy) * ((phase - 0.5) * 2);
      const dxDir = phase < 0.5 ? cx - ax1 : ax2 - cx;
      const dyDir = phase < 0.5 ? cy - ay1 : ay2 - cy;
      const dirLen = Math.hypot(dxDir, dyDir) || 1;
      const vhx = dxDir / dirLen;
      const vhy = dyDir / dirLen;
      if (style === 'bus_tram' && vIdx === 0) {
        // Sleek streetcar / crimson BRT coach along tramway
        ctx.fillStyle = '#0f172a';
        ctx.fillRect(vx - 2.3 * z, vy - 1.5 * z, 4.6 * z, 2.5 * z);
        ctx.fillStyle = '#f43f5e';
        ctx.fillRect(vx - 2.0 * z, vy - 2.2 * z, 4.0 * z, 1.4 * z);
        ctx.fillStyle = '#bae6fd';
        ctx.fillRect(vx - 1.5 * z, vy - 1.9 * z, 3.0 * z, 0.7 * z);
      } else if (style === 'dirt' || era <= 3) {
        ctx.fillStyle = '#92400e';
        ctx.fillRect(vx - 1.5 * z, vy - 1 * z, 3 * z, 1.9 * z);
        ctx.fillStyle = '#fef3c7';
        ctx.fillRect(vx - 1 * z, vy - 1.9 * z, 2 * z, 1.2 * z);
      } else if (era === 4 || style === 'highway') {
        const carCols = ['#ef4444', '#38bdf8', '#f59e0b', '#e2e8f0'];
        ctx.fillStyle = carCols[(t.x + t.y + vIdx) % carCols.length];
        ctx.fillRect(vx - 1.7 * z, vy - 1.1 * z, 3.4 * z, 2 * z);
        if (nightFactor > 0.2) {
          ctx.fillStyle = '#fef08a';
          ctx.fillRect(vx + vhx * 1.4 * z - 0.5 * z, vy + vhy * 1.4 * z - 0.7 * z, 1 * z, 1 * z);
        }
      } else {
        ctx.fillStyle = 'rgba(56, 189, 248, 0.42)';
        ctx.beginPath();
        ctx.ellipse(vx, vy + 0.8 * z, 2.1 * z, 1 * z, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#38bdf8';
        ctx.fillRect(vx - 1.6 * z, vy - 2.1 * z, 3.2 * z, 1.6 * z);
      }
      if (collectEmissives && activeEmissiveQueue && nightFactor > 0.15 && (style !== 'dirt' || era >= 4)) {
        activeEmissiveQueue.push({
          kind: 'vehicle',
          x: vx,
          y: vy - 0.8 * z,
          hx: vhx,
          hy: vhy,
          z,
          scale: style === 'bus_tram' && vIdx === 0 ? 0.95 : 0.72,
        });
      }
    }
  }

  // Bike-Lane Green Street: gliding cyclists along green outer lanes
  if (style === 'bike_green' && armPts.length >= 2) {
    const [b1x, b1y] = armPts[0];
    const [b2x, b2y] = armPts[armPts.length - 1];
    const phase = (timeSec * 0.45 + (t.x * 0.27 + t.y * 0.13)) % 1;
    const bx = phase < 0.5 ? b1x + (cx - b1x) * (phase * 2) : cx + (b2x - cx) * ((phase - 0.5) * 2);
    const by = (phase < 0.5 ? b1y + (cy - b1y) * (phase * 2) : cy + (b2y - cy) * ((phase - 0.5) * 2)) - 2.2 * z;
    ctx.fillStyle = '#fde047';
    ctx.beginPath();
    ctx.arc(bx + 1.8 * z, by, 1.2 * z, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#a7f3d0';
    ctx.fillRect(bx + 0.8 * z, by + 0.5 * z, 2.0 * z, 1.1 * z);
  }

  // Nighttime parked micro-cars along quiet residential streets
  if (nightFactor > 0.45 && t.structure === 'road' && (style === 'street' || style === 'cobble' || style === 'tree_avenue') && tier <= 2) {
    const residentialNeighbor = [tN, tS, tE, tW].some(
      (n) => n && (n.structure === 'house' || n.structure === 'townhouse' || n.structure === 'villa')
    );
    if (residentialNeighbor && (t.x + t.y) % 2 === 0) {
      const [px, py] = isoCenterPt(sx, sy, w, h, 0.24, -0.2);
      ctx.fillStyle = (t.x + t.y) % 4 === 0 ? '#64748b' : '#cbd5e1';
      ctx.fillRect(px - 1.5 * z, py - 0.9 * z, 3 * z, 1.7 * z);
    }
  }

  // Tree-Lined Avenue sidewalk trees
  if (style === 'tree_avenue') {
    const [t1x, t1y] = isoCenterPt(sx, sy, w, h, -0.32, 0.32);
    const [t2x, t2y] = isoCenterPt(sx, sy, w, h, 0.32, -0.32);
    drawMiniTree(ctx, t1x, t1y, 2.1, z, state.season, t.variant);
    drawMiniTree(ctx, t2x, t2y, 2.1, z, state.season, t.variant + 2);
  }

  // Overhead Tram Catenary T-Poles on Bus & Streetcar Boulevards
  if (style === 'bus_tram') {
    const [cxPoleX, cxPoleY] = isoCenterPt(sx, sy, w, h, 0.36, -0.36);
    ctx.strokeStyle = '#64748b';
    ctx.lineWidth = Math.max(0.9, 1.2 * z);
    ctx.beginPath();
    ctx.moveTo(cxPoleX, cxPoleY);
    ctx.lineTo(cxPoleX, cxPoleY - 7.0 * z);
    ctx.moveTo(cxPoleX - 3.6 * z, cxPoleY - 6.8 * z);
    ctx.lineTo(cxPoleX + 1.8 * z, cxPoleY - 6.8 * z);
    ctx.stroke();
  }

  // Streetlamps (skipped on Dirt Country Lanes)
  if (style !== 'dirt' && (style === 'highway' || style === 'tree_avenue' || tier >= 2 || armCount >= 3 || (t.x + t.y) % 4 === 0)) {
    const lampOffsets = style === 'highway' || tier >= 3 ? [-0.39, 0.39] : [-0.33];
    const poleH = style === 'highway' ? 7.2 * z : 4.8 * z;
    for (const lu of lampOffsets) {
      const [lampX, lampY] = isoCenterPt(sx, sy, w, h, lu, style === 'highway' ? -0.39 : -0.33);
      if (nightFactor > 0.2) {
        ctx.fillStyle =
          style === 'highway'
            ? `rgba(186, 230, 253, ${(0.22 * nightFactor).toFixed(2)})`
            : `rgba(253, 224, 71, ${(0.18 * nightFactor).toFixed(2)})`;
        ctx.beginPath();
        ctx.ellipse(lampX, lampY + 0.7 * z, (style === 'highway' ? 6.8 : 5.4) * z, (style === 'highway' ? 3.4 : 2.7) * z, 0, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.fillStyle = '#334155';
      ctx.fillRect(lampX - 0.55 * z, lampY - poleH, 1.1 * z, poleH);
      ctx.fillStyle =
        nightFactor > 0.15
          ? style === 'highway'
            ? '#e0f2fe'
            : '#fde047'
          : '#e2e8f0';
      ctx.beginPath();
      ctx.arc(lampX, lampY - poleH - 0.2 * z, (nightFactor > 0.15 ? 2.1 : 1.25) * z, 0, Math.PI * 2);
      ctx.fill();
      if (collectEmissives && activeEmissiveQueue && nightFactor > 0.15) {
        activeEmissiveQueue.push({
          kind: 'lamp',
          x: lampX,
          y: lampY,
          poleY: lampY - poleH - 0.2 * z,
          z,
          cool: style === 'highway',
        });
      }
    }
  }
  if (
    collectEmissives &&
    activeEmissiveQueue &&
    nightFactor > 0.2 &&
    t.structure === 'road' &&
    !t.isTunnel &&
    z >= 0.55 &&
    (style === 'tree_avenue' || (style === 'cobble' && t.level >= 2) || style === 'bus_tram') &&
    (t.x + t.y) % 2 === 0
  ) {
    const aveOffset = Math.min(0.41, kCurb + 0.08);
    const avePairs: Array<[number, number]> =
      nW || nE
        ? [
            [-aveOffset * 0.4, -aveOffset],
            [aveOffset * 0.4, aveOffset],
          ]
        : [
            [-aveOffset, -aveOffset * 0.4],
            [aveOffset, aveOffset * 0.4],
          ];
    for (let i = 0; i < avePairs.length; i++) {
      if (i === 1 && z < 0.85) continue;
      const [lu, lv] = avePairs[i];
      const [lx, ly] = isoCenterPt(sx, sy, w, h, lu, lv);
      activeEmissiveQueue.push({
        kind: 'lamp',
        x: lx,
        y: ly,
        poleY: ly - 6.2 * z + 0.5 * z,
        z,
        doubleArm: true,
      });
    }
  }
  drawRoadCurvesAndSpecialInfra(
    ctx,
    state,
    t,
    sx,
    sy,
    w,
    h,
    z,
    activeRenderRot,
    nN,
    nS,
    nW,
    nE,
    kCurb,
    kRoad,
    curbCol,
    roadColor,
    nightFactor,
    timeSec
  );
  if ((t.diagEdges ?? 0) !== 0) {
    const { diagMask } = computeRoadBitmask8(state, t.x, t.y, activeRenderRot, activeVirtualTileLookup);
    drawDiagonalRoadRibbon(ctx, sx, sy, w, h, z, diagMask, roadColor, curbCol, '#facc15');
  }
  drawSpecialRoadDetails(
    ctx,
    t,
    sx,
    sy,
    w,
    h,
    z,
    activeRenderRot,
    nightFactor,
    state.season,
    (nN ? 1 : 0) | (nE ? 2 : 0) | (nS ? 4 : 0) | (nW ? 8 : 0)
  );
  if (t.tunnelTube?.isPortal) {
    drawTunnelPortalFace(ctx, t, sx, sy, h, z, activeRenderRot);
  }
  if (t.hasSubwayStation) {
    drawSidewalkSubwayEntrance(ctx, sx, sy, w, h, z, kCurb, kRoad, nightFactor);
  }
  if (t.waterPipe) {
    drawRoadWaterConduit(ctx, state, t, sx, sy, w, h, z, nightFactor);
  }
  ctx.restore();
}

function dispatchArtDirectorArchitecture(ac: ArchLotContext): boolean {
  return (
    renderResidentialArchitecture(ac) ||
    renderCommercialArchitecture(ac) ||
    renderIndustrialArchitecture(ac) ||
    renderLandmarkFaithDefenseArchitecture(ac)
  );
}

/** Snowy-vs-mild winter flag (visual only); tolerates partial test states. */
function isSnowyNow(state: WorldState): boolean {
  return typeof state.getSnowyWinter !== 'function' || state.getSnowyWinter();
}

function drawStructureSprite(
  ctx: CanvasRenderingContext2D,
  state: WorldState,
  t: Tile,
  sx: number,
  sy: number,
  z: number,
  nightFactor: number,
  timeSec: number,
  collectEmissives = true
): void {
  const st = t.structure;
  if (st === 'none') return;

  const w = TILE_W * z;
  const h = TILE_H * z;
  const centerY = sy + h * 0.5;
  const era = tileStyleEra(t.structureEra, t.x, t.y);
  const ownerCiv = state.getCiv(t.ownerCivId);
  const civColor = ownerCiv?.color ?? '#f59e0b';
  const civAccent = ownerCiv?.accentColor ?? '#fef08a';
  const deityAspect = ownerCiv?.deityAspect ?? state.deityAspect ?? null;
  const festivalActive = Boolean((ownerCiv?.festivalTimer ?? 0) > 0);
  // Snow caps only in a snowy winter (sim/seasons.ts); a mild winter is just as cold, so the smoke still thickens.
  const isWinter = state.season === 'Winter' && isSnowyNow(state);
  const smokeStrength = state.season === 'Winter' || nightFactor > 0.25 ? 1.35 : 1;

  if (st === 'road' || st === 'bridge' || st === 'roundabout' || st === 'toll_booth') {
    drawRoadOrBridge(ctx, state, t, sx, sy, w, h, z, nightFactor, timeSec, collectEmissives);
    return;
  }

  if (st === 'rail_track' || st === 'rail_bridge') {
    drawRailOrBridge(ctx, state, t, sx, sy, w, h, z);
    return;
  }

  if (drawNewTransportStructure(ctx, t, sx, sy, w, h, z, activeRenderRot, nightFactor, timeSec)) {
    return;
  }

  const litWin = nightFactor > 0.28 && t.missingUtility !== 'power' && t.missingUtility !== 'road';
  const archStyle = ((t.x * 7 + t.y * 13 + t.variant * 3) >>> 0) % 6;
  const palIdx = ((t.x * 11 + t.y * 5 + t.variant) >>> 0) % 6;
  const bSeed = (t.x * 73 + t.y * 137 + t.variant * 19) >>> 0;

  if (drawCivicExpansionSprite(ctx, t, sx, sy, w, h, z, centerY, nightFactor, litWin, civColor, timeSec)) {
    return;
  }

  if (st === 'ruins') {
    if (t.breached) {
      // Breached Rampart Gap: flanking shattered stone bastion stubs + scorched breach lane & smoldering rubble
      drawParcelPad(ctx, sx, sy, w, h, 'rgba(41, 37, 36, 0.55)', '#ef4444', 0.84);
      drawDiamond(ctx, sx, sy + h * 0.16, w * 0.62, h * 0.62, '#1c1917', '#57534e', 0.8);
      drawIsoBox(ctx, sx - 8.5 * z, centerY - 1.5 * z, 7.5 * z, 3.8 * z, 6.2 * z, '#cbd5e1', '#94a3b8', '#475569', '#1e293b');
      drawIsoBox(ctx, sx + 8.5 * z, centerY + 1.2 * z, 7.5 * z, 3.8 * z, 5.4 * z, '#cbd5e1', '#94a3b8', '#475569', '#1e293b');
      ctx.fillStyle = '#78716c';
      ctx.fillRect(sx - 2.5 * z, centerY + 1 * z, 2.2 * z, 1.5 * z);
      ctx.fillRect(sx + 1.2 * z, centerY - 0.5 * z, 2.4 * z, 1.6 * z);
      ctx.fillStyle = `rgba(249, 115, 22, ${(0.45 + 0.25 * Math.sin(timeSec * 6 + t.x)).toFixed(2)})`;
      ctx.beginPath();
      ctx.arc(sx, centerY + 0.5 * z, 2.1 * z, 0, Math.PI * 2);
      ctx.fill();
      return;
    }
    const rStyle = (t.x + t.y) % 3;
    drawParcelPad(ctx, sx, sy, w, h, 'rgba(100, 116, 139, 0.24)', '#57534e', 0.78);
    if (rStyle === 0) {
      drawBuildingShadow(ctx, sx - 2 * z, centerY - 2 * z, 14 * z, 7 * z, 4.5 * z, nightFactor);
      drawIsoBox(ctx, sx - 2 * z, centerY - 2 * z, 14 * z, 7 * z, 3.8 * z, '#78716c', '#57534e', '#44403c');
      drawIsoArchRow(ctx, sx - 2 * z, centerY - 2 * z, 14 * z, 7 * z, 0, 2.4 * z, 2, z, 'right', '#1c1917');
      drawIsoBox(ctx, sx + 4 * z, centerY - 1 * z, 6.5 * z, 3.2 * z, 6.5 * z, '#a8a29e', '#78716c', '#57534e');
    } else if (rStyle === 1) {
      drawIsoBox(ctx, sx - 4 * z, centerY - 2 * z, 5 * z, 2.5 * z, 7.5 * z, '#d6d3d1', '#a8a29e', '#78716c');
      drawIsoBox(ctx, sx + 3 * z, centerY - 0.5 * z, 5 * z, 2.5 * z, 5 * z, '#cbd5e1', '#94a3b8', '#64748b');
      drawMiniTree(ctx, sx + 7.5 * z, centerY + 1 * z, 1.9, z, state.season, t.variant);
    } else {
      drawIsoBox(ctx, sx, centerY - 2.5 * z, 15 * z, 7.5 * z, 4.8 * z, '#9a3412', '#78350f', '#451a03');
      drawIsoWindowGrid(ctx, sx, centerY - 2.5 * z, 15 * z, 7.5 * z, 4.8 * z, 1, 3, z, {
        litWin: false,
        nightFactor: 1,
        seed: bSeed,
        dayGlassL: '#1c1917',
        dayGlassR: '#0c0a09',
      });
      drawMiniTree(ctx, sx - 6.5 * z, centerY + 1.5 * z, 2.0, z, state.season, t.variant + 1);
    }
    return;
  }

  // Generalized Multi-Tile Footprint (1x1, Long 2x1/1x2/3x1/1x3/3x2/2x3, 2x2 & Big 3x3)
  if (isMultiTile(t)) {
    const isInd =
      st === 'factory' ||
      st === 'warehouse' ||
      st === 'workshop' ||
      st === 'power_plant' ||
      st === 'recycling_center';
    const isGreen =
      st === 'park' ||
      st === 'villa' ||
      st === 'farm' ||
      st === 'botanical_dome' ||
      st === 'world_tree_sanctum';
    const cellFill = isGreen
      ? 'rgba(34, 197, 94, 0.24)'
      : isInd
        ? 'rgba(100, 116, 139, 0.36)'
        : 'rgba(203, 213, 225, 0.36)';
    drawDiamond(ctx, sx, sy, w + 0.9, h + 0.9, cellFill);
    if (!isMultiTileFrontCorner(t, activeRenderRot)) return;

    const { mw, mh } = getRotatedMultiTileDims(t, activeRenderRot);
    const rawSz = getMultiTileSize(t);
    const proj = makeLotProjector(sx, sy, w, h, mw, mh);

    // Unified outer lot perimeter curb
    const pB = proj(0.05, 0.05);
    const pR = proj(mw - 0.05, 0.05);
    const pF = proj(mw - 0.05, mh - 0.05);
    const pL = proj(0.05, mh - 0.05);
    ctx.strokeStyle = isInd ? '#d97706' : isGreen ? '#15803d' : civColor;
    ctx.lineWidth = Math.max(0.9, 1.15 * z);
    ctx.beginPath();
    ctx.moveTo(pB[0], pB[1]);
    ctx.lineTo(pR[0], pR[1]);
    ctx.lineTo(pF[0], pF[1]);
    ctx.lineTo(pL[0], pL[1]);
    ctx.closePath();
    ctx.stroke();

    // Multi-Tile Construction Site + Cranes
    if (t.buildProgress < 100) {
      const progress = t.buildProgress / 100;
      const hBuild = (10 + progress * 16) * z;
      drawIsoLotPrism(ctx, proj, 0.14, 0.14, mw - 0.14, mh - 0.14, hBuild * 0.65, z, '#cbd5e1', '#94a3b8', '#64748b');
      const [crX, crY] = proj(0.28, 0.28, -hBuild * 0.65);
      const crTop = crY - hBuild * 0.45 - 8 * z;
      ctx.strokeStyle = '#f59e0b';
      ctx.lineWidth = Math.max(1.2, 1.5 * z);
      ctx.beginPath();
      ctx.moveTo(crX, crY);
      ctx.lineTo(crX, crTop);
      ctx.moveTo(crX - 5 * z, crTop + 1.5 * z);
      ctx.lineTo(crX + 16 * z, crTop - 2 * z);
      ctx.stroke();
      const [bx, by] = proj(mw * 0.5, mh * 0.5, -hBuild - 12 * z);
      const barW = 24 * z;
      ctx.fillStyle = 'rgba(15, 23, 42, 0.85)';
      ctx.fillRect(bx - barW * 0.5, by, barW, 3 * z);
      ctx.fillStyle = '#4ade80';
      ctx.fillRect(bx - barW * 0.5, by, barW * progress, 3 * z);
      return;
    }

    const facingInfo = getRoadFacingInfo(state, t, rawSz.w, rawSz.h, activeRenderRot);
    const ox = t.multiTileOrigin?.x ?? t.x;
    const oy = t.multiTileOrigin?.y ?? t.y;
    const stepSw = viewStepToWorldDelta(0, 1, activeRenderRot);
    const stepSe = viewStepToWorldDelta(1, 0, activeRenderRot);
    const stepNw = viewStepToWorldDelta(-1, 0, activeRenderRot);
    const stepNe = viewStepToWorldDelta(0, -1, activeRenderRot);
    const outsideMulti = (nx: number, ny: number): boolean =>
      inBounds(nx, ny) && (nx < ox || nx >= ox + rawSz.w || ny < oy || ny >= oy + rawSz.h);
    let railNw = false;
    let railNe = false;
    let railSw = false;
    let railSe = false;
    for (let dy = 0; dy < rawSz.h; dy++) {
      for (let dx = 0; dx < rawSz.w; dx++) {
        const px = ox + dx;
        const py = oy + dy;
        if (!railSw && outsideMulti(px + stepSw.dx, py + stepSw.dy) && isRailConnectable(state.tiles[py + stepSw.dy]?.[px + stepSw.dx])) {
          railSw = true;
        }
        if (!railSe && outsideMulti(px + stepSe.dx, py + stepSe.dy) && isRailConnectable(state.tiles[py + stepSe.dy]?.[px + stepSe.dx])) {
          railSe = true;
        }
        if (!railNw && outsideMulti(px + stepNw.dx, py + stepNw.dy) && isRailConnectable(state.tiles[py + stepNw.dy]?.[px + stepNw.dx])) {
          railNw = true;
        }
        if (!railNe && outsideMulti(px + stepNe.dx, py + stepNe.dy) && isRailConnectable(state.tiles[py + stepNe.dy]?.[px + stepNe.dx])) {
          railNe = true;
        }
      }
    }
    const tileDistrict = getDistrictForTile(state, t);
    const archTheme = tileDistrict?.archTheme ?? 'auto_era';
    const acMulti: ArchLotContext = {
      ctx,
      st,
      era,
      level: t.level,
      season: state.season,
      proj,
      mw,
      mh,
      sx,
      sy,
      tileW: w,
      tileH: h,
      z,
      nightFactor,
      timeSec,
      litWin,
      archStyle,
      seed: bSeed,
      civColor,
      civAccent,
      smokeStrength,
      facing: facingInfo,
      deityAspect,
      festivalActive,
      blockaded: Boolean(t.blockaded),
      archTheme,
      railConn: { nw: railNw, ne: railNe, sw: railSw, se: railSe },
    };
    const microOpts = {
      season: state.season,
      timeSec,
      festivalActive,
      deityAspect,
    };
    const isCacheableMulti =
      !festivalActive &&
      t.onFire === 0 &&
      t.plagueTimer === 0 &&
      z <= 1.5 &&
      (st === 'apartment' || st === 'office_tower' || st === 'warehouse' || st === 'emporium' || st === 'park' || st === 'villa');
    let drewMulti = false;
    if (isCacheableMulti) {
      const facingMask = (facingInfo.sw ? 1 : 0) | (facingInfo.se ? 2 : 0) | (facingInfo.nw ? 4 : 0) | (facingInfo.ne ? 8 : 0);
      const stamp = buildingStampCache.getOrCreate(
        {
          st,
          era,
          level: t.level,
          mw,
          mh,
          archStyle,
          palIdx,
          archTheme,
          season: state.season,
          nightBucket: nightFactor > 0.25 ? 1 : 0,
          rot: activeRenderRot,
          zoom: z,
          facingMask,
          civColor,
          historic: Boolean(t.historic),
          blockaded: Boolean(t.blockaded),
        },
        (sc, csx, csy, cz) => {
          const cw = TILE_W * cz;
          const ch = TILE_H * cz;
          const cProj = makeLotProjector(csx, csy, cw, ch, mw, mh);
          dispatchArtDirectorArchitecture({
            ...acMulti,
            ctx: sc,
            proj: cProj,
            sx: csx,
            sy: csy,
            tileW: cw,
            tileH: ch,
            z: cz,
          });
        }
      );
      if (stamp) {
        const blitScale = z / stamp.scale;
        ctx.drawImage(
          stamp.canvas,
          sx - stamp.anchorX * blitScale,
          sy - stamp.anchorY * blitScale,
          stamp.widthPx * blitScale,
          stamp.heightPx * blitScale
        );
        drewMulti = true;
      }
    }
    if (drewMulti || dispatchArtDirectorArchitecture(acMulti)) {
      drawDistrictThemeAccent(ctx, proj, mw, mh, z, archTheme);
      drawMultiTileLotMicroProps(ctx, proj, mw, mh, z, st, nightFactor, bSeed, facingInfo, microOpts);
      if (collectEmissives && activeEmissiveQueue && nightFactor > 0.15) {
        if (st === 'cargo_seaport') {
          const [b1x, b1y] = proj(mw * 0.25, mh * 0.2, -14 * z);
          const [b2x, b2y] = proj(mw * 0.8, mh * 0.78, -9 * z);
          activeEmissiveQueue.push({ kind: 'beacon', x: b1x, y: b1y, color: t.blockaded ? '#ef4444' : '#f59e0b', z });
          activeEmissiveQueue.push({ kind: 'beacon', x: b2x, y: b2y, color: '#22d3ee', z });
        } else if ((st === 'emporium' || st === 'office_tower' || st === 'market' || st === 'bank' || st === 'tavern') && litWin) {
          const [nx, ny] = proj(mw * 0.5, mh * 0.5, -(st === 'office_tower' ? 28 : 16) * z);
          activeEmissiveQueue.push({
            kind: 'neon',
            x: nx,
            y: ny,
            w: 11 * z,
            h: 3.4 * z,
            color: st === 'tavern' ? '#fb7185' : st === 'market' ? '#4ade80' : '#38bdf8',
            z,
          });
        }
      }
      return;
    }

    // Monuments (stadium, opera_house, botanical_dome) scaled to any (mw, mh)
    if (isMultiTile2x2(st)) {
      const [mcX, mcY] = proj(mw * 0.5, mh * 0.5);
      const sc = Math.min(mw, mh) * 0.5;
      if (st === 'stadium') {
        // 3D Coliseum Stadium Bowl w/ Exterior Arched Concourse, Cantilevered White Canopy, Striped Turf Pitch & Scoreboard
        ctx.fillStyle = 'rgba(15, 23, 42, 0.3)';
        ctx.beginPath();
        ctx.ellipse(mcX + 6 * z * sc, mcY, w * 0.74 * sc, h * 0.74 * sc, 0, 0, Math.PI * 2);
        ctx.fill();
        // Stepped concrete exterior drum + arched portals
        ctx.fillStyle = '#475569';
        ctx.beginPath();
        ctx.ellipse(mcX, mcY - 2 * z * sc, w * 0.74 * sc, h * 0.74 * sc, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#cbd5e1';
        ctx.beginPath();
        ctx.ellipse(mcX, mcY - 8 * z * sc, w * 0.74 * sc, h * 0.74 * sc, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = '#f8fafc';
        ctx.lineWidth = 2.0 * z;
        ctx.stroke();
        // Exterior stadium concourse portals along visible front arc
        ctx.fillStyle = litWin ? '#fde68a' : '#0f172a';
        for (let a = 0.15; a <= 0.85; a += 0.14) {
          const ang = a * Math.PI;
          const ax = mcX + Math.cos(ang) * w * 0.66 * sc;
          const ay = mcY - 3.5 * z * sc + Math.sin(ang) * h * 0.66 * sc;
          ctx.fillRect(ax - 1.4 * z, ay - 2.6 * z, 2.8 * z, 3.2 * z);
        }
        // Team-colored upper seating bowl
        ctx.fillStyle = civColor;
        ctx.beginPath();
        ctx.ellipse(mcX, mcY - 9 * z * sc, w * 0.62 * sc, h * 0.62 * sc, 0, 0, Math.PI * 2);
        ctx.fill();
        // Striped two-tone emerald turf field + crisp pitch lines
        ctx.fillStyle = '#15803d';
        ctx.beginPath();
        ctx.ellipse(mcX, mcY - 8 * z * sc, w * 0.44 * sc, h * 0.44 * sc, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#22c55e';
        for (const stripe of [-0.22, 0, 0.22]) {
          ctx.fillRect(mcX + stripe * w * sc - 2.5 * z, mcY - 12 * z * sc, 5 * z, 8 * z * sc);
        }
        ctx.strokeStyle = 'rgba(248, 250, 252, 0.9)';
        ctx.lineWidth = 1.1 * z;
        ctx.beginPath();
        ctx.ellipse(mcX, mcY - 8 * z * sc, w * 0.4 * sc, h * 0.4 * sc, 0, 0, Math.PI * 2);
        ctx.stroke();
        ctx.beginPath();
        ctx.ellipse(mcX, mcY - 8 * z * sc, 5.5 * z * sc, 2.8 * z * sc, 0, 0, Math.PI * 2);
        ctx.stroke();
        // North-end Jumbo LED Scoreboard
        ctx.fillStyle = '#0f172a';
        ctx.strokeStyle = '#fbbf24';
        ctx.lineWidth = 1.1 * z;
        ctx.fillRect(mcX - 7 * z * sc, mcY - 22 * z * sc, 14 * z * sc, 5.5 * z * sc);
        ctx.strokeRect(mcX - 7 * z * sc, mcY - 22 * z * sc, 14 * z * sc, 5.5 * z * sc);
        ctx.fillStyle = '#38bdf8';
        ctx.fillRect(mcX - 5.2 * z * sc, mcY - 20.5 * z * sc, 10.4 * z * sc, 2.6 * z * sc);
        // 4 Towering Floodlight Masts
        for (const [fx, fy] of [
          [-0.6 * w * sc, -0.18 * h * sc],
          [0.6 * w * sc, -0.18 * h * sc],
          [-0.38 * w * sc, -0.54 * h * sc],
          [0.38 * w * sc, -0.54 * h * sc],
        ]) {
          ctx.fillStyle = '#334155';
          ctx.fillRect(mcX + fx - 1.1 * z, mcY + fy - 16 * z * sc, 2.2 * z, 16 * z * sc);
          ctx.fillStyle = nightFactor > 0.2 ? '#fef08a' : '#f8fafc';
          ctx.beginPath();
          ctx.arc(mcX + fx, mcY + fy - 16.5 * z * sc, 2.8 * z, 0, Math.PI * 2);
          ctx.fill();
        }
      } else if (st === 'opera_house') {
        // Rose-Granite Waterfront Podium + Red-Carpet Grand Staircase + 4 Glazed Pearl Parabolic Shell Sails
        drawIsoLotPrism(ctx, proj, 0.1, 0.1, mw - 0.1, mh - 0.1, 7.2 * z * sc, z, '#e7d5c4', '#d6bfaa', '#9a7b63', {
          floors: 1,
          arches: true,
          archFill: litWin ? '#fde68a' : '#38bdf8',
          litWin,
          nightFactor,
          seed: bSeed,
          trimCol: '#eab308',
        });
        // Ceremonial crimson grand staircase at front
        const [st0, st0Y] = proj(mw * 0.42, mh - 0.08, -7.2 * z * sc);
        const [st1, st1Y] = proj(mw * 0.58, mh - 0.08, -7.2 * z * sc);
        const [sb1, sb1Y] = proj(mw * 0.62, mh + 0.02, 0);
        const [sb0, sb0Y] = proj(mw * 0.38, mh + 0.02, 0);
        fillQuad(ctx, [st0, st0Y], [st1, st1Y], [sb1, sb1Y], [sb0, sb0Y], '#b91c1c', '#fde047', 0.9 * z);
        for (const [oxs, oys, sw, sh] of [
          [-12 * sc, -9 * sc, 14 * sc, 22 * sc],
          [-3 * sc, -7.5 * sc, 17 * sc, 28 * sc],
          [6 * sc, -6 * sc, 15 * sc, 24 * sc],
          [13 * sc, -4.5 * sc, 11 * sc, 17 * sc],
        ]) {
          // Glazed pearl-white ceramic shell vault
          ctx.fillStyle = '#ffffff';
          ctx.strokeStyle = '#cbd5e1';
          ctx.lineWidth = 1.2 * z;
          ctx.beginPath();
          ctx.moveTo(mcX + (oxs - sw * 0.5) * z, mcY + oys * z);
          ctx.quadraticCurveTo(mcX + (oxs - 2.5) * z, mcY + (oys - sh) * z, mcX + (oxs + sw * 0.5) * z, mcY + oys * z);
          ctx.closePath();
          ctx.fill();
          ctx.stroke();
          // Warm amber acoustic glass curtain inside each shell mouth
          ctx.fillStyle = litWin ? '#fbbf24' : '#0284c7';
          ctx.beginPath();
          ctx.moveTo(mcX + (oxs - sw * 0.24) * z, mcY + oys * z);
          ctx.quadraticCurveTo(mcX + oxs * z, mcY + (oys - sh * 0.52) * z, mcX + (oxs + sw * 0.34) * z, mcY + oys * z);
          ctx.closePath();
          ctx.fill();
        }
      } else {
        // Botanical Biodome: Stone Terrace + Turquoise Koi Reflecting Pool + 3 Geodesic Lattice Crystal Domes w/ Tropical Flora
        drawIsoLotPrism(ctx, proj, 0.1, 0.1, mw - 0.1, mh - 0.1, 5.2 * z * sc, z, '#166534', '#cbd5e1', '#64748b', {
          floors: 1,
          arches: true,
          litWin,
          nightFactor,
          seed: bSeed,
          trimCol: '#34d399',
        });
        // Outdoor turquoise lily/koi pond on front terrace
        const [pdX, pdY] = proj(mw * 0.72, mh * 0.74, -5.2 * z * sc);
        ctx.fillStyle = '#06b6d4';
        ctx.strokeStyle = '#e0f2fe';
        ctx.lineWidth = 0.9 * z;
        ctx.beginPath();
        ctx.ellipse(pdX, pdY, 6.5 * z * sc, 3.2 * z * sc, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        for (const [dx, dy, rad] of [
          [-10.5 * sc, -4.5 * sc, 9.8 * sc],
          [10 * sc, -3.5 * sc, 9.2 * sc],
          [-0.5 * sc, -8 * sc, 14.2 * sc],
        ]) {
          const dcx = mcX + dx * z;
          const dcy = mcY + dy * z;
          drawMiniTree(ctx, dcx - 2 * z, dcy, rad * 0.27, z, 'Spring', 1);
          ctx.fillStyle = '#ec4899';
          ctx.beginPath();
          ctx.arc(dcx + 2.5 * z, dcy - 1.5 * z, 1.5 * z, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = nightFactor > 0.25 ? 'rgba(52, 211, 153, 0.56)' : 'rgba(186, 230, 253, 0.68)';
          ctx.strokeStyle = '#f8fafc';
          ctx.lineWidth = 1.3 * z;
          ctx.beginPath();
          ctx.arc(dcx, dcy, rad * z, Math.PI, 0);
          ctx.closePath();
          ctx.fill();
          ctx.stroke();
          // Geodesic hexagonal steel space-frame ribs
          ctx.strokeStyle = 'rgba(255, 255, 255, 0.72)';
          ctx.lineWidth = 0.75 * z;
          ctx.beginPath();
          ctx.ellipse(dcx, dcy, rad * 0.52 * z, rad * 0.98 * z, 0, Math.PI, 0);
          ctx.moveTo(dcx - rad * 0.85 * z, dcy - rad * 0.48 * z);
          ctx.lineTo(dcx + rad * 0.85 * z, dcy - rad * 0.48 * z);
          ctx.stroke();
        }
      }
      drawMultiTileLotMicroProps(ctx, proj, mw, mh, z, st, nightFactor, bSeed, facingInfo, microOpts);
      if (festivalActive) {
        drawFestivalPlazaOverlay(ctx, proj, mw, mh, z, timeSec, nightFactor, civColor, civAccent, 0);
      }
      if (collectEmissives && activeEmissiveQueue && nightFactor > 0.15 && litWin && (st === 'stadium' || st === 'opera_house')) {
        const [nx, ny] = proj(mw * 0.5, mh * 0.5, -18 * z);
        activeEmissiveQueue.push({
          kind: 'neon',
          x: nx,
          y: ny,
          w: 12 * z,
          h: 3.6 * z,
          color: st === 'stadium' ? '#38bdf8' : '#fbbf24',
          z,
        });
      }
      return;
    }

    drawMultiTileComplex(
      ctx,
      state,
      t,
      proj,
      mw,
      mh,
      z,
      nightFactor,
      timeSec,
      litWin,
      archStyle,
      bSeed,
      civColor,
      civAccent,
      smokeStrength
    );
    drawMultiTileLotMicroProps(ctx, proj, mw, mh, z, st, nightFactor, bSeed, facingInfo, microOpts);
    if (festivalActive) {
      drawFestivalPlazaOverlay(ctx, proj, mw, mh, z, timeSec, nightFactor, civColor, civAccent, 0);
    }
    return;
  }

  // Construction scaffolding, steel frame & tower crane if buildProgress < 100
  if (t.buildProgress < 100) {
    const progress = t.buildProgress / 100;
    const hBuild = (6 + progress * 10) * z;
    const bx = sx;
    const by = centerY - 4.5 * z;
    const bw = 18 * z;
    const bh = 9 * z;
    drawParcelPad(ctx, sx, sy, w, h, 'rgba(148, 163, 184, 0.42)', '#b45309', 0.8);
    drawBuildingShadow(ctx, bx, by, bw, bh, hBuild, nightFactor);
    drawIsoBox(ctx, bx, by, bw, bh, hBuild * 0.58, '#cbd5e1', '#94a3b8', '#64748b', '#475569');
    // Steel scaffolding columns & cross-braces
    ctx.strokeStyle = '#d97706';
    ctx.lineWidth = Math.max(0.8, 1.0 * z);
    const hw = bw * 0.5;
    const hh = bh * 0.5;
    ctx.beginPath();
    ctx.moveTo(bx - hw, by + hh);
    ctx.lineTo(bx - hw, by + hh - hBuild);
    ctx.lineTo(bx, by + bh - hBuild);
    ctx.lineTo(bx + hw, by + hh - hBuild);
    ctx.lineTo(bx + hw, by + hh);
    ctx.moveTo(bx, by + bh);
    ctx.lineTo(bx, by + bh - hBuild);
    ctx.moveTo(bx - hw, by + hh);
    ctx.lineTo(bx, by + bh - hBuild);
    ctx.moveTo(bx, by + bh);
    ctx.lineTo(bx + hw, by + hh - hBuild);
    ctx.stroke();
    // Tower crane mast + jib + counterweight + hoist cable
    const craneX = sx - 6.5 * z;
    const craneBaseY = centerY - 2 * z;
    const craneTopY = craneBaseY - hBuild - 5 * z;
    ctx.strokeStyle = '#f59e0b';
    ctx.lineWidth = Math.max(1.1, 1.4 * z);
    ctx.beginPath();
    ctx.moveTo(craneX, craneBaseY);
    ctx.lineTo(craneX, craneTopY);
    ctx.moveTo(craneX - 4.5 * z, craneTopY + 1.2 * z);
    ctx.lineTo(craneX + 11 * z, craneTopY - 1.5 * z);
    ctx.stroke();
    ctx.fillStyle = '#475569';
    ctx.fillRect(craneX - 5 * z, craneTopY + 0.5 * z, 2.4 * z, 1.8 * z);
    ctx.strokeStyle = '#e2e8f0';
    ctx.lineWidth = 0.7;
    ctx.beginPath();
    ctx.moveTo(craneX + 9 * z, craneTopY - 1.1 * z);
    ctx.lineTo(craneX + 9 * z, craneTopY + 3.2 * z);
    ctx.stroke();
    const barW = 18 * z;
    const barH = 2.6 * z;
    ctx.fillStyle = 'rgba(15, 23, 42, 0.85)';
    ctx.fillRect(sx - barW / 2, craneTopY - 5 * z, barW, barH);
    ctx.fillStyle = '#4ade80';
    ctx.fillRect(sx - barW / 2, craneTopY - 5 * z, barW * progress, barH);
    return;
  }

  const roadFacing = getRoadFacingInfo(state, t, 1, 1, activeRenderRot);
  if (
    st === 'house' ||
    st === 'villa' ||
    st === 'townhouse' ||
    st === 'shrine'
  ) {
    drawStreetWalkwayOrDrive(ctx, sx, sy, w, h, z, roadFacing, 'walkway');
  } else if (
    st === 'workshop' ||
    st === 'warehouse' ||
    st === 'factory' ||
    st === 'fire_station' ||
    st === 'police_station' ||
    st === 'recycling_center' ||
    st === 'power_plant' ||
    st === 'granary'
  ) {
    drawStreetWalkwayOrDrive(ctx, sx, sy, w, h, z, roadFacing, 'driveway');
  } else if (
    st === 'market' ||
    st === 'tavern' ||
    st === 'bank' ||
    st === 'emporium' ||
    st === 'apartment' ||
    st === 'office_tower' ||
    st === 'academy' ||
    st === 'school' ||
    st === 'university' ||
    st === 'hospital' ||
    st === 'town_hall'
  ) {
    drawStreetWalkwayOrDrive(ctx, sx, sy, w, h, z, roadFacing, 'plaza_steps');
  }

  const singleProj = makeLotProjector(sx, sy, w, h, 1, 1);
  const nViewN = getViewNeighbor(state, t.x, t.y, 0, -1, activeRenderRot);
  const nViewS = getViewNeighbor(state, t.x, t.y, 0, 1, activeRenderRot);
  const nViewW = getViewNeighbor(state, t.x, t.y, -1, 0, activeRenderRot);
  const nViewE = getViewNeighbor(state, t.x, t.y, 1, 0, activeRenderRot);
  const isWaterConn = (nt: Tile | undefined): boolean =>
    Boolean(
      nt &&
        (nt.terrain === 'water' ||
          nt.terrain === 'deep_water' ||
          nt.structure === 'canal' ||
          nt.structure === 'drawbridge' ||
          nt.structure === 'dock' ||
          nt.structure === 'ferry_terminal' ||
          nt.structure === 'cargo_seaport')
    );
  const tileDistrict1x1 = getDistrictForTile(state, t);
  const acSingle: ArchLotContext = {
    ctx,
    st,
    era,
    level: t.level,
    season: state.season,
    proj: singleProj,
    mw: 1,
    mh: 1,
    sx,
    sy,
    tileW: w,
    tileH: h,
    z,
    nightFactor,
    timeSec,
    litWin,
    archStyle,
    seed: bSeed,
    civColor,
    civAccent,
    smokeStrength,
    facing: roadFacing,
    sameZoneSW: nViewS?.structure === st,
    sameZoneSE: nViewE?.structure === st,
    sameZoneNW: nViewW?.structure === st,
    sameZoneNE: nViewN?.structure === st,
    deityAspect,
    festivalActive,
    drawbridgeOpen: Boolean(t.drawbridgeOpen),
    blockaded: Boolean(t.blockaded),
    archTheme: tileDistrict1x1?.archTheme ?? 'auto_era',
    waterConn: {
      nw: isWaterConn(nViewW),
      ne: isWaterConn(nViewN),
      sw: isWaterConn(nViewS),
      se: isWaterConn(nViewE),
    },
    railConn: {
      nw: isRailConnectable(nViewW),
      ne: isRailConnectable(nViewN),
      sw: isRailConnectable(nViewS),
      se: isRailConnectable(nViewE),
    },
  };
  const isCacheableSingle =
    !festivalActive &&
    !t.drawbridgeOpen &&
    t.onFire === 0 &&
    t.plagueTimer === 0 &&
    z <= 1.5 &&
    (st === 'house' || st === 'townhouse' || st === 'villa' || st === 'market' || st === 'tavern' || st === 'bank' || st === 'workshop' || st === 'warehouse' || st === 'school' || st === 'shrine');
  let drewSingle = false;
  if (isCacheableSingle) {
    const facingMask = (roadFacing.sw ? 1 : 0) | (roadFacing.se ? 2 : 0) | (roadFacing.nw ? 4 : 0) | (roadFacing.ne ? 8 : 0);
    const stamp = buildingStampCache.getOrCreate(
      {
        st,
        era,
        level: t.level,
        mw: 1,
        mh: 1,
        archStyle,
        palIdx,
        archTheme: tileDistrict1x1?.archTheme ?? 'auto_era',
        season: state.season,
        nightBucket: nightFactor > 0.25 ? 1 : 0,
        rot: activeRenderRot,
        zoom: z,
        facingMask,
        civColor,
        historic: Boolean(t.historic),
        blockaded: Boolean(t.blockaded),
      },
      (sc, csx, csy, cz) => {
        const cw = TILE_W * cz;
        const ch = TILE_H * cz;
        const cProj = makeLotProjector(csx, csy, cw, ch, 1, 1);
        dispatchArtDirectorArchitecture({
          ...acSingle,
          ctx: sc,
          proj: cProj,
          sx: csx,
          sy: csy,
          tileW: cw,
          tileH: ch,
          z: cz,
        });
      }
    );
    if (stamp) {
      const blitScale = z / stamp.scale;
      ctx.drawImage(
        stamp.canvas,
        sx - stamp.anchorX * blitScale,
        sy - stamp.anchorY * blitScale,
        stamp.widthPx * blitScale,
        stamp.heightPx * blitScale
      );
      drewSingle = true;
    }
  }
  if (drewSingle || dispatchArtDirectorArchitecture(acSingle)) {
    drawDistrictThemeAccent(ctx, singleProj, 1, 1, z, tileDistrict1x1?.archTheme);
    if (collectEmissives && activeEmissiveQueue && nightFactor > 0.15) {
      if (
        litWin &&
        (st === 'market' || st === 'tavern' || st === 'bank' || st === 'emporium' || st === 'office_tower')
      ) {
        const signY = st === 'office_tower' ? centerY - 24 * z : st === 'emporium' ? centerY - 16 * z : centerY - 10 * z;
        const signCol =
          st === 'tavern'
            ? '#fb7185'
            : st === 'market'
              ? '#4ade80'
              : st === 'bank'
                ? '#fbbf24'
                : st === 'emporium'
                  ? '#e879f9'
                  : '#38bdf8';
        activeEmissiveQueue.push({
          kind: 'neon',
          x: sx,
          y: signY,
          w: (st === 'office_tower' ? 9.5 : 7.5) * z,
          h: 2.6 * z,
          color: signCol,
          z,
        });
      } else if (st === 'ferry_terminal') {
        activeEmissiveQueue.push({
          kind: 'beacon',
          x: sx + 4 * z,
          y: centerY - 9 * z,
          color: t.blockaded ? '#ef4444' : '#2dd4bf',
          z,
        });
      } else if (st === 'drawbridge' && t.drawbridgeOpen) {
        activeEmissiveQueue.push({
          kind: 'beacon',
          x: sx - 5 * z,
          y: centerY - 7 * z,
          color: '#f97316',
          z,
        });
        activeEmissiveQueue.push({
          kind: 'beacon',
          x: sx + 5 * z,
          y: centerY - 7 * z,
          color: '#ef4444',
          z,
        });
      }
    }
    if (t.historic && z >= 0.62) {
      ctx.fillStyle = 'rgba(15, 23, 42, 0.85)';
      ctx.strokeStyle = '#fbbf24';
      ctx.lineWidth = 1.1;
      ctx.beginPath();
      ctx.arc(sx + 8.5 * z, centerY + 4.2 * z, 3.2 * z, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#fde047';
      ctx.beginPath();
      ctx.arc(sx + 8.5 * z, centerY + 4.2 * z, 1.5 * z, 0, Math.PI * 2);
      ctx.fill();
    }
    return;
  }

  if (st === 'farm') {
    const fStyle = archStyle % 3;
    drawDiamond(ctx, sx, sy + h * 0.14, w * 0.74, h * 0.74, '#78350f', '#92400e', 0.8);
    drawDiamond(ctx, sx - w * 0.13, sy + h * 0.24, w * 0.34, h * 0.34, fStyle === 1 ? '#4d7c0f' : '#65a30d');
    drawDiamond(ctx, sx + w * 0.13, sy + h * 0.38, w * 0.34, h * 0.34, fStyle === 2 ? '#84cc16' : '#ca8a04');
    if (fStyle === 1) {
      // Sunlit fruit orchard rows + stone farmhouse
      drawGableHouse(ctx, sx + 5 * z, centerY - 2 * z, 9.5 * z, 4.8 * z, 4.5 * z, 3.6 * z, '#9a3412', '#78350f', '#ede0c8', '#bfa988', {
        litWin,
        chimney: true,
        snowCap: isWinter,
      });
      drawMiniTree(ctx, sx - 6.5 * z, centerY, 2.2, z, state.season, 0);
      drawMiniTree(ctx, sx - 2.5 * z, centerY + 2 * z, 2.1, z, state.season, 2);
      drawMiniTree(ctx, sx - 7.5 * z, centerY + 3 * z, 2.0, z, state.season, 1);
    } else {
      // Swaying crop rows + Classic Red Gambrel/Gable Barn & Silo
      const wave = Math.sin(timeSec * 2.5 + t.x) * 0.7 * z;
      ctx.strokeStyle = fStyle === 2 ? '#84cc16' : '#facc15';
      ctx.lineWidth = Math.max(0.9, 1.3 * z);
      for (let i = -1; i <= 1; i++) {
        ctx.beginPath();
        ctx.moveTo(sx - 6 * z + i * 2.4 * z, centerY + 3 * z + i * 1.1 * z);
        ctx.lineTo(sx - 6 * z + i * 2.4 * z + wave, centerY - 1 * z + i * 1.1 * z);
        ctx.stroke();
      }
      drawGableHouse(ctx, sx + 5.5 * z, centerY - 2 * z, 9.5 * z, 4.8 * z, 4.5 * z, 3.8 * z, '#dc2626', '#991b1b', '#f8fafc', '#cbd5e1', {
        litWin,
        doorColor: '#78350f',
        snowCap: isWinter,
      });
      if (fStyle === 0) {
        drawIsoCylinder(ctx, sx + 9.2 * z, centerY - 1.2 * z, 2.0 * z, 1.0 * z, 6.8 * z, '#e2e8f0', '#cbd5e1', '#64748b');
        drawIsoDome(ctx, sx + 9.2 * z, centerY - 1.2 * z - 1.0 * z, 4.2 * z, 2.0 * z, 6.8 * z, 2.0 * z, '#94a3b8', '#475569');
      }
    }
    if (era === 3) {
      drawIsoCylinder(ctx, sx - 6 * z, centerY - 1.5 * z, 2.6 * z, 1.3 * z, 9.5 * z, '#f1f5f9', '#e2e8f0', '#94a3b8');
      drawPyramidRoof(ctx, sx - 6 * z, centerY - 2.8 * z, 5.6 * z, 2.8 * z, 9.5 * z, 2.8 * z, '#dc2626', '#991b1b');
      ctx.save();
      ctx.translate(sx - 6 * z, centerY - 11.5 * z);
      ctx.rotate(timeSec * 1.6);
      ctx.strokeStyle = '#fde68a';
      ctx.lineWidth = 1.2 * z;
      ctx.beginPath();
      ctx.moveTo(-4.8 * z, 0);
      ctx.lineTo(4.8 * z, 0);
      ctx.moveTo(0, -4.8 * z);
      ctx.lineTo(0, 4.8 * z);
      ctx.stroke();
      ctx.restore();
    } else if (era >= 4) {
      // Crystal Hydroponic Glasshouse with interior glow & ridge mullions
      drawBuildingShadow(ctx, sx - 6 * z, centerY - 4 * z, 9.5 * z, 4.8 * z, 5.5 * z, nightFactor);
      drawIsoBox(ctx, sx - 6 * z, centerY - 4 * z, 9.5 * z, 4.8 * z, 5.5 * z, '#e0f2fe', '#93c5fd', '#3b82f6', '#475569');
      drawIsoWindowGrid(ctx, sx - 6 * z, centerY - 4 * z, 9.5 * z, 4.8 * z, 5.5 * z, 2, 3, z, {
        litWin: true,
        nightFactor: Math.max(0.4, nightFactor),
        seed: bSeed,
        dayGlassL: '#86efac',
        dayGlassR: '#38bdf8',
      });
      drawPyramidRoof(ctx, sx - 6 * z, centerY - 4 * z, 9.5 * z, 4.8 * z, 5.5 * z, 2.6 * z, '#e0f2fe', '#7dd3fc');
    }
    if (t.level >= 2) {
      drawIsoCylinder(ctx, sx - 1 * z, centerY + 4.5 * z, 2.4 * z, 1.2 * z, 5.2 * z, '#fde047', '#f59e0b', '#b45309');
    }
    return;
  }

  if (st === 'town_hall') {
    drawParcelPad(ctx, sx, sy, w, h, 'rgba(203, 213, 225, 0.55)', '#94a3b8', 0.86);
    if (era === 1) {
      drawGableHouse(ctx, sx - 2 * z, centerY, 18 * z, 9 * z, 8.5 * z, 6 * z, '#b45309', '#92400e', '#d6b48a', '#b68f61', {
        litWin: true,
        chimney: true,
        snowCap: isWinter,
      });
      drawChimneySmoke(ctx, sx + 0.5 * z, centerY - 18.5 * z, z, timeSec, t.x * 0.2 + t.y * 0.1, smokeStrength);
      const flick = Math.sin(timeSec * 10) * 1 * z;
      ctx.fillStyle = '#f97316';
      ctx.beginPath();
      ctx.arc(sx + 8 * z, centerY + 3 * z, 2.8 * z + flick * 0.3, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#fef08a';
      ctx.beginPath();
      ctx.arc(sx + 8 * z, centerY + 2.4 * z, 1.4 * z, 0, Math.PI * 2);
      ctx.fill();
    } else if (era === 2) {
      drawBuildingShadow(ctx, sx, centerY - 6 * z, 23 * z, 11.5 * z, 11 * z, nightFactor);
      drawIsoBox(ctx, sx, centerY - 6 * z, 23 * z, 11.5 * z, 11 * z, '#c2410c', '#f1f5f9', '#cbd5e1', '#9a3412');
      drawIsoWindowGrid(ctx, sx, centerY - 6 * z, 23 * z, 11.5 * z, 11 * z, 2, 4, z, {
        litWin,
        nightFactor,
        seed: bSeed,
        botPadFrac: 0.36,
      });
      drawIsoArchRow(ctx, sx, centerY - 6 * z, 23 * z, 11.5 * z, 0, 3.4 * z, 3, z, 'right', '#1e293b', '#94a3b8');
      drawGableHouse(ctx, sx, centerY - 12 * z, 14 * z, 7 * z, 4 * z, 4.5 * z, '#ea580c', '#c2410c', '#f8fafc', '#cbd5e1', {
        snowCap: isWinter,
      });
    } else if (era === 3) {
      drawBuildingShadow(ctx, sx, centerY - 6 * z, 24 * z, 12 * z, 15 * z, nightFactor);
      drawIsoBox(ctx, sx, centerY - 6 * z, 24 * z, 12 * z, 15 * z, '#94a3b8', '#ede0c8', '#bfa988');
      drawIsoWindowGrid(ctx, sx, centerY - 6 * z, 24 * z, 12 * z, 15 * z, 3, 4, z, {
        litWin,
        nightFactor,
        seed: bSeed,
        spandrelCol: 'rgba(15, 23, 42, 0.28)',
      });
      drawIsoDome(ctx, sx, centerY - 6 * z, 24 * z, 12 * z, 15 * z, 5.2 * z, civColor, '#334155', '#fde047');
      drawIsoBox(ctx, sx - 7.5 * z, centerY - 3 * z, 6.5 * z, 3.2 * z, 21 * z, civColor, '#e2e8f0', '#94a3b8');
      drawIsoWindowGrid(ctx, sx - 7.5 * z, centerY - 3 * z, 6.5 * z, 3.2 * z, 21 * z, 3, 1, z, {
        litWin,
        nightFactor,
        seed: bSeed + 5,
      });
      drawPyramidRoof(ctx, sx - 7.5 * z, centerY - 3 * z, 6.5 * z, 3.2 * z, 21 * z, 4.8 * z, '#14b8a6', '#0f766e');
      drawIsoBox(ctx, sx + 7.5 * z, centerY - 3 * z, 6.5 * z, 3.2 * z, 21 * z, civColor, '#e2e8f0', '#94a3b8');
      drawIsoWindowGrid(ctx, sx + 7.5 * z, centerY - 3 * z, 6.5 * z, 3.2 * z, 21 * z, 3, 1, z, {
        litWin,
        nightFactor,
        seed: bSeed + 11,
      });
      drawPyramidRoof(ctx, sx + 7.5 * z, centerY - 3 * z, 6.5 * z, 3.2 * z, 21 * z, 4.8 * z, '#14b8a6', '#0f766e');
    } else if (era === 4) {
      drawBuildingShadow(ctx, sx, centerY - 6 * z, 24 * z, 12 * z, 24 * z, nightFactor);
      drawIsoBox(ctx, sx, centerY - 6 * z, 24 * z, 12 * z, 24 * z, '#38bdf8', '#335c81', '#1b344d', civAccent);
      drawIsoWindowGrid(ctx, sx, centerY - 6 * z, 24 * z, 12 * z, 24 * z, 6, 4, z, {
        litWin,
        nightFactor,
        seed: bSeed,
        dayGlassL: '#7dd3fc',
        dayGlassR: '#0284c7',
        spandrelCol: 'rgba(15, 23, 42, 0.35)',
        botPadFrac: 0.16,
      });
      drawIsoAwningAndLobby(ctx, sx, centerY - 6 * z, 24 * z, 12 * z, z, { side: 'both', awningCol: civColor });
      drawIsoBox(ctx, sx, centerY - 29 * z, 11 * z, 5.5 * z, 9 * z, civColor, '#38bdf8', '#0369a1');
      drawIsoWindowGrid(ctx, sx, centerY - 29 * z, 11 * z, 5.5 * z, 9 * z, 2, 2, z, {
        litWin,
        nightFactor,
        seed: bSeed + 19,
        dayGlassL: '#bae6fd',
        dayGlassR: '#0284c7',
      });
      drawPyramidRoof(ctx, sx, centerY - 29 * z, 11 * z, 5.5 * z, 9 * z, 6 * z, '#bae6fd', '#0284c7');
    } else {
      drawBuildingShadow(ctx, sx, centerY - 6 * z, 25 * z, 12.5 * z, 26 * z, nightFactor);
      drawIsoBox(ctx, sx, centerY - 6 * z, 25 * z, 12.5 * z, 26 * z, '#a855f7', '#5b4b9a', '#312e81', '#fde047');
      drawIsoWindowGrid(ctx, sx, centerY - 6 * z, 25 * z, 12.5 * z, 26 * z, 6, 4, z, {
        litWin,
        nightFactor,
        seed: bSeed,
        dayGlassL: '#ddd6fe',
        dayGlassR: '#7c3aed',
        spandrelCol: 'rgba(15, 23, 42, 0.35)',
        botPadFrac: 0.16,
      });
      drawIsoAwningAndLobby(ctx, sx, centerY - 6 * z, 25 * z, 12.5 * z, z, { side: 'both', awningCol: '#f59e0b' });
      drawIsoBox(ctx, sx, centerY - 30 * z, 12 * z, 6 * z, 10 * z, '#38bdf8', '#c4b5fd', '#6d28d9', '#fef08a');
      drawIsoWindowGrid(ctx, sx, centerY - 30 * z, 12 * z, 6 * z, 10 * z, 2, 2, z, {
        litWin,
        nightFactor,
        seed: bSeed + 23,
        dayGlassL: '#e0f2fe',
        dayGlassR: '#a855f7',
      });
      drawIsoDome(ctx, sx, centerY - 30 * z, 12 * z, 6 * z, 10 * z, 4.8 * z, '#38bdf8', '#5b21b6', '#fde047');
      ctx.strokeStyle = 'rgba(253, 224, 71, 0.85)';
      ctx.lineWidth = 1.3 * z;
      ctx.beginPath();
      ctx.ellipse(sx, centerY - 40 * z, 6.5 * z, 2.8 * z, 0, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.strokeStyle = '#e2e8f0';
    ctx.lineWidth = Math.max(1.0, 1.2 * z);
    const topY = centerY - (era >= 5 ? 42 : era === 4 ? 36 : era === 3 ? 27 : 20) * z;
    ctx.beginPath();
    ctx.moveTo(sx, topY + 8 * z);
    ctx.lineTo(sx, topY - 5 * z);
    ctx.stroke();
    ctx.fillStyle = civColor;
    ctx.fillRect(sx, topY - 5 * z, 7.5 * z, 4 * z);
    return;
  }

  if (st === 'house') {
    drawParcelPad(ctx, sx, sy, w, h, 'rgba(74, 222, 128, 0.24)', 'rgba(134, 239, 172, 0.3)', 0.78);
    const housePalettes = [
      ['#c2410c', '#8c2d09', '#f5ecd7', '#d8caa8'], // Terracotta shingle & clapboard cream
      ['#b45309', '#7c3208', '#fef3c7', '#e5cf9c'], // Brick red-ochre & warm stucco
      ['#3b5978', '#243a52', '#f1f5f9', '#cbd5e1'], // Slate blue roof & stone
      ['#2f6e49', '#1c4a30', '#f7f4e4', '#d4d6bd'], // Sage shingle & limestone
      ['#7c4a28', '#522f18', '#ede7df', '#c9bfb2'], // Cedar shake & plaster
      ['#475569', '#2b3441', '#e8dfd1', '#c7b8a3'], // Charcoal slate & brick buff
    ] as const;
    const [rLight, rDark, wLeft, wRight] = housePalettes[palIdx];
    const [rLight2, rDark2, wLeft2, wRight2] = housePalettes[(palIdx + 2) % housePalettes.length];
    const lvlLift = t.level >= 2 ? 1.5 : 0;

    if (archStyle === 0) {
      // Classic Gable Cottage (+ garden & rear wing at Lv.2+)
      drawGableHouse(
        ctx,
        sx - 2 * z,
        centerY + 0.5 * z,
        12 * z,
        6 * z,
        (6 + era * 0.7 + lvlLift) * z,
        4.3 * z,
        rLight,
        rDark,
        wLeft,
        wRight,
        { litWin, chimney: era <= 3, snowCap: isWinter }
      );
      if (t.level >= 2) {
        drawGableHouse(
          ctx,
          sx + 5 * z,
          centerY + 2 * z,
          8.5 * z,
          4.2 * z,
          (5.2 + era * 0.6) * z,
          3.4 * z,
          rLight2,
          rDark2,
          wLeft2,
          wRight2,
          { litWin, snowCap: isWinter }
        );
      } else {
        drawMiniTree(ctx, sx + 8 * z, centerY - 0.5 * z, 2.7, z, state.season, t.variant);
      }
      if (era <= 3) {
        drawChimneySmoke(ctx, sx, centerY - (12.5 + era * 0.7) * z, z, timeSec, t.x * 0.17 + t.y * 0.23, smokeStrength);
      }
      ctx.fillStyle = '#f472b6';
      ctx.fillRect(sx + 3.5 * z, centerY + 3.5 * z, 1.4 * z, 1.4 * z);
    } else if (archStyle === 1) {
      // L-Wing Courtyard Bungalow
      drawGableHouse(
        ctx,
        sx - 4.2 * z,
        centerY - 1 * z,
        10.5 * z,
        5.2 * z,
        (5.8 + era * 0.7 + lvlLift) * z,
        3.8 * z,
        rLight,
        rDark,
        wLeft,
        wRight,
        { litWin, chimney: true, snowCap: isWinter }
      );
      drawGableHouse(
        ctx,
        sx + 4.2 * z,
        centerY + 2 * z,
        9.5 * z,
        4.8 * z,
        (4.8 + era * 0.6) * z,
        3.2 * z,
        rLight,
        rDark,
        wLeft2,
        wRight2,
        { litWin, snowCap: isWinter }
      );
      drawMiniTree(ctx, sx - 0.5 * z, centerY + 4.5 * z, 2.2, z, state.season, t.variant + 1);
    } else if (archStyle === 2) {
      // Steep Alpine A-Frame / Chalet
      drawGableHouse(
        ctx,
        sx,
        centerY + 1 * z,
        13 * z,
        6.5 * z,
        (4.6 + era * 0.6 + lvlLift) * z,
        6.4 * z,
        rDark2,
        '#1e293b',
        '#d6b48a',
        '#a16207',
        { litWin, chimney: true, snowCap: isWinter }
      );
      drawChimneySmoke(ctx, sx + 1.5 * z, centerY - (11.5 + era * 0.6) * z, z, timeSec, t.x * 0.2 + t.y * 0.1, smokeStrength);
      drawMiniTree(ctx, sx - 8.5 * z, centerY - 1 * z, 2.5, z, state.season, t.variant);
      drawMiniTree(ctx, sx + 8.5 * z, centerY + 0.5 * z, 2.3, z, state.season, t.variant + 2);
    } else if (archStyle === 3) {
      // Modernist Flat-Roof Pavilion w/ Skylight & Patio
      const h1 = (6.8 + era * 0.8 + lvlLift) * z;
      drawBuildingShadow(ctx, sx - 2.5 * z, centerY - 1 * z, 13 * z, 6.5 * z, h1, nightFactor);
      drawIsoBox(ctx, sx - 2.5 * z, centerY - 1 * z, 13 * z, 6.5 * z, h1, '#f8fafc', wLeft, wRight, rLight);
      drawIsoWindowGrid(ctx, sx - 2.5 * z, centerY - 1 * z, 13 * z, 6.5 * z, h1, 2, 2, z, {
        litWin,
        nightFactor,
        seed: bSeed,
        dayGlassL: '#7dd3fc',
        dayGlassR: '#0284c7',
      });
      drawIsoBox(ctx, sx + 4 * z, centerY + 2 * z, 8.5 * z, 4.2 * z, h1 * 0.68, '#94a3b8', '#e2e8f0', '#cbd5e1', '#475569');
      drawIsoWindowGrid(ctx, sx + 4 * z, centerY + 2 * z, 8.5 * z, 4.2 * z, h1 * 0.68, 1, 2, z, {
        litWin,
        nightFactor,
        seed: bSeed + 3,
      });
      drawDiamond(ctx, sx - 2.5 * z, centerY - 1 * z - h1 + 2.2 * z, 5 * z, 2.5 * z, '#bae6fd', '#334155', 0.7);
      drawMiniTree(ctx, sx + 7.5 * z, centerY - 2.5 * z, 2.2, z, state.season, t.variant + 1);
    } else if (archStyle === 4) {
      // Saltbox Homestead + Detached Pitched-Roof Garage & Driveway
      drawGableHouse(
        ctx,
        sx - 3.5 * z,
        centerY + 0.5 * z,
        11.2 * z,
        5.6 * z,
        (6.4 + era * 0.7 + lvlLift) * z,
        4.4 * z,
        rLight2,
        rDark2,
        wLeft,
        wRight,
        { litWin, chimney: era <= 3, snowCap: isWinter }
      );
      drawBuildingShadow(ctx, sx + 5.8 * z, centerY + 1.8 * z, 6.5 * z, 3.2 * z, 5 * z, nightFactor);
      drawIsoBox(ctx, sx + 5.8 * z, centerY + 1.8 * z, 6.5 * z, 3.2 * z, 3.8 * z, '#d6d3d1', '#e7e5e4', '#a8a29e');
      drawPyramidRoof(ctx, sx + 5.8 * z, centerY + 1.8 * z, 6.5 * z, 3.2 * z, 3.8 * z, 2.1 * z, rLight, rDark);
      drawIsoArchRow(ctx, sx + 5.8 * z, centerY + 1.8 * z, 6.5 * z, 3.2 * z, 0, 2.2 * z, 1, z, 'left', '#334155', '#f8fafc');
      ctx.fillStyle = '#94a3b8';
      ctx.fillRect(sx + 2.2 * z, centerY + 3.2 * z, 4.2 * z, 1.8 * z);
    } else {
      // Wrap-Around Porch Farmhouse w/ White Porch Railings
      drawBuildingShadow(ctx, sx, centerY + 0.5 * z, 16 * z, 8 * z, 4 * z, nightFactor);
      drawIsoBox(ctx, sx, centerY + 0.5 * z, 16 * z, 8 * z, 2.4 * z, '#d6b48a', '#a16207', '#78350f');
      ctx.strokeStyle = 'rgba(248, 250, 252, 0.72)';
      ctx.lineWidth = Math.max(0.6, 0.8 * z);
      ctx.beginPath();
      for (const pxOff of [-6, -3, 0, 3, 6]) {
        const px = sx + pxOff * z;
        const py = centerY + 4.4 * z - Math.abs(pxOff) * 0.45 * z;
        ctx.moveTo(px, py);
        ctx.lineTo(px, py - 1.9 * z);
      }
      ctx.stroke();
      drawGableHouse(
        ctx,
        sx,
        centerY - 1.5 * z,
        11.5 * z,
        5.8 * z,
        (5.5 + era * 0.7 + lvlLift) * z,
        4.2 * z,
        rLight,
        rDark,
        wLeft2,
        wRight2,
        { litWin, chimney: true, snowCap: isWinter }
      );
      drawMiniTree(ctx, sx - 9 * z, centerY + 0.5 * z, 2.4, z, state.season, t.variant);
    }
    if (era >= 4 && archStyle === 3) {
      drawBuildingTechAndSignage(ctx, sx - 2.5 * z, centerY - 1 * z, 13 * z, 6.5 * z, (6.8 + era * 0.8 + lvlLift) * z, z, era, nightFactor, timeSec, {
        solarRoof: true,
        seed: bSeed,
      });
    }
    return;
  }

  if (st === 'lumber_camp' || st === 'mine') {
    const resStyle = archStyle % 3;
    drawParcelPad(ctx, sx, sy, w, h, st === 'lumber_camp' ? 'rgba(133, 77, 14, 0.3)' : 'rgba(100, 116, 139, 0.36)', '#57534e', 0.78);
    if (st === 'lumber_camp') {
      if (resStyle === 0) {
        drawGableHouse(ctx, sx - 3 * z, centerY, 12 * z, 6 * z, 6.5 * z, 4 * z, '#b45309', '#78350f', '#d6b48a', '#a16207', {
          litWin,
          snowCap: isWinter,
        });
        // Stacked timber logs + conifer trees
        ctx.fillStyle = '#92400e';
        ctx.fillRect(sx + 4 * z, centerY + 1.2 * z, 6.2 * z, 1.5 * z);
        ctx.fillStyle = '#ca8a04';
        ctx.fillRect(sx + 4.4 * z, centerY - 0.1 * z, 5.6 * z, 1.4 * z);
        ctx.fillRect(sx + 5 * z, centerY - 1.3 * z, 4.4 * z, 1.3 * z);
        drawMiniTree(ctx, sx + 8 * z, centerY - 3 * z, 2.6, z, state.season, 1);
      } else if (resStyle === 1) {
        drawGableHouse(ctx, sx - 4.5 * z, centerY + 1 * z, 9.5 * z, 4.8 * z, 5.5 * z, 3.4 * z, '#78350f', '#451a03', '#e7dec8', '#bfa988', {
          litWin,
          chimney: true,
          snowCap: isWinter,
        });
        // Timber yard loading crane
        ctx.strokeStyle = '#b45309';
        ctx.lineWidth = Math.max(1.0, 1.3 * z);
        ctx.beginPath();
        ctx.moveTo(sx + 4 * z, centerY + 2 * z);
        ctx.lineTo(sx + 4 * z, centerY - 9 * z);
        ctx.lineTo(sx + 9 * z, centerY - 6 * z);
        ctx.stroke();
        drawMiniTree(ctx, sx + 1 * z, centerY - 4 * z, 2.4, z, state.season, 1);
        drawMiniTree(ctx, sx + 8 * z, centerY + 1.5 * z, 2.2, z, state.season, 4);
      } else {
        drawBuildingShadow(ctx, sx - 1 * z, centerY - 2 * z, 15 * z, 7.5 * z, 6.2 * z, nightFactor);
        drawIsoBox(ctx, sx - 1 * z, centerY - 2 * z, 15 * z, 7.5 * z, 6.2 * z, '#b45309', '#d6b48a', '#92400e');
        drawIsoArchRow(ctx, sx - 1 * z, centerY - 2 * z, 15 * z, 7.5 * z, 0, 3.4 * z, 2, z, 'right', '#292524');
        drawRoofDetails(ctx, sx - 1 * z, centerY - 2 * z, 15 * z, 7.5 * z, 6.2 * z, z, 'industrial', nightFactor, '#78350f');
        drawMiniTree(ctx, sx + 8.5 * z, centerY - 1 * z, 2.4, z, state.season, 1);
      }
    } else {
      if (resStyle === 0) {
        // Mine Adit + Steel/Timber Headframe Hoist Tower
        drawBuildingShadow(ctx, sx, centerY - 4 * z, 16 * z, 8 * z, 8.5 * z, nightFactor);
        drawIsoBox(ctx, sx, centerY - 4 * z, 16 * z, 8 * z, 8.5 * z, '#64748b', '#94a3b8', '#475569');
        drawIsoWindowGrid(ctx, sx, centerY - 4 * z, 16 * z, 8 * z, 8.5 * z, 1, 3, z, {
          litWin,
          nightFactor,
          seed: bSeed,
        });
        drawIsoArchRow(ctx, sx, centerY - 4 * z, 16 * z, 8 * z, 0, 4.2 * z, 1, z, 'left', '#090d16', '#92400e');
        // Headframe A-tower + hoist wheel
        ctx.strokeStyle = '#cbd5e1';
        ctx.lineWidth = Math.max(0.9, 1.1 * z);
        ctx.beginPath();
        ctx.moveTo(sx - 2 * z, centerY - 12 * z);
        ctx.lineTo(sx + 1 * z, centerY - 18.5 * z);
        ctx.lineTo(sx + 4 * z, centerY - 12 * z);
        ctx.stroke();
        ctx.fillStyle = '#facc15';
        ctx.beginPath();
        ctx.arc(sx + 1 * z, centerY - 18.5 * z, 1.6 * z, 0, Math.PI * 2);
        ctx.fill();
      } else if (resStyle === 1) {
        // Stepped Crusher Mill + Hopper
        drawBuildingShadow(ctx, sx - 2 * z, centerY - 3 * z, 14 * z, 7 * z, 9 * z, nightFactor);
        drawIsoBox(ctx, sx - 2 * z, centerY - 3 * z, 14 * z, 7 * z, 9 * z, '#475569', '#a8a29e', '#78716c');
        drawIsoWindowGrid(ctx, sx - 2 * z, centerY - 3 * z, 14 * z, 7 * z, 9 * z, 2, 3, z, {
          litWin,
          nightFactor,
          seed: bSeed,
        });
        drawPyramidRoof(ctx, sx - 2 * z, centerY - 3 * z, 14 * z, 7 * z, 9 * z, 3.2 * z, '#94a3b8', '#475569');
        drawIsoBox(ctx, sx + 6.5 * z, centerY + 1 * z, 6.5 * z, 3.2 * z, 4.5 * z, '#fbbf24', '#64748b', '#334155');
      } else {
        // Brick Smelter Assay House + Twin Ore Silos
        drawGableHouse(ctx, sx - 3 * z, centerY, 11.5 * z, 5.8 * z, 6.5 * z, 3.4 * z, '#9a3412', '#7c2d12', '#d6d3d1', '#a8a29e', {
          litWin,
          chimney: true,
          snowCap: isWinter,
        });
        drawChimneySmoke(ctx, sx - 0.5 * z, centerY - 12 * z, z, timeSec, t.x * 0.19, smokeStrength);
        drawIsoCylinder(ctx, sx + 5.5 * z, centerY + 0.5 * z, 2.3 * z, 1.2 * z, 9 * z, '#cbd5e1', '#94a3b8', '#475569');
        drawIsoCylinder(ctx, sx + 8.8 * z, centerY + 2 * z, 2.0 * z, 1.0 * z, 7 * z, '#cbd5e1', '#94a3b8', '#475569');
      }
    }
    return;
  }

  if (st === 'shrine') {
    // Sacred Sun-Sanctuary & Ceremonial Torii Precinct (white marble colonnade + crimson-gold roof + blazing altar)
    const trimCol = era >= 5 ? '#c084fc' : '#facc15';
    const roofL = era >= 5 ? '#a855f7' : '#dc2626';
    const roofD = era >= 5 ? '#6b21a8' : '#991b1b';
    drawParcelPad(ctx, sx, sy, w, h, 'rgba(253, 224, 71, 0.28)', trimCol, 0.84);
    drawBuildingShadow(ctx, sx, centerY - 4 * z, 19 * z, 9.5 * z, 12 * z, nightFactor);
    // Stepped white marble stylobate + colonnade
    drawIsoBox(ctx, sx, centerY - 4 * z, 19 * z, 9.5 * z, 3.0 * z, '#f8fafc', '#ffffff', '#cbd5e1', trimCol);
    drawIsoArchRow(ctx, sx - 1.5 * z, centerY - 6.8 * z, 14.5 * z, 7.2 * z, 0, 4.8 * z, 3, z, 'both', '#78350f', trimCol);
    drawGableHouse(ctx, sx - 1.5 * z, centerY - 6.8 * z, 14.5 * z, 7.2 * z, 6.2 * z, 4.8 * z, roofL, roofD, '#ffffff', '#e2e8f0', {
      litWin: true,
      doorColor: trimCol,
      snowCap: isWinter,
    });
    // Golden ridge finial + Sacred Blazing Courtyard Altar Brazier + Crimson Torii Gate
    ctx.fillStyle = '#fde047';
    ctx.beginPath();
    ctx.arc(sx - 1.5 * z, centerY - 19 * z, 1.8 * z, 0, Math.PI * 2);
    ctx.fill();
    drawIsoCylinder(ctx, sx + 5.8 * z, centerY + 1.8 * z, 2.2 * z, 1.1 * z, 2.8 * z, '#facc15', '#fde047', '#b45309');
    ctx.fillStyle = '#f97316';
    ctx.beginPath();
    ctx.arc(sx + 5.8 * z, centerY - 1.8 * z, (1.8 + Math.sin(timeSec * 9) * 0.35) * z, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = roofL;
    ctx.lineWidth = Math.max(1.2, 1.6 * z);
    ctx.beginPath();
    ctx.moveTo(sx + 3.2 * z, centerY + 4.4 * z);
    ctx.lineTo(sx + 3.2 * z, centerY - 2.2 * z);
    ctx.moveTo(sx + 8.6 * z, centerY + 2.0 * z);
    ctx.lineTo(sx + 8.6 * z, centerY - 4.6 * z);
    ctx.moveTo(sx + 2.2 * z, centerY - 2.0 * z);
    ctx.lineTo(sx + 9.6 * z, centerY - 4.8 * z);
    ctx.stroke();
    return;
  }

  if (st === 'market') {
    const mStyle = archStyle % 4;
    drawParcelPad(ctx, sx, sy, w, h, 'rgba(203, 213, 225, 0.56)', '#d97706', 0.82);
    if (mStyle === 0) {
      // 3 Striped Market Canopy Stalls + Central Fountain
      const stalls: Array<[number, number, string, string]> = [
        [-6.5, -1.5, '#ef4444', '#991b1b'],
        [6.5, -1.5, '#2563eb', '#1e40af'],
        [0, 3.2, '#f59e0b', '#b45309'],
      ];
      for (const [ox, oy, cL, cD] of stalls) {
        drawBuildingShadow(ctx, sx + ox * z, centerY + oy * z - 2.5 * z, 8 * z, 4 * z, 5.5 * z, nightFactor);
        drawIsoBox(ctx, sx + ox * z, centerY + oy * z - 2.5 * z, 8 * z, 4 * z, 4.2 * z, '#f8fafc', '#e5d4b0', '#bfa988');
        drawPyramidRoof(ctx, sx + ox * z, centerY + oy * z - 2.5 * z, 9.2 * z, 4.6 * z, 4.2 * z, 2.2 * z, cL, cD);
      }
      if (t.level >= 2) {
        ctx.fillStyle = '#38bdf8';
        ctx.beginPath();
        ctx.arc(sx, centerY - 1 * z, 2.1 * z, 0, Math.PI * 2);
        ctx.fill();
      }
    } else if (mStyle === 1) {
      // Red-Brick Covered Market Hall w/ Clerestory Roof & Awnings
      drawBuildingShadow(ctx, sx, centerY - 4 * z, 20 * z, 10 * z, 9 * z, nightFactor);
      drawIsoBox(ctx, sx, centerY - 4 * z, 20 * z, 10 * z, 8 * z, '#475569', '#b85d43', '#7f3926', '#44403c');
      drawIsoWindowGrid(ctx, sx, centerY - 4 * z, 20 * z, 10 * z, 8 * z, 2, 4, z, {
        litWin,
        nightFactor,
        seed: bSeed,
        botPadFrac: 0.34,
      });
      drawIsoAwningAndLobby(ctx, sx, centerY - 4 * z, 20 * z, 10 * z, z, { side: 'both', awningCol: '#f59e0b' });
      drawPyramidRoof(ctx, sx, centerY - 4 * z, 20 * z, 10 * z, 8 * z, 4.2 * z, '#94a3b8', '#475569');
    } else if (mStyle === 2) {
      // Corner Gable Grocer + Striped Side Stall
      drawGableHouse(ctx, sx - 2.5 * z, centerY - 1 * z, 13 * z, 6.5 * z, 6.5 * z, 3.8 * z, '#dc2626', '#991b1b', '#fef3c7', '#e5d4b0', {
        litWin,
        snowCap: isWinter,
      });
      drawBuildingShadow(ctx, sx + 5.8 * z, centerY + 1.8 * z, 8 * z, 4 * z, 4.2 * z, nightFactor);
      drawIsoBox(ctx, sx + 5.8 * z, centerY + 1.8 * z, 8 * z, 4 * z, 3.5 * z, '#0ea5e9', '#f8fafc', '#cbd5e1');
      drawIsoAwningAndLobby(ctx, sx + 5.8 * z, centerY + 1.8 * z, 8 * z, 4 * z, z, { side: 'left', awningCol: '#16a34a' });
    } else {
      // Glass-Roofed Galleria Arcade w/ Arched Facade & Awnings
      drawBuildingShadow(ctx, sx, centerY - 4 * z, 19 * z, 9.5 * z, 9.5 * z, nightFactor);
      drawIsoBox(ctx, sx, centerY - 4 * z, 19 * z, 9.5 * z, 8 * z, '#e0f2fe', '#ede0c8', '#bfa988', '#475569');
      drawIsoArchRow(ctx, sx, centerY - 4 * z, 19 * z, 9.5 * z, 0, 3.8 * z, 3, z, 'both', litWin ? '#fde047' : '#38bdf8', '#94a3b8');
      drawPyramidRoof(ctx, sx, centerY - 4 * z, 19 * z, 9.5 * z, 8 * z, 4.2 * z, '#bae6fd', '#38bdf8');
    }
    return;
  }

  if (st === 'dock') {
    const dStyle = archStyle % 3;
    drawBuildingShadow(ctx, sx, centerY - 3 * z, 22 * z, 11 * z, 5 * z, nightFactor);
    if (dStyle === 0) {
      drawIsoBox(ctx, sx, centerY - 3 * z, 22 * z, 11 * z, 4.8 * z, '#b45309', '#92400e', '#78350f');
      drawGableHouse(ctx, sx - 3 * z, centerY - 4 * z, 9.5 * z, 4.8 * z, 6.5 * z, 3.5 * z, civColor, '#1e293b', '#f1f5f9', '#cbd5e1', {
        litWin,
        snowCap: isWinter,
      });
      drawIsoBox(ctx, sx + 5 * z, centerY - 3 * z, 4.5 * z, 2.2 * z, 2.5 * z, '#d97706', '#b45309', '#78350f');
    } else if (dStyle === 1) {
      // Concrete Freight Quay + Containers & Yellow Harbor Crane
      drawIsoBox(ctx, sx, centerY - 3 * z, 22 * z, 11 * z, 4.8 * z, '#cbd5e1', '#94a3b8', '#64748b');
      drawIsoBox(ctx, sx - 4.5 * z, centerY - 4 * z, 10 * z, 5 * z, 5 * z, '#475569', '#e2e8f0', '#94a3b8');
      drawIsoArchRow(ctx, sx - 4.5 * z, centerY - 4 * z, 10 * z, 5 * z, 0, 2.8 * z, 2, z, 'right', '#1e293b');
      drawIsoBox(ctx, sx + 5 * z, centerY - 2.5 * z, 6.5 * z, 3.2 * z, 3.2 * z, '#dc2626', '#ef4444', '#991b1b');
      drawIsoBox(ctx, sx + 5 * z, centerY - 5.7 * z, 6.5 * z, 3.2 * z, 3.0 * z, '#2563eb', '#3b82f6', '#1e40af');
      ctx.strokeStyle = '#facc15';
      ctx.lineWidth = Math.max(1.0, 1.3 * z);
      ctx.beginPath();
      ctx.moveTo(sx + 1 * z, centerY - 4 * z);
      ctx.lineTo(sx + 1 * z, centerY - 14 * z);
      ctx.lineTo(sx + 9 * z, centerY - 11 * z);
      ctx.stroke();
    } else {
      // Marina Brick Boathouse & Harbor Cupola
      drawIsoBox(ctx, sx, centerY - 3 * z, 22 * z, 11 * z, 4.8 * z, '#94a3b8', '#78716c', '#57534e');
      drawIsoBox(ctx, sx - 2 * z, centerY - 4 * z, 13 * z, 6.5 * z, 6.2 * z, '#334155', '#b85d43', '#7f3926');
      drawIsoWindowGrid(ctx, sx - 2 * z, centerY - 4 * z, 13 * z, 6.5 * z, 6.2 * z, 1, 3, z, {
        litWin,
        nightFactor,
        seed: bSeed,
      });
      drawPyramidRoof(ctx, sx - 2 * z, centerY - 4 * z, 13 * z, 6.5 * z, 6.2 * z, 3.8 * z, '#0284c7', '#1e3a8a');
    }
    ctx.fillStyle = '#475569';
    ctx.fillRect(sx + 8.5 * z, centerY - 9 * z, 1 * z, 5 * z);
    if (nightFactor > 0.2) {
      ctx.fillStyle = `rgba(253, 224, 71, ${(0.28 * nightFactor).toFixed(2)})`;
      ctx.beginPath();
      ctx.arc(sx + 9 * z, centerY - 9.4 * z, 3.5 * z, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.fillStyle = nightFactor > 0.2 ? '#fde047' : '#e2e8f0';
    ctx.beginPath();
    ctx.arc(sx + 9 * z, centerY - 9.4 * z, 1.4 * z, 0, Math.PI * 2);
    ctx.fill();
    if (t.blockaded) {
      const pulse = 0.55 + 0.35 * Math.sin(timeSec * 6);
      ctx.save();
      ctx.strokeStyle = `rgba(239, 68, 68, ${pulse.toFixed(2)})`;
      ctx.lineWidth = Math.max(1.4, 2.0 * z);
      ctx.setLineDash([4 * z, 3 * z]);
      ctx.beginPath();
      ctx.ellipse(sx, centerY + 1 * z, 15 * z, 7.5 * z, 0, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
      if (z >= 0.52) {
        const by = centerY - 17 * z + Math.sin(timeSec * 4.5) * 1.4 * z;
        ctx.fillStyle = 'rgba(127, 29, 29, 0.92)';
        ctx.strokeStyle = '#fca5a5';
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.arc(sx, by, 4.6 * z, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.strokeStyle = '#fef2f2';
        ctx.lineWidth = Math.max(1.1, 1.4 * z);
        ctx.beginPath();
        ctx.moveTo(sx - 2.2 * z, by - 2.2 * z);
        ctx.lineTo(sx + 2.2 * z, by + 2.2 * z);
        ctx.moveTo(sx + 2.2 * z, by - 2.2 * z);
        ctx.lineTo(sx - 2.2 * z, by + 2.2 * z);
        ctx.stroke();
      }
      ctx.restore();
    }
    return;
  }

  if (st === 'sea_fort') {
    // Sea-Washed Granite Casemate Harbor Bastion + Cannon Embrasures + Striped Lighthouse Beacon Tower
    const waveR = (14.5 + Math.sin(timeSec * 3.2 + t.x) * 1.1) * z;
    ctx.fillStyle = 'rgba(224, 242, 254, 0.45)';
    ctx.beginPath();
    ctx.ellipse(sx, centerY + 2.2 * z, waveR, waveR * 0.48, 0, 0, Math.PI * 2);
    ctx.fill();
    drawBuildingShadow(ctx, sx, centerY - 3.5 * z, 21 * z, 10.5 * z, 11 * z, nightFactor);
    // Battered sea-stone breakwater base + upper casemate gun deck
    drawIsoBox(ctx, sx, centerY - 3.2 * z, 21.5 * z, 10.8 * z, 4.5 * z, '#64748b', '#94a3b8', '#475569', '#1e293b');
    drawIsoBox(ctx, sx, centerY - 7.5 * z, 17.5 * z, 8.8 * z, 6.8 * z, '#cbd5e1', '#e2e8f0', '#94a3b8', civColor);
    drawFacadeCoursesAndQuoins(ctx, sx, centerY - 7.5 * z, 17.5 * z, 8.8 * z, 6.8 * z, z, { bands: 2, quoins: true });
    // Casemate gun embrasures + twin iron naval cannon barrels
    drawIsoArchRow(ctx, sx, centerY - 7.5 * z, 17.5 * z, 8.8 * z, 1.2 * z, 2.4 * z, 3, z, 'both', '#0f172a', '#475569');
    ctx.strokeStyle = '#1e293b';
    ctx.lineWidth = Math.max(1.4, 2.0 * z);
    ctx.beginPath();
    ctx.moveTo(sx - 4.5 * z, centerY - 6.2 * z);
    ctx.lineTo(sx - 9.2 * z, centerY - 4.0 * z);
    ctx.moveTo(sx + 4.5 * z, centerY - 6.2 * z);
    ctx.lineTo(sx + 9.2 * z, centerY - 4.0 * z);
    ctx.stroke();
    // Striped Harbor Lighthouse Beacon Tower + Lantern Glow
    drawIsoCylinder(ctx, sx - 2.5 * z, centerY - 12.2 * z, 2.8 * z, 1.4 * z, 9.5 * z, '#f8fafc', '#ffffff', '#cbd5e1');
    ctx.fillStyle = civColor;
    ctx.fillRect(sx - 5.2 * z, centerY - 18.2 * z, 5.4 * z, 2.4 * z);
    const lanternY = centerY - 22.8 * z;
    if (nightFactor > 0.12) {
      const sweep = Math.sin(timeSec * 2.1 + t.y) * 12 * z;
      ctx.fillStyle = `rgba(253, 224, 71, ${(0.22 + nightFactor * 0.22).toFixed(2)})`;
      ctx.beginPath();
      ctx.moveTo(sx - 2.5 * z, lanternY);
      ctx.lineTo(sx + 18 * z + sweep, lanternY + 6 * z);
      ctx.lineTo(sx + 14 * z + sweep, lanternY + 13 * z);
      ctx.closePath();
      ctx.fill();
    }
    ctx.fillStyle = '#fde047';
    ctx.beginPath();
    ctx.arc(sx - 2.5 * z, lanternY, 2.4 * z, 0, Math.PI * 2);
    ctx.fill();
    drawPyramidRoof(ctx, sx - 2.5 * z, lanternY + 1.2 * z, 5.8 * z, 2.9 * z, 2.2 * z, 2.8 * z, civColor, '#1e293b');
    return;
  }

  if (st === 'barracks') {
    // Crimson-Roofed Crenellated Garrison Hall + Open Packed-Sand Parade Drill Yard, Bullseye Archery Target & War Banner
    const stoneL = era === 1 ? '#d6c4a8' : '#cbd5e1';
    const stoneR = era === 1 ? '#9c8362' : '#64748b';
    drawParcelPad(ctx, sx, sy, w, h, 'rgba(217, 179, 130, 0.72)', '#78350f', 0.86);
    drawBuildingShadow(ctx, sx - 3.2 * z, centerY - 3 * z, 14 * z, 7 * z, 11 * z, nightFactor);
    drawGableHouse(ctx, sx - 3.2 * z, centerY - 2.2 * z, 13.5 * z, 6.8 * z, 8.2 * z, 4.0 * z, '#b91c1c', '#7f1d1d', stoneL, stoneR, {
      litWin,
      doorColor: '#1e293b',
      snowCap: isWinter,
    });
    // Crenellated Corner Guard Turret + Fluttering Realm War Banner
    drawIsoBox(ctx, sx - 8.2 * z, centerY - 2.5 * z, 5.8 * z, 2.9 * z, 13.5 * z, civColor, stoneL, stoneR, '#1e293b');
    ctx.strokeStyle = '#f8fafc';
    ctx.lineWidth = 1.1 * z;
    ctx.beginPath();
    ctx.moveTo(sx - 8.2 * z, centerY - 16 * z);
    ctx.lineTo(sx - 8.2 * z, centerY - 22 * z);
    ctx.stroke();
    ctx.fillStyle = civColor;
    ctx.fillRect(sx - 8.2 * z, centerY - 22 * z, 5.2 * z, 3.0 * z);
    // Red-and-White Bullseye Archery Target & Steel Pike Rack on sandy drill yard
    ctx.fillStyle = '#ef4444';
    ctx.beginPath();
    ctx.arc(sx + 6.2 * z, centerY + 0.8 * z, 2.4 * z, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(sx + 6.2 * z, centerY + 0.8 * z, 1.3 * z, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#ef4444';
    ctx.beginPath();
    ctx.arc(sx + 6.2 * z, centerY + 0.8 * z, 0.6 * z, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#e2e8f0';
    ctx.lineWidth = 0.9 * z;
    ctx.beginPath();
    ctx.moveTo(sx + 1.5 * z, centerY + 4.2 * z);
    ctx.lineTo(sx + 1.5 * z, centerY + 0.5 * z);
    ctx.moveTo(sx + 3.0 * z, centerY + 4.2 * z);
    ctx.lineTo(sx + 3.0 * z, centerY + 0.5 * z);
    ctx.stroke();
    return;
  }

  if (st === 'watchtower') {
    // Tall Battered Bastion Keep w/ Flaring Machicolated Battlements, Signal Brazier & Rooftop Ballista / Laser Turret
    const stoneL = era === 1 ? '#c4aa84' : '#cbd5e1';
    const stoneR = era === 1 ? '#8a7254' : '#475569';
    drawParcelPad(ctx, sx, sy, w, h, 'rgba(100, 116, 139, 0.45)', '#475569', 0.76);
    drawBuildingShadow(ctx, sx, centerY - 3 * z, 12.5 * z, 6.2 * z, 20 * z, nightFactor);
    // Sloped stone plinth + tall octagonal/cylindrical keep shaft
    drawIsoBox(ctx, sx, centerY - 2.5 * z, 13 * z, 6.5 * z, 5.2 * z, '#475569', stoneL, stoneR);
    drawIsoCylinder(ctx, sx, centerY - 5 * z, 4.8 * z, 2.4 * z, 13.5 * z, '#64748b', stoneL, stoneR);
    // Narrow vertical arrow-slit embrasures
    ctx.fillStyle = litWin ? '#fde047' : '#0f172a';
    ctx.fillRect(sx - 2.2 * z, centerY - 14.5 * z, 1.0 * z, 3.2 * z);
    ctx.fillRect(sx + 1.2 * z, centerY - 12.5 * z, 1.0 * z, 3.2 * z);
    // Flaring machicolated stone battlement deck + merlons
    drawIsoBox(ctx, sx, centerY - 18.5 * z, 12.6 * z, 6.3 * z, 2.8 * z, '#334155', stoneL, stoneR, civColor);
    // Era-evolving Rooftop Turret (Ballista / Bronze Cannon / Twin Astral Laser) + Beacon Brazier
    ctx.strokeStyle = era >= 4 ? '#38bdf8' : era === 3 ? '#f59e0b' : '#b45309';
    ctx.lineWidth = Math.max(1.4, 2.0 * z);
    ctx.beginPath();
    ctx.moveTo(sx - 1 * z, centerY - 21.5 * z);
    ctx.lineTo(sx + 6.5 * z, centerY - 24 * z);
    if (era <= 2) {
      // Crossbow arms of Torsion Ballista
      ctx.moveTo(sx + 1.5 * z, centerY - 24.5 * z);
      ctx.lineTo(sx + 4.5 * z, centerY - 20.5 * z);
    }
    ctx.stroke();
    ctx.fillStyle = era >= 4 ? '#22d3ee' : '#f97316';
    ctx.beginPath();
    ctx.arc(sx - 3.8 * z, centerY - 21.8 * z, 1.5 * z, 0, Math.PI * 2);
    ctx.fill();
    return;
  }

  if (st === 'citadel') {
    // Vauban Angled Star-Bastion Fortress w/ 4 Projecting Diamond Corner Bastions, Central Armored Keep & Dual Artillery
    drawParcelPad(ctx, sx, sy, w, h, 'rgba(71, 85, 105, 0.65)', '#eab308', 0.9);
    drawBuildingShadow(ctx, sx, centerY - 5 * z, 24 * z, 12 * z, 18 * z, nightFactor);
    // Main curtain rampart box
    drawIsoBox(ctx, sx, centerY - 4.5 * z, 20 * z, 10 * z, 8.5 * z, '#334155', '#94a3b8', '#475569', '#eab308');
    // 4 Projecting Diamond Star-Bastions at N, S, E, W points
    for (const [bx, by] of [
      [-9.5, -0.5],
      [9.5, -0.5],
      [0, -5.2],
      [0, 4.2],
    ]) {
      drawIsoBox(ctx, sx + bx * z, centerY + by * z - 3.5 * z, 7.2 * z, 3.6 * z, 9.5 * z, civColor, '#cbd5e1', '#475569', '#fde047');
    }
    // Central Armored Command Keep + Dual Heavy Artillery Barrels + Golden War Standard
    drawIsoBox(ctx, sx, centerY - 12.5 * z, 11.5 * z, 5.8 * z, 8.5 * z, '#1e293b', '#e2e8f0', '#64748b', '#fde047');
    drawIsoWindowGrid(ctx, sx, centerY - 12.5 * z, 11.5 * z, 5.8 * z, 8.5 * z, 2, 2, z, {
      litWin: true,
      nightFactor: Math.max(0.45, nightFactor),
      seed: bSeed,
    });
    ctx.strokeStyle = era >= 4 ? '#38bdf8' : '#f59e0b';
    ctx.lineWidth = Math.max(1.4, 2.0 * z);
    ctx.beginPath();
    ctx.moveTo(sx - 2 * z, centerY - 21 * z);
    ctx.lineTo(sx - 7.5 * z, centerY - 23.2 * z);
    ctx.moveTo(sx + 2 * z, centerY - 21 * z);
    ctx.lineTo(sx + 7.5 * z, centerY - 23.2 * z);
    ctx.stroke();
    ctx.strokeStyle = '#fde047';
    ctx.lineWidth = 1.1 * z;
    ctx.beginPath();
    ctx.moveTo(sx, centerY - 21 * z);
    ctx.lineTo(sx, centerY - 28 * z);
    ctx.stroke();
    ctx.fillStyle = civColor;
    ctx.fillRect(sx, centerY - 28 * z, 5.8 * z, 3.2 * z);
    return;
  }

  if (st === 'wonder') {
    // Monumental 3-Tier Hanging Gardens & Golden Sun Ziggurat w/ Cascading Waterfalls, 4 Corner Obelisks & Solar Crown
    drawParcelPad(ctx, sx, sy, w, h, 'rgba(250, 204, 21, 0.34)', '#fde047', 0.9);
    const wh = (20 + era * 4) * z;
    drawBuildingShadow(ctx, sx, centerY - 6 * z, 26 * z, 13 * z, wh, nightFactor);
    // Tier 1: Lapis & Marble Base w/ Emerald Hanging Garden Deck
    drawIsoBox(ctx, sx, centerY - 6 * z, 26 * z, 13 * z, wh * 0.36, '#16a34a', '#f8fafc', '#cbd5e1', '#eab308');
    drawIsoArchRow(ctx, sx, centerY - 6 * z, 26 * z, 13 * z, 0, 3.4 * z, 3, z, 'both', '#1d4ed8', '#eab308');
    // Tier 2: Golden-Alabaster Terrace w/ Lush Garden Rim
    drawIsoBox(ctx, sx, centerY - 6 * z - wh * 0.36, 18 * z, 9 * z, wh * 0.3, '#22c55e', '#fef9c3', '#fde047', '#ca8a04');
    drawIsoArchRow(ctx, sx, centerY - 6 * z - wh * 0.36, 18 * z, 9 * z, 0, 2.8 * z, 2, z, 'both', '#0284c7', '#fde047');
    // Tier 3: Gilded Sun Sanctum Summit
    drawIsoBox(ctx, sx, centerY - 6 * z - wh * 0.66, 10.5 * z, 5.2 * z, wh * 0.26, '#fde047', '#ffffff', '#e2e8f0', '#b45309');
    // Shimmering cyan waterfall cascading down front terrace
    ctx.strokeStyle = '#38bdf8';
    ctx.lineWidth = Math.max(1.5, 2.2 * z);
    ctx.beginPath();
    ctx.moveTo(sx + 2.5 * z, centerY - 3 * z - wh * 0.66);
    ctx.lineTo(sx + 4.8 * z, centerY + 1.5 * z);
    ctx.stroke();
    // Corner Golden Obelisks
    for (const ox of [-11, 11]) {
      drawPyramidRoof(ctx, sx + ox * z, centerY - 3 * z, 4.2 * z, 2.1 * z, wh * 0.36, 5.5 * z, '#fde047', '#b45309');
    }
    // Levitating Radiant Solar Astrolabe Crown
    const crY = centerY - wh - 7 * z;
    const pulse = 5.2 * z + Math.sin(timeSec * 3.5) * 1.5 * z;
    ctx.strokeStyle = 'rgba(253, 224, 71, 0.9)';
    ctx.lineWidth = 1.4 * z;
    ctx.beginPath();
    ctx.arc(sx, crY, pulse, 0, Math.PI * 2);
    ctx.stroke();
    ctx.fillStyle = '#fef08a';
    ctx.beginPath();
    ctx.arc(sx, crY, 2.8 * z, 0, Math.PI * 2);
    ctx.fill();
    return;
  }

  if (st === 'wall') {
    const wallTop = era === 1 ? '#a16207' : era === 2 ? '#e2e8f0' : era === 3 ? '#94a3b8' : '#475569';
    const wallL = era === 1 ? '#854d0e' : era === 2 ? '#cbd5e1' : era === 3 ? '#64748b' : '#94a3b8';
    const wallR = era === 1 ? '#713f12' : era === 2 ? '#94a3b8' : era === 3 ? '#475569' : '#334155';
    const wh = (8.5 + era * 1.4) * z;
    drawBuildingShadow(ctx, sx, centerY - 3 * z, 11.5 * z, 5.8 * z, wh, nightFactor);
    const dirs: Array<[number, number]> = [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ];
    for (const [du, dv] of dirs) {
      const nt = getViewNeighbor(state, t.x, t.y, du, dv, activeRenderRot);
      if (nt && nt.structure === 'wall') {
        const ox = (du - dv) * (w * 0.24);
        const oy = (du + dv) * (h * 0.24);
        drawIsoBox(ctx, sx + ox, centerY - 3 * z + oy, 10 * z, 5 * z, wh - 1.5 * z, wallTop, wallL, wallR);
      }
    }
    drawIsoBox(ctx, sx, centerY - 3 * z, 11.5 * z, 5.8 * z, wh, era >= 4 ? '#38bdf8' : wallTop, wallL, wallR, era >= 3 ? civAccent : undefined);
    // Stone merlons or illuminated energy crest
    if (era <= 3) {
      drawIsoBox(ctx, sx - 2.8 * z, centerY - 3 * z - wh, 3 * z, 1.5 * z, 1.8 * z, wallL, wallL, wallR);
      drawIsoBox(ctx, sx + 2.8 * z, centerY - 3 * z - wh, 3 * z, 1.5 * z, 1.8 * z, wallL, wallL, wallR);
    } else {
      ctx.fillStyle = 'rgba(56, 189, 248, 0.8)';
      ctx.fillRect(sx - 3.5 * z, centerY - wh, 7 * z, 1.6 * z);
    }
    return;
  }

  if (st === 'academy') {
    const aStyle = archStyle % 3;
    drawParcelPad(ctx, sx, sy, w, h, 'rgba(203, 213, 225, 0.56)', '#38bdf8', 0.82);
    if (aStyle === 0) {
      // Classical Limestone Observatory & Scriptorium
      const ah = (9.5 + era * 1.1) * z;
      drawBuildingShadow(ctx, sx, centerY - 4.5 * z, 19 * z, 9.5 * z, ah, nightFactor);
      drawIsoBox(ctx, sx, centerY - 4.5 * z, 19 * z, 9.5 * z, ah, '#94a3b8', '#f8fafc', '#cbd5e1', '#475569');
      drawIsoWindowGrid(ctx, sx, centerY - 4.5 * z, 19 * z, 9.5 * z, ah, 2, 4, z, {
        litWin,
        nightFactor,
        seed: bSeed,
        botPadFrac: 0.25,
      });
      drawIsoArchRow(ctx, sx, centerY - 4.5 * z, 19 * z, 9.5 * z, 0, 2.8 * z, 2, z, 'left', '#1e293b');
      drawIsoDome(ctx, sx, centerY - 4.5 * z, 19 * z, 9.5 * z, ah, 5.2 * z, '#7dd3fc', '#0284c7', '#fde047');
    } else if (aStyle === 1) {
      // Red-Brick & Stone Collegiate Hall w/ Cupola
      drawGableHouse(ctx, sx - 2.5 * z, centerY - 1 * z, 14.5 * z, 7.2 * z, 8 * z, 4.4 * z, '#334155', '#1e293b', '#b85d43', '#7f3926', {
        litWin,
        snowCap: isWinter,
      });
      drawBuildingShadow(ctx, sx + 5.5 * z, centerY - 2 * z, 7 * z, 3.5 * z, 12.5 * z, nightFactor);
      drawIsoBox(ctx, sx + 5.5 * z, centerY - 2 * z, 7 * z, 3.5 * z, 11.5 * z, '#e2e8f0', '#f8fafc', '#cbd5e1');
      drawIsoWindowGrid(ctx, sx + 5.5 * z, centerY - 2 * z, 7 * z, 3.5 * z, 11.5 * z, 2, 1, z, {
        litWin,
        nightFactor,
        seed: bSeed + 5,
      });
      drawPyramidRoof(ctx, sx + 5.5 * z, centerY - 2 * z, 7 * z, 3.5 * z, 11.5 * z, 3.8 * z, '#0ea5e9', '#0369a1');
    } else {
      // Modern Alabaster & Cerulean Glass Research Institute (no dark blank block!)
      const ah = (11 + era * 1.0) * z;
      drawBuildingShadow(ctx, sx, centerY - 4.5 * z, 20 * z, 10 * z, ah, nightFactor);
      drawIsoBox(ctx, sx, centerY - 4.5 * z, 20 * z, 10 * z, ah, '#cbd5e1', '#f1f5f9', '#94a3b8', '#38bdf8');
      drawIsoWindowGrid(ctx, sx, centerY - 4.5 * z, 20 * z, 10 * z, ah, 3, 4, z, {
        litWin,
        nightFactor,
        seed: bSeed,
        dayGlassL: '#7dd3fc',
        dayGlassR: '#0284c7',
        spandrelCol: 'rgba(15, 23, 42, 0.25)',
      });
      drawIsoAwningAndLobby(ctx, sx, centerY - 4.5 * z, 20 * z, 10 * z, z, { side: 'right', awningCol: '#0284c7' });
      drawRoofDetails(ctx, sx, centerY - 4.5 * z, 20 * z, 10 * z, ah, z, 'hvac', nightFactor);
      if (era >= 4) {
        ctx.fillStyle = '#22d3ee';
        ctx.beginPath();
        ctx.arc(sx + 3.5 * z, centerY - ah - 4 * z, 2.2 * z + Math.sin(timeSec * 3) * 0.5 * z, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    return;
  }

  if (st === 'forge') {
    // Blackened Basalt & Iron Siege Foundry w/ Glowing Molten Lava Smelting Trough, Anvil Yard & Twin Blast Furnaces
    drawParcelPad(ctx, sx, sy, w, h, 'rgba(68, 64, 60, 0.65)', '#ea580c', 0.84);
    const ember = 0.78 + Math.sin(timeSec * 9 + t.x) * 0.22;
    const fh = (8.5 + era * 1.1) * z;
    drawBuildingShadow(ctx, sx - 2.5 * z, centerY - 3.5 * z, 15.5 * z, 7.8 * z, fh, nightFactor);
    drawIsoBox(ctx, sx - 2.5 * z, centerY - 3.5 * z, 15.5 * z, 7.8 * z, fh, '#292524', '#57534e', '#1c1917', '#ea580c');
    drawIsoArchRow(
      ctx,
      sx - 2.5 * z,
      centerY - 3.5 * z,
      15.5 * z,
      7.8 * z,
      0,
      3.8 * z,
      2,
      z,
      'left',
      `rgba(249, 115, 22, ${ember.toFixed(2)})`,
      '#fde047'
    );
    // Twin Banded Iron Blast Furnaces + Rising Smoke & Sparks
    for (const [fox, foy, fht] of [
      [-6.5, -5.5, 14 + era * 1.5],
      [-1.5, -7.2, 12.5 + era * 1.3],
    ]) {
      drawIsoCylinder(ctx, sx + fox * z, centerY + foy * z, 2.3 * z, 1.15 * z, fht * z, '#ea580c', '#44403c', '#1c1917');
      drawChimneySmoke(ctx, sx + fox * z, centerY + (foy - fht) * z, z, timeSec, t.x * 0.14 + fox, 1.35);
    }
    // Glowing Molten-Orange Lava Smelting Trough & Iron Anvil in Forecourt
    drawDiamond(ctx, sx + 5.5 * z, centerY - 0.5 * z, 8.5 * z, 4.2 * z, `rgba(249, 115, 22, ${ember.toFixed(2)})`, '#44403c', 0.9 * z);
    drawIsoBox(ctx, sx + 2.2 * z, centerY + 3.2 * z, 4.4 * z, 2.2 * z, 2.5 * z, '#94a3b8', '#475569', '#0f172a');
    return;
  }

  if (st === 'amphitheater') {
    // True Open-Air Semicircular Greco-Roman Stepped Stone Seating Bowl + Mosaic Orchestra Stage + Crimson Velarium Sails
    drawParcelPad(ctx, sx, sy, w, h, 'rgba(237, 224, 200, 0.52)', '#d97706', 0.84);
    // 4 Concentric Curved Travertine Seating Tiers (no rectangular box!)
    for (let tier = 0; tier < 4; tier++) {
      const frac = 1 - tier * 0.18;
      ctx.fillStyle = tier === 0 ? '#bfa988' : tier % 2 === 1 ? '#f5ebd6' : '#e2d2b5';
      ctx.strokeStyle = '#78350f';
      ctx.lineWidth = Math.max(0.65, 0.85 * z);
      ctx.beginPath();
      ctx.ellipse(sx, centerY - (3.5 - tier * 1.1) * z, 12.2 * frac * z, 6.4 * frac * z, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }
    // Circular Terracotta & Gold Mosaic Orchestra Stage
    ctx.fillStyle = '#d97706';
    ctx.strokeStyle = '#fef08a';
    ctx.lineWidth = 0.95 * z;
    ctx.beginPath();
    ctx.ellipse(sx, centerY - 0.2 * z, 4.4 * z, 2.3 * z, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    // Rear Columned Scaenae Stage Wall + Crimson Velarium Canopy
    drawIsoBox(ctx, sx, centerY - 7.2 * z, 13 * z, 3.8 * z, 6.5 * z, '#b91c1c', '#ede0c8', '#bfa988', '#fde047');
    drawIsoArchRow(ctx, sx, centerY - 7.2 * z, 13 * z, 3.8 * z, 0, 3.2 * z, 3, z, 'left', '#78350f', '#fde047');
    return;
  }

  if (st === 'mage_tower') {
    // Obsidian & Amethyst Crystalline Spire w/ Glowing Ground Arcane Rune Ring & 3 Orbiting Levitating Mana Crystals
    const spireH = (15 + era * 2.4) * z;
    drawParcelPad(ctx, sx, sy, w, h, 'rgba(88, 28, 135, 0.36)', '#c084fc', 0.8);
    // Glowing cyan/violet arcane sigil circle on plaza
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.82)';
    ctx.lineWidth = Math.max(1.0, 1.3 * z);
    ctx.beginPath();
    ctx.ellipse(sx, centerY + 0.5 * z, 10.5 * z, 5.2 * z, 0, 0, Math.PI * 2);
    ctx.stroke();
    drawBuildingShadow(ctx, sx, centerY - 2 * z, 11 * z, 5.5 * z, spireH, nightFactor);
    drawIsoCylinder(ctx, sx, centerY + 1.0 * z, 4.8 * z, 2.4 * z, spireH, '#c084fc', '#312e81', '#1e1b4b');
    ctx.fillStyle = '#38bdf8';
    ctx.fillRect(sx - 2.4 * z, centerY - spireH * 0.58, 1.3 * z, 2.8 * z);
    ctx.fillRect(sx + 1.1 * z, centerY - spireH * 0.45, 1.3 * z, 2.8 * z);
    drawPyramidRoof(ctx, sx, centerY - 1.4 * z, 10.6 * z, 5.3 * z, spireH, 7.2 * z, '#a855f7', '#4c1d95');
    // 3 Orbiting Levitating Mana Crystals around spire
    for (let i = 0; i < 3; i++) {
      const ang = timeSec * 1.5 + (i * Math.PI * 2) / 3;
      const kx = sx + Math.cos(ang) * 8.2 * z;
      const ky = centerY + Math.sin(ang) * 4.0 * z - (4.5 + Math.sin(timeSec * 3.2 + i) * 1.4) * z;
      drawPyramidRoof(ctx, kx, ky, 3.4 * z, 1.7 * z, 0, 4.2 * z, i % 2 === 0 ? '#38bdf8' : '#e879f9', '#581c87');
    }
    const orbY = centerY - spireH - 9.2 * z + Math.sin(timeSec * 4 + t.x) * 1.5 * z;
    ctx.strokeStyle = 'rgba(232, 121, 249, 0.85)';
    ctx.lineWidth = 1.1 * z;
    ctx.beginPath();
    ctx.arc(sx, orbY, 3.8 * z, 0, Math.PI * 2);
    ctx.stroke();
    ctx.fillStyle = '#e879f9';
    ctx.beginPath();
    ctx.arc(sx, orbY, 2.1 * z, 0, Math.PI * 2);
    ctx.fill();
    return;
  }

  if (st === 'gate') {
    const gateTop = era >= 5 ? '#a855f7' : era >= 4 ? '#38bdf8' : '#cbd5e1';
    const gateWall = era === 1 ? '#a16207' : era >= 4 ? '#475569' : '#94a3b8';
    const gateShade = era === 1 ? '#78350f' : era >= 4 ? '#1e293b' : '#475569';
    drawRoadOrBridge(ctx, state, t, sx, sy, w, h, z, nightFactor, timeSec, collectEmissives);
    drawBuildingShadow(ctx, sx - 6.5 * z, centerY - 1.5 * z, 6.2 * z, 3.1 * z, 13 * z, nightFactor);
    drawIsoBox(ctx, sx - 6.5 * z, centerY - 1.5 * z, 6.2 * z, 3.1 * z, 13 * z, gateTop, gateWall, gateShade);
    drawIsoWindowGrid(ctx, sx - 6.5 * z, centerY - 1.5 * z, 6.2 * z, 3.1 * z, 13 * z, 2, 1, z, {
      litWin,
      nightFactor,
      seed: bSeed,
    });
    drawPyramidRoof(ctx, sx - 6.5 * z, centerY - 1.5 * z, 6.2 * z, 3.1 * z, 13 * z, 3.6 * z, civColor, gateShade);
    drawBuildingShadow(ctx, sx + 6.5 * z, centerY + 0.5 * z, 6.2 * z, 3.1 * z, 13 * z, nightFactor);
    drawIsoBox(ctx, sx + 6.5 * z, centerY + 0.5 * z, 6.2 * z, 3.1 * z, 13 * z, gateTop, gateWall, gateShade);
    drawIsoWindowGrid(ctx, sx + 6.5 * z, centerY + 0.5 * z, 6.2 * z, 3.1 * z, 13 * z, 2, 1, z, {
      litWin,
      nightFactor,
      seed: bSeed + 5,
    });
    drawPyramidRoof(ctx, sx + 6.5 * z, centerY + 0.5 * z, 6.2 * z, 3.1 * z, 13 * z, 3.6 * z, civColor, gateShade);
    drawIsoBox(ctx, sx, centerY - 12.5 * z, 16 * z, 4.2 * z, 3.8 * z, civColor, gateWall, gateShade);
    drawIsoArchRow(ctx, sx, centerY - 12.5 * z, 16 * z, 4.2 * z, 0, 2.2 * z, 1, z, 'left', '#090d16');
    return;
  }

  if (st === 'aqueduct') {
    const ownerAge = Math.max(t.structureEra, state.getCiv(t.ownerCivId)?.era ?? t.structureEra) as EraId;
    const pipeEra = tileStyleEra(ownerAge, t.x, t.y);
    const dirs: Array<[number, number]> = [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ];
    let armHits = 0;

    if (isWaterPipeEra(ownerAge)) {
      // Ages IV-V: Pressurized Underground Water Main Corridor & Municipal Water Tower Pumping Station
      drawParcelPad(ctx, sx, sy, w, h, 'rgba(14, 165, 233, 0.22)', '#0284c7', 0.85);
      const pipeCol = pipeEra >= 5 ? '#22d3ee' : '#0284c7';
      const pipeHighlight = pipeEra >= 5 ? '#bae6fd' : '#38bdf8';
      for (const [du, dv] of dirs) {
        const nt = getViewNeighbor(state, t.x, t.y, du, dv, activeRenderRot);
        if (nt && (hasWaterConduit(nt) || nt.elevation === 0)) {
          armHits++;
          const [ax, ay] = isoCenterPt(sx, sy, w, h, du * 0.5, dv * 0.5, -1.6 * z);
          ctx.strokeStyle = '#0f172a';
          ctx.lineWidth = Math.max(2.4, 3.6 * z);
          ctx.beginPath();
          ctx.moveTo(sx, centerY - 1.6 * z);
          ctx.lineTo(ax, ay);
          ctx.stroke();
          ctx.strokeStyle = pipeCol;
          ctx.lineWidth = Math.max(1.6, 2.5 * z);
          ctx.beginPath();
          ctx.moveTo(sx, centerY - 1.6 * z);
          ctx.lineTo(ax, ay);
          ctx.stroke();
          ctx.strokeStyle = pipeHighlight;
          ctx.lineWidth = Math.max(0.7, 0.95 * z);
          ctx.beginPath();
          ctx.moveTo(sx, centerY - 2.1 * z);
          ctx.lineTo(ax, ay - 0.5 * z);
          ctx.stroke();
          // Bolted steel coupling flange ring
          const [fx, fy] = isoCenterPt(sx, sy, w, h, du * 0.26, dv * 0.26, -1.6 * z);
          ctx.fillStyle = '#e2e8f0';
          ctx.beginPath();
          ctx.ellipse(fx, fy, 2.1 * z, 1.3 * z, 0, 0, Math.PI * 2);
          ctx.fill();
        }
      }
      if (armHits >= 1) {
        // Valve Manifold Junction Box & Hydrant
        drawIsoBox(ctx, sx, centerY - 2.2 * z, 8.5 * z, 4.3 * z, 3.2 * z, pipeHighlight, '#e2e8f0', '#64748b', pipeCol);
        ctx.fillStyle = pipeEra >= 5 ? '#fde047' : '#dc2626';
        ctx.fillRect(sx - 1.1 * z, centerY - 6.6 * z, 2.2 * z, 2.5 * z);
      } else {
        // Standalone Age IV/V Elevated Steel Municipal Water Tower & Pump Station
        drawBuildingShadow(ctx, sx, centerY - 3 * z, 12 * z, 6 * z, 14 * z, nightFactor);
        drawIsoBox(ctx, sx, centerY - 2.5 * z, 11 * z, 5.5 * z, 5.2 * z, '#94a3b8', '#e2e8f0', '#64748b', '#0284c7');
        ctx.fillStyle = litWin ? '#fde047' : '#38bdf8';
        ctx.fillRect(sx - 2.2 * z, centerY - 4.8 * z, 1.6 * z, 1.8 * z);
        ctx.strokeStyle = '#475569';
        ctx.lineWidth = Math.max(0.9, 1.2 * z);
        for (const [lx, ly] of [
          [-3.2, -5],
          [3.2, -5],
          [0, -3.5],
          [0, -6.5],
        ]) {
          ctx.beginPath();
          ctx.moveTo(sx + lx * z, centerY + ly * z);
          ctx.lineTo(sx + lx * 0.8 * z, centerY - 11.5 * z);
          ctx.stroke();
        }
        drawIsoCylinder(ctx, sx, centerY - 10.5 * z, 5.2 * z, 2.6 * z, 6.8 * z, '#bae6fd', '#e0f2fe', '#0284c7');
        drawIsoDome(ctx, sx, centerY - 11.8 * z, 10.6 * z, 5.3 * z, 6.8 * z, 4.8 * z, pipeHighlight, '#0369a1', '#ef4444');
      }
      return;
    }

    const aqTop = '#38bdf8';
    const aqStoneL = '#e2e8f0';
    const aqStoneR = '#94a3b8';
    drawBuildingShadow(ctx, sx, centerY - 2.5 * z, 11 * z, 5.5 * z, 11 * z, nightFactor);
    for (const [du, dv] of dirs) {
      const nt = getViewNeighbor(state, t.x, t.y, du, dv, activeRenderRot);
      if (nt && (hasWaterConduit(nt) || nt.elevation === 0)) {
        armHits++;
        const ox = (du - dv) * (w * 0.23);
        const oy = (du + dv) * (h * 0.23);
        drawIsoBox(ctx, sx + ox, centerY - 2.5 * z + oy, 9.5 * z, 4.8 * z, 9.5 * z, aqTop, aqStoneL, aqStoneR);
        drawIsoArchRow(ctx, sx + ox, centerY - 2.5 * z + oy, 9.5 * z, 4.8 * z, 0, 5.4 * z, 1, z, 'both', '#1e293b', '#64748b');
      }
    }
    drawIsoBox(ctx, sx, centerY - 2.5 * z, 11 * z, 5.5 * z, 11 * z, aqTop, aqStoneL, aqStoneR, '#475569');
    drawIsoArchRow(ctx, sx, centerY - 2.5 * z, 11 * z, 5.5 * z, 0, 6.2 * z, 1, z, 'both', '#1e293b', '#64748b');
    drawDiamond(ctx, sx, centerY - 12.2 * z, 8.2 * z, 4.1 * z, '#0284c7', '#bae6fd', 0.65);
    if (armHits === 0) {
      // Isolated Aqueduct acts as a handsome Water Tower Tank
      drawIsoCylinder(ctx, sx, centerY - 10 * z, 4.5 * z, 2.2 * z, 6.5 * z, '#bae6fd', '#e2e8f0', '#64748b');
      drawIsoDome(ctx, sx, centerY - 12.2 * z, 9.2 * z, 4.6 * z, 6.5 * z, 4.4 * z, '#38bdf8', '#0369a1');
    }
    return;
  }

  if (st === 'granary') {
    const gStyle = archStyle % 3;
    drawParcelPad(ctx, sx, sy, w, h, 'rgba(202, 138, 4, 0.26)', '#b45309', 0.78);
    if (gStyle === 0) {
      drawGableHouse(ctx, sx - 3.5 * z, centerY + 0.5 * z, 10.5 * z, 5.2 * z, 7.5 * z, 3.8 * z, '#b45309', '#78350f', '#fef3c7', '#e5d4b0', {
        litWin,
        snowCap: isWinter,
      });
      drawIsoCylinder(ctx, sx + 4.5 * z, centerY + 1 * z, 2.7 * z, 1.3 * z, 11 * z, '#cbd5e1', '#f1f5f9', '#94a3b8');
      drawPyramidRoof(ctx, sx + 4.5 * z, centerY - 0.3 * z, 5.8 * z, 2.9 * z, 11 * z, 2.6 * z, '#94a3b8', '#475569');
      drawIsoCylinder(ctx, sx + 8.5 * z, centerY + 2.5 * z, 2.3 * z, 1.1 * z, 8.5 * z, '#cbd5e1', '#e2e8f0', '#64748b');
      drawPyramidRoof(ctx, sx + 8.5 * z, centerY + 1.4 * z, 4.9 * z, 2.4 * z, 8.5 * z, 2.2 * z, '#94a3b8', '#475569');
    } else if (gStyle === 1) {
      drawBuildingShadow(ctx, sx - 1 * z, centerY - 2.5 * z, 16 * z, 8 * z, 8.5 * z, nightFactor);
      drawIsoBox(ctx, sx - 1 * z, centerY - 2.5 * z, 16 * z, 8 * z, 7.5 * z, '#94a3b8', '#ede0c8', '#bfa988');
      drawIsoWindowGrid(ctx, sx - 1 * z, centerY - 2.5 * z, 16 * z, 8 * z, 7.5 * z, 1, 3, z, {
        litWin,
        nightFactor,
        seed: bSeed,
        botPadFrac: 0.45,
      });
      drawIsoArchRow(ctx, sx - 1 * z, centerY - 2.5 * z, 16 * z, 8 * z, 0, 2.8 * z, 2, z, 'right', '#451a03');
      drawIsoCylinder(ctx, sx + 4.5 * z, centerY - 6 * z, 3.6 * z, 1.8 * z, 7.5 * z, '#facc15', '#eab308', '#ca8a04');
      drawIsoDome(ctx, sx + 4.5 * z, centerY - 7.8 * z, 7.4 * z, 3.7 * z, 7.5 * z, 3.5 * z, '#e2e8f0', '#64748b');
    } else {
      drawGableHouse(ctx, sx - 3 * z, centerY - 0.5 * z, 11 * z, 5.5 * z, 7.5 * z, 4 * z, '#9a3412', '#78350f', '#d6b48a', '#a16207', {
        litWin,
        snowCap: isWinter,
      });
      drawGableHouse(ctx, sx + 4.8 * z, centerY + 1.8 * z, 9.5 * z, 4.8 * z, 6.2 * z, 3.4 * z, '#ca8a04', '#854d0e', '#fef3c7', '#e5cf9c', {
        litWin,
        snowCap: isWinter,
      });
    }
    return;
  }

  if (st === 'hospital') {
    const hStyle = archStyle % 3;
    drawParcelPad(ctx, sx, sy, w, h, 'rgba(226, 232, 240, 0.64)', '#64748b', 0.84);
    if (hStyle === 0) {
      const hhgt = (10 + era * 1.4) * z;
      drawBuildingShadow(ctx, sx, centerY - 5 * z, 20 * z, 10 * z, hhgt, nightFactor);
      drawIsoBox(ctx, sx, centerY - 5 * z, 20 * z, 10 * z, hhgt, '#cbd5e1', '#f8fafc', '#94a3b8', '#475569');
      drawIsoWindowGrid(ctx, sx, centerY - 5 * z, 20 * z, 10 * z, hhgt, 3, 4, z, {
        litWin,
        nightFactor,
        seed: bSeed,
        dayGlassL: '#7dd3fc',
        dayGlassR: '#3b82f6',
        spandrelCol: 'rgba(15, 23, 42, 0.22)',
        botPadFrac: 0.2,
      });
      drawIsoAwningAndLobby(ctx, sx, centerY - 5 * z, 20 * z, 10 * z, z, { side: 'right', awningCol: '#dc2626' });
      drawRoofDetails(ctx, sx, centerY - 5 * z, 20 * z, 10 * z, hhgt, z, 'hvac', nightFactor, '#94a3b8');
      const crossY = centerY - hhgt + 1.2 * z;
      ctx.strokeStyle = 'rgba(248, 250, 252, 0.85)';
      ctx.lineWidth = Math.max(0.6, 0.8 * z);
      ctx.beginPath();
      ctx.ellipse(sx, crossY, 4.4 * z, 2.2 * z, 0, 0, Math.PI * 2);
      ctx.stroke();
      ctx.fillStyle = '#dc2626';
      ctx.fillRect(sx - 2.6 * z, crossY - 0.65 * z, 5.2 * z, 1.3 * z);
      ctx.fillRect(sx - 0.65 * z, crossY - 2.1 * z, 1.3 * z, 4.2 * z);
    } else if (hStyle === 1) {
      // Twin-Wing Brick & Limestone Civic Hospital
      const hhgt = (9 + era * 1.2) * z;
      drawBuildingShadow(ctx, sx - 4.2 * z, centerY - 3 * z, 11 * z, 5.5 * z, hhgt, nightFactor);
      drawBuildingShadow(ctx, sx + 4.2 * z, centerY - 1 * z, 11 * z, 5.5 * z, hhgt, nightFactor);
      drawIsoBox(ctx, sx - 4.2 * z, centerY - 3 * z, 11 * z, 5.5 * z, hhgt, '#94a3b8', '#b85d43', '#7f3926', '#475569');
      drawIsoWindowGrid(ctx, sx - 4.2 * z, centerY - 3 * z, 11 * z, 5.5 * z, hhgt, 3, 2, z, {
        litWin,
        nightFactor,
        seed: bSeed,
      });
      drawIsoBox(ctx, sx + 4.2 * z, centerY - 1 * z, 11 * z, 5.5 * z, hhgt, '#94a3b8', '#e2e8f0', '#94a3b8', '#475569');
      drawIsoWindowGrid(ctx, sx + 4.2 * z, centerY - 1 * z, 11 * z, 5.5 * z, hhgt, 3, 2, z, {
        litWin,
        nightFactor,
        seed: bSeed + 13,
      });
      drawIsoAwningAndLobby(ctx, sx + 4.2 * z, centerY - 1 * z, 11 * z, 5.5 * z, z, { side: 'left', awningCol: '#dc2626' });
      const crossY = centerY - hhgt - 1 * z;
      ctx.fillStyle = '#dc2626';
      ctx.fillRect(sx - 2 * z, crossY - 0.5 * z, 4 * z, 1.1 * z);
      ctx.fillRect(sx - 0.5 * z, crossY - 1.6 * z, 1.1 * z, 3.2 * z);
    } else {
      // Stepped Cerulean Glass Medical Center w/ Podium Ambulance Bays
      const hhgt = (12 + era * 1.4) * z;
      drawBuildingShadow(ctx, sx, centerY - 5 * z, 21 * z, 10.5 * z, hhgt, nightFactor);
      drawIsoBox(ctx, sx, centerY - 5 * z, 21 * z, 10.5 * z, 4.8 * z, '#cbd5e1', '#f1f5f9', '#94a3b8');
      drawIsoArchRow(ctx, sx, centerY - 5 * z, 21 * z, 10.5 * z, 0, 2.8 * z, 2, z, 'left', '#1e293b', '#dc2626');
      drawIsoBox(ctx, sx, centerY - 9.8 * z, 14.5 * z, 7.2 * z, hhgt * 0.72, '#38bdf8', '#e0f2fe', '#0284c7', '#475569');
      drawIsoWindowGrid(ctx, sx, centerY - 9.8 * z, 14.5 * z, 7.2 * z, hhgt * 0.72, 4, 3, z, {
        litWin,
        nightFactor,
        seed: bSeed + 19,
        dayGlassL: '#7dd3fc',
        dayGlassR: '#0369a1',
        spandrelCol: 'rgba(15, 23, 42, 0.25)',
      });
      const crossY = centerY - 9.8 * z - hhgt * 0.72 + 3.2 * z;
      ctx.fillStyle = '#dc2626';
      ctx.fillRect(sx - 2.4 * z, crossY - 0.6 * z, 4.8 * z, 1.2 * z);
      ctx.fillRect(sx - 0.6 * z, crossY - 1.8 * z, 1.2 * z, 3.6 * z);
    }
    return;
  }

  if (st === 'townhouse') {
    drawParcelPad(ctx, sx, sy, w, h, 'rgba(203, 213, 225, 0.5)', '#64748b', 0.82);
    const hBase = (7.5 + era * 1.0 + (t.level - 1) * 1.8) * z;
    if (archStyle === 0) {
      // Stepped Brownstone Triplex Row
      const browns: Array<[number, number, number, string, string, string]> = [
        [-6.4, -1.6, 1.12, '#78350f', '#b45309', '#92400e'],
        [0, 0.7, 0.96, '#9a3412', '#d97706', '#b45309'],
        [6.4, 2.2, 1.05, '#57534e', '#a8a29e', '#78716c'],
      ];
      for (const [ox, oy, hScale, roof, wL, wR] of browns) {
        const bh = hBase * hScale;
        drawBuildingShadow(ctx, sx + ox * z, centerY + oy * z, 8.2 * z, 4.1 * z, bh, nightFactor);
        drawIsoBox(ctx, sx + ox * z, centerY + oy * z, 8.2 * z, 4.1 * z, bh, roof, wL, wR, 'rgba(15, 23, 42, 0.42)');
        drawIsoWindowGrid(ctx, sx + ox * z, centerY + oy * z, 8.2 * z, 4.1 * z, bh, 3, 2, z, {
          litWin,
          nightFactor,
          seed: bSeed + Math.round(ox * 10),
          dayGlassL: '#475569',
          dayGlassR: '#1e293b',
          botPadFrac: 0.28,
        });
        drawIsoArchRow(ctx, sx + ox * z, centerY + oy * z, 8.2 * z, 4.1 * z, 0, 2.0 * z, 1, z, 'right', '#1c1917', '#e5d4b0');
        if (ox === 0) {
          drawRoofDetails(ctx, sx + ox * z, centerY + oy * z, 8.2 * z, 4.1 * z, bh, z, 'water_tank', nightFactor);
        }
      }
    } else if (archStyle === 1) {
      // Dutch Canal Stepped-Gable Trio
      const rowCols: Array<[number, number, string, string, string, string]> = [
        [-6.5, -1.5, '#dc2626', '#991b1b', '#f8fafc', '#e2e8f0'],
        [0, 0.8, '#0284c7', '#0369a1', '#fef3c7', '#fde68a'],
        [6.5, 2.2, '#15803d', '#166534', '#f1f5f9', '#cbd5e1'],
      ];
      for (const [ox, oy, rl, rd, wl, wr] of rowCols) {
        drawGableHouse(ctx, sx + ox * z, centerY + oy * z, 8 * z, 4 * z, hBase, 4 * z, rl, rd, wl, wr, {
          litWin,
          snowCap: isWinter,
        });
      }
    } else if (archStyle === 2) {
      // Corner L-Block Courtyard Rowhouses
      drawGableHouse(ctx, sx - 5 * z, centerY - 2 * z, 9.5 * z, 4.8 * z, hBase * 1.05, 3.2 * z, '#ea580c', '#c2410c', '#fffbeb', '#fde68a', { litWin, snowCap: isWinter });
      drawGableHouse(ctx, sx + 4.5 * z, centerY - 1 * z, 9 * z, 4.5 * z, hBase * 0.95, 3.2 * z, '#b91c1c', '#7f1d1d', '#f8fafc', '#e2e8f0', { litWin, snowCap: isWinter });
      drawMiniTree(ctx, sx - 0.5 * z, centerY + 3.8 * z, 2.5, z, state.season, t.variant);
    } else if (archStyle === 3) {
      // Parisian Mansard Terrace w/ Dormer Windows & Café Awnings
      drawBuildingShadow(ctx, sx, centerY - 2 * z, 18.5 * z, 9.2 * z, hBase * 0.88 + 4 * z, nightFactor);
      drawIsoBox(ctx, sx, centerY - 2 * z, 18.5 * z, 9.2 * z, hBase * 0.88, '#334155', '#e7dec8', '#c8bba0', '#475569');
      drawIsoWindowGrid(ctx, sx, centerY - 2 * z, 18.5 * z, 9.2 * z, hBase * 0.88, 3, 4, z, {
        litWin,
        nightFactor,
        seed: bSeed,
        spandrelCol: 'rgba(15, 23, 42, 0.22)',
        botPadFrac: 0.22,
      });
      drawIsoAwningAndLobby(ctx, sx, centerY - 2 * z, 18.5 * z, 9.2 * z, z, { side: roadFacing.preferredSide, awningCol: '#991b1b' });
      drawFacadeCoursesAndQuoins(ctx, sx, centerY - 2 * z, 18.5 * z, 9.2 * z, hBase * 0.88, z, { bands: 2, quoins: true });
      drawIsoBox(ctx, sx, centerY - 2 * z - hBase * 0.88, 15.5 * z, 7.8 * z, 4 * z, '#475569', '#334155', '#1e293b', '#94a3b8');
      drawIsoWindowGrid(ctx, sx, centerY - 2 * z - hBase * 0.88, 15.5 * z, 7.8 * z, 4 * z, 1, 3, z, {
        litWin,
        nightFactor,
        seed: bSeed + 7,
      });
      if (roadFacing.frontCornerStreet) {
        drawCornerTurret(ctx, sx, centerY - 2 * z, 9.2 * z, hBase * 0.96, z, '#f1e7d3', '#c8bba0', '#475569', '#1e293b', litWin);
      }
    } else if (archStyle === 4) {
      // Modern Cantilevered Duplex Lofts
      drawBuildingShadow(ctx, sx - 4 * z, centerY - 1 * z, 11.5 * z, 5.8 * z, hBase * 1.05, nightFactor);
      drawIsoBox(ctx, sx - 4 * z, centerY - 1 * z, 11.5 * z, 5.8 * z, hBase * 1.05, '#334155', '#f1f5f9', '#94a3b8', '#475569');
      drawIsoWindowGrid(ctx, sx - 4 * z, centerY - 1 * z, 11.5 * z, 5.8 * z, hBase * 1.05, 3, 2, z, {
        litWin,
        nightFactor,
        seed: bSeed,
        dayGlassL: '#7dd3fc',
        dayGlassR: '#0284c7',
      });
      drawRoofDetails(ctx, sx - 4 * z, centerY - 1 * z, 11.5 * z, 5.8 * z, hBase * 1.05, z, 'hvac', nightFactor);
      drawBuildingShadow(ctx, sx + 4.2 * z, centerY + 1.5 * z, 11 * z, 5.5 * z, hBase * 0.85, nightFactor);
      drawIsoBox(ctx, sx + 4.2 * z, centerY + 1.5 * z, 11 * z, 5.5 * z, hBase * 0.85, '#334155', '#d6b48a', '#78350f', '#475569');
      drawIsoWindowGrid(ctx, sx + 4.2 * z, centerY + 1.5 * z, 11 * z, 5.5 * z, hBase * 0.85, 3, 2, z, {
        litWin,
        nightFactor,
        seed: bSeed + 9,
      });
    } else {
      // Georgian Symmetrical Twin-Gable Brick Terrace
      drawGableHouse(ctx, sx - 4.2 * z, centerY - 0.5 * z, 9.5 * z, 4.8 * z, hBase, 3.2 * z, '#475569', '#1e293b', '#dc2626', '#991b1b', { litWin, snowCap: isWinter });
      drawGableHouse(ctx, sx + 4.4 * z, centerY + 1.8 * z, 9.5 * z, 4.8 * z, hBase, 3.2 * z, '#475569', '#1e293b', '#ea580c', '#9a3412', { litWin, snowCap: isWinter });
    }
    if (era <= 3 && archStyle !== 4) {
      drawChimneySmoke(ctx, sx, centerY - hBase - 5 * z, z, timeSec, t.x * 0.23 + t.y * 0.11, smokeStrength);
    }
    return;
  }

  if (st === 'villa') {
    drawParcelPad(ctx, sx, sy, w, h, 'rgba(34, 197, 94, 0.34)', '#86efac', 0.82);
    if (archStyle === 0) {
      // Mediterranean Courtyard Villa + Azure Pool
      drawGableHouse(ctx, sx - 2.5 * z, centerY - 0.5 * z, 13 * z, 6.5 * z, (6.5 + era * 0.8) * z, 4.2 * z, '#ea580c', '#c2410c', '#fffbeb', '#fed7aa', {
        litWin,
        chimney: true,
        snowCap: isWinter,
      });
      drawDiamond(ctx, sx + 5.5 * z, centerY + 1 * z, 7 * z, 3.5 * z, '#38bdf8', '#e0f2fe', 0.8);
      drawMiniTree(ctx, sx - 9.5 * z, centerY + 1 * z, 2.3, z, state.season, 1);
      drawMiniTree(ctx, sx + 8.5 * z, centerY - 3 * z, 2.3, z, state.season, 2);
    } else if (archStyle === 1) {
      // Classical Palladian Manor w/ Copper Rotunda Dome & Portico Arches
      const mh = (7.2 + era * 0.8) * z;
      drawBuildingShadow(ctx, sx, centerY - 1 * z, 16 * z, 8 * z, mh, nightFactor);
      drawIsoBox(ctx, sx, centerY - 1 * z, 16 * z, 8 * z, mh, '#cbd5e1', '#f8fafc', '#e2e8f0', '#64748b');
      drawIsoWindowGrid(ctx, sx, centerY - 1 * z, 16 * z, 8 * z, mh, 2, 3, z, {
        litWin,
        nightFactor,
        seed: bSeed,
        botPadFrac: 0.32,
      });
      drawIsoArchRow(ctx, sx, centerY - 1 * z, 16 * z, 8 * z, 0, 2.6 * z, 1, z, 'right', '#1e293b', '#facc15');
      drawIsoDome(ctx, sx, centerY - 1 * z, 16 * z, 8 * z, mh, 4.4 * z, '#0d9488', '#115e59', '#fde047');
      drawMiniTree(ctx, sx - 9 * z, centerY + 1.5 * z, 2.1, z, state.season, 0);
    } else if (archStyle === 2) {
      // Cantilevered Glass & Cedar Modernist Estate w/ Pool Deck
      const h1 = (6 + era * 0.8) * z;
      drawBuildingShadow(ctx, sx - 2 * z, centerY - 1.5 * z, 14 * z, 7 * z, h1 * 1.35, nightFactor);
      drawIsoBox(ctx, sx - 2 * z, centerY - 1.5 * z, 14 * z, 7 * z, h1 * 0.7, '#d97706', '#78350f', '#451a03');
      drawIsoWindowGrid(ctx, sx - 2 * z, centerY - 1.5 * z, 14 * z, 7 * z, h1 * 0.7, 1, 3, z, {
        litWin,
        nightFactor,
        seed: bSeed,
      });
      drawIsoBox(ctx, sx + 1.5 * z, centerY - 1.5 * z - h1 * 0.65, 13 * z, 6.5 * z, h1 * 0.72, '#e2e8f0', '#f8fafc', '#cbd5e1', '#475569');
      drawIsoWindowGrid(ctx, sx + 1.5 * z, centerY - 1.5 * z - h1 * 0.65, 13 * z, 6.5 * z, h1 * 0.72, 2, 3, z, {
        litWin,
        nightFactor,
        seed: bSeed + 11,
        dayGlassL: '#7dd3fc',
        dayGlassR: '#0284c7',
      });
      drawDiamond(ctx, sx + 6 * z, centerY + 2 * z, 6.5 * z, 3.2 * z, '#0ea5e9', '#bae6fd', 0.7);
    } else if (archStyle === 3) {
      // Twin-Pavilion Zen Garden Estate over Koi Pond
      drawDiamond(ctx, sx, centerY + 1 * z, 11 * z, 5.5 * z, '#0ea5e9', '#bae6fd', 0.8);
      drawGableHouse(ctx, sx - 5.2 * z, centerY - 1.5 * z, 9.5 * z, 4.8 * z, 5.5 * z, 4.2 * z, '#334155', '#0f172a', '#fef3c7', '#d6b48a', { litWin, snowCap: isWinter });
      drawGableHouse(ctx, sx + 5.2 * z, centerY + 1 * z, 8.8 * z, 4.4 * z, 5 * z, 3.8 * z, '#334155', '#0f172a', '#fef3c7', '#d6b48a', { litWin, snowCap: isWinter });
      drawMiniTree(ctx, sx - 0.5 * z, centerY - 4.5 * z, 2.4, z, 'Spring', 2);
    } else if (archStyle === 4) {
      // Chateau Turret Manor w/ Windowed Spire & Parterre Lawn
      drawGableHouse(ctx, sx - 1.5 * z, centerY + 0.5 * z, 13 * z, 6.5 * z, (7 + era * 0.8) * z, 4.6 * z, '#334155', '#1e293b', '#f8fafc', '#cbd5e1', { litWin, snowCap: isWinter });
      drawBuildingShadow(ctx, sx + 6 * z, centerY - 1 * z, 6 * z, 3 * z, (12 + era) * z, nightFactor);
      drawIsoBox(ctx, sx + 6 * z, centerY - 1 * z, 6 * z, 3 * z, (12 + era) * z, '#1d4ed8', '#e2e8f0', '#94a3b8');
      drawIsoWindowGrid(ctx, sx + 6 * z, centerY - 1 * z, 6 * z, 3 * z, (12 + era) * z, 3, 1, z, {
        litWin,
        nightFactor,
        seed: bSeed,
      });
      drawPyramidRoof(ctx, sx + 6 * z, centerY - 1 * z, 6 * z, 3 * z, (12 + era) * z, 4.6 * z, '#2563eb', '#1e3a8a');
      ctx.fillStyle = '#f472b6';
      ctx.fillRect(sx - 6 * z, centerY + 3.5 * z, 2.4 * z, 1.8 * z);
    } else {
      // Botanical Glass Conservatory Estate w/ Skylight Cap
      drawGableHouse(ctx, sx - 3.5 * z, centerY - 0.5 * z, 11.5 * z, 5.8 * z, (6.5 + era * 0.7) * z, 4 * z, '#047857', '#065f46', '#fffbeb', '#d9f99d', { litWin, snowCap: isWinter });
      drawBuildingShadow(ctx, sx + 4.8 * z, centerY + 1.5 * z, 9.5 * z, 4.8 * z, 6.5 * z, nightFactor);
      drawIsoBox(ctx, sx + 4.8 * z, centerY + 1.5 * z, 9.5 * z, 4.8 * z, 6.5 * z, '#e0f2fe', '#93c5fd', '#38bdf8', '#475569');
      drawIsoWindowGrid(ctx, sx + 4.8 * z, centerY + 1.5 * z, 9.5 * z, 4.8 * z, 6.5 * z, 2, 2, z, {
        litWin,
        nightFactor,
        seed: bSeed + 5,
        dayGlassL: '#bae6fd',
        dayGlassR: '#0284c7',
      });
      drawPyramidRoof(ctx, sx + 4.8 * z, centerY + 1.5 * z, 9.5 * z, 4.8 * z, 6.5 * z, 3.2 * z, '#e0f2fe', '#7dd3fc');
      drawMiniTree(ctx, sx + 8.5 * z, centerY - 2 * z, 2.2, z, state.season, 1);
    }
    return;
  }

  if (st === 'apartment') {
    drawParcelPad(ctx, sx, sy, w, h, 'rgba(203, 213, 225, 0.62)', '#64748b', 0.86);
    const towerPalettes: Array<[string, string, string, string]> = [
      ['#57534e', '#ede0c8', '#b8a382', '#d97706'], // Pre-war buff limestone & terracotta
      ['#334155', '#8ab4d8', '#436d94', '#cbd5e1'], // International steel & cerulean curtain-wall
      ['#44403c', '#b85d43', '#7f3926', '#d6d3d1'], // Classic red-brown brick high-rise
      ['#1e3a34', '#7ab8a8', '#386e62', '#a7f3d0'], // Emerald tinted reflective modernist
      ['#475569', '#d6ccc2', '#998b7d', '#f59e0b'], // Warm granite & bronze post-modern
      ['#475569', '#f1f5f9', '#94a3b8', civAccent], // Alabaster concrete slab tower
    ];
    const [topCol, leftCol, rightCol, trimCol] = towerPalettes[palIdx];
    const heightBoost = [1.14, 0.96, 1.02, 1.1, 0.98, 1.06][archStyle];
    const hgt = (17 + era * 2.8 + (t.level - 1) * 3.5) * heightBoost * z;
    const skybridgeCol = litWin ? 'rgba(253, 224, 71, 0.82)' : '#6290b8';

    if (archStyle === 0) {
      // Art-Deco Stepped Setback Skyscraper w/ Crown Windows, Spire & Lobby
      drawBuildingShadow(ctx, sx, centerY - 4 * z, 18.5 * z, 9.2 * z, hgt * 0.9, nightFactor);
      drawIsoBox(ctx, sx, centerY - 4 * z, 18.5 * z, 9.2 * z, hgt * 0.32, topCol, leftCol, rightCol, trimCol);
      drawIsoWindowGrid(ctx, sx, centerY - 4 * z, 18.5 * z, 9.2 * z, hgt * 0.32, 3, 4, z, {
        litWin,
        nightFactor,
        seed: bSeed,
        spandrelCol: 'rgba(15, 23, 42, 0.28)',
        botPadFrac: 0.26,
      });
      drawIsoAwningAndLobby(ctx, sx, centerY - 4 * z, 18.5 * z, 9.2 * z, z, { side: roadFacing.preferredSide, awningCol: '#1e293b' });
      drawFacadeCoursesAndQuoins(ctx, sx, centerY - 4 * z, 18.5 * z, 9.2 * z, hgt * 0.32, z, { bands: 2, quoins: true });
      drawIsoBox(ctx, sx, centerY - 4 * z - hgt * 0.32, 14 * z, 7 * z, hgt * 0.44, topCol, leftCol, rightCol, trimCol);
      drawIsoWindowGrid(ctx, sx, centerY - 4 * z - hgt * 0.32, 14 * z, 7 * z, hgt * 0.44, 4, 3, z, {
        litWin,
        nightFactor,
        seed: bSeed + 17,
        spandrelCol: 'rgba(15, 23, 42, 0.28)',
      });
      drawIsoBox(ctx, sx, centerY - 4 * z - hgt * 0.76, 9 * z, 4.5 * z, hgt * 0.28, trimCol, leftCol, rightCol);
      drawIsoWindowGrid(ctx, sx, centerY - 4 * z - hgt * 0.76, 9 * z, 4.5 * z, hgt * 0.28, 2, 2, z, {
        litWin,
        nightFactor,
        seed: bSeed + 31,
      });
      drawPyramidRoof(ctx, sx, centerY - 4 * z - hgt * 0.76, 9 * z, 4.5 * z, hgt * 0.28, 4.5 * z, trimCol, '#78350f');
      ctx.strokeStyle = trimCol;
      ctx.lineWidth = Math.max(1, 1.2 * z);
      ctx.beginPath();
      ctx.moveTo(sx, centerY - hgt - 6 * z);
      ctx.lineTo(sx, centerY - hgt - 11.5 * z);
      ctx.stroke();
    } else if (archStyle === 1) {
      // Twin-Tower Skybridge Complex w/ Lobbies
      drawBuildingShadow(ctx, sx - 4.6 * z, centerY - 3 * z, 9.5 * z, 4.8 * z, hgt * 0.92, nightFactor);
      drawBuildingShadow(ctx, sx + 4.6 * z, centerY - 1.5 * z, 9.5 * z, 4.8 * z, hgt * 1.04, nightFactor);
      drawIsoBox(ctx, sx - 4.6 * z, centerY - 3 * z, 9.5 * z, 4.8 * z, hgt * 0.92, topCol, leftCol, rightCol, trimCol);
      drawIsoWindowGrid(ctx, sx - 4.6 * z, centerY - 3 * z, 9.5 * z, 4.8 * z, hgt * 0.92, 6, 3, z, {
        litWin,
        nightFactor,
        seed: bSeed,
        spandrelCol: 'rgba(15, 23, 42, 0.26)',
        botPadFrac: 0.14,
      });
      drawIsoAwningAndLobby(ctx, sx - 4.6 * z, centerY - 3 * z, 9.5 * z, 4.8 * z, z, { side: 'right', awningCol: civColor });
      drawIsoBox(ctx, sx + 4.6 * z, centerY - 1.5 * z, 9.5 * z, 4.8 * z, hgt * 1.04, topCol, leftCol, rightCol, trimCol);
      drawIsoWindowGrid(ctx, sx + 4.6 * z, centerY - 1.5 * z, 9.5 * z, 4.8 * z, hgt * 1.04, 6, 3, z, {
        litWin,
        nightFactor,
        seed: bSeed + 31,
        spandrelCol: 'rgba(15, 23, 42, 0.26)',
      });
      drawRoofDetails(ctx, sx + 4.6 * z, centerY - 1.5 * z, 9.5 * z, 4.8 * z, hgt * 1.04, z, 'hvac', nightFactor);
      drawIsoBox(ctx, sx, centerY - 2.5 * z - hgt * 0.56, 8 * z, 3.2 * z, 2.8 * z, '#e2e8f0', skybridgeCol, '#64748b');
    } else if (archStyle === 2) {
      // Bosco Verticale Green Eco-Tower w/ Garden Lobby
      drawBuildingShadow(ctx, sx, centerY - 4 * z, 16 * z, 8 * z, hgt * 0.94, nightFactor);
      drawIsoBox(ctx, sx, centerY - 4 * z, 16 * z, 8 * z, hgt * 0.94, '#15803d', '#e8dec8', '#b8a990', '#4ade80');
      drawIsoWindowGrid(ctx, sx, centerY - 4 * z, 16 * z, 8 * z, hgt * 0.94, 7, 4, z, {
        litWin,
        nightFactor,
        seed: bSeed,
        spandrelCol: 'rgba(15, 23, 42, 0.28)',
        botPadFrac: 0.14,
      });
      drawIsoAwningAndLobby(ctx, sx, centerY - 4 * z, 16 * z, 8 * z, z, { side: 'right', awningCol: '#15803d' });
      drawRoofDetails(ctx, sx, centerY - 4 * z, 16 * z, 8 * z, hgt * 0.94, z, 'water_tank', nightFactor);
      for (const [lx, lh] of [
        [-6.5, 0.35],
        [6.5, 0.58],
        [-2.5, 0.82],
      ]) {
        drawMiniTree(ctx, sx + lx * z, centerY - hgt * lh, 2.3, z, state.season, Math.abs(Math.round(lx)) + palIdx);
      }
      drawMiniTree(ctx, sx + 1.5 * z, centerY - hgt * 0.94 - 2 * z, 2.4, z, 'Spring', palIdx);
    } else if (archStyle === 3) {
      // Sleek Glass Curtain-Wall Point Tower over Arched Podium
      drawBuildingShadow(ctx, sx, centerY - 4.5 * z, 19 * z, 9.5 * z, hgt * 0.85, nightFactor);
      drawIsoBox(ctx, sx, centerY - 4.5 * z, 19 * z, 9.5 * z, 5.5 * z, '#475569', '#e2e8f0', '#94a3b8');
      drawIsoArchRow(ctx, sx, centerY - 4.5 * z, 19 * z, 9.5 * z, 0, 3.2 * z, 3, z, 'both', '#1e293b', '#94a3b8');
      drawIsoBox(ctx, sx, centerY - 4.5 * z - 5 * z, 13.5 * z, 6.8 * z, hgt, '#38bdf8', '#4d7ea8', '#1e3a5f', '#94a3b8');
      drawIsoWindowGrid(ctx, sx, centerY - 4.5 * z - 5 * z, 13.5 * z, 6.8 * z, hgt, 8, 4, z, {
        litWin,
        nightFactor,
        seed: bSeed + 41,
        dayGlassL: '#8ab4d8',
        dayGlassR: '#3b6a94',
        spandrelCol: 'rgba(15, 23, 42, 0.3)',
      });
      drawRoofDetails(ctx, sx, centerY - 4.5 * z - 5 * z, 13.5 * z, 6.8 * z, hgt, z, 'hvac', nightFactor);
    } else if (archStyle === 4) {
      // L-Wing Courtyard High-Rise + Rooftop Pool Wing & Canopy
      drawBuildingShadow(ctx, sx - 3.2 * z, centerY - 3.5 * z, 12.5 * z, 6.2 * z, hgt * 1.02, nightFactor);
      drawBuildingShadow(ctx, sx + 4.8 * z, centerY - 0.5 * z, 10.5 * z, 5.2 * z, hgt * 0.62, nightFactor);
      drawIsoBox(ctx, sx - 3.2 * z, centerY - 3.5 * z, 12.5 * z, 6.2 * z, hgt * 1.02, topCol, leftCol, rightCol, civColor);
      drawIsoWindowGrid(ctx, sx - 3.2 * z, centerY - 3.5 * z, 12.5 * z, 6.2 * z, hgt * 1.02, 7, 3, z, {
        litWin,
        nightFactor,
        seed: bSeed,
        spandrelCol: 'rgba(15, 23, 42, 0.28)',
      });
      drawRoofDetails(ctx, sx - 3.2 * z, centerY - 3.5 * z, 12.5 * z, 6.2 * z, hgt * 1.02, z, 'water_tank', nightFactor);
      drawIsoBox(ctx, sx + 4.8 * z, centerY - 0.5 * z, 10.5 * z, 5.2 * z, hgt * 0.62, '#94a3b8', leftCol, rightCol, trimCol);
      drawIsoWindowGrid(ctx, sx + 4.8 * z, centerY - 0.5 * z, 10.5 * z, 5.2 * z, hgt * 0.62, 4, 3, z, {
        litWin,
        nightFactor,
        seed: bSeed + 23,
        spandrelCol: 'rgba(15, 23, 42, 0.28)',
        botPadFrac: 0.22,
      });
      drawIsoAwningAndLobby(ctx, sx + 4.8 * z, centerY - 0.5 * z, 10.5 * z, 5.2 * z, z, { side: 'right', awningCol: '#0284c7' });
      drawDiamond(ctx, sx + 4.8 * z, centerY - 0.5 * z - hgt * 0.62 + 0.8 * z, 6.5 * z, 3.2 * z, '#38bdf8', '#e2e8f0', 0.7);
    } else {
      // Tiered Modern Crown Penthouse Tower w/ Lobby
      drawBuildingShadow(ctx, sx, centerY - 4 * z, 16.5 * z, 8.2 * z, hgt * 0.96, nightFactor);
      drawIsoBox(ctx, sx, centerY - 4 * z, 16.5 * z, 8.2 * z, hgt * 0.68, topCol, leftCol, rightCol, trimCol);
      drawIsoWindowGrid(ctx, sx, centerY - 4 * z, 16.5 * z, 8.2 * z, hgt * 0.68, 5, 4, z, {
        litWin,
        nightFactor,
        seed: bSeed,
        spandrelCol: 'rgba(15, 23, 42, 0.28)',
        botPadFrac: 0.16,
      });
      drawIsoAwningAndLobby(ctx, sx, centerY - 4 * z, 16.5 * z, 8.2 * z, z, { side: 'both', awningCol: '#334155' });
      drawIsoBox(ctx, sx, centerY - 4 * z - hgt * 0.68, 12 * z, 6 * z, hgt * 0.34, trimCol, leftCol, rightCol);
      drawIsoWindowGrid(ctx, sx, centerY - 4 * z - hgt * 0.68, 12 * z, 6 * z, hgt * 0.34, 3, 3, z, {
        litWin,
        nightFactor,
        seed: bSeed + 53,
      });
      drawRoofDetails(ctx, sx, centerY - 4 * z - hgt * 0.68, 12 * z, 6 * z, hgt * 0.34, z, 'penthouse', nightFactor);
    }
    drawMiniTree(ctx, sx - 10 * z, centerY + 1.5 * z, 2.0, z, state.season, t.variant);
    drawMiniTree(ctx, sx + 10 * z, centerY + 1 * z, 2.0, z, state.season, t.variant + 1);
    return;
  }

  if (st === 'tavern') {
    const tvStyle = archStyle % 4;
    drawParcelPad(ctx, sx, sy, w, h, 'rgba(203, 213, 225, 0.5)', '#d97706', 0.8);
    if (tvStyle === 0) {
      drawGableHouse(ctx, sx - 2.5 * z, centerY, 14 * z, 7 * z, (7.5 + era * 1.1) * z, 4.8 * z, '#9a3412', '#78350f', '#fef3c7', '#d97706', {
        litWin: true,
        chimney: true,
        snowCap: isWinter,
      });
      drawChimneySmoke(ctx, sx - 0.1 * z, centerY - (14.5 + era * 1.1) * z, z, timeSec, t.x * 0.21 + t.y * 0.31, smokeStrength);
      ctx.fillStyle = '#fde047';
      ctx.beginPath();
      ctx.arc(sx + 6.5 * z, centerY - 4 * z, 1.8 * z, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#ef4444';
      ctx.beginPath();
      ctx.arc(sx + 7.5 * z, centerY + 2 * z, 2.2 * z, 0, Math.PI * 2);
      ctx.fill();
    } else if (tvStyle === 1) {
      // Corner Parisian Bistro w/ Mansard Roof & Striped Red Awning
      const th = (8.5 + era) * z;
      drawBuildingShadow(ctx, sx, centerY - 3 * z, 16 * z, 8 * z, th, nightFactor);
      drawIsoBox(ctx, sx, centerY - 3 * z, 16 * z, 8 * z, th * 0.72, '#334155', '#f5ecd7', '#d6c7ae', '#78350f');
      drawIsoWindowGrid(ctx, sx, centerY - 3 * z, 16 * z, 8 * z, th * 0.72, 2, 3, z, {
        litWin: true,
        nightFactor: 0.7,
        seed: bSeed,
        botPadFrac: 0.34,
      });
      drawIsoAwningAndLobby(ctx, sx, centerY - 3 * z, 16 * z, 8 * z, z, { side: roadFacing.preferredSide, awningCol: '#dc2626' });
      drawPyramidRoof(ctx, sx, centerY - 3 * z, 16 * z, 8 * z, th * 0.72, 4.0 * z, '#475569', '#1e293b');
      if (roadFacing.frontCornerStreet) {
        drawCornerTurret(ctx, sx, centerY - 3 * z, 8 * z, th * 0.8, z, '#f5ecd7', '#d6c7ae', '#475569', '#1e293b', true);
      }
    } else if (tvStyle === 2) {
      // Brick Corner Pub w/ Rooftop Water Tank
      const th = (9 + era) * z;
      drawBuildingShadow(ctx, sx, centerY - 3 * z, 15.5 * z, 7.8 * z, th, nightFactor);
      drawIsoBox(ctx, sx, centerY - 3 * z, 15.5 * z, 7.8 * z, th, '#57534e', '#b85d43', '#7f3926', '#44403c');
      drawIsoWindowGrid(ctx, sx, centerY - 3 * z, 15.5 * z, 7.8 * z, th, 2, 3, z, {
        litWin: true,
        nightFactor: 0.75,
        seed: bSeed + 5,
        botPadFrac: 0.3,
      });
      drawIsoAwningAndLobby(ctx, sx, centerY - 3 * z, 15.5 * z, 7.8 * z, z, { side: roadFacing.preferredSide, awningCol: '#15803d' });
      drawFacadeCoursesAndQuoins(ctx, sx, centerY - 3 * z, 15.5 * z, 7.8 * z, th, z, { bands: 2, quoins: true });
      drawRoofDetails(ctx, sx, centerY - 3 * z, 15.5 * z, 7.8 * z, th, z, 'water_tank', nightFactor);
      drawBuildingTechAndSignage(ctx, sx, centerY - 3 * z, 15.5 * z, 7.8 * z, th, z, era, nightFactor, timeSec, {
        neonSign: true,
        seed: bSeed,
      });
    } else {
      // Cozy Streamlined Diner Lounge w/ Neon Sign
      drawBuildingShadow(ctx, sx, centerY - 2 * z, 17 * z, 8.5 * z, 7.5 * z, nightFactor);
      drawIsoBox(ctx, sx, centerY - 2 * z, 17 * z, 8.5 * z, 6.8 * z, '#dc2626', '#f8fafc', '#94a3b8', '#38bdf8');
      drawIsoWindowGrid(ctx, sx, centerY - 2 * z, 17 * z, 8.5 * z, 6.8 * z, 1, 4, z, {
        litWin: true,
        nightFactor: 0.85,
        seed: bSeed + 11,
        botPadFrac: 0.34,
      });
      drawIsoAwningAndLobby(ctx, sx, centerY - 2 * z, 17 * z, 8.5 * z, z, { side: roadFacing.preferredSide, awningCol: '#0284c7' });
      drawRoofDetails(ctx, sx, centerY - 2 * z, 17 * z, 8.5 * z, 6.8 * z, z, 'hvac', nightFactor);
      drawBuildingTechAndSignage(ctx, sx, centerY - 2 * z, 17 * z, 8.5 * z, 6.8 * z, z, era, nightFactor, timeSec, {
        neonSign: true,
        rooftopBillboard: true,
        seed: bSeed + 3,
      });
    }
    return;
  }

  if (st === 'bank') {
    drawParcelPad(ctx, sx, sy, w, h, 'rgba(203, 213, 225, 0.58)', '#64748b', 0.82);
    const bStyle = archStyle % 3;
    const hgt = (10 + era * 1.6 + (t.level - 1) * 1.5 + bStyle) * z;
    if (bStyle === 0) {
      drawBuildingShadow(ctx, sx, centerY - 5 * z, 20 * z, 10 * z, hgt, nightFactor);
      drawIsoBox(ctx, sx, centerY - 5 * z, 20 * z, 10 * z, hgt, '#94a3b8', '#f8fafc', '#cbd5e1', '#64748b');
      drawIsoWindowGrid(ctx, sx, centerY - 5 * z, 20 * z, 10 * z, hgt, 3, 4, z, {
        litWin,
        nightFactor,
        seed: bSeed,
        spandrelCol: 'rgba(15, 23, 42, 0.2)',
        botPadFrac: 0.26,
      });
      drawIsoAwningAndLobby(ctx, sx, centerY - 5 * z, 20 * z, 10 * z, z, { side: roadFacing.preferredSide, awningCol: '#ca8a04' });
      drawFacadeCoursesAndQuoins(ctx, sx, centerY - 5 * z, 20 * z, 10 * z, hgt, z, { bands: 3, quoins: true });
      drawIsoBox(ctx, sx, centerY - 5 * z - hgt, 11 * z, 5.5 * z, 3.2 * z, '#eab308', '#ca8a04', '#a16207');
      drawPyramidRoof(ctx, sx, centerY - 5 * z - hgt, 11 * z, 5.5 * z, 3.2 * z, 3.4 * z, '#fde047', '#b45309');
      if (roadFacing.frontCornerStreet) {
        drawCornerTurret(ctx, sx, centerY - 5 * z, 10 * z, hgt * 0.96, z, '#f8fafc', '#cbd5e1', '#14b8a6', '#115e59', litWin);
      }
    } else if (bStyle === 1) {
      // Copper-Domed Rotunda Exchange
      drawBuildingShadow(ctx, sx, centerY - 5 * z, 21 * z, 10.5 * z, hgt * 0.88, nightFactor);
      drawIsoBox(ctx, sx, centerY - 5 * z, 21 * z, 10.5 * z, hgt * 0.88, '#475569', '#ede0c8', '#bfa988', '#64748b');
      drawIsoWindowGrid(ctx, sx, centerY - 5 * z, 21 * z, 10.5 * z, hgt * 0.88, 3, 4, z, {
        litWin,
        nightFactor,
        seed: bSeed,
        botPadFrac: 0.26,
      });
      drawIsoAwningAndLobby(ctx, sx, centerY - 5 * z, 21 * z, 10.5 * z, z, { side: 'both', awningCol: '#0f766e' });
      drawIsoDome(ctx, sx, centerY - 5 * z, 21 * z, 10.5 * z, hgt * 0.88, 5.4 * z, '#14b8a6', '#115e59', '#fde047');
    } else {
      // Twin-Wing Slate Finance Hall (windows + roof details on BOTH wings!)
      drawBuildingShadow(ctx, sx - 3 * z, centerY - 4 * z, 13 * z, 6.5 * z, hgt * 1.15, nightFactor);
      drawIsoBox(ctx, sx - 3 * z, centerY - 4 * z, 13 * z, 6.5 * z, hgt * 1.15, '#334155', '#e2e8f0', '#94a3b8', '#475569');
      drawIsoWindowGrid(ctx, sx - 3 * z, centerY - 4 * z, 13 * z, 6.5 * z, hgt * 1.15, 4, 3, z, {
        litWin,
        nightFactor,
        seed: bSeed,
        spandrelCol: 'rgba(15, 23, 42, 0.25)',
      });
      drawRoofDetails(ctx, sx - 3 * z, centerY - 4 * z, 13 * z, 6.5 * z, hgt * 1.15, z, 'hvac', nightFactor);
      drawBuildingShadow(ctx, sx + 4.5 * z, centerY - 1 * z, 11 * z, 5.5 * z, hgt * 0.72, nightFactor);
      drawIsoBox(ctx, sx + 4.5 * z, centerY - 1 * z, 11 * z, 5.5 * z, hgt * 0.72, '#ca8a04', '#f8fafc', '#cbd5e1');
      drawIsoWindowGrid(ctx, sx + 4.5 * z, centerY - 1 * z, 11 * z, 5.5 * z, hgt * 0.72, 2, 3, z, {
        litWin,
        nightFactor,
        seed: bSeed + 17,
        botPadFrac: 0.26,
      });
      drawIsoAwningAndLobby(ctx, sx + 4.5 * z, centerY - 1 * z, 11 * z, 5.5 * z, z, { side: 'right', awningCol: '#1e293b' });
    }
    return;
  }

  if (st === 'emporium') {
    drawParcelPad(ctx, sx, sy, w, h, 'rgba(203, 213, 225, 0.62)', '#64748b', 0.84);
    const eStyle = archStyle % 3;
    const hgt = (14 + era * 2.1 + (t.level - 1) * 2) * z;
    if (eStyle === 0) {
      drawBuildingShadow(ctx, sx, centerY - 6 * z, 22 * z, 11 * z, hgt * 0.95, nightFactor);
      drawIsoBox(ctx, sx, centerY - 6 * z, 22 * z, 11 * z, hgt * 0.72, civColor, '#ede0c8', '#c7b593', '#475569');
      drawIsoWindowGrid(ctx, sx, centerY - 6 * z, 22 * z, 11 * z, hgt * 0.72, 4, 4, z, {
        litWin,
        nightFactor,
        seed: bSeed,
        spandrelCol: 'rgba(15, 23, 42, 0.25)',
        botPadFrac: 0.24,
      });
      drawIsoAwningAndLobby(ctx, sx, centerY - 6 * z, 22 * z, 11 * z, z, { side: roadFacing.preferredSide, awningCol: '#dc2626' });
      drawFacadeCoursesAndQuoins(ctx, sx, centerY - 6 * z, 22 * z, 11 * z, hgt * 0.72, z, { bands: 3, quoins: true });
      drawBuildingTechAndSignage(ctx, sx, centerY - 6 * z, 22 * z, 11 * z, hgt * 0.72, z, era, nightFactor, timeSec, {
        neonSign: true,
        rooftopBillboard: eStyle === 0,
        seed: bSeed,
      });
      if (roadFacing.frontCornerStreet) {
        drawCornerTurret(ctx, sx, centerY - 6 * z, 11 * z, hgt * 0.76, z, '#f5ecd7', '#c7b593', '#f59e0b', '#b45309', litWin);
      }
      drawIsoBox(ctx, sx, centerY - 6 * z - hgt * 0.72, 13 * z, 6.5 * z, hgt * 0.42, '#fde047', '#38bdf8', '#0284c7', '#94a3b8');
      drawIsoWindowGrid(ctx, sx, centerY - 6 * z - hgt * 0.72, 13 * z, 6.5 * z, hgt * 0.42, 2, 3, z, {
        litWin,
        nightFactor,
        seed: bSeed + 5,
      });
      drawIsoDome(ctx, sx, centerY - 6 * z - hgt * 0.72, 13 * z, 6.5 * z, hgt * 0.42, 4.4 * z, '#f59e0b', '#b45309', '#fef08a');
    } else if (eStyle === 1) {
      // Glass Galleria Atrium & Trade Spire
      drawBuildingShadow(ctx, sx, centerY - 6 * z, 22 * z, 11 * z, hgt * 0.85, nightFactor);
      drawIsoBox(ctx, sx, centerY - 6 * z, 22 * z, 11 * z, hgt * 0.56, '#0284c7', '#f8fafc', '#cbd5e1', '#475569');
      drawIsoWindowGrid(ctx, sx, centerY - 6 * z, 22 * z, 11 * z, hgt * 0.56, 3, 4, z, {
        litWin,
        nightFactor,
        seed: bSeed,
        dayGlassL: '#7dd3fc',
        dayGlassR: '#0284c7',
        botPadFrac: 0.26,
      });
      drawIsoAwningAndLobby(ctx, sx, centerY - 6 * z, 22 * z, 11 * z, z, { side: 'both', awningCol: '#0284c7' });
      drawIsoBox(ctx, sx - 2.5 * z, centerY - 5 * z - hgt * 0.56, 12 * z, 6 * z, hgt * 0.65, '#f59e0b', '#7dd3fc', '#0369a1', '#94a3b8');
      drawIsoWindowGrid(ctx, sx - 2.5 * z, centerY - 5 * z - hgt * 0.56, 12 * z, 6 * z, hgt * 0.65, 4, 3, z, {
        litWin,
        nightFactor,
        seed: bSeed + 13,
      });
      drawRoofDetails(ctx, sx - 2.5 * z, centerY - 5 * z - hgt * 0.56, 12 * z, 6 * z, hgt * 0.65, z, 'hvac', nightFactor);
    } else {
      // Paired Department Store Towers
      drawBuildingShadow(ctx, sx - 4 * z, centerY - 5 * z, 13 * z, 6.5 * z, hgt * 0.9, nightFactor);
      drawBuildingShadow(ctx, sx + 4.5 * z, centerY - 2 * z, 12 * z, 6 * z, hgt * 0.76, nightFactor);
      drawIsoBox(ctx, sx - 4 * z, centerY - 5 * z, 13 * z, 6.5 * z, hgt * 0.9, '#b45309', '#ede0c8', '#c7b593', civColor);
      drawIsoWindowGrid(ctx, sx - 4 * z, centerY - 5 * z, 13 * z, 6.5 * z, hgt * 0.9, 5, 3, z, {
        litWin,
        nightFactor,
        seed: bSeed,
        spandrelCol: 'rgba(15, 23, 42, 0.25)',
      });
      drawRoofDetails(ctx, sx - 4 * z, centerY - 5 * z, 13 * z, 6.5 * z, hgt * 0.9, z, 'hvac', nightFactor);
      drawIsoBox(ctx, sx + 4.5 * z, centerY - 2 * z, 12 * z, 6 * z, hgt * 0.76, civColor, '#e0f2fe', '#7dd3fc', '#475569');
      drawIsoWindowGrid(ctx, sx + 4.5 * z, centerY - 2 * z, 12 * z, 6 * z, hgt * 0.76, 4, 3, z, {
        litWin,
        nightFactor,
        seed: bSeed + 29,
        botPadFrac: 0.26,
      });
      drawIsoAwningAndLobby(ctx, sx + 4.5 * z, centerY - 2 * z, 12 * z, 6 * z, z, { side: 'right', awningCol: '#f59e0b' });
    }
    return;
  }

  if (st === 'workshop') {
    const wkStyle = archStyle % 3;
    drawParcelPad(ctx, sx, sy, w, h, 'rgba(161, 98, 7, 0.28)', '#92400e', 0.78);
    if (wkStyle === 0) {
      drawGableHouse(ctx, sx - 2.5 * z, centerY, 13.5 * z, 6.8 * z, (6.5 + era) * z, 4 * z, '#b45309', '#78350f', '#e7e5e4', '#a8a29e', {
        litWin,
        chimney: true,
        snowCap: isWinter,
      });
      drawChimneySmoke(ctx, sx - 0.1 * z, centerY - (13 + era) * z, z, timeSec, t.x * 0.15 + t.y * 0.27, smokeStrength);
      drawIsoBox(ctx, sx + 6.5 * z, centerY + 1 * z, 5.5 * z, 2.8 * z, 3 * z, '#d97706', '#b45309', '#78350f');
    } else if (wkStyle === 1) {
      drawBuildingShadow(ctx, sx, centerY - 3 * z, 17 * z, 8.5 * z, (8 + era) * z, nightFactor);
      drawIsoBox(ctx, sx, centerY - 3 * z, 17 * z, 8.5 * z, (7.5 + era) * z, '#475569', '#b85d43', '#7f3926', '#44403c');
      drawIsoWindowGrid(ctx, sx, centerY - 3 * z, 17 * z, 8.5 * z, (7.5 + era) * z, 2, 3, z, {
        litWin,
        nightFactor,
        seed: bSeed,
        botPadFrac: 0.34,
      });
      drawIsoArchRow(ctx, sx, centerY - 3 * z, 17 * z, 8.5 * z, 0, 3.0 * z, 2, z, 'left', '#1e293b');
      drawRoofDetails(ctx, sx, centerY - 3 * z, 17 * z, 8.5 * z, (7.5 + era) * z, z, 'industrial', nightFactor, '#44403c');
    } else {
      drawGableHouse(ctx, sx - 4 * z, centerY - 0.5 * z, 10.5 * z, 5.2 * z, (6 + era * 0.8) * z, 3.4 * z, '#9a3412', '#78350f', '#f5ecd7', '#d6c7ae', {
        litWin,
        snowCap: isWinter,
      });
      drawGableHouse(ctx, sx + 4.5 * z, centerY + 1.5 * z, 9.5 * z, 4.8 * z, (5.5 + era * 0.8) * z, 3.2 * z, '#475569', '#334155', '#e2e8f0', '#94a3b8', {
        litWin,
        snowCap: isWinter,
      });
    }
    return;
  }

  if (st === 'warehouse') {
    const whStyle = archStyle % 3;
    drawParcelPad(ctx, sx, sy, w, h, 'rgba(148, 163, 184, 0.56)', '#64748b', 0.84);
    if (whStyle === 0) {
      drawGableHouse(ctx, sx - 4.5 * z, centerY - 1 * z, 12 * z, 6 * z, 7.5 * z, 3.5 * z, '#64748b', '#475569', '#cbd5e1', '#94a3b8', {
        snowCap: isWinter,
      });
      drawGableHouse(ctx, sx + 4 * z, centerY + 1 * z, 12 * z, 6 * z, 7.5 * z, 3.5 * z, '#64748b', '#475569', '#e2e8f0', '#94a3b8', {
        snowCap: isWinter,
      });
      drawIsoArchRow(ctx, sx + 4 * z, centerY + 1 * z, 12 * z, 6 * z, 0, 3.2 * z, 2, z, 'right', '#1e293b');
      drawBuildingShadow(ctx, sx + 7.5 * z, centerY + 3 * z, 5 * z, 2.5 * z, 2.6 * z, nightFactor);
      drawIsoBox(ctx, sx + 7.5 * z, centerY + 3 * z, 5 * z, 2.5 * z, 2.6 * z, '#f59e0b', '#d97706', '#b45309');
    } else if (whStyle === 1) {
      // 3-Story Brick Freight Depot w/ Water Tank & Loading Canopy
      const hh = (11 + era) * z;
      drawBuildingShadow(ctx, sx, centerY - 4 * z, 19 * z, 9.5 * z, hh, nightFactor);
      drawIsoBox(ctx, sx, centerY - 4 * z, 19 * z, 9.5 * z, hh, '#44403c', '#b85d43', '#7f3926', '#292524');
      drawIsoWindowGrid(ctx, sx, centerY - 4 * z, 19 * z, 9.5 * z, hh, 3, 4, z, {
        litWin,
        nightFactor,
        seed: bSeed,
        botPadFrac: 0.28,
      });
      drawIsoAwningAndLobby(ctx, sx, centerY - 4 * z, 19 * z, 9.5 * z, z, { side: 'right', awningCol: '#b45309' });
      drawRoofDetails(ctx, sx, centerY - 4 * z, 19 * z, 9.5 * z, hh, z, 'water_tank', nightFactor);
    } else {
      // Wide Modern Logistics Center w/ Dock Bays & HVAC
      drawBuildingShadow(ctx, sx, centerY - 4.5 * z, 21 * z, 10.5 * z, 8.5 * z, nightFactor);
      drawIsoBox(ctx, sx, centerY - 4.5 * z, 21 * z, 10.5 * z, 8.5 * z, '#475569', '#e2e8f0', '#94a3b8', '#334155');
      drawIsoWindowGrid(ctx, sx, centerY - 4.5 * z, 21 * z, 10.5 * z, 8.5 * z, 1, 4, z, {
        litWin,
        nightFactor,
        seed: bSeed,
        botPadFrac: 0.48,
      });
      drawIsoArchRow(ctx, sx, centerY - 4.5 * z, 21 * z, 10.5 * z, 0, 3.0 * z, 3, z, 'both', '#1e293b', '#f59e0b');
      drawRoofDetails(ctx, sx, centerY - 4.5 * z, 21 * z, 10.5 * z, 8.5 * z, z, 'hvac', nightFactor);
    }
    return;
  }

  if (st === 'factory') {
    const fcStyle = archStyle % 4;
    drawParcelPad(ctx, sx, sy, w, h, 'rgba(148, 163, 184, 0.56)', '#64748b', 0.84);
    const hgt = (12 + era * 1.6 + (t.level - 1) * 2) * z;
    if (fcStyle === 0 || fcStyle === 3) {
      const topC = fcStyle === 3 ? '#334155' : '#7c2d12';
      const leftC = fcStyle === 3 ? '#e2e8f0' : '#b85d43';
      const rightC = fcStyle === 3 ? '#94a3b8' : '#7f3926';
      drawBuildingShadow(ctx, sx + 1.5 * z, centerY - 5 * z, 21 * z, 10.5 * z, hgt, nightFactor);
      drawIsoBox(ctx, sx + 1.5 * z, centerY - 5 * z, 21 * z, 10.5 * z, hgt, topC, leftC, rightC, '#44403c');
      drawIsoWindowGrid(ctx, sx + 1.5 * z, centerY - 5 * z, 21 * z, 10.5 * z, hgt, 2, 4, z, {
        litWin,
        nightFactor,
        seed: bSeed,
        dayGlassL: fcStyle === 3 ? '#7dd3fc' : '#94a3b8',
        dayGlassR: fcStyle === 3 ? '#0284c7' : '#475569',
        spandrelCol: 'rgba(15, 23, 42, 0.35)',
        botPadFrac: 0.25,
      });
      drawIsoArchRow(ctx, sx + 1.5 * z, centerY - 5 * z, 21 * z, 10.5 * z, 0, 2.8 * z, 2, z, 'right', '#1e293b');
      drawRoofDetails(ctx, sx + 1.5 * z, centerY - 5 * z, 21 * z, 10.5 * z, hgt, z, fcStyle === 3 ? 'hvac' : 'industrial', nightFactor, '#44403c');
      if (fcStyle === 0) {
        const stackX = sx - 6 * z;
        const stackH = (18 + era * 2) * z;
        drawBuildingShadow(ctx, stackX, centerY - 2 * z, 4.2 * z, 2.1 * z, stackH, nightFactor);
        drawIsoBox(ctx, stackX, centerY - 2 * z, 4.2 * z, 2.1 * z, stackH, '#475569', '#334155', '#1e293b');
        drawChimneySmoke(ctx, stackX, centerY - stackH - 1 * z, z, timeSec, t.x * 0.14, smokeStrength);
      }
    } else if (fcStyle === 1) {
      // Heavy Steel Blast Foundry w/ Cylindrical Blast Stoves & Stack
      drawBuildingShadow(ctx, sx - 2.5 * z, centerY - 4 * z, 15 * z, 7.5 * z, hgt * 0.85, nightFactor);
      drawIsoBox(ctx, sx - 2.5 * z, centerY - 4 * z, 15 * z, 7.5 * z, hgt * 0.85, '#57534e', '#78716c', '#44403c');
      drawIsoWindowGrid(ctx, sx - 2.5 * z, centerY - 4 * z, 15 * z, 7.5 * z, hgt * 0.85, 2, 3, z, {
        litWin: true,
        nightFactor: 0.65,
        seed: bSeed,
      });
      drawIsoCylinder(ctx, sx + 6.5 * z, centerY - 0.5 * z, 3.0 * z, 1.5 * z, hgt * 0.9, '#94a3b8', '#64748b', '#334155');
      drawIsoCylinder(ctx, sx + 8.5 * z, centerY + 1.8 * z, 2.2 * z, 1.1 * z, hgt * 1.1, '#475569', '#334155', '#1e293b');
      drawChimneySmoke(ctx, sx + 8.5 * z, centerY - hgt * 1.1 + 1 * z, z, timeSec, t.y * 0.2, smokeStrength);
    } else {
      // Petrochemical Refinery w/ Silver Storage Tanks & Processing Tower
      drawIsoCylinder(ctx, sx - 5.5 * z, centerY - 0.5 * z, 4.0 * z, 2.0 * z, 8.5 * z, '#f1f5f9', '#e2e8f0', '#94a3b8');
      drawIsoCylinder(ctx, sx + 5.5 * z, centerY + 1.5 * z, 3.6 * z, 1.8 * z, 7.5 * z, '#f1f5f9', '#cbd5e1', '#64748b');
      drawBuildingShadow(ctx, sx, centerY - 5 * z, 10 * z, 5 * z, hgt, nightFactor);
      drawIsoBox(ctx, sx, centerY - 5 * z, 10 * z, 5 * z, hgt, '#64748b', '#94a3b8', '#475569');
      drawIsoWindowGrid(ctx, sx, centerY - 5 * z, 10 * z, 5 * z, hgt, 3, 2, z, {
        litWin,
        nightFactor,
        seed: bSeed,
      });
      drawChimneySmoke(ctx, sx, centerY - hgt - 4 * z, z, timeSec, t.x * 0.2, smokeStrength);
    }
    return;
  }

  if (st === 'park') {
    const pkStyle = archStyle % 4;
    drawParcelPad(ctx, sx, sy, w, h, 'rgba(34, 197, 94, 0.34)', '#4ade80', 0.82);
    if (pkStyle === 1) {
      // Victorian Octagonal Gazebo Park
      drawIsoCylinder(ctx, sx, centerY + 1 * z, 4.8 * z, 2.4 * z, 3.6 * z, '#e2e8f0', '#f8fafc', '#cbd5e1');
      drawPyramidRoof(ctx, sx, centerY - 1.4 * z, 11 * z, 5.5 * z, 3.6 * z, 4.5 * z, '#0ea5e9', '#1e40af');
      drawMiniTree(ctx, sx - 7.5 * z, centerY, 3.2, z, state.season, t.variant);
      drawMiniTree(ctx, sx + 7.5 * z, centerY + 0.5 * z, 3.1, z, state.season, t.variant + 1);
    } else if (pkStyle === 2) {
      // Koi Pond & Arched Timber Footbridge
      drawDiamond(ctx, sx, sy + h * 0.22, w * 0.52, h * 0.52, '#0284c7', '#bae6fd', 0.85);
      drawIsoBox(ctx, sx, centerY, 9 * z, 3.4 * z, 1.5 * z, '#b45309', '#92400e', '#78350f');
      drawMiniTree(ctx, sx - 7 * z, centerY - 2 * z, 3.5, z, state.season, 2);
      drawMiniTree(ctx, sx + 7 * z, centerY + 1.5 * z, 2.9, z, state.season, 0);
    } else if (pkStyle === 3) {
      // Plaza Monument Obelisk & Flower Parterres
      drawDiamond(ctx, sx, sy + h * 0.24, w * 0.48, h * 0.48, '#cbd5e1', '#94a3b8', 0.8);
      drawIsoBox(ctx, sx, centerY - 1 * z, 5 * z, 2.5 * z, 9 * z, '#facc15', '#f1f5f9', '#94a3b8');
      drawPyramidRoof(ctx, sx, centerY - 1 * z, 5 * z, 2.5 * z, 9 * z, 2.5 * z, '#fde047', '#b45309');
      drawMiniTree(ctx, sx - 6.8 * z, centerY + 0.5 * z, 2.8, z, state.season, t.variant);
      drawMiniTree(ctx, sx + 6.8 * z, centerY - 0.5 * z, 2.8, z, state.season, t.variant + 1);
    } else {
      // Stone pathway diamond + animated marble fountain basin
      drawDiamond(ctx, sx, sy + h * 0.26, w * 0.32, h * 0.32, '#e2e8f0', '#cbd5e1', 0.8);
      drawDiamond(ctx, sx, sy + h * 0.34, w * 0.18, h * 0.18, '#38bdf8');
      const jet = Math.abs(Math.sin(timeSec * 5 + t.x)) * 2.5 * z;
      ctx.fillStyle = '#bae6fd';
      ctx.fillRect(sx - 0.6 * z, centerY - 2.5 * z - jet, 1.2 * z, 2.5 * z + jet);
      drawMiniTree(ctx, sx - 6.8 * z, centerY - 0.5 * z, 3.6, z, state.season, t.variant);
      drawMiniTree(ctx, sx + 6.4 * z, centerY + 0.5 * z, 3.2, z, state.season, t.variant + 1);
    }
    ctx.fillStyle = '#f472b6';
    ctx.fillRect(sx + 3.5 * z, centerY + 3.2 * z, 1.7 * z, 1.7 * z);
    ctx.fillStyle = '#facc15';
    ctx.fillRect(sx - 4.5 * z, centerY + 3.6 * z, 1.7 * z, 1.7 * z);
    ctx.fillStyle = '#475569';
    ctx.fillRect(sx + 2.2 * z, centerY - 5 * z, 0.9 * z, 3.6 * z);
    ctx.fillStyle = nightFactor > 0.2 ? '#fde047' : '#e2e8f0';
    ctx.beginPath();
    ctx.arc(sx + 2.65 * z, centerY - 5.2 * z, 1.3 * z, 0, Math.PI * 2);
    ctx.fill();
    return;
  }

  if (st === 'power_plant') {
    const pStyle = archStyle % 3;
    drawParcelPad(ctx, sx, sy, w, h, 'rgba(148, 163, 184, 0.58)', '#64748b', 0.84);
    if (era <= 3) {
      if (pStyle === 0) {
        // Twin-Stack Brick & Copper Turbine Powerhouse
        drawBuildingShadow(ctx, sx + 2 * z, centerY - 3 * z, 20 * z, 10 * z, 10.5 * z, nightFactor);
        drawIsoBox(ctx, sx + 2 * z, centerY - 3 * z, 20 * z, 10 * z, 10.5 * z, '#94a3b8', '#b85d43', '#7f3926', '#44403c');
        drawIsoWindowGrid(ctx, sx + 2 * z, centerY - 3 * z, 20 * z, 10 * z, 10.5 * z, 2, 4, z, {
          litWin,
          nightFactor,
          seed: bSeed,
          dayGlassL: '#94a3b8',
          dayGlassR: '#475569',
        });
        drawRoofDetails(ctx, sx + 2 * z, centerY - 3 * z, 20 * z, 10 * z, 10.5 * z, z, 'industrial', nightFactor, '#3b424c');
        drawIsoBox(ctx, sx - 6.5 * z, centerY - 1 * z, 4.4 * z, 2.2 * z, 16 * z, '#64748b', '#475569', '#1e293b');
        drawIsoBox(ctx, sx - 1.5 * z, centerY - 4 * z, 4.4 * z, 2.2 * z, 16 * z, '#64748b', '#475569', '#1e293b');
        drawChimneySmoke(ctx, sx - 6.5 * z, centerY - 17 * z, z, timeSec, t.x * 0.2, smokeStrength);
        drawChimneySmoke(ctx, sx - 1.5 * z, centerY - 20 * z, z, timeSec, t.y * 0.3, smokeStrength);
      } else if (pStyle === 1) {
        // Twin Hyperbolic Cooling Towers + Turbine Hall
        drawBuildingShadow(ctx, sx - 3 * z, centerY + 1 * z, 14 * z, 7 * z, 8 * z, nightFactor);
        drawIsoBox(ctx, sx - 3 * z, centerY + 1 * z, 14 * z, 7 * z, 7.5 * z, '#475569', '#cbd5e1', '#94a3b8');
        drawIsoWindowGrid(ctx, sx - 3 * z, centerY + 1 * z, 14 * z, 7 * z, 7.5 * z, 2, 3, z, {
          litWin,
          nightFactor,
          seed: bSeed,
        });
        for (const [cxOff, cyOff] of [
          [-2.5, -4],
          [5.5, -2.5],
        ]) {
          drawIsoCylinder(ctx, sx + cxOff * z, centerY + cyOff * z, 4.2 * z, 2.1 * z, 7 * z, '#94a3b8', '#e2e8f0', '#64748b');
          drawIsoCylinder(ctx, sx + cxOff * z, centerY + (cyOff - 6.5) * z, 3.1 * z, 1.5 * z, 7.5 * z, '#1e293b', '#f1f5f9', '#94a3b8');
          drawChimneySmoke(ctx, sx + cxOff * z, centerY + (cyOff - 14.5) * z, z, timeSec, t.x * 0.25 + cxOff, 1.2);
        }
      } else {
        // Oil/Gas Powerhouse + Silver Tank Farm & Stack
        drawBuildingShadow(ctx, sx - 2.5 * z, centerY - 3 * z, 15 * z, 7.5 * z, 10 * z, nightFactor);
        drawIsoBox(ctx, sx - 2.5 * z, centerY - 3 * z, 15 * z, 7.5 * z, 10 * z, '#64748b', '#e2e8f0', '#94a3b8');
        drawIsoWindowGrid(ctx, sx - 2.5 * z, centerY - 3 * z, 15 * z, 7.5 * z, 10 * z, 2, 3, z, {
          litWin,
          nightFactor,
          seed: bSeed,
        });
        drawIsoCylinder(ctx, sx + 7 * z, centerY + 1 * z, 3.2 * z, 1.6 * z, 7.5 * z, '#f1f5f9', '#cbd5e1', '#64748b');
        drawIsoBox(ctx, sx - 6.5 * z, centerY - 4 * z, 3.8 * z, 1.9 * z, 15 * z, '#dc2626', '#94a3b8', '#475569');
        drawChimneySmoke(ctx, sx - 6.5 * z, centerY - 18 * z, z, timeSec, t.y * 0.2, smokeStrength);
      }
    } else {
      // Era 4-5 Clean Fusion / Solar-Thermal / Arc Plants (bright steel, alabaster & glass — no dark blank blocks!)
      if (pStyle === 0) {
        drawBuildingShadow(ctx, sx, centerY - 4 * z, 21 * z, 10.5 * z, 12 * z, nightFactor);
        drawIsoBox(ctx, sx, centerY - 4 * z, 21 * z, 10.5 * z, 7.5 * z, '#cbd5e1', '#f1f5f9', '#94a3b8', '#38bdf8');
        drawIsoWindowGrid(ctx, sx, centerY - 4 * z, 21 * z, 10.5 * z, 7.5 * z, 2, 4, z, {
          litWin,
          nightFactor,
          seed: bSeed,
          dayGlassL: '#7dd3fc',
          dayGlassR: '#0284c7',
        });
        drawIsoDome(ctx, sx - 1.5 * z, centerY - 4 * z, 16 * z, 8 * z, 7.5 * z, 6.2 * z, '#bae6fd', '#0284c7', '#fde047');
      } else if (pStyle === 1) {
        // Solar-Thermal Heliostat Field + White Receiver Tower
        drawDiamond(ctx, sx - 5 * z, sy + h * 0.28, 12 * z, 6 * z, '#0284c7', '#e2e8f0', 0.8);
        drawDiamond(ctx, sx + 5 * z, sy + h * 0.36, 12 * z, 6 * z, '#1d4ed8', '#e2e8f0', 0.8);
        drawIsoCylinder(ctx, sx, centerY - 2 * z, 3.0 * z, 1.5 * z, 15 * z, '#fef08a', '#f8fafc', '#cbd5e1');
        ctx.fillStyle = '#fef08a';
        ctx.beginPath();
        ctx.arc(sx, centerY - 17.5 * z, 2.4 * z + Math.sin(timeSec * 5) * 0.5 * z, 0, Math.PI * 2);
        ctx.fill();
      } else {
        drawBuildingShadow(ctx, sx, centerY - 4 * z, 20 * z, 10 * z, 11 * z, nightFactor);
        drawIsoBox(ctx, sx - 3 * z, centerY - 3 * z, 14 * z, 7 * z, 8 * z, '#94a3b8', '#e2e8f0', '#64748b', '#38bdf8');
        drawIsoWindowGrid(ctx, sx - 3 * z, centerY - 3 * z, 14 * z, 7 * z, 8 * z, 2, 3, z, {
          litWin,
          nightFactor,
          seed: bSeed,
          dayGlassL: '#7dd3fc',
          dayGlassR: '#0284c7',
        });
        drawIsoCylinder(ctx, sx + 5.5 * z, centerY - 1 * z, 3.4 * z, 1.7 * z, 12 * z, '#e0f2fe', '#7dd3fc', '#0284c7');
        ctx.fillStyle = era >= 5 ? 'rgba(192, 132, 252, 0.65)' : 'rgba(56, 189, 248, 0.65)';
        ctx.beginPath();
        ctx.arc(sx + 5.5 * z, centerY - 13.5 * z, 3.2 * z + Math.sin(timeSec * 6) * 0.6 * z, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    return;
  }

  if (st === 'pedestrian_street') {
    const plazaCol = era >= 3 ? '#e2e8f0' : '#d6b48a';
    const trimCol = era >= 4 ? '#38bdf8' : '#b45309';
    drawDiamond(ctx, sx, sy + h * 0.08, w * 0.84, h * 0.84, plazaCol, '#cbd5e1', 0.9);
    drawDiamond(ctx, sx, sy + h * 0.24, w * 0.52, h * 0.52, trimCol, '#fef3c7', 0.7);
    // Café umbrella & flower planters
    drawMiniTree(ctx, sx - 7.5 * z, centerY - 0.5 * z, 1.8, z, 'Spring', t.variant);
    drawMiniTree(ctx, sx + 7.5 * z, centerY + 1.5 * z, 1.8, z, 'Spring', t.variant + 1);
    ctx.fillStyle = '#0f172a';
    ctx.fillRect(sx + 2.5 * z, centerY - 4 * z, 0.9 * z, 3.8 * z);
    ctx.fillStyle = (t.x + t.y) % 2 === 0 ? '#f43f5e' : '#0ea5e9';
    ctx.beginPath();
    ctx.arc(sx + 3 * z, centerY - 4.4 * z, 2.8 * z, Math.PI, 0);
    ctx.fill();
    // Strolling pedestrian micro-dot
    const walk = Math.sin(timeSec * 2.2 + t.x + t.y) * 3.5 * z;
    ctx.fillStyle = civColor;
    ctx.fillRect(sx - 1 * z + walk, centerY + 1.5 * z, 1.6 * z, 2.5 * z);
    // Warm overhead café string lights at dusk/night
    if (nightFactor > 0.25) {
      ctx.strokeStyle = 'rgba(253, 224, 71, 0.78)';
      ctx.lineWidth = Math.max(0.8, 1.0 * z);
      ctx.beginPath();
      ctx.moveTo(sx - 6 * z, centerY - 4 * z);
      ctx.quadraticCurveTo(sx, centerY - 2 * z, sx + 6 * z, centerY - 4 * z);
      ctx.stroke();
      ctx.fillStyle = '#fef08a';
      ctx.fillRect(sx - 3 * z, centerY - 3.6 * z, 1.4 * z, 1.4 * z);
      ctx.fillRect(sx + 2 * z, centerY - 3.6 * z, 1.4 * z, 1.4 * z);
    }
    if (t.hasSubwayStation) {
      drawSidewalkSubwayEntrance(ctx, sx, sy, w, h, z, 0.34, 0.26, nightFactor);
    }
    if (t.waterPipe) {
      drawRoadWaterConduit(ctx, state, t, sx, sy, w, h, z, nightFactor);
    }
    return;
  }

  if (st === 'quay') {
    drawDiamond(ctx, sx, sy + h * 0.04, w * 0.92, h * 0.92, '#cbd5e1', '#64748b', 1.1);
    drawDiamond(ctx, sx, sy + h * 0.18, w * 0.64, h * 0.64, '#94a3b8', '#f1f5f9', 0.8);
    // Cast-iron shoreline bollards & warm harbor bollard light
    for (const [bx, by] of [
      [-6.5, 0],
      [6.5, 0],
      [0, -3.5],
      [0, 3.8],
    ]) {
      ctx.fillStyle = '#334155';
      ctx.fillRect(sx + bx * z - 0.8 * z, centerY + by * z - 2.6 * z, 1.6 * z, 2.6 * z);
      if (nightFactor > 0.2) {
        ctx.fillStyle = '#fde047';
        ctx.fillRect(sx + bx * z - 0.6 * z, centerY + by * z - 3.2 * z, 1.2 * z, 1.2 * z);
      }
    }
    return;
  }

  if (st === 'transit_depot') {
    const tdStyle = archStyle % 3;
    drawParcelPad(ctx, sx, sy, w, h, 'rgba(203, 213, 225, 0.62)', '#64748b', 0.84);
    const roofC = tdStyle === 1 ? '#dc2626' : tdStyle === 2 ? '#15803d' : '#0284c7';
    drawBuildingShadow(ctx, sx, centerY - 4 * z, 21 * z, 10.5 * z, 10.9 * z, nightFactor);
    drawIsoBox(ctx, sx, centerY - 4 * z, 21 * z, 10.5 * z, 8.5 * z, roofC, '#e2e8f0', '#94a3b8', '#475569');
    drawIsoWindowGrid(ctx, sx, centerY - 4 * z, 21 * z, 10.5 * z, 8.5 * z, 1, 4, z, {
      litWin,
      nightFactor,
      seed: bSeed,
      botPadFrac: 0.48,
    });
    drawIsoArchRow(ctx, sx, centerY - 4 * z, 21 * z, 10.5 * z, 0, 3.2 * z, 3, z, 'left', '#0f172a', '#fde047');
    drawIsoBox(ctx, sx, centerY - 12.5 * z, 15 * z, 7.5 * z, 2.4 * z, '#fde047', roofC, '#1e293b');
    drawRoofDetails(ctx, sx, centerY - 12.5 * z, 15 * z, 7.5 * z, 2.4 * z, z, 'hvac', nightFactor);
    return;
  }

  if (st === 'metro_station') {
    const msStyle = archStyle % 3;
    drawParcelPad(ctx, sx, sy, w, h, 'rgba(203, 213, 225, 0.6)', '#64748b', 0.82);
    drawBuildingShadow(ctx, sx, centerY - 2.5 * z, 17 * z, 8.5 * z, 6.2 * z, nightFactor);
    if (msStyle === 1) {
      drawIsoBox(ctx, sx, centerY - 2.5 * z, 17 * z, 8.5 * z, 6.2 * z, '#14b8a6', '#e2e8f0', '#64748b', '#0f766e');
      drawIsoArchRow(ctx, sx, centerY - 2.5 * z, 17 * z, 8.5 * z, 0, 3.8 * z, 2, z, 'both', '#0f172a', '#5eead4');
      drawPyramidRoof(ctx, sx, centerY - 2.5 * z, 17 * z, 8.5 * z, 6.2 * z, 3.2 * z, '#2dd4bf', '#0f766e');
    } else {
      drawIsoBox(ctx, sx, centerY - 2.5 * z, 17 * z, 8.5 * z, 6.2 * z, msStyle === 2 ? '#e2e8f0' : '#38bdf8', '#e0f2fe', '#0284c7', '#475569');
      drawIsoWindowGrid(ctx, sx, centerY - 2.5 * z, 17 * z, 8.5 * z, 6.2 * z, 1, 3, z, {
        litWin,
        nightFactor,
        seed: bSeed,
      });
      drawIsoArchRow(ctx, sx, centerY - 2.5 * z, 17 * z, 8.5 * z, 0, 2.8 * z, 1, z, 'right', '#0f172a');
    }
    ctx.fillStyle = '#0f172a';
    ctx.fillRect(sx + 6.5 * z, centerY - 12 * z, 2.2 * z, 10 * z);
    ctx.fillStyle = '#22d3ee';
    ctx.beginPath();
    ctx.arc(sx + 7.6 * z, centerY - 13 * z, 3.2 * z, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#0f172a';
    ctx.font = `800 ${Math.max(7, Math.round(5.4 * z))}px Inter, sans-serif`;
    ctx.textAlign = 'center';
    ctx.fillText('M', sx + 7.6 * z, centerY - 11.2 * z);
    return;
  }

  if (st === 'train_station') {
    const tsStyle = archStyle % 3;
    drawParcelPad(ctx, sx, sy, w, h, 'rgba(203, 213, 225, 0.62)', '#64748b', 0.85);
    drawBuildingShadow(ctx, sx - 3 * z, centerY + 1 * z, 22 * z, 6.8 * z, 4.2 * z, nightFactor);
    drawIsoBox(ctx, sx - 3 * z, centerY + 1 * z, 22 * z, 6.8 * z, 4.2 * z, '#cbd5e1', '#94a3b8', '#64748b');
    if (tsStyle === 0) {
      drawBuildingShadow(ctx, sx + 1.5 * z, centerY - 3 * z, 18 * z, 9.2 * z, 10 * z, nightFactor);
      drawIsoBox(ctx, sx + 1.5 * z, centerY - 3 * z, 18 * z, 9.2 * z, 10 * z, '#b91c1c', '#d97706', '#78350f', '#475569');
      drawIsoWindowGrid(ctx, sx + 1.5 * z, centerY - 3 * z, 18 * z, 9.2 * z, 10 * z, 2, 4, z, {
        litWin,
        nightFactor,
        seed: bSeed,
        botPadFrac: 0.25,
      });
      drawIsoArchRow(ctx, sx + 1.5 * z, centerY - 3 * z, 18 * z, 9.2 * z, 0, 3.0 * z, 2, z, 'left', '#1e293b', '#fde68a');
      drawBuildingShadow(ctx, sx + 8.5 * z, centerY - 3.5 * z, 6.2 * z, 3.4 * z, 18 * z, nightFactor);
      drawIsoBox(ctx, sx + 8.5 * z, centerY - 3.5 * z, 6.2 * z, 3.4 * z, 16 * z, '#e2e8f0', '#b91c1c', '#7f1d1d');
      drawPyramidRoof(ctx, sx + 8.5 * z, centerY - 3.5 * z, 6.2 * z, 3.4 * z, 16 * z, 4.2 * z, '#334155', '#0f172a');
      ctx.fillStyle = '#fef08a';
      ctx.beginPath();
      ctx.arc(sx + 8.5 * z, centerY - 15.8 * z, 2.0 * z, 0, Math.PI * 2);
      ctx.fill();
    } else if (tsStyle === 1) {
      // Beaux-Arts Limestone Grand Depot w/ Verdigris Dome
      drawBuildingShadow(ctx, sx + 1.5 * z, centerY - 3 * z, 18 * z, 9.2 * z, 11 * z, nightFactor);
      drawIsoBox(ctx, sx + 1.5 * z, centerY - 3 * z, 18 * z, 9.2 * z, 10 * z, '#94a3b8', '#ede0c8', '#bfa988', '#475569');
      drawIsoArchRow(ctx, sx + 1.5 * z, centerY - 3 * z, 18 * z, 9.2 * z, 0, 4.4 * z, 3, z, 'both', litWin ? '#fde047' : '#6290b8', '#78350f');
      drawIsoDome(ctx, sx + 1.5 * z, centerY - 3 * z, 18 * z, 9.2 * z, 10 * z, 4.8 * z, '#14b8a6', '#0f766e', '#fde047');
    } else {
      // Sleek Glass High-Speed Terminal
      drawBuildingShadow(ctx, sx + 1.5 * z, centerY - 3 * z, 19 * z, 9.5 * z, 9.5 * z, nightFactor);
      drawIsoBox(ctx, sx + 1.5 * z, centerY - 3 * z, 19 * z, 9.5 * z, 9.5 * z, '#e0f2fe', '#7dd3fc', '#0284c7', '#475569');
      drawIsoWindowGrid(ctx, sx + 1.5 * z, centerY - 3 * z, 19 * z, 9.5 * z, 9.5 * z, 2, 4, z, {
        litWin,
        nightFactor,
        seed: bSeed,
        dayGlassL: '#bae6fd',
        dayGlassR: '#0369a1',
      });
      drawRoofDetails(ctx, sx + 1.5 * z, centerY - 3 * z, 19 * z, 9.5 * z, 9.5 * z, z, 'hvac', nightFactor);
    }
    return;
  }

  if (st === 'fire_station') {
    const fsStyle = archStyle % 3;
    drawParcelPad(ctx, sx, sy, w, h, 'rgba(203, 213, 225, 0.58)', '#64748b', 0.82);
    const engineRoof = fsStyle === 2 ? '#e2e8f0' : '#991b1b';
    const engineL = fsStyle === 1 ? '#b85d43' : '#dc2626';
    const engineR = fsStyle === 1 ? '#7f3926' : '#991b1b';
    drawBuildingShadow(ctx, sx - 2 * z, centerY - 3.5 * z, 17 * z, 8.5 * z, 9.2 * z, nightFactor);
    drawIsoBox(ctx, sx - 2 * z, centerY - 3.5 * z, 17 * z, 8.5 * z, 9.2 * z, engineRoof, engineL, engineR, '#f8fafc');
    drawIsoWindowGrid(ctx, sx - 2 * z, centerY - 3.5 * z, 17 * z, 8.5 * z, 9.2 * z, 1, 3, z, {
      litWin,
      nightFactor,
      seed: bSeed,
      botPadFrac: 0.48,
    });
    drawIsoArchRow(ctx, sx - 2 * z, centerY - 3.5 * z, 17 * z, 8.5 * z, 0, 3.2 * z, 2, z, 'left', '#f8fafc', '#1e293b');
    drawBuildingShadow(ctx, sx + 6.5 * z, centerY - 3 * z, 6.5 * z, 3.2 * z, 14 * z, nightFactor);
    drawIsoBox(ctx, sx + 6.5 * z, centerY - 3 * z, 6.5 * z, 3.2 * z, 14 * z, '#f8fafc', engineL, engineR);
    drawIsoWindowGrid(ctx, sx + 6.5 * z, centerY - 3 * z, 6.5 * z, 3.2 * z, 14 * z, 2, 1, z, {
      litWin,
      nightFactor,
      seed: bSeed + 5,
    });
    drawPyramidRoof(ctx, sx + 6.5 * z, centerY - 3 * z, 6.5 * z, 3.2 * z, 14 * z, 3.0 * z, '#cbd5e1', '#475569');
    ctx.fillStyle = Math.floor(timeSec * 4) % 2 === 0 ? '#fde047' : '#ef4444';
    ctx.beginPath();
    ctx.arc(sx + 6.5 * z, centerY - 18.8 * z, 1.7 * z, 0, Math.PI * 2);
    ctx.fill();
    return;
  }

  if (st === 'police_station') {
    const psStyle = archStyle % 3;
    drawParcelPad(ctx, sx, sy, w, h, 'rgba(203, 213, 225, 0.58)', '#64748b', 0.82);
    const bodyL = psStyle === 1 ? '#ede0c8' : '#cbd5e1';
    const bodyR = psStyle === 1 ? '#bfa988' : '#64748b';
    drawBuildingShadow(ctx, sx, centerY - 4 * z, 19 * z, 9.5 * z, 9.5 * z, nightFactor);
    drawIsoBox(ctx, sx, centerY - 4 * z, 19 * z, 9.5 * z, 9.5 * z, '#1e3a8a', bodyL, bodyR, '#475569');
    drawIsoWindowGrid(ctx, sx, centerY - 4 * z, 19 * z, 9.5 * z, 9.5 * z, 2, 4, z, {
      litWin,
      nightFactor,
      seed: bSeed,
      dayGlassL: '#60a5fa',
      dayGlassR: '#1d4ed8',
      botPadFrac: 0.25,
    });
    drawIsoAwningAndLobby(ctx, sx, centerY - 4 * z, 19 * z, 9.5 * z, z, { side: 'right', awningCol: '#1d4ed8' });
    drawRoofDetails(ctx, sx, centerY - 4 * z, 19 * z, 9.5 * z, 9.5 * z, z, psStyle === 2 ? 'penthouse' : 'hvac', nightFactor, '#334155');
    ctx.fillStyle = '#3b82f6';
    ctx.beginPath();
    ctx.arc(sx, centerY - 14.5 * z, 2.1 * z, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#facc15';
    ctx.fillRect(sx - 1.0 * z, centerY - 8 * z, 2.0 * z, 2.4 * z);
    return;
  }

  if (st === 'recycling_center') {
    const rcStyle = archStyle % 3;
    drawParcelPad(ctx, sx, sy, w, h, 'rgba(148, 163, 184, 0.54)', '#22c55e', 0.82);
    if (rcStyle === 0) {
      drawBuildingShadow(ctx, sx - 2 * z, centerY - 3.5 * z, 17 * z, 8.5 * z, 8 * z, nightFactor);
      drawIsoBox(ctx, sx - 2 * z, centerY - 3.5 * z, 17 * z, 8.5 * z, 8 * z, '#15803d', '#e2e8f0', '#94a3b8', '#4ade80');
      drawIsoWindowGrid(ctx, sx - 2 * z, centerY - 3.5 * z, 17 * z, 8.5 * z, 8 * z, 1, 3, z, {
        litWin,
        nightFactor,
        seed: bSeed,
        botPadFrac: 0.45,
      });
      drawIsoArchRow(ctx, sx - 2 * z, centerY - 3.5 * z, 17 * z, 8.5 * z, 0, 2.8 * z, 2, z, 'left', '#1e293b', '#22c55e');
      drawRoofDetails(ctx, sx - 2 * z, centerY - 3.5 * z, 17 * z, 8.5 * z, 8 * z, z, 'industrial', nightFactor, '#166534');
      drawIsoBox(ctx, sx + 6.5 * z, centerY + 0.5 * z, 6.5 * z, 3.2 * z, 4.4 * z, '#38bdf8', '#22c55e', '#16a34a');
    } else if (rcStyle === 1) {
      drawBuildingShadow(ctx, sx - 3 * z, centerY - 3 * z, 14 * z, 7 * z, 7.5 * z, nightFactor);
      drawIsoBox(ctx, sx - 3 * z, centerY - 3 * z, 14 * z, 7 * z, 7.5 * z, '#16a34a', '#cbd5e1', '#64748b');
      drawIsoWindowGrid(ctx, sx - 3 * z, centerY - 3 * z, 14 * z, 7 * z, 7.5 * z, 1, 3, z, {
        litWin,
        nightFactor,
        seed: bSeed,
      });
      drawIsoCylinder(ctx, sx + 5 * z, centerY + 0.5 * z, 2.6 * z, 1.3 * z, 8.5 * z, '#4ade80', '#16a34a', '#14532d');
      drawIsoCylinder(ctx, sx + 8.5 * z, centerY + 2 * z, 2.4 * z, 1.2 * z, 7 * z, '#38bdf8', '#0284c7', '#1e3a8a');
    } else {
      drawBuildingShadow(ctx, sx, centerY - 4 * z, 19 * z, 9.5 * z, 8.5 * z, nightFactor);
      drawIsoBox(ctx, sx, centerY - 4 * z, 19 * z, 9.5 * z, 8.5 * z, '#22c55e', '#f1f5f9', '#94a3b8');
      drawIsoWindowGrid(ctx, sx, centerY - 4 * z, 19 * z, 9.5 * z, 8.5 * z, 2, 4, z, {
        litWin,
        nightFactor,
        seed: bSeed,
      });
      drawRoofDetails(ctx, sx, centerY - 4 * z, 19 * z, 9.5 * z, 8.5 * z, z, 'hvac', nightFactor, '#166534');
    }
    return;
  }

  if (st === 'school') {
    const scStyle = archStyle % 3;
    drawParcelPad(ctx, sx, sy, w, h, 'rgba(203, 213, 225, 0.54)', '#64748b', 0.82);
    if (scStyle === 0) {
      drawGableHouse(ctx, sx - 2 * z, centerY - 1 * z, 15 * z, 7.5 * z, 7 * z, 4.2 * z, '#7f1d1d', '#450a0a', '#b91c1c', '#991b1b', {
        litWin,
        snowCap: isWinter,
      });
      drawBuildingShadow(ctx, sx + 5 * z, centerY - 4 * z, 5 * z, 2.5 * z, 12.5 * z, nightFactor);
      drawIsoBox(ctx, sx + 5 * z, centerY - 4 * z, 5 * z, 2.5 * z, 12.5 * z, '#facc15', '#f8fafc', '#cbd5e1');
      drawIsoWindowGrid(ctx, sx + 5 * z, centerY - 4 * z, 5 * z, 2.5 * z, 12.5 * z, 2, 1, z, {
        litWin,
        nightFactor,
        seed: bSeed,
      });
      drawPyramidRoof(ctx, sx + 5 * z, centerY - 4 * z, 5 * z, 2.5 * z, 12.5 * z, 3.2 * z, '#b91c1c', '#7f1d1d');
    } else if (scStyle === 1) {
      // Buff-Brick L-Wing School w/ Playground Courtyard
      drawBuildingShadow(ctx, sx - 3.5 * z, centerY - 2 * z, 13 * z, 6.5 * z, 7.5 * z, nightFactor);
      drawIsoBox(ctx, sx - 3.5 * z, centerY - 2 * z, 13 * z, 6.5 * z, 7.5 * z, '#94a3b8', '#ede0c8', '#bfa988');
      drawIsoWindowGrid(ctx, sx - 3.5 * z, centerY - 2 * z, 13 * z, 6.5 * z, 7.5 * z, 2, 3, z, {
        litWin,
        nightFactor,
        seed: bSeed,
      });
      drawIsoBox(ctx, sx + 4.5 * z, centerY + 1 * z, 10 * z, 5 * z, 6.2 * z, '#b45309', '#ede0c8', '#bfa988');
      drawIsoWindowGrid(ctx, sx + 4.5 * z, centerY + 1 * z, 10 * z, 5 * z, 6.2 * z, 2, 2, z, {
        litWin,
        nightFactor,
        seed: bSeed + 7,
      });
      drawMiniTree(ctx, sx - 0.5 * z, centerY + 3.5 * z, 2.1, z, state.season, 0);
    } else {
      // Modern Brick & Glass Campus School
      drawBuildingShadow(ctx, sx, centerY - 3 * z, 18 * z, 9 * z, 8 * z, nightFactor);
      drawIsoBox(ctx, sx, centerY - 3 * z, 18 * z, 9 * z, 8 * z, '#cbd5e1', '#b85d43', '#7f3926', '#475569');
      drawIsoWindowGrid(ctx, sx, centerY - 3 * z, 18 * z, 9 * z, 8 * z, 2, 4, z, {
        litWin,
        nightFactor,
        seed: bSeed,
        botPadFrac: 0.25,
      });
      drawIsoAwningAndLobby(ctx, sx, centerY - 3 * z, 18 * z, 9 * z, z, { side: 'right', awningCol: '#f59e0b' });
      drawRoofDetails(ctx, sx, centerY - 3 * z, 18 * z, 9 * z, 8 * z, z, 'hvac', nightFactor);
    }
    return;
  }

  if (st === 'university') {
    const uStyle = archStyle % 3;
    drawParcelPad(ctx, sx, sy, w, h, 'rgba(203, 213, 225, 0.62)', '#64748b', 0.86);
    if (uStyle === 0) {
      drawBuildingShadow(ctx, sx - 4 * z, centerY - 4 * z, 14 * z, 7 * z, 9.5 * z, nightFactor);
      drawIsoBox(ctx, sx - 4 * z, centerY - 4 * z, 14 * z, 7 * z, 9.5 * z, '#0284c7', '#f8fafc', '#cbd5e1', '#475569');
      drawIsoWindowGrid(ctx, sx - 4 * z, centerY - 4 * z, 14 * z, 7 * z, 9.5 * z, 2, 3, z, {
        litWin,
        nightFactor,
        seed: bSeed,
      });
      drawBuildingShadow(ctx, sx + 5 * z, centerY - 1 * z, 11 * z, 5.5 * z, 7.5 * z, nightFactor);
      drawIsoBox(ctx, sx + 5 * z, centerY - 1 * z, 11 * z, 5.5 * z, 7.5 * z, '#b45309', '#ede0c8', '#c7b593');
      drawIsoWindowGrid(ctx, sx + 5 * z, centerY - 1 * z, 11 * z, 5.5 * z, 7.5 * z, 2, 3, z, {
        litWin,
        nightFactor,
        seed: bSeed + 19,
      });
      drawIsoBox(ctx, sx - 4 * z, centerY - 13.5 * z, 5.5 * z, 2.8 * z, 7 * z, '#fde047', '#f8fafc', '#94a3b8');
      drawIsoWindowGrid(ctx, sx - 4 * z, centerY - 13.5 * z, 5.5 * z, 2.8 * z, 7 * z, 1, 1, z, {
        litWin: true,
        nightFactor: 0.7,
        seed: bSeed + 31,
      });
      drawPyramidRoof(ctx, sx - 4 * z, centerY - 13.5 * z, 5.5 * z, 2.8 * z, 7 * z, 4.2 * z, '#38bdf8', '#0369a1');
      drawMiniTree(ctx, sx + 1.5 * z, centerY + 3.5 * z, 2.3, z, state.season, 1);
    } else if (uStyle === 1) {
      // Neoclassical Rotunda Library Hall
      drawBuildingShadow(ctx, sx, centerY - 4.5 * z, 21 * z, 10.5 * z, 10 * z, nightFactor);
      drawIsoBox(ctx, sx, centerY - 4.5 * z, 21 * z, 10.5 * z, 9.5 * z, '#94a3b8', '#ede0c8', '#bfa988', '#78350f');
      drawIsoWindowGrid(ctx, sx, centerY - 4.5 * z, 21 * z, 10.5 * z, 9.5 * z, 2, 4, z, {
        litWin,
        nightFactor,
        seed: bSeed,
        botPadFrac: 0.28,
      });
      drawIsoArchRow(ctx, sx, centerY - 4.5 * z, 21 * z, 10.5 * z, 0, 2.8 * z, 3, z, 'right', '#1e293b', '#facc15');
      drawIsoDome(ctx, sx, centerY - 4.5 * z, 21 * z, 10.5 * z, 9.5 * z, 5.4 * z, '#14b8a6', '#0f766e', '#fde047');
    } else {
      // Modern Glass & Sandstone Research Lab
      drawBuildingShadow(ctx, sx, centerY - 4 * z, 20 * z, 10 * z, 11 * z, nightFactor);
      drawIsoBox(ctx, sx, centerY - 4 * z, 20 * z, 10 * z, 11 * z, '#cbd5e1', '#8ab4d8', '#3b6a94', '#475569');
      drawIsoWindowGrid(ctx, sx, centerY - 4 * z, 20 * z, 10 * z, 11 * z, 3, 4, z, {
        litWin,
        nightFactor,
        seed: bSeed,
        spandrelCol: 'rgba(15, 23, 42, 0.25)',
      });
      drawIsoAwningAndLobby(ctx, sx, centerY - 4 * z, 20 * z, 10 * z, z, { side: 'both', awningCol: '#0284c7' });
      drawRoofDetails(ctx, sx, centerY - 4 * z, 20 * z, 10 * z, 11 * z, z, 'hvac', nightFactor);
      drawMiniTree(ctx, sx - 8.5 * z, centerY + 1.5 * z, 2.2, z, state.season, 2);
    }
    return;
  }

  if (st === 'office_tower') {
    drawParcelPad(ctx, sx, sy, w, h, 'rgba(203, 213, 225, 0.68)', '#475569', 0.88);
    const hgt = (19 + era * 2.8 + (t.level - 1) * 3.2) * z;
    const skybridgeCol = litWin ? 'rgba(253, 224, 71, 0.82)' : '#6290b8';
    if (archStyle === 0) {
      // Diagrid Cyan-Glass Pyramid Crown Tower
      drawBuildingShadow(ctx, sx, centerY - 4.5 * z, 17 * z, 8.5 * z, hgt, nightFactor);
      drawIsoBox(ctx, sx, centerY - 4.5 * z, 17 * z, 8.5 * z, hgt, '#475569', '#5b8fb8', '#1e3a5f', '#475569');
      drawIsoWindowGrid(ctx, sx, centerY - 4.5 * z, 17 * z, 8.5 * z, hgt, 9, 4, z, {
        litWin,
        nightFactor,
        seed: bSeed,
        dayGlassL: '#7dd3fc',
        dayGlassR: '#0284c7',
        spandrelCol: 'rgba(15, 23, 42, 0.32)',
        botPadFrac: 0.16,
      });
      drawIsoAwningAndLobby(ctx, sx, centerY - 4.5 * z, 17 * z, 8.5 * z, z, { side: 'both', awningCol: '#0284c7' });
      drawPyramidRoof(ctx, sx, centerY - 4.5 * z, 17 * z, 8.5 * z, hgt, 6.2 * z, '#bae6fd', '#0284c7');
    } else if (archStyle === 1) {
      // Cantilevered Tech HQ with Sky Gardens
      drawBuildingShadow(ctx, sx - 2 * z, centerY - 3 * z, 15 * z, 7.5 * z, hgt * 0.45, nightFactor);
      drawIsoBox(ctx, sx - 2 * z, centerY - 3 * z, 15 * z, 7.5 * z, hgt * 0.45, '#15803d', '#e2e8f0', '#94a3b8');
      drawIsoWindowGrid(ctx, sx - 2 * z, centerY - 3 * z, 15 * z, 7.5 * z, hgt * 0.45, 4, 4, z, {
        litWin,
        nightFactor,
        seed: bSeed,
        spandrelCol: 'rgba(15, 23, 42, 0.25)',
        botPadFrac: 0.22,
      });
      drawIsoAwningAndLobby(ctx, sx - 2 * z, centerY - 3 * z, 15 * z, 7.5 * z, z, { side: 'both', awningCol: '#0f766e' });
      drawBuildingShadow(ctx, sx + 2 * z, centerY - 3 * z - hgt * 0.45, 16 * z, 8 * z, hgt * 0.5, nightFactor);
      drawIsoBox(ctx, sx + 2 * z, centerY - 3 * z - hgt * 0.45, 16 * z, 8 * z, hgt * 0.5, '#38bdf8', '#f8fafc', '#64748b', '#475569');
      drawIsoWindowGrid(ctx, sx + 2 * z, centerY - 3 * z - hgt * 0.45, 16 * z, 8 * z, hgt * 0.5, 5, 4, z, {
        litWin,
        nightFactor,
        seed: bSeed + 29,
        dayGlassL: '#8ab4d8',
        dayGlassR: '#3b6a94',
        spandrelCol: 'rgba(15, 23, 42, 0.25)',
      });
      drawRoofDetails(ctx, sx + 2 * z, centerY - 3 * z - hgt * 0.45, 16 * z, 8 * z, hgt * 0.5, z, 'hvac', nightFactor);
      drawMiniTree(ctx, sx - 6 * z, centerY - hgt * 0.48, 2.1, z, 'Spring', 0);
    } else if (archStyle === 2) {
      // Twin-Spire Corporate Skybridge Complex
      drawBuildingShadow(ctx, sx - 4.8 * z, centerY - 3.5 * z, 9.2 * z, 4.6 * z, hgt, nightFactor);
      drawBuildingShadow(ctx, sx + 4.8 * z, centerY - 1.5 * z, 9.2 * z, 4.6 * z, hgt * 0.88, nightFactor);
      drawIsoBox(ctx, sx - 4.8 * z, centerY - 3.5 * z, 9.2 * z, 4.6 * z, hgt, '#334155', '#8ab4d8', '#345878');
      drawIsoWindowGrid(ctx, sx - 4.8 * z, centerY - 3.5 * z, 9.2 * z, 4.6 * z, hgt, 8, 3, z, {
        litWin,
        nightFactor,
        seed: bSeed,
        spandrelCol: 'rgba(15, 23, 42, 0.28)',
        botPadFrac: 0.16,
      });
      drawIsoAwningAndLobby(ctx, sx - 4.8 * z, centerY - 3.5 * z, 9.2 * z, 4.6 * z, z, { side: 'both', awningCol: '#1d4ed8' });
      drawPyramidRoof(ctx, sx - 4.8 * z, centerY - 3.5 * z, 9.2 * z, 4.6 * z, hgt, 5.2 * z, '#38bdf8', '#1e3a8a');
      drawIsoBox(ctx, sx + 4.8 * z, centerY - 1.5 * z, 9.2 * z, 4.6 * z, hgt * 0.88, '#475569', '#a5c8e4', '#1e3a5f');
      drawIsoWindowGrid(ctx, sx + 4.8 * z, centerY - 1.5 * z, 9.2 * z, 4.6 * z, hgt * 0.88, 7, 3, z, {
        litWin,
        nightFactor,
        seed: bSeed + 37,
        spandrelCol: 'rgba(15, 23, 42, 0.28)',
        botPadFrac: 0.16,
      });
      drawIsoAwningAndLobby(ctx, sx + 4.8 * z, centerY - 1.5 * z, 9.2 * z, 4.6 * z, z, { side: 'both', awningCol: '#1d4ed8' });
      drawRoofDetails(ctx, sx + 4.8 * z, centerY - 1.5 * z, 9.2 * z, 4.6 * z, hgt * 0.88, z, 'hvac', nightFactor);
      drawIsoBox(ctx, sx, centerY - 2.5 * z - hgt * 0.6, 8 * z, 3 * z, 2.6 * z, '#f8fafc', skybridgeCol, '#64748b');
    } else if (archStyle === 3) {
      // Solar-Louvered Sustainable Alabaster Slab
      drawBuildingShadow(ctx, sx, centerY - 4 * z, 17.5 * z, 8.8 * z, hgt * 0.92, nightFactor);
      drawIsoBox(ctx, sx, centerY - 4 * z, 17.5 * z, 8.8 * z, hgt * 0.92, '#475569', '#f1f5f9', '#cbd5e1', '#475569');
      drawIsoWindowGrid(ctx, sx, centerY - 4 * z, 17.5 * z, 8.8 * z, hgt * 0.92, 8, 5, z, {
        litWin,
        nightFactor,
        seed: bSeed,
        dayGlassL: '#8ab4d8',
        dayGlassR: '#3b6a94',
        spandrelCol: 'rgba(15, 23, 42, 0.25)',
        botPadFrac: 0.16,
      });
      drawIsoAwningAndLobby(ctx, sx, centerY - 4 * z, 17.5 * z, 8.8 * z, z, { side: roadFacing.preferredSide, awningCol: '#334155' });
      drawRoofDetails(ctx, sx, centerY - 4 * z, 17.5 * z, 8.8 * z, hgt * 0.92, z, 'hvac', nightFactor);
      drawBuildingTechAndSignage(ctx, sx, centerY - 4 * z, 17.5 * z, 8.8 * z, hgt * 0.92, z, era, nightFactor, timeSec, {
        solarRoof: true,
        seed: bSeed,
      });
    } else if (archStyle === 4) {
      // Stepped Obsidian & Champagne Gold Tower
      drawBuildingShadow(ctx, sx, centerY - 4.5 * z, 18 * z, 9 * z, hgt * 0.96, nightFactor);
      drawIsoBox(ctx, sx, centerY - 4.5 * z, 18 * z, 9 * z, hgt * 0.55, '#fbbf24', '#1e293b', '#0f172a', '#475569');
      drawIsoWindowGrid(ctx, sx, centerY - 4.5 * z, 18 * z, 9 * z, hgt * 0.55, 5, 4, z, {
        litWin,
        nightFactor,
        seed: bSeed,
        dayGlassL: '#fbbf24',
        dayGlassR: '#b45309',
        spandrelCol: 'rgba(15, 23, 42, 0.35)',
        botPadFrac: 0.22,
      });
      drawIsoAwningAndLobby(ctx, sx, centerY - 4.5 * z, 18 * z, 9 * z, z, { side: 'both', awningCol: '#d97706' });
      drawIsoBox(ctx, sx, centerY - 4.5 * z - hgt * 0.55, 12.5 * z, 6.2 * z, hgt * 0.5, '#fde047', '#334155', '#0f172a');
      drawIsoWindowGrid(ctx, sx, centerY - 4.5 * z - hgt * 0.55, 12.5 * z, 6.2 * z, hgt * 0.5, 5, 3, z, {
        litWin,
        nightFactor,
        seed: bSeed + 47,
        dayGlassL: '#fde047',
        dayGlassR: '#a16207',
      });
      drawRoofDetails(ctx, sx, centerY - 4.5 * z - hgt * 0.55, 12.5 * z, 6.2 * z, hgt * 0.5, z, 'penthouse', nightFactor);
    } else {
      // Neo-Futurist Illuminated Ring Crown Tower
      drawBuildingShadow(ctx, sx, centerY - 4 * z, 16 * z, 8 * z, hgt * 0.86, nightFactor);
      drawIsoBox(ctx, sx, centerY - 4 * z, 16 * z, 8 * z, hgt * 0.86, '#38bdf8', '#cbd5e1', '#475569', civColor);
      drawIsoWindowGrid(ctx, sx, centerY - 4 * z, 16 * z, 8 * z, hgt * 0.86, 7, 4, z, {
        litWin,
        nightFactor,
        seed: bSeed,
        dayGlassL: '#93c5fd',
        dayGlassR: '#1e3a8a',
        spandrelCol: 'rgba(15, 23, 42, 0.28)',
        botPadFrac: 0.16,
      });
      drawIsoAwningAndLobby(ctx, sx, centerY - 4 * z, 16 * z, 8 * z, z, { side: 'both', awningCol: '#0284c7' });
      drawRoofDetails(ctx, sx, centerY - 4 * z, 16 * z, 8 * z, hgt * 0.86, z, 'hvac', nightFactor);
      ctx.strokeStyle = '#38bdf8';
      ctx.lineWidth = 1.6 * z;
      ctx.beginPath();
      ctx.ellipse(sx, centerY - hgt * 0.92 - 3 * z, 7 * z, 3.5 * z, 0, 0, Math.PI * 2);
      ctx.stroke();
    }
    return;
  }

  if (st === 'airdock') {
    const aStyle = archStyle % 3;
    drawParcelPad(ctx, sx, sy, w, h, 'rgba(56, 189, 248, 0.22)', '#0284c7', 0.86);
    if (aStyle === 0) {
      // Steel & Glass Concourse Terminal + Cylindrical Control Spire
      drawBuildingShadow(ctx, sx - 2 * z, centerY - 4.5 * z, 18 * z, 9 * z, 8 * z, nightFactor);
      drawIsoBox(ctx, sx - 2 * z, centerY - 4.5 * z, 18 * z, 9 * z, 8 * z, '#94a3b8', '#f1f5f9', '#64748b', '#0284c7');
      drawIsoWindowGrid(ctx, sx - 2 * z, centerY - 4.5 * z, 18 * z, 9 * z, 8 * z, 2, 4, z, {
        litWin,
        nightFactor,
        seed: bSeed,
        dayGlassL: '#7dd3fc',
        dayGlassR: '#0284c7',
        topPadFrac: 0.2,
        botPadFrac: 0.3,
      });
      drawIsoArchRow(ctx, sx - 2 * z, centerY - 4.5 * z, 18 * z, 9 * z, 0, 2.8 * z, 3, z, 'right', litWin ? '#fde68a' : '#0f172a');
      drawIsoAwningAndLobby(ctx, sx - 2 * z, centerY - 4.5 * z, 18 * z, 9 * z, z, { side: 'left', awningCol: '#0284c7' });
      drawIsoCylinder(ctx, sx - 7.5 * z, centerY - 1.5 * z, 2.8 * z, 1.4 * z, 17 * z, '#38bdf8', '#e2e8f0', '#64748b');
    } else if (aStyle === 1) {
      // Classical Limestone Skyport Rotunda + Copper Dome
      drawBuildingShadow(ctx, sx, centerY - 4.5 * z, 19 * z, 9.5 * z, 7.5 * z, nightFactor);
      drawIsoBox(ctx, sx, centerY - 4.5 * z, 19 * z, 9.5 * z, 7.5 * z, '#cbd5e1', '#f8fafc', '#94a3b8', civColor);
      drawIsoArchRow(ctx, sx, centerY - 4.5 * z, 19 * z, 9.5 * z, 0, 3.2 * z, 3, z, 'both', litWin ? '#fde68a' : '#1e293b');
      drawIsoDome(ctx, sx, centerY - 4.5 * z, 19 * z, 9.5 * z, 7.5 * z, 6.2 * z, '#0d9488', '#115e59', '#facc15');
    } else {
      // Futuristic Titanium Skyport Apron + Dual Pylons & Holo-Ring
      drawBuildingShadow(ctx, sx - 1 * z, centerY - 4 * z, 17 * z, 8.5 * z, 9.5 * z, nightFactor);
      drawIsoBox(ctx, sx - 1 * z, centerY - 4 * z, 17 * z, 8.5 * z, 9.5 * z, '#64748b', '#e2e8f0', '#475569', '#38bdf8');
      drawIsoWindowGrid(ctx, sx - 1 * z, centerY - 4 * z, 17 * z, 8.5 * z, 9.5 * z, 2, 4, z, {
        litWin,
        nightFactor,
        seed: bSeed,
        dayGlassL: '#a5f3fc',
        dayGlassR: '#0284c7',
      });
      drawIsoCylinder(ctx, sx - 8 * z, centerY - 1 * z, 2.4 * z, 1.2 * z, 16 * z, '#c084fc', '#cbd5e1', '#64748b');
      drawIsoCylinder(ctx, sx + 8 * z, centerY - 1 * z, 2.4 * z, 1.2 * z, 14 * z, '#38bdf8', '#cbd5e1', '#64748b');
    }
    ctx.strokeStyle = era >= 5 ? '#c084fc' : '#38bdf8';
    ctx.lineWidth = 1.4 * z;
    ctx.beginPath();
    ctx.ellipse(sx + 4.5 * z, centerY - 1.5 * z, 5.5 * z, 2.8 * z, 0, 0, Math.PI * 2);
    ctx.stroke();
    return;
  }

  if (st === 'mayors_manor') {
    // Regal Georgian Crimson-Brick & Ivory-Quoin Governor's Mansion w/ Slate Mansard Roof, Twin Chimneys & Forecourt Fountain
    drawParcelPad(ctx, sx, sy, w, h, 'rgba(22, 163, 74, 0.42)', '#1e293b', 0.9);
    const mh = 9.5 * z;
    drawBuildingShadow(ctx, sx, centerY - 4 * z, 18.5 * z, 9.2 * z, mh + 4.5 * z, nightFactor);
    drawGableHouse(ctx, sx, centerY - 3.2 * z, 18 * z, 9 * z, mh, 4.8 * z, '#1e293b', '#0f172a', '#b91c1c', '#7f1d1d', {
      litWin: true,
      chimney: true,
      doorColor: '#f8fafc',
      snowCap: isWinter,
    });
    drawFacadeCoursesAndQuoins(ctx, sx, centerY - 3.2 * z, 18 * z, 9 * z, mh, z, { bands: 2, quoins: true });
    // Second symmetrical brick chimney + golden rooftop cupola + forecourt fountain
    drawIsoBox(ctx, sx + 5.2 * z, centerY - 12.5 * z, 2.6 * z, 1.3 * z, 4.2 * z, '#cbd5e1', '#991b1b', '#7f1d1d');
    drawPyramidRoof(ctx, sx, centerY - 16.5 * z, 5.8 * z, 2.9 * z, 0, 4.2 * z, '#eab308', '#a16207');
    drawFountain(ctx, sx + 4.8 * z, centerY + 3.2 * z, z * 0.72, timeSec, nightFactor);
    drawMiniTree(ctx, sx - 9.2 * z, centerY + 1.5 * z, 2.2, z, state.season, 1);
  } else if (st === 'grand_central') {
    // Beaux-Arts Sandstone Headhouse + Verdigris-Copper Arched Barrel-Vault Train Shed + Illuminated Gold Station Clock
    drawParcelPad(ctx, sx, sy, w, h, 'rgba(203, 213, 225, 0.68)', '#0d9488', 0.88);
    const gh = 11.5 * z;
    drawBuildingShadow(ctx, sx, centerY - 5 * z, 23 * z, 11.5 * z, gh + 6 * z, nightFactor);
    drawIsoBox(ctx, sx, centerY - 5 * z, 23 * z, 11.5 * z, gh, '#0f766e', '#ede0c8', '#bfa988', '#14b8a6');
    drawFacadeCoursesAndQuoins(ctx, sx, centerY - 5 * z, 23 * z, 11.5 * z, gh, z, { bands: 2, quoins: true });
    drawIsoArchRow(ctx, sx, centerY - 5 * z, 23 * z, 11.5 * z, 0, 5.4 * z, 3, z, 'both', litWin ? '#fde68a' : '#38bdf8', '#94a3b8');
    drawIsoAwningAndLobby(ctx, sx, centerY - 5 * z, 23 * z, 11.5 * z, z, { side: roadFacing.preferredSide, awningCol: '#0d9488' });
    // Arched Copper & Skylight Barrel-Vaulted Train Shed Roof (distinct from round domes!)
    ctx.fillStyle = '#0d9488';
    ctx.strokeStyle = '#99f6e4';
    ctx.lineWidth = Math.max(1.0, 1.3 * z);
    ctx.beginPath();
    ctx.ellipse(sx, centerY - 5 * z - gh, 10.5 * z, 5.6 * z, 0, Math.PI, 0);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    // Illuminated Tiffany Gold Station Clock + Hands
    ctx.fillStyle = '#fef08a';
    ctx.strokeStyle = '#b45309';
    ctx.lineWidth = 1.1 * z;
    ctx.beginPath();
    ctx.arc(sx + 2.8 * z, centerY - gh - 2.2 * z, 2.7 * z, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  } else if (st === 'stock_exchange') {
    // Stepped Black-Obsidian & Champagne-Gold Bullion Tower + White Marble Pediment Portico + Stock Ticker + Charging Bull
    drawParcelPad(ctx, sx, sy, w, h, 'rgba(203, 213, 225, 0.72)', '#eab308', 0.9);
    const eh = 23 * z;
    drawBuildingShadow(ctx, sx, centerY - 5 * z, 21 * z, 10.5 * z, eh, nightFactor);
    drawIsoBox(ctx, sx, centerY - 5 * z, 21 * z, 10.5 * z, eh * 0.38, '#ca8a04', '#ffffff', '#cbd5e1', '#eab308');
    drawIsoArchRow(ctx, sx, centerY - 5 * z, 21 * z, 10.5 * z, 0, 4.2 * z, 4, z, 'both', '#0f172a', '#eab308');
    // Glowing Emerald/Amber Stock Ticker Ribbon around mezzanine
    ctx.strokeStyle = Math.floor(timeSec * 3) % 2 === 0 ? '#4ade80' : '#fbbf24';
    ctx.lineWidth = Math.max(1.2, 1.6 * z);
    ctx.beginPath();
    ctx.moveTo(sx - 10 * z, centerY - 5 * z - eh * 0.28);
    ctx.lineTo(sx, centerY - eh * 0.28);
    ctx.lineTo(sx + 10 * z, centerY - 5 * z - eh * 0.28);
    ctx.stroke();
    drawIsoBox(ctx, sx, centerY - 5 * z - eh * 0.38, 13.5 * z, 6.8 * z, eh * 0.62, '#fde047', '#0f172a', '#020617', '#eab308');
    drawIsoWindowGrid(ctx, sx, centerY - 5 * z - eh * 0.38, 13.5 * z, 6.8 * z, eh * 0.62, 5, 3, z, {
      litWin: true,
      nightFactor: Math.max(0.45, nightFactor),
      seed: bSeed,
      dayGlassL: '#fde047',
      dayGlassR: '#b45309',
    });
    drawPyramidRoof(ctx, sx, centerY - 5 * z - eh * 0.38, 13.5 * z, 6.8 * z, eh * 0.62, 5.6 * z, '#fde047', '#b45309');
    // Golden Charging Bull Statue on forecourt plinth
    ctx.fillStyle = '#fbbf24';
    ctx.beginPath();
    ctx.ellipse(sx + 5.5 * z, centerY + 3.2 * z, 2.4 * z, 1.3 * z, -0.15, 0, Math.PI * 2);
    ctx.fill();
  } else if (st === 'spaceport') {
    // Scorched Launch Pad + Crimson Umbilical Gantry + White/Black Orbital Starship + LOX Spheres + Deep-Space Dish
    drawParcelPad(ctx, sx, sy, w, h, 'rgba(30, 41, 59, 0.72)', '#38bdf8', 0.9);
    drawBuildingShadow(ctx, sx - 5 * z, centerY - 3 * z, 12 * z, 6 * z, 8.5 * z, nightFactor);
    drawIsoBox(ctx, sx - 5 * z, centerY - 3 * z, 12 * z, 6 * z, 8 * z, '#38bdf8', '#f1f5f9', '#64748b', '#c084fc');
    // Deep-Space Radar Dish + Twin Spherical LOX Tanks
    ctx.fillStyle = '#f8fafc';
    ctx.strokeStyle = '#94a3b8';
    ctx.lineWidth = 0.9 * z;
    ctx.beginPath();
    ctx.arc(sx - 5 * z, centerY - 13 * z, 3.2 * z, Math.PI * 0.85, Math.PI * 1.95);
    ctx.fill();
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(sx - 8.5 * z, centerY + 2 * z, 2.2 * z, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    // Launch gantry + reusable white/black orbital starship + cryo vapor plume
    ctx.strokeStyle = '#ef4444';
    ctx.lineWidth = Math.max(1.1, 1.4 * z);
    ctx.beginPath();
    ctx.moveTo(sx + 2.2 * z, centerY + 1 * z);
    ctx.lineTo(sx + 2.2 * z, centerY - 28 * z);
    ctx.moveTo(sx + 2.2 * z, centerY - 16 * z);
    ctx.lineTo(sx + 6.5 * z, centerY - 16 * z);
    ctx.moveTo(sx + 2.2 * z, centerY - 24 * z);
    ctx.lineTo(sx + 6.5 * z, centerY - 24 * z);
    ctx.stroke();
    drawIsoCylinder(ctx, sx + 6.5 * z, centerY + 1 * z, 3.2 * z, 1.6 * z, 25 * z, '#f8fafc', '#ffffff', '#1e293b');
    drawPyramidRoof(ctx, sx + 6.5 * z, centerY - 0.6 * z, 6.4 * z, 3.2 * z, 25 * z, 7.0 * z, '#38bdf8', '#0f172a');
    const vap = (timeSec * 1.1) % 1;
    ctx.fillStyle = `rgba(241, 245, 249, ${(0.55 * (1 - vap)).toFixed(2)})`;
    ctx.beginPath();
    ctx.arc(sx + (8 + vap * 4) * z, centerY - (2 + vap * 4) * z, (1.8 + vap * 2) * z, 0, Math.PI * 2);
    ctx.fill();
  }

  // Golden Heritage Crest on Historic-Preserved 1x1 Structures
  if (t.historic && z >= 0.62) {
    ctx.fillStyle = 'rgba(15, 23, 42, 0.85)';
    ctx.strokeStyle = '#fbbf24';
    ctx.lineWidth = 1.1;
    ctx.beginPath();
    ctx.arc(sx + 8.5 * z, centerY + 4.2 * z, 3.2 * z, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#fde047';
    ctx.beginPath();
    ctx.arc(sx + 8.5 * z, centerY + 4.2 * z, 1.5 * z, 0, Math.PI * 2);
    ctx.fill();
  }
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

function forecastLine(state: WorldState, civ: Civilization, st: StructureType, x: number, y: number): ServiceLoadLine | null {
  const key = `${st}|${x}|${y}|${civ.id}|${state.totalTicks}|${state.renderDirtyVersion}`;
  if (key === forecastKey) return forecastMemo;
  forecastKey = key;
  const f = forecastServiceStation(state, civ, st, x, y);
  forecastMemo = f ? { text: forecastText(f), color: strengthColor(f.ratio) } : null;
  return forecastMemo;
}

function liveLoadLine(l: StationLoad): ServiceLoadLine {
  const pct = Math.round(l.ratio * 100);
  return { text: `Serving ≈${fmtResidents(l.load)} / cap ${fmtResidents(l.capacity)} → ${pct}%`, color: strengthColor(l.ratio) };
}

function drawOverlayTint(
  ctx: CanvasRenderingContext2D,
  state: WorldState,
  t: Tile,
  sx: number,
  sy: number,
  w: number,
  h: number,
  overlay: OverlayMode
): void {
  if (overlay === 'none') return;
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
  } else if (overlay === 'resources' && t.resourceNode !== 'none') {
    fill =
      t.resourceNode === 'gold_ore'
        ? 'rgba(250, 204, 21, 0.65)'
        : t.resourceNode === 'stone'
          ? 'rgba(203, 213, 225, 0.55)'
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
    else if (t.structure === 'hospital' || t.structure === 'granary') fill = 'rgba(52, 211, 153, 0.65)';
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
    t.structure === 'apartment' || t.structure === 'emporium' || t.structure === 'office_tower'
      ? isMultiTile(t)
        ? -44 * z
        : -32 * z
      : t.structure === 'factory' ||
          t.structure === 'airdock' ||
          t.structure === 'bank' ||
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
  activeTool: ToolId,
  overlayOnly = false
): void {
  if (t.zone === 'none') return;
  const meta = ZONE_META[t.zone];
  const emptyLot = t.structure === 'none' || t.structure === 'ruins';
  // In 3D mode, built buildings must never be covered by 2D zoning diamonds or 3x3 parcel gridlines.
  if (overlayOnly && !emptyLot) return;
  // AD5: in 3D, empty zoned lots are real geometry (buildEmptyLot); the translucent pad + parcel lines read as
  // brown "cracked ground" decals over the grass, so the full pad is only drawn while zoning (overlay or zone tool
  // active). Otherwise only the signals the 3D lot cannot show remain: the orange "no road nearby" outline and the
  // density pips (PR #3 review F3).
  const signalsOnly = overlayOnly && overlay !== 'zoning' && !activeTool.startsWith('zone_');
  const showFull = overlayOnly ? emptyLot : (emptyLot || overlay === 'zoning' || activeTool.startsWith('zone_'));
  const hw = w * 0.44;
  const hh = h * 0.44;

  let needsRoadWarning = false;
  if (emptyLot && !t.roadConnected) {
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
  } else if (showFull) {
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

    if (emptyLot || overlay === 'zoning') drawZonePips(ctx, t, sx, sy, h, z, needsRoadWarning ? '#f97316' : meta.solid);
  } else {
    ctx.strokeStyle = meta.stroke;
    ctx.globalAlpha = 0.25;
    ctx.lineWidth = Math.max(0.8, 1.0 * z);
    ctx.stroke();
  }
  ctx.restore();
}

function drawUnitCombatHud(
  ctx: CanvasRenderingContext2D,
  u: UnitAgent,
  cx: number,
  topY: number,
  z: number
): void {
  if (z < 0.42) return;
  const rank = getUnitVeterancyRank(u.xp ?? 0);
  if (u.hp < u.maxHp || u.isInvasionLeader) {
    const bw = (u.isInvasionLeader ? 18 : 13) * z;
    const bh = (u.isInvasionLeader ? 3.0 : 2.4) * z;
    const pct = clamp(u.hp / Math.max(1, u.maxHp), 0, 1);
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
    const starY = u.hp < u.maxHp ? topY - 4.8 * z : topY - 1.8 * z;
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
    const supY = topY - (u.hp < u.maxHp || rank >= 1 ? 8.2 * z : 4.2 * z);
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

function getUnitScreenHeading(
  u: UnitAgent,
  elev: number,
  screen: { x: number; y: number },
  cam: CameraState,
  vw: number,
  vh: number
): { hx: number; hy: number } {
  const dx = u.tx - u.x;
  const dy = u.ty - u.y;
  if (Math.hypot(dx, dy) > 0.01) {
    const target = tileToScreenElevated(u.tx - 0.5, u.ty - 0.5, elev, cam, vw, vh);
    const sx = target.x - screen.x;
    const sy = target.y - screen.y;
    const len = Math.hypot(sx, sy);
    if (len > 0.01) {
      return { hx: sx / len, hy: sy / len };
    }
  }
  return { hx: 0.894, hy: 0.447 };
}

function drawVesselVWake(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  hx: number,
  hy: number,
  z: number,
  timeSec: number,
  scale = 1
): void {
  const px = -hy;
  const py = hx * 0.55;
  const sternX = cx - hx * 6.5 * z * scale;
  const sternY = cy - hy * 4.5 * z * scale;
  ctx.save();
  ctx.lineCap = 'round';
  for (let i = 0; i < 3; i++) {
    const phase = ((timeSec * 1.4 + i * 0.33) % 1);
    const dist = (3 + phase * 11) * z * scale;
    const spread = (3.5 + phase * 7.5) * z * scale;
    const alpha = Math.max(0.08, 0.55 * (1 - phase));
    const ax = sternX - hx * dist;
    const ay = sternY - hy * dist * 0.72;
    ctx.strokeStyle = `rgba(224, 242, 254, ${alpha.toFixed(2)})`;
    ctx.lineWidth = Math.max(0.8, (1.8 - phase * 0.8) * z);
    ctx.beginPath();
    ctx.moveTo(ax + px * spread, ay + py * spread);
    ctx.lineTo(sternX - hx * (dist * 0.35), sternY - hy * (dist * 0.25));
    ctx.lineTo(ax - px * spread, ay - py * spread);
    ctx.stroke();
  }
  ctx.restore();
}

function drawUnitAgent(
  ctx: CanvasRenderingContext2D,
  state: WorldState,
  u: UnitAgent,
  cam: CameraState,
  vw: number,
  vh: number,
  timeSec: number,
  isSelected = false,
  nightFactor = 0
): void {
  const uEra = unitStyleEra(u.era, u.id);
  const tx = clamp(Math.floor(u.x), 0, MAP_SIZE - 1);
  const ty = clamp(Math.floor(u.y), 0, MAP_SIZE - 1);
  const tile = state.tiles[ty][tx];
  const elev = tile?.elevation ?? 0;
  const screen = tileToScreenElevated(u.x - 0.5, u.y - 0.5, elev, cam, vw, vh);
  const z = cam.zoom * 0.78;
  const cx = screen.x;
  const garrisoned = isUnitGarrisoned(state.tiles, u);
  const battlementLift = garrisoned
    ? tile?.structure === 'citadel'
      ? 15 * z
      : tile?.structure === 'watchtower'
        ? 14 * z
        : tile?.structure === 'sea_fort'
          ? 12 * z
          : 9 * z
    : 0;
  const cy = screen.y + (TILE_H * cam.zoom) / 2 - battlementLift;
  const civ = state.getCiv(u.civId);
  const civColor = u.isRaider ? '#dc2626' : (civ?.color ?? '#f8fafc');
  const civAccent = civ?.accentColor ?? '#fef08a';
  const bob = Math.abs(Math.sin(u.animPhase)) * 2.2 * z;

  if (isSelected) {
    const selR =
      u.role === 'warship' ||
      u.role === 'airship' ||
      u.role === 'siege' ||
      u.role === 'cargo_ship' ||
      u.role === 'ferry'
        ? 12 * z
        : 7.8 * z;
    ctx.save();
    ctx.strokeStyle = '#4ade80';
    ctx.lineWidth = Math.max(1.4, 1.9 * z);
    ctx.beginPath();
    ctx.ellipse(cx, cy + 1.6 * z, selR, selR * 0.48, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.fillStyle = 'rgba(74, 222, 128, 0.16)';
    ctx.fill();
    ctx.restore();
  }

  if (u.role === 'train') {
    const { hx, hy } = getUnitScreenHeading(u, elev, screen, cam, vw, vh);
    const carGap = 8.4 * z;
    const isModern = uEra >= 4;
    for (let car = 2; car >= 0; car--) {
      const carX = cx - hx * car * carGap;
      const carY = cy - hy * car * carGap;
      ctx.fillStyle = 'rgba(0, 0, 0, 0.28)';
      ctx.beginPath();
      ctx.ellipse(carX, carY + 1.2 * z, 5.4 * z, 2.3 * z, 0, 0, Math.PI * 2);
      ctx.fill();
      if (isModern) {
        drawIsoBox(ctx, carX, carY, 10.5 * z, 5 * z, car === 0 ? 5.2 * z : 4.8 * z, '#f8fafc', civColor, '#1e293b', '#e2e8f0');
        ctx.fillStyle = '#38bdf8';
        ctx.fillRect(carX - 3.2 * z, carY - 3.9 * z, 6.4 * z, 1.3 * z);
      } else if (car === 0) {
        drawIsoBox(ctx, carX, carY, 10.8 * z, 5 * z, 5.4 * z, '#475569', '#1e293b', '#0f172a', '#f59e0b');
        ctx.fillStyle = '#334155';
        ctx.fillRect(carX + 1.2 * z, carY - 7.8 * z, 1.8 * z, 2.8 * z);
        const puffShift = ((timeSec * 3.5 + u.id) % 1) * 4.5 * z;
        ctx.fillStyle = 'rgba(241, 245, 249, 0.72)';
        ctx.beginPath();
        ctx.arc(carX + 2.1 * z, carY - 8.6 * z - puffShift, (1.4 + puffShift * 0.15) * z, 0, Math.PI * 2);
        ctx.fill();
      } else {
        drawIsoBox(ctx, carX, carY, 9.8 * z, 4.8 * z, 4.6 * z, '#e11d48', '#be123c', '#881337', '#fef3c7');
        ctx.fillStyle = '#fef08a';
        ctx.fillRect(carX - 2.8 * z, carY - 3.4 * z, 5.6 * z, 1.2 * z);
      }
      if (car === 0) {
        ctx.fillStyle = '#fef08a';
        ctx.beginPath();
        ctx.arc(carX + hx * 4.6 * z, carY + hy * 4.6 * z - 2.2 * z, 1.5 * z, 0, Math.PI * 2);
        ctx.fill();
        if (activeEmissiveQueue && nightFactor > 0.15) {
          activeEmissiveQueue.push({
            kind: 'vehicle',
            x: carX,
            y: carY - 2.0 * z,
            hx,
            hy,
            z,
            scale: 1.25,
          });
        }
      } else if (car === 2 && activeEmissiveQueue && nightFactor > 0.15) {
        activeEmissiveQueue.push({
          kind: 'beacon',
          x: carX - hx * 4.2 * z,
          y: carY - hy * 4.2 * z - 2.0 * z,
          color: '#ef4444',
          z: z * 0.85,
        });
      }
    }
    return;
  }

  if (u.role === 'bus') {
    const { hx, hy } = getUnitScreenHeading(u, elev, screen, cam, vw, vh);
    const driveBob = Math.sin(u.animPhase * 2) * 0.8 * z;
    ctx.fillStyle = 'rgba(0,0,0,0.28)';
    ctx.beginPath();
    ctx.ellipse(cx, cy + 1.5 * z, 8 * z, 3.2 * z, 0, 0, Math.PI * 2);
    ctx.fill();
    drawIsoBox(ctx, cx, cy - driveBob, 14 * z, 6.5 * z, 6.2 * z, '#e0f2fe', '#0284c7', civColor, '#fde047');
    ctx.fillStyle = '#fef08a';
    for (const wx of [-4, -1.2, 1.6, 4.2]) {
      ctx.fillRect(cx + wx * z, cy - 4.6 * z - driveBob, 1.8 * z, 1.8 * z);
    }
    if (activeEmissiveQueue && nightFactor > 0.15) {
      activeEmissiveQueue.push({
        kind: 'vehicle',
        x: cx,
        y: cy - 2.1 * z - driveBob,
        hx,
        hy,
        z,
        scale: 1.05,
      });
    }
    return;
  }

  if (u.role === 'fire_engine') {
    const { hx, hy } = getUnitScreenHeading(u, elev, screen, cam, vw, vh);
    const driveBob = Math.sin(u.animPhase * 2.5) * 0.8 * z;
    drawIsoBox(ctx, cx, cy - driveBob, 13 * z, 6 * z, 5.8 * z, '#fca5a5', '#ef4444', '#b91c1c', '#f8fafc');
    ctx.fillStyle = '#e2e8f0';
    ctx.fillRect(cx - 4.5 * z, cy - 6.8 * z - driveBob, 8.5 * z, 1.2 * z);
    ctx.fillStyle = Math.floor(timeSec * 8 + u.id) % 2 === 0 ? '#fde047' : '#38bdf8';
    ctx.beginPath();
    ctx.arc(cx + 1.5 * z, cy - 7.4 * z - driveBob, 1.8 * z, 0, Math.PI * 2);
    ctx.fill();
    if (activeEmissiveQueue && nightFactor > 0.15) {
      activeEmissiveQueue.push({
        kind: 'vehicle',
        x: cx,
        y: cy - 2.0 * z - driveBob,
        hx,
        hy,
        z,
        scale: 1.0,
        emergency: 'fire',
        emergencyPhase: timeSec * 8 + u.id,
      });
    }
    return;
  }

  if (u.role === 'medic_cart') {
    const { hx, hy } = getUnitScreenHeading(u, elev, screen, cam, vw, vh);
    const driveBob = Math.sin(u.animPhase * 2.2) * 0.8 * z;
    drawIsoBox(ctx, cx, cy - driveBob, 11.5 * z, 5.4 * z, 5.4 * z, '#ffffff', '#f1f5f9', '#cbd5e1', '#38bdf8');
    ctx.fillStyle = '#ef4444';
    ctx.fillRect(cx - 2 * z, cy - 4.4 * z - driveBob, 4 * z, 1.2 * z);
    ctx.fillRect(cx - 0.6 * z, cy - 5.8 * z - driveBob, 1.2 * z, 4 * z);
    if (activeEmissiveQueue && nightFactor > 0.15) {
      activeEmissiveQueue.push({
        kind: 'vehicle',
        x: cx,
        y: cy - 1.9 * z - driveBob,
        hx,
        hy,
        z,
        scale: 0.92,
        emergency: 'medic',
        emergencyPhase: timeSec * 8 + u.id,
      });
    }
    return;
  }

  if (u.role === 'sanitation_truck') {
    const { hx, hy } = getUnitScreenHeading(u, elev, screen, cam, vw, vh);
    const driveBob = Math.sin(u.animPhase * 2) * 0.8 * z;
    drawIsoBox(ctx, cx, cy - driveBob, 12.5 * z, 5.8 * z, 5.8 * z, '#86efac', '#16a34a', '#15803d', '#fde047');
    ctx.fillStyle = '#cbd5e1';
    ctx.fillRect(cx + 1.5 * z, cy - 5.2 * z - driveBob, 3.2 * z, 3.2 * z);
    if (activeEmissiveQueue && nightFactor > 0.15) {
      activeEmissiveQueue.push({
        kind: 'vehicle',
        x: cx,
        y: cy - 2.0 * z - driveBob,
        hx,
        hy,
        z,
        scale: 0.95,
      });
    }
    return;
  }

  if (u.role === 'delivery_van') {
    const { hx, hy } = getUnitScreenHeading(u, elev, screen, cam, vw, vh);
    const driveBob = Math.sin(u.animPhase * 2) * 0.8 * z;
    drawIsoBox(ctx, cx, cy - driveBob, 11.5 * z, 5.4 * z, 5.4 * z, '#fef3c7', '#f59e0b', '#d97706', '#ffffff');
    ctx.fillStyle = '#fde047';
    ctx.fillRect(cx - 3.5 * z, cy - 4 * z - driveBob, 5 * z, 1.4 * z);
    if (activeEmissiveQueue && nightFactor > 0.15) {
      activeEmissiveQueue.push({
        kind: 'vehicle',
        x: cx,
        y: cy - 1.9 * z - driveBob,
        hx,
        hy,
        z,
        scale: 0.9,
      });
    }
    return;
  }

  if (u.role === 'ferry') {
    const { hx, hy } = getUnitScreenHeading(u, elev, screen, cam, vw, vh);
    const heave = Math.sin(timeSec * 3.1 + u.id) * 0.75 * z;
    drawVesselVWake(ctx, cx, cy + 1.6 * z, hx, hy, z, timeSec, 0.95);
    // Waterline foam oval
    ctx.fillStyle = 'rgba(224, 242, 254, 0.48)';
    ctx.beginPath();
    ctx.ellipse(cx, cy + 2.0 * z, 11.5 * z, 4.6 * z, 0, 0, Math.PI * 2);
    ctx.fill();
    // Teal/navy lower hull + civ trim
    drawIsoBox(ctx, cx, cy - 0.5 * z + heave, 15.5 * z, 7.6 * z, 3.6 * z, '#0f766e', '#134e4a', '#0f172a', civColor);
    // Upper double-deck passenger cabin
    drawIsoBox(ctx, cx, cy - 3.9 * z + heave, 11.0 * z, 5.4 * z, 3.4 * z, '#ffffff', '#f8fafc', '#cbd5e1', '#0284c7');
    // Illuminated cabin windows & pilothouse
    ctx.fillStyle = nightFactor > 0.2 ? '#fde047' : '#38bdf8';
    ctx.fillRect(cx - 4.2 * z, cy - 5.4 * z + heave, 2.2 * z, 1.3 * z);
    ctx.fillRect(cx - 1.1 * z, cy - 5.4 * z + heave, 2.2 * z, 1.3 * z);
    ctx.fillRect(cx + 2.0 * z, cy - 5.4 * z + heave, 2.2 * z, 1.3 * z);
    // Radar mast & bow light
    ctx.fillStyle = '#334155';
    ctx.fillRect(cx - 0.5 * z, cy - 10.0 * z + heave, 1.0 * z, 3.2 * z);
    ctx.fillStyle = nightFactor > 0.2 ? '#2dd4bf' : '#e2e8f0';
    ctx.beginPath();
    ctx.arc(cx + hx * 6.8 * z, cy + hy * 4.2 * z - 1.5 * z + heave, 1.3 * z, 0, Math.PI * 2);
    ctx.fill();
    if (activeEmissiveQueue && nightFactor > 0.15) {
      activeEmissiveQueue.push({
        kind: 'beacon',
        x: cx,
        y: cy - 10.2 * z + heave,
        color: '#2dd4bf',
        z,
      });
    }
    return;
  }

  if (u.role === 'cargo_ship') {
    const { hx, hy } = getUnitScreenHeading(u, elev, screen, cam, vw, vh);
    const heave = Math.sin(timeSec * 2.2 + u.id) * 0.65 * z;
    drawVesselVWake(ctx, cx, cy + 2.2 * z, hx, hy, z, timeSec, 1.35);
    // Wide harbor wake
    ctx.fillStyle = 'rgba(224, 242, 254, 0.42)';
    ctx.beginPath();
    ctx.ellipse(cx, cy + 2.6 * z, 15.5 * z, 6.2 * z, 0, 0, Math.PI * 2);
    ctx.fill();
    // Dark steel hull & red Plimsoll waterline
    drawIsoBox(ctx, cx, cy + 0.2 * z + heave, 21.0 * z, 10.0 * z, 3.8 * z, '#334155', '#1e293b', '#0f172a', '#dc2626');
    // Colorful stacked container bays
    const boxColors = ['#ef4444', '#38bdf8', '#f59e0b', '#2dd4bf'];
    for (let row = 0; row < 2; row++) {
      for (let col = 0; col < 2; col++) {
        const cCol = boxColors[(u.id + row * 2 + col) % boxColors.length];
        const bx = cx + (row - 0.5) * 4.6 * z - hx * 1.4 * z;
        const by = cy - 2.2 * z - col * 2.0 * z + heave;
        drawIsoBox(ctx, bx, by, 5.0 * z, 2.5 * z, 2.2 * z, cCol, cCol, '#1e293b');
      }
    }
    // Aft white bridge house & civ-colored funnel
    const aftX = cx - hx * 5.0 * z;
    const aftY = cy - hy * 2.8 * z - 2.0 * z + heave;
    drawIsoBox(ctx, aftX, aftY, 6.5 * z, 3.4 * z, 5.2 * z, '#ffffff', '#e2e8f0', '#94a3b8');
    ctx.fillStyle = civColor;
    ctx.fillRect(aftX - 1.4 * z, aftY - 7.8 * z, 2.8 * z, 2.8 * z);
    ctx.fillStyle = '#0f172a';
    ctx.fillRect(aftX - 1.4 * z, aftY - 8.4 * z, 2.8 * z, 0.9 * z);
    if (activeEmissiveQueue && nightFactor > 0.15) {
      activeEmissiveQueue.push({
        kind: 'beacon',
        x: cx + hx * 8.5 * z,
        y: cy + hy * 4.8 * z - 2.2 * z + heave,
        color: '#fef08a',
        z,
      });
      activeEmissiveQueue.push({
        kind: 'beacon',
        x: aftX,
        y: aftY - 8.6 * z,
        color: '#f59e0b',
        z,
      });
    }
    return;
  }

  if (u.role === 'parade_float') {
    const { hx, hy } = getUnitScreenHeading(u, elev, screen, cam, vw, vh);
    const bounce = Math.sin(timeSec * 4.5 + u.id) * 0.9 * z;
    const aspect = civ?.deityAspect ?? state.deityAspect ?? 'sun_architect';
    const crestColor =
      aspect === 'ocean_sovereign'
        ? '#38bdf8'
        : aspect === 'forge_titan'
          ? '#f97316'
          : aspect === 'verdant_shepherd'
            ? '#4ade80'
            : '#fde047';

    // Shadow & gilded ceremonial wagon base
    ctx.fillStyle = 'rgba(15, 23, 42, 0.34)';
    ctx.beginPath();
    ctx.ellipse(cx, cy + 1.8 * z, 9.5 * z, 4.2 * z, 0, 0, Math.PI * 2);
    ctx.fill();
    drawIsoBox(ctx, cx, cy - bounce, 14.5 * z, 7.0 * z, 4.0 * z, '#facc15', civColor, '#991b1b', civAccent);

    // Ornate central Deity shrine canopy + crest
    drawIsoBox(ctx, cx, cy - 4.0 * z - bounce, 7.6 * z, 3.8 * z, 4.2 * z, crestColor, '#fef3c7', '#b45309', '#facc15');
    ctx.fillStyle = crestColor;
    ctx.strokeStyle = '#fef08a';
    ctx.lineWidth = Math.max(0.8, 1.0 * z);
    ctx.beginPath();
    ctx.arc(cx, cy - 10.6 * z - bounce, 2.8 * z, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // 4 Corner pulsing paper lanterns
    for (const [lx, ly] of [
      [-5.2, -3.2],
      [5.2, -3.2],
      [-2.8, -1.2],
      [2.8, -1.2],
    ]) {
      ctx.fillStyle = Math.floor(timeSec * 5 + lx + u.id) % 2 === 0 ? '#fef08a' : '#f43f5e';
      ctx.beginPath();
      ctx.arc(cx + lx * z, cy + ly * z - 3.6 * z - bounce, 1.2 * z, 0, Math.PI * 2);
      ctx.fill();
    }

    // Animated celebratory confetti motes swirling above float
    const confettiCols = ['#fde047', '#f43f5e', '#38bdf8', '#4ade80'];
    for (let c = 0; c < 6; c++) {
      const ph = ((timeSec * 1.8 + c * 0.21 + u.id * 0.13) % 1);
      const mx = cx + Math.sin(timeSec * 5 + c * 1.9) * 6.5 * z - hx * ph * 4 * z;
      const my = cy - (8 + ph * 10) * z - hy * ph * 2 * z;
      ctx.fillStyle = confettiCols[c % confettiCols.length];
      ctx.fillRect(mx - 0.8 * z, my - 0.8 * z, 1.6 * z, 1.6 * z);
    }

    if (activeEmissiveQueue && nightFactor > 0.15) {
      activeEmissiveQueue.push({
        kind: 'beacon',
        x: cx,
        y: cy - 10.6 * z - bounce,
        color: crestColor,
        z,
      });
    }
    return;
  }

  if (u.role === 'airship') {
    const hoverY = cy - 26 * z - Math.sin(timeSec * 3.6 + u.animPhase) * 3 * z;
    ctx.fillStyle = 'rgba(0, 0, 0, 0.3)';
    ctx.beginPath();
    ctx.ellipse(cx, cy + 4 * z, 11 * z, 4.5 * z, 0, 0, Math.PI * 2);
    ctx.fill();

    // Suspended gondola
    ctx.fillStyle = '#475569';
    ctx.fillRect(cx - 5 * z, hoverY + 5 * z, 10 * z, 4 * z);
    // Rigid skyship envelope
    ctx.fillStyle = uEra >= 5 ? '#7c3aed' : '#e2e8f0';
    ctx.beginPath();
    ctx.ellipse(cx, hoverY - 3 * z, 13 * z, 6.5 * z, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = civColor;
    ctx.fillRect(cx - 8 * z, hoverY - 4.5 * z, 16 * z, 3 * z);
    if (uEra >= 5) {
      ctx.strokeStyle = '#fde047';
      ctx.lineWidth = 1.3 * z;
      ctx.beginPath();
      ctx.ellipse(cx, hoverY - 3 * z, 14 * z, 7.2 * z, 0, 0, Math.PI * 2);
      ctx.stroke();
    }
    drawUnitCombatHud(ctx, u, cx, hoverY - 12 * z, z);
    return;
  }

  if (u.role === 'boat') {
    // Era-specific Vessel
    const era = uEra;
    ctx.fillStyle = 'rgba(224, 242, 254, 0.35)';
    ctx.beginPath();
    ctx.ellipse(cx, cy + 2 * z, 11 * z, 4.5 * z, 0, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = era === 4 ? '#475569' : '#78350f';
    ctx.beginPath();
    ctx.moveTo(cx - 10 * z, cy);
    ctx.lineTo(cx, cy - 3 * z);
    ctx.lineTo(cx + 10 * z, cy);
    ctx.lineTo(cx + 6 * z, cy + 4 * z);
    ctx.lineTo(cx - 6 * z, cy + 4 * z);
    ctx.closePath();
    ctx.fill();

    if (era === 2 || era === 3) {
      // Mast + colored sail
      ctx.strokeStyle = '#f8fafc';
      ctx.lineWidth = 1.4 * z;
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.lineTo(cx, cy - 13 * z);
      ctx.stroke();
      ctx.fillStyle = civColor;
      ctx.beginPath();
      ctx.moveTo(cx, cy - 12 * z);
      ctx.lineTo(cx + 8 * z, cy - 6 * z);
      ctx.lineTo(cx, cy - 3 * z);
      ctx.closePath();
      ctx.fill();
    } else if (era === 4) {
      // Cargo containers
      ctx.fillStyle = civColor;
      ctx.fillRect(cx - 5 * z, cy - 5 * z, 9 * z, 4 * z);
    }
    return;
  }

  if (u.role === 'warship') {
    const era = uEra;
    ctx.fillStyle = 'rgba(186, 230, 253, 0.42)';
    ctx.beginPath();
    ctx.ellipse(cx, cy + 2.5 * z, 14 * z, 5.5 * z, 0, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = era >= 4 ? '#334155' : '#5c3317';
    ctx.beginPath();
    ctx.moveTo(cx - 13 * z, cy);
    ctx.lineTo(cx, cy - 4 * z);
    ctx.lineTo(cx + 13 * z, cy);
    ctx.lineTo(cx + 8 * z, cy + 5 * z);
    ctx.lineTo(cx - 8 * z, cy + 5 * z);
    ctx.closePath();
    ctx.fill();

    if (era < 4) {
      ctx.strokeStyle = '#f8fafc';
      ctx.lineWidth = 1.6 * z;
      ctx.beginPath();
      ctx.moveTo(cx - 2 * z, cy);
      ctx.lineTo(cx - 2 * z, cy - 16 * z);
      ctx.moveTo(cx + 4 * z, cy);
      ctx.lineTo(cx + 4 * z, cy - 12 * z);
      ctx.stroke();
      ctx.fillStyle = civColor;
      ctx.fillRect(cx - 2 * z, cy - 15 * z, 6 * z, 6 * z);
      ctx.fillStyle = '#fde047';
      ctx.fillRect(cx + 4 * z, cy - 11 * z, 5 * z, 4 * z);
    } else {
      ctx.fillStyle = '#64748b';
      ctx.fillRect(cx - 5 * z, cy - 7 * z, 10 * z, 6 * z);
      ctx.fillStyle = civColor;
      ctx.fillRect(cx + 3 * z, cy - 5 * z, 7 * z, 2 * z);
    }
    drawUnitCombatHud(ctx, u, cx, cy - 18 * z, z);
    return;
  }

  if (u.role === 'kraken') {
    const sway = Math.sin(timeSec * 5 + u.animPhase) * 3 * z;
    // Foaming abyssal water ring
    ctx.strokeStyle = 'rgba(45, 212, 191, 0.72)';
    ctx.lineWidth = 2 * z;
    ctx.beginPath();
    ctx.ellipse(cx, cy + 2 * z, 16 * z, 7 * z, 0, 0, Math.PI * 2);
    ctx.stroke();

    // 6 Writhing tentacles
    ctx.strokeStyle = '#0f766e';
    ctx.lineWidth = 3 * z;
    for (let i = 0; i < 6; i++) {
      const angle = (i / 6) * Math.PI * 2 + timeSec * 1.1;
      const tx2 = cx + Math.cos(angle) * 14 * z;
      const ty2 = cy - 4 * z + Math.sin(angle) * 6 * z + (i % 2 === 0 ? sway : -sway);
      ctx.beginPath();
      ctx.moveTo(cx, cy - 2 * z);
      ctx.quadraticCurveTo((cx + tx2) / 2, cy - 15 * z, tx2, ty2);
      ctx.stroke();
    }

    // Domed mantle & glowing eyes
    ctx.fillStyle = '#581c87';
    ctx.beginPath();
    ctx.ellipse(cx, cy - 9 * z, 7 * z, 10 * z, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#2dd4bf';
    ctx.fillRect(cx - 3.5 * z, cy - 10 * z, 2.2 * z, 2.2 * z);
    ctx.fillRect(cx + 1.5 * z, cy - 10 * z, 2.2 * z, 2.2 * z);

    const bw = 32 * z;
    ctx.fillStyle = 'rgba(0,0,0,0.75)';
    ctx.fillRect(cx - bw / 2, cy - 24 * z, bw, 4 * z);
    ctx.fillStyle = '#2dd4bf';
    ctx.fillRect(cx - bw / 2, cy - 24 * z, bw * clamp(u.hp / u.maxHp, 0, 1), 4 * z);
    return;
  }

  if (u.role === 'siege') {
    const era = uEra;
    drawIsoBox(
      ctx,
      cx,
      cy + 2 * z,
      14 * z,
      7 * z,
      era >= 4 ? 7 * z : 6 * z,
      era >= 4 ? '#475569' : '#92400e',
      era >= 4 ? '#334155' : '#78350f',
      '#1e293b',
      civColor
    );
    ctx.strokeStyle = era >= 4 ? '#38bdf8' : '#e2e8f0';
    ctx.lineWidth = 2.2 * z;
    ctx.beginPath();
    ctx.moveTo(cx, cy - 3 * z);
    ctx.lineTo(cx + 7 * z, cy - (era >= 4 ? 7 : 11) * z);
    ctx.stroke();
    drawUnitCombatHud(ctx, u, cx, cy - 13 * z, z);
    return;
  }

  if (u.role === 'cavalry') {
    const gallop = Math.abs(Math.sin(u.animPhase * 1.2)) * 2.4 * z;
    const steedCol = uEra >= 4 ? '#0284c7' : uEra === 3 ? '#94a3b8' : '#78350f';
    ctx.fillStyle = 'rgba(0,0,0,0.34)';
    ctx.beginPath();
    ctx.ellipse(cx, cy + 1.5 * z, 6 * z, 2.8 * z, 0, 0, Math.PI * 2);
    ctx.fill();
    // Steed body + head
    ctx.fillStyle = steedCol;
    ctx.fillRect(cx - 5 * z, cy - 6 * z - gallop, 10 * z, 4.5 * z);
    ctx.fillRect(cx + 3.5 * z, cy - 10 * z - gallop, 3 * z, 4 * z);
    // Rider + Lance
    ctx.fillStyle = civColor;
    ctx.fillRect(cx - 2 * z, cy - 12 * z - gallop, 4.5 * z, 6.5 * z);
    ctx.fillStyle = '#fed7aa';
    ctx.beginPath();
    ctx.arc(cx + 0.2 * z, cy - 14 * z - gallop, 2.1 * z, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#fde68a';
    ctx.lineWidth = 1.4 * z;
    ctx.beginPath();
    ctx.moveTo(cx + 2 * z, cy - 7 * z - gallop);
    ctx.lineTo(cx + 9 * z, cy - 14 * z - gallop);
    ctx.stroke();
    drawUnitCombatHud(ctx, u, cx, cy - 18 * z - gallop, z);
    return;
  }

  if (u.role === 'paladin') {
    const gallop = Math.abs(Math.sin(u.animPhase * 1.1)) * 2.1 * z;
    // Golden Valor Aura ring around Paladin Champion
    ctx.strokeStyle = `rgba(250, 204, 21, ${(0.35 + 0.18 * Math.sin(timeSec * 4 + u.id)).toFixed(2)})`;
    ctx.lineWidth = Math.max(1.2, 1.6 * z);
    ctx.beginPath();
    ctx.ellipse(cx, cy + 1.8 * z, 9.8 * z, 4.6 * z, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.fillStyle = 'rgba(0,0,0,0.34)';
    ctx.beginPath();
    ctx.ellipse(cx, cy + 1.5 * z, 6.8 * z, 3.0 * z, 0, 0, Math.PI * 2);
    ctx.fill();
    // Barded White/Silver Charger + Gold Caparison
    ctx.fillStyle = '#f8fafc';
    ctx.fillRect(cx - 5.6 * z, cy - 6.5 * z - gallop, 11.2 * z, 5 * z);
    ctx.fillRect(cx + 4 * z, cy - 10.8 * z - gallop, 3.2 * z, 4.5 * z);
    ctx.fillStyle = civColor;
    ctx.fillRect(cx - 4.5 * z, cy - 5.2 * z - gallop, 7.5 * z, 2.4 * z);
    // Golden Plate Champion + Sun Shield + Radiant Greatsword
    ctx.fillStyle = '#fbbf24';
    ctx.fillRect(cx - 2.4 * z, cy - 13.5 * z - gallop, 5.2 * z, 7.2 * z);
    ctx.fillStyle = '#fef08a';
    ctx.beginPath();
    ctx.arc(cx + 0.2 * z, cy - 15.6 * z - gallop, 2.4 * z, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = civColor;
    ctx.strokeStyle = '#fde047';
    ctx.lineWidth = 1.0 * z;
    ctx.beginPath();
    ctx.arc(cx - 3.2 * z, cy - 9.5 * z - gallop, 2.8 * z, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.strokeStyle = '#fef9c3';
    ctx.lineWidth = 1.8 * z;
    ctx.beginPath();
    ctx.moveTo(cx + 2.8 * z, cy - 8.5 * z - gallop);
    ctx.lineTo(cx + 8.5 * z, cy - 17.5 * z - gallop);
    ctx.stroke();
    drawUnitCombatHud(ctx, u, cx, cy - 20 * z - gallop, z);
    return;
  }

  if (u.role === 'dragon') {
    const flyY = cy - 28 * z - Math.sin(timeSec * 4) * 5 * z;
    // Shadow
    ctx.fillStyle = 'rgba(0,0,0,0.36)';
    ctx.beginPath();
    ctx.ellipse(cx, cy + 3 * z, 13 * z, 6 * z, 0, 0, Math.PI * 2);
    ctx.fill();

    // Flapping crimson wings
    const flap = Math.sin(timeSec * 9) * 10 * z;
    ctx.fillStyle = '#991b1b';
    ctx.beginPath();
    ctx.moveTo(cx, flyY);
    ctx.lineTo(cx - 18 * z, flyY - 12 * z + flap);
    ctx.lineTo(cx - 6 * z, flyY + 4 * z);
    ctx.closePath();
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(cx, flyY);
    ctx.lineTo(cx + 18 * z, flyY - 12 * z + flap);
    ctx.lineTo(cx + 6 * z, flyY + 4 * z);
    ctx.closePath();
    ctx.fill();

    // Dragon body + fiery eye
    ctx.fillStyle = '#dc2626';
    ctx.beginPath();
    ctx.ellipse(cx, flyY, 9 * z, 5 * z, -0.2, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#fde047';
    ctx.fillRect(cx + 4 * z, flyY - 3 * z, 3 * z, 2.5 * z);

    // Boss HP Bar
    const bw = 30 * z;
    ctx.fillStyle = 'rgba(0,0,0,0.75)';
    ctx.fillRect(cx - bw / 2, flyY - 17 * z, bw, 4 * z);
    ctx.fillStyle = '#ef4444';
    ctx.fillRect(cx - bw / 2, flyY - 17 * z, bw * clamp(u.hp / u.maxHp, 0, 1), 4 * z);
    return;
  }

  if (u.role === 'behemoth') {
    const stomp = Math.abs(Math.sin(u.animPhase * 0.7)) * 2 * z;
    drawIsoBox(ctx, cx, cy - stomp, 16 * z, 8 * z, 19 * z, '#a8a29e', '#57534e', '#44403c', '#f97316');
    ctx.fillStyle = '#fbbf24';
    ctx.fillRect(cx - 3 * z, cy - 15 * z - stomp, 2.5 * z, 2.5 * z);
    ctx.fillRect(cx + 1 * z, cy - 15 * z - stomp, 2.5 * z, 2.5 * z);
    const bw = 30 * z;
    ctx.fillStyle = 'rgba(0,0,0,0.75)';
    ctx.fillRect(cx - bw / 2, cy - 26 * z, bw, 4 * z);
    ctx.fillStyle = '#f97316';
    ctx.fillRect(cx - bw / 2, cy - 26 * z, bw * clamp(u.hp / u.maxHp, 0, 1), 4 * z);
    return;
  }

  if (u.role === 'avatar') {
    const hover = Math.sin(timeSec * 3.5) * 4 * z;
    // Golden Halo Ring on ground
    ctx.strokeStyle = 'rgba(253, 224, 71, 0.85)';
    ctx.lineWidth = 2 * z;
    ctx.beginPath();
    ctx.ellipse(cx, cy + 2 * z, 11 * z, 5.5 * z, 0, 0, Math.PI * 2);
    ctx.stroke();

    // Radiant Wings
    ctx.fillStyle = 'rgba(254, 240, 138, 0.85)';
    ctx.beginPath();
    ctx.moveTo(cx, cy - 11 * z + hover);
    ctx.lineTo(cx - 12 * z, cy - 19 * z + hover);
    ctx.lineTo(cx - 5 * z, cy - 7 * z + hover);
    ctx.closePath();
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(cx, cy - 11 * z + hover);
    ctx.lineTo(cx + 12 * z, cy - 19 * z + hover);
    ctx.lineTo(cx + 5 * z, cy - 7 * z + hover);
    ctx.closePath();
    ctx.fill();

    // Tall Radiant Champion Body
    ctx.fillStyle = civColor;
    ctx.fillRect(cx - 3.5 * z, cy - 15 * z + hover, 7 * z, 13 * z);
    ctx.fillStyle = '#fef08a';
    ctx.beginPath();
    ctx.arc(cx, cy - 17 * z + hover, 3.8 * z, 0, Math.PI * 2);
    ctx.fill();
    drawUnitCombatHud(ctx, u, cx, cy - 23 * z + hover, z);
    return;
  }

  if (u.role === 'wildlife') {
    ctx.fillStyle = '#e7e5e4';
    ctx.fillRect(cx - 3 * z, cy - 3 * z - bob, 5 * z, 3 * z);
    ctx.fillStyle = '#a8a29e';
    ctx.fillRect(cx + 1 * z, cy - 5 * z - bob, 2.5 * z, 2.5 * z);
    return;
  }

  // Humanoids: villager, builder, priest, trader, soldier, scholar, archer, ranger, sapper, mage
  ctx.fillStyle = 'rgba(0,0,0,0.32)';
  ctx.beginPath();
  ctx.ellipse(cx, cy + 1 * z, 4.2 * z, 2 * z, 0, 0, Math.PI * 2);
  ctx.fill();

  const bodyW = u.role === 'soldier' || u.role === 'sapper' ? 5.2 * z : 4.4 * z;
  const bodyH = u.role === 'priest' || u.role === 'mage' || u.role === 'scholar' || u.role === 'ranger' ? 8.8 * z : 7.5 * z;
  ctx.fillStyle =
    u.role === 'priest'
      ? '#f8fafc'
      : u.role === 'mage'
        ? '#7e22ce'
        : u.role === 'scholar'
          ? '#0284c7'
          : u.role === 'ranger'
            ? '#15803d'
            : u.role === 'sapper'
              ? '#b45309'
              : civColor;
  ctx.fillRect(cx - bodyW / 2, cy - bodyH - bob, bodyW, bodyH);

  // Head
  ctx.fillStyle =
    u.role === 'sapper'
      ? '#475569'
      : u.role === 'ranger'
        ? '#166534'
        : u.role === 'soldier' && uEra >= 3
          ? '#cbd5e1'
          : '#fed7aa';
  ctx.beginPath();
  ctx.arc(cx, cy - bodyH - 2.4 * z - bob, 2.4 * z, 0, Math.PI * 2);
  ctx.fill();

  if (u.role === 'priest') {
    ctx.strokeStyle = '#fde047';
    ctx.lineWidth = 1.2 * z;
    ctx.beginPath();
    ctx.arc(cx, cy - bodyH - 6.5 * z - bob, 3.2 * z, 0, Math.PI * 2);
    ctx.stroke();
  } else if (u.role === 'soldier') {
    ctx.strokeStyle = '#e2e8f0';
    ctx.lineWidth = 1.4 * z;
    ctx.beginPath();
    ctx.moveTo(cx + 3 * z, cy - 2 * z - bob);
    ctx.lineTo(cx + 3 * z, cy - 14 * z - bob);
    ctx.stroke();
  } else if (u.role === 'archer') {
    ctx.strokeStyle = uEra >= 4 ? '#38bdf8' : '#f59e0b';
    ctx.lineWidth = 1.5 * z;
    ctx.beginPath();
    ctx.arc(cx + 3 * z, cy - 6 * z - bob, 4.2 * z, -Math.PI * 0.45, Math.PI * 0.45);
    ctx.stroke();
  } else if (u.role === 'ranger') {
    // Civ-colored shoulder cloak clasp + tall composite longbow & quiver
    ctx.fillStyle = civColor;
    ctx.fillRect(cx - bodyW * 0.5, cy - bodyH - bob, bodyW, 2.2 * z);
    ctx.strokeStyle = '#fde68a';
    ctx.lineWidth = 1.7 * z;
    ctx.beginPath();
    ctx.arc(cx + 3.4 * z, cy - 6.5 * z - bob, 5.4 * z, -Math.PI * 0.48, Math.PI * 0.48);
    ctx.stroke();
  } else if (u.role === 'sapper') {
    // Civ-colored band + crimson demolition powder keg & glowing fuse spark
    ctx.fillStyle = civColor;
    ctx.fillRect(cx - bodyW * 0.5, cy - bodyH + 1.4 * z - bob, bodyW, 1.8 * z);
    ctx.fillStyle = '#dc2626';
    ctx.fillRect(cx + 2.2 * z, cy - 7.5 * z - bob, 3.8 * z, 4.4 * z);
    ctx.fillStyle = '#fde047';
    ctx.beginPath();
    ctx.arc(cx + 4.1 * z, cy - 8.6 * z - bob, 1.3 * z, 0, Math.PI * 2);
    ctx.fill();
  } else if (u.role === 'mage') {
    ctx.strokeStyle = '#cbd5e1';
    ctx.lineWidth = 1.3 * z;
    ctx.beginPath();
    ctx.moveTo(cx + 3.2 * z, cy - 1 * z - bob);
    ctx.lineTo(cx + 3.2 * z, cy - 14 * z - bob);
    ctx.stroke();
    ctx.fillStyle = '#e879f9';
    ctx.beginPath();
    ctx.arc(cx + 3.2 * z, cy - 14.5 * z - bob, 2 * z, 0, Math.PI * 2);
    ctx.fill();
  } else if (u.role === 'scholar') {
    ctx.fillStyle = '#fde047';
    ctx.fillRect(cx - 2.8 * z, cy - bodyH - 4.8 * z - bob, 5.6 * z, 1.5 * z);
    ctx.fillStyle = '#fef08a';
    ctx.fillRect(cx + 1.5 * z, cy - 6.5 * z - bob, 2.8 * z, 3 * z);
  } else if (u.role === 'builder') {
    ctx.fillStyle = '#fbbf24';
    ctx.fillRect(cx - 2.5 * z, cy - bodyH - 5 * z - bob, 5 * z, 1.8 * z);
    if (tile && tile.buildProgress < 100) {
      const swing = Math.sin(timeSec * 14 + u.id) * 2 * z;
      ctx.strokeStyle = '#e2e8f0';
      ctx.lineWidth = Math.max(1, 1.3 * z);
      ctx.beginPath();
      ctx.moveTo(cx + 2 * z, cy - 5 * z - bob);
      ctx.lineTo(cx + 5 * z, cy - 8 * z - bob + swing);
      ctx.stroke();
    }
  } else {
    if (u.role === 'trader') {
      ctx.fillStyle = '#fbbf24';
      ctx.beginPath();
      ctx.arc(cx + 3.2 * z, cy - 5.2 * z - bob, 1.5 * z, 0, Math.PI * 2);
      ctx.fill();
    }
    if (u.carryType !== 'none') {
      ctx.fillStyle =
        u.carryType === 'food'
          ? '#facc15'
          : u.carryType === 'wood'
            ? '#92400e'
            : u.carryType === 'gold'
              ? '#fde047'
              : '#94a3b8';
      ctx.fillRect(cx - 2.2 * z, cy - bodyH - 8 * z - bob, 4.5 * z, 3.5 * z);
    }
  }

  if (u.role === 'soldier' || u.role === 'archer' || u.role === 'ranger' || u.role === 'sapper' || u.role === 'mage') {
    drawUnitCombatHud(ctx, u, cx, cy - bodyH - 6.5 * z - bob, z);
  }
}

function resolvePreviewStructure(state: WorldState, tool: ToolId, t: Tile): StructureType {
  const chosen = state.getChosenCiv();
  if (tool === 'civ_road') {
    if (t.elevation > 0 && t.structure === 'wall' && t.ownerCivId === chosen.id) return 'gate';
    if (t.structure === 'drawbridge') return 'drawbridge';
    if (t.structure === 'canal' && (chosen.era >= 2 || state.infiniteMana)) return 'drawbridge';
    return t.elevation === 0 ? 'bridge' : 'road';
  }
  if (tool === 'civ_rail') return t.elevation === 0 ? 'rail_bridge' : 'rail_track';
  if (tool === 'civ_train_station') return 'train_station';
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
  if (tool === 'civ_forge') return 'forge';
  if (tool === 'civ_culture') return 'amphitheater';
  if (tool === 'civ_arcane') return 'mage_tower';
  if (tool === 'civ_aqueduct') return 'aqueduct';
  if (tool === 'civ_granary') return 'granary';
  if (tool === 'civ_hospital') return 'hospital';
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
  if (tool === 'civ_university') return 'university';
  if (tool === 'civ_quay') return 'quay';
  if (tool === 'civ_plaza') return 'pedestrian_street';
  if (tool === 'civ_stadium') return 'stadium';
  if (tool === 'civ_opera') return 'opera_house';
  if (tool === 'civ_biodome') return 'botanical_dome';
  if (tool === 'civ_manor') return 'mayors_manor';
  if (tool === 'civ_grand_central') return 'grand_central';
  if (tool === 'civ_exchange') return 'stock_exchange';
  if (tool === 'civ_spaceport') return 'spaceport';
  if (tool === 'civ_industry') {
    return t.terrain === 'hill' || t.terrain === 'scorched' || t.resourceNode === 'stone' || t.resourceNode === 'gold_ore'
      ? 'mine'
      : 'lumber_camp';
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
  if (tool === 'civ_museum') return 'museum';
  if (tool === 'civ_lighthouse') return 'lighthouse';
  if (tool === 'civ_cathedral') return 'cathedral';
  if (tool === 'civ_observation_tower') return 'observation_tower';
  if (tool === 'civ_service_plaza') return 'service_plaza';
  if (tool === 'civ_gas_plant') return 'gas_plant';
  if (tool === 'civ_wind_turbine') return 'wind_turbine';
  if (tool === 'civ_solar_farm') return 'solar_farm';
  if (tool === 'civ_nuclear_plant') return 'nuclear_plant';
  if (tool === 'civ_water_well') return 'water_well';
  if (tool === 'civ_water_pump') return 'water_pump';
  if (tool === 'civ_water_tower') return 'water_tower';
  if (tool === 'civ_water_treatment') return 'water_treatment';
  if (tool === 'civ_sewage_outfall') return 'sewage_outfall';
  if (tool === 'civ_sewage_plant') return 'sewage_plant';
  if (tool === 'civ_landfill') return 'landfill';
  if (tool === 'civ_incinerator') return 'incinerator';
  return 'none';
}

function drawVehicleEmissiveLights(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  hx: number,
  hy: number,
  z: number,
  nightFactor: number,
  scale: number,
  emergency?: 'fire' | 'medic',
  emergencyPhase = 0
): void {
  const ang = Math.atan2(hy, hx);
  const s = z * scale;
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(ang);

  // Forward directional headlight cone (+x)
  const coneLen = 13.5 * s;
  const coneGrad = ctx.createLinearGradient(2.6 * s, 0, coneLen, 0);
  coneGrad.addColorStop(0, `rgba(254, 249, 195, ${Math.min(0.95, 0.78 * nightFactor + 0.14).toFixed(2)})`);
  coneGrad.addColorStop(0.5, `rgba(254, 240, 138, ${(0.34 * nightFactor).toFixed(2)})`);
  coneGrad.addColorStop(1, 'rgba(254, 240, 138, 0)');
  ctx.fillStyle = coneGrad;
  ctx.beginPath();
  ctx.moveTo(2.4 * s, -0.9 * s);
  ctx.lineTo(coneLen, -3.6 * s);
  ctx.lineTo(coneLen, 3.6 * s);
  ctx.lineTo(2.4 * s, 0.9 * s);
  ctx.closePath();
  ctx.fill();

  // Twin bright white headlight bulbs (+x)
  ctx.fillStyle = '#ffffff';
  for (const wy of [-0.7 * s, 0.7 * s]) {
    ctx.beginPath();
    ctx.arc(2.6 * s, wy, Math.max(0.45, 0.72 * s), 0, Math.PI * 2);
    ctx.fill();
  }

  // Twin glowing red taillights (-x)
  for (const wy of [-0.7 * s, 0.7 * s]) {
    ctx.fillStyle = `rgba(239, 68, 68, ${(0.68 * nightFactor).toFixed(2)})`;
    ctx.beginPath();
    ctx.arc(-2.6 * s, wy, Math.max(0.75, 1.65 * s), 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#fecaca';
    ctx.beginPath();
    ctx.arc(-2.5 * s, wy, Math.max(0.35, 0.62 * s), 0, Math.PI * 2);
    ctx.fill();
  }

  if (emergency) {
    const alt = Math.floor(emergencyPhase) % 2 === 0;
    const strobeCol =
      emergency === 'fire'
        ? alt
          ? 'rgba(239, 68, 68, 0.75)'
          : 'rgba(56, 189, 248, 0.75)'
        : alt
          ? 'rgba(56, 189, 248, 0.75)'
          : 'rgba(248, 250, 252, 0.75)';
    ctx.fillStyle = strobeCol;
    ctx.beginPath();
    ctx.arc(0, -3.6 * z, Math.max(1.2, 2.4 * z), 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.restore();
}

function drawPostVeilEmissivePass(
  ctx: CanvasRenderingContext2D,
  state: WorldState,
  cam: CameraState,
  vw: number,
  vh: number,
  nightFactor: number,
  timeSec: number,
  emissives: PostVeilEmissive[]
): void {
  if (nightFactor <= 0.12) return;
  const z = cam.zoom;
  ctx.save();

  for (const item of emissives) {
    if (item.kind === 'lamp') {
      const haloR = (item.doubleArm ? 8.0 : item.cool ? 6.6 : 5.4) * item.z;
      if (haloR > 0.8) {
        drawAtlasGlow(ctx, item.cool ? 'cyan' : 'amber', item.x, item.y + 0.5 * item.z, haloR, 0.36 * nightFactor);
        lightingCompositor.addBloomGlow(item.x, item.poleY, haloR * 1.15, item.cool ? 'cyan' : 'amber', 0.45 * nightFactor);
      }
      ctx.fillStyle = item.cool ? '#e0f2fe' : '#fef9c3';
      if (item.doubleArm) {
        ctx.beginPath();
        ctx.arc(item.x - 1.5 * item.z, item.poleY, Math.max(0.55, 0.9 * item.z), 0, Math.PI * 2);
        ctx.arc(item.x + 1.5 * item.z, item.poleY, Math.max(0.55, 0.9 * item.z), 0, Math.PI * 2);
        ctx.fill();
      } else {
        ctx.beginPath();
        ctx.arc(item.x, item.poleY, Math.max(0.65, 1.35 * item.z), 0, Math.PI * 2);
        ctx.fill();
      }
    } else if (item.kind === 'neon') {
      drawAtlasGlow(ctx, 'cyan', item.x, item.y, Math.max(2, item.w * 1.15), 0.56 * nightFactor);
      lightingCompositor.addBloomGlow(item.x, item.y, Math.max(3, item.w * 1.4), 'magenta', 0.52 * nightFactor);
      ctx.globalAlpha = Math.min(0.95, 0.88 * nightFactor);
      ctx.fillStyle = item.color;
      ctx.fillRect(item.x - item.w * 0.45, item.y - item.h * 0.35, item.w * 0.9, item.h * 0.7);
      ctx.globalAlpha = 1;
    } else if (item.kind === 'beacon') {
      const r = Math.max(1.5, 4.4 * item.z);
      drawAtlasGlow(ctx, 'amber', item.x, item.y, r * 1.25, 0.76 * nightFactor);
      lightingCompositor.addBloomGlow(item.x, item.y, r * 1.6, 'amber', 0.55 * nightFactor);
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.arc(item.x, item.y, Math.max(0.6, 1.1 * item.z), 0, Math.PI * 2);
      ctx.fill();
      ctx.globalAlpha = 1;
    } else if (item.kind === 'vehicle') {
      drawVehicleEmissiveLights(
        ctx,
        item.x,
        item.y,
        item.hx,
        item.hy,
        item.z,
        nightFactor,
        item.scale,
        item.emergency,
        item.emergencyPhase
      );
    }
  }

  // Post-veil emissive headlights & taillights for continuous TransitLine rail & bus vehicles
  if (z >= 0.42 && nightFactor > 0.2) {
    for (let lIdx = 0; lIdx < state.transitLines.length; lIdx++) {
      const line = state.transitLines[lIdx];
      const path = line.path;
      if (!path || path.length < 3) continue;
      if (line.mode !== 'rail' && line.mode !== 'bus') continue;

      const maxSeg = path.length - 1;
      const speed = line.mode === 'rail' ? 2.4 : 1.75;
      const cycle = (((timeSec * speed) / maxSeg + lIdx * 0.37) % 2 + 2) % 2;
      const norm = cycle <= 1 ? cycle : 2 - cycle;
      const forward = cycle <= 1;
      const headFloat = norm * maxSeg;

      const samplePt = (fIdx: number): { x: number; y: number; visible: boolean } => {
        const clamped = Math.max(0, Math.min(maxSeg - 0.001, fIdx));
        const i0 = Math.floor(clamped);
        const frac = clamped - i0;
        const p0 = path[i0];
        const p1 = path[Math.min(maxSeg, i0 + 1)];
        const e0 = state.tiles[p0.y]?.[p0.x]?.elevation ?? 1;
        const e1 = state.tiles[p1.y]?.[p1.x]?.elevation ?? 1;
        const s0 = tileToScreenElevated(p0.x, p0.y, e0, cam, vw, vh);
        const s1 = tileToScreenElevated(p1.x, p1.y, e1, cam, vw, vh);
        const sx = s0.x + (s1.x - s0.x) * frac;
        const sy = s0.y + (s1.y - s0.y) * frac + (TILE_H * z) / 2;
        const visible = sx >= -40 && sx <= vw + 40 && sy >= -40 && sy <= vh + 40;
        return { x: sx, y: sy, visible };
      };

      const headPt = samplePt(headFloat);
      if (headPt.visible) {
        const ahead = samplePt(headFloat + (forward ? 0.25 : -0.25));
        const dx = ahead.x - headPt.x;
        const dy = ahead.y - headPt.y;
        const len = Math.hypot(dx, dy) || 1;
        const hx = dx / len;
        const hy = dy / len;
        if (line.mode === 'rail') {
          drawVehicleEmissiveLights(ctx, headPt.x, headPt.y - 2.0 * z, hx, hy, z, nightFactor, 1.35);
          const tailOffset = (forward ? -1 : 1) * 2 * 0.58;
          const tailPt = samplePt(headFloat + tailOffset);
          if (tailPt.visible) {
            ctx.fillStyle = `rgba(239, 68, 68, ${(0.7 * nightFactor).toFixed(2)})`;
            ctx.beginPath();
            ctx.arc(tailPt.x - hx * 3.8 * z, tailPt.y - hy * 3.8 * z - 2.0 * z, Math.max(0.9, 2.2 * z), 0, Math.PI * 2);
            ctx.fill();
            ctx.fillStyle = '#fecaca';
            ctx.beginPath();
            ctx.arc(tailPt.x - hx * 3.8 * z, tailPt.y - hy * 3.8 * z - 2.0 * z, Math.max(0.4, 0.8 * z), 0, Math.PI * 2);
            ctx.fill();
          }
        } else {
          drawVehicleEmissiveLights(ctx, headPt.x, headPt.y - 1.5 * z, hx, hy, z, nightFactor, 1.1);
        }
      }
    }
  }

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
  const prevQueue = activeEmissiveQueue;
  const prevVirtualLookup = activeVirtualTileLookup;
  const postVeilEmissives: PostVeilEmissive[] = [];
  activeEmissiveQueue = postVeilEmissives;
  activeVirtualTileLookup = interaction.virtualTileLookup;
  try {
  const effectiveDayTime = interaction.photoDayTimeOverride ?? state.dayTime;
  const effectiveSeason = interaction.photoSeasonOverride ?? state.season;
  const snowyWinterNow = isSnowyNow(state);
  const lightingRig = computeLightingRig(effectiveDayTime, effectiveSeason);
  const nightFactor = lightingRig.nightFactor;
  const atlas = getTextureAtlas(ctx);

  activeRenderRot = getCameraRotation(cam);
  const bounds = computeVisibleViewBounds(cam, vw, vh, 5);

  terrainMeshCache.rebuildIfNeeded(state.tiles, state.renderDirtyVersion);
  const oo = interaction.overlayOnly === true && interaction.viewLayer !== 'underground';
  if (!oo) {
    // The 2D renderer draws tiles directly and reads no dirty list, but it must still trim the stream so it never
    // overflows. A later switch to 3D then takes its full path once (docs/reviews/calendar-r2-review.md #3).
    state.trimRenderDirtyTiles();
    buildingStampCache.beginFrame(effectiveSeason);
    lightingCompositor.beginBloom(vw, vh, lightingRig);
  }

  if (interaction.viewLayer === 'underground') {
    renderUndergroundView(
      ctx,
      state,
      cam,
      activeRenderRot,
      bounds,
      vw,
      vh,
      interaction.timeSec,
      interaction.undergroundFilters ?? { water: true, subway: true, tunnels: true }
    );
    const zUg = cam.zoom;
    for (const c of interaction.previewTiles) {
      const pt = state.tiles[c.y]?.[c.x];
      if (!pt) continue;
      const sp = tileToScreenElevated(pt.x, pt.y, pt.elevation, cam, vw, vh);
      drawDiamond(ctx, sp.x, sp.y, TILE_W * zUg, TILE_H * zUg, 'rgba(34, 211, 238, 0.28)', '#38bdf8', 1.4);
    }
    return;
  }

  // Dynamic Sky / SC3K Lighting Rig Backdrop
  if (oo) {
    ctx.clearRect(0, 0, vw, vh);
  } else {
    const sky = ctx.createLinearGradient(0, 0, 0, vh);
    sky.addColorStop(0, lightingRig.skyTop);
    sky.addColorStop(1, lightingRig.skyBot);
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, vw, vh);
  }

  const z = cam.zoom;
  const tileW = TILE_W * z;
  const tileH = TILE_H * z;

  const drawQuadBand = (
    x0: number,
    y0: number,
    x1: number,
    y1: number,
    topOff: number,
    botOff: number,
    col: string
  ): void => {
    ctx.beginPath();
    ctx.moveTo(x0, y0 + topOff);
    ctx.lineTo(x1, y1 + topOff);
    ctx.lineTo(x1, y1 + botOff);
    ctx.lineTo(x0, y0 + botOff);
    ctx.closePath();
    ctx.fillStyle = col;
    ctx.fill();
  };

  const drawCutawayFace = (
    x0: number,
    y0: number,
    x1: number,
    y1: number,
    isSE: boolean,
    t: Tile
  ): void => {
    const totalSkirt = (t.elevation * ELEVATION_PX + 18) * z;
    const isWater = t.elevation === 0 && (t.terrain === 'water' || t.terrain === 'deep_water');
    if (isWater) {
      const waterH = 6.5 * z;
      const siltEnd = 12.0 * z;
      drawQuadBand(x0, y0, x1, y1, 0, waterH, isSE ? '#124c7a' : '#1b6ca8');
      drawQuadBand(x0, y0, x1, y1, waterH, siltEnd, isSE ? '#573f2a' : '#7a5b3e');
      drawQuadBand(x0, y0, x1, y1, siltEnd, totalSkirt, isSE ? '#3b414a' : '#525964');
    } else {
      const topSoil = 2.8 * z;
      const earthBot = Math.max(topSoil + 1.5 * z, totalSkirt - 7.2 * z);
      drawQuadBand(x0, y0, x1, y1, 0, topSoil, isSE ? '#402a18' : '#5c3d24');
      drawQuadBand(x0, y0, x1, y1, topSoil, earthBot, isSE ? '#69381d' : '#8f4f2b');
      drawQuadBand(x0, y0, x1, y1, earthBot, totalSkirt, isSE ? '#3f454f' : '#58606b');
    }
    ctx.strokeStyle = isSE ? 'rgba(8, 13, 23, 0.72)' : 'rgba(8, 13, 23, 0.65)';
    ctx.lineWidth = 0.85;
    ctx.beginPath();
    ctx.moveTo(x0, y0 + totalSkirt);
    ctx.lineTo(x1, y1 + totalSkirt);
    ctx.stroke();
  };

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
  const fixedPreviewDims = getFixedMultiTileDims(samplePreviewSt);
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
    const sr = getStructureServiceRadius(samplePreviewSt, chosen);
    if (sr !== null) {
      const pts = effectivePreviewTiles.length > 0 ? effectivePreviewTiles : [interaction.hoverTile];
      let sumX = 0;
      let sumY = 0;
      for (const p of pts) {
        sumX += p.x;
        sumY += p.y;
      }
      const ht = state.tiles[interaction.hoverTile.y]?.[interaction.hoverTile.x];
      activeServicePreview = {
        centerX: sumX / pts.length,
        centerY: sumY / pts.length,
        baseElev: ht?.elevation ?? 1,
        radius: sr,
        footprintSet: effectivePreviewSet,
        label: TOOL_DEFS[interaction.activeTool].shortLabel,
        load: forecastLine(state, chosen, samplePreviewSt, sumX / pts.length, sumY / pts.length),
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
        const sr = getStructureServiceRadius(svcSt, ownerCiv, selT.level);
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

  // Bucket active units by rotated isometric diagonal sum for clean occlusion behind tall structures
  const unitBuckets = new Map<number, UnitAgent[]>();
  for (const u of state.units) {
    if (u.hp <= 0) continue;
    const { rx: urx, ry: ury } = rotateGridCoord(Math.round(u.x - 0.5), Math.round(u.y - 0.5), activeRenderRot);
    const sum = clamp(urx + ury, 0, 2 * (MAP_SIZE - 1));
    let arr = unitBuckets.get(sum);
    if (!arr) {
      arr = [];
      unitBuckets.set(sum, arr);
    }
    arr.push(u);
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

      const hw = tileW * 0.5;
      const hh = tileH * 0.5;

      // 3D overlay-only mode: lay the tile's overlays on the rendered (lifted) surface, not the flat unlifted one.
      let overlayLiftPx = 0;
      let overlayLifted = false;
      if (oo && interaction.overlayCornerProvider) {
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
      const gridStroke =
        !interaction.photoModeClean && gridSpec.alpha > 0.01 && (!isWaterTile || gridMode === 'full')
          ? isWaterTile
            ? `rgba(255, 255, 255, ${gridSpec.alpha.toFixed(2)})`
            : gridSpec.isMajor4x4
              ? `rgba(250, 204, 21, ${gridSpec.alpha.toFixed(2)})`
              : `rgba(20, 36, 18, ${gridSpec.alpha.toFixed(2)})`
          : undefined;

      if (oo) {
        if (gridStroke) drawDiamond(ctx, sx, sy, tileW, tileH, 'rgba(0,0,0,0)', gridStroke, gridSpec.isMajor4x4 ? 0.95 : 0.65);
      } else {
      // Faceted sloped top surface + bathymetry + caustics + waterfalls
      const tileCorners = drawSlopedTerrainTile(
        ctx,
        terrainMeshCache,
        state.tiles,
        t,
        sx,
        sy,
        z,
        activeRenderRot,
        effectiveSeason,
        interaction.timeSec,
        lightingRig,
        atlas,
        gridStroke,
        gridSpec.isMajor4x4 ? 0.95 : 0.65,
        snowyWinterNow
      );
      const dyE = (t.elevation - tileCorners.hE) * ELEVATION_PX * z;
      const dyS = (t.elevation - tileCorners.hS) * ELEVATION_PX * z;
      const dyW = (t.elevation - tileCorners.hW) * ELEVATION_PX * z;
      const isTilePad = terrainMeshCache.isPad[y * MAP_SIZE + x] === 1;

      // Front-left (+ry / SW in view space) edge: diorama cutaway or stratified cliff / retaining wall
      if (ry === MAP_SIZE - 1) {
        drawCutawayFace(sx - hw, sy + hh + dyW, sx, sy + tileH + dyS, false, t);
      } else {
        const viewSouth = getViewNeighbor(state, x, y, 0, 1, activeRenderRot);
        const vsCorners = viewSouth
          ? terrainMeshCache.getViewTileCorners(state.tiles, viewSouth.x, viewSouth.y, activeRenderRot)
          : { hN: 0, hE: 0, hS: 0, hW: 0 };
        const drop0 = Math.max(0, (tileCorners.hW - vsCorners.hN) * ELEVATION_PX * z);
        const drop1 = Math.max(0, (tileCorners.hS - vsCorners.hE) * ELEVATION_PX * z);
        if (drop0 > 0.35 || drop1 > 0.35) {
          drawStratifiedCliffEdge(ctx, sx - hw, sy + hh + dyW, sx, sy + tileH + dyS, drop0, drop1, false, t, isTilePad, z);
        }
      }

      // Front-right (+rx / SE in view space) edge: diorama cutaway or stratified cliff / retaining wall
      if (rx === MAP_SIZE - 1) {
        drawCutawayFace(sx, sy + tileH + dyS, sx + hw, sy + hh + dyE, true, t);
      } else {
        const viewEast = getViewNeighbor(state, x, y, 1, 0, activeRenderRot);
        const veCorners = viewEast
          ? terrainMeshCache.getViewTileCorners(state.tiles, viewEast.x, viewEast.y, activeRenderRot)
          : { hN: 0, hE: 0, hS: 0, hW: 0 };
        const drop0 = Math.max(0, (tileCorners.hS - veCorners.hW) * ELEVATION_PX * z);
        const drop1 = Math.max(0, (tileCorners.hE - veCorners.hN) * ELEVATION_PX * z);
        if (drop0 > 0.35 || drop1 > 0.35) {
          drawStratifiedCliffEdge(ctx, sx, sy + tileH + dyS, sx + hw, sy + hh + dyE, drop0, drop1, true, t, isTilePad, z);
        }
      }

      if (
        z >= 0.65 &&
        t.structure === 'none' &&
        t.zone === 'none' &&
        t.elevation > 0 &&
        (t.x * 11 + t.y * 17) % 3 === 0
      ) {
        const px = (t.x % 2 === 0 ? -3.2 : 2.8) * z;
        const py = tileH * 0.5 + ((t.y % 2) - 0.5) * 2.2 * z;
        if (state.season === 'Winter') {
          ctx.fillStyle = 'rgba(255, 255, 255, 0.42)';
          ctx.fillRect(sx + px, sy + py, 1.4 * z, 1.3 * z);
          ctx.fillStyle = 'rgba(148, 163, 184, 0.22)';
          ctx.fillRect(sx - px * 0.7, sy + py + 1.6 * z, 1.2 * z, 1.1 * z);
        } else if (state.season === 'Autumn') {
          ctx.fillStyle = 'rgba(217, 119, 6, 0.24)';
          ctx.fillRect(sx + px, sy + py, 1.3 * z, 1.2 * z);
          ctx.fillStyle = 'rgba(180, 83, 9, 0.18)';
          ctx.fillRect(sx - px * 0.7, sy + py + 1.6 * z, 1.2 * z, 1.2 * z);
        } else if (state.season === 'Spring') {
          ctx.fillStyle = 'rgba(249, 168, 212, 0.28)';
          ctx.fillRect(sx + px, sy + py, 1.3 * z, 1.2 * z);
          ctx.fillStyle = 'rgba(255, 255, 255, 0.14)';
          ctx.fillRect(sx - px * 0.7, sy + py + 1.6 * z, 1.2 * z, 1.2 * z);
        } else {
          ctx.fillStyle = 'rgba(255, 255, 255, 0.12)';
          ctx.fillRect(sx + px, sy + py, 1.2 * z, 1.2 * z);
          ctx.fillStyle = 'rgba(15, 28, 14, 0.14)';
          ctx.fillRect(sx - px * 0.7, sy + py + 1.6 * z, 1.2 * z, 1.2 * z);
        }
      }

      // Animated shoreline foam, cove lily pads, and harbor skiffs
      if (
        t.elevation === 0 &&
        t.structure !== 'drawbridge' &&
        t.structure !== 'canal' &&
        (t.terrain === 'water' || t.terrain === 'deep_water')
      ) {
        drawWaterMicroLife(ctx, state, t, sx, sy, tileW, tileH, z, nightFactor, interaction.timeSec);
      }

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
        // In 3D the traffic overlay is the road heatmap (overlays3d.ts); tinting whole tiles here would bury it.
        drawOverlayTint(ctx, state, t, sx, sy, tileW, tileH, oo && interaction.overlay === 'traffic' ? 'none' : interaction.overlay);
        drawZonePad(ctx, state, t, sx, sy, tileW, tileH, z, interaction.overlay, interaction.activeTool, oo);
      }

      // Interactive Brush / Blueprint Preview Highlight + Service Coverage Highlights
      // size check first: the key string would otherwise be built for every visible tile every frame
      if (!pmClean && effectivePreviewSet.size > 0 && effectivePreviewSet.has(`${x},${y}`)) {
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
      if (!pmClean && interaction.smartFix) {
        drawSmartFixMark(ctx, interaction.smartFix, x, y, sx, sy, tileW, tileH, interaction.timeSec);
      }

      if (!oo) {
      // Seamless Urban Lot Aprons, Rural Hedgerows & Pocket Infill Courtyards + Nature Props & Structures
      drawUrbanLotApronAndPocketInfill(
        ctx,
        state,
        t,
        sx,
        sy,
        tileW,
        tileH,
        z,
        activeRenderRot,
        nightFactor,
        interaction.timeSec
      );
      drawNatureProp(ctx, state, t, sx, sy, z, state.season, nightFactor, interaction.timeSec);
      drawStructureSprite(ctx, state, t, sx, sy, z, nightFactor, interaction.timeSec);
      if (t.elevatedDeck && t.structure !== 'highway_interchange') {
        const isDeckConn = (du: number, dv: number): boolean => {
          const nt = getViewNeighbor(state, x, y, du, dv, activeRenderRot);
          if (!nt) return false;
          return Boolean(
            nt.elevatedDeck?.kind === t.elevatedDeck!.kind ||
              nt.structure === 'highway_interchange' ||
              nt.structure === 'highway_ramp' ||
              nt.structure === 'bridge' ||
              nt.structure === 'rail_bridge' ||
              nt.tunnelTube?.isPortal
          );
        };
        drawElevatedDeckOverlay(ctx, t, sx, sy, tileW, tileH, z, activeRenderRot, nightFactor, {
          nN: isDeckConn(0, -1),
          nS: isDeckConn(0, 1),
          nW: isDeckConn(-1, 0),
          nE: isDeckConn(1, 0),
        });
      }
      }
      if (!oo && !pmClean && (t.wasteLoad ?? 0) >= 65 && t.elevation > 0 && t.structure !== 'none') {
        ctx.fillStyle = '#1e293b';
        ctx.beginPath();
        ctx.arc(sx - 6 * z, sy + tileH * 0.72, 2.2 * z, 0, Math.PI * 2);
        ctx.arc(sx - 3 * z, sy + tileH * 0.76, 1.8 * z, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = 'rgba(132, 204, 22, 0.55)';
        ctx.beginPath();
        ctx.arc(sx - 4.5 * z, sy + tileH * 0.58 - ((interaction.timeSec * 4) % 4) * z, 1.5 * z, 0, Math.PI * 2);
        ctx.fill();
      }
      if (overlayLifted) ctx.restore();
      if (!interaction.photoModeClean && interaction.showProblemBadges !== false) {
        // The badge uses sy only as a y position, so lifting it onto the 3D surface is a plain offset (no
        // save/translate/restore for every visible tile: the badge returns early for almost all of them).
        drawUtilityAlertBadge(ctx, t, sx, sy - overlayLiftPx, z, interaction.timeSec, interaction.overlay);
      }

      // Burning Flames & Plague Miasma (2D mode only; 3D mode renders weathering/fire on meshes)
      if (!oo && !pmClean && t.onFire > 0) {
        const flick = Math.sin(interaction.timeSec * 14 + x * 2) * 3 * z;
        ctx.fillStyle = 'rgba(249, 115, 22, 0.85)';
        ctx.beginPath();
        ctx.moveTo(sx - 6 * z, sy + 14 * z);
        ctx.lineTo(sx, sy - 6 * z + flick);
        ctx.lineTo(sx + 6 * z, sy + 14 * z);
        ctx.closePath();
        ctx.fill();
        ctx.fillStyle = '#fde047';
        ctx.beginPath();
        ctx.arc(sx, sy + 9 * z, 3 * z, 0, Math.PI * 2);
        ctx.fill();
      } else if (!oo && !pmClean && t.plagueTimer > 0) {
        const spore = Math.sin(interaction.timeSec * 5 + x + y) * 2.5 * z;
        ctx.fillStyle = 'rgba(168, 85, 247, 0.7)';
        ctx.beginPath();
        ctx.arc(sx - 4 * z, sy + 3 * z + spore, 3.2 * z, 0, Math.PI * 2);
        ctx.arc(sx + 5 * z, sy + 6 * z - spore, 2.8 * z, 0, Math.PI * 2);
        ctx.fill();
      } else if (!oo && !pmClean && (t.pollution ?? 0) >= 55 && t.elevation > 0) {
        const drift = ((interaction.timeSec * 0.4 + x * 0.13 + y * 0.17) % 1);
        ctx.fillStyle = `rgba(120, 113, 108, ${(0.32 * (1 - drift)).toFixed(2)})`;
        ctx.beginPath();
        ctx.arc(sx + drift * 4 * z, sy + 4 * z - drift * 9 * z, (2.2 + drift * 2.2) * z, 0, Math.PI * 2);
        ctx.fill();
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
        if (oo) {
          if (pmClean) continue;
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
              (u.hp < u.maxHp ||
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
          drawUnitCombatHud(ctx, u, screen.x, cy - hudOffset, uz);
          continue;
        }
        drawUnitAgent(
          ctx,
          state,
          u,
          cam,
          vw,
          vh,
          interaction.timeSec,
          Boolean(interaction.selectedUnitIds?.has(u.id)),
          nightFactor
        );
      }
    }
  }

  // Translucent 3D Isometric Ghost Silhouettes (1x1 & 2x2..4x4 multi-tile previews)
  if (
    !pmClean &&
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
    const isRectMulti =
      mwRaw >= 1 &&
      mhRaw >= 1 &&
      mwRaw <= 4 &&
      mhRaw <= 4 &&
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
        const ghostTile: Tile = {
          ...frontTile,
          x: fx,
          y: fy,
          elevation: baseElev,
          structure: samplePreviewSt,
          structureEra: chosen.era,
          ownerCivId: chosen.id,
          level: 1,
          buildProgress: 100,
          multiTileOrigin: mwRaw * mhRaw > 1 ? { x: minX, y: minY } : null,
          multiTileSize: mwRaw * mhRaw > 1 ? { w: mwRaw, h: mhRaw } : null,
          drawbridgeOpen: false,
          blockaded: false,
        };
        const sp = tileToScreenElevated(fx, fy, baseElev, cam, vw, vh);
        ctx.save();
        ctx.globalAlpha = isValidGhost ? 0.62 : 0.42;
        drawStructureSprite(ctx, state, ghostTile, sp.x, sp.y, z, nightFactor * 0.35, interaction.timeSec, false);
        ctx.restore();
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
        if (interaction.activeTool === 'civ_highway' || interaction.activeTool === 'civ_el_rail') {
          const previewDeckTile: Tile = {
            ...pt,
            elevatedDeck: {
              kind: interaction.activeTool === 'civ_highway' ? 'highway' : 'el_rail',
              roadDir: interaction.corridorPlan?.dirByKey.get(`${pt.x},${pt.y}`) ?? 2,
            },
          };
          ctx.save();
          ctx.globalAlpha = isValidGhost ? 0.68 : 0.42;
          drawElevatedDeckOverlay(ctx, previewDeckTile, sp.x, sp.y, tileW, tileH, z, activeRenderRot, nightFactor * 0.3);
          ctx.restore();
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

        const keyCoord = `${pt.x},${pt.y}`;
        const ghostTile: Tile = {
          ...pt,
          structure: st,
          structureEra: chosen.era,
          ownerCivId: chosen.id,
          roadStyle: st === 'road' || st === 'bridge' ? state.activeRoadStyle : pt.roadStyle,
          roadDir: interaction.corridorPlan?.dirByKey.get(keyCoord) ?? pt.roadDir ?? 2,
          diagEdges: interaction.corridorPlan?.diagEdgesByKey.get(keyCoord) ?? pt.diagEdges,
          bridgeKind: st === 'bridge' ? state.activeBridgeKind : pt.bridgeKind,
          level: 1,
          buildProgress: 100,
          multiTileOrigin: null,
          multiTileSize: null,
          drawbridgeOpen: false,
          blockaded: false,
        };
        ctx.save();
        ctx.globalAlpha = isValidGhost ? 0.62 : 0.42;
        drawStructureSprite(ctx, state, ghostTile, sp.x, sp.y, z, nightFactor * 0.35, interaction.timeSec, false);
        ctx.restore();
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

  // Continuous Multi-Car Trains, Routed City Buses & Sidewalk Pedestrians
  if (!oo) drawContinuousTransitAndPedestrians(
    ctx,
    state,
    cam,
    vw,
    vh,
    nightFactor,
    interaction.timeSec
  );

  // Animated Trade Routes (land / sea / air)
  // In 3D mode the dashed trade arcs float over the buildings, so only show them in the Trade overlay there.
  if (!pmClean && state.tradeRoutes.length > 0 && (!oo || interaction.overlay === 'trade')) {
    const showAllRoutes = interaction.overlay === 'trade';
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
        r.mode === 'air'
          ? showAllRoutes
            ? 'rgba(192, 132, 252, 0.92)'
            : 'rgba(192, 132, 252, 0.45)'
          : r.mode === 'sea'
            ? showAllRoutes
              ? 'rgba(56, 189, 248, 0.92)'
              : 'rgba(56, 189, 248, 0.45)'
            : showAllRoutes
              ? 'rgba(250, 204, 21, 0.92)'
              : 'rgba(250, 204, 21, 0.45)';
      ctx.lineWidth = (showAllRoutes ? 2.6 : 1.5) * z;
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

        const right = state.tiles[ty]?.[tx + 1];
        if (right && (right.subwayTunnel || hasSubwayStation(right))) {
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
        if (down && (down.subwayTunnel || hasSubwayStation(down))) {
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
        const pts = line.path && line.path.length >= 2 ? line.path : [line.from, line.to];
        const raw = ((interaction.timeSec * 0.22 + lIdx * 0.37) % 1 + 1) % 1;
        const tri = raw < 0.5 ? raw * 2 : (1 - raw) * 2;
        const samplePt = (uPos: number): { sx: number; sy: number } => {
          const scaled = uPos * (pts.length - 1);
          const i0 = clamp(Math.floor(scaled), 0, pts.length - 2);
          const frac = scaled - i0;
          const a = pts[i0];
          const b = pts[i0 + 1];
          const ea = state.tiles[a.y]?.[a.x]?.elevation ?? 1;
          const eb = state.tiles[b.y]?.[b.x]?.elevation ?? 1;
          const p1 = tileToScreenElevated(a.x, a.y, ea, cam, vw, vh);
          const p2 = tileToScreenElevated(b.x, b.y, eb, cam, vw, vh);
          return {
            sx: p1.x + (p2.x - p1.x) * frac,
            sy: p1.y + (p2.y - p1.y) * frac + (TILE_H * z) / 2,
          };
        };
        const dirSign = raw < 0.5 ? 1 : -1;
        for (let car = 0; car < 3; car++) {
          const cPos = clamp(tri - dirSign * car * (0.35 / Math.max(1, pts.length - 1)), 0, 1);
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
      interaction.activeTool === 'civ_train_station')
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

  // Phase 4: Animated Commuter Passenger Ferries gliding along active coastal Ferry Lines
  if (!oo && state.transitLines.length > 0 && z >= 0.35) {
    ctx.save();
    for (let fIdx = 0; fIdx < state.transitLines.length; fIdx++) {
      const line = state.transitLines[fIdx];
      if (line.mode !== 'ferry' || !line.path || line.path.length < 3) continue;
      if (!pmClean && interaction.overlay === 'traffic') {
        ctx.strokeStyle = 'rgba(56, 189, 248, 0.72)';
        ctx.lineWidth = 1.8 * z;
        ctx.setLineDash([5 * z, 4 * z]);
        ctx.beginPath();
        line.path.forEach((pt, idx) => {
          const sp = tileToScreenElevated(pt.x, pt.y, 0, cam, vw, vh);
          if (idx === 0) ctx.moveTo(sp.x, sp.y + (TILE_H * z) / 2);
          else ctx.lineTo(sp.x, sp.y + (TILE_H * z) / 2);
        });
        ctx.stroke();
        ctx.setLineDash([]);
      }
      // Ping-pong ferry position along water waypoints
      const rawPhase = (interaction.timeSec * 0.14 + fIdx * 0.31) % 2;
      const norm = rawPhase <= 1 ? rawPhase : 2 - rawPhase;
      const segFloat = norm * (line.path.length - 1);
      const segIdx = Math.min(line.path.length - 2, Math.floor(segFloat));
      const frac = segFloat - segIdx;
      const pA = line.path[segIdx];
      const pB = line.path[segIdx + 1];
      const fx = pA.x + (pB.x - pA.x) * frac;
      const fy = pA.y + (pB.y - pA.y) * frac;
      const sc = tileToScreenElevated(fx, fy, 0, cam, vw, vh);
      const sx = sc.x;
      const sy = sc.y + (TILE_H * z) / 2;
      if (sx < -40 || sx > vw + 40 || sy < -40 || sy > vh + 40) continue;

      // White wake foam + double-deck passenger ferry
      ctx.fillStyle = 'rgba(224, 242, 254, 0.55)';
      ctx.beginPath();
      ctx.ellipse(sx, sy + 1.5 * z, 7.2 * z, 3.1 * z, 0, 0, Math.PI * 2);
      ctx.fill();
      drawIsoBox(ctx, sx, sy - 1.5 * z, 11 * z, 5.2 * z, 3.0 * z, '#0284c7', '#f8fafc', '#cbd5e1');
      drawIsoBox(ctx, sx, sy - 4.2 * z, 7.4 * z, 3.6 * z, 2.4 * z, '#ffffff', '#e0f2fe', '#7dd3fc');
      if (nightFactor > 0.25) {
        ctx.fillStyle = '#fde047';
        ctx.fillRect(sx - 2.2 * z, sy - 4.0 * z, 4.4 * z, 1.0 * z);
      }
    }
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

  // 2D fallback transient Miracle Highlights (smooth fade-out to zero, never persistent)
  if (!oo && !pmClean && state.miracleHighlights && state.miracleHighlights.length > 0) {
    ctx.save();
    for (const mh of state.miracleHighlights) {
      const tNorm = clamp(mh.timer / Math.max(1e-3, mh.maxDuration), 0, 1);
      if (tNorm <= 0) continue;
      const fade = tNorm * tNorm * (3 - 2 * tNorm);
      const col = mh.color || '#fde047';
      ctx.globalAlpha = 0.45 * fade;
      if (mh.tiles && mh.tiles.length > 0) {
        for (const c of mh.tiles) {
          const mt = state.tiles[c.y]?.[c.x];
          if (!mt) continue;
          const sp = tileToScreenElevated(c.x, c.y, mt.elevation, cam, vw, vh);
          drawDiamond(ctx, sp.x, sp.y, tileW, tileH, col);
        }
      } else {
        const r = Math.max(0.5, mh.radius);
        const x0 = clamp(Math.floor(mh.x - r), 0, MAP_SIZE - 1);
        const x1 = clamp(Math.ceil(mh.x + r), 0, MAP_SIZE - 1);
        const y0 = clamp(Math.floor(mh.y - r), 0, MAP_SIZE - 1);
        const y1 = clamp(Math.ceil(mh.y + r), 0, MAP_SIZE - 1);
        for (let ty = y0; ty <= y1; ty++) {
          for (let tx = x0; tx <= x1; tx++) {
            if (Math.hypot(tx + 0.5 - mh.x, ty + 0.5 - mh.y) <= r + 0.25) {
              const mt = state.tiles[ty]?.[tx];
              if (!mt) continue;
              const sp = tileToScreenElevated(tx, ty, mt.elevation, cam, vw, vh);
              drawDiamond(ctx, sp.x, sp.y, tileW, tileH, col);
            }
          }
        }
      }
      const cTx = clamp(Math.floor(mh.x), 0, MAP_SIZE - 1);
      const cTy = clamp(Math.floor(mh.y), 0, MAP_SIZE - 1);
      const cElev = state.tiles[cTy]?.[cTx]?.elevation ?? 1;
      const cp = tileToScreenElevated(mh.x - 0.5, mh.y - 0.5, cElev, cam, vw, vh);
      const cy = cp.y + (TILE_H * z) / 2;
      const rx = Math.max(0.5, mh.radius) * (TILE_W * 0.48) * z * (0.9 + 0.15 * (1 - tNorm));
      ctx.globalAlpha = 0.72 * fade;
      ctx.strokeStyle = col;
      ctx.lineWidth = Math.max(1.5, 2.2 * z);
      ctx.beginPath();
      ctx.ellipse(cp.x, cy, rx, rx * 0.5, 0, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.restore();
  }

  // Atmospheric Ambient Bird Flocks gliding smoothly across world
  if (!pmClean) {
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
    const alpha = clamp(fx.timer / fx.maxTimer, 0, 1);
    const elev = state.tiles[clamp(Math.floor(fx.y), 0, MAP_SIZE - 1)]?.[clamp(Math.floor(fx.x), 0, MAP_SIZE - 1)]?.elevation ?? 1;
    const p1 = tileToScreenElevated(fx.x - 0.5, fx.y - 0.5, elev, cam, vw, vh);
    const y1 = p1.y + (TILE_H * z) / 2;

    if (fx.type === 'lightning' && fx.x2 !== undefined && fx.y2 !== undefined) {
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
    } else if (fx.type === 'shockwave' || fx.type === 'banner_pulse') {
      const r = (1 - alpha) * 44 * z + 8 * z;
      ctx.strokeStyle = fx.color ?? '#fde047';
      ctx.globalAlpha = alpha;
      ctx.lineWidth = 2.5 * z;
      ctx.beginPath();
      ctx.ellipse(p1.x, y1, r, r * 0.52, 0, 0, Math.PI * 2);
      ctx.stroke();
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
      ctx.globalAlpha = 1;
    } else if (fx.type === 'faith_mote' || fx.type === 'spark') {
      const rise = (1 - alpha) * 28 * z;
      ctx.globalAlpha = alpha;
      ctx.fillStyle = fx.color ?? '#fde047';
      ctx.beginPath();
      ctx.arc(p1.x, y1 - 12 * z - rise, 3.2 * z, 0, Math.PI * 2);
      ctx.fill();
      if (fx.label) {
        ctx.font = `700 ${Math.round(11 * clamp(z, 0.85, 1.3))}px Inter, sans-serif`;
        ctx.textAlign = 'center';
        const ly = y1 - 20 * z - rise;
        ctx.strokeStyle = 'rgba(6, 11, 22, 0.88)';
        ctx.lineWidth = 2.5;
        ctx.strokeText(fx.label, p1.x, ly);
        ctx.fillText(fx.label, p1.x, ly);
      }
      ctx.globalAlpha = 1;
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
      const tProg = 1 - alpha;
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
    } else if (w.type === 'tornado') {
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

  // Drifting Cloud Shadows over daylight terrain
  if (!oo && nightFactor < 0.55) {
    ctx.fillStyle = 'rgba(15, 23, 42, 0.08)';
    for (let c = 0; c < 3; c++) {
      const cx = ((interaction.timeSec * (11 + c * 3) + c * 310) % (vw + 320)) - 160;
      const cy = ((vh * (0.22 + c * 0.27) + interaction.timeSec * 3.5) % (vh + 120)) - 60;
      const rx = (95 + c * 22) * clamp(z, 0.7, 1.3);
      ctx.beginPath();
      ctx.ellipse(cx, cy, rx, rx * 0.42, -0.2, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // Viewport-culled Traffic Signals, 4-heading Isometric Sprite Vehicles, Pedestrians & Ambient Life
  if (!oo) drawViewportMicroLife(
    ctx,
    state,
    cam,
    activeRenderRot,
    bounds,
    vw,
    vh,
    interaction.timeSec,
    lightingRig,
    lightingCompositor
  );

  // SC3K 3-Phase Lighting Grade, Half-Res Bloom & Sunshafts
  if (!oo) lightingCompositor.applyPostLighting(ctx, vw, vh, lightingRig, z);

  // Post-Veil Emissive Lighting Pass (Headlights, Taillights, Streetlamps, Neon Signage, Harbor/Drawbridge Beacons)
  if (!oo) drawPostVeilEmissivePass(ctx, state, cam, vw, vh, nightFactor, interaction.timeSec, postVeilEmissives);

  // Ambient Seasonal Motes & Nighttime Fireflies
  const safeVw = Math.max(1, vw);
  const safeVh = Math.max(1, vh);
  if (oo) {
    // Seasons disabled in 3D mode
  } else if (state.season === 'Winter') {
    ctx.save();
    ctx.fillStyle = 'rgba(248, 250, 252, 0.86)';
    for (let i = 0; i < 28; i++) {
      const speedX = 7 + (i % 4) * 3.5;
      const speedY = 20 + (i % 5) * 5;
      const mx = ((interaction.timeSec * speedX + i * 113 + Math.sin(interaction.timeSec * 1.1 + i) * 16) % safeVw + safeVw) % safeVw;
      const my = ((interaction.timeSec * speedY + i * 79) % safeVh + safeVh) % safeVh;
      ctx.beginPath();
      ctx.arc(mx, my, i % 3 === 0 ? 2.1 : 1.5, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  } else if (state.season === 'Spring') {
    ctx.save();
    const petalAlpha = nightFactor > 0.28 ? 0.38 : 0.78;
    for (let i = 0; i < 24; i++) {
      const speedX = 16 + (i % 5) * 4;
      const speedY = 11 + (i % 4) * 3.5;
      const mx = ((interaction.timeSec * speedX + i * 131 + Math.sin(interaction.timeSec * 0.9 + i) * 18) % safeVw + safeVw) % safeVw;
      const my = ((interaction.timeSec * speedY + i * 83) % safeVh + safeVh) % safeVh;
      ctx.fillStyle = i % 2 === 0 ? `rgba(249, 168, 212, ${petalAlpha})` : `rgba(251, 207, 232, ${petalAlpha})`;
      ctx.beginPath();
      ctx.ellipse(mx, my, 2.4, 1.4, Math.sin(interaction.timeSec * 2 + i) * 0.8, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  } else if (state.season === 'Autumn') {
    ctx.save();
    for (let i = 0; i < 24; i++) {
      const speedX = 19 + (i % 5) * 4.5;
      const speedY = 13 + (i % 4) * 4;
      const mx = ((interaction.timeSec * speedX + i * 127 + Math.sin(interaction.timeSec * 1.2 + i) * 18) % safeVw + safeVw) % safeVw;
      const my = ((interaction.timeSec * speedY + i * 97) % safeVh + safeVh) % safeVh;
      ctx.fillStyle = i % 3 === 0 ? '#dc2626' : i % 2 === 0 ? '#f59e0b' : '#ea580c';
      ctx.fillRect(mx, my, 3.0, 2.1);
    }
    ctx.restore();
  }
  if (!oo && nightFactor > 0.28 && (state.season === 'Spring' || state.season === 'Summer')) {
    ctx.save();
    for (let i = 0; i < 18; i++) {
      const speedX = 6 + (i % 4) * 3;
      const speedY = Math.sin(interaction.timeSec * 1.4 + i) * 14;
      const mx = ((interaction.timeSec * speedX + i * 137 + Math.sin(interaction.timeSec * 0.8 + i) * 14) % safeVw + safeVw) % safeVw;
      const my = ((interaction.timeSec * speedY + i * 89) % safeVh + safeVh) % safeVh;
      const pulse = 0.35 + 0.55 * (0.5 + 0.5 * Math.sin(interaction.timeSec * 4.5 + i * 1.7));
      ctx.fillStyle = `rgba(253, 224, 71, ${pulse.toFixed(2)})`;
      ctx.beginPath();
      ctx.arc(mx, my, 1.9, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  // Route Query Overlay (Commute, Retail, Freight & Transit Arcs)
  if (!pmClean && interaction.routeQueryActive) {
    const queryCoord = interaction.selectedTile ?? interaction.hoverTile;
    if (queryCoord) {
      drawRouteQueryOverlay(ctx, state, cam, vw, vh, queryCoord, interaction.timeSec);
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
    interaction.hoverTile &&
    interaction.activeTool !== 'inspect' &&
    interaction.activeTool !== 'pan' &&
    !interaction.selectionScreenRect
  ) {
    const ht = state.tiles[interaction.hoverTile.y]?.[interaction.hoverTile.x];
    if (ht) {
      let hoverElev = ht.elevation;
      if (interaction.overlayOnly && interaction.overlayCornerProvider) {
        const hc = interaction.overlayCornerProvider(state.tiles, ht.x, ht.y, activeRenderRot);
        hoverElev = (hc.hN + hc.hE + hc.hS + hc.hW) / 4;
      }
      const hp = tileToScreenElevated(ht.x, ht.y, hoverElev, cam, vw, vh);
      const selCount = interaction.selectedUnitIds?.size ?? 0;
      const toolShort = TOOL_DEFS[interaction.activeTool].shortLabel;
      const previewLabelText = previewDetails?.label ?? interaction.previewLabel;
      const line1 =
        interaction.activeTool === 'command_units'
          ? selCount > 0
            ? `${selCount} squad unit(s) · Right-click target`
            : 'Drag box to select regiments'
          : previewLabelText
            ? `${toolShort} · ${previewLabelText}`
            : toolShort;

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

      ctx.save();
      ctx.font = '600 12px Inter, sans-serif';
      const w1 = ctx.measureText(line1).width;
      ctx.font = '500 11px Inter, sans-serif';
      const w2 = line2 ? ctx.measureText(line2).width : 0;
      const padX = 10;
      const tw = Math.max(w1, w2) + padX * 2;
      const boxH = line2 ? 38 : 22;
      const bx = clamp(hp.x - tw / 2, 8, vw - tw - 8);
      const by = clamp(hp.y - (line2 ? 44 : 28), 8, vh - boxH - 8);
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
      ctx.fillText(line1, bx + padX, by + 15);
      if (line2) {
        ctx.font = '500 11px Inter, sans-serif';
        ctx.fillStyle = isInvalidPlacement ? '#fca5a5' : '#cbd5e1';
        ctx.fillText(line2, bx + padX, by + 31);
      }
      ctx.restore();
    }
  }
  } finally {
    activeEmissiveQueue = prevQueue;
    activeVirtualTileLookup = prevVirtualLookup;
  }
}

/**
 * Simple 2D-canvas fallback for the civic / landmark / highway-services expansion (the 3D renderer has the real
 * models). Returns false for any other structure.
 */
function drawCivicExpansionSprite(
  ctx: CanvasRenderingContext2D,
  t: Tile,
  sx: number,
  sy: number,
  w: number,
  h: number,
  z: number,
  centerY: number,
  nightFactor: number,
  litWin: boolean,
  civColor: string,
  timeSec: number
): boolean {
  const st = t.structure;
  const box = (dx: number, dy: number, bw: number, bd: number, bh: number, top: string, left: string, right: string) =>
    drawIsoBox(ctx, sx + dx * z, centerY + dy * z, bw * z, bd * z, bh * z, top, left, right);
  const glow = (x: number, y: number, r: number, col: string) => {
    ctx.fillStyle = col;
    ctx.beginPath();
    ctx.arc(sx + x * z, centerY + y * z, r * z, 0, Math.PI * 2);
    ctx.fill();
  };
  switch (st) {
    case 'courthouse':
      drawParcelPad(ctx, sx, sy, w, h, 'rgba(214, 211, 209, 0.5)', '#a8a29e', 0.82);
      box(0, 1, 18, 9, 7, '#e7e5e4', '#d6d3d1', '#a8a29e');
      box(0, 0, 10, 5, 12, '#64748b', '#e7e5e4', '#cbd5e1');
      break;
    case 'post_office':
      drawParcelPad(ctx, sx, sy, w, h, 'rgba(214, 211, 209, 0.45)', '#a8a29e', 0.8);
      box(0, 0, 16, 8, 8, '#991b1b', '#e7d3b0', '#c9b28b');
      glow(5, -2, 1.4, '#dc2626');
      break;
    case 'museum':
      drawParcelPad(ctx, sx, sy, w, h, 'rgba(214, 211, 209, 0.5)', '#a8a29e', 0.86);
      box(0, 0, 20, 10, 9, '#f5f5f4', '#e7e5e4', '#d6d3d1');
      box(0, -2, 8, 4, 13, '#5f8f86', '#e7e5e4', '#d6d3d1');
      break;
    case 'cathedral':
      drawParcelPad(ctx, sx, sy, w, h, 'rgba(214, 211, 209, 0.5)', '#a8a29e', 0.86);
      box(0, 1, 18, 8, 10, '#475569', '#d6c7a1', '#b8a57c');
      box(-4, -2, 4, 4, 22, '#334155', '#d6c7a1', '#b8a57c');
      box(4, -2, 4, 4, 22, '#334155', '#d6c7a1', '#b8a57c');
      break;
    case 'lighthouse': {
      drawParcelPad(ctx, sx, sy, w, h, 'rgba(168, 162, 158, 0.45)', '#78716c', 0.7);
      box(0, 0, 5, 3, 22, '#f5f5f4', '#f5f5f4', '#e7e5e4');
      box(0, -1, 5, 3, 6, '#b91c1c', '#dc2626', '#b91c1c');
      if (nightFactor > 0.2) glow(0, -26, 2.2 + 0.6 * Math.sin(timeSec * 3), 'rgba(254, 240, 138, 0.9)');
      break;
    }
    case 'observation_tower':
      drawParcelPad(ctx, sx, sy, w, h, 'rgba(203, 213, 225, 0.45)', '#94a3b8', 0.78);
      box(0, 0, 3, 2, 34, '#cbd5e1', '#e2e8f0', '#94a3b8');
      box(0, -30, 9, 5, 4, '#1e293b', '#94a3b8', '#64748b');
      if (litWin) glow(0, -36, 1.6, 'rgba(147, 197, 253, 0.95)');
      break;
    case 'service_plaza':
      drawParcelPad(ctx, sx, sy, w, h, 'rgba(82, 82, 91, 0.55)', '#3f3f46', 0.9);
      box(0, 2, 16, 8, 1.5, '#f97316', '#e5e7eb', '#d1d5db');
      box(-5, 0, 6, 4, 5, civColor, '#e5e7eb', '#d1d5db');
      if (litWin) glow(4, -2, 1.3, 'rgba(253, 224, 71, 0.9)');
      break;
    default:
      return false;
  }
  return true;
}
