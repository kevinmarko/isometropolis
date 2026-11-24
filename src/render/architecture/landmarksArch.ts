import {
  ArchLotContext,
  LotProj,
  clamp,
  drawBannerFlag,
  drawChimneySmoke,
  drawFestivalArch,
  drawFestivalBunting,
  drawFestivalLantern,
  drawFountain,
  drawGlowingBrazier,
  drawIsoCylinder,
  drawIsoDome,
  drawIsoLotGable,
  drawIsoLotPrism,
  drawIsoSawtoothBays,
  drawMiniTree,
  drawPyramidRoof,
  drawSnowRoofOverlay,
  fillQuad,
  strokeLine,
} from './archPrimitives.ts';
import { drawStreetWalkwayOrDrive } from '../buildingDetails.ts';
import { Season } from '../../types.ts';

interface LotGeom {
  mw: number;
  mh: number;
  minS: number;
  maxS: number;
  cu: number;
  cv: number;
  hScale: number;
  isMulti: boolean;
  isGrand: boolean;
  isMega: boolean;
}

function makeGeom(ac: ArchLotContext): LotGeom {
  const { mw, mh, level } = ac;
  const minS = Math.min(mw, mh);
  const maxS = Math.max(mw, mh);
  const areaScale = 1 + (Math.sqrt(mw * mh) - 1) * 0.46;
  const lvlScale = 0.92 + (level - 1) * 0.1;
  return {
    mw,
    mh,
    minS,
    maxS,
    cu: mw * 0.5,
    cv: mh * 0.5,
    hScale: areaScale * lvlScale,
    isMulti: mw > 1 || mh > 1,
    isGrand: mw >= 2 && mh >= 2,
    isMega: mw >= 3 && mh >= 3,
  };
}

function phase01(val: number): number {
  return (((val % 1) + 1) % 1);
}

function safeArc(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  r: number,
  a0: number,
  a1: number,
  ccw?: boolean
): void {
  ctx.arc(x, y, Math.max(0.4, r), a0, a1, ccw);
}

function safeEllipse(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  rx: number,
  ry: number,
  rot: number,
  a0: number,
  a1: number,
  ccw?: boolean
): void {
  ctx.ellipse(x, y, Math.max(0.4, rx), Math.max(0.4, ry), rot, a0, a1, ccw);
}

function fillPoly(
  ctx: CanvasRenderingContext2D,
  pts: readonly [number, number][],
  fill: string,
  stroke?: string,
  lineWidth = 0.8
): void {
  if (pts.length < 3) return;
  ctx.beginPath();
  ctx.moveTo(pts[0][0], pts[0][1]);
  for (let i = 1; i < pts.length; i++) {
    ctx.lineTo(pts[i][0], pts[i][1]);
  }
  ctx.closePath();
  ctx.fillStyle = fill;
  ctx.fill();
  if (stroke) {
    ctx.strokeStyle = stroke;
    ctx.lineWidth = lineWidth;
    ctx.stroke();
  }
}

function lawnColors(season: Season): [string, string] {
  if (season === 'Winter') return ['#3d6b63', '#2d524c'];
  if (season === 'Autumn') return ['#5f762e', '#4b5e22'];
  if (season === 'Spring') return ['#229447', '#197838'];
  return ['#1e823c', '#15682e'];
}

function drawTaperedPrism(
  ctx: CanvasRenderingContext2D,
  proj: LotProj,
  bu0: number,
  bv0: number,
  bu1: number,
  bv1: number,
  tu0: number,
  tv0: number,
  tu1: number,
  tv1: number,
  yBaseOff: number,
  heightPx: number,
  z: number,
  topCol: string,
  leftCol: string,
  rightCol: string,
  strokeCol = 'rgba(15, 23, 42, 0.46)'
): void {
  const yb = -yBaseOff;
  const yt = -yBaseOff - heightPx;
  const bR = proj(bu1, bv0, yb);
  const bF = proj(bu1, bv1, yb);
  const bL = proj(bu0, bv1, yb);
  const tB = proj(tu0, tv0, yt);
  const tR = proj(tu1, tv0, yt);
  const tF = proj(tu1, tv1, yt);
  const tL = proj(tu0, tv1, yt);
  const lw = Math.max(0.65, 0.85 * z);

  fillQuad(ctx, tL, tF, bF, bL, leftCol, strokeCol, lw);
  fillQuad(ctx, tF, tR, bR, bF, rightCol, strokeCol, lw);
  fillQuad(ctx, tB, tR, tF, tL, topCol, strokeCol, lw);
}

function drawNgonFrustum(
  ctx: CanvasRenderingContext2D,
  proj: LotProj,
  cu: number,
  cv: number,
  bru: number,
  brv: number,
  tru: number,
  trv: number,
  yBaseOff: number,
  heightPx: number,
  sides: number,
  z: number,
  topCol: string | null,
  wallPalette: readonly [string, string, string, string],
  strokeCol = 'rgba(15, 23, 42, 0.45)'
): { bPts: [number, number][]; tPts: [number, number][] } {
  const bPts: [number, number][] = [];
  const tPts: [number, number][] = [];
  const yb = -yBaseOff;
  const yt = -yBaseOff - heightPx;

  for (let i = 0; i < sides; i++) {
    const phi = (i / sides) * Math.PI * 2;
    const theta = phi - Math.PI * 0.25;
    const ct = Math.cos(theta);
    const st = Math.sin(theta);
    bPts.push(proj(cu + bru * ct, cv + brv * st, yb));
    tPts.push(proj(cu + tru * ct, cv + trv * st, yt));
  }

  const cScreen = proj(cu, cv, yb);
  const spanX = Math.max(4, Math.abs(bPts[0][0] - cScreen[0]));
  const lw = Math.max(0.6, 0.8 * z);

  for (let i = 0; i < sides; i++) {
    const nxt = (i + 1) % sides;
    if (bPts[nxt][0] < bPts[i][0]) {
      const mx = (bPts[i][0] + bPts[nxt][0]) * 0.5 - cScreen[0];
      const col =
        mx < -spanX * 0.28
          ? wallPalette[0]
          : mx < 0
            ? wallPalette[1]
            : mx < spanX * 0.32
              ? wallPalette[2]
              : wallPalette[3];
      fillQuad(ctx, tPts[nxt], tPts[i], bPts[i], bPts[nxt], col, strokeCol, lw);
    }
  }

  if (topCol && (tru > 0.005 || trv > 0.005)) {
    fillPoly(ctx, tPts, topCol, strokeCol, lw);
  }
  return { bPts, tPts };
}

function drawClassicalColumnRow(
  ctx: CanvasRenderingContext2D,
  proj: LotProj,
  u0: number,
  v0: number,
  u1: number,
  v1: number,
  count: number,
  yBaseOff: number,
  colH: number,
  colRadPx: number,
  z: number,
  shaftLight: string,
  shaftShade: string,
  capCol: string
): void {
  const r = Math.max(0.85 * z, colRadPx);
  for (let i = 0; i < count; i++) {
    const t = count === 1 ? 0.5 : i / (count - 1);
    const u = u0 + (u1 - u0) * t;
    const v = v0 + (v1 - v0) * t;
    const [bx, by] = proj(u, v, -yBaseOff);
    // Plinth
    ctx.fillStyle = shaftShade;
    ctx.fillRect(bx - r * 1.25, by - 1.1 * z, r * 2.5, 1.2 * z);
    // Cylindrical fluted shaft
    drawIsoCylinder(
      ctx,
      bx,
      by - 0.8 * z,
      Math.max(1.05, r),
      Math.max(0.55, r * 0.5),
      Math.max(1.5, colH - 1.5 * z),
      capCol,
      shaftLight,
      shaftShade
    );
    // Capital flare
    ctx.fillStyle = capCol;
    ctx.fillRect(bx - r * 1.32, by - colH - 0.35 * z, r * 2.64, Math.max(0.9, 1.15 * z));
  }
}

