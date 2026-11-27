import {
  ArchLotContext,
  LotProj,
  clamp,
  drawChimneySmoke,
  drawIsoCylinder,
  drawIsoDome,
  drawIsoLotGable,
  drawIsoLotPrism,
  drawIsoSawtoothBays,
  drawLotRoofPenthouse,
  drawMiniTree,
  drawPyramidRoof,
  fillQuad,
  strokeLine,
} from './archPrimitives.ts';
import {
  drawMultiTileLotMicroProps,
  drawStreetWalkwayOrDrive,
} from '../buildingDetails.ts';
import { Season } from '../../types.ts';
import type { StyleEra } from '../styleEra.ts';

function mod1(val: number): number {
  return (((val % 1) + 1) % 1);
}

function hash01(seed: number, salt: number): number {
  const h = Math.sin(seed * 127.1 + salt * 311.7) * 43758.5453;
  return mod1(h);
}

function lotRadRx(ac: ArchLotContext, rLot: number): number {
  return Math.max(1.1, rLot * ac.tileW * 0.7071);
}

function lotRadRy(ac: ArchLotContext, rLot: number): number {
  return Math.max(0.6, rLot * ac.tileH * 0.7071);
}

/**
 * Renders a tailored ground lot pad (cobble, asphalt, slag, sawdust, quarry rock, or eco-slate)
 * with optional lane markings, cobble joints, or hazard curbing.
 */
function drawIndustrialLotPad(
  ac: ArchLotContext,
  fill: string,
  borderCol: string,
  style: 'cobble' | 'asphalt' | 'slag' | 'hazard' | 'tech' | 'sawdust' | 'quarry' | 'eco'
): void {
  const { ctx, proj, mw, mh, z, season } = ac;
  const pad = 0.03;
  fillQuad(
    ctx,
    proj(pad, pad),
    proj(mw - pad, pad),
    proj(mw - pad, mh - pad),
    proj(pad, mh - pad),
    fill,
    borderCol,
    Math.max(0.65, 0.85 * z)
  );

  if (season === 'Winter' && style !== 'slag') {
    fillQuad(
      ctx,
      proj(pad, pad),
      proj(mw - pad, pad),
      proj(mw - pad, mh - pad),
      proj(pad, mh - pad),
      'rgba(226, 232, 240, 0.34)'
    );
  }

  if (z < 0.48) return;

  if (style === 'cobble') {
    ctx.strokeStyle = 'rgba(68, 51, 36, 0.22)';
    ctx.lineWidth = Math.max(0.5, 0.6 * z);
    const stepsU = Math.min(10, Math.max(3, mw * 3));
    const stepsV = Math.min(10, Math.max(3, mh * 3));
    ctx.beginPath();
    for (let i = 1; i < stepsU; i++) {
      const u = pad + ((mw - pad * 2) * i) / stepsU;
      const p0 = proj(u, pad + 0.04);
      const p1 = proj(u, mh - pad - 0.04);
      ctx.moveTo(p0[0], p0[1]);
      ctx.lineTo(p1[0], p1[1]);
    }
    for (let j = 1; j < stepsV; j++) {
      const v = pad + ((mh - pad * 2) * j) / stepsV;
      const p0 = proj(pad + 0.04, v);
      const p1 = proj(mw - pad - 0.04, v);
      ctx.moveTo(p0[0], p0[1]);
      ctx.lineTo(p1[0], p1[1]);
    }
    ctx.stroke();
  } else if (style === 'asphalt') {
    // Crisp yellow freight yard perimeter & lane striping
    const ins = 0.09;
    ctx.strokeStyle = 'rgba(250, 204, 21, 0.55)';
    ctx.lineWidth = Math.max(0.6, 0.75 * z);
    ctx.beginPath();
    const a0 = proj(ins, mh - ins);
    const a1 = proj(mw - ins, mh - ins);
    const a2 = proj(mw - ins, ins);
    ctx.moveTo(a0[0], a0[1]);
    ctx.lineTo(a1[0], a1[1]);
    ctx.lineTo(a2[0], a2[1]);
    ctx.stroke();
  } else if (style === 'hazard') {
    // Yellow/black industrial containment curbing along front edges
    const segs = Math.max(4, (mw + mh) * 3);
    for (let i = 0; i < segs; i++) {
      const col = i % 2 === 0 ? '#facc15' : '#1e293b';
      if (i < segs * 0.5) {
        const f0 = i / (segs * 0.5);
        const f1 = (i + 1) / (segs * 0.5);
        const u0 = pad + f0 * (mw - pad * 2);
        const u1 = pad + f1 * (mw - pad * 2);
        strokeLine(ctx, proj(u0, mh - pad), proj(u1, mh - pad), col, Math.max(1.0, 1.35 * z));
      } else {
        const f0 = (i - segs * 0.5) / (segs * 0.5);
        const f1 = (i + 1 - segs * 0.5) / (segs * 0.5);
        const v0 = mh - pad - f0 * (mh - pad * 2);
        const v1 = mh - pad - f1 * (mh - pad * 2);
        strokeLine(ctx, proj(mw - pad, v0), proj(mw - pad, v1), col, Math.max(1.0, 1.35 * z));
      }
    }
  } else if (style === 'tech') {
    const glowAlpha = 0.35 + ac.nightFactor * 0.42;
    ctx.strokeStyle = `rgba(34, 211, 238, ${glowAlpha.toFixed(2)})`;
    ctx.lineWidth = Math.max(0.65, 0.85 * z);
    const ins = 0.08;
    ctx.beginPath();
    const p0 = proj(ins, ins);
    const p1 = proj(mw - ins, ins);
    const p2 = proj(mw - ins, mh - ins);
    const p3 = proj(ins, mh - ins);
    ctx.moveTo(p0[0], p0[1]);
    ctx.lineTo(p1[0], p1[1]);
    ctx.lineTo(p2[0], p2[1]);
    ctx.lineTo(p3[0], p3[1]);
    ctx.closePath();
    ctx.stroke();
  } else if (style === 'sawdust') {
    ctx.fillStyle = 'rgba(217, 119, 6, 0.28)';
    for (let i = 0; i < 4; i++) {
      const u = 0.22 + hash01(ac.seed, i * 3 + 1) * (mw - 0.44);
      const v = 0.22 + hash01(ac.seed, i * 3 + 2) * (mh - 0.44);
      const [px, py] = proj(u, v);
      ctx.beginPath();
      ctx.ellipse(
        px,
        py,
        Math.max(0.4, (3.2 + (i % 2) * 1.8) * z),
        Math.max(0.4, (1.6 + (i % 2) * 0.9) * z),
        0,
        0,
        Math.PI * 2
      );
      ctx.fill();
    }
  }
}

/**
 * Draws crisp white corrugated roll-up truck dock doors with dock bumpers & status LEDs.
 */
function drawRollUpDockDoors(
  ctx: CanvasRenderingContext2D,
  proj: LotProj,
  z: number,
  face: 'sw' | 'se',
  fixedCoord: number,
  span0: number,
  span1: number,
  count: number,
  doorH: number,
  yBaseOff = 0,
  nightFactor = 0,
  seed = 1
): void {
  if (z < 0.42 || count <= 0) return;
  const total = span1 - span0;
  if (total <= 0.08) return;
  const step = total / count;
  const yBot = -yBaseOff - 0.35 * z;
  const yTop = yBot - doorH;

  for (let i = 0; i < count; i++) {
    const a0 = span0 + (i + 0.16) * step;
    const a1 = span0 + (i + 0.84) * step;
    const pTL = face === 'sw' ? proj(a0, fixedCoord, yTop) : proj(fixedCoord, a0, yTop);
    const pTR = face === 'sw' ? proj(a1, fixedCoord, yTop) : proj(fixedCoord, a1, yTop);
    const pBR = face === 'sw' ? proj(a1, fixedCoord, yBot) : proj(fixedCoord, a1, yBot);
    const pBL = face === 'sw' ? proj(a0, fixedCoord, yBot) : proj(fixedCoord, a0, yBot);

    const isOpen = ((seed + i * 7) % 5) === 0;
    const doorFill = isOpen
      ? nightFactor > 0.25
        ? '#fef08a'
        : '#1e293b'
      : face === 'sw'
        ? '#f8fafc'
        : '#e2e8f0';

    fillQuad(ctx, pTL, pTR, pBR, pBL, doorFill, '#334155', Math.max(0.55, 0.7 * z));

    // Horizontal roll-up door slats on closed white doors
    if (!isOpen && z >= 0.58) {
      ctx.strokeStyle = 'rgba(100, 116, 139, 0.52)';
      ctx.lineWidth = Math.max(0.45, 0.55 * z);
      ctx.beginPath();
      for (let s = 1; s <= 3; s++) {
        const ys = yBot - (doorH * s) / 4;
        const sL = face === 'sw' ? proj(a0, fixedCoord, ys) : proj(fixedCoord, a0, ys);
        const sR = face === 'sw' ? proj(a1, fixedCoord, ys) : proj(fixedCoord, a1, ys);
        ctx.moveTo(sL[0], sL[1]);
        ctx.lineTo(sR[0], sR[1]);
      }
      ctx.stroke();
    }

    // Black rubber dock bumpers at bottom corners + dock status beacon above
    if (z >= 0.55) {
      ctx.fillStyle = '#0f172a';
      ctx.fillRect(pBL[0] - 0.6 * z, pBL[1] - 1.2 * z, 1.2 * z, 1.3 * z);
      ctx.fillRect(pBR[0] - 0.6 * z, pBR[1] - 1.2 * z, 1.2 * z, 1.3 * z);

      const mid = (a0 + a1) * 0.5;
      const [lx, ly] =
        face === 'sw'
          ? proj(mid, fixedCoord, yTop - 0.9 * z)
          : proj(fixedCoord, mid, yTop - 0.9 * z);
      ctx.fillStyle = isOpen ? '#22c55e' : nightFactor > 0.2 ? '#f59e0b' : '#ef4444';
      ctx.beginPath();
      ctx.arc(lx, ly, Math.max(0.4, 0.65 * z), 0, Math.PI * 2);
      ctx.fill();
    }
  }
}

/**
 * Draws yellow-and-black striped steel safety bollards at given lot coordinates.
 */
function drawSafetyBollards(
  ctx: CanvasRenderingContext2D,
  proj: LotProj,
  z: number,
  coords: [number, number][]
): void {
  if (z < 0.48) return;
  const bw = Math.max(0.85, 1.15 * z);
  const bh = 2.6 * z;
  for (const [u, v] of coords) {
    const [bx, by] = proj(u, v);
    ctx.fillStyle = '#0f172a';
    ctx.fillRect(bx - bw * 0.5, by - bh, bw, bh);
    ctx.fillStyle = '#facc15';
    ctx.fillRect(bx - bw * 0.5, by - bh, bw, bh * 0.36);
    ctx.fillRect(bx - bw * 0.5, by - bh * 0.38, bw, bh * 0.32);
  }
}

const CONTAINER_PALETTES: readonly [string, string, string][] = [
  ['#f87171', '#dc2626', '#991b1b'], // Crimson Red
  ['#38bdf8', '#0284c7', '#075985'], // Ocean Cyan
  ['#fbbf24', '#d97706', '#92400e'], // Freight Amber
  ['#34d399', '#059669', '#065f46'], // Emerald Green
];

/**
 * Draws an intermodal corrugated steel shipping container with rib detail & corner castings.
 */
function drawShippingContainer(
  ctx: CanvasRenderingContext2D,
  proj: LotProj,
  z: number,
  u0: number,
  v0: number,
  u1: number,
  v1: number,
  hPx: number,
  yBaseOff: number,
  paletteIdx: number,
  season?: Season
): void {
  const [topC, leftC, rightC] = CONTAINER_PALETTES[Math.abs(paletteIdx) % CONTAINER_PALETTES.length];
  drawIsoLotPrism(ctx, proj, u0, v0, u1, v1, hPx, z, topC, leftC, rightC, {
    yBaseOff,
    shadow: yBaseOff < 0.5 * z,
    season,
  });

  if (z < 0.55) return;
  const yBot = -yBaseOff - 0.3 * z;
  const yTop = -yBaseOff - hPx + 0.3 * z;
  const du = u1 - u0;
  const dv = v1 - v0;

  ctx.strokeStyle = 'rgba(15, 23, 42, 0.28)';
  ctx.lineWidth = Math.max(0.45, 0.55 * z);
  ctx.beginPath();
  if (du >= dv) {
    const ribs = Math.max(2, Math.round(du * 5));
    for (let r = 1; r < ribs; r++) {
      const ur = u0 + (du * r) / ribs;
      const p0 = proj(ur, v1, yTop);
      const p1 = proj(ur, v1, yBot);
      ctx.moveTo(p0[0], p0[1]);
      ctx.lineTo(p1[0], p1[1]);
    }
  } else {
    const ribs = Math.max(2, Math.round(dv * 5));
    for (let r = 1; r < ribs; r++) {
      const vr = v0 + (dv * r) / ribs;
      const p0 = proj(u1, vr, yTop);
      const p1 = proj(u1, vr, yBot);
      ctx.moveTo(p0[0], p0[1]);
      ctx.lineTo(p1[0], p1[1]);
    }
  }
  ctx.stroke();

  // White logistics stencil stripe on side
  const stMidY = -yBaseOff - hPx * 0.68;
  if (du >= dv) {
    strokeLine(
      ctx,
      proj(u0 + du * 0.18, v1, stMidY),
      proj(u0 + du * 0.52, v1, stMidY),
      'rgba(248, 250, 252, 0.85)',
      Math.max(0.7, 0.9 * z)
    );
  } else {
    strokeLine(
      ctx,
      proj(u1, v0 + dv * 0.18, stMidY),
      proj(u1, v0 + dv * 0.52, stMidY),
      'rgba(248, 250, 252, 0.85)',
      Math.max(0.7, 0.9 * z)
    );
  }
}

/**
 * Draws a parked articulated freight semi-trailer & tractor cab.
 */
function drawSemiTrailer(
  ctx: CanvasRenderingContext2D,
  proj: LotProj,
  z: number,
  u0: number,
  v0: number,
  alongV: boolean,
  cabCol: string,
  trailerCol: string,
  nightFactor: number,
  season?: Season
): void {
  const len = 0.56;
  const wid = 0.22;
  const trH = 3.2 * z;
  const cabH = 2.5 * z;

  if (alongV) {
    // Trailer backed toward smaller v (dock), cab facing larger v (apron)
    const tu0 = u0;
    const tu1 = u0 + wid;
    const tv0 = v0;
    const tv1 = v0 + len * 0.72;
    const cv0 = tv1 + 0.02;
    const cv1 = v0 + len;

    // Wheels shadow/bogie
    drawIsoLotPrism(ctx, proj, tu0 + 0.02, tv0 + 0.04, tu1 - 0.02, cv1 - 0.02, 0.9 * z, z, '#1e293b', '#0f172a', '#020617', {
      shadow: true,
    });
    // Trailer box
    drawIsoLotPrism(ctx, proj, tu0, tv0, tu1, tv1, trH, z, '#f8fafc', trailerCol, '#cbd5e1', {
      yBaseOff: 0.85 * z,
      shadow: false,
      season,
    });
    // Tractor cab
    drawIsoLotPrism(ctx, proj, tu0 + 0.02, cv0, tu1 - 0.02, cv1, cabH, z, cabCol, cabCol, '#1e293b', {
      yBaseOff: 0.85 * z,
      shadow: false,
      season,
    });
    if (nightFactor > 0.25 && z >= 0.5) {
      const [hlx, hly] = proj((tu0 + tu1) * 0.5, cv1, -1.3 * z);
      ctx.fillStyle = '#fef08a';
      ctx.beginPath();
      ctx.arc(hlx, hly, Math.max(0.4, 0.8 * z), 0, Math.PI * 2);
      ctx.fill();
    }
  } else {
    const tv0 = v0;
    const tv1 = v0 + wid;
    const tu0 = u0;
    const tu1 = u0 + len * 0.72;
    const cu0 = tu1 + 0.02;
    const cu1 = u0 + len;

    drawIsoLotPrism(ctx, proj, tu0 + 0.04, tv0 + 0.02, cu1 - 0.02, tv1 - 0.02, 0.9 * z, z, '#1e293b', '#0f172a', '#020617', {
      shadow: true,
    });
    drawIsoLotPrism(ctx, proj, tu0, tv0, tu1, tv1, trH, z, '#f8fafc', '#f1f5f9', trailerCol, {
      yBaseOff: 0.85 * z,
      shadow: false,
      season,
    });
    drawIsoLotPrism(ctx, proj, cu0, tv0 + 0.02, cu1, tv1 - 0.02, cabH, z, cabCol, cabCol, '#1e293b', {
      yBaseOff: 0.85 * z,
      shadow: false,
      season,
    });
    if (nightFactor > 0.25 && z >= 0.5) {
      const [hlx, hly] = proj(cu1, (tv0 + tv1) * 0.5, -1.3 * z);
      ctx.fillStyle = '#fef08a';
      ctx.beginPath();
      ctx.arc(hlx, hly, Math.max(0.4, 0.8 * z), 0, Math.PI * 2);
      ctx.fill();
    }
  }
}

/**
 * Draws an overhead yellow steel yard gantry crane straddling a container row or craft court.
 * Assumes containers underneath are already rendered; draws back portal leg, twin bridge girders,
 * sliding hoist trolley + cables, and foreground portal leg cleanly.
 */
function drawYardGantryCrane(
  ctx: CanvasRenderingContext2D,
  proj: LotProj,
  z: number,
  u0: number,
  u1: number,
  vCenter: number,
  heightPx: number,
  trolleyFrac: number,
  nightFactor: number,
  mainCol = '#eab308',
  darkCol = '#a16207'
): void {
  const halfFootV = 0.16;
  const vA = vCenter - halfFootV;
  const vB = vCenter + halfFootV;
  const lw = Math.max(1.1, 1.55 * z);
  const thinW = Math.max(0.65, 0.85 * z);

  // Back leg A-frame at u0 (lower u+v)
  strokeLine(ctx, proj(u0, vA, 0), proj(u0, vA, -heightPx), darkCol, lw);
  strokeLine(ctx, proj(u0, vB, 0), proj(u0, vB, -heightPx), mainCol, lw);
  strokeLine(ctx, proj(u0, vA, -heightPx * 0.55), proj(u0, vB, -heightPx * 0.55), darkCol, thinW);
  strokeLine(ctx, proj(u0, vA, 0), proj(u0, vB, -heightPx * 0.55), darkCol, thinW);
  drawIsoLotPrism(ctx, proj, u0 - 0.05, vA - 0.04, u0 + 0.05, vB + 0.04, 1.2 * z, z, '#334155', '#facc15', '#1e293b', {
    shadow: false,
  });

  // Overhead twin yellow steel bridge box-girders spanning u0..u1
  drawIsoLotPrism(
    ctx,
    proj,
    u0 - 0.06,
    vA,
    u1 + 0.06,
    vB,
    1.8 * z,
    z,
    '#fde047',
    mainCol,
    darkCol,
    { yBaseOff: heightPx - 1.2 * z, shadow: false }
  );

  // Trolley & hoist spreader cables
  const ut = u0 + clamp(trolleyFrac, 0.22, 0.78) * (u1 - u0);
  drawIsoLotPrism(
    ctx,
    proj,
    ut - 0.11,
    vA - 0.02,
    ut + 0.11,
    vB + 0.02,
    1.5 * z,
    z,
    '#475569',
    '#334155',
    '#0f172a',
    { yBaseOff: heightPx + 0.5 * z, shadow: false }
  );

  const dropTop = -heightPx + 1.0 * z;
  const dropBot = -heightPx * 0.48;
  strokeLine(ctx, proj(ut - 0.06, vCenter, dropTop), proj(ut - 0.06, vCenter, dropBot), '#1e293b', thinW);
  strokeLine(ctx, proj(ut + 0.06, vCenter, dropTop), proj(ut + 0.06, vCenter, dropBot), '#1e293b', thinW);
  // Yellow spreader bar
  strokeLine(
    ctx,
    proj(ut - 0.12, vCenter, dropBot),
    proj(ut + 0.12, vCenter, dropBot),
    '#facc15',
    Math.max(1.1, 1.45 * z)
  );

  // Foreground leg A-frame at u1 (higher u+v)
  drawIsoLotPrism(ctx, proj, u1 - 0.05, vA - 0.04, u1 + 0.05, vB + 0.04, 1.2 * z, z, '#334155', '#facc15', '#1e293b', {
    shadow: false,
  });
  strokeLine(ctx, proj(u1, vA, 0), proj(u1, vA, -heightPx), darkCol, lw);
  strokeLine(ctx, proj(u1, vB, 0), proj(u1, vB, -heightPx), mainCol, lw);
  strokeLine(ctx, proj(u1, vA, -heightPx * 0.55), proj(u1, vB, -heightPx * 0.55), mainCol, thinW);
  strokeLine(ctx, proj(u1, vB, 0), proj(u1, vA, -heightPx * 0.55), darkCol, thinW);

  // Amber crane warning beacon
  const [bx, by] = proj(u1, vB, -heightPx - 1.2 * z);
  ctx.fillStyle = nightFactor > 0.2 ? '#fde047' : '#f59e0b';
  ctx.beginPath();
  ctx.arc(bx, by, Math.max(0.4, 1.0 * z), 0, Math.PI * 2);
  ctx.fill();
}

