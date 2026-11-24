import {
  BridgeKind,
  CameraRotation,
  CardinalDir8,
  Season,
  TILE_H,
  TILE_W,
  Tile,
} from '../types.ts';
import type { WorldState } from '../sim/engine.ts';
import { getEffectiveRoadStyle, isMultiTileFrontCorner } from '../sim/constants.ts';
import { viewStepToWorldDelta } from './isoMath.ts';

function isoPt(
  sx: number,
  sy: number,
  w: number,
  h: number,
  du: number,
  dv: number,
  yLift = 0
): [number, number] {
  const cx = sx;
  const cy = sy + h * 0.5;
  return [cx + (du - dv) * w, cy + (du + dv) * h - yLift];
}

function isRoadNetworkTile(t: Tile | undefined): boolean {
  if (!t) return false;
  return (
    t.structure === 'road' ||
    t.structure === 'bridge' ||
    t.structure === 'drawbridge' ||
    t.structure === 'roundabout' ||
    t.structure === 'toll_booth' ||
    t.structure === 'highway_ramp' ||
    t.structure === 'highway_interchange' ||
    t.structure === 'pedestrian_street' ||
    t.structure === 'gate' ||
    Boolean(t.elevatedDeck?.kind === 'highway')
  );
}

/**
 * Computes 4 orthogonal view-space bits (N=1, E=2, S=4, W=8) +
 * 4 diagonal view-space bits (NE=1, SE=2, SW=4, NW=8), merging virtual drag previews if supplied.
 */
export function computeRoadBitmask8(
  state: WorldState,
  x: number,
  y: number,
  rot: CameraRotation,
  virtualLookup?: (tx: number, ty: number) => Tile | null
): { orthoMask: number; diagMask: number } {
  const getTile = (du: number, dv: number): Tile | undefined => {
    const d = viewStepToWorldDelta(du, dv, rot);
    const nx = x + d.dx;
    const ny = y + d.dy;
    return virtualLookup?.(nx, ny) ?? state.tiles[ny]?.[nx];
  };

  let orthoMask = 0;
  if (isRoadNetworkTile(getTile(0, -1))) orthoMask |= 1;
  if (isRoadNetworkTile(getTile(1, 0))) orthoMask |= 2;
  if (isRoadNetworkTile(getTile(0, 1))) orthoMask |= 4;
  if (isRoadNetworkTile(getTile(-1, 0))) orthoMask |= 8;

  const self = virtualLookup?.(x, y) ?? state.tiles[y]?.[x];
  const worldDiag = self?.diagEdges ?? 0;
  const viewBitForWorldDelta = (dx: number, dy: number): number => {
    // Rotate world delta by +rot to find view diagonal quadrant
    if (dx === 1 && dy === -1) return 1; // world NE
    if (dx === 1 && dy === 1) return 2; // world SE
    if (dx === -1 && dy === 1) return 4; // world SW
    if (dx === -1 && dy === -1) return 8; // world NW
    return 0;
  };

  let diagMask = 0;
  for (const [du, dv, viewBit] of [
    [1, -1, 1],
    [1, 1, 2],
    [-1, 1, 4],
    [-1, -1, 8],
  ] as const) {
    const wd = viewStepToWorldDelta(du, dv, rot);
    const wBit = viewBitForWorldDelta(wd.dx, wd.dy);
    const nt = getTile(du, dv);
    if ((worldDiag & wBit) !== 0 || (nt && (nt.diagEdges ?? 0) !== 0 && isRoadNetworkTile(nt))) {
      diagMask |= viewBit;
    }
  }

  return { orthoMask, diagMask };
}

/**
 * Renders 45-degree diagonal road ribbons connecting reciprocal diagonal neighbors cleanly.
 */
export function drawDiagonalRoadRibbon(
  ctx: CanvasRenderingContext2D,
  sx: number,
  sy: number,
  w: number,
  h: number,
  z: number,
  diagMask: number,
  roadCol: string,
  curbCol: string,
  dashCol: string
): void {
  if (diagMask === 0) return;
  const cx = sx;
  const cy = sy + h * 0.5;
  // Corner vertices in view space corresponding to view NE, SE, SW, NW diagonal steps
  const dirs: Array<[number, number, number]> = [
    [1, 0.25, -0.25],  // NE corner vertex
    [2, 0.25, 0.25],   // SE corner vertex
    [4, -0.25, 0.25],  // SW corner vertex
    [8, -0.25, -0.25], // NW corner vertex
  ];

  ctx.save();
  ctx.lineCap = 'round';
  for (const [bit, du, dv] of dirs) {
    if ((diagMask & bit) === 0) continue;
    const [ex, ey] = isoPt(sx, sy, w, h, du, dv);
    ctx.strokeStyle = curbCol;
    ctx.lineWidth = Math.max(4, 11.5 * z);
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.lineTo(ex, ey);
    ctx.stroke();

    ctx.strokeStyle = roadCol;
    ctx.lineWidth = Math.max(2.8, 8.6 * z);
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.lineTo(ex, ey);
    ctx.stroke();

    if (z >= 0.65) {
      ctx.strokeStyle = dashCol;
      ctx.lineWidth = Math.max(0.7, 1.0 * z);
      ctx.setLineDash([3 * z, 3 * z]);
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.lineTo(ex, ey);
      ctx.stroke();
      ctx.setLineDash([]);
    }
  }
  ctx.restore();
}

function worldDirToViewAngleRad(dir: CardinalDir8, rot: CameraRotation): number {
  const worldVecs: Record<CardinalDir8, [number, number]> = {
    0: [0, -1],
    1: [1, -1],
    2: [1, 0],
    3: [1, 1],
    4: [0, 1],
    5: [-1, 1],
    6: [-1, 0],
    7: [-1, -1],
  };
  const [wx, wy] = worldVecs[dir];
  // Screen vector for world (wx, wy) under rotation:
  let vu = wx;
  let vv = wy;
  if (rot === 1) {
    vu = -wy;
    vv = wx;
  } else if (rot === 2) {
    vu = -wx;
    vv = -wy;
  } else if (rot === 3) {
    vu = wy;
    vv = -wx;
  }
  const scrX = (vu - vv) * TILE_W * 0.5;
  const scrY = (vu + vv) * TILE_H * 0.5;
  return Math.atan2(scrY, scrX);
}