function drawPlazaLamp(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  z: number,
  nightFactor: number
): void {
  if (nightFactor > 0.2) {
    drawNightGlowHalo(ctx, x, y, 5.2 * z, 0.52, '253, 224, 71', 0.28 * nightFactor);
  }
  ctx.fillStyle = '#334155';
  ctx.fillRect(x - 0.45 * z, y - 4.4 * z, 0.9 * z, 4.4 * z);
  if (nightFactor > 0.2) {
    ctx.fillStyle = 'rgba(253, 224, 71, 0.34)';
    ctx.beginPath();
    safeArc(ctx, x, y - 4.8 * z, 2.8 * z, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.fillStyle = nightFactor > 0.2 ? '#fef08a' : '#f8fafc';
  ctx.beginPath();
  safeArc(ctx, x, y - 4.8 * z, 1.05 * z, 0, Math.PI * 2);
  ctx.fill();
}

function drawNightGlowHalo(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  radiusPx: number,
  yScale: number,
  rgb: string,
  alpha: number
): void {
  const r = Math.max(1.2, radiusPx);
  const grad = ctx.createRadialGradient(x, y, r * 0.08, x, y, r);
  grad.addColorStop(0, `rgba(${rgb}, ${clamp(alpha, 0, 0.95).toFixed(2)})`);
  grad.addColorStop(0.55, `rgba(${rgb}, ${clamp(alpha * 0.45, 0, 0.7).toFixed(2)})`);
  grad.addColorStop(1, `rgba(${rgb}, 0)`);
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(1, yScale);
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.arc(0, 0, r, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

function drawSeasonalPlazaAccents(
  ctx: CanvasRenderingContext2D,
  proj: LotProj,
  mw: number,
  mh: number,
  yBaseOff: number,
  z: number,
  season: Season,
  seed: number
): void {
  if (z < 0.5 || season === 'Summer') return;
  const count = Math.min(12, Math.max(4, Math.round(mw * mh * 3)));
  for (let i = 0; i < count; i++) {
    const h1 = Math.abs(Math.sin(seed * 12.9898 + i * 78.233)) % 1;
    const h2 = Math.abs(Math.cos(seed * 43.123 + i * 19.71)) % 1;
    const u = 0.1 + h1 * (mw - 0.2);
    const v = 0.12 + h2 * (mh - 0.22);
    const [px, py] = proj(u, v, -yBaseOff - 0.15 * z);
    if (season === 'Spring') {
      ctx.fillStyle = i % 2 === 0 ? 'rgba(249, 168, 212, 0.85)' : 'rgba(253, 242, 248, 0.82)';
      ctx.beginPath();
      safeArc(ctx, px, py, 0.75 * z, 0, Math.PI * 2);
      ctx.fill();
    } else if (season === 'Autumn') {
      ctx.fillStyle = i % 3 === 0 ? '#dc2626' : i % 3 === 1 ? '#f59e0b' : '#ea580c';
      ctx.fillRect(px - 0.7 * z, py - 0.45 * z, 1.4 * z, 0.9 * z);
    } else if (season === 'Winter') {
      ctx.fillStyle = 'rgba(241, 245, 249, 0.65)';
      ctx.beginPath();
      safeEllipse(ctx, px, py, 1.6 * z, 0.8 * z, 0, 0, Math.PI * 2);
      ctx.fill();
    }
  }
}

function resolveWaterConn(ac: ArchLotContext): { nw: boolean; ne: boolean; sw: boolean; se: boolean } {
  if (ac.waterConn) return ac.waterConn;
  const nw = Boolean(ac.sameZoneNW);
  const ne = Boolean(ac.sameZoneNE);
  const sw = Boolean(ac.sameZoneSW);
  const se = Boolean(ac.sameZoneSE);
  return { nw, ne, sw, se };
}

function resolveRailConn(ac: ArchLotContext): { nw: boolean; ne: boolean; sw: boolean; se: boolean } {
  if (ac.railConn) return ac.railConn;
  return {
    nw: false,
    ne: false,
    sw: !ac.facing.sw && Boolean(ac.sameZoneSW),
    se: !ac.facing.se && Boolean(ac.sameZoneSE),
  };
}

export function drawFestivalPlazaOverlay(
  ctx: CanvasRenderingContext2D,
  proj: LotProj,
  mw: number,
  mh: number,
  z: number,
  timeSec: number,
  nightFactor: number,
  civColor: string,
  civAccent: string,
  yBaseOff = 0
): void {
  if (z < 0.45) return;
  const poleH = (7.2 + Math.min(mw, mh) * 1.4) * z;
  const insetU = Math.min(0.14 * mw, 0.18);
  const insetV = Math.min(0.14 * mh, 0.18);
  const pNW = proj(insetU, insetV, -yBaseOff);
  const pNE = proj(mw - insetU, insetV, -yBaseOff);
  const pSW = proj(insetU, mh - insetV, -yBaseOff);
  const pSE = proj(mw - insetU, mh - insetV, -yBaseOff);

  const tNW: [number, number] = [pNW[0], pNW[1] - poleH];
  const tNE: [number, number] = [pNE[0], pNE[1] - poleH];
  const tSW: [number, number] = [pSW[0], pSW[1] - poleH];
  const tSE: [number, number] = [pSE[0], pSE[1] - poleH];

  // Ceremonial corner poles
  for (const [bot, top] of [
    [pSW, tSW],
    [pSE, tSE],
    [pNE, tNE],
  ] as const) {
    strokeLine(ctx, bot, top, '#92400e', 1.0 * z);
    ctx.fillStyle = '#facc15';
    ctx.beginPath();
    safeArc(ctx, top[0], top[1], 0.9 * z, 0, Math.PI * 2);
    ctx.fill();
  }

  const festColors = [civColor, civAccent, '#f43f5e', '#facc15', '#38bdf8'];
  const sway = Math.sin(timeSec * 2.5) * 0.55;
  drawFestivalBunting(ctx, tSW, tSE, z, festColors, 3.0 + sway, 1);
  drawFestivalBunting(ctx, tSE, tNE, z, festColors, 2.8 - sway, 3);
  if (mw >= 2 || mh >= 2) {
    drawFestivalBunting(ctx, tNW, tSW, z, festColors, 2.6 + sway, 5);
  }

  // Hanging glowing paper lanterns at poles and mid-spans
  drawFestivalLantern(ctx, tSW[0], tSW[1] + 0.5 * z, z * 0.9, civColor, nightFactor, timeSec, 0.2);
  drawFestivalLantern(ctx, tSE[0], tSE[1] + 0.5 * z, z * 0.9, '#facc15', nightFactor, timeSec, 1.4);
  drawFestivalLantern(ctx, tNE[0], tNE[1] + 0.5 * z, z * 0.9, '#f43f5e', nightFactor, timeSec, 2.6);

  // Front entrance ceremonial festival arch
  const cu = mw * 0.5;
  const span = Math.min(0.24 * mw, 0.28);
  const archL = proj(cu - span, mh - insetV * 0.55, -yBaseOff);
  const archR = proj(cu + span, mh - insetV * 0.55, -yBaseOff);
  drawFestivalArch(ctx, archL, archR, (7.4 + Math.min(mw, mh) * 0.9) * z, z * 0.9, civColor, civAccent, nightFactor, timeSec);

  // Animated celebratory confetti motes
  if (z >= 0.6) {
    const motes = Math.min(10, 4 + Math.round(mw * mh));
    for (let i = 0; i < motes; i++) {
      const mu = 0.18 * mw + ((i * 0.618) % 1) * (0.64 * mw);
      const mv = 0.25 * mh + ((i * 0.382) % 1) * (0.62 * mh);
      const lift = yBaseOff + (5 + ((timeSec * 6 + i * 2.3) % 8)) * z;
      const [cx, cy] = proj(mu, mv, -lift);
      ctx.fillStyle = festColors[i % festColors.length];
      ctx.fillRect(cx + Math.sin(timeSec * 3.1 + i) * 1.4 * z, cy, 1.15 * z, 1.15 * z);
    }
  }
}

// ============================================================================
// 1. STADIUM — Tiered Coliseum & Modern Arena Bowl
// ============================================================================
function renderStadium(ac: ArchLotContext, g: LotGeom): void {
  const { ctx, proj, z, nightFactor, litWin, timeSec, civColor, civAccent, season, seed } = ac;
  const { mw, mh, cu, cv, minS, isGrand } = g;

  // Outer plaza concourse apron
  const pad = 0.03;
  drawIsoLotPrism(
    ctx,
    proj,
    pad,
    pad,
    mw - pad,
    mh - pad,
    1.5 * z,
    z,
    season === 'Winter' ? '#dde6ef' : '#d6d3d1',
    '#a8a29e',
    '#78716c',
    { shadow: true, nightFactor }
  );

  if (!g.isMulti) {
    drawStreetWalkwayOrDrive(ctx, ac.sx, ac.sy, ac.tileW, ac.tileH, z, ac.facing, 'plaza_steps');
  }

  const ru = mw * 0.43;
  const rv = mh * 0.43;
  const wallH = (12.5 + ac.level * 2.2) * z * (0.86 + minS * 0.17);
  const baseOff = 1.5 * z;
  const sides = 16;

  // 4 Floodlight tower coordinates: N (back), W, E, S (front)
  const mastPts: [number, number][] = [
    [cu - ru * 0.78, cv - rv * 0.78], // North (back)
    [cu - ru * 0.78, cv + rv * 0.78], // West
    [cu + ru * 0.78, cv - rv * 0.78], // East
    [cu + ru * 0.78, cv + rv * 0.78], // South (front)
  ];
  const mastH = wallH + (12.5 + minS * 2.4) * z;

  const drawFloodMastShaft = (mu: number, mv: number) => {
    const [mx, my] = proj(mu, mv, -baseOff);
    const topY = my - mastH;
    ctx.strokeStyle = '#475569';
    ctx.lineWidth = Math.max(1.1, 1.55 * z);
    ctx.beginPath();
    ctx.moveTo(mx - 0.9 * z, my);
    ctx.lineTo(mx - 0.35 * z, topY);
    ctx.moveTo(mx + 0.9 * z, my);
    ctx.lineTo(mx + 0.35 * z, topY);
    ctx.stroke();
    // Cross-bracing rungs
    ctx.strokeStyle = '#94a3b8';
    ctx.lineWidth = Math.max(0.55, 0.7 * z);
    const rungs = 5;
    ctx.beginPath();
    for (let r = 1; r <= rungs; r++) {
      const f = r / (rungs + 1);
      const ry = my - mastH * f;
      const hw = (0.9 - 0.55 * f) * z;
      ctx.moveTo(mx - hw, ry);
      ctx.lineTo(mx + hw, ry - 1.4 * z);
    }
    ctx.stroke();
  };

  // 1) Back floodlight shaft first
  drawFloodMastShaft(mastPts[0][0], mastPts[0][1]);

  // Precompute stadium ring points
  const outerBot: [number, number][] = [];
  const outerTop: [number, number][] = [];
  const canopyOuter: [number, number][] = [];
  const canopyInner: [number, number][] = [];
  for (let i = 0; i < sides; i++) {
    const phi = (i / sides) * Math.PI * 2;
    const th = phi - Math.PI * 0.25;
    const ct = Math.cos(th);
    const st = Math.sin(th);
    outerBot.push(proj(cu + ru * ct, cv + rv * st, -baseOff));
    outerTop.push(proj(cu + ru * ct, cv + rv * st, -baseOff - wallH));
    canopyOuter.push(proj(cu + ru * 1.03 * ct, cv + rv * 1.03 * st, -baseOff - wallH - 0.8 * z));
    canopyInner.push(proj(cu + ru * 0.62 * ct, cv + rv * 0.62 * st, -baseOff - wallH - 2.3 * z));
  }

  // 2) Back bowl interior stepped seating tiers (back half where outerBot[nxt][0] >= outerBot[i][0])
  for (let i = 0; i < sides; i++) {
    const nxt = (i + 1) % sides;
    if (outerBot[nxt][0] >= outerBot[i][0]) {
      fillQuad(ctx, outerTop[i], outerTop[nxt], outerBot[nxt], outerBot[i], '#94a3b8', 'rgba(15,23,42,0.4)', 0.65 * z);
    }
  }
  const tierColors = ['#cbd5e1', '#94a3b8', '#64748b'];
  for (let t = 0; t < 3; t++) {
    const rOuter = 0.94 - t * 0.12;
    const rInner = rOuter - 0.12;
    const hOuter = wallH * (0.88 - t * 0.25);
    const hInner = wallH * (0.65 - t * 0.25);
    for (let i = 0; i < sides; i++) {
      const nxt = (i + 1) % sides;
      if (outerBot[nxt][0] >= outerBot[i][0]) {
        const th0 = (i / sides) * Math.PI * 2 - Math.PI * 0.25;
        const th1 = (nxt / sides) * Math.PI * 2 - Math.PI * 0.25;
        const p0 = proj(cu + ru * rOuter * Math.cos(th0), cv + rv * rOuter * Math.sin(th0), -baseOff - hOuter);
        const p1 = proj(cu + ru * rOuter * Math.cos(th1), cv + rv * rOuter * Math.sin(th1), -baseOff - hOuter);
        const p2 = proj(cu + ru * rInner * Math.cos(th1), cv + rv * rInner * Math.sin(th1), -baseOff - hInner);
        const p3 = proj(cu + ru * rInner * Math.cos(th0), cv + rv * rInner * Math.sin(th0), -baseOff - hInner);
        fillQuad(ctx, p0, p1, p2, p3, tierColors[t], 'rgba(30,41,59,0.32)', 0.55 * z);
        if (z >= 0.55 && (i + t) % 2 === 0) {
          const midX = (p0[0] + p2[0]) * 0.5;
          const midY = (p0[1] + p2[1]) * 0.5;
          ctx.fillStyle = (i + t) % 4 === 0 ? civColor : civAccent;
          ctx.fillRect(midX - 1.2 * z, midY - 0.6 * z, 2.4 * z, 1.1 * z);
        }
      }
    }
  }

  // 3) Sunken athletic running track + two-tone striped emerald soccer pitch
  const trackPts: [number, number][] = [];
  const trackLanePts: [number, number][] = [];
  const pitchLift = -baseOff - 1.2 * z;
  for (let i = 0; i < sides; i++) {
    const th = (i / sides) * Math.PI * 2 - Math.PI * 0.25;
    trackPts.push(proj(cu + ru * 0.6 * Math.cos(th), cv + rv * 0.6 * Math.sin(th), pitchLift));
    trackLanePts.push(proj(cu + ru * 0.51 * Math.cos(th), cv + rv * 0.51 * Math.sin(th), pitchLift));
  }
  fillPoly(ctx, trackPts, '#b91c1c', '#7f1d1d', 0.7 * z);
  fillPoly(ctx, trackLanePts, '#15803d', 'rgba(255,255,255,0.6)', 0.55 * z);

  // Two-tone mowed emerald soccer pitch inside the track
  const pu0 = cu - ru * 0.36;
  const pu1 = cu + ru * 0.36;
  const pv0 = cv - rv * 0.36;
  const pv1 = cv + rv * 0.36;
  const stripes = 6;
  const longU = mw >= mh;
  for (let s = 0; s < stripes; s++) {
    const f0 = s / stripes;
    const f1 = (s + 1) / stripes;
    const col = s % 2 === 0 ? '#16a34a' : '#22c55e';
    if (longU) {
      const su0 = pu0 + (pu1 - pu0) * f0;
      const su1 = pu0 + (pu1 - pu0) * f1;
      fillQuad(ctx, proj(su0, pv0, pitchLift), proj(su1, pv0, pitchLift), proj(su1, pv1, pitchLift), proj(su0, pv1, pitchLift), col);
    } else {
      const sv0 = pv0 + (pv1 - pv0) * f0;
      const sv1 = pv0 + (pv1 - pv0) * f1;
      fillQuad(ctx, proj(pu0, sv0, pitchLift), proj(pu1, sv0, pitchLift), proj(pu1, sv1, pitchLift), proj(pu0, sv1, pitchLift), col);
    }
  }

  // Crisp white touchlines, halfway line, center circle & goals
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.88)';
  ctx.lineWidth = Math.max(0.55, 0.72 * z);
  const cTL = proj(pu0, pv0, pitchLift);
  const cTR = proj(pu1, pv0, pitchLift);
  const cBR = proj(pu1, pv1, pitchLift);
  const cBL = proj(pu0, pv1, pitchLift);
  ctx.beginPath();
  ctx.moveTo(cTL[0], cTL[1]);
  ctx.lineTo(cTR[0], cTR[1]);
  ctx.lineTo(cBR[0], cBR[1]);
  ctx.lineTo(cBL[0], cBL[1]);
  ctx.closePath();
  if (longU) {
    const m0 = proj(cu, pv0, pitchLift);
    const m1 = proj(cu, pv1, pitchLift);
    ctx.moveTo(m0[0], m0[1]);
    ctx.lineTo(m1[0], m1[1]);
  } else {
    const m0 = proj(pu0, cv, pitchLift);
    const m1 = proj(pu1, cv, pitchLift);
    ctx.moveTo(m0[0], m0[1]);
    ctx.lineTo(m1[0], m1[1]);
  }
  ctx.stroke();

  const [pcx, pcy] = proj(cu, cv, pitchLift);
  ctx.beginPath();
  safeEllipse(ctx, pcx, pcy, Math.max(1.8, minS * 3.2 * z), Math.max(0.9, minS * 1.6 * z), 0, 0, Math.PI * 2);
  ctx.stroke();

  // 4) Back half of cantilevered white roof canopy ring
  for (let i = 0; i < sides; i++) {
    const nxt = (i + 1) % sides;
    if (outerBot[nxt][0] >= outerBot[i][0]) {
      fillQuad(
        ctx,
        canopyOuter[i],
        canopyOuter[nxt],
        canopyInner[nxt],
        canopyInner[i],
        '#e2e8f0',
        'rgba(71, 85, 105, 0.45)',
        0.65 * z
      );
    }
  }

  // 5) Glowing Jumbo Scoreboard perched on back-NE inner rim facing SW camera
  const sbU0 = cu - ru * 0.16;
  const sbU1 = cu + ru * 0.32;
  const sbV = cv - rv * 0.66;
  const sbBase = -baseOff - wallH - 1.6 * z;
  const sbH = (4.8 + minS * 1.4) * z;
  const sbBL = proj(sbU0, sbV, sbBase);
  const sbBR = proj(sbU1, sbV, sbBase);
  const sbTL = proj(sbU0, sbV, sbBase - sbH);
  const sbTR = proj(sbU1, sbV, sbBase - sbH);
  fillQuad(ctx, sbTL, sbTR, sbBR, sbBL, '#0f172a', '#cbd5e1', 0.85 * z);
  // LED screen glow & live score bars
  const scrTL: [number, number] = [sbTL[0] + (sbTR[0] - sbTL[0]) * 0.1, sbTL[1] + (sbTR[1] - sbTL[1]) * 0.1 + 0.8 * z];
  const scrTR: [number, number] = [sbTL[0] + (sbTR[0] - sbTL[0]) * 0.9, sbTL[1] + (sbTR[1] - sbTL[1]) * 0.9 + 0.8 * z];
  const scrBR: [number, number] = [sbBL[0] + (sbBR[0] - sbBL[0]) * 0.9, sbBL[1] + (sbBR[1] - sbBL[1]) * 0.9 - 0.8 * z];
  const scrBL: [number, number] = [sbBL[0] + (sbBR[0] - sbBL[0]) * 0.1, sbBL[1] + (sbBR[1] - sbBL[1]) * 0.1 - 0.8 * z];
  const pulse = 0.8 + 0.2 * Math.sin(timeSec * 3.4);
  fillQuad(ctx, scrTL, scrTR, scrBR, scrBL, `rgba(16, 185, 129, ${(0.82 * pulse).toFixed(2)})`);
  const midScrX = (scrTL[0] + scrBR[0]) * 0.5;
  const midScrY = (scrTL[1] + scrBR[1]) * 0.5;
  ctx.fillStyle = '#fde047';
  ctx.fillRect(midScrX - 2.6 * z, midScrY - 0.9 * z, 2.0 * z, 1.5 * z);
  ctx.fillStyle = '#38bdf8';
  ctx.fillRect(midScrX + 0.6 * z, midScrY - 0.9 * z, 2.0 * z, 1.5 * z);

  // Flank floodlight shafts
  drawFloodMastShaft(mastPts[1][0], mastPts[1][1]);
  drawFloodMastShaft(mastPts[2][0], mastPts[2][1]);

  // 6) Front Coliseum & Modern Arena Exterior Wall + 2 Tiers of Arches
  const cCenter = proj(cu, cv, -baseOff);
  const spanX = Math.max(6, Math.abs(outerBot[0][0] - cCenter[0]));
  const archPalette: [string, string, string, string] = ['#f5f0e6', '#e5dccb', '#b8ae9c', '#8c8374'];
  for (let i = 0; i < sides; i++) {
    const nxt = (i + 1) % sides;
    if (outerBot[nxt][0] < outerBot[i][0]) {
      const mx = (outerBot[i][0] + outerBot[nxt][0]) * 0.5 - cCenter[0];
      const faceCol =
        mx < -spanX * 0.25
          ? archPalette[0]
          : mx < 0
            ? archPalette[1]
            : mx < spanX * 0.28
              ? archPalette[2]
              : archPalette[3];
      fillQuad(ctx, outerTop[nxt], outerTop[i], outerBot[i], outerBot[nxt], faceCol, 'rgba(15,23,42,0.48)', 0.75 * z);

      // Mid-tier travertine cornice band
      const m0: [number, number] = [outerBot[nxt][0], (outerBot[nxt][1] + outerTop[nxt][1]) * 0.5];
      const m1: [number, number] = [outerBot[i][0], (outerBot[i][1] + outerTop[i][1]) * 0.5];
      strokeLine(ctx, m0, m1, 'rgba(248, 250, 252, 0.65)', 0.8 * z);

      // Two tiers of Roman/modern exterior arches per facet
      if (z >= 0.48) {
        const archFill = litWin
          ? (i + seed) % 3 === 0
            ? 'rgba(56, 189, 248, 0.8)'
            : 'rgba(253, 224, 71, 0.85)'
          : '#1e293b';
        ctx.fillStyle = archFill;
        for (const tierBase of [0.06, 0.54]) {
          const ax0 = outerBot[nxt][0] + (outerBot[i][0] - outerBot[nxt][0]) * 0.24;
          const ax1 = outerBot[nxt][0] + (outerBot[i][0] - outerBot[nxt][0]) * 0.76;
          const ayB0 = outerBot[nxt][1] - wallH * tierBase + (outerBot[i][1] - outerBot[nxt][1]) * 0.24;
          const ayB1 = outerBot[nxt][1] - wallH * tierBase + (outerBot[i][1] - outerBot[nxt][1]) * 0.76;
          const aH = wallH * 0.34;
          ctx.beginPath();
          ctx.moveTo(ax0, ayB0);
          ctx.lineTo(ax0, ayB0 - aH * 0.65);
          ctx.quadraticCurveTo((ax0 + ax1) * 0.5, (ayB0 + ayB1) * 0.5 - aH * 1.15, ax1, ayB1 - aH * 0.65);
          ctx.lineTo(ax1, ayB1);
          ctx.closePath();
          ctx.fill();
        }
      }
    }
  }

  // 7) Front half of cantilevered white roof canopy ring with crisp radial ribs
  for (let i = 0; i < sides; i++) {
    const nxt = (i + 1) % sides;
    if (outerBot[nxt][0] < outerBot[i][0]) {
      const mx = (outerBot[i][0] + outerBot[nxt][0]) * 0.5 - cCenter[0];
      const roofCol = season === 'Winter' ? (mx < 0 ? '#f8fafc' : '#cbd5e1') : mx < 0 ? '#ffffff' : '#e2e8f0';
      fillQuad(
        ctx,
        canopyOuter[nxt],
        canopyOuter[i],
        canopyInner[i],
        canopyInner[nxt],
        roofCol,
        'rgba(51, 65, 85, 0.48)',
        0.72 * z
      );
      strokeLine(ctx, canopyOuter[i], canopyInner[i], 'rgba(148, 163, 184, 0.75)', 0.65 * z);
    }
  }

  // Front floodlight shaft
  drawFloodMastShaft(mastPts[3][0], mastPts[3][1]);

  // 8) Floodlight lamp banks & atmospheric stadium light cones onto pitch
  for (let m = 0; m < mastPts.length; m++) {
    const [mx, my] = proj(mastPts[m][0], mastPts[m][1], -baseOff);
    const lx = mx;
    const ly = my - mastH;
    const aimSign = lx < pcx ? 1 : -1;

    if (litWin || nightFactor > 0.18) {
      const coneAlpha = clamp(0.09 + nightFactor * 0.16, 0.08, 0.24);
      ctx.fillStyle = `rgba(224, 242, 254, ${coneAlpha.toFixed(2)})`;
      ctx.beginPath();
      ctx.moveTo(lx, ly);
      ctx.lineTo(pcx - 6 * z, pcy + 2 * z);
      ctx.lineTo(pcx + 6 * z, pcy + 2 * z);
      ctx.closePath();
      ctx.fill();
    }

    // Angled multi-lamp bank frame
    ctx.fillStyle = '#1e293b';
    ctx.fillRect(lx - 2.6 * z + aimSign * 0.4 * z, ly - 2.2 * z, 5.2 * z, 2.8 * z);
    ctx.fillStyle = litWin || nightFactor > 0.15 ? '#e0f2fe' : '#bae6fd';
    for (let gx = -1; gx <= 1; gx++) {
      ctx.fillRect(lx + gx * 1.4 * z - 0.5 * z + aimSign * 0.4 * z, ly - 1.7 * z, 1.0 * z, 1.8 * z);
    }
  }

  // Grand multi-tile plaza banners & trees
  if (isGrand) {
    const [b1x, b1y] = proj(0.12, mh - 0.12, -baseOff);
    const [b2x, b2y] = proj(mw - 0.12, mh - 0.12, -baseOff);
    drawBannerFlag(ctx, b1x, b1y, 7.5 * z, z, timeSec, civColor, seed);
    drawBannerFlag(ctx, b2x, b2y, 7.5 * z, z, timeSec, civAccent, seed + 3);
    const [t1x, t1y] = proj(mw - 0.14, 0.16, -baseOff);
    drawMiniTree(ctx, t1x, t1y, 3.0, z, season, seed + 1);
  }
  if (ac.festivalActive) {
    drawFestivalPlazaOverlay(ctx, proj, mw, mh, z, timeSec, nightFactor, civColor, civAccent, baseOff);
  }
}

// ============================================================================
// 2. OPERA HOUSE — Performing Arts Center with Vaulted Ivory Acoustic Sails
// ============================================================================
function drawAcousticShellSail(
  ctx: CanvasRenderingContext2D,
  proj: LotProj,
  cu: number,
  cv: number,
  halfSpanU: number,
  depthV: number,
  yBaseOff: number,
  peakH: number,
  leanV: number,
  z: number,
  litWin: boolean,
  nightFactor: boolean | number
): void {
  const nf = typeof nightFactor === 'number' ? nightFactor : nightFactor ? 1 : 0;
  const yb = -yBaseOff;
  const pBack = proj(cu, cv - depthV * 0.52, yb);
  const pLeft = proj(cu - halfSpanU, cv + depthV * 0.36, yb);
  const pRight = proj(cu + halfSpanU, cv + depthV * 0.36, yb);
  const pMouth = proj(cu, cv + depthV * 0.55, yb);
  const pApex = proj(cu, cv + leanV, yb - peakH);

  // Warm golden glass acoustic foyer curtain tucked inside mouth
  const glassCol = litWin || nf > 0.2 ? '#fbbf24' : '#d97706';
  const glassHi = litWin || nf > 0.2 ? '#fef08a' : '#fde68a';
  ctx.beginPath();
  ctx.moveTo(pLeft[0], pLeft[1]);
  ctx.lineTo(pApex[0], pApex[1] + peakH * 0.18);
  ctx.lineTo(pRight[0], pRight[1]);
  ctx.lineTo(pMouth[0], pMouth[1]);
  ctx.closePath();
  ctx.fillStyle = glassCol;
  ctx.fill();

  // Inner golden foyer glow core
  ctx.beginPath();
  ctx.moveTo((pLeft[0] + pMouth[0]) * 0.5, (pLeft[1] + pMouth[1]) * 0.5);
  ctx.lineTo(pApex[0], pApex[1] + peakH * 0.3);
  ctx.lineTo((pRight[0] + pMouth[0]) * 0.5, (pRight[1] + pMouth[1]) * 0.5);
  ctx.lineTo(pMouth[0], pMouth[1]);
  ctx.closePath();
  ctx.fillStyle = glassHi;
  ctx.fill();

  // Diagonal bronze mullions on glass curtain
  ctx.strokeStyle = 'rgba(120, 53, 15, 0.65)';
  ctx.lineWidth = Math.max(0.5, 0.65 * z);
  ctx.beginPath();
  ctx.moveTo(pMouth[0], pMouth[1]);
  ctx.lineTo(pApex[0], pApex[1] + peakH * 0.18);
  ctx.moveTo((pLeft[0] + pMouth[0]) * 0.5, (pLeft[1] + pMouth[1]) * 0.5);
  ctx.lineTo(pApex[0], pApex[1] + peakH * 0.22);
  ctx.moveTo((pRight[0] + pMouth[0]) * 0.5, (pRight[1] + pMouth[1]) * 0.5);
  ctx.lineTo(pApex[0], pApex[1] + peakH * 0.22);
  ctx.stroke();

  // Left sunlit curved ivory-white shell vault
  const ctrlLx = (pBack[0] + pLeft[0]) * 0.5 - 2.2 * z;
  const ctrlLy = pApex[1] + peakH * 0.24;
  ctx.beginPath();
  ctx.moveTo(pBack[0], pBack[1]);
  ctx.quadraticCurveTo(ctrlLx, ctrlLy, pApex[0], pApex[1]);
  ctx.quadraticCurveTo(
    (pLeft[0] + pApex[0]) * 0.5 - 1.2 * z,
    (pLeft[1] + pApex[1]) * 0.5 - 1.5 * z,
    pLeft[0],
    pLeft[1]
  );
  ctx.closePath();
  ctx.fillStyle = '#fffdf8';
  ctx.fill();
  ctx.strokeStyle = 'rgba(71, 85, 105, 0.45)';
  ctx.lineWidth = Math.max(0.65, 0.8 * z);
  ctx.stroke();

  // Right cool pearl-shaded shell vault
  const ctrlRx = (pBack[0] + pRight[0]) * 0.5 + 2.2 * z;
  const ctrlRy = pApex[1] + peakH * 0.28;
  ctx.beginPath();
  ctx.moveTo(pBack[0], pBack[1]);
  ctx.quadraticCurveTo(ctrlRx, ctrlRy, pApex[0], pApex[1]);
  ctx.quadraticCurveTo(
    (pRight[0] + pApex[0]) * 0.5 + 1.2 * z,
    (pRight[1] + pApex[1]) * 0.5 - 1.5 * z,
    pRight[0],
    pRight[1]
  );
  ctx.closePath();
  ctx.fillStyle = '#dbe4ee';
  ctx.fill();
  ctx.strokeStyle = 'rgba(51, 65, 85, 0.5)';
  ctx.lineWidth = Math.max(0.65, 0.8 * z);
  ctx.stroke();

  // Rib chevron tile lines along shell
  if (z >= 0.55) {
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.45)';
    ctx.lineWidth = Math.max(0.45, 0.58 * z);
    ctx.beginPath();
    for (let r = 1; r <= 2; r++) {
      const f = r / 3;
      const sx = pApex[0];
      const sy = pApex[1] + peakH * 0.15 * f;
      ctx.moveTo(pLeft[0] + (pBack[0] - pLeft[0]) * f, pLeft[1] + (pBack[1] - pLeft[1]) * f);
      ctx.lineTo(sx, sy);
      ctx.lineTo(pRight[0] + (pBack[0] - pRight[0]) * f, pRight[1] + (pBack[1] - pRight[1]) * f);
    }
    ctx.stroke();
  }
}

function renderOperaHouse(ac: ArchLotContext, g: LotGeom): void {
  const { ctx, proj, z, nightFactor, litWin, timeSec, season, civColor, civAccent, seed } = ac;
  const { mw, mh, minS, hScale, isMulti, isGrand } = g;

  // Harbor reflecting pool edge + plaza apron
  const pad = 0.04;
  if (isMulti) {
    fillQuad(
      ctx,
      proj(pad, pad, 0),
      proj(mw - pad, pad, 0),
      proj(mw - pad, mh - pad, 0),
      proj(pad, mh - pad, 0),
      nightFactor > 0.25 ? '#0c4a6e' : '#0284c7',
      '#38bdf8',
      0.7 * z
    );
  } else {
    drawStreetWalkwayOrDrive(ctx, ac.sx, ac.sy, ac.tileW, ac.tileH, z, ac.facing, 'plaza_steps');
  }

  // Monumental stepped travertine podium
  const podU0 = isMulti ? 0.09 * mw : 0.06;
  const podU1 = isMulti ? 0.92 * mw : 0.94;
  const podV0 = isMulti ? 0.09 * mh : 0.06;
  const podV1 = isMulti ? 0.78 * mh : 0.78;
  const podH = (5.2 + ac.level * 0.8) * z * (isMulti ? 1.22 : 1.0);

  drawIsoLotPrism(
    ctx,
    proj,
    podU0,
    podV0,
    podU1,
    podV1,
    podH,
    z,
    '#f5efe2',
    '#e7dac3',
    '#b8a588',
    {
      nightFactor,
      litWin,
      floors: 1,
      winDensity: 2.8,
      dayGlassL: '#d97706',
      dayGlassR: '#92400e',
      parapetDeckCol: '#efe6d5',
      trimCol: '#d6c7ae',
      season,
    }
  );

  // Overlapping soaring ivory-white vaulted acoustic shell sails (back-to-front!)
  if (mw >= 2 || isGrand) {
    // Dual Sydney-style shell clusters: Main Concert Hall (left/center-left) + Opera Theater (right)
    const mainU = podU0 + (podU1 - podU0) * 0.36;
    const chambU = podU0 + (podU1 - podU0) * 0.72;
    const spanMain = (podU1 - podU0) * 0.24;
    const spanChamb = (podU1 - podU0) * 0.19;
    const vSpan = podV1 - podV0;

    // Back-most tall shells -> cascading forward shells
    drawAcousticShellSail(ctx, proj, mainU, podV0 + vSpan * 0.26, spanMain * 0.78, vSpan * 0.28, podH, 16.5 * z * hScale, vSpan * 0.08, z, litWin, nightFactor);
    drawAcousticShellSail(ctx, proj, chambU, podV0 + vSpan * 0.3, spanChamb * 0.76, vSpan * 0.26, podH, 13.0 * z * hScale, vSpan * 0.07, z, litWin, nightFactor);

    drawAcousticShellSail(ctx, proj, mainU, podV0 + vSpan * 0.48, spanMain * 0.98, vSpan * 0.32, podH, 22.5 * z * hScale, vSpan * 0.12, z, litWin, nightFactor);
    drawAcousticShellSail(ctx, proj, chambU, podV0 + vSpan * 0.52, spanChamb * 0.95, vSpan * 0.3, podH, 17.5 * z * hScale, vSpan * 0.1, z, litWin, nightFactor);

    drawAcousticShellSail(ctx, proj, mainU, podV0 + vSpan * 0.72, spanMain * 0.84, vSpan * 0.28, podH, 15.5 * z * hScale, vSpan * 0.11, z, litWin, nightFactor);
    drawAcousticShellSail(ctx, proj, chambU, podV0 + vSpan * 0.74, spanChamb * 0.8, vSpan * 0.26, podH, 12.2 * z * hScale, vSpan * 0.09, z, litWin, nightFactor);
  } else {
    const cU = (podU0 + podU1) * 0.5;
    const spanU = (podU1 - podU0) * 0.38;
    const vSpan = podV1 - podV0;
    drawAcousticShellSail(ctx, proj, cU, podV0 + vSpan * 0.26, spanU * 0.76, vSpan * 0.3, podH, 15.0 * z * hScale, vSpan * 0.08, z, litWin, nightFactor);
    drawAcousticShellSail(ctx, proj, cU, podV0 + vSpan * 0.5, spanU * 1.0, vSpan * 0.34, podH, 21.5 * z * hScale, vSpan * 0.13, z, litWin, nightFactor);
    drawAcousticShellSail(ctx, proj, cU, podV0 + vSpan * 0.74, spanU * 0.84, vSpan * 0.28, podH, 14.2 * z * hScale, vSpan * 0.1, z, litWin, nightFactor);
  }

  // Crimson carpet grand stair sweeping down the front podium to street plaza
  const stU0 = podU0 + (podU1 - podU0) * 0.22;
  const stU1 = podU0 + (podU1 - podU0) * 0.78;
  const stV0 = podV1 - 0.02;
  const stV1 = mh - 0.05;
  // Travertine stair cheeks
  fillQuad(
    ctx,
    proj(stU0, stV0, -podH),
    proj(stU1, stV0, -podH),
    proj(stU1, stV1, 0),
    proj(stU0, stV1, 0),
    '#e7dac3',
    'rgba(15, 23, 42, 0.42)',
    0.7 * z
  );
  // Step treads
  ctx.strokeStyle = 'rgba(120, 113, 108, 0.5)';
  ctx.lineWidth = Math.max(0.5, 0.6 * z);
  ctx.beginPath();
  for (let s = 1; s <= 4; s++) {
    const f = s / 5;
    const sv = stV0 + (stV1 - stV0) * f;
    const sy = -podH * (1 - f);
    const p0 = proj(stU0, sv, sy);
    const p1 = proj(stU1, sv, sy);
    ctx.moveTo(p0[0], p0[1]);
    ctx.lineTo(p1[0], p1[1]);
  }
  ctx.stroke();

  // Royal crimson carpet runner & gilded handrails
  const rcU0 = stU0 + (stU1 - stU0) * 0.26;
  const rcU1 = stU0 + (stU1 - stU0) * 0.74;
  fillQuad(
    ctx,
    proj(rcU0, stV0, -podH - 0.2 * z),
    proj(rcU1, stV0, -podH - 0.2 * z),
    proj(rcU1, stV1, -0.2 * z),
    proj(rcU0, stV1, -0.2 * z),
    '#be123c',
    '#fbbf24',
    0.8 * z
  );

  // Forecourt fountain & warm globe lamps on grand lots
  if (isGrand) {
    const [fx, fy] = proj(podU1 - 0.16 * minS, (podV1 + mh) * 0.5, 0);
    drawFountain(ctx, fx, fy, z * 0.88, timeSec, nightFactor);
    const [l1x, l1y] = proj(stU0 - 0.08, stV1 - 0.04, 0);
    const [l2x, l2y] = proj(stU1 + 0.08, stV1 - 0.04, 0);
    drawPlazaLamp(ctx, l1x, l1y, z, nightFactor);
    drawPlazaLamp(ctx, l2x, l2y, z, nightFactor);
  }
  drawSeasonalPlazaAccents(ctx, proj, mw, mh, podH, z, season, seed);
  if (ac.festivalActive) {
    drawFestivalPlazaOverlay(ctx, proj, mw, mh, z, timeSec, nightFactor, civColor, civAccent, 0);
  }
}

// ============================================================================
// 3. BOTANICAL DOME — Crystal Geodesic Conservatory & Exotic Flora
// ============================================================================
function drawGeodesicGlassDome(
  ctx: CanvasRenderingContext2D,
  cx: number,
  baseY: number,
  rx: number,
  ry: number,
  domeH: number,
  z: number,
  nightFactor: number,
  litWin: boolean,
  timeSec: number
): void {
  const safeRx = Math.max(2.2, rx);
  const safeRy = Math.max(1.2, ry);
  const safeH = Math.max(2.5, domeH);

  // Bioluminescent emerald/cyan interior night glow
  if (litWin || nightFactor > 0.15) {
    const pulse = 0.85 + 0.15 * Math.sin(timeSec * 2.1);
    const glowAlpha = clamp((0.22 + nightFactor * 0.34) * pulse, 0.18, 0.56);
    ctx.fillStyle = `rgba(52, 211, 153, ${glowAlpha.toFixed(2)})`;
    ctx.beginPath();
    safeEllipse(ctx, cx, baseY - safeH * 0.36, safeRx * 0.92, safeH * 0.58, 0, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = `rgba(34, 211, 238, ${(glowAlpha * 0.72).toFixed(2)})`;
    ctx.beginPath();
    safeEllipse(ctx, cx + safeRx * 0.15, baseY - safeH * 0.48, safeRx * 0.55, safeH * 0.42, 0, 0, Math.PI * 2);
    ctx.fill();
  }

  // Translucent crystal glass shell (sunlit emerald-aqua left, cool cyan-teal right)
  ctx.beginPath();
  ctx.moveTo(cx - safeRx, baseY);
  ctx.quadraticCurveTo(cx - safeRx * 0.96, baseY - safeH * 0.98, cx, baseY - safeH);
  ctx.quadraticCurveTo(cx + safeRx * 0.96, baseY - safeH * 0.98, cx + safeRx, baseY);
  safeEllipse(ctx, cx, baseY, safeRx, safeRy, 0, 0, Math.PI);
  ctx.closePath();
  ctx.fillStyle =
    litWin || nightFactor > 0.2
      ? 'rgba(110, 231, 183, 0.34)'
      : 'rgba(186, 230, 253, 0.42)';
  ctx.fill();

  // Right-side cool glass shading
  ctx.beginPath();
  ctx.moveTo(cx, baseY - safeH);
  ctx.quadraticCurveTo(cx + safeRx * 0.96, baseY - safeH * 0.98, cx + safeRx, baseY);
  safeEllipse(ctx, cx, baseY, safeRx, safeRy, 0, 0, Math.PI * 0.5);
  ctx.closePath();
  ctx.fillStyle =
    litWin || nightFactor > 0.2
      ? 'rgba(6, 182, 212, 0.28)'
      : 'rgba(14, 116, 144, 0.26)';
  ctx.fill();

  // Crisp white geodesic space-frame ribs (meridians + latitude rings + triangular lattice)
  ctx.strokeStyle = 'rgba(248, 250, 252, 0.9)';
  ctx.lineWidth = Math.max(0.6, 0.78 * z);

  // Outer silhouette + base collar
  ctx.beginPath();
  ctx.moveTo(cx - safeRx, baseY);
  ctx.quadraticCurveTo(cx - safeRx * 0.96, baseY - safeH * 0.98, cx, baseY - safeH);
  ctx.quadraticCurveTo(cx + safeRx * 0.96, baseY - safeH * 0.98, cx + safeRx, baseY);
  ctx.stroke();

  // Meridian ribs
  for (const frac of [-0.58, -0.22, 0.22, 0.58]) {
    ctx.beginPath();
    ctx.moveTo(cx, baseY - safeH);
    ctx.quadraticCurveTo(
      cx + safeRx * frac * 0.95,
      baseY - safeH * 0.62,
      cx + safeRx * frac,
      baseY + safeRy * Math.sqrt(Math.max(0, 1 - frac * frac))
    );
    ctx.stroke();
  }

  // Horizontal geodesic rings
  for (const lf of [0.32, 0.64]) {
    const ringScale = Math.sqrt(Math.max(0.08, 1 - lf * lf));
    ctx.beginPath();
    safeEllipse(ctx, cx, baseY - safeH * lf, safeRx * ringScale, safeRy * ringScale * 0.85, 0, 0, Math.PI);
    ctx.stroke();
  }

  // Specular crystal highlight
  ctx.fillStyle = 'rgba(255, 255, 255, 0.48)';
  ctx.beginPath();
  safeEllipse(ctx, cx - safeRx * 0.38, baseY - safeH * 0.6, safeRx * 0.18, safeH * 0.11, -0.45, 0, Math.PI * 2);
  ctx.fill();

  // Apex crystal ventilation crown
  ctx.fillStyle = '#f8fafc';
  ctx.beginPath();
  safeEllipse(ctx, cx, baseY - safeH, Math.max(1.2, safeRx * 0.18), Math.max(0.65, safeRy * 0.22), 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = '#64748b';
  ctx.lineWidth = Math.max(0.5, 0.65 * z);
  ctx.stroke();
}

function drawInteriorExoticFlora(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  scaleR: number,
  z: number
): void {
  // Lush moss & turquoise koi basin inside conservatory
  ctx.fillStyle = '#14532d';
  ctx.beginPath();
  safeEllipse(ctx, cx, cy, scaleR * 0.86, scaleR * 0.42, 0, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = '#06b6d4';
  ctx.beginPath();
  safeEllipse(ctx, cx + scaleR * 0.16, cy + scaleR * 0.05, scaleR * 0.34, scaleR * 0.16, 0.2, 0, Math.PI * 2);
  ctx.fill();

  // Exotic tropical palm (trunk + radiating emerald fronds)
  const px = cx - scaleR * 0.2;
  const py = cy - scaleR * 0.58;
  ctx.strokeStyle = '#78350f';
  ctx.lineWidth = Math.max(0.9, 1.25 * z);
  ctx.beginPath();
  ctx.moveTo(cx - scaleR * 0.1, cy);
  ctx.quadraticCurveTo(px - 1.2 * z, cy - scaleR * 0.32, px, py);
  ctx.stroke();

  ctx.strokeStyle = '#10b981';
  ctx.lineWidth = Math.max(0.85, 1.15 * z);
  for (const [dx, dy] of [
    [-3.6, -0.8],
    [-2.8, 1.5],
    [0, -2.4],
    [3.2, -1.1],
    [3.0, 1.4],
  ]) {
    ctx.beginPath();
    ctx.moveTo(px, py);
    ctx.quadraticCurveTo(px + dx * 0.55 * z, py - 1.5 * z, px + dx * z, py + dy * z);
    ctx.stroke();
  }

  // Pink cherry-blossom canopy cluster inside conservatory
  const sx = cx + scaleR * 0.22;
  const sy = cy - scaleR * 0.38;
  ctx.strokeStyle = '#4a2c1d';
  ctx.lineWidth = Math.max(0.75, 1.0 * z);
  ctx.beginPath();
  ctx.moveTo(sx, cy + 0.5 * z);
  ctx.lineTo(sx, sy);
  ctx.stroke();

  ctx.fillStyle = '#ec4899';
  ctx.beginPath();
  safeArc(ctx, sx, sy, Math.max(1.2, scaleR * 0.24), 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#fbcfe8';
  ctx.beginPath();
  safeArc(ctx, sx - 0.8 * z, sy - 0.7 * z, Math.max(0.8, scaleR * 0.15), 0, Math.PI * 2);
  ctx.fill();
}

function renderBotanicalDome(ac: ArchLotContext, g: LotGeom): void {
  const { ctx, proj, z, nightFactor, litWin, timeSec, season, seed } = ac;
  const { mw, mh, cu, cv, minS, hScale, isMulti, isGrand } = g;

  const [lawnTop, lawnEdge] = lawnColors(season);
  drawIsoLotPrism(ctx, proj, 0.04, 0.04, mw - 0.04, mh - 0.04, 1.2 * z, z, lawnTop, lawnEdge, '#1e3a2f', {
    shadow: true,
    nightFactor,
  });

  if (!isMulti) {
    drawStreetWalkwayOrDrive(ctx, ac.sx, ac.sy, ac.tileW, ac.tileH, z, ac.facing, 'walkway');
  }

  // Limestone garden promenade paths
  fillQuad(
    ctx,
    proj(cu - 0.12 * minS, 0.08 * mh, -1.25 * z),
    proj(cu + 0.12 * minS, 0.08 * mh, -1.25 * z),
    proj(cu + 0.12 * minS, mh - 0.04, -1.25 * z),
    proj(cu - 0.12 * minS, mh - 0.04, -1.25 * z),
    '#e7e0d0'
  );

  const baseOff = 1.2 * z;
  const plinthH = (4.2 + ac.level * 0.6) * z;
  const stonePal: [string, string, string, string] = ['#f5efe2', '#e7dfd0', '#bfb59e', '#968c76'];

  // Helper to render a pavilion (limestone base + interior flora + crystal dome)
  const renderPavilion = (pu: number, pv: number, radTiles: number, heightMult: number) => {
    drawNgonFrustum(ctx, proj, pu, pv, radTiles, radTiles, radTiles, radTiles, baseOff, plinthH, 10, z, '#14532d', stonePal);
    const [pcx, pcy] = proj(pu, pv, -baseOff - plinthH);
    const rxPx = radTiles * ac.tileW * 0.58;
    const ryPx = radTiles * ac.tileH * 0.58;
    drawInteriorExoticFlora(ctx, pcx, pcy, rxPx, z);
    drawGeodesicGlassDome(ctx, pcx, pcy, rxPx, ryPx, rxPx * heightMult, z, nightFactor, litWin, timeSec);
  };

  // Back flanking glass pavilion(s) first (painter's order!)
  if (isMulti) {
    if (mw >= mh) {
      renderPavilion(cu - mw * 0.27, cv - mh * 0.08, minS * 0.22, 1.02);
    } else {
      renderPavilion(cu - mw * 0.08, cv - mh * 0.27, minS * 0.22, 1.02);
    }
    if (isGrand) {
      renderPavilion(cu - mw * 0.24, cv - mh * 0.24, minS * 0.18, 0.98);
    }
  } else {
    // 1x1 subtle back-left apse glass pavilion
    renderPavilion(0.32, 0.34, 0.18, 0.95);
  }

  // Central soaring geodesic crystal dome
  const mainR = isMulti ? minS * 0.31 : 0.33;
  drawNgonFrustum(ctx, proj, cu, cv, mainR, mainR, mainR, mainR, baseOff, plinthH * 1.15, 12, z, '#14532d', stonePal);
  const [mcx, mcy] = proj(cu, cv, -baseOff - plinthH * 1.15);
  const mRx = mainR * ac.tileW * 0.62;
  const mRy = mainR * ac.tileH * 0.62;
  drawInteriorExoticFlora(ctx, mcx, mcy, mRx, z);
  drawGeodesicGlassDome(ctx, mcx, mcy, mRx, mRy, (13.5 * z * hScale + mRx * 0.45), z, nightFactor, litWin, timeSec);

  // Foreground flanking glass pavilion + arched limestone & glass entrance vestibule
  if (isMulti) {
    if (mw >= mh) {
      renderPavilion(cu + mw * 0.27, cv + mh * 0.08, minS * 0.22, 1.02);
    } else {
      renderPavilion(cu + mw * 0.08, cv + mh * 0.27, minS * 0.22, 1.02);
    }
  } else {
    renderPavilion(0.7, 0.36, 0.17, 0.92);
  }

  // Arched limestone & white-ribbed glass conservatory entrance portal on SW front
  const entV0 = cv + mainR * 0.72;
  const entV1 = Math.min(mh - 0.07, entV0 + 0.22 * minS);
  drawIsoLotGable(
    ctx,
    proj,
    cu - 0.13 * minS,
    entV0,
    cu + 0.13 * minS,
    entV1,
    plinthH * 1.08,
    2.6 * z,
    z,
    litWin || nightFactor > 0.2 ? '#6ee7b7' : '#e0f2fe',
    litWin || nightFactor > 0.2 ? '#22d3ee' : '#7dd3fc',
    '#efe9dc',
    '#beb49e',
    { yBaseOff: baseOff, shadow: false, arches: true, archFill: litWin ? '#6ee7b7' : '#0f766e' }
  );

  // Exterior garden trees on multi-tile lots
  if (isGrand) {
    const [t1x, t1y] = proj(0.16 * mw, 0.84 * mh, -baseOff);
    const [t2x, t2y] = proj(0.84 * mw, 0.18 * mh, -baseOff);
    drawMiniTree(ctx, t1x, t1y, 3.1, z, season, seed + 2);
    drawMiniTree(ctx, t2x, t2y, 2.9, z, season, seed);
  }
  drawSeasonalPlazaAccents(ctx, proj, mw, mh, baseOff, z, season, seed);
  if (ac.festivalActive) {
    drawFestivalPlazaOverlay(ctx, proj, mw, mh, z, timeSec, nightFactor, ac.civColor, ac.civAccent, baseOff);
  }
}

// ============================================================================
// 4. MAYORS MANOR — Georgian Crimson-Brick & Ivory-Quoin Governor's Estate
// ============================================================================
function drawWroughtIronFenceRun(
  ctx: CanvasRenderingContext2D,
  proj: LotProj,
  u0: number,
  v0: number,
  u1: number,
  v1: number,
  yBaseOff: number,
  z: number,
  leaveGateGap = false
): void {
  const segs = leaveGateGap ? [[0, 0.34], [0.66, 1]] : [[0, 1]];
  const fenceH = 3.1 * z;

  for (const [fA, fB] of segs) {
    const su0 = u0 + (u1 - u0) * fA;
    const sv0 = v0 + (v1 - v0) * fA;
    const su1 = u0 + (u1 - u0) * fB;
    const sv1 = v0 + (v1 - v0) * fB;
    const b0 = proj(su0, sv0, -yBaseOff);
    const b1 = proj(su1, sv1, -yBaseOff);
    const t0: [number, number] = [b0[0], b0[1] - fenceH];
    const t1: [number, number] = [b1[0], b1[1] - fenceH];

    // Horizontal wrought-iron rails
    strokeLine(ctx, t0, t1, '#1e293b', 0.85 * z);
    strokeLine(ctx, [b0[0], b0[1] - 0.7 * z], [b1[0], b1[1] - 0.7 * z], '#334155', 0.7 * z);

    // Vertical iron pickets + gold spear tips
    const dist = Math.hypot(b1[0] - b0[0], b1[1] - b0[1]);
    const pickets = Math.max(3, Math.min(18, Math.round(dist / Math.max(2.2, 2.8 * z))));
    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = Math.max(0.5, 0.65 * z);
    ctx.beginPath();
    for (let i = 0; i <= pickets; i++) {
      const f = i / pickets;
      const px = b0[0] + (b1[0] - b0[0]) * f;
      const py = b0[1] + (b1[1] - b0[1]) * f;
      ctx.moveTo(px, py);
      ctx.lineTo(px, py - fenceH);
    }
    ctx.stroke();

    // Stone end piers with gold finials
    for (const [px, py] of [b0, b1]) {
      ctx.fillStyle = '#f1ede4';
      ctx.fillRect(px - 1.1 * z, py - fenceH - 0.8 * z, 2.2 * z, fenceH + 0.8 * z);
      ctx.fillStyle = '#eab308';
      ctx.beginPath();
      safeArc(ctx, px, py - fenceH - 1.2 * z, 0.8 * z, 0, Math.PI * 2);
      ctx.fill();
    }
  }
}

function renderMayorsManor(ac: ArchLotContext, g: LotGeom): void {
  const { ctx, proj, z, nightFactor, litWin, timeSec, season, seed } = ac;
  const { mw, mh, cu, hScale, isMulti, isGrand } = g;

  // Manicured emerald lawn with striped mowing pattern
  const [lawnLight, lawnDark] = lawnColors(season);
  const pad = 0.05;
  drawIsoLotPrism(ctx, proj, pad, pad, mw - pad, mh - pad, 1.2 * z, z, lawnLight, lawnDark, '#143824', {
    shadow: true,
    nightFactor,
  });
  const baseOff = 1.2 * z;

  // Striped manicured turf bands
  for (let s = 0; s < 5; s += 2) {
    const uA = pad + 0.03 + ((mw - 2 * pad - 0.06) * s) / 5;
    const uB = uA + (mw - 2 * pad - 0.06) / 5;
    fillQuad(
      ctx,
      proj(uA, pad + 0.03, -baseOff - 0.1 * z),
      proj(uB, pad + 0.03, -baseOff - 0.1 * z),
      proj(uB, mh - pad - 0.03, -baseOff - 0.1 * z),
      proj(uA, mh - pad - 0.03, -baseOff - 0.1 * z),
      'rgba(255, 255, 255, 0.07)'
    );
  }

  if (!isMulti) {
    drawStreetWalkwayOrDrive(ctx, ac.sx, ac.sy, ac.tileW, ac.tileH, z, ac.facing, 'walkway');
  }

  // Back wrought-iron perimeter fence segments
  drawWroughtIronFenceRun(ctx, proj, pad + 0.01, pad + 0.01, mw - pad - 0.01, pad + 0.01, baseOff, z, false);
  drawWroughtIronFenceRun(ctx, proj, pad + 0.01, pad + 0.01, pad + 0.01, mh - pad - 0.01, baseOff, z, false);

  // Forecourt cobblestone carriage turnaround drive
  const foreV0 = 0.56 * mh;
  const foreV1 = mh - pad - 0.02;
  fillQuad(
    ctx,
    proj(cu - 0.24 * mw, foreV0, -baseOff - 0.15 * z),
    proj(cu + 0.24 * mw, foreV0, -baseOff - 0.15 * z),
    proj(cu + 0.18 * mw, foreV1, -baseOff - 0.15 * z),
    proj(cu - 0.18 * mw, foreV1, -baseOff - 0.15 * z),
    '#e5e0d5',
    '#a8a29e',
    0.6 * z
  );

  // Mansion massing in rear half of estate
  const mU0 = isMulti ? 0.16 * mw : 0.14;
  const mU1 = isMulti ? 0.84 * mw : 0.86;
  const mV0 = isMulti ? 0.12 * mh : 0.11;
  const mV1 = isMulti ? 0.54 * mh : 0.56;
  const wallH = (10.5 + ac.level * 1.8) * z * hScale;
  const mansardH = (5.2 + ac.level * 0.7) * z * hScale;

  // Symmetrical flanking Georgian wings on multi-tile estates
  if (mw >= 2 || isGrand) {
    const wingH = wallH * 0.74;
    for (const [wu0, wu1] of [
      [0.09 * mw, mU0 + 0.04 * mw],
      [mU1 - 0.04 * mw, 0.91 * mw],
    ] as const) {
      drawIsoLotPrism(ctx, proj, wu0, mV0 + 0.04 * mh, wu1, mV1 - 0.02 * mh, wingH, z, '#334155', '#b91c1c', '#7f1d1d', {
        yBaseOff: baseOff,
        floors: 2,
        winDensity: 3.2,
        litWin,
        nightFactor,
        seed,
        quoins: true,
        spandrelCol: 'rgba(248, 250, 252, 0.65)',
        parapetDeckCol: '#475569',
        season,
      });
    }
  }

  // Main Georgian Crimson-Brick & Ivory-Quoin Mansion Block
  drawIsoLotPrism(ctx, proj, mU0, mV0, mU1, mV1, wallH, z, '#f8fafc', '#b91c1c', '#7c1616', {
    yBaseOff: baseOff,
    floors: 2 + (ac.level >= 2 ? 1 : 0),
    winDensity: 3.5,
    litWin,
    nightFactor,
    seed,
    quoins: true,
    dayGlassL: '#1e3a5f',
    dayGlassR: '#0f172a',
    spandrelCol: 'rgba(248, 250, 252, 0.78)',
    trimCol: '#f8fafc',
  });

  // Explicit crisp Ivory Corner Quoins on all 3 visible vertical corners
  const quoinCount = 5;
  ctx.fillStyle = '#f8fafc';
  for (const [qu, qv] of [
    [mU0, mV1],
    [mU1, mV1],
    [mU1, mV0],
  ] as const) {
    for (let q = 0; q < quoinCount; q++) {
      const qy = -baseOff - ((q + 0.35) / quoinCount) * wallH;
      const [qx, qpy] = proj(qu, qv, qy);
      ctx.fillRect(qx - 1.35 * z, qpy - 1.15 * z, 2.7 * z, 1.25 * z);
    }
  }

  // Steep Charcoal-Slate Mansard Roof
  const insU = (mU1 - mU0) * 0.14;
  const insV = (mV1 - mV0) * 0.16;
  drawTaperedPrism(
    ctx,
    proj,
    mU0 - 0.015,
    mV0 - 0.015,
    mU1 + 0.015,
    mV1 + 0.015,
    mU0 + insU,
    mV0 + insV,
    mU1 - insU,
    mV1 - insV,
    baseOff + wallH,
    mansardH,
    z,
    '#475569',
    '#334155',
    '#1e293b'
  );
  if (season === 'Winter') {
    drawSnowRoofOverlay(
      ctx,
      proj,
      mU0 + insU,
      mV0 + insV,
      mU1 - insU,
      mV1 - insV,
      -baseOff - wallH - mansardH,
      z,
      { eaveRim: true }
    );
  }

  // White rooftop crest balustrade on flat mansard deck
  fillQuad(
    ctx,
    proj(mU0 + insU * 1.15, mV0 + insV * 1.15, -baseOff - wallH - mansardH - 0.8 * z),
    proj(mU1 - insU * 1.15, mV0 + insV * 1.15, -baseOff - wallH - mansardH - 0.8 * z),
    proj(mU1 - insU * 1.15, mV1 - insV * 1.15, -baseOff - wallH - mansardH - 0.8 * z),
    proj(mU0 + insU * 1.15, mV1 - insV * 1.15, -baseOff - wallH - mansardH - 0.8 * z),
    'rgba(248, 250, 252, 0.25)',
    '#f8fafc',
    0.85 * z
  );

  // Projecting pedimented mansard dormer windows
  const dormCount = isMulti ? 3 : 2;
  for (let d = 0; d < dormCount; d++) {
    const du = mU0 + ((d + 0.5) / dormCount) * (mU1 - mU0);
    const [dx, dy] = proj(du, mV1 - insV * 0.35, -baseOff - wallH - mansardH * 0.42);
    ctx.fillStyle = '#f8fafc';
    ctx.beginPath();
    ctx.moveTo(dx - 1.6 * z, dy - 1.8 * z);
    ctx.lineTo(dx, dy - 3.1 * z);
    ctx.lineTo(dx + 1.6 * z, dy - 1.8 * z);
    ctx.lineTo(dx + 1.6 * z, dy + 0.8 * z);
    ctx.lineTo(dx - 1.6 * z, dy + 0.8 * z);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = litWin ? '#fde68a' : '#1e3a5f';
    ctx.fillRect(dx - 0.9 * z, dy - 1.5 * z, 1.8 * z, 1.9 * z);
  }

  // Twin Crimson-Brick Chimneys with cream stone caps & gentle hearth smoke
  const chimH = 4.8 * z * hScale;
  const chimW = Math.min(0.11 * mw, 0.14);
  const chimD = Math.min(0.11 * mh, 0.14);
  for (const [idx, cuPos] of [
    [0, mU0 + insU * 0.9],
    [1, mU1 - insU * 0.9 - chimW],
  ] as const) {
    const cvPos = (mV0 + mV1) * 0.5 - chimD * 0.5;
    drawIsoLotPrism(
      ctx,
      proj,
      cuPos,
      cvPos,
      cuPos + chimW,
      cvPos + chimD,
      chimH,
      z,
      '#f8fafc',
      '#991b1b',
      '#6b1212',
      { yBaseOff: baseOff + wallH + mansardH * 0.82, shadow: false }
    );
    const [sx, sy] = proj(cuPos + chimW * 0.5, cvPos + chimD * 0.5, -baseOff - wallH - mansardH * 0.82 - chimH);
    drawChimneySmoke(ctx, sx, sy, z, timeSec, seed + idx * 5, season === 'Winter' ? 0.9 : 0.45);
  }

  // Central White Cupola Lantern with golden weathervane finial
  const cupR = Math.min(0.11 * g.minS, (mU1 - mU0) * 0.16);
  const cupBase = baseOff + wallH + mansardH;
  const cupH = 4.6 * z * hScale;
  drawIsoLotPrism(
    ctx,
    proj,
    cu - cupR,
    (mV0 + mV1) * 0.5 - cupR,
    cu + cupR,
    (mV0 + mV1) * 0.5 + cupR,
    cupH,
    z,
    '#334155',
    '#f8fafc',
    '#cbd5e1',
    {
      yBaseOff: cupBase,
      shadow: false,
      floors: 1,
      litWin: true,
      nightFactor: Math.max(0.35, nightFactor),
    }
  );
  const [cupX, cupY] = proj(cu, (mV0 + mV1) * 0.5, -cupBase - cupH);
  drawIsoDome(ctx, cupX, cupY - 1.5 * z, 5.2 * z, 3.0 * z, 0, 2.5 * z, '#475569', '#1e293b', '#eab308', season === 'Winter');

  // Columned Neoclassical Front Portico
  const pU0 = cu - (mU1 - mU0) * 0.22;
  const pU1 = cu + (mU1 - mU0) * 0.22;
  const pV0 = mV1;
  const pV1 = mV1 + 0.11 * mh;
  const portH = wallH * 0.72;
  // Marble stoop
  drawIsoLotPrism(ctx, proj, pU0, pV0, pU1, pV1, 1.5 * z, z, '#f8fafc', '#e2e8f0', '#cbd5e1', {
    yBaseOff: baseOff,
    shadow: false,
  });
  // 4 Classical white columns
  drawClassicalColumnRow(
    ctx,
    proj,
    pU0 + 0.02,
    pV1 - 0.015,
    pU1 - 0.02,
    pV1 - 0.015,
    4,
    baseOff + 1.5 * z,
    portH - 1.5 * z,
    0.95 * z,
    z,
    '#ffffff',
    '#cbd5e1',
    '#f8fafc'
  );
  // Sculpted white portico pediment
  drawIsoLotGable(
    ctx,
    proj,
    pU0 - 0.01,
    pV0,
    pU1 + 0.01,
    pV1 + 0.01,
    1.3 * z,
    2.6 * z,
    z,
    '#f8fafc',
    '#cbd5e1',
    '#ffffff',
    '#cbd5e1',
    { yBaseOff: baseOff + portH, shadow: false, season }
  );

  // Animated Forecourt Fountain!
  const [fx, fy] = proj(cu, (pV1 + foreV1) * 0.52, -baseOff);
  drawFountain(ctx, fx, fy, z * (isGrand ? 1.05 : 0.78), timeSec, nightFactor);

  // Manicured estate trees
  const [t1x, t1y] = proj(pad + 0.12 * mw, 0.74 * mh, -baseOff);
  const [t2x, t2y] = proj(mw - pad - 0.12 * mw, 0.74 * mh, -baseOff);
  drawMiniTree(ctx, t1x, t1y, isGrand ? 3.2 : 2.3, z, season, seed);
  drawMiniTree(ctx, t2x, t2y, isGrand ? 3.2 : 2.3, z, season, seed + 2);

  // Front wrought-iron perimeter fence with open carriage gate
  drawWroughtIronFenceRun(ctx, proj, mw - pad - 0.01, pad + 0.01, mw - pad - 0.01, mh - pad - 0.01, baseOff, z, false);
  drawWroughtIronFenceRun(ctx, proj, pad + 0.01, mh - pad - 0.01, mw - pad - 0.01, mh - pad - 0.01, baseOff, z, true);
  drawSeasonalPlazaAccents(ctx, proj, mw, mh, baseOff, z, season, seed);
  if (ac.festivalActive) {
    drawFestivalPlazaOverlay(ctx, proj, mw, mh, z, timeSec, nightFactor, ac.civColor, ac.civAccent, baseOff);
  }
}

// ============================================================================
// 5. GRAND CENTRAL — Beaux-Arts Limestone Terminal & Iron-Glass Train Shed
// ============================================================================
function renderGrandCentral(ac: ArchLotContext, g: LotGeom): void {
  const { ctx, proj, z, nightFactor, litWin, timeSec, civColor, civAccent, season, seed } = ac;
  const { mw, mh, cu, hScale, isMulti, isGrand } = g;

  // Granite terminal plaza base
  const pad = 0.04;
  drawIsoLotPrism(ctx, proj, pad, pad, mw - pad, mh - pad, 1.5 * z, z, '#e2ddd3', '#b8b0a2', '#857d70', {
    shadow: true,
    nightFactor,
  });
  const baseOff = 1.5 * z;

  if (!isMulti) {
    drawStreetWalkwayOrDrive(ctx, ac.sx, ac.sy, ac.tileW, ac.tileH, z, ac.facing, 'plaza_steps');
  }

  // 1) Rear Iron-and-Glass Vaulted Train Shed (drawn FIRST in low-v rear!)
  const shedU0 = 0.08 * mw;
  const shedU1 = 0.92 * mw;
  const shedV0 = 0.06 * mh;
  const shedV1 = 0.52 * mh;
  const shedWallH = (8.2 + ac.level * 1.2) * z * hScale;
  const vaultRise = (5.4 + ac.level * 0.8) * z * hScale;

  // Exposed steel rails + passenger train nose peeking at back-right platform
  strokeLine(ctx, proj(shedU1 - 0.06, shedV0 - 0.01, -baseOff), proj(shedU1 + 0.04, shedV0 + 0.14, -baseOff), '#475569', 1.1 * z);
  // Shed lower masonry & iron side wall
  drawIsoLotPrism(ctx, proj, shedU0, shedV0, shedU1, shedV1, shedWallH, z, '#334155', '#475569', '#1e293b', {
    yBaseOff: baseOff,
    shadow: false,
    arches: true,
    archFill: litWin || nightFactor > 0.2 ? 'rgba(253, 230, 138, 0.72)' : '#0f172a',
  });

  // Barrel-vaulted iron-and-glass skylight bays
  const bays = mw >= 3 ? 3 : mw >= 2 ? 2 : 1;
  const baySpanU = (shedU1 - shedU0) / bays;
  const shedGlassLight =
    litWin || nightFactor > 0.2 ? 'rgba(253, 210, 108, 0.90)' : 'rgba(186, 230, 253, 0.82)';
  const shedGlassShade =
    litWin || nightFactor > 0.2 ? 'rgba(217, 119, 6, 0.84)' : 'rgba(56, 189, 248, 0.72)';

  for (let b = 0; b < bays; b++) {
    const bu0 = shedU0 + b * baySpanU + 0.01;
    const bu1 = shedU0 + (b + 1) * baySpanU - 0.01;
    const bum = (bu0 + bu1) * 0.5;
    const yW = -baseOff - shedWallH;
    const yP = yW - vaultRise;

    // Left sunlit glass slope + right shaded glass slope of vault
    fillQuad(
      ctx,
      proj(bu0, shedV0, yW),
      proj(bum, shedV0, yP),
      proj(bum, shedV1, yP),
      proj(bu0, shedV1, yW),
      shedGlassLight,
      '#1e293b',
      0.85 * z
    );
    fillQuad(
      ctx,
      proj(bum, shedV0, yP),
      proj(bu1, shedV0, yW),
      proj(bu1, shedV1, yW),
      proj(bum, shedV1, yP),
      shedGlassShade,
      '#1e293b',
      0.85 * z
    );

    // Wrought-iron arch ribs along train shed length
    ctx.strokeStyle = '#1e293b';
    ctx.lineWidth = Math.max(0.7, 0.9 * z);
    const ribCount = 4;
    for (let r = 0; r <= ribCount; r++) {
      const rv = shedV0 + ((shedV1 - shedV0) * r) / ribCount;
      const pL = proj(bu0, rv, yW);
      const pM = proj(bum, rv, yP - 0.5 * z);
      const pR = proj(bu1, rv, yW);
      ctx.beginPath();
      ctx.moveTo(pL[0], pL[1]);
      ctx.quadraticCurveTo(pM[0], pM[1], pR[0], pR[1]);
      ctx.stroke();
    }
  }

  // Express locomotive nose gleaming inside the SE train shed arch
  const [trx, try0] = proj(shedU1 - 0.02, (shedV0 + shedV1) * 0.42, -baseOff);
  ctx.fillStyle = '#991b1b';
  ctx.fillRect(trx - 1.8 * z, try0 - 3.6 * z, 3.6 * z, 3.4 * z);
  ctx.fillStyle = '#fef08a';
  ctx.beginPath();
  safeArc(ctx, trx + 0.8 * z, try0 - 1.8 * z, 0.75 * z, 0, Math.PI * 2);
  ctx.fill();

  // 2) Monumental Beaux-Arts Limestone Terminal Headhouse (front half)
  const hhU0 = 0.06 * mw;
  const hhU1 = 0.94 * mw;
  const hhV0 = 0.44 * mh;
  const hhV1 = 0.88 * mh;
  const hhH = (15.5 + ac.level * 2.2) * z * hScale;

  drawIsoLotPrism(
    ctx,
    proj,
    hhU0,
    hhV0,
    hhU1,
    hhV1,
    hhH,
    z,
    '#f5efe2',
    '#ebe3d2',
    '#b8ae99',
    {
      yBaseOff: baseOff,
      shadow: false,
      quoins: true,
      trimCol: '#f8fafc',
    }
  );

  // Classical entablature cornice band near top of headhouse
  const cornY = -baseOff - hhH * 0.86;
  strokeLine(ctx, proj(hhU0, hhV1, cornY), proj(hhU1, hhV1, cornY), '#ffffff', 1.15 * z);
  strokeLine(ctx, proj(hhU1, hhV1, cornY), proj(hhU1, hhV0, cornY), '#d6d3d1', 1.1 * z);

  // 3 Giant Arched Thermal Clerestory Windows on sunlit SW facade!
  const winGlowL = litWin || nightFactor > 0.18 ? '#fde68a' : '#38bdf8';
  const winGlowCore = litWin || nightFactor > 0.18 ? '#fef9c3' : '#bae6fd';
  const spanHHU = hhU1 - hhU0;
  for (let w = 0; w < 3; w++) {
    const wuA = hhU0 + spanHHU * (0.09 + w * 0.29);
    const wuB = wuA + spanHHU * 0.22;
    const wuM = (wuA + wuB) * 0.5;
    const wBotY = -baseOff - hhH * 0.22;
    const wSpringY = -baseOff - hhH * 0.62;
    const wPeakY = -baseOff - hhH * 0.84;

    const p0 = proj(wuA, hhV1, wBotY);
    const p1 = proj(wuA, hhV1, wSpringY);
    const pM = proj(wuM, hhV1, wPeakY);
    const p2 = proj(wuB, hhV1, wSpringY);
    const p3 = proj(wuB, hhV1, wBotY);

    // Carved limestone archivolt surround
    ctx.beginPath();
    ctx.moveTo(p0[0], p0[1]);
    ctx.lineTo(p1[0], p1[1]);
    ctx.quadraticCurveTo(pM[0], pM[1], p2[0], p2[1]);
    ctx.lineTo(p3[0], p3[1]);
    ctx.closePath();
    ctx.fillStyle = winGlowL;
    ctx.fill();
    ctx.strokeStyle = '#334155';
    ctx.lineWidth = Math.max(0.7, 0.9 * z);
    ctx.stroke();

    // Inner bright concourse glow + bronze thermal muntin grid
    ctx.fillStyle = winGlowCore;
    ctx.fillRect((p0[0] + p3[0]) * 0.5 - 1.1 * z, p1[1], 2.2 * z, (p0[1] - p1[1]) * 0.72);
    strokeLine(ctx, [(p0[0] + p3[0]) * 0.5, p0[1]], [pM[0], (p1[1] + pM[1]) * 0.52], '#1e293b', 0.65 * z);
    strokeLine(ctx, p1, p2, '#1e293b', 0.65 * z);

    // Paired limestone pilasters between giant arches
    if (w < 2) {
      const pilU = wuB + spanHHU * 0.035;
      strokeLine(ctx, proj(pilU, hhV1, wBotY), proj(pilU, hhV1, cornY), '#f8fafc', 1.2 * z);
    }
  }

  // Secondary arched windows on shaded SE facade
  const spanHHV = hhV1 - hhV0;
  for (let w = 0; w < 2; w++) {
    const wvA = hhV0 + spanHHV * (0.16 + w * 0.4);
    const wvB = wvA + spanHHV * 0.26;
    const p0 = proj(hhU1, wvA, -baseOff - hhH * 0.24);
    const p1 = proj(hhU1, wvA, -baseOff - hhH * 0.68);
    const p2 = proj(hhU1, wvB, -baseOff - hhH * 0.68);
    const p3 = proj(hhU1, wvB, -baseOff - hhH * 0.24);
    fillQuad(ctx, p1, p2, p3, p0, litWin || nightFactor > 0.18 ? '#f59e0b' : '#1e3a5f', '#1e293b', 0.65 * z);
  }

  // Brass & verdigris bronze entrance marquee canopy over street doors
  const mqU0 = hhU0 + spanHHU * 0.14;
  const mqU1 = hhU1 - spanHHU * 0.14;
  fillQuad(
    ctx,
    proj(mqU0, hhV1, -baseOff - hhH * 0.21),
    proj(mqU1, hhV1, -baseOff - hhH * 0.21),
    proj(mqU1, hhV1 + 0.07 * mh, -baseOff - hhH * 0.18),
    proj(mqU0, hhV1 + 0.07 * mh, -baseOff - hhH * 0.18),
    '#0f766e',
    '#eab308',
    0.85 * z
  );

  // 3) Green Patinated Copper Roof & Ornamental Cresting
  const copInsU = spanHHU * 0.12;
  const copInsV = spanHHV * 0.16;
  const copH = 4.2 * z * hScale;
  drawTaperedPrism(
    ctx,
    proj,
    hhU0 + 0.02,
    hhV0 + 0.02,
    hhU1 - 0.02,
    hhV1 - 0.02,
    hhU0 + copInsU,
    hhV0 + copInsV,
    hhU1 - copInsU,
    hhV1 - copInsV,
    baseOff + hhH,
    copH,
    z,
    '#2dd4bf',
    '#14b8a6',
    '#0f766e'
  );
  if (season === 'Winter') {
    drawSnowRoofOverlay(
      ctx,
      proj,
      hhU0 + copInsU,
      hhV0 + copInsV,
      hhU1 - copInsU,
      hhV1 - copInsV,
      -baseOff - hhH - copH,
      z,
      { eaveRim: true }
    );
  }
  // Verdigris copper cresting spikes & corner gilded finials
  const crL = proj(hhU0 + copInsU, hhV1 - copInsV, -baseOff - hhH - copH);
  const crR = proj(hhU1 - copInsU, hhV1 - copInsV, -baseOff - hhH - copH);
  strokeLine(ctx, [crL[0], crL[1] - 1.1 * z], [crR[0], crR[1] - 1.1 * z], '#5eead4', 0.9 * z);
  for (const pt of [crL, crR]) {
    ctx.fillStyle = '#eab308';
    ctx.beginPath();
    safeArc(ctx, pt[0], pt[1] - 1.5 * z, 0.9 * z, 0, Math.PI * 2);
    ctx.fill();
  }

  // Twin Beaux-Arts corner patina-copper pavilion domes (Plate 4)
  for (const pavU of [hhU0 + spanHHU * 0.10, hhU1 - spanHHU * 0.10]) {
    const [px, py] = proj(pavU, hhV1 - spanHHV * 0.15, -baseOff - hhH - 1.2 * z);
    const domeR = (isMulti ? 3.4 : 2.3) * z;
    ctx.fillStyle = '#386b5c';
    ctx.beginPath();
    safeArc(ctx, px, py, domeR, Math.PI, 0);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#4f8c7a';
    ctx.beginPath();
    safeArc(ctx, px - domeR * 0.18, py - domeR * 0.12, domeR * 0.72, Math.PI, 0);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#eab308';
    ctx.fillRect(px - 0.35 * z, py - domeR - 1.8 * z, 0.7 * z, 1.8 * z);
  }

  // 4) Illuminated Rooftop Station Clock Pediment!
  const clkBaseY = -baseOff - hhH;
  const [clkX, clkY] = proj(cu, hhV1, clkBaseY - 2.4 * z);
  const pedW = Math.max(5.5, spanHHU * 7.5) * z;
  const pedH = 5.4 * z * (isMulti ? 1.15 : 1.0);
  // Sculpted Beaux-Arts stone pediment + gilded eagle wings
  ctx.fillStyle = '#f5efe2';
  ctx.strokeStyle = '#475569';
  ctx.lineWidth = Math.max(0.65, 0.85 * z);
  ctx.beginPath();
  ctx.moveTo(clkX - pedW * 0.55, clkY + 2.2 * z);
  ctx.lineTo(clkX - pedW * 0.45, clkY - pedH * 0.45);
  ctx.lineTo(clkX, clkY - pedH);
  ctx.lineTo(clkX + pedW * 0.45, clkY - pedH * 0.45);
  ctx.lineTo(clkX + pedW * 0.55, clkY + 2.2 * z);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Gilded Mercury/eagle acroteria
  ctx.fillStyle = '#eab308';
  ctx.beginPath();
  safeArc(ctx, clkX, clkY - pedH - 0.8 * z, 1.1 * z, 0, Math.PI * 2);
  ctx.fill();

  // Illuminated circular station clock face & hands
  const clkR = Math.max(1.8, 2.35 * z * (isMulti ? 1.18 : 1.0));
  if (nightFactor > 0.15 || litWin) {
    ctx.fillStyle = 'rgba(254, 240, 138, 0.36)';
    ctx.beginPath();
    safeArc(ctx, clkX, clkY - pedH * 0.28, clkR * 1.55, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.fillStyle = '#fefce8';
  ctx.strokeStyle = '#78350f';
  ctx.lineWidth = Math.max(0.7, 0.9 * z);
  ctx.beginPath();
  safeArc(ctx, clkX, clkY - pedH * 0.28, clkR, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  // Clock hands
  const minAng = timeSec * 0.35;
  const hrAng = timeSec * 0.04 + 1.8;
  const ccy = clkY - pedH * 0.28;
  strokeLine(ctx, [clkX, ccy], [clkX + Math.cos(minAng) * clkR * 0.75, ccy + Math.sin(minAng) * clkR * 0.75], '#0f172a', 0.7 * z);
  strokeLine(ctx, [clkX, ccy], [clkX + Math.cos(hrAng) * clkR * 0.5, ccy + Math.sin(hrAng) * clkR * 0.5], '#0f172a', 0.9 * z);

  // Forecourt yellow taxi & banners on grand lots
  if (isGrand) {
    const [tx, ty] = proj(cu - 0.18 * mw, mh - 0.07, -baseOff);
    ctx.fillStyle = '#facc15';
    ctx.fillRect(tx - 1.9 * z, ty - 1.2 * z, 3.8 * z, 1.6 * z);
    const [bx, by] = proj(hhU0 + 0.04, hhV1 + 0.02, -baseOff);
    drawBannerFlag(ctx, bx, by, 6.8 * z, z, timeSec, civColor, seed);
  }
  if (ac.festivalActive) {
    drawFestivalPlazaOverlay(ctx, proj, mw, mh, z, timeSec, nightFactor, civColor, civAccent, baseOff);
  }
}

// ============================================================================
// 6. STOCK EXCHANGE — Classical Marble & Gilt Financial Temple + Market Ticker
// ============================================================================
function renderStockExchange(ac: ArchLotContext, g: LotGeom): void {
  const { ctx, proj, z, era, archStyle, nightFactor, litWin, timeSec, civColor, civAccent, season, seed } = ac;
  const { mw, mh, cu, minS, hScale, isMulti, isGrand, isMega } = g;

  const pad = 0.05;
  drawIsoLotPrism(ctx, proj, pad, pad, mw - pad, mh - pad, 1.4 * z, z, '#f1f5f9', '#cbd5e1', '#94a3b8', {
    shadow: true,
    nightFactor,
  });
  const baseOff = 1.4 * z;

  if (!isMulti) {
    drawStreetWalkwayOrDrive(ctx, ac.sx, ac.sy, ac.tileW, ac.tileH, z, ac.facing, 'plaza_steps');
  }

  // On multi-tile lots, rear neoclassical trading-tower annex (twin setback towers + skybridge on 3x3..4x4!)
  if (isMulti) {
    const annexH = (20.0 + ac.level * 3.0 + (era >= 4 ? 2.5 : 0)) * z * hScale;
    if (isMega) {
      // Twin stepped financial clearing towers connected by an elevated gilded-bronze skybridge
      for (const [wu0, wu1] of [
        [0.09 * mw, 0.42 * mw],
        [0.58 * mw, 0.91 * mw],
      ] as const) {
        drawIsoLotPrism(ctx, proj, wu0, 0.07 * mh, wu1, 0.39 * mh, annexH, z, '#e2e8f0', '#f1f5f9', '#94a3b8', {
          yBaseOff: baseOff,
          floors: 5 + ac.level,
          winDensity: 3.8,
          litWin,
          nightFactor,
          seed,
          spandrelCol: 'rgba(202, 138, 4, 0.48)',
          parapetDeckCol: '#cbd5e1',
          quoins: true,
          season,
        });
      }
      // Elevated glazed skybridge linking the twin clearing towers
      drawIsoLotPrism(
        ctx,
        proj,
        0.4 * mw,
        0.16 * mh,
        0.6 * mw,
        0.29 * mh,
        3.4 * z,
        z,
        '#eab308',
        litWin ? '#fde68a' : '#38bdf8',
        '#0f172a',
        { yBaseOff: baseOff + annexH * 0.58, shadow: false, trimCol: '#facc15', season }
      );
    } else {
      const axU0 = 0.12 * mw;
      const axU1 = 0.88 * mw;
      const axV0 = 0.08 * mh;
      const axV1 = 0.42 * mh;
      drawIsoLotPrism(ctx, proj, axU0, axV0, axU1, axV1, annexH, z, '#e2e8f0', '#f1f5f9', '#94a3b8', {
        yBaseOff: baseOff,
        floors: 4 + ac.level,
        winDensity: 3.8,
        litWin,
        nightFactor,
        seed: seed + archStyle,
        spandrelCol: 'rgba(202, 138, 4, 0.48)',
        parapetDeckCol: '#cbd5e1',
        quoins: true,
        season,
      });
    }
  }

  // Stepped 3-tier Carrara Marble Podium
  const tU0 = isMulti ? 0.14 * mw : 0.1;
  const tU1 = isMulti ? 0.86 * mw : 0.9;
  const tV0 = isMulti ? 0.34 * mh : 0.12;
  const tV1 = isMulti ? 0.84 * mh : 0.86;
  const stepH = 1.25 * z;
  for (let s = 0; s < 3; s++) {
    const ins = s * 0.025 * minS;
    drawIsoLotPrism(
      ctx,
      proj,
      tU0 + ins,
      tV0 + ins,
      tU1 - ins,
      tV1 - ins,
      stepH,
      z,
      '#ffffff',
      '#f8fafc',
      '#cbd5e1',
      { yBaseOff: baseOff + s * stepH, shadow: false, trimCol: '#eab308' }
    );
  }
  const podTop = baseOff + 3 * stepH;

  // Classical Marble & Gilt Financial Temple Cella (recessed behind front portico)
  const cU0 = tU0 + 0.06 * minS;
  const cU1 = tU1 - 0.06 * minS;
  const cV0 = tV0 + 0.06 * minS;
  const cV1 = tV1 - 0.15 * minS;
  const cellaH = (13.2 + ac.level * 1.8) * z * hScale;

  drawIsoLotPrism(ctx, proj, cU0, cV0, cU1, cV1, cellaH, z, '#f8fafc', '#f1f5f9', '#cbd5e1', {
    yBaseOff: podTop,
    shadow: false,
    floors: 2,
    winDensity: 3.0,
    litWin,
    nightFactor,
    seed: seed + 4,
    dayGlassL: '#334155',
    dayGlassR: '#0f172a',
    trimCol: '#eab308',
  });

  // Dark bronze recessed portico sanctuary wall
  fillQuad(
    ctx,
    proj(cU0 + 0.02, cV1, -podTop - cellaH * 0.85),
    proj(cU1 - 0.02, cV1, -podTop - cellaH * 0.85),
    proj(cU1 - 0.02, cV1, -podTop),
    proj(cU0 + 0.02, cV1, -podTop),
    litWin ? '#451a03' : '#1e293b',
    '#eab308',
    0.7 * z
  );

  // 6-Column Corinthian Portico across the grand front!
  const colV = tV1 - 0.075 * minS;
  const colH = cellaH * 0.88;
  drawClassicalColumnRow(
    ctx,
    proj,
    cU0 + 0.015,
    colV,
    cU1 - 0.015,
    colV,
    6,
    podTop,
    colH,
    Math.max(0.85 * z, 1.05 * z * (isMulti ? 1.25 : 1.0)),
    z,
    '#ffffff',
    '#cbd5e1',
    '#facc15' // Gilded Corinthian capitals!
  );

  // Glowing Emerald / Amber Market Ticker Ribbon wrapping entablature & SE wall!
  const tkY0 = -podTop - colH - 2.3 * z;
  const tkY1 = -podTop - colH - 0.2 * z;
  // Front SW ticker band
  const tkFL0 = proj(cU0 - 0.01, colV + 0.01, tkY0);
  const tkFR0 = proj(cU1 + 0.01, colV + 0.01, tkY0);
  const tkFR1 = proj(cU1 + 0.01, colV + 0.01, tkY1);
  const tkFL1 = proj(cU0 - 0.01, colV + 0.01, tkY1);
  fillQuad(ctx, tkFL0, tkFR0, tkFR1, tkFL1, '#020617', '#eab308', 0.75 * z);

  // Side SE ticker band
  fillQuad(
    ctx,
    proj(cU1 + 0.005, cV1, tkY0),
    proj(cU1 + 0.005, cV0, tkY0),
    proj(cU1 + 0.005, cV0, tkY1),
    proj(cU1 + 0.005, cV1, tkY1),
    '#020617',
    '#ca8a04',
    0.7 * z
  );

  // Scrolling emerald & amber ticker symbols along ribbon
  const ticks = 9;
  for (let i = 0; i < ticks; i++) {
    const f = phase01(i / ticks - timeSec * 0.18);
    if (f > 0.06 && f < 0.92) {
      const tx = tkFL0[0] + (tkFR0[0] - tkFL0[0]) * f;
      const ty = tkFL0[1] + (tkFR0[1] - tkFL0[1]) * f + 0.75 * z;
      ctx.fillStyle = (i + seed) % 3 === 0 ? '#f59e0b' : '#10b981';
      ctx.fillRect(tx - 0.9 * z, ty, 1.8 * z, 0.95 * z);
    }
  }

  // Sculpted Classical Triangular Pediment above entablature
  const pedBaseOff = podTop + cellaH;
  const pedH = (5.0 + ac.level * 0.5) * z * hScale;
  const pRidge0 = proj((cU0 + cU1) * 0.5, cV0, -pedBaseOff - pedH);
  const pRidge1 = proj((cU0 + cU1) * 0.5, colV + 0.02, -pedBaseOff - pedH);
  const pEaveL = proj(cU0 - 0.02, colV + 0.02, -pedBaseOff);
  const pEaveR = proj(cU1 + 0.02, colV + 0.02, -pedBaseOff);
  const pBackR = proj(cU1 + 0.02, cV0, -pedBaseOff);
  const pBackL = proj(cU0 - 0.02, cV0, -pedBaseOff);

  // Roof slopes
  fillQuad(ctx, pBackL, pRidge0, pRidge1, pEaveL, '#f8fafc', '#94a3b8', 0.7 * z);
  fillQuad(ctx, pRidge0, pBackR, pEaveR, pRidge1, '#cbd5e1', '#64748b', 0.7 * z);

  // Sculpted front triangular tympanum with gilded bas-relief figures
  fillPoly(ctx, [pEaveL, pRidge1, pEaveR], '#e2e8f0', '#eab308', 1.0 * z);
  const tymCx = (pEaveL[0] + pEaveR[0] + pRidge1[0]) / 3;
  const tymCy = (pEaveL[1] + pEaveR[1] + pRidge1[1]) / 3;
  ctx.fillStyle = '#eab308';
  ctx.beginPath();
  safeArc(ctx, tymCx, tymCy, Math.max(1.0, 1.6 * z), 0, Math.PI * 2);
  ctx.fill();
  ctx.fillRect(tymCx - 3.2 * z, tymCy + 0.1 * z, 6.4 * z, 1.0 * z);

  // Green-and-Gold Stepped Roof Cupola!
  const cupMidV = (cV0 + colV) * 0.5;
  const cupR = Math.min(0.14 * minS, (cU1 - cU0) * 0.2);
  const cupBase = pedBaseOff + pedH * 0.82;
  drawIsoLotPrism(
    ctx,
    proj,
    cu - cupR,
    cupMidV - cupR,
    cu + cupR,
    cupMidV + cupR,
    2.4 * z * hScale,
    z,
    '#eab308',
    '#f8fafc',
    '#cbd5e1',
    { yBaseOff: cupBase, shadow: false, trimCol: '#eab308' }
  );
  const [dcx, dcy] = proj(cu, cupMidV, -cupBase - 2.4 * z * hScale);
  drawIsoDome(
    ctx,
    dcx,
    dcy - 2.2 * z,
    7.6 * z * (isMulti ? 1.2 : 1.0),
    4.4 * z * (isMulti ? 1.2 : 1.0),
    0,
    3.6 * z * (isMulti ? 1.2 : 1.0),
    '#14b8a6', // Verdigris patinated emerald green!
    '#0f766e',
    '#facc15', // Gilded solar spire finial!
    season === 'Winter'
  );

  // Forecourt gilded Charging Bull sculpture & banners on multi-tile lots
  if (isGrand) {
    const [bx, by] = proj(cu + 0.24 * mw, mh - 0.1, -baseOff);
    ctx.fillStyle = '#334155';
    ctx.fillRect(bx - 2.2 * z, by - 1.1 * z, 4.4 * z, 1.2 * z);
    ctx.fillStyle = '#eab308';
    ctx.beginPath();
    safeEllipse(ctx, bx, by - 2.1 * z, 2.0 * z, 1.1 * z, -0.15, 0, Math.PI * 2);
    ctx.fill();
    const [fx, fy] = proj(tU0, mh - 0.09, -baseOff);
    drawBannerFlag(ctx, fx, fy, 7.0 * z, z, timeSec, civColor, seed);
  }
  if (ac.festivalActive) {
    drawFestivalPlazaOverlay(ctx, proj, mw, mh, z, timeSec, nightFactor, civColor, civAccent, baseOff);
  }
}

// ============================================================================
// 7. SPACEPORT — Orbital Launch Complex, Gantry, Rocket, Cryo-Vapor & Radar
// ============================================================================
function renderSpaceport(ac: ArchLotContext, g: LotGeom): void {
  const { ctx, proj, z, nightFactor, litWin, timeSec, civColor } = ac;
  const { mw, mh, minS, hScale, isMulti } = g;

  // Blast-resistant concrete & slate launch apron
  const pad = 0.04;
  drawIsoLotPrism(ctx, proj, pad, pad, mw - pad, mh - pad, 1.5 * z, z, '#cbd5e1', '#94a3b8', '#64748b', {
    shadow: true,
    nightFactor,
  });
  const baseOff = 1.5 * z;

  if (!isMulti) {
    drawStreetWalkwayOrDrive(ctx, ac.sx, ac.sy, ac.tileW, ac.tileH, z, ac.facing, 'driveway');
  }

  // Hangar (back-left) & Launch Pad (front-right) layout
  const vabU0 = 0.08 * mw;
  const vabU1 = 0.48 * mw;
  const vabV0 = 0.08 * mh;
  const vabV1 = 0.56 * mh;
  const padCU = 0.68 * mw;
  const padCV = 0.62 * mh;
  const padR = 0.24 * minS;

  // Twin parallel crawlerway tracks from VAB hangar to launch pad
  for (const off of [-0.045 * minS, 0.045 * minS]) {
    strokeLine(
      ctx,
      proj((vabU0 + vabU1) * 0.5 + off, vabV1, -baseOff - 0.1 * z),
      proj(padCU + off, padCV, -baseOff - 0.1 * z),
      '#475569',
      1.6 * z
    );
  }

  // 1) White/Slate Vehicle Assembly Hangar (VAB)
  const vabH = (15.0 + ac.level * 2.0) * z * hScale;
  drawIsoLotPrism(ctx, proj, vabU0, vabV0, vabU1, vabV1, vabH, z, '#f8fafc', '#f1f5f9', '#94a3b8', {
    yBaseOff: baseOff,
    shadow: false,
    parapetDeckCol: '#cbd5e1',
    spandrelCol: 'rgba(100, 116, 139, 0.35)',
    floors: 3,
    winDensity: 2.2,
    litWin,
    nightFactor,
    season: ac.season,
  });

  // Tall slate-navy high-bay vertical rocket hangar doors + civColor agency stripe
  const dU0 = vabU0 + (vabU1 - vabU0) * 0.25;
  const dU1 = vabU0 + (vabU1 - vabU0) * 0.75;
  fillQuad(
    ctx,
    proj(dU0, vabV1, -baseOff - vabH * 0.86),
    proj(dU1, vabV1, -baseOff - vabH * 0.86),
    proj(dU1, vabV1, -baseOff),
    proj(dU0, vabV1, -baseOff),
    '#0f172a',
    '#64748b',
    0.7 * z
  );
  fillQuad(
    ctx,
    proj(vabU0 + 0.02, vabV1, -baseOff - vabH * 0.93),
    proj(vabU1 - 0.02, vabV1, -baseOff - vabH * 0.93),
    proj(vabU1 - 0.02, vabV1, -baseOff - vabH * 0.88),
    proj(vabU0 + 0.02, vabV1, -baseOff - vabH * 0.88),
    civColor
  );

  // 2) Rotating Telemetry Radar Dish (on tracking annex / back-east pad) + Cryo Silos on multi-tile complexes
  if (isMulti) {
    for (let s = 0; s < 2; s++) {
      const [sx, sy] = proj(0.18 * mw + s * 0.14 * minS, 0.78 * mh, -baseOff);
      drawIsoCylinder(
        ctx,
        sx,
        sy,
        Math.max(1.6, 2.5 * z * (g.isMega ? 1.35 : 1.0)),
        Math.max(0.85, 1.25 * z * (g.isMega ? 1.35 : 1.0)),
        6.2 * z * hScale,
        '#ffffff',
        '#f8fafc',
        '#94a3b8'
      );
    }
    if (g.isMega) {
      // Service crane jib beside assembly hangar on 3x3..4x4 orbital complexes
      const [crX, crY] = proj(0.46 * mw, 0.78 * mh, -baseOff);
      strokeLine(ctx, [crX, crY], [crX, crY - 11.5 * z], '#f59e0b', 1.3 * z);
      strokeLine(ctx, [crX, crY - 11.5 * z], [crX + 6.5 * z, crY - 13.8 * z], '#fbbf24', 1.1 * z);
    }
  }
  const radU = 0.72 * mw;
  const radV = 0.2 * mh;
  const radPedH = 5.4 * z * hScale;
  drawIsoLotPrism(
    ctx,
    proj,
    radU - 0.09 * minS,
    radV - 0.09 * minS,
    radU + 0.09 * minS,
    radV + 0.09 * minS,
    radPedH,
    z,
    '#e2e8f0',
    '#cbd5e1',
    '#64748b',
    { yBaseOff: baseOff, shadow: false }
  );
  const [rx0, ry0] = proj(radU, radV, -baseOff - radPedH);
  const dishTurn = Math.sin(timeSec * 1.5);
  const dishRx = (1.6 + Math.abs(dishTurn) * 2.4) * z * (isMulti ? 1.25 : 1.0);
  const dishRy = 3.6 * z * (isMulti ? 1.25 : 1.0);
  // Pedestal neck
  ctx.fillStyle = '#475569';
  ctx.fillRect(rx0 - 0.65 * z, ry0 - 2.6 * z, 1.3 * z, 2.6 * z);
  // Parabolic white dish
  ctx.fillStyle = '#f8fafc';
  ctx.strokeStyle = '#64748b';
  ctx.lineWidth = Math.max(0.65, 0.85 * z);
  ctx.beginPath();
  safeEllipse(ctx, rx0, ry0 - 4.2 * z, dishRx, dishRy, -0.35, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  // Feedhorn arm + blinking green telemetry tip
  const hornX = rx0 + dishTurn * 2.6 * z;
  const hornY = ry0 - 5.6 * z;
  strokeLine(ctx, [rx0, ry0 - 4.2 * z], [hornX, hornY], '#334155', 0.75 * z);
  ctx.fillStyle = Math.sin(timeSec * 5) > 0 ? '#22c55e' : '#38bdf8';
  ctx.beginPath();
  safeArc(ctx, hornX, hornY, 0.8 * z, 0, Math.PI * 2);
  ctx.fill();

  // 3) Sloped Concrete Flame-Trench Launch Pad
  const padH = 3.8 * z * hScale;
  drawTaperedPrism(
    ctx,
    proj,
    padCU - padR * 1.18,
    padCV - padR * 1.18,
    padCU + padR * 1.18,
    padCV + padR * 1.18,
    padCU - padR * 0.88,
    padCV - padR * 0.88,
    padCU + padR * 0.88,
    padCV + padR * 0.88,
    baseOff,
    padH,
    z,
    '#e2e8f0',
    '#cbd5e1',
    '#64748b'
  );
  // Dark scorched flame trench cutting through pad center
  fillQuad(
    ctx,
    proj(padCU - padR * 0.32, padCV - padR * 0.65, -baseOff - padH - 0.1 * z),
    proj(padCU + padR * 0.32, padCV - padR * 0.65, -baseOff - padH - 0.1 * z),
    proj(padCU + padR * 0.32, padCV + padR * 0.88, -baseOff - padH * 0.35),
    proj(padCU - padR * 0.32, padCV + padR * 0.88, -baseOff - padH * 0.35),
    '#090d16',
    '#f59e0b',
    0.65 * z
  );

  // 4) Red/Orange Steel Umbilical Launch Gantry Tower!
  const ganU = padCU - padR * 0.56;
  const ganV = padCV - padR * 0.24;
  const ganW = 0.085 * minS;
  const rocketH = (26.5 + ac.level * 3.5) * z * hScale;
  const ganH = rocketH * 0.94;
  const [gBLx, gBLy] = proj(ganU - ganW, ganV + ganW, -baseOff - padH);
  const [gBRx, gBRy] = proj(ganU + ganW, ganV + ganW, -baseOff - padH);
  const [gRRx, gRRy] = proj(ganU + ganW, ganV - ganW, -baseOff - padH);

  // Steel lattice columns
  ctx.strokeStyle = '#ea580c';
  ctx.lineWidth = Math.max(0.95, 1.3 * z);
  ctx.beginPath();
  ctx.moveTo(gBLx, gBLy);
  ctx.lineTo(gBLx, gBLy - ganH);
  ctx.moveTo(gBRx, gBRy);
  ctx.lineTo(gBRx, gBRy - ganH);
  ctx.stroke();

  ctx.strokeStyle = '#b91c1c';
  ctx.beginPath();
  ctx.moveTo(gRRx, gRRy);
  ctx.lineTo(gRRx, gRRy - ganH);
  ctx.stroke();

  // X-braced red/orange truss bays & horizontal umbilical swing arms
  const [rkX, rkBaseY] = proj(padCU + padR * 0.12, padCV + padR * 0.08, -baseOff - padH);
  const trussLevels = 6;
  ctx.lineWidth = Math.max(0.6, 0.8 * z);
  for (let lv = 0; lv < trussLevels; lv++) {
    const y0 = gBRy - (lv / trussLevels) * ganH;
    const y1 = gBRy - ((lv + 1) / trussLevels) * ganH;
    ctx.strokeStyle = '#fb923c';
    ctx.beginPath();
    ctx.moveTo(gBLx, y1);
    ctx.lineTo(gBRx, y1);
    ctx.moveTo(gBLx, y0);
    ctx.lineTo(gBRx, y1);
    ctx.moveTo(gBRx, y0);
    ctx.lineTo(gBLx, y1);
    ctx.stroke();

    ctx.strokeStyle = '#dc2626';
    ctx.beginPath();
    ctx.moveTo(gBRx, y1);
    ctx.lineTo(gRRx, y1 - (gBRy - gRRy));
    ctx.moveTo(gBRx, y0);
    ctx.lineTo(gRRx, y1 - (gBRy - gRRy));
    ctx.stroke();

    // Umbilical swing arms reaching to rocket hull
    if (lv === 1 || lv === 3 || lv === 4) {
      strokeLine(ctx, [gBRx, y1], [rkX, rkBaseY - ((lv + 1) / trussLevels) * ganH], '#f97316', 1.15 * z);
    }
  }

  // 5) Sleek White Multi-Stage Orbital Rocket standing on pad!
  const coreR = Math.max(1.65, 2.35 * z * (isMulti ? 1.25 : 1.0));
  const boostR = Math.max(1.05, coreR * 0.52);
  const boostH = rocketH * 0.48;

  // Engine bells at base
  ctx.fillStyle = '#334155';
  ctx.fillRect(rkX - coreR * 0.9, rkBaseY - 2.0 * z, coreR * 1.8, 2.0 * z);

  // Left strap-on booster
  drawIsoCylinder(ctx, rkX - coreR * 1.18, rkBaseY - 1.2 * z, boostR, boostR * 0.5, boostH, '#ffffff', '#f8fafc', '#cbd5e1');
  ctx.fillStyle = '#f8fafc';
  ctx.beginPath();
  ctx.moveTo(rkX - coreR * 1.18 - boostR, rkBaseY - 1.2 * z - boostH);
  ctx.lineTo(rkX - coreR * 1.18, rkBaseY - 1.2 * z - boostH - 2.6 * z);
  ctx.lineTo(rkX - coreR * 1.18 + boostR, rkBaseY - 1.2 * z - boostH);
  ctx.closePath();
  ctx.fill();

  // Main multi-stage core body (Stage 1 + black interstage + Stage 2)
  const stageBodyH = rocketH * 0.76;
  drawIsoCylinder(ctx, rkX, rkBaseY - 1.6 * z, coreR, coreR * 0.5, stageBodyH, '#ffffff', '#ffffff', '#cbd5e1');

  // Black aerospace roll-pattern interstage rings & civColor insignia
  ctx.fillStyle = '#0f172a';
  ctx.fillRect(rkX - coreR, rkBaseY - 1.6 * z - stageBodyH * 0.54, coreR * 2, 1.8 * z);
  ctx.fillRect(rkX - coreR, rkBaseY - 1.6 * z - stageBodyH * 0.86, coreR * 2, 1.2 * z);
  ctx.fillStyle = civColor;
  ctx.fillRect(rkX - coreR * 0.32, rkBaseY - 1.6 * z - stageBodyH * 0.45, coreR * 0.64, stageBodyH * 0.25);

  // Right strap-on booster
  drawIsoCylinder(ctx, rkX + coreR * 1.18, rkBaseY - 1.2 * z, boostR, boostR * 0.5, boostH, '#f8fafc', '#e2e8f0', '#94a3b8');
  ctx.fillStyle = '#e2e8f0';
  ctx.beginPath();
  ctx.moveTo(rkX + coreR * 1.18 - boostR, rkBaseY - 1.2 * z - boostH);
  ctx.lineTo(rkX + coreR * 1.18, rkBaseY - 1.2 * z - boostH - 2.6 * z);
  ctx.lineTo(rkX + coreR * 1.18 + boostR, rkBaseY - 1.2 * z - boostH);
  ctx.closePath();
  ctx.fill();

  // Sleek pointed payload fairing nosecone + escape tower needle
  const fairBaseY = rkBaseY - 1.6 * z - stageBodyH;
  const noseTopY = rkBaseY - rocketH;
  ctx.beginPath();
  ctx.moveTo(rkX - coreR * 1.06, fairBaseY);
  ctx.quadraticCurveTo(rkX - coreR * 0.9, (fairBaseY + noseTopY) * 0.5, rkX, noseTopY);
  ctx.lineTo(rkX, fairBaseY);
  ctx.closePath();
  ctx.fillStyle = '#ffffff';
  ctx.fill();

  ctx.beginPath();
  ctx.moveTo(rkX + coreR * 1.06, fairBaseY);
  ctx.quadraticCurveTo(rkX + coreR * 0.9, (fairBaseY + noseTopY) * 0.5, rkX, noseTopY);
  ctx.lineTo(rkX, fairBaseY);
  ctx.closePath();
  ctx.fillStyle = '#cbd5e1';
  ctx.fill();
  strokeLine(ctx, [rkX, noseTopY], [rkX, noseTopY - 2.6 * z], '#f8fafc', 0.85 * z);

  // 6) Animated Venting Cryo-Vapor & Pulsing Strobe Beacons!
  for (let i = 0; i < 4; i++) {
    const vp = phase01(timeSec * 0.72 + i * 0.25);
    const vAlpha = clamp(0.56 * (1 - vp), 0, 0.65);
    const vx = rkX + coreR * 0.8 + vp * 6.5 * z;
    const vy = rkBaseY - rocketH * (0.34 + (i % 2) * 0.24) - vp * 2.4 * z;
    ctx.fillStyle = `rgba(240, 249, 255, ${vAlpha.toFixed(2)})`;
    ctx.beginPath();
    safeArc(ctx, vx, vy, (1.0 + vp * 2.1) * z, 0, Math.PI * 2);
    ctx.fill();
  }

  // Pulsing gantry lightning mast beacon & pad perimeter beacons
  const strobe = 0.5 + 0.5 * Math.sin(timeSec * 7.2);
  const gTopX = (gBLx + gBRx) * 0.5;
  const gTopY = gBLy - ganH - 2.4 * z;
  strokeLine(ctx, [(gBLx + gBRx) * 0.5, gBLy - ganH], [gTopX, gTopY], '#cbd5e1', 0.85 * z);
  ctx.fillStyle = `rgba(244, 63, 94, ${(0.35 + strobe * 0.65).toFixed(2)})`;
  ctx.beginPath();
  safeArc(ctx, gTopX, gTopY, (1.1 + strobe * 0.9) * z, 0, Math.PI * 2);
  ctx.fill();

  for (const [pu, pv] of [
    [padCU - padR * 0.9, padCV + padR * 0.9],
    [padCU + padR * 0.9, padCV + padR * 0.9],
    [padCU + padR * 0.9, padCV - padR * 0.9],
  ] as const) {
    const [bx, by] = proj(pu, pv, -baseOff - padH);
    ctx.fillStyle = strobe > 0.5 ? '#fbbf24' : '#ef4444';
    ctx.beginPath();
    safeArc(ctx, bx, by - 0.7 * z, 0.85 * z, 0, Math.PI * 2);
    ctx.fill();
  }
}

// ============================================================================
// 8. WONDER — Monumental Stepped Golden Ziggurat / Pantheon Sanctuary
// ============================================================================
function renderWonder(ac: ArchLotContext, g: LotGeom): void {
  const { ctx, proj, z, nightFactor, timeSec, season, seed } = ac;
  const { mw, mh, cu, cv, minS, hScale, isMulti, isGrand } = g;

  // Ceremonial sandstone & lapis sanctuary plaza
  const pad = 0.04;
  drawIsoLotPrism(ctx, proj, pad, pad, mw - pad, mh - pad, 1.6 * z, z, '#fef3c7', '#e6c27a', '#b08338', {
    shadow: true,
    nightFactor,
    trimCol: '#1d4ed8',
  });
  const baseOff = 1.6 * z;

  if (!isMulti) {
    drawStreetWalkwayOrDrive(ctx, ac.sx, ac.sy, ac.tileW, ac.tileH, z, ac.facing, 'plaza_steps');
  }

  // 4 Receding Sandstone-and-Lapis Terraces!
  const zR = minS * 0.41;
  const tierH = (4.3 + ac.level * 0.55) * z * hScale;
  let curY = baseOff;

  for (let t = 0; t < 4; t++) {
    const rBot = zR * (1 - t * 0.185);
    const rTop = rBot * 0.91;

    // Sloped golden sandstone ziggurat tier
    drawTaperedPrism(
      ctx,
      proj,
      cu - rBot,
      cv - rBot,
      cu + rBot,
      cv + rBot,
      cu - rTop,
      cv - rTop,
      cu + rTop,
      cv + rTop,
      curY,
      tierH * 0.78,
      z,
      '#fde68a',
      '#f5cf82',
      '#b88232'
    );

    // Royal lapis-lazuli glazed tile frieze & burnished gold parapet band
    drawIsoLotPrism(
      ctx,
      proj,
      cu - rTop,
      cv - rTop,
      cu + rTop,
      cv + rTop,
      tierH * 0.22,
      z,
      '#fef08a',
      '#1d4ed8',
      '#1e3a8a',
      { yBaseOff: curY + tierH * 0.78, shadow: false, trimCol: '#facc15' }
    );

    // Hanging oasis palms/gardens on multi-tile ziggurat terraces
    if (isGrand && t <= 1) {
      const [gx1, gy1] = proj(cu - rTop * 0.82, cv + rTop * 0.82, -curY - tierH);
      const [gx2, gy2] = proj(cu + rTop * 0.82, cv - rTop * 0.82, -curY - tierH);
      drawMiniTree(ctx, gx1, gy1, 1.9 - t * 0.3, z, season === 'Winter' ? 'Summer' : season, seed + t);
      drawMiniTree(ctx, gx2, gy2, 1.9 - t * 0.3, z, season === 'Winter' ? 'Summer' : season, seed + t + 1);
    }

    curY += tierH;
  }

  // Grand Ceremonial Central Staircase climbing straight up all 4 SW faces!
  const stHalfW = zR * 0.21;
  const stVBot = cv + zR * 1.07;
  const stVTop = cv + zR * (1 - 3 * 0.185) * 0.91;
  // Golden sandstone balustrade cheeks
  fillQuad(
    ctx,
    proj(cu - stHalfW, stVTop, -curY),
    proj(cu + stHalfW, stVTop, -curY),
    proj(cu + stHalfW * 1.15, stVBot, -baseOff),
    proj(cu - stHalfW * 1.15, stVBot, -baseOff),
    '#facc15',
    '#92400e',
    0.85 * z
  );
  // Lapis-lazuli & gold ceremonial stair runner
  fillQuad(
    ctx,
    proj(cu - stHalfW * 0.56, stVTop, -curY - 0.2 * z),
    proj(cu + stHalfW * 0.56, stVTop, -curY - 0.2 * z),
    proj(cu + stHalfW * 0.65, stVBot, -baseOff - 0.2 * z),
    proj(cu - stHalfW * 0.65, stVBot, -baseOff - 0.2 * z),
    '#1d4ed8',
    '#fef08a',
    0.7 * z
  );

  // Summit Sanctuary Pavilion on 4th terrace
  const topR = zR * 0.25;
  const sanctH = 4.6 * z * hScale;
  drawIsoLotPrism(
    ctx,
    proj,
    cu - topR,
    cv - topR,
    cu + topR,
    cv + topR,
    sanctH,
    z,
    '#fef08a',
    '#facc15',
    '#ca8a04',
    {
      yBaseOff: curY,
      shadow: false,
      arches: true,
      archFill: '#fef9c3',
      trimCol: '#ffffff',
    }
  );

  // Levitating / Radiant Golden Solar Apex Pyramidion & Sun Halo!
  const bob = Math.sin(timeSec * 2.3) * 1.9 * z;
  const apexBaseY = curY + sanctH + 2.8 * z + bob;
  const [ax, ay] = proj(cu, cv, -apexBaseY - 2.2 * z);

  // Radiant golden solar aura & rays
  const auraR = (6.8 + Math.sin(timeSec * 3.8) * 0.9) * z * (isMulti ? 1.28 : 1.0);
  ctx.fillStyle = `rgba(253, 224, 71, ${(0.24 + nightFactor * 0.22).toFixed(2)})`;
  ctx.beginPath();
  safeArc(ctx, ax, ay, auraR, 0, Math.PI * 2);
  ctx.fill();

  ctx.strokeStyle = 'rgba(254, 240, 138, 0.78)';
  ctx.lineWidth = Math.max(0.65, 0.85 * z);
  for (let r = 0; r < 8; r++) {
    const ang = (r / 8) * Math.PI * 2 + timeSec * 0.55;
    ctx.beginPath();
    ctx.moveTo(ax + Math.cos(ang) * auraR * 0.42, ay + Math.sin(ang) * auraR * 0.42);
    ctx.lineTo(ax + Math.cos(ang) * auraR * 0.95, ay + Math.sin(ang) * auraR * 0.95);
    ctx.stroke();
  }

  // Levitating golden pyramidion crystal
  const pyrR = topR * 0.78;
  const pyrH = 5.4 * z * hScale;
  drawTaperedPrism(
    ctx,
    proj,
    cu - pyrR,
    cv - pyrR,
    cu + pyrR,
    cv + pyrR,
    cu - 0.005,
    cv - 0.005,
    cu + 0.005,
    cv + 0.005,
    apexBaseY,
    pyrH,
    z,
    '#fefce8',
    '#fef08a',
    '#eab308',
    '#ca8a04'
  );

  // Twin Flanking Tapered Obelisks + Sacred Glowing Braziers!
  const obH = (11.5 + ac.level * 1.5) * z * hScale;
  const obW = 0.055 * minS;
  for (const sign of [-1, 1] as const) {
    const ou = cu + sign * zR * 0.56;
    const ov = Math.min(mh - 0.09, cv + zR * 0.92);
    // Tapered sandstone-and-lapis shaft
    drawTaperedPrism(
      ctx,
      proj,
      ou - obW,
      ov - obW,
      ou + obW,
      ov + obW,
      ou - obW * 0.48,
      ov - obW * 0.48,
      ou + obW * 0.48,
      ov + obW * 0.48,
      baseOff,
      obH,
      z,
      '#facc15',
      '#fde68a',
      '#b47b2a'
    );
    // Gold pyramidion tip
    drawTaperedPrism(
      ctx,
      proj,
      ou - obW * 0.5,
      ov - obW * 0.5,
      ou + obW * 0.5,
      ov + obW * 0.5,
      ou - 0.003,
      ov - 0.003,
      ou + 0.003,
      ov + 0.003,
      baseOff + obH,
      2.4 * z,
      z,
      '#fefce8',
      '#facc15',
      '#ca8a04'
    );

    // Flanking sacred brazier
    const [bx, by] = proj(cu + sign * stHalfW * 1.9, Math.min(mh - 0.07, stVBot + 0.02), -baseOff);
    drawGlowingBrazier(ctx, bx, by, z * (isMulti ? 1.05 : 0.85), timeSec, '#f59e0b');
  }
  drawSeasonalPlazaAccents(ctx, proj, mw, mh, baseOff, z, season, seed);
  if (ac.festivalActive) {
    drawFestivalPlazaOverlay(ctx, proj, mw, mh, z, timeSec, nightFactor, ac.civColor, ac.civAccent, baseOff);
  }
}

// ============================================================================
// 9. SHRINE — Sacred Sun Temple (White Marble, Azure/Gold Pediment, Braziers)
// ============================================================================
function renderShrine(ac: ArchLotContext, g: LotGeom): void {
  const { ctx, proj, z, nightFactor, litWin, timeSec, season, seed } = ac;
  const { mw, mh, cu, cv, minS, hScale, isMulti, isGrand } = g;

  // Sacred white marble temenos floor with golden trim
  const pad = 0.05;
  drawIsoLotPrism(ctx, proj, pad, pad, mw - pad, mh - pad, 1.3 * z, z, '#f8fafc', '#e2e8f0', '#94a3b8', {
    shadow: true,
    nightFactor,
    trimCol: '#fbbf24',
  });
  const baseOff = 1.3 * z;

  if (!isMulti) {
    drawStreetWalkwayOrDrive(ctx, ac.sx, ac.sy, ac.tileW, ac.tileH, z, ac.facing, 'plaza_steps');
  }

  // 3-step Pentelic White Marble Stylobate
  const sR = minS * 0.34;
  const tCV = isMulti ? cv - 0.06 * mh : cv - 0.04;
  const stepH = 1.15 * z;
  for (let s = 0; s < 3; s++) {
    const r = sR * (1 - s * 0.07);
    drawIsoLotPrism(
      ctx,
      proj,
      cu - r,
      tCV - r,
      cu + r,
      tCV + r,
      stepH,
      z,
      '#ffffff',
      '#f8fafc',
      '#cbd5e1',
      { yBaseOff: baseOff + s * stepH, shadow: false, trimCol: '#fde68a' }
    );
  }
  const styloTop = baseOff + 3 * stepH;

  // Inner Sanctuary Cella with warm golden solar altar glow
  const cR = sR * 0.62;
  const colH = (9.6 + ac.level * 1.4) * z * hScale;
  drawIsoLotPrism(
    ctx,
    proj,
    cu - cR,
    tCV - cR,
    cu + cR,
    tCV + cR,
    colH,
    z,
    '#fefce8',
    '#fffbeb',
    '#e2e8f0',
    {
      yBaseOff: styloTop,
      shadow: false,
      arches: true,
      archFill: litWin || nightFactor > 0.15 ? '#fbbf24' : '#f59e0b',
      trimCol: '#eab308',
    }
  );

  // Peripteral White Marble Colonnade Pillars on SW & SE portico edges!
  const pR = sR * 0.8;
  const nCols = isMulti ? 5 : 4;
  // Back-right SE colonnade row first, then front-left SW colonnade row
  drawClassicalColumnRow(
    ctx,
    proj,
    cu + pR,
    tCV - pR,
    cu + pR,
    tCV + pR,
    nCols,
    styloTop,
    colH,
    0.85 * z * (isMulti ? 1.2 : 1.0),
    z,
    '#ffffff',
    '#cbd5e1',
    '#facc15'
  );
  drawClassicalColumnRow(
    ctx,
    proj,
    cu - pR,
    tCV + pR,
    cu + pR,
    tCV + pR,
    nCols,
    styloTop,
    colH,
    0.85 * z * (isMulti ? 1.2 : 1.0),
    z,
    '#ffffff',
    '#cbd5e1',
    '#facc15'
  );

  // Classical Marble Architrave & Azure/Gold Sculpted Pediment!
  const archH = 1.6 * z;
  drawIsoLotPrism(
    ctx,
    proj,
    cu - pR * 1.04,
    tCV - pR * 1.04,
    cu + pR * 1.04,
    tCV + pR * 1.04,
    archH,
    z,
    '#ffffff',
    '#fefce8',
    '#cbd5e1',
    { yBaseOff: styloTop + colH, shadow: false, trimCol: '#eab308' }
  );

  const pedBase = styloTop + colH + archH;
  const pedH = (4.2 + ac.level * 0.45) * z * hScale;
  const rBack = proj(cu, tCV - pR * 1.05, -pedBase - pedH);
  const rFront = proj(cu, tCV + pR * 1.05, -pedBase - pedH);
  const eaveL = proj(cu - pR * 1.06, tCV + pR * 1.05, -pedBase);
  const eaveR = proj(cu + pR * 1.06, tCV + pR * 1.05, -pedBase);
  const backL = proj(cu - pR * 1.06, tCV - pR * 1.05, -pedBase);
  const backR = proj(cu + pR * 1.06, tCV - pR * 1.05, -pedBase);

  fillQuad(ctx, backL, rBack, rFront, eaveL, '#ffffff', '#eab308', 0.75 * z);
  fillQuad(ctx, rBack, backR, eaveR, rFront, '#e2e8f0', '#ca8a04', 0.75 * z);

  // Vivid Azure-Blue Tympanum with Gilded Sunburst Relief!
  fillPoly(ctx, [eaveL, rFront, eaveR], '#0284c7', '#facc15', 1.05 * z);
  const sunX = (eaveL[0] + eaveR[0] + rFront[0]) / 3;
  const sunY = (eaveL[1] + eaveR[1] + rFront[1]) / 3;
  ctx.fillStyle = '#fde047';
  ctx.beginPath();
  safeArc(ctx, sunX, sunY, Math.max(0.9, 1.45 * z), 0, Math.PI * 2);
  ctx.fill();

  // Golden Solar Dome Finial crowning the sanctuary roof!
  const [dx, dy] = proj(cu, tCV, -pedBase - pedH * 0.78);
  drawIsoDome(
    ctx,
    dx,
    dy - 2.2 * z,
    7.4 * z * (isMulti ? 1.24 : 1.0),
    4.2 * z * (isMulti ? 1.24 : 1.0),
    0,
    3.6 * z * (isMulti ? 1.24 : 1.0),
    '#facc15',
    '#ca8a04',
    '#fef08a',
    season === 'Winter'
  );

  // Front marble sanctuary steps
  fillQuad(
    ctx,
    proj(cu - sR * 0.34, tCV + sR * 0.88, -styloTop),
    proj(cu + sR * 0.34, tCV + sR * 0.88, -styloTop),
    proj(cu + sR * 0.4, tCV + sR * 1.18, -baseOff),
    proj(cu - sR * 0.4, tCV + sR * 1.18, -baseOff),
    '#ffffff',
    '#cbd5e1',
    0.7 * z
  );

  // Twin Sacred Braziers flanking the temple steps!
  const bV = Math.min(mh - 0.08, tCV + sR * 1.16);
  const [bLx, bLy] = proj(cu - sR * 0.62, bV, -baseOff);
  const [bRx, bRy] = proj(cu + sR * 0.62, bV, -baseOff);
  drawGlowingBrazier(ctx, bLx, bLy, z * (isMulti ? 1.0 : 0.82), timeSec, '#f59e0b');
  drawGlowingBrazier(ctx, bRx, bRy, z * (isMulti ? 1.0 : 0.82), timeSec, '#f59e0b');

  // Sacred reflecting pool & cypress trees on multi-tile sanctuaries
  if (isGrand) {
    const [px, py] = proj(cu, mh - 0.16 * mh, -baseOff - 0.1 * z);
    ctx.fillStyle = nightFactor > 0.2 ? '#38bdf8' : '#0ea5e9';
    ctx.strokeStyle = '#facc15';
    ctx.lineWidth = 0.8 * z;
    ctx.beginPath();
    safeEllipse(ctx, px, py, 5.5 * z, 2.6 * z, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    const [t1x, t1y] = proj(0.14 * mw, 0.18 * mh, -baseOff);
    const [t2x, t2y] = proj(0.86 * mw, 0.18 * mh, -baseOff);
    drawMiniTree(ctx, t1x, t1y, 2.8, z, season, seed * 3 + 1);
    drawMiniTree(ctx, t2x, t2y, 2.8, z, season, seed * 3 + 4);
  }
  drawSeasonalPlazaAccents(ctx, proj, mw, mh, baseOff, z, season, seed);
  if (ac.festivalActive) {
    drawFestivalPlazaOverlay(ctx, proj, mw, mh, z, timeSec, nightFactor, ac.civColor, ac.civAccent, baseOff);
  }
}

// ============================================================================
// 10. AMPHITHEATER — Semicircular Cavea Bowl, Terracotta Stage & Columned Skene
// ============================================================================
function renderAmphitheater(ac: ArchLotContext, g: LotGeom): void {
  const { ctx, proj, z, nightFactor, litWin, timeSec, seed } = ac;
  const { mw, mh, cu, cv, minS, hScale, isMulti } = g;

  // Classical travertine theater piazza base
  const pad = 0.04;
  drawIsoLotPrism(ctx, proj, pad, pad, mw - pad, mh - pad, 1.3 * z, z, '#efe6d5', '#d6c7ae', '#a6967c', {
    shadow: true,
    nightFactor,
  });
  const baseOff = 1.3 * z;

  if (!isMulti) {
    drawStreetWalkwayOrDrive(ctx, ac.sx, ac.sy, ac.tileW, ac.tileH, z, ac.facing, 'plaza_steps');
  }

  // Semicircular cavea centered slightly toward back-north so all 3 concentric stepped arcs
  // and the sunken terracotta orchestra stage face the camera with 0% occlusion!
  const bowlCU = cu - 0.02 * mw;
  const bowlCV = cv - 0.05 * mh;
  const ru = mw * 0.43;
  const rv = mh * 0.41;
  const arcSegs = 14;
  const phiStart = Math.PI * 0.92;
  const phiEnd = Math.PI * 2.08;

  // Outer rear curved limestone retaining wall of cavea
  const outerH = (11.5 + ac.level * 1.6) * z * hScale;
  for (let i = 0; i < arcSegs; i++) {
    const pA = phiStart + ((phiEnd - phiStart) * i) / arcSegs;
    const pB = phiStart + ((phiEnd - phiStart) * (i + 1)) / arcSegs;
    const thA = pA - Math.PI * 0.25;
    const thB = pB - Math.PI * 0.25;
    const b0 = proj(bowlCU + ru * Math.cos(thA), bowlCV + rv * Math.sin(thA), -baseOff);
    const b1 = proj(bowlCU + ru * Math.cos(thB), bowlCV + rv * Math.sin(thB), -baseOff);
    const t0: [number, number] = [b0[0], b0[1] - outerH];
    const t1: [number, number] = [b1[0], b1[1] - outerH];
    fillQuad(ctx, t0, t1, b1, b0, i < arcSegs / 2 ? '#e6d8c0' : '#bfb097', 'rgba(30,41,59,0.4)', 0.65 * z);
  }

  // 3 Concentric Stepped Limestone Cavea Seating Arcs!
  const tierDefs = [
    { rOut: 0.98, rIn: 0.78, hTop: outerH * 0.95, hBot: outerH * 0.66, seatCol: '#f5ebd6', riserCol: '#cbb899' },
    { rOut: 0.78, rIn: 0.58, hTop: outerH * 0.66, hBot: outerH * 0.37, seatCol: '#ede0c8', riserCol: '#bfa988' },
    { rOut: 0.58, rIn: 0.38, hTop: outerH * 0.37, hBot: outerH * 0.1, seatCol: '#e5d4b7', riserCol: '#b09a78' },
  ];

  for (const tier of tierDefs) {
    for (let i = 0; i < arcSegs; i++) {
      const pA = phiStart + ((phiEnd - phiStart) * i) / arcSegs;
      const pB = phiStart + ((phiEnd - phiStart) * (i + 1)) / arcSegs;
      const thA = pA - Math.PI * 0.25;
      const thB = pB - Math.PI * 0.25;

      const uOutA = bowlCU + ru * tier.rOut * Math.cos(thA);
      const vOutA = bowlCV + rv * tier.rOut * Math.sin(thA);
      const uOutB = bowlCU + ru * tier.rOut * Math.cos(thB);
      const vOutB = bowlCV + rv * tier.rOut * Math.sin(thB);

      const uInA = bowlCU + ru * tier.rIn * Math.cos(thA);
      const vInA = bowlCV + rv * tier.rIn * Math.sin(thA);
      const uInB = bowlCU + ru * tier.rIn * Math.cos(thB);
      const vInB = bowlCV + rv * tier.rIn * Math.sin(thB);

      // Vertical stone riser face + horizontal seating bench tread
      fillQuad(
        ctx,
        proj(uOutA, vOutA, -baseOff - tier.hTop),
        proj(uOutB, vOutB, -baseOff - tier.hTop),
        proj(uOutB, vOutB, -baseOff - tier.hBot),
        proj(uOutA, vOutA, -baseOff - tier.hBot),
        tier.riserCol,
        'rgba(51, 65, 85, 0.32)',
        0.55 * z
      );
      fillQuad(
        ctx,
        proj(uOutA, vOutA, -baseOff - tier.hBot),
        proj(uOutB, vOutB, -baseOff - tier.hBot),
        proj(uInB, vInB, -baseOff - tier.hBot),
        proj(uInA, vInA, -baseOff - tier.hBot),
        tier.seatCol,
        'rgba(71, 85, 105, 0.35)',
        0.55 * z
      );
    }
  }

  // Radial stone stairways (klimakes) cutting cleanly down the 3 cavea arcs
  ctx.strokeStyle = '#f8fafc';
  ctx.lineWidth = Math.max(0.65, 0.85 * z);
  for (const frac of [0.2, 0.5, 0.8]) {
    const phi = phiStart + (phiEnd - phiStart) * frac;
    const th = phi - Math.PI * 0.25;
    const pTop = proj(bowlCU + ru * 0.96 * Math.cos(th), bowlCV + rv * 0.96 * Math.sin(th), -baseOff - outerH * 0.95);
    const pBot = proj(bowlCU + ru * 0.38 * Math.cos(th), bowlCV + rv * 0.38 * Math.sin(th), -baseOff - outerH * 0.1);
    strokeLine(ctx, pTop, pBot, '#fffdf7', 0.85 * z);
  }

  // Cavea side cheek walls closing the ends of the semicircle
  for (const phiEndPt of [phiStart, phiEnd]) {
    const th = phiEndPt - Math.PI * 0.25;
    fillQuad(
      ctx,
      proj(bowlCU + ru * Math.cos(th), bowlCV + rv * Math.sin(th), -baseOff - outerH * 0.95),
      proj(bowlCU + ru * 0.38 * Math.cos(th), bowlCV + rv * 0.38 * Math.sin(th), -baseOff - outerH * 0.12),
      proj(bowlCU + ru * 0.38 * Math.cos(th), bowlCV + rv * 0.38 * Math.sin(th), -baseOff),
      proj(bowlCU + ru * Math.cos(th), bowlCV + rv * Math.sin(th), -baseOff),
      phiEndPt === phiStart ? '#ebd9be' : '#b8a588',
      'rgba(15,23,42,0.45)',
      0.7 * z
    );
  }

  // Festive Crimson Velarium Awning Poles & Scalloped Sun-Awnings along upper rim!
  const poleIndices = [1, 4, 7, 10, 13];
  const poleTops: [number, number][] = [];
  for (let idx = 0; idx < poleIndices.length; idx++) {
    const p = phiStart + ((phiEnd - phiStart) * poleIndices[idx]) / arcSegs;
    const th = p - Math.PI * 0.25;
    const [px, py] = proj(bowlCU + ru * 0.96 * Math.cos(th), bowlCV + rv * 0.96 * Math.sin(th), -baseOff - outerH * 0.95);
    drawBannerFlag(ctx, px, py, 5.6 * z, z, timeSec, '#dc2626', seed + idx * 2);
    poleTops.push([px, py - 3.6 * z]);
  }
  // Crimson & gold velarium festoon cord between rim masts
  ctx.strokeStyle = '#dc2626';
  ctx.lineWidth = Math.max(0.85, 1.15 * z);
  for (let i = 0; i < poleTops.length - 1; i++) {
    ctx.beginPath();
    ctx.moveTo(poleTops[i][0], poleTops[i][1]);
    ctx.quadraticCurveTo(
      (poleTops[i][0] + poleTops[i + 1][0]) * 0.5,
      (poleTops[i][1] + poleTops[i + 1][1]) * 0.5 + 1.8 * z,
      poleTops[i + 1][0],
      poleTops[i + 1][1]
    );
    ctx.stroke();
  }

  // Sunken Terracotta Orchestra Stage in the focal center!
  const [ocx, ocy] = proj(bowlCU + 0.02 * mw, bowlCV + 0.04 * mh, -baseOff - 0.3 * z);
  const orx = Math.max(3.5, ru * 0.38 * ac.tileW * 0.55);
  const ory = Math.max(1.8, rv * 0.38 * ac.tileH * 0.55);
  ctx.fillStyle = '#c2410c';
  ctx.strokeStyle = '#fef3c7';
  ctx.lineWidth = Math.max(0.75, 0.95 * z);
  ctx.beginPath();
  safeEllipse(ctx, ocx, ocy, orx, ory, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  // Geometric mosaic rosette at center of terracotta orchestra
  ctx.fillStyle = litWin || nightFactor > 0.2 ? '#fde047' : '#fed7aa';
  ctx.beginPath();
  safeEllipse(ctx, ocx, ocy, orx * 0.42, ory * 0.42, 0, 0, Math.PI * 2);
  ctx.fill();

  // Classical Columned Skene Backdrop Wall & Proscenium Stage along front-SE chord
  // Sized so the sunken terracotta orchestra & all 3 cavea arcs remain 100% visible behind it!
  const skU0 = cu - 0.28 * mw;
  const skU1 = cu + 0.36 * mw;
  const skV0 = cv + 0.2 * mh;
  const skV1 = cv + 0.36 * mh;
  const stageH = 2.0 * z;
  const skColH = (4.2 + ac.level * 0.4) * z * (0.9 + minS * 0.08);

  // Raised terracotta & limestone stage deck
  drawIsoLotPrism(ctx, proj, skU0, skV0, skU1, skV1, stageH, z, '#ea580c', '#e7dac3', '#b8a588', {
    yBaseOff: baseOff,
    shadow: false,
  });

  // Flanking classical columned skene pavilions (left & right versurae) + open central porta regia
  for (const [wU0, wU1] of [
    [skU0, skU0 + (skU1 - skU0) * 0.3],
    [skU1 - (skU1 - skU0) * 0.3, skU1],
  ] as const) {
    drawClassicalColumnRow(
      ctx,
      proj,
      wU0 + 0.02,
      skV1 - 0.02,
      wU1 - 0.02,
      skV1 - 0.02,
      2,
      baseOff + stageH,
      skColH,
      0.8 * z,
      z,
      '#fffdf7',
      '#cbd5e1',
      '#eab308'
    );
    drawIsoLotGable(
      ctx,
      proj,
      wU0,
      skV0,
      wU1,
      skV1,
      1.0 * z,
      1.8 * z,
      z,
      '#f8fafc',
      '#cbd5e1',
      '#efe6d5',
      '#b8a588',
      { yBaseOff: baseOff + stageH + skColH, shadow: false, season: ac.season }
    );
  }
  // Low carved classical lintel beam linking the skene wings
  const lA = proj(skU0 + (skU1 - skU0) * 0.3, skV1 - 0.02, -baseOff - stageH - skColH);
  const lB = proj(skU1 - (skU1 - skU0) * 0.3, skV1 - 0.02, -baseOff - stageH - skColH);
  strokeLine(ctx, lA, lB, '#f8fafc', 1.3 * z);
  drawSeasonalPlazaAccents(ctx, proj, mw, mh, baseOff, z, ac.season, seed);
  if (ac.festivalActive) {
    drawFestivalPlazaOverlay(ctx, proj, mw, mh, z, timeSec, nightFactor, ac.civColor, ac.civAccent, baseOff);
  }
}

// ============================================================================
// 11. MAGE TOWER — Octagonal Indigo/Obsidian Wizard Spire & Floating Mana Crystal
// ============================================================================
function renderMageTower(ac: ArchLotContext, g: LotGeom): void {
  const { ctx, proj, z, nightFactor, timeSec, season, seed } = ac;
  const { mw, mh, cu, cv, minS, hScale, isMulti, isGrand } = g;
  const isWinter = season === 'Winter';

  // Dark obsidian ritual courtyard base
  const pad = 0.05;
  drawIsoLotPrism(ctx, proj, pad, pad, mw - pad, mh - pad, 1.5 * z, z, '#1e1b4b', '#312e81', '#0f172a', {
    shadow: true,
    nightFactor,
    trimCol: '#6366f1',
  });
  const baseOff = 1.5 * z;

  if (!isMulti) {
    drawStreetWalkwayOrDrive(ctx, ac.sx, ac.sy, ac.tileW, ac.tileH, z, ac.facing, 'plaza_steps');
  }

  // Glowing arcane ritual circle inscribed in courtyard around spire
  const [rcx, rcy] = proj(cu, cv, -baseOff - 0.15 * z);
  const runePulse = 0.72 + 0.28 * Math.sin(timeSec * 2.8);
  ctx.strokeStyle = `rgba(34, 211, 238, ${(0.55 * runePulse).toFixed(2)})`;
  ctx.lineWidth = Math.max(0.75, 0.95 * z);
  ctx.beginPath();
  safeEllipse(ctx, rcx, rcy, minS * 16.5 * z, minS * 8.2 * z, 0, 0, Math.PI * 2);
  ctx.stroke();

  ctx.strokeStyle = `rgba(192, 132, 252, ${(0.5 * runePulse).toFixed(2)})`;
  ctx.beginPath();
  safeEllipse(ctx, rcx, rcy, minS * 12.5 * z, minS * 6.2 * z, 0, 0, Math.PI * 2);
  ctx.stroke();

  const spireR = minS * 0.25;
  const lowerH = (12.5 + ac.level * 1.8) * z * hScale;
  const upperH = (13.0 + ac.level * 2.0) * z * hScale;

  // Helper for swept gothic/arcane buttress fins
  const drawButtressFin = (angPhi: number, shade: string) => {
    const th = angPhi - Math.PI * 0.25;
    const ct = Math.cos(th);
    const st = Math.sin(th);
    const pInBot = proj(cu + spireR * 0.92 * ct, cv + spireR * 0.92 * st, -baseOff);
    const pOutBot = proj(cu + spireR * 1.65 * ct, cv + spireR * 1.65 * st, -baseOff);
    const pInTop = proj(cu + spireR * 0.78 * ct, cv + spireR * 0.78 * st, -baseOff - lowerH * 1.08);
    fillPoly(ctx, [pInTop, pOutBot, pInBot], shade, '#22d3ee', 0.65 * z);
    if (isWinter) {
      strokeLine(ctx, pInTop, pOutBot, 'rgba(248, 250, 252, 0.85)', Math.max(0.7, 0.95 * z));
    }
  };

  // Back buttress fins first
  drawButtressFin(Math.PI * 1.18, '#1e1b4b');
  drawButtressFin(Math.PI * 1.82, '#0f172a');

  // Lower Octagonal Indigo/Obsidian Sanctum Shaft
  const indigoPal: [string, string, string, string] = ['#4338ca', '#312e81', '#1e1b4b', '#0f172a'];
  const lowFrust = drawNgonFrustum(
    ctx,
    proj,
    cu,
    cv,
    spireR,
    spireR,
    spireR * 0.8,
    spireR * 0.8,
    baseOff,
    lowerH,
    8,
    z,
    '#4f46e5',
    indigoPal,
    '#6366f1'
  );

  // Upper Tapered Obsidian-Amethyst Wizard Spire
  const upperPal: [string, string, string, string] = ['#4f46e5', '#3730a3', '#2e1065', '#090d16'];
  const upFrust = drawNgonFrustum(
    ctx,
    proj,
    cu,
    cv,
    spireR * 0.84,
    spireR * 0.84,
    spireR * 0.56,
    spireR * 0.56,
    baseOff + lowerH,
    upperH,
    8,
    z,
    '#1e1b4b',
    upperPal,
    '#818cf8'
  );

  // Front Swept Buttress Fins with glowing cyan rune trim!
  drawButtressFin(Math.PI * 0.82, '#3730a3');
  drawButtressFin(Math.PI * 0.5, '#312e81');
  drawButtressFin(Math.PI * 0.18, '#1e1b4b');

  // Winter snow dusting on spire crown plateau
  if (isWinter) {
    fillPoly(ctx, upFrust.tPts, 'rgba(241, 245, 249, 0.86)', '#cbd5e1', 0.65 * z);
  }

  // Glowing Cyan & Violet Rune Windows on visible octagonal faces!
  for (const [frust, isUpper] of [
    [lowFrust, false],
    [upFrust, true],
  ] as const) {
    for (let i = 0; i < 8; i++) {
      const nxt = (i + 1) % 8;
      if (frust.bPts[nxt][0] < frust.bPts[i][0]) {
        const bx = (frust.bPts[i][0] + frust.bPts[nxt][0]) * 0.5;
        const by = (frust.bPts[i][1] + frust.bPts[nxt][1]) * 0.5;
        const tx = (frust.tPts[i][0] + frust.tPts[nxt][0]) * 0.5;
        const ty = (frust.tPts[i][1] + frust.tPts[nxt][1]) * 0.5;
        const wx = (bx + tx) * 0.5;
        const wy = (by + ty) * 0.5;
        const runeCol = (i + (isUpper ? 1 : 0)) % 2 === 0 ? '#22d3ee' : '#c084fc';

        // Outer arcane bloom
        ctx.fillStyle = isUpper ? 'rgba(34, 211, 238, 0.25)' : 'rgba(192, 132, 252, 0.25)';
        ctx.beginPath();
        safeEllipse(ctx, wx, wy, 2.0 * z, 3.4 * z, 0, 0, Math.PI * 2);
        ctx.fill();

        // Pointed lancet rune window + vertical rune bar
        ctx.fillStyle = runeCol;
        ctx.beginPath();
        ctx.moveTo(wx - 0.85 * z, wy + 2.2 * z);
        ctx.lineTo(wx - 0.85 * z, wy - 1.2 * z);
        ctx.lineTo(wx, wy - 2.6 * z);
        ctx.lineTo(wx + 0.85 * z, wy - 1.2 * z);
        ctx.lineTo(wx + 0.85 * z, wy + 2.2 * z);
        ctx.closePath();
        ctx.fill();
      }
    }
  }

  // Crown obsidian prongs cradling the floating crystal
  const crownBase = baseOff + lowerH + upperH;
  for (const ang of [0.15, 0.5, 0.85, 1.5]) {
    const th = ang * Math.PI - Math.PI * 0.25;
    const pB = proj(cu + spireR * 0.56 * Math.cos(th), cv + spireR * 0.56 * Math.sin(th), -crownBase);
    const pT = proj(cu + spireR * 0.68 * Math.cos(th), cv + spireR * 0.68 * Math.sin(th), -crownBase - 4.5 * z);
    strokeLine(ctx, pB, pT, '#818cf8', 1.35 * z);
  }

  // Crystalline Floating Mana Spire (`Math.sin(timeSec * 2.5)` bobbing crystal!) + Orbiting Arcane Ring!
  const bob = Math.sin(timeSec * 2.5) * 2.2 * z;
  const [cx, cy] = proj(cu, cv, -crownBase - 7.8 * z - bob);
  const ringRx = Math.max(4.5, 7.6 * z * (isMulti ? 1.25 : 1.0));
  const ringRy = Math.max(2.0, 3.2 * z * (isMulti ? 1.25 : 1.0));

  // Back half of orbiting arcane energy ring (drawn BEHIND crystal!)
  ctx.strokeStyle = 'rgba(192, 132, 252, 0.78)';
  ctx.lineWidth = Math.max(0.9, 1.2 * z);
  ctx.beginPath();
  safeEllipse(ctx, cx, cy + 0.8 * z, ringRx, ringRy, -0.18, Math.PI, Math.PI * 2);
  ctx.stroke();

  // Faceted floating cyan/violet mana crystal
  const crW = 3.1 * z * (isMulti ? 1.22 : 1.0);
  const crH = 6.6 * z * (isMulti ? 1.22 : 1.0);
  // Aura glow
  ctx.fillStyle = 'rgba(34, 211, 238, 0.28)';
  ctx.beginPath();
  safeArc(ctx, cx, cy, crH * 0.9, 0, Math.PI * 2);
  ctx.fill();

  // Left sunlit cyan facet + right mystic violet facet
  fillPoly(ctx, [[cx, cy - crH], [cx - crW, cy], [cx, cy + crH * 0.78]], '#67e8f9', '#ecfeff', 0.65 * z);
  fillPoly(ctx, [[cx, cy - crH], [cx, cy + crH * 0.78], [cx + crW, cy]], '#a855f7', '#e9d5ff', 0.65 * z);
  // Inner white-cyan core gleam
  fillPoly(ctx, [[cx, cy - crH * 0.55], [cx - crW * 0.38, cy], [cx, cy + crH * 0.4], [cx + crW * 0.38, cy]], '#ecfeff');

  // Front half of orbiting arcane energy ring + orbiting rune motes (drawn IN FRONT of crystal!)
  ctx.strokeStyle = 'rgba(34, 211, 238, 0.92)';
  ctx.lineWidth = Math.max(1.0, 1.35 * z);
  ctx.beginPath();
  safeEllipse(ctx, cx, cy + 0.8 * z, ringRx, ringRy, -0.18, 0, Math.PI);
  ctx.stroke();

  for (let m = 0; m < 3; m++) {
    const ang = timeSec * 2.4 + (m * Math.PI * 2) / 3;
    const mx = cx + Math.cos(ang) * ringRx;
    const my = cy + 0.8 * z + Math.sin(ang) * ringRy;
    ctx.fillStyle = m % 2 === 0 ? '#67e8f9' : '#e879f9';
    ctx.beginPath();
    safeArc(ctx, mx, my, 1.15 * z, 0, Math.PI * 2);
    ctx.fill();
  }

  // Satellite mana crystal obelisks on grand arcane lots
  if (isGrand) {
    for (const [su, sv] of [
      [0.18 * mw, 0.82 * mh],
      [0.82 * mw, 0.82 * mh],
      [0.82 * mw, 0.18 * mh],
    ] as const) {
      const [px, py] = proj(su, sv, -baseOff);
      fillPoly(ctx, [[px, py - 5.5 * z], [px - 1.6 * z, py - 1.5 * z], [px, py], [px + 1.6 * z, py - 1.5 * z]], '#22d3ee', '#c084fc', 0.6 * z);
      strokeLine(ctx, [px, py - 4.5 * z], [rcx, rcy - lowerH * 0.45], 'rgba(56, 189, 248, 0.35)', 0.7 * z);
    }
  }

  drawSeasonalPlazaAccents(ctx, proj, mw, mh, baseOff, z, season, seed);
}

// ============================================================================
// 12. FORGE — Soot-Darkened Basalt & Iron War Forge, Blast Hearth & Molten Trough
// ============================================================================
function renderForge(ac: ArchLotContext, g: LotGeom): void {
  const { ctx, proj, z, nightFactor, timeSec, civColor, civAccent, seed, smokeStrength } = ac;
  const { mw, mh, minS, hScale, isMulti } = g;

  // Soot-darkened volcanic basalt flagstone yard
  const pad = 0.04;
  drawIsoLotPrism(ctx, proj, pad, pad, mw - pad, mh - pad, 1.5 * z, z, '#27272a', '#3f3f46', '#18181b', {
    shadow: true,
    nightFactor,
    trimCol: '#52525b',
  });
  const baseOff = 1.5 * z;

  if (!isMulti) {
    drawStreetWalkwayOrDrive(ctx, ac.sx, ac.sy, ac.tileW, ac.tileH, z, ac.facing, 'driveway');
  }

  // 1) Heavy Iron-Banded Square Furnace Chimney (back-right corner of armory)
  const chU0 = 0.56 * mw;
  const chU1 = 0.84 * mw;
  const chV0 = 0.08 * mh;
  const chV1 = 0.36 * mh;
  const stackH = (21.0 + ac.level * 2.8) * z * hScale;

  drawTaperedPrism(
    ctx,
    proj,
    chU0,
    chV0,
    chU1,
    chV1,
    chU0 + 0.04 * mw,
    chV0 + 0.04 * mh,
    chU1 - 0.04 * mw,
    chV1 - 0.04 * mh,
    baseOff,
    stackH,
    z,
    '#451a03',
    '#3f3f46',
    '#18181b',
    '#090d16'
  );
  // Heavy riveted iron bands clamping the square furnace chimney
  for (const bf of [0.28, 0.56, 0.84]) {
    const fy = -baseOff - stackH * bf;
    const ins = 0.04 * bf;
    strokeLine(
      ctx,
      proj(chU0 + ins * mw, chV1 - ins * mh, fy),
      proj(chU1 - ins * mw, chV1 - ins * mh, fy),
      '#71717a',
      1.35 * z
    );
    strokeLine(
      ctx,
      proj(chU1 - ins * mw, chV1 - ins * mh, fy),
      proj(chU1 - ins * mw, chV0 + ins * mh, fy),
      '#27272a',
      1.35 * z
    );
  }
  // Furnace stack ember glow + thick foundry smoke
  const [stX, stY] = proj((chU0 + chU1) * 0.5, (chV0 + chV1) * 0.5, -baseOff - stackH);
  ctx.fillStyle = 'rgba(249, 115, 22, 0.72)';
  ctx.beginPath();
  safeEllipse(ctx, stX, stY, 2.2 * z, 1.1 * z, 0, 0, Math.PI * 2);
  ctx.fill();
  drawChimneySmoke(ctx, stX, stY - 0.8 * z, z, timeSec, seed, Math.max(0.95, smokeStrength));

  // 2) Soot-Darkened Basalt & Riveted Iron Military Armory Hall
  const fU0 = 0.08 * mw;
  const fU1 = 0.78 * mw;
  const fV0 = 0.1 * mh;
  const fV1 = 0.58 * mh;
  const fWallH = (11.5 + ac.level * 1.6) * z * hScale;
  const fRoofH = (4.2 + ac.level * 0.5) * z * hScale;

  drawIsoLotGable(
    ctx,
    proj,
    fU0,
    fV0,
    fU1,
    fV1,
    fWallH,
    fRoofH,
    z,
    '#3f3f46',
    '#18181b',
    '#38383e',
    '#1f1f23',
    {
      yBaseOff: baseOff,
      shadow: false,
      spandrelCol: '#52525b',
      floors: 1,
      litWin: true,
      nightFactor: Math.max(0.5, nightFactor),
    }
  );

  // Iron buttress straps along basalt wall
  for (const uf of [0.18, 0.82]) {
    const bu = fU0 + (fU1 - fU0) * uf;
    strokeLine(ctx, proj(bu, fV1, -baseOff), proj(bu, fV1, -baseOff - fWallH), '#52525b', 1.2 * z);
  }

  // 3) Roaring Orange-Gold Open Blast Hearth!
  const hU0 = fU0 + (fU1 - fU0) * 0.24;
  const hU1 = fU0 + (fU1 - fU0) * 0.76;
  const hMid = (hU0 + hU1) * 0.5;
  const hH = fWallH * 0.72;
  const hbL = proj(hU0, fV1, -baseOff);
  const hbR = proj(hU1, fV1, -baseOff);
  const htL = proj(hU0, fV1, -baseOff - hH * 0.62);
  const htM = proj(hMid, fV1, -baseOff - hH * 1.05);
  const htR = proj(hU1, fV1, -baseOff - hH * 0.62);

  // Warm orange hearth light spill onto anvil courtyard flagstones
  const flick = 0.86 + 0.14 * Math.sin(timeSec * 10.5);
  fillQuad(
    ctx,
    hbL,
    hbR,
    proj(hU1 + 0.06 * mw, fV1 + 0.28 * mh, -baseOff - 0.1 * z),
    proj(hU0 - 0.06 * mw, fV1 + 0.28 * mh, -baseOff - 0.1 * z),
    `rgba(249, 115, 22, ${(0.28 * flick).toFixed(2)})`
  );

  // Dark arched forge cavern + roaring multi-layered blast flames
  ctx.beginPath();
  ctx.moveTo(hbL[0], hbL[1]);
  ctx.lineTo(htL[0], htL[1]);
  ctx.quadraticCurveTo(htM[0], htM[1], htR[0], htR[1]);
  ctx.lineTo(hbR[0], hbR[1]);
  ctx.closePath();
  ctx.fillStyle = '#431407';
  ctx.fill();
  ctx.strokeStyle = '#71717a';
  ctx.lineWidth = Math.max(0.85, 1.1 * z);
  ctx.stroke();

  const hCx = (hbL[0] + hbR[0]) * 0.5;
  const hCy = (hbL[1] + hbR[1]) * 0.5;
  const hW = Math.max(2.5, Math.abs(hbR[0] - hbL[0]) * 0.42);
  for (const [scale, col] of [
    [1.0, '#ea580c'],
    [0.72, '#facc15'],
    [0.42, '#fef9c3'],
  ] as const) {
    const flY = Math.sin(timeSec * 12 + scale * 4) * 0.8 * z;
    ctx.fillStyle = col;
    ctx.beginPath();
    ctx.moveTo(hCx - hW * scale, hCy);
    ctx.quadraticCurveTo(hCx, hCy - hH * 0.85 * scale + flY, hCx + hW * scale, hCy);
    ctx.closePath();
    ctx.fill();
  }

  // 4) Glowing Molten Trough channeling liquid metal into cast-iron ingot bed!
  const trU0 = fU1 - 0.04 * mw;
  const trU1 = 0.9 * mw;
  const trV0 = 0.48 * mh;
  const trV1 = 0.78 * mh;
  // Basalt trough curb
  drawIsoLotPrism(
    ctx,
    proj,
    trU0,
    trV0,
    trU0 + 0.12 * minS,
    trV1,
    1.6 * z,
    z,
    '#f97316',
    '#52525b',
    '#27272a',
    { yBaseOff: baseOff, shadow: false, trimCol: '#fde047' }
  );
  // Incandescent yellow-orange molten stream + ingot mold pool
  fillQuad(
    ctx,
    proj(trU0 + 0.025 * minS, trV0 + 0.02, -baseOff - 1.7 * z),
    proj(trU0 + 0.095 * minS, trV0 + 0.02, -baseOff - 1.7 * z),
    proj(trU0 + 0.095 * minS, trV1 - 0.02, -baseOff - 1.7 * z),
    proj(trU0 + 0.025 * minS, trV1 - 0.02, -baseOff - 1.7 * z),
    '#fde047'
  );
  drawIsoLotPrism(
    ctx,
    proj,
    trU0 - 0.02 * minS,
    trV1,
    trU1,
    Math.min(mh - 0.07, trV1 + 0.14 * mh),
    1.4 * z,
    z,
    '#fb923c',
    '#3f3f46',
    '#18181b',
    { yBaseOff: baseOff, shadow: false, trimCol: '#fef08a' }
  );

  // 5) Anvil Courtyard (Oak Stump + Horned Iron Anvil + Quench Barrel) & Weapon Racks!
  const [avX, avY] = proj(0.42 * mw, 0.78 * mh, -baseOff);
  // Oak stump + horned steel anvil
  drawIsoCylinder(ctx, avX, avY, 1.9 * z, 0.95 * z, 1.8 * z, '#78350f', '#92400e', '#451a03');
  ctx.fillStyle = '#cbd5e1';
  ctx.beginPath();
  ctx.moveTo(avX - 2.6 * z, avY - 2.8 * z);
  ctx.lineTo(avX + 2.2 * z, avY - 2.8 * z);
  ctx.lineTo(avX + 1.4 * z, avY - 1.8 * z);
  ctx.lineTo(avX - 1.5 * z, avY - 1.8 * z);
  ctx.closePath();
  ctx.fill();
  // Quench water barrel beside anvil
  drawIsoCylinder(ctx, avX + 3.8 * z, avY + 0.6 * z, 1.4 * z, 0.75 * z, 2.1 * z, '#0284c7', '#78350f', '#451a03');

  // Timber Weapon Rack with gleaming steel halberds/swords & civColor war shields!
  const [rkX, rkY] = proj(0.18 * mw, 0.82 * mh, -baseOff);
  strokeLine(ctx, [rkX - 2.8 * z, rkY], [rkX - 2.2 * z, rkY - 3.8 * z], '#78350f', 1.0 * z);
  strokeLine(ctx, [rkX + 2.8 * z, rkY], [rkX + 2.2 * z, rkY - 3.8 * z], '#78350f', 1.0 * z);
  strokeLine(ctx, [rkX - 2.5 * z, rkY - 2.6 * z], [rkX + 2.5 * z, rkY - 2.6 * z], '#92400e', 0.9 * z);
  // Steel blades & spears
  for (const dx of [-1.6, 0, 1.6]) {
    strokeLine(ctx, [rkX + dx * z, rkY - 0.4 * z], [rkX + dx * z, rkY - 5.2 * z], '#e2e8f0', 0.75 * z);
  }
  // Painted heraldic shields leaning against rack
  for (const [dx, col] of [
    [-1.1, civColor],
    [1.1, civAccent],
  ] as const) {
    ctx.fillStyle = col;
    ctx.strokeStyle = '#e2e8f0';
    ctx.lineWidth = 0.55 * z;
    ctx.beginPath();
    safeEllipse(ctx, rkX + dx * z, rkY - 1.4 * z, 1.15 * z, 1.45 * z, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  }
}

// ============================================================================
// 13. BARRACKS — Fortified Timber-Ashlar Compound, Drill Yard & Regiment Banner
// ============================================================================
function renderBarracks(ac: ArchLotContext, g: LotGeom): void {
  const { ctx, proj, z, nightFactor, litWin, timeSec, civColor, civAccent, seed } = ac;
  const { mw, mh, minS, hScale, isMulti, isGrand } = g;

  // Compacted ochre-sand military drill yard inside ashlar curb
  const pad = 0.04;
  drawIsoLotPrism(ctx, proj, pad, pad, mw - pad, mh - pad, 1.4 * z, z, '#e3c898', '#94a3b8', '#64748b', {
    shadow: true,
    nightFactor,
  });
  const baseOff = 1.4 * z;

  if (!isMulti) {
    drawStreetWalkwayOrDrive(ctx, ac.sx, ac.sy, ac.tileW, ac.tileH, z, ac.facing, 'walkway');
  }

  // Chalk/stone muster formation lines on sanded drill yard
  strokeLine(
    ctx,
    proj(0.22 * mw, 0.62 * mh, -baseOff - 0.1 * z),
    proj(0.78 * mw, 0.62 * mh, -baseOff - 0.1 * z),
    'rgba(255, 251, 235, 0.45)',
    0.7 * z
  );

  // Back wall palisade along SE back-right
  const pWallH = (4.6 + ac.level * 0.5) * z * (isMulti ? 1.15 : 1.0);
  drawIsoLotPrism(
    ctx,
    proj,
    mw - pad - 0.08 * minS,
    pad,
    mw - pad,
    mh - pad,
    pWallH,
    z,
    '#cbd5e1',
    '#94a3b8',
    '#64748b',
    { yBaseOff: baseOff, shadow: false }
  );

  // 1) Long Red-Slate Troop Hall along the back compound!
  const thU0 = pad + 0.02;
  const thU1 = mw - pad - 0.04;
  const thV0 = pad + 0.02;
  const thV1 = 0.48 * mh;
  const stoneLowerH = (5.2 + ac.level * 0.7) * z * hScale;
  const timberUpperH = (5.4 + ac.level * 0.7) * z * hScale;
  const roofH = (4.8 + ac.level * 0.5) * z * hScale;

  // Ashlar stone ground story
  drawIsoLotPrism(ctx, proj, thU0, thV0, thU1, thV1, stoneLowerH, z, '#cbd5e1', '#cbd5e1', '#64748b', {
    yBaseOff: baseOff,
    shadow: false,
    arches: true,
    archFill: litWin ? '#fde68a' : '#1e293b',
    quoins: true,
  });

  // Half-timbered & plaster upper troop dormitory + steep Red-Slate roof!
  drawIsoLotGable(
    ctx,
    proj,
    thU0 - 0.01,
    thV0 - 0.01,
    thU1 + 0.01,
    thV1 + 0.01,
    timberUpperH,
    roofH,
    z,
    '#b91c1c', // Sunlit red-slate roof!
    '#7f1d1d', // Shaded crimson-slate roof!
    '#f1ede4',
    '#cbbba0',
    {
      yBaseOff: baseOff + stoneLowerH,
      shadow: false,
      floors: 1,
      winDensity: 3.4,
      litWin,
      nightFactor,
      seed,
      spandrelCol: '#451a03',
      trimCol: '#451a03',
      chimney: true,
      season: ac.season,
    }
  );

  // Dark-oak half-timbering braces on upper troop hall
  const braceCols = Math.max(3, Math.round((thU1 - thU0) * 4));
  ctx.strokeStyle = '#451a03';
  ctx.lineWidth = Math.max(0.65, 0.85 * z);
  for (let b = 0; b <= braceCols; b++) {
    const bu = thU0 + ((thU1 - thU0) * b) / braceCols;
    strokeLine(
      ctx,
      proj(bu, thV1 + 0.01, -baseOff - stoneLowerH),
      proj(bu, thV1 + 0.01, -baseOff - stoneLowerH - timberUpperH),
      '#451a03',
      0.8 * z
    );
  }

  // Secondary side armory wing on 2x2..4x4 compounds
  if (isGrand) {
    drawIsoLotGable(
      ctx,
      proj,
      pad + 0.02,
      thV1 - 0.02,
      0.34 * mw,
      0.78 * mh,
      (stoneLowerH + timberUpperH) * 0.78,
      roofH * 0.78,
      z,
      '#991b1b',
      '#6b1212',
      '#e2ddd3',
      '#94a3b8',
      { yBaseOff: baseOff, shadow: false, floors: 1, litWin, nightFactor, season: ac.season }
    );
  }

  // 2) Sanded Drill Yard Training Target Dummies (Sword Post + Bullseye Archery Target)!
  const dummyCount = isGrand ? 2 : 1;
  for (let d = 0; d < dummyCount; d++) {
    const du = (isGrand ? 0.46 + d * 0.18 : 0.38) * mw;
    const dv = 0.67 * mh;
    const [dx, dy] = proj(du, dv, -baseOff);
    // Wooden post & crossbar arms
    strokeLine(ctx, [dx, dy], [dx, dy - 4.5 * z], '#78350f', 1.0 * z);
    strokeLine(ctx, [dx - 2.0 * z, dy - 3.1 * z], [dx + 2.0 * z, dy - 3.1 * z], '#78350f', 0.9 * z);
    // Straw sack torso + iron practice helm + wooden shield
    ctx.fillStyle = '#d97706';
    ctx.fillRect(dx - 0.95 * z, dy - 3.6 * z, 1.9 * z, 2.1 * z);
    ctx.fillStyle = '#64748b';
    ctx.beginPath();
    safeArc(ctx, dx, dy - 4.2 * z, 0.85 * z, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = civColor;
    ctx.beginPath();
    safeArc(ctx, dx - 1.5 * z, dy - 2.7 * z, 0.95 * z, 0, Math.PI * 2);
    ctx.fill();
  }

  // Round Bullseye Archery Target on tripod
  const [atx, aty] = proj(0.74 * mw, 0.68 * mh, -baseOff);
  strokeLine(ctx, [atx - 1.2 * z, aty], [atx, aty - 3.4 * z], '#78350f', 0.8 * z);
  strokeLine(ctx, [atx + 1.2 * z, aty], [atx, aty - 3.4 * z], '#78350f', 0.8 * z);
  for (const [rad, col] of [
    [1.85, '#f8fafc'],
    [1.25, '#2563eb'],
    [0.72, '#dc2626'],
  ] as const) {
    ctx.fillStyle = col;
    ctx.beginPath();
    safeArc(ctx, atx, aty - 2.2 * z, rad * z, 0, Math.PI * 2);
    ctx.fill();
  }

  // 3) Front Fortified Perimeter Wall with Arched Sally Port Gate!
  const fWallV0 = mh - pad - 0.09 * minS;
  const fWallV1 = mh - pad;
  drawIsoLotPrism(ctx, proj, pad, fWallV0, mw - pad, fWallV1, pWallH, z, '#cbd5e1', '#cbd5e1', '#64748b', {
    yBaseOff: baseOff,
    shadow: false,
  });

  // Arched Sally Port Gatehouse in center of front wall
  const gU0 = 0.42 * mw;
  const gU1 = 0.68 * mw;
  const gateH = pWallH * 1.38;
  drawIsoLotPrism(
    ctx,
    proj,
    gU0,
    fWallV0 - 0.02 * minS,
    gU1,
    fWallV1 + 0.02 * minS,
    gateH,
    z,
    '#e2e8f0',
    '#cbd5e1',
    '#64748b',
    {
      yBaseOff: baseOff,
      shadow: false,
      arches: true,
      archFill: '#0f172a',
      trimCol: '#475569',
    }
  );

  // 4) Crenellated Corner Watch-Post + Fluttering civColor Regiment Banner!
  const wpU0 = pad;
  const wpU1 = pad + 0.24 * minS;
  const wpV0 = mh - pad - 0.24 * minS;
  const wpV1 = mh - pad;
  const wpH = (13.5 + ac.level * 1.8) * z * hScale;
  drawIsoLotPrism(ctx, proj, wpU0, wpV0, wpU1, wpV1, wpH, z, '#94a3b8', '#cbd5e1', '#64748b', {
    yBaseOff: baseOff,
    shadow: false,
    parapetDeckCol: '#475569',
    quoins: true,
  });
  // Crenellated stone merlons atop corner watch-post
  for (const [mu, mv] of [
    [wpU0, wpV1],
    [wpU1 - 0.06 * minS, wpV1],
    [wpU1 - 0.06 * minS, wpV0],
  ] as const) {
    drawIsoLotPrism(
      ctx,
      proj,
      mu,
      mv,
      mu + 0.06 * minS,
      mv + 0.06 * minS,
      1.6 * z,
      z,
      '#e2e8f0',
      '#cbd5e1',
      '#64748b',
      { yBaseOff: baseOff + wpH, shadow: false, season: ac.season }
    );
  }
  const [banX, banY] = proj((wpU0 + wpU1) * 0.5, (wpV0 + wpV1) * 0.5, -baseOff - wpH);
  drawBannerFlag(ctx, banX, banY, 9.2 * z, z, timeSec, civColor, seed);
  if (isMulti) {
    const [b2x, b2y] = proj((gU0 + gU1) * 0.5, (fWallV0 + fWallV1) * 0.5, -baseOff - gateH);
    drawBannerFlag(ctx, b2x, b2y, 6.2 * z, z, timeSec, civAccent, seed + 4);
  }
}

// ============================================================================
// 14. WATCHTOWER — Tapered Stone & Dark-Oak Bastion Tower + Beacon Brazier
// ============================================================================
function renderWatchtower(ac: ArchLotContext, g: LotGeom): void {
  const { ctx, proj, z, nightFactor, litWin, timeSec, civColor, seed } = ac;
  const { mw, mh, cu, cv, minS, hScale, isMulti } = g;

  // Cobblestone sentinel outpost apron
  const pad = 0.06;
  drawIsoLotPrism(ctx, proj, pad, pad, mw - pad, mh - pad, 1.5 * z, z, '#94a3b8', '#64748b', '#475569', {
    shadow: true,
    nightFactor,
  });
  const baseOff = 1.5 * z;

  if (!isMulti) {
    drawStreetWalkwayOrDrive(ctx, ac.sx, ac.sy, ac.tileW, ac.tileH, z, ac.facing, 'walkway');
  }

  // Low outer breastwork wall on multi-tile watchtower outposts
  if (isMulti) {
    drawIsoLotPrism(
      ctx,
      proj,
      0.1 * mw,
      mh - 0.14 * mh,
      0.58 * mw,
      mh - 0.07 * mh,
      3.4 * z,
      z,
      '#cbd5e1',
      '#94a3b8',
      '#475569',
      { yBaseOff: baseOff, shadow: false }
    );
  }

  const tCU = cu - 0.03 * minS;
  const tCV = cv;
  const baseR = minS * 0.31;
  const shaftBotR = minS * 0.24;
  const shaftTopR = minS * 0.19;

  const batterH = (5.4 + ac.level * 0.7) * z * hScale;
  const shaftH = (16.5 + ac.level * 2.4) * z * hScale;
  const hoardH = (4.2 + ac.level * 0.5) * z * hScale;
  const roofH = (8.5 + ac.level * 1.1) * z * hScale;

  // 1) Battered Heavy Stone Base (wide flared plinth)
  drawTaperedPrism(
    ctx,
    proj,
    tCU - baseR,
    tCV - baseR,
    tCU + baseR,
    tCV + baseR,
    tCU - shaftBotR,
    tCV - shaftBotR,
    tCU + shaftBotR,
    tCV + shaftBotR,
    baseOff,
    batterH,
    z,
    '#cbd5e1',
    '#b8b2a6',
    '#68635a'
  );
  // Iron-studded dark-oak sally door in battered stone base
  const [doorX, doorY] = proj(tCU, tCV + baseR * 0.92, -baseOff);
  ctx.fillStyle = '#3b2313';
  ctx.beginPath();
  ctx.moveTo(doorX - 1.5 * z, doorY);
  ctx.lineTo(doorX - 1.5 * z, doorY - 2.6 * z);
  ctx.quadraticCurveTo(doorX, doorY - 3.8 * z, doorX + 1.5 * z, doorY - 2.6 * z);
  ctx.lineTo(doorX + 1.5 * z, doorY);
  ctx.closePath();
  ctx.fill();

  // 2) Tall Tapered Stone & Dark-Oak Defensive Tower Shaft
  drawTaperedPrism(
    ctx,
    proj,
    tCU - shaftBotR,
    tCV - shaftBotR,
    tCU + shaftBotR,
    tCV + shaftBotR,
    tCU - shaftTopR,
    tCV - shaftTopR,
    tCU + shaftTopR,
    tCV + shaftTopR,
    baseOff + batterH,
    shaftH,
    z,
    '#cbd5e1',
    '#d6d1c7',
    '#78716c'
  );

  // Dark-oak corner timber framing posts along tapered shaft
  for (const [bu, bv, tu, tv] of [
    [tCU - shaftBotR, tCV + shaftBotR, tCU - shaftTopR, tCV + shaftTopR],
    [tCU + shaftBotR, tCV + shaftBotR, tCU + shaftTopR, tCV + shaftTopR],
    [tCU + shaftBotR, tCV - shaftBotR, tCU + shaftTopR, tCV - shaftTopR],
  ] as const) {
    strokeLine(
      ctx,
      proj(bu, bv, -baseOff - batterH),
      proj(tu, tv, -baseOff - batterH - shaftH),
      '#451a03',
      1.15 * z
    );
  }

  // Arrow-Slit Loopholes (crosslet slits) on SW and SE walls!
  const slitCol = litWin && nightFactor > 0.2 ? '#fbbf24' : '#0f172a';
  ctx.strokeStyle = slitCol;
  ctx.lineWidth = Math.max(0.85, 1.05 * z);
  for (const sf of [0.28, 0.64]) {
    const curR = shaftBotR + (shaftTopR - shaftBotR) * sf;
    const sy = -baseOff - batterH - shaftH * sf;
    for (const [su, sv] of [
      [tCU, tCV + curR],
      [tCU + curR, tCV],
    ] as const) {
      const [lx, ly] = proj(su, sv, sy);
      ctx.beginPath();
      ctx.moveTo(lx, ly + 1.2 * z);
      ctx.lineTo(lx, ly - 2.2 * z);
      ctx.moveTo(lx - 0.9 * z, ly - 0.8 * z);
      ctx.lineTo(lx + 0.9 * z, ly - 0.8 * z);
      ctx.stroke();
    }
  }

  // 3) Projecting Machicolated Timber/Stone Parapet Overhang!
  const machBase = baseOff + batterH + shaftH;
  const overR = shaftTopR * 1.34;

  // Corbel bracket machicolations under overhang
  drawTaperedPrism(
    ctx,
    proj,
    tCU - shaftTopR,
    tCV - shaftTopR,
    tCU + shaftTopR,
    tCV + shaftTopR,
    tCU - overR,
    tCV - overR,
    tCU + overR,
    tCV + overR,
    machBase,
    1.8 * z,
    z,
    '#78350f',
    '#94a3b8',
    '#475569'
  );
  // Dark machicolation murder-hole shadow ticks along cornice
  for (let m = 0; m < 4; m++) {
    const mu = tCU - overR + ((m + 0.5) / 4) * (2 * overR);
    const [mx, my] = proj(mu, tCV + overR, -machBase - 1.1 * z);
    ctx.fillStyle = '#0f172a';
    ctx.fillRect(mx - 0.6 * z, my - 0.5 * z, 1.2 * z, 1.0 * z);
  }

  // Overhanging Dark-Oak & Stone Fighting Gallery (Hoarding)
  drawIsoLotPrism(
    ctx,
    proj,
    tCU - overR,
    tCV - overR,
    tCU + overR,
    tCV + overR,
    hoardH,
    z,
    '#334155',
    '#78350f', // Sunlit dark-oak hoarding!
    '#451a03', // Shaded dark-oak hoarding!
    {
      yBaseOff: machBase + 1.8 * z,
      shadow: false,
      spandrelCol: '#291509',
      floors: 1,
      winDensity: 2.8,
      litWin,
      nightFactor,
      snowCap: false,
    }
  );

  // 4) Steep Pointed Turret Roof + civColor Sentinel Banner!
  const roofBase = machBase + 1.8 * z + hoardH;
  drawTaperedPrism(
    ctx,
    proj,
    tCU - overR * 1.06,
    tCV - overR * 1.06,
    tCU + overR * 1.06,
    tCV + overR * 1.06,
    tCU - 0.004,
    tCV - 0.004,
    tCU + 0.004,
    tCV + 0.004,
    roofBase,
    roofH,
    z,
    ac.season === 'Winter' ? '#f8fafc' : '#475569',
    ac.season === 'Winter' ? '#e2e8f0' : '#334155',
    ac.season === 'Winter' ? '#cbd5e1' : '#1e293b'
  );
  const [topX, topY] = proj(tCU, tCV, -roofBase - roofH);
  drawBannerFlag(ctx, topX, topY, 6.4 * z, z, timeSec, civColor, seed);

  // 5) Projecting Signal Beacon Brazier Platform!
  const bPlatU0 = tCU + overR * 0.72;
  const bPlatU1 = tCU + overR * 1.62;
  const bPlatV0 = tCV - overR * 0.36;
  const bPlatV1 = tCV + overR * 0.36;
  const bPlatY = machBase + 1.8 * z + hoardH * 0.45;
  drawIsoLotPrism(ctx, proj, bPlatU0, bPlatV0, bPlatU1, bPlatV1, 1.5 * z, z, '#94a3b8', '#cbd5e1', '#475569', {
    yBaseOff: bPlatY,
    shadow: false,
  });
  const [brX, brY] = proj((bPlatU0 + bPlatU1) * 0.55, (bPlatV0 + bPlatV1) * 0.5, -bPlatY - 1.5 * z);
  drawGlowingBrazier(ctx, brX, brY, z * (isMulti ? 1.05 : 0.88), timeSec, '#f97316');
}

// ============================================================================
// 15. CITADEL — Vauban Star-Bastion Fortress, 4 Corner Turrets, Keep & Cannons
// ============================================================================
function drawBastionTurret(
  ctx: CanvasRenderingContext2D,
  proj: LotProj,
  cu: number,
  cv: number,
  rad: number,
  baseOff: number,
  turretH: number,
  z: number,
  season: Season
): void {
  const pal: [string, string, string, string] = ['#e2e8f0', '#cbd5e1', '#64748b', '#475569'];
  drawNgonFrustum(
    ctx,
    proj,
    cu,
    cv,
    rad * 1.16,
    rad * 1.16,
    rad,
    rad,
    baseOff,
    turretH,
    8,
    z,
    season === 'Winter' ? '#e2e8f0' : '#475569',
    pal
  );
  // Crenellated stone merlon ring around bastion crown
  for (let m = 0; m < 8; m += 2) {
    const th = (m / 8) * Math.PI * 2 - Math.PI * 0.25;
    const mu = cu + rad * 0.78 * Math.cos(th);
    const mv = cv + rad * 0.78 * Math.sin(th);
    const mS = rad * 0.24;
    drawIsoLotPrism(ctx, proj, mu - mS, mv - mS, mu + mS, mv + mS, 1.65 * z, z, '#f1f5f9', '#cbd5e1', '#64748b', {
      yBaseOff: baseOff + turretH,
      shadow: false,
      season,
    });
  }
}

function drawSiegeCannon(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  aimDirX: number,
  aimDirY: number,
  z: number
): void {
  // Timber gun carriage + wheels
  ctx.fillStyle = '#78350f';
  ctx.fillRect(cx - 1.5 * z, cy - 1.4 * z, 3.0 * z, 1.3 * z);
  ctx.fillStyle = '#1e293b';
  ctx.beginPath();
  safeArc(ctx, cx - 0.9 * z, cy - 0.3 * z, 0.75 * z, 0, Math.PI * 2);
  safeArc(ctx, cx + 0.9 * z, cy - 0.3 * z, 0.75 * z, 0, Math.PI * 2);
  ctx.fill();

  // Heavy cast-iron/bronze artillery barrel
  const bx = cx + aimDirX * 3.8 * z;
  const by = cy - 1.4 * z + aimDirY * 1.9 * z;
  strokeLine(ctx, [cx - aimDirX * 0.8 * z, cy - 1.4 * z], [bx, by], '#1e293b', 1.85 * z);
  strokeLine(ctx, [cx - aimDirX * 0.6 * z, cy - 1.7 * z], [bx, by - 0.25 * z], '#94a3b8', 0.65 * z);
}

function renderCitadel(ac: ArchLotContext, g: LotGeom): void {
  const { ctx, proj, z, nightFactor, litWin, timeSec, civColor, civAccent, seed } = ac;
  const { mw, mh, cu, cv, minS, hScale, isMulti } = g;

  // Moat / stone dry-ditch perimeter glacis
  const pad = 0.03;
  drawIsoLotPrism(
    ctx,
    proj,
    pad,
    pad,
    mw - pad,
    mh - pad,
    1.5 * z,
    z,
    nightFactor > 0.25 ? '#0f172a' : '#1e3a5f',
    '#64748b',
    '#334155',
    { shadow: true, nightFactor }
  );
  const baseOff = 1.5 * z;

  if (!isMulti) {
    drawStreetWalkwayOrDrive(ctx, ac.sx, ac.sy, ac.tileW, ac.tileH, z, ac.facing, 'driveway');
  }

  // Vauban Star-Bastion triangular ravelin salients jutting into moat!
  const wU0 = 0.16 * mw;
  const wU1 = 0.84 * mw;
  const wV0 = 0.16 * mh;
  const wV1 = 0.84 * mh;
  const ravH = (4.8 + ac.level * 0.6) * z * hScale;

  // Front-left SW star ravelin & Front-right SE star ravelin
  fillPoly(
    ctx,
    [
      proj(cu - 0.14 * mw, wV1, -baseOff - ravH * 0.6),
      proj(cu + 0.14 * mw, wV1, -baseOff - ravH * 0.6),
      proj(cu, mh - 0.04, -baseOff - ravH * 0.45),
    ],
    '#cbd5e1',
    '#475569',
    0.8 * z
  );
  fillPoly(
    ctx,
    [
      proj(wU1, cv - 0.14 * mh, -baseOff - ravH * 0.6),
      proj(mw - 0.04, cv, -baseOff - ravH * 0.45),
      proj(wU1, cv + 0.14 * mh, -baseOff - ravH * 0.6),
    ],
    '#94a3b8',
    '#334155',
    0.8 * z
  );

  // Inner raised fortress courtyard deck
  const wallH = (9.2 + ac.level * 1.4) * z * hScale;
  const turretH = wallH * 1.24;
  const turR = minS * 0.135;

  drawIsoLotPrism(ctx, proj, wU0, wV0, wU1, wV1, wallH * 0.72, z, '#64748b', '#cbd5e1', '#64748b', {
    yBaseOff: baseOff,
    shadow: false,
  });

  // 1) Back-North Corner Bastion Turret (u0, v0)
  drawBastionTurret(ctx, proj, wU0, wV0, turR, baseOff, turretH, z, ac.season);

  // Back NW & NE Curtain Walls
  const wThick = 0.09 * minS;
  drawTaperedPrism(
    ctx,
    proj,
    wU0,
    wV0,
    wU1,
    wV0 + wThick,
    wU0 + 0.02,
    wV0 + 0.01,
    wU1 - 0.02,
    wV0 + wThick,
    baseOff,
    wallH,
    z,
    '#94a3b8',
    '#cbd5e1',
    '#64748b'
  );
  drawTaperedPrism(
    ctx,
    proj,
    wU0,
    wV0,
    wU0 + wThick,
    wV1,
    wU0 + 0.01,
    wV0 + 0.02,
    wU0 + wThick,
    wV1 - 0.02,
    baseOff,
    wallH,
    z,
    '#94a3b8',
    '#cbd5e1',
    '#64748b'
  );

  // 2) West (u0, v1) & East (u1, v0) Projecting Corner Turrets
  drawBastionTurret(ctx, proj, wU0, wV1, turR, baseOff, turretH, z, ac.season);
  drawBastionTurret(ctx, proj, wU1, wV0, turR, baseOff, turretH, z, ac.season);

  // 3) Central Towering Armored Keep!
  const kR = minS * 0.21;
  const keepH1 = (16.5 + ac.level * 2.4) * z * hScale;
  const keepH2 = (6.8 + ac.level * 1.0) * z * hScale;

  drawTaperedPrism(
    ctx,
    proj,
    cu - kR,
    cv - kR,
    cu + kR,
    cv + kR,
    cu - kR * 0.88,
    cv - kR * 0.88,
    cu + kR * 0.88,
    cv + kR * 0.88,
    baseOff + wallH * 0.4,
    keepH1,
    z,
    '#475569',
    '#cbd5e1',
    '#64748b'
  );
  // Gunmetal iron corner armor plates & narrow armored slits on keep
  for (const [ku, kv] of [
    [cu - kR * 0.88, cv + kR * 0.88],
    [cu + kR * 0.88, cv + kR * 0.88],
    [cu + kR * 0.88, cv - kR * 0.88],
  ] as const) {
    strokeLine(
      ctx,
      proj(ku, kv, -baseOff - wallH * 0.4),
      proj(ku, kv, -baseOff - wallH * 0.4 - keepH1),
      '#1e293b',
      1.35 * z
    );
  }
  drawIsoLotPrism(
    ctx,
    proj,
    cu - kR * 0.64,
    cv - kR * 0.64,
    cu + kR * 0.64,
    cv + kR * 0.64,
    keepH2,
    z,
    '#334155',
    '#94a3b8',
    '#475569',
    {
      yBaseOff: baseOff + wallH * 0.4 + keepH1,
      shadow: false,
      floors: 2,
      winDensity: 2.5,
      litWin,
      nightFactor,
      parapetDeckCol: '#1e293b',
      season: ac.season,
    }
  );

  // Twin Roof Artillery Cannon Emplacements!
  const [can1X, can1Y] = proj(cu - kR * 0.58, cv + kR * 0.58, -baseOff - wallH * 0.4 - keepH1);
  const [can2X, can2Y] = proj(cu + kR * 0.58, cv + kR * 0.58, -baseOff - wallH * 0.4 - keepH1);
  drawSiegeCannon(ctx, can1X, can1Y, -0.85, 0.5, z);
  drawSiegeCannon(ctx, can2X, can2Y, 0.85, 0.5, z);

  // Proud civColor War Banners atop Central Keep & East Bastion!
  const [kb1X, kb1Y] = proj(cu - kR * 0.3, cv, -baseOff - wallH * 0.4 - keepH1 - keepH2);
  const [kb2X, kb2Y] = proj(cu + kR * 0.3, cv, -baseOff - wallH * 0.4 - keepH1 - keepH2);
  drawBannerFlag(ctx, kb1X, kb1Y, 8.8 * z, z, timeSec, civColor, seed);
  drawBannerFlag(ctx, kb2X, kb2Y, 7.6 * z, z, timeSec, civAccent, seed + 3);

  // 4) Thick Sloped Front Ashlar Curtain Walls (SW & SE) with Crenellations!
  drawTaperedPrism(
    ctx,
    proj,
    wU0 - 0.02,
    wV1 - wThick,
    wU1 + 0.02,
    wV1 + 0.03,
    wU0,
    wV1 - wThick,
    wU1,
    wV1,
    baseOff,
    wallH,
    z,
    '#94a3b8',
    '#cbd5e1',
    '#64748b'
  );
  drawTaperedPrism(
    ctx,
    proj,
    wU1 - wThick,
    wV0 - 0.02,
    wU1 + 0.03,
    wV1 + 0.02,
    wU1 - wThick,
    wV0,
    wU1,
    wV1,
    baseOff,
    wallH,
    z,
    '#94a3b8',
    '#cbd5e1',
    '#475569'
  );

  // Crenellated merlons along front SW & SE curtain walls
  const merlons = Math.max(3, Math.round(minS * 3));
  for (let m = 0; m < merlons; m++) {
    const f = (m + 0.25) / merlons;
    const mu = wU0 + (wU1 - wU0) * f;
    const mv = wV0 + (wV1 - wV0) * f;
    drawIsoLotPrism(
      ctx,
      proj,
      mu,
      wV1 - 0.04 * minS,
      mu + 0.07 * minS,
      wV1,
      1.5 * z,
      z,
      '#e2e8f0',
      '#cbd5e1',
      '#64748b',
      { yBaseOff: baseOff + wallH, shadow: false }
    );
    drawIsoLotPrism(
      ctx,
      proj,
      wU1 - 0.04 * minS,
      mv,
      wU1,
      mv + 0.07 * minS,
      1.5 * z,
      z,
      '#cbd5e1',
      '#94a3b8',
      '#475569',
      { yBaseOff: baseOff + wallH, shadow: false }
    );
  }

  // 5) Iron Portcullis Gatehouse + Drawbridge spanning moat!
  const gU0 = cu - 0.14 * mw;
  const gU1 = cu + 0.14 * mw;
  const gateH = wallH * 1.18;
  // Stone drawbridge over moat
  fillQuad(
    ctx,
    proj(gU0 + 0.02, wV1 + 0.02, -baseOff - 0.2 * z),
    proj(gU1 - 0.02, wV1 + 0.02, -baseOff - 0.2 * z),
    proj(gU1 - 0.02, mh - pad, -baseOff - 0.2 * z),
    proj(gU0 + 0.02, mh - pad, -baseOff - 0.2 * z),
    '#92400e',
    '#cbd5e1',
    0.75 * z
  );
  // Barbican gatehouse block
  drawIsoLotPrism(
    ctx,
    proj,
    gU0,
    wV1 - 0.06 * minS,
    gU1,
    wV1 + 0.05 * minS,
    gateH,
    z,
    '#94a3b8',
    '#e2e8f0',
    '#64748b',
    { yBaseOff: baseOff, shadow: false, quoins: true, season: ac.season }
  );
  // Dark vaulted gate mouth + crisp Iron Portcullis Grid!
  const pBL = proj(gU0 + (gU1 - gU0) * 0.2, wV1 + 0.052 * minS, -baseOff);
  const pBR = proj(gU0 + (gU1 - gU0) * 0.8, wV1 + 0.052 * minS, -baseOff);
  const pTL = proj(gU0 + (gU1 - gU0) * 0.2, wV1 + 0.052 * minS, -baseOff - gateH * 0.68);
  const pTR = proj(gU0 + (gU1 - gU0) * 0.8, wV1 + 0.052 * minS, -baseOff - gateH * 0.68);
  fillQuad(ctx, pTL, pTR, pBR, pBL, '#090d16', '#334155', 0.7 * z);

  ctx.strokeStyle = '#94a3b8';
  ctx.lineWidth = Math.max(0.55, 0.7 * z);
  ctx.beginPath();
  for (let b = 1; b <= 3; b++) {
    const f = b / 4;
    ctx.moveTo(pTL[0] + (pTR[0] - pTL[0]) * f, pTL[1] + (pTR[1] - pTL[1]) * f);
    ctx.lineTo(pBL[0] + (pBR[0] - pBL[0]) * f, pBL[1] + (pBR[1] - pBL[1]) * f - 0.8 * z);
  }
  ctx.moveTo(pTL[0], (pTL[1] + pBL[1]) * 0.5);
  ctx.lineTo(pTR[0], (pTR[1] + pBR[1]) * 0.5);
  ctx.stroke();

  // 6) Front-South Corner Bastion Turret (u1, v1) + front banner!
  drawBastionTurret(ctx, proj, wU1, wV1, turR, baseOff, turretH, z, ac.season);
  const [fbX, fbY] = proj(wU1, wV1, -baseOff - turretH);
  drawBannerFlag(ctx, fbX, fbY, 6.8 * z, z, timeSec, civColor, seed + 6);
}

// ============================================================================
// 16. R2 MARITIME ARCHITECTURE — Cargo Seaport, Ferry Terminal, Canal, Drawbridge
// ============================================================================
export function renderCargoSeaportLot(ac: ArchLotContext): void {
  const g = makeGeom(ac);
  const { ctx, proj, z, nightFactor, litWin, timeSec, civColor, civAccent, season, seed } = ac;
  const { mw, mh, minS, hScale } = g;

  const pad = 0.02;
  const quayH = 3.6 * z;
  const isWinter = season === 'Winter';

  // Dressed granite & reinforced concrete deepwater berthing quay
  drawIsoLotPrism(
    ctx,
    proj,
    pad,
    pad,
    mw - pad,
    mh - pad,
    quayH,
    z,
    isWinter ? '#e2e8f0' : '#cbd5e1',
    '#94a3b8',
    '#475569',
    { shadow: true, nightFactor, trimCol: '#64748b' }
  );

  // Subtle snow patches on open wharf corners in Winter
  if (isWinter) {
    drawSnowRoofOverlay(ctx, proj, 0.04 * mw, 0.04 * mh, 0.24 * mw, 0.24 * mh, -quayH, z, { eaveRim: false });
  }

  // Timber & rubber dock fenders along waterfront SW (v = mh - pad) & SE (u = mw - pad)
  const fenderCount = Math.max(4, Math.round(mw * 3));
  for (let i = 0; i < fenderCount; i++) {
    const fu = 0.1 + ((i + 0.5) / fenderCount) * (mw - 0.2);
    const [fx, fy] = proj(fu, mh - pad, -quayH * 0.42);
    ctx.fillStyle = '#1e293b';
    ctx.fillRect(fx - 1.1 * z, fy - 0.5 * z, 2.2 * z, 2.5 * z);
    ctx.fillStyle = '#78350f';
    ctx.fillRect(fx - 0.8 * z, fy - 0.3 * z, 1.6 * z, 2.0 * z);
  }
  for (let i = 0; i < fenderCount; i++) {
    const fv = 0.1 + ((i + 0.5) / fenderCount) * (mh - 0.2);
    const [fx, fy] = proj(mw - pad, fv, -quayH * 0.42);
    ctx.fillStyle = '#0f172a';
    ctx.fillRect(fx - 1.0 * z, fy - 0.5 * z, 2.0 * z, 2.4 * z);
  }

  // Heavy cast-iron mooring bollards with brass caps along berth edge
  for (let i = 0; i < 4; i++) {
    const bu = 0.14 * mw + (i / 3) * (0.72 * mw);
    const [bx, by] = proj(bu, mh - 0.06 * mh, -quayH);
    ctx.fillStyle = '#1e293b';
    ctx.fillRect(bx - 0.85 * z, by - 1.8 * z, 1.7 * z, 1.8 * z);
    ctx.fillStyle = '#facc15';
    ctx.fillRect(bx - 1.0 * z, by - 2.1 * z, 2.0 * z, 0.55 * z);
  }

  // Landward rear rail spur & yellow/black loading bay apron striping
  const railConn = resolveRailConn(ac);
  const railV = 0.09 * mh;
  const spurU0 = railConn.nw ? 0.02 : 0.06 * mw;
  const spurU1 = railConn.se ? mw - 0.02 : 0.94 * mw;
  strokeLine(ctx, proj(spurU0, railV - 0.025, -quayH - 0.15 * z), proj(spurU1, railV - 0.025, -quayH - 0.15 * z), '#cbd5e1', 0.95 * z);
  strokeLine(ctx, proj(spurU0, railV + 0.025, -quayH - 0.15 * z), proj(spurU1, railV + 0.025, -quayH - 0.15 * z), '#94a3b8', 0.95 * z);
  for (let t = 0; t < 8; t++) {
    const tu = spurU0 + ((t + 0.5) / 8) * (spurU1 - spurU0);
    strokeLine(ctx, proj(tu, railV - 0.04, -quayH - 0.1 * z), proj(tu, railV + 0.04, -quayH - 0.1 * z), '#334155', 0.9 * z);
  }

  // Loading bay yellow/black safety stripes along quay work lane
  for (let s = 0; s < 6; s++) {
    const su = 0.14 * mw + s * 0.13 * mw;
    fillQuad(
      ctx,
      proj(su, 0.52 * mh, -quayH - 0.12 * z),
      proj(su + 0.06 * mw, 0.52 * mh, -quayH - 0.12 * z),
      proj(su + 0.04 * mw, 0.57 * mh, -quayH - 0.12 * z),
      proj(su - 0.02 * mw, 0.57 * mh, -quayH - 0.12 * z),
      s % 2 === 0 ? '#eab308' : '#1e293b'
    );
  }

  // Customs & Freight Warehouse (back-left)
  const whU0 = 0.08 * mw;
  const whU1 = 0.54 * mw;
  const whV0 = 0.15 * mh;
  const whV1 = 0.48 * mh;
  const whWallH = (7.2 + ac.level * 0.8) * z * (0.85 + hScale * 0.18);
  const whRoofH = 3.4 * z;
  drawIsoLotGable(
    ctx,
    proj,
    whU0,
    whV0,
    whU1,
    whV1,
    whWallH,
    whRoofH,
    z,
    '#475569',
    '#1e293b',
    '#e2e8f0',
    '#94a3b8',
    {
      yBaseOff: quayH,
      shadow: false,
      arches: true,
      archFill: litWin ? '#fde68a' : '#0f172a',
      floors: 1,
      winDensity: 2.5,
      litWin,
      nightFactor,
      seed,
      season,
    }
  );
  // Civ port authority stripe across warehouse eaves
  fillQuad(
    ctx,
    proj(whU0, whV1, -quayH - whWallH * 0.92),
    proj(whU1, whV1, -quayH - whWallH * 0.92),
    proj(whU1, whV1, -quayH - whWallH * 0.8),
    proj(whU0, whV1, -quayH - whWallH * 0.8),
    civColor
  );

  // Night yard floodlight pools onto container yard
  if (nightFactor > 0.2) {
    const [fpX, fpY] = proj(0.72 * mw, 0.44 * mh, -quayH);
    drawNightGlowHalo(ctx, fpX, fpY, 16 * z, 0.52, '254, 240, 138', 0.28 * nightFactor);
  }

  // Multi-tier colorful shipping container stacks (back-right yard)
  const contColors: readonly [string, string, string][] = [
    ['#ef4444', '#dc2626', '#991b1b'],
    ['#38bdf8', '#0284c7', '#0369a1'],
    ['#fb923c', '#ea580c', '#9a3412'],
    ['#2dd4bf', '#0f766e', '#115e59'],
  ];
  const stackH = 2.7 * z;
  for (let row = 0; row < 2; row++) {
    for (let col = 0; col < 2; col++) {
      const cu0 = (0.58 + col * 0.18) * mw;
      const cv0 = (0.16 + row * 0.19) * mh;
      const tiers = ((seed + row * 3 + col) % 3) + 1;
      for (let t = 0; t < tiers; t++) {
        const pal = contColors[(seed + row * 2 + col + t) % contColors.length];
        drawIsoLotPrism(
          ctx,
          proj,
          cu0,
          cv0,
          cu0 + 0.15 * mw,
          cv0 + 0.15 * mh,
          stackH,
          z,
          pal[0],
          pal[1],
          pal[2],
          {
            yBaseOff: quayH + t * stackH,
            shadow: false,
            snowCap: isWinter && t === tiers - 1,
          }
        );
      }
    }
  }

  // Portmaster Control Tower (mid-left)
  const ptU0 = 0.08 * mw;
  const ptU1 = 0.24 * mw;
  const ptV0 = 0.52 * mh;
  const ptV1 = 0.7 * mh;
  const ptH = (10.5 + ac.level * 1.1) * z;
  drawIsoLotPrism(ctx, proj, ptU0, ptV0, ptU1, ptV1, ptH, z, '#cbd5e1', '#f1f5f9', '#64748b', {
    yBaseOff: quayH,
    shadow: false,
    floors: 2,
    litWin,
    nightFactor,
    seed: seed + 9,
  });
  // Glazed green-tinted control cab
  drawIsoLotPrism(
    ctx,
    proj,
    ptU0 - 0.02 * mw,
    ptV0 - 0.02 * mh,
    ptU1 + 0.02 * mw,
    ptV1 + 0.02 * mh,
    3.6 * z,
    z,
    '#334155',
    litWin || nightFactor > 0.2 ? '#fef08a' : '#2dd4bf',
    litWin || nightFactor > 0.2 ? '#f59e0b' : '#0f766e',
    { yBaseOff: quayH + ptH, shadow: false, season }
  );
  // Harbor navigation beacon atop control tower
  const [bcX, bcY] = proj((ptU0 + ptU1) * 0.5, (ptV0 + ptV1) * 0.5, -quayH - ptH - 3.6 * z);
  strokeLine(ctx, [bcX, bcY], [bcX, bcY - 4.2 * z], '#94a3b8', 0.9 * z);
  const beaconPulse = 0.55 + 0.45 * Math.sin(timeSec * 4.5 + seed);
  if (nightFactor > 0.18) {
    drawNightGlowHalo(ctx, bcX, bcY - 4.4 * z, 4.8 * z, 1, '251, 191, 36', 0.42 * beaconPulse);
  }
  ctx.fillStyle = beaconPulse > 0.5 ? '#fde047' : '#f59e0b';
  ctx.beginPath();
  safeArc(ctx, bcX, bcY - 4.4 * z, 1.05 * z, 0, Math.PI * 2);
  ctx.fill();

  // Twin Animated Safety-Amber Ship-to-Shore Gantry Cranes
  const craneH = (15.5 + ac.level * 1.4) * z;
  const craneUs = mw >= 2 ? [0.36 * mw, 0.72 * mw] : [0.5 * mw];
  for (let c = 0; c < craneUs.length; c++) {
    const cu = craneUs[c];
    const legSpanU = 0.08 * mw;
    const legVBack = 0.58 * mh;
    const legVFront = 0.92 * mh;
    const boomVBack = 0.52 * mh;
    const boomVTip = mh + 0.18;

    const legPts = [
      [cu - legSpanU, legVBack],
      [cu + legSpanU, legVBack],
      [cu - legSpanU, legVFront],
      [cu + legSpanU, legVFront],
    ] as const;

    // Gantry legs
    for (const [lu, lv] of legPts) {
      strokeLine(ctx, proj(lu, lv, -quayH), proj(lu, lv, -quayH - craneH), '#d97706', 1.35 * z);
    }
    // Portal cross-ties
    strokeLine(ctx, proj(cu - legSpanU, legVFront, -quayH - craneH * 0.45), proj(cu + legSpanU, legVFront, -quayH - craneH * 0.45), '#f59e0b', 1.1 * z);
    strokeLine(ctx, proj(cu - legSpanU, legVBack, -quayH - craneH), proj(cu - legSpanU, legVFront, -quayH - craneH), '#f59e0b', 1.2 * z);
    strokeLine(ctx, proj(cu + legSpanU, legVBack, -quayH - craneH), proj(cu + legSpanU, legVFront, -quayH - craneH), '#b45309', 1.2 * z);

    // Cantilevered horizontal boom jutting out over deepwater berth
    const bL0 = proj(cu - legSpanU * 0.65, boomVBack, -quayH - craneH);
    const bL1 = proj(cu - legSpanU * 0.65, boomVTip, -quayH - craneH);
    const bR0 = proj(cu + legSpanU * 0.65, boomVBack, -quayH - craneH);
    const bR1 = proj(cu + legSpanU * 0.65, boomVTip, -quayH - craneH);
    strokeLine(ctx, bL0, bL1, '#f59e0b', 1.45 * z);
    strokeLine(ctx, bR0, bR1, '#d97706', 1.45 * z);
    // Apex mast & forestay tension cables
    const [mTopX, mTopY] = proj(cu, legVFront, -quayH - craneH - 5.2 * z);
    strokeLine(ctx, proj(cu, legVFront, -quayH - craneH), [mTopX, mTopY], '#f59e0b', 1.15 * z);
    strokeLine(ctx, [mTopX, mTopY], proj(cu, boomVTip, -quayH - craneH), '#e2e8f0', 0.65 * z);
    strokeLine(ctx, [mTopX, mTopY], proj(cu, boomVBack, -quayH - craneH), '#e2e8f0', 0.65 * z);

    // Oscillating trolley + hanging spreader cable lifting a container
    const trolleyT = 0.38 + 0.46 * (0.5 + 0.5 * Math.sin(timeSec * 0.9 + seed + c * 2.1));
    const tv = boomVBack + (boomVTip - boomVBack) * trolleyT;
    const hoistLift = craneH * (0.44 + 0.14 * Math.sin(timeSec * 1.3 + c));
    const [trX, trY] = proj(cu, tv, -quayH - craneH);
    ctx.fillStyle = '#0f172a';
    ctx.fillRect(trX - 1.8 * z, trY - 1.0 * z, 3.6 * z, 2.0 * z);
    const [spX, spY] = proj(cu, tv, -quayH - hoistLift);
    strokeLine(ctx, [trX - 0.8 * z, trY + 0.8 * z], [spX - 1.2 * z, spY], '#cbd5e1', 0.65 * z);
    strokeLine(ctx, [trX + 0.8 * z, trY + 0.8 * z], [spX + 1.2 * z, spY], '#cbd5e1', 0.65 * z);
    // Spreader bar + suspended cargo container
    ctx.fillStyle = '#facc15';
    ctx.fillRect(spX - 2.4 * z, spY - 0.6 * z, 4.8 * z, 0.9 * z);
    ctx.fillStyle = c === 0 ? '#0284c7' : '#dc2626';
    ctx.fillRect(spX - 2.2 * z, spY + 0.3 * z, 4.4 * z, 2.2 * z);
  }

  // Blockaded pulsing crimson warning overlay when blockaded
  if (ac.blockaded) {
    const [bx, by] = proj(mw * 0.5, mh * 0.62, -quayH - 2 * z);
    const pulse = 0.6 + 0.4 * Math.sin(timeSec * 5.2);
    ctx.save();
    ctx.strokeStyle = `rgba(239, 68, 68, ${pulse.toFixed(2)})`;
    ctx.lineWidth = Math.max(1.4, 2.0 * z);
    ctx.setLineDash([4 * z, 3 * z]);
    ctx.beginPath();
    safeEllipse(ctx, bx, by, 14 * minS * z, 7 * minS * z, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
    ctx.fillStyle = '#dc2626';
    ctx.beginPath();
    safeArc(ctx, bx, by - 4 * z, 3.2 * z, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(bx - 1.6 * z, by - 4.5 * z, 3.2 * z, 1.0 * z);
  }

  if (ac.festivalActive) {
    drawFestivalPlazaOverlay(ctx, proj, mw, mh, z, timeSec, nightFactor, civColor, civAccent, quayH);
  }
}

export function renderFerryTerminalLot(ac: ArchLotContext): void {
  const g = makeGeom(ac);
  const { ctx, proj, z, nightFactor, litWin, timeSec, civColor, civAccent, season, seed } = ac;
  const { mw, mh } = g;
  const isWinter = season === 'Winter';

  // Stone quay bulkhead on landward rear half
  const quayH = 2.8 * z;
  drawIsoLotPrism(
    ctx,
    proj,
    0.05 * mw,
    0.05 * mh,
    0.95 * mw,
    0.52 * mh,
    quayH,
    z,
    isWinter ? '#e2e8f0' : '#cbd5e1',
    '#94a3b8',
    '#64748b',
    { shadow: true, nightFactor }
  );

  // Dark-oak pilings supporting the projecting timber ferry slip
  const slipU0 = 0.22 * mw;
  const slipU1 = 0.78 * mw;
  const slipV0 = 0.52 * mh;
  const slipV1 = 0.95 * mh;
  const slipH = 1.8 * z;
  for (const [pu, pv] of [
    [slipU0 + 0.04, slipV0 + 0.08],
    [slipU1 - 0.04, slipV0 + 0.08],
    [slipU0 + 0.04, slipV1 - 0.03],
    [slipU1 - 0.04, slipV1 - 0.03],
  ] as const) {
    const [px, py] = proj(pu, pv, 0);
    ctx.fillStyle = '#451a03';
    ctx.fillRect(px - 1.0 * z, py - slipH, 2.0 * z, slipH + 2.2 * z);
  }

  // Planked timber boarding pier
  drawIsoLotPrism(ctx, proj, slipU0, slipV0, slipU1, slipV1, slipH, z, '#b45309', '#92400e', '#78350f', {
    shadow: false,
    trimCol: '#d97706',
  });
  // Timber deck plank lines
  ctx.strokeStyle = 'rgba(69, 26, 3, 0.5)';
  ctx.lineWidth = Math.max(0.5, 0.65 * z);
  for (let p = 1; p <= 4; p++) {
    const pv = slipV0 + ((slipV1 - slipV0) * p) / 5;
    strokeLine(ctx, proj(slipU0 + 0.02, pv, -slipH - 0.1 * z), proj(slipU1 - 0.02, pv, -slipH - 0.1 * z), 'rgba(69,26,3,0.45)', 0.65 * z);
  }
  if (isWinter) {
    drawSnowRoofOverlay(ctx, proj, slipU0 + 0.05, slipV0 + 0.04, slipU1 - 0.05, slipV1 - 0.04, -slipH, z, { eaveRim: false });
  }

  // Ticket Pavilion & Vaulted/Gabled Transit Canopy on quay bulkhead
  const pavH = 5.4 * z;
  const pavRoofH = 3.2 * z;
  drawIsoLotGable(
    ctx,
    proj,
    0.16 * mw,
    0.14 * mh,
    0.84 * mw,
    0.48 * mh,
    pavH,
    pavRoofH,
    z,
    '#14b8a6',
    '#0f766e',
    '#f8fafc',
    '#cbd5e1',
    {
      yBaseOff: quayH,
      shadow: false,
      arches: true,
      archFill: litWin || nightFactor > 0.2 ? '#fde68a' : '#0f172a',
      awningCol: civColor,
      floors: 1,
      winDensity: 2.8,
      litWin,
      nightFactor,
      seed,
      season,
    }
  );

  // Passenger queueing barrier rails along pier
  for (const ru of [slipU0 + 0.07 * mw, slipU1 - 0.07 * mw]) {
    strokeLine(ctx, proj(ru, slipV0 + 0.06, -slipH - 1.6 * z), proj(ru, slipV1 - 0.08, -slipH - 1.6 * z), '#cbd5e1', 0.75 * z);
    strokeLine(ctx, proj(ru, slipV0 + 0.06, -slipH), proj(ru, slipV0 + 0.06, -slipH - 1.6 * z), '#475569', 0.8 * z);
    strokeLine(ctx, proj(ru, slipV1 - 0.08, -slipH), proj(ru, slipV1 - 0.08, -slipH - 1.6 * z), '#475569', 0.8 * z);
  }

  // Red & white lifebuoy ring on pier post
  const [lbX, lbY] = proj(slipU0 + 0.05, slipV1 - 0.14, -slipH - 1.2 * z);
  ctx.strokeStyle = '#ef4444';
  ctx.lineWidth = Math.max(0.85, 1.15 * z);
  ctx.beginPath();
  safeArc(ctx, lbX, lbY, 1.35 * z, 0, Math.PI * 2);
  ctx.stroke();
  ctx.strokeStyle = '#f8fafc';
  ctx.beginPath();
  safeArc(ctx, lbX, lbY, 1.35 * z, 0, Math.PI * 0.5);
  ctx.stroke();

  // Cast-iron mooring bollards & warm harbor lanterns at pier front corners
  for (const [idx, bu] of [
    [0, slipU0 + 0.04],
    [1, slipU1 - 0.04],
  ] as const) {
    const [bx, by] = proj(bu, slipV1 - 0.03, -slipH);
    ctx.fillStyle = '#1e293b';
    ctx.fillRect(bx - 0.75 * z, by - 1.4 * z, 1.5 * z, 1.4 * z);
    const [lx, ly] = proj(bu, slipV1 - 0.05, -slipH);
    strokeLine(ctx, [lx, ly], [lx, ly - 4.2 * z], '#334155', 0.85 * z);
    if (nightFactor > 0.2) {
      drawNightGlowHalo(ctx, lx, ly - 4.5 * z, 4.6 * z, 0.75, '253, 224, 71', 0.42 * nightFactor);
    }
    ctx.fillStyle = nightFactor > 0.2 || litWin ? '#fef08a' : '#f8fafc';
    ctx.beginPath();
    safeArc(ctx, lx, ly - 4.5 * z, (0.95 + idx * 0.01) * z, 0, Math.PI * 2);
    ctx.fill();
  }

  if (ac.festivalActive) {
    drawFestivalPlazaOverlay(ctx, proj, mw, mh, z, timeSec, nightFactor, civColor, civAccent, quayH);
  }
}

export function renderCanalLot(ac: ArchLotContext): void {
  const { ctx, proj, z, nightFactor, timeSec, season, seed } = ac;
  const conn = resolveWaterConn(ac);
  const isWinter = season === 'Winter';

  const insNW = conn.nw ? 0 : 0.14;
  const insNE = conn.ne ? 0 : 0.14;
  const insSW = conn.sw ? 0 : 0.14;
  const insSE = conn.se ? 0 : 0.14;
  const waterY = 0.9 * z; // recessed slightly below bank coping
  const bankTopY = -1.2 * z;

  // Recessed navigable canal water basin
  const waterCol = nightFactor > 0.28 ? '#075985' : isWinter ? '#0369a1' : '#0284c7';
  fillQuad(
    ctx,
    proj(insNW, insNE, waterY),
    proj(1 - insSE, insNE, waterY),
    proj(1 - insSE, 1 - insSW, waterY),
    proj(insNW, 1 - insSW, waterY),
    waterCol
  );

  // Animated water current shimmer ripples
  const ripShift = Math.sin(timeSec * 2.4 + seed) * 0.06;
  ctx.strokeStyle = isWinter ? 'rgba(224, 242, 254, 0.55)' : 'rgba(186, 230, 253, 0.5)';
  ctx.lineWidth = Math.max(0.65, 0.85 * z);
  for (let r = 0; r < 2; r++) {
    const ru = clamp(0.32 + r * 0.28 + ripShift, insNW + 0.06, 1 - insSE - 0.06);
    const rv = clamp(0.36 + r * 0.22, insNE + 0.06, 1 - insSW - 0.06);
    strokeLine(ctx, proj(ru - 0.08, rv, waterY), proj(ru + 0.08, rv + 0.04, waterY), ctx.strokeStyle, 0.8 * z);
  }

  // Winter ice rim along inner stone wall
  if (isWinter) {
    ctx.strokeStyle = 'rgba(224, 242, 254, 0.72)';
    ctx.lineWidth = Math.max(1.0, 1.35 * z);
    if (!conn.ne) strokeLine(ctx, proj(insNW, insNE, waterY), proj(1 - insSE, insNE, waterY), ctx.strokeStyle, 1.2 * z);
    if (!conn.nw) strokeLine(ctx, proj(insNW, insNE, waterY), proj(insNW, 1 - insSW, waterY), ctx.strokeStyle, 1.2 * z);
  }

  // Inner dressed limestone masonry drop walls & top embankments on non-water sides
  const copingLight = isWinter ? '#e2e8f0' : '#cbd5e1';
  const copingShade = isWinter ? '#cbd5e1' : '#94a3b8';
  if (!conn.ne) {
    fillQuad(ctx, proj(insNW, insNE, bankTopY), proj(1 - insSE, insNE, bankTopY), proj(1 - insSE, insNE, waterY), proj(insNW, insNE, waterY), '#94a3b8');
    fillQuad(ctx, proj(0, 0, bankTopY), proj(1, 0, bankTopY), proj(1 - insSE, insNE, bankTopY), proj(insNW, insNE, bankTopY), copingLight, '#475569', 0.6 * z);
  }
  if (!conn.nw) {
    fillQuad(ctx, proj(insNW, insNE, bankTopY), proj(insNW, 1 - insSW, bankTopY), proj(insNW, 1 - insSW, waterY), proj(insNW, insNE, waterY), '#64748b');
    fillQuad(ctx, proj(0, 0, bankTopY), proj(insNW, insNE, bankTopY), proj(insNW, 1 - insSW, bankTopY), proj(0, 1, bankTopY), copingLight, '#475569', 0.6 * z);
  }
  if (!conn.sw) {
    fillQuad(ctx, proj(insNW, 1 - insSW, bankTopY), proj(1 - insSE, 1 - insSW, bankTopY), proj(1 - insSE, 1, bankTopY), proj(0, 1, bankTopY), copingShade, '#334155', 0.6 * z);
  }
  if (!conn.se) {
    fillQuad(ctx, proj(1 - insSE, insNE, bankTopY), proj(1, 0, bankTopY), proj(1, 1, bankTopY), proj(1 - insSE, 1 - insSW, bankTopY), copingShade, '#334155', 0.6 * z);
  }

  // Timber & iron miter lock gates on straight or dead-end channels
  const straightV = conn.ne && conn.sw && !conn.nw && !conn.se;
  const straightU = conn.nw && conn.se && !conn.ne && !conn.sw;
  if (straightV) {
    strokeLine(ctx, proj(0.14, 0.46, bankTopY - 0.3 * z), proj(0.5, 0.54, bankTopY - 0.3 * z), '#78350f', 1.7 * z);
    strokeLine(ctx, proj(0.86, 0.46, bankTopY - 0.3 * z), proj(0.5, 0.54, bankTopY - 0.3 * z), '#78350f', 1.7 * z);
    strokeLine(ctx, proj(0.14, 0.46, bankTopY - 1.1 * z), proj(0.5, 0.54, bankTopY - 1.1 * z), '#334155', 0.75 * z);
    strokeLine(ctx, proj(0.86, 0.46, bankTopY - 1.1 * z), proj(0.5, 0.54, bankTopY - 1.1 * z), '#334155', 0.75 * z);
  } else if (straightU) {
    strokeLine(ctx, proj(0.46, 0.14, bankTopY - 0.3 * z), proj(0.54, 0.5, bankTopY - 0.3 * z), '#78350f', 1.7 * z);
    strokeLine(ctx, proj(0.46, 0.86, bankTopY - 0.3 * z), proj(0.54, 0.5, bankTopY - 0.3 * z), '#78350f', 1.7 * z);
  }

  // Towpath brass bollard & canal night lamp on dry embankment corner
  if (!conn.sw && !conn.se) {
    const [lx, ly] = proj(0.9, 0.9, bankTopY);
    strokeLine(ctx, [lx, ly], [lx, ly - 4.0 * z], '#334155', 0.8 * z);
    if (nightFactor > 0.2) {
      drawNightGlowHalo(ctx, lx, ly - 4.2 * z, 4.4 * z, 0.7, '254, 240, 138', 0.45 * nightFactor);
    }
    ctx.fillStyle = nightFactor > 0.2 ? '#fef08a' : '#e2e8f0';
    ctx.beginPath();
    safeArc(ctx, lx, ly - 4.2 * z, 0.9 * z, 0, Math.PI * 2);
    ctx.fill();
  }
}

export function renderDrawbridgeLot(ac: ArchLotContext): void {
  const { ctx, proj, z, nightFactor, litWin, timeSec, season, seed } = ac;
  const isWinter = season === 'Winter';
  const isOpen = Boolean(ac.drawbridgeOpen);
  const axisAlongV = ac.facing.sw || ac.facing.ne || !(ac.facing.nw || ac.facing.se);

  // Underlying navigable canal channel
  const waterY = 0.9 * z;
  const bankTopY = -1.2 * z;
  fillQuad(ctx, proj(0.14, 0.14, waterY), proj(0.86, 0.14, waterY), proj(0.86, 0.86, waterY), proj(0.14, 0.86, waterY), nightFactor > 0.28 ? '#075985' : '#0284c7');
  const rip = Math.sin(timeSec * 2.5 + seed) * 0.05;
  strokeLine(ctx, proj(0.42 + rip, 0.48, waterY), proj(0.58 + rip, 0.52, waterY), 'rgba(186, 230, 253, 0.6)', 0.85 * z);

  // Twin dressed stone abutment piers & operator counterweight towers flanking the road span
  const drawOperatorTower = (tu0: number, tv0: number, tu1: number, tv1: number, isBack: boolean) => {
    const twH = 6.8 * z;
    drawIsoLotPrism(ctx, proj, tu0, tv0, tu1, tv1, twH, z, '#cbd5e1', '#e2e8f0', '#94a3b8', {
      yBaseOff: -bankTopY,
      shadow: false,
      floors: 1,
      winDensity: 2,
      litWin,
      nightFactor,
      seed: seed + (isBack ? 3 : 7),
    });
    const [rx, ry] = proj((tu0 + tu1) * 0.5, (tv0 + tv1) * 0.5, bankTopY - twH);
    drawPyramidRoof(ctx, rx, ry - 1.8 * z, 7.2 * z, 3.6 * z, 0, 3.2 * z, '#475569', '#1e293b', undefined, isWinter);
  };

  if (axisAlongV) {
    // Road travels along v (SW <-> NE); canal crosses along u
    // Back NE operator tower
    drawOperatorTower(0.14, 0.06, 0.32, 0.24, true);

    // Bridge approach stone abutments
    fillQuad(ctx, proj(0.32, 0.02, bankTopY - 1.0 * z), proj(0.68, 0.02, bankTopY - 1.0 * z), proj(0.68, 0.24, bankTopY - 1.0 * z), proj(0.32, 0.24, bankTopY - 1.0 * z), '#475569', '#94a3b8', 0.7 * z);
    fillQuad(ctx, proj(0.32, 0.76, bankTopY - 1.0 * z), proj(0.68, 0.76, bankTopY - 1.0 * z), proj(0.68, 0.98, bankTopY - 1.0 * z), proj(0.32, 0.98, bankTopY - 1.0 * z), '#475569', '#94a3b8', 0.7 * z);

    // Animated twin bascule leaves
    const leafY = bankTopY - 1.1 * z;
    if (!isOpen) {
      fillQuad(ctx, proj(0.34, 0.22, leafY), proj(0.66, 0.22, leafY), proj(0.66, 0.78, leafY), proj(0.34, 0.78, leafY), '#334155', '#94a3b8', 0.8 * z);
      strokeLine(ctx, proj(0.5, 0.24, leafY - 0.1 * z), proj(0.5, 0.76, leafY - 0.1 * z), '#facc15', 0.9 * z);
      strokeLine(ctx, proj(0.34, 0.5, leafY - 0.1 * z), proj(0.66, 0.5, leafY - 0.1 * z), '#64748b', 0.8 * z);
    } else {
      // Rear NE leaf raised 55 deg + front SW leaf raised 55 deg
      const liftH = 7.4 * z;
      fillQuad(ctx, proj(0.34, 0.22, leafY), proj(0.66, 0.22, leafY), proj(0.66, 0.38, leafY - liftH), proj(0.34, 0.38, leafY - liftH), '#475569', '#cbd5e1', 0.85 * z);
      fillQuad(ctx, proj(0.34, 0.62, leafY - liftH), proj(0.66, 0.62, leafY - liftH), proj(0.66, 0.78, leafY), proj(0.34, 0.78, leafY), '#334155', '#cbd5e1', 0.85 * z);
      // Lowered red/white warning barrier arms on approaches
      strokeLine(ctx, proj(0.32, 0.82, bankTopY - 2.0 * z), proj(0.68, 0.82, bankTopY - 2.0 * z), '#ef4444', 1.3 * z);
    }

    // Front SW operator tower
    drawOperatorTower(0.68, 0.76, 0.86, 0.94, false);
  } else {
    // Road travels along u (NW <-> SE); canal crosses along v
    drawOperatorTower(0.06, 0.14, 0.24, 0.32, true);
    fillQuad(ctx, proj(0.02, 0.32, bankTopY - 1.0 * z), proj(0.24, 0.32, bankTopY - 1.0 * z), proj(0.24, 0.68, bankTopY - 1.0 * z), proj(0.02, 0.68, bankTopY - 1.0 * z), '#475569', '#94a3b8', 0.7 * z);
    fillQuad(ctx, proj(0.76, 0.32, bankTopY - 1.0 * z), proj(0.98, 0.32, bankTopY - 1.0 * z), proj(0.98, 0.68, bankTopY - 1.0 * z), proj(0.76, 0.68, bankTopY - 1.0 * z), '#475569', '#94a3b8', 0.7 * z);

    const leafY = bankTopY - 1.1 * z;
    if (!isOpen) {
      fillQuad(ctx, proj(0.22, 0.34, leafY), proj(0.78, 0.34, leafY), proj(0.78, 0.66, leafY), proj(0.22, 0.66, leafY), '#334155', '#94a3b8', 0.8 * z);
      strokeLine(ctx, proj(0.24, 0.5, leafY - 0.1 * z), proj(0.76, 0.5, leafY - 0.1 * z), '#facc15', 0.9 * z);
      strokeLine(ctx, proj(0.5, 0.34, leafY - 0.1 * z), proj(0.5, 0.66, leafY - 0.1 * z), '#64748b', 0.8 * z);
    } else {
      const liftH = 7.4 * z;
      fillQuad(ctx, proj(0.22, 0.34, leafY), proj(0.38, 0.34, leafY - liftH), proj(0.38, 0.66, leafY - liftH), proj(0.22, 0.66, leafY), '#475569', '#cbd5e1', 0.85 * z);
      fillQuad(ctx, proj(0.62, 0.34, leafY - liftH), proj(0.78, 0.34, leafY), proj(0.78, 0.66, leafY), proj(0.62, 0.66, leafY - liftH), '#334155', '#cbd5e1', 0.85 * z);
      strokeLine(ctx, proj(0.82, 0.32, bankTopY - 2.0 * z), proj(0.82, 0.68, bankTopY - 2.0 * z), '#ef4444', 1.3 * z);
    }

    drawOperatorTower(0.76, 0.68, 0.94, 0.86, false);
  }

  // Pulsing warning signal beacon when drawbridge is open (especially crisp at night)
  if (isOpen) {
    const blink = Math.sin(timeSec * 6.5) > 0;
    const [wx, wy] = proj(axisAlongV ? 0.5 : 0.84, axisAlongV ? 0.84 : 0.5, bankTopY - 3.6 * z);
    if (nightFactor > 0.15) {
      drawNightGlowHalo(ctx, wx, wy, 4.5 * z, 1, '239, 68, 68', blink ? 0.55 : 0.25);
    }
    ctx.fillStyle = blink ? '#ef4444' : '#facc15';
    ctx.beginPath();
    safeArc(ctx, wx, wy, 1.1 * z, 0, Math.PI * 2);
    ctx.fill();
  }
}

// ============================================================================
// 17. R5 ERA MEGA-WONDERS (3x3 - 4x4)
// ============================================================================
function renderSolarColossus(ac: ArchLotContext, g: LotGeom): void {
  const { ctx, proj, z, nightFactor, timeSec, civColor, civAccent, season, seed } = ac;
  const { mw, mh, cu, cv, minS } = g;
  const isWinter = season === 'Winter';
  const unitScale = Math.min(2.4, 0.75 + minS * 0.42);

  // 2-stepped white marble & gold-trimmed temenos plinth
  const pad = 0.04;
  drawIsoLotPrism(ctx, proj, pad, pad, mw - pad, mh - pad, 1.6 * z, z, '#f8fafc', '#e2e8f0', '#94a3b8', {
    shadow: true,
    nightFactor,
    trimCol: '#eab308',
  });
  drawIsoLotPrism(
    ctx,
    proj,
    pad + 0.05 * mw,
    pad + 0.05 * mh,
    mw - pad - 0.05 * mw,
    mh - pad - 0.05 * mh,
    1.5 * z,
    z,
    '#fffbeb',
    '#f8fafc',
    '#cbd5e1',
    { yBaseOff: 1.6 * z, shadow: false, trimCol: '#facc15' }
  );
  const baseOff = 3.1 * z;

  if (isWinter) {
    drawSnowRoofOverlay(ctx, proj, 0.08 * mw, 0.08 * mh, 0.22 * mw, 0.22 * mh, -baseOff, z, { eaveRim: false });
    drawSnowRoofOverlay(ctx, proj, 0.78 * mw, 0.78 * mh, 0.92 * mw, 0.92 * mh, -baseOff, z, { eaveRim: false });
  }

  // Sunburst mosaic inlay radiating across central temenos floor
  const [mCx, mCy] = proj(cu, cv, -baseOff - 0.1 * z);
  for (let r = 0; r < 12; r++) {
    const a0 = (r / 12) * Math.PI * 2;
    const a1 = a0 + 0.12;
    const ru = minS * 0.34;
    fillPoly(
      ctx,
      [
        [mCx, mCy],
        proj(cu + Math.cos(a0) * ru, cv + Math.sin(a0) * ru, -baseOff - 0.1 * z),
        proj(cu + Math.cos(a1) * ru, cv + Math.sin(a1) * ru, -baseOff - 0.1 * z),
      ],
      r % 2 === 0 ? 'rgba(253, 224, 71, 0.52)' : 'rgba(245, 158, 11, 0.42)'
    );
  }

  // Twin Doric/Corinthian flanking porticos along NW and NE edges
  const portH = 9.5 * z * unitScale;
  drawIsoLotPrism(ctx, proj, 0.12 * mw, 0.12 * mh, 0.88 * mw, 0.23 * mh, portH, z, '#f8fafc', '#f1f5f9', '#cbd5e1', {
    yBaseOff: baseOff,
    shadow: false,
    trimCol: '#eab308',
    season,
  });
  drawClassicalColumnRow(
    ctx,
    proj,
    0.16 * mw,
    0.23 * mh,
    0.84 * mw,
    0.23 * mh,
    7,
    baseOff,
    portH * 0.85,
    0.9 * z,
    z,
    '#ffffff',
    '#cbd5e1',
    '#facc15'
  );
  drawIsoLotPrism(ctx, proj, 0.12 * mw, 0.23 * mh, 0.23 * mw, 0.84 * mh, portH, z, '#f8fafc', '#f1f5f9', '#cbd5e1', {
    yBaseOff: baseOff,
    shadow: false,
    trimCol: '#eab308',
    season,
  });
  drawClassicalColumnRow(
    ctx,
    proj,
    0.23 * mw,
    0.26 * mh,
    0.23 * mw,
    0.82 * mh,
    6,
    baseOff,
    portH * 0.85,
    0.9 * z,
    z,
    '#ffffff',
    '#cbd5e1',
    '#facc15'
  );

  // Central reflecting pool at forecourt
  fillQuad(
    ctx,
    proj(cu - 0.18 * mw, cv + 0.14 * mh, -baseOff - 0.15 * z),
    proj(cu + 0.18 * mw, cv + 0.14 * mh, -baseOff - 0.15 * z),
    proj(cu + 0.18 * mw, cv + 0.34 * mh, -baseOff - 0.15 * z),
    proj(cu - 0.18 * mw, cv + 0.34 * mh, -baseOff - 0.15 * z),
    nightFactor > 0.2 ? '#0369a1' : '#0284c7',
    '#facc15',
    0.9 * z
  );

  // Towering tiered bronze-and-gold pedestal (calibrating height well under 120*z)
  const pedR = minS * 0.17;
  const pedH = 12.5 * z * unitScale;
  drawTaperedPrism(
    ctx,
    proj,
    cu - pedR,
    cv - pedR,
    cu + pedR,
    cv + pedR,
    cu - pedR * 0.78,
    cv - pedR * 0.78,
    cu + pedR * 0.78,
    cv + pedR * 0.78,
    baseOff,
    pedH,
    z,
    '#facc15',
    '#f59e0b',
    '#b45309',
    '#78350f'
  );
  const drumH = 5.5 * z * unitScale;
  drawNgonFrustum(
    ctx,
    proj,
    cu,
    cv,
    pedR * 0.72,
    pedR * 0.72,
    pedR * 0.58,
    pedR * 0.58,
    baseOff + pedH,
    drumH,
    8,
    z,
    '#fef08a',
    ['#fbbf24', '#f59e0b', '#d97706', '#92400e'],
    '#78350f'
  );

  // Colossal Burnished Bronze Solar Colossus / Helios Arch & Rotating Sun-Disc!
  const figBase = baseOff + pedH + drumH;
  const [fx, fy] = proj(cu, cv, -figBase);
  const archSpan = 8.5 * z * unitScale;
  const archTop = 14.5 * z * unitScale;

  // Twin burnished bronze Helios leg/arm pillars framing the solar astrolabe
  strokeLine(ctx, [fx - archSpan * 0.45, fy], [fx - archSpan * 0.26, fy - archTop * 0.65], '#d97706', 3.2 * z);
  strokeLine(ctx, [fx + archSpan * 0.45, fy], [fx + archSpan * 0.26, fy - archTop * 0.65], '#92400e', 3.2 * z);
  // Upraised bronze arms cradling the rotating sun-disc
  strokeLine(ctx, [fx - archSpan * 0.28, fy - archTop * 0.62], [fx - archSpan * 0.52, fy - archTop * 1.05], '#f59e0b', 2.4 * z);
  strokeLine(ctx, [fx + archSpan * 0.28, fy - archTop * 0.62], [fx + archSpan * 0.52, fy - archTop * 1.05], '#b45309', 2.4 * z);
  // Bronze torso & crowned head
  ctx.fillStyle = '#f59e0b';
  ctx.fillRect(fx - 2.6 * z * unitScale, fy - archTop * 0.74, 5.2 * z * unitScale, archTop * 0.42);
  ctx.fillStyle = '#fbbf24';
  ctx.beginPath();
  safeArc(ctx, fx, fy - archTop * 0.82, 2.2 * z * unitScale, 0, Math.PI * 2);
  ctx.fill();

  // Animated rotating gilded sun-disc held aloft
  const discX = fx;
  const discY = fy - archTop * 1.18;
  const discR = 4.6 * z * unitScale;
  const pulse = 0.85 + 0.15 * Math.sin(timeSec * 3.4);
  drawNightGlowHalo(
    ctx,
    discX,
    discY,
    discR * (2.2 + nightFactor * 1.1),
    1,
    '253, 224, 71',
    (0.28 + nightFactor * 0.42) * pulse
  );

  // Rotating golden solar rays (no snow on heated solar core)
  ctx.strokeStyle = '#fef08a';
  ctx.lineWidth = Math.max(1.0, 1.35 * z);
  for (let r = 0; r < 10; r++) {
    const ang = (r / 10) * Math.PI * 2 + timeSec * 0.7;
    ctx.beginPath();
    ctx.moveTo(discX + Math.cos(ang) * discR * 0.75, discY + Math.sin(ang) * discR * 0.75);
    ctx.lineTo(discX + Math.cos(ang) * discR * 1.48, discY + Math.sin(ang) * discR * 1.48);
    ctx.stroke();
  }
  ctx.fillStyle = '#facc15';
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 0.9 * z;
  ctx.beginPath();
  safeArc(ctx, discX, discY, discR * 0.76, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = '#fefce8';
  ctx.beginPath();
  safeArc(ctx, discX, discY, discR * 0.36, 0, Math.PI * 2);
  ctx.fill();

  // 4 corner flaming bronze braziers (warm, snow-free)
  for (const [bu, bv] of [
    [0.14 * mw, 0.86 * mh],
    [0.86 * mw, 0.86 * mh],
    [0.86 * mw, 0.14 * mh],
    [0.14 * mw, 0.14 * mh],
  ] as const) {
    const [bx, by] = proj(bu, bv, -baseOff);
    drawGlowingBrazier(ctx, bx, by, z * 1.15, timeSec, '#f97316');
  }

  if (ac.festivalActive) {
    drawFestivalPlazaOverlay(ctx, proj, mw, mh, z, timeSec, nightFactor, civColor, civAccent, baseOff);
  }
  drawSeasonalPlazaAccents(ctx, proj, mw, mh, baseOff, z, season, seed);
}

function renderPoseidonHarbor(ac: ArchLotContext, g: LotGeom): void {
  const { ctx, proj, z, nightFactor, litWin, timeSec, civColor, civAccent, season, seed } = ac;
  const { mw, mh, cu, cv, minS } = g;
  const isWinter = season === 'Winter';
  const unitScale = Math.min(2.3, 0.78 + minS * 0.42);

  // Turquoise harbor lagoon basin inside U-shaped breakwater
  const lagoonCol = nightFactor > 0.25 ? '#075985' : '#0284c7';
  fillQuad(ctx, proj(0.06 * mw, 0.06 * mh, 0), proj(0.94 * mw, 0.06 * mh, 0), proj(0.94 * mw, 0.94 * mh, 0), proj(0.06 * mw, 0.94 * mh, 0), lagoonCol, '#38bdf8', 0.8 * z);
  // Animated wave glints in lagoon
  ctx.strokeStyle = 'rgba(186, 230, 253, 0.55)';
  ctx.lineWidth = Math.max(0.7, 0.9 * z);
  for (let w = 0; w < 4; w++) {
    const wu = 0.24 * mw + w * 0.16 * mw + Math.sin(timeSec * 2 + w) * 0.04;
    const wv = 0.68 * mh + (w % 2) * 0.1 * mh;
    strokeLine(ctx, proj(wu - 0.06, wv, 0), proj(wu + 0.06, wv + 0.03, 0), ctx.strokeStyle, 0.85 * z);
  }

  // U-shaped limestone & verdigris-trimmed harbor breakwater walls (NW, NE, and side moles)
  const moleH = 3.6 * z;
  const moleCol = isWinter ? '#e2e8f0' : '#f1f5f9';
  drawIsoLotPrism(ctx, proj, 0.04 * mw, 0.04 * mh, 0.96 * mw, 0.2 * mh, moleH, z, moleCol, '#cbd5e1', '#64748b', {
    shadow: true,
    trimCol: '#0d9488',
    season,
  });
  drawIsoLotPrism(ctx, proj, 0.04 * mw, 0.2 * mh, 0.2 * mw, 0.88 * mh, moleH, z, moleCol, '#cbd5e1', '#64748b', {
    shadow: false,
    trimCol: '#0d9488',
    season,
  });
  drawIsoLotPrism(ctx, proj, 0.8 * mw, 0.2 * mh, 0.96 * mw, 0.88 * mh, moleH, z, moleCol, '#cbd5e1', '#64748b', {
    shadow: false,
    trimCol: '#0d9488',
    season,
  });

  // Central inner island plinth + Colonnaded Sea-Rotunda + Teal Dome + Gilded Poseidon Trident!
  const islR = minS * 0.24;
  const islH = 2.6 * z;
  drawNgonFrustum(
    ctx,
    proj,
    cu,
    cv - 0.04 * mh,
    islR * 1.15,
    islR * 1.15,
    islR,
    islR,
    0,
    islH,
    12,
    z,
    isWinter ? '#e2e8f0' : '#f8fafc',
    ['#f8fafc', '#e2e8f0', '#94a3b8', '#64748b'],
    '#0d9488'
  );

  // Cascading water fountain arcs off the sea-rotunda terrace into the lagoon
  const [fcx, fcy] = proj(cu, cv - 0.04 * mh, -islH);
  const jetLift = (3.4 + Math.sin(timeSec * 4.2) * 0.6) * z;
  ctx.strokeStyle = 'rgba(224, 242, 254, 0.86)';
  ctx.lineWidth = Math.max(0.85, 1.1 * z);
  for (const dir of [-1, 1] as const) {
    ctx.beginPath();
    ctx.moveTo(fcx + dir * 7 * z, fcy + 2 * z);
    ctx.quadraticCurveTo(fcx + dir * 13 * z, fcy - jetLift, fcx + dir * 16 * z, fcy + 6 * z);
    ctx.stroke();
  }

  // Circular colonnaded marble rotunda
  const rotH = 8.5 * z * unitScale;
  drawNgonFrustum(
    ctx,
    proj,
    cu,
    cv - 0.04 * mh,
    islR * 0.65,
    islR * 0.65,
    islR * 0.65,
    islR * 0.65,
    islH,
    rotH,
    10,
    z,
    '#0f766e',
    ['#ffffff', '#e2e8f0', '#cbd5e1', '#64748b'],
    '#14b8a6'
  );
  drawClassicalColumnRow(
    ctx,
    proj,
    cu - islR * 0.72,
    cv - 0.04 * mh + islR * 0.45,
    cu + islR * 0.72,
    cv - 0.04 * mh + islR * 0.45,
    5,
    islH,
    rotH * 0.92,
    0.85 * z,
    z,
    '#ffffff',
    '#cbd5e1',
    '#14b8a6'
  );

  // Scalloped Aquamarine/Teal Dome + Towering Gilded Poseidon Trident
  const [dx, dy] = proj(cu, cv - 0.04 * mh, -islH - rotH);
  const domeR = 8.6 * z * unitScale;
  drawIsoDome(ctx, dx, dy - 1.5 * z, domeR * 2.1, domeR * 1.1, 0, domeR, '#14b8a6', '#0f766e', undefined, isWinter);
  // Gilded Poseidon Trident Spire rising above dome
  const triBaseY = dy - domeR - 1.5 * z;
  const triTopY = triBaseY - 11.5 * z * unitScale;
  strokeLine(ctx, [dx, triBaseY + 2 * z], [dx, triTopY], '#facc15', 1.65 * z);
  strokeLine(ctx, [dx - 3.0 * z, triTopY + 3.2 * z], [dx + 3.0 * z, triTopY + 3.2 * z], '#facc15', 1.25 * z);
  strokeLine(ctx, [dx - 3.0 * z, triTopY + 3.2 * z], [dx - 3.0 * z, triTopY + 0.6 * z], '#fef08a', 1.15 * z);
  strokeLine(ctx, [dx + 3.0 * z, triTopY + 3.2 * z], [dx + 3.0 * z, triTopY + 0.6 * z], '#eab308', 1.15 * z);

  // Twin Lighthouse Gate Pylons flanking the sea entrance (with sweeping night searchlight cones!)
  const pylonH = 14.5 * z * unitScale;
  for (const [idx, pu, pv] of [
    [0, 0.14 * mw, 0.84 * mh],
    [1, 0.86 * mw, 0.84 * mh],
  ] as const) {
    drawIsoLotPrism(ctx, proj, pu - 0.07 * mw, pv - 0.07 * mh, pu + 0.07 * mw, pv + 0.07 * mh, pylonH, z, '#f8fafc', '#ffffff', '#94a3b8', {
      yBaseOff: moleH,
      shadow: false,
      floors: 2,
      litWin,
      nightFactor,
      season,
    });
    const [lx, ly] = proj(pu, pv, -moleH - pylonH);
    drawPyramidRoof(ctx, lx, ly - 2.4 * z, 9.5 * z, 4.8 * z, 0, 4.2 * z, '#14b8a6', '#0f766e', undefined, isWinter);
    drawBannerFlag(ctx, lx, ly - 4.2 * z, 5.2 * z, z, timeSec, civColor, seed + idx * 3);

    // Lantern beacon & sweeping searchlight cone at night
    const sweep = Math.sin(timeSec * 1.1 + idx * Math.PI) * 14 * z;
    if (nightFactor > 0.18) {
      drawNightGlowHalo(ctx, lx, ly - 0.8 * z, 5.5 * z, 1, '253, 224, 71', 0.45 * nightFactor);
      ctx.fillStyle = `rgba(254, 240, 138, ${(0.14 + nightFactor * 0.18).toFixed(2)})`;
      ctx.beginPath();
      ctx.moveTo(lx, ly - 0.8 * z);
      ctx.lineTo(lx + sweep - 6 * z, ly + 22 * z);
      ctx.lineTo(lx + sweep + 6 * z, ly + 22 * z);
      ctx.closePath();
      ctx.fill();
    }
    ctx.fillStyle = nightFactor > 0.18 || litWin ? '#fef08a' : '#bae6fd';
    ctx.beginPath();
    safeArc(ctx, lx, ly - 0.8 * z, 1.4 * z, 0, Math.PI * 2);
    ctx.fill();
  }

  if (ac.festivalActive) {
    drawFestivalPlazaOverlay(ctx, proj, mw, mh, z, timeSec, nightFactor, civColor, civAccent, moleH);
  }
}

function renderTitanFoundry(ac: ArchLotContext, g: LotGeom): void {
  const { ctx, proj, z, nightFactor, litWin, timeSec, civColor, civAccent, seed, smokeStrength } = ac;
  const { mw, mh, cu, minS } = g;
  const unitScale = Math.min(2.2, 0.78 + minS * 0.4);

  // Dark basalt & gunmetal heavy plinth with hazard-yellow industrial striping
  const pad = 0.03;
  const plinthH = 2.8 * z;
  drawIsoLotPrism(ctx, proj, pad, pad, mw - pad, mh - pad, plinthH, z, '#27272a', '#3f3f46', '#18181b', {
    shadow: true,
    nightFactor,
    trimCol: '#52525b',
    snowCap: false, // Forge remains hot and snow-free!
  });

  // Hazard striping & rail freight siding along front apron
  for (let s = 0; s < 8; s++) {
    const su = 0.12 * mw + s * 0.1 * mw;
    fillQuad(
      ctx,
      proj(su, mh - 0.11 * mh, -plinthH - 0.1 * z),
      proj(su + 0.05 * mw, mh - 0.11 * mh, -plinthH - 0.1 * z),
      proj(su + 0.04 * mw, mh - 0.07 * mh, -plinthH - 0.1 * z),
      proj(su - 0.01 * mw, mh - 0.07 * mh, -plinthH - 0.1 * z),
      s % 2 === 0 ? '#eab308' : '#18181b'
    );
  }
  strokeLine(ctx, proj(0.06 * mw, mh - 0.15 * mh, -plinthH - 0.1 * z), proj(0.94 * mw, mh - 0.15 * mh, -plinthH - 0.1 * z), '#94a3b8', 1.0 * z);

  // 4 Riveted Blast-Furnace Smokestacks (back stacks first, then front)
  const stackH = 21.0 * z * unitScale;
  const stacks: readonly [number, number][] = [
    [0.18 * mw, 0.16 * mh],
    [0.82 * mw, 0.16 * mh],
    [0.18 * mw, 0.44 * mh],
    [0.82 * mw, 0.44 * mh],
  ];
  const drawBlastStack = (su: number, sv: number, idx: number) => {
    const rBot = 0.065 * minS;
    const rTop = 0.042 * minS;
    drawTaperedPrism(
      ctx,
      proj,
      su - rBot,
      sv - rBot,
      su + rBot,
      sv + rBot,
      su - rTop,
      sv - rTop,
      su + rTop,
      sv + rTop,
      plinthH,
      stackH,
      z,
      '#451a03',
      '#3f3f46',
      '#18181b',
      '#090d16'
    );
    const [sx, sy] = proj(su, sv, -plinthH - stackH);
    ctx.fillStyle = 'rgba(249, 115, 22, 0.85)';
    ctx.beginPath();
    safeEllipse(ctx, sx, sy, 2.2 * z, 1.1 * z, 0, 0, Math.PI * 2);
    ctx.fill();
    drawChimneySmoke(ctx, sx, sy - 0.8 * z, z, timeSec, seed + idx * 1.9, Math.max(1.0, smokeStrength));
    // Rising glowing ember sparks
    const emberPhase = phase01(timeSec * 0.9 + idx * 0.37);
    ctx.fillStyle = '#fde047';
    ctx.beginPath();
    safeArc(ctx, sx + Math.sin(timeSec * 5 + idx) * 2.0 * z, sy - emberPhase * 7.5 * z, 0.75 * z, 0, Math.PI * 2);
    ctx.fill();
  };
  drawBlastStack(stacks[0][0], stacks[0][1], 0);
  drawBlastStack(stacks[1][0], stacks[1][1], 1);

  // Monumental Stepped Steel Forge Cathedral (hot roofs — strictly snow-free!)
  const fU0 = 0.2 * mw;
  const fU1 = 0.8 * mw;
  const fV0 = 0.15 * mh;
  const fV1 = 0.62 * mh;
  const cathH = 11.5 * z * unitScale;
  drawIsoSawtoothBays(
    ctx,
    proj,
    fU0,
    fV0,
    fU1,
    fV1,
    3,
    cathH,
    3.5 * z,
    z,
    '#27272a',
    '#f97316',
    '#3f3f46',
    '#18181b',
    {
      yBaseOff: plinthH,
      shadow: false,
      arches: true,
      archFill: '#ea580c',
      floors: 2,
      litWin: true,
      nightFactor: Math.max(0.6, nightFactor),
      snowCap: false,
    },
    false
  );

  // Front stacks
  drawBlastStack(stacks[2][0], stacks[2][1], 2);
  drawBlastStack(stacks[3][0], stacks[3][1], 3);

  // Intense Orange-Amber Night Forge Bloom + Glowing Incandescent Crucible & Molten Pour Cascade!
  const flick = 0.86 + 0.14 * Math.sin(timeSec * 6.0);
  const [forgeX, forgeY] = proj(cu, 0.72 * mh, -plinthH);
  drawNightGlowHalo(ctx, forgeX, forgeY, 18 * z, 0.52, '249, 115, 22', (0.28 + nightFactor * 0.45) * flick);

  // Molten metal cascade pouring from central crucible down into ingot basin
  const pourU0 = cu - 0.08 * mw;
  const pourU1 = cu + 0.08 * mw;
  fillQuad(
    ctx,
    proj(pourU0, fV1, -plinthH - cathH * 0.48),
    proj(pourU1, fV1, -plinthH - cathH * 0.48),
    proj(pourU1, 0.78 * mh, -plinthH - 1.2 * z),
    proj(pourU0, 0.78 * mh, -plinthH - 1.2 * z),
    flick > 0.9 ? '#fef08a' : '#facc15',
    '#ea580c',
    0.9 * z
  );
  // Ingot basin catching molten stream
  drawIsoLotPrism(
    ctx,
    proj,
    cu - 0.18 * mw,
    0.72 * mh,
    cu + 0.18 * mw,
    0.85 * mh,
    1.8 * z,
    z,
    '#fb923c',
    '#3f3f46',
    '#18181b',
    { yBaseOff: plinthH, shadow: false, trimCol: '#fde047', snowCap: false }
  );

  // Overhead Heavy Iron Bridge-Crane spanning front yard
  const craneY = -plinthH - cathH * 0.88;
  strokeLine(ctx, proj(0.14 * mw, 0.68 * mh, -plinthH), proj(0.14 * mw, 0.68 * mh, craneY), '#f59e0b', 1.4 * z);
  strokeLine(ctx, proj(0.86 * mw, 0.68 * mh, -plinthH), proj(0.86 * mw, 0.68 * mh, craneY), '#d97706', 1.4 * z);
  strokeLine(ctx, proj(0.12 * mw, 0.68 * mh, craneY), proj(0.88 * mw, 0.68 * mh, craneY), '#f59e0b', 1.8 * z);
  const trolleyU = cu + Math.sin(timeSec * 0.8 + seed) * 0.22 * mw;
  const [tx, ty] = proj(trolleyU, 0.68 * mh, craneY);
  ctx.fillStyle = '#0f172a';
  ctx.fillRect(tx - 2.0 * z, ty - 1.0 * z, 4.0 * z, 2.0 * z);
  strokeLine(ctx, [tx, ty + 1.0 * z], [tx, ty + 6.5 * z], '#cbd5e1', 0.8 * z);
  ctx.fillStyle = litWin ? '#facc15' : '#94a3b8';
  ctx.fillRect(tx - 1.6 * z, ty + 6.2 * z, 3.2 * z, 1.6 * z);

  if (ac.festivalActive) {
    drawFestivalPlazaOverlay(ctx, proj, mw, mh, z, timeSec, nightFactor, civColor, civAccent, plinthH);
  }
}

function renderWorldTreeSanctum(ac: ArchLotContext, g: LotGeom): void {
  const { ctx, proj, z, nightFactor, timeSec, civColor, civAccent, season, seed } = ac;
  const { mw, mh, cu, cv, minS } = g;
  const isWinter = season === 'Winter';
  const [lawnTop, lawnEdge] = lawnColors(season);
  const unitScale = Math.min(2.4, 0.8 + minS * 0.36);

  // Stepped jade-limestone & emerald sanctuary terrace ringed by cyan bio-canals
  const pad = 0.03;
  const ter1H = 2.2 * z;
  drawIsoLotPrism(ctx, proj, pad, pad, mw - pad, mh - pad, ter1H, z, lawnTop, '#cbd5e1', '#64748b', {
    shadow: true,
    nightFactor,
    trimCol: '#10b981',
  });
  // Outer bio-canal water ring on terrace 1
  const canalBand = 0.08 * minS;
  fillQuad(
    ctx,
    proj(pad + 0.03 * mw, pad + 0.03 * mh, -ter1H - 0.1 * z),
    proj(mw - pad - 0.03 * mw, pad + 0.03 * mh, -ter1H - 0.1 * z),
    proj(mw - pad - 0.03 * mw, mh - pad - 0.03 * mh, -ter1H - 0.1 * z),
    proj(pad + 0.03 * mw, mh - pad - 0.03 * mh, -ter1H - 0.1 * z),
    nightFactor > 0.2 ? '#0891b2' : '#06b6d4',
    '#34d399',
    0.8 * z
  );
  // Inner sanctuary garden island terrace 2
  const ter2H = 2.0 * z;
  drawIsoLotPrism(
    ctx,
    proj,
    pad + canalBand,
    pad + canalBand,
    mw - pad - canalBand,
    mh - pad - canalBand,
    ter2H,
    z,
    lawnTop,
    lawnEdge,
    '#0f766e',
    { yBaseOff: ter1H, shadow: false, trimCol: '#34d399', season }
  );
  const baseOff = ter1H + ter2H;

  // Cascading cyan waterfalls off SW and SE outer terrace rim
  for (const [wu, wv] of [
    [cu, mh - pad - 0.02 * mh],
    [mw - pad - 0.02 * mw, cv],
  ] as const) {
    const [wx, wy] = proj(wu, wv, -ter1H);
    ctx.fillStyle = 'rgba(103, 232, 249, 0.85)';
    ctx.fillRect(wx - 2.6 * z, wy, 5.2 * z, ter1H + 1.2 * z);
  }

  // 4 Cardinal Geodesic Conservatory Shrines + Seasonal Groves
  const shrines: readonly [number, number][] = [
    [0.2 * mw, 0.2 * mh],
    [0.8 * mw, 0.2 * mh],
    [0.2 * mw, 0.8 * mh],
    [0.8 * mw, 0.8 * mh],
  ];
  for (let i = 0; i < shrines.length; i++) {
    const [su, sv] = shrines[i];
    const [sx, sy] = proj(su, sv, -baseOff);
    drawIsoDome(
      ctx,
      sx,
      sy,
      8.2 * z,
      4.1 * z,
      1.2 * z,
      4.0 * z,
      nightFactor > 0.2 ? 'rgba(52, 211, 153, 0.65)' : 'rgba(167, 243, 208, 0.72)',
      'rgba(6, 182, 212, 0.55)',
      '#facc15',
      isWinter
    );
    const [tx, ty] = proj(su + (su < cu ? 0.09 : -0.09) * mw, sv, -baseOff);
    drawMiniTree(ctx, tx, ty, 2.7, z, season, seed + i * 2);
  }

  // Colossal World-Tree: Gnarled Silver-Barked Root Buttresses & Ribbed Trunk (height calibrated < 80*z)
  const [tcx, tcy] = proj(cu, cv, -baseOff);
  for (const [du, dv, col] of [
    [-0.14 * mw, -0.04 * mh, '#a8a29e'],
    [0.14 * mw, -0.04 * mh, '#78716c'],
    [-0.12 * mw, 0.12 * mh, '#d6d3d1'],
    [0.12 * mw, 0.12 * mh, '#a8a29e'],
  ] as const) {
    const [rx, ry] = proj(cu + du, cv + dv, -baseOff);
    fillPoly(
      ctx,
      [
        [tcx, tcy - 8.5 * z * unitScale],
        [rx, ry],
        [tcx, tcy + 1.5 * z],
      ],
      col,
      '#57534e',
      0.7 * z
    );
  }

  const trunkH = 17.8 * z * unitScale;
  const trunkR = 0.075 * minS;
  drawTaperedPrism(
    ctx,
    proj,
    cu - trunkR,
    cv - trunkR,
    cu + trunkR,
    cv + trunkR,
    cu - trunkR * 0.65,
    cv - trunkR * 0.65,
    cu + trunkR * 0.65,
    cv + trunkR * 0.65,
    baseOff,
    trunkH,
    z,
    '#d6d3d1',
    '#e7e5e4',
    '#78716c',
    '#44403c'
  );

  // Bioluminescent astral veins along World-Tree trunk pulsing at night
  const veinPulse = 0.65 + 0.35 * Math.sin(timeSec * 2.4);
  strokeLine(
    ctx,
    proj(cu - trunkR * 0.35, cv + trunkR * 0.85, -baseOff - 1.5 * z),
    proj(cu + trunkR * 0.15, cv + trunkR * 0.65, -baseOff - trunkH * 0.92),
    `rgba(52, 211, 153, ${(0.55 + nightFactor * 0.4) * veinPulse})`,
    1.25 * z
  );

  // Multi-tiered seasonal canopy spheres
  const canopyBaseY = tcy - trunkH;
  const canopyPalette: readonly [string, string, string] =
    season === 'Spring'
      ? ['#9d174d', '#f472b6', '#fce7f3']
      : season === 'Autumn'
        ? ['#9a3412', '#ea580c', '#facc15']
        : season === 'Winter'
          ? ['#1e3a34', '#4d7c6f', '#e0f2fe']
          : ['#14532d', '#10b981', '#6ee7b7'];

  const lobes: readonly [number, number, number][] = [
    [-10.5 * z * unitScale, 2.5 * z, 9.2 * z * unitScale],
    [10.5 * z * unitScale, 2.5 * z, 9.2 * z * unitScale],
    [-5.8 * z * unitScale, -4.5 * z * unitScale, 10.6 * z * unitScale],
    [5.8 * z * unitScale, -4.5 * z * unitScale, 10.6 * z * unitScale],
    [0, -9.0 * z * unitScale, 12.0 * z * unitScale],
  ];
  for (const [ox, oy, r] of lobes) {
    ctx.fillStyle = canopyPalette[0];
    ctx.beginPath();
    safeArc(ctx, tcx + ox + 1.1 * z, canopyBaseY + oy + 1.2 * z, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = canopyPalette[1];
    ctx.beginPath();
    safeArc(ctx, tcx + ox, canopyBaseY + oy, r * 0.94, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = canopyPalette[2];
    ctx.beginPath();
    safeArc(ctx, tcx + ox - r * 0.25, canopyBaseY + oy - r * 0.28, r * 0.48, 0, Math.PI * 2);
    ctx.fill();
    if (isWinter) {
      ctx.fillStyle = 'rgba(248, 250, 252, 0.88)';
      ctx.beginPath();
      safeEllipse(ctx, tcx + ox - r * 0.1, canopyBaseY + oy - r * 0.56, r * 0.62, r * 0.3, -0.1, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // Bioluminescent astral canopy motes orbiting the World-Tree
  for (let m = 0; m < 7; m++) {
    const ang = timeSec * 1.1 + (m * Math.PI * 2) / 7;
    const mx = tcx + Math.cos(ang) * 16.5 * z * unitScale;
    const my = canopyBaseY - 4.5 * z * unitScale + Math.sin(ang * 1.4) * 8.5 * z * unitScale;
    if (nightFactor > 0.15) {
      drawNightGlowHalo(ctx, mx, my, 3.2 * z, 1, m % 2 === 0 ? '52, 211, 153' : '192, 132, 252', 0.48 * nightFactor);
    }
    ctx.fillStyle = m % 2 === 0 ? '#6ee7b7' : '#e9d5ff';
    ctx.beginPath();
    safeArc(ctx, mx, my, 1.05 * z, 0, Math.PI * 2);
    ctx.fill();
  }

  drawSeasonalPlazaAccents(ctx, proj, mw, mh, baseOff, z, season, seed);
  if (ac.festivalActive) {
    drawFestivalPlazaOverlay(ctx, proj, mw, mh, z, timeSec, nightFactor, civColor, civAccent, baseOff);
  }
}

// ============================================================================
// 18. R5 UPGRADED CIVIC LANDMARKS (1x1 and Multi-Tile)
// ============================================================================
function renderTownHall(ac: ArchLotContext, g: LotGeom): void {
  const { ctx, proj, z, era, nightFactor, litWin, timeSec, civColor, civAccent, season, seed } = ac;
  const { mw, mh, cu, minS, hScale, isMulti, isGrand } = g;
  const isWinter = season === 'Winter';

  const pad = isMulti ? 0.12 : 0.08;
  const baseH = 1.6 * z;
  drawIsoLotPrism(ctx, proj, pad, pad, mw - pad, mh - pad, baseH, z, isWinter ? '#e2e8f0' : '#ede6d8', '#cbd5e1', '#94a3b8', {
    shadow: true,
    nightFactor,
    trimCol: '#eab308',
  });

  if (era === 1) {
    // Era 1: Timber-and-stone Chieftain Longhouse with carved totem pillars & warm hearth brazier
    const hallH = (7.2 + ac.level * 0.9) * z * hScale;
    const roofH = 5.4 * z * hScale;
    drawIsoLotGable(
      ctx,
      proj,
      pad + 0.06 * mw,
      pad + 0.06 * mh,
      mw - pad - 0.06 * mw,
      mh - pad - 0.16 * mh,
      hallH,
      roofH,
      z,
      '#b45309',
      '#78350f',
      '#d6b48a',
      '#a67c52',
      {
        yBaseOff: baseH,
        shadow: false,
        floors: 1,
        winDensity: 2.6,
        litWin: true,
        nightFactor: Math.max(0.4, nightFactor),
        chimney: true,
        season,
      }
    );
    for (const tu of [cu - 0.16 * mw, cu + 0.16 * mw]) {
      const [tx, ty] = proj(tu, mh - pad - 0.1 * mh, -baseH);
      strokeLine(ctx, [tx, ty], [tx, ty - 5.2 * z], '#78350f', 1.6 * z);
      ctx.fillStyle = civColor;
      ctx.fillRect(tx - 1.0 * z, ty - 4.4 * z, 2.0 * z, 1.3 * z);
    }
    const [bx, by] = proj(cu, mh - pad - 0.05 * mh, -baseH);
    drawGlowingBrazier(ctx, bx, by, z * 0.85, timeSec, '#f97316');
  } else if (era <= 3) {
    // Era 2-3: Neoclassical / Beaux-Arts Capitol with winged facade, portico, copper/gilt dome & flag
    const wU0 = pad + 0.04 * mw;
    const wU1 = mw - pad - 0.04 * mw;
    const wV0 = pad + 0.06 * mh;
    const wV1 = mh - pad - 0.14 * mh;
    const wallH = (10.5 + ac.level * 1.4) * z * hScale;

    drawIsoLotPrism(ctx, proj, wU0, wV0, wU1, wV1, wallH, z, '#f8fafc', '#f1ede4', '#cbd5e1', {
      yBaseOff: baseH,
      shadow: false,
      floors: 2,
      winDensity: 3.4,
      litWin,
      nightFactor,
      seed,
      arches: true,
      archFill: litWin ? '#fde68a' : '#1e293b',
      quoins: true,
      season,
    });
    // Classical columned portico on front SW facade
    drawClassicalColumnRow(
      ctx,
      proj,
      cu - 0.22 * mw,
      wV1 + 0.02 * mh,
      cu + 0.22 * mw,
      wV1 + 0.02 * mh,
      isMulti ? 6 : 4,
      baseH,
      wallH * 0.86,
      0.85 * z,
      z,
      '#ffffff',
      '#cbd5e1',
      '#facc15'
    );

    // Central rotunda drum + copper/gilded dome
    const [dx, dy] = proj(cu, (wV0 + wV1) * 0.5, -baseH - wallH);
    const domeR = (isMulti ? 7.2 : 4.8) * z * (0.85 + minS * 0.15);
    drawIsoDome(
      ctx,
      dx,
      dy,
      domeR * 2.1,
      domeR * 1.1,
      2.2 * z,
      domeR,
      era === 3 ? '#14b8a6' : '#eab308',
      era === 3 ? '#0f766e' : '#a16207',
      '#fef08a',
      isWinter
    );
    drawBannerFlag(ctx, dx, dy - domeR * 1.45, 5.4 * z, z, timeSec, civColor, seed);

    if (isGrand) {
      // Flanking civic clocktower on grand 2x2+ Capitol campuses
      const ctU0 = mw - pad - 0.22 * mw;
      const ctH = wallH * 1.45;
      drawIsoLotPrism(ctx, proj, ctU0, wV0, mw - pad - 0.02 * mw, wV0 + 0.2 * mh, ctH, z, '#cbd5e1', '#f8fafc', '#94a3b8', {
        yBaseOff: baseH,
        shadow: false,
        floors: 3,
        litWin,
        nightFactor,
      });
      const [cx, cy] = proj(ctU0 + 0.1 * mw, wV0 + 0.1 * mh, -baseH - ctH);
      drawPyramidRoof(ctx, cx, cy - 1.8 * z, 7.2 * z, 3.6 * z, 0, 4.2 * z, '#14b8a6', '#0f766e', undefined, isWinter);
    }
  } else {
    // Era 4-5: Monumental Modern / Astral Civic Citadel
    const cU0 = pad + 0.05 * mw;
    const cU1 = mw - pad - 0.05 * mw;
    const cV0 = pad + 0.06 * mh;
    const cV1 = mh - pad - 0.12 * mh;
    const mainH = (14.5 + ac.level * 1.8) * z * hScale;
    const glassL = era >= 5 ? '#c4b5fd' : '#7dd3fc';
    const glassR = era >= 5 ? '#6d28d9' : '#0284c7';

    drawIsoLotPrism(ctx, proj, cU0, cV0, cU1, cV1, mainH, z, '#e0f2fe', '#f8fafc', '#94a3b8', {
      yBaseOff: baseH,
      shadow: false,
      floors: 4,
      winDensity: 3.6,
      litWin,
      nightFactor,
      seed,
      dayGlassL: glassL,
      dayGlassR: glassR,
      windowPattern: 'strips',
      arches: true,
      awningCol: civColor,
      season,
    });
    // Stepped upper council rotunda + astral orbital ring finial
    const rH = 5.4 * z * hScale;
    drawNgonFrustum(
      ctx,
      proj,
      cu,
      (cV0 + cV1) * 0.5,
      0.22 * minS,
      0.22 * minS,
      0.19 * minS,
      0.19 * minS,
      baseH + mainH,
      rH,
      10,
      z,
      '#38bdf8',
      ['#e0f2fe', glassL, glassR, '#1e3a8a'],
      '#facc15'
    );
    const [dx, dy] = proj(cu, (cV0 + cV1) * 0.5, -baseH - mainH - rH);
    drawIsoDome(ctx, dx, dy, 9.2 * z, 4.6 * z, 0, 4.2 * z, era >= 5 ? '#8b5cf6' : '#0ea5e9', '#312e81', '#fde047', isWinter);
    ctx.strokeStyle = 'rgba(253, 224, 71, 0.85)';
    ctx.lineWidth = Math.max(0.85, 1.15 * z);
    ctx.beginPath();
    safeEllipse(ctx, dx, dy - 5.2 * z, 5.5 * z, 2.2 * z, 0, 0, Math.PI * 2);
    ctx.stroke();
    drawBannerFlag(ctx, dx, dy - 6.8 * z, 5.8 * z, z, timeSec, civColor, seed);
  }

  if (ac.festivalActive) {
    drawFestivalPlazaOverlay(ctx, proj, mw, mh, z, timeSec, nightFactor, civColor, civAccent, baseH);
  }
}

function renderHospital(ac: ArchLotContext, g: LotGeom): void {
  const { ctx, proj, z, nightFactor, litWin, timeSec, civColor, civAccent, season, seed } = ac;
  const { mw, mh, minS, hScale, isGrand } = g;
  const isWinter = season === 'Winter';

  const pad = g.isMulti ? 0.12 : 0.08;
  const podH = 1.4 * z;
  drawIsoLotPrism(ctx, proj, pad, pad, mw - pad, mh - pad, podH, z, isWinter ? '#f1f5f9' : '#e2e8f0', '#cbd5e1', '#94a3b8', {
    shadow: true,
    nightFactor,
  });

  // Lower clinical wing with red ambulance portico awning
  const wingH = (6.2 + ac.level * 0.8) * z * hScale;
  const wU0 = pad + 0.02 * mw;
  const wU1 = isGrand ? 0.62 * mw : mw - pad - 0.02 * mw;
  const wV0 = pad + 0.04 * mh;
  const wV1 = mh - pad - 0.1 * mh;
  drawIsoLotPrism(ctx, proj, wU0, wV0, wU1, wV1, wingH, z, '#f8fafc', '#ffffff', '#cbd5e1', {
    yBaseOff: podH,
    shadow: false,
    floors: 2,
    winDensity: 3.4,
    litWin,
    nightFactor,
    seed,
    arches: true,
    awningCol: '#dc2626',
    dayGlassL: '#7dd3fc',
    dayGlassR: '#0284c7',
    season,
  });

  // Stepped cerulean-glass inpatient ward tower
  const twU0 = wU0 + 0.06 * mw;
  const twU1 = wU1 - 0.06 * mw;
  const twV0 = wV0 + 0.04 * mh;
  const twV1 = wV1 - 0.12 * mh;
  const twH = (9.5 + ac.level * 1.4) * z * hScale;
  drawIsoLotPrism(ctx, proj, twU0, twV0, twU1, twV1, twH, z, '#e2e8f0', '#f1f5f9', '#94a3b8', {
    yBaseOff: podH + wingH,
    shadow: false,
    floors: 3 + ac.level,
    winDensity: 3.6,
    litWin,
    nightFactor,
    seed: seed + 5,
    dayGlassL: '#38bdf8',
    dayGlassR: '#0369a1',
    windowPattern: 'office',
    parapetDeckCol: '#64748b',
    season,
  });

  // Crimson cross helipad on main ward tower roof + pulsing night perimeter LEDs
  const [hx, hy] = proj((twU0 + twU1) * 0.5, (twV0 + twV1) * 0.5, -podH - wingH - twH);
  const padR = Math.max(3.6, 4.6 * z * Math.min(1.5, minS * 0.65));
  ctx.fillStyle = '#f8fafc';
  ctx.strokeStyle = '#dc2626';
  ctx.lineWidth = Math.max(0.8, 1.0 * z);
  ctx.beginPath();
  safeEllipse(ctx, hx, hy, padR, padR * 0.52, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = '#dc2626';
  ctx.fillRect(hx - padR * 0.52, hy - 0.65 * z, padR * 1.04, 1.3 * z);
  ctx.fillRect(hx - 0.75 * z, hy - padR * 0.34, 1.5 * z, padR * 0.68);
  if (nightFactor > 0.18) {
    const blink = Math.sin(timeSec * 4.8) > 0;
    for (const [dx, dy] of [
      [-padR * 0.85, 0],
      [padR * 0.85, 0],
      [0, -padR * 0.44],
      [0, padR * 0.44],
    ] as const) {
      ctx.fillStyle = blink ? '#facc15' : '#ef4444';
      ctx.beginPath();
      safeArc(ctx, hx + dx, hy + dy, 0.75 * z, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // Front facade red medical cross emblem
  const [cx, cy] = proj((wU0 + wU1) * 0.5, wV1, -podH - wingH * 0.68);
  ctx.fillStyle = '#dc2626';
  ctx.fillRect(cx - 2.2 * z, cy - 0.7 * z, 4.4 * z, 1.4 * z);
  ctx.fillRect(cx - 0.7 * z, cy - 2.2 * z, 1.4 * z, 4.4 * z);

  // Adjacent research wing & elevated skybridge on multi-tile 2x2+ hospital campuses
  if (isGrand) {
    const rwU0 = 0.68 * mw;
    const rwU1 = mw - pad - 0.02 * mw;
    const rwH = wingH * 1.35;
    drawIsoLotPrism(ctx, proj, rwU0, wV0 + 0.06 * mh, rwU1, wV1 - 0.04 * mh, rwH, z, '#cbd5e1', '#e2e8f0', '#94a3b8', {
      yBaseOff: podH,
      shadow: false,
      floors: 3,
      litWin,
      nightFactor,
      seed: seed + 13,
      dayGlassL: '#7dd3fc',
      dayGlassR: '#0284c7',
      season,
    });
    // Elevated glazed skybridge connecting ward tower & research wing
    drawIsoLotPrism(
      ctx,
      proj,
      wU1 - 0.02 * mw,
      0.34 * mh,
      rwU0 + 0.02 * mw,
      0.46 * mh,
      2.6 * z,
      z,
      '#cbd5e1',
      litWin ? '#fde68a' : '#7dd3fc',
      '#0369a1',
      { yBaseOff: podH + wingH * 0.85, shadow: false, season }
    );
  }

  if (ac.festivalActive) {
    drawFestivalPlazaOverlay(ctx, proj, mw, mh, z, timeSec, nightFactor, civColor, civAccent, podH);
  }
}

function renderUniversity(ac: ArchLotContext, g: LotGeom): void {
  const { ctx, proj, z, nightFactor, litWin, timeSec, civColor, civAccent, season, seed } = ac;
  const { mw, mh, cu, minS, hScale, isMulti, isGrand } = g;
  const isWinter = season === 'Winter';
  const [lawnTop, lawnEdge] = lawnColors(season);

  const pad = isMulti ? 0.12 : 0.08;
  const baseH = 1.3 * z;
  drawIsoLotPrism(ctx, proj, pad, pad, mw - pad, mh - pad, baseH, z, lawnTop, lawnEdge, '#1e3a2f', {
    shadow: true,
    nightFactor,
  });

  // Stone quad pathway
  fillQuad(
    ctx,
    proj(cu - 0.09 * mw, 0.42 * mh, -baseH - 0.1 * z),
    proj(cu + 0.09 * mw, 0.42 * mh, -baseH - 0.1 * z),
    proj(cu + 0.09 * mw, mh - pad, -baseH - 0.1 * z),
    proj(cu - 0.09 * mw, mh - pad, -baseH - 0.1 * z),
    '#e7e0d0'
  );

  // Rear Georgian/Gothic Brick & Limestone Great Hall
  const hallU0 = pad + 0.02 * mw;
  const hallU1 = mw - pad - 0.02 * mw;
  const hallV0 = pad + 0.02 * mh;
  const hallV1 = 0.46 * mh;
  const hallH = (10.2 + ac.level * 1.2) * z * hScale;
  const roofH = 4.2 * z * hScale;
  drawIsoLotGable(
    ctx,
    proj,
    hallU0,
    hallV0,
    hallU1,
    hallV1,
    hallH,
    roofH,
    z,
    '#334155',
    '#1e293b',
    '#b94a32',
    '#7c2d12',
    {
      yBaseOff: baseH,
      shadow: false,
      floors: 2,
      winDensity: 3.4,
      litWin,
      nightFactor,
      seed,
      arches: true,
      archFill: litWin ? '#fde68a' : '#1e293b',
      quoins: true,
      season,
    }
  );

  // Central Verdigris Copper Dome atop Great Hall
  const [dx, dy] = proj(cu, (hallV0 + hallV1) * 0.5, -baseH - hallH - roofH * 0.65);
  const domeR = (isMulti ? 6.4 : 4.2) * z * (0.85 + minS * 0.12);
  drawIsoDome(ctx, dx, dy, domeR * 2.0, domeR * 1.0, 0, domeR, '#14b8a6', '#0f766e', '#facc15', isWinter);

  // Tall Stone Belfry Clocktower with illuminated night clock face
  const clkU0 = hallU1 - 0.22 * mw;
  const clkU1 = hallU1 - 0.02 * mw;
  const clkV0 = hallV0 + 0.02 * mh;
  const clkV1 = hallV0 + 0.22 * mh;
  const clkH = hallH * 1.48;
  drawIsoLotPrism(ctx, proj, clkU0, clkV0, clkU1, clkV1, clkH, z, '#e2e8f0', '#e7dac3', '#a89a82', {
    yBaseOff: baseH,
    shadow: false,
    floors: 3,
    litWin,
    nightFactor,
    seed: seed + 11,
  });
  const [bx, by] = proj((clkU0 + clkU1) * 0.5, (clkV0 + clkV1) * 0.5, -baseH - clkH);
  drawPyramidRoof(ctx, bx, by - 1.7 * z, 6.8 * z, 3.4 * z, 0, 5.2 * z, '#14b8a6', '#0f766e', undefined, isWinter);
  // Illuminated clock dial
  const [cfx, cfy] = proj((clkU0 + clkU1) * 0.5, clkV1, -baseH - clkH * 0.82);
  if (nightFactor > 0.2 || litWin) {
    drawNightGlowHalo(ctx, cfx, cfy, 3.6 * z, 1, '254, 240, 138', 0.45);
  }
  ctx.fillStyle = '#fefce8';
  ctx.strokeStyle = '#78350f';
  ctx.lineWidth = 0.7 * z;
  ctx.beginPath();
  safeArc(ctx, cfx, cfy, 1.65 * z, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  // Flanking academic wings on multi-tile 2x2+ quadrangle campuses
  if (isGrand) {
    for (const [wu0, wu1] of [
      [pad + 0.02 * mw, pad + 0.24 * mw],
      [mw - pad - 0.24 * mw, mw - pad - 0.02 * mw],
    ] as const) {
      drawIsoLotGable(
        ctx,
        proj,
        wu0,
        hallV1 - 0.02 * mh,
        wu1,
        mh - pad - 0.06 * mh,
        hallH * 0.72,
        roofH * 0.72,
        z,
        '#475569',
        '#1e293b',
        '#c26b4a',
        '#7c2d12',
        { yBaseOff: baseH, shadow: false, floors: 2, arches: true, litWin, nightFactor, season }
      );
    }
    const [fx, fy] = proj(cu, 0.72 * mh, -baseH);
    drawFountain(ctx, fx, fy, z * 0.92, timeSec, nightFactor);
    const [t1x, t1y] = proj(cu - 0.16 * mw, 0.72 * mh, -baseH);
    const [t2x, t2y] = proj(cu + 0.16 * mw, 0.72 * mh, -baseH);
    drawMiniTree(ctx, t1x, t1y, 2.5, z, season, seed);
    drawMiniTree(ctx, t2x, t2y, 2.5, z, season, seed + 3);
  } else {
    const [tx, ty] = proj(pad + 0.14 * mw, mh - pad - 0.14 * mh, -baseH);
    drawMiniTree(ctx, tx, ty, 2.3, z, season, seed);
  }

  drawSeasonalPlazaAccents(ctx, proj, mw, mh, baseH, z, season, seed);
  if (ac.festivalActive) {
    drawFestivalPlazaOverlay(ctx, proj, mw, mh, z, timeSec, nightFactor, civColor, civAccent, baseH);
  }
}

function renderPark(ac: ArchLotContext, g: LotGeom): void {
  const { ctx, proj, z, nightFactor, timeSec, civColor, civAccent, season, seed, archStyle } = ac;
  const { mw, mh, cu, cv, minS, isMulti } = g;
  const isWinter = season === 'Winter';
  const [lawnTop, lawnEdge] = lawnColors(season);

  const pad = isMulti ? 0.12 : 0.06;
  const baseH = 1.0 * z;
  drawIsoLotPrism(ctx, proj, pad, pad, mw - pad, mh - pad, baseH, z, lawnTop, lawnEdge, '#143824', {
    shadow: true,
    nightFactor,
    trimCol: '#cbd5e1',
  });

  // Stone-curbed cross walkways
  fillQuad(
    ctx,
    proj(cu - 0.08 * mw, pad + 0.02, -baseH - 0.1 * z),
    proj(cu + 0.08 * mw, pad + 0.02, -baseH - 0.1 * z),
    proj(cu + 0.08 * mw, mh - pad - 0.02, -baseH - 0.1 * z),
    proj(cu - 0.08 * mw, mh - pad - 0.02, -baseH - 0.1 * z),
    '#e7e0d0'
  );
  fillQuad(
    ctx,
    proj(pad + 0.02, cv - 0.08 * mh, -baseH - 0.1 * z),
    proj(mw - pad - 0.02, cv - 0.08 * mh, -baseH - 0.1 * z),
    proj(mw - pad - 0.02, cv + 0.08 * mh, -baseH - 0.1 * z),
    proj(pad + 0.02, cv + 0.08 * mh, -baseH - 0.1 * z),
    '#e7e0d0'
  );

  // Seasonal flowerbeds / winter frosted evergreen hedges
  const bedCol =
    season === 'Spring' ? '#f472b6' : season === 'Autumn' ? '#d97706' : season === 'Winter' ? '#4f7a6f' : '#facc15';
  for (const [bu, bv] of [
    [cu - 0.18 * mw, cv + 0.18 * mh],
    [cu + 0.18 * mw, cv - 0.18 * mh],
  ] as const) {
    const [fx, fy] = proj(bu, bv, -baseH - 0.15 * z);
    ctx.fillStyle = isWinter ? '#335c52' : '#166534';
    ctx.beginPath();
    safeEllipse(ctx, fx, fy, 3.2 * z, 1.6 * z, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = isWinter ? '#e2e8f0' : bedCol;
    ctx.beginPath();
    safeArc(ctx, fx - 0.9 * z, fy - 0.3 * z, 0.75 * z, 0, Math.PI * 2);
    safeArc(ctx, fx + 0.9 * z, fy + 0.2 * z, 0.75 * z, 0, Math.PI * 2);
    ctx.fill();
  }

  // Central ornate marble fountain
  const [fcx, fcy] = proj(cu, cv, -baseH);
  drawFountain(ctx, fcx, fcy, z * clamp(minS * 0.55, 0.72, 1.25), timeSec, nightFactor);

  // Bandstand Gazebo on multi-tile parks or alternate 1x1 park variants
  if (isMulti || archStyle % 2 === 1) {
    const [gx, gy] = proj(pad + 0.17 * mw, pad + 0.17 * mh, -baseH);
    drawIsoCylinder(ctx, gx, gy, 3.8 * z, 1.9 * z, 1.2 * z, '#e7e0d0', '#cbd5e1', '#94a3b8');
    strokeLine(ctx, [gx - 2.6 * z, gy - 1.2 * z], [gx - 2.6 * z, gy - 4.8 * z], '#78350f', 0.8 * z);
    strokeLine(ctx, [gx + 2.6 * z, gy - 1.2 * z], [gx + 2.6 * z, gy - 4.8 * z], '#78350f', 0.8 * z);
    drawPyramidRoof(ctx, gx, gy - 1.2 * z - 2.15 * z, 8.6 * z, 4.3 * z, 3.6 * z, 3.4 * z, '#14b8a6', '#0f766e', undefined, isWinter);
  }

  // Seasonal park tree groves
  for (const [idx, tu, tv] of [
    [0, pad + 0.18 * mw, mh - pad - 0.18 * mh],
    [1, mw - pad - 0.18 * mw, pad + 0.18 * mh],
    [2, mw - pad - 0.18 * mw, mh - pad - 0.18 * mh],
  ] as const) {
    const [tx, ty] = proj(tu, tv, -baseH);
    drawMiniTree(ctx, tx, ty, isMulti ? 2.8 : 2.3, z, season, seed + idx);
  }

  // Night plaza lamps
  const [lx, ly] = proj(cu + 0.13 * mw, mh - pad - 0.08 * mh, -baseH);
  drawPlazaLamp(ctx, lx, ly, z, nightFactor);

  drawSeasonalPlazaAccents(ctx, proj, mw, mh, baseH, z, season, seed);
  if (ac.festivalActive) {
    drawFestivalPlazaOverlay(ctx, proj, mw, mh, z, timeSec, nightFactor, civColor, civAccent, baseH);
  }
}

function renderTransitDepot(ac: ArchLotContext, g: LotGeom): void {
  const { ctx, proj, z, nightFactor, litWin, timeSec, civColor, civAccent, season, seed, archStyle } = ac;
  const { mw, mh, hScale, isMulti } = g;
  const isWinter = season === 'Winter';
  const trimCol = archStyle % 3 === 1 ? '#dc2626' : archStyle % 3 === 2 ? '#0f766e' : '#0284c7';

  const pad = isMulti ? 0.12 : 0.06;
  const apronH = 1.2 * z;
  drawIsoLotPrism(ctx, proj, pad, pad, mw - pad, mh - pad, apronH, z, '#475569', '#334155', '#1e293b', {
    shadow: true,
    nightFactor,
    trimCol: '#eab308',
  });

  // Bus turnaround apron lane dashes
  for (let d = 0; d < 4; d++) {
    const du = pad + 0.12 * mw + d * 0.18 * mw;
    strokeLine(ctx, proj(du, mh - pad - 0.1 * mh, -apronH - 0.1 * z), proj(du + 0.08 * mw, mh - pad - 0.1 * mh, -apronH - 0.1 * z), '#facc15', 0.85 * z);
  }

  // Sawtooth / barrel-roofed bus & tram barn
  const barnU0 = pad + 0.04 * mw;
  const barnU1 = mw - pad - 0.04 * mw;
  const barnV0 = pad + 0.04 * mh;
  const barnV1 = 0.64 * mh;
  const barnH = (6.8 + ac.level * 0.8) * z * hScale;
  drawIsoSawtoothBays(
    ctx,
    proj,
    barnU0,
    barnV0,
    barnU1,
    barnV1,
    isMulti ? 3 : 2,
    barnH,
    2.8 * z,
    z,
    trimCol,
    litWin ? '#fde68a' : '#bae6fd',
    '#e2e8f0',
    '#94a3b8',
    {
      yBaseOff: apronH,
      shadow: false,
      arches: true,
      archFill: '#0f172a',
      floors: 1,
      litWin,
      nightFactor,
      seed,
      season,
    },
    isWinter
  );

  // Illuminated rooftop dispatcher booth + BUS/TRAM marquee bar
  const [mx0, my0] = proj(barnU0 + 0.18 * mw, barnV1, -apronH - barnH - 1.2 * z);
  const [mx1, my1] = proj(barnU1 - 0.18 * mw, barnV1, -apronH - barnH - 1.2 * z);
  if (nightFactor > 0.2) {
    drawNightGlowHalo(ctx, (mx0 + mx1) * 0.5, (my0 + my1) * 0.5, 8.5 * z, 0.55, '250, 204, 21', 0.36 * nightFactor);
  }
  strokeLine(ctx, [mx0, my0], [mx1, my1], '#0f172a', 2.6 * z);
  strokeLine(ctx, [mx0, my0], [mx1, my1], litWin || nightFactor > 0.2 ? '#fef08a' : '#facc15', 1.4 * z);

  // Parked micro-buses on multi-tile turnaround apron
  if (isMulti) {
    for (const bu of [0.28 * mw, 0.62 * mw]) {
      const [bx, by] = proj(bu, mh - pad - 0.14 * mh, -apronH);
      ctx.fillStyle = trimCol;
      ctx.fillRect(bx - 2.6 * z, by - 2.0 * z, 5.2 * z, 2.0 * z);
      ctx.fillStyle = '#bae6fd';
      ctx.fillRect(bx - 1.8 * z, by - 1.7 * z, 3.6 * z, 0.9 * z);
    }
  }

  if (ac.festivalActive) {
    drawFestivalPlazaOverlay(ctx, proj, mw, mh, z, timeSec, nightFactor, civColor, civAccent, apronH);
  }
}

function renderMetroStation(ac: ArchLotContext, g: LotGeom): void {
  const { ctx, proj, z, nightFactor, litWin, timeSec, civColor, civAccent, season } = ac;
  const { mw, mh, cu, isMulti } = g;
  const isWinter = season === 'Winter';

  const pad = isMulti ? 0.12 : 0.08;
  const plazaH = 1.2 * z;
  drawIsoLotPrism(ctx, proj, pad, pad, mw - pad, mh - pad, plazaH, z, isWinter ? '#e2e8f0' : '#cbd5e1', '#94a3b8', '#64748b', {
    shadow: true,
    nightFactor,
    trimCol: '#0d9488',
  });

  // Sunken subway stairwell mouth with warm underground glow at night
  const stU0 = cu - 0.2 * mw;
  const stU1 = cu + 0.2 * mw;
  const stV0 = 0.28 * mh;
  const stV1 = 0.68 * mh;
  fillQuad(
    ctx,
    proj(stU0, stV0, -plazaH),
    proj(stU1, stV0, -plazaH),
    proj(stU1, stV1, -plazaH),
    proj(stU0, stV1, -plazaH),
    nightFactor > 0.2 || litWin ? '#0f172a' : '#1e293b',
    '#14b8a6',
    0.9 * z
  );
  if (nightFactor > 0.18 || litWin) {
    const [sx, sy] = proj(cu, (stV0 + stV1) * 0.5, -plazaH);
    drawNightGlowHalo(ctx, sx, sy, 8.2 * z, 0.55, '56, 189, 248', 0.35 + nightFactor * 0.3);
  }

  // Curved Art Nouveau verdigris-iron & glazed glass canopy over stairwell
  drawIsoLotGable(
    ctx,
    proj,
    stU0 - 0.04 * mw,
    stV0 - 0.04 * mh,
    stU1 + 0.04 * mw,
    stV1 + 0.04 * mh,
    3.6 * z,
    3.2 * z,
    z,
    litWin || nightFactor > 0.2 ? '#5eead4' : '#2dd4bf',
    '#0f766e',
    'rgba(186, 230, 253, 0.78)',
    'rgba(56, 189, 248, 0.68)',
    {
      yBaseOff: plazaH,
      shadow: false,
      arches: true,
      archFill: nightFactor > 0.2 || litWin ? '#fde68a' : '#0f172a',
      season,
    }
  );

  // Dual escalator / map kiosk on multi-tile Metro Hubs
  if (isMulti) {
    drawIsoLotPrism(ctx, proj, pad + 0.04 * mw, 0.24 * mh, pad + 0.16 * mw, 0.44 * mh, 4.2 * z, z, '#0f172a', '#38bdf8', '#0284c7', {
      yBaseOff: plazaH,
      shadow: false,
      litWin: true,
      nightFactor: Math.max(0.5, nightFactor),
      season,
    });
  }

  // Signature tall illuminated circular cyan 'M' transit pylon
  const [px, py] = proj(mw - pad - 0.14 * mw, mh - pad - 0.14 * mh, -plazaH);
  strokeLine(ctx, [px, py], [px, py - 10.5 * z], '#0f172a', 1.75 * z);
  if (nightFactor > 0.18 || litWin) {
    drawNightGlowHalo(ctx, px, py - 11.5 * z, 5.4 * z, 1, '34, 211, 238', 0.48);
  }
  ctx.fillStyle = '#22d3ee';
  ctx.strokeStyle = '#ecfeff';
  ctx.lineWidth = 0.8 * z;
  ctx.beginPath();
  safeArc(ctx, px, py - 11.5 * z, 2.8 * z, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  ctx.save();
  ctx.fillStyle = '#0f172a';
  ctx.font = `800 ${Math.max(7, Math.round(4.6 * z))}px Inter, sans-serif`;
  ctx.textAlign = 'center';
  ctx.fillText('M', px, py - 9.9 * z);
  ctx.restore();

  if (ac.festivalActive) {
    drawFestivalPlazaOverlay(ctx, proj, mw, mh, z, timeSec, nightFactor, civColor, civAccent, plazaH);
  }
}

function renderTrainStation(ac: ArchLotContext, g: LotGeom): void {
  const { ctx, proj, z, nightFactor, litWin, timeSec, civColor, civAccent, season, seed } = ac;
  const { mw, mh, cu, hScale, isMulti } = g;
  const isWinter = season === 'Winter';

  const pad = isMulti ? 0.12 : 0.07;
  const baseH = 1.4 * z;
  drawIsoLotPrism(ctx, proj, pad, pad, mw - pad, mh - pad, baseH, z, isWinter ? '#e2e8f0' : '#d6d3d1', '#a8a29e', '#78716c', {
    shadow: true,
    nightFactor,
  });

  // Rear embedded rail tracks & steel-and-glass vaulted platform shed
  const shU0 = pad + 0.02 * mw;
  const shU1 = mw - pad - 0.02 * mw;
  const shV0 = pad + 0.02 * mh;
  const shV1 = 0.46 * mh;
  const shWallH = (5.2 + ac.level * 0.6) * z * hScale;
  const shVaultH = 3.8 * z * hScale;

  // Rail bed + steel rails
  strokeLine(ctx, proj(pad, (shV0 + shV1) * 0.5 - 0.04, -baseH - 0.1 * z), proj(mw - pad, (shV0 + shV1) * 0.5 - 0.04, -baseH - 0.1 * z), '#cbd5e1', 0.9 * z);
  strokeLine(ctx, proj(pad, (shV0 + shV1) * 0.5 + 0.04, -baseH - 0.1 * z), proj(mw - pad, (shV0 + shV1) * 0.5 + 0.04, -baseH - 0.1 * z), '#94a3b8', 0.9 * z);

  drawIsoLotGable(
    ctx,
    proj,
    shU0,
    shV0,
    shU1,
    shV1,
    shWallH,
    shVaultH,
    z,
    litWin || nightFactor > 0.2 ? '#fde68a' : '#bae6fd',
    litWin || nightFactor > 0.2 ? '#f59e0b' : '#38bdf8',
    '#475569',
    '#1e293b',
    {
      yBaseOff: baseH,
      shadow: false,
      arches: true,
      archFill: litWin ? '#fde68a' : '#0f172a',
      season,
    }
  );

  // Waiting crimson/gold locomotive nose at SE platform edge
  const [lx, ly] = proj(shU1 - 0.03 * mw, (shV0 + shV1) * 0.5, -baseH);
  ctx.fillStyle = '#991b1b';
  ctx.fillRect(lx - 1.8 * z, ly - 3.4 * z, 3.6 * z, 3.2 * z);
  ctx.fillStyle = '#fef08a';
  ctx.beginPath();
  safeArc(ctx, lx + 0.9 * z, ly - 1.8 * z, 0.7 * z, 0, Math.PI * 2);
  ctx.fill();

  // Front dressed red-brick & sandstone Station Headhouse
  const hhU0 = pad + 0.02 * mw;
  const hhU1 = mw - pad - 0.02 * mw;
  const hhV0 = 0.44 * mh;
  const hhV1 = mh - pad - 0.06 * mh;
  const hhH = (8.8 + ac.level * 1.1) * z * hScale;
  drawIsoLotPrism(ctx, proj, hhU0, hhV0, hhU1, hhV1, hhH, z, '#475569', '#b94a32', '#7c2d12', {
    yBaseOff: baseH,
    shadow: false,
    floors: 2,
    winDensity: 3.4,
    litWin,
    nightFactor,
    seed,
    arches: true,
    awningCol: '#0f766e',
    quoins: true,
    season,
  });

  // Illuminated rooftop station clock pediment
  const [ckX, ckY] = proj(cu, hhV1, -baseH - hhH);
  ctx.fillStyle = '#f5efe2';
  ctx.beginPath();
  ctx.moveTo(ckX - 4.2 * z, ckY);
  ctx.lineTo(ckX, ckY - 4.2 * z);
  ctx.lineTo(ckX + 4.2 * z, ckY);
  ctx.closePath();
  ctx.fill();
  if (nightFactor > 0.18 || litWin) {
    drawNightGlowHalo(ctx, ckX, ckY - 1.8 * z, 3.8 * z, 1, '254, 240, 138', 0.45);
  }
  ctx.fillStyle = '#fefce8';
  ctx.strokeStyle = '#78350f';
  ctx.lineWidth = 0.7 * z;
  ctx.beginPath();
  safeArc(ctx, ckX, ckY - 1.8 * z, 1.5 * z, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  if (ac.festivalActive) {
    drawFestivalPlazaOverlay(ctx, proj, mw, mh, z, timeSec, nightFactor, civColor, civAccent, baseH);
  }
}

// ============================================================================
// MAIN DISPATCHER — Landmarks, Faith & Defense Architecture
// ============================================================================
export function renderLandmarkFaithDefenseArchitecture(ac: ArchLotContext): boolean {
  const g = makeGeom(ac);

  switch (ac.st) {
    case 'stadium':
      renderStadium(ac, g);
      return true;
    case 'opera_house':
      renderOperaHouse(ac, g);
      return true;
    case 'botanical_dome':
      renderBotanicalDome(ac, g);
      return true;
    case 'mayors_manor':
      renderMayorsManor(ac, g);
      return true;
    case 'grand_central':
      renderGrandCentral(ac, g);
      return true;
    case 'stock_exchange':
      renderStockExchange(ac, g);
      return true;
    case 'spaceport':
      renderSpaceport(ac, g);
      return true;
    case 'wonder':
      renderWonder(ac, g);
      return true;
    case 'shrine':
      renderShrine(ac, g);
      return true;
    case 'amphitheater':
      renderAmphitheater(ac, g);
      return true;
    case 'mage_tower':
      renderMageTower(ac, g);
      return true;
    case 'forge':
      renderForge(ac, g);
      return true;
    case 'barracks':
      renderBarracks(ac, g);
      return true;
    case 'watchtower':
      renderWatchtower(ac, g);
      return true;
    case 'citadel':
      renderCitadel(ac, g);
      return true;
    case 'cargo_seaport':
      renderCargoSeaportLot(ac);
      return true;
    case 'ferry_terminal':
      renderFerryTerminalLot(ac);
      return true;
    case 'canal':
      renderCanalLot(ac);
      return true;
    case 'drawbridge':
      renderDrawbridgeLot(ac);
      return true;
    case 'solar_colossus':
      renderSolarColossus(ac, g);
      return true;
    case 'poseidon_harbor':
      renderPoseidonHarbor(ac, g);
      return true;
    case 'titan_foundry':
      renderTitanFoundry(ac, g);
      return true;
    case 'world_tree_sanctum':
      renderWorldTreeSanctum(ac, g);
      return true;
    case 'town_hall':
      renderTownHall(ac, g);
      return true;
    case 'hospital':
      renderHospital(ac, g);
      return true;
    case 'university':
      renderUniversity(ac, g);
      return true;
    case 'park':
      renderPark(ac, g);
      return true;
    case 'transit_depot':
      renderTransitDepot(ac, g);
      return true;
    case 'metro_station':
      renderMetroStation(ac, g);
      return true;
    case 'train_station':
      renderTrainStation(ac, g);
      return true;
    default:
      return false;
  }
}