/**
 * Draws a white-banded tall red-brick smokestack + animated industrial smoke plume.
 */
function drawWhiteBandedBrickStack(
  ac: ArchLotContext,
  u: number,
  v: number,
  yBaseOff: number,
  rLot: number,
  heightPx: number,
  salt: number,
  smokeMult = 1
): void {
  const { ctx, proj, z, timeSec, smokeStrength } = ac;
  const [cx, cy] = proj(u, v, -yBaseOff);
  const rx = lotRadRx(ac, rLot);
  const ry = lotRadRy(ac, rLot);

  drawIsoCylinder(ctx, cx, cy, rx, ry, heightPx, '#1e293b', '#b45309', '#572814');

  // Crisp white/limestone decorative chimney bands near top
  if (z >= 0.45 && rx >= 1.2) {
    for (const frac of [0.76, 0.88]) {
      const bandY = cy - heightPx * frac;
      ctx.strokeStyle = '#f8fafc';
      ctx.lineWidth = Math.max(1.0, 1.5 * z);
      ctx.beginPath();
      ctx.ellipse(cx, bandY, Math.max(0.4, rx * 1.01), Math.max(0.4, ry * 1.01), 0, 0, Math.PI);
      ctx.stroke();
    }
    // Dark corbelled soot crown
    ctx.strokeStyle = '#292524';
    ctx.lineWidth = Math.max(1.0, 1.4 * z);
    ctx.beginPath();
    ctx.ellipse(cx, cy - heightPx, Math.max(0.4, rx * 1.08), Math.max(0.4, ry * 1.08), 0, 0, Math.PI * 2);
    ctx.stroke();
  }

  const effSmoke = Math.max(0.35, smokeStrength) * smokeMult;
  if (effSmoke > 0.08) {
    drawChimneySmoke(ctx, cx, cy - heightPx - 1.0 * z, z, timeSec, salt, effSmoke);
  }
}

/**
 * Draws a 3D shaded white spherical Horton pressure tank mounted on steel legs.
 */
function drawHortonSphere(
  ac: ArchLotContext,
  u: number,
  v: number,
  rLot: number
): void {
  const { ctx, proj, z, nightFactor } = ac;
  const rPx = Math.max(2.6 * z, lotRadRx(ac, rLot) * 0.92);
  const [gx, gy] = proj(u, v, 0);
  const centerLift = rPx * 1.18;
  const cy = gy - centerLift;

  // Ground shadow under sphere
  ctx.fillStyle = `rgba(15, 23, 42, ${(0.24 - nightFactor * 0.08).toFixed(2)})`;
  ctx.beginPath();
  ctx.ellipse(
    gx + rPx * 0.18,
    gy + 0.4 * z,
    Math.max(0.4, rPx * 0.92),
    Math.max(0.4, rPx * 0.46),
    0,
    0,
    Math.PI * 2
  );
  ctx.fill();

  // Back support steel legs
  const legW = Math.max(0.75, 1.05 * z);
  for (const ang of [Math.PI * 1.15, Math.PI * 1.85]) {
    const lx = gx + Math.cos(ang) * rPx * 0.72;
    const ly = gy + Math.sin(ang) * rPx * 0.36;
    strokeLine(ctx, [lx, ly], [gx + Math.cos(ang) * rPx * 0.78, cy + rPx * 0.25], '#475569', legW);
  }

  // Main sunlit white sphere body
  ctx.fillStyle = '#f1f5f9';
  ctx.beginPath();
  ctx.arc(gx, cy, Math.max(0.4, rPx), 0, Math.PI * 2);
  ctx.fill();

  // Cool SE shaded crescent on right/lower-right side
  ctx.fillStyle = '#94a3b8';
  ctx.beginPath();
  ctx.arc(gx, cy, Math.max(0.4, rPx), -Math.PI * 0.32, Math.PI * 0.62);
  ctx.quadraticCurveTo(gx + rPx * 0.15, cy + rPx * 0.12, gx + Math.cos(-Math.PI * 0.32) * rPx, cy + Math.sin(-Math.PI * 0.32) * rPx);
  ctx.closePath();
  ctx.fill();

  // Bright NW specular highlight
  ctx.fillStyle = '#ffffff';
  ctx.beginPath();
  ctx.ellipse(
    gx - rPx * 0.32,
    cy - rPx * 0.32,
    Math.max(0.4, rPx * 0.32),
    Math.max(0.4, rPx * 0.2),
    -0.5,
    0,
    Math.PI * 2
  );
  ctx.fill();

  // Equatorial catwalk ring & sphere outline
  ctx.strokeStyle = '#64748b';
  ctx.lineWidth = Math.max(0.55, 0.7 * z);
  ctx.beginPath();
  ctx.ellipse(gx, cy + rPx * 0.06, Math.max(0.4, rPx * 1.02), Math.max(0.4, rPx * 0.36), 0, 0, Math.PI);
  ctx.stroke();

  ctx.strokeStyle = 'rgba(15, 23, 42, 0.48)';
  ctx.lineWidth = Math.max(0.65, 0.8 * z);
  ctx.beginPath();
  ctx.arc(gx, cy, Math.max(0.4, rPx), 0, Math.PI * 2);
  ctx.stroke();

  // Front steel tubular legs straddling equator
  for (const ang of [Math.PI * 0.2, Math.PI * 0.5, Math.PI * 0.8]) {
    const lx = gx + Math.cos(ang) * rPx * 0.78;
    const ly = gy + Math.sin(ang) * rPx * 0.38;
    strokeLine(ctx, [lx, ly], [gx + Math.cos(ang) * rPx * 0.84, cy + rPx * 0.18], '#64748b', legW);
  }

  // Top relief valve
  strokeLine(ctx, [gx, cy - rPx], [gx, cy - rPx - 1.8 * z], '#cbd5e1', Math.max(0.6, 0.8 * z));
}

/**
 * Draws an overhead silver process pipe-rack bridge between refinery units.
 */
function drawPipeRackBridge(
  ctx: CanvasRenderingContext2D,
  proj: LotProj,
  z: number,
  u0: number,
  v0: number,
  u1: number,
  v1: number,
  elevPx: number
): void {
  if (z < 0.45) return;
  const um = (u0 + u1) * 0.5;
  const vm = (v0 + v1) * 0.5;
  // Center steel trestle bent
  strokeLine(ctx, proj(um, vm, 0), proj(um, vm, -elevPx), '#475569', Math.max(0.8, 1.05 * z));

  // Parallel process pipes
  strokeLine(ctx, proj(u0, v0, -elevPx), proj(u1, v1, -elevPx), '#cbd5e1', Math.max(1.0, 1.35 * z));
  strokeLine(
    ctx,
    proj(u0, v0, -elevPx - 1.2 * z),
    proj(u1, v1, -elevPx - 1.2 * z),
    '#f8fafc',
    Math.max(0.85, 1.1 * z)
  );
  strokeLine(
    ctx,
    proj(u0, v0, -elevPx + 0.9 * z),
    proj(u1, v1, -elevPx + 0.9 * z),
    '#94a3b8',
    Math.max(0.7, 0.9 * z)
  );
}

/**
 * Draws a refinery safety flare stack with animated flickering flame & dusk glow.
 */
