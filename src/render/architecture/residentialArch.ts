import {
  ArchLotContext,
  LotProj,
  clamp,
  drawChimneySmoke,
  drawFountain,
  drawIsoCylinder,
  drawIsoLotGable,
  drawIsoLotPrism,
  drawLotRoofPenthouse,
  drawMiniTree,
  fillQuad,
  strokeLine,
} from './archPrimitives.ts';
import {
  drawMultiTileLotMicroProps,
  drawStreetWalkwayOrDrive,
} from '../buildingDetails.ts';
import { Season } from '../../types.ts';

/* ============================================================================
 * DETERMINISTIC HASH & SEASONAL PALETTES
 * ========================================================================== */

function hash01(seed: number, salt: number): number {
  let h = (((seed | 0) * 374761393 + (salt | 0) * 668265263) ^ 0x5bf03635) >>> 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177) >>> 0;
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

function posModInt(val: number, mod: number): number {
  const m = Math.max(1, mod | 0);
  return (((Math.trunc(val) % m) + m) % m);
}

interface SeasonGroundPalette {
  lawnLight: string;
  lawnAlt: string;
  lawnBorder: string;
  hedgeTop: string;
  hedgeLeft: string;
  hedgeRight: string;
  flowerA: string;
  flowerB: string;
  snowTint: boolean;
}

function getSeasonPalette(season: Season): SeasonGroundPalette {
  switch (season) {
    case 'Spring':
      return {
        lawnLight: '#4e8f46',
        lawnAlt: '#437e3c',
        lawnBorder: '#35632f',
        hedgeTop: '#34964c',
        hedgeLeft: '#25783a',
        hedgeRight: '#164e24',
        flowerA: '#f472b6',
        flowerB: '#fbcfe8',
        snowTint: false,
      };
    case 'Autumn':
      return {
        lawnLight: '#827337',
        lawnAlt: '#70602b',
        lawnBorder: '#54461d',
        hedgeTop: '#b45309',
        hedgeLeft: '#9a3412',
        hedgeRight: '#7c2d12',
        flowerA: '#dc2626',
        flowerB: '#f59e0b',
        snowTint: false,
      };
    case 'Winter':
      return {
        lawnLight: '#dbe6e4',
        lawnAlt: '#cbd5e1',
        lawnBorder: '#94a3b8',
        hedgeTop: '#f1f5f9',
        hedgeLeft: '#475569',
        hedgeRight: '#334155',
        flowerA: '#e2e8f0',
        flowerB: '#93c5fd',
        snowTint: true,
      };
    case 'Summer':
    default:
      return {
        lawnLight: '#45823b',
        lawnAlt: '#3b7132',
        lawnBorder: '#2d5926',
        hedgeTop: '#2c823e',
        hedgeLeft: '#1f682f',
        hedgeRight: '#13441e',
        flowerA: '#fb7185',
        flowerB: '#38bdf8',
        snowTint: false,
      };
  }
}

/* ============================================================================
 * REUSABLE GROUND, GARDEN, FENCE & ROOF MICRO-CRAFT HELPERS
 * ========================================================================== */

function drawParcelLawn(
  ctx: CanvasRenderingContext2D,
  proj: LotProj,
  u0: number,
  v0: number,
  u1: number,
  v1: number,
  season: Season,
  z: number,
  mowedStripes = true
): void {
  const pal = getSeasonPalette(season);
  fillQuad(
    ctx,
    proj(u0, v0, 0),
    proj(u1, v0, 0),
    proj(u1, v1, 0),
    proj(u0, v1, 0),
    pal.lawnLight,
    pal.lawnBorder,
    Math.max(0.5, 0.7 * z)
  );

  if (mowedStripes && z >= 0.55) {
    const du = u1 - u0;
    const stripes = Math.min(8, Math.max(2, Math.round(du * 4)));
    const step = du / stripes;
    for (let i = 0; i < stripes; i += 2) {
      const su0 = u0 + i * step;
      const su1 = Math.min(u1, su0 + step);
      fillQuad(
        ctx,
        proj(su0, v0 + 0.01, 0),
        proj(su1, v0 + 0.01, 0),
        proj(su1, v1 - 0.01, 0),
        proj(su0, v1 - 0.01, 0),
        pal.lawnAlt
      );
    }
  }
}

function drawPavedPad(
  ctx: CanvasRenderingContext2D,
  proj: LotProj,
  u0: number,
  v0: number,
  u1: number,
  v1: number,
  fill: string,
  borderCol: string,
  z: number,
  jointGrid = false
): void {
  fillQuad(
    ctx,
    proj(u0, v0, 0),
    proj(u1, v0, 0),
    proj(u1, v1, 0),
    proj(u0, v1, 0),
    fill,
    borderCol,
    Math.max(0.5, 0.7 * z)
  );
  if (jointGrid && z >= 0.65) {
    const du = u1 - u0;
    const dv = v1 - v0;
    const cu = Math.min(6, Math.max(2, Math.round(du * 3)));
    const cv = Math.min(6, Math.max(2, Math.round(dv * 3)));
    ctx.strokeStyle = 'rgba(15, 23, 42, 0.11)';
    ctx.lineWidth = Math.max(0.45, 0.55 * z);
    ctx.beginPath();
    for (let i = 1; i < cu; i++) {
      const u = u0 + (i / cu) * du;
      const a = proj(u, v0, 0);
      const b = proj(u, v1, 0);
      ctx.moveTo(a[0], a[1]);
      ctx.lineTo(b[0], b[1]);
    }
    for (let j = 1; j < cv; j++) {
      const v = v0 + (j / cv) * dv;
      const a = proj(u0, v, 0);
      const b = proj(u1, v, 0);
      ctx.moveTo(a[0], a[1]);
      ctx.lineTo(b[0], b[1]);
    }
    ctx.stroke();
  }
}

function drawHedgeBox(
  ctx: CanvasRenderingContext2D,
  proj: LotProj,
  u0: number,
  v0: number,
  u1: number,
  v1: number,
  heightPx: number,
  z: number,
  season: Season,
  yBaseOff = 0
): void {
  const pal = getSeasonPalette(season);
  drawIsoLotPrism(
    ctx,
    proj,
    u0,
    v0,
    u1,
    v1,
    heightPx,
    z,
    pal.hedgeTop,
    pal.hedgeLeft,
    pal.hedgeRight,
    { yBaseOff, shadow: false }
  );
}

function drawFlowerBed(
  ctx: CanvasRenderingContext2D,
  proj: LotProj,
  u0: number,
  v0: number,
  u1: number,
  v1: number,
  z: number,
  season: Season,
  seed: number,
  yBaseOff = 0
): void {
  const pal = getSeasonPalette(season);
  drawIsoLotPrism(
    ctx,
    proj,
    u0,
    v0,
    u1,
    v1,
    1.2 * z,
    z,
    '#573b26',
    '#78553a',
    '#432c1b',
    { yBaseOff, shadow: false }
  );
  if (z < 0.5) return;
  const du = u1 - u0;
  const dv = v1 - v0;
  const dots = Math.min(8, Math.max(3, Math.round((du + dv) * 5)));
  for (let i = 0; i < dots; i++) {
    const fu = u0 + 0.16 * du + hash01(seed, i * 3 + 1) * 0.68 * du;
    const fv = v0 + 0.16 * dv + hash01(seed, i * 3 + 2) * 0.68 * dv;
    const [px, py] = proj(fu, fv, -yBaseOff - 1.5 * z);
    ctx.fillStyle = i % 2 === 0 ? pal.flowerA : pal.flowerB;
    ctx.beginPath();
    ctx.arc(px, py, Math.max(0.4, 0.85 * z), 0, Math.PI * 2);
    ctx.fill();
  }
}

function drawVegetablePatch(
  ctx: CanvasRenderingContext2D,
  proj: LotProj,
  u0: number,
  v0: number,
  u1: number,
  v1: number,
  z: number,
  season: Season
): void {
  const soil = season === 'Winter' ? '#6b635b' : '#4f3522';
  const border = '#78573c';
  fillQuad(
    ctx,
    proj(u0, v0, 0),
    proj(u1, v0, 0),
    proj(u1, v1, 0),
    proj(u0, v1, 0),
    soil,
    border,
    Math.max(0.5, 0.7 * z)
  );
  if (z < 0.5) return;
  const rows = 3;
  const du = u1 - u0;
  const dv = v1 - v0;
  const cropCol =
    season === 'Winter'
      ? '#cbd5e1'
      : season === 'Autumn'
        ? '#d97706'
        : '#4ade80';
  const leafDark = season === 'Winter' ? '#64748b' : '#15803d';

  for (let r = 0; r < rows; r++) {
    const vt = v0 + ((r + 0.5) / rows) * dv;
    strokeLine(
      ctx,
      proj(u0 + 0.08 * du, vt, -0.4 * z),
      proj(u1 - 0.08 * du, vt, -0.4 * z),
      leafDark,
      Math.max(0.8, 1.3 * z)
    );
    const heads = Math.max(2, Math.round(du * 7));
    for (let c = 0; c < heads; c++) {
      const ut = u0 + ((c + 0.5) / heads) * du;
      const [cx, cy] = proj(ut, vt, -0.75 * z);
      ctx.fillStyle = (r + c) % 3 === 0 && season === 'Autumn' ? '#f97316' : cropCol;
      ctx.beginPath();
      ctx.arc(cx, cy, Math.max(0.4, 0.85 * z), 0, Math.PI * 2);
      ctx.fill();
    }
  }
}

function drawFenceSegment(
  ctx: CanvasRenderingContext2D,
  proj: LotProj,
  ua: number,
  va: number,
  ub: number,
  vb: number,
  z: number,
  style: 'picket' | 'stone' | 'wrought_iron',
  leaveCenterGate = false
): void {
  if (z < 0.45) return;
  const drawSpan = (su0: number, sv0: number, su1: number, sv1: number) => {
    const dist = Math.hypot(su1 - su0, sv1 - sv0);
    if (dist < 0.08) return;
    if (style === 'stone') {
      const hPx = 2.0 * z;
      const p0 = proj(su0, sv0, 0);
      const p1 = proj(su1, sv1, 0);
      const p1Top = proj(su1, sv1, -hPx);
      const p0Top = proj(su0, sv0, -hPx);
      const isSunlit = Math.abs(sv1 - sv0) < Math.abs(su1 - su0);
      fillQuad(
        ctx,
        p0Top,
        p1Top,
        p1,
        p0,
        isSunlit ? '#a8a29e' : '#78716c',
        'rgba(28, 25, 23, 0.45)',
        0.55 * z
      );
      strokeLine(ctx, p0Top, p1Top, '#e7e5e4', Math.max(0.65, 0.9 * z));
      return;
    }

    const railCol = style === 'picket' ? '#f8fafc' : '#1e293b';
    const postCol = style === 'picket' ? '#e2e8f0' : '#0f172a';
    const hPx = (style === 'picket' ? 2.1 : 2.8) * z;
    strokeLine(
      ctx,
      proj(su0, sv0, -hPx * 0.82),
      proj(su1, sv1, -hPx * 0.82),
      railCol,
      Math.max(0.55, 0.75 * z)
    );
    strokeLine(
      ctx,
      proj(su0, sv0, -hPx * 0.35),
      proj(su1, sv1, -hPx * 0.35),
      railCol,
      Math.max(0.5, 0.65 * z)
    );

    const posts = Math.max(2, Math.round(dist * (style === 'picket' ? 7 : 5.5)));
    ctx.strokeStyle = postCol;
    ctx.lineWidth = Math.max(0.55, 0.75 * z);
    ctx.beginPath();
    for (let i = 0; i <= posts; i++) {
      const t = i / posts;
      const pu = su0 + (su1 - su0) * t;
      const pv = sv0 + (sv1 - sv0) * t;
      const b = proj(pu, pv, 0);
      const tp = proj(pu, pv, -hPx);
      ctx.moveTo(b[0], b[1]);
      ctx.lineTo(tp[0], tp[1]);
    }
    ctx.stroke();
  };

  if (!leaveCenterGate) {
    drawSpan(ua, va, ub, vb);
  } else {
    const g0u = ua + (ub - ua) * 0.36;
    const g0v = va + (vb - va) * 0.36;
    const g1u = ua + (ub - ua) * 0.64;
    const g1v = va + (vb - va) * 0.64;
    drawSpan(ua, va, g0u, g0v);
    drawSpan(g1u, g1v, ub, vb);

    if (style === 'wrought_iron' || style === 'stone') {
      for (const [pu, pv] of [
        [g0u, g0v],
        [g1u, g1v],
      ] as const) {
        drawIsoLotPrism(
          ctx,
          proj,
          pu - 0.04,
          pv - 0.04,
          pu + 0.04,
          pv + 0.04,
          3.6 * z,
          z,
          '#f1f5f9',
          '#e2e8f0',
          '#94a3b8',
          { shadow: false }
        );
      }
    }
  }
}

