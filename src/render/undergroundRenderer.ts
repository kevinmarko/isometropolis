import { CameraRotation, CameraState, TILE_H, TILE_W, Tile } from '../types.ts';
import type { WorldState } from '../sim/engine.ts';
import { tileToScreenElevated, unrotateTileIndex, VisibleViewBounds } from './isoMath.ts';
import { getEffectiveRoadStyle, hasSubwayStation, hasWaterConduit } from '../sim/constants.ts';

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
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

        const isCyanLine = (tx + ty) % 5 === 0 || (ty % 2 === 1 && state.tiles[ty]?.[tx + 1]?.subwayTunnel);
        const coreCol = isCyanLine ? '#22d3ee' : '#f472b6';
        const haloCol = isCyanLine ? 'rgba(34, 211, 238, 0.38)' : 'rgba(236, 72, 153, 0.38)';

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

    // Animated 3-car underground subway trains along metro TransitLines
    state.transitLines.forEach((line, lIdx) => {
      if (line.mode !== 'metro') return;
      const pts = line.path && line.path.length >= 2 ? line.path : [line.from, line.to];
      const raw = (((timeSec * 0.24 + lIdx * 0.31) % 1) + 1) % 1;
      const tri = raw < 0.5 ? raw * 2 : (1 - raw) * 2;
      const dirSign = raw < 0.5 ? 1 : -1;
      const lineCol = line.color || '#22d3ee';
      for (let car = 0; car < 3; car++) {
        const uPos = clamp(tri - dirSign * car * (0.45 / Math.max(1, pts.length - 1)), 0, 1);
        const scaled = uPos * (pts.length - 1);
        const i0 = clamp(Math.floor(scaled), 0, pts.length - 2);
        const frac = scaled - i0;
        const a = pts[i0];
        const b = pts[i0 + 1];
        const ea = state.tiles[a.y]?.[a.x]?.elevation ?? 1;
        const eb = state.tiles[b.y]?.[b.x]?.elevation ?? 1;
        const p1 = tileToScreenElevated(a.x, a.y, ea, cam, vw, vh);
        const p2 = tileToScreenElevated(b.x, b.y, eb, cam, vw, vh);
        const px = p1.x + (p2.x - p1.x) * frac;
        const py = p1.y + (p2.y - p1.y) * frac + hh + subwayY;
        ctx.fillStyle = car === 0 ? '#fef08a' : lineCol;
        ctx.beginPath();
        ctx.arc(px, py, Math.max(1.8, 3.4 * z), 0, Math.PI * 2);
        ctx.fill();
      }
    });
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

        if (hasWaterConduit(t) || t.structure === 'aqueduct') {
          ctx.fillStyle = 'rgba(56, 189, 248, 0.36)';
          ctx.beginPath();
          ctx.arc(cx, cy, Math.max(3.6, 6.6 * z), 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = '#0284c7';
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
    const isPowerConduitTile = (t: Tile | undefined): boolean =>
      Boolean(
        t &&
          t.powered &&
          (t.structure === 'substation' ||
            t.structure === 'road' ||
            t.structure === 'power_plant')
      );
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

        if (t.structure === 'substation' || t.structure === 'power_plant') {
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
