import { CameraRotation, CameraState, TILE_H, TILE_W, Tile } from '../types.ts';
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

/**
 * AD9: per metro line, its tile path with cumulative arc length (tiles) and a stop-and-dwell profile, so the
 * underground trains brake into stations and wait there like the surface fleet. Cached on the path array.
 */
interface MetroRun {
  path: ReadonlyArray<{ x: number; y: number }>;
  cum: Float64Array;
  stopS: number[];
  profile: ServiceProfile;
  /** Cache key beyond the path array: transitLinesVersion and a hash of the line's stop tiles. */
  version: number;
  stopHash: number;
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
  const hit = metroRunCache.get(path);
  if (hit && hit.version === version && hit.stopHash === stopHash) return hit;
  const cum = new Float64Array(path.length);
  for (let i = 1; i < path.length; i++) cum[i] = cum[i - 1] + Math.hypot(path[i].x - path[i - 1].x, path[i].y - path[i - 1].y);
  const total = cum[path.length - 1];
  const mid: number[] = [];
  for (let i = 1; i < path.length - 1; i++) {
    const t = tiles[path[i].y]?.[path[i].x];
    let isStop = Boolean(t && (hasSubwayStation(t) || t.structure === 'metro_station'));
    if (!isStop && line.stops) {
      for (let q = 0; q < line.stops.length; q++) {
        if (line.stops[q].x === path[i].x && line.stops[q].y === path[i].y) {
          isStop = true;
          break;
        }
      }
    }
    if (isStop) mid.push(cum[i]);
  }
  const stopS = buildStopList(mid, 0, total, 0.9);
  const run: MetroRun = { path, cum, stopS, profile: buildServiceProfile(stopS, TRANSIT_MODE_SPECS.metro), version, stopHash };
  metroRunCache.set(path, run);
  return run;
}

