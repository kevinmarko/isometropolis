import {
  CameraRotation,
  CameraState,
  type CurveTileGeom,
  MAP_SIZE,
  TILE_H,
  TILE_W,
  Tile,
  getSubwayCurveGeom,
} from '../types.ts';
import type { WorldState } from '../sim/engine.ts';
import { tileToScreenElevated, unrotateTileIndex, VisibleViewBounds } from './isoMath.ts';
import { getEffectiveRoadStyle, hasSubwayStation, hasWaterConduit } from '../sim/constants.ts';
import { POWER_SOURCE_TYPES, SEWAGE_TYPES, WATER_SOURCE_TYPES } from '../sim/utilities/common.ts';
import type { TransitLine } from '../types.ts';
import {
  ServiceProfile,
  TRANSIT_MODE_SPECS,
  buildServiceProfile,
  buildStopList,
  makeServiceSample,
  sampleServiceProfile,
  transitLineColor,
} from '../render3d/dynamic/transitService.ts';

/** Vertical screen-pixel strata offsets (multiplied by `cam.zoom`) shared by Underground X-Ray renderer, previews, and picking. */
export const POWER_DEPTH_Y = 16;
export const WATER_DEPTH_Y = 26;
export const TUNNEL_DEPTH_Y = 40;
export const SUBWAY_DEPTH_Y = 54;

export interface SubwaySamplePoint {
  /** Continuous tile-center coordinate X (integer tx = center [tx + 0.5] of tile tx, matching tileToScreenElevated). */
  x: number;
  /** Continuous tile-center coordinate Y (integer ty = center [ty + 0.5] of tile ty, matching tileToScreenElevated). */
  y: number;
  elev: number;
}

/**
 * Seam-consistent tile elevation at continuous world coordinates `(wx, wz)` where tile `(tx, ty)` spans `[tx, tx+1] x [ty, ty+1]`
 * and its center is `(tx + 0.5, ty + 0.5)`. Reduces to `tiles[ty][tx].elevation` at tile centers.
 */
export function subwayElevationAt(tiles: Tile[][], wx: number, wz: number): number {
  const gx = wx - 0.5;
  const gy = wz - 0.5;
  const ix = clamp(Math.floor(gx), 0, MAP_SIZE - 1);
  const iy = clamp(Math.floor(gy), 0, MAP_SIZE - 1);
  const ux = clamp(gx - ix, 0, 1);
  const uy = clamp(gy - iy, 0, 1);
  const e00 = tiles[iy]?.[ix]?.elevation ?? 1;
  if (ux < 1e-6 && uy < 1e-6) return e00;
  const ix1 = Math.min(MAP_SIZE - 1, ix + 1);
  const iy1 = Math.min(MAP_SIZE - 1, iy + 1);
  const e10 = tiles[iy]?.[ix1]?.elevation ?? e00;
  const e01 = tiles[iy1]?.[ix]?.elevation ?? e00;
  const e11 = tiles[iy1]?.[ix1]?.elevation ?? e00;
  return e00 * (1 - ux) * (1 - uy) + e10 * ux * (1 - uy) + e01 * (1 - ux) * uy + e11 * ux * uy;
}

function metroCurveHash(path: ReadonlyArray<{ x: number; y: number }>, tiles: Tile[][]): number {
  let h = 0;
  for (let i = 0; i < path.length; i++) {
    const p = path[i];
    const cg = getSubwayCurveGeom(tiles[p.y]?.[p.x]);
    if (!cg) continue;
    h = (Math.imul(h, 31) + ((i + 1) | 0)) | 0;
    h = (Math.imul(h, 31) + Math.round(cg.inPt[0] * 1000)) | 0;
    h = (Math.imul(h, 31) + Math.round(cg.inPt[1] * 1000)) | 0;
    h = (Math.imul(h, 31) + Math.round(cg.ctrlPt[0] * 1000)) | 0;
    h = (Math.imul(h, 31) + Math.round(cg.ctrlPt[1] * 1000)) | 0;
    h = (Math.imul(h, 31) + Math.round(cg.outPt[0] * 1000)) | 0;
    h = (Math.imul(h, 31) + Math.round(cg.outPt[1] * 1000)) | 0;
  }
  return h;
}

/**
 * Expands a metro `line.path` through `tile.subwayCurveGeom` quadratic Bezier curves (sampling `stepsPerCurveTile`
 * sub-segments per curved tile oriented along traversal direction), returning smooth tile-center points + cumulative arc lengths.
 */
export function expandSubwayPathPoints(
  tiles: Tile[][],
  rawPath: ReadonlyArray<{ x: number; y: number }>,
  stepsPerCurveTile = 7
): { pts: SubwaySamplePoint[]; cum: Float64Array; nodeArcS: Float64Array } {
  const pts: SubwaySamplePoint[] = [];
  const cumList: number[] = [];
  const nodeArcS = new Float64Array(rawPath.length);
  const steps = Math.max(4, stepsPerCurveTile);

  const pushPt = (x: number, y: number, elev: number): void => {
    const last = pts[pts.length - 1];
    if (last) {
      const ds = Math.hypot(x - last.x, y - last.y);
      if (ds < 1e-4) return;
      cumList.push(cumList[cumList.length - 1] + ds);
    } else {
      cumList.push(0);
    }
    pts.push({ x, y, elev });
  };

  for (let i = 0; i < rawPath.length; i++) {
    const curr = rawPath[i];
    const t = tiles[curr.y]?.[curr.x];
    const cg = getSubwayCurveGeom(t);
    if (!cg) {
      pushPt(curr.x, curr.y, t?.elevation ?? 1);
      nodeArcS[i] = cumList[cumList.length - 1] ?? 0;
      continue;
    }

    const inX = curr.x + cg.inPt[0] - 0.5;
    const inY = curr.y + cg.inPt[1] - 0.5;
    const outX = curr.x + cg.outPt[0] - 0.5;
    const outY = curr.y + cg.outPt[1] - 0.5;

    let forward = true;
    if (pts.length > 0) {
      const prev = pts[pts.length - 1];
      const dIn = Math.hypot(prev.x - inX, prev.y - inY);
      const dOut = Math.hypot(prev.x - outX, prev.y - outY);
      forward = dIn <= dOut;
    } else if (i + 1 < rawPath.length) {
      const next = rawPath[i + 1];
      const nCg = getSubwayCurveGeom(tiles[next.y]?.[next.x]);
      let refX = next.x;
      let refY = next.y;
      if (nCg) {
        const nInX = next.x + nCg.inPt[0] - 0.5;
        const nInY = next.y + nCg.inPt[1] - 0.5;
        const nOutX = next.x + nCg.outPt[0] - 0.5;
        const nOutY = next.y + nCg.outPt[1] - 0.5;
        const bestToIn = Math.min(Math.hypot(inX - nInX, inY - nInY), Math.hypot(outX - nInX, outY - nInY));
        const bestToOut = Math.min(Math.hypot(inX - nOutX, inY - nOutY), Math.hypot(outX - nOutX, outY - nOutY));
        refX = bestToIn <= bestToOut ? nInX : nOutX;
        refY = bestToIn <= bestToOut ? nInY : nOutY;
      }
      const dIn = Math.hypot(refX - inX, refY - inY);
      const dOut = Math.hypot(refX - outX, refY - outY);
      forward = dOut <= dIn;
    }

    const midStep = steps >> 1;
    for (let s = 0; s <= steps; s++) {
      const u = forward ? s / steps : 1 - s / steps;
      const mu = 1 - u;
      const lx = mu * mu * cg.inPt[0] + 2 * mu * u * cg.ctrlPt[0] + u * u * cg.outPt[0];
      const ly = mu * mu * cg.inPt[1] + 2 * mu * u * cg.ctrlPt[1] + u * u * cg.outPt[1];
      const wx = curr.x + lx;
      const wz = curr.y + ly;
      pushPt(wx - 0.5, wz - 0.5, subwayElevationAt(tiles, wx, wz));
      if (s === midStep) nodeArcS[i] = cumList[cumList.length - 1] ?? 0;
    }
  }

  return { pts, cum: new Float64Array(cumList), nodeArcS };
}