function drawRefineryFlareStack(
  ac: ArchLotContext,
  u: number,
  v: number,
  heightPx: number,
  salt: number
): void {
  const { ctx, proj, z, timeSec, nightFactor } = ac;
  const [bx, by] = proj(u, v, 0);
  const topY = by - heightPx;

  // Lattice derrick & silver riser pipe
  const spread = 2.0 * z;
  strokeLine(ctx, [bx - spread, by], [bx - 0.5 * z, topY], '#64748b', Math.max(0.65, 0.85 * z));
  strokeLine(ctx, [bx + spread, by], [bx + 0.5 * z, topY], '#475569', Math.max(0.65, 0.85 * z));
  strokeLine(ctx, [bx, by], [bx, topY - 1.2 * z], '#e2e8f0', Math.max(0.9, 1.2 * z));

  if (z >= 0.55) {
    for (let i = 1; i <= 4; i++) {
      const f = i / 5;
      const yR = by - heightPx * f;
      const wR = spread * (1 - f * 0.72);
      strokeLine(ctx, [bx - wR, yR], [bx + wR, yR], '#64748b', Math.max(0.45, 0.55 * z));
    }
  }

  const tipY = topY - 1.2 * z;
  const flickX = Math.sin(timeSec * 11.3 + salt) * 1.4 * z;
  const flickH = (4.2 + Math.sin(timeSec * 15.7 + salt * 2) * 1.2) * z;

  if (nightFactor > 0.15) {
    ctx.fillStyle = `rgba(251, 146, 60, ${(0.22 + nightFactor * 0.25).toFixed(2)})`;
    ctx.beginPath();
    ctx.arc(bx + flickX * 0.4, tipY - flickH * 0.45, Math.max(0.4, 5.2 * z), 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.fillStyle = '#f97316';
  ctx.beginPath();
  ctx.moveTo(bx - 1.5 * z, tipY);
  ctx.quadraticCurveTo(bx + flickX * 1.4, tipY - flickH * 0.65, bx + flickX, tipY - flickH);
  ctx.quadraticCurveTo(bx + 1.6 * z, tipY - flickH * 0.4, bx + 1.4 * z, tipY);
  ctx.closePath();
  ctx.fill();

  ctx.fillStyle = '#fef08a';
  ctx.beginPath();
  ctx.arc(bx + flickX * 0.25, tipY - 1.3 * z, Math.max(0.4, 1.05 * z), 0, Math.PI * 2);
  ctx.fill();
}

/**
 * Draws a true hyperbolic pinched-waist concrete/stone cooling tower + billowing white steam plumes.
 */
function drawHyperbolicCoolingTower(
  ac: ArchLotContext,
  u: number,
  v: number,
  rLot: number,
  heightPx: number,
  salt: number,
  stoneTint = false
): void {
  const { ctx, proj, z, timeSec, nightFactor, season } = ac;
  const [cx, cy] = proj(u, v, 0);
  const rxB = lotRadRx(ac, rLot);
  const ryB = lotRadRy(ac, rLot);
  const rxW = rxB * 0.64; // Pinched hyperbolic waist
  const rxT = rxB * 0.74;
  const ryT = ryB * 0.74;
  const topY = cy - heightPx;
  const waistY = cy - heightPx * 0.66;

  // Ground shadow
  ctx.fillStyle = `rgba(15, 23, 42, ${(0.24 - nightFactor * 0.08).toFixed(2)})`;
  ctx.beginPath();
  ctx.ellipse(
    cx + rxB * 0.22,
    cy + 0.5 * z,
    Math.max(0.4, rxB * 1.06),
    Math.max(0.4, ryB * 1.04),
    0,
    0,
    Math.PI * 2
  );
  ctx.fill();

  // Diagonal air-intake base colonnade ring
  ctx.fillStyle = '#1e293b';
  ctx.beginPath();
  ctx.ellipse(cx, cy, Math.max(0.4, rxB * 0.96), Math.max(0.4, ryB * 0.96), 0, 0, Math.PI * 2);
  ctx.fill();

  const shellLight = stoneTint ? '#d6d3d1' : '#e2e8f0';
  const shellMid = stoneTint ? '#a8a29e' : '#cbd5e1';
  const shellDark = stoneTint ? '#57534e' : '#64748b';
  const skirtY = cy - Math.min(2.2 * z, heightPx * 0.13);

  // Main hyperbolic shell (sunlit left/center)
  ctx.fillStyle = shellLight;
  ctx.beginPath();
  ctx.moveTo(cx - rxT, topY);
  ctx.quadraticCurveTo(cx - rxW, waistY, cx - rxB, skirtY);
  ctx.ellipse(cx, skirtY, Math.max(0.4, rxB), Math.max(0.4, ryB), 0, Math.PI, 0, true);
  ctx.quadraticCurveTo(cx + rxW, waistY, cx + rxT, topY);
  ctx.closePath();
  ctx.fill();

  // Mid-tone transition band
  ctx.fillStyle = shellMid;
  ctx.beginPath();
  ctx.moveTo(cx - rxT * 0.08, topY);
  ctx.lineTo(cx - rxB * 0.08, skirtY + ryB * 0.98);
  ctx.ellipse(cx, skirtY, Math.max(0.4, rxB), Math.max(0.4, ryB), 0, Math.PI * 0.52, 0, true);
  ctx.quadraticCurveTo(cx + rxW, waistY, cx + rxT, topY);
  ctx.closePath();
  ctx.fill();

  // Deep SE shaded side
  ctx.fillStyle = shellDark;
  ctx.beginPath();
  ctx.moveTo(cx + rxT * 0.28, topY);
  ctx.quadraticCurveTo(cx + rxW * 0.3, waistY, cx + rxB * 0.28, skirtY + ryB * 0.92);
  ctx.ellipse(cx, skirtY, Math.max(0.4, rxB), Math.max(0.4, ryB), 0, Math.PI * 0.38, 0, true);
  ctx.quadraticCurveTo(cx + rxW, waistY, cx + rxT, topY);
  ctx.closePath();
  ctx.fill();

  // Diagonal V-struts at air intake skirt
  if (z >= 0.52) {
    ctx.strokeStyle = '#94a3b8';
    ctx.lineWidth = Math.max(0.55, 0.7 * z);
    ctx.beginPath();
    for (let k = 0; k < 5; k++) {
      const a0 = Math.PI * (0.12 + k * 0.19);
      const a1 = a0 + 0.14;
      ctx.moveTo(cx + Math.cos(a0) * rxB * 0.95, cy + Math.sin(a0) * ryB * 0.95);
      ctx.lineTo(cx + Math.cos((a0 + a1) * 0.5) * rxB * 0.96, skirtY + Math.sin((a0 + a1) * 0.5) * ryB * 0.95);
      ctx.lineTo(cx + Math.cos(a1) * rxB * 0.95, cy + Math.sin(a1) * ryB * 0.95);
    }
    ctx.stroke();
  }

  // Hyperbolic outline & dark interior throat
  ctx.strokeStyle = 'rgba(15, 23, 42, 0.48)';
  ctx.lineWidth = Math.max(0.7, 0.85 * z);
  ctx.beginPath();
  ctx.moveTo(cx - rxT, topY);
  ctx.quadraticCurveTo(cx - rxW, waistY, cx - rxB, skirtY);
  ctx.ellipse(cx, skirtY, Math.max(0.4, rxB), Math.max(0.4, ryB), 0, Math.PI, 0, true);
  ctx.quadraticCurveTo(cx + rxW, waistY, cx + rxT, topY);
  ctx.stroke();

  ctx.fillStyle = '#334155';
  ctx.beginPath();
  ctx.ellipse(cx, topY, Math.max(0.4, rxT), Math.max(0.4, ryT), 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = season === 'Winter' ? '#ffffff' : '#f8fafc';
  ctx.lineWidth = Math.max(0.75, (season === 'Winter' ? 1.55 : 1.0) * z);
  ctx.stroke();

  // Rising pure white cooling-tower steam plumes
  for (let p = 0; p < 3; p++) {
    const ph = mod1(timeSec * 0.42 + p * 0.33 + salt * 0.19);
    const alpha = clamp(0.58 * (1 - ph * 0.88), 0.05, 0.62);
    const px = cx + ph * 4.2 * z + Math.sin(ph * 5 + p) * 1.1 * z;
    const py = topY - (1.2 + ph * 11.5) * z;
    const pr = Math.max(0.4, rxT * (0.52 + ph * 0.65));
    ctx.fillStyle = `rgba(248, 250, 252, ${alpha.toFixed(2)})`;
    ctx.beginPath();
    ctx.arc(px, py, Math.max(0.4, pr), 0, Math.PI * 2);
    ctx.fill();
  }
}

/**
 * Draws a projecting guild/storehouse hoist beam with pulley & hanging cargo hook/sack.
 */
function drawProjectingHoistBeam(
  ctx: CanvasRenderingContext2D,
  proj: LotProj,
  z: number,
  u: number,
  v: number,
  outDir: 'sw' | 'se',
  beamLift: number,
  steelStyle: boolean,
  hangingLoad: 'hook' | 'sack' | 'coil' = 'hook'
): void {
  if (z < 0.48) return;
  const reach = 0.16;
  const p0 = proj(u, v, -beamLift);
  const p1 = outDir === 'sw' ? proj(u, v + reach, -beamLift) : proj(u + reach, v, -beamLift);
  const pBrace = proj(u, v, -beamLift + 2.2 * z);

  const beamCol = steelStyle ? '#475569' : '#78350f';
  strokeLine(ctx, pBrace, p1, beamCol, Math.max(0.65, 0.85 * z));
  strokeLine(ctx, p0, p1, steelStyle ? '#94a3b8' : '#92400e', Math.max(1.0, 1.35 * z));

  const drop = 3.4 * z;
  strokeLine(ctx, p1, [p1[0], p1[1] + drop], '#cbd5e1', Math.max(0.5, 0.65 * z));

  if (hangingLoad === 'sack') {
    ctx.fillStyle = '#e7d5a8';
    ctx.beginPath();
    ctx.ellipse(p1[0], p1[1] + drop + 1.1 * z, Math.max(0.4, 1.35 * z), Math.max(0.4, 1.65 * z), 0, 0, Math.PI * 2);
    ctx.fill();
  } else if (hangingLoad === 'coil') {
    ctx.strokeStyle = '#d97706';
    ctx.lineWidth = Math.max(0.8, 1.05 * z);
    ctx.beginPath();
    ctx.arc(p1[0], p1[1] + drop + 0.9 * z, Math.max(0.4, 1.15 * z), 0, Math.PI * 2);
    ctx.stroke();
  } else {
    ctx.strokeStyle = '#facc15';
    ctx.lineWidth = Math.max(0.65, 0.85 * z);
    ctx.beginPath();
    ctx.arc(p1[0], p1[1] + drop + 0.6 * z, Math.max(0.4, 0.7 * z), 0, Math.PI * 1.3);
    ctx.stroke();
  }
}

/**
 * Draws stacked sawn timber planks and gleaming copper wire coils in a workshop yard.
 */
function drawTimberAndCopperYardProps(
  ac: ArchLotContext,
  u0: number,
  v0: number,
  u1: number,
  v1: number
): void {
  const { ctx, proj, z } = ac;
  const du = u1 - u0;
  const dv = v1 - v0;
  if (du < 0.14 || dv < 0.14) return;

  // Neatly stacked golden-tan timber planks
  const pU1 = u0 + du * 0.56;
  const pV1 = v0 + dv * 0.54;
  drawIsoLotPrism(ctx, proj, u0, v0, pU1, pV1, 1.5 * z, z, '#fcd34d', '#d97706', '#92400e');
  drawIsoLotPrism(ctx, proj, u0 + 0.02, v0 + 0.02, pU1 - 0.02, pV1 - 0.02, 1.3 * z, z, '#fde68a', '#f59e0b', '#b45309', {
    yBaseOff: 1.7 * z,
    shadow: false,
  });

  // Gleaming copper coils in foreground of yard
  const c1 = proj(u0 + du * 0.76, v0 + dv * 0.38);
  const c2 = proj(u0 + du * 0.42, v0 + dv * 0.78);
  const c3 = proj(u0 + du * 0.78, v0 + dv * 0.78);
  const rx = Math.max(1.2, 2.0 * z);
  const ry = Math.max(0.65, 1.0 * z);
  for (const [cx, cy] of [c1, c2, c3]) {
    drawIsoCylinder(ctx, cx, cy, rx, ry, 2.3 * z, '#fbbf24', '#d97706', '#7c2d12');
    if (z >= 0.6) {
      ctx.fillStyle = '#451a03';
      ctx.beginPath();
      ctx.ellipse(cx, cy - 2.3 * z, Math.max(0.4, rx * 0.42), Math.max(0.4, ry * 0.42), 0, 0, Math.PI * 2);
      ctx.fill();
    }
  }
}

// ============================================================================
// 1. WORKSHOP — Light Industry, Artisan Guilds & Precision Machine Works
// ============================================================================
function renderWorkshop(ac: ArchLotContext): void {
  const { ctx, proj, mw, mh, z, era, level, season, litWin, nightFactor, seed, facing } = ac;
  drawIndustrialLotPad(ac, 'rgba(146, 114, 82, 0.52)', '#78583c', 'cobble');

  const wallL = era >= 3 ? '#c26b4a' : '#b85d43';
  const wallR = era >= 3 ? '#7c2d12' : '#6b2a18';
  const roofL = era >= 4 ? '#475569' : '#9a3412';
  const roofD = era >= 4 ? '#1e293b' : '#572814';
  const baseH = (8.2 + (level - 1) * 1.9 + Math.min(2, era * 0.45)) * z;
  const roofH = 3.8 * z;
  const steelEra = era >= 3;

  if (mw === 1 && mh === 1) {
    drawStreetWalkwayOrDrive(ctx, ac.sx, ac.sy, ac.tileW, ac.tileH, z, facing, 'driveway');

    // Modest brick flue at back-north corner (light smoke!)
    drawWhiteBandedBrickStack(ac, 0.18, 0.16, 0, 0.075, baseH + 6.5 * z, seed * 0.13, 0.42);

    // Warm red-brick & timber Artisan Guild / Machine Works hall
    drawIsoLotGable(ctx, proj, 0.08, 0.10, 0.68, 0.88, baseH, roofH, z, roofL, roofD, wallL, wallR, {
      floors: level >= 2 ? 2 : 1,
      arches: true,
      quoins: true,
      litWin,
      nightFactor,
      seed,
      season,
    });

    // Pitched clerestory roof monitor ('skylight')
    drawLotRoofPenthouse(ctx, proj, 0.12, 0.16, 0.64, 0.82, baseH + roofH * 0.55, z, nightFactor, 'skylight');

    // Timber/steel hoist beam over wide service doors
    drawProjectingHoistBeam(ctx, proj, z, 0.38, 0.88, 'sw', baseH * 0.78, steelEra, 'coil');

    // Side craft yard with neatly stacked timber planks & copper coils
    drawTimberAndCopperYardProps(ac, 0.71, 0.24, 0.94, 0.90);
    return;
  }

  const isSquareBig = mw >= 2 && mh >= 2;
  if (!isSquareBig) {
    // Elongated 2x1, 1x2, 3x1, 1x3, 4x2, 2x4 Guild Sheds + Side Craft Yard
    const alongU = mw >= mh;
    const span = alongU ? mw : mh;
    const hallEnd = span - Math.max(0.68, span * 0.30);

    drawWhiteBandedBrickStack(ac, 0.20, 0.18, 0, 0.08, baseH + 7.5 * z, seed * 0.17, 0.45);

    const hu0 = 0.08;
    const hv0 = 0.08;
    const hu1 = alongU ? hallEnd : mw - 0.08;
    const hv1 = alongU ? mh - 0.10 : hallEnd;

    drawIsoLotGable(ctx, proj, hu0, hv0, hu1, hv1, baseH, roofH, z, roofL, roofD, wallL, wallR, {
      floors: 2,
      arches: true,
      quoins: true,
      litWin,
      nightFactor,
      seed,
      season,
    });

    const monitors = Math.max(1, Math.min(3, Math.round(span * 0.7)));
    for (let m = 0; m < monitors; m++) {
      const f0 = (m + 0.1) / monitors;
      const f1 = (m + 0.9) / monitors;
      const mu0 = alongU ? hu0 + (hu1 - hu0) * f0 : hu0 + 0.12;
      const mu1 = alongU ? hu0 + (hu1 - hu0) * f1 : hu1 - 0.12;
      const mv0 = alongU ? hv0 + 0.12 : hv0 + (hv1 - hv0) * f0;
      const mv1 = alongU ? hv1 - 0.12 : hv0 + (hv1 - hv0) * f1;
      drawLotRoofPenthouse(ctx, proj, mu0, mv0, mu1, mv1, baseH + roofH * 0.52, z, nightFactor, 'skylight');
    }

    drawProjectingHoistBeam(
      ctx,
      proj,
      z,
      alongU ? (hu0 + hu1) * 0.5 : hu1,
      alongU ? hv1 : (hv0 + hv1) * 0.5,
      alongU ? 'sw' : 'se',
      baseH * 0.76,
      steelEra,
      'coil'
    );

    const yu0 = alongU ? hallEnd + 0.06 : 0.14;
    const yv0 = alongU ? 0.16 : hallEnd + 0.06;
    drawTimberAndCopperYardProps(ac, yu0, yv0, mw - 0.10, mh - 0.12);
    return;
  }

  // 2x2 .. 4x4 L-Shaped Craft Yard with Multiple Guild Sheds, Gantry Hoist & Cobbled Loading Court
  const splitV = mh * 0.42;
  const splitU = mw * 0.38;
  const mainH = baseH + 1.6 * z;

  // Modest brick flue behind rear Guild Hall (light smoke)
  drawWhiteBandedBrickStack(ac, 0.24, 0.20, 0, 0.085, mainH + 8.5 * z, seed * 0.21, 0.48);

  // 1) Back-North Master Machine Works & Guild Hall (v <= splitV)
  drawIsoLotGable(ctx, proj, 0.08, 0.08, mw - 0.08, splitV, mainH, roofH * 1.12, z, roofL, roofD, wallL, wallR, {
    floors: level >= 2 ? 3 : 2,
    arches: true,
    quoins: true,
    litWin,
    nightFactor,
    seed,
    season,
  });
  const rearMonitors = Math.min(3, Math.max(2, mw - 1));
  for (let m = 0; m < rearMonitors; m++) {
    const mu0 = 0.14 + ((mw - 0.28) * (m + 0.08)) / rearMonitors;
    const mu1 = 0.14 + ((mw - 0.28) * (m + 0.92)) / rearMonitors;
    drawLotRoofPenthouse(ctx, proj, mu0, 0.12, mu1, splitV - 0.05, mainH + roofH * 0.58, z, nightFactor, 'skylight');
  }
  drawProjectingHoistBeam(ctx, proj, z, mw * 0.66, splitV, 'sw', mainH * 0.75, steelEra, 'coil');

  // 3x3..4x4 Corner Guild Master Drafting Cupola at L-intersection
  if (mw >= 3 && mh >= 3) {
    const cupH = 6.2 * z;
    drawIsoLotPrism(ctx, proj, 0.12, 0.12, 0.68, 0.68, cupH, z, '#cbd5e1', '#d6c7ae', '#9a8468', {
      yBaseOff: mainH + roofH * 0.7,
      floors: 1,
      litWin,
      nightFactor,
      seed: seed + 13,
      shadow: false,
    });
    const [cxCup, cyCup] = proj(0.40, 0.40, -(mainH + roofH * 0.7 + cupH));
    drawPyramidRoof(ctx, cxCup, cyCup - 2.4 * z, 11 * z, 5.5 * z, 0, 4.8 * z, '#0f766e', '#115e59', undefined, season === 'Winter');
  }

  // 2) Left-West Joinery & Coppersmith Shed Wing (u <= splitU, v >= splitV)
  const sideH = baseH * 0.94;
  drawIsoLotGable(ctx, proj, 0.08, splitV, splitU, mh - 0.10, sideH, roofH * 0.95, z, '#78350f', '#451a03', '#d4845a', '#8c442d', {
    floors: 2,
    arches: true,
    litWin,
    nightFactor,
    seed: seed + 19,
    season,
  });
  drawLotRoofPenthouse(ctx, proj, 0.12, splitV + 0.08, splitU - 0.04, mh - 0.16, sideH + roofH * 0.48, z, nightFactor, 'skylight');
  drawProjectingHoistBeam(ctx, proj, z, splitU, (splitV + mh - 0.1) * 0.55, 'se', sideH * 0.72, steelEra, 'sack');

  // Optional 3x3..4x4 third precision toolmaker shed on right-back flank
  if (mw >= 3 && mh >= 3) {
    drawIsoLotGable(
      ctx,
      proj,
      mw - 0.72,
      splitV + 0.04,
      mw - 0.08,
      mh * 0.68,
      sideH * 0.85,
      roofH * 0.82,
      z,
      roofL,
      roofD,
      wallL,
      wallR,
      { floors: 1, arches: true, litWin, nightFactor, seed: seed + 31, season }
    );
  }

  // 3) Cobbled Loading Court: Stacked Timber Planks, Copper Coils & Overhead Gantry Hoist!
  const courtU0 = splitU + 0.12;
  const courtU1 = mw >= 3 && mh >= 3 ? mw - 0.80 : mw - 0.14;
  const courtV0 = splitV + 0.12;
  const courtV1 = mh - 0.16;

  drawTimberAndCopperYardProps(ac, courtU0, courtV0, courtU1, courtV0 + (courtV1 - courtV0) * 0.62);
  if (mw >= 3 || mh >= 3) {
    drawTimberAndCopperYardProps(
      ac,
      courtU0 + 0.12,
      courtV0 + (courtV1 - courtV0) * 0.56,
      mw - 0.16,
      courtV1
    );
  }

  // Timber/Steel Craft Yard Gantry Hoist straddling the cobbled loading court
  drawYardGantryCrane(
    ctx,
    proj,
    z,
    courtU0 + 0.04,
    courtU1 - 0.02,
    (courtV0 + courtV1) * 0.54,
    9.2 * z,
    0.46,
    nightFactor,
    steelEra ? '#d97706' : '#92400e',
    steelEra ? '#78350f' : '#451a03'
  );

  drawMultiTileLotMicroProps(ctx, proj, mw, mh, z, ac.st, nightFactor, seed, facing, {
    season,
    timeSec: ac.timeSec,
    festivalActive: ac.festivalActive,
    deityAspect: ac.deityAspect,
  });
}

// ============================================================================
// 2. WAREHOUSE — Freight & Intermodal Logistics Hubs (ZERO SMOKESTACKS!)
// ============================================================================
function renderWarehouse(ac: ArchLotContext): void {
  const { ctx, proj, mw, mh, z, era, level, season, litWin, nightFactor, seed, facing } = ac;
  // ZERO smokestacks anywhere in Warehouse!
  drawIndustrialLotPad(ac, 'rgba(71, 85, 105, 0.72)', '#475569', 'asphalt');

  const hallTop = '#334155';
  const hallLeft = era >= 3 ? '#cbd5e1' : '#94a3b8';
  const hallRight = era >= 3 ? '#64748b' : '#475569';
  const hallH = (7.8 + (level - 1) * 1.4) * z;
  const contH = 2.8 * z;

  if (mw === 1 && mh === 1) {
    drawStreetWalkwayOrDrive(ctx, ac.sx, ac.sy, ac.tileW, ac.tileH, z, facing, 'driveway');

    // Wide low-slung slate-blue & concrete distribution hall
    drawIsoLotPrism(ctx, proj, 0.06, 0.06, 0.70, 0.70, hallH, z, hallTop, hallLeft, hallRight, {
      floors: 1,
      litWin,
      nightFactor,
      seed,
      dayGlassL: '#38bdf8',
      dayGlassR: '#0369a1',
      parapetDeckCol: '#475569',
      trimCol: '#0284c7',
      season,
    });

    drawLotRoofPenthouse(ctx, proj, 0.12, 0.12, 0.64, 0.64, hallH, z, nightFactor, era >= 4 ? 'solar' : 'hvac');

    // Crisp white roll-up truck dock doors along front faces
    drawRollUpDockDoors(ctx, proj, z, 'sw', 0.70, 0.08, 0.68, 3, 3.3 * z, 0, nightFactor, seed);
    drawRollUpDockDoors(ctx, proj, z, 'se', 0.70, 0.10, 0.66, 2, 3.3 * z, 0, nightFactor, seed + 5);

    // Stacked colorful intermodal shipping containers (red, cyan, amber, emerald)
    drawShippingContainer(ctx, proj, z, 0.74, 0.12, 0.94, 0.48, contH, 0, seed);
    drawShippingContainer(ctx, proj, z, 0.74, 0.12, 0.94, 0.48, contH, contH, seed + 1, season);
    drawShippingContainer(ctx, proj, z, 0.74, 0.52, 0.94, 0.88, contH, 0, seed + 2, season);
    drawShippingContainer(ctx, proj, z, 0.12, 0.76, 0.48, 0.94, contH, 0, seed + 3, season);

    // Yellow/black safety bollards
    drawSafetyBollards(ctx, proj, z, [
      [0.08, 0.74],
      [0.54, 0.74],
      [0.70, 0.74],
    ]);
    return;
  }

  const isSquareBig = mw >= 2 && mh >= 2;
  if (!isSquareBig) {
    // Elongated Freight Cross-Dock + Container Yard
    const alongU = mw >= mh;
    const span = alongU ? mw : mh;
    const hallSpan = span * 0.64;

    const hu0 = 0.06;
    const hv0 = 0.06;
    const hu1 = alongU ? hallSpan : mw - 0.24;
    const hv1 = alongU ? mh - 0.24 : hallSpan;

    drawIsoLotPrism(ctx, proj, hu0, hv0, hu1, hv1, hallH, z, hallTop, hallLeft, hallRight, {
      floors: 1,
      litWin,
      nightFactor,
      seed,
      dayGlassL: '#38bdf8',
      dayGlassR: '#0369a1',
      parapetDeckCol: '#475569',
      trimCol: '#0284c7',
      season,
    });

    const roofUnits = Math.max(1, Math.floor(hallSpan));
    for (let r = 0; r < roofUnits; r++) {
      const f0 = (r + 0.12) / roofUnits;
      const f1 = (r + 0.88) / roofUnits;
      drawLotRoofPenthouse(
        ctx,
        proj,
        alongU ? hu0 + (hu1 - hu0) * f0 : hu0 + 0.08,
        alongU ? hv0 + 0.08 : hv0 + (hv1 - hv0) * f0,
        alongU ? hu0 + (hu1 - hu0) * f1 : hu1 - 0.08,
        alongU ? hv1 - 0.08 : hv0 + (hv1 - hv0) * f1,
        hallH,
        z,
        nightFactor,
        era >= 4 && r % 2 === 0 ? 'solar' : 'hvac'
      );
    }

    const docks = Math.max(3, Math.round(hallSpan * 3.4));
    if (alongU) {
      drawRollUpDockDoors(ctx, proj, z, 'sw', hv1, hu0 + 0.06, hu1 - 0.06, docks, 3.5 * z, 0, nightFactor, seed);
    } else {
      drawRollUpDockDoors(ctx, proj, z, 'se', hu1, hv0 + 0.06, hv1 - 0.06, docks, 3.5 * z, 0, nightFactor, seed);
    }

    // Container stacks at yard end
    const rows = Math.max(2, Math.round((span - hallSpan) * 2.2));
    for (let c = 0; c < rows; c++) {
      const cu0 = alongU ? hallSpan + 0.08 + c * 0.36 : 0.14;
      const cv0 = alongU ? 0.14 : hallSpan + 0.08 + c * 0.36;
      const cu1 = alongU ? Math.min(mw - 0.08, cu0 + 0.28) : mw - 0.28;
      const cv1 = alongU ? mh - 0.28 : Math.min(mh - 0.08, cv0 + 0.28);
      if (cu1 - cu0 > 0.14 && cv1 - cv0 > 0.14) {
        const twoHigh = (c + seed) % 2 === 0;
        drawShippingContainer(ctx, proj, z, cu0, cv0, cu1, cv1, contH, 0, c, twoHigh ? undefined : season);
        if (twoHigh) {
          drawShippingContainer(ctx, proj, z, cu0, cv0, cu1, cv1, contH, contH, c + 2, season);
        }
      }
    }

    drawSafetyBollards(ctx, proj, z, [
      [hu0 + 0.04, hv1 + 0.05],
      [(hu0 + hu1) * 0.5, hv1 + 0.05],
      [hu1 + 0.04, hv1 + 0.05],
    ]);
    return;
  }

  // 2x2 .. 4x4 Grand Intermodal Logistics Hub:
  // Back Distribution Mega-Hall + Dock Apron w/ Semi-Trailers + Container Stacks + Overhead Yellow Steel Yard Gantry Crane!
  const hallV1 = mh * 0.43;
  const megaHallH = (8.8 + (level - 1) * 1.6) * z;

  // 1) Wide low-slung corrugated slate-blue & concrete distribution hall
  drawIsoLotPrism(ctx, proj, 0.06, 0.06, mw - 0.06, hallV1, megaHallH, z, '#334155', hallLeft, hallRight, {
    floors: 1,
    litWin,
    nightFactor,
    seed,
    dayGlassL: '#38bdf8',
    dayGlassR: '#0284c7',
    parapetDeckCol: '#475569',
    trimCol: '#0ea5e9',
    awningCol: '#0284c7',
    season,
  });

  // Corner Logistics Dispatch Mezzanine Block
  drawIsoLotPrism(ctx, proj, 0.08, 0.08, 0.68, Math.min(hallV1 - 0.04, 0.68), 4.2 * z, z, '#475569', '#e2e8f0', '#94a3b8', {
    yBaseOff: megaHallH,
    floors: 1,
    litWin: true,
    nightFactor,
    seed: seed + 11,
    dayGlassL: '#7dd3fc',
    dayGlassR: '#0284c7',
    season,
    shadow: false,
  });

  for (let b = 0; b < mw; b++) {
    const ru0 = Math.max(0.72, 0.10 + b * 0.94);
    const ru1 = Math.min(mw - 0.12, ru0 + 0.78);
    if (ru1 - ru0 > 0.28) {
      drawLotRoofPenthouse(
        ctx,
        proj,
        ru0,
        0.12,
        ru1,
        hallV1 - 0.08,
        megaHallH,
        z,
        nightFactor,
        era >= 4 ? 'solar' : 'hvac'
      );
    }
  }

  // Row of crisp white roll-up truck dock doors across the entire front face!
  const dockCount = Math.max(5, mw * 3 + 1);
  drawRollUpDockDoors(ctx, proj, z, 'sw', hallV1, 0.10, mw - 0.10, dockCount, 3.8 * z, 0, nightFactor, seed);

  // 2) Parked Semi-Trailers backed into loading docks
  const truckSlots = Math.min(3, Math.max(1, mw - 1));
  const truckCabCols = ['#dc2626', '#0284c7', '#eab308'];
  for (let t = 0; t < truckSlots; t++) {
    const tu = 0.18 + t * 0.44;
    if (tu + 0.26 < mw * 0.46) {
      drawSemiTrailer(
        ctx,
        proj,
        z,
        tu,
        hallV1 + 0.04,
        true,
        truckCabCols[(t + seed) % truckCabCols.length],
        '#f8fafc',
        nightFactor,
        season
      );
    }
  }

  // 3) Intermodal Container Yard (sorted back-to-front in u+v!) + Overhead Yellow Steel Yard Gantry Crane
  const yardU0 = mw >= 3 ? mw * 0.42 : 0.66;
  const yardU1 = mw - 0.12;
  const yardV0 = hallV1 + 0.14;
  const yardV1 = mh - 0.16;

  const colsU = Math.max(2, Math.floor((yardU1 - yardU0) / 0.34));
  const rowsV = Math.max(2, Math.floor((yardV1 - yardV0) / 0.46));

  interface ContainerCell {
    u0: number;
    v0: number;
    u1: number;
    v1: number;
    tiers: number;
    pal: number;
  }
  const cells: ContainerCell[] = [];
  for (let rv = 0; rv < rowsV; rv++) {
    for (let cu = 0; cu < colsU; cu++) {
      const cu0 = yardU0 + 0.06 + (cu * (yardU1 - yardU0 - 0.12)) / colsU + 0.02;
      const cu1 = yardU0 + 0.06 + ((cu + 1) * (yardU1 - yardU0 - 0.12)) / colsU - 0.02;
      const cv0 = yardV0 + (rv * (yardV1 - yardV0)) / rowsV + 0.04;
      const cv1 = yardV0 + ((rv + 1) * (yardV1 - yardV0)) / rowsV - 0.04;
      const tiers = 1 + (((seed + rv * 5 + cu * 3) >>> 0) % (level >= 2 ? 3 : 2));
      cells.push({ u0: cu0, v0: cv0, u1: cu1, v1: cv1, tiers, pal: rv * 3 + cu + seed });
    }
  }
  cells.sort((a, b) => a.u0 + a.v0 - (b.u0 + b.v0));

  for (const cell of cells) {
    for (let tier = 0; tier < cell.tiers; tier++) {
      drawShippingContainer(
        ctx,
        proj,
        z,
        cell.u0,
        cell.v0,
        cell.u1,
        cell.v1,
        contH,
        tier * contH,
        cell.pal + tier,
        tier === cell.tiers - 1 ? season : undefined
      );
    }
  }

  // Overhead Yellow Steel Yard Gantry Crane(s) straddling container rows!
  const gantryH = (contH * 3 + 5.2 * z);
  const trolleyAnim = 0.5 + 0.24 * Math.sin(ac.timeSec * 0.55 + seed);
  if (mh >= 3 && rowsV >= 2) {
    drawYardGantryCrane(
      ctx,
      proj,
      z,
      yardU0,
      yardU1,
      yardV0 + (yardV1 - yardV0) * 0.30,
      gantryH,
      trolleyAnim,
      nightFactor
    );
    drawYardGantryCrane(
      ctx,
      proj,
      z,
      yardU0,
      yardU1,
      yardV0 + (yardV1 - yardV0) * 0.74,
      gantryH,
      1 - trolleyAnim,
      nightFactor
    );
  } else {
    drawYardGantryCrane(
      ctx,
      proj,
      z,
      yardU0,
      yardU1,
      (yardV0 + yardV1) * 0.52,
      gantryH,
      trolleyAnim,
      nightFactor
    );
  }

  // Yellow/black safety bollards along dock apron & yard corners
  const bollards: [number, number][] = [
    [0.09, hallV1 + 0.05],
    [yardU0 - 0.06, hallV1 + 0.05],
    [mw - 0.09, hallV1 + 0.05],
    [0.12, mh - 0.10],
    [mw - 0.10, mh - 0.10],
  ];
  drawSafetyBollards(ctx, proj, z, bollards);
  drawMultiTileLotMicroProps(ctx, proj, mw, mh, z, ac.st, nightFactor, seed, facing, {
    season,
    timeSec: ac.timeSec,
    festivalActive: ac.festivalActive,
    deityAspect: ac.deityAspect,
  });
}

// ============================================================================
// 3. FACTORY — Sawtooth Foundry (0), Chemical Refinery (1), High-Tech Gigafactory (2)
// ============================================================================
function resolveFactoryVariant(era: StyleEra, archStyle: number, seed: number): 0 | 1 | 2 {
  const raw = Math.abs(archStyle) % 3;
  if (raw === 2) {
    if (era >= 4) return 2;
    if (era >= 3) return seed % 2 === 0 ? 0 : 1;
    return 0;
  }
  if (raw === 1) {
    return era >= 3 ? 1 : 0;
  }
  return 0;
}

/**
 * Draws glowing molten-orange furnace doors recessed along a foundry facade.
 */
function drawMoltenFurnaceDoors(
  ac: ArchLotContext,
  face: 'sw' | 'se',
  fixedCoord: number,
  span0: number,
  span1: number,
  count: number
): void {
  const { ctx, proj, z, timeSec, nightFactor } = ac;
  if (z < 0.44 || count <= 0) return;
  const step = (span1 - span0) / count;
  const fH = 3.4 * z;
  const pulse = 0.84 + 0.16 * Math.sin(timeSec * 6.4);

  for (let i = 0; i < count; i++) {
    const a0 = span0 + (i + 0.20) * step;
    const a1 = span0 + (i + 0.80) * step;
    const am = (a0 + a1) * 0.5;
    const pTL = face === 'sw' ? proj(a0, fixedCoord, -fH) : proj(fixedCoord, a0, -fH);
    const pTR = face === 'sw' ? proj(a1, fixedCoord, -fH) : proj(fixedCoord, a1, -fH);
    const pBR = face === 'sw' ? proj(a1, fixedCoord, -0.2 * z) : proj(fixedCoord, a1, -0.2 * z);
    const pBL = face === 'sw' ? proj(a0, fixedCoord, -0.2 * z) : proj(fixedCoord, a0, -0.2 * z);

    // Warm molten floor spill on foundry apron
    const [gx, gy] =
      face === 'sw' ? proj(am, fixedCoord + 0.06, 0) : proj(fixedCoord + 0.06, am, 0);
    ctx.fillStyle = `rgba(249, 115, 22, ${((0.28 + nightFactor * 0.28) * pulse).toFixed(2)})`;
    ctx.beginPath();
    ctx.ellipse(gx, gy, Math.max(0.4, 3.2 * z), Math.max(0.4, 1.6 * z), 0, 0, Math.PI * 2);
    ctx.fill();

    // Outer molten orange furnace arch/portal + white-hot core
    fillQuad(ctx, pTL, pTR, pBR, pBL, '#ea580c', '#1c1917', Math.max(0.6, 0.8 * z));

    const c0 = span0 + (i + 0.32) * step;
    const c1 = span0 + (i + 0.68) * step;
    fillQuad(
      ctx,
      face === 'sw' ? proj(c0, fixedCoord, -fH * 0.72) : proj(fixedCoord, c0, -fH * 0.72),
      face === 'sw' ? proj(c1, fixedCoord, -fH * 0.72) : proj(fixedCoord, c1, -fH * 0.72),
      face === 'sw' ? proj(c1, fixedCoord, -0.3 * z) : proj(fixedCoord, c1, -0.3 * z),
      face === 'sw' ? proj(c0, fixedCoord, -0.3 * z) : proj(fixedCoord, c0, -0.3 * z),
      '#fef08a'
    );
  }
}

/**
 * Draws an exterior steel raw-ore hopper heaped with dark iron ore / coal.
 */
function drawRawOreHopper(
  ac: ArchLotContext,
  u0: number,
  v0: number,
  u1: number,
  v1: number
): void {
  const { ctx, proj, z } = ac;
  const legH = 2.0 * z;
  const binH = 3.2 * z;

  // Steel support legs
  for (const [lu, lv] of [
    [u0 + 0.02, v1 - 0.02],
    [u1 - 0.02, v1 - 0.02],
    [u1 - 0.02, v0 + 0.02],
  ] as [number, number][]) {
    strokeLine(ctx, proj(lu, lv, 0), proj(lu, lv, -legH), '#334155', Math.max(0.7, 0.9 * z));
  }

  // Corten rust-steel hopper bin
  drawIsoLotPrism(ctx, proj, u0, v0, u1, v1, binH, z, '#44403c', '#9a3412', '#451a03', {
    yBaseOff: legH,
    shadow: true,
  });

  // Conical mound of raw dark ore on top
  const [mx, my] = proj((u0 + u1) * 0.5, (v0 + v1) * 0.5, -(legH + binH));
  const wM = Math.max(3.5, (u1 - u0) * 18) * z;
  drawPyramidRoof(ctx, mx, my - wM * 0.24, wM, wM * 0.5, 0, 2.2 * z, '#57534e', '#1c1917');
}

function renderSawtoothFoundry(ac: ArchLotContext): void {
  const { ctx, proj, mw, mh, z, level, season, litWin, nightFactor, seed, facing } = ac;
  drawIndustrialLotPad(ac, 'rgba(68, 64, 60, 0.74)', '#44403c', 'slag');

  const wallL = '#b45309';
  const wallR = '#572814';
  const roofSlope = '#334155';
  const northGlass = nightFactor > 0.22 ? '#fbbf24' : '#7dd3fc';
  const wallH = (10.5 + (level - 1) * 2.2) * z;
  const toothH = 3.6 * z;

  if (mw === 1 && mh === 1) {
    drawStreetWalkwayOrDrive(ctx, ac.sx, ac.sy, ac.tileW, ac.tileH, z, facing, 'driveway');

    // 2 tall white-banded brick smokestacks at back
    drawWhiteBandedBrickStack(ac, 0.18, 0.15, 0, 0.085, wallH + 10.5 * z, seed * 0.11, 1.0);
    drawWhiteBandedBrickStack(ac, 0.46, 0.15, 0, 0.085, wallH + 9.2 * z, seed * 0.29 + 0.4, 0.92);

    // Sawtooth Steel Mill Hall with north-light glass teeth
    drawIsoSawtoothBays(ctx, proj, 0.08, 0.24, 0.72, 0.90, 2, wallH, toothH, z, roofSlope, northGlass, wallL, wallR, {
      floors: 2,
      litWin,
      nightFactor,
      seed,
      spandrelCol: 'rgba(15, 23, 42, 0.35)',
    });

    // Glowing molten-orange furnace doors at ground level
    drawMoltenFurnaceDoors(ac, 'sw', 0.90, 0.10, 0.70, 2);

    // Exterior raw-ore hopper
    drawRawOreHopper(ac, 0.74, 0.34, 0.95, 0.78);
    return;
  }

  const isSquareBig = mw >= 2 && mh >= 2;
  if (!isSquareBig) {
    const alongU = mw >= mh;
    const bays = Math.max(2, mw * 2);
    const stackCount = Math.min(3, Math.max(2, Math.max(mw, mh)));
    for (let s = 0; s < stackCount; s++) {
      const su = alongU ? 0.22 + s * ((mw - 0.55) / Math.max(1, stackCount - 1)) : 0.18;
      const sv = alongU ? 0.16 : 0.22 + s * ((mh - 0.55) / Math.max(1, stackCount - 1));
      drawWhiteBandedBrickStack(ac, su, sv, 0, 0.095, wallH + (12 + (s % 2) * 2) * z, seed * 0.13 + s * 0.31, 1.0);
    }

    const hu1 = alongU ? mw - 0.38 : mw - 0.10;
    const hv1 = alongU ? mh - 0.12 : mh - 0.38;
    drawIsoSawtoothBays(ctx, proj, 0.10, 0.24, hu1, hv1, bays, wallH, toothH, z, roofSlope, northGlass, wallL, wallR, {
      floors: 2,
      litWin,
      nightFactor,
      seed,
      spandrelCol: 'rgba(15, 23, 42, 0.35)',
    });
    drawMoltenFurnaceDoors(
      ac,
      alongU ? 'sw' : 'se',
      alongU ? hv1 : hu1,
      alongU ? 0.14 : 0.28,
      alongU ? hu1 - 0.06 : hv1 - 0.06,
      Math.max(2, Math.max(mw, mh))
    );
    drawRawOreHopper(
      ac,
      alongU ? hu1 + 0.05 : 0.22,
      alongU ? 0.32 : hv1 + 0.05,
      mw - 0.08,
      mh - 0.12
    );
    return;
  }

  // 2x2 .. 4x4 Monumental Red-Brick Sawtooth Steelworks & Blast Foundry Complex!
  const stackCount = mw >= 3 && mh >= 3 ? 4 : 3;
  const stackTopBase = (19 + (level - 1) * 2.5 + Math.max(mw, mh) * 1.6) * z;
  for (let s = 0; s < stackCount; s++) {
    const su = 0.22 + (s * (mw - 0.56)) / Math.max(1, stackCount - 1);
    drawWhiteBandedBrickStack(
      ac,
      su,
      0.16 + (s % 2) * 0.04,
      0,
      0.105,
      stackTopBase + (s % 2) * 2.4 * z,
      seed * 0.17 + s * 0.27,
      1.05
    );
  }

  // Rear Tall Blast-Furnace Cast House (3x3 / 4x4)
  const mainHallV0 = mw >= 3 && mh >= 3 ? 0.74 : 0.24;
  const mainHallV1 = mh * 0.60;
  const mainHallU1 = mw - 0.44;
  if (mw >= 3 && mh >= 3) {
    drawIsoLotPrism(
      ctx,
      proj,
      0.10,
      0.24,
      mw * 0.48,
      0.72,
      wallH + 6.8 * z,
      z,
      '#44403c',
      '#9a3412',
      '#451a03',
      {
        floors: 3,
        litWin: true,
        nightFactor: Math.max(0.45, nightFactor),
        seed: seed + 9,
        parapetDeckCol: '#292524',
      }
    );
  }

  // Primary Multi-Bay Sawtooth Rolling Mill Hall with north-light glass teeth
  const sawBays = Math.max(3, Math.round((mainHallU1 - 0.10) * 2.2));
  drawIsoSawtoothBays(
    ctx,
    proj,
    0.10,
    mainHallV0,
    mainHallU1,
    mainHallV1,
    sawBays,
    wallH,
    toothH * 1.12,
    z,
    roofSlope,
    northGlass,
    wallL,
    wallR,
    {
      floors: 2,
      litWin,
      nightFactor,
      seed,
      quoins: true,
      spandrelCol: 'rgba(15, 23, 42, 0.35)',
    }
  );
  drawMoltenFurnaceDoors(ac, 'sw', mainHallV1, 0.14, mainHallU1 - 0.08, Math.max(3, mw + 1));

  // Foreground Left Stamping Wing + Overhead Hot-Duct Skybridge on 2x2..4x4
  const frontWingU1 = mw * 0.48;
  drawIsoSawtoothBays(
    ctx,
    proj,
    0.10,
    mainHallV1 + 0.08,
    frontWingU1,
    mh - 0.12,
    Math.max(2, Math.round(frontWingU1 * 1.8)),
    wallH * 0.86,
    toothH * 0.92,
    z,
    '#475569',
    northGlass,
    '#c26b4a',
    '#6b210d',
    {
      floors: 2,
      litWin,
      nightFactor,
      seed: seed + 23,
    }
  );
  drawMoltenFurnaceDoors(ac, 'se', frontWingU1, mainHallV1 + 0.14, mh - 0.18, 2);

  // Steel hot-gas skybridge linking rolling mill & front stamping wing
  drawPipeRackBridge(
    ctx,
    proj,
    z,
    frontWingU1 * 0.55,
    mainHallV1 - 0.02,
    frontWingU1 * 0.55,
    mainHallV1 + 0.10,
    wallH * 0.68
  );

  // Row of exterior raw-ore hoppers along right-front slag & rail yard
  const hopperCount = Math.min(3, Math.max(2, mh - 1));
  for (let h = 0; h < hopperCount; h++) {
    const hv0 = 0.30 + h * 0.48;
    if (hv0 + 0.36 <= mh - 0.12) {
      drawRawOreHopper(ac, mainHallU1 + 0.06, hv0, mw - 0.10, hv0 + 0.34);
    }
  }

  drawMultiTileLotMicroProps(ctx, proj, mw, mh, z, ac.st, nightFactor, seed, facing, {
    season,
    timeSec: ac.timeSec,
    festivalActive: ac.festivalActive,
    deityAspect: ac.deityAspect,
  });
}

/**
 * Draws a silver fractional distillation column with caged ring catwalks.
 */
function drawDistillationColumn(
  ac: ArchLotContext,
  u: number,
  v: number,
  rLot: number,
  heightPx: number
): void {
  const { ctx, proj, z, nightFactor } = ac;
  const [cx, cy] = proj(u, v, 0);
  const rx = lotRadRx(ac, rLot);
  const ry = lotRadRy(ac, rLot);

  drawIsoCylinder(ctx, cx, cy, rx, ry, heightPx, '#f8fafc', '#e2e8f0', '#64748b');

  // Horizontal steel service platform rings & vertical ladder
  if (z >= 0.48) {
    ctx.strokeStyle = '#334155';
    ctx.lineWidth = Math.max(0.65, 0.85 * z);
    for (const frac of [0.32, 0.62, 0.88]) {
      const ryPos = cy - heightPx * frac;
      ctx.beginPath();
      ctx.ellipse(cx, ryPos, Math.max(0.4, rx * 1.18), Math.max(0.4, ry * 1.18), 0, 0, Math.PI);
      ctx.stroke();
    }
    strokeLine(ctx, [cx - rx * 0.65, cy - 1.0 * z], [cx - rx * 0.65, cy - heightPx], '#475569', Math.max(0.5, 0.65 * z));
  }

  if (nightFactor > 0.2) {
    ctx.fillStyle = '#fb7185';
    ctx.beginPath();
    ctx.arc(cx, cy - heightPx - 1.0 * z, Math.max(0.4, 0.9 * z), 0, Math.PI * 2);
    ctx.fill();
  }
}

/**
 * Draws the hazard-striped refinery control building.
 */
function drawHazardControlBuilding(
  ac: ArchLotContext,
  u0: number,
  v0: number,
  u1: number,
  v1: number,
  hPx: number
): void {
  const { ctx, proj, z, season, litWin, nightFactor, seed } = ac;
  drawIsoLotPrism(ctx, proj, u0, v0, u1, v1, hPx, z, '#334155', '#cbd5e1', '#64748b', {
    floors: Math.max(1, Math.round(hPx / (4.4 * z))),
    litWin: litWin || nightFactor > 0.25,
    nightFactor,
    seed,
    dayGlassL: '#38bdf8',
    dayGlassR: '#0369a1',
    parapetDeckCol: '#475569',
    season,
  });

  // Bold yellow-and-black hazard stripe fascia band along front walls
  if (z >= 0.48) {
    const bandY = -hPx * 0.86;
    const segsL = Math.max(4, Math.round((u1 - u0) * 8));
    for (let i = 0; i < segsL; i++) {
      const a0 = u0 + ((u1 - u0) * i) / segsL;
      const a1 = u0 + ((u1 - u0) * (i + 1)) / segsL;
      strokeLine(
        ctx,
        proj(a0, v1, bandY),
        proj(a1, v1, bandY),
        i % 2 === 0 ? '#facc15' : '#0f172a',
        Math.max(1.15, 1.55 * z)
      );
    }
    const segsR = Math.max(4, Math.round((v1 - v0) * 8));
    for (let i = 0; i < segsR; i++) {
      const a0 = v0 + ((v1 - v0) * i) / segsR;
      const a1 = v0 + ((v1 - v0) * (i + 1)) / segsR;
      strokeLine(
        ctx,
        proj(u1, a0, bandY),
        proj(u1, a1, bandY),
        i % 2 === 0 ? '#facc15' : '#0f172a',
        Math.max(1.15, 1.55 * z)
      );
    }
  }
}

function renderChemicalRefinery(ac: ArchLotContext): void {
  const { ctx, proj, mw, mh, z, level, season, seed, nightFactor, facing } = ac;
  drawIndustrialLotPad(ac, 'rgba(100, 116, 139, 0.72)', '#475569', 'hazard');

  const colH = (16 + (level - 1) * 3.0) * z;

  if (mw === 1 && mh === 1) {
    // Back flare stack
    drawRefineryFlareStack(ac, 0.16, 0.16, colH + 5.5 * z, seed);

    // Twin silver cylindrical fractional distillation columns
    drawDistillationColumn(ac, 0.48, 0.22, 0.10, colH);
    drawDistillationColumn(ac, 0.76, 0.28, 0.085, colH * 0.84);

    // Overhead silver pipe-rack bridge
    drawPipeRackBridge(ctx, proj, z, 0.48, 0.24, 0.34, 0.66, 5.2 * z);
    drawPipeRackBridge(ctx, proj, z, 0.76, 0.30, 0.74, 0.68, 5.2 * z);

    // Hazard-striped control building (front-left)
    drawHazardControlBuilding(ac, 0.10, 0.56, 0.52, 0.90, 7.6 * z);

    // White spherical Horton pressure tank on steel legs (front-right)
    drawHortonSphere(ac, 0.74, 0.72, 0.155);
    return;
  }

  // Multi-tile 2x1..4x4 Chemical / Alchemical Processing Refinery Complex!
  drawRefineryFlareStack(ac, 0.20, 0.18, (22 + Math.max(mw, mh) * 2.4) * z, seed);

  // Battery of silver fractional distillation columns along rear-left cracking train
  const colsCount = Math.min(6, Math.max(3, mw + mh - 1));
  for (let c = 0; c < colsCount; c++) {
    const cu = 0.42 + (c * (mw - 0.62)) / Math.max(1, colsCount - 1);
    const cv = 0.20 + (c % 2) * 0.14;
    const hVar = colH * (0.86 + ((c * 3 + seed) % 4) * 0.12);
    drawDistillationColumn(ac, cu, cv, 0.105, hVar);
  }

  // Spine overhead silver pipe-rack bridges linking distillation units, spheres & control block
  drawPipeRackBridge(ctx, proj, z, 0.26, 0.44, mw - 0.22, 0.44, 6.2 * z);
  drawPipeRackBridge(ctx, proj, z, mw * 0.52, 0.44, mw * 0.52, mh - 0.28, 6.2 * z);

  // Hazard-striped control building & alchemical/process lab
  const ctrlU1 = Math.min(mw * 0.46, 1.35);
  const ctrlV0 = Math.max(0.54, mh * 0.50);
  drawHazardControlBuilding(ac, 0.12, ctrlV0, ctrlU1, mh - 0.14, (8.8 + (level - 1) * 1.8) * z);

  // Tank farm of White Spherical Horton Pressure Tanks on steel legs!
  const sphereCoords: [number, number, number][] = [];
  const sCols = Math.max(1, Math.min(3, mw - 1));
  const sRows = Math.max(1, Math.min(2, mh));
  for (let sr = 0; sr < sRows; sr++) {
    for (let sc = 0; sc < sCols; sc++) {
      const su = ctrlU1 + 0.28 + (sc * Math.max(0.45, mw - ctrlU1 - 0.54)) / Math.max(1, sCols - 1);
      const sv = 0.58 + (sr * Math.max(0.38, mh - 0.86)) / Math.max(1, sRows);
      if (su <= mw - 0.20 && sv <= mh - 0.18) {
        sphereCoords.push([su, sv, mw >= 3 && mh >= 3 ? 0.18 : 0.16]);
      }
    }
  }
  if (sphereCoords.length === 0) {
    sphereCoords.push([mw - 0.30, mh - 0.30, 0.16]);
  }
  sphereCoords.sort((a, b) => a[0] + a[1] - (b[0] + b[1]));
  for (const [su, sv, sr] of sphereCoords) {
    drawHortonSphere(ac, su, sv, sr);
  }

  drawSafetyBollards(ctx, proj, z, [
    [0.12, mh - 0.09],
    [ctrlU1 + 0.08, mh - 0.09],
    [mw - 0.12, mh - 0.09],
  ]);
  drawMultiTileLotMicroProps(ctx, proj, mw, mh, z, ac.st, nightFactor, seed, facing, {
    season,
    timeSec: ac.timeSec,
    festivalActive: ac.festivalActive,
    deityAspect: ac.deityAspect,
  });
}

/**
 * Draws glowing cyan skylight strips & rooftop solar array canopies on a High-Tech Gigafactory hall.
 */
function decorateGigafactoryRoofAndBays(
  ac: ArchLotContext,
  u0: number,
  v0: number,
  u1: number,
  v1: number,
  hallH: number
): void {
  const { ctx, proj, z, nightFactor, timeSec } = ac;
  const du = u1 - u0;
  const dv = v1 - v0;
  const pulse = 0.82 + 0.18 * Math.sin(timeSec * 2.8);
  const cyanCol =
    nightFactor > 0.2
      ? `rgba(103, 232, 249, ${(0.92 * pulse).toFixed(2)})`
      : 'rgba(34, 211, 238, 0.88)';

  // Parallel glowing cyan skylight strips across the white modular roof
  const strips = Math.max(2, Math.min(5, Math.round(du * 2.2)));
  for (let i = 0; i < strips; i++) {
    const su0 = u0 + du * (0.12 + (i * 0.76) / strips);
    const su1 = su0 + Math.min(0.12, du * 0.12);
    fillQuad(
      ctx,
      proj(su0, v0 + dv * 0.12, -hallH - 0.4 * z),
      proj(su1, v0 + dv * 0.12, -hallH - 0.4 * z),
      proj(su1, v1 - dv * 0.48, -hallH - 0.4 * z),
      proj(su0, v1 - dv * 0.48, -hallH - 0.4 * z),
      cyanCol,
      '#0284c7',
      0.55 * z
    );
  }

  // Rooftop solar array canopies along foreground half of roof
  const panels = Math.max(2, Math.min(5, Math.round(du * 2.0)));
  for (let p = 0; p < panels; p++) {
    const pu0 = u0 + du * (0.10 + (p * 0.80) / panels);
    const pu1 = pu0 + (du * 0.68) / panels;
    const pv0 = v1 - dv * 0.42;
    const pv1 = v1 - dv * 0.12;
    fillQuad(
      ctx,
      proj(pu0, pv0, -hallH - 1.5 * z),
      proj(pu1, pv0, -hallH - 1.5 * z),
      proj(pu1, pv1, -hallH - 0.5 * z),
      proj(pu0, pv1, -hallH - 0.5 * z),
      '#0369a1',
      '#bae6fd',
      Math.max(0.5, 0.65 * z)
    );
  }

  // Illuminated automated logistics bays along ground floor
  if (z >= 0.46) {
    const bays = Math.max(2, Math.round(du * 3.0));
    const step = (du - 0.14) / bays;
    const bayH = Math.min(3.6 * z, hallH * 0.36);
    for (let b = 0; b < bays; b++) {
      const ba0 = u0 + 0.07 + (b + 0.15) * step;
      const ba1 = u0 + 0.07 + (b + 0.85) * step;
      fillQuad(
        ctx,
        proj(ba0, v1, -bayH),
        proj(ba1, v1, -bayH),
        proj(ba1, v1, -0.2 * z),
        proj(ba0, v1, -0.2 * z),
        nightFactor > 0.2 ? '#67e8f9' : '#0f172a',
        '#38bdf8',
        Math.max(0.6, 0.8 * z)
      );
    }
  }
}

/**
 * Draws clean silver air-scrubber pods with cyan status bands.
 */
function drawAirScrubberPod(
  ac: ArchLotContext,
  u: number,
  v: number,
  rLot: number,
  heightPx: number
): void {
  const { ctx, proj, z, nightFactor } = ac;
  const [cx, cy] = proj(u, v, 0);
  const rx = lotRadRx(ac, rLot);
  const ry = lotRadRy(ac, rLot);

  drawIsoCylinder(ctx, cx, cy, rx, ry, heightPx, '#f8fafc', '#f1f5f9', '#94a3b8');
  ctx.strokeStyle = nightFactor > 0.2 ? '#67e8f9' : '#06b6d4';
  ctx.lineWidth = Math.max(0.85, 1.15 * z);
  ctx.beginPath();
  ctx.ellipse(cx, cy - heightPx * 0.78, Math.max(0.4, rx * 1.03), Math.max(0.4, ry * 1.03), 0, 0, Math.PI);
  ctx.stroke();
}

function renderHighTechGigafactory(ac: ArchLotContext): void {
  const { ctx, proj, mw, mh, z, level, litWin, nightFactor, seed, season, facing } = ac;
  drawIndustrialLotPad(ac, 'rgba(226, 232, 240, 0.78)', '#94a3b8', 'tech');

  const hallH = (10.5 + (level - 1) * 2.0) * z;

  if (mw === 1 && mh === 1) {
    drawStreetWalkwayOrDrive(ctx, ac.sx, ac.sy, ac.tileW, ac.tileH, z, facing, 'driveway');

    // Crisp white & titanium modular mega-hall
    drawIsoLotPrism(ctx, proj, 0.08, 0.08, 0.72, 0.88, hallH, z, '#f8fafc', '#f1f5f9', '#cbd5e1', {
      floors: 2,
      litWin: litWin || nightFactor > 0.25,
      nightFactor,
      seed,
      dayGlassL: '#38bdf8',
      dayGlassR: '#0284c7',
      spandrelCol: 'rgba(14, 165, 233, 0.35)',
      parapetDeckCol: '#e2e8f0',
      trimCol: '#38bdf8',
      season,
    });

    decorateGigafactoryRoofAndBays(ac, 0.08, 0.08, 0.72, 0.88, hallH);

    // Clean silver air-scrubber pods along flank
    drawAirScrubberPod(ac, 0.84, 0.32, 0.095, 7.6 * z);
    drawAirScrubberPod(ac, 0.84, 0.66, 0.095, 7.6 * z);
    return;
  }

  const isSquareBig = mw >= 2 && mh >= 2;
  if (!isSquareBig) {
    const hallU1 = mw >= mh ? mw - 0.36 : mw - 0.08;
    const hallV1 = mw >= mh ? mh - 0.10 : mh - 0.36;
    drawIsoLotPrism(ctx, proj, 0.08, 0.08, hallU1, hallV1, hallH, z, '#f8fafc', '#f1f5f9', '#cbd5e1', {
      floors: 2,
      litWin: litWin || nightFactor > 0.25,
      nightFactor,
      seed,
      dayGlassL: '#38bdf8',
      dayGlassR: '#0284c7',
      spandrelCol: 'rgba(14, 165, 233, 0.35)',
      parapetDeckCol: '#e2e8f0',
      trimCol: '#38bdf8',
      season,
    });
    decorateGigafactoryRoofAndBays(ac, 0.08, 0.08, hallU1, hallV1, hallH);

    for (let p = 0; p < 3; p++) {
      const pu = mw >= mh ? mw - 0.20 : 0.24 + p * 0.26;
      const pv = mw >= mh ? 0.24 + p * 0.26 : mh - 0.20;
      if (pu < mw - 0.08 && pv < mh - 0.08) {
        drawAirScrubberPod(ac, pu, pv, 0.09, 8.2 * z);
      }
    }
    return;
  }

  // 2x2 .. 4x4 Modular Automated Gigafactory Campus with Twin Mega-Halls, Skybridge & Scrubber Pod Array!
  const backV1 = mh * 0.44;
  const hallU1 = mw - 0.42;

  // Rear Mega-Module
  drawIsoLotPrism(ctx, proj, 0.08, 0.08, hallU1, backV1, hallH * 1.12, z, '#f8fafc', '#f1f5f9', '#cbd5e1', {
    floors: 3,
    litWin: litWin || nightFactor > 0.25,
    nightFactor,
    seed,
    dayGlassL: '#38bdf8',
    dayGlassR: '#0284c7',
    spandrelCol: 'rgba(14, 165, 233, 0.35)',
    parapetDeckCol: '#e2e8f0',
    trimCol: '#38bdf8',
    season,
  });
  decorateGigafactoryRoofAndBays(ac, 0.08, 0.08, hallU1, backV1, hallH * 1.12);

  // Elevated Glazed Cyan-Lit Skybridge linking Rear & Foreground Mega-Modules
  const brU0 = hallU1 * 0.38;
  const brU1 = hallU1 * 0.62;
  drawIsoLotPrism(
    ctx,
    proj,
    brU0,
    backV1 - 0.02,
    brU1,
    mh * 0.56 + 0.02,
    3.6 * z,
    z,
    '#e2e8f0',
    '#67e8f9',
    '#0284c7',
    { yBaseOff: hallH * 0.54, shadow: false, season }
  );

  // Foreground Mega-Module with illuminated AGV logistics bays
  drawIsoLotPrism(ctx, proj, 0.08, mh * 0.56, hallU1, mh - 0.14, hallH, z, '#f8fafc', '#f1f5f9', '#cbd5e1', {
    floors: 2,
    litWin: litWin || nightFactor > 0.25,
    nightFactor,
    seed: seed + 17,
    dayGlassL: '#38bdf8',
    dayGlassR: '#0284c7',
    spandrelCol: 'rgba(14, 165, 233, 0.35)',
    parapetDeckCol: '#e2e8f0',
    trimCol: '#38bdf8',
    season,
  });
  decorateGigafactoryRoofAndBays(ac, 0.08, mh * 0.56, hallU1, mh - 0.14, hallH);

  // Clean Silver Air-Scrubber Pods arrayed along the right utility terrace
  const podCount = Math.min(5, Math.max(3, mh + 1));
  for (let i = 0; i < podCount; i++) {
    const pv = 0.22 + (i * (mh - 0.52)) / Math.max(1, podCount - 1);
    drawAirScrubberPod(ac, mw - 0.22, pv, 0.105, (8.6 + (i % 2) * 1.2) * z);
  }

  // Clean electric white semi-pod & manicured campus greenery
  if (mw >= 3) {
    drawSemiTrailer(ctx, proj, z, hallU1 * 0.25, mh - 0.12, false, '#f8fafc', '#e2e8f0', nightFactor, season);
    const [tx, ty] = proj(mw - 0.22, mh - 0.18);
    drawMiniTree(ctx, tx, ty, 2.0, z, season, seed);
  }
}

function renderFactory(ac: ArchLotContext): void {
  const variant = resolveFactoryVariant(ac.era, ac.archStyle, ac.seed);
  if (variant === 2) {
    renderHighTechGigafactory(ac);
  } else if (variant === 1) {
    renderChemicalRefinery(ac);
  } else {
    renderSawtoothFoundry(ac);
  }
}

// ============================================================================
// 4. LUMBER CAMP — Rustic Timber Sawmill, Spinning Sawblade, Log Pyramids & Woodchips
// ============================================================================

/**
 * Draws a stepped pyramid of brown horizontal logs with tan cut end-grain rings.
 */
function drawLogPilePyramid(
  ac: ArchLotContext,
  u0: number,
  v0: number,
  u1: number,
  v1: number,
  tiers = 3
): void {
  const { ctx, proj, z } = ac;
  const du = u1 - u0;
  const dv = v1 - v0;
  const alongU = du >= dv;
  const rPx = Math.max(0.85, 1.35 * z);

  for (let t = 0; t < tiers; t++) {
    const count = Math.max(1, tiers - t);
    const yLift = -(t * 1.85 + 0.9) * z;
    for (let i = 0; i < count; i++) {
      const frac = count === 1 ? 0.5 : (i + 0.5 + t * 0.35) / (tiers + 0.4);
      const clampedF = clamp(frac, 0.15, 0.85);
      const pStart = alongU
        ? proj(u0 + 0.02, v0 + dv * clampedF, yLift)
        : proj(u0 + du * clampedF, v0 + 0.02, yLift);
      const pEnd = alongU
        ? proj(u1 - 0.02, v0 + dv * clampedF, yLift)
        : proj(u0 + du * clampedF, v1 - 0.02, yLift);

      // Brown bark trunk cylinder bar
      strokeLine(ctx, pStart, pEnd, '#451a03', rPx * 2.15);
      strokeLine(ctx, pStart, pEnd, '#78350f', rPx * 1.75);
      strokeLine(
        ctx,
        [pStart[0], pStart[1] - rPx * 0.35],
        [pEnd[0], pEnd[1] - rPx * 0.35],
        '#92400e',
        rPx * 0.65
      );

      // Tan cut end-grain face at front end
      ctx.fillStyle = '#fde68a';
      ctx.beginPath();
      ctx.arc(pEnd[0], pEnd[1], Math.max(0.4, rPx * 0.88), 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#92400e';
      ctx.lineWidth = Math.max(0.4, 0.5 * z);
      ctx.stroke();
    }
  }
}

/**
 * Draws yellow-tan sawn milled lumber plank stacks with dark strapping bands.
 */
function drawMilledLumberStack(
  ctx: CanvasRenderingContext2D,
  proj: LotProj,
  z: number,
  u0: number,
  v0: number,
  u1: number,
  v1: number,
  bundles = 2
): void {
  const bH = 1.45 * z;
  for (let b = 0; b < bundles; b++) {
    drawIsoLotPrism(
      ctx,
      proj,
      u0,
      v0,
      u1,
      v1,
      bH,
      z,
      '#fde68a',
      '#f59e0b',
      '#b45309',
      { yBaseOff: b * (bH + 0.35 * z), shadow: b === 0 }
    );
  }
  if (z >= 0.55) {
    const topOff = -(bundles * (bH + 0.35 * z) - 0.35 * z);
    const du = u1 - u0;
    for (const f of [0.28, 0.72]) {
      const su = u0 + du * f;
      strokeLine(ctx, proj(su, v0, topOff), proj(su, v1, topOff), '#451a03', Math.max(0.5, 0.65 * z));
      strokeLine(ctx, proj(su, v1, topOff), proj(su, v1, 0), '#451a03', Math.max(0.5, 0.65 * z));
    }
  }
}

/**
 * Draws a conical golden woodchip & sawdust mound.
 */
function drawWoodchipPile(
  ac: ArchLotContext,
  u: number,
  v: number,
  rLot: number,
  hPx: number
): void {
  const { ctx, proj, z } = ac;
  const [cx, cy] = proj(u, v, 0);
  const rx = lotRadRx(ac, rLot);
  const ry = lotRadRy(ac, rLot);

  ctx.fillStyle = '#b45309';
  ctx.beginPath();
  ctx.ellipse(cx, cy, Math.max(0.4, rx), Math.max(0.4, ry), 0, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = '#f59e0b';
  ctx.beginPath();
  ctx.moveTo(cx - rx, cy);
  ctx.lineTo(cx, cy - hPx);
  ctx.lineTo(cx + rx * 0.15, cy + ry * 0.96);
  ctx.closePath();
  ctx.fill();

  ctx.fillStyle = '#d97706';
  ctx.beginPath();
  ctx.moveTo(cx, cy - hPx);
  ctx.lineTo(cx + rx, cy);
  ctx.lineTo(cx + rx * 0.15, cy + ry * 0.96);
  ctx.closePath();
  ctx.fill();

  if (z >= 0.52) {
    ctx.fillStyle = '#fde68a';
    ctx.beginPath();
    ctx.arc(cx - rx * 0.28, cy - hPx * 0.45, Math.max(0.4, 0.65 * z), 0, Math.PI * 2);
    ctx.fill();
  }
}

/**
 * Draws the spinning silver circular sawblade + metallic glint inside the open sawmill bay.
 */
function drawSpinningCircularSaw(
  ac: ArchLotContext,
  u: number,
  v: number,
  yLiftPx: number
): void {
  const { ctx, proj, z, timeSec } = ac;
  const [sx, sy] = proj(u, v, -yLiftPx);
  const r = Math.max(1.8, 2.9 * z);

  // Saw bench carriage log
  strokeLine(ctx, proj(u - 0.14, v, -yLiftPx + 0.6 * z), proj(u + 0.14, v, -yLiftPx + 0.6 * z), '#78350f', Math.max(1.4, 2.1 * z));

  // Spinning silver steel blade disc
  ctx.save();
  ctx.translate(sx, sy);
  ctx.fillStyle = '#e2e8f0';
  ctx.beginPath();
  ctx.ellipse(0, 0, Math.max(0.4, r), Math.max(0.4, r * 0.78), -0.25, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = '#475569';
  ctx.lineWidth = Math.max(0.55, 0.7 * z);
  ctx.stroke();

  // Spinning glint spokes
  const ang = timeSec * 14.0;
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = Math.max(0.7, 0.95 * z);
  ctx.beginPath();
  ctx.moveTo(Math.cos(ang) * r * 0.88, Math.sin(ang) * r * 0.68);
  ctx.lineTo(-Math.cos(ang) * r * 0.88, -Math.sin(ang) * r * 0.68);
  ctx.moveTo(Math.cos(ang + 1.57) * r * 0.55, Math.sin(ang + 1.57) * r * 0.42);
  ctx.lineTo(-Math.cos(ang + 1.57) * r * 0.55, -Math.sin(ang + 1.57) * r * 0.42);
  ctx.stroke();

  // Brass arbor hub
  ctx.fillStyle = '#f59e0b';
  ctx.beginPath();
  ctx.arc(0, 0, Math.max(0.4, 0.65 * z), 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

function renderLumberCamp(ac: ArchLotContext): void {
  const { ctx, proj, mw, mh, z, level, litWin, nightFactor, seed, season } = ac;
  drawIndustrialLotPad(ac, 'rgba(146, 98, 52, 0.46)', '#78350f', 'sawdust');

  const millH = (6.8 + (level - 1) * 1.4) * z;
  const roofH = 4.0 * z;

  if (mw === 1 && mh === 1) {
    // Rustic timber sawmill shed with pitched shingle roof
    drawIsoLotGable(ctx, proj, 0.08, 0.08, 0.62, 0.64, millH, roofH, z, '#92400e', '#451a03', '#b45309', '#78350f', {
      floors: 1,
      arches: true,
      litWin,
      nightFactor,
      seed,
      season,
    });
    // Spinning silver circular sawblade glint at open front saw bay
    drawSpinningCircularSaw(ac, 0.36, 0.66, 2.2 * z);

    // Stacked brown log pile pyramid (right side)
    drawLogPilePyramid(ac, 0.66, 0.12, 0.94, 0.54, 3);

    // Yellow-tan milled lumber stack (front-left)
    drawMilledLumberStack(ctx, proj, z, 0.10, 0.72, 0.56, 0.92, 2);

    // Golden woodchip pile (front-right)
    drawWoodchipPile(ac, 0.78, 0.78, 0.13, 3.4 * z);
    return;
  }

  // Multi-tile 2x1 .. 4x4 Bustling Sawmill & Forestry Seasoning Yard
  const isSquareBig = mw >= 2 && mh >= 2;
  const shedU1 = isSquareBig ? mw * 0.56 : mw >= mh ? mw * 0.52 : mw - 0.12;
  const shedV1 = isSquareBig ? mh * 0.48 : mw >= mh ? mh - 0.18 : mh * 0.52;

  if (isSquareBig) {
    const [tBackX, tBackY] = proj(mw - 0.22, 0.20);
    drawMiniTree(ctx, tBackX, tBackY, 2.6, z, season, 1);
  }

  // Main rustic timber Head-Rig Sawmill Barn with pitched shingle roof
  drawIsoLotGable(ctx, proj, 0.08, 0.08, shedU1, shedV1, millH * 1.12, roofH * 1.15, z, '#92400e', '#451a03', '#b45309', '#78350f', {
    floors: 1,
    arches: true,
    litWin,
    nightFactor,
    seed,
    chimney: ac.era >= 3,
    season,
  });

  // Open timber-posted saw carriage deck + spinning silver circular sawblades
  drawIsoLotPrism(
    ctx,
    proj,
    0.12,
    shedV1,
    shedU1 - 0.06,
    shedV1 + 0.20,
    1.1 * z,
    z,
    '#d97706',
    '#92400e',
    '#451a03'
  );
  drawSpinningCircularSaw(ac, (0.12 + shedU1) * 0.42, shedV1 + 0.10, 2.5 * z);
  if (mw >= 3) {
    drawSpinningCircularSaw(ac, (0.12 + shedU1) * 0.74, shedV1 + 0.10, 2.5 * z);
  }

  // Multiple stacked brown log pyramids
  if (isSquareBig) {
    drawLogPilePyramid(ac, shedU1 + 0.10, 0.14, mw - 0.12, mh * 0.42, level >= 2 ? 4 : 3);
    if (mw >= 3 && mh >= 3) {
      drawLogPilePyramid(ac, shedU1 + 0.10, mh * 0.46, mw - 0.12, mh * 0.70, 3);
    }
    // Rows of yellow-tan milled lumber stacks in seasoning court
    const stacks = Math.min(4, Math.max(2, mw));
    for (let s = 0; s < stacks; s++) {
      const su0 = 0.12 + s * 0.42;
      if (su0 + 0.32 < mw * 0.66) {
        drawMilledLumberStack(ctx, proj, z, su0, shedV1 + 0.30, su0 + 0.32, mh - 0.14, 2 + (s % 2));
      }
    }
    // Woodchip conveyor chute + golden woodchip mound
    const chipU = mw - 0.30;
    const chipV = mh - 0.28;
    strokeLine(ctx, proj(shedU1 - 0.04, shedV1, -millH * 0.6), proj(chipU, chipV, -4.6 * z), '#64748b', Math.max(1.0, 1.3 * z));
    drawWoodchipPile(ac, chipU, chipV, mw >= 3 ? 0.20 : 0.16, (4.8 + level * 0.8) * z);

    const [tFrontX, tFrontY] = proj(0.18, mh - 0.16);
    drawMiniTree(ctx, tFrontX, tFrontY, 2.3, z, season, 1);
  } else {
    const alongU = mw >= mh;
    drawLogPilePyramid(
      ac,
      alongU ? shedU1 + 0.08 : 0.12,
      alongU ? 0.12 : shedV1 + 0.26,
      alongU ? mw - 0.10 : mw * 0.56,
      alongU ? mh * 0.54 : mh - 0.10,
      3
    );
    drawMilledLumberStack(
      ctx,
      proj,
      z,
      alongU ? shedU1 + 0.08 : mw * 0.60,
      alongU ? mh * 0.60 : shedV1 + 0.26,
      mw - 0.34,
      mh - 0.12,
      2
    );
    drawWoodchipPile(ac, mw - 0.20, mh - 0.22, 0.14, 3.8 * z);
  }
}

// ============================================================================
// 5. MINE — Quarry Pit, Timber Adit, A-Frame Headframe Hoist & Ore-Cart Rails
// ============================================================================

/**
 * Draws a dark stone adit tunnel portal framed with heavy timber bracing & warm lantern.
 */
function drawMineAditPortal(
  ac: ArchLotContext,
  u0: number,
  v0: number,
  u1: number,
  v1: number,
  rockH: number
): void {
  const { ctx, proj, z, season, nightFactor } = ac;
  // Craggy dark basalt rock bluff housing the adit
  drawIsoLotPrism(ctx, proj, u0, v0, u1, v1, rockH, z, '#475569', '#334155', '#1e293b', {
    parapetDeckCol: '#64748b',
    season,
  });

  const du = u1 - u0;
  const pa0 = u0 + du * 0.24;
  const pa1 = u0 + du * 0.76;
  const pH = rockH * 0.74;

  // Deep pitch-black tunnel mouth
  fillQuad(
    ctx,
    proj(pa0, v1, -pH),
    proj(pa1, v1, -pH),
    proj(pa1, v1, -0.1 * z),
    proj(pa0, v1, -0.1 * z),
    '#020617'
  );

  // Heavy oak timber portal bracing (posts + lintel cap + diagonal knee braces)
  const beamW = Math.max(1.15, 1.6 * z);
  strokeLine(ctx, proj(pa0, v1, 0), proj(pa0, v1, -pH), '#92400e', beamW);
  strokeLine(ctx, proj(pa1, v1, 0), proj(pa1, v1, -pH), '#78350f', beamW);
  strokeLine(ctx, proj(pa0 - 0.03, v1, -pH), proj(pa1 + 0.03, v1, -pH), '#b45309', beamW * 1.15);

  // Glowing amber miner's lantern hung from lintel
  const [lx, ly] = proj((pa0 + pa1) * 0.5, v1 + 0.02, -pH + 1.1 * z);
  ctx.fillStyle = nightFactor > 0.2 ? '#fef08a' : '#f59e0b';
  ctx.beginPath();
  ctx.arc(lx, ly, Math.max(0.4, 1.0 * z), 0, Math.PI * 2);
  ctx.fill();
}

/**
 * Draws a tall steel/timber A-frame headframe hoist tower with spinning pulley wheel at top.
 */
function drawHeadframeHoistTower(
  ac: ArchLotContext,
  u: number,
  v: number,
  yBaseOff: number,
  span: number,
  heightPx: number,
  salt: number
): void {
  const { ctx, proj, z, era, timeSec } = ac;
  const steelEra = era >= 3;
  const legMain = steelEra ? '#64748b' : '#92400e';
  const legDark = steelEra ? '#334155' : '#451a03';
  const lw = Math.max(1.0, 1.45 * z);
  const bw = Math.max(0.55, 0.75 * z);

  // Sunk dark shaft collar pit at base
  fillQuad(
    ctx,
    proj(u - span, v - span, -yBaseOff),
    proj(u + span, v - span, -yBaseOff),
    proj(u + span, v + span, -yBaseOff),
    proj(u - span, v + span, -yBaseOff),
    '#020617',
    '#78350f',
    Math.max(0.7, 0.9 * z)
  );

  const topSpan = span * 0.34;
  const yTop = -yBaseOff - heightPx;
  const c00 = proj(u - span, v - span, -yBaseOff);
  const c10 = proj(u + span, v - span, -yBaseOff);
  const c01 = proj(u - span, v + span, -yBaseOff);
  const c11 = proj(u + span, v + span, -yBaseOff);

  const t00 = proj(u - topSpan, v - topSpan, yTop);
  const t10 = proj(u + topSpan, v - topSpan, yTop);
  const t01 = proj(u - topSpan, v + topSpan, yTop);
  const t11 = proj(u + topSpan, v + topSpan, yTop);

  // 4 splayed A-frame corner legs + back diagonal hoist-stay braces
  strokeLine(ctx, c00, t00, legDark, lw);
  strokeLine(ctx, c10, t10, legDark, lw);
  strokeLine(ctx, c01, t01, legMain, lw);
  strokeLine(ctx, c11, t11, legMain, lw);

  // Diagonal X-bracing tiers
  if (z >= 0.5) {
    const midY = -yBaseOff - heightPx * 0.52;
    const midSpan = span * 0.66;
    const m01 = proj(u - midSpan, v + midSpan, midY);
    const m11 = proj(u + midSpan, v + midSpan, midY);
    const m10 = proj(u + midSpan, v - midSpan, midY);
    strokeLine(ctx, m01, m11, legMain, bw);
    strokeLine(ctx, m11, m10, legDark, bw);
    strokeLine(ctx, c01, m11, legMain, bw);
    strokeLine(ctx, c11, m01, legMain, bw);
  }

  // Crown platform cap
  fillQuad(ctx, t00, t10, t11, t01, legMain, '#0f172a', 0.65 * z);

  // Taut hoist cable descending straight into the dark shaft
  const [wheelX, wheelY] = proj(u, v, yTop - 2.3 * z);
  const [shaftX, shaftY] = proj(u, v, -yBaseOff);
  strokeLine(ctx, [wheelX, wheelY], [shaftX, shaftY], '#cbd5e1', Math.max(0.6, 0.8 * z));

  // Spinning spoked pulley / sheave wheel at top!
  const wr = Math.max(1.8, 2.7 * z);
  ctx.save();
  ctx.translate(wheelX, wheelY);
  ctx.strokeStyle = steelEra ? '#e2e8f0' : '#d97706';
  ctx.lineWidth = Math.max(0.85, 1.15 * z);
  ctx.beginPath();
  ctx.arc(0, 0, Math.max(0.4, wr), 0, Math.PI * 2);
  ctx.stroke();

  const spin = timeSec * 3.8 + salt;
  ctx.lineWidth = Math.max(0.55, 0.75 * z);
  ctx.beginPath();
  for (let k = 0; k < 3; k++) {
    const a = spin + (k * Math.PI) / 3;
    ctx.moveTo(Math.cos(a) * wr, Math.sin(a) * wr);
    ctx.lineTo(-Math.cos(a) * wr, -Math.sin(a) * wr);
  }
  ctx.stroke();
  ctx.restore();
}

/**
 * Draws narrow-gauge iron ore-cart rails + heaped iron ore cart with stone & glinting gold!
 */
function drawOreRailsAndCarts(
  ac: ArchLotContext,
  u0: number,
  v0: number,
  u1: number,
  v1: number,
  cartFracs: number[]
): void {
  const { ctx, proj, z, timeSec } = ac;
  const du = u1 - u0;
  const dv = v1 - v0;
  const len = Math.hypot(du, dv);
  if (len < 0.12) return;

  // Perpendicular tie vector in lot space
  const pu = (-dv / len) * 0.055;
  const pv = (du / len) * 0.055;

  // Wooden crossties
  if (z >= 0.5) {
    const ties = Math.max(3, Math.round(len * 8));
    for (let i = 0; i <= ties; i++) {
      const f = i / ties;
      const cu = u0 + du * f;
      const cv = v0 + dv * f;
      strokeLine(ctx, proj(cu - pu * 1.3, cv - pv * 1.3), proj(cu + pu * 1.3, cv + pv * 1.3), '#78350f', Math.max(0.65, 0.85 * z));
    }
  }

  // Twin gleaming iron rails
  strokeLine(ctx, proj(u0 - pu, v0 - pv), proj(u1 - pu, v1 - pv), '#cbd5e1', Math.max(0.65, 0.85 * z));
  strokeLine(ctx, proj(u0 + pu, v0 + pv), proj(u1 + pu, v1 + pv), '#94a3b8', Math.max(0.65, 0.85 * z));

  // Ore carts heaped with stone & glinting gold!
  const glisten = 0.72 + 0.28 * Math.sin(timeSec * 5.2);
  for (let idx = 0; idx < cartFracs.length; idx++) {
    const f = clamp(cartFracs[idx], 0.12, 0.90);
    const cu = u0 + du * f;
    const cv = v0 + dv * f;
    const cs = 0.085;

    // Dark iron cart tub
    drawIsoLotPrism(
      ctx,
      proj,
      cu - cs,
      cv - cs,
      cu + cs,
      cv + cs,
      2.1 * z,
      z,
      '#475569',
      '#334155',
      '#0f172a',
      { yBaseOff: 0.65 * z, shadow: true }
    );

    // Heaped stone & glinting gold nuggets on top of cart
    const [mx, my] = proj(cu, cv, -2.85 * z);
    ctx.fillStyle = '#64748b';
    ctx.beginPath();
    ctx.ellipse(mx, my, Math.max(0.4, 2.3 * z), Math.max(0.4, 1.35 * z), 0, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = `rgba(250, 204, 21, ${glisten.toFixed(2)})`;
    ctx.beginPath();
    ctx.arc(mx - 0.7 * z, my - 0.3 * z, Math.max(0.4, 0.9 * z), 0, Math.PI * 2);
    ctx.arc(mx + 0.8 * z, my + 0.1 * z, Math.max(0.4, 0.75 * z), 0, Math.PI * 2);
    ctx.fill();
  }
}

function renderMine(ac: ArchLotContext): void {
  const { ctx, proj, mw, mh, z, level, season, litWin, nightFactor, seed } = ac;
  drawIndustrialLotPad(ac, 'rgba(51, 65, 85, 0.72)', '#1e293b', 'quarry');

  const hoistH = (12.5 + (level - 1) * 2.2) * z;

  if (mw === 1 && mh === 1) {
    // Dark stone adit portal with timber bracing at back-left
    drawMineAditPortal(ac, 0.08, 0.08, 0.56, 0.44, 7.6 * z);

    // Winch hoist house at back-right
    drawIsoLotGable(ctx, proj, 0.60, 0.10, 0.92, 0.42, 5.4 * z, 2.4 * z, z, '#475569', '#1e293b', '#94a3b8', '#475569', {
      floors: 1,
      litWin,
      nightFactor,
      seed,
      season,
    });

    // Tall A-frame headframe hoist tower over shaft collar + cable to winch shed
    drawHeadframeHoistTower(ac, 0.68, 0.64, 0, 0.13, hoistH, seed * 0.2);
    strokeLine(ctx, proj(0.68, 0.64, -hoistH - 2.2 * z), proj(0.76, 0.36, -5.4 * z), '#94a3b8', Math.max(0.55, 0.75 * z));

    // Narrow iron ore-cart rails emerging from adit with gold-heaped ore cart!
    drawOreRailsAndCarts(ac, 0.32, 0.44, 0.32, 0.92, [0.68]);
    return;
  }

  const isSquareBig = mw >= 2 && mh >= 2;
  if (!isSquareBig) {
    const alongU = mw >= mh;
    drawMineAditPortal(ac, 0.08, 0.08, alongU ? 0.76 : mw - 0.10, alongU ? mh * 0.52 : 0.68, 8.6 * z);
    drawHeadframeHoistTower(
      ac,
      alongU ? mw * 0.62 : 0.50,
      alongU ? 0.48 : mh * 0.62,
      0,
      0.16,
      hoistH * 1.08,
      seed * 0.19
    );
    drawOreRailsAndCarts(
      ac,
      alongU ? 0.42 : 0.48,
      alongU ? mh * 0.52 : 0.68,
      alongU ? mw - 0.12 : 0.48,
      alongU ? mh - 0.16 : mh - 0.12,
      [0.36, 0.78]
    );
    return;
  }

  // 2x2 .. 4x4 Terraced Quarry Pit, Timber-Braced Adit, Ore Crusher Chute & Twin Headframe Hoist Towers!
  // 1) Stepped Quarry Terraces cut into middle-foreground rock pit
  const pitU0 = 0.16;
  const pitV0 = mh * 0.46;
  const pitU1 = mw * 0.60;
  const pitV1 = mh - 0.14;
  fillQuad(
    ctx,
    proj(pitU0, pitV0),
    proj(pitU1, pitV0),
    proj(pitU1, pitV1),
    proj(pitU0, pitV1),
    '#1e293b',
    '#475569',
    Math.max(0.8, 1.0 * z)
  );
  // Inner deeper quarry bench
  const inU0 = pitU0 + 0.18;
  const inV0 = pitV0 + 0.18;
  const inU1 = pitU1 - 0.18;
  const inV1 = pitV1 - 0.18;
  if (inU1 - inU0 > 0.25 && inV1 - inV0 > 0.25) {
    // Shaded cliff risers inside quarry terrace
    fillQuad(
      ctx,
      proj(inU0, inV0, 0),
      proj(inU1, inV0, 0),
      proj(inU1, inV0, 3.2 * z),
      proj(inU0, inV0, 3.2 * z),
      '#0f172a'
    );
    fillQuad(
      ctx,
      proj(inU0, inV0, 0),
      proj(inU0, inV1, 0),
      proj(inU0, inV1, 3.2 * z),
      proj(inU0, inV0, 3.2 * z),
      '#334155'
    );
    fillQuad(
      ctx,
      proj(inU0, inV0, 3.2 * z),
      proj(inU1, inV0, 3.2 * z),
      proj(inU1, inV1, 3.2 * z),
      proj(inU0, inV1, 3.2 * z),
      '#020617',
      '#334155',
      0.7 * z
    );
  }

  // 2) Back Rock Cliff & Timber-Braced Adit Portal + Hoist Engine House
  drawMineAditPortal(ac, 0.10, 0.08, mw * 0.48, mh * 0.38, (9.8 + level * 1.4) * z);

  drawIsoLotGable(
    ctx,
    proj,
    mw * 0.52,
    0.10,
    mw - 0.10,
    mh * 0.36,
    7.8 * z,
    3.2 * z,
    z,
    '#475569',
    '#1e293b',
    '#94a3b8',
    '#475569',
    { floors: 1, litWin, nightFactor, seed: seed + 11, season }
  );

  // 3) Twin A-Frame Headframe Hoist Towers with spinning pulley wheels!
  const h1u = mw * 0.72;
  const h1v = mh * 0.52;
  const h2u = mw * 0.82;
  const h2v = mh * 0.80;
  drawHeadframeHoistTower(ac, h1u, h1v, 0, 0.16, hoistH * 1.18, seed * 0.13);
  strokeLine(ctx, proj(h1u, h1v, -hoistH * 1.18 - 2.2 * z), proj(mw * 0.68, mh * 0.34, -7.2 * z), '#cbd5e1', Math.max(0.6, 0.8 * z));

  // Ore Crusher Chute & Hopper Tower beside shaft
  const crU0 = mw * 0.56;
  const crU1 = mw * 0.70;
  const crV0 = mh * 0.66;
  const crV1 = mh * 0.88;
  drawRawOreHopper(ac, crU0, crV0, crU1, crV1);
  // Inclined crusher chute linking hoist tower 1 to crusher hopper
  strokeLine(
    ctx,
    proj(h1u - 0.06, h1v + 0.06, -hoistH * 0.62),
    proj((crU0 + crU1) * 0.5, (crV0 + crV1) * 0.5, -5.2 * z),
    '#64748b',
    Math.max(1.5, 2.1 * z)
  );

  drawHeadframeHoistTower(ac, h2u, h2v, 0, 0.15, hoistH * 1.06, seed * 0.37 + 1.4);
  strokeLine(ctx, proj(h2u, h2v, -hoistH * 1.06 - 2.2 * z), proj(mw * 0.82, mh * 0.34, -7.2 * z), '#cbd5e1', Math.max(0.6, 0.8 * z));

  // 4) Narrow iron ore-cart rails emerging from adit along quarry rim with gold-glinting ore carts!
  drawOreRailsAndCarts(ac, mw * 0.28, mh * 0.38, mw * 0.62, mh - 0.10, [0.28, 0.64, 0.88]);
}

// ============================================================================
// 6. GRANARY — Era I–II Terracotta Storehouse / Era III+ Cylindrical Grain Silo Battery
// ============================================================================

/**
 * Draws terracotta amphorae jars & plump burlap grain sacks on a classical storehouse apron.
 */
function drawAmphoraeAndGrainSacks(
  ac: ArchLotContext,
  u0: number,
  v0: number,
  u1: number,
  v1: number
): void {
  const { ctx, proj, z } = ac;
  if (z < 0.46) return;
  const du = u1 - u0;
  const dv = v1 - v0;

  // Plump golden-tan burlap grain sacks
  for (let i = 0; i < 3; i++) {
    const [sx, sy] = proj(u0 + du * (0.22 + i * 0.26), v0 + dv * 0.42);
    ctx.fillStyle = '#e7d5a8';
    ctx.beginPath();
    ctx.ellipse(sx, sy - 1.0 * z, Math.max(0.4, 1.55 * z), Math.max(0.4, 1.15 * z), 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#92400e';
    ctx.lineWidth = Math.max(0.4, 0.5 * z);
    ctx.stroke();
  }

  // Terracotta amphorae jars
  for (let j = 0; j < 3; j++) {
    const [ax, ay] = proj(u0 + du * (0.26 + j * 0.24), v0 + dv * 0.78);
    ctx.fillStyle = '#c2410c';
    ctx.beginPath();
    ctx.ellipse(ax, ay - 1.4 * z, Math.max(0.4, 1.05 * z), Math.max(0.4, 1.55 * z), 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#fb923c';
    ctx.fillRect(ax - 0.55 * z, ay - 3.2 * z, 1.1 * z, 0.7 * z);
  }
}

function renderGranary(ac: ArchLotContext): void {
  const { ctx, proj, mw, mh, z, era, level, season, litWin, nightFactor, seed, facing } = ac;

  if (era <= 2) {
    // Era I–II: Terracotta-Roofed Stone & Timber Grain Storehouse with Amphorae, Grain Sacks & Hoist
    drawIndustrialLotPad(ac, 'rgba(180, 152, 118, 0.52)', '#8c6d46', 'cobble');
    const wallH = (8.5 + (level - 1) * 1.8) * z;
    const roofH = 4.2 * z;

    if (mw === 1 && mh === 1) {
      drawIsoLotGable(ctx, proj, 0.08, 0.08, 0.76, 0.68, wallH, roofH, z, '#ea580c', '#9a3412', '#f5ebd9', '#bfa98d', {
        floors: 2,
        arches: true,
        quoins: true,
        litWin,
        nightFactor,
        seed,
        season,
      });
      drawProjectingHoistBeam(ctx, proj, z, 0.42, 0.68, 'sw', wallH * 0.82, false, 'sack');
      drawAmphoraeAndGrainSacks(ac, 0.12, 0.70, 0.90, 0.94);
      return;
    }

    const isSquareBig = mw >= 2 && mh >= 2;
    if (!isSquareBig) {
      const alongU = mw >= mh;
      const hu1 = alongU ? mw - 0.10 : mw - 0.28;
      const hv1 = alongU ? mh - 0.28 : mh - 0.10;
      drawIsoLotGable(ctx, proj, 0.08, 0.08, hu1, hv1, wallH, roofH, z, '#ea580c', '#9a3412', '#f5ebd9', '#bfa98d', {
        floors: 2,
        arches: true,
        quoins: true,
        litWin,
        nightFactor,
        seed,
        season,
      });
      drawProjectingHoistBeam(ctx, proj, z, (0.08 + hu1) * 0.5, hv1, 'sw', wallH * 0.82, false, 'sack');
      drawAmphoraeAndGrainSacks(ac, 0.16, alongU ? hv1 + 0.02 : 0.20, mw - 0.14, mh - 0.06);
      return;
    }

    // 2x2 .. 4x4 Imperial Terracotta Horreum / Tithe Storehouse Courtyard
    drawIsoLotGable(ctx, proj, 0.08, 0.08, mw - 0.08, mh * 0.44, wallH * 1.12, roofH * 1.1, z, '#ea580c', '#9a3412', '#f5ebd9', '#bfa98d', {
      floors: 2,
      arches: true,
      quoins: true,
      litWin,
      nightFactor,
      seed,
      season,
    });
    drawProjectingHoistBeam(ctx, proj, z, mw * 0.62, mh * 0.44, 'sw', wallH * 0.88, false, 'sack');

    drawIsoLotGable(ctx, proj, 0.08, mh * 0.44, mw * 0.38, mh - 0.10, wallH * 0.94, roofH, z, '#c2410c', '#7c2d12', '#ede0c8', '#b89f82', {
      floors: 2,
      arches: true,
      litWin,
      nightFactor,
      seed: seed + 17,
      season,
    });
    drawProjectingHoistBeam(ctx, proj, z, mw * 0.38, mh * 0.72, 'se', wallH * 0.76, false, 'sack');

    drawAmphoraeAndGrainSacks(ac, mw * 0.44, mh * 0.52, mw - 0.14, mh - 0.14);
    return;
  }

  // Era III–V: Iconic Tall Cylindrical Concrete/Galvanized Grain Elevator Silos (2–6+ silos!)
  // linked by an Overhead Headhouse Conveyor Gallery!
  drawIndustrialLotPad(ac, 'rgba(100, 116, 139, 0.68)', '#475569', 'asphalt');
  const galvanized = era >= 4;
  const siloTop = galvanized ? '#f8fafc' : '#e7e5e4';
  const siloLeft = galvanized ? '#e2e8f0' : '#d6d3d1';
  const siloRight = galvanized ? '#64748b' : '#78716c';
  const siloH = (16.5 + (level - 1) * 2.8 + Math.min(4, (mw + mh) * 0.9)) * z;

  const drawSiloWithRings = (u: number, v: number, rLot: number, h: number) => {
    const [cx, cy] = proj(u, v, 0);
    const rx = lotRadRx(ac, rLot);
    const ry = lotRadRy(ac, rLot);
    drawIsoCylinder(ctx, cx, cy, rx, ry, h, siloTop, siloLeft, siloRight);
    if (galvanized && z >= 0.52) {
      ctx.strokeStyle = 'rgba(71, 85, 105, 0.36)';
      ctx.lineWidth = Math.max(0.45, 0.55 * z);
      for (const f of [0.25, 0.5, 0.75]) {
        ctx.beginPath();
        ctx.ellipse(cx, cy - h * f, Math.max(0.4, rx), Math.max(0.4, ry), 0, 0, Math.PI);
        ctx.stroke();
      }
    }
  };

  if (mw === 1 && mh === 1) {
    drawStreetWalkwayOrDrive(ctx, ac.sx, ac.sy, ac.tileW, ac.tileH, z, facing, 'driveway');

    // Battery of 2 tall cylindrical silos
    drawSiloWithRings(0.32, 0.38, 0.16, siloH);
    drawSiloWithRings(0.68, 0.38, 0.16, siloH);

    // Overhead headhouse conveyor gallery linking silos across their crowns
    drawIsoLotPrism(ctx, proj, 0.14, 0.24, 0.86, 0.52, 3.6 * z, z, '#cbd5e1', '#f1f5f9', '#64748b', {
      yBaseOff: siloH,
      floors: 1,
      litWin,
      nightFactor,
      seed,
      season,
      shadow: false,
    });
    // Vertical elevator headhouse cupola at left end
    drawIsoLotPrism(ctx, proj, 0.14, 0.22, 0.42, 0.54, 6.2 * z, z, '#94a3b8', '#e2e8f0', '#475569', {
      yBaseOff: siloH + 3.6 * z,
      floors: 1,
      litWin,
      nightFactor,
      seed: seed + 5,
      season,
      shadow: false,
    });

    // Receiving truck bay shed in front + inclined grain auger spout
    drawIsoLotPrism(ctx, proj, 0.20, 0.64, 0.82, 0.90, 5.2 * z, z, '#334155', '#cbd5e1', '#64748b', {
      arches: true,
      season,
    });
    strokeLine(ctx, proj(0.50, 0.48, -siloH * 0.82), proj(0.52, 0.76, -5.2 * z), '#94a3b8', Math.max(1.0, 1.3 * z));
    return;
  }

  // Multi-tile 2x1 .. 4x4 Grain Elevator Terminal (Battery of 3 to 6+ Cylindrical Silos + Overhead Gallery!)
  const alongU = mw >= mh;
  const longSpan = Math.max(mw, mh);
  const shortSpan = Math.min(mw, mh);
  const siloCount = clamp(Math.round(longSpan * 2), 3, 6);
  const doubleRow = shortSpan >= 2;
  const rLot = clamp((longSpan - 0.32) / (siloCount * 2.15), 0.13, 0.22);

  const silos: [number, number][] = [];
  for (let i = 0; i < siloCount; i++) {
    const posLong = 0.22 + ((longSpan - 0.44) * (i + 0.5)) / siloCount;
    if (doubleRow) {
      const r0 = 0.26;
      const r1 = 0.26 + rLot * 2.05;
      silos.push(alongU ? [posLong, r0] : [r0, posLong]);
      silos.push(alongU ? [posLong, r1] : [r1, posLong]);
    } else {
      silos.push(alongU ? [posLong, 0.36] : [0.36, posLong]);
    }
  }
  silos.sort((a, b) => a[0] + a[1] - (b[0] + b[1]));
  for (const [su, sv] of silos) {
    drawSiloWithRings(su, sv, rLot, siloH);
  }

  // Continuous Overhead Headhouse Conveyor Gallery spanning the entire silo battery!
  const galA0 = 0.14;
  const galA1 = longSpan - 0.14;
  const galB0 = 0.16;
  const galB1 = doubleRow ? 0.26 + rLot * 3.05 : 0.54;
  const gu0 = alongU ? galA0 : galB0;
  const gv0 = alongU ? galB0 : galA0;
  const gu1 = alongU ? galA1 : galB1;
  const gv1 = alongU ? galB1 : galA1;

  drawIsoLotPrism(ctx, proj, gu0, gv0, gu1, gv1, 4.2 * z, z, '#cbd5e1', '#f8fafc', '#64748b', {
    yBaseOff: siloH,
    floors: 1,
    litWin,
    nightFactor,
    seed,
    season,
    shadow: false,
  });

  // Towering Elevator Headhouse at primary end of gallery
  const hhSpan = Math.min(0.68, (galA1 - galA0) * 0.28);
  drawIsoLotPrism(
    ctx,
    proj,
    gu0,
    gv0,
    alongU ? gu0 + hhSpan : gu1,
    alongU ? gv1 : gv0 + hhSpan,
    8.5 * z,
    z,
    '#64748b',
    '#e2e8f0',
    '#475569',
    {
      yBaseOff: siloH + 4.2 * z,
      floors: 2,
      litWin,
      nightFactor,
      seed: seed + 13,
      season,
      shadow: false,
    }
  );

  // Foreground Grain Receiving & Rail/Truck Loading House + Inclined Grain Conveyor Spouts
  if (shortSpan >= 2) {
    const recU0 = alongU ? 0.16 : galB1 + 0.12;
    const recV0 = alongU ? galB1 + 0.12 : 0.16;
    const recU1 = alongU ? mw * 0.64 : mw - 0.14;
    const recV1 = alongU ? mh - 0.16 : mh * 0.64;

    drawIsoLotGable(
      ctx,
      proj,
      recU0,
      recV0,
      recU1,
      recV1,
      6.8 * z,
      2.8 * z,
      z,
      '#0f766e',
      '#115e59',
      '#e2e8f0',
      '#94a3b8',
      { floors: 1, arches: true, litWin, nightFactor, seed: seed + 29, season }
    );

    // Overhead inclined grain spout bridges from silo gallery down to loading house
    strokeLine(
      ctx,
      proj((gu0 + gu1) * 0.42, (gv0 + gv1) * 0.5, -siloH),
      proj((recU0 + recU1) * 0.5, (recV0 + recV1) * 0.5, -8.2 * z),
      '#cbd5e1',
      Math.max(1.3, 1.8 * z)
    );

    if (mw >= 3 && mh >= 3) {
      drawSemiTrailer(ctx, proj, z, mw - 0.82, mh - 0.42, false, '#d97706', '#fde68a', nightFactor, season);
    }
  }
}

// ============================================================================
// 7. POWER PLANT — Era I–III Coal/Steam, Era IV Containment Dome, Era V Astral Tokamak
// ============================================================================

/**
 * Draws a high-voltage transformer switchyard with insulator coils & steel gantry portal.
 */
function drawTransformerSwitchyard(
  ac: ArchLotContext,
  u0: number,
  v0: number,
  u1: number,
  v1: number
): void {
  const { ctx, proj, z, nightFactor, timeSec } = ac;
  const du = u1 - u0;
  const dv = v1 - v0;
  if (du < 0.16 || dv < 0.16) return;

  // Gravel switchyard pad
  fillQuad(
    ctx,
    proj(u0, v0),
    proj(u1, v0),
    proj(u1, v1),
    proj(u0, v1),
    'rgba(51, 65, 85, 0.78)',
    '#94a3b8',
    Math.max(0.6, 0.75 * z)
  );

  // Grey finned transformer boxes + ceramic insulator coils
  const units = Math.max(1, Math.min(3, Math.round(Math.max(du, dv) * 1.8)));
  for (let i = 0; i < units; i++) {
    const f = (i + 0.5) / units;
    const tu = du >= dv ? u0 + du * f : (u0 + u1) * 0.5;
    const tv = du >= dv ? (v0 + v1) * 0.55 : v0 + dv * f;
    drawIsoLotPrism(
      ctx,
      proj,
      tu - 0.09,
      tv - 0.09,
      tu + 0.09,
      tv + 0.09,
      2.6 * z,
      z,
      '#94a3b8',
      '#64748b',
      '#334155',
      { shadow: false }
    );

    // Ribbed ceramic insulator coils rising from transformer top
    if (z >= 0.48) {
      for (const off of [-0.04, 0.04]) {
        const [ix, iy] = proj(tu + off, tv - off, -2.6 * z);
        strokeLine(ctx, [ix, iy], [ix, iy - 2.6 * z], '#7dd3fc', Math.max(1.0, 1.35 * z));
        strokeLine(ctx, [ix, iy - 0.8 * z], [ix, iy - 1.1 * z], '#334155', Math.max(1.3, 1.7 * z));
        strokeLine(ctx, [ix, iy - 1.7 * z], [ix, iy - 2.0 * z], '#334155', Math.max(1.3, 1.7 * z));
      }
    }
  }

  // Steel H-frame transmission gantry portal & busbars
  const gH = 7.4 * z;
  const gL = proj(u0 + 0.05, (v0 + v1) * 0.35, 0);
  const gR = proj(u1 - 0.05, (v0 + v1) * 0.35, 0);
  const gLT = [gL[0], gL[1] - gH] as [number, number];
  const gRT = [gR[0], gR[1] - gH] as [number, number];
  strokeLine(ctx, gL, gLT, '#cbd5e1', Math.max(0.85, 1.15 * z));
  strokeLine(ctx, gR, gRT, '#94a3b8', Math.max(0.85, 1.15 * z));
  strokeLine(ctx, [gLT[0] - 1.2 * z, gLT[1] + 1.0 * z], [gRT[0] + 1.2 * z, gRT[1] + 1.0 * z], '#e2e8f0', Math.max(0.85, 1.15 * z));

  // Subtle electric corona shimmer at night
  if (nightFactor > 0.25 && Math.sin(timeSec * 8.5) > 0.55) {
    const mx = (gLT[0] + gRT[0]) * 0.5;
    const my = (gLT[1] + gRT[1]) * 0.5 + 1.0 * z;
    ctx.fillStyle = '#67e8f9';
    ctx.beginPath();
    ctx.arc(mx, my, Math.max(0.4, 1.1 * z), 0, Math.PI * 2);
    ctx.fill();
  }
}

/**
 * Draws an Era IV Clean White Nuclear Containment Cylinder + Dome.
 */
function drawContainmentDomeUnit(
  ac: ArchLotContext,
  u: number,
  v: number,
  rLot: number,
  drumH: number
): void {
  const { ctx, proj, z, season } = ac;
  const [cx, cy] = proj(u, v, 0);
  const rx = lotRadRx(ac, rLot);
  const ry = lotRadRy(ac, rLot);

  drawIsoCylinder(ctx, cx, cy, rx, ry, drumH, '#f8fafc', '#f8fafc', '#cbd5e1');

  // Crisp cobalt safety accent band near top of containment drum
  ctx.strokeStyle = '#0284c7';
  ctx.lineWidth = Math.max(0.85, 1.15 * z);
  ctx.beginPath();
  ctx.ellipse(cx, cy - drumH * 0.85, Math.max(0.4, rx * 1.01), Math.max(0.4, ry * 1.01), 0, 0, Math.PI);
  ctx.stroke();

  // Clean white hemispherical containment dome
  drawIsoDome(
    ctx,
    cx,
    cy - ry,
    rx * 2.15,
    ry * 2.15,
    drumH,
    rx * 0.98,
    '#ffffff',
    '#cbd5e1',
    undefined,
    season === 'Winter'
  );
}

/**
 * Draws an Era V Crystalline Glass & Titanium Energy Pylon.
 */
function drawAstralEnergyPylon(
  ac: ArchLotContext,
  u: number,
  v: number,
  heightPx: number,
  coreCenter: [number, number],
  salt: number
): void {
  const { ctx, proj, z, timeSec, nightFactor } = ac;
  const s = 0.085;
  // Titanium base plinth
  drawIsoLotPrism(ctx, proj, u - s, v - s, u + s, v + s, 2.4 * z, z, '#475569', '#334155', '#0f172a');

  // Luminous glass-and-crystal obelisk shaft
  const [bx, by] = proj(u, v, -2.4 * z);
  const topY = by - heightPx;
  const hw = 2.4 * z;

  ctx.fillStyle = 'rgba(103, 232, 249, 0.82)';
  ctx.beginPath();
  ctx.moveTo(bx - hw, by);
  ctx.lineTo(bx, by + hw * 0.5);
  ctx.lineTo(bx, topY);
  ctx.closePath();
  ctx.fill();

  ctx.fillStyle = 'rgba(168, 85, 247, 0.86)';
  ctx.beginPath();
  ctx.moveTo(bx, by + hw * 0.5);
  ctx.lineTo(bx + hw, by);
  ctx.lineTo(bx, topY);
  ctx.closePath();
  ctx.fill();

  ctx.strokeStyle = '#f8fafc';
  ctx.lineWidth = Math.max(0.55, 0.75 * z);
  ctx.beginPath();
  ctx.moveTo(bx - hw, by);
  ctx.lineTo(bx, topY);
  ctx.lineTo(bx + hw, by);
  ctx.stroke();

  // Pulsing energy orb & plasma arc tether toward central Tokamak
  const pulse = 0.72 + 0.28 * Math.sin(timeSec * 4.5 + salt);
  ctx.fillStyle = `rgba(240, 171, 252, ${(0.85 * pulse).toFixed(2)})`;
  ctx.beginPath();
  ctx.arc(bx, topY, Math.max(0.4, (1.4 + nightFactor * 0.5) * z), 0, Math.PI * 2);
  ctx.fill();

  ctx.strokeStyle = `rgba(56, 189, 248, ${(0.45 + 0.35 * pulse).toFixed(2)})`;
  ctx.lineWidth = Math.max(0.65, 0.9 * z);
  ctx.beginPath();
  ctx.moveTo(bx, topY);
  ctx.quadraticCurveTo(
    (bx + coreCenter[0]) * 0.5,
    Math.min(topY, coreCenter[1]) - 3.2 * z,
    coreCenter[0],
    coreCenter[1]
  );
  ctx.stroke();
}

/**
 * Draws the Era V Astral Tokamak Fusion Core — luminous violet/cyan magnetic containment torus ring!
 */
function drawAstralTokamakCore(
  ac: ArchLotContext,
  u: number,
  v: number,
  rLot: number
): [number, number] {
  const { ctx, proj, z, timeSec, nightFactor } = ac;
  const [gx, gy] = proj(u, v, 0);
  const rx = Math.max(5.2 * z, lotRadRx(ac, rLot));
  const ry = Math.max(2.7 * z, lotRadRy(ac, rLot));
  const pedH = 3.2 * z;
  const torusY = gy - pedH - 2.6 * z;
  const tubeW = Math.max(2.6 * z, rx * 0.32);

  // Dark obsidian octagonal containment dais
  drawIsoCylinder(ctx, gx, gy, rx * 1.12, ry * 1.12, pedH, '#1e1b4b', '#312e81', '#0f172a');

  // Ethereal violet/cyan floor & night aura glow
  const pulse = 0.78 + 0.22 * Math.sin(timeSec * 3.6);
  ctx.fillStyle = `rgba(168, 85, 247, ${((0.26 + nightFactor * 0.28) * pulse).toFixed(2)})`;
  ctx.beginPath();
  ctx.ellipse(gx, torusY + 1.0 * z, Math.max(0.4, rx * 1.32), Math.max(0.4, ry * 1.32), 0, 0, Math.PI * 2);
  ctx.fill();

  // Back half of superconducting silver D-coils
  ctx.strokeStyle = '#94a3b8';
  ctx.lineWidth = Math.max(0.9, 1.25 * z);
  for (let k = 0; k < 4; k++) {
    const a = Math.PI + ((k + 0.5) * Math.PI) / 4;
    const cxCoil = gx + Math.cos(a) * rx;
    const cyCoil = torusY + Math.sin(a) * ry;
    ctx.beginPath();
    ctx.ellipse(cxCoil, cyCoil, Math.max(0.4, tubeW * 0.45), Math.max(0.4, tubeW * 0.72), 0, 0, Math.PI * 2);
    ctx.stroke();
  }

  // Luminous Violet/Cyan Magnetic Containment Torus Ring!
  // 1) Outer violet magnetic plasma sheath
  ctx.strokeStyle = '#7e22ce';
  ctx.lineWidth = tubeW * 1.18;
  ctx.beginPath();
  ctx.ellipse(gx, torusY, Math.max(0.4, rx), Math.max(0.4, ry), 0, 0, Math.PI * 2);
  ctx.stroke();

  // 2) Radiant magenta-violet mid-core
  ctx.strokeStyle = '#c084fc';
  ctx.lineWidth = tubeW * 0.78;
  ctx.beginPath();
  ctx.ellipse(gx, torusY, Math.max(0.4, rx), Math.max(0.4, ry), 0, 0, Math.PI * 2);
  ctx.stroke();

  // 3) Incandescent cyan-white fusion plasma filament
  ctx.strokeStyle = '#67e8f9';
  ctx.lineWidth = Math.max(1.1, tubeW * 0.36);
  ctx.beginPath();
  ctx.ellipse(gx, torusY, Math.max(0.4, rx), Math.max(0.4, ry), 0, 0, Math.PI * 2);
  ctx.stroke();

  // Orbiting plasma harmonic nodes racing around the torus
  for (let n = 0; n < 3; n++) {
    const ang = timeSec * 2.9 + (n * Math.PI * 2) / 3;
    const nx = gx + Math.cos(ang) * rx;
    const ny = torusY + Math.sin(ang) * ry;
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(nx, ny, Math.max(0.4, tubeW * 0.24), 0, Math.PI * 2);
    ctx.fill();
  }

  // Central solenoid spire rising through torus eye
  const solH = tubeW * 2.1;
  drawIsoCylinder(ctx, gx, torusY + ry * 0.25, Math.max(1.1, rx * 0.22), Math.max(0.6, ry * 0.22), solH, '#e0f2fe', '#38bdf8', '#4c1d95');

  // Front half of superconducting titanium C-coil clamps straddling the glowing plasma torus!
  ctx.strokeStyle = '#e2e8f0';
  ctx.lineWidth = Math.max(1.0, 1.35 * z);
  for (let k = 0; k < 4; k++) {
    const a = ((k + 0.5) * Math.PI) / 4;
    const cxCoil = gx + Math.cos(a) * rx;
    const cyCoil = torusY + Math.sin(a) * ry;
    ctx.beginPath();
    ctx.ellipse(cxCoil, cyCoil, Math.max(0.4, tubeW * 0.48), Math.max(0.4, tubeW * 0.74), 0, -Math.PI * 0.65, Math.PI * 0.65);
    ctx.stroke();
  }

  return [gx, torusY - solH + 1.0 * z];
}

function renderPowerPlant(ac: ArchLotContext): void {
  const { ctx, proj, mw, mh, z, era, level, season, litWin, nightFactor, seed } = ac;

  // ERA V: Astral Tokamak Fusion Core — Luminous Violet/Cyan Torus & Glass Energy Pylons!
  if (era === 5) {
    drawIndustrialLotPad(ac, 'rgba(30, 27, 75, 0.78)', '#38bdf8', 'tech');
    const pylonH = (10.5 + (level - 1) * 2.0 + Math.min(4, mw + mh)) * z;

    if (mw === 1 && mh === 1) {
      const coreTop = drawAstralTokamakCore(ac, 0.48, 0.48, 0.26);
      drawAstralEnergyPylon(ac, 0.18, 0.80, pylonH * 0.78, coreTop, 0.5);
      drawAstralEnergyPylon(ac, 0.80, 0.80, pylonH * 0.78, coreTop, 2.1);
      return;
    }

    const cu = mw * 0.5;
    const cv = mh * 0.5;
    const rCore = clamp(Math.min(mw, mh) * 0.24, 0.28, 0.72);
    // Back pylons first (low u+v)
    const approxCoreTop = proj(cu, cv, -(6.5 + rCore * 14) * z);
    drawAstralEnergyPylon(ac, 0.20, 0.20, pylonH, approxCoreTop, 0.0);
    drawAstralEnergyPylon(ac, mw - 0.20, 0.20, pylonH, approxCoreTop, 1.6);
    drawAstralEnergyPylon(ac, 0.20, mh - 0.20, pylonH, approxCoreTop, 3.1);

    // Central Luminous Astral Tokamak Torus Ring
    const exactTop = drawAstralTokamakCore(ac, cu, cv, rCore);

    // Front pylon(s)
    drawAstralEnergyPylon(ac, mw - 0.20, mh - 0.20, pylonH, exactTop, 4.7);
    if (mw >= 3 && mh >= 3) {
      drawIsoLotPrism(ctx, proj, mw * 0.34, mh - 0.34, mw * 0.66, mh - 0.10, 5.8 * z, z, '#312e81', '#38bdf8', '#4c1d95', {
        floors: 1,
        litWin: true,
        nightFactor: Math.max(0.5, nightFactor),
        seed,
        season,
      });
    }
    return;
  }

  // ERA IV: Clean White Containment Dome + Twin Cooling Towers + Blue Turbine Hall!
  if (era === 4) {
    drawIndustrialLotPad(ac, 'rgba(71, 85, 105, 0.72)', '#64748b', 'asphalt');
    const towerH = (13.5 + (level - 1) * 2.0) * z;
    const drumH = (8.2 + (level - 1) * 1.5) * z;

    if (mw === 1 && mh === 1) {
      // Twin cooling towers at rear
      drawHyperbolicCoolingTower(ac, 0.26, 0.24, 0.145, towerH, seed * 0.11);
      drawHyperbolicCoolingTower(ac, 0.68, 0.24, 0.145, towerH, seed * 0.29 + 0.5);

      // Clean white containment dome (front-left)
      drawContainmentDomeUnit(ac, 0.30, 0.70, 0.19, drumH * 0.85);

      // Blue turbine hall (front-right)
      drawIsoLotPrism(ctx, proj, 0.54, 0.52, 0.92, 0.90, 7.6 * z, z, '#0369a1', '#38bdf8', '#1e3a8a', {
        floors: 2,
        litWin: litWin || nightFactor > 0.25,
        nightFactor,
        seed,
        parapetDeckCol: '#0284c7',
        season,
      });
      return;
    }

    // 2x1 .. 4x4 Era IV Clean Nuclear Generating Complex
    if (mw === 1) {
      // Narrow 1x2 / 1x3 layout sorted cleanly back-to-front along v
      drawHyperbolicCoolingTower(ac, 0.30, 0.26, 0.16, towerH * 1.12, seed * 0.17);
      drawHyperbolicCoolingTower(ac, 0.72, 0.26, 0.16, towerH * 1.12, seed * 0.33 + 0.4);
      drawContainmentDomeUnit(ac, 0.50, mh * 0.46, 0.22, drumH * 1.05);
      drawIsoLotPrism(ctx, proj, 0.14, mh * 0.66, 0.86, mh - 0.10, (9.4 + level * 1.2) * z, z, '#0369a1', '#38bdf8', '#1e3a8a', {
        floors: 2,
        litWin: litWin || nightFactor > 0.25,
        nightFactor,
        seed,
        parapetDeckCol: '#0284c7',
        trimCol: '#bae6fd',
        season,
      });
      return;
    }

    // Twin hyperbolic cooling towers at back-right
    const ct1u = mw - 0.62;
    const ct2u = mw - 0.26;
    const ct1v = 0.28;
    const ct2v = mh >= 2 ? 0.72 : 0.34;
    drawHyperbolicCoolingTower(ac, Math.max(0.56, ct1u), ct1v, 0.19, towerH * 1.18, seed * 0.17);
    drawHyperbolicCoolingTower(ac, ct2u, ct2v, 0.19, towerH * 1.18, seed * 0.33 + 0.4);

    // Clean White Containment Dome(s)
    drawContainmentDomeUnit(ac, 0.36, 0.38, Math.min(0.28, mw * 0.16), drumH * 1.12);
    if (mw >= 3 && mh >= 3) {
      drawContainmentDomeUnit(ac, 0.98, 0.38, 0.26, drumH * 1.12);
    }

    // Cobalt-Blue Turbine Generator Hall
    const turbV0 = mh >= 2 ? mh * 0.52 : 0.48;
    const turbU1 = mw >= 2 ? mw * 0.64 : mw - 0.12;
    drawIsoLotPrism(ctx, proj, 0.12, turbV0, turbU1, mh - 0.12, (9.8 + level * 1.4) * z, z, '#0369a1', '#38bdf8', '#1e3a8a', {
      floors: 2,
      litWin: litWin || nightFactor > 0.25,
      nightFactor,
      seed,
      parapetDeckCol: '#0284c7',
      trimCol: '#bae6fd',
      season,
    });

    if (mw >= 2 && mh >= 2) {
      drawTransformerSwitchyard(ac, turbU1 + 0.08, mh * 0.58, mw - 0.12, mh - 0.12);
    }
    return;
  }

  // ERA I–III: Brick Turbine Hall + Transformer Switchyard + Hyperbolic Concrete/Stone Cooling Towers!
  drawIndustrialLotPad(ac, 'rgba(71, 85, 105, 0.72)', '#475569', 'asphalt');
  const turbH = (9.8 + (level - 1) * 1.8) * z;
  const coolH = (13.8 + (level - 1) * 2.2) * z;
  const stoneEra = era <= 2;

  if (mw === 1 && mh === 1) {
    // Hyperbolic concrete/stone cooling tower at back-right
    drawHyperbolicCoolingTower(ac, 0.74, 0.30, 0.165, coolH, seed * 0.19, stoneEra);

    // Arched red-brick turbine hall
    drawIsoLotPrism(ctx, proj, 0.08, 0.10, 0.56, 0.84, turbH, z, '#475569', '#b45309', '#572814', {
      floors: 2,
      arches: true,
      quoins: true,
      litWin,
      nightFactor,
      seed,
      parapetDeckCol: '#334155',
      season,
    });
    drawLotRoofPenthouse(ctx, proj, 0.12, 0.16, 0.52, 0.78, turbH, z, nightFactor, 'skylight');

    // Transformer switchyard (insulator coils & steel gantry) in front-right
    drawTransformerSwitchyard(ac, 0.58, 0.56, 0.94, 0.92);
    return;
  }

  // Multi-tile 2x1 .. 4x4 Utility Steam/Coal Power Station
  const towerCount = mw >= 3 && mh >= 3 ? 3 : 2;
  for (let i = 0; i < towerCount; i++) {
    const tu = mw >= mh ? mw - 0.32 - (towerCount - 1 - i) * 0.42 : mw - 0.34;
    const tv = mw >= mh ? 0.30 + (i % 2) * 0.36 : 0.28 + i * 0.44;
    drawHyperbolicCoolingTower(
      ac,
      clamp(tu, 0.58, mw - 0.24),
      clamp(tv, 0.24, mh - 0.30),
      mw >= 3 ? 0.21 : 0.18,
      coolH * 1.15,
      seed * 0.15 + i * 0.37,
      stoneEra
    );
  }

  // Monumental Arched Red-Brick Turbine & Generator Hall
  const hallU1 = mw * 0.54;
  const hallV1 = mh >= 2 ? mh * 0.66 : mh - 0.12;
  drawIsoLotPrism(ctx, proj, 0.10, 0.12, hallU1, hallV1, turbH * 1.14, z, '#475569', '#b45309', '#572814', {
    floors: 2,
    arches: true,
    quoins: true,
    litWin,
    nightFactor,
    seed,
    parapetDeckCol: '#334155',
    season,
  });
  drawLotRoofPenthouse(ctx, proj, 0.16, 0.18, hallU1 - 0.06, hallV1 - 0.06, turbH * 1.14, z, nightFactor, 'skylight');

  // High-Voltage Transformer Switchyard (insulator coils & steel gantry)
  if (mh >= 2) {
    drawTransformerSwitchyard(ac, 0.12, hallV1 + 0.06, mw - 0.12, mh - 0.10);
  } else {
    drawTransformerSwitchyard(ac, hallU1 + 0.06, 0.54, mw - 0.10, mh - 0.10);
  }
}

// ============================================================================
// 8. RECYCLING CENTER — Eco-Green & Slate Facility, Solar Roof, Conveyor & Color-Coded Silos
// ============================================================================

const RECYCLING_SILO_COLS: readonly [string, string, string][] = [
  ['#38bdf8', '#0284c7', '#0369a1'], // Blue (Paper / Plastics)
  ['#4ade80', '#16a34a', '#15803d'], // Green (Glass / Organics)
  ['#fbbf24', '#d97706', '#b45309'], // Gold (Metals / Aluminum)
];

/**
 * Draws neat strapped cubes of compressed baled recyclables (blue, green, gold).
 */
function drawBaledMaterialCubes(
  ctx: CanvasRenderingContext2D,
  proj: LotProj,
  z: number,
  u0: number,
  v0: number,
  u1: number,
  v1: number
): void {
  const du = u1 - u0;
  const dv = v1 - v0;
  const cubeS = Math.min(0.18, du * 0.42, dv * 0.42);
  if (cubeS < 0.07) return;
  const cH = 2.0 * z;

  const bales: [number, number, number, number][] = [
    [u0, v0, 0, 0],
    [u0 + cubeS * 1.18, v0, 0, 1],
    [u0, v0 + cubeS * 1.18, 0, 2],
    [u0, v0, cH, 1],
  ];

  for (const [bu, bv, yOff, colIdx] of bales) {
    if (bu + cubeS <= u1 + 0.02 && bv + cubeS <= v1 + 0.02) {
      const [tC, lC, rC] = RECYCLING_SILO_COLS[colIdx % 3];
      drawIsoLotPrism(ctx, proj, bu, bv, bu + cubeS, bv + cubeS, cH, z, tC, lC, rC, {
        yBaseOff: yOff,
        shadow: yOff === 0,
      });
    }
  }
}

function renderRecyclingCenter(ac: ArchLotContext): void {
  const { ctx, proj, mw, mh, z, level, litWin, nightFactor, seed, season, facing } = ac;
  drawIndustrialLotPad(ac, 'rgba(100, 116, 139, 0.65)', '#16a34a', 'eco');

  const hallH = (8.4 + (level - 1) * 1.6) * z;
  const roofH = 3.6 * z;

  if (mw === 1 && mh === 1) {
    drawStreetWalkwayOrDrive(ctx, ac.sx, ac.sy, ac.tileW, ac.tileH, z, facing, 'driveway');

    // Eco-green & slate sorting facility with solar roof
    drawIsoLotGable(ctx, proj, 0.08, 0.08, 0.62, 0.66, hallH, roofH, z, '#16a34a', '#15803d', '#e2e8f0', '#94a3b8', {
      floors: 1,
      arches: true,
      litWin,
      nightFactor,
      seed,
      season,
    });
    // Angled sapphire solar panels mounted on sunlit roof slope
    fillQuad(
      ctx,
      proj(0.14, 0.39, -hallH - roofH * 0.85),
      proj(0.56, 0.39, -hallH - roofH * 0.85),
      proj(0.56, 0.62, -hallH - 0.4 * z),
      proj(0.14, 0.62, -hallH - 0.4 * z),
      '#0369a1',
      '#bae6fd',
      Math.max(0.5, 0.65 * z)
    );

    // Inclined steel conveyor ramp feeding upper sorter intake
    strokeLine(ctx, proj(0.26, 0.90, -0.6 * z), proj(0.36, 0.66, -hallH * 0.78), '#64748b', Math.max(1.8, 2.4 * z));
    strokeLine(ctx, proj(0.26, 0.90, -1.1 * z), proj(0.36, 0.66, -hallH * 0.78 - 0.5 * z), '#cbd5e1', Math.max(0.9, 1.2 * z));

    // Color-coded cylindrical sorting silos (Blue, Green, Gold) sorted back-to-front
    for (let i = 0; i < 3; i++) {
      const [bx, by] = proj(0.80, 0.20 + i * 0.27, 0);
      const [cT, cL, cR] = RECYCLING_SILO_COLS[i];
      drawIsoCylinder(ctx, bx, by, lotRadRx(ac, 0.105), lotRadRy(ac, 0.105), 8.5 * z, cT, cL, cR);
    }

    // Baled material cubes on foreground apron
    drawBaledMaterialCubes(ctx, proj, z, 0.42, 0.70, 0.70, 0.94);
    return;
  }

  // Multi-tile 2x1 .. 4x4 Circular-Economy Materials Recovery Facility
  const isSquareBig = mw >= 2 && mh >= 2;
  const hallU1 = mw * 0.58;
  const hallV1 = isSquareBig ? mh * 0.56 : mh - 0.14;

  // Main Eco-Green & Slate Sorting Hall + Solar Roof Array
  drawIsoLotGable(ctx, proj, 0.08, 0.08, hallU1, hallV1, hallH * 1.15, roofH * 1.15, z, '#16a34a', '#15803d', '#e2e8f0', '#94a3b8', {
    floors: 2,
    arches: true,
    litWin,
    nightFactor,
    seed,
    season,
  });
  drawLotRoofPenthouse(ctx, proj, 0.12, 0.14, hallU1 - 0.06, hallV1 - 0.06, hallH * 1.15 + roofH * 0.5, z, nightFactor, 'solar');

  // Elevated Conveyor Ramp linking Sorting Hall to the Color-Coded Cylindrical Sorting Silos!
  const siloCount = mw >= 3 && mh >= 3 ? 6 : 3;
  const siloBaseU = hallU1 + 0.18;
  for (let i = 0; i < siloCount; i++) {
    const col = i >= 3 ? 1 : 0;
    const row = i % 3;
    const su = siloBaseU + col * 0.36;
    const sv = 0.24 + row * ((mh - 0.52) / 2.2);
    if (su < mw - 0.12 && sv < mh - 0.14) {
      const [bx, by] = proj(su, sv, 0);
      const [cT, cL, cR] = RECYCLING_SILO_COLS[row];
      drawIsoCylinder(ctx, bx, by, lotRadRx(ac, 0.125), lotRadRy(ac, 0.125), (10.2 + level * 1.2) * z, cT, cL, cR);
    }
  }

  // Inclined steel conveyor ramp bridge feeding from hall roof into sorting silos
  strokeLine(
    ctx,
    proj(hallU1 - 0.04, (0.08 + hallV1) * 0.5, -hallH * 0.72),
    proj(siloBaseU, 0.24 + (mh - 0.52) * 0.45, -(10.2 + level * 1.2) * z),
    '#64748b',
    Math.max(1.8, 2.5 * z)
  );
  strokeLine(
    ctx,
    proj(hallU1 - 0.04, (0.08 + hallV1) * 0.5, -hallH * 0.72 - 0.7 * z),
    proj(siloBaseU, 0.24 + (mh - 0.52) * 0.45, -(10.2 + level * 1.2) * z - 0.7 * z),
    '#cbd5e1',
    Math.max(0.9, 1.2 * z)
  );

  // Foreground Tipping Ramp, Baled Material Cubes & Campus Trees
  if (isSquareBig) {
    // Front tipping-floor conveyor ramp
    strokeLine(
      ctx,
      proj(0.26, mh - 0.14, -0.6 * z),
      proj(0.32, hallV1, -hallH * 0.75),
      '#475569',
      Math.max(2.0, 2.8 * z)
    );
    strokeLine(
      ctx,
      proj(0.26, mh - 0.14, -1.2 * z),
      proj(0.32, hallV1, -hallH * 0.75 - 0.6 * z),
      '#22c55e',
      Math.max(1.0, 1.35 * z)
    );

    drawBaledMaterialCubes(ctx, proj, z, 0.46, hallV1 + 0.10, hallU1 + 0.12, mh - 0.12);
    if (mw >= 3) {
      drawBaledMaterialCubes(ctx, proj, z, hallU1 + 0.08, mh - 0.48, mw - 0.42, mh - 0.12);
    }

    const [tx, ty] = proj(0.16, mh - 0.16);
    drawMiniTree(ctx, tx, ty, 2.2, z, season, seed);
    if (mw >= 3) {
      const [tx2, ty2] = proj(mw - 0.18, mh - 0.18);
      drawMiniTree(ctx, tx2, ty2, 2.2, z, season, seed + 3);
    }
  } else {
    drawBaledMaterialCubes(ctx, proj, z, hallU1 + 0.06, mh - 0.36, mw - 0.10, mh - 0.08);
  }
}

// ============================================================================
// PUBLIC DISPATCHER
// ============================================================================
export function renderIndustrialArchitecture(ac: ArchLotContext): boolean {
  switch (ac.st) {
    case 'workshop':
      renderWorkshop(ac);
      return true;
    case 'warehouse':
      renderWarehouse(ac);
      return true;
    case 'factory':
      renderFactory(ac);
      return true;
    case 'lumber_camp':
      renderLumberCamp(ac);
      return true;
    case 'mine':
      renderMine(ac);
      return true;
    case 'granary':
      renderGranary(ac);
      return true;
    case 'power_plant':
      renderPowerPlant(ac);
      return true;
    case 'recycling_center':
      renderRecyclingCenter(ac);
      return true;
    default:
      return false;
  }
}