/** Tile-space point at arc length `s` along a metro run (fractional tile coords + elevation of the nearer tile). */
function metroPointAt(run: MetroRun, s: number, tiles: Tile[][], out: { x: number; y: number; elev: number }): void {
  const n = run.path.length;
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
  const a = run.path[i];
  const b = run.path[i + 1];
  out.x = a.x + (b.x - a.x) * u;
  out.y = a.y + (b.y - a.y) * u;
  const t = u < 0.5 ? tiles[a.y]?.[a.x] : tiles[b.y]?.[b.x];
  out.elev = t?.elevation ?? 1;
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
  const powerY = 16 * z;
  const waterY = 26 * z;
  const tunnelY = 40 * z;
  const subwayY = 54 * z;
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
    for (let sum = bounds.minRx + bounds.minRy; sum <= bounds.maxRx + bounds.maxRy; sum++) {
      const startRx = Math.max(bounds.minRx, sum - bounds.maxRy);
      const endRx = Math.min(bounds.maxRx, sum - bounds.minRy);
      for (let rx = startRx; rx <= endRx; rx++) {
        const ry = sum - rx;
        const { tx, ty } = unrotateTileIndex(rx, ry, rot);
        const t = state.tiles[ty]?.[tx];
        if (!t) continue;
        const isStation = hasSubwayStation(t) || t.structure === 'transit_portal' || t.structure === 'grand_central';
        if (!t.subwayTunnel && !isStation) continue;
        const p = tileToScreenElevated(tx, ty, t.elevation, cam, vw, vh);
        const cx = p.x;
        const cy = p.y + hh + subwayY;
        const surfY = p.y + hh;
        if (cx < -60 || cx > vw + 60 || cy < -60 || surfY > vh + 80) continue;

        // AD9: tunnels are a neutral concrete bore; each metro line is drawn over them in its own colour below.
        const coreCol = '#3b4a5e';
        const haloCol = 'rgba(148, 163, 184, 0.22)';

        const strokeTube = (ex: number, ey: number, off: number) => {
          ctx.strokeStyle = haloCol;
          ctx.lineWidth = Math.max(3.2, 8.2 * z);
          ctx.beginPath();
          ctx.moveTo(cx, cy + off);
          ctx.lineTo(ex, ey + off);
          ctx.stroke();

          ctx.strokeStyle = coreCol;
          ctx.lineWidth = Math.max(1.4, 2.6 * z);
          ctx.beginPath();
          ctx.moveTo(cx, cy + off);
          ctx.lineTo(ex, ey + off);
          ctx.stroke();
        };

        const right = state.tiles[ty]?.[tx + 1];
        if (right && (right.subwayTunnel || hasSubwayStation(right) || right.structure === 'transit_portal' || right.structure === 'grand_central')) {
          const rp = tileToScreenElevated(tx + 1, ty, right.elevation, cam, vw, vh);
          strokeTube(rp.x, rp.y + hh + subwayY, -1.7 * z);
          strokeTube(rp.x, rp.y + hh + subwayY, 1.7 * z);
        }
        const down = state.tiles[ty + 1]?.[tx];
        if (down && (down.subwayTunnel || hasSubwayStation(down) || down.structure === 'transit_portal' || down.structure === 'grand_central')) {
          const dp = tileToScreenElevated(tx, ty + 1, down.elevation, cam, vw, vh);
          strokeTube(dp.x, dp.y + hh + subwayY, -1.7 * z);
          strokeTube(dp.x, dp.y + hh + subwayY, 1.7 * z);
        }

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

    // AD9: metro lines in their own colours (parallel lines side by side), station roundels, and 3-car trains that
    // brake into each station and dwell there (same service model as the surface fleet, dynamic/transitService.ts).
    const linesVersion = (state as { transitLinesVersion?: number }).transitLinesVersion ?? 0;
    let metroCount = 0;
    for (let i = 0; i < state.transitLines.length; i++) if (state.transitLines[i].mode === 'metro') metroCount++;
    const pt = { x: 0, y: 0, elev: 1 };
    let lIdx = -1;
    for (let li = 0; li < state.transitLines.length; li++) {
      const line = state.transitLines[li];
      if (line.mode !== 'metro') continue;
      lIdx++;
      const col = transitLineColor(line);
      const pts = line.path && line.path.length >= 2 ? line.path : [line.from, line.to];
      const lane = (lIdx - (metroCount - 1) / 2) * 2.6 * z;
      ctx.lineJoin = 'round';
      ctx.strokeStyle = 'rgba(8, 13, 22, 0.75)';
      ctx.lineWidth = Math.max(3.4, 6.4 * z);
      ctx.beginPath();
      for (let idx = 0; idx < pts.length; idx++) {
        const p = pts[idx];
        const sp = tileToScreenElevated(p.x, p.y, state.tiles[p.y]?.[p.x]?.elevation ?? 1, cam, vw, vh);
        if (idx === 0) ctx.moveTo(sp.x, sp.y + hh + subwayY + lane);
        else ctx.lineTo(sp.x, sp.y + hh + subwayY + lane);
      }
      ctx.stroke();
      ctx.strokeStyle = col;
      ctx.lineWidth = Math.max(2.0, 3.8 * z);
      ctx.stroke();

      const run = metroRunFor(line, state.tiles, linesVersion);
      if (run) {
        // Station roundels: white disc, dark rim, line-colour ring
        for (let si = 0; si < run.stopS.length; si++) {
          metroPointAt(run, run.stopS[si], state.tiles, pt);
          const sp = tileToScreenElevated(pt.x, pt.y, pt.elev, cam, vw, vh);
          const cx = sp.x;
          const cy = sp.y + hh + subwayY + lane;
          if (cx < -40 || cx > vw + 40 || cy < -40 || cy > vh + 40) continue;
          ctx.fillStyle = '#f8fafc';
          ctx.strokeStyle = '#0f172a';
          ctx.lineWidth = Math.max(1, 1.4 * z);
          ctx.beginPath();
          ctx.arc(cx, cy, Math.max(3, 5.2 * z), 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
          ctx.strokeStyle = col;
          ctx.lineWidth = Math.max(1.2, 2 * z);
          ctx.beginPath();
          ctx.arc(cx, cy, Math.max(2, 3.4 * z), 0, Math.PI * 2);
          ctx.stroke();
        }
        // Trains: fleet evenly spaced in time on one timetable
        const fleet = Math.max(1, line.fleetSize ?? 1);
        const total = run.cum[run.cum.length - 1];
        for (let v = 0; v < fleet; v++) {
          sampleServiceProfile(run.profile, timeSec + lIdx * 3.1 + (v / fleet) * run.profile.cycle, ugSample);
          for (let car = 0; car < 3; car++) {
            const cs = clamp(ugSample.s - ugSample.dir * car * 0.42, 0, total);
            metroPointAt(run, cs, state.tiles, pt);
            const sp = tileToScreenElevated(pt.x, pt.y, pt.elev, cam, vw, vh);
            const px = sp.x;
            const py = sp.y + hh + subwayY + lane;
            ctx.fillStyle = car === 0 ? '#fef08a' : col;
            ctx.strokeStyle = '#0f172a';
            ctx.lineWidth = Math.max(0.8, 1 * z);
            ctx.beginPath();
            ctx.arc(px, py, Math.max(1.8, 3.2 * z), 0, Math.PI * 2);
            ctx.fill();
            ctx.stroke();
          }
          if (ugSample.dwelling) {
            // Doors-open glow while it waits at the platform
            metroPointAt(run, ugSample.s, state.tiles, pt);
            const sp = tileToScreenElevated(pt.x, pt.y, pt.elev, cam, vw, vh);
            ctx.fillStyle = 'rgba(254, 240, 138, 0.28)';
            ctx.beginPath();
            ctx.arc(sp.x, sp.y + hh + subwayY + lane, Math.max(4, 8 * z), 0, Math.PI * 2);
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
  ctx.save();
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