/**
 * AD9: per metro line, its tile path with cumulative arc length (tiles) and a stop-and-dwell profile, so the
 * underground trains brake into stations and wait there like the surface fleet. Cached on the path array.
 */
interface MetroRun {
  path: ReadonlyArray<{ x: number; y: number }>;
  pts: ReadonlyArray<SubwaySamplePoint>;
  cum: Float64Array;
  stopS: number[];
  profile: ServiceProfile;
  /** Cache key beyond the path array: transitLinesVersion, stop tiles hash, loop flag, and curved bore geometry hash. */
  version: number;
  stopHash: number;
  curveHash: number;
  loop: boolean;
}
const metroRunCache = new WeakMap<object, MetroRun>();
const ugSample = makeServiceSample();

function metroStopHash(line: TransitLine): number {
  let h = 0;
  const stops = line.stops;
  if (stops) for (let i = 0; i < stops.length; i++) h = (Math.imul(h, 31) + stops[i].x * 1031 + stops[i].y) | 0;
  return h;
}

export function metroRunFor(line: TransitLine, tiles: Tile[][], version: number): MetroRun | null {
  const path = line.path && line.path.length >= 2 ? line.path : null;
  if (!path) return null;
  const stopHash = metroStopHash(line);
  const curveHash = metroCurveHash(path, tiles);
  const isLoop = Boolean(line.loop);
  const hit = metroRunCache.get(path);
  if (
    hit &&
    hit.version === version &&
    hit.stopHash === stopHash &&
    hit.curveHash === curveHash &&
    hit.loop === isLoop
  ) {
    return hit;
  }

  const { pts, cum, nodeArcS } = expandSubwayPathPoints(tiles, path, 7);
  if (pts.length < 2) return null;
  const total = cum[cum.length - 1];
  const mid: number[] = [];
  for (let i = 1; i < path.length - 1; i++) {
    const t = tiles[path[i].y]?.[path[i].x];
    let isStop = Boolean(t && (hasSubwayStation(t) || t.structure === 'metro_station' || t.structure === 'grand_central'));
    if (!isStop && line.stops) {
      for (let q = 0; q < line.stops.length; q++) {
        if (line.stops[q].x === path[i].x && line.stops[q].y === path[i].y) {
          isStop = true;
          break;
        }
      }
    }
    if (isStop) mid.push(nodeArcS[i]);
  }
  const stopS = buildStopList(mid, 0, total, 0.9);
  const run: MetroRun = {
    path,
    pts,
    cum,
    stopS,
    profile: buildServiceProfile(stopS, TRANSIT_MODE_SPECS.metro, isLoop),
    version,
    stopHash,
    curveHash,
    loop: isLoop,
  };
  metroRunCache.set(path, run);
  return run;
}

/** Tile-space point and unit tangent at arc length `s` along a metro run. */
function metroPointAt(
  run: MetroRun,
  s: number,
  _tiles: Tile[][],
  out: { x: number; y: number; elev: number; dx: number; dy: number }
): void {
  const n = run.pts.length;
  // Binary search: first segment i (0..n-2) whose end arc length reaches s
  let lo = 0;
  let hi = n - 2;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (run.cum[mid + 1] < s) lo = mid + 1;
    else hi = mid;
  }
  const i = lo;
  const seg = Math.max(1e-6, run.cum[i + 1] - run.cum[i]);
  const u = clamp((s - run.cum[i]) / seg, 0, 1);
  const a = run.pts[i];
  const b = run.pts[i + 1];
  out.x = a.x + (b.x - a.x) * u;
  out.y = a.y + (b.y - a.y) * u;
  out.elev = a.elev + (b.elev - a.elev) * u;
  const tdx = b.x - a.x;
  const tdy = b.y - a.y;
  const tl = Math.hypot(tdx, tdy) || 1;
  out.dx = tdx / tl;
  out.dy = tdy / tl;
}


function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

export function isPowerConduitTile(t: Tile | undefined): boolean {
  return Boolean(
    t &&
      t.powered &&
      (t.structure === 'substation' ||
        POWER_SOURCE_TYPES.has(t.structure) ||
        t.structure === 'road' ||
        t.structure === 'bridge' ||
        t.structure === 'drawbridge' ||
        t.structure === 'roundabout' ||
        t.structure === 'gate' ||
        t.structure === 'toll_booth' ||
        t.structure === 'pedestrian_street' ||
        t.structure === 'highway_ramp' ||
        t.structure === 'highway_interchange' ||
        Boolean(t.elevatedDeck))
  );
}

export interface UndergroundFilters {
  water: boolean;
  subway: boolean;
  tunnels: boolean;
  power?: boolean;
}

function drawGhostDiamond(
  ctx: CanvasRenderingContext2D,
  sx: number,
  sy: number,
  hw: number,
  hh: number,
  fill: string,
  stroke?: string
): void {
  ctx.beginPath();
  ctx.moveTo(sx, sy);
  ctx.lineTo(sx + hw, sy + hh);
  ctx.lineTo(sx, sy + hh * 2);
  ctx.lineTo(sx - hw, sy + hh);
  ctx.closePath();
  ctx.fillStyle = fill;
  ctx.fill();
  if (stroke) {
    ctx.strokeStyle = stroke;
    ctx.lineWidth = 0.7;
    ctx.stroke();
  }
}

function drawGhostWireframePrism(
  ctx: CanvasRenderingContext2D,
  sx: number,
  sy: number,
  hw: number,
  hh: number,
  hPx: number,
  level = 1
): void {
  const rx = hw * 0.78;
  const ry = hh * 0.78;
  const cy = sy + hh;
  const topY = cy - hPx;
  ctx.fillStyle = 'rgba(148, 197, 235, 0.11)';
  ctx.strokeStyle = 'rgba(186, 230, 253, 0.42)';
  ctx.lineWidth = 0.85;
  // Translucent front left & right frosted glass faces
  ctx.beginPath();
  ctx.moveTo(sx - rx, topY);
  ctx.lineTo(sx, topY + ry);
  ctx.lineTo(sx + rx, topY);
  ctx.lineTo(sx + rx, cy);
  ctx.lineTo(sx, cy + ry);
  ctx.lineTo(sx - rx, cy);
  ctx.closePath();
  ctx.fill();

  // Roof wireframe diamond
  ctx.fillStyle = 'rgba(224, 242, 254, 0.14)';
  ctx.beginPath();
  ctx.moveTo(sx, topY - ry);
  ctx.lineTo(sx + rx, topY);
  ctx.lineTo(sx, topY + ry);
  ctx.lineTo(sx - rx, topY);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Subtle horizontal floor ribs for SC3K wireframe skyscraper clarity
  if (hPx > 10) {
    const tiers = Math.min(6, Math.max(2, Math.floor(hPx / 7)));
    ctx.strokeStyle = 'rgba(125, 211, 252, 0.18)';
    ctx.lineWidth = 0.55;
    for (let f = 1; f < tiers; f++) {
      const fy = cy - (hPx * f) / tiers;
      ctx.beginPath();
      ctx.moveTo(sx - rx, fy);
      ctx.lineTo(sx, fy + ry);
      ctx.lineTo(sx + rx, fy);
      ctx.stroke();
    }
  }

  // Vertical corner ribs + lower perimeter front edges
  ctx.strokeStyle = 'rgba(186, 230, 253, 0.44)';
  ctx.lineWidth = 0.85;
  ctx.beginPath();
  ctx.moveTo(sx - rx, cy);
  ctx.lineTo(sx - rx, topY);
  ctx.moveTo(sx + rx, cy);
  ctx.lineTo(sx + rx, topY);
  ctx.moveTo(sx, cy + ry);
  ctx.lineTo(sx, topY + ry);
  ctx.moveTo(sx - rx, cy);
  ctx.lineTo(sx, cy + ry);
  ctx.lineTo(sx + rx, cy);
  ctx.stroke();

  // Upper setback crown for tall downtown towers
  if (level >= 3 && hPx > 16) {
    const crx = rx * 0.55;
    const cry = ry * 0.55;
    const crownH = hPx * 0.22;
    const cTopY = topY - crownH;
    ctx.strokeStyle = 'rgba(224, 242, 254, 0.36)';
    ctx.lineWidth = 0.7;
    ctx.beginPath();
    ctx.moveTo(sx, cTopY - cry);
    ctx.lineTo(sx + crx, cTopY);
    ctx.lineTo(sx, cTopY + cry);
    ctx.lineTo(sx - crx, cTopY);
    ctx.closePath();
    ctx.moveTo(sx - crx, topY);
    ctx.lineTo(sx - crx, cTopY);
    ctx.moveTo(sx + crx, topY);
    ctx.lineTo(sx + crx, cTopY);
    ctx.moveTo(sx, topY + ry);
    ctx.lineTo(sx, cTopY + cry);
    ctx.stroke();
  }
}