/**
 * Renders SC3K special road details: One-Way painted arrows, 4-Lane medians, Roundabout islands,
 * Toll Gantries, Manual Bus/Tram glass shelters, and Road Pothole wear.
 */
export function drawSpecialRoadDetails(
  ctx: CanvasRenderingContext2D,
  t: Tile,
  sx: number,
  sy: number,
  w: number,
  h: number,
  z: number,
  rot: CameraRotation,
  nightFactor: number,
  season: Season,
  orthoMask?: number
): void {
  const cx = sx;
  const cy = sy + h * 0.5;
  const style = getEffectiveRoadStyle(t);

  // Potholes & asphalt alligator cracks on poorly maintained roads
  if ((t.roadCondition ?? 100) < 60 && t.elevation > 0 && z >= 0.65) {
    ctx.fillStyle = '#1f2937';
    ctx.beginPath();
    ctx.ellipse(cx - 2.6 * z, cy + 0.8 * z, 1.9 * z, 0.9 * z, 0.2, 0, Math.PI * 2);
    ctx.ellipse(cx + 3.1 * z, cy - 0.6 * z, 1.4 * z, 0.7 * z, -0.3, 0, Math.PI * 2);
    ctx.fill();
  }

  // One-Way parallel dual-lane white directional arrows strictly aligned to t.roadDir
  if (style === 'one_way' && t.roadDir !== undefined && z >= 0.52) {
    const ang = worldDirToViewAngleRad(t.roadDir, rot);
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(ang);
    ctx.strokeStyle = 'rgba(248, 250, 252, 0.94)';
    ctx.fillStyle = 'rgba(248, 250, 252, 0.94)';
    ctx.lineWidth = Math.max(0.95, 1.25 * z);
    for (const laneY of [-2.0 * z, 2.0 * z]) {
      ctx.beginPath();
      ctx.moveTo(-4.8 * z, laneY);
      ctx.lineTo(2.4 * z, laneY);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(4.6 * z, laneY);
      ctx.lineTo(1.6 * z, laneY - 1.55 * z);
      ctx.lineTo(1.6 * z, laneY + 1.55 * z);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();
  }

  // 4-Lane Boulevard continuous green median island with shade trees & dashed outer lanes
  if (style === 'avenue_4lane' && t.structure !== 'roundabout' && z >= 0.5) {
    const hasNS = orthoMask !== undefined ? (orthoMask & (1 | 4)) !== 0 : false;
    const hasWE = orthoMask !== undefined ? (orthoMask & (2 | 8)) !== 0 : false;
    const axisAng =
      t.roadDir !== undefined
        ? worldDirToViewAngleRad(t.roadDir, rot)
        : hasNS && !hasWE
          ? Math.atan2(TILE_H, -TILE_W)
          : Math.atan2(TILE_H, TILE_W);
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(axisAng);
    if (z >= 0.6) {
      ctx.strokeStyle = 'rgba(248, 250, 252, 0.72)';
      ctx.lineWidth = Math.max(0.65, 0.85 * z);
      ctx.setLineDash([2.0 * z, 2.0 * z]);
      for (const ly of [-3.4 * z, 3.4 * z]) {
        ctx.beginPath();
        ctx.moveTo(-8.5 * z, ly);
        ctx.lineTo(8.5 * z, ly);
        ctx.stroke();
      }
      ctx.setLineDash([]);
    }
    ctx.fillStyle = season === 'Winter' ? '#cbd5e1' : '#3f7a44';
    ctx.fillRect(-7.5 * z, -1.55 * z, 15 * z, 3.1 * z);
    ctx.strokeStyle = '#e5dfc8';
    ctx.lineWidth = Math.max(0.6, 0.75 * z);
    ctx.strokeRect(-7.5 * z, -1.55 * z, 15 * z, 3.1 * z);
    ctx.restore();

    if (season !== 'Winter' && z >= 0.65) {
      const cos = Math.cos(axisAng);
      const sin = Math.sin(axisAng);
      for (const d of [-4.2 * z, 4.2 * z]) {
        const txp = cx + d * cos;
        const typ = cy + d * sin - 1.8 * z;
        ctx.fillStyle = '#245e29';
        ctx.beginPath();
        ctx.arc(txp, typ, 1.9 * z, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#68b454';
        ctx.beginPath();
        ctx.arc(txp - 0.5 * z, typ - 0.5 * z, 1.15 * z, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }

  // Plate 2 Civic Roundabout: charcoal rotary + white dashed lane + limestone apron + stone fountain
  if (t.structure === 'roundabout') {
    ctx.fillStyle = '#dbd2c2';
    ctx.beginPath();
    ctx.ellipse(cx, cy, 18.2 * z, 9.2 * z, 0, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#374151';
    ctx.beginPath();
    ctx.ellipse(cx, cy, 16.8 * z, 8.5 * z, 0, 0, Math.PI * 2);
    ctx.fill();
    if (z >= 0.6) {
      ctx.strokeStyle = 'rgba(248, 250, 252, 0.78)';
      ctx.lineWidth = Math.max(0.7, 0.95 * z);
      ctx.setLineDash([2.4 * z, 2.2 * z]);
      ctx.beginPath();
      ctx.ellipse(cx, cy, 12.6 * z, 6.35 * z, 0, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
    }

    // Inner stone curb, lush turf ring & floral beds
    ctx.fillStyle = season === 'Winter' ? '#e2e8f0' : '#4d8b46';
    ctx.beginPath();
    ctx.ellipse(cx, cy, 8.4 * z, 4.2 * z, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#e5dfc8';
    ctx.lineWidth = Math.max(0.75, 1.0 * z);
    ctx.stroke();

    // Central tiered stone fountain + sparkling water basin
    ctx.fillStyle = '#d6d3d1';
    ctx.beginPath();
    ctx.ellipse(cx, cy, 4.8 * z, 2.4 * z, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#38bdf8';
    ctx.beginPath();
    ctx.ellipse(cx, cy - 0.35 * z, 3.6 * z, 1.75 * z, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#e2e8f0';
    ctx.fillRect(cx - 1.1 * z, cy - 4.2 * z, 2.2 * z, 3.8 * z);
    ctx.fillStyle = '#f8fafc';
    ctx.beginPath();
    ctx.arc(cx, cy - 4.7 * z, Math.max(0.95, 1.45 * z), 0, Math.PI * 2);
    ctx.fill();
  }

  // Toll Booth Gantry
  if (t.structure === 'toll_booth') {
    ctx.fillStyle = '#334155';
    ctx.fillRect(cx - 9.5 * z, cy - 8.5 * z, 2.4 * z, 9.0 * z);
    ctx.fillRect(cx + 7.1 * z, cy - 8.5 * z, 2.4 * z, 9.0 * z);
    ctx.fillStyle = '#d97706';
    ctx.fillRect(cx - 10.5 * z, cy - 10.2 * z, 21 * z, 3.2 * z);
    ctx.fillStyle = '#f8fafc';
    ctx.fillRect(cx - 3.6 * z, cy - 5.2 * z, 7.2 * z, 4.2 * z);
    ctx.fillStyle = nightFactor > 0.25 ? '#4ade80' : '#22c55e';
    ctx.beginPath();
    ctx.arc(cx, cy - 8.6 * z, Math.max(0.9, 1.4 * z), 0, Math.PI * 2);
    ctx.fill();
  }

  // Manual Bus / Tram Shelters
  if (t.manualStopKind && z >= 0.55) {
    const isTram = t.manualStopKind === 'tram';
    const [bx, by] = isoPt(sx, sy, w, h, -0.32, 0.22);
    ctx.fillStyle = 'rgba(15, 23, 42, 0.72)';
    ctx.fillRect(bx - 2.6 * z, by - 4.0 * z, 5.2 * z, 3.5 * z);
    ctx.fillStyle = isTram ? '#f59e0b' : '#2563eb';
    ctx.fillRect(bx - 3.1 * z, by - 4.8 * z, 6.2 * z, 1.2 * z);
    ctx.fillStyle = nightFactor > 0.2 ? '#fef08a' : '#bae6fd';
    ctx.fillRect(bx - 2.0 * z, by - 3.3 * z, 4.0 * z, 2.1 * z);
  }
}

/**
 * Renders distinct SimCity 3000 Bridge Architecture for all 6 BridgeKind archetypes.
 */
export function drawBridgeArchetype(
  ctx: CanvasRenderingContext2D,
  sx: number,
  sy: number,
  w: number,
  h: number,
  z: number,
  kind: BridgeKind,
  nN: boolean,
  nS: boolean,
  nW: boolean,
  nE: boolean,
  nightFactor: number,
  drawbridgeOpen = false
): void {
  const cx = sx;
  const cy = sy + h * 0.5;
  const alongEW = nW || nE || (!nN && !nS);
  const deckY = cy - (kind === 'suspension' || kind === 'steel_truss' ? 9.5 : 5.5) * z;

  // Water pier reflection shadow
  ctx.fillStyle = 'rgba(8, 22, 40, 0.36)';
  ctx.beginPath();
  ctx.ellipse(cx + 3 * z, cy + 2 * z, 11 * z, 4.5 * z, 0, 0, Math.PI * 2);
  ctx.fill();

  // Edge-to-edge continuous deck span endpoints (-0.26..+0.26 in view diamond midpoints) so multi-tile bridges join seamlessly
  const spanX0 = cx - w * 0.27;
  const spanY0 = alongEW ? deckY - h * 0.27 : deckY + h * 0.27;
  const spanX1 = cx + w * 0.27;
  const spanY1 = alongEW ? deckY + h * 0.27 : deckY - h * 0.27;

  if (kind === 'wooden_trestle') {
    ctx.strokeStyle = '#78350f';
    ctx.lineWidth = Math.max(1.2, 2.2 * z);
    for (const px of [cx - 6 * z, cx, cx + 6 * z]) {
      ctx.beginPath();
      ctx.moveTo(px, deckY + 2 * z);
      ctx.lineTo(px, cy + 3 * z);
      ctx.stroke();
    }
    ctx.strokeStyle = '#92400e';
    ctx.lineWidth = Math.max(3, 6.2 * z);
    ctx.beginPath();
    ctx.moveTo(spanX0, spanY0);
    ctx.lineTo(spanX1, spanY1);
    ctx.stroke();
  } else if (kind === 'causeway' || kind === 'stone_arch') {
    ctx.fillStyle = kind === 'causeway' ? '#7a8492' : '#b8b0a2';
    ctx.fillRect(cx - 10.5 * z, deckY, 21 * z, cy - deckY + 2 * z);
    if (kind === 'stone_arch') {
      ctx.fillStyle = '#184e77';
      ctx.beginPath();
      ctx.arc(cx, cy + 2 * z, 5.6 * z, Math.PI, 0);
      ctx.fill();
      ctx.strokeStyle = '#e2ddd3';
      ctx.lineWidth = Math.max(0.9, 1.3 * z);
      ctx.beginPath();
      ctx.arc(cx, cy + 2 * z, 6.2 * z, Math.PI, 0);
      ctx.stroke();
    }
    ctx.strokeStyle = '#d6cfc2';
    ctx.lineWidth = Math.max(3.6, 7.6 * z);
    ctx.beginPath();
    ctx.moveTo(spanX0, spanY0);
    ctx.lineTo(spanX1, spanY1);
    ctx.stroke();
    ctx.strokeStyle = '#4b5563';
    ctx.lineWidth = Math.max(2.2, 4.8 * z);
    ctx.beginPath();
    ctx.moveTo(spanX0, spanY0);
    ctx.lineTo(spanX1, spanY1);
    ctx.stroke();
  } else if (kind === 'drawbridge') {
    ctx.fillStyle = '#57534e';
    ctx.fillRect(cx - 11 * z, deckY - 6 * z, 3.2 * z, cy - deckY + 8 * z);
    ctx.fillRect(cx + 7.8 * z, deckY - 6 * z, 3.2 * z, cy - deckY + 8 * z);
    ctx.strokeStyle = '#d6cfc2';
    ctx.lineWidth = Math.max(3.2, 6.2 * z);
    ctx.beginPath();
    if (drawbridgeOpen) {
      ctx.moveTo(spanX0, spanY0);
      ctx.lineTo(cx - 2 * z, deckY - 9 * z);
      ctx.moveTo(spanX1, spanY1);
      ctx.lineTo(cx + 2 * z, deckY - 9 * z);
    } else {
      ctx.moveTo(spanX0, spanY0);
      ctx.lineTo(spanX1, spanY1);
    }
    ctx.stroke();
  } else if (kind === 'steel_truss') {
    // Dressed stone water pier centered cleanly beneath span
    ctx.fillStyle = '#9ca3af';
    ctx.fillRect(cx - 3.6 * z, deckY, 7.2 * z, cy - deckY + 2.5 * z);
    // Steel-blue deck slab + dark roadway
    ctx.strokeStyle = '#647c96';
    ctx.lineWidth = Math.max(3.6, 7.6 * z);
    ctx.beginPath();
    ctx.moveTo(spanX0, spanY0);
    ctx.lineTo(spanX1, spanY1);
    ctx.stroke();
    ctx.strokeStyle = '#374151';
    ctx.lineWidth = Math.max(2.2, 4.8 * z);
    ctx.beginPath();
    ctx.moveTo(spanX0, spanY0);
    ctx.lineTo(spanX1, spanY1);
    ctx.stroke();
    // Twin parabolic metallic steel-blue overhead arch ribs & diagonal lattice bracing
    const apexY = deckY - 14.5 * z;
    ctx.strokeStyle = '#cbd5e1';
    ctx.lineWidth = Math.max(1.2, 1.8 * z);
    for (const offY of [-2.4 * z, 1.4 * z]) {
      ctx.beginPath();
      ctx.moveTo(spanX0, spanY0 + offY);
      ctx.quadraticCurveTo(cx, apexY + offY, spanX1, spanY1 + offY);
      ctx.stroke();
    }
    ctx.strokeStyle = '#647c96';
    ctx.lineWidth = Math.max(0.85, 1.15 * z);
    for (let i = 1; i <= 5; i++) {
      const f = i / 6;
      const rx = spanX0 + (spanX1 - spanX0) * f;
      const ryDeck = spanY0 + (spanY1 - spanY0) * f;
      const archLift = 4 * f * (1 - f) * 14.5 * z;
      ctx.beginPath();
      ctx.moveTo(rx, ryDeck);
      ctx.lineTo(rx, ryDeck - archLift);
      ctx.stroke();
      if (i < 5) {
        const nf = (i + 1) / 6;
        const nrx = spanX0 + (spanX1 - spanX0) * nf;
        const nryDeck = spanY0 + (spanY1 - spanY0) * nf;
        const nLift = 4 * nf * (1 - nf) * 14.5 * z;
        ctx.beginPath();
        ctx.moveTo(rx, ryDeck - archLift);
        ctx.lineTo(nrx, nryDeck);
        ctx.moveTo(rx, ryDeck);
        ctx.lineTo(nrx, nryDeck - nLift);
        ctx.stroke();
      }
    }
  } else if (kind === 'suspension') {
    // Concrete water piers
    ctx.fillStyle = '#94a3b8';
    ctx.fillRect(cx - 4.2 * z, deckY, 8.4 * z, cy - deckY + 2 * z);
    // Concrete bridge deck + asphalt roadway + dashed center stripe
    ctx.strokeStyle = '#cbd5e1';
    ctx.lineWidth = Math.max(4.0, 8.4 * z);
    ctx.beginPath();
    ctx.moveTo(spanX0, spanY0);
    ctx.lineTo(spanX1, spanY1);
    ctx.stroke();
    ctx.strokeStyle = '#374151';
    ctx.lineWidth = Math.max(2.6, 5.6 * z);
    ctx.beginPath();
    ctx.moveTo(spanX0, spanY0);
    ctx.lineTo(spanX1, spanY1);
    ctx.stroke();
    if (z >= 0.6) {
      ctx.strokeStyle = 'rgba(248, 250, 252, 0.85)';
      ctx.lineWidth = Math.max(0.7, 0.9 * z);
      ctx.setLineDash([2.0 * z, 2.0 * z]);
      ctx.beginPath();
      ctx.moveTo(spanX0, spanY0);
      ctx.lineTo(spanX1, spanY1);
      ctx.stroke();
      ctx.setLineDash([]);
    }
    // Tall International Orange Twin H-Towers (#C84228 / #E05A3A) with 3 cross-beams
    const towerTopY = deckY - 24 * z;
    ctx.fillStyle = '#c84228';
    ctx.fillRect(cx - 3.8 * z, towerTopY, 2.3 * z, 25 * z);
    ctx.fillRect(cx + 1.5 * z, towerTopY, 2.3 * z, 25 * z);
    for (const beamOff of [3.5 * z, 9.5 * z, 15.5 * z]) {
      ctx.fillStyle = '#e05a3a';
      ctx.fillRect(cx - 3.8 * z, towerTopY + beamOff, 7.6 * z, 1.8 * z);
    }
    // Vertical suspender wires from parabolic catenary cables down to roadway deck
    const cablePts = (f: number): [number, number] => {
      const lx = f <= 0.5 ? spanX0 + (cx - spanX0) * (f * 2) : cx + (spanX1 - cx) * ((f - 0.5) * 2);
      const u = f <= 0.5 ? 1 - f * 2 : (f - 0.5) * 2;
      const ly = towerTopY + 1.2 * z + u * u * (deckY - towerTopY - 2 * z);
      return [lx, ly];
    };
    ctx.strokeStyle = 'rgba(226, 232, 240, 0.72)';
    ctx.lineWidth = Math.max(0.55, 0.75 * z);
    for (const f of [0.14, 0.26, 0.38, 0.62, 0.74, 0.86]) {
      const [kx, ky] = cablePts(f);
      const rx = spanX0 + (spanX1 - spanX0) * f;
      const ry = spanY0 + (spanY1 - spanY0) * f;
      ctx.beginPath();
      ctx.moveTo(kx, ky);
      ctx.lineTo(rx, ry);
      ctx.stroke();
    }
    // Parabolic International Orange main catenary cables
    ctx.strokeStyle = '#e05a3a';
    ctx.lineWidth = Math.max(1.1, 1.5 * z);
    ctx.beginPath();
    ctx.moveTo(spanX0, spanY0);
    ctx.quadraticCurveTo(cx - 8 * z, towerTopY + 3 * z, cx, towerTopY + 1.2 * z);
    ctx.quadraticCurveTo(cx + 8 * z, towerTopY + 3 * z, spanX1, spanY1);
    ctx.stroke();
    if (nightFactor > 0.25) {
      ctx.fillStyle = '#ef4444';
      ctx.beginPath();
      ctx.arc(cx, towerTopY - 1.2 * z, Math.max(1.0, 1.5 * z), 0, Math.PI * 2);
      ctx.fill();
    }
  }
}

/**
 * Renders 2-tile-wide grade-separated Elevated Highways & El-Rail viaducts on concrete H-frame piers.
 */
export function drawElevatedDeckOverlay(
  ctx: CanvasRenderingContext2D,
  t: Tile,
  sx: number,
  sy: number,
  w: number,
  h: number,
  z: number,
  rot: CameraRotation,
  nightFactor: number,
  deckConn?: { nN: boolean; nS: boolean; nW: boolean; nE: boolean }
): void {
  const deck = t.elevatedDeck;
  if (!deck) return;
  const cx = sx;
  const cy = sy + h * 0.5;
  const lift = 13.5 * z;
  const hw = w * 0.5;
  const hh = h * 0.5;

  // Determine connected arms (fallback to roadDir orientation if deckConn omitted)
  let nN = deckConn?.nN ?? false;
  let nS = deckConn?.nS ?? false;
  let nW = deckConn?.nW ?? false;
  let nE = deckConn?.nE ?? false;
  if (!nN && !nS && !nW && !nE) {
    const dir = deck.roadDir ?? 2;
    const rotated = ((dir + rot * 2) % 8 + 8) % 8;
    if (rotated === 0 || rotated === 4) {
      nN = true;
      nS = true;
    } else {
      nW = true;
      nE = true;
    }
  }

  const ptU = (u: number, v: number, yOff = 0): [number, number] => [
    cx + (u - v) * hw,
    cy - lift + yOff + (u + v) * hh,
  ];
  const fillDeckQuad = (u0: number, u1: number, v0: number, v1: number, col: string, yOff = 0) => {
    const p0 = ptU(u0, v0, yOff);
    const p1 = ptU(u1, v0, yOff);
    const p2 = ptU(u1, v1, yOff);
    const p3 = ptU(u0, v1, yOff);
    ctx.beginPath();
    ctx.moveTo(p0[0], p0[1]);
    ctx.lineTo(p1[0], p1[1]);
    ctx.lineTo(p2[0], p2[1]);
    ctx.lineTo(p3[0], p3[1]);
    ctx.closePath();
    ctx.fillStyle = col;
    ctx.fill();
  };
  const strokeCorridorBand = (k: number, col: string, yOff = 0) => {
    fillDeckQuad(-k, k, -k, k, col, yOff);
    if (nW) fillDeckQuad(-0.52, -k, -k, k, col, yOff);
    if (nE) fillDeckQuad(k, 0.52, -k, k, col, yOff);
    if (nN) fillDeckQuad(-k, k, -0.52, -k, col, yOff);
    if (nS) fillDeckQuad(-k, k, k, 0.52, col, yOff);
  };

  // Crisp SE cast shadow falling onto surface roads/canals/rails below
  ctx.fillStyle = 'rgba(10, 18, 32, 0.30)';
  ctx.beginPath();
  ctx.ellipse(cx + 5 * z, cy + 3 * z, hw * 0.85, hh * 0.85, 0, 0, Math.PI * 2);
  ctx.fill();

  if (deck.kind === 'highway') {
    const kSlab = 0.44;
    const kRoad = 0.36;
    const boxD = 3.4 * z;

    // Grounded concrete H-frame piers
    ctx.fillStyle = '#64748b';
    ctx.fillRect(cx - 7.5 * z, cy - lift + boxD - 0.5 * z, 2.4 * z, lift - boxD + 2 * z);
    ctx.fillRect(cx + 5.1 * z, cy - lift + boxD - 0.5 * z, 2.4 * z, lift - boxD + 2 * z);

    // Concrete box-girder underside fascia walls along visible SE/SW faces
    strokeCorridorBand(kSlab, '#64748b', boxD);
    // Shaded underside step
    const drawSideWall = (uA: number, vA: number, uB: number, vB: number, col: string) => {
      const tA = ptU(uA, vA, 0);
      const tB = ptU(uB, vB, 0);
      const bA = ptU(uA, vA, boxD);
      const bB = ptU(uB, vB, boxD);
      ctx.beginPath();
      ctx.moveTo(tA[0], tA[1]);
      ctx.lineTo(tB[0], tB[1]);
      ctx.lineTo(bB[0], bB[1]);
      ctx.lineTo(bA[0], bA[1]);
      ctx.closePath();
      ctx.fillStyle = col;
      ctx.fill();
    };
    if (nW || nE) {
      drawSideWall(nW ? -0.52 : -kSlab, kSlab, nE ? 0.52 : kSlab, kSlab, '#94a3b8');
    }
    if (nN || nS) {
      drawSideWall(kSlab, nN ? -0.52 : -kSlab, kSlab, nS ? 0.52 : kSlab, '#64748b');
    }

    // Continuous white/grey concrete barrier parapet deck + dual dark asphalt carriageways
    strokeCorridorBand(kSlab, '#cbd5e1', 0);
    strokeCorridorBand(kRoad, '#4b5563', 0);

    // Continuous concrete median strip & dashed white lane dividers
    strokeCorridorBand(0.045, '#e2e8f0', 0);
    if (z >= 0.55) {
      ctx.save();
      ctx.strokeStyle = 'rgba(248, 250, 252, 0.86)';
      ctx.lineWidth = Math.max(0.7, 0.9 * z);
      ctx.setLineDash([2.2 * z, 2.2 * z]);
      for (const laneOff of [-0.19, 0.19]) {
        if (nW || nE) {
          const [l0x, l0y] = ptU(nW ? -0.52 : -0.1, laneOff, 0);
          const [l1x, l1y] = ptU(nE ? 0.52 : 0.1, laneOff, 0);
          ctx.beginPath();
          ctx.moveTo(l0x, l0y);
          ctx.lineTo(l1x, l1y);
          ctx.stroke();
        }
        if (nN || nS) {
          const [l0x, l0y] = ptU(laneOff, nN ? -0.52 : -0.1, 0);
          const [l1x, l1y] = ptU(laneOff, nS ? 0.52 : 0.1, 0);
          ctx.beginPath();
          ctx.moveTo(l0x, l0y);
          ctx.lineTo(l1x, l1y);
          ctx.stroke();
        }
      }
      ctx.restore();
    }

    if (nightFactor > 0.25) {
      ctx.fillStyle = '#fef08a';
      ctx.fillRect(cx - 1 * z, cy - lift - 2 * z, 2 * z, 1.2 * z);
    }
  } else {
    // Plate 4 El-Rail arched stone masonry viaduct piers + continuous ballasted rail deck
    ctx.fillStyle = '#78716c';
    ctx.fillRect(cx - 8.5 * z, cy - lift + 2 * z, 17 * z, lift);
    ctx.fillStyle = '#1e293b';
    ctx.beginPath();
    ctx.arc(cx, cy + 1.8 * z, 5.2 * z, Math.PI, 0);
    ctx.fill();

    strokeCorridorBand(0.32, '#d6cfc2', 0);
    strokeCorridorBand(0.24, '#57534e', 0);

    // Continuous twin steel rails + amber third rail along connected arms
    for (const [col, off] of [
      ['#cbd5e1', -0.1],
      ['#cbd5e1', 0.1],
      ['#f59e0b', 0],
    ] as const) {
      ctx.strokeStyle = col;
      ctx.lineWidth = Math.max(0.75, (off === 0 ? 0.9 : 1.15) * z);
      if (nW || nE) {
        const [p0x, p0y] = ptU(nW ? -0.52 : 0, off, 0);
        const [p1x, p1y] = ptU(nE ? 0.52 : 0, off, 0);
        ctx.beginPath();
        ctx.moveTo(p0x, p0y);
        ctx.lineTo(p1x, p1y);
        ctx.stroke();
      }
      if (nN || nS) {
        const [p0x, p0y] = ptU(off, nN ? -0.52 : 0, 0);
        const [p1x, p1y] = ptU(off, nS ? 0.52 : 0, 0);
        ctx.beginPath();
        ctx.moveTo(p0x, p0y);
        ctx.lineTo(p1x, p1y);
        ctx.stroke();
      }
    }
  }
}

/**
 * Renders Plate 3 sculpted concrete twin-bore mountain tunnel portals & wing walls.
 */
export function drawTunnelPortalFace(
  ctx: CanvasRenderingContext2D,
  t: Tile,
  sx: number,
  sy: number,
  h: number,
  z: number,
  rot: CameraRotation
): void {
  const tube = t.tunnelTube;
  if (!tube?.isPortal) return;
  const cx = sx;
  const cy = sy + h * 0.5;
  const ang = worldDirToViewAngleRad(tube.portalDir ?? 2, rot);
  ctx.save();
  ctx.translate(cx, cy);
  // Concrete beveled wing walls & headwall block
  ctx.fillStyle = '#94a3b8';
  ctx.beginPath();
  ctx.moveTo(-13.5 * z, 1 * z);
  ctx.lineTo(-10.5 * z, -12.5 * z);
  ctx.lineTo(10.5 * z, -12.5 * z);
  ctx.lineTo(13.5 * z, 1 * z);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = '#cbd5e1';
  ctx.fillRect(-10.5 * z, -12.5 * z, 21 * z, 2.4 * z);

  // Twin recessed arched bores
  for (const bx of [-4.6 * z, 4.6 * z]) {
    ctx.fillStyle = '#0f172a';
    ctx.beginPath();
    ctx.arc(bx, 0.5 * z, 3.6 * z, Math.PI, 0);
    ctx.fill();
    ctx.strokeStyle = '#e2e8f0';
    ctx.lineWidth = Math.max(0.75, 1.0 * z);
    ctx.beginPath();
    ctx.arc(bx, 0.5 * z, 4.1 * z, Math.PI + 0.1, -0.1);
    ctx.stroke();
  }
  ctx.rotate(ang);
  ctx.fillStyle = 'rgba(254, 240, 138, 0.35)';
  ctx.fillRect(-2 * z, -1 * z, 6 * z, 2 * z);
  ctx.restore();
}

/**
 * Renders new SC3K Transport & Infrastructure structures (Parking Garage, 2x1 Freight Depot,
 * Transit Portal, Highway Ramp, 3x3/4x4 Interchange, 1x1 Substation).
 */
export function drawNewTransportStructure(
  ctx: CanvasRenderingContext2D,
  t: Tile,
  sx: number,
  sy: number,
  w: number,
  h: number,
  z: number,
  rot: CameraRotation,
  nightFactor: number,
  timeSec: number
): boolean {
  const st = t.structure;
  const cx = sx;
  const cy = sy + h * 0.5;

  if (st === 'parking_garage') {
    const bw = w * 0.72;
    const bh = h * 0.72;
    const levels = 3;
    for (let lv = 0; lv < levels; lv++) {
      const yOff = lv * 4.2 * z;
      ctx.fillStyle = lv === levels - 1 ? '#94a3b8' : '#64748b';
      ctx.beginPath();
      ctx.moveTo(cx, cy - bh * 0.5 - yOff - 3 * z);
      ctx.lineTo(cx + bw * 0.5, cy - yOff - 3 * z);
      ctx.lineTo(cx, cy + bh * 0.5 - yOff - 3 * z);
      ctx.lineTo(cx - bw * 0.5, cy - yOff - 3 * z);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = '#334155';
      ctx.lineWidth = Math.max(0.7, 0.9 * z);
      ctx.stroke();
    }
    // Rooftop blue P sign
    const signY = cy - 15 * z;
    ctx.fillStyle = '#2563eb';
    ctx.fillRect(cx - 4.2 * z, signY - 5 * z, 8.4 * z, 6.2 * z);
    ctx.fillStyle = '#ffffff';
    ctx.font = `700 ${Math.max(5, Math.round(5.5 * z))}px Inter, sans-serif`;
    ctx.textAlign = 'center';
    ctx.fillText('P', cx, signY);
    return true;
  }

  if (st === 'transit_portal') {
    ctx.fillStyle = '#475569';
    ctx.fillRect(cx - 9 * z, cy - 8 * z, 18 * z, 10 * z);
    ctx.fillStyle = '#0f172a';
    ctx.beginPath();
    ctx.moveTo(cx - 5.5 * z, cy - 1 * z);
    ctx.lineTo(cx + 5.5 * z, cy - 1 * z);
    ctx.lineTo(cx + 4 * z, cy + 5 * z);
    ctx.lineTo(cx - 4 * z, cy + 5 * z);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = '#22d3ee';
    ctx.lineWidth = Math.max(1.0, 1.4 * z);
    ctx.strokeRect(cx - 6.5 * z, cy - 6.5 * z, 13 * z, 5 * z);
    return true;
  }

  if (st === 'substation') {
    // Chainlink gravel yard
    ctx.fillStyle = '#64748b';
    ctx.beginPath();
    ctx.moveTo(cx, cy - h * 0.36);
    ctx.lineTo(cx + w * 0.36, cy);
    ctx.lineTo(cx, cy + h * 0.36);
    ctx.lineTo(cx - w * 0.36, cy);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = '#94a3b8';
    ctx.stroke();
    // Twin transformer drums + ceramic insulators
    ctx.fillStyle = '#475569';
    ctx.fillRect(cx - 6 * z, cy - 7 * z, 4.5 * z, 6.5 * z);
    ctx.fillRect(cx + 1.5 * z, cy - 7 * z, 4.5 * z, 6.5 * z);
    ctx.fillStyle = '#38bdf8';
    ctx.fillRect(cx - 5 * z, cy - 9.5 * z, 2.2 * z, 2.5 * z);
    ctx.fillRect(cx + 2.6 * z, cy - 9.5 * z, 2.2 * z, 2.5 * z);
    if (nightFactor > 0.2 || Math.sin(timeSec * 4 + t.x) > 0) {
      ctx.fillStyle = '#4ade80';
      ctx.beginPath();
      ctx.arc(cx, cy - 4 * z, Math.max(0.8, 1.2 * z), 0, Math.PI * 2);
      ctx.fill();
    }
    return true;
  }

  if (st === 'highway_ramp') {
    // Grounded concrete pier & shadow
    ctx.fillStyle = 'rgba(10, 18, 32, 0.28)';
    ctx.beginPath();
    ctx.ellipse(cx + 3 * z, cy + 3 * z, 11 * z, 5 * z, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#64748b';
    ctx.fillRect(cx + 5 * z, cy - 6 * z, 2.4 * z, 8 * z);
    // Concrete parapet edges + sloped asphalt ramp deck
    ctx.fillStyle = '#cbd5e1';
    ctx.beginPath();
    ctx.moveTo(cx - 11.5 * z, cy + 2.5 * z);
    ctx.lineTo(cx + 10.5 * z, cy - 12 * z);
    ctx.lineTo(cx + 13.5 * z, cy - 5.5 * z);
    ctx.lineTo(cx - 8.5 * z, cy + 7.5 * z);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#4b5563';
    ctx.beginPath();
    ctx.moveTo(cx - 10 * z, cy + 2 * z);
    ctx.lineTo(cx + 10 * z, cy - 10.8 * z);
    ctx.lineTo(cx + 12 * z, cy - 6.4 * z);
    ctx.lineTo(cx - 8 * z, cy + 5.8 * z);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = 'rgba(248, 250, 252, 0.85)';
    ctx.lineWidth = Math.max(0.8, 1.0 * z);
    ctx.setLineDash([2.2 * z, 2.2 * z]);
    ctx.beginPath();
    ctx.moveTo(cx - 8 * z, cy + 3 * z);
    ctx.lineTo(cx + 10 * z, cy - 8 * z);
    ctx.stroke();
    ctx.setLineDash([]);
    return true;
  }

  if (st === 'freight_depot') {
    if (!isMultiTileFrontCorner(t, rot)) return true;
    ctx.fillStyle = '#78716c';
    ctx.fillRect(cx - 22 * z, cy - 14 * z, 44 * z, 14 * z);
    // Overhead orange gantry crane
    ctx.strokeStyle = '#ea580c';
    ctx.lineWidth = Math.max(1.5, 2.4 * z);
    ctx.beginPath();
    ctx.moveTo(cx - 16 * z, cy - 6 * z);
    ctx.lineTo(cx - 16 * z, cy - 22 * z);
    ctx.lineTo(cx + 16 * z, cy - 22 * z);
    ctx.lineTo(cx + 16 * z, cy - 6 * z);
    ctx.stroke();
    // Stacked freight containers
    ctx.fillStyle = '#2563eb';
    ctx.fillRect(cx - 12 * z, cy - 10 * z, 9 * z, 5 * z);
    ctx.fillStyle = '#dc2626';
    ctx.fillRect(cx - 1 * z, cy - 10 * z, 9 * z, 5 * z);
    ctx.fillStyle = '#16a34a';
    ctx.fillRect(cx - 8 * z, cy - 15 * z, 9 * z, 5 * z);
    return true;
  }

  if (st === 'highway_interchange') {
    if (!isMultiTileFrontCorner(t, rot)) return true;
    const mw = t.multiTileSize?.w ?? 4;
    const mh = t.multiTileSize?.h ?? 4;
    const midX = cx + ((mh - mw) * 0.5) * (w * 0.5);
    const midY = cy - ((mw + mh - 2) * 0.5) * (h * 0.5);
    const spanU = mw * 0.5;
    const spanV = mh * 0.5;
    const lowerLift = 6.5 * z;
    const upperLift = 12.0 * z;

    // Landscaped green grass infield diamond across the full cloverleaf footprint
    ctx.fillStyle = 'rgba(74, 158, 66, 0.34)';
    ctx.beginPath();
    ctx.moveTo(midX, midY - (spanU + spanV) * 0.48 * h);
    ctx.lineTo(midX + (spanU + spanV) * 0.48 * w, midY);
    ctx.lineTo(midX, midY + (spanU + spanV) * 0.48 * h);
    ctx.lineTo(midX - (spanU + spanV) * 0.48 * w, midY);
    ctx.closePath();
    ctx.fill();

    // 4 sweeping 2:1 isometric cloverleaf loop ramps with concrete barriers & asphalt
    for (const [lx, ly] of [
      [0, -h * 0.72],
      [0, h * 0.72],
      [-w * 0.52, 0],
      [w * 0.52, 0],
    ]) {
      const rx = midX + lx;
      const ry = midY - lowerLift + ly;
      ctx.strokeStyle = '#cbd5e1';
      ctx.lineWidth = Math.max(4.6, 8.2 * z);
      ctx.beginPath();
      ctx.ellipse(rx, ry, w * 0.34, h * 0.34, 0, 0, Math.PI * 2);
      ctx.stroke();
      ctx.strokeStyle = '#4b5563';
      ctx.lineWidth = Math.max(3.2, 5.8 * z);
      ctx.beginPath();
      ctx.ellipse(rx, ry, w * 0.34, h * 0.34, 0, 0, Math.PI * 2);
      ctx.stroke();
      if (z >= 0.6) {
        ctx.strokeStyle = 'rgba(248, 250, 252, 0.72)';
        ctx.lineWidth = Math.max(0.65, 0.85 * z);
        ctx.setLineDash([2 * z, 2 * z]);
        ctx.beginPath();
        ctx.ellipse(rx, ry, w * 0.34, h * 0.34, 0, 0, Math.PI * 2);
        ctx.stroke();
        ctx.setLineDash([]);
      }
    }

    // Lower highway deck (SW -> NE along V axis)
    const swX = midX - spanV * w * 0.5;
    const swY = midY + spanV * h * 0.5 - lowerLift;
    const neX = midX + spanV * w * 0.5;
    const neY = midY - spanV * h * 0.5 - lowerLift;
    ctx.lineCap = 'butt';
    ctx.strokeStyle = '#cbd5e1';
    ctx.lineWidth = Math.max(6.4, 12.6 * z);
    ctx.beginPath();
    ctx.moveTo(swX, swY);
    ctx.lineTo(neX, neY);
    ctx.stroke();
    ctx.strokeStyle = '#4b5563';
    ctx.lineWidth = Math.max(4.6, 9.6 * z);
    ctx.beginPath();
    ctx.moveTo(swX, swY);
    ctx.lineTo(neX, neY);
    ctx.stroke();

    // Grade-separated upper flyover shadow + concrete piers + continuous 2-wide deck (NW -> SE along U axis)
    const nwX = midX - spanU * w * 0.5;
    const nwY = midY - spanU * h * 0.5 - upperLift;
    const seX = midX + spanU * w * 0.5;
    const seY = midY + spanU * h * 0.5 - upperLift;
    ctx.fillStyle = 'rgba(10, 18, 32, 0.28)';
    ctx.beginPath();
    ctx.ellipse(midX + 2 * z, midY - lowerLift + 1.5 * z, 11 * z, 5.5 * z, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#788494';
    ctx.fillRect(midX - 5.2 * z, midY - upperLift, 2.4 * z, 6.2 * z);
    ctx.fillRect(midX + 2.8 * z, midY - upperLift, 2.4 * z, 6.2 * z);

    ctx.strokeStyle = '#cbd5e1';
    ctx.lineWidth = Math.max(7.0, 14.2 * z);
    ctx.beginPath();
    ctx.moveTo(nwX, nwY);
    ctx.lineTo(seX, seY);
    ctx.stroke();
    ctx.strokeStyle = '#374151';
    ctx.lineWidth = Math.max(5.2, 11.0 * z);
    ctx.beginPath();
    ctx.moveTo(nwX, nwY);
    ctx.lineTo(seX, seY);
    ctx.stroke();
    if (z >= 0.55) {
      ctx.strokeStyle = '#facc15';
      ctx.lineWidth = Math.max(0.85, 1.2 * z);
      ctx.beginPath();
      ctx.moveTo(nwX, nwY);
      ctx.lineTo(seX, seY);
      ctx.stroke();

      ctx.strokeStyle = 'rgba(248, 250, 252, 0.85)';
      ctx.lineWidth = Math.max(0.7, 0.9 * z);
      ctx.setLineDash([2.4 * z, 2.4 * z]);
      ctx.beginPath();
      ctx.moveTo(swX, swY);
      ctx.lineTo(neX, neY);
      ctx.stroke();
      ctx.setLineDash([]);
    }
    return true;
  }

  return false;
}