function drawYardLamp(
  ctx: CanvasRenderingContext2D,
  proj: LotProj,
  u: number,
  v: number,
  z: number,
  nightFactor: number,
  yBaseOff = 0
): void {
  if (z < 0.5) return;
  const [px, py] = proj(u, v, -yBaseOff);
  ctx.strokeStyle = '#334155';
  ctx.lineWidth = Math.max(0.65, 0.85 * z);
  ctx.beginPath();
  ctx.moveTo(px, py);
  ctx.lineTo(px, py - 3.9 * z);
  ctx.stroke();

  if (nightFactor > 0.2) {
    ctx.fillStyle = `rgba(253, 224, 71, ${(0.22 + nightFactor * 0.25).toFixed(2)})`;
    ctx.beginPath();
    ctx.arc(px, py - 4.1 * z, Math.max(0.4, 2.6 * z), 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.fillStyle = nightFactor > 0.2 ? '#fef08a' : '#f8fafc';
  ctx.beginPath();
  ctx.arc(px, py - 4.1 * z, Math.max(0.4, 1.0 * z), 0, Math.PI * 2);
  ctx.fill();
}

function drawParkedCarIso(
  ctx: CanvasRenderingContext2D,
  proj: LotProj,
  u: number,
  v: number,
  alongU: boolean,
  z: number,
  bodyCol: string,
  roofCol: string,
  nightFactor: number
): void {
  if (z < 0.5) return;
  const du = alongU ? 0.24 : 0.14;
  const dv = alongU ? 0.14 : 0.24;
  drawIsoLotPrism(
    ctx,
    proj,
    u - du * 0.5,
    v - dv * 0.5,
    u + du * 0.5,
    v + dv * 0.5,
    1.5 * z,
    z,
    bodyCol,
    bodyCol,
    '#334155',
    { shadow: false }
  );
  drawIsoLotPrism(
    ctx,
    proj,
    u - du * 0.28,
    v - dv * 0.28,
    u + du * 0.24,
    v + dv * 0.24,
    1.1 * z,
    z,
    roofCol,
    '#bae6fd',
    '#38bdf8',
    { yBaseOff: 1.5 * z, shadow: false }
  );
  if (nightFactor > 0.35) {
    const [hx, hy] = alongU
      ? proj(u + du * 0.52, v, -0.8 * z)
      : proj(u, v + dv * 0.52, -0.8 * z);
    ctx.fillStyle = 'rgba(254, 240, 138, 0.85)';
    ctx.beginPath();
    ctx.arc(hx, hy, Math.max(0.4, 0.65 * z), 0, Math.PI * 2);
    ctx.fill();
  }
}

function drawSwimmingPool(
  ctx: CanvasRenderingContext2D,
  proj: LotProj,
  u0: number,
  v0: number,
  u1: number,
  v1: number,
  z: number,
  timeSec: number,
  nightFactor: number,
  yBaseOff = 0,
  infinityEdge = false
): void {
  const yLift = -yBaseOff;
  const deckLight = infinityEdge ? '#cbd5e1' : '#ece4d4';
  const deckBorder = infinityEdge ? '#64748b' : '#b8a992';
  fillQuad(
    ctx,
    proj(u0, v0, yLift),
    proj(u1, v0, yLift),
    proj(u1, v1, yLift),
    proj(u0, v1, yLift),
    deckLight,
    deckBorder,
    Math.max(0.55, 0.75 * z)
  );

  const insU = Math.min(0.08, (u1 - u0) * 0.14);
  const insV = Math.min(0.08, (v1 - v0) * 0.14);
  const pu0 = u0 + insU;
  const pv0 = v0 + insV;
  const pu1 = infinityEdge ? u1 - 0.015 : u1 - insU;
  const pv1 = infinityEdge ? v1 - 0.015 : v1 - insV;

  const waterCol =
    nightFactor > 0.25
      ? '#38bdf8'
      : infinityEdge
        ? '#06b6d4'
        : '#0ea5e9';
  fillQuad(
    ctx,
    proj(pu0, pv0, yLift),
    proj(pu1, pv0, yLift),
    proj(pu1, pv1, yLift),
    proj(pu0, pv1, yLift),
    waterCol,
    '#0369a1',
    Math.max(0.5, 0.7 * z)
  );

  if (nightFactor > 0.25) {
    const [gx, gy] = proj((pu0 + pu1) * 0.5, (pv0 + pv1) * 0.5, yLift);
    ctx.fillStyle = `rgba(56, 189, 248, ${(0.22 * nightFactor).toFixed(2)})`;
    ctx.beginPath();
    ctx.ellipse(
      gx,
      gy,
      Math.max(0.4, (pu1 - pu0) * 14 * z),
      Math.max(0.4, (pv1 - pv0) * 7 * z),
      0,
      0,
      Math.PI * 2
    );
    ctx.fill();
  }

  if (z >= 0.55) {
    const phase = (((timeSec * 0.35) % 1) + 1) % 1;
    const ru = pu0 + (pu1 - pu0) * (0.25 + phase * 0.45);
    strokeLine(
      ctx,
      proj(ru, pv0 + 0.04, yLift),
      proj(ru, pv1 - 0.04, yLift),
      'rgba(224, 242, 254, 0.65)',
      Math.max(0.5, 0.7 * z)
    );

    if (!infinityEdge && u1 - u0 >= 0.55 && yBaseOff < 1) {
      const [ux, uy] = proj(u0 + insU * 0.6, v1 - insV * 0.5, yLift);
      ctx.strokeStyle = '#64748b';
      ctx.lineWidth = Math.max(0.55, 0.7 * z);
      ctx.beginPath();
      ctx.moveTo(ux, uy);
      ctx.lineTo(ux, uy - 2.8 * z);
      ctx.stroke();
      ctx.fillStyle = '#f43f5e';
      ctx.beginPath();
      ctx.arc(ux, uy - 2.8 * z, Math.max(0.4, 2.2 * z), Math.PI, 0);
      ctx.fill();
    }
  }
}

function drawCypressTree(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  heightFactor: number,
  z: number,
  season: Season
): void {
  if (z < 0.45) return;
  const h = heightFactor * z;
  const w = Math.max(1.3 * z, h * 0.22);

  ctx.fillStyle = 'rgba(10, 18, 12, 0.25)';
  ctx.beginPath();
  ctx.ellipse(
    x + w * 0.7,
    y + 0.8 * z,
    Math.max(0.4, w * 1.15),
    Math.max(0.4, w * 0.52),
    0.15,
    0,
    Math.PI * 2
  );
  ctx.fill();

  ctx.fillStyle = '#4a3222';
  ctx.fillRect(x - 0.6 * z, y - 1.8 * z, 1.2 * z, 2.2 * z);

  const lightCol =
    season === 'Winter'
      ? '#36584f'
      : season === 'Autumn'
        ? '#3b5c28'
        : '#2b6334';
  const darkCol =
    season === 'Winter'
      ? '#1d3630'
      : season === 'Autumn'
        ? '#233b17'
        : '#163b1d';

  ctx.beginPath();
  ctx.moveTo(x, y - h);
  ctx.quadraticCurveTo(x - w * 1.28, y - h * 0.42, x - w * 0.72, y - 1.4 * z);
  ctx.lineTo(x, y - 1.0 * z);
  ctx.closePath();
  ctx.fillStyle = lightCol;
  ctx.fill();

  ctx.beginPath();
  ctx.moveTo(x, y - h);
  ctx.lineTo(x, y - 1.0 * z);
  ctx.lineTo(x + w * 0.72, y - 1.4 * z);
  ctx.quadraticCurveTo(x + w * 1.28, y - h * 0.42, x, y - h);
  ctx.closePath();
  ctx.fillStyle = darkCol;
  ctx.fill();

  if (season === 'Winter') {
    const capY = y - h * 0.62;
    ctx.beginPath();
    ctx.moveTo(x, y - h);
    ctx.quadraticCurveTo(x - w * 0.85, y - h * 0.76, x - w * 0.75, capY);
    ctx.lineTo(x, capY + 0.5 * z);
    ctx.closePath();
    ctx.fillStyle = '#f8fafc';
    ctx.fill();

    ctx.beginPath();
    ctx.moveTo(x, y - h);
    ctx.lineTo(x, capY + 0.5 * z);
    ctx.lineTo(x + w * 0.75, capY);
    ctx.quadraticCurveTo(x + w * 0.85, y - h * 0.76, x, y - h);
    ctx.closePath();
    ctx.fillStyle = '#cbd5e1';
    ctx.fill();
  }
}

function drawGazebo(
  ctx: CanvasRenderingContext2D,
  proj: LotProj,
  cu: number,
  cv: number,
  radTiles: number,
  z: number,
  nightFactor: number,
  roofLight = '#64748b',
  roofDark = '#334155',
  season?: Season
): void {
  const r = radTiles;
  drawIsoLotPrism(
    ctx,
    proj,
    cu - r,
    cv - r,
    cu + r,
    cv + r,
    1.5 * z,
    z,
    '#f1f5f9',
    '#e2e8f0',
    '#94a3b8',
    { shadow: true, snowCap: false }
  );

  const postH = 5.0 * z;
  const yDeck = -1.5 * z;
  const yEave = yDeck - postH;
  const corners: [number, number][] = [
    [cu - r * 0.85, cv - r * 0.85],
    [cu + r * 0.85, cv - r * 0.85],
    [cu - r * 0.85, cv + r * 0.85],
    [cu + r * 0.85, cv + r * 0.85],
  ];

  if (nightFactor > 0.2) {
    const [gx, gy] = proj(cu, cv, yDeck - postH * 0.55);
    ctx.fillStyle = `rgba(253, 224, 71, ${(0.28 + nightFactor * 0.28).toFixed(2)})`;
    ctx.beginPath();
    ctx.arc(gx, gy, Math.max(0.4, 3.6 * z), 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.strokeStyle = '#f8fafc';
  ctx.lineWidth = Math.max(0.75, 1.0 * z);
  ctx.beginPath();
  for (const [pu, pv] of corners) {
    const b = proj(pu, pv, yDeck);
    const tp = proj(pu, pv, yEave);
    ctx.moveTo(b[0], b[1]);
    ctx.lineTo(tp[0], tp[1]);
  }
  ctx.stroke();

  drawHipRoof(
    ctx,
    proj,
    cu - r * 1.06,
    cv - r * 1.06,
    cu + r * 1.06,
    cv + r * 1.06,
    1.5 * z + postH,
    4.4 * z,
    z,
    roofLight,
    roofLight,
    roofDark,
    0.02,
    season === 'Winter'
  );
}

/* ============================================================================
 * SPECIALIZED ISOMETRIC ROOFS & ARCHITECTURAL FACADES
 * ========================================================================== */

function drawHipRoof(
  ctx: CanvasRenderingContext2D,
  proj: LotProj,
  u0: number,
  v0: number,
  u1: number,
  v1: number,
  yWallOff: number,
  roofH: number,
  z: number,
  lightCol: string,
  midCol: string,
  darkCol: string,
  overhang = 0.03,
  winterFrost = false
): void {
  const eu0 = u0 - overhang;
  const ev0 = v0 - overhang;
  const eu1 = u1 + overhang;
  const ev1 = v1 + overhang;
  const du = Math.max(0.12, eu1 - eu0);
  const dv = Math.max(0.12, ev1 - ev0);

  const yEave = -yWallOff;
  const yApex = -yWallOff - roofH;

  const pN = proj(eu0, ev0, yEave);
  const pE = proj(eu1, ev0, yEave);
  const pS = proj(eu1, ev1, yEave);
  const pW = proj(eu0, ev1, yEave);

  const strokeCol = 'rgba(15, 23, 42, 0.44)';
  const lw = Math.max(0.65, 0.8 * z);

  if (du >= dv) {
    const vm = (ev0 + ev1) * 0.5;
    const ins = Math.min(du * 0.48, dv * 0.42);
    const r0 = proj(eu0 + ins, vm, yApex);
    const r1 = proj(eu1 - ins, vm, yApex);

    fillQuad(ctx, pN, pE, r1, r0, darkCol);

    ctx.beginPath();
    ctx.moveTo(pN[0], pN[1]);
    ctx.lineTo(r0[0], r0[1]);
    ctx.lineTo(pW[0], pW[1]);
    ctx.closePath();
    ctx.fillStyle = midCol;
    ctx.fill();

    fillQuad(ctx, r0, r1, pS, pW, lightCol, strokeCol, lw);

    ctx.beginPath();
    ctx.moveTo(r1[0], r1[1]);
    ctx.lineTo(pE[0], pE[1]);
    ctx.lineTo(pS[0], pS[1]);
    ctx.closePath();
    ctx.fillStyle = darkCol;
    ctx.fill();
    ctx.strokeStyle = strokeCol;
    ctx.lineWidth = lw;
    ctx.stroke();

    if (winterFrost) {
      const lerpPt = (a: [number, number], b: [number, number], t: number): [number, number] => [
        a[0] + (b[0] - a[0]) * t,
        a[1] + (b[1] - a[1]) * t,
      ];
      fillQuad(ctx, r0, r1, lerpPt(r1, pS, 0.82), lerpPt(r0, pW, 0.82), 'rgba(248, 250, 252, 0.9)');
      fillQuad(ctx, lerpPt(r0, pN, 0.82), lerpPt(r1, pE, 0.82), r1, r0, 'rgba(203, 213, 225, 0.86)');
      ctx.fillStyle = 'rgba(241, 245, 249, 0.88)';
      ctx.beginPath();
      ctx.moveTo(r0[0], r0[1]);
      ctx.lineTo(lerpPt(r0, pN, 0.8)[0], lerpPt(r0, pN, 0.8)[1]);
      ctx.lineTo(lerpPt(r0, pW, 0.8)[0], lerpPt(r0, pW, 0.8)[1]);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = 'rgba(203, 213, 225, 0.84)';
      ctx.beginPath();
      ctx.moveTo(r1[0], r1[1]);
      ctx.lineTo(lerpPt(r1, pE, 0.8)[0], lerpPt(r1, pE, 0.8)[1]);
      ctx.lineTo(lerpPt(r1, pS, 0.8)[0], lerpPt(r1, pS, 0.8)[1]);
      ctx.closePath();
      ctx.fill();
    }

    strokeLine(ctx, r0, r1, winterFrost ? '#ffffff' : 'rgba(255, 255, 255, 0.34)', Math.max(0.6, (winterFrost ? 1.0 : 0.75) * z));
  } else {
    const um = (eu0 + eu1) * 0.5;
    const ins = Math.min(dv * 0.48, du * 0.42);
    const r0 = proj(um, ev0 + ins, yApex);
    const r1 = proj(um, ev1 - ins, yApex);

    fillQuad(ctx, pN, r0, r1, pW, lightCol);

    ctx.beginPath();
    ctx.moveTo(pN[0], pN[1]);
    ctx.lineTo(pE[0], pE[1]);
    ctx.lineTo(r0[0], r0[1]);
    ctx.closePath();
    ctx.fillStyle = darkCol;
    ctx.fill();

    ctx.beginPath();
    ctx.moveTo(pW[0], pW[1]);
    ctx.lineTo(r1[0], r1[1]);
    ctx.lineTo(pS[0], pS[1]);
    ctx.closePath();
    ctx.fillStyle = lightCol;
    ctx.fill();
    ctx.strokeStyle = strokeCol;
    ctx.lineWidth = lw;
    ctx.stroke();

    fillQuad(ctx, r0, pE, pS, r1, darkCol, strokeCol, lw);

    if (winterFrost) {
      const lerpPt = (a: [number, number], b: [number, number], t: number): [number, number] => [
        a[0] + (b[0] - a[0]) * t,
        a[1] + (b[1] - a[1]) * t,
      ];
      fillQuad(ctx, lerpPt(r0, pN, 0.82), r0, r1, lerpPt(r1, pW, 0.82), 'rgba(248, 250, 252, 0.9)');
      fillQuad(ctx, r0, lerpPt(r0, pE, 0.82), lerpPt(r1, pS, 0.82), r1, 'rgba(203, 213, 225, 0.86)');
      ctx.fillStyle = 'rgba(248, 250, 252, 0.9)';
      ctx.beginPath();
      ctx.moveTo(r1[0], r1[1]);
      ctx.lineTo(lerpPt(r1, pW, 0.8)[0], lerpPt(r1, pW, 0.8)[1]);
      ctx.lineTo(lerpPt(r1, pS, 0.8)[0], lerpPt(r1, pS, 0.8)[1]);
      ctx.closePath();
      ctx.fill();
    }

    strokeLine(ctx, r0, r1, winterFrost ? '#ffffff' : 'rgba(255, 255, 255, 0.34)', Math.max(0.6, (winterFrost ? 1.0 : 0.75) * z));
  }

  if (winterFrost && z >= 0.5) {
    strokeLine(ctx, pW, pS, 'rgba(248, 250, 252, 0.9)', Math.max(0.9, 1.2 * z));
    strokeLine(ctx, pS, pE, 'rgba(226, 232, 240, 0.78)', Math.max(0.8, 1.05 * z));
  }
}

function drawMansardRoof(
  ctx: CanvasRenderingContext2D,
  proj: LotProj,
  u0: number,
  v0: number,
  u1: number,
  v1: number,
  yWallOff: number,
  mansardH: number,
  z: number,
  slateLight: string,
  slateDark: string,
  deckCol: string,
  litWin: boolean,
  season?: Season
): void {
  const du = Math.max(0.2, u1 - u0);
  const dv = Math.max(0.2, v1 - v0);
  const insU = Math.min(0.14, du * 0.22);
  const insV = Math.min(0.14, dv * 0.22);
  const yBot = -yWallOff;
  const yTop = -yWallOff - mansardH;
  const strokeCol = 'rgba(15, 23, 42, 0.48)';
  const lw = Math.max(0.65, 0.8 * z);
  const winter = season === 'Winter';

  fillQuad(
    ctx,
    proj(u0, v0, yBot),
    proj(u1, v0, yBot),
    proj(u1 - insU, v0 + insV, yTop),
    proj(u0 + insU, v0 + insV, yTop),
    slateDark
  );
  fillQuad(
    ctx,
    proj(u0, v0, yBot),
    proj(u0 + insU, v0 + insV, yTop),
    proj(u0 + insU, v1 - insV, yTop),
    proj(u0, v1, yBot),
    slateLight
  );

  fillQuad(
    ctx,
    proj(u0 + insU, v1 - insV, yTop),
    proj(u1 - insU, v1 - insV, yTop),
    proj(u1, v1, yBot),
    proj(u0, v1, yBot),
    slateLight,
    strokeCol,
    lw
  );
  fillQuad(
    ctx,
    proj(u1 - insU, v1 - insV, yTop),
    proj(u1, v1, yBot),
    proj(u1, v0, yBot),
    proj(u1 - insU, v0 + insV, yTop),
    slateDark,
    strokeCol,
    lw
  );

  fillQuad(
    ctx,
    proj(u0 + insU, v0 + insV, yTop),
    proj(u1 - insU, v0 + insV, yTop),
    proj(u1 - insU, v1 - insV, yTop),
    proj(u0 + insU, v1 - insV, yTop),
    winter ? '#f1f5f9' : deckCol,
    winter ? '#ffffff' : 'rgba(226, 232, 240, 0.55)',
    Math.max(0.6, 0.75 * z)
  );

  if (winter) {
    // Snow drifts along upper mansard pitch + eave frost
    fillQuad(
      ctx,
      proj(u0 + insU, v1 - insV, yTop),
      proj(u1 - insU, v1 - insV, yTop),
      proj(u1 - insU * 0.4, v1 - insV * 0.4, yTop + mansardH * 0.35),
      proj(u0 + insU * 0.4, v1 - insV * 0.4, yTop + mansardH * 0.35),
      'rgba(248, 250, 252, 0.88)'
    );
    fillQuad(
      ctx,
      proj(u1 - insU, v1 - insV, yTop),
      proj(u1 - insU * 0.4, v1 - insV * 0.4, yTop + mansardH * 0.35),
      proj(u1 - insU * 0.4, v0 + insV * 0.4, yTop + mansardH * 0.35),
      proj(u1 - insU, v0 + insV, yTop),
      'rgba(203, 213, 225, 0.85)'
    );
    if (z >= 0.5) {
      strokeLine(ctx, proj(u0, v1, yBot), proj(u1, v1, yBot), '#f8fafc', Math.max(0.8, 1.05 * z));
      strokeLine(ctx, proj(u1, v1, yBot), proj(u1, v0, yBot), '#cbd5e1', Math.max(0.7, 0.95 * z));
    }
  }

  if (z >= 0.52) {
    const winCol = litWin ? '#fde68a' : '#1e293b';
    const countL = Math.max(1, Math.round(du * 2.4));
    for (let i = 0; i < countL; i++) {
      const ut = u0 + ((i + 0.5) / countL) * du;
      const [dx, dy] = proj(ut, v1 - insV * 0.42, yBot - mansardH * 0.48);
      ctx.fillStyle = '#e2e8f0';
      ctx.fillRect(dx - 1.25 * z, dy - 1.6 * z, 2.5 * z, 2.2 * z);
      ctx.fillStyle = winCol;
      ctx.fillRect(dx - 0.8 * z, dy - 1.1 * z, 1.6 * z, 1.5 * z);
    }
    const countR = Math.max(1, Math.round(dv * 2.4));
    for (let j = 0; j < countR; j++) {
      const vt = v0 + ((j + 0.5) / countR) * dv;
      const [dx, dy] = proj(u1 - insU * 0.42, vt, yBot - mansardH * 0.48);
      ctx.fillStyle = '#94a3b8';
      ctx.fillRect(dx - 1.15 * z, dy - 1.5 * z, 2.3 * z, 2.1 * z);
      ctx.fillStyle = winCol;
      ctx.fillRect(dx - 0.75 * z, dy - 1.05 * z, 1.5 * z, 1.4 * z);
    }
  }
}

function drawGambrelRoof(
  ctx: CanvasRenderingContext2D,
  proj: LotProj,
  u0: number,
  v0: number,
  u1: number,
  v1: number,
  yWallOff: number,
  roofH: number,
  z: number,
  roofLight: string,
  roofDark: string,
  wallLeft: string,
  wallRight: string,
  trimCol: string,
  litWin: boolean,
  season?: Season
): void {
  const du = u1 - u0;
  const dv = v1 - v0;
  const yBase = -yWallOff;
  const yMid = -yWallOff - roofH * 0.64;
  const yTop = -yWallOff - roofH;
  const winter = season === 'Winter';

  if (du >= dv) {
    const vKnuckle0 = v0 + dv * 0.19;
    const vKnuckle1 = v1 - dv * 0.19;
    const vm = (v0 + v1) * 0.5;

    fillQuad(ctx, proj(u0, v0, yBase), proj(u1, v0, yBase), proj(u1, vKnuckle0, yMid), proj(u0, vKnuckle0, yMid), roofDark);
    fillQuad(ctx, proj(u0, vKnuckle0, yMid), proj(u1, vKnuckle0, yMid), proj(u1, vm, yTop), proj(u0, vm, yTop), roofDark);

    fillQuad(
      ctx,
      proj(u0, vKnuckle1, yMid),
      proj(u1, vKnuckle1, yMid),
      proj(u1, v1, yBase),
      proj(u0, v1, yBase),
      roofLight,
      'rgba(15, 23, 42, 0.4)',
      0.7 * z
    );
    fillQuad(
      ctx,
      proj(u0, vm, yTop),
      proj(u1, vm, yTop),
      proj(u1, vKnuckle1, yMid),
      proj(u0, vKnuckle1, yMid),
      roofLight,
      'rgba(15, 23, 42, 0.35)',
      0.65 * z
    );

    if (winter) {
      fillQuad(ctx, proj(u0 + 0.02, vm, yTop - 0.2 * z), proj(u1 - 0.02, vm, yTop - 0.2 * z), proj(u1 - 0.02, vKnuckle1, yMid - 0.1 * z), proj(u0 + 0.02, vKnuckle1, yMid - 0.1 * z), 'rgba(248, 250, 252, 0.92)');
      fillQuad(ctx, proj(u0 + 0.02, vKnuckle0, yMid - 0.1 * z), proj(u1 - 0.02, vKnuckle0, yMid - 0.1 * z), proj(u1 - 0.02, vm, yTop - 0.2 * z), proj(u0 + 0.02, vm, yTop - 0.2 * z), 'rgba(203, 213, 225, 0.88)');
      strokeLine(ctx, proj(u0, vm, yTop), proj(u1, vm, yTop), '#ffffff', Math.max(0.8, 1.05 * z));
      strokeLine(ctx, proj(u0, v1, yBase), proj(u1, v1, yBase), '#f8fafc', Math.max(0.75, 1.0 * z));
    }

    const g0 = proj(u1, v0, yBase);
    const g1 = proj(u1, vKnuckle0, yMid);
    const g2 = proj(u1, vm, yTop);
    const g3 = proj(u1, vKnuckle1, yMid);
    const g4 = proj(u1, v1, yBase);
    ctx.beginPath();
    ctx.moveTo(g0[0], g0[1]);
    ctx.lineTo(g1[0], g1[1]);
    ctx.lineTo(g2[0], g2[1]);
    ctx.lineTo(g3[0], g3[1]);
    ctx.lineTo(g4[0], g4[1]);
    ctx.closePath();
    ctx.fillStyle = wallRight;
    ctx.fill();
    ctx.strokeStyle = trimCol;
    ctx.lineWidth = Math.max(0.8, 1.05 * z);
    ctx.stroke();

    if (z >= 0.55) {
      drawIsoLotPrism(
        ctx,
        proj,
        u0 + du * 0.24,
        v0 + dv * 0.52,
        u1 - du * 0.24,
        v1 - dv * 0.08,
        roofH * 0.45,
        z,
        roofLight,
        '#f8fafc',
        '#cbd5e1',
        {
          yBaseOff: yWallOff + roofH * 0.26,
          floors: 1,
          winDensity: 4.5,
          litWin,
          shadow: false,
          snowCap: winter,
        }
      );
    }
  } else {
    const uKnuckle0 = u0 + du * 0.19;
    const uKnuckle1 = u1 - du * 0.19;
    const um = (u0 + u1) * 0.5;

    fillQuad(ctx, proj(u0, v0, yBase), proj(uKnuckle0, v0, yMid), proj(uKnuckle0, v1, yMid), proj(u0, v1, yBase), roofLight);
    fillQuad(ctx, proj(uKnuckle0, v0, yMid), proj(um, v0, yTop), proj(um, v1, yTop), proj(uKnuckle0, v1, yMid), roofLight);

    fillQuad(
      ctx,
      proj(uKnuckle1, v0, yMid),
      proj(u1, v0, yBase),
      proj(u1, v1, yBase),
      proj(uKnuckle1, v1, yMid),
      roofDark,
      'rgba(15, 23, 42, 0.4)',
      0.7 * z
    );
    fillQuad(
      ctx,
      proj(um, v0, yTop),
      proj(uKnuckle1, v0, yMid),
      proj(uKnuckle1, v1, yMid),
      proj(um, v1, yTop),
      roofDark,
      'rgba(15, 23, 42, 0.35)',
      0.65 * z
    );

    if (winter) {
      fillQuad(ctx, proj(uKnuckle0, v0 + 0.02, yMid - 0.1 * z), proj(um, v0 + 0.02, yTop - 0.2 * z), proj(um, v1 - 0.02, yTop - 0.2 * z), proj(uKnuckle0, v1 - 0.02, yMid - 0.1 * z), 'rgba(248, 250, 252, 0.92)');
      fillQuad(ctx, proj(um, v0 + 0.02, yTop - 0.2 * z), proj(uKnuckle1, v0 + 0.02, yMid - 0.1 * z), proj(uKnuckle1, v1 - 0.02, yMid - 0.1 * z), proj(um, v1 - 0.02, yTop - 0.2 * z), 'rgba(203, 213, 225, 0.88)');
      strokeLine(ctx, proj(um, v0, yTop), proj(um, v1, yTop), '#ffffff', Math.max(0.8, 1.05 * z));
      strokeLine(ctx, proj(u1, v0, yBase), proj(u1, v1, yBase), '#cbd5e1', Math.max(0.75, 1.0 * z));
    }

    const g0 = proj(u0, v1, yBase);
    const g1 = proj(uKnuckle0, v1, yMid);
    const g2 = proj(um, v1, yTop);
    const g3 = proj(uKnuckle1, v1, yMid);
    const g4 = proj(u1, v1, yBase);
    ctx.beginPath();
    ctx.moveTo(g0[0], g0[1]);
    ctx.lineTo(g1[0], g1[1]);
    ctx.lineTo(g2[0], g2[1]);
    ctx.lineTo(g3[0], g3[1]);
    ctx.lineTo(g4[0], g4[1]);
    ctx.closePath();
    ctx.fillStyle = wallLeft;
    ctx.fill();
    ctx.strokeStyle = trimCol;
    ctx.lineWidth = Math.max(0.8, 1.05 * z);
    ctx.stroke();
  }
}

function drawSteppedGableCrown(
  ctx: CanvasRenderingContext2D,
  proj: LotProj,
  u0: number,
  v0: number,
  u1: number,
  v1: number,
  yWallOff: number,
  gableH: number,
  z: number,
  faceSide: 'sw' | 'se',
  brickLight: string,
  brickDark: string,
  tileLight: string,
  tileDark: string,
  trimCol: string,
  litWin: boolean,
  season?: Season
): void {
  const yWall = -yWallOff;
  const yRidge = -yWallOff - gableH * 0.86;
  const steps = 4;
  const winter = season === 'Winter';

  if (faceSide === 'sw') {
    const um = (u0 + u1) * 0.5;
    const du = u1 - u0;
    fillQuad(ctx, proj(u0, v0, yWall), proj(um, v0, yRidge), proj(um, v1, yRidge), proj(u0, v1, yWall), tileLight);
    fillQuad(
      ctx,
      proj(um, v0, yRidge),
      proj(u1, v0, yWall),
      proj(u1, v1, yWall),
      proj(um, v1, yRidge),
      tileDark,
      'rgba(15, 23, 42, 0.42)',
      0.7 * z
    );

    if (winter) {
      fillQuad(ctx, proj(u0 + du * 0.06, v0 + 0.02, yWall - gableH * 0.1), proj(um, v0 + 0.02, yRidge - 0.2 * z), proj(um, v1 - 0.02, yRidge - 0.2 * z), proj(u0 + du * 0.06, v1 - 0.02, yWall - gableH * 0.1), 'rgba(248, 250, 252, 0.9)');
      fillQuad(ctx, proj(um, v0 + 0.02, yRidge - 0.2 * z), proj(u1 - du * 0.06, v0 + 0.02, yWall - gableH * 0.1), proj(u1 - du * 0.06, v1 - 0.02, yWall - gableH * 0.1), proj(um, v1 - 0.02, yRidge - 0.2 * z), 'rgba(203, 213, 225, 0.86)');
    }

    const pts: [number, number][] = [];
    const caps: [[number, number], [number, number]][] = [];
    const halfSpan = du * 0.5;
    const stepW = halfSpan / steps;
    const stepH = gableH / steps;

    pts.push(proj(u0, v1, yWall));
    for (let s = 0; s < steps; s++) {
      const ua = u0 + s * stepW;
      const ub = s === steps - 1 ? um - stepW * 0.35 : u0 + (s + 1) * stepW;
      const yTop = yWall - (s + 1) * stepH;
      const pUp = proj(ua, v1, yTop);
      const pIn = proj(ub, v1, yTop);
      pts.push(pUp, pIn);
      caps.push([pUp, pIn]);
    }
    const pPeakL = proj(um - stepW * 0.35, v1, yWall - gableH);
    const pPeakR = proj(um + stepW * 0.35, v1, yWall - gableH);
    caps.push([pPeakL, pPeakR]);
    for (let s = steps - 1; s >= 0; s--) {
      const ua = s === steps - 1 ? um + stepW * 0.35 : u1 - (s + 1) * stepW;
      const ub = u1 - s * stepW;
      const yTop = yWall - (s + 1) * stepH;
      const pOut = proj(ua, v1, yTop);
      const pEdge = proj(ub, v1, yTop);
      pts.push(pOut, pEdge);
      caps.push([pOut, pEdge]);
    }
    pts.push(proj(u1, v1, yWall));

    ctx.beginPath();
    ctx.moveTo(pts[0][0], pts[0][1]);
    for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i][0], pts[i][1]);
    ctx.closePath();
    ctx.fillStyle = brickLight;
    ctx.fill();
    ctx.strokeStyle = 'rgba(15, 23, 42, 0.48)';
    ctx.lineWidth = Math.max(0.65, 0.8 * z);
    ctx.stroke();

    ctx.strokeStyle = winter ? '#ffffff' : trimCol;
    ctx.lineWidth = Math.max(0.85, (winter ? 1.35 : 1.15) * z);
    ctx.beginPath();
    for (const [c0, c1] of caps) {
      ctx.moveTo(c0[0], c0[1]);
      ctx.lineTo(c1[0], c1[1]);
    }
    ctx.stroke();

    if (z >= 0.55) {
      const [ox, oy] = proj(um, v1, yWall - gableH * 0.45);
      ctx.fillStyle = litWin ? '#fde68a' : '#1e293b';
      ctx.beginPath();
      ctx.arc(ox, oy, Math.max(0.4, 1.35 * z), 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = trimCol;
      ctx.lineWidth = Math.max(0.55, 0.75 * z);
      ctx.stroke();

      const beamBase = proj(um, v1, yWall - gableH * 0.84);
      const beamTip = proj(um, v1 + 0.11, yWall - gableH * 0.84);
      strokeLine(ctx, beamBase, beamTip, '#f8fafc', Math.max(0.75, 1.0 * z));
      strokeLine(ctx, beamTip, [beamTip[0], beamTip[1] + 1.8 * z], '#334155', Math.max(0.5, 0.65 * z));
    }
  } else {
    const vm = (v0 + v1) * 0.5;
    const dv = v1 - v0;
    fillQuad(ctx, proj(u0, v0, yWall), proj(u1, v0, yWall), proj(u1, vm, yRidge), proj(u0, vm, yRidge), tileDark);
    fillQuad(
      ctx,
      proj(u0, vm, yRidge),
      proj(u1, vm, yRidge),
      proj(u1, v1, yWall),
      proj(u0, v1, yWall),
      tileLight,
      'rgba(15, 23, 42, 0.42)',
      0.7 * z
    );

    if (winter) {
      fillQuad(ctx, proj(u0 + 0.02, v0 + dv * 0.06, yWall - gableH * 0.1), proj(u1 - 0.02, v0 + dv * 0.06, yWall - gableH * 0.1), proj(u1 - 0.02, vm, yRidge - 0.2 * z), proj(u0 + 0.02, vm, yRidge - 0.2 * z), 'rgba(203, 213, 225, 0.86)');
      fillQuad(ctx, proj(u0 + 0.02, vm, yRidge - 0.2 * z), proj(u1 - 0.02, vm, yRidge - 0.2 * z), proj(u1 - 0.02, v1 - dv * 0.06, yWall - gableH * 0.1), proj(u0 + 0.02, v1 - dv * 0.06, yWall - gableH * 0.1), 'rgba(248, 250, 252, 0.9)');
    }

    const pts: [number, number][] = [];
    const caps: [[number, number], [number, number]][] = [];
    const halfSpan = dv * 0.5;
    const stepV = halfSpan / steps;
    const stepH = gableH / steps;

    pts.push(proj(u1, v0, yWall));
    for (let s = 0; s < steps; s++) {
      const va = v0 + s * stepV;
      const vb = s === steps - 1 ? vm - stepV * 0.35 : v0 + (s + 1) * stepV;
      const yTop = yWall - (s + 1) * stepH;
      const pUp = proj(u1, va, yTop);
      const pIn = proj(u1, vb, yTop);
      pts.push(pUp, pIn);
      caps.push([pUp, pIn]);
    }
    const pPeakL = proj(u1, vm - stepV * 0.35, yWall - gableH);
    const pPeakR = proj(u1, vm + stepV * 0.35, yWall - gableH);
    caps.push([pPeakL, pPeakR]);
    for (let s = steps - 1; s >= 0; s--) {
      const va = s === steps - 1 ? vm + stepV * 0.35 : v1 - (s + 1) * stepV;
      const vb = v1 - s * stepV;
      const yTop = yWall - (s + 1) * stepH;
      const pOut = proj(u1, va, yTop);
      const pEdge = proj(u1, vb, yTop);
      pts.push(pOut, pEdge);
      caps.push([pOut, pEdge]);
    }
    pts.push(proj(u1, v1, yWall));

    ctx.beginPath();
    ctx.moveTo(pts[0][0], pts[0][1]);
    for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i][0], pts[i][1]);
    ctx.closePath();
    ctx.fillStyle = brickDark;
    ctx.fill();
    ctx.strokeStyle = 'rgba(15, 23, 42, 0.48)';
    ctx.lineWidth = Math.max(0.65, 0.8 * z);
    ctx.stroke();

    ctx.strokeStyle = winter ? '#ffffff' : trimCol;
    ctx.lineWidth = Math.max(0.85, (winter ? 1.35 : 1.15) * z);
    ctx.beginPath();
    for (const [c0, c1] of caps) {
      ctx.moveTo(c0[0], c0[1]);
      ctx.lineTo(c1[0], c1[1]);
    }
    ctx.stroke();

    if (z >= 0.55) {
      const [ox, oy] = proj(u1, vm, yWall - gableH * 0.45);
      ctx.fillStyle = litWin ? '#fde68a' : '#1e293b';
      ctx.beginPath();
      ctx.arc(ox, oy, Math.max(0.4, 1.35 * z), 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = trimCol;
      ctx.lineWidth = Math.max(0.55, 0.75 * z);
      ctx.stroke();

      const beamBase = proj(u1, vm, yWall - gableH * 0.84);
      const beamTip = proj(u1 + 0.11, vm, yWall - gableH * 0.84);
      strokeLine(ctx, beamBase, beamTip, '#f8fafc', Math.max(0.75, 1.0 * z));
      strokeLine(ctx, beamTip, [beamTip[0], beamTip[1] + 1.8 * z], '#334155', Math.max(0.5, 0.65 * z));
    }
  }
}

function drawHalfTimberOverlay(
  ctx: CanvasRenderingContext2D,
  proj: LotProj,
  u0: number,
  v0: number,
  u1: number,
  v1: number,
  yBotOff: number,
  heightPx: number,
  z: number,
  timberCol = '#3f2314'
): void {
  if (z < 0.52) return;
  const yBot = -yBotOff;
  const yTop = -yBotOff - heightPx;
  const du = u1 - u0;
  const dv = v1 - v0;

  ctx.strokeStyle = timberCol;
  ctx.lineWidth = Math.max(0.65, 0.85 * z);
  ctx.beginPath();

  const studsU = Math.max(2, Math.round(du * 4));
  for (let i = 0; i <= studsU; i++) {
    const u = u0 + (i / studsU) * du;
    const b = proj(u, v1, yBot);
    const tp = proj(u, v1, yTop);
    ctx.moveTo(b[0], b[1]);
    ctx.lineTo(tp[0], tp[1]);
  }
  const bL0 = proj(u0, v1, yBot);
  const tL1 = proj(u0 + du * 0.33, v1, yTop);
  const bL1 = proj(u1, v1, yBot);
  const tL2 = proj(u1 - du * 0.33, v1, yTop);
  ctx.moveTo(bL0[0], bL0[1]);
  ctx.lineTo(tL1[0], tL1[1]);
  ctx.moveTo(bL1[0], bL1[1]);
  ctx.lineTo(tL2[0], tL2[1]);

  const studsV = Math.max(2, Math.round(dv * 4));
  for (let j = 0; j <= studsV; j++) {
    const v = v0 + (j / studsV) * dv;
    const b = proj(u1, v, yBot);
    const tp = proj(u1, v, yTop);
    ctx.moveTo(b[0], b[1]);
    ctx.lineTo(tp[0], tp[1]);
  }
  ctx.stroke();
}

function drawChateauTurret(
  ctx: CanvasRenderingContext2D,
  proj: LotProj,
  cu: number,
  cv: number,
  rxPx: number,
  drumH: number,
  capH: number,
  z: number,
  wallTop: string,
  wallLeft: string,
  wallRight: string,
  capLight: string,
  capDark: string,
  litWin: boolean,
  yBaseOff = 0,
  snowCap = false
): void {
  const [cx, baseY] = proj(cu, cv, -yBaseOff);
  const rx = Math.max(1.2, rxPx);
  const ry = Math.max(0.6, rx * 0.5);
  drawIsoCylinder(ctx, cx, baseY, rx, ry, drumH, wallTop, wallLeft, wallRight);

  if (z >= 0.55 && drumH >= 6 * z) {
    const rows = Math.min(4, Math.max(2, Math.floor(drumH / (4.2 * z))));
    ctx.fillStyle = litWin ? '#fde68a' : '#1e3a5f';
    for (let r = 0; r < rows; r++) {
      const wy = baseY - ((r + 0.55) / rows) * (drumH * 0.85) - 0.8 * z;
      ctx.fillRect(cx - rx * 0.52, wy, 1.1 * z, 1.5 * z);
      ctx.fillRect(cx + rx * 0.18, wy, 1.0 * z, 1.5 * z);
    }
  }

  const eaveY = baseY - drumH;
  const apexY = eaveY - capH;
  const crx = rx * 1.16;
  const cry = ry * 1.16;

  ctx.fillStyle = capLight;
  ctx.beginPath();
  ctx.moveTo(cx - crx, eaveY);
  ctx.ellipse(cx, eaveY, Math.max(0.4, crx), Math.max(0.4, cry), 0, Math.PI, Math.PI * 0.52, true);
  ctx.lineTo(cx, apexY);
  ctx.closePath();
  ctx.fill();

  ctx.fillStyle = capDark;
  ctx.beginPath();
  ctx.moveTo(cx, eaveY + cry);
  ctx.ellipse(cx, eaveY, Math.max(0.4, crx), Math.max(0.4, cry), 0, Math.PI * 0.5, 0, true);
  ctx.lineTo(cx, apexY);
  ctx.closePath();
  ctx.fill();

  if (snowCap) {
    const sY = apexY + capH * 0.68;
    const sRx = crx * 0.68;
    const sRy = cry * 0.68;
    ctx.fillStyle = '#f8fafc';
    ctx.beginPath();
    ctx.moveTo(cx - sRx, sY);
    ctx.ellipse(cx, sY, Math.max(0.3, sRx), Math.max(0.25, sRy), 0, Math.PI, Math.PI * 0.52, true);
    ctx.lineTo(cx, apexY);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = '#cbd5e1';
    ctx.beginPath();
    ctx.moveTo(cx, sY + sRy);
    ctx.ellipse(cx, sY, Math.max(0.3, sRx), Math.max(0.25, sRy), 0, Math.PI * 0.5, 0, true);
    ctx.lineTo(cx, apexY);
    ctx.closePath();
    ctx.fill();
  }

  ctx.strokeStyle = 'rgba(15, 23, 42, 0.48)';
  ctx.lineWidth = Math.max(0.6, 0.75 * z);
  ctx.beginPath();
  ctx.moveTo(cx - crx, eaveY);
  ctx.lineTo(cx, apexY);
  ctx.lineTo(cx + crx, eaveY);
  ctx.stroke();

  ctx.strokeStyle = '#f59e0b';
  ctx.lineWidth = Math.max(0.7, 0.9 * z);
  ctx.beginPath();
  ctx.moveTo(cx, apexY);
  ctx.lineTo(cx, apexY - 2.3 * z);
  ctx.stroke();
  ctx.fillStyle = '#fbbf24';
  ctx.beginPath();
  ctx.arc(cx, apexY - 2.5 * z, Math.max(0.4, 0.7 * z), 0, Math.PI * 2);
  ctx.fill();
}

function drawCurvedSolarCanopy(
  ctx: CanvasRenderingContext2D,
  proj: LotProj,
  u0: number,
  v0: number,
  u1: number,
  v1: number,
  yWallOff: number,
  archH: number,
  z: number,
  nightFactor: number
): void {
  const yBase = -yWallOff;
  const um = (u0 + u1) * 0.5;
  const vm = (v0 + v1) * 0.5;
  const pW = proj(u0 - 0.03, v1 + 0.03, yBase);
  const pS = proj(u1 + 0.03, v1 + 0.03, yBase);
  const pE = proj(u1 + 0.03, v0 - 0.03, yBase);
  const pN = proj(u0 - 0.03, v0 - 0.03, yBase);
  const ctrlFront = proj(um, v1 + 0.01, yBase - archH * 1.45);
  const ctrlBack = proj(um, v0 - 0.01, yBase - archH * 1.45);
  const ctrlCenter = proj(um, vm, yBase - archH * 1.55);

  ctx.beginPath();
  ctx.moveTo(pN[0], pN[1]);
  ctx.quadraticCurveTo(ctrlBack[0], ctrlBack[1], pE[0], pE[1]);
  ctx.lineTo(pS[0], pS[1]);
  ctx.quadraticCurveTo(ctrlFront[0], ctrlFront[1], pW[0], pW[1]);
  ctx.closePath();
  ctx.fillStyle = nightFactor > 0.25 ? '#0284c7' : '#0369a1';
  ctx.fill();
  ctx.strokeStyle = '#7dd3fc';
  ctx.lineWidth = Math.max(0.7, 0.9 * z);
  ctx.stroke();

  ctx.beginPath();
  ctx.moveTo(pW[0], pW[1]);
  ctx.quadraticCurveTo(ctrlCenter[0], ctrlCenter[1], pE[0], pE[1]);
  ctx.strokeStyle = nightFactor > 0.2 ? '#67e8f9' : '#bae6fd';
  ctx.lineWidth = Math.max(0.65, 0.85 * z);
  ctx.stroke();
}

function drawBrownstoneStoop(
  ctx: CanvasRenderingContext2D,
  proj: LotProj,
  uCenter: number,
  vCenter: number,
  faceSide: 'sw' | 'se',
  z: number,
  stoneLight: string,
  stoneDark: string,
  doorCol: string,
  litWin: boolean
): void {
  if (z < 0.48) return;
  const stepsH = 3.2 * z;
  if (faceSide === 'sw') {
    const u0 = uCenter - 0.09;
    const u1 = uCenter + 0.09;
    drawIsoLotPrism(
      ctx,
      proj,
      u0,
      vCenter,
      u1,
      vCenter + 0.13,
      stepsH * 0.55,
      z,
      stoneLight,
      stoneLight,
      stoneDark,
      { shadow: false }
    );
    drawIsoLotPrism(
      ctx,
      proj,
      u0,
      vCenter - 0.01,
      u1,
      vCenter + 0.07,
      stepsH,
      z,
      stoneLight,
      stoneLight,
      stoneDark,
      { shadow: false }
    );
    strokeLine(
      ctx,
      proj(u0, vCenter, -stepsH - 1.2 * z),
      proj(u0, vCenter + 0.13, -1.2 * z),
      '#0f172a',
      Math.max(0.65, 0.85 * z)
    );
    strokeLine(
      ctx,
      proj(u1, vCenter, -stepsH - 1.2 * z),
      proj(u1, vCenter + 0.13, -1.2 * z),
      '#0f172a',
      Math.max(0.65, 0.85 * z)
    );
    const [dx, dy] = proj(uCenter, vCenter, -stepsH);
    ctx.fillStyle = doorCol;
    ctx.fillRect(dx - 1.2 * z, dy - 3.3 * z, 2.4 * z, 3.2 * z);
    if (litWin) {
      ctx.fillStyle = '#fde68a';
      ctx.fillRect(dx - 0.8 * z, dy - 3.0 * z, 1.6 * z, 1.0 * z);
    }
  } else {
    const v0 = vCenter - 0.09;
    const v1 = vCenter + 0.09;
    drawIsoLotPrism(
      ctx,
      proj,
      uCenter,
      v0,
      uCenter + 0.13,
      v1,
      stepsH * 0.55,
      z,
      stoneLight,
      stoneLight,
      stoneDark,
      { shadow: false }
    );
    drawIsoLotPrism(
      ctx,
      proj,
      uCenter - 0.01,
      v0,
      uCenter + 0.07,
      v1,
      stepsH,
      z,
      stoneLight,
      stoneLight,
      stoneDark,
      { shadow: false }
    );
    strokeLine(
      ctx,
      proj(uCenter, v0, -stepsH - 1.2 * z),
      proj(uCenter + 0.13, v0, -1.2 * z),
      '#0f172a',
      Math.max(0.65, 0.85 * z)
    );
    strokeLine(
      ctx,
      proj(uCenter, v1, -stepsH - 1.2 * z),
      proj(uCenter + 0.13, v1, -1.2 * z),
      '#0f172a',
      Math.max(0.65, 0.85 * z)
    );
    const [dx, dy] = proj(uCenter, vCenter, -stepsH);
    ctx.fillStyle = doorCol;
    ctx.fillRect(dx - 1.2 * z, dy - 3.3 * z, 2.4 * z, 3.2 * z);
    if (litWin) {
      ctx.fillStyle = '#fde68a';
      ctx.fillRect(dx - 0.8 * z, dy - 3.0 * z, 1.6 * z, 1.0 * z);
    }
  }
}

/* ============================================================================
 * 1. HOUSE — LOW-DENSITY HOMES & CUL-DE-SAC HAMLETS (1x1 .. 4x4)
 * ========================================================================== */

interface SubParcelOpts {
  u0: number;
  v0: number;
  u1: number;
  v1: number;
  subSeed: number;
  styleVariant: number;
  faceSide: 'sw' | 'se';
  compactEnclave?: boolean;
}

function drawSingleHouseUnit(ac: ArchLotContext, sp: SubParcelOpts): void {
  const { ctx, proj, era, level, season, z, litWin, nightFactor, timeSec, smokeStrength } = ac;
  const du = sp.u1 - sp.u0;
  const dv = sp.v1 - sp.v0;
  const winter = season === 'Winter';
  const setbackJitter = (hash01(sp.subSeed, 11) - 0.5) * 0.08;

  // Era I–II: Timber/thatch or whitewashed stone hearth cottages
  if (era <= 2) {
    const cType = posModInt(sp.styleVariant, 3);
    const marginU = du * 0.17;
    const marginV = dv * 0.17;
    const shiftU = sp.faceSide === 'se' ? clamp(setbackJitter, -0.05, 0.04) : setbackJitter * 0.5;
    const shiftV = sp.faceSide === 'sw' ? clamp(setbackJitter, -0.05, 0.04) : setbackJitter * 0.5;

    const hu0 = sp.u0 + marginU + shiftU;
    const hv0 = sp.v0 + marginV + shiftV;
    const hu1 = sp.u1 - marginU * 0.95 + shiftU;
    const hv1 = sp.v1 - marginV * 0.95 + shiftV;

    // Back/side vegetable garden patch first (low u+v)
    if (!sp.compactEnclave || (du >= 0.85 && dv >= 0.85)) {
      drawVegetablePatch(
        ctx,
        proj,
        sp.u0 + du * 0.08,
        sp.v0 + dv * 0.08,
        sp.u0 + du * 0.44,
        sp.v0 + dv * 0.34,
        z,
        season
      );
    }

    const wallH = (5.8 + level * 1.45 + (era === 2 ? 0.9 : 0)) * z;
    const roofH = (5.2 + level * 0.65) * z;
    const floors = level >= 3 && era === 2 ? 2 : 1;

    const wallLeft = cType === 0 ? '#f4ead2' : cType === 1 ? '#f2f0ea' : '#e8dcc2';
    const wallRight = cType === 0 ? '#c9bba0' : cType === 1 ? '#c5c0b5' : '#b7a689';
    const roofLight =
      cType === 0
        ? '#d4a34b'
        : cType === 1
          ? '#a84a32'
          : '#64748b';
    const roofDark =
      cType === 0
        ? '#966b22'
        : cType === 1
          ? '#732e1d'
          : '#334155';

    // Optional L-wing woodshed / lean-to on level >= 2
    if (level >= 2) {
      drawIsoLotPrism(
        ctx,
        proj,
        hu0 - du * 0.08,
        hv0 + (hv1 - hv0) * 0.18,
        hu0 + (hu1 - hu0) * 0.32,
        hv1 - (hv1 - hv0) * 0.14,
        wallH * 0.68,
        z,
        roofDark,
        '#8c6239',
        '#5c3d21',
        { shadow: false }
      );
    }

    drawIsoLotGable(
      ctx,
      proj,
      hu0,
      hv0,
      hu1,
      hv1,
      wallH,
      roofH,
      z,
      roofLight,
      roofDark,
      wallLeft,
      wallRight,
      {
        floors,
        winDensity: 3.1,
        litWin,
        nightFactor,
        seed: sp.subSeed,
        quoins: cType === 1,
        dayGlassL: '#475569',
        dayGlassR: '#1e293b',
        season,
      }
    );

    if (cType === 0 || cType === 2) {
      drawHalfTimberOverlay(ctx, proj, hu0, hv0, hu1, hv1, 0, wallH, z, '#4a2c18');
    }

    // Stout fieldstone chimney + smoke
    const chU0 = hu0 + (hu1 - hu0) * 0.18;
    const chV0 = hv0 + (hv1 - hv0) * 0.18;
    const chSize = Math.min(0.14, (hu1 - hu0) * 0.24);
    const chBase = wallH + roofH * 0.42;
    const chH = roofH * 0.92;
    drawIsoLotPrism(
      ctx,
      proj,
      chU0,
      chV0,
      chU0 + chSize,
      chV0 + chSize,
      chH,
      z,
      '#d6d3d1',
      '#78716c',
      '#44403c',
      { yBaseOff: chBase, shadow: false }
    );
    if (smokeStrength > 0.15) {
      const [smX, smY] = proj(chU0 + chSize * 0.5, chV0 + chSize * 0.5, -(chBase + chH));
      drawChimneySmoke(ctx, smX, smY, z, timeSec, posModInt(sp.subSeed, 97) * 0.13, smokeStrength);
    }

    // Cozy wooden cottage door facing road
    const [dx, dy] =
      sp.faceSide === 'sw'
        ? proj((hu0 + hu1) * 0.5, hv1, 0)
        : proj(hu1, (hv0 + hv1) * 0.5, 0);
    ctx.fillStyle = '#5c3419';
    ctx.fillRect(dx - 1.1 * z, dy - 3.0 * z, 2.2 * z, 3.0 * z);

    // Yard tree in sunny foreground/side corner
    const [tx, ty] =
      sp.faceSide === 'sw'
        ? proj(sp.u1 - du * 0.16, sp.v1 - dv * 0.22, 0)
        : proj(sp.u0 + du * 0.22, sp.v1 - dv * 0.16, 0);
    drawMiniTree(ctx, tx, ty, 2.7, z, season, sp.subSeed);
    return;
  }

  // Era V: Solarpunk / Crystal Eco-Villas with curved skylights, solar canopies & glowing planters
  if (era >= 5) {
    const shiftU = sp.faceSide === 'se' ? clamp(setbackJitter, -0.05, 0.04) : setbackJitter * 0.4;
    const shiftV = sp.faceSide === 'sw' ? clamp(setbackJitter, -0.05, 0.04) : setbackJitter * 0.4;
    const hu0 = sp.u0 + du * 0.15 + shiftU;
    const hv0 = sp.v0 + dv * 0.14 + shiftV;
    const hu1 = sp.u1 - du * 0.16 + shiftU;
    const hv1 = sp.v1 - dv * 0.18 + shiftV;

    const baseH = (6.8 + level * 1.4) * z;
    const upperH = (4.8 + level * 1.1) * z;

    // Ground bioclimatic pearl-white & warm bamboo volume
    drawIsoLotPrism(
      ctx,
      proj,
      hu0,
      hv0,
      hu1,
      hv1,
      baseH,
      z,
      '#e2e8f0',
      '#f8fafc',
      '#cbd5e1',
      {
        floors: 1,
        winDensity: 3.4,
        litWin,
        nightFactor,
        seed: sp.subSeed,
        dayGlassL: '#7dd3fc',
        dayGlassR: '#0284c7',
        trimCol: '#d97706',
      }
    );

    // Glowing green terrace planter wrapping the upper setback
    const pu0 = hu0 + (hu1 - hu0) * 0.08;
    const pv0 = hv0 + (hv1 - hv0) * 0.08;
    const pu1 = hu1 + (hu1 - hu0) * 0.04;
    const pv1 = hv1 + (hv1 - hv0) * 0.06;
    drawHedgeBox(ctx, proj, pu0, pv0, pu1, pv1, 1.5 * z, z, season, baseH);

    // Bioluminescent Solarpunk terrace accent strip
    const glowCol =
      nightFactor > 0.2
        ? `rgba(52, 211, 153, ${(0.65 + nightFactor * 0.3).toFixed(2)})`
        : '#10b981';
    strokeLine(
      ctx,
      proj(pu0, pv1, -baseH - 0.6 * z),
      proj(pu1, pv1, -baseH - 0.6 * z),
      glowCol,
      Math.max(0.85, 1.2 * z)
    );
    strokeLine(
      ctx,
      proj(pu1, pv1, -baseH - 0.6 * z),
      proj(pu1, pv0, -baseH - 0.6 * z),
      glowCol,
      Math.max(0.8, 1.1 * z)
    );

    // Upper crystal sunroom + curved photovoltaic skylight canopy
    const su0 = hu0 + (hu1 - hu0) * 0.14;
    const sv0 = hv0 + (hv1 - hv0) * 0.12;
    const su1 = hu1 - (hu1 - hu0) * 0.12;
    const sv1 = hv1 - (hv1 - hv0) * 0.14;
    drawIsoLotPrism(
      ctx,
      proj,
      su0,
      sv0,
      su1,
      sv1,
      upperH,
      z,
      '#bae6fd',
      '#f1f5f9',
      '#94a3b8',
      {
        yBaseOff: baseH + 1.5 * z,
        floors: 1,
        winDensity: 3.8,
        litWin,
        nightFactor,
        seed: sp.subSeed + 9,
        dayGlassL: '#67e8f9',
        dayGlassR: '#0ea5e9',
        shadow: false,
      }
    );
    drawCurvedSolarCanopy(
      ctx,
      proj,
      su0,
      sv0,
      su1,
      sv1,
      baseH + 1.5 * z + upperH,
      3.2 * z,
      z,
      nightFactor
    );

    const [tx, ty] = proj(sp.u0 + du * 0.18, sp.v1 - dv * 0.18, 0);
    drawMiniTree(ctx, tx, ty, 2.8, z, season, sp.subSeed + 2);
    return;
  }

  // Era III–IV: 4 Distinct Suburban Home Styles (archStyle % 4)
  const subStyle = posModInt(sp.styleVariant, 4);
  const shiftU = sp.faceSide === 'se' ? clamp(setbackJitter, -0.06, 0.05) : setbackJitter * 0.5;
  const shiftV = sp.faceSide === 'sw' ? clamp(setbackJitter, -0.06, 0.05) : setbackJitter * 0.5;

  // (0) Craftsman Bungalow with covered front porch & dormer
  if (subStyle === 0) {
    const porchSW = sp.faceSide === 'sw';
    const hu0 = sp.u0 + du * 0.15 + shiftU;
    const hv0 = sp.v0 + dv * 0.14 + shiftV;
    const hu1 = sp.u1 - du * (porchSW ? 0.16 : 0.23) + shiftU;
    const hv1 = sp.v1 - dv * (porchSW ? 0.23 : 0.16) + shiftV;
    const wallH = (6.8 + level * 1.5) * z;
    const roofH = (5.4 + level * 0.6) * z;

    const clapboardPalettes: [string, string][] = [
      ['#849b89', '#576d5c'],
      ['#d9c59e', '#a38e68'],
      ['#7c93a8', '#4f6579'],
    ];
    const [wallL, wallR] = clapboardPalettes[posModInt(sp.subSeed, clapboardPalettes.length)];

    drawIsoLotGable(
      ctx,
      proj,
      hu0,
      hv0,
      hu1,
      hv1,
      wallH,
      roofH,
      z,
      '#6b4c3a',
      '#463024',
      wallL,
      wallR,
      {
        floors: level >= 3 ? 2 : 1,
        winDensity: 3.4,
        litWin,
        nightFactor,
        seed: sp.subSeed,
        trimCol: '#f8fafc',
        season,
      }
    );

    // Craftsman front roof dormer oriented toward street/court
    const dmU0 = porchSW ? hu0 + (hu1 - hu0) * 0.3 : hu0 + (hu1 - hu0) * 0.42;
    const dmU1 = porchSW ? hu1 - (hu1 - hu0) * 0.3 : hu1 - (hu1 - hu0) * 0.05;
    const dmV0 = porchSW ? hv0 + (hv1 - hv0) * 0.42 : hv0 + (hv1 - hv0) * 0.3;
    const dmV1 = porchSW ? hv1 - (hv1 - hv0) * 0.05 : hv1 - (hv1 - hv0) * 0.3;
    drawIsoLotGable(
      ctx,
      proj,
      dmU0,
      dmV0,
      dmU1,
      dmV1,
      2.6 * z,
      2.1 * z,
      z,
      '#7c5844',
      '#4e3527',
      '#f8fafc',
      '#cbd5e1',
      {
        yBaseOff: wallH + roofH * 0.25,
        floors: 1,
        winDensity: 3.0,
        litWin,
        nightFactor,
        shadow: false,
        season,
      }
    );

    // Covered front porch with tapered stone-and-white Craftsman piers
    const porchH = wallH * 0.58;
    if (porchSW) {
      const pDepth = dv * 0.12;
      const pu0 = hu0 + (hu1 - hu0) * 0.08;
      const pu1 = hu1 - (hu1 - hu0) * 0.08;
      const pv0 = hv1;
      const pv1 = hv1 + pDepth;
      drawIsoLotPrism(ctx, proj, pu0, pv0, pu1, pv1, 1.3 * z, z, '#cbd5e1', '#94a3b8', '#64748b', { shadow: false });
      for (const pierU of [pu0 + 0.03, pu1 - 0.03]) {
        drawIsoLotPrism(
          ctx,
          proj,
          pierU - 0.03,
          pv1 - 0.05,
          pierU + 0.03,
          pv1,
          porchH * 0.45,
          z,
          '#a8a29e',
          '#a8a29e',
          '#78716c',
          { yBaseOff: 1.3 * z, shadow: false }
        );
        strokeLine(
          ctx,
          proj(pierU, pv1 - 0.02, -(1.3 * z + porchH * 0.45)),
          proj(pierU, pv1 - 0.02, -(1.3 * z + porchH)),
          '#f8fafc',
          Math.max(0.9, 1.25 * z)
        );
      }
      fillQuad(
        ctx,
        proj(pu0 - 0.02, pv0, -(1.3 * z + porchH + 1.4 * z)),
        proj(pu1 + 0.02, pv0, -(1.3 * z + porchH + 1.4 * z)),
        proj(pu1 + 0.02, pv1 + 0.02, -(1.3 * z + porchH)),
        proj(pu0 - 0.02, pv1 + 0.02, -(1.3 * z + porchH)),
        '#6b4c3a',
        '#f8fafc',
        0.7 * z
      );
      drawFlowerBed(ctx, proj, pu0, pv1 + 0.01, pu1, Math.min(sp.v1 - 0.03, pv1 + 0.07), z, season, sp.subSeed);
    } else {
      const pDepth = du * 0.12;
      const pu0 = hu1;
      const pu1 = hu1 + pDepth;
      const pv0 = hv0 + (hv1 - hv0) * 0.08;
      const pv1 = hv1 - (hv1 - hv0) * 0.08;
      drawIsoLotPrism(ctx, proj, pu0, pv0, pu1, pv1, 1.3 * z, z, '#cbd5e1', '#94a3b8', '#64748b', { shadow: false });
      for (const pierV of [pv0 + 0.03, pv1 - 0.03]) {
        drawIsoLotPrism(
          ctx,
          proj,
          pu1 - 0.05,
          pierV - 0.03,
          pu1,
          pierV + 0.03,
          porchH * 0.45,
          z,
          '#a8a29e',
          '#a8a29e',
          '#78716c',
          { yBaseOff: 1.3 * z, shadow: false }
        );
        strokeLine(
          ctx,
          proj(pu1 - 0.02, pierV, -(1.3 * z + porchH * 0.45)),
          proj(pu1 - 0.02, pierV, -(1.3 * z + porchH)),
          '#e2e8f0',
          Math.max(0.9, 1.25 * z)
        );
      }
      fillQuad(
        ctx,
        proj(pu0, pv0 - 0.02, -(1.3 * z + porchH + 1.4 * z)),
        proj(pu1 + 0.02, pv0 - 0.02, -(1.3 * z + porchH)),
        proj(pu1 + 0.02, pv1 + 0.02, -(1.3 * z + porchH)),
        proj(pu0, pv1 + 0.02, -(1.3 * z + porchH + 1.4 * z)),
        '#463024',
        '#f8fafc',
        0.7 * z
      );
      drawFlowerBed(ctx, proj, pu1 + 0.01, pv0, Math.min(sp.u1 - 0.03, pu1 + 0.07), pv1, z, season, sp.subSeed);
    }

    const [tx, ty] = proj(sp.u0 + du * 0.16, sp.v0 + dv * 0.24, 0);
    drawMiniTree(ctx, tx, ty, 2.8, z, season, sp.subSeed + 1);
    return;
  }

  // (1) Tudor Half-Timber Cottage
  if (subStyle === 1) {
    const hu0 = sp.u0 + du * 0.16 + shiftU;
    const hv0 = sp.v0 + dv * 0.15 + shiftV;
    const hu1 = sp.u1 - du * 0.16 + shiftU;
    const hv1 = sp.v1 - dv * 0.18 + shiftV;
    const baseH = (4.4 + level * 0.8) * z;
    const upperH = (4.6 + level * 1.0) * z;
    const roofH = (6.2 + level * 0.7) * z;

    // Ground floor russet Tudor brick
    drawIsoLotPrism(
      ctx,
      proj,
      hu0,
      hv0,
      hu1,
      hv1,
      baseH,
      z,
      '#8f3d2e',
      '#9e4737',
      '#6d2d21',
      {
        floors: 1,
        winDensity: 3.2,
        litWin,
        nightFactor,
        seed: sp.subSeed,
      }
    );

    // Jettied cream stucco upper story + dark oak half-timbering + steep slate roof
    const ju0 = hu0 - 0.02;
    const jv0 = hv0 - 0.02;
    const ju1 = hu1 + 0.02;
    const jv1 = hv1 + 0.02;
    drawIsoLotGable(
      ctx,
      proj,
      ju0,
      jv0,
      ju1,
      jv1,
      upperH,
      roofH,
      z,
      '#475569',
      '#273446',
      '#f5efe0',
      '#cdc4b0',
      {
        yBaseOff: baseH,
        floors: 1,
        winDensity: 3.3,
        litWin,
        nightFactor,
        seed: sp.subSeed + 3,
        chimney: true,
        shadow: false,
        season,
      }
    );
    drawHalfTimberOverlay(ctx, proj, ju0, jv0, ju1, jv1, baseH, upperH, z, '#3b2112');

    if (smokeStrength > 0.15 || winter) {
      const [smX, smY] = proj(
        ju0 + (ju1 - ju0) * 0.25,
        jv0 + (jv1 - jv0) * 0.25,
        -(baseH + upperH + roofH * 1.35)
      );
      drawChimneySmoke(ctx, smX, smY, z, timeSec, posModInt(sp.subSeed, 83) * 0.17, Math.max(0.3, smokeStrength));
    }

    drawHedgeBox(ctx, proj, hu0, hv1 + 0.02, hu1, hv1 + 0.08, 1.5 * z, z, season);
    const [tx, ty] = proj(sp.u0 + du * 0.17, sp.v1 - dv * 0.18, 0);
    drawMiniTree(ctx, tx, ty, 2.9, z, season, sp.subSeed + 4);
    return;
  }

  // (2) Dutch Colonial Gambrel / Brick Home
  if (subStyle === 2) {
    const hu0 = sp.u0 + du * 0.15 + shiftU;
    const hv0 = sp.v0 + dv * 0.16 + shiftV;
    const hu1 = sp.u1 - du * 0.15 + shiftU;
    const hv1 = sp.v1 - dv * 0.19 + shiftV;
    const wallH = (6.4 + level * 1.4) * z;
    const roofH = (6.2 + level * 0.7) * z;

    const isBrick = posModInt(sp.subSeed, 2) === 0;
    const wallL = isBrick ? '#b45042' : '#f1f5f9';
    const wallR = isBrick ? '#7c3228' : '#cbd5e1';

    drawIsoLotPrism(
      ctx,
      proj,
      hu0,
      hv0,
      hu1,
      hv1,
      wallH,
      z,
      wallL,
      wallL,
      wallR,
      {
        floors: 1,
        winDensity: 3.5,
        litWin,
        nightFactor,
        seed: sp.subSeed,
        quoins: isBrick,
      }
    );

    drawGambrelRoof(
      ctx,
      proj,
      hu0 - 0.02,
      hv0 - 0.02,
      hu1 + 0.02,
      hv1 + 0.02,
      wallH,
      roofH,
      z,
      '#475569',
      '#283548',
      wallL,
      wallR,
      '#f8fafc',
      litWin,
      season
    );

    // White pedimented colonial entry portico
    const [px, py] =
      sp.faceSide === 'sw'
        ? proj((hu0 + hu1) * 0.5, hv1 + 0.02, 0)
        : proj(hu1 + 0.02, (hv0 + hv1) * 0.5, 0);
    ctx.fillStyle = '#f8fafc';
    ctx.fillRect(px - 1.7 * z, py - 3.6 * z, 3.4 * z, 3.6 * z);
    ctx.fillStyle = '#7f1d1d';
    ctx.fillRect(px - 1.0 * z, py - 3.0 * z, 2.0 * z, 3.0 * z);

    const [tx, ty] = proj(sp.u1 - du * 0.15, sp.v1 - dv * 0.16, 0);
    drawMiniTree(ctx, tx, ty, 2.7, z, season, sp.subSeed + 5);
    return;
  }

  // (3) Mid-Century Split-Level with attached garage door & concrete driveway apron
  const driveOnSW = sp.faceSide === 'sw';
  const gu0 = sp.u0 + du * 0.11 + shiftU * 0.5;
  const gv0 = sp.v0 + dv * 0.16 + shiftV * 0.5;

  if (driveOnSW) {
    const splitU = gu0 + du * 0.42;
    const uEnd = sp.u1 - du * 0.12;
    const vGarEnd = sp.v1 - dv * 0.24;
    const vMainEnd = sp.v1 - dv * 0.18;

    // Concrete driveway apron from garage out to SW street edge
    drawPavedPad(
      ctx,
      proj,
      gu0 + 0.02,
      vGarEnd,
      splitU - 0.02,
      sp.v1 - 0.02,
      '#cbd5e1',
      '#94a3b8',
      z
    );

    // Lower attached garage + family wing (left/back)
    const garH = (5.8 + level * 0.8) * z;
    drawIsoLotPrism(
      ctx,
      proj,
      gu0,
      gv0 + dv * 0.06,
      splitU,
      vGarEnd,
      garH,
      z,
      '#64748b',
      '#c26d4a',
      '#8c4a2f',
      { shadow: true }
    );
    drawHipRoof(
      ctx,
      proj,
      gu0,
      gv0 + dv * 0.06,
      splitU,
      vGarEnd,
      garH,
      2.6 * z,
      z,
      '#57534e',
      '#44403c',
      '#292524',
      0.03,
      winter
    );

    // White sectional overhead garage door on SW wall
    const gd0 = gu0 + (splitU - gu0) * 0.16;
    const gd1 = splitU - (splitU - gu0) * 0.14;
    fillQuad(
      ctx,
      proj(gd0, vGarEnd + 0.005, -garH * 0.78),
      proj(gd1, vGarEnd + 0.005, -garH * 0.78),
      proj(gd1, vGarEnd + 0.005, 0),
      proj(gd0, vGarEnd + 0.005, 0),
      '#f8fafc',
      '#64748b',
      0.65 * z
    );
    if (z >= 0.55) {
      for (const frac of [0.26, 0.52]) {
        strokeLine(
          ctx,
          proj(gd0, vGarEnd + 0.006, -garH * frac),
          proj(gd1, vGarEnd + 0.006, -garH * frac),
          '#94a3b8',
          0.55 * z
        );
      }
    }

    // Raised 2-story split-level bedroom wing (foreground right)
    const mainH = (8.8 + level * 1.5) * z;
    drawIsoLotPrism(
      ctx,
      proj,
      splitU - 0.03,
      gv0,
      uEnd,
      vMainEnd,
      mainH,
      z,
      '#64748b',
      '#e7e0d0',
      '#b8afa0',
      {
        floors: 2,
        winDensity: 3.4,
        litWin,
        nightFactor,
        seed: sp.subSeed,
      }
    );
    drawHipRoof(
      ctx,
      proj,
      splitU - 0.03,
      gv0,
      uEnd,
      vMainEnd,
      mainH,
      3.4 * z,
      z,
      '#57534e',
      '#44403c',
      '#292524',
      0.035,
      winter
    );

    if (posModInt(sp.subSeed, 3) !== 0) {
      const carColors = ['#ef4444', '#0ea5e9', '#eab308', '#10b981'];
      drawParkedCarIso(
        ctx,
        proj,
        (gu0 + splitU) * 0.5,
        (vGarEnd + sp.v1) * 0.5,
        false,
        z,
        carColors[posModInt(sp.subSeed, carColors.length)],
        '#f8fafc',
        nightFactor
      );
    }
  } else {
    const splitV = gv0 + dv * 0.42;
    const vEnd = sp.v1 - dv * 0.12;
    const uGarEnd = sp.u1 - du * 0.24;
    const uMainEnd = sp.u1 - du * 0.18;

    drawPavedPad(
      ctx,
      proj,
      uGarEnd,
      gv0 + 0.02,
      sp.u1 - 0.02,
      splitV - 0.02,
      '#cbd5e1',
      '#94a3b8',
      z
    );

    const garH = (5.8 + level * 0.8) * z;
    drawIsoLotPrism(
      ctx,
      proj,
      gu0 + du * 0.06,
      gv0,
      uGarEnd,
      splitV,
      garH,
      z,
      '#64748b',
      '#c26d4a',
      '#8c4a2f',
      { shadow: true }
    );
    drawHipRoof(
      ctx,
      proj,
      gu0 + du * 0.06,
      gv0,
      uGarEnd,
      splitV,
      garH,
      2.6 * z,
      z,
      '#57534e',
      '#44403c',
      '#292524',
      0.03,
      winter
    );

    const gd0 = gv0 + (splitV - gv0) * 0.16;
    const gd1 = splitV - (splitV - gv0) * 0.14;
    fillQuad(
      ctx,
      proj(uGarEnd + 0.005, gd0, -garH * 0.78),
      proj(uGarEnd + 0.005, gd1, -garH * 0.78),
      proj(uGarEnd + 0.005, gd1, 0),
      proj(uGarEnd + 0.005, gd0, 0),
      '#e2e8f0',
      '#64748b',
      0.65 * z
    );

    const mainH = (8.8 + level * 1.5) * z;
    drawIsoLotPrism(
      ctx,
      proj,
      gu0,
      splitV - 0.03,
      uMainEnd,
      vEnd,
      mainH,
      z,
      '#64748b',
      '#e7e0d0',
      '#b8afa0',
      {
        floors: 2,
        winDensity: 3.4,
        litWin,
        nightFactor,
        seed: sp.subSeed,
      }
    );
    drawHipRoof(
      ctx,
      proj,
      gu0,
      splitV - 0.03,
      uMainEnd,
      vEnd,
      mainH,
      3.4 * z,
      z,
      '#57534e',
      '#44403c',
      '#292524',
      0.035,
      winter
    );
  }

  const [tx, ty] = proj(sp.u0 + du * 0.16, sp.v1 - dv * 0.15, 0);
  drawMiniTree(ctx, tx, ty, 2.6, z, season, sp.subSeed + 6);
}

function renderHouseLot(ac: ArchLotContext): void {
  const { ctx, proj, mw, mh, era, season, z, seed, archStyle, facing, nightFactor, timeSec } = ac;
  const primaryFace: 'sw' | 'se' = facing.se && !facing.sw ? 'se' : 'sw';
  const fenceStyle: 'picket' | 'stone' | 'wrought_iron' =
    era <= 2 ? 'stone' : era >= 5 ? 'wrought_iron' : 'picket';

  // Full parcel lawn ground
  drawParcelLawn(ctx, proj, 0.03, 0.03, mw - 0.03, mh - 0.03, season, z, era >= 3);

  // 1x1 Single-Family Parcel
  if (mw === 1 && mh === 1) {
    const walkStyle = era >= 3 && posModInt(archStyle, 4) === 3 ? 'driveway' : 'walkway';
    drawStreetWalkwayOrDrive(ctx, ac.sx, ac.sy, ac.tileW, ac.tileH, z, facing, walkStyle);

    drawFenceSegment(ctx, proj, 0.05, 0.05, 0.95, 0.05, z, fenceStyle, false);
    drawFenceSegment(ctx, proj, 0.05, 0.05, 0.05, 0.95, z, fenceStyle, false);

    drawSingleHouseUnit(ac, {
      u0: 0.04,
      v0: 0.04,
      u1: 0.96,
      v1: 0.96,
      subSeed: seed,
      styleVariant: archStyle,
      faceSide: primaryFace,
    });

    drawFenceSegment(ctx, proj, 0.05, 0.95, 0.95, 0.95, z, fenceStyle, facing.sw || !facing.se);
    drawFenceSegment(ctx, proj, 0.95, 0.05, 0.95, 0.95, z, fenceStyle, facing.se);
    return;
  }

  // Elongated Strip (2x1, 1x2, 3x1, 1x3, 4x1, 1x4): Organic Pocket Row of Cottages
  if (mw === 1 || mh === 1) {
    const count = Math.max(mw, mh);
    const alongU = mw > 1;
    drawFenceSegment(ctx, proj, 0.04, 0.04, mw - 0.04, 0.04, z, fenceStyle, false);
    drawFenceSegment(ctx, proj, 0.04, 0.04, 0.04, mh - 0.04, z, fenceStyle, false);

    for (let i = 0; i < count; i++) {
      const u0 = alongU ? i + 0.03 : 0.04;
      const u1 = alongU ? i + 0.97 : 0.96;
      const v0 = alongU ? 0.04 : i + 0.03;
      const v1 = alongU ? 0.96 : i + 0.97;

      // Garden walkway to street
      if (primaryFace === 'sw') {
        drawPavedPad(ctx, proj, (u0 + u1) * 0.5 - 0.06, v1 - 0.22, (u0 + u1) * 0.5 + 0.06, v1 - 0.01, '#d6d3d1', '#a8a29e', z);
      } else {
        drawPavedPad(ctx, proj, u1 - 0.22, (v0 + v1) * 0.5 - 0.06, u1 - 0.01, (v0 + v1) * 0.5 + 0.06, '#d6d3d1', '#a8a29e', z);
      }

      drawSingleHouseUnit(ac, {
        u0,
        v0,
        u1,
        v1,
        subSeed: seed + i * 31,
        styleVariant: archStyle + (i % 2),
        faceSide: primaryFace,
      });
    }

    drawFenceSegment(ctx, proj, 0.04, mh - 0.04, mw - 0.04, mh - 0.04, z, fenceStyle, primaryFace === 'sw');
    drawFenceSegment(ctx, proj, mw - 0.04, 0.04, mw - 0.04, mh - 0.04, z, fenceStyle, primaryFace === 'se');
    return;
  }

  // Multi-Tile (2x2 .. 4x4): Charming Gated Cul-de-Sac / Courtyard Hamlet!
  const cu = mw * 0.5;
  const cv = mh * 0.5;
  const courtHalfU = clamp(mw * 0.18, 0.34, 0.78);
  const courtHalfV = clamp(mh * 0.18, 0.34, 0.78);
  const laneFill = era <= 2 ? '#d6cfc2' : '#cbd5e1';
  const laneTrim = era <= 2 ? '#a89f91' : '#94a3b8';

  // Entry lane from road into shared cul-de-sac court
  if (primaryFace === 'sw') {
    drawPavedPad(ctx, proj, cu - 0.24, cv, cu + 0.24, mh - 0.03, laneFill, laneTrim, z);
  } else {
    drawPavedPad(ctx, proj, cu, cv - 0.24, mw - 0.03, cv + 0.24, laneFill, laneTrim, z);
  }
  drawPavedPad(
    ctx,
    proj,
    cu - courtHalfU,
    cv - courtHalfV,
    cu + courtHalfU,
    cv + courtHalfV,
    laneFill,
    laneTrim,
    z,
    true
  );

  // Inner shared village green inside the court loop
  const greenU = courtHalfU * 0.62;
  const greenV = courtHalfV * 0.62;
  drawParcelLawn(ctx, proj, cu - greenU, cv - greenV, cu + greenU, cv + greenV, season, z, false);

  // Back perimeter fences (low u+v)
  drawFenceSegment(ctx, proj, 0.04, 0.04, mw - 0.04, 0.04, z, fenceStyle, false);
  drawFenceSegment(ctx, proj, 0.04, 0.04, 0.04, mh - 0.04, z, fenceStyle, false);

  // Compose 3–4 cottages around the shared green, sorted strictly by (u+v) back-to-front
  const quadU = Math.min(1.22, mw * 0.44);
  const quadV = Math.min(1.22, mh * 0.44);
  const cottages: SubParcelOpts[] = [
    // Back-North cottage
    {
      u0: 0.06,
      v0: 0.06,
      u1: 0.06 + quadU,
      v1: 0.06 + quadV,
      subSeed: seed + 11,
      styleVariant: archStyle,
      faceSide: 'sw',
      compactEnclave: true,
    },
    // East wing cottage
    {
      u0: mw - 0.06 - quadU,
      v0: 0.06,
      u1: mw - 0.06,
      v1: 0.06 + quadV,
      subSeed: seed + 29,
      styleVariant: archStyle + 1,
      faceSide: 'se',
      compactEnclave: true,
    },
    // West wing cottage
    {
      u0: 0.06,
      v0: mh - 0.06 - quadV,
      u1: 0.06 + quadU,
      v1: mh - 0.06,
      subSeed: seed + 47,
      styleVariant: archStyle + 2,
      faceSide: 'sw',
      compactEnclave: true,
    },
  ];

  // On grand 3x3..4x4 enclaves, add a 4th cottage on the opposite front flank while keeping the entry gate open!
  if (mw >= 3 && mh >= 3) {
    cottages.push({
      u0: mw - 0.06 - quadU * 0.92,
      v0: mh - 0.06 - quadV * 0.92,
      u1: mw - 0.06,
      v1: mh - 0.06,
      subSeed: seed + 71,
      styleVariant: archStyle + 3,
      faceSide: primaryFace,
      compactEnclave: true,
    });
  }

  cottages.sort((a, b) => a.u0 + a.u1 + a.v0 + a.v1 - (b.u0 + b.u1 + b.v0 + b.v1));

  // Draw back cottages before central green feature, foreground cottages after!
  const centerDepth = (cu + cv) * 2;
  for (const c of cottages) {
    if (c.u0 + c.u1 + c.v0 + c.v1 <= centerDepth) {
      drawSingleHouseUnit(ac, c);
    }
  }

  // Shared centerpiece on the green: Gazebo or Fountain + manicured hedges
  drawHedgeBox(ctx, proj, cu - greenU, cv - greenV, cu - greenU + 0.08, cv + greenV, 1.4 * z, z, season);
  drawHedgeBox(ctx, proj, cu - greenU, cv - greenV, cu + greenU, cv - greenV + 0.08, 1.4 * z, z, season);
  if (posModInt(seed + archStyle, 2) === 0 || mw >= 3) {
    drawGazebo(
      ctx,
      proj,
      cu,
      cv,
      clamp(Math.min(mw, mh) * 0.085, 0.16, 0.28),
      z,
      nightFactor,
      era <= 2 ? '#b45309' : '#64748b',
      era <= 2 ? '#78350f' : '#334155',
      season
    );
  } else {
    const [fx, fy] = proj(cu, cv, 0);
    drawFountain(ctx, fx, fy, z, timeSec, nightFactor);
  }

  // Cul-de-sac streetlamps & parked family car
  drawYardLamp(ctx, proj, cu - courtHalfU * 0.85, cv + courtHalfV * 0.75, z, nightFactor);
  drawYardLamp(ctx, proj, cu + courtHalfU * 0.75, cv - courtHalfV * 0.85, z, nightFactor);
  if (era >= 3) {
    drawParkedCarIso(
      ctx,
      proj,
      cu + courtHalfU * 0.65,
      cv + courtHalfV * 0.45,
      primaryFace === 'sw',
      z,
      '#38bdf8',
      '#f8fafc',
      nightFactor
    );
  }

  // Foreground cottages (high u+v)
  for (const c of cottages) {
    if (c.u0 + c.u1 + c.v0 + c.v1 > centerDepth) {
      drawSingleHouseUnit(ac, c);
    }
  }

  // Foreground shade trees & gated hamlet wall/fence
  const [ftx, fty] =
    primaryFace === 'sw'
      ? proj(mw - 0.22, mh - 0.24, 0)
      : proj(0.24, mh - 0.22, 0);
  if (mw < 3 || mh < 3) {
    drawMiniTree(ctx, ftx, fty, 3.1, z, season, seed + 9);
  }
  drawFenceSegment(ctx, proj, 0.04, mh - 0.04, mw - 0.04, mh - 0.04, z, fenceStyle, primaryFace === 'sw');
  drawFenceSegment(ctx, proj, mw - 0.04, 0.04, mw - 0.04, mh - 0.04, z, fenceStyle, primaryFace === 'se');
}

/* ============================================================================
 * 2. TOWNHOUSE — URBAN ROWHOUSES & PERIMETER COURTYARD BLOCKS (1x1 .. 4x4)
 * ========================================================================== */

interface RowhouseBayOpts {
  u0: number;
  v0: number;
  u1: number;
  v1: number;
  bayIdx: number;
  style: number;
  faceSide: 'sw' | 'se';
  drawStoop: boolean;
}

function drawTownhouseBay(ac: ArchLotContext, bay: RowhouseBayOpts): void {
  const { ctx, proj, era, level, season, z, litWin, nightFactor, seed, timeSec, smokeStrength } = ac;
  const bSeed = seed + bay.bayIdx * 19;
  const floors = clamp(2 + level + (era >= 3 ? 1 : 0), 3, 5);
  const heightJitter = ((bay.bayIdx % 3) - 1) * 0.8 * z;
  const wallH = (floors * 4.5 + 2.2) * z + heightJitter;

  // Era I–II: Medieval / Renaissance Burgher Timber & Stone Rowhouse
  if (era <= 2) {
    const stoneBaseH = 4.2 * z;
    const upperH = Math.max(5.5 * z, wallH - stoneBaseH);
    const roofH = 5.6 * z;
    drawIsoLotPrism(
      ctx,
      proj,
      bay.u0,
      bay.v0,
      bay.u1,
      bay.v1,
      stoneBaseH,
      z,
      '#a8a29e',
      '#a8a29e',
      '#78716c',
      { arches: true, litWin, nightFactor }
    );
    const tones: [string, string][] = [
      ['#f3ead6', '#c4b69c'],
      ['#e9d8be', '#b8a386'],
      ['#dfc4a8', '#ad8f72'],
    ];
    const [wL, wR] = tones[posModInt(bSeed, tones.length)];
    drawIsoLotGable(
      ctx,
      proj,
      bay.u0 - 0.015,
      bay.v0 - 0.015,
      bay.u1 + 0.015,
      bay.v1 + 0.015,
      upperH,
      roofH,
      z,
      '#b45339',
      '#7c2d12',
      wL,
      wR,
      {
        yBaseOff: stoneBaseH,
        floors: floors - 1,
        winDensity: 3.6,
        litWin,
        nightFactor,
        seed: bSeed,
        chimney: bay.bayIdx % 2 === 0,
        shadow: false,
        season,
      }
    );
    drawHalfTimberOverlay(ctx, proj, bay.u0 - 0.015, bay.v0 - 0.015, bay.u1 + 0.015, bay.v1 + 0.015, stoneBaseH, upperH, z);
    if (smokeStrength > 0.15 && bay.bayIdx % 2 === 0) {
      const [sx0, sy0] = proj((bay.u0 + bay.u1) * 0.5, (bay.v0 + bay.v1) * 0.5, -(wallH + roofH));
      drawChimneySmoke(ctx, sx0, sy0, z, timeSec, posModInt(bSeed, 61) * 0.15, smokeStrength);
    }
    return;
  }

  const tStyle = posModInt(bay.style, 4);

  // (0) New York Brownstone with front stoop steps, iron railings & bracketed cornice
  if (tStyle === 0) {
    const brownTones: [string, string, string][] = [
      ['#92563c', '#613624', '#462518'],
      ['#824b35', '#552e1e', '#3d2015'],
      ['#a16246', '#6d3e29', '#4f2c1d'],
    ];
    const [bL, bR, plinthCol] = brownTones[posModInt(bSeed, brownTones.length)];
    const plinthH = 3.2 * z;

    drawIsoLotPrism(
      ctx,
      proj,
      bay.u0,
      bay.v0,
      bay.u1,
      bay.v1,
      plinthH,
      z,
      plinthCol,
      bR,
      plinthCol,
      { shadow: true }
    );
    drawIsoLotPrism(
      ctx,
      proj,
      bay.u0,
      bay.v0,
      bay.u1,
      bay.v1,
      wallH - plinthH,
      z,
      '#475569',
      bL,
      bR,
      {
        yBaseOff: plinthH,
        floors: floors - 1,
        winDensity: 4.0,
        litWin,
        nightFactor,
        seed: bSeed,
        spandrelCol: 'rgba(245, 222, 198, 0.28)',
        parapetDeckCol: '#334155',
        shadow: false,
      }
    );

    // Projecting dark brownstone Italianate cornice
    drawIsoLotPrism(
      ctx,
      proj,
      bay.u0 - 0.015,
      bay.v0 - 0.015,
      bay.u1 + 0.015,
      bay.v1 + 0.015,
      1.3 * z,
      z,
      '#5c3422',
      '#784732',
      '#3b2014',
      { yBaseOff: wallH, shadow: false, season }
    );

    if (era >= 5) {
      drawLotRoofPenthouse(ctx, proj, bay.u0, bay.v0, bay.u1, bay.v1, wallH + 1.3 * z, z, nightFactor, 'solar');
    }

    if (bay.drawStoop) {
      const su = bay.faceSide === 'sw' ? (bay.u0 + bay.u1) * 0.5 : bay.u1;
      const sv = bay.faceSide === 'sw' ? bay.v1 : (bay.v0 + bay.v1) * 0.5;
      drawBrownstoneStoop(ctx, proj, su, sv, bay.faceSide, z, '#b59e8c', '#786658', '#3e1f14', litWin);
    }
    return;
  }

  // (1) Georgian Crimson-Brick with ivory quoins, white sash lintels & slate dormers
  if (tStyle === 1) {
    const brickTones: [string, string][] = [
      ['#ab3d30', '#75251c'],
      ['#9c3529', '#692018'],
      ['#b84a39', '#802d21'],
    ];
    const [bL, bR] = brickTones[posModInt(bSeed, brickTones.length)];
    const roofH = 5.4 * z;

    drawIsoLotPrism(
      ctx,
      proj,
      bay.u0,
      bay.v0,
      bay.u1,
      bay.v1,
      wallH,
      z,
      bL,
      bL,
      bR,
      {
        floors,
        winDensity: 4.1,
        litWin,
        nightFactor,
        seed: bSeed,
        quoins: true,
        spandrelCol: 'rgba(248, 250, 252, 0.42)',
        trimCol: '#f8fafc',
      }
    );

    drawMansardRoof(
      ctx,
      proj,
      bay.u0,
      bay.v0,
      bay.u1,
      bay.v1,
      wallH,
      roofH,
      z,
      '#475569',
      '#263244',
      '#64748b',
      litWin,
      season
    );

    // Brick party-wall chimney stack
    drawIsoLotPrism(
      ctx,
      proj,
      bay.u0 + 0.03,
      bay.v0 + 0.04,
      bay.u0 + 0.13,
      bay.v0 + 0.14,
      2.8 * z,
      z,
      '#e2e8f0',
      bL,
      bR,
      { yBaseOff: wallH + roofH * 0.75, shadow: false }
    );

    if (bay.drawStoop) {
      const su = bay.faceSide === 'sw' ? (bay.u0 + bay.u1) * 0.5 : bay.u1;
      const sv = bay.faceSide === 'sw' ? bay.v1 : (bay.v0 + bay.v1) * 0.5;
      drawBrownstoneStoop(ctx, proj, su, sv, bay.faceSide, z, '#f8fafc', '#cbd5e1', '#1e293b', litWin);
    }
    return;
  }

  // (2) Amsterdam / Flemish Stepped-Gable Canal Houses
  if (tStyle === 2) {
    const dutchPalettes: [string, string][] = [
      ['#9a3b2e', '#68231a'],
      ['#475569', '#263142'],
      ['#c26a38', '#8a4520'],
      ['#6e3b3b', '#472222'],
    ];
    const [bL, bR] = dutchPalettes[posModInt(bSeed, dutchPalettes.length)];
    const gableH = (5.8 + (bay.bayIdx % 2) * 1.1) * z;

    drawIsoLotPrism(
      ctx,
      proj,
      bay.u0,
      bay.v0,
      bay.u1,
      bay.v1,
      wallH,
      z,
      bL,
      bL,
      bR,
      {
        floors,
        winDensity: 4.2,
        litWin,
        nightFactor,
        seed: bSeed,
        spandrelCol: 'rgba(248, 250, 252, 0.3)',
        dayGlassL: '#334155',
        dayGlassR: '#0f172a',
      }
    );

    drawSteppedGableCrown(
      ctx,
      proj,
      bay.u0,
      bay.v0,
      bay.u1,
      bay.v1,
      wallH,
      gableH,
      z,
      bay.faceSide,
      bL,
      bR,
      '#c25938',
      '#85351e',
      '#f8fafc',
      litWin,
      season
    );

    if (bay.drawStoop) {
      const su = bay.faceSide === 'sw' ? (bay.u0 + bay.u1) * 0.5 : bay.u1;
      const sv = bay.faceSide === 'sw' ? bay.v1 : (bay.v0 + bay.v1) * 0.5;
      drawBrownstoneStoop(ctx, proj, su, sv, bay.faceSide, z, '#e2e8f0', '#94a3b8', '#14532d', litWin);
    }
    return;
  }

  // (3) Parisian Haussmann Limestone with zinc-slate mansard roof & wrought-iron balconies
  const stoneL = '#ece1cc';
  const stoneR = '#bfb299';
  const mansardH = 5.8 * z;

  drawIsoLotPrism(
    ctx,
    proj,
    bay.u0,
    bay.v0,
    bay.u1,
    bay.v1,
    wallH,
    z,
    stoneL,
    stoneL,
    stoneR,
    {
      floors,
      winDensity: 4.0,
      litWin,
      nightFactor,
      seed: bSeed,
      arches: bay.drawStoop,
      archFill: litWin ? 'rgba(253, 230, 138, 0.8)' : '#1e293b',
      spandrelCol: 'rgba(120, 113, 108, 0.35)',
    }
  );

  // Continuous Parisian black wrought-iron balconies on piano nobile (2nd) & top cornice floor
  if (z >= 0.5) {
    ctx.strokeStyle = '#1e293b';
    ctx.lineWidth = Math.max(0.75, 1.0 * z);
    ctx.beginPath();
    for (const frac of [0.36, 0.86]) {
      const by = -wallH * frac;
      const pL = proj(bay.u0 + 0.02, bay.v1 + 0.02, by);
      const pF = proj(bay.u1 + 0.02, bay.v1 + 0.02, by);
      const pR = proj(bay.u1 + 0.02, bay.v0 + 0.02, by);
      ctx.moveTo(pL[0], pL[1]);
      ctx.lineTo(pF[0], pF[1]);
      ctx.lineTo(pR[0], pR[1]);
    }
    ctx.stroke();
  }

  drawMansardRoof(
    ctx,
    proj,
    bay.u0 - 0.01,
    bay.v0 - 0.01,
    bay.u1 + 0.01,
    bay.v1 + 0.01,
    wallH,
    mansardH,
    z,
    '#4f627a',
    '#2c3a4d',
    '#64748b',
    litWin,
    season
  );

  // Terracotta Parisian chimney pots on mansard deck
  drawIsoLotPrism(
    ctx,
    proj,
    bay.u0 + 0.14,
    bay.v0 + 0.14,
    bay.u0 + 0.24,
    bay.v0 + 0.24,
    2.1 * z,
    z,
    '#ea580c',
    '#d6c7b2',
    '#a89984',
    { yBaseOff: wallH + mansardH, shadow: false }
  );
}

function renderTownhouseLot(ac: ArchLotContext): void {
  const {
    ctx,
    proj,
    mw,
    mh,
    season,
    z,
    archStyle,
    seed,
    facing,
    nightFactor,
    timeSec,
    sameZoneSW,
    sameZoneSE,
    sameZoneNW,
    sameZoneNE,
  } = ac;

  const primaryFace: 'sw' | 'se' = facing.se && !facing.sw ? 'se' : 'sw';

  // 1x1 or Elongated Rowhouse Terrace (1x1, 2x1, 1x2, 3x1, 1x3, 4x1, 1x4)
  if (mw === 1 || mh === 1) {
    drawParcelLawn(ctx, proj, 0.03, 0.03, mw - 0.03, mh - 0.03, season, z, false);

    // Streetwall continuity: widen along row axis when adjacent townhouses share the streetwall!
    const streetwallAlongU =
      (mh === 1 && mw > 1) || (mw === 1 && mh === 1 && primaryFace === 'sw');

    if (streetwallAlongU) {
      const contU = Boolean(sameZoneSE || sameZoneNW || (sameZoneSW && !facing.sw));
      const u0 = sameZoneNW || contU ? 0.04 : 0.09;
      const u1 = sameZoneSE || contU ? mw - 0.04 : mw - 0.09;
      const v0 = sameZoneNE ? 0.06 : 0.15;
      const v1 = facing.sw || !facing.se ? mh - 0.17 : sameZoneSW ? mh - 0.04 : mh - 0.12;

      // Sidewalk paving strip along front stoop edge
      drawPavedPad(ctx, proj, u0, v1, u1, mh - 0.02, '#cbd5e1', '#94a3b8', z);

      // Rear private garden tree(s) drawn first (low u+v)
      for (let t = 0; t < mw; t++) {
        const [tx, ty] = proj(t + 0.5, 0.09, 0);
        drawMiniTree(ctx, tx, ty, 2.2, z, season, seed + t * 7);
      }

      const bays = Math.max(2, mw * 2);
      const stepU = (u1 - u0) / bays;
      for (let b = 0; b < bays; b++) {
        drawTownhouseBay(ac, {
          u0: u0 + b * stepU,
          v0,
          u1: u0 + (b + 1) * stepU,
          v1,
          bayIdx: b,
          style: archStyle,
          faceSide: 'sw',
          drawStoop: true,
        });
      }
    } else {
      const contV = Boolean(sameZoneSW || sameZoneNE || (sameZoneSE && !facing.se));
      const v0 = sameZoneNE || contV ? 0.04 : 0.09;
      const v1 = sameZoneSW || contV ? mh - 0.04 : mh - 0.09;
      const u0 = sameZoneNW ? 0.06 : 0.15;
      const u1 = facing.se ? mw - 0.17 : sameZoneSE ? mw - 0.04 : mw - 0.12;

      drawPavedPad(ctx, proj, u1, v0, mw - 0.02, v1, '#cbd5e1', '#94a3b8', z);

      for (let t = 0; t < mh; t++) {
        const [tx, ty] = proj(0.09, t + 0.5, 0);
        drawMiniTree(ctx, tx, ty, 2.2, z, season, seed + t * 11);
      }

      const bays = Math.max(2, mh * 2);
      const stepV = (v1 - v0) / bays;
      for (let b = 0; b < bays; b++) {
        drawTownhouseBay(ac, {
          u0,
          v0: v0 + b * stepV,
          u1,
          v1: v0 + (b + 1) * stepV,
          bayIdx: b,
          style: archStyle,
          faceSide: 'se',
          drawStoop: true,
        });
      }
    }
    return;
  }

  // Square / Multi-Tile Blocks (2x2 .. 4x4): Perimeter U-Block / Courtyard Brownstone Block!
  const uMin = sameZoneNW ? 0.04 : 0.07;
  const vMin = sameZoneNE ? 0.04 : 0.07;
  const uMax = sameZoneSE && !facing.se ? mw - 0.04 : mw - 0.13;
  const vMax = sameZoneSW && !facing.sw ? mh - 0.04 : mh - 0.13;

  // Sidewalk apron around outer streetwall
  drawPavedPad(ctx, proj, 0.02, 0.02, mw - 0.02, mh - 0.02, '#cbd5e1', '#94a3b8', z);

  // Wing thickness scales cleanly so central private courtyard is wide and sunny
  const wingT = clamp(Math.min(mw, mh) * 0.27, 0.52, 0.78);
  const cU0 = uMin + wingT;
  const cV0 = vMin + wingT;
  const cU1 = uMax - (primaryFace === 'sw' ? 0.06 : wingT);
  const cV1 = vMax - (primaryFace === 'sw' ? wingT : 0.06);

  // Lush private interior courtyard ground (lawn + flagstone walkways)
  drawParcelLawn(ctx, proj, cU0, cV0, cU1, cV1, season, z, false);
  const cu = (cU0 + cU1) * 0.5;
  const cv = (cV0 + cV1) * 0.5;
  drawPavedPad(ctx, proj, cu - 0.18, cV0 + 0.04, cu + 0.18, cV1 - 0.04, '#e7e0d2', '#a8a29e', z);
  drawPavedPad(ctx, proj, cU0 + 0.04, cv - 0.18, cU1 - 0.04, cv + 0.18, '#e7e0d2', '#a8a29e', z);

  // 1) Back-NE wing along v = vMin (lowest u+v, drawn FIRST)
  const neBays = Math.max(3, Math.round((uMax - uMin) * 1.8));
  const neStep = (uMax - uMin) / neBays;
  for (let i = 0; i < neBays; i++) {
    drawTownhouseBay(ac, {
      u0: uMin + i * neStep,
      v0: vMin,
      u1: uMin + (i + 1) * neStep,
      v1: vMin + wingT,
      bayIdx: i,
      style: archStyle,
      faceSide: 'se',
      drawStoop: i === neBays - 1 && facing.se,
    });
  }

  // 2) Back-NW wing along u = uMin (drawn SECOND, excluding top-left corner already built)
  const nwSpan = (primaryFace === 'sw' ? vMax - wingT : vMax) - (vMin + wingT);
  const nwBays = Math.max(1, Math.round(nwSpan * 1.8));
  const nwStep = nwSpan / nwBays;
  for (let j = 0; j < nwBays; j++) {
    drawTownhouseBay(ac, {
      u0: uMin,
      v0: vMin + wingT + j * nwStep,
      u1: uMin + wingT,
      v1: vMin + wingT + (j + 1) * nwStep,
      bayIdx: neBays + j,
      style: archStyle,
      faceSide: 'sw',
      drawStoop: false,
    });
  }

  // 3) Private interior courtyard micro-life: Fountain, seasonal shade trees, wooden benches & lamps!
  const [fx, fy] = proj(cu, cv, 0);
  drawFountain(ctx, fx, fy, z, timeSec, nightFactor);

  const treeOffsets: [number, number][] = [
    [cU0 + 0.18, cV0 + 0.18],
    [cU1 - 0.18, cV0 + 0.18],
    [cU0 + 0.18, cV1 - 0.18],
    [cU1 - 0.18, cV1 - 0.18],
  ];
  for (let idx = 0; idx < treeOffsets.length; idx++) {
    const [tu, tv] = treeOffsets[idx];
    if (tu > cU0 + 0.05 && tu < cU1 - 0.05 && tv > cV0 + 0.05 && tv < cV1 - 0.05) {
      const [tx, ty] = proj(tu, tv, 0);
      drawMiniTree(ctx, tx, ty, 2.5, z, season, seed + idx * 13);
    }
  }

  // Courtyard wooden benches & warm lamps around fountain
  if (z >= 0.55) {
    drawIsoLotPrism(ctx, proj, cu - 0.24, cv + 0.18, cu - 0.08, cv + 0.25, 1.0 * z, z, '#92400e', '#78350f', '#451a03', { shadow: false });
    drawIsoLotPrism(ctx, proj, cu + 0.08, cv + 0.18, cu + 0.24, cv + 0.25, 1.0 * z, z, '#92400e', '#78350f', '#451a03', { shadow: false });
    drawYardLamp(ctx, proj, cu - 0.26, cv - 0.16, z, nightFactor);
    drawYardLamp(ctx, proj, cu + 0.26, cv + 0.16, z, nightFactor);
  }

  // 4) Foreground street-facing wing + wrought-iron gated courtyard side (drawn LAST, high u+v)
  if (primaryFace === 'sw') {
    // Wrought-iron gated garden entrance along SE courtyard edge so you can see right into the oasis!
    drawFenceSegment(ctx, proj, uMax - 0.04, vMin + wingT, uMax - 0.04, vMax - wingT, z, 'wrought_iron', true);

    const swBays = Math.max(3, Math.round((uMax - uMin) * 1.9));
    const swStep = (uMax - uMin) / swBays;
    for (let i = 0; i < swBays; i++) {
      drawTownhouseBay(ac, {
        u0: uMin + i * swStep,
        v0: vMax - wingT,
        u1: uMin + (i + 1) * swStep,
        v1: vMax,
        bayIdx: 20 + i,
        style: archStyle,
        faceSide: 'sw',
        drawStoop: true,
      });
    }
  } else {
    drawFenceSegment(ctx, proj, uMin + wingT, vMax - 0.04, uMax - wingT, vMax - 0.04, z, 'wrought_iron', true);

    const seSpan = vMax - (vMin + wingT);
    const seBays = Math.max(2, Math.round(seSpan * 1.9));
    const seStep = seSpan / seBays;
    for (let j = 0; j < seBays; j++) {
      drawTownhouseBay(ac, {
        u0: uMax - wingT,
        v0: vMin + wingT + j * seStep,
        u1: uMax,
        v1: vMin + wingT + (j + 1) * seStep,
        bayIdx: 20 + j,
        style: archStyle,
        faceSide: 'se',
        drawStoop: true,
      });
    }
  }
}

/* ============================================================================
 * 3. VILLA — LUXURY ESTATES & PALATIAL GATED COMPOUNDS (1x1 .. 4x4)
 * ========================================================================== */

function drawParterreGarden(
  ctx: CanvasRenderingContext2D,
  proj: LotProj,
  u0: number,
  v0: number,
  u1: number,
  v1: number,
  z: number,
  season: Season,
  seed: number
): void {
  drawPavedPad(ctx, proj, u0, v0, u1, v1, '#e7dfd1', '#bfb39f', z);
  const um = (u0 + u1) * 0.5;
  const vm = (v0 + v1) * 0.5;
  const padU = (u1 - u0) * 0.08;
  const padV = (v1 - v0) * 0.08;
  const quads: [number, number, number, number][] = [
    [u0 + padU, v0 + padV, um - padU * 0.6, vm - padV * 0.6],
    [um + padU * 0.6, v0 + padV, u1 - padU, vm - padV * 0.6],
    [u0 + padU, vm + padV * 0.6, um - padU * 0.6, v1 - padV],
    [um + padU * 0.6, vm + padV * 0.6, u1 - padU, v1 - padV],
  ];
  for (let i = 0; i < quads.length; i++) {
    const [qu0, qv0, qu1, qv1] = quads[i];
    if (qu1 - qu0 > 0.08 && qv1 - qv0 > 0.08) {
      drawHedgeBox(ctx, proj, qu0, qv0, qu1, qv1, 1.35 * z, z, season);
      if (qu1 - qu0 > 0.22 && qv1 - qv0 > 0.22) {
        drawFlowerBed(
          ctx,
          proj,
          qu0 + 0.05,
          qv0 + 0.05,
          qu1 - 0.05,
          qv1 - 0.05,
          z,
          season,
          seed + i * 7,
          0.3 * z
        );
      }
    }
  }
}

function drawVillaManorCore(
  ac: ArchLotContext,
  u0: number,
  v0: number,
  u1: number,
  v1: number,
  vStyle: number,
  hasGuestWings: boolean
): void {
  const { ctx, proj, era, level, season, z, litWin, nightFactor, seed } = ac;
  const du = u1 - u0;
  const dv = v1 - v0;
  const winter = season === 'Winter';

  // (0) Tuscan Terracotta Villa with arched loggia & campanile belvedere
  if (vStyle === 0) {
    const mainH = (9.5 + level * 1.9) * z;
    const roofH = (4.6 + level * 0.5) * z;
    const stuccoL = '#f3d4aa';
    const stuccoR = '#c29b6d';
    const tileL = '#c95c38';
    const tileM = '#ad4a2a';
    const tileD = '#82331b';

    if (hasGuestWings) {
      // Symmetrical flanking Tuscan loggia wings (back-to-front)
      const wH = mainH * 0.72;
      drawIsoLotPrism(
        ctx,
        proj,
        u0,
        v0,
        u0 + du * 0.34,
        v1,
        wH,
        z,
        stuccoL,
        stuccoL,
        stuccoR,
        { floors: 1, litWin, nightFactor, arches: true, quoins: true }
      );
      drawHipRoof(ctx, proj, u0, v0, u0 + du * 0.34, v1, wH, roofH * 0.78, z, tileL, tileM, tileD, 0.03, winter);

      drawIsoLotPrism(
        ctx,
        proj,
        u0,
        v0,
        u1,
        v0 + dv * 0.34,
        wH,
        z,
        stuccoL,
        stuccoL,
        stuccoR,
        { floors: 1, litWin, nightFactor, arches: true, quoins: true }
      );
      drawHipRoof(ctx, proj, u0, v0, u1, v0 + dv * 0.34, wH, roofH * 0.78, z, tileL, tileM, tileD, 0.03, winter);
    }

    const mu0 = hasGuestWings ? u0 + du * 0.16 : u0;
    const mv0 = hasGuestWings ? v0 + dv * 0.16 : v0;
    const mu1 = hasGuestWings ? u1 - du * 0.08 : u1;
    const mv1 = hasGuestWings ? v1 - dv * 0.08 : v1;

    drawIsoLotPrism(
      ctx,
      proj,
      mu0,
      mv0,
      mu1,
      mv1,
      mainH,
      z,
      stuccoL,
      stuccoL,
      stuccoR,
      {
        floors: 2,
        winDensity: 3.4,
        litWin,
        nightFactor,
        seed,
        arches: true,
        quoins: true,
        spandrelCol: 'rgba(255, 247, 237, 0.45)',
      }
    );
    drawHipRoof(ctx, proj, mu0, mv0, mu1, mv1, mainH, roofH, z, tileL, tileM, tileD, 0.035, winter);

    // Tuscan square belvedere tower on level >= 2 or multi-tile
    if (level >= 2 || hasGuestWings) {
      const tw = Math.min(0.32, (mu1 - mu0) * 0.42);
      const tu0 = mu0 + 0.06;
      const tv0 = mv0 + 0.06;
      const belvH = mainH * 0.48;
      drawIsoLotPrism(
        ctx,
        proj,
        tu0,
        tv0,
        tu0 + tw,
        tv0 + tw,
        belvH,
        z,
        stuccoL,
        stuccoL,
        stuccoR,
        {
          yBaseOff: mainH + roofH * 0.35,
          floors: 1,
          winDensity: 4.0,
          litWin,
          nightFactor,
          arches: true,
          shadow: false,
        }
      );
      drawHipRoof(
        ctx,
        proj,
        tu0,
        tv0,
        tu0 + tw,
        tv0 + tw,
        mainH + roofH * 0.35 + belvH,
        3.2 * z,
        z,
        tileL,
        tileM,
        tileD,
        0.03,
        winter
      );
    }
    return;
  }

  // (1) French Slate Château with twin cylindrical corner turrets & steep mansard roof
  if (vStyle === 1) {
    const mainH = (10.5 + level * 2.1) * z;
    const mansardH = (6.0 + level * 0.7) * z;
    const stoneL = '#f3ecde';
    const stoneR = '#c4baa6';
    const slateL = '#465973';
    const slateD = '#263345';

    // Back corner turret first (low u+v)
    const radPx = clamp(Math.min(du, dv) * 4.2 * z, 2.2 * z, 4.4 * z);
    drawChateauTurret(
      ctx,
      proj,
      u0 + 0.05,
      v0 + 0.05,
      radPx,
      mainH * 1.06,
      7.2 * z,
      z,
      stoneL,
      stoneL,
      stoneR,
      slateL,
      slateD,
      litWin,
      0,
      winter
    );

    if (hasGuestWings) {
      const wH = mainH * 0.76;
      drawIsoLotPrism(
        ctx,
        proj,
        u0,
        v0 + dv * 0.15,
        u0 + du * 0.32,
        v1,
        wH,
        z,
        stoneL,
        stoneL,
        stoneR,
        { floors: 2, winDensity: 3.3, litWin, nightFactor, quoins: true }
      );
      drawMansardRoof(ctx, proj, u0, v0 + dv * 0.15, u0 + du * 0.32, v1, wH, mansardH * 0.72, z, slateL, slateD, '#64748b', litWin, season);

      drawIsoLotPrism(
        ctx,
        proj,
        u0 + du * 0.15,
        v0,
        u1,
        v0 + dv * 0.32,
        wH,
        z,
        stoneL,
        stoneL,
        stoneR,
        { floors: 2, winDensity: 3.3, litWin, nightFactor, quoins: true }
      );
      drawMansardRoof(ctx, proj, u0 + du * 0.15, v0, u1, v0 + dv * 0.32, wH, mansardH * 0.72, z, slateL, slateD, '#64748b', litWin, season);
    }

    const mu0 = hasGuestWings ? u0 + du * 0.14 : u0 + 0.04;
    const mv0 = hasGuestWings ? v0 + dv * 0.14 : v0 + 0.04;
    const mu1 = u1 - 0.04;
    const mv1 = v1 - 0.04;

    drawIsoLotPrism(
      ctx,
      proj,
      mu0,
      mv0,
      mu1,
      mv1,
      mainH,
      z,
      stoneL,
      stoneL,
      stoneR,
      {
        floors: level >= 2 ? 3 : 2,
        winDensity: 3.6,
        litWin,
        nightFactor,
        seed,
        quoins: true,
        arches: true,
        spandrelCol: 'rgba(255, 255, 255, 0.5)',
      }
    );
    drawMansardRoof(ctx, proj, mu0, mv0, mu1, mv1, mainH, mansardH, z, slateL, slateD, '#64748b', litWin, season);

    // Twin cylindrical turrets flanking the grand front facade!
    drawChateauTurret(
      ctx,
      proj,
      mu0 + 0.02,
      mv1 - 0.02,
      radPx,
      mainH * 1.1,
      7.8 * z,
      z,
      stoneL,
      stoneL,
      stoneR,
      slateL,
      slateD,
      litWin,
      0,
      winter
    );
    drawChateauTurret(
      ctx,
      proj,
      mu1 - 0.02,
      mv0 + 0.02,
      radPx,
      mainH * 1.1,
      7.8 * z,
      z,
      stoneL,
      stoneL,
      stoneR,
      slateL,
      slateD,
      litWin,
      0,
      winter
    );
    return;
  }

  // (2) Era >= 4: Ultra-Modern Cantilevered Glass Pavilion with warm wood soffits
  //     Era <= 3: Classical Palladian / Prairie Limestone Pavilion with wood soffit eaves
  if (era < 4) {
    const mainH = (9.2 + level * 1.8) * z;
    drawIsoLotPrism(
      ctx,
      proj,
      u0,
      v0,
      u1,
      v1,
      mainH,
      z,
      '#f8fafc',
      '#f1efe8',
      '#c7c1b4',
      {
        floors: 2,
        winDensity: 3.5,
        litWin,
        nightFactor,
        seed,
        arches: true,
        quoins: true,
        trimCol: '#b45309',
      }
    );
    drawHipRoof(ctx, proj, u0 - 0.02, v0 - 0.02, u1 + 0.02, v1 + 0.02, mainH, 4.2 * z, z, '#94a3b8', '#64748b', '#475569', 0.05, winter);
    return;
  }

  // Ultra-Modern Cantilevered Glass Pavilion (era >= 4)
  const lowerH = (5.8 + level * 1.1) * z;
  const upperH = (5.6 + level * 1.2) * z;

  // Recessed dark basalt & glass ground pavilion
  const gu0 = u0 + du * 0.08;
  const gv0 = v0 + dv * 0.08;
  const gu1 = u1 - du * 0.18;
  const gv1 = v1 - dv * 0.18;
  drawIsoLotPrism(
    ctx,
    proj,
    gu0,
    gv0,
    gu1,
    gv1,
    lowerH,
    z,
    '#334155',
    '#e2e8f0',
    '#94a3b8',
    {
      floors: 1,
      winDensity: 2.8,
      litWin,
      nightFactor,
      seed,
      dayGlassL: '#7dd3fc',
      dayGlassR: '#0284c7',
    }
  );

  // Warm teak/cedar wood soffit slab projecting dramatically outward (cantilever!)
  const cu0 = u0;
  const cv0 = v0;
  const cu1 = u1 + du * 0.05;
  const cv1 = v1 + dv * 0.05;
  drawIsoLotPrism(
    ctx,
    proj,
    cu0,
    cv0,
    cu1,
    cv1,
    1.2 * z,
    z,
    '#f8fafc',
    '#d97706',
    '#92400e',
    { yBaseOff: lowerH, shadow: false }
  );

  // Cantilevered upper floor-to-ceiling glass box
  drawIsoLotPrism(
    ctx,
    proj,
    cu0 + 0.02,
    cv0 + 0.02,
    cu1 - 0.02,
    cv1 - 0.02,
    upperH,
    z,
    '#cbd5e1',
    '#f8fafc',
    '#cbd5e1',
    {
      yBaseOff: lowerH + 1.2 * z,
      floors: 1,
      winDensity: 2.6,
      litWin,
      nightFactor,
      seed: seed + 13,
      dayGlassL: '#bae6fd',
      dayGlassR: '#38bdf8',
      parapetDeckCol: era >= 5 ? '#15803d' : '#475569',
      shadow: false,
    }
  );

  // Upper floating roof slab with warm wood fasciasoffit + rooftop solar
  drawIsoLotPrism(
    ctx,
    proj,
    cu0 - 0.02,
    cv0 - 0.02,
    cu1 + 0.03,
    cv1 + 0.03,
    1.1 * z,
    z,
    '#f8fafc',
    '#d97706',
    '#92400e',
    { yBaseOff: lowerH + 1.2 * z + upperH, shadow: false, season }
  );
  drawLotRoofPenthouse(
    ctx,
    proj,
    cu0 + 0.06,
    cv0 + 0.06,
    cu1 - 0.06,
    cv1 - 0.06,
    lowerH + 2.3 * z + upperH,
    z,
    nightFactor,
    'solar'
  );
}

function renderVillaLot(ac: ArchLotContext): void {
  const { ctx, proj, mw, mh, era, season, z, archStyle, seed, facing, nightFactor, timeSec } = ac;
  const vStyle = posModInt(archStyle, 3);
  const isModernGlass = vStyle === 2 && era >= 4;
  const primaryFace: 'sw' | 'se' = facing.se && !facing.sw ? 'se' : 'sw';

  drawParcelLawn(ctx, proj, 0.03, 0.03, mw - 0.03, mh - 0.03, season, z, true);

  // Back estate wrought-iron / stone perimeter walls
  drawFenceSegment(ctx, proj, 0.04, 0.04, mw - 0.04, 0.04, z, 'wrought_iron', false);
  drawFenceSegment(ctx, proj, 0.04, 0.04, 0.04, mh - 0.04, z, 'wrought_iron', false);

  // 1x1 Compact Jewel-Box Luxury Villa
  if (mw === 1 && mh === 1) {
    if (vStyle === 1) {
      drawParterreGarden(ctx, proj, 0.16, 0.7, 0.88, 0.92, z, season, seed);
    } else {
      drawSwimmingPool(ctx, proj, 0.2, 0.71, 0.9, 0.93, z, timeSec, nightFactor, 0, isModernGlass);
    }

    drawVillaManorCore(ac, 0.12, 0.1, 0.78, 0.68, vStyle, false);

    const [tx, ty] = proj(0.86, 0.24, 0);
    if (vStyle === 0) drawCypressTree(ctx, tx, ty, 9.2, z, season);
    else drawMiniTree(ctx, tx, ty, 2.6, z, season, seed);

    drawFenceSegment(ctx, proj, 0.04, 0.95, 0.95, 0.95, z, 'wrought_iron', primaryFace === 'sw');
    drawFenceSegment(ctx, proj, 0.95, 0.04, 0.95, 0.95, z, 'wrought_iron', primaryFace === 'se');
    return;
  }

  // Elongated Estate (2x1, 1x2, 3x1, 1x3, 4x1, 1x4)
  if (mw === 1 || mh === 1) {
    const alongU = mw > 1;
    const manorU0 = 0.1;
    const manorV0 = 0.1;
    const manorU1 = alongU ? mw * 0.54 : 0.88;
    const manorV1 = alongU ? 0.86 : mh * 0.54;

    const gU0 = alongU ? manorU1 + 0.06 : 0.12;
    const gV0 = alongU ? 0.14 : manorV1 + 0.06;
    const gU1 = mw - 0.1;
    const gV1 = mh - 0.12;

    if (vStyle !== 1) {
      drawSwimmingPool(ctx, proj, gU0, gV0 + 0.06, gU1, gV1, z, timeSec, nightFactor, 0, isModernGlass);
    }

    drawVillaManorCore(ac, manorU0, manorV0, manorU1, manorV1, vStyle, Math.max(mw, mh) >= 3);

    if (vStyle === 1) {
      drawParterreGarden(ctx, proj, gU0, gV0, gU1, gV1, z, season, seed);
      const [fx, fy] = proj((gU0 + gU1) * 0.5, (gV0 + gV1) * 0.5, 0);
      drawFountain(ctx, fx, fy, z, timeSec, nightFactor);
    }

    for (let k = 0; k < 2; k++) {
      const [cx, cy] = alongU
        ? proj(gU0 + 0.1 + k * (gU1 - gU0 - 0.2), 0.14, 0)
        : proj(0.14, gV0 + 0.1 + k * (gV1 - gV0 - 0.2), 0);
      if (vStyle === 0) drawCypressTree(ctx, cx, cy, 10.5, z, season);
      else drawMiniTree(ctx, cx, cy, 2.8, z, season, seed + k * 5);
    }

    drawFenceSegment(ctx, proj, 0.04, mh - 0.04, mw - 0.04, mh - 0.04, z, 'wrought_iron', primaryFace === 'sw');
    drawFenceSegment(ctx, proj, mw - 0.04, 0.04, mw - 0.04, mh - 0.04, z, 'wrought_iron', primaryFace === 'se');
    return;
  }

  // Grand Palatial Gated Compound (2x2 .. 4x4) — strict ground-first then back-to-front 3D!
  const manorU1 = mw * 0.58;
  const manorV1 = mh * 0.58;

  // 1) Ground-plane forecourt carriage drive & swimming pool deck FIRST (y = 0)
  const fcU0 = primaryFace === 'sw' ? 0.14 : manorU1 + 0.08;
  const fcV0 = primaryFace === 'sw' ? manorV1 + 0.08 : 0.14;
  const fcU1 = primaryFace === 'sw' ? manorU1 + 0.02 : mw - 0.08;
  const fcV1 = primaryFace === 'sw' ? mh - 0.08 : manorV1 + 0.02;
  drawPavedPad(
    ctx,
    proj,
    fcU0,
    fcV0,
    fcU1,
    fcV1,
    isModernGlass ? '#cbd5e1' : '#e5dccb',
    '#94a3b8',
    z,
    true
  );

  const resortU0 = manorU1 + 0.08;
  const resortV0 = manorV1 + 0.08;
  const resortU1 = mw - 0.12;
  const resortV1 = mh - 0.12;
  const sideGardenU0 = primaryFace === 'sw' ? manorU1 + 0.12 : 0.14;
  const sideGardenV0 = primaryFace === 'sw' ? (mw >= 3 && mh >= 3 ? 0.92 : 0.18) : manorV1 + 0.12;
  const sideGardenU1 = primaryFace === 'sw' ? mw - 0.14 : manorU1 - 0.04;
  const sideGardenV1 = primaryFace === 'sw' ? manorV1 - 0.02 : mh - 0.14;

  if (vStyle !== 1) {
    drawSwimmingPool(ctx, proj, resortU0, resortV0, resortU1, resortV1, z, timeSec, nightFactor, 0, isModernGlass);
  } else if (sideGardenU1 - sideGardenU0 > 0.38 && sideGardenV1 - sideGardenV0 > 0.38) {
    drawSwimmingPool(ctx, proj, sideGardenU0, sideGardenV0, sideGardenU1, sideGardenV1, z, timeSec, nightFactor, 0, false);
  }

  // 2) Cypress / ornamental tree avenue along the back-north boundary (lowest u+v)
  const backTrees = Math.min(5, mw + 1);
  for (let i = 0; i < backTrees; i++) {
    const tu = 0.14 + (i / Math.max(1, backTrees - 1)) * (mw - 0.28);
    const [tx, ty] = proj(tu, 0.1, 0);
    if (vStyle === 0) drawCypressTree(ctx, tx, ty, 11.0, z, season);
    else drawMiniTree(ctx, tx, ty, 2.8, z, season, seed + i * 7);
  }

  // 3) Grand Multi-Wing Manor House (back-left core, low u+v)
  drawVillaManorCore(ac, 0.12, 0.12, manorU1, manorV1, vStyle, true);

  // 4) Secondary Guest Pavilion / Orangery on 3x3..4x4 compounds (non-overlapping back-east wing!)
  if (mw >= 3 && mh >= 3) {
    const gpU0 = primaryFace === 'sw' ? manorU1 + 0.14 : 0.14;
    const gpV0 = primaryFace === 'sw' ? 0.14 : manorV1 + 0.14;
    drawVillaManorCore(ac, gpU0, gpV0, gpU0 + 0.72, gpV0 + 0.72, vStyle, false);
  }

  // 5) Parterre Formal Boxwood Gardens (3D low hedges)
  if (vStyle === 1) {
    drawParterreGarden(ctx, proj, resortU0, resortV0, resortU1, resortV1, z, season, seed);
  } else if (sideGardenU1 - sideGardenU0 > 0.38 && sideGardenV1 - sideGardenV0 > 0.38) {
    drawParterreGarden(ctx, proj, sideGardenU0, sideGardenV0, sideGardenU1, sideGardenV1, z, season, seed + 19);
  }

  // 6) Forecourt Marble Fountain + Parked Luxury Coupe
  const [ffx, ffy] = proj((fcU0 + fcU1) * 0.5, (fcV0 + fcV1) * 0.5, 0);
  drawFountain(ctx, ffx, ffy, z, timeSec, nightFactor);
  if (era >= 3) {
    drawParkedCarIso(
      ctx,
      proj,
      fcU0 + 0.22,
      fcV0 + 0.22,
      primaryFace === 'sw',
      z,
      isModernGlass ? '#f8fafc' : '#1e293b',
      '#38bdf8',
      nightFactor
    );
  }

  // 7) Foreground cypresses / trees, gate lamps & wrought-iron estate fence
  const [crX, crY] = proj(mw - 0.14, mh - 0.14, 0);
  if (vStyle === 0) drawCypressTree(ctx, crX, crY, 10.8, z, season);
  else drawMiniTree(ctx, crX, crY, 3.0, z, season, seed + 33);

  drawYardLamp(ctx, proj, (fcU0 + fcU1) * 0.5 - 0.18, mh - 0.08, z, nightFactor);
  drawYardLamp(ctx, proj, (fcU0 + fcU1) * 0.5 + 0.18, mh - 0.08, z, nightFactor);

  drawFenceSegment(ctx, proj, 0.04, mh - 0.04, mw - 0.04, mh - 0.04, z, 'wrought_iron', primaryFace === 'sw');
  drawFenceSegment(ctx, proj, mw - 0.04, 0.04, mw - 0.04, mh - 0.04, z, 'wrought_iron', primaryFace === 'se');
}

/* ============================================================================
 * 4. APARTMENT — HIGH-DENSITY TOWERS & HANGING-GARDEN ARCOLOGIES (1x1 .. 4x4)
 * ========================================================================== */

function drawSkybridge(
  ctx: CanvasRenderingContext2D,
  proj: LotProj,
  u0: number,
  v0: number,
  u1: number,
  v1: number,
  yBaseOff: number,
  bridgeH: number,
  z: number,
  season: Season,
  litWin: boolean,
  nightFactor: number
): void {
  drawIsoLotPrism(
    ctx,
    proj,
    u0,
    v0,
    u1,
    v1,
    bridgeH,
    z,
    '#e2e8f0',
    '#bae6fd',
    '#38bdf8',
    {
      yBaseOff,
      floors: 1,
      winDensity: 5.0,
      litWin,
      nightFactor,
      dayGlassL: '#7dd3fc',
      dayGlassR: '#0284c7',
      shadow: false,
    }
  );
  drawHedgeBox(
    ctx,
    proj,
    u0 + 0.02,
    v0 + 0.02,
    u1 - 0.02,
    v1 - 0.02,
    1.1 * z,
    z,
    season,
    yBaseOff + bridgeH
  );
}

function drawLuminousArcologyCrown(
  ctx: CanvasRenderingContext2D,
  proj: LotProj,
  u0: number,
  v0: number,
  u1: number,
  v1: number,
  roofY: number,
  z: number,
  nightFactor: number,
  timeSec: number,
  seed: number,
  season?: Season
): void {
  const cu = (u0 + u1) * 0.5;
  const cv = (v0 + v1) * 0.5;
  const du = u1 - u0;
  const dv = v1 - v0;
  const crownH = 4.6 * z;

  drawIsoLotPrism(
    ctx,
    proj,
    cu - du * 0.28,
    cv - dv * 0.28,
    cu + du * 0.28,
    cv + dv * 0.28,
    crownH,
    z,
    '#bae6fd',
    '#e0f2fe',
    '#38bdf8',
    { yBaseOff: roofY, shadow: false, season }
  );

  const [cx, cy] = proj(cu, cv, -(roofY + crownH));
  const pulse = 0.72 + 0.28 * Math.sin(timeSec * 2.6 + seed);
  if (nightFactor > 0.15) {
    ctx.fillStyle = `rgba(56, 189, 248, ${(0.34 * pulse).toFixed(2)})`;
    ctx.beginPath();
    ctx.ellipse(cx, cy - 2.0 * z, Math.max(0.4, 5.5 * z), Math.max(0.4, 3.2 * z), 0, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.strokeStyle = '#e0f2fe';
  ctx.lineWidth = Math.max(0.85, 1.15 * z);
  ctx.beginPath();
  ctx.moveTo(cx, cy);
  ctx.lineTo(cx, cy - 7.5 * z);
  ctx.stroke();

  ctx.fillStyle = nightFactor > 0.2 ? '#67e8f9' : '#0ea5e9';
  ctx.beginPath();
  ctx.arc(cx, cy - 7.8 * z, Math.max(0.4, 1.45 * z), 0, Math.PI * 2);
  ctx.fill();
}

function drawWhiteBalconyBands(
  ctx: CanvasRenderingContext2D,
  proj: LotProj,
  u0: number,
  v0: number,
  u1: number,
  v1: number,
  yBaseOff: number,
  heightPx: number,
  floors: number,
  z: number
): void {
  if (z < 0.5 || floors < 2) return;
  for (let f = 1; f <= floors; f++) {
    const slabOff = yBaseOff + (f / (floors + 0.4)) * heightPx;
    const ySlab = -slabOff;
    strokeLine(
      ctx,
      proj(u0 - 0.02, v1 + 0.025, ySlab),
      proj(u1 + 0.025, v1 + 0.025, ySlab),
      '#f8fafc',
      Math.max(0.85, 1.2 * z)
    );
    strokeLine(
      ctx,
      proj(u1 + 0.025, v1 + 0.025, ySlab),
      proj(u1 + 0.025, v0 - 0.02, ySlab),
      '#cbd5e1',
      Math.max(0.85, 1.2 * z)
    );
  }
}

function drawSteppedArcologyTower(
  ac: ArchLotContext,
  u0: number,
  v0: number,
  u1: number,
  v1: number,
  baseFloors: number,
  towerSeed: number,
  yStartOff = 0
): number {
  const { ctx, proj, season, z, litWin, nightFactor, timeSec } = ac;
  const du = u1 - u0;
  const dv = v1 - v0;
  const tiers = 3;
  let curY = yStartOff;

  for (let t = 0; t < tiers; t++) {
    const inset = t * 0.14;
    const tu0 = u0 + du * inset;
    const tv0 = v0 + dv * inset;
    const tu1 = u1 - du * inset * 0.85;
    const tv1 = v1 - dv * inset * 0.85;
    const tFloors = Math.max(2, Math.round(baseFloors * (t === 0 ? 0.44 : t === 1 ? 0.34 : 0.26)));
    const tH = tFloors * 4.3 * z;

    drawIsoLotPrism(
      ctx,
      proj,
      tu0,
      tv0,
      tu1,
      tv1,
      tH,
      z,
      '#cbd5e1',
      '#f8fafc',
      '#cbd5e1',
      {
        yBaseOff: curY,
        floors: tFloors,
        winDensity: 3.8,
        litWin,
        nightFactor,
        seed: towerSeed + t * 17,
        dayGlassL: '#7dd3fc',
        dayGlassR: '#0284c7',
        spandrelCol: 'rgba(21, 128, 61, 0.38)',
        balconies: true,
        windowPattern: 'strips',
        shadow: t === 0 && yStartOff < 1,
      }
    );

    curY += tH;

    // Lush planted green setback terrace + sky-garden mini-trees!
    drawHedgeBox(
      ctx,
      proj,
      tu0 + 0.02,
      tv0 + 0.02,
      tu1 - 0.02,
      tv1 - 0.02,
      1.35 * z,
      z,
      season,
      curY
    );
    if (z >= 0.55 && tu1 - tu0 >= 0.36) {
      const [tx1, ty1] = proj(tu0 + (tu1 - tu0) * 0.22, tv1 - (tv1 - tv0) * 0.2, -(curY + 1.35 * z));
      drawMiniTree(ctx, tx1, ty1, 1.85, z, season, towerSeed + t * 5);
      if (tu1 - tu0 >= 0.62) {
        const [tx2, ty2] = proj(tu1 - (tu1 - tu0) * 0.2, tv0 + (tv1 - tv0) * 0.24, -(curY + 1.35 * z));
        drawMiniTree(ctx, tx2, ty2, 1.75, z, season, towerSeed + t * 5 + 2);
      }
    }
    curY += 1.35 * z;
  }

  const topIn = (tiers - 1) * 0.14;
  drawLuminousArcologyCrown(
    ctx,
    proj,
    u0 + du * topIn,
    v0 + dv * topIn,
    u1 - du * topIn * 0.85,
    v1 - dv * topIn * 0.85,
    curY,
    z,
    nightFactor,
    timeSec,
    towerSeed,
    season
  );
  return curY;
}

function renderHistoricalInsula(ac: ArchLotContext): void {
  const { ctx, proj, mw, mh, level, season, z, litWin, nightFactor, seed, timeSec, smokeStrength } = ac;
  const floors = 2 + level;
  const baseH = 4.4 * z;
  const upperH = (floors - 1) * 4.4 * z;
  const roofH = 4.6 * z;
  const winter = season === 'Winter';

  drawPavedPad(ctx, proj, 0.04, 0.04, mw - 0.04, mh - 0.04, '#d6cfc2', '#a89f91', z, true);

  if (mw >= 2 && mh >= 2) {
    // Roman / Renaissance Courtyard Insula around a central well/fountain
    const w = clamp(Math.min(mw, mh) * 0.3, 0.55, 0.85);
    const wings: [number, number, number, number][] = [
      [0.08, 0.08, mw - 0.08, 0.08 + w],
      [0.08, 0.08 + w, 0.08 + w, mh - 0.08 - w],
      [mw - 0.08 - w, 0.08 + w, mw - 0.08, mh - 0.08 - w],
      [0.08, mh - 0.08 - w, mw - 0.08, mh - 0.08],
    ];
    for (let idx = 0; idx < wings.length; idx++) {
      if (idx === 2) {
        const [fx, fy] = proj(mw * 0.5, mh * 0.5, 0);
        drawFountain(ctx, fx, fy, z, timeSec, nightFactor);
      }
      const [wu0, wv0, wu1, wv1] = wings[idx];
      drawIsoLotPrism(ctx, proj, wu0, wv0, wu1, wv1, baseH, z, '#d6c7b2', '#dfd2be', '#b0a18b', {
        arches: true,
        litWin,
        nightFactor,
      });
      drawIsoLotPrism(ctx, proj, wu0, wv0, wu1, wv1, upperH, z, '#b45339', '#c96f53', '#8f432c', {
        yBaseOff: baseH,
        floors: floors - 1,
        winDensity: 3.8,
        litWin,
        nightFactor,
        seed: seed + idx * 13,
        balconies: true,
        shadow: false,
      });
      drawHipRoof(ctx, proj, wu0, wv0, wu1, wv1, baseH + upperH, roofH, z, '#c25938', '#a34629', '#782e18', 0.025, winter);
    }
  } else {
    drawIsoLotPrism(ctx, proj, 0.1, 0.1, mw - 0.1, mh - 0.1, baseH, z, '#d6c7b2', '#dfd2be', '#b0a18b', {
      arches: true,
      litWin,
      nightFactor,
    });
    drawIsoLotPrism(ctx, proj, 0.09, 0.09, mw - 0.09, mh - 0.09, upperH, z, '#b45339', '#c96f53', '#8f432c', {
      yBaseOff: baseH,
      floors: floors - 1,
      winDensity: 3.8,
      litWin,
      nightFactor,
      seed,
      balconies: true,
      shadow: false,
    });
    drawHipRoof(ctx, proj, 0.09, 0.09, mw - 0.09, mh - 0.09, baseH + upperH, roofH, z, '#c25938', '#a34629', '#782e18', 0.03, winter);
  }

  if (smokeStrength > 0.15) {
    const [sx0, sy0] = proj(0.28, 0.28, -(baseH + upperH + roofH));
    drawChimneySmoke(ctx, sx0, sy0, z, timeSec, posModInt(seed, 73) * 0.11, smokeStrength);
  }
}

function renderApartmentLot(ac: ArchLotContext): void {
  const { ctx, proj, mw, mh, era, level, season, z, litWin, nightFactor, timeSec, archStyle, seed, facing } = ac;

  // Era I–II: Authentic Multi-Story Brick & Stone Courtyard Insula / Tenement
  if (era <= 2) {
    renderHistoricalInsula(ac);
    return;
  }

  const rawStyle = posModInt(archStyle, 4);
  const aStyle = ac.archTheme === 'glass_metropolis' ? rawStyle : posModInt(archStyle, 3);
  const lotArea = mw * mh;
  const totalFloors = clamp(
    4 + level * 3 + (era >= 4 ? 2 : 0) + (era >= 5 ? 2 : 0) + (lotArea >= 4 ? 2 : 0) + (lotArea >= 9 ? 3 : 0),
    6,
    19
  );

  // Urban plaza / granite forecourt ground
  drawPavedPad(ctx, proj, 0.03, 0.03, mw - 0.03, mh - 0.03, '#dbe2ea', '#94a3b8', z, true);

  // --------------------------------------------------------------------------
  // (0) PRE-WAR BRICK & LIMESTONE COURTYARD H-BLOCK / U-BLOCK
  // --------------------------------------------------------------------------
  if (aStyle === 0) {
    const podiumH = (7.2 + level * 0.8) * z;
    const shaftFloors = Math.max(4, totalFloors - 2);
    const shaftH = shaftFloors * 4.15 * z;
    const corniceH = 1.6 * z;
    const stoneL = '#eae0cc';
    const stoneR = '#bfb39b';
    const brickL = '#a34837';
    const brickR = '#6e2c20';

    if (mw === 1 && mh === 1) {
      // 1x1 U-notched Pre-War Apartment with limestone lobby, brick shaft, cornice & rooftop water barrel
      drawIsoLotPrism(ctx, proj, 0.1, 0.1, 0.9, 0.9, podiumH, z, stoneL, stoneL, stoneR, {
        floors: 1,
        arches: true,
        archFill: litWin ? 'rgba(254, 240, 138, 0.92)' : '#0f172a',
        awningCol: '#7f1d1d',
        litWin,
        nightFactor,
        quoins: true,
      });
      drawIsoLotPrism(ctx, proj, 0.11, 0.11, 0.89, 0.89, shaftH, z, '#475569', brickL, brickR, {
        yBaseOff: podiumH,
        floors: shaftFloors,
        winDensity: 4.2,
        litWin,
        nightFactor,
        seed,
        quoins: true,
        spandrelCol: 'rgba(234, 224, 204, 0.35)',
        parapetDeckCol: '#334155',
        windowPattern: 'checkerboard',
        shadow: false,
      });
      drawIsoLotPrism(ctx, proj, 0.09, 0.09, 0.91, 0.91, corniceH, z, stoneL, stoneL, stoneR, {
        yBaseOff: podiumH + shaftH,
        season,
        shadow: false,
      });
      drawLotRoofPenthouse(ctx, proj, 0.12, 0.12, 0.88, 0.88, podiumH + shaftH + corniceH, z, nightFactor, 'tank');
      return;
    }

    // Multi-tile H-Block / U-Block Pre-War Courtyard Complex (2x1 .. 4x4)
    const u0 = 0.08;
    const v0 = 0.08;
    const u1 = mw - 0.1;
    const v1 = mh - 0.1;
    const du = u1 - u0;
    const dv = v1 - v0;

    // Landscaped entrance court on sunny front notch
    if (mw >= 2 && mh >= 2) {
      drawParcelLawn(ctx, proj, u0 + du * 0.3, v0 + dv * 0.32, u1 - du * 0.3, v1 - 0.02, season, z, false);
    }

    // Limestone rusticated base spine + flanking wings
    const wingW = clamp(du * 0.32, 0.38, 0.95);
    const spineV1 = mh >= 2 ? v0 + dv * 0.56 : v1;

    // Back spine (low u+v)
    drawIsoLotPrism(ctx, proj, u0, v0, u1, spineV1, podiumH, z, stoneL, stoneL, stoneR, {
      arches: true,
      archFill: litWin ? 'rgba(254, 240, 138, 0.92)' : '#0f172a',
      awningCol: '#7f1d1d',
      litWin,
      nightFactor,
      quoins: true,
    });
    drawIsoLotPrism(ctx, proj, u0, v0, u1, spineV1, shaftH, z, '#475569', brickL, brickR, {
      yBaseOff: podiumH,
      floors: shaftFloors,
      winDensity: 4.0,
      litWin,
      nightFactor,
      seed,
      quoins: true,
      spandrelCol: 'rgba(234, 224, 204, 0.32)',
      parapetDeckCol: '#334155',
      windowPattern: 'checkerboard',
      shadow: false,
    });
    drawIsoLotPrism(ctx, proj, u0 - 0.02, v0 - 0.02, u1 + 0.02, spineV1 + 0.02, corniceH, z, stoneL, stoneL, stoneR, {
      yBaseOff: podiumH + shaftH,
      season,
      shadow: false,
    });
    drawLotRoofPenthouse(
      ctx,
      proj,
      u0 + 0.06,
      v0 + 0.06,
      u0 + Math.min(0.85, du * 0.45),
      spineV1 - 0.06,
      podiumH + shaftH + corniceH,
      z,
      nightFactor,
      'tank'
    );

    if (mh >= 2) {
      // Courtyard fountain, lamps & trees in the U-court (middle u+v)
      const [fx, fy] = proj((u0 + u1) * 0.5, (spineV1 + v1) * 0.52, 0);
      drawFountain(ctx, fx, fy, z, timeSec, nightFactor);
      drawYardLamp(ctx, proj, (u0 + u1) * 0.5 - 0.22, (spineV1 + v1) * 0.52 + 0.16, z, nightFactor);
      drawYardLamp(ctx, proj, (u0 + u1) * 0.5 + 0.22, (spineV1 + v1) * 0.52 + 0.16, z, nightFactor);
      const [tx, ty] = proj((u0 + u1) * 0.5 - 0.22, v1 - 0.14, 0);
      drawMiniTree(ctx, tx, ty, 2.4, z, season, seed + 5);

      // Left (West) U-wing & Right (East) U-wing sorted by u+v
      const wings: [number, number, number, number, number][] = [
        [u0, spineV1 - 0.04, u0 + wingW, v1, 11],
        [u1 - wingW, spineV1 - 0.04, u1, v1, 23],
      ];
      wings.sort((a, b) => a[0] + a[2] + a[1] + a[3] - (b[0] + b[2] + b[1] + b[3]));

      for (const [wu0, wv0, wu1, wv1, salt] of wings) {
        drawIsoLotPrism(ctx, proj, wu0, wv0, wu1, wv1, podiumH, z, stoneL, stoneL, stoneR, {
          arches: true,
          archFill: litWin ? 'rgba(254, 240, 138, 0.92)' : '#0f172a',
          litWin,
          nightFactor,
          quoins: true,
        });
        drawIsoLotPrism(ctx, proj, wu0, wv0, wu1, wv1, shaftH, z, '#475569', brickL, brickR, {
          yBaseOff: podiumH,
          floors: shaftFloors,
          winDensity: 4.0,
          litWin,
          nightFactor,
          seed: seed + salt,
          quoins: true,
          spandrelCol: 'rgba(234, 224, 204, 0.32)',
          parapetDeckCol: '#334155',
          windowPattern: 'checkerboard',
          shadow: false,
        });
        drawIsoLotPrism(ctx, proj, wu0 - 0.02, wv0 - 0.02, wu1 + 0.02, wv1 + 0.02, corniceH, z, stoneL, stoneL, stoneR, {
          yBaseOff: podiumH + shaftH,
          season,
          shadow: false,
        });
      }

      // San Remo twin classical belvedere penthouses on 3x3..4x4
      if (mw >= 3 && mh >= 3) {
        const topY = podiumH + shaftH + corniceH;
        drawIsoLotPrism(ctx, proj, u0 + 0.1, v0 + 0.1, u0 + 0.72, v0 + 0.72, 11 * z, z, '#2dd4bf', stoneL, stoneR, {
          yBaseOff: topY,
          floors: 2,
          litWin,
          nightFactor,
          arches: true,
          season,
          shadow: false,
        });
        drawIsoLotPrism(ctx, proj, u1 - 0.72, v0 + 0.1, u1 - 0.1, v0 + 0.72, 11 * z, z, '#2dd4bf', stoneL, stoneR, {
          yBaseOff: topY,
          floors: 2,
          litWin,
          nightFactor,
          arches: true,
          season,
          shadow: false,
        });
      }
    }

    drawMultiTileLotMicroProps(ctx, proj, mw, mh, z, ac.st, nightFactor, seed, facing, {
      season,
      timeSec,
      festivalActive: ac.festivalActive,
      deityAspect: ac.deityAspect,
    });
    return;
  }

  // --------------------------------------------------------------------------
  // (1) STEPPED ART-DECO TERRACED TOWER (Sandstone Setbacks, Sky-Terraces & Spire)
  // --------------------------------------------------------------------------
  if (aStyle === 1) {
    const sandL = '#ead3ae';
    const sandR = '#b89c72';
    const copperTrim = '#14b8a6';
    const u0 = 0.09;
    const v0 = 0.09;
    const u1 = mw - 0.1;
    const v1 = mh - 0.1;
    const du = u1 - u0;
    const dv = v1 - v0;

    // Podium streetwall base
    const podFloors = 2;
    const podH = 9.0 * z;
    drawIsoLotPrism(ctx, proj, u0, v0, u1, v1, podH, z, '#d6be96', sandL, sandR, {
      floors: podFloors,
      winDensity: 3.8,
      litWin,
      nightFactor,
      seed,
      arches: true,
      archFill: litWin ? 'rgba(254, 240, 138, 0.92)' : '#0f172a',
      awningCol: '#0f766e',
      trimCol: copperTrim,
    });
    drawHedgeBox(ctx, proj, u0 + 0.04, v0 + 0.04, u1 - 0.04, v1 - 0.04, 1.3 * z, z, season, podH);

    // Helper for a stepped Art-Deco tower shaft + planted setbacks + spire
    const drawDecoTower = (tu0: number, tv0: number, tu1: number, tv1: number, baseY: number, floorsCount: number, tSeed: number) => {
      const tdu = tu1 - tu0;
      const tdv = tv1 - tv0;
      const tier1F = Math.max(3, Math.round(floorsCount * 0.55));
      const tier2F = Math.max(2, Math.round(floorsCount * 0.35));
      const h1 = tier1F * 4.2 * z;
      const h2 = tier2F * 4.2 * z;

      drawIsoLotPrism(ctx, proj, tu0, tv0, tu1, tv1, h1, z, '#d6be96', sandL, sandR, {
        yBaseOff: baseY,
        floors: tier1F,
        winDensity: 4.2,
        litWin,
        nightFactor,
        seed: tSeed,
        spandrelCol: 'rgba(120, 83, 45, 0.42)',
        trimCol: copperTrim,
        windowPattern: 'checkerboard',
        shadow: false,
      });

      const s1Y = baseY + h1;
      drawHedgeBox(
        ctx,
        proj,
        tu0 + tdu * 0.05,
        tv0 + tdv * 0.05,
        tu1 - tdu * 0.05,
        tv1 - tdv * 0.05,
        1.25 * z,
        z,
        season,
        s1Y
      );
      if (z >= 0.58 && tdu >= 0.65) {
        const [tx, ty] = proj(tu0 + tdu * 0.14, tv1 - tdv * 0.14, -(s1Y + 1.25 * z));
        drawMiniTree(ctx, tx, ty, 1.8, z, season, tSeed + 3);
      }

      const in2U = tdu * 0.18;
      const in2V = tdv * 0.18;
      drawIsoLotPrism(
        ctx,
        proj,
        tu0 + in2U,
        tv0 + in2V,
        tu1 - in2U,
        tv1 - in2V,
        h2,
        z,
        '#0f766e',
        '#f2dfc0',
        '#c2a67a',
        {
          yBaseOff: s1Y + 1.25 * z,
          floors: tier2F,
          winDensity: 4.4,
          litWin,
          nightFactor,
          seed: tSeed + 19,
          spandrelCol: 'rgba(15, 118, 110, 0.38)',
          trimCol: '#f59e0b',
          windowPattern: 'checkerboard',
          season,
          shadow: false,
        }
      );

      drawLotRoofPenthouse(
        ctx,
        proj,
        tu0 + in2U,
        tv0 + in2V,
        tu1 - in2U,
        tv1 - in2V,
        s1Y + 1.25 * z + h2,
        z,
        nightFactor,
        'spire'
      );
    };

    if (mw >= 3 && mh >= 3) {
      // Grand Eldorado / Majestic Twin-Spire Art-Deco Skyscraper Complex!
      const twU = du * 0.38;
      const twV = dv * 0.38;
      drawDecoTower(u0 + 0.08, v0 + 0.08, u0 + 0.08 + twU, v0 + 0.08 + twV, podH + 1.3 * z, totalFloors - 1, seed + 7);
      drawDecoTower(u1 - 0.08 - twU, v0 + 0.12, u1 - 0.08, v0 + 0.12 + twV, podH + 1.3 * z, totalFloors - 2, seed + 29);
      const [tx, ty] = proj((u0 + u1) * 0.5, v1 - 0.22, -(podH + 1.3 * z));
      drawMiniTree(ctx, tx, ty, 2.3, z, season, seed + 11);
    } else {
      drawDecoTower(
        u0 + du * 0.12,
        v0 + dv * 0.12,
        u1 - du * 0.12,
        v1 - dv * 0.12,
        podH + 1.3 * z,
        totalFloors - 2,
        seed + 7
      );
    }

    drawMultiTileLotMicroProps(ctx, proj, mw, mh, z, ac.st, nightFactor, seed, facing, {
      season,
      timeSec,
      festivalActive: ac.festivalActive,
      deityAspect: ac.deityAspect,
    });
    return;
  }

  // --------------------------------------------------------------------------
  // (2) MODERN GLASS & WHITE-BALCONY CONDOMINIUM SLAB (Rooftop Pool/Pergola + HVAC)
  // --------------------------------------------------------------------------
  if (aStyle === 2) {
    const u0 = 0.1;
    const v0 = 0.1;
    const u1 = mw - 0.1;
    const v1 = mh - 0.1;
    const du = u1 - u0;
    const dv = v1 - v0;
    const podH = 6.4 * z;
    const isCyber = ac.archTheme === 'glass_metropolis';
    const wallL = isCyber ? '#60a5fa' : (seed % 2 === 0 ? '#b85b40' : '#dfc6a0');
    const wallR = isCyber ? '#1d4ed8' : (seed % 2 === 0 ? '#7e3826' : '#9e8663');
    const stoneTrimL = isCyber ? '#f8fafc' : '#ede3cf';
    const stoneTrimR = isCyber ? '#cbd5e1' : '#b5a890';

    // Limestone / glazed residential lobby podium
    drawIsoLotPrism(ctx, proj, u0, v0, u1, v1, podH, z, stoneTrimL, stoneTrimL, stoneTrimR, {
      floors: 1,
      winDensity: 3.2,
      litWin,
      nightFactor,
      awningCol: isCyber ? '#0284c7' : '#7f1d1d',
      windowPattern: 'checkerboard',
    });

    const slabFloors = Math.max(4, totalFloors - 1);
    const slabH = slabFloors * 4.1 * z;

    const su0 = u0 + du * 0.08;
    const sv0 = v0 + dv * 0.08;
    const su1 = mw >= 2 && mh >= 2 ? u0 + du * 0.58 : u1 - du * 0.08;
    const sv1 = v1 - dv * 0.08;

    drawIsoLotPrism(ctx, proj, su0, sv0, su1, sv1, slabH, z, '#4a5058', wallL, wallR, {
      yBaseOff: podH,
      floors: slabFloors,
      winDensity: 4.0,
      litWin,
      nightFactor,
      seed,
      spandrelCol: isCyber ? 'rgba(248, 250, 252, 0.72)' : 'rgba(234, 224, 204, 0.35)',
      parapetDeckCol: '#4a5058',
      windowPattern: isCyber ? 'strips' : 'checkerboard',
      shadow: false,
    });
    drawWhiteBalconyBands(ctx, proj, su0, sv0, su1, sv1, podH, slabH, Math.min(8, slabFloors), z);

    const roofTopY = podH + slabH;

    // Rooftop amenities: HVAC + Rooftop Garden Planters/Pergola (only cyan pool in cyber_arcology)
    drawLotRoofPenthouse(ctx, proj, su0, sv0, su0 + (su1 - su0) * 0.48, sv0 + (sv1 - sv0) * 0.45, roofTopY, z, nightFactor, 'hvac');
    if (isCyber) {
      drawSwimmingPool(
        ctx,
        proj,
        su0 + (su1 - su0) * 0.22,
        sv0 + (sv1 - sv0) * 0.5,
        su1 - (su1 - su0) * 0.14,
        sv1 - (sv1 - sv0) * 0.12,
        z,
        timeSec,
        nightFactor,
        roofTopY,
        true
      );
    } else {
      drawHedgeBox(
        ctx,
        proj,
        su0 + (su1 - su0) * 0.24,
        sv0 + (sv1 - sv0) * 0.52,
        su1 - (su1 - su0) * 0.16,
        sv1 - (sv1 - sv0) * 0.14,
        1.1 * z,
        z,
        season,
        roofTopY
      );
    }

    // Rooftop pergola trellis frame
    const pgU0 = su0 + (su1 - su0) * 0.52;
    const pgV0 = sv0 + (sv1 - sv0) * 0.14;
    const pgU1 = su1 - (su1 - su0) * 0.14;
    const pgV1 = sv0 + (sv1 - sv0) * 0.42;
    drawIsoLotPrism(
      ctx,
      proj,
      pgU0,
      pgV0,
      pgU1,
      pgV1,
      0.8 * z,
      z,
      stoneTrimL,
      stoneTrimL,
      stoneTrimR,
      { yBaseOff: roofTopY + 2.4 * z, shadow: false, season }
    );

    // On 2x2..4x4: Podium courtyard garden + second residential wing on 3x3..4x4!
    if (mw >= 2 && mh >= 2) {
      if (mw >= 3 && mh >= 3) {
        const w2H = Math.round(slabFloors * 0.76) * 4.1 * z;
        drawIsoLotPrism(
          ctx,
          proj,
          su1 + 0.04,
          sv0,
          u1 - 0.08,
          v0 + dv * 0.52,
          w2H,
          z,
          '#4a5058',
          wallL,
          wallR,
          {
            yBaseOff: podH,
            floors: Math.round(slabFloors * 0.76),
            winDensity: 4.0,
            litWin,
            nightFactor,
            seed: seed + 31,
            windowPattern: isCyber ? 'strips' : 'checkerboard',
            season,
            shadow: false,
          }
        );
        drawWhiteBalconyBands(ctx, proj, su1 + 0.04, sv0, u1 - 0.08, v0 + dv * 0.52, podH, w2H, 6, z);
      }

      if (isCyber) {
        drawSwimmingPool(
          ctx,
          proj,
          su1 + 0.06,
          mw >= 3 && mh >= 3 ? v0 + dv * 0.56 : v0 + 0.1,
          u1 - 0.08,
          v1 - 0.08,
          z,
          timeSec,
          nightFactor,
          podH,
          false
        );
      } else {
        drawParcelLawn(
          ctx,
          proj,
          su1 + 0.06,
          mw >= 3 && mh >= 3 ? v0 + dv * 0.56 : v0 + 0.1,
          u1 - 0.08,
          v1 - 0.08,
          season,
          z,
          false
        );
      }
      const [ptx, pty] = proj(u1 - 0.16, v1 - 0.16, -podH);
      drawMiniTree(ctx, ptx, pty, 2.2, z, season, seed + 14);
    }

    drawMultiTileLotMicroProps(ctx, proj, mw, mh, z, ac.st, nightFactor, seed, facing, {
      season,
      timeSec,
      festivalActive: ac.festivalActive,
      deityAspect: ac.deityAspect,
    });
    return;
  }

  // --------------------------------------------------------------------------
  // (3) AGE V / GRAND HANGING-GARDEN RESIDENTIAL ARCOLOGY
  //     (Stepped Vertical-Forest Towers, Skybridges, Terrace Trees & Luminous Crown)
  // --------------------------------------------------------------------------
  if (mw === 1 && mh === 1) {
    drawParcelLawn(ctx, proj, 0.06, 0.06, 0.94, 0.94, season, z, false);
    drawSteppedArcologyTower(ac, 0.1, 0.1, 0.9, 0.9, totalFloors, seed);
    return;
  }

  // Elongated (2x1, 1x2, 3x1, 1x3, 4x1, 1x4): Twin Stepped Hanging-Garden Towers Linked by Skybridge!
  if (mw === 1 || mh === 1) {
    const alongU = mw > 1;
    drawParcelLawn(ctx, proj, 0.06, 0.06, mw - 0.06, mh - 0.06, season, z, false);
    const podH = 5.4 * z;
    drawIsoLotPrism(ctx, proj, 0.08, 0.08, mw - 0.08, mh - 0.08, podH, z, '#e2e8f0', '#f8fafc', '#cbd5e1', {
      floors: 1,
      arches: true,
      archFill: litWin ? 'rgba(254, 240, 138, 0.92)' : '#0f172a',
      litWin,
      nightFactor,
    });

    const tA: [number, number, number, number] = alongU
      ? [0.1, 0.12, mw * 0.44, 0.88]
      : [0.12, 0.1, 0.88, mh * 0.44];
    const tB: [number, number, number, number] = alongU
      ? [mw * 0.56, 0.12, mw - 0.1, 0.88]
      : [0.12, mh * 0.56, 0.88, mh - 0.1];

    const topA = drawSteppedArcologyTower(ac, tA[0], tA[1], tA[2], tA[3], totalFloors - 1, seed + 3, podH);
    const bridgeY = podH + (topA - podH) * 0.46;
    if (alongU) {
      drawSkybridge(ctx, proj, tA[2] - 0.04, 0.34, tB[0] + 0.04, 0.66, bridgeY, 3.8 * z, z, season, litWin, nightFactor);
    } else {
      drawSkybridge(ctx, proj, 0.34, tA[3] - 0.04, 0.66, tB[1] + 0.04, bridgeY, 3.8 * z, z, season, litWin, nightFactor);
    }
    drawSteppedArcologyTower(ac, tB[0], tB[1], tB[2], tB[3], totalFloors - 2, seed + 21, podH);
    return;
  }

  // Grand 2x2 .. 4x4 Multi-Tower Hanging-Garden Residential Arcology!
  const cu = mw * 0.5;
  const cv = mh * 0.5;

  // Ecological central courtyard oasis at ground level
  drawParcelLawn(ctx, proj, 0.12, 0.12, mw - 0.12, mh - 0.12, season, z, true);
  drawPavedPad(ctx, proj, cu - mw * 0.22, cv - mh * 0.22, cu + mw * 0.22, cv + mh * 0.22, '#e2e8f0', '#94a3b8', z, true);

  const twU = clamp(mw * 0.36, 0.72, 1.32);
  const twV = clamp(mh * 0.36, 0.72, 1.32);

  // Tower 1: Flagship Apex Tower at Back-North (lowest u+v, tallest!)
  const t1 = { u0: 0.1, v0: 0.1, u1: 0.1 + twU, v1: 0.1 + twV };
  const top1 = drawSteppedArcologyTower(ac, t1.u0, t1.v0, t1.u1, t1.v1, totalFloors + 1, seed + 5, 0);

  // Tower 2: East Flank Stepped Tower (high u, low v)
  const t2 = { u0: mw - 0.1 - twU * 0.92, v0: 0.12, u1: mw - 0.1, v1: 0.12 + twV * 0.92 };
  // High-altitude Skybridge 1 -> 2
  const skyY1 = top1 * 0.44;
  if (t2.u0 > t1.u1 - 0.08) {
    drawSkybridge(
      ctx,
      proj,
      t1.u1 - 0.08,
      0.26,
      t2.u0 + 0.08,
      0.56,
      skyY1,
      4.0 * z,
      z,
      season,
      litWin,
      nightFactor
    );
  }
  drawSteppedArcologyTower(ac, t2.u0, t2.v0, t2.u1, t2.v1, totalFloors - 1, seed + 23, 0);

  // Central Plaza Bio-Fountain, Courtyard Lamps & Grove Trees (middle u+v, clearly visible between towers!)
  const [afx, afy] = proj(cu + 0.12, cv + 0.12, 0);
  drawFountain(ctx, afx, afy, z, timeSec, nightFactor);
  drawYardLamp(ctx, proj, cu - 0.14, cv + 0.24, z, nightFactor);
  drawYardLamp(ctx, proj, cu + 0.28, cv - 0.12, z, nightFactor);
  const [gtx1, gty1] = proj(cu + mw * 0.24, cv + mh * 0.08, 0);
  drawMiniTree(ctx, gtx1, gty1, 2.8, z, season, seed + 41);

  // Tower 3 (on 2x2..4x4): West Flank Stepped Tower (low u, high v) + Skybridge 1 -> 3!
  const t3 = { u0: 0.12, v0: mh - 0.1 - twV * 0.92, u1: 0.12 + twU * 0.92, v1: mh - 0.1 };
  const skyY2 = top1 * 0.36;
  if (t3.v0 > t1.v1 - 0.08) {
    drawSkybridge(
      ctx,
      proj,
      0.26,
      t1.v1 - 0.08,
      0.56,
      t3.v0 + 0.08,
      skyY2,
      4.0 * z,
      z,
      season,
      litWin,
      nightFactor
    );
  }
  drawSteppedArcologyTower(ac, t3.u0, t3.v0, t3.u1, t3.v1, totalFloors - 2, seed + 53, 0);

  // Foreground terraced garden pavilion & trees on 3x3..4x4 so the front corner opens invitingly into the skybridge atrium!
  const [gtx2, gty2] = proj(mw - 0.24, mh - 0.24, 0);
  drawMiniTree(ctx, gtx2, gty2, 3.0, z, season, seed + 67);
  if (mw >= 3 && mh >= 3) {
    drawSwimmingPool(
      ctx,
      proj,
      mw - 0.98,
      mh - 0.88,
      mw - 0.34,
      mh - 0.28,
      z,
      timeSec,
      nightFactor,
      0,
      true
    );
  }
}

/* ============================================================================
 * PUBLIC ENTRY POINT
 * ========================================================================== */

export function renderResidentialArchitecture(ac: ArchLotContext): boolean {
  switch (ac.st) {
    case 'house':
      renderHouseLot(ac);
      return true;
    case 'townhouse':
      renderTownhouseLot(ac);
      return true;
    case 'villa':
      renderVillaLot(ac);
      return true;
    case 'apartment':
      renderApartmentLot(ac);
      return true;
    default:
      return false;
  }
}