export function renderUndergroundView(
  ctx: CanvasRenderingContext2D,
  state: WorldState,
  cam: CameraState,
  rot: CameraRotation,
  bounds: VisibleViewBounds,
  vw: number,
  vh: number,
  timeSec: number,
  filters: UndergroundFilters
): void {
  const z = cam.zoom;
  const tileW = TILE_W * z;
  const tileH = TILE_H * z;
  const hw = tileW * 0.5;
  const hh = tileH * 0.5;

  // Engineering deep slate-navy geological cutaway background
  const bg = ctx.createLinearGradient(0, 0, 0, vh);
  bg.addColorStop(0, '#09111b');
  bg.addColorStop(0.55, '#0e1928');
  bg.addColorStop(1, '#122033');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, vw, vh);

  // Two-layer 3D cutaway depth strata vertical offsets
  const powerY = POWER_DEPTH_Y * z;
  const waterY = WATER_DEPTH_Y * z;
  const tunnelY = TUNNEL_DEPTH_Y * z;
  const subwayY = SUBWAY_DEPTH_Y * z;
  const cutawaySkirtY = subwayY + 14 * z;

  const isWaterPipeTile = (t: Tile | undefined): boolean =>
    Boolean(
      t &&
        (hasWaterConduit(t) ||
          t.structure === 'aqueduct' ||
          WATER_SOURCE_TYPES.has(t.structure) ||
          SEWAGE_TYPES.has(t.structure) ||
          t.structure === 'canal' ||
          t.waterPipe ||
          (t.watered &&
            t.terrain !== 'water' &&
            t.terrain !== 'deep_water' &&
            (t.structure !== 'none' || t.zone !== 'none')))
    );

  // Pass 0: Dark 3D Geological Cutaway Rim Skirts along the front slice edge
  ctx.save();
  for (let sum = bounds.minRx + bounds.minRy; sum <= bounds.maxRx + bounds.maxRy; sum++) {
    const startRx = Math.max(bounds.minRx, sum - bounds.maxRy);
    const endRx = Math.min(bounds.maxRx, sum - bounds.minRy);
    for (let rx = startRx; rx <= endRx; rx++) {
      const ry = sum - rx;
      if (rx !== bounds.maxRx && ry !== bounds.maxRy) continue;
      const { tx, ty } = unrotateTileIndex(rx, ry, rot);
      const t = state.tiles[ty]?.[tx];
      if (!t) continue;
      const sp = tileToScreenElevated(tx, ty, t.elevation, cam, vw, vh);
      if (sp.x + tileW < -40 || sp.x - tileW > vw + 40 || sp.y - 40 * z > vh + 40) continue;

      if (rx === bounds.maxRx) {
        ctx.fillStyle = 'rgba(12, 22, 36, 0.88)';
        ctx.beginPath();
        ctx.moveTo(sp.x + hw, sp.y + hh);
        ctx.lineTo(sp.x, sp.y + hh * 2);
        ctx.lineTo(sp.x, sp.y + hh * 2 + cutawaySkirtY);
        ctx.lineTo(sp.x + hw, sp.y + hh + cutawaySkirtY);
        ctx.closePath();
        ctx.fill();
      }
      if (ry === bounds.maxRy) {
        ctx.fillStyle = 'rgba(17, 30, 48, 0.88)';
        ctx.beginPath();
        ctx.moveTo(sp.x - hw, sp.y + hh);
        ctx.lineTo(sp.x, sp.y + hh * 2);
        ctx.lineTo(sp.x, sp.y + hh * 2 + cutawaySkirtY);
        ctx.lineTo(sp.x - hw, sp.y + hh + cutawaySkirtY);
        ctx.closePath();
        ctx.fill();
      }
      ctx.strokeStyle = 'rgba(56, 189, 248, 0.14)';
      ctx.lineWidth = 0.65;
      for (const strataY of [powerY, waterY, tunnelY, subwayY]) {
        ctx.beginPath();
        if (rx === bounds.maxRx) {
          ctx.moveTo(sp.x, sp.y + hh * 2 + strataY);
          ctx.lineTo(sp.x + hw, sp.y + hh + strataY);
        }
        if (ry === bounds.maxRy) {
          ctx.moveTo(sp.x - hw, sp.y + hh + strataY);
          ctx.lineTo(sp.x, sp.y + hh * 2 + strataY);
        }
        ctx.stroke();
      }
    }
  }
  ctx.restore();

  // Pass 1 (Deepest): Stratum 3 — Dual-Color Magenta & Cyan Subway Tubes + Escalators + Vaulted Stations (-54*z)
  if (filters.subway) {
    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    const isStationLike = (nt: Tile | undefined): boolean =>
      Boolean(nt && (hasSubwayStation(nt) || nt.structure === 'transit_portal' || nt.structure === 'grand_central'));
    const isSubwayNode = (nt: Tile | undefined): boolean => Boolean(nt && (nt.subwayTunnel || isStationLike(nt)));

    const worldToSubwayScreen = (wx: number, wz: number): { x: number; y: number } => {
      const elev = subwayElevationAt(state.tiles, wx, wz);
      const sp = tileToScreenElevated(wx - 0.5, wz - 0.5, elev, cam, vw, vh);
      return { x: sp.x, y: sp.y + hh + subwayY };
    };

    const coreCol = '#3b4a5e';
    const haloCol = 'rgba(148, 163, 184, 0.22)';

    const strokeCurvedBore = (ptsScreen: ReadonlyArray<{ x: number; y: number }>, withSleepers: boolean) => {
      if (ptsScreen.length < 2) return;
      const trace = (nxMul: number) => {
        ctx.beginPath();
        for (let i = 0; i < ptsScreen.length; i++) {
          let ox = 0;
          let oy = 0;
          if (nxMul !== 0) {
            const pPrev = ptsScreen[Math.max(0, i - 1)];
            const pNext = ptsScreen[Math.min(ptsScreen.length - 1, i + 1)];
            const dx = pNext.x - pPrev.x;
            const dy = pNext.y - pPrev.y;
            const dl = Math.hypot(dx, dy) || 1;
            ox = (-dy / dl) * nxMul;
            oy = (dx / dl) * nxMul;
          }
          if (i === 0) ctx.moveTo(ptsScreen[i].x + ox, ptsScreen[i].y + oy);
          else ctx.lineTo(ptsScreen[i].x + ox, ptsScreen[i].y + oy);
        }
        ctx.stroke();
      };

      // Outer concrete bore shell + halo
      ctx.strokeStyle = haloCol;
      ctx.lineWidth = Math.max(4.6, 11.4 * z);
      trace(0);
      ctx.strokeStyle = '#475569';
      ctx.lineWidth = Math.max(3.2, 7.8 * z);
      trace(0);

      // Recessed dark tunnel track bed
      ctx.strokeStyle = '#1e293b';
      ctx.lineWidth = Math.max(2.0, 5.0 * z);
      trace(0);

      // Sleeper ticks perpendicular to curve tangent
      if (withSleepers && z >= 0.42) {
        const spacingPx = Math.max(3.6, 5.6 * z);
        const halfTie = Math.max(1.3, 2.1 * z);
        ctx.strokeStyle = '#64748b';
        ctx.lineWidth = Math.max(0.75, 1.2 * z);
        ctx.beginPath();
        let nextD = spacingPx * 0.5;
        let acc = 0;
        for (let i = 0; i < ptsScreen.length - 1; i++) {
          const a = ptsScreen[i];
          const b = ptsScreen[i + 1];
          const dx = b.x - a.x;
          const dy = b.y - a.y;
          const seg = Math.hypot(dx, dy);
          if (seg < 1e-3) continue;
          const nx = -dy / seg;
          const ny = dx / seg;
          while (nextD <= acc + seg) {
            const u = (nextD - acc) / seg;
            const px = a.x + dx * u;
            const py = a.y + dy * u;
            ctx.moveTo(px - nx * halfTie, py - ny * halfTie);
            ctx.lineTo(px + nx * halfTie, py + ny * halfTie);
            nextD += spacingPx;
          }
          acc += seg;
        }
        ctx.stroke();
      }

      // Twin steel bore guide rails
      ctx.strokeStyle = coreCol;
      ctx.lineWidth = Math.max(1.1, 1.9 * z);
      trace(-1.55 * z);
      trace(1.55 * z);
    };

    const nearestCurveWorldEndpoint = (ox: number, oy: number, cg: CurveTileGeom, targetWx: number, targetWz: number): [number, number] => {
      const ix = ox + cg.inPt[0];
      const iz = oy + cg.inPt[1];
      const ex = ox + cg.outPt[0];
      const ez = oy + cg.outPt[1];
      return Math.hypot(ix - targetWx, iz - targetWz) <= Math.hypot(ex - targetWx, ez - targetWz) ? [ix, iz] : [ex, ez];
    };

    const curveTouchesEdge = (cg: CurveTileGeom, side: 'N' | 'E' | 'S' | 'W'): [number, number] | null => {
      for (const pt of [cg.inPt, cg.outPt]) {
        const hit =
          side === 'E'
            ? pt[0] >= 0.85
            : side === 'W'
              ? pt[0] <= 0.15
              : side === 'S'
                ? pt[1] >= 0.85
                : pt[1] <= 0.15;
        if (hit) return [pt[0], pt[1]];
      }
      return null;
    };

    const hasDiagStepBetween = (ax: number, ay: number, bx: number, by: number): boolean => {
      const dx = bx - ax;
      const dy = by - ay;
      const ta = state.tiles[ay]?.[ax];
      const tb = state.tiles[by]?.[bx];
      if (!ta || !tb || !isSubwayNode(ta) || !isSubwayNode(tb)) return false;
      const da = ta.subwayDiagEdges ?? 0;
      const db = tb.subwayDiagEdges ?? 0;
      if (dx === 1 && dy === -1) return ((da & 1) | (db & 4)) !== 0;
      if (dx === 1 && dy === 1) return ((da & 2) | (db & 8)) !== 0;
      if (dx === -1 && dy === 1) return ((da & 4) | (db & 1)) !== 0;
      if (dx === -1 && dy === -1) return ((da & 8) | (db & 2)) !== 0;
      return false;
    };

    for (let sum = bounds.minRx + bounds.minRy; sum <= bounds.maxRx + bounds.maxRy; sum++) {
      const startRx = Math.max(bounds.minRx, sum - bounds.maxRy);
      const endRx = Math.min(bounds.maxRx, sum - bounds.minRy);
      for (let rx = startRx; rx <= endRx; rx++) {
        const ry = sum - rx;
        const { tx, ty } = unrotateTileIndex(rx, ry, rot);
        const t = state.tiles[ty]?.[tx];
        if (!t) continue;
        const isStation = isStationLike(t);
        if (!t.subwayTunnel && !isStation) continue;
        const p = tileToScreenElevated(tx, ty, t.elevation, cam, vw, vh);
        const cx = p.x;
        const cy = p.y + hh + subwayY;
        const surfY = p.y + hh;
        if (cx < -90 || cx > vw + 90 || cy < -90 || surfY > vh + 110) continue;

        // AD9: tunnels are a neutral concrete bore; each metro line is drawn over them in its own colour below.
        const strokeTube = (ax: number, ay: number, ex: number, ey: number, off: number) => {
          ctx.strokeStyle = haloCol;
          ctx.lineWidth = Math.max(3.2, 8.2 * z);
          ctx.beginPath();
          ctx.moveTo(ax, ay + off);
          ctx.lineTo(ex, ey + off);
          ctx.stroke();

          ctx.strokeStyle = coreCol;
          ctx.lineWidth = Math.max(1.4, 2.6 * z);
          ctx.beginPath();
          ctx.moveTo(ax, ay + off);
          ctx.lineTo(ex, ey + off);
          ctx.stroke();
        };

        const cgSelf = getSubwayCurveGeom(t);
        const selfDiag = t.subwayDiagEdges ?? 0;

        // 1. Curved quadratic Bezier concrete subway bore tube (`inPt -> ctrlPt -> outPt`)
        if (cgSelf) {
          const bezPts: Array<{ x: number; y: number }> = [];
          const segs = 8;
          for (let s = 0; s <= segs; s++) {
            const u = s / segs;
            const mu = 1 - u;
            const wx = tx + mu * mu * cgSelf.inPt[0] + 2 * mu * u * cgSelf.ctrlPt[0] + u * u * cgSelf.outPt[0];
            const wz = ty + mu * mu * cgSelf.inPt[1] + 2 * mu * u * cgSelf.ctrlPt[1] + u * u * cgSelf.outPt[1];
            bezPts.push(worldToSubwayScreen(wx, wz));
          }
          strokeCurvedBore(bezPts, true);

          // Connect West / North non-curved orthogonal neighbors when this curved tile touches W or N edge
          const wTouch = curveTouchesEdge(cgSelf, 'W');
          const left = state.tiles[ty]?.[tx - 1];
          if (wTouch && left && isSubwayNode(left) && !getSubwayCurveGeom(left)) {
            strokeCurvedBore([worldToSubwayScreen(tx - 0.5, ty + 0.5), worldToSubwayScreen(tx + wTouch[0], ty + wTouch[1])], true);
          }
          const nTouch = curveTouchesEdge(cgSelf, 'N');
          const up = state.tiles[ty - 1]?.[tx];
          if (nTouch && up && isSubwayNode(up) && !getSubwayCurveGeom(up)) {
            strokeCurvedBore([worldToSubwayScreen(tx + 0.5, ty - 0.5), worldToSubwayScreen(tx + nTouch[0], ty + nTouch[1])], true);
          }
        }

        // 2. Diagonal 8-connected bore connectors (NE=1, SE=2 forward half-space so each diagonal link draws once)
        for (const [dx, dy, bit, opp] of [
          [1, -1, 1, 4],
          [1, 1, 2, 8],
        ] as const) {
          const nx = tx + dx;
          const ny = ty + dy;
          const nt = state.tiles[ny]?.[nx];
          if (!nt || !isSubwayNode(nt)) continue;
          if (((selfDiag & bit) | ((nt.subwayDiagEdges ?? 0) & opp)) === 0) continue;
          const cgNt = getSubwayCurveGeom(nt);
          const aW: [number, number] = cgSelf
            ? nearestCurveWorldEndpoint(tx, ty, cgSelf, nx + 0.5, ny + 0.5)
            : [tx + 0.5, ty + 0.5];
          const bW: [number, number] = cgNt
            ? nearestCurveWorldEndpoint(nx, ny, cgNt, tx + 0.5, ty + 0.5)
            : [nx + 0.5, ny + 0.5];
          if (Math.hypot(aW[0] - bW[0], aW[1] - bW[1]) > 0.025) {
            strokeCurvedBore([worldToSubwayScreen(aW[0], aW[1]), worldToSubwayScreen(bW[0], bW[1])], true);
          } else {
            // Seal corner collar between meeting Bezier tubes
            const spSeam = worldToSubwayScreen(aW[0], aW[1]);
            ctx.fillStyle = '#475569';
            ctx.beginPath();
            ctx.arc(spSeam.x, spSeam.y, Math.max(2.0, 4.1 * z), 0, Math.PI * 2);
            ctx.fill();
            ctx.fillStyle = '#1e293b';
            ctx.beginPath();
            ctx.arc(spSeam.x, spSeam.y, Math.max(1.2, 2.5 * z), 0, Math.PI * 2);
            ctx.fill();
          }
        }

        // 3. Orthogonal E (+1, 0) & S (0, +1) bore connectors (suppressed as cross-stubs on pure curved/diagonal tiles unless an actual branch/edge join exists)
        const connectOrthoNeighbor = (nx: number, ny: number, sideSelf: 'E' | 'S', sideNt: 'W' | 'N') => {
          const nt = state.tiles[ny]?.[nx];
          if (!nt || !isSubwayNode(nt)) return;
          const cgNt = getSubwayCurveGeom(nt);
          const ntDiag = nt.subwayDiagEdges ?? 0;

          if (!cgSelf && !cgNt) {
            // Suppress unintended staircase cross-stubs when either tile already steps diagonally onto their shared flank
            if (selfDiag !== 0 || ntDiag !== 0) {
              const stepIsE = sideSelf === 'E';
              const bypassedViaDiag = stepIsE
                ? (hasDiagStepBetween(tx, ty, tx + 1, ty - 1) && isSubwayNode(state.tiles[ty - 1]?.[tx + 1])) ||
                  (hasDiagStepBetween(tx, ty, tx + 1, ty + 1) && isSubwayNode(state.tiles[ty + 1]?.[tx + 1])) ||
                  hasDiagStepBetween(nx, ny, tx, ty - 1) ||
                  hasDiagStepBetween(nx, ny, tx, ty + 1)
                : hasDiagStepBetween(tx, ty, tx - 1, ty + 1) ||
                  hasDiagStepBetween(tx, ty, tx + 1, ty + 1) ||
                  hasDiagStepBetween(nx, ny, tx - 1, ty) ||
                  hasDiagStepBetween(nx, ny, tx + 1, ty);
              if (bypassedViaDiag && !isStation && !isStationLike(nt)) return;
            }
            const np = tileToScreenElevated(nx, ny, nt.elevation, cam, vw, vh);
            strokeTube(cx, cy, np.x, np.y + hh + subwayY, -1.7 * z);
            strokeTube(cx, cy, np.x, np.y + hh + subwayY, 1.7 * z);
            return;
          }

          if (cgSelf && cgNt) {
            const sEdge = curveTouchesEdge(cgSelf, sideSelf);
            const nEdge = curveTouchesEdge(cgNt, sideNt);
            if (sEdge && nEdge) {
              const aW: [number, number] = [tx + sEdge[0], ty + sEdge[1]];
              const bW: [number, number] = [nx + nEdge[0], ny + nEdge[1]];
              if (Math.hypot(aW[0] - bW[0], aW[1] - bW[1]) > 0.025) {
                strokeCurvedBore([worldToSubwayScreen(aW[0], aW[1]), worldToSubwayScreen(bW[0], bW[1])], true);
              }
            }
            return;
          }

          if (cgSelf && !cgNt) {
            const sEdge = curveTouchesEdge(cgSelf, sideSelf);
            const sCenter =
              Math.hypot(cgSelf.inPt[0] - 0.5, cgSelf.inPt[1] - 0.5) < 0.15 ||
              Math.hypot(cgSelf.outPt[0] - 0.5, cgSelf.outPt[1] - 0.5) < 0.15;
            if (sEdge) {
              strokeCurvedBore([worldToSubwayScreen(tx + sEdge[0], ty + sEdge[1]), worldToSubwayScreen(nx + 0.5, ny + 0.5)], true);
            } else if (sCenter || isStationLike(nt) || ntDiag === 0) {
              // Orthogonal branch junction or station connecting into curved bore
              if (!sCenter && !isStationLike(nt)) {
                // Ensure `nt` is a true orthogonal branch and not a corner-adjacent tile of a diagonal step from `t`
                if (hasDiagStepBetween(tx, ty, nx + (sideSelf === 'E' ? 0 : 1), ny + (sideSelf === 'S' ? 0 : 1))) return;
                if (hasDiagStepBetween(tx, ty, nx - (sideSelf === 'E' ? 0 : 1), ny - (sideSelf === 'S' ? 0 : 1))) return;
              }
              const midWx = tx + 0.25 * cgSelf.inPt[0] + 0.5 * cgSelf.ctrlPt[0] + 0.25 * cgSelf.outPt[0];
              const midWz = ty + 0.25 * cgSelf.inPt[1] + 0.5 * cgSelf.ctrlPt[1] + 0.25 * cgSelf.outPt[1];
              strokeCurvedBore([worldToSubwayScreen(midWx, midWz), worldToSubwayScreen(nx + 0.5, ny + 0.5)], true);
            }
            return;
          }

          if (!cgSelf && cgNt) {
            const nEdge = curveTouchesEdge(cgNt, sideNt);
            const nCenter =
              Math.hypot(cgNt.inPt[0] - 0.5, cgNt.inPt[1] - 0.5) < 0.15 ||
              Math.hypot(cgNt.outPt[0] - 0.5, cgNt.outPt[1] - 0.5) < 0.15;
            if (nEdge) {
              strokeCurvedBore([worldToSubwayScreen(tx + 0.5, ty + 0.5), worldToSubwayScreen(nx + nEdge[0], ny + nEdge[1])], true);
            } else if (nCenter || isStation || selfDiag === 0) {
              if (!nCenter && !isStation) {
                if (hasDiagStepBetween(nx, ny, tx + (sideSelf === 'E' ? 0 : 1), ty + (sideSelf === 'S' ? 0 : 1))) return;
                if (hasDiagStepBetween(nx, ny, tx - (sideSelf === 'E' ? 0 : 1), ty - (sideSelf === 'S' ? 0 : 1))) return;
              }
              const midWx = nx + 0.25 * cgNt.inPt[0] + 0.5 * cgNt.ctrlPt[0] + 0.25 * cgNt.outPt[0];
              const midWz = ny + 0.25 * cgNt.inPt[1] + 0.5 * cgNt.ctrlPt[1] + 0.25 * cgNt.outPt[1];
              strokeCurvedBore([worldToSubwayScreen(tx + 0.5, ty + 0.5), worldToSubwayScreen(midWx, midWz)], true);
            }
          }
        };

        connectOrthoNeighbor(tx + 1, ty, 'E', 'W');
        connectOrthoNeighbor(tx, ty + 1, 'S', 'N');

        if (isStation) {
          // Vertical translucent glass escalator riser shaft connecting surface level down to mezzanine
          ctx.fillStyle = 'rgba(186, 230, 253, 0.18)';
          ctx.fillRect(cx - 2.8 * z, surfY, 5.6 * z, cy - surfY);
          ctx.strokeStyle = 'rgba(34, 211, 238, 0.85)';
          ctx.lineWidth = Math.max(1.0, 1.5 * z);
          ctx.strokeRect(cx - 2.8 * z, surfY, 5.6 * z, cy - surfY);
          ctx.beginPath();
          ctx.moveTo(cx - 1.6 * z, surfY + 3 * z);
          ctx.lineTo(cx + 1.6 * z, cy - 3 * z);
          ctx.stroke();

          // Warm illuminated arched vaulted station cavern & platform
          ctx.fillStyle = 'rgba(254, 240, 138, 0.88)';
          ctx.strokeStyle = '#f8fafc';
          ctx.lineWidth = Math.max(1.0, 1.4 * z);
          ctx.beginPath();
          ctx.arc(cx, cy - 1 * z, 7.6 * z, Math.PI, 0);
          ctx.closePath();
          ctx.fill();
          ctx.stroke();
          drawGhostDiamond(ctx, cx, cy - 3.6 * z, hw * 0.48, hh * 0.48, '#fef9c3', '#22d3ee');
        }
      }
    }

    // AD9: metro lines in their own colours (parallel ribbons ONLY on shared trunk tunnels, dead-center on solo
    // tunnels so lines never sit offset from their stations!), interchange transfer rings, and 3-car trains.
    const linesVersion = (state as { transitLinesVersion?: number }).transitLinesVersion ?? 0;
    const metroEntries: Array<{
      line: TransitLine;
      run: MetroRun | null;
      samplePts: ReadonlyArray<SubwaySamplePoint>;
      col: string;
    }> = [];
    const sharedTileLines = new Map<number, string[]>();
    for (let li = 0; li < state.transitLines.length; li++) {
      const line = state.transitLines[li];
      if (line.mode !== 'metro') continue;
      const col = transitLineColor(line);
      const run = metroRunFor(line, state.tiles, linesVersion);
      const samplePts: ReadonlyArray<SubwaySamplePoint> = run
        ? run.pts
        : [
            { x: line.from.x, y: line.from.y, elev: state.tiles[line.from.y]?.[line.from.x]?.elevation ?? 1 },
            { x: line.to.x, y: line.to.y, elev: state.tiles[line.to.y]?.[line.to.x]?.elevation ?? 1 },
          ];
      metroEntries.push({ line, run, samplePts, col });
      const seenTiles = new Set<number>();
      for (let si = 0; si < samplePts.length; si++) {
        const txk = Math.max(0, Math.min(MAP_SIZE - 1, Math.round(samplePts[si].x)));
        const tyk = Math.max(0, Math.min(MAP_SIZE - 1, Math.round(samplePts[si].y)));
        const key = tyk * MAP_SIZE + txk;
        if (seenTiles.has(key)) continue;
        seenTiles.add(key);
        let arr = sharedTileLines.get(key);
        if (!arr) {
          arr = [];
          sharedTileLines.set(key, arr);
        }
        arr.push(line.id);
      }
    }
    const laneOffsetAtTile = (lineId: string, tx: number, ty: number): number => {
      const txk = Math.max(0, Math.min(MAP_SIZE - 1, Math.round(tx)));
      const tyk = Math.max(0, Math.min(MAP_SIZE - 1, Math.round(ty)));
      const arr = sharedTileLines.get(tyk * MAP_SIZE + txk);
      if (!arr || arr.length <= 1) return 0;
      const idx = arr.indexOf(lineId);
      if (idx < 0) return 0;
      return (idx - (arr.length - 1) / 2) * 2.8 * z;
    };
    const pt = { x: 0, y: 0, elev: 1, dx: 1, dy: 0 };
    const ptAhead = { x: 0, y: 0, elev: 1, dx: 1, dy: 0 };
    for (let lIdx = 0; lIdx < metroEntries.length; lIdx++) {
      const { line, run, samplePts, col } = metroEntries[lIdx];

      const screenRibbon = samplePts.map((spPt) => {
        const sp = tileToScreenElevated(spPt.x, spPt.y, spPt.elev, cam, vw, vh);
        return { x: sp.x, y: sp.y + hh + subwayY };
      });
      const offsetScreenPt = (idx: number): { x: number; y: number } => {
        const cur = screenRibbon[idx];
        const spPt = samplePts[idx];
        const lane = laneOffsetAtTile(line.id, spPt.x, spPt.y);
        if (lane === 0 || screenRibbon.length < 2) return cur;
        const prev = screenRibbon[Math.max(0, idx - 1)];
        const next = screenRibbon[Math.min(screenRibbon.length - 1, idx + 1)];
        const dx = next.x - prev.x;
        const dy = next.y - prev.y;
        const dl = Math.hypot(dx, dy) || 1;
        return { x: cur.x + (-dy / dl) * lane, y: cur.y + (dx / dl) * lane };
      };

      ctx.lineJoin = 'round';
      ctx.strokeStyle = 'rgba(8, 13, 22, 0.75)';
      ctx.lineWidth = Math.max(3.4, 6.4 * z);
      ctx.beginPath();
      for (let idx = 0; idx < screenRibbon.length; idx++) {
        const op = offsetScreenPt(idx);
        if (idx === 0) ctx.moveTo(op.x, op.y);
        else ctx.lineTo(op.x, op.y);
      }
      ctx.stroke();
      ctx.strokeStyle = col;
      ctx.lineWidth = Math.max(2.0, 3.8 * z);
      ctx.stroke();

      if (run) {
        const total = run.cum[run.cum.length - 1];
        const screenWithLaneAt = (sVal: number, dirSign: number): { x: number; y: number; ang: number } => {
          metroPointAt(run, sVal, state.tiles, pt);
          const sp0 = tileToScreenElevated(pt.x, pt.y, pt.elev, cam, vw, vh);
          const eps = 0.08;
          const sA = clamp(sVal - eps, 0, total);
          const sB = clamp(sVal + eps, 0, total);
          metroPointAt(run, sA, state.tiles, ptAhead);
          const spA = tileToScreenElevated(ptAhead.x, ptAhead.y, ptAhead.elev, cam, vw, vh);
          metroPointAt(run, sB, state.tiles, ptAhead);
          const spB = tileToScreenElevated(ptAhead.x, ptAhead.y, ptAhead.elev, cam, vw, vh);
          let tdx = spB.x - spA.x;
          let tdy = spB.y - spA.y;
          const tl = Math.hypot(tdx, tdy) || 1;
          tdx /= tl;
          tdy /= tl;
          const nx = -tdy;
          const ny = tdx;
          const lane = laneOffsetAtTile(line.id, pt.x, pt.y);
          const ang = Math.atan2(tdy * dirSign, tdx * dirSign);
          return { x: sp0.x + nx * lane, y: sp0.y + hh + subwayY + ny * lane, ang };
        };

        // Station roundels: white disc, dark rim, line-colour ring (plus interchange glow when 2+ lines share hub)
        const stopCount = run.loop && run.stopS.length > 1 ? run.stopS.length - 1 : run.stopS.length;
        for (let si = 0; si < stopCount; si++) {
          const sp = screenWithLaneAt(run.stopS[si], 1);
          const cx = sp.x;
          const cy = sp.y;
          if (cx < -40 || cx > vw + 40 || cy < -40 || cy > vh + 40) continue;
          metroPointAt(run, run.stopS[si], state.tiles, pt);
          const txk = Math.max(0, Math.min(MAP_SIZE - 1, Math.round(pt.x)));
          const tyk = Math.max(0, Math.min(MAP_SIZE - 1, Math.round(pt.y)));
          const isInterchange = (sharedTileLines.get(tyk * MAP_SIZE + txk)?.length ?? 0) >= 2;
          ctx.fillStyle = '#f8fafc';
          ctx.strokeStyle = isInterchange ? '#facc15' : '#0f172a';
          ctx.lineWidth = Math.max(1, (isInterchange ? 2.0 : 1.4) * z);
          ctx.beginPath();
          ctx.arc(cx, cy, Math.max(3, (isInterchange ? 6.0 : 5.2) * z), 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
          ctx.strokeStyle = col;
          ctx.lineWidth = Math.max(1.2, 2 * z);
          ctx.beginPath();
          ctx.arc(cx, cy, Math.max(2, 3.4 * z), 0, Math.PI * 2);
          ctx.stroke();
        }
        // Trains: fleet evenly spaced in time on one timetable, 3 articulated cars oriented along curved tunnel
        const fleet = Math.max(1, line.fleetSize ?? 1);
        const carLen = Math.max(3.8, 7.2 * z);
        const carWid = Math.max(2.4, 4.4 * z);
        for (let v = 0; v < fleet; v++) {
          sampleServiceProfile(run.profile, timeSec + lIdx * 3.1 + (v / fleet) * run.profile.cycle, ugSample);
          const reverseLoop = run.loop && fleet >= 2 && v % 2 === 1;
          const dirSign = reverseLoop ? -1 : ugSample.dir >= 0 ? 1 : -1;
          const headS = reverseLoop ? total - ugSample.s : ugSample.s;
          for (let car = 2; car >= 0; car--) {
            let cs = headS - dirSign * car * 0.42;
            if (run.loop && total > 0.1) {
              cs = ((cs % total) + total) % total;
            } else {
              cs = clamp(cs, 0, total);
            }
            const cp = screenWithLaneAt(cs, dirSign);
            if (cp.x < -40 || cp.x > vw + 40 || cp.y < -40 || cp.y > vh + 40) continue;
            ctx.save();
            ctx.translate(cp.x, cp.y);
            ctx.rotate(cp.ang);
            ctx.fillStyle = car === 0 ? '#fef08a' : col;
            ctx.strokeStyle = '#0f172a';
            ctx.lineWidth = Math.max(0.8, 1.05 * z);
            ctx.beginPath();
            ctx.roundRect(-carLen * 0.5, -carWid * 0.5, carLen, carWid, carWid * 0.42);
            ctx.fill();
            ctx.stroke();
            // Illuminated passenger window band
            ctx.fillStyle = 'rgba(248, 250, 252, 0.85)';
            ctx.fillRect(-carLen * 0.28, -carWid * 0.2, carLen * 0.56, carWid * 0.4);
            ctx.restore();
          }
          if (ugSample.dwelling) {
            // Doors-open glow while it waits at the platform
            const hp = screenWithLaneAt(headS, dirSign);
            ctx.fillStyle = 'rgba(254, 240, 138, 0.28)';
            ctx.beginPath();
            ctx.arc(hp.x, hp.y, Math.max(4, 8 * z), 0, Math.PI * 2);
            ctx.fill();
          }
        }
      }
    }
    ctx.restore();
  }

  // Pass 2: Stratum 2 — Shaded 3D Concrete Road & Rail Mountain Tunnels (-40*z)
  if (filters.tunnels) {
    ctx.save();
    ctx.lineCap = 'round';
    for (let sum = bounds.minRx + bounds.minRy; sum <= bounds.maxRx + bounds.maxRy; sum++) {
      const startRx = Math.max(bounds.minRx, sum - bounds.maxRy);
      const endRx = Math.min(bounds.maxRx, sum - bounds.minRy);
      for (let rx = startRx; rx <= endRx; rx++) {
        const ry = sum - rx;
        const { tx, ty } = unrotateTileIndex(rx, ry, rot);
        const t = state.tiles[ty]?.[tx];
        if (!t || (!t.tunnelTube && !t.isTunnel)) continue;
        const p = tileToScreenElevated(tx, ty, Math.max(1, t.elevation - 1), cam, vw, vh);
        const cx = p.x;
        const cy = p.y + hh + tunnelY;
        if (cx < -60 || cx > vw + 60 || cy < -60 || p.y > vh + 80) continue;

        const isRail = t.tunnelTube?.kind === 'rail' || t.structure === 'rail_track';
        const strokeBore = (ex: number, ey: number) => {
          ctx.strokeStyle = '#64748b';
          ctx.lineWidth = Math.max(4.8, 12.0 * z);
          ctx.beginPath();
          ctx.moveTo(cx, cy);
          ctx.lineTo(ex, ey);
          ctx.stroke();

          ctx.strokeStyle = '#1e293b';
          ctx.lineWidth = Math.max(2.8, 6.8 * z);
          ctx.beginPath();
          ctx.moveTo(cx, cy + 0.8 * z);
          ctx.lineTo(ex, ey + 0.8 * z);
          ctx.stroke();

          ctx.strokeStyle = '#cbd5e1';
          ctx.lineWidth = Math.max(0.7, 1.1 * z);
          ctx.beginPath();
          ctx.moveTo(cx, cy - 3.8 * z);
          ctx.lineTo(ex, ey - 3.8 * z);
          ctx.stroke();

          ctx.strokeStyle = isRail ? '#f59e0b' : '#f8fafc';
          ctx.lineWidth = Math.max(1.0, 1.8 * z);
          ctx.setLineDash([3.5 * z, 4 * z]);
          ctx.beginPath();
          ctx.moveTo(cx, cy + 0.6 * z);
          ctx.lineTo(ex, ey + 0.6 * z);
          ctx.stroke();
          ctx.setLineDash([]);
        };
        const right = state.tiles[ty]?.[tx + 1];
        if (right && (right.tunnelTube || right.isTunnel)) {
          const rp = tileToScreenElevated(tx + 1, ty, Math.max(1, right.elevation - 1), cam, vw, vh);
          strokeBore(rp.x, rp.y + hh + tunnelY);
        }
        const down = state.tiles[ty + 1]?.[tx];
        if (down && (down.tunnelTube || down.isTunnel)) {
          const dp = tileToScreenElevated(tx, ty + 1, Math.max(1, down.elevation - 1), cam, vw, vh);
          strokeBore(dp.x, dp.y + hh + tunnelY);
        }

        if (t.tunnelTube?.isPortal || getEffectiveRoadStyle(t) === 'highway') {
          ctx.fillStyle = '#fde047';
          ctx.beginPath();
          ctx.arc(cx, cy, Math.max(2, 3.8 * z), 0, Math.PI * 2);
          ctx.fill();
        }
      }
    }
    ctx.restore();
  }

  // Pass 3: Stratum 1 — Pressurized Cobalt Water Mains & Vertical Building Risers (-26*z)
  if (filters.water) {
    ctx.save();
    ctx.lineCap = 'round';
    const pulseShift = (timeSec * 14) % 12;
    for (let sum = bounds.minRx + bounds.minRy; sum <= bounds.maxRx + bounds.maxRy; sum++) {
      const startRx = Math.max(bounds.minRx, sum - bounds.maxRy);
      const endRx = Math.min(bounds.maxRx, sum - bounds.minRy);
      for (let rx = startRx; rx <= endRx; rx++) {
        const ry = sum - rx;
        const { tx, ty } = unrotateTileIndex(rx, ry, rot);
        const t = state.tiles[ty]?.[tx];
        if (!t) continue;
        const p = tileToScreenElevated(tx, ty, t.elevation, cam, vw, vh);
        const cx = p.x;
        const cy = p.y + hh + waterY;
        const surfY = p.y + hh;
        if (cx < -50 || cx > vw + 50 || cy < -50 || surfY > vh + 80) continue;

        if (!t.watered && (t.zone !== 'none' || (t.structure !== 'none' && t.structure !== 'road' && t.structure !== 'rail_track'))) {
          ctx.fillStyle = 'rgba(245, 158, 11, 0.72)';
          ctx.beginPath();
          ctx.arc(cx, cy, Math.max(1.8, 3.0 * z), 0, Math.PI * 2);
          ctx.fill();
          continue;
        }
        if (!isWaterPipeTile(t)) continue;

        const right = state.tiles[ty]?.[tx + 1];
        if (right && isWaterPipeTile(right)) {
          const rp = tileToScreenElevated(tx + 1, ty, right.elevation, cam, vw, vh);
          ctx.strokeStyle = 'rgba(14, 165, 233, 0.44)';
          ctx.lineWidth = Math.max(2.4, 5.2 * z);
          ctx.beginPath();
          ctx.moveTo(cx, cy);
          ctx.lineTo(rp.x, rp.y + hh + waterY);
          ctx.stroke();

          ctx.strokeStyle = '#38bdf8';
          ctx.lineWidth = Math.max(1.3, 2.4 * z);
          ctx.beginPath();
          ctx.moveTo(cx, cy);
          ctx.lineTo(rp.x, rp.y + hh + waterY);
          ctx.stroke();

          ctx.strokeStyle = '#e0f2fe';
          ctx.lineWidth = Math.max(0.8, 1.15 * z);
          ctx.setLineDash([4 * z, 8 * z]);
          ctx.lineDashOffset = -pulseShift * z;
          ctx.beginPath();
          ctx.moveTo(cx, cy);
          ctx.lineTo(rp.x, rp.y + hh + waterY);
          ctx.stroke();
          ctx.setLineDash([]);
        }
        const down = state.tiles[ty + 1]?.[tx];
        if (down && isWaterPipeTile(down)) {
          const dp = tileToScreenElevated(tx, ty + 1, down.elevation, cam, vw, vh);
          ctx.strokeStyle = 'rgba(14, 165, 233, 0.44)';
          ctx.lineWidth = Math.max(2.4, 5.2 * z);
          ctx.beginPath();
          ctx.moveTo(cx, cy);
          ctx.lineTo(dp.x, dp.y + hh + waterY);
          ctx.stroke();

          ctx.strokeStyle = '#38bdf8';
          ctx.lineWidth = Math.max(1.3, 2.4 * z);
          ctx.beginPath();
          ctx.moveTo(cx, cy);
          ctx.lineTo(dp.x, dp.y + hh + waterY);
          ctx.stroke();

          ctx.strokeStyle = '#e0f2fe';
          ctx.lineWidth = Math.max(0.8, 1.15 * z);
          ctx.setLineDash([4 * z, 8 * z]);
          ctx.lineDashOffset = -pulseShift * z;
          ctx.beginPath();
          ctx.moveTo(cx, cy);
          ctx.lineTo(dp.x, dp.y + hh + waterY);
          ctx.stroke();
          ctx.setLineDash([]);
        }

        // Translucent vertical water feeder riser up into buildings
        if (
          t.structure !== 'none' &&
          t.structure !== 'road' &&
          t.structure !== 'rail_track' &&
          t.structure !== 'park'
        ) {
          ctx.strokeStyle = 'rgba(56, 189, 248, 0.46)';
          ctx.lineWidth = Math.max(0.9, 1.4 * z);
          ctx.beginPath();
          ctx.moveTo(cx, surfY);
          ctx.lineTo(cx, cy);
          ctx.stroke();
        }

        // utilities overhaul: wells, pumps, towers and plants join the pipe view like aqueducts; sewage in brown
        const sewage = SEWAGE_TYPES.has(t.structure);
        if (hasWaterConduit(t) || t.structure === 'aqueduct' || WATER_SOURCE_TYPES.has(t.structure) || sewage) {
          ctx.fillStyle = sewage ? 'rgba(161, 98, 7, 0.4)' : 'rgba(56, 189, 248, 0.36)';
          ctx.beginPath();
          ctx.arc(cx, cy, Math.max(3.6, 6.6 * z), 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = sewage ? '#854d0e' : '#0284c7';
          ctx.fillRect(cx - 2.8 * z, cy - 4.0 * z, 5.6 * z, 4.4 * z);
          ctx.fillStyle = '#e0f2fe';
          ctx.beginPath();
          ctx.ellipse(cx, cy - 4.0 * z, 2.8 * z, 1.4 * z, 0, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    }
    ctx.restore();
  }

  // Pass 4: Subsurface Amber Power Conduits & Wireframe Transformer Vaults (-16*z)
  if (filters.power !== false) {
    ctx.save();
    ctx.lineCap = 'round';
    for (let sum = bounds.minRx + bounds.minRy; sum <= bounds.maxRx + bounds.maxRy; sum++) {
      const startRx = Math.max(bounds.minRx, sum - bounds.maxRy);
      const endRx = Math.min(bounds.maxRx, sum - bounds.minRy);
      for (let rx = startRx; rx <= endRx; rx++) {
        const ry = sum - rx;
        const { tx, ty } = unrotateTileIndex(rx, ry, rot);
        const t = state.tiles[ty]?.[tx];
        if (!isPowerConduitTile(t) || !t) continue;
        const p = tileToScreenElevated(tx, ty, t.elevation, cam, vw, vh);
        const cx = p.x;
        const cy = p.y + hh + powerY;
        if (cx < -50 || cx > vw + 50 || cy < -50 || p.y > vh + 80) continue;

        const right = state.tiles[ty]?.[tx + 1];
        if (isPowerConduitTile(right) && right) {
          const rp = tileToScreenElevated(tx + 1, ty, right.elevation, cam, vw, vh);
          ctx.strokeStyle = 'rgba(245, 158, 11, 0.34)';
          ctx.lineWidth = Math.max(2.2, 4.4 * z);
          ctx.beginPath();
          ctx.moveTo(cx, cy);
          ctx.lineTo(rp.x, rp.y + hh + powerY);
          ctx.stroke();

          ctx.strokeStyle = '#fbbf24';
          ctx.lineWidth = Math.max(1.1, 1.8 * z);
          ctx.beginPath();
          ctx.moveTo(cx, cy);
          ctx.lineTo(rp.x, rp.y + hh + powerY);
          ctx.stroke();
        }
        const down = state.tiles[ty + 1]?.[tx];
        if (isPowerConduitTile(down) && down) {
          const dp = tileToScreenElevated(tx, ty + 1, down.elevation, cam, vw, vh);
          ctx.strokeStyle = 'rgba(245, 158, 11, 0.34)';
          ctx.lineWidth = Math.max(2.2, 4.4 * z);
          ctx.beginPath();
          ctx.moveTo(cx, cy);
          ctx.lineTo(dp.x, dp.y + hh + powerY);
          ctx.stroke();

          ctx.strokeStyle = '#fbbf24';
          ctx.lineWidth = Math.max(1.1, 1.8 * z);
          ctx.beginPath();
          ctx.moveTo(cx, cy);
          ctx.lineTo(dp.x, dp.y + hh + powerY);
          ctx.stroke();
        }

        if (t.structure === 'substation' || POWER_SOURCE_TYPES.has(t.structure)) {
          ctx.strokeStyle = 'rgba(251, 191, 36, 0.80)';
          ctx.lineWidth = Math.max(0.9, 1.3 * z);
          ctx.beginPath();
          ctx.moveTo(cx, p.y + hh);
          ctx.lineTo(cx, cy);
          ctx.stroke();

          ctx.fillStyle = 'rgba(245, 158, 11, 0.38)';
          ctx.strokeStyle = '#fde047';
          ctx.lineWidth = Math.max(0.9, 1.2 * z);
          ctx.fillRect(cx - 4.2 * z, cy - 3.6 * z, 8.4 * z, 6.6 * z);
          ctx.strokeRect(cx - 4.2 * z, cy - 3.6 * z, 8.4 * z, 6.6 * z);
        }
      }
    }
    ctx.restore();
  }

  // Pass 5 (ON TOP): Frosted Translucent Blueprint Surface Crust + Detailed 3D Wireframe Skyline
  // In Subway-Only focus mode (only subway checked), dim the surface ghost crust so tunnels & station shafts stand out sharply.
  const subwayOnlyFocus = Boolean(filters.subway && !filters.water && !filters.tunnels && filters.power === false);
  ctx.save();
  if (subwayOnlyFocus) ctx.globalAlpha = 0.36;
  for (let sum = bounds.minRx + bounds.minRy; sum <= bounds.maxRx + bounds.maxRy; sum++) {
    const startRx = Math.max(bounds.minRx, sum - bounds.maxRy);
    const endRx = Math.min(bounds.maxRx, sum - bounds.minRy);
    for (let rx = startRx; rx <= endRx; rx++) {
      const ry = sum - rx;
      const { tx, ty } = unrotateTileIndex(rx, ry, rot);
      const t = state.tiles[ty]?.[tx];
      if (!t) continue;
      const sp = tileToScreenElevated(tx, ty, t.elevation, cam, vw, vh);
      if (sp.x + tileW < -30 || sp.x - tileW > vw + 30 || sp.y + tileH + 70 * z < -30 || sp.y - 60 * z > vh + 30) {
        continue;
      }

      const isWater = t.terrain === 'water' || t.terrain === 'deep_water';
      const fill = isWater
        ? 'rgba(14, 116, 144, 0.16)'
        : t.structure === 'road' || t.structure === 'bridge' || t.elevatedDeck
          ? 'rgba(148, 163, 184, 0.22)'
          : t.structure !== 'none'
            ? 'rgba(148, 197, 235, 0.14)'
            : 'rgba(56, 132, 196, 0.08)';
      const stroke =
        t.structure === 'road' || t.structure === 'bridge'
          ? 'rgba(203, 213, 225, 0.24)'
          : tx % 4 === 0 || ty % 4 === 0
            ? 'rgba(125, 211, 252, 0.18)'
            : 'rgba(100, 116, 139, 0.11)';
      drawGhostDiamond(ctx, sp.x, sp.y, hw, hh, fill, stroke);
      if (
        z >= 0.45 &&
        !isWater &&
        t.structure !== 'none' &&
        t.structure !== 'road' &&
        t.structure !== 'rail_track' &&
        t.structure !== 'bridge' &&
        t.structure !== 'drawbridge' &&
        t.structure !== 'canal' &&
        !t.elevatedDeck
      ) {
        const prismH = (6.5 + Math.min(4, t.level) * 5.2) * z;
        drawGhostWireframePrism(ctx, sp.x, sp.y, hw, hh, prismH, t.level);
      }
    }
  }
  ctx.restore();
}
