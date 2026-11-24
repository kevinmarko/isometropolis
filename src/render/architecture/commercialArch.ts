import {
  ArchLotContext,
  LotPrismOpts,
  LotProj,
  clamp,
  drawBannerFlag,
  drawChimneySmoke,
  drawFountain,
  drawIsoCylinder,
  drawIsoDome,
  drawIsoLotGable,
  drawIsoLotPrism,
  drawLotRoofPenthouse,
  drawMiniTree,
  fillQuad,
  strokeLine,
} from './archPrimitives.ts';
import {
  drawBuildingTechAndSignage,
  drawCornerTurret,
  drawMultiTileLotMicroProps,
  drawStreetWalkwayOrDrive,
} from '../buildingDetails.ts';
import { Season } from '../../types.ts';

function mod(n: number, m: number): number {
  return (((n % m) + m) % m);
}

function fract(val: number): number {
  return (((val % 1) + 1) % 1);
}

type PavingStyle =
  | 'cobble'
  | 'brick_plaza'
  | 'limestone'
  | 'travertine'
  | 'granite_dark'
  | 'eco_campus';

/**
 * Renders a crisp SimCity 3000 / SimCity 4 grounded lot base with beveled curb,
 * subtle stone/cobble/travertine joints, street entrance aprons, and winter frost.
 */
function drawLotPaving(ac: ArchLotContext, style: PavingStyle): void {
  const { ctx, proj, mw, mh, z, season, sx, sy, tileW, tileH, facing } = ac;
  const pad = 0.03;

  const palette: Record<
    PavingStyle,
    { fill: string; curbL: string; curbR: string; grid: string; accent: string }
  > = {
    cobble: {
      fill: '#dfd6c7',
      curbL: '#c7baa5',
      curbR: '#8c7e6a',
      grid: 'rgba(120, 103, 82, 0.24)',
      accent: 'rgba(254, 243, 199, 0.32)',
    },
    brick_plaza: {
      fill: '#d9c3b0',
      curbL: '#bfa38c',
      curbR: '#7c5e48',
      grid: 'rgba(124, 45, 18, 0.2)',
      accent: 'rgba(254, 226, 226, 0.22)',
    },
    limestone: {
      fill: '#e5e7eb',
      curbL: '#cbd5e1',
      curbR: '#64748b',
      grid: 'rgba(100, 116, 139, 0.22)',
      accent: 'rgba(248, 250, 252, 0.45)',
    },
    travertine: {
      fill: '#f2ece1',
      curbL: '#e6dccb',
      curbR: '#9c8f7a',
      grid: 'rgba(161, 138, 102, 0.24)',
      accent: 'rgba(254, 249, 195, 0.35)',
    },
    granite_dark: {
      fill: '#cbd5e1',
      curbL: '#94a3b8',
      curbR: '#475569',
      grid: 'rgba(51, 65, 85, 0.24)',
      accent: 'rgba(226, 232, 240, 0.35)',
    },
    eco_campus: {
      fill: '#e2e8f0',
      curbL: '#cbd5e1',
      curbR: '#64748b',
      grid: 'rgba(71, 85, 105, 0.18)',
      accent: 'rgba(187, 247, 208, 0.28)',
    },
  };

  const pal = palette[style];
  const curbH = 1.15 * z;

  const tB = proj(pad, pad, -curbH);
  const tR = proj(mw - pad, pad, -curbH);
  const tF = proj(mw - pad, mh - pad, -curbH);
  const tL = proj(pad, mh - pad, -curbH);
  const bR = proj(mw - pad, pad, 0);
  const bF = proj(mw - pad, mh - pad, 0);
  const bL = proj(pad, mh - pad, 0);

  fillQuad(ctx, tL, tF, bF, bL, pal.curbL);
  fillQuad(ctx, tF, tR, bR, bF, pal.curbR);
  fillQuad(ctx, tB, tR, tF, tL, season === 'Winter' ? '#eef2f6' : pal.fill, 'rgba(15, 23, 42, 0.32)', Math.max(0.6, 0.75 * z));

  // Inner decorative border inlay
  if (z >= 0.52) {
    const inPad = Math.min(0.14, Math.min(mw, mh) * 0.1);
    fillQuad(
      ctx,
      proj(inPad, inPad, -curbH),
      proj(mw - inPad, inPad, -curbH),
      proj(mw - inPad, mh - inPad, -curbH),
      proj(inPad, mh - inPad, -curbH),
      pal.accent,
      pal.grid,
      Math.max(0.45, 0.55 * z)
    );

    // Subtle paving stone grid lines
    const stepsU = Math.min(12, Math.max(2, Math.round(mw * 3)));
    const stepsV = Math.min(12, Math.max(2, Math.round(mh * 3)));
    ctx.strokeStyle = pal.grid;
    ctx.lineWidth = Math.max(0.4, 0.5 * z);
    ctx.beginPath();
    for (let i = 1; i < stepsU; i++) {
      const u = pad + ((mw - pad * 2) * i) / stepsU;
      const p0 = proj(u, pad, -curbH);
      const p1 = proj(u, mh - pad, -curbH);
      ctx.moveTo(p0[0], p0[1]);
      ctx.lineTo(p1[0], p1[1]);
    }
    for (let j = 1; j < stepsV; j++) {
      const v = pad + ((mh - pad * 2) * j) / stepsV;
      const p0 = proj(pad, v, -curbH);
      const p1 = proj(mw - pad, v, -curbH);
      ctx.moveTo(p0[0], p0[1]);
      ctx.lineTo(p1[0], p1[1]);
    }
    ctx.stroke();
  }

  if (mw === 1 && mh === 1) {
    drawStreetWalkwayOrDrive(
      ctx,
      sx,
      sy,
      tileW,
      tileH,
      z,
      facing,
      style === 'travertine' || style === 'limestone' ? 'plaza_steps' : 'walkway'
    );
  }
}

/**
 * Accurately centers an isometric dome on lot coordinates (cu, cv) at elevation roofHeightPx.
 */
function drawDomeAtLot(
  ctx: CanvasRenderingContext2D,
  proj: LotProj,
  cu: number,
  cv: number,
  roofHeightPx: number,
  spanPx: number,
  domeR: number,
  domeCol: string,
  shadeCol: string,
  finialCol?: string,
  snowCap = false
): void {
  const safeSpan = Math.max(4, spanPx);
  const safeH = safeSpan * 0.5;
  const [cx, cy] = proj(cu, cv, -roofHeightPx);
  drawIsoDome(
    ctx,
    cx,
    cy - safeH * 0.5,
    safeSpan,
    safeH,
    0,
    Math.max(2, domeR),
    domeCol,
    shadeCol,
    finialCol,
    snowCap
  );
}

/**
 * Draws a true 3D curved segmented glass or metal barrel-vault roof along either 'u' or 'v'.
 */
function drawBarrelVault(
  ctx: CanvasRenderingContext2D,
  proj: LotProj,
  u0: number,
  v0: number,
  u1: number,
  v1: number,
  yBaseOff: number,
  vaultH: number,
  z: number,
  axis: 'u' | 'v',
  opts: {
    paneSunCol: string;
    paneShadeCol: string;
    ribCol: string;
    endWallCol: string;
    portalArchCol?: string;
    season?: Season;
  }
): void {
  const segs = z >= 0.65 ? 8 : 6;
  const yBase = -yBaseOff;
  const cU = (u0 + u1) * 0.5;
  const cV = (v0 + v1) * 0.5;
  const halfU = (u1 - u0) * 0.5;
  const halfV = (v1 - v0) * 0.5;

  // Back tympanum filler so no gaps show behind translucent glass
  if (axis === 'u') {
    ctx.beginPath();
    for (let s = 0; s <= segs; s++) {
      const ang = Math.PI * (1 - s / segs);
      const v = cV + Math.cos(ang) * halfV;
      const y = yBase - Math.sin(ang) * vaultH;
      const [px, py] = proj(u0, v, y);
      if (s === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.fillStyle = opts.paneShadeCol;
    ctx.fill();
  } else {
    ctx.beginPath();
    for (let s = 0; s <= segs; s++) {
      const ang = Math.PI * (1 - s / segs);
      const u = cU - Math.cos(ang) * halfU;
      const y = yBase - Math.sin(ang) * vaultH;
      const [px, py] = proj(u, v0, y);
      if (s === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.fillStyle = opts.paneShadeCol;
    ctx.fill();
  }

  // Draw curved longitudinal strips back-to-front
  if (axis === 'u') {
    // v goes from v0 (back-right) to v1 (front-left)
    for (let s = 0; s < segs; s++) {
      const a0 = Math.PI * (s / segs);
      const a1 = Math.PI * ((s + 1) / segs);
      // Map s=0 -> v0 (cos= -1), s=segs -> v1 (cos= +1)
      const va = cV - Math.cos(a0) * halfV;
      const vb = cV - Math.cos(a1) * halfV;
      const ya = yBase - Math.sin(a0) * vaultH;
      const yb = yBase - Math.sin(a1) * vaultH;
      const isSunlit = s >= segs * 0.45;
      fillQuad(
        ctx,
        proj(u0, va, ya),
        proj(u1, va, ya),
        proj(u1, vb, yb),
        proj(u0, vb, yb),
        isSunlit ? opts.paneSunCol : opts.paneShadeCol,
        opts.ribCol,
        Math.max(0.5, 0.65 * z)
      );
      if (opts.season === 'Winter' && s >= 2 && s <= segs - 3) {
        fillQuad(
          ctx,
          proj(u0 + 0.02, va, ya - 0.12 * z),
          proj(u1 - 0.02, va, ya - 0.12 * z),
          proj(u1 - 0.02, vb, yb - 0.12 * z),
          proj(u0 + 0.02, vb, yb - 0.12 * z),
          s >= segs * 0.5 ? 'rgba(248, 250, 252, 0.62)' : 'rgba(203, 213, 225, 0.55)'
        );
      }
    }

    // Transverse iron/bronze arch ribs along u
    const ribCount = Math.max(2, Math.round((u1 - u0) * 3.2));
    ctx.strokeStyle = opts.ribCol;
    ctx.lineWidth = Math.max(0.65, 0.85 * z);
    for (let r = 0; r <= ribCount; r++) {
      const ur = u0 + ((u1 - u0) * r) / ribCount;
      ctx.beginPath();
      for (let s = 0; s <= segs; s++) {
        const a = Math.PI * (s / segs);
        const vr = cV - Math.cos(a) * halfV;
        const yr = yBase - Math.sin(a) * vaultH;
        const [px, py] = proj(ur, vr, yr);
        if (s === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.stroke();
    }

    // Front-right (u = u1) arched tympanum
    ctx.beginPath();
    for (let s = 0; s <= segs; s++) {
      const a = Math.PI * (s / segs);
      const vr = cV - Math.cos(a) * halfV;
      const yr = yBase - Math.sin(a) * vaultH;
      const [px, py] = proj(u1, vr, yr);
      if (s === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.fillStyle = opts.portalArchCol ?? opts.endWallCol;
    ctx.fill();
    ctx.strokeStyle = opts.ribCol;
    ctx.lineWidth = Math.max(0.75, 0.95 * z);
    ctx.stroke();
  } else {
    // axis === 'v': u goes from u0 (back-left) to u1 (front-right)
    for (let s = 0; s < segs; s++) {
      const a0 = Math.PI * (s / segs);
      const a1 = Math.PI * ((s + 1) / segs);
      const ua = cU - Math.cos(a0) * halfU;
      const ub = cU - Math.cos(a1) * halfU;
      const ya = yBase - Math.sin(a0) * vaultH;
      const yb = yBase - Math.sin(a1) * vaultH;
      const isSunlit = s < segs * 0.55;
      fillQuad(
        ctx,
        proj(ua, v0, ya),
        proj(ub, v0, yb),
        proj(ub, v1, yb),
        proj(ua, v1, ya),
        isSunlit ? opts.paneSunCol : opts.paneShadeCol,
        opts.ribCol,
        Math.max(0.5, 0.65 * z)
      );
      if (opts.season === 'Winter' && s >= 2 && s <= segs - 3) {
        fillQuad(
          ctx,
          proj(ua, v0 + 0.02, ya - 0.12 * z),
          proj(ub, v0 + 0.02, yb - 0.12 * z),
          proj(ub, v1 - 0.02, yb - 0.12 * z),
          proj(ua, v1 - 0.02, ya - 0.12 * z),
          s < segs * 0.5 ? 'rgba(248, 250, 252, 0.62)' : 'rgba(203, 213, 225, 0.55)'
        );
      }
    }

    const ribCount = Math.max(2, Math.round((v1 - v0) * 3.2));
    ctx.strokeStyle = opts.ribCol;
    ctx.lineWidth = Math.max(0.65, 0.85 * z);
    for (let r = 0; r <= ribCount; r++) {
      const vr = v0 + ((v1 - v0) * r) / ribCount;
      ctx.beginPath();
      for (let s = 0; s <= segs; s++) {
        const a = Math.PI * (s / segs);
        const ur = cU - Math.cos(a) * halfU;
        const yr = yBase - Math.sin(a) * vaultH;
        const [px, py] = proj(ur, vr, yr);
        if (s === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.stroke();
    }

    // Front-left (v = v1) arched tympanum
    ctx.beginPath();
    for (let s = 0; s <= segs; s++) {
      const a = Math.PI * (s / segs);
      const ur = cU - Math.cos(a) * halfU;
      const yr = yBase - Math.sin(a) * vaultH;
      const [px, py] = proj(ur, v1, yr);
      if (s === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.fillStyle = opts.portalArchCol ?? opts.endWallCol;
    ctx.fill();
    ctx.strokeStyle = opts.ribCol;
    ctx.lineWidth = Math.max(0.75, 0.95 * z);
    ctx.stroke();
  }
}

/**
 * Draws a Parisian / Beaux-Arts steep slate mansard roof with zinc deck cresting & dormers.
 */
function drawMansardRoof(
  ctx: CanvasRenderingContext2D,
  proj: LotProj,
  u0: number,
  v0: number,
  u1: number,
  v1: number,
  yBaseOff: number,
  mansardH: number,
  z: number,
  opts: {
    slateLight: string;
    slateDark: string;
    deckCol: string;
    trimCol: string;
    dormerWall: string;
    litWin: boolean;
    season?: Season;
  }
): void {
  const du = Math.max(0.2, u1 - u0);
  const dv = Math.max(0.2, v1 - v0);
  const insU = Math.min(0.22, du * 0.22);
  const insV = Math.min(0.22, dv * 0.22);
  const yEave = -yBaseOff;
  const yTop = yEave - mansardH;

  const eB = proj(u0, v0, yEave);
  const eR = proj(u1, v0, yEave);
  const eF = proj(u1, v1, yEave);
  const eL = proj(u0, v1, yEave);

  const tB = proj(u0 + insU, v0 + insV, yTop);
  const tR = proj(u1 - insU, v0 + insV, yTop);
  const tF = proj(u1 - insU, v1 - insV, yTop);
  const tL = proj(u0 + insU, v1 - insV, yTop);

  // Back slopes (subtle silhouette safety)
  fillQuad(ctx, eB, tB, tL, eL, opts.slateLight);
  fillQuad(ctx, eB, eR, tR, tB, opts.slateDark);

  // Visible front-left (SW sunlit) and front-right (SE shaded) slate mansard slopes
  fillQuad(ctx, tL, tF, eF, eL, opts.slateLight, 'rgba(15, 23, 42, 0.45)', Math.max(0.65, 0.8 * z));
  fillQuad(ctx, tF, tR, eR, eF, opts.slateDark, 'rgba(15, 23, 42, 0.48)', Math.max(0.65, 0.8 * z));

  // Zinc flat roof deck + ornamental cresting rim
  fillQuad(
    ctx,
    tB,
    tR,
    tF,
    tL,
    opts.season === 'Winter' ? '#f1f5f9' : opts.deckCol,
    opts.season === 'Winter' ? '#ffffff' : opts.trimCol,
    Math.max(0.75, 0.95 * z)
  );

  if (opts.season === 'Winter') {
    fillQuad(
      ctx,
      tL,
      tF,
      proj(u1 - insU * 0.42, v1 - insV * 0.42, yTop + mansardH * 0.34),
      proj(u0 + insU * 0.42, v1 - insV * 0.42, yTop + mansardH * 0.34),
      'rgba(248, 250, 252, 0.88)'
    );
    fillQuad(
      ctx,
      tF,
      proj(u1 - insU * 0.42, v1 - insV * 0.42, yTop + mansardH * 0.34),
      proj(u1 - insU * 0.42, v0 + insV * 0.42, yTop + mansardH * 0.34),
      tR,
      'rgba(203, 213, 225, 0.84)'
    );
    if (z >= 0.5) {
      strokeLine(ctx, eL, eF, '#f8fafc', Math.max(0.75, 1.0 * z));
      strokeLine(ctx, eF, eR, '#cbd5e1', Math.max(0.7, 0.95 * z));
    }
  }

  // Projecting dormer windows along both front slopes
  if (z >= 0.5) {
    const winCol = opts.litWin ? '#fde68a' : '#1e293b';
    const dormersU = Math.max(1, Math.round(du * 2.1));
    for (let i = 0; i < dormersU; i++) {
      const uc = u0 + insU * 0.6 + ((du - insU * 1.2) * (i + 0.5)) / dormersU;
      const hw = Math.min(0.08, (du / dormersU) * 0.24);
      const vFront = v1 - insV * 0.22;
      const yD0 = yEave - mansardH * 0.22;
      const yD1 = yEave - mansardH * 0.78;
      fillQuad(
        ctx,
        proj(uc - hw, vFront, yD1),
        proj(uc + hw, vFront, yD1),
        proj(uc + hw, vFront, yD0),
        proj(uc - hw, vFront, yD0),
        opts.dormerWall,
        'rgba(15, 23, 42, 0.45)',
        0.55 * z
      );
      fillQuad(
        ctx,
        proj(uc - hw * 0.55, vFront + 0.005, yD1 + mansardH * 0.12),
        proj(uc + hw * 0.55, vFront + 0.005, yD1 + mansardH * 0.12),
        proj(uc + hw * 0.55, vFront + 0.005, yD0 - mansardH * 0.06),
        proj(uc - hw * 0.55, vFront + 0.005, yD0 - mansardH * 0.06),
        winCol
      );
    }

    const dormersV = Math.max(1, Math.round(dv * 2.1));
    for (let j = 0; j < dormersV; j++) {
      const vc = v0 + insV * 0.6 + ((dv - insV * 1.2) * (j + 0.5)) / dormersV;
      const hw = Math.min(0.08, (dv / dormersV) * 0.24);
      const uFront = u1 - insU * 0.22;
      const yD0 = yEave - mansardH * 0.22;
      const yD1 = yEave - mansardH * 0.78;
      fillQuad(
        ctx,
        proj(uFront, vc - hw, yD1),
        proj(uFront, vc + hw, yD1),
        proj(uFront, vc + hw, yD0),
        proj(uFront, vc - hw, yD0),
        opts.trimCol,
        'rgba(15, 23, 42, 0.48)',
        0.55 * z
      );
      fillQuad(
        ctx,
        proj(uFront + 0.005, vc - hw * 0.55, yD1 + mansardH * 0.12),
        proj(uFront + 0.005, vc + hw * 0.55, yD1 + mansardH * 0.12),
        proj(uFront + 0.005, vc + hw * 0.55, yD0 - mansardH * 0.06),
        proj(uFront + 0.005, vc - hw * 0.55, yD0 - mansardH * 0.06),
        winCol
      );
    }
  }
}

/**
 * Draws a colorful striped merchant bazaar stall with timber posts, counter wares, and warm lantern.
 */
function drawStripedStall(
  ctx: CanvasRenderingContext2D,
  proj: LotProj,
  u0: number,
  v0: number,
  u1: number,
  v1: number,
  z: number,
  stripeA: string,
  stripeB: string,
  nightFactor: number,
  seed: number,
  season?: Season
): void {
  const du = u1 - u0;
  const dv = v1 - v0;
  const counterH = 2.6 * z;
  const postH = 6.6 * z;
  const peakH = 9.0 * z;

  // Ground shadow
  fillQuad(
    ctx,
    proj(u0 + 0.04, v0 + 0.04, -1.2 * z),
    proj(u1 + 0.08, v0 + 0.04, -1.2 * z),
    proj(u1 + 0.08, v1 + 0.06, -1.2 * z),
    proj(u0 + 0.04, v1 + 0.06, -1.2 * z),
    'rgba(15, 23, 42, 0.22)'
  );

  // Wooden merchant counter box
  drawIsoLotPrism(
    ctx,
    proj,
    u0 + du * 0.08,
    v0 + dv * 0.12,
    u1 - du * 0.08,
    v1 - dv * 0.08,
    counterH,
    z,
    '#d97706',
    '#b45309',
    '#78350f',
    { yBaseOff: 1.15 * z, shadow: false }
  );

  // Colorful produce / textiles on counter top
  if (z >= 0.52) {
    const goodsPalette = ['#ef4444', '#facc15', '#22c55e', '#f97316', '#a855f7'];
    for (let g = 0; g < 3; g++) {
      const gu = u0 + du * (0.24 + g * 0.25);
      const gv = (v0 + v1) * 0.52;
      const [gx, gy] = proj(gu, gv, -(1.15 * z + counterH + 0.45 * z));
      ctx.fillStyle = goodsPalette[mod(seed + g * 3, goodsPalette.length)];
      ctx.beginPath();
      ctx.arc(gx, gy, Math.max(0.4, 1.05 * z), 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // Four slender timber corner posts
  const postCoords: [number, number][] = [
    [u0 + 0.03, v0 + 0.03],
    [u1 - 0.03, v0 + 0.03],
    [u0 + 0.03, v1 - 0.03],
    [u1 - 0.03, v1 - 0.03],
  ];
  ctx.strokeStyle = '#5c3a21';
  ctx.lineWidth = Math.max(0.7, 0.95 * z);
  ctx.beginPath();
  for (const [pu, pv] of postCoords) {
    const pBot = proj(pu, pv, -1.15 * z);
    const pTop = proj(pu, pv, -(1.15 * z + postH));
    ctx.moveTo(pBot[0], pBot[1]);
    ctx.lineTo(pTop[0], pTop[1]);
  }
  ctx.stroke();

  // Warm lantern glow under canopy at dusk/night
  if (nightFactor > 0.18) {
    const [lx, ly] = proj((u0 + u1) * 0.5, (v0 + v1) * 0.55, -(1.15 * z + postH * 0.82));
    ctx.fillStyle = `rgba(253, 224, 71, ${(0.25 + nightFactor * 0.42).toFixed(2)})`;
    ctx.beginPath();
    ctx.arc(lx, ly, Math.max(0.4, 3.2 * z), 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#fef08a';
    ctx.beginPath();
    ctx.arc(lx, ly, Math.max(0.4, 1.0 * z), 0, Math.PI * 2);
    ctx.fill();
  }

  // Pitched striped fabric canopy + front valance
  const stripes = Math.max(4, Math.round(Math.max(du, dv) * 8));
  const yEave = -(1.15 * z + postH);
  const yRidge = -(1.15 * z + peakH);
  const valDrop = 1.35 * z;

  if (du >= dv) {
    const vm = (v0 + v1) * 0.5;
    for (let i = 0; i < stripes; i++) {
      const ua = u0 + (du * i) / stripes;
      const ub = u0 + (du * (i + 1)) / stripes;
      const col = i % 2 === 0 ? stripeA : stripeB;
      // Back slope (slightly shaded via overlay)
      fillQuad(ctx, proj(ua, v0, yEave), proj(ub, v0, yEave), proj(ub, vm, yRidge), proj(ua, vm, yRidge), col);
      fillQuad(
        ctx,
        proj(ua, v0, yEave),
        proj(ub, v0, yEave),
        proj(ub, vm, yRidge),
        proj(ua, vm, yRidge),
        'rgba(15, 23, 42, 0.18)'
      );
      // Sunlit SW front slope
      fillQuad(ctx, proj(ua, vm, yRidge), proj(ub, vm, yRidge), proj(ub, v1, yEave), proj(ua, v1, yEave), col);
      // Front valance tab
      fillQuad(
        ctx,
        proj(ua, v1, yEave),
        proj(ub, v1, yEave),
        proj(ub, v1, yEave + valDrop),
        proj(ua, v1, yEave + valDrop),
        col
      );
    }
    // Shaded SE gable triangle + valance
    ctx.beginPath();
    const g0 = proj(u1, v0, yEave);
    const g1 = proj(u1, vm, yRidge);
    const g2 = proj(u1, v1, yEave);
    ctx.moveTo(g0[0], g0[1]);
    ctx.lineTo(g1[0], g1[1]);
    ctx.lineTo(g2[0], g2[1]);
    ctx.closePath();
    ctx.fillStyle = stripeA;
    ctx.fill();
    ctx.fillStyle = 'rgba(15, 23, 42, 0.26)';
    ctx.fill();
    if (season === 'Winter') {
      const yMid = (yEave + yRidge) * 0.5;
      fillQuad(ctx, proj(u0, vm, yRidge), proj(u1, vm, yRidge), proj(u1, (vm + v1) * 0.5, yMid), proj(u0, (vm + v1) * 0.5, yMid), 'rgba(248, 250, 252, 0.85)');
      fillQuad(ctx, proj(u0, (v0 + vm) * 0.5, yMid), proj(u1, (v0 + vm) * 0.5, yMid), proj(u1, vm, yRidge), proj(u0, vm, yRidge), 'rgba(203, 213, 225, 0.8)');
      strokeLine(ctx, proj(u0, vm, yRidge), proj(u1, vm, yRidge), '#ffffff', Math.max(0.7, 0.9 * z));
    }
  } else {
    const um = (u0 + u1) * 0.5;
    for (let i = 0; i < stripes; i++) {
      const va = v0 + (dv * i) / stripes;
      const vb = v0 + (dv * (i + 1)) / stripes;
      const col = i % 2 === 0 ? stripeA : stripeB;
      // Sunlit SW left slope
      fillQuad(ctx, proj(u0, va, yEave), proj(um, va, yRidge), proj(um, vb, yRidge), proj(u0, vb, yEave), col);
      // Shaded SE right slope
      fillQuad(ctx, proj(um, va, yRidge), proj(u1, va, yEave), proj(u1, vb, yEave), proj(um, vb, yRidge), col);
      fillQuad(
        ctx,
        proj(um, va, yRidge),
        proj(u1, va, yEave),
        proj(u1, vb, yEave),
        proj(um, vb, yRidge),
        'rgba(15, 23, 42, 0.22)'
      );
      // Valance along u1
      fillQuad(
        ctx,
        proj(u1, va, yEave),
        proj(u1, vb, yEave),
        proj(u1, vb, yEave + valDrop),
        proj(u1, va, yEave + valDrop),
        col
      );
    }
    // Sunlit SW gable triangle
    ctx.beginPath();
    const g0 = proj(u0, v1, yEave);
    const g1 = proj(um, v1, yRidge);
    const g2 = proj(u1, v1, yEave);
    ctx.moveTo(g0[0], g0[1]);
    ctx.lineTo(g1[0], g1[1]);
    ctx.lineTo(g2[0], g2[1]);
    ctx.closePath();
    ctx.fillStyle = stripeA;
    ctx.fill();
    if (season === 'Winter') {
      const yMid = (yEave + yRidge) * 0.5;
      fillQuad(ctx, proj((u0 + um) * 0.5, v0, yMid), proj(um, v0, yRidge), proj(um, v1, yRidge), proj((u0 + um) * 0.5, v1, yMid), 'rgba(248, 250, 252, 0.85)');
      fillQuad(ctx, proj(um, v0, yRidge), proj((um + u1) * 0.5, v0, yMid), proj((um + u1) * 0.5, v1, yMid), proj(um, v1, yRidge), 'rgba(203, 213, 225, 0.8)');
      strokeLine(ctx, proj(um, v0, yRidge), proj(um, v1, yRidge), '#ffffff', Math.max(0.7, 0.9 * z));
    }
  }
}

/**
 * Draws wooden produce crates and banded oak casks/barrels at lot coord (cu, cv).
 */
function drawCratesAndBarrels(
  ctx: CanvasRenderingContext2D,
  proj: LotProj,
  cu: number,
  cv: number,
  z: number,
  seed: number,
  withProduce = true
): void {
  if (z < 0.48) return;
  const yGround = 1.15 * z;

  // Wooden crate 1
  drawIsoLotPrism(
    ctx,
    proj,
    cu - 0.11,
    cv - 0.09,
    cu + 0.03,
    cv + 0.05,
    2.2 * z,
    z,
    '#fde68a',
    '#d97706',
    '#92400e',
    { yBaseOff: yGround, shadow: false }
  );

  if (withProduce) {
    const prodCols = ['#dc2626', '#16a34a', '#ea580c', '#eab308'];
    const [px, py] = proj(cu - 0.04, cv - 0.02, -(yGround + 2.25 * z));
    ctx.fillStyle = prodCols[mod(seed, prodCols.length)];
    ctx.beginPath();
    ctx.arc(px - 0.6 * z, py, Math.max(0.4, 0.85 * z), 0, Math.PI * 2);
    ctx.arc(px + 0.65 * z, py + 0.15 * z, Math.max(0.4, 0.8 * z), 0, Math.PI * 2);
    ctx.fill();
  }

  // Banded oak barrel beside crate
  const [bx, by] = proj(cu + 0.1, cv + 0.06, -yGround);
  drawIsoCylinder(
    ctx,
    bx,
    by,
    Math.max(1.0, 1.55 * z),
    Math.max(0.6, 0.82 * z),
    Math.max(1.4, 2.7 * z),
    '#b45309',
    '#92400e',
    '#451a03'
  );
  // Iron barrel hoop
  ctx.strokeStyle = '#1e293b';
  ctx.lineWidth = Math.max(0.45, 0.6 * z);
  ctx.beginPath();
  ctx.ellipse(
    bx,
    by - 1.35 * z,
    Math.max(0.4, 1.58 * z),
    Math.max(0.4, 0.78 * z),
    0,
    0,
    Math.PI
  );
  ctx.stroke();
}

/**
 * Draws an outdoor café / beer-garden round bistro table with striped or solid parasol.
 */
function drawParasolTable(
  ctx: CanvasRenderingContext2D,
  proj: LotProj,
  cu: number,
  cv: number,
  yBaseOff: number,
  z: number,
  canopyCol: string,
  trimCol: string,
  nightFactor: number
): void {
  if (z < 0.48) return;
  const [tx, ty] = proj(cu, cv, -yBaseOff);

  // Table shadow
  ctx.fillStyle = 'rgba(15, 23, 42, 0.22)';
  ctx.beginPath();
  ctx.ellipse(tx + 0.6 * z, ty + 0.3 * z, Math.max(0.4, 2.5 * z), Math.max(0.4, 1.25 * z), 0, 0, Math.PI * 2);
  ctx.fill();

  // Table tabletop + central pole
  ctx.fillStyle = '#f8fafc';
  ctx.beginPath();
  ctx.ellipse(tx, ty - 1.5 * z, Math.max(0.4, 1.9 * z), Math.max(0.4, 0.95 * z), 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = '#64748b';
  ctx.lineWidth = Math.max(0.45, 0.55 * z);
  ctx.stroke();

  ctx.strokeStyle = '#334155';
  ctx.lineWidth = Math.max(0.6, 0.75 * z);
  ctx.beginPath();
  ctx.moveTo(tx, ty);
  ctx.lineTo(tx, ty - 4.4 * z);
  ctx.stroke();

  // Warm table lantern glow at dusk/night
  if (nightFactor > 0.2) {
    ctx.fillStyle = '#fde047';
    ctx.beginPath();
    ctx.arc(tx, ty - 1.9 * z, Math.max(0.4, 0.75 * z), 0, Math.PI * 2);
    ctx.fill();
  }

  // Umbrella dome + trim rim
  const r = Math.max(0.4, 2.9 * z);
  const topY = ty - 3.9 * z;
  ctx.fillStyle = canopyCol;
  ctx.beginPath();
  ctx.arc(tx, topY, Math.max(0.4, r), Math.PI, 0);
  ctx.ellipse(tx, topY, Math.max(0.4, r), Math.max(0.4, r * 0.36), 0, 0, Math.PI);
  ctx.closePath();
  ctx.fill();

  ctx.strokeStyle = trimCol;
  ctx.lineWidth = Math.max(0.55, 0.7 * z);
  ctx.beginPath();
  ctx.ellipse(tx, topY, Math.max(0.4, r), Math.max(0.4, r * 0.36), 0, 0, Math.PI);
  ctx.stroke();
}

/**
 * Renders catenary festoon string-light lanterns swaying gently across a courtyard or beer garden.
 */
function drawStringLights(
  ctx: CanvasRenderingContext2D,
  proj: LotProj,
  u0: number,
  v0: number,
  u1: number,
  v1: number,
  heightPx: number,
  z: number,
  nightFactor: number,
  timeSec: number
): void {
  if (z < 0.48) return;
  const p0 = proj(u0, v0, -heightPx);
  const p1 = proj(u1, v1, -heightPx);
  const sag = (2.1 + Math.sin(timeSec * 1.9 + u0 * 2) * 0.25) * z;
  const midX = (p0[0] + p1[0]) * 0.5;
  const midY = (p0[1] + p1[1]) * 0.5 + sag;

  ctx.strokeStyle = 'rgba(30, 41, 59, 0.75)';
  ctx.lineWidth = Math.max(0.5, 0.65 * z);
  ctx.beginPath();
  ctx.moveTo(p0[0], p0[1]);
  ctx.quadraticCurveTo(midX, midY, p1[0], p1[1]);
  ctx.stroke();

  const bulbs = 5;
  for (let i = 1; i <= bulbs; i++) {
    const t = i / (bulbs + 1);
    const omt = 1 - t;
    const bx = omt * omt * p0[0] + 2 * omt * t * midX + t * t * p1[0];
    const by = omt * omt * p0[1] + 2 * omt * t * midY + t * t * p1[1];
    if (nightFactor > 0.12) {
      ctx.fillStyle = `rgba(251, 191, 36, ${(0.28 + nightFactor * 0.42).toFixed(2)})`;
      ctx.beginPath();
      ctx.arc(bx, by + 0.4 * z, Math.max(0.4, 1.9 * z), 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.fillStyle = i % 2 === 0 ? '#fef08a' : '#fed7aa';
    ctx.beginPath();
    ctx.arc(bx, by + 0.4 * z, Math.max(0.4, 0.78 * z), 0, Math.PI * 2);
    ctx.fill();
  }
}

/**
 * Draws an elevated glazed structural skybridge connecting two multi-wing towers.
 */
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
  litWin: boolean,
  nightFactor: number
): void {
  const glassL = litWin
    ? `rgba(253, 230, 138, ${(0.78 + nightFactor * 0.18).toFixed(2)})`
    : 'rgba(125, 211, 252, 0.88)';
  const glassR = litWin
    ? `rgba(186, 230, 253, ${(0.72 + nightFactor * 0.2).toFixed(2)})`
    : 'rgba(2, 132, 199, 0.88)';

  drawIsoLotPrism(ctx, proj, u0, v0, u1, v1, bridgeH, z, '#e2e8f0', glassL, glassR, {
    yBaseOff,
    shadow: false,
    trimCol: '#94a3b8',
  });

  // Crisp steel Warren-truss diagonals along visible faces
  if (z >= 0.5) {
    const yBot = -yBaseOff;
    const yTop = -(yBaseOff + bridgeH);
    const du = u1 - u0;
    const dv = v1 - v0;
    ctx.strokeStyle = '#f8fafc';
    ctx.lineWidth = Math.max(0.55, 0.75 * z);
    ctx.beginPath();
    if (du >= dv) {
      const bays = Math.max(2, Math.round(du * 4));
      for (let i = 0; i < bays; i++) {
        const ua = u0 + (du * i) / bays;
        const ub = u0 + (du * (i + 1)) / bays;
        const p0 = proj(ua, v1, i % 2 === 0 ? yBot : yTop);
        const p1 = proj(ub, v1, i % 2 === 0 ? yTop : yBot);
        ctx.moveTo(p0[0], p0[1]);
        ctx.lineTo(p1[0], p1[1]);
      }
    } else {
      const bays = Math.max(2, Math.round(dv * 4));
      for (let i = 0; i < bays; i++) {
        const va = v0 + (dv * i) / bays;
        const vb = v0 + (dv * (i + 1)) / bays;
        const p0 = proj(u1, va, i % 2 === 0 ? yBot : yTop);
        const p1 = proj(u1, vb, i % 2 === 0 ? yTop : yBot);
        ctx.moveTo(p0[0], p0[1]);
        ctx.lineTo(p1[0], p1[1]);
      }
    }
    ctx.stroke();
  }
}

// ============================================================================
// 1. MARKET ('market')
// ============================================================================

function renderMarket(ac: ArchLotContext): void {
  const { ctx, proj, mw, mh, z, era, level, season, nightFactor, timeSec, litWin, archStyle, seed, facing } = ac;
  const style = mod(archStyle, 3);
  const yGround = 1.15 * z;

  if (style === 0) {
    // ------------------------------------------------------------------------
    // Variant 0: Open-Air Artisan & Farmer's Bazaar
    // ------------------------------------------------------------------------
    drawLotPaving(ac, 'cobble');

    const stallThemes: [string, string][] = [
      ['#dc2626', '#fefce8'], // Crimson / Ivory
      ['#1d4ed8', '#fde047'], // Cobalt / Gold
      ['#059669', '#ecfdf5'], // Emerald / Cream
      ['#c2410c', '#fef3c7'], // Terracotta / Cream
    ];

    const isBigPlaza = mw >= 2 && mh >= 2;

    if (mw === 1 && mh === 1) {
      // 1x1: 3 bustling striped artisan stalls + produce crates & barrels
      drawStripedStall(ctx, proj, 0.08, 0.08, 0.48, 0.46, z, stallThemes[0][0], stallThemes[0][1], nightFactor, seed, season);
      drawStripedStall(ctx, proj, 0.54, 0.08, 0.92, 0.48, z, stallThemes[1][0], stallThemes[1][1], nightFactor, seed + 5, season);
      drawStripedStall(ctx, proj, 0.08, 0.54, 0.52, 0.91, z, stallThemes[2][0], stallThemes[2][1], nightFactor, seed + 11, season);
      drawCratesAndBarrels(ctx, proj, 0.74, 0.74, z, seed + 3, true);
      if (level >= 2) {
        const [fx, fy] = proj(0.84, 0.84, -yGround);
        drawBannerFlag(ctx, fx, fy, 8.5 * z, z, timeSec, '#dc2626', seed);
      }
      return;
    }

    // Optional back-north Guild Weigh-House Pavilion on mega 3x3..4x4 bazaars
    if (mw >= 3 && mh >= 3) {
      drawIsoLotGable(
        ctx,
        proj,
        0.12,
        0.12,
        1.08,
        0.96,
        (7.5 + level * 1.4) * z,
        4.4 * z,
        z,
        '#b45309',
        '#78350f',
        '#fef3c7',
        '#d6b88a',
        {
          yBaseOff: yGround,
          floors: 1,
          arches: true,
          litWin: litWin || nightFactor > 0.18,
          nightFactor,
          seed,
          season,
        }
      );
    }

    // Collect stalls & central clock/fountain in strict back-to-front (u+v) order
    type BazaarItem = { depth: number; draw: () => void };
    const items: BazaarItem[] = [];

    const cu = mw * 0.5;
    const cv = mh * 0.5;

    if (isBigPlaza) {
      // Central Stone Clock & Fountain Pillar on 2x2..4x4!
      items.push({
        depth: cu + cv,
        draw: () => {
          const [fx, fy] = proj(cu, cv, -yGround);
          // Stepped octagonal/circular stone fountain apron
          ctx.fillStyle = '#cbd5e1';
          ctx.beginPath();
          ctx.ellipse(fx, fy, Math.max(0.4, 7.6 * z), Math.max(0.4, 3.8 * z), 0, 0, Math.PI * 2);
          ctx.fill();
          ctx.strokeStyle = '#64748b';
          ctx.lineWidth = Math.max(0.6, 0.8 * z);
          ctx.stroke();

          drawFountain(ctx, fx, fy - 0.4 * z, z, timeSec, nightFactor);

          // Tall carved stone Market Clock Pillar rising from the central basin
          const pSpan = 0.22;
          const pillarH = (12.5 + level * 2.4 + Math.min(mw, mh) * 1.6) * z;
          drawIsoLotPrism(
            ctx,
            proj,
            cu - pSpan * 0.5,
            cv - pSpan * 0.5,
            cu + pSpan * 0.5,
            cv + pSpan * 0.5,
            pillarH,
            z,
            '#f8fafc',
            '#f1f5f9',
            '#94a3b8',
            { yBaseOff: yGround + 1.4 * z, shadow: false, quoins: true }
          );

          // Gilded clock dials on both visible faces (SW & SE)
          if (z >= 0.5) {
            const dialY = -(yGround + 1.4 * z + pillarH * 0.78);
            for (const [du, dv] of [
              [cu, cv + pSpan * 0.52],
              [cu + pSpan * 0.52, cv],
            ] as const) {
              const [dx, dy] = proj(du, dv, dialY);
              ctx.fillStyle = '#facc15';
              ctx.beginPath();
              ctx.arc(dx, dy, Math.max(0.4, 1.65 * z), 0, Math.PI * 2);
              ctx.fill();
              ctx.fillStyle = nightFactor > 0.2 ? '#fef9c3' : '#ffffff';
              ctx.beginPath();
              ctx.arc(dx, dy, Math.max(0.4, 1.15 * z), 0, Math.PI * 2);
              ctx.fill();
              // Clock hands
              ctx.strokeStyle = '#0f172a';
              ctx.lineWidth = Math.max(0.45, 0.6 * z);
              ctx.beginPath();
              ctx.moveTo(dx, dy);
              ctx.lineTo(dx, dy - 0.85 * z);
              ctx.moveTo(dx, dy);
              ctx.lineTo(dx + 0.65 * z, dy + 0.2 * z);
              ctx.stroke();
            }
          }

          // Patinated copper spire + guild banner atop clock pillar
          const [topX, topY] = proj(cu, cv, -(yGround + 1.4 * z + pillarH));
          drawIsoDome(
            ctx,
            topX,
            topY - 2.4 * z,
            Math.max(4, 4.8 * z),
            Math.max(2, 2.4 * z),
            0,
            Math.max(2, 2.3 * z),
            '#10b981',
            '#065f46',
            '#facc15',
            season === 'Winter'
          );
        },
      });
    }

    // Populate merchant stalls cleanly across tile cells
    let stallIdx = 0;
    for (let iu = 0; iu < mw; iu++) {
      for (let iv = 0; iv < mh; iv++) {
        // Skip Weigh-House footprint on 3x3+
        if (mw >= 3 && mh >= 3 && iu === 0 && iv === 0) continue;
        // Leave central square open for the Clock/Fountain Plaza on 2x2..4x4
        const distCenter = Math.hypot(iu + 0.5 - cu, iv + 0.5 - cv);
        if (isBigPlaza && distCenter < (mw >= 3 && mh >= 3 ? 0.92 : 0.72)) continue;

        const themeA = stallThemes[mod(seed + stallIdx, stallThemes.length)];
        const themeB = stallThemes[mod(seed + stallIdx + 2, stallThemes.length)];
        const sSeed = seed + stallIdx * 17;

        const su0 = iu + 0.1;
        const sv0 = iv + 0.12;
        const su1 = iu + 0.88;
        const sv1 = iv + 0.54;
        items.push({
          depth: (su0 + su1 + sv0 + sv1) * 0.5,
          draw: () => {
            drawStripedStall(ctx, proj, su0, sv0, su1, sv1, z, themeA[0], themeA[1], nightFactor, sSeed, season);
          },
        });

        // Second stall or crate/barrel cluster in front half of cell
        if ((iu + iv + stallIdx) % 3 !== 0) {
          const bu0 = iu + 0.14;
          const bv0 = iv + 0.6;
          const bu1 = iu + 0.86;
          const bv1 = iv + 0.92;
          items.push({
            depth: (bu0 + bu1 + bv0 + bv1) * 0.5,
            draw: () => {
              drawStripedStall(ctx, proj, bu0, bv0, bu1, bv1, z, themeB[0], themeB[1], nightFactor, sSeed + 7, season);
            },
          });
        } else {
          const pu = iu + 0.52;
          const pv = iv + 0.76;
          items.push({
            depth: pu + pv,
            draw: () => {
              drawCratesAndBarrels(ctx, proj, pu, pv, z, sSeed + 3, true);
            },
          });
        }
        stallIdx++;
      }
    }

    // Seasonal corner trees & guild flags on 3x3+
    if (mw >= 3 || mh >= 3) {
      items.push({
        depth: mw - 0.14 + 0.16,
        draw: () => {
          const [tx, ty] = proj(mw - 0.16, 0.18, -yGround);
          drawMiniTree(ctx, tx, ty, 3.2, z, season, seed + 9);
        },
      });
      items.push({
        depth: 0.18 + mh - 0.16,
        draw: () => {
          const [tx, ty] = proj(0.18, mh - 0.16, -yGround);
          drawMiniTree(ctx, tx, ty, 3.2, z, season, seed + 21);
        },
      });
    }

    items.sort((a, b) => a.depth - b.depth);
    for (const item of items) item.draw();

    // Overhead festive market string lights connecting central clock pillar to outer corners on 2x2+
    if (isBigPlaza && level >= 2) {
      drawStringLights(ctx, proj, cu, cv, 0.22, mh - 0.22, 9.5 * z, z, nightFactor, timeSec);
      drawStringLights(ctx, proj, cu, cv, mw - 0.22, 0.22, 9.5 * z, z, nightFactor, timeSec + 1.4);
    }
    return;
  }

  if (style === 1) {
    // ------------------------------------------------------------------------
    // Variant 1: Victorian Cast-Iron & Glazed Clerestory Market Hall
    // ------------------------------------------------------------------------
    drawLotPaving(ac, 'brick_plaza');

    const padU = mw === 1 ? 0.09 : 0.13;
    const padV = mh === 1 ? 0.09 : 0.13;
    const wallH = (8.8 + level * 2.1 + Math.min(mw, mh) * 1.3) * z;
    const hallLit = litWin || nightFactor > 0.18;
    const glassSun = hallLit
      ? `rgba(254, 240, 138, ${(0.82 + nightFactor * 0.16).toFixed(2)})`
      : 'rgba(186, 230, 253, 0.88)';
    const glassShade = hallLit
      ? `rgba(245, 158, 11, ${(0.76 + nightFactor * 0.18).toFixed(2)})`
      : 'rgba(56, 189, 248, 0.84)';

    // Warm brick & forest-green ironwork main arcade hall
    drawIsoLotPrism(
      ctx,
      proj,
      padU,
      padV,
      mw - padU,
      mh - padV,
      wallH,
      z,
      '#14532d',
      '#b45309',
      '#7c2d12',
      {
        yBaseOff: yGround,
        floors: level >= 2 ? 2 : 1,
        winDensity: 3.2,
        litWin: hallLit,
        nightFactor,
        seed,
        dayGlassL: '#bae6fd',
        dayGlassR: '#0284c7',
        spandrelCol: '#14532d',
        trimCol: '#14532d',
        arches: true,
        archFill: hallLit ? '#fde68a' : '#064e3b',
        parapetDeckCol: '#1e3a2f',
      }
    );

    // Forest-green cast-iron pilasters along visible SW & SE brick walls
    if (z >= 0.5) {
      const piersU = Math.max(2, Math.round((mw - padU * 2) * 2.6));
      const piersV = Math.max(2, Math.round((mh - padV * 2) * 2.6));
      ctx.strokeStyle = '#064e3b';
      ctx.lineWidth = Math.max(0.75, 1.0 * z);
      ctx.beginPath();
      for (let i = 0; i <= piersU; i++) {
        const u = padU + ((mw - padU * 2) * i) / piersU;
        const p0 = proj(u, mh - padV, -yGround);
        const p1 = proj(u, mh - padV, -(yGround + wallH));
        ctx.moveTo(p0[0], p0[1]);
        ctx.lineTo(p1[0], p1[1]);
      }
      for (let j = 0; j <= piersV; j++) {
        const v = padV + ((mh - padV * 2) * j) / piersV;
        const p0 = proj(mw - padU, v, -yGround);
        const p1 = proj(mw - padU, v, -(yGround + wallH));
        ctx.moveTo(p0[0], p0[1]);
        ctx.lineTo(p1[0], p1[1]);
      }
      ctx.stroke();
    }

    // Bustling green & cream striped awning bays along both street-facing facades
    const awnH = Math.min(wallH * 0.34, 4.4 * z);
    const awnOut = 0.1;
    const baysU = Math.max(2, Math.round((mw - padU * 2) * 2.5));
    for (let i = 0; i < baysU; i++) {
      const ua = padU + 0.04 + ((mw - padU * 2 - 0.08) * i) / baysU;
      const ub = padU + 0.04 + ((mw - padU * 2 - 0.08) * (i + 0.88)) / baysU;
      fillQuad(
        ctx,
        proj(ua, mh - padV, -(yGround + awnH)),
        proj(ub, mh - padV, -(yGround + awnH)),
        proj(ub, mh - padV + awnOut, -(yGround + awnH * 0.68)),
        proj(ua, mh - padV + awnOut, -(yGround + awnH * 0.68)),
        i % 2 === 0 ? '#15803d' : '#fef3c7',
        '#064e3b',
        0.55 * z
      );
    }
    const baysV = Math.max(2, Math.round((mh - padV * 2) * 2.5));
    for (let j = 0; j < baysV; j++) {
      const va = padV + 0.04 + ((mh - padV * 2 - 0.08) * j) / baysV;
      const vb = padV + 0.04 + ((mh - padV * 2 - 0.08) * (j + 0.88)) / baysV;
      fillQuad(
        ctx,
        proj(mw - padU, va, -(yGround + awnH)),
        proj(mw - padU, vb, -(yGround + awnH)),
        proj(mw - padU + awnOut, vb, -(yGround + awnH * 0.68)),
        proj(mw - padU + awnOut, va, -(yGround + awnH * 0.68)),
        j % 2 === 0 ? '#166534' : '#fde68a',
        '#064e3b',
        0.55 * z
      );
    }

    // Glazed clerestory base + vaulted glass roof monitor!
    const monInsU = Math.min(0.32, (mw - padU * 2) * 0.2);
    const monInsV = Math.min(0.32, (mh - padV * 2) * 0.2);
    const clereH = 2.4 * z;
    drawIsoLotPrism(
      ctx,
      proj,
      padU + monInsU,
      padV + monInsV,
      mw - padU - monInsU,
      mh - padV - monInsV,
      clereH,
      z,
      '#14532d',
      glassSun,
      glassShade,
      {
        yBaseOff: yGround + wallH,
        shadow: false,
        trimCol: '#064e3b',
      }
    );

    const vaultAxis: 'u' | 'v' = mw >= mh ? 'u' : 'v';
    const vaultH = (4.2 + Math.min(mw, mh) * 1.3 + level * 0.7) * z;
    drawBarrelVault(
      ctx,
      proj,
      padU + monInsU,
      padV + monInsV,
      mw - padU - monInsU,
      mh - padV - monInsV,
      yGround + wallH + clereH,
      vaultH,
      z,
      vaultAxis,
      {
        paneSunCol: glassSun,
        paneShadeCol: glassShade,
        ribCol: '#064e3b',
        endWallCol: '#14532d',
        portalArchCol: hallLit ? '#fde68a' : '#7dd3fc',
        season,
      }
    );

    // Central cast-iron Victorian lantern cupola on 2x2..4x4!
    if (mw >= 2 && mh >= 2) {
      drawDomeAtLot(
        ctx,
        proj,
        mw * 0.5,
        mh * 0.5,
        yGround + wallH + clereH + vaultH * 0.88,
        Math.min(mw, mh) * 7.5 * z,
        Math.min(mw, mh) * 3.1 * z,
        hallLit ? '#fde047' : '#34d399',
        '#065f46',
        '#facc15',
        season === 'Winter'
      );
    }

    // Sidewalk produce crates & multi-tile micro-props
    drawCratesAndBarrels(ctx, proj, mw - 0.1, mh * 0.65, z, seed + 5, true);
    if (mw * mh >= 2) {
      drawMultiTileLotMicroProps(ctx, proj, mw, mh, z, 'market', nightFactor, seed, facing, {
        season,
        timeSec,
        festivalActive: ac.festivalActive,
        deityAspect: ac.deityAspect,
      });
    }
    return;
  }

  // --------------------------------------------------------------------------
  // Variant 2: Bustling Corner Provisions & Mercantile Row
  // --------------------------------------------------------------------------
  drawLotPaving(ac, 'limestone');

  const rowPalettes: { wallL: string; wallR: string; roof: string; awn: string }[] = [
    { wallL: '#c2410c', wallR: '#7c2d12', roof: '#475569', awn: '#15803d' },
    { wallL: '#eab308', wallR: '#a16207', roof: '#334155', awn: '#dc2626' },
    { wallL: '#f5deb3', wallR: '#b89768', roof: '#475569', awn: '#1d4ed8' },
    { wallL: '#65a30d', wallR: '#3f6212', roof: '#1e293b', awn: '#b91c1c' },
    { wallL: '#e11d48', wallR: '#881337', roof: '#334155', awn: '#f59e0b' },
  ];

  if (mw === 1 && mh === 1) {
    const pal = rowPalettes[mod(seed, rowPalettes.length)];
    const hShop = (11.5 + level * 3.2) * z;
    drawIsoLotPrism(ctx, proj, 0.1, 0.1, 0.88, 0.88, hShop, z, pal.roof, pal.wallL, pal.wallR, {
      yBaseOff: yGround,
      floors: 1 + level,
      winDensity: 3.4,
      litWin,
      nightFactor,
      seed,
      awningCol: pal.awn,
      quoins: true,
      parapetDeckCol: '#334155',
      season,
    });

    if (era >= 3) {
      const [bx, by] = proj(0.49, 0.49, -yGround);
      drawBuildingTechAndSignage(ctx, bx, by, ac.tileW * 0.78, ac.tileH * 0.78, hShop, z, era, nightFactor, timeSec, {
        rooftopBillboard: true,
        neonSign: true,
        seed,
      });
    }
    drawCratesAndBarrels(ctx, proj, 0.82, 0.88, z, seed + 9, true);
    return;
  }

  // Multi-tile: Perimeter row of multi-colored mercantile shopfronts sorted back-to-front!
  type ShopCell = { iu: number; iv: number; depth: number };
  const cells: ShopCell[] = [];
  for (let iu = 0; iu < mw; iu++) {
    for (let iv = 0; iv < mh; iv++) {
      // Form a street-hugging corner L-block on 2x2..4x4, leaving rear delivery yard
      const onFrontPerimeter = iv === mh - 1 || iu === mw - 1 || mw === 1 || mh === 1;
      if (onFrontPerimeter) {
        cells.push({ iu, iv, depth: iu + iv });
      }
    }
  }
  cells.sort((a, b) => a.depth - b.depth);

  // Rear delivery yard crates & barrels drawn first (low u+v)
  if (mw >= 2 && mh >= 2) {
    for (let iu = 0; iu < mw - 1; iu++) {
      for (let iv = 0; iv < mh - 1; iv++) {
        drawCratesAndBarrels(ctx, proj, iu + 0.52, iv + 0.52, z, seed + iu * 7 + iv * 13, true);
      }
    }
  }

  cells.forEach((cell, idx) => {
    const { iu, iv } = cell;
    const pal = rowPalettes[mod(seed + idx * 2, rowPalettes.length)];
    const isCornerAnchor = iu === mw - 1 && iv === mh - 1;
    const floors = Math.min(4, (isCornerAnchor ? 2 : 1) + level + (idx % 2));
    const hUnit = (8.8 + floors * 3.4 + (isCornerAnchor ? 2.2 : 0)) * z;

    const u0 = iu + 0.06;
    const v0 = iv + 0.06;
    const u1 = iu + 0.92;
    const v1 = iv + 0.92;

    drawIsoLotPrism(ctx, proj, u0, v0, u1, v1, hUnit, z, pal.roof, pal.wallL, pal.wallR, {
      yBaseOff: yGround,
      floors,
      winDensity: 3.3,
      litWin,
      nightFactor,
      seed: seed + idx * 19,
      awningCol: pal.awn,
      quoins: isCornerAnchor,
      parapetDeckCol: season === 'Winter' ? '#e2e8f0' : '#1e293b',
      season,
    });

    // Bright ground-floor shopfront showcase panes
    if (z >= 0.5) {
      const showCol = litWin || nightFactor > 0.2 ? '#fef08a' : '#bae6fd';
      if (iv === mh - 1) {
        fillQuad(
          ctx,
          proj(u0 + 0.14, v1 + 0.005, -(yGround + 3.0 * z)),
          proj(u1 - 0.14, v1 + 0.005, -(yGround + 3.0 * z)),
          proj(u1 - 0.14, v1 + 0.005, -(yGround + 0.5 * z)),
          proj(u0 + 0.14, v1 + 0.005, -(yGround + 0.5 * z)),
          showCol,
          '#0f172a',
          0.45 * z
        );
      }
      if (iu === mw - 1) {
        fillQuad(
          ctx,
          proj(u1 + 0.005, v0 + 0.14, -(yGround + 3.0 * z)),
          proj(u1 + 0.005, v1 - 0.14, -(yGround + 3.0 * z)),
          proj(u1 + 0.005, v1 - 0.14, -(yGround + 0.5 * z)),
          proj(u1 + 0.005, v0 + 0.14, -(yGround + 0.5 * z)),
          showCol,
          '#0f172a',
          0.45 * z
        );
      }
    }

    // Rooftop commercial signage in Era 3+ on alternate / anchor shops
    if (era >= 3 && (isCornerAnchor || idx % 2 === 1)) {
      const [sx0, sy0] = proj((u0 + u1) * 0.5, (v0 + v1) * 0.5, -yGround);
      drawBuildingTechAndSignage(
        ctx,
        sx0,
        sy0,
        ac.tileW * 0.82,
        ac.tileH * 0.82,
        hUnit,
        z,
        era >= 4 ? era : 4,
        nightFactor,
        timeSec,
        {
          rooftopBillboard: true,
          neonSign: isCornerAnchor,
          seed: seed + idx * 11,
        }
      );
    }
  });

  // Delivery crates at corner sidewalk
  drawCratesAndBarrels(ctx, proj, mw - 0.08, mh - 0.32, z, seed + 31, true);
}

// ============================================================================
// 2. TAVERN ('tavern')
// ============================================================================

function drawTudorTimberOnPrism(
  ctx: CanvasRenderingContext2D,
  proj: LotProj,
  u0: number,
  v0: number,
  u1: number,
  v1: number,
  yBaseOff: number,
  wallH: number,
  z: number
): void {
  if (z < 0.5) return;
  const yBot = -yBaseOff;
  const yMid = -(yBaseOff + wallH * 0.5);
  const yTop = -(yBaseOff + wallH);
  const du = u1 - u0;
  const dv = v1 - v0;

  ctx.strokeStyle = '#3f2311';
  ctx.lineWidth = Math.max(0.65, 0.9 * z);
  ctx.beginPath();

  // Horizontal bressummer beams along SW & SE walls
  for (const y of [yBot - wallH * 0.18, yMid, yTop]) {
    const pL = proj(u0, v1, y);
    const pF = proj(u1, v1, y);
    const pR = proj(u1, v0, y);
    ctx.moveTo(pL[0], pL[1]);
    ctx.lineTo(pF[0], pF[1]);
    ctx.lineTo(pR[0], pR[1]);
  }

  // Vertical studs & diagonal braces on SW wall
  const baysU = Math.max(2, Math.round(du * 3));
  for (let i = 0; i <= baysU; i++) {
    const u = u0 + (du * i) / baysU;
    const p0 = proj(u, v1, yBot - wallH * 0.18);
    const p1 = proj(u, v1, yTop);
    ctx.moveTo(p0[0], p0[1]);
    ctx.lineTo(p1[0], p1[1]);
    if (i < baysU && (i === 0 || i === baysU - 1)) {
      const uNext = u0 + (du * (i + 1)) / baysU;
      const d0 = proj(u, v1, yTop);
      const d1 = proj(uNext, v1, yMid);
      ctx.moveTo(d0[0], d0[1]);
      ctx.lineTo(d1[0], d1[1]);
    }
  }

  // Vertical studs & diagonal braces on SE wall
  const baysV = Math.max(2, Math.round(dv * 3));
  for (let j = 0; j <= baysV; j++) {
    const v = v0 + (dv * j) / baysV;
    const p0 = proj(u1, v, yBot - wallH * 0.18);
    const p1 = proj(u1, v, yTop);
    ctx.moveTo(p0[0], p0[1]);
    ctx.lineTo(p1[0], p1[1]);
    if (j < baysV && (j === 0 || j === baysV - 1)) {
      const vNext = v0 + (dv * (j + 1)) / baysV;
      const d0 = proj(u1, v, yTop);
      const d1 = proj(u1, vNext, yMid);
      ctx.moveTo(d0[0], d0[1]);
      ctx.lineTo(d1[0], d1[1]);
    }
  }
  ctx.stroke();
}

function renderTavern(ac: ArchLotContext): void {
  const {
    ctx,
    proj,
    mw,
    mh,
    z,
    era,
    level,
    season,
    nightFactor,
    timeSec,
    litWin,
    archStyle,
    seed,
    smokeStrength,
    facing,
  } = ac;

  const raw = mod(archStyle, 3);
  const style = raw === 0 ? 0 : raw === 2 ? (era >= 3 ? 2 : 0) : era <= 1 ? 0 : 1;
  const yGround = 1.15 * z;

  if (style === 0) {
    // ------------------------------------------------------------------------
    // Variant 0: Half-Timbered Tudor Coaching Inn & Festive Beer Garden
    // ------------------------------------------------------------------------
    drawLotPaving(ac, 'cobble');

    // Tavern windows ALWAYS glow warm amber at dusk/night, and golden-amber by day
    const warmTavernLit = litWin || nightFactor > 0.08;
    const tavernNight = Math.max(nightFactor, warmTavernLit ? 0.65 : 0);
    const wallH = (8.8 + level * 2.2) * z;
    const roofH = (5.2 + level * 0.8) * z;

    if (mw === 1 && mh === 1) {
      // 1x1: Steep timber-gabled Tudor inn at back + front beer-garden patio
      drawIsoLotPrism(ctx, proj, 0.09, 0.08, 0.91, 0.63, 2.2 * z, z, '#78716c', '#78716c', '#57534e', {
        yBaseOff: yGround,
      });
      drawIsoLotGable(
        ctx,
        proj,
        0.08,
        0.07,
        0.92,
        0.64,
        wallH,
        roofH,
        z,
        season === 'Winter' ? '#cbd5e1' : '#7c2d12',
        '#451a03',
        '#fef3c7',
        '#d6b88a',
        {
          yBaseOff: yGround + 2.2 * z,
          floors: level >= 2 ? 2 : 1,
          litWin: true,
          nightFactor: Math.max(tavernNight, 0.55),
          seed,
          dayGlassL: '#f59e0b',
          dayGlassR: '#b45309',
          awningCol: '#92400e',
          chimney: true,
          season,
          shadow: false,
        }
      );
      drawTudorTimberOnPrism(ctx, proj, 0.08, 0.07, 0.92, 0.64, yGround + 2.2 * z, wallH, z);

      // Hearth chimney smoke
      const [smX, smY] = proj(0.26, 0.2, -(yGround + 2.2 * z + wallH + roofH * 1.3));
      drawChimneySmoke(ctx, smX, smY, z, timeSec, seed * 0.13, Math.max(0.65, smokeStrength));

      // Swinging golden tankard tavern signboard
      if (z >= 0.52) {
        const [sx0, sy0] = proj(0.92, 0.58, -(yGround + 5.8 * z));
        strokeLine(ctx, [sx0, sy0], [sx0 + 3.0 * z, sy0 + 0.5 * z], '#1e293b', 0.8 * z);
        ctx.fillStyle = '#facc15';
        ctx.fillRect(sx0 + 1.4 * z, sy0 + 0.5 * z, 1.8 * z, 2.0 * z);
      }

      // Cozy front beer-garden: oak ale casks + umbrella table + glowing string-light lanterns
      drawCratesAndBarrels(ctx, proj, 0.24, 0.8, z, seed + 4, false);
      drawParasolTable(ctx, proj, 0.68, 0.8, yGround, z, '#b91c1c', '#fef3c7', nightFactor);
      drawStringLights(ctx, proj, 0.12, 0.64, 0.88, 0.9, 6.2 * z, z, Math.max(nightFactor, 0.35), timeSec);
      return;
    }

    // Multi-tile (2x1..4x4): L-shaped Tudor Coaching Inn + Beer Garden Courtyard!
    const wingDepthU = Math.min(mw * 0.46, 1.18);
    const wingDepthV = Math.min(mh * 0.46, 1.18);

    // 1. Main Back-North Coaching Hall Wing
    const mainU1 = mw - 0.1;
    const mainV1 = mh === 1 ? 0.62 : wingDepthV;
    drawIsoLotPrism(ctx, proj, 0.1, 0.1, mainU1, mainV1, 2.4 * z, z, '#78716c', '#78716c', '#44403c', {
      yBaseOff: yGround,
    });
    drawIsoLotGable(
      ctx,
      proj,
      0.09,
      0.09,
      mainU1 + 0.01,
      mainV1 + 0.01,
      wallH + 1.5 * z,
      roofH + 1.2 * z,
      z,
      season === 'Winter' ? '#e2e8f0' : '#7c2d12',
      '#451a03',
      '#fef3c7',
      '#d4b483',
      {
        yBaseOff: yGround + 2.4 * z,
        floors: Math.min(3, 1 + level),
        litWin: true,
        nightFactor: Math.max(tavernNight, 0.55),
        seed,
        awningCol: '#9a3412',
        chimney: true,
        season,
        shadow: false,
      }
    );
    drawTudorTimberOnPrism(ctx, proj, 0.09, 0.09, mainU1 + 0.01, mainV1 + 0.01, yGround + 2.4 * z, wallH + 1.5 * z, z);

    const [smX, smY] = proj(
      0.28,
      0.25,
      -(yGround + 2.4 * z + wallH + 1.5 * z + (roofH + 1.2 * z) * 1.3)
    );
    drawChimneySmoke(ctx, smX, smY, z, timeSec, seed * 0.17, Math.max(0.75, smokeStrength));

    // 2. Perpendicular West Cross-Gable Wing on mh >= 2
    if (mh >= 2) {
      drawIsoLotPrism(ctx, proj, 0.1, mainV1, wingDepthU, mh - 0.12, 2.4 * z, z, '#78716c', '#78716c', '#44403c', {
        yBaseOff: yGround,
      });
      drawIsoLotGable(
        ctx,
        proj,
        0.09,
        mainV1 - 0.02,
        wingDepthU + 0.01,
        mh - 0.11,
        wallH,
        roofH,
        z,
        season === 'Winter' ? '#e2e8f0' : '#9a3412',
        '#451a03',
        '#fef3c7',
        '#d4b483',
        {
          yBaseOff: yGround + 2.4 * z,
          floors: Math.min(3, 1 + level),
          litWin: true,
          nightFactor: Math.max(tavernNight, 0.55),
          seed: seed + 19,
          awningCol: '#b45309',
          season,
          shadow: false,
        }
      );
      drawTudorTimberOnPrism(ctx, proj, 0.09, mainV1 - 0.02, wingDepthU + 0.01, mh - 0.11, yGround + 2.4 * z, wallH, z);

      // Octagonal/cylindrical inn stair turret at the inner courtyard elbow!
      const [turX, turY] = proj(wingDepthU + 0.03, mainV1 + 0.03, -yGround);
      const turH = wallH + 6.5 * z;
      drawIsoCylinder(
        ctx,
        turX,
        turY,
        Math.max(1.2, 3.2 * z),
        Math.max(0.8, 1.6 * z),
        turH,
        '#0f766e',
        '#fef3c7',
        '#c8a675'
      );
      drawIsoDome(
        ctx,
        turX,
        turY - turH - 1.6 * z,
        Math.max(4, 6.8 * z),
        Math.max(2, 3.4 * z),
        0,
        Math.max(2, 3.1 * z),
        '#14b8a6',
        '#115e59',
        '#facc15',
        season === 'Winter'
      );
    }

    // 3. Festive Beer Garden in the foreground courtyard ([wingDepthU..mw] x [mainV1..mh])!
    const bgU0 = mh >= 2 ? wingDepthU + 0.14 : 0.16;
    const bgV0 = mainV1 + 0.12;
    const bgU1 = mw - 0.12;
    const bgV1 = mh - 0.12;

    // Stacked wooden ale casks by cellar door
    drawCratesAndBarrels(ctx, proj, bgU0 + 0.1, bgV0 + 0.08, z, seed + 2, false);
    if (mw >= 3) {
      drawCratesAndBarrels(ctx, proj, bgU0 + 0.36, bgV0 + 0.08, z, seed + 8, false);
    }

    // Central beer-garden chestnut shade tree on 2x2..4x4
    if (mw >= 2 && mh >= 2) {
      const [tx, ty] = proj((bgU0 + bgU1) * 0.52, (bgV0 + bgV1) * 0.48, -yGround);
      drawMiniTree(ctx, tx, ty, mw >= 3 ? 3.8 : 3.0, z, season, seed + 3);
    }

    // Multiple festive umbrella tables sorted back-to-front
    const colsT = Math.max(1, Math.round((bgU1 - bgU0) * 1.5));
    const rowsT = Math.max(1, Math.round((bgV1 - bgV0) * 1.5));
    const umbCols = ['#dc2626', '#15803d', '#1d4ed8', '#d97706'];
    for (let s = 0; s < colsT + rowsT - 1; s++) {
      for (let ic = 0; ic < colsT; ic++) {
        const ir = s - ic;
        if (ir < 0 || ir >= rowsT) continue;
        const tu = bgU0 + ((bgU1 - bgU0) * (ic + 0.5)) / colsT;
        const tv = bgV0 + ((bgV1 - bgV0) * (ir + 0.55)) / rowsT;
        // Avoid overlapping central shade tree
        if (
          mw >= 2 &&
          mh >= 2 &&
          Math.hypot(tu - (bgU0 + bgU1) * 0.52, tv - (bgV0 + bgV1) * 0.48) < 0.24
        ) {
          continue;
        }
        drawParasolTable(
          ctx,
          proj,
          tu,
          tv,
          yGround,
          z,
          umbCols[mod(seed + ic + ir * 2, umbCols.length)],
          '#fef3c7',
          nightFactor
        );
      }
    }

    // Criss-crossing glowing string-light lanterns across the Biergarten!
    drawStringLights(ctx, proj, bgU0, bgV0, bgU1, bgV1, 7.6 * z, z, Math.max(nightFactor, 0.35), timeSec);
    drawStringLights(ctx, proj, bgU1, bgV0, bgU0, bgV1, 7.6 * z, z, Math.max(nightFactor, 0.35), timeSec + 1.1);
    return;
  }

  if (style === 1) {
    // ------------------------------------------------------------------------
    // Variant 1: Parisian Corner Brasserie & Boutique Hotel
    // ------------------------------------------------------------------------
    drawLotPaving(ac, 'limestone');

    const cafeBand = mw === 1 && mh === 1 ? 0.22 : 0.28;
    const u0 = 0.1;
    const v0 = 0.1;
    const u1 = mw - cafeBand;
    const v1 = mh - cafeBand;
    const floors = Math.min(5, 2 + level + (mw >= 3 ? 1 : 0));
    const wallH = (10.5 + floors * 3.1) * z;
    const mansardH = (4.2 + level * 0.65) * z;
    const bistroLit = litWin || nightFactor > 0.15;

    // On 3x3..4x4, compose a grand Haussmann U-wing Boutique Hotel around a front garden court;
    // on 1x1..2x2, compose a classic corner Haussmann block with chamfered corner turret!
    const prismOpts: LotPrismOpts = {
      yBaseOff: yGround,
      floors,
      winDensity: 3.5,
      litWin: bistroLit,
      nightFactor,
      seed,
      dayGlassL: '#475569',
      dayGlassR: '#1e293b',
      spandrelCol: 'rgba(148, 163, 184, 0.48)',
      trimCol: '#e2e8f0',
      arches: true,
      archFill: bistroLit ? '#fde68a' : '#334155',
      awningCol: '#9f1239', // Signature Parisian burgundy awnings!
      quoins: true,
      balconies: true,
    };

    if (mw >= 3 && mh >= 3) {
      // Back grand hotel wing
      drawIsoLotPrism(ctx, proj, u0, v0, u1, v0 + 1.15, wallH + 3 * z, z, '#cbd5e1', '#fef9ef', '#c8c2b6', prismOpts);
      drawMansardRoof(ctx, proj, u0, v0, u1, v0 + 1.15, yGround + wallH + 3 * z, mansardH + 0.8 * z, z, {
        slateLight: '#334155',
        slateDark: '#1e293b',
        deckCol: '#94a3b8',
        trimCol: '#e2e8f0',
        dormerWall: '#fef9ef',
        litWin: bistroLit,
        season,
      });

      // West & East flanking hotel wings
      drawIsoLotPrism(ctx, proj, u0, v0 + 1.15, u0 + 1.05, v1, wallH, z, '#cbd5e1', '#fef9ef', '#c8c2b6', {
        ...prismOpts,
        seed: seed + 11,
      });
      drawMansardRoof(ctx, proj, u0, v0 + 1.15, u0 + 1.05, v1, yGround + wallH, mansardH, z, {
        slateLight: '#334155',
        slateDark: '#1e293b',
        deckCol: '#94a3b8',
        trimCol: '#e2e8f0',
        dormerWall: '#fef9ef',
        litWin: bistroLit,
        season,
      });

      drawIsoLotPrism(ctx, proj, u1 - 1.05, v0 + 1.15, u1, v1, wallH, z, '#cbd5e1', '#fef9ef', '#c8c2b6', {
        ...prismOpts,
        seed: seed + 23,
      });
      drawMansardRoof(ctx, proj, u1 - 1.05, v0 + 1.15, u1, v1, yGround + wallH, mansardH, z, {
        slateLight: '#334155',
        slateDark: '#1e293b',
        deckCol: '#94a3b8',
        trimCol: '#e2e8f0',
        dormerWall: '#fef9ef',
        litWin: bistroLit,
        season,
      });

      // Courtyard fountain in the Boutique Hotel forecourt
      const [fx, fy] = proj((u0 + u1) * 0.5, (v0 + 1.15 + v1) * 0.54, -yGround);
      drawFountain(ctx, fx, fy, z, timeSec, nightFactor);
    } else {
      drawIsoLotPrism(ctx, proj, u0, v0, u1, v1, wallH, z, '#cbd5e1', '#fef9ef', '#c8c2b6', prismOpts);
      drawMansardRoof(ctx, proj, u0, v0, u1, v1, yGround + wallH, mansardH, z, {
        slateLight: '#334155',
        slateDark: '#1e293b',
        deckCol: '#94a3b8',
        trimCol: '#e2e8f0',
        dormerWall: '#fef9ef',
        litWin: bistroLit,
        season,
      });
    }

    // Parisian zinc-domed corner rotunda turret at the prominent street corner (u1, v1)!
    if (mw * mh >= 2 || level >= 2) {
      const [cx0, cy0] = proj(u1, v1, -yGround);
      drawCornerTurret(
        ctx,
        cx0,
        cy0 - ac.tileH,
        ac.tileH,
        wallH + mansardH * 0.35,
        z,
        '#fef9ef',
        '#c8c2b6',
        '#475569',
        '#1e293b',
        bistroLit,
        season === 'Winter'
      );
    }
    if (era >= 3) {
      const [bx, by] = proj((u0 + u1) * 0.5, (v0 + v1) * 0.5, -yGround);
      drawBuildingTechAndSignage(ctx, bx, by, ac.tileW * (u1 - u0), ac.tileH * (v1 - v0), wallH, z, era, nightFactor, timeSec, {
        neonSign: true,
        seed,
      });
    }

    // Sidewalk café parasols along both street terraces!
    const swTables = Math.max(1, Math.round(mw * 1.4));
    for (let i = 0; i < swTables; i++) {
      const tu = 0.2 + ((mw - 0.42) * (i + 0.45)) / swTables;
      drawParasolTable(
        ctx,
        proj,
        tu,
        mh - cafeBand * 0.45,
        yGround,
        z,
        i % 2 === 0 ? '#9f1239' : '#fef3c7',
        '#facc15',
        nightFactor
      );
    }
    if (mh >= 2) {
      const seTables = Math.max(1, Math.round((mh - 0.5) * 1.3));
      for (let j = 0; j < seTables; j++) {
        const tv = 0.24 + ((mh - 0.65) * (j + 0.45)) / seTables;
        drawParasolTable(
          ctx,
          proj,
          mw - cafeBand * 0.45,
          tv,
          yGround,
          z,
          j % 2 === 0 ? '#fef3c7' : '#9f1239',
          '#9f1239',
          nightFactor
        );
      }
    }
    return;
  }

  // --------------------------------------------------------------------------
  // Variant 2 (era >= 3): Art-Deco Jazz Lounge / Grand Plaza Hotel
  // --------------------------------------------------------------------------
  drawLotPaving(ac, 'travertine');

  const decoLit = litWin || nightFactor > 0.14;
  const podU0 = 0.1;
  const podV0 = 0.1;
  const podU1 = mw - 0.16;
  const podV1 = mh - 0.22;
  const podH = (7.8 + level * 1.4) * z;

  // 1. Cream & Coral Art-Deco Podium Base with Brushed-Gold Trim
  drawIsoLotPrism(ctx, proj, podU0, podV0, podU1, podV1, podH, z, '#fde68a', '#fff7ed', '#e7d5c5', {
    yBaseOff: yGround,
    floors: 2,
    winDensity: 3.4,
    litWin: decoLit,
    nightFactor,
    seed,
    dayGlassL: '#2dd4bf',
    dayGlassR: '#0f766e',
    spandrelCol: '#fb7185',
    trimCol: '#facc15',
    parapetDeckCol: '#fef3c7',
  });

  // 2. Stepped Coral / Cream / Gold Tower Setbacks!
  const midInsU = Math.min(0.32, (podU1 - podU0) * 0.18);
  const midInsV = Math.min(0.36, (podV1 - podV0) * 0.22);
  const midFloors = 2 + level + Math.floor(Math.min(mw, mh) * 1.2);
  const midH = (8.5 + midFloors * 3.1) * z;

  drawIsoLotPrism(
    ctx,
    proj,
    podU0 + midInsU * 0.5,
    podV0 + midInsV * 0.4,
    podU1 - midInsU,
    podV1 - midInsV,
    midH,
    z,
    '#fef3c7',
    '#fda4af', // Warm Art-Deco coral sunlit wall
    '#be123c', // Rich crimson-coral shaded wall
    {
      yBaseOff: yGround + podH,
      floors: midFloors,
      winDensity: 3.6,
      litWin: decoLit,
      nightFactor,
      seed: seed + 13,
      dayGlassL: '#99f6e4',
      dayGlassR: '#0d9488',
      spandrelCol: '#fef3c7',
      trimCol: '#facc15',
      parapetDeckCol: '#0f766e',
      shadow: false,
    }
  );

  // Upper Gold-Crowned Penthouse Tower Setback
  const topU0 = podU0 + midInsU * 1.05;
  const topV0 = podV0 + midInsV * 0.85;
  const topU1 = Math.max(topU0 + 0.28, podU1 - midInsU * 1.75);
  const topV1 = Math.max(topV0 + 0.28, podV1 - midInsV * 1.75);
  const topH = (6.2 + level * 2.4 + Math.min(mw, mh) * 2.0) * z;

  drawIsoLotPrism(ctx, proj, topU0, topV0, topU1, topV1, topH, z, '#facc15', '#fffbeb', '#d6c7b2', {
    yBaseOff: yGround + podH + midH,
    floors: Math.max(2, level + 1),
    winDensity: 3.2,
    litWin: decoLit,
    nightFactor,
    seed: seed + 29,
    dayGlassL: '#5eead4',
    dayGlassR: '#115e59',
    trimCol: '#eab308',
    season,
    shadow: false,
  });

  // Stepped gold Art-Deco ziggurat finial
  const [finX, finY] = proj((topU0 + topU1) * 0.5, (topV0 + topV1) * 0.5, -(yGround + podH + midH + topH));
  ctx.strokeStyle = '#facc15';
  ctx.lineWidth = Math.max(1.0, 1.3 * z);
  ctx.beginPath();
  ctx.moveTo(finX, finY);
  ctx.lineTo(finX, finY - 6.5 * z);
  ctx.stroke();
  ctx.fillStyle = nightFactor > 0.2 ? '#fef08a' : '#f43f5e';
  ctx.beginPath();
  ctx.arc(finX, finY - 7.0 * z, Math.max(0.4, 1.35 * z), 0, Math.PI * 2);
  ctx.fill();

  // 3. Rooftop Terrace Lounge on the Podium / Mid Setback Deck!
  const deckY = yGround + podH;
  // Illuminated turquoise rooftop lounge pool on 2x2..4x4 (or skylight bar on 1x1)
  if (mw >= 2 && mh >= 2) {
    const pu0 = podU1 - midInsU + 0.04;
    const pu1 = podU1 - 0.05;
    const pv0 = podV0 + 0.14;
    const pv1 = podV1 - midInsV - 0.06;
    if (pu1 > pu0 + 0.08 && pv1 > pv0 + 0.12) {
      fillQuad(
        ctx,
        proj(pu0, pv0, -deckY),
        proj(pu1, pv0, -deckY),
        proj(pu1, pv1, -deckY),
        proj(pu0, pv1, -deckY),
        nightFactor > 0.2 ? '#67e8f9' : '#06b6d4',
        '#f8fafc',
        0.7 * z
      );
    }
    drawParasolTable(ctx, proj, podU0 + 0.35, podV1 - midInsV * 0.5, deckY, z, '#f43f5e', '#fef3c7', nightFactor);
    if (mw >= 3) {
      drawParasolTable(ctx, proj, podU0 + 0.95, podV1 - midInsV * 0.5, deckY, z, '#14b8a6', '#fef3c7', nightFactor);
    }
  } else {
    drawParasolTable(
      ctx,
      proj,
      (podU0 + podU1) * 0.5,
      podV1 - midInsV * 0.45,
      deckY,
      z,
      '#f43f5e',
      '#facc15',
      nightFactor
    );
  }

  // 4. Projecting Porte-Cochère Entrance Canopy + Red Carpet Drop-Off!
  const pcMidU = (podU0 + podU1) * 0.52;
  const pcHalf = Math.min(0.32, (podU1 - podU0) * 0.28);
  const pcOutV = Math.min(mh - 0.03, podV1 + 0.18);
  // Red-carpet arrival mat
  fillQuad(
    ctx,
    proj(pcMidU - pcHalf * 0.7, podV1, -yGround),
    proj(pcMidU + pcHalf * 0.7, podV1, -yGround),
    proj(pcMidU + pcHalf * 0.7, pcOutV, -yGround),
    proj(pcMidU - pcHalf * 0.7, pcOutV, -yGround),
    '#be123c',
    '#facc15',
    0.55 * z
  );
  // Brushed-gold porte-cochère support columns
  const pcH = 4.2 * z;
  ctx.strokeStyle = '#eab308';
  ctx.lineWidth = Math.max(0.75, 1.0 * z);
  ctx.beginPath();
  for (const cu of [pcMidU - pcHalf + 0.03, pcMidU + pcHalf - 0.03]) {
    const pBot = proj(cu, pcOutV - 0.02, -yGround);
    const pTop = proj(cu, pcOutV - 0.02, -(yGround + pcH));
    ctx.moveTo(pBot[0], pBot[1]);
    ctx.lineTo(pTop[0], pTop[1]);
  }
  ctx.stroke();
  // Cantilevered coral & gold marquee slab
  drawIsoLotPrism(
    ctx,
    proj,
    pcMidU - pcHalf,
    podV1 - 0.02,
    pcMidU + pcHalf,
    pcOutV,
    1.35 * z,
    z,
    '#facc15',
    '#be123c',
    '#881337',
    { yBaseOff: yGround + pcH, shadow: false, trimCol: '#fef08a' }
  );

  // 5. Vertical Neon Blade Sign on the front corner!
  if (z >= 0.48) {
    const bladeTop = -(yGround + podH + midH * 0.85);
    const bladeBot = -(yGround + podH * 0.55);
    const [bx0, by0] = proj(podU1 - midInsU, podV1 - midInsV, bladeTop);
    const [, by1] = proj(podU1 - midInsU, podV1 - midInsV, bladeBot);
    const bladeH = Math.max(4 * z, by1 - by0);
    const neonCol = mod(seed, 2) === 0 ? '#f43f5e' : '#22d3ee';
    const pulse = 0.82 + 0.18 * Math.sin(timeSec * 3.8 + seed);

    if (nightFactor > 0.15) {
      ctx.fillStyle = mod(seed, 2) === 0 ? 'rgba(244, 63, 94, 0.34)' : 'rgba(34, 211, 238, 0.34)';
      ctx.beginPath();
      ctx.ellipse(
        bx0 + 1.8 * z,
        by0 + bladeH * 0.5,
        Math.max(0.4, 3.8 * z),
        Math.max(0.4, bladeH * 0.65),
        0,
        0,
        Math.PI * 2
      );
      ctx.fill();
    }

    ctx.save();
    ctx.globalAlpha = nightFactor > 0.15 ? pulse : 0.9;
    ctx.fillStyle = '#0f172a';
    ctx.fillRect(bx0 + 0.6 * z, by0, 2.5 * z, bladeH);
    ctx.strokeStyle = neonCol;
    ctx.lineWidth = Math.max(0.7, 0.95 * z);
    ctx.strokeRect(bx0 + 0.6 * z, by0, 2.5 * z, bladeH);
    ctx.fillStyle = '#fef08a';
    const dots = Math.max(3, Math.floor(bladeH / (2.2 * z)));
    for (let d = 0; d < dots; d++) {
      ctx.beginPath();
      ctx.arc(
        bx0 + 1.85 * z,
        by0 + ((d + 0.55) / dots) * bladeH,
        Math.max(0.4, 0.55 * z),
        0,
        Math.PI * 2
      );
      ctx.fill();
    }
    ctx.restore();
  }

  if (mw * mh >= 2) {
    drawMultiTileLotMicroProps(ctx, proj, mw, mh, z, 'tavern', nightFactor, seed, facing, {
      season,
      timeSec,
      festivalActive: ac.festivalActive,
      deityAspect: ac.deityAspect,
    });
  }
}

// ============================================================================
// 3. BANK ('bank')
// ============================================================================

function renderBank(ac: ArchLotContext): void {
  const { ctx, proj, mw, mh, z, era, level, season, nightFactor, timeSec, litWin, archStyle, seed, facing } = ac;
  const raw = mod(archStyle, 3);
  const style = raw === 2 && era < 4 ? mod(seed, 2) : raw;
  const yGround = 1.15 * z;

  if (style === 0) {
    // ------------------------------------------------------------------------
    // Variant 0: Classical Marble Temple Exchange
    // ------------------------------------------------------------------------
    drawLotPaving(ac, 'limestone');

    const pad = mw === 1 && mh === 1 ? 0.08 : 0.12;
    const step1H = 1.6 * z;
    const step2H = 1.6 * z;
    const plinthH = step1H + step2H;

    // Raised Stepped Carrara Marble Stylobate Plinth
    drawIsoLotPrism(ctx, proj, pad, pad, mw - pad, mh - pad, step1H, z, '#f8fafc', '#f1f5f9', '#cbd5e1', {
      yBaseOff: yGround,
      shadow: true,
    });
    drawIsoLotPrism(
      ctx,
      proj,
      pad + 0.05,
      pad + 0.05,
      mw - pad - 0.05,
      mh - pad - 0.05,
      step2H,
      z,
      '#ffffff',
      '#f8fafc',
      '#cbd5e1',
      { yBaseOff: yGround + step1H, shadow: false }
    );

    const frontSW = facing.sw || !facing.se;
    const cellaU0 = pad + 0.11;
    const cellaV0 = pad + 0.11;
    const cellaU1 = mw - pad - (frontSW ? 0.11 : 0.24);
    const cellaV1 = mh - pad - (frontSW ? 0.24 : 0.11);
    const cellaH = (11.5 + level * 2.5 + Math.min(mw, mh) * 2.2) * z;

    // Marble Temple Sanctuary Cella (with bronze-grilled windows)
    drawIsoLotPrism(ctx, proj, cellaU0, cellaV0, cellaU1, cellaV1, cellaH, z, '#f1f5f9', '#f8fafc', '#cbd5e1', {
      yBaseOff: yGround + plinthH,
      floors: Math.min(3, 1 + level),
      winDensity: 2.6,
      litWin,
      nightFactor,
      seed,
      dayGlassL: '#334155',
      dayGlassR: '#0f172a',
      arches: true,
      archFill: litWin ? '#fde68a' : '#1e293b',
      trimCol: '#e2e8f0',
      parapetDeckCol: '#e2e8f0',
      shadow: false,
    });

    // Octagonal Marble Drum + Patinated Emerald Copper Dome!
    const cu = (cellaU0 + cellaU1) * 0.5;
    const cv = (cellaV0 + cellaV1) * 0.5;
    const drumR = Math.min(cellaU1 - cellaU0, cellaV1 - cellaV0) * 0.28;
    const drumH = (2.8 + level * 0.6) * z;
    drawIsoLotPrism(
      ctx,
      proj,
      cu - drumR,
      cv - drumR,
      cu + drumR,
      cv + drumR,
      drumH,
      z,
      '#f8fafc',
      '#f1f5f9',
      '#94a3b8',
      { yBaseOff: yGround + plinthH + cellaH, shadow: false }
    );

    const domeSpan = Math.max(8 * z, Math.min(mw, mh) * 14.5 * z);
    drawDomeAtLot(
      ctx,
      proj,
      cu,
      cv,
      yGround + plinthH + cellaH + drumH,
      domeSpan,
      domeSpan * 0.44,
      season === 'Winter' ? '#6ee7b7' : '#10b981', // Sunlit patinated emerald copper
      '#065f46', // Deep verdigris shade
      '#facc15', // Gleaming gold orb finial
      season === 'Winter'
    );

    // Front Portico with Fluted White Corinthian Columns + Triangular Pediment & Gold Emblem!
    const colCount = Math.min(8, Math.max(4, Math.round((frontSW ? mw : mh) * 2 + 2)));
    const colH = cellaH * 0.88;
    const entH = cellaH * 0.14;
    const pedH = (4.2 + Math.min(mw, mh) * 1.4) * z;

    if (frontSW) {
      const portV = mh - pad - 0.08;
      for (let i = 0; i < colCount; i++) {
        const uCol = cellaU0 + 0.04 + ((cellaU1 - cellaU0 - 0.08) * i) / (colCount - 1);
        const [cx0, cy0] = proj(uCol, portV, -(yGround + plinthH));
        drawIsoCylinder(
          ctx,
          cx0,
          cy0,
          Math.max(0.9, 1.35 * z),
          Math.max(0.5, 0.68 * z),
          colH,
          '#ffffff',
          '#ffffff',
          '#cbd5e1'
        );
        // Corinthian capital in warm gold-ivory
        ctx.fillStyle = '#fef08a';
        ctx.fillRect(cx0 - 1.65 * z, cy0 - colH - 0.9 * z, 3.3 * z, 1.1 * z);
      }

      // Entablature frieze
      drawIsoLotPrism(
        ctx,
        proj,
        cellaU0 - 0.02,
        cellaV1,
        cellaU1 + 0.02,
        portV + 0.04,
        entH,
        z,
        '#f8fafc',
        '#ffffff',
        '#cbd5e1',
        { yBaseOff: yGround + plinthH + colH, shadow: false, trimCol: '#eab308' }
      );

      // Triangular Marble Pediment + Gold Emblem!
      const yPedBase = -(yGround + plinthH + colH + entH);
      const yPedPeak = yPedBase - pedH;
      const uMid = (cellaU0 + cellaU1) * 0.5;
      // Roof behind pediment
      fillQuad(
        ctx,
        proj(uMid, cellaV1, yPedPeak),
        proj(cellaU1 + 0.02, cellaV1, yPedBase),
        proj(cellaU1 + 0.02, portV + 0.04, yPedBase),
        proj(uMid, portV + 0.04, yPedPeak),
        '#94a3b8'
      );
      // Pediment front face
      const pL = proj(cellaU0 - 0.03, portV + 0.05, yPedBase);
      const pR = proj(cellaU1 + 0.03, portV + 0.05, yPedBase);
      const pT = proj(uMid, portV + 0.05, yPedPeak);
      ctx.beginPath();
      ctx.moveTo(pL[0], pL[1]);
      ctx.lineTo(pT[0], pT[1]);
      ctx.lineTo(pR[0], pR[1]);
      ctx.closePath();
      ctx.fillStyle = '#f8fafc';
      ctx.fill();
      ctx.strokeStyle = '#94a3b8';
      ctx.lineWidth = Math.max(0.8, 1.0 * z);
      ctx.stroke();

      // Recessed tympanum + gleaming gold emblem
      const [emX, emY] = proj(uMid, portV + 0.06, yPedBase - pedH * 0.42);
      ctx.fillStyle = '#facc15';
      ctx.beginPath();
      ctx.arc(emX, emY, Math.max(0.4, (1.5 + Math.min(mw, mh) * 0.4) * z), 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#b45309';
      ctx.lineWidth = Math.max(0.5, 0.65 * z);
      ctx.stroke();
    } else {
      const portU = mw - pad - 0.08;
      for (let i = 0; i < colCount; i++) {
        const vCol = cellaV0 + 0.04 + ((cellaV1 - cellaV0 - 0.08) * i) / (colCount - 1);
        const [cx0, cy0] = proj(portU, vCol, -(yGround + plinthH));
        drawIsoCylinder(
          ctx,
          cx0,
          cy0,
          Math.max(0.9, 1.35 * z),
          Math.max(0.5, 0.68 * z),
          colH,
          '#ffffff',
          '#f8fafc',
          '#94a3b8'
        );
        ctx.fillStyle = '#eab308';
        ctx.fillRect(cx0 - 1.65 * z, cy0 - colH - 0.9 * z, 3.3 * z, 1.1 * z);
      }

      drawIsoLotPrism(
        ctx,
        proj,
        cellaU1,
        cellaV0 - 0.02,
        portU + 0.04,
        cellaV1 + 0.02,
        entH,
        z,
        '#f8fafc',
        '#f1f5f9',
        '#94a3b8',
        { yBaseOff: yGround + plinthH + colH, shadow: false, trimCol: '#eab308' }
      );

      const yPedBase = -(yGround + plinthH + colH + entH);
      const yPedPeak = yPedBase - pedH;
      const vMid = (cellaV0 + cellaV1) * 0.5;
      const pL = proj(portU + 0.05, cellaV1 + 0.03, yPedBase);
      const pR = proj(portU + 0.05, cellaV0 - 0.03, yPedBase);
      const pT = proj(portU + 0.05, vMid, yPedPeak);
      ctx.beginPath();
      ctx.moveTo(pL[0], pL[1]);
      ctx.lineTo(pT[0], pT[1]);
      ctx.lineTo(pR[0], pR[1]);
      ctx.closePath();
      ctx.fillStyle = '#e2e8f0';
      ctx.fill();
      ctx.strokeStyle = '#64748b';
      ctx.lineWidth = Math.max(0.8, 1.0 * z);
      ctx.stroke();

      const [emX, emY] = proj(portU + 0.06, vMid, yPedBase - pedH * 0.42);
      ctx.fillStyle = '#facc15';
      ctx.beginPath();
      ctx.arc(emX, emY, Math.max(0.4, (1.5 + Math.min(mw, mh) * 0.4) * z), 0, Math.PI * 2);
      ctx.fill();
    }
    return;
  }

  if (style === 1) {
    // ------------------------------------------------------------------------
    // Variant 1: Beaux-Arts Rusticated Limestone Counting House
    // ------------------------------------------------------------------------
    drawLotPaving(ac, 'limestone');

    const pad = mw === 1 && mh === 1 ? 0.1 : 0.14;
    const u0 = pad;
    const v0 = pad;
    const u1 = mw - pad;
    const v1 = mh - pad;
    const baseGraniteH = 2.8 * z;
    const floors = Math.min(4, 2 + level);
    const bodyH = (10.5 + floors * 3.0 + Math.min(mw, mh) * 1.5) * z;

    // Heavy Granite Base Plinth
    drawIsoLotPrism(ctx, proj, u0 - 0.02, v0 - 0.02, u1 + 0.02, v1 + 0.02, baseGraniteH, z, '#64748b', '#64748b', '#334155', {
      yBaseOff: yGround,
    });

    // Rusticated Buff Limestone Main Block with Heavy Quoins & Arched Ground Windows
    drawIsoLotPrism(ctx, proj, u0, v0, u1, v1, bodyH, z, '#d6cfc2', '#f3ead8', '#b8ab96', {
      yBaseOff: yGround + baseGraniteH,
      floors,
      winDensity: 2.8,
      litWin,
      nightFactor,
      seed,
      dayGlassL: '#334155',
      dayGlassR: '#0f172a',
      spandrelCol: 'rgba(120, 113, 108, 0.45)',
      trimCol: '#f8fafc',
      arches: true,
      archFill: litWin ? '#fde68a' : '#1e293b',
      quoins: true,
      parapetDeckCol: '#94a3b8',
      shadow: false,
      season,
    });

    // Wrought-iron security grilles across the arched ground-floor vault windows!
    if (z >= 0.52) {
      const aH = Math.min(bodyH * 0.25, 4.8 * z);
      const yG0 = -(yGround + baseGraniteH + 0.4 * z);
      const yG1 = -(yGround + baseGraniteH + aH * 0.92);
      ctx.strokeStyle = '#0f172a';
      ctx.lineWidth = Math.max(0.5, 0.65 * z);
      ctx.beginPath();
      const colsU = Math.max(1, Math.round((u1 - u0) * 2.5));
      for (let c = 0; c < colsU; c++) {
        const um = u0 + ((u1 - u0) * (c + 0.5)) / colsU;
        for (const off of [-0.05, 0, 0.05]) {
          const p0 = proj(um + off, v1 + 0.004, yG0);
          const p1 = proj(um + off, v1 + 0.004, yG1);
          ctx.moveTo(p0[0], p0[1]);
          ctx.lineTo(p1[0], p1[1]);
        }
      }
      const colsV = Math.max(1, Math.round((v1 - v0) * 2.5));
      for (let c = 0; c < colsV; c++) {
        const vm = v0 + ((v1 - v0) * (c + 0.5)) / colsV;
        for (const off of [-0.05, 0, 0.05]) {
          const p0 = proj(u1 + 0.004, vm + off, yG0);
          const p1 = proj(u1 + 0.004, vm + off, yG1);
          ctx.moveTo(p0[0], p0[1]);
          ctx.lineTo(p1[0], p1[1]);
        }
      }
      ctx.stroke();
    }

    // Domed Limestone & Bronze Rotunda on 2x2..4x4 (and Beaux-Arts Mansard Vault Crown on 1x1/elongated)
    if (mw >= 2 && mh >= 2) {
      const cu = (u0 + u1) * 0.5;
      const cv = (v0 + v1) * 0.5;
      const rotRx = Math.min(mw, mh) * 5.6 * z;
      const rotRy = rotRx * 0.5;
      const rotH = (5.5 + level * 1.4) * z;
      const [rx, ry] = proj(cu, cv, -(yGround + baseGraniteH + bodyH));
      drawIsoCylinder(ctx, rx, ry, rotRx, rotRy, rotH, '#e2e8f0', '#f3ead8', '#a89b85');
      drawDomeAtLot(
        ctx,
        proj,
        cu,
        cv,
        yGround + baseGraniteH + bodyH + rotH,
        rotRx * 2.08,
        rotRx * 0.94,
        '#0f766e',
        '#134e4a',
        '#facc15',
        season === 'Winter'
      );
    } else {
      drawMansardRoof(ctx, proj, u0, v0, u1, v1, yGround + baseGraniteH + bodyH, 4.2 * z, z, {
        slateLight: '#475569',
        slateDark: '#1e293b',
        deckCol: '#94a3b8',
        trimCol: '#facc15',
        dormerWall: '#f3ead8',
        litWin,
        season,
      });
    }

    // Ornate Gilded Corner Clock jutting at the front corner (u1, v1)!
    if (z >= 0.48) {
      const [ckX, ckY] = proj(u1, v1, -(yGround + baseGraniteH + bodyH * 0.62));
      strokeLine(ctx, [ckX, ckY], [ckX, ckY + 2.4 * z], '#ca8a04', 0.9 * z);
      ctx.fillStyle = '#facc15';
      ctx.beginPath();
      ctx.arc(ckX, ckY, Math.max(0.4, 2.2 * z), 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = nightFactor > 0.2 ? '#fef9c3' : '#ffffff';
      ctx.beginPath();
      ctx.arc(ckX, ckY, Math.max(0.4, 1.45 * z), 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#0f172a';
      ctx.lineWidth = Math.max(0.45, 0.6 * z);
      ctx.beginPath();
      ctx.moveTo(ckX, ckY);
      ctx.lineTo(ckX, ckY - 0.95 * z);
      ctx.moveTo(ckX, ckY);
      ctx.lineTo(ckX + 0.8 * z, ckY + 0.15 * z);
      ctx.stroke();
    }
    return;
  }

  // --------------------------------------------------------------------------
  // Variant 2 (era >= 4): Modernist Obsidian & Brushed-Gold Financial HQ
  // --------------------------------------------------------------------------
  drawLotPaving(ac, 'travertine');

  const plazaFront = mw === 1 && mh === 1 ? 0.24 : 0.36;
  const u0 = 0.12;
  const v0 = 0.12;
  const u1 = mw - (mw >= 2 ? 0.22 : 0.12);
  const v1 = mh - plazaFront;
  const colH = (5.4 + level * 0.8) * z;
  const tickerH = 2.4 * z;
  const towerFloors = 4 + level * 2 + Math.round(Math.min(mw, mh) * 2.5);
  const towerH = (18 + towerFloors * 3.1) * z;

  // 1. Travertine & Brushed-Gold Colonnade Lobby Base
  // Warm glowing glass lobby core recessed behind perimeter travertine/gold columns
  drawIsoLotPrism(
    ctx,
    proj,
    u0 + 0.08,
    v0 + 0.08,
    u1 - 0.08,
    v1 - 0.08,
    colH,
    z,
    '#292524',
    litWin || nightFactor > 0.15 ? '#fde68a' : '#7dd3fc',
    litWin || nightFactor > 0.15 ? '#f59e0b' : '#0369a1',
    { yBaseOff: yGround, shadow: true }
  );

  // Perimeter travertine & brushed-gold colonnade piers
  const colsSW = Math.max(3, Math.round((u1 - u0) * 3.2));
  ctx.strokeStyle = '#f5efe6';
  ctx.lineWidth = Math.max(1.1, 1.45 * z);
  ctx.beginPath();
  for (let i = 0; i <= colsSW; i++) {
    const u = u0 + ((u1 - u0) * i) / colsSW;
    const p0 = proj(u, v1, -yGround);
    const p1 = proj(u, v1, -(yGround + colH));
    ctx.moveTo(p0[0], p0[1]);
    ctx.lineTo(p1[0], p1[1]);
  }
  const colsSE = Math.max(3, Math.round((v1 - v0) * 3.2));
  for (let j = 0; j <= colsSE; j++) {
    const v = v0 + ((v1 - v0) * j) / colsSE;
    const p0 = proj(u1, v, -yGround);
    const p1 = proj(u1, v, -(yGround + colH));
    ctx.moveTo(p0[0], p0[1]);
    ctx.lineTo(p1[0], p1[1]);
  }
  ctx.stroke();

  // 2. Wrap-Around Illuminated Stock Ticker Ribbon!
  drawIsoLotPrism(ctx, proj, u0 - 0.02, v0 - 0.02, u1 + 0.02, v1 + 0.02, tickerH, z, '#292524', '#0c0a09', '#090d16', {
    yBaseOff: yGround + colH,
    shadow: false,
    trimCol: '#eab308',
  });

  if (z >= 0.48) {
    const scroll = fract(timeSec * 0.24 + seed * 0.07);
    const yTick = -(yGround + colH + tickerH * 0.52);
    const ticksU = Math.max(4, Math.round((u1 - u0) * 7));
    for (let i = 0; i < ticksU; i++) {
      const frac = fract((i + scroll) / ticksU);
      const ua = u0 + frac * (u1 - u0) * 0.92;
      const ub = Math.min(u1, ua + 0.08);
      const [px0, py0] = proj(ua, v1 + 0.025, yTick);
      const [px1, py1] = proj(ub, v1 + 0.025, yTick);
      strokeLine(
        ctx,
        [px0, py0],
        [px1, py1],
        i % 3 === 0 ? '#4ade80' : i % 3 === 1 ? '#facc15' : '#fb7185',
        Math.max(0.9, 1.25 * z)
      );
    }
    const ticksV = Math.max(4, Math.round((v1 - v0) * 7));
    for (let j = 0; j < ticksV; j++) {
      const frac = fract((j + scroll) / ticksV);
      const va = v0 + frac * (v1 - v0) * 0.92;
      const vb = Math.min(v1, va + 0.08);
      const [px0, py0] = proj(u1 + 0.025, va, yTick);
      const [px1, py1] = proj(u1 + 0.025, vb, yTick);
      strokeLine(
        ctx,
        [px0, py0],
        [px1, py1],
        j % 3 === 0 ? '#facc15' : j % 3 === 1 ? '#4ade80' : '#fb7185',
        Math.max(0.9, 1.25 * z)
      );
    }
  }

  // 3. Sleek Dark Bronze / Obsidian Curtain-Wall Tower with Brushed-Gold Mullions!
  const tU0 = u0 + 0.06;
  const tV0 = v0 + 0.06;
  const tU1 = u1 - 0.06;
  const tV1 = v1 - 0.06;
  const yTowerBase = yGround + colH + tickerH;

  drawIsoLotPrism(ctx, proj, tU0, tV0, tU1, tV1, towerH, z, '#292524', '#3f3630', '#171412', {
    yBaseOff: yTowerBase,
    floors: towerFloors,
    winDensity: 3.8,
    litWin,
    nightFactor,
    seed: seed + 17,
    dayGlassL: '#57534e',
    dayGlassR: '#1c1917',
    spandrelCol: 'rgba(234, 179, 8, 0.42)',
    trimCol: '#eab308',
    parapetDeckCol: '#1c1917',
    windowPattern: 'office',
    season: mw >= 2 && mh >= 2 ? undefined : season,
    shadow: false,
  });

  // Vertical brushed-gold anodized mullions across both tower faces
  if (z >= 0.5) {
    ctx.strokeStyle = 'rgba(250, 204, 21, 0.62)';
    ctx.lineWidth = Math.max(0.55, 0.72 * z);
    ctx.beginPath();
    const mU = Math.max(3, Math.round((tU1 - tU0) * 4));
    for (let i = 0; i <= mU; i++) {
      const u = tU0 + ((tU1 - tU0) * i) / mU;
      const p0 = proj(u, tV1, -yTowerBase);
      const p1 = proj(u, tV1, -(yTowerBase + towerH));
      ctx.moveTo(p0[0], p0[1]);
      ctx.lineTo(p1[0], p1[1]);
    }
    const mV = Math.max(3, Math.round((tV1 - tV0) * 4));
    for (let j = 0; j <= mV; j++) {
      const v = tV0 + ((tV1 - tV0) * j) / mV;
      const p0 = proj(tU1, v, -yTowerBase);
      const p1 = proj(tU1, v, -(yTowerBase + towerH));
      ctx.moveTo(p0[0], p0[1]);
      ctx.lineTo(p1[0], p1[1]);
    }
    ctx.stroke();
  }

  // Brushed-gold executive crown setback on 2x2..4x4
  if (mw >= 2 && mh >= 2) {
    const crIns = Math.min(0.3, (tU1 - tU0) * 0.22);
    const crH = (7.5 + level * 2.0) * z;
    drawIsoLotPrism(
      ctx,
      proj,
      tU0 + crIns,
      tV0 + crIns,
      tU1 - crIns,
      tV1 - crIns,
      crH,
      z,
      '#ca8a04',
      '#eab308',
      '#854d0e',
      {
        yBaseOff: yTowerBase + towerH,
        floors: 2,
        litWin,
        nightFactor,
        seed: seed + 41,
        dayGlassL: '#fef08a',
        dayGlassR: '#a16207',
        windowPattern: 'checkerboard',
        season,
        shadow: false,
      }
    );
    drawLotRoofPenthouse(
      ctx,
      proj,
      tU0 + crIns,
      tV0 + crIns,
      tU1 - crIns,
      tV1 - crIns,
      yTowerBase + towerH + crH,
      z,
      nightFactor,
      'helipad'
    );
  } else {
    drawLotRoofPenthouse(ctx, proj, tU0, tV0, tU1, tV1, yTowerBase + towerH, z, nightFactor, 'hvac');
  }

  const [bankBx, bankBy] = proj((tU0 + tU1) * 0.5, (tV0 + tV1) * 0.5, -yTowerBase);
  drawBuildingTechAndSignage(ctx, bankBx, bankBy, ac.tileW * (tU1 - tU0), ac.tileH * (tV1 - tV0), towerH, z, era, nightFactor, timeSec, {
    neonSign: true,
    rooftopBillboard: era >= 4 && mw === 1 && mh === 1,
    seed,
  });

  // 4. Forecourt Golden Sculpture on Obsidian Plinth!
  const scU = (u0 + u1) * 0.55;
  const scV = mh - plazaFront * 0.45;
  drawIsoLotPrism(
    ctx,
    proj,
    scU - 0.08,
    scV - 0.08,
    scU + 0.08,
    scV + 0.08,
    1.8 * z,
    z,
    '#1e293b',
    '#334155',
    '#0f172a',
    { yBaseOff: yGround, shadow: false }
  );
  const [sx0, sy0] = proj(scU, scV, -(yGround + 1.8 * z));
  // Faceted golden abstract Mobius/bull-horn ring sculpture
  ctx.strokeStyle = '#facc15';
  ctx.lineWidth = Math.max(1.2, 1.65 * z);
  ctx.beginPath();
  ctx.arc(sx0, sy0 - 2.3 * z, Math.max(0.4, 2.0 * z), 0.2, Math.PI * 1.85);
  ctx.stroke();
  ctx.fillStyle = '#fde047';
  ctx.beginPath();
  ctx.arc(sx0 - 0.7 * z, sy0 - 3.6 * z, Math.max(0.4, 0.85 * z), 0, Math.PI * 2);
  ctx.fill();
}

// ============================================================================
// 4. EMPORIUM ('emporium')
// ============================================================================

function renderEmporium(ac: ArchLotContext): void {
  const { ctx, proj, mw, mh, z, era, level, season, nightFactor, timeSec, litWin, archStyle, seed, facing } = ac;
  const raw = mod(archStyle, 3);
  const style = raw === 2 && era < 4 ? 1 : raw;
  const yGround = 1.15 * z;

  if (style === 0) {
    // ------------------------------------------------------------------------
    // Variant 0: Grand Milanese Cruciform Glass-Vaulted Galleria
    // ------------------------------------------------------------------------
    drawLotPaving(ac, 'travertine');

    const galLit = litWin || nightFactor > 0.16;
    const glassSun = galLit
      ? `rgba(254, 240, 138, ${(0.84 + nightFactor * 0.14).toFixed(2)})`
      : 'rgba(186, 230, 253, 0.88)';
    const glassShade = galLit
      ? `rgba(245, 158, 11, ${(0.76 + nightFactor * 0.18).toFixed(2)})`
      : 'rgba(56, 189, 248, 0.84)';
    const floors = Math.min(4, 2 + level);
    const palH = (12.0 + floors * 2.8 + Math.min(mw, mh) * 1.2) * z;
    const vaultH = (4.2 + Math.min(mw, mh) * 1.35) * z;

    if (mw === 1 && mh === 1) {
      // 1x1: Jewel-box glass-topped luxury arcade with grand triumphal entrance arch!
      drawIsoLotPrism(ctx, proj, 0.08, 0.08, 0.92, 0.92, palH, z, '#e7d8be', '#fef3c7', '#c7b293', {
        yBaseOff: yGround,
        floors,
        winDensity: 3.2,
        litWin: galLit,
        nightFactor,
        seed,
        arches: true,
        archFill: galLit ? '#fde68a' : '#1e293b',
        awningCol: '#b91c1c',
        quoins: true,
        parapetDeckCol: '#cbd5e1',
      });

      const axis: 'u' | 'v' = facing.sw || !facing.se ? 'v' : 'u';
      drawBarrelVault(ctx, proj, 0.24, 0.08, 0.76, 0.92, yGround + palH, vaultH, z, axis, {
        paneSunCol: glassSun,
        paneShadeCol: glassShade,
        ribCol: '#78350f',
        endWallCol: '#fef3c7',
        portalArchCol: galLit ? '#fef08a' : '#bae6fd',
        season,
      });
      drawDomeAtLot(
        ctx,
        proj,
        0.5,
        0.5,
        yGround + palH + vaultH * 0.78,
        8.6 * z,
        3.8 * z,
        galLit ? '#fde047' : '#7dd3fc',
        galLit ? '#d97706' : '#0284c7',
        '#facc15',
        season === 'Winter'
      );
      return;
    }

    if (mw === 1 || mh === 1) {
      // Elongated 2x1 / 1x2 / 3x1 / 1x3 sky-lit barrel-vaulted Galleria arcade!
      const alongU = mw > mh;
      drawIsoLotPrism(ctx, proj, 0.08, 0.08, mw - 0.08, mh - 0.08, palH, z, '#e7d8be', '#fef3c7', '#c7b293', {
        yBaseOff: yGround,
        floors,
        winDensity: 3.3,
        litWin: galLit,
        nightFactor,
        seed,
        arches: true,
        archFill: galLit ? '#fde68a' : '#1e293b',
        awningCol: '#9f1239',
        quoins: true,
        parapetDeckCol: '#cbd5e1',
        season,
      });
      drawBarrelVault(
        ctx,
        proj,
        alongU ? 0.08 : 0.24,
        alongU ? 0.24 : 0.08,
        alongU ? mw - 0.08 : mw - 0.24,
        alongU ? mh - 0.24 : mh - 0.08,
        yGround + palH,
        vaultH,
        z,
        alongU ? 'u' : 'v',
        {
          paneSunCol: glassSun,
          paneShadeCol: glassShade,
          ribCol: '#78350f',
          endWallCol: '#fef3c7',
          portalArchCol: galLit ? '#fef08a' : '#bae6fd',
          season,
        }
      );
      drawDomeAtLot(
        ctx,
        proj,
        mw * 0.5,
        mh * 0.5,
        yGround + palH + vaultH * 0.82,
        10.5 * z,
        4.6 * z,
        galLit ? '#fde047' : '#7dd3fc',
        galLit ? '#d97706' : '#0284c7',
        '#facc15',
        season === 'Winter'
      );
      return;
    }

    // 2x2..4x4: True 9-Patch Cruciform Milanese Galleria!
    const pad = 0.1;
    const armHalfU = clamp(mw * 0.14, 0.24, 0.46);
    const armHalfV = clamp(mh * 0.14, 0.24, 0.46);
    const cu = mw * 0.5;
    const cv = mh * 0.5;

    const uSplits = [pad, cu - armHalfU, cu + armHalfU, mw - pad];
    const vSplits = [pad, cv - armHalfV, cv + armHalfV, mh - pad];

    // Golden mosaic promenade cross visible at the entrances
    fillQuad(
      ctx,
      proj(uSplits[1], pad, -yGround),
      proj(uSplits[2], pad, -yGround),
      proj(uSplits[2], mh - pad, -yGround),
      proj(uSplits[1], mh - pad, -yGround),
      galLit ? '#fef3c7' : '#f5e6ca',
      '#d97706',
      0.5 * z
    );
    fillQuad(
      ctx,
      proj(pad, vSplits[1], -yGround),
      proj(mw - pad, vSplits[1], -yGround),
      proj(mw - pad, vSplits[2], -yGround),
      proj(pad, vSplits[2], -yGround),
      galLit ? '#fef3c7' : '#f5e6ca',
      '#d97706',
      0.5 * z
    );

    const drawPalazzoBlock = (ix: number, iv: number, sOff: number) => {
      drawIsoLotPrism(
        ctx,
        proj,
        uSplits[ix],
        vSplits[iv],
        uSplits[ix + 1],
        vSplits[iv + 1],
        palH,
        z,
        season === 'Winter' ? '#e2e8f0' : '#d6c5a9',
        '#fef3c7',
        '#c7b293',
        {
          yBaseOff: yGround,
          floors,
          winDensity: 3.2,
          litWin: galLit,
          nightFactor,
          seed: seed + sOff,
          arches: true,
          archFill: galLit ? '#fde68a' : '#1e293b',
          awningCol: '#9f1239',
          quoins: true,
          parapetDeckCol: '#94a3b8',
          season,
          shadow: ix === 2 || iv === 2,
        }
      );
    };

    const drawArmPatch = (ix: number, iv: number, axis: 'u' | 'v', isFrontPortal: boolean) => {
      const au0 = uSplits[ix];
      const av0 = vSplits[iv];
      const au1 = uSplits[ix + 1];
      const av1 = vSplits[iv + 1];

      // Triumphal entrance arch bridge at street portals; recessed promenade walls inside
      if (isFrontPortal) {
        // Draw tall stone triumphal portal arch framing the glowing galleria interior!
        drawIsoLotPrism(ctx, proj, au0, av0, au1, av1, palH, z, '#f8fafc', '#fffbeb', '#cbd5e1', {
          yBaseOff: yGround,
          shadow: false,
          trimCol: '#eab308',
        });
        const archH = palH * 0.78;
        if (axis === 'v') {
          // Portal facing SW street (v = av1)
          const p0 = proj(au0 + (au1 - au0) * 0.16, av1 + 0.006, -yGround);
          const p1 = proj(au0 + (au1 - au0) * 0.16, av1 + 0.006, -(yGround + archH * 0.68));
          const pm = proj((au0 + au1) * 0.5, av1 + 0.006, -(yGround + archH * 1.12));
          const p2 = proj(au1 - (au1 - au0) * 0.16, av1 + 0.006, -(yGround + archH * 0.68));
          const p3 = proj(au1 - (au1 - au0) * 0.16, av1 + 0.006, -yGround);
          ctx.beginPath();
          ctx.moveTo(p0[0], p0[1]);
          ctx.lineTo(p1[0], p1[1]);
          ctx.quadraticCurveTo(pm[0], pm[1], p2[0], p2[1]);
          ctx.lineTo(p3[0], p3[1]);
          ctx.closePath();
          ctx.fillStyle = galLit ? '#fde68a' : '#1e293b';
          ctx.fill();
        } else {
          // Portal facing SE street (u = au1)
          const p0 = proj(au1 + 0.006, av0 + (av1 - av0) * 0.16, -yGround);
          const p1 = proj(au1 + 0.006, av0 + (av1 - av0) * 0.16, -(yGround + archH * 0.68));
          const pm = proj(au1 + 0.006, (av0 + av1) * 0.5, -(yGround + archH * 1.12));
          const p2 = proj(au1 + 0.006, av1 - (av1 - av0) * 0.16, -(yGround + archH * 0.68));
          const p3 = proj(au1 + 0.006, av1 - (av1 - av0) * 0.16, -yGround);
          ctx.beginPath();
          ctx.moveTo(p0[0], p0[1]);
          ctx.lineTo(p1[0], p1[1]);
          ctx.quadraticCurveTo(pm[0], pm[1], p2[0], p2[1]);
          ctx.lineTo(p3[0], p3[1]);
          ctx.closePath();
          ctx.fillStyle = galLit ? '#f59e0b' : '#0f172a';
          ctx.fill();
        }
      }

      drawBarrelVault(ctx, proj, au0, av0, au1, av1, yGround + palH, vaultH, z, axis, {
        paneSunCol: glassSun,
        paneShadeCol: glassShade,
        ribCol: '#78350f',
        endWallCol: '#fef3c7',
        portalArchCol: galLit ? '#fef08a' : '#7dd3fc',
        season,
      });
    };

    // Strict 9-patch back-to-front painter's order (ix + iv = 0..4)!
    // Band 0: (0,0)
    drawPalazzoBlock(0, 0, 1);
    // Band 1: (1,0) & (0,1)
    drawArmPatch(1, 0, 'v', false);
    drawArmPatch(0, 1, 'u', false);
    // Band 2: (2,0), (0,2), and (1,1) Central Crossing Drum + Glass Dome!
    drawPalazzoBlock(2, 0, 13);
    drawPalazzoBlock(0, 2, 27);

    // Central crossing arcade roof + soaring glass dome
    drawIsoLotPrism(
      ctx,
      proj,
      uSplits[1],
      vSplits[1],
      uSplits[2],
      vSplits[2],
      vaultH * 0.72,
      z,
      glassSun,
      glassSun,
      glassShade,
      { yBaseOff: yGround + palH, shadow: false, trimCol: '#78350f' }
    );
    const domeW = Math.max(10 * z, (armHalfU + armHalfV) * 26 * z);
    drawDomeAtLot(
      ctx,
      proj,
      cu,
      cv,
      yGround + palH + vaultH * 0.72,
      domeW,
      domeW * 0.45,
      galLit ? '#fde047' : '#bae6fd',
      galLit ? '#d97706' : '#0284c7',
      '#facc15',
      season === 'Winter'
    );

    // Band 3: Front Triumphal Glass Arms (2,1) & (1,2)
    drawArmPatch(2, 1, 'u', true);
    drawArmPatch(1, 2, 'v', true);

    // Band 4: Front-South Corner Palazzo (2,2)
    drawPalazzoBlock(2, 2, 41);
    return;
  }

  if (style === 1) {
    // ------------------------------------------------------------------------
    // Variant 1: Classic Corner-Rotunda Flagship Department Store (Harrods / Macy's)
    // ------------------------------------------------------------------------
    drawLotPaving(ac, 'brick_plaza');

    const pad = mw === 1 && mh === 1 ? 0.1 : 0.14;
    const u0 = pad;
    const v0 = pad;
    const u1 = mw - pad;
    const v1 = mh - pad;
    const floors = Math.min(5, 2 + level + (mw >= 3 ? 1 : 0));
    const storeH = (12.5 + floors * 3.1) * z;
    const storeLit = litWin || nightFactor > 0.15;

    // Rich Terracotta & Cream Limestone Flagship Block
    drawIsoLotPrism(ctx, proj, u0, v0, u1, v1, storeH, z, '#cbd5e1', '#c2410c', '#7c2d12', {
      yBaseOff: yGround,
      floors,
      winDensity: 3.3,
      litWin: storeLit,
      nightFactor,
      seed,
      dayGlassL: '#7dd3fc',
      dayGlassR: '#0369a1',
      spandrelCol: '#fef3c7', // Cream limestone belt courses!
      trimCol: '#fef3c7',
      quoins: true,
      parapetDeckCol: '#475569',
      windowPattern: 'checkerboard',
      season,
    });

    // Upper central skylight monitor on 2x2..4x4
    if (mw >= 2 && mh >= 2) {
      drawLotRoofPenthouse(
        ctx,
        proj,
        u0 + (u1 - u0) * 0.2,
        v0 + (v1 - v0) * 0.2,
        u1 - (u1 - u0) * 0.25,
        v1 - (v1 - v0) * 0.25,
        yGround + storeH,
        z,
        nightFactor,
        'skylight'
      );
    }

    // Bright Ground-Floor Display Windows + Crimson Entrance Canopies!
    const showCol = storeLit ? '#fef08a' : '#e0f2fe';
    const showH = 3.2 * z;
    const baysSW = Math.max(2, Math.round((u1 - u0) * 2.4));
    for (let i = 0; i < baysSW; i++) {
      const ua = u0 + 0.06 + ((u1 - u0 - 0.26) * i) / baysSW;
      const ub = u0 + 0.06 + ((u1 - u0 - 0.26) * (i + 0.84)) / baysSW;
      if (ub <= ua) continue;
      fillQuad(
        ctx,
        proj(ua, v1 + 0.005, -(yGround + showH)),
        proj(ub, v1 + 0.005, -(yGround + showH)),
        proj(ub, v1 + 0.005, -(yGround + 0.4 * z)),
        proj(ua, v1 + 0.005, -(yGround + 0.4 * z)),
        showCol,
        '#facc15',
        0.5 * z
      );
      // Crimson canopy
      fillQuad(
        ctx,
        proj(ua - 0.01, v1, -(yGround + showH + 0.5 * z)),
        proj(ub + 0.01, v1, -(yGround + showH + 0.5 * z)),
        proj(ub + 0.01, v1 + 0.09, -(yGround + showH - 0.6 * z)),
        proj(ua - 0.01, v1 + 0.09, -(yGround + showH - 0.6 * z)),
        '#be123c',
        '#fde047',
        0.5 * z
      );
    }

    const baysSE = Math.max(2, Math.round((v1 - v0) * 2.4));
    for (let j = 0; j < baysSE; j++) {
      const va = v0 + 0.06 + ((v1 - v0 - 0.26) * j) / baysSE;
      const vb = v0 + 0.06 + ((v1 - v0 - 0.26) * (j + 0.84)) / baysSE;
      if (vb <= va) continue;
      fillQuad(
        ctx,
        proj(u1 + 0.005, va, -(yGround + showH)),
        proj(u1 + 0.005, vb, -(yGround + showH)),
        proj(u1 + 0.005, vb, -(yGround + 0.4 * z)),
        proj(u1 + 0.005, va, -(yGround + 0.4 * z)),
        showCol,
        '#eab308',
        0.5 * z
      );
      fillQuad(
        ctx,
        proj(u1, va - 0.01, -(yGround + showH + 0.5 * z)),
        proj(u1, vb + 0.01, -(yGround + showH + 0.5 * z)),
        proj(u1 + 0.09, vb + 0.01, -(yGround + showH - 0.6 * z)),
        proj(u1 + 0.09, va - 0.01, -(yGround + showH - 0.6 * z)),
        '#9f1239',
        '#eab308',
        0.5 * z
      );
    }

    // Colorful Vertical Retail Banners mounted between upper-floor pilasters!
    if (z >= 0.5) {
      const bannerCols = ['#e11d48', '#eab308', '#10b981', '#2563eb'];
      const bTop = -(yGround + storeH * 0.84);
      const bBot = -(yGround + storeH * 0.36);
      const countU = Math.max(2, Math.round((u1 - u0) * 2));
      for (let i = 0; i < countU; i++) {
        const bu = u0 + 0.14 + ((u1 - u0 - 0.38) * i) / Math.max(1, countU - 1);
        if (bu >= u1 - 0.18) continue;
        fillQuad(
          ctx,
          proj(bu, v1 + 0.02, bTop),
          proj(bu + 0.06, v1 + 0.02, bTop),
          proj(bu + 0.06, v1 + 0.02, bBot),
          proj(bu, v1 + 0.02, bBot),
          bannerCols[mod(seed + i, bannerCols.length)],
          '#fef3c7',
          0.4 * z
        );
      }
      const countV = Math.max(2, Math.round((v1 - v0) * 2));
      for (let j = 0; j < countV; j++) {
        const bv = v0 + 0.14 + ((v1 - v0 - 0.38) * j) / Math.max(1, countV - 1);
        if (bv >= v1 - 0.18) continue;
        fillQuad(
          ctx,
          proj(u1 + 0.02, bv, bTop),
          proj(u1 + 0.02, bv + 0.06, bTop),
          proj(u1 + 0.02, bv + 0.06, bBot),
          proj(u1 + 0.02, bv, bBot),
          bannerCols[mod(seed + j + 2, bannerCols.length)],
          '#fef3c7',
          0.4 * z
        );
      }
    }

    // Signature Cylindrical Glazed Corner Rotunda Crowned by a Copper Cupola!
    const rotU = u1 - 0.04;
    const rotV = v1 - 0.04;
    const [rx, ry] = proj(rotU, rotV, -yGround);
    const cylRx = (mw === 1 && mh === 1 ? 3.8 : 5.4 + Math.min(mw, mh) * 0.75) * z;
    const cylRy = cylRx * 0.5;
    const rotH = storeH + 3.4 * z;

    drawIsoCylinder(
      ctx,
      rx,
      ry,
      Math.max(1.2, cylRx),
      Math.max(0.7, cylRy),
      rotH,
      '#fef3c7',
      storeLit ? '#fde68a' : '#7dd3fc',
      storeLit ? '#f59e0b' : '#0284c7'
    );

    // Terracotta & cream horizontal rings around the glazed corner rotunda
    ctx.strokeStyle = '#c2410c';
    ctx.lineWidth = Math.max(0.85, 1.15 * z);
    for (let f = 1; f <= floors; f++) {
      const ringY = ry - (rotH * f) / (floors + 0.5);
      ctx.beginPath();
      ctx.ellipse(rx, ringY, Math.max(0.4, cylRx), Math.max(0.4, cylRy), 0, 0, Math.PI);
      ctx.stroke();
    }

    // Crimson circular corner marquee over the rotunda revolving door
    ctx.fillStyle = '#be123c';
    ctx.beginPath();
    ctx.ellipse(rx, ry - showH, Math.max(0.4, cylRx * 1.16), Math.max(0.4, cylRy * 1.16), 0, 0, Math.PI);
    ctx.fill();

    // Patinated copper baroque cupola + waving flagship pennant!
    drawIsoDome(
      ctx,
      rx,
      ry - rotH - cylRy,
      Math.max(4, cylRx * 2.08),
      Math.max(2, cylRy * 2.08),
      0,
      Math.max(2, cylRx * 0.96),
      '#10b981',
      '#065f46',
      '#facc15',
      season === 'Winter'
    );
    drawBannerFlag(ctx, rx, ry - rotH - cylRx * 1.4, 6.2 * z, z, timeSec, '#be123c', seed);
    if (era >= 3 && ac.archTheme === 'glass_metropolis') {
      const [bx, by] = proj((u0 + u1) * 0.5, (v0 + v1) * 0.5, -yGround);
      drawBuildingTechAndSignage(ctx, bx, by, ac.tileW * (u1 - u0), ac.tileH * (v1 - v0), storeH, z, era, nightFactor, timeSec, {
        neonSign: true,
        rooftopBillboard: era >= 4,
        seed,
      });
    }
    return;
  }

  // --------------------------------------------------------------------------
  // Variant 2 (era >= 4): Classic Limestone/Terracotta Grand Department Store (or Megamall in Cyber Arcology)
  // --------------------------------------------------------------------------
  const isCyber = ac.archTheme === 'glass_metropolis';
  drawLotPaving(ac, isCyber ? 'granite_dark' : 'travertine');

  const pad = mw === 1 && mh === 1 ? 0.08 : 0.12;
  const decks = Math.min(4, 2 + level);
  const deckH = (5.4 + Math.min(mw, mh) * 0.55) * z;
  const mallLit = litWin || nightFactor > 0.12;

  for (let d = 0; d < decks; d++) {
    const ins = d * (mw === 1 && mh === 1 ? 0.08 : 0.14);
    const du0 = pad + ins * 0.55;
    const dv0 = pad + ins * 0.55;
    const du1 = mw - pad - ins;
    const dv1 = mh - pad - ins;
    if (du1 - du0 < 0.3 || dv1 - dv0 < 0.3) break;

    const yDeckBase = yGround + d * deckH;
    drawIsoLotPrism(
      ctx,
      proj,
      du0 + 0.03,
      dv0 + 0.03,
      du1 - 0.03,
      dv1 - 0.03,
      deckH * 0.74,
      z,
      isCyber ? '#e2e8f0' : '#ede3cf',
      isCyber ? (mallLit ? '#a5f3fc' : '#67e8f9') : (d % 2 === 0 ? '#dfd0b8' : '#b85b40'),
      isCyber ? (mallLit ? '#38bdf8' : '#0284c7') : (d % 2 === 0 ? '#a8967a' : '#7e3826'),
      {
        yBaseOff: yDeckBase,
        floors: 1,
        winDensity: 3.4,
        litWin,
        nightFactor,
        seed: seed + d * 7,
        shadow: d === 0,
      }
    );
    drawIsoLotPrism(
      ctx,
      proj,
      du0,
      dv0,
      du1,
      dv1,
      deckH * 0.28,
      z,
      isCyber
        ? (d === decks - 1 && season !== 'Winter' ? '#bbf7d0' : '#f8fafc')
        : '#ede3cf',
      isCyber ? '#ffffff' : '#ede3cf',
      isCyber ? '#cbd5e1' : '#b5a890',
      {
        yBaseOff: yDeckBase + deckH * 0.72,
        shadow: false,
        trimCol: isCyber ? '#22d3ee' : '#9c8a70',
        season: d === decks - 1 ? season : undefined,
      }
    );
  }

  const totalMallH = decks * deckH;

  // Glazed Skylight / Atrium Rotunda Corner
  const atSpanU = Math.min(0.48, mw * 0.34);
  const atSpanV = Math.min(0.48, mh * 0.34);
  const atU1 = mw - pad - 0.02;
  const atV1 = mh - pad - 0.02;
  const atU0 = Math.max(pad + 0.1, atU1 - atSpanU);
  const atV0 = Math.max(pad + 0.1, atV1 - atSpanV);
  const atH = totalMallH + 2.6 * z;

  drawIsoLotPrism(
    ctx,
    proj,
    atU0,
    atV0,
    atU1,
    atV1,
    atH,
    z,
    isCyber ? 'rgba(186, 230, 253, 0.92)' : '#4a5058',
    isCyber ? 'rgba(103, 232, 249, 0.58)' : (mallLit ? 'rgba(253, 230, 138, 0.45)' : 'rgba(44, 58, 71, 0.78)'),
    isCyber ? 'rgba(14, 165, 233, 0.58)' : 'rgba(26, 36, 48, 0.84)',
    { yBaseOff: yGround, shadow: false, trimCol: isCyber ? '#f8fafc' : '#d6c8b2' }
  );

  // Visible diagonal glowing escalators inside glass entrance bay
  if (z >= 0.48) {
    ctx.strokeStyle = nightFactor > 0.15 ? '#fde047' : '#d6c8b2';
    ctx.lineWidth = Math.max(0.95, 1.3 * z);
    ctx.beginPath();
    for (let d = 0; d < decks; d++) {
      const yA = -(yGround + d * deckH + 0.6 * z);
      const yB = -(yGround + (d + 1) * deckH - 0.4 * z);
      const p0 = proj(d % 2 === 0 ? atU0 + 0.05 : atU1 - 0.05, atV1 - 0.02, yA);
      const p1 = proj(d % 2 === 0 ? atU1 - 0.05 : atU0 + 0.05, atV1 - 0.02, yB);
      ctx.moveTo(p0[0], p0[1]);
      ctx.lineTo(p1[0], p1[1]);
    }
    ctx.stroke();
  }

  // LED Holo-Billboards only in Cyber Arcology district theme
  if (isCyber && z >= 0.48) {
    const pulse = 0.82 + 0.18 * Math.sin(timeSec * 3.2 + seed);
    ctx.save();
    ctx.globalAlpha = nightFactor > 0.15 ? pulse : 0.9;

    // Cyan holo-screen on SW face
    const bU0 = pad + 0.12;
    const bU1 = Math.max(bU0 + 0.22, atU0 - 0.08);
    if (bU1 > bU0 + 0.15) {
      const yB0 = -(yGround + totalMallH * 0.22);
      const yB1 = -(yGround + totalMallH * 0.68);
      fillQuad(
        ctx,
        proj(bU0, mh - pad + 0.015, yB1),
        proj(bU1, mh - pad + 0.015, yB1),
        proj(bU1, mh - pad + 0.015, yB0),
        proj(bU0, mh - pad + 0.015, yB0),
        '#06b6d4',
        '#f8fafc',
        0.75 * z
      );
      // Inner magenta/white graphic slash
      fillQuad(
        ctx,
        proj(bU0 + (bU1 - bU0) * 0.2, mh - pad + 0.02, yB1 + 1.2 * z),
        proj(bU0 + (bU1 - bU0) * 0.65, mh - pad + 0.02, yB1 + 1.2 * z),
        proj(bU0 + (bU1 - bU0) * 0.45, mh - pad + 0.02, yB0 - 1.2 * z),
        proj(bU0 + (bU1 - bU0) * 0.1, mh - pad + 0.02, yB0 - 1.2 * z),
        '#f472b6'
      );
    }

    // Magenta holo-screen on SE face
    const bV0 = pad + 0.12;
    const bV1 = Math.max(bV0 + 0.22, atV0 - 0.08);
    if (bV1 > bV0 + 0.15) {
      const yB0 = -(yGround + totalMallH * 0.22);
      const yB1 = -(yGround + totalMallH * 0.68);
      fillQuad(
        ctx,
        proj(mw - pad + 0.015, bV0, yB1),
        proj(mw - pad + 0.015, bV1, yB1),
        proj(mw - pad + 0.015, bV1, yB0),
        proj(mw - pad + 0.015, bV0, yB0),
        '#ec4899',
        '#f8fafc',
        0.75 * z
      );
      fillQuad(
        ctx,
        proj(mw - pad + 0.02, bV0 + (bV1 - bV0) * 0.25, yB1 + 1.2 * z),
        proj(mw - pad + 0.02, bV0 + (bV1 - bV0) * 0.75, yB1 + 1.2 * z),
        proj(mw - pad + 0.02, bV0 + (bV1 - bV0) * 0.55, yB0 - 1.2 * z),
        proj(mw - pad + 0.02, bV0 + (bV1 - bV0) * 0.15, yB0 - 1.2 * z),
        '#22d3ee'
      );
    }
    ctx.restore();
  }

  // Rooftop Garden Plaza trees & skylight dome!
  const topIns = (decks - 1) * (mw === 1 && mh === 1 ? 0.08 : 0.14);
  const rU = (pad + topIns * 0.55 + mw - pad - topIns) * 0.42;
  const rV = (pad + topIns * 0.55 + mh - pad - topIns) * 0.42;
  const [gx, gy] = proj(rU, rV, -(yGround + totalMallH));
  drawMiniTree(ctx, gx, gy, mw >= 2 ? 2.8 : 2.1, z, season, seed + 5);
  if (mw >= 2 && mh >= 2) {
    const [gx2, gy2] = proj(rU + 0.42, rV - 0.12, -(yGround + totalMallH));
    drawMiniTree(ctx, gx2, gy2, 2.5, z, season, seed + 17);
    drawDomeAtLot(
      ctx,
      proj,
      mw * 0.45,
      mh * 0.45,
      yGround + totalMallH,
      8.5 * z,
      3.8 * z,
      isCyber ? '#67e8f9' : '#488573',
      isCyber ? '#0284c7' : '#2f5e50',
      undefined,
      season === 'Winter'
    );
  }
}

// ============================================================================
// 5. OFFICE TOWER ('office_tower')
// ============================================================================

function drawVerticalMullions(
  ctx: CanvasRenderingContext2D,
  proj: LotProj,
  u0: number,
  v0: number,
  u1: number,
  v1: number,
  yBaseOff: number,
  heightPx: number,
  z: number,
  colL: string,
  colR: string,
  density = 5.2
): void {
  if (z < 0.48) return;
  const y0 = -(yBaseOff + heightPx * 0.06);
  const y1 = -(yBaseOff + heightPx * 0.95);
  const nU = Math.max(2, Math.round((u1 - u0) * density));
  ctx.strokeStyle = colL;
  ctx.lineWidth = Math.max(0.5, 0.68 * z);
  ctx.beginPath();
  for (let i = 1; i < nU; i++) {
    const u = u0 + ((u1 - u0) * i) / nU;
    const p0 = proj(u, v1, y0);
    const p1 = proj(u, v1, y1);
    ctx.moveTo(p0[0], p0[1]);
    ctx.lineTo(p1[0], p1[1]);
  }
  ctx.stroke();

  const nV = Math.max(2, Math.round((v1 - v0) * density));
  ctx.strokeStyle = colR;
  ctx.beginPath();
  for (let j = 1; j < nV; j++) {
    const v = v0 + ((v1 - v0) * j) / nV;
    const p0 = proj(u1, v, y0);
    const p1 = proj(u1, v, y1);
    ctx.moveTo(p0[0], p0[1]);
    ctx.lineTo(p1[0], p1[1]);
  }
  ctx.stroke();
}

function drawDiagridBracing(
  ctx: CanvasRenderingContext2D,
  proj: LotProj,
  u0: number,
  v0: number,
  u1: number,
  v1: number,
  yBaseOff: number,
  heightPx: number,
  z: number
): void {
  if (z < 0.46) return;
  const tiers = Math.max(3, Math.round(heightPx / (7.5 * z)));
  const baysU = Math.max(1, Math.round((u1 - u0) * 1.6));
  const baysV = Math.max(1, Math.round((v1 - v0) * 1.6));

  // Sunlit SW face white structural X-diagrid
  ctx.strokeStyle = '#f8fafc';
  ctx.lineWidth = Math.max(0.75, 1.05 * z);
  ctx.beginPath();
  for (let t = 0; t < tiers; t++) {
    const ya = -(yBaseOff + (heightPx * t) / tiers);
    const yb = -(yBaseOff + (heightPx * (t + 1)) / tiers);
    for (let b = 0; b < baysU; b++) {
      const ua = u0 + ((u1 - u0) * b) / baysU;
      const ub = u0 + ((u1 - u0) * (b + 1)) / baysU;
      const p00 = proj(ua, v1, ya);
      const p11 = proj(ub, v1, yb);
      const p10 = proj(ub, v1, ya);
      const p01 = proj(ua, v1, yb);
      ctx.moveTo(p00[0], p00[1]);
      ctx.lineTo(p11[0], p11[1]);
      ctx.moveTo(p10[0], p10[1]);
      ctx.lineTo(p01[0], p01[1]);
    }
  }
  ctx.stroke();

  // Shaded SE face silver-white structural X-diagrid
  ctx.strokeStyle = '#cbd5e1';
  ctx.lineWidth = Math.max(0.75, 1.05 * z);
  ctx.beginPath();
  for (let t = 0; t < tiers; t++) {
    const ya = -(yBaseOff + (heightPx * t) / tiers);
    const yb = -(yBaseOff + (heightPx * (t + 1)) / tiers);
    for (let b = 0; b < baysV; b++) {
      const va = v0 + ((v1 - v0) * b) / baysV;
      const vb = v0 + ((v1 - v0) * (b + 1)) / baysV;
      const p00 = proj(u1, va, ya);
      const p11 = proj(u1, vb, yb);
      const p10 = proj(u1, vb, ya);
      const p01 = proj(u1, va, yb);
      ctx.moveTo(p00[0], p00[1]);
      ctx.lineTo(p11[0], p11[1]);
      ctx.moveTo(p10[0], p10[1]);
      ctx.lineTo(p01[0], p01[1]);
    }
  }
  ctx.stroke();
}

function renderOfficeTower(ac: ArchLotContext): void {
  const { ctx, proj, mw, mh, z, era, level, season, nightFactor, timeSec, litWin, archStyle, seed, facing } = ac;
  const style = mod(archStyle, 4);
  const yGround = 1.15 * z;
  const minDim = Math.min(mw, mh);
  const scaleH = (28 + mw * 7.5 + mh * 7.5 + era * 2.6 + (level - 1) * 6.5) * z;

  if (style === 0) {
    // ------------------------------------------------------------------------
    // Variant 0: Empire / Chrysler Stepped Art-Deco Supertall
    // ------------------------------------------------------------------------
    drawLotPaving(ac, 'travertine');

    const pad = mw === 1 && mh === 1 ? 0.1 : 0.14;
    const podH = (7.2 + minDim * 1.8 + level * 1.0) * z;
    const u0 = pad;
    const v0 = pad;
    const u1 = mw - pad;
    const v1 = mh - pad;

    // 1. Limestone & Buff Brick Art-Deco Podium Base + Grand Golden Portal Arch
    drawIsoLotPrism(ctx, proj, u0, v0, u1, v1, podH, z, '#e7d8be', '#f5ebd6', '#a89984', {
      yBaseOff: yGround,
      floors: 2,
      winDensity: 3.6,
      litWin,
      nightFactor,
      seed,
      dayGlassL: '#334155',
      dayGlassR: '#0f172a',
      arches: true,
      archFill: litWin ? '#fde68a' : '#1e293b',
      trimCol: '#eab308',
      quoins: true,
      parapetDeckCol: '#cbd5e1',
    });

    // Monumental 2-story brass & granite Empire entrance portal on front street face
    const um = (u0 + u1) * 0.5;
    const pw = Math.min(0.22, (u1 - u0) * 0.24);
    fillQuad(
      ctx,
      proj(um - pw, v1 + 0.008, -(yGround + podH * 0.85)),
      proj(um + pw, v1 + 0.008, -(yGround + podH * 0.85)),
      proj(um + pw, v1 + 0.008, -yGround),
      proj(um - pw, v1 + 0.008, -yGround),
      litWin || nightFactor > 0.2 ? '#fef08a' : '#ca8a04',
      '#78350f',
      0.7 * z
    );

    // 2. Stepped Limestone & Buff-Brick Setback Shafts with Continuous Vertical Mullions!
    const tiers: { ins: number; hFrac: number; floors: number }[] =
      minDim >= 3
        ? [
            { ins: 0.18, hFrac: 0.44, floors: 7 },
            { ins: 0.36, hFrac: 0.3, floors: 5 },
            { ins: 0.52, hFrac: 0.2, floors: 4 },
          ]
        : minDim >= 2
          ? [
              { ins: 0.16, hFrac: 0.52, floors: 7 },
              { ins: 0.34, hFrac: 0.34, floors: 5 },
            ]
          : [
              { ins: 0.12, hFrac: 0.56, floors: 6 },
              { ins: 0.23, hFrac: 0.32, floors: 4 },
            ];

    let curY = yGround + podH;
    let lastU0 = u0;
    let lastV0 = v0;
    let lastU1 = u1;
    let lastV1 = v1;

    tiers.forEach((tier, idx) => {
      const insU = Math.min((u1 - u0) * 0.36, tier.ins * mw * 0.55);
      const insV = Math.min((v1 - v0) * 0.36, tier.ins * mh * 0.55);
      const tu0 = u0 + insU;
      const tv0 = v0 + insV;
      const tu1 = u1 - insU;
      const tv1 = v1 - insV;
      const th = scaleH * tier.hFrac;

      drawIsoLotPrism(ctx, proj, tu0, tv0, tu1, tv1, th, z, '#d6c7b2', '#f5ebd6', '#9c8c74', {
        yBaseOff: curY,
        floors: tier.floors,
        winDensity: 4.0,
        litWin,
        nightFactor,
        seed: seed + idx * 19 + 7,
        dayGlassL: '#475569',
        dayGlassR: '#1e293b',
        spandrelCol: 'rgba(120, 113, 108, 0.35)',
        parapetDeckCol: '#94a3b8',
        windowPattern: 'checkerboard',
        season,
        shadow: false,
      });

      drawVerticalMullions(ctx, proj, tu0, tv0, tu1, tv1, curY, th, z, '#fffbeb', '#cbd5e1', 5.4);

      curY += th;
      lastU0 = tu0;
      lastV0 = tv0;
      lastU1 = tu1;
      lastV1 = tv1;
    });

    // 3. Silver Art-Deco Chrysler Sunburst Crown & Illuminated Needle Spire!
    const cu = (lastU0 + lastU1) * 0.5;
    const cv = (lastV0 + lastV1) * 0.5;
    const spanU = lastU1 - lastU0;
    const spanV = lastV1 - lastV0;
    const crownLit = litWin || nightFactor > 0.15;

    for (let c = 0; c < 3; c++) {
      const f = 1 - c * 0.26;
      const ch = (3.0 + minDim * 0.65) * z;
      const cu0 = cu - spanU * 0.44 * f;
      const cv0 = cv - spanV * 0.44 * f;
      const cu1 = cu + spanU * 0.44 * f;
      const cv1 = cv + spanV * 0.44 * f;

      drawIsoLotPrism(
        ctx,
        proj,
        cu0,
        cv0,
        cu1,
        cv1,
        ch,
        z,
        '#f8fafc',
        '#e2e8f0',
        '#94a3b8',
        { yBaseOff: curY, shadow: false, trimCol: '#ffffff', season: c === 2 ? season : undefined }
      );

      // Sunburst triangular radiator arches on crown tier!
      if (z >= 0.48) {
        const rays = 3;
        ctx.fillStyle = crownLit ? '#fef08a' : '#38bdf8';
        for (let r = 0; r < rays; r++) {
          const ru = cu0 + ((cu1 - cu0) * (r + 0.5)) / rays;
          const p0 = proj(ru - 0.03 * f, cv1 + 0.005, -curY - ch * 0.15);
          const p1 = proj(ru, cv1 + 0.005, -curY - ch * 0.88);
          const p2 = proj(ru + 0.03 * f, cv1 + 0.005, -curY - ch * 0.15);
          ctx.beginPath();
          ctx.moveTo(p0[0], p0[1]);
          ctx.lineTo(p1[0], p1[1]);
          ctx.lineTo(p2[0], p2[1]);
          ctx.closePath();
          ctx.fill();
        }
      }
      curY += ch;
    }

    // Silver needle spire + glowing beacon
    const spireH = (11 + minDim * 3.5) * z;
    const [spX, spY] = proj(cu, cv, -curY);
    ctx.strokeStyle = '#f8fafc';
    ctx.lineWidth = Math.max(1.1, 1.55 * z);
    ctx.beginPath();
    ctx.moveTo(spX, spY);
    ctx.lineTo(spX, spY - spireH);
    ctx.stroke();

    const blink = 0.65 + 0.35 * Math.sin(timeSec * 4.5 + seed);
    ctx.fillStyle = crownLit ? `rgba(254, 240, 138, ${blink.toFixed(2)})` : '#f43f5e';
    ctx.beginPath();
    ctx.arc(spX, spY - spireH - 0.8 * z, Math.max(0.4, 1.5 * z), 0, Math.PI * 2);
    ctx.fill();
    if (era >= 3) {
      const [bx, by] = proj((u0 + u1) * 0.5, (v0 + v1) * 0.5, -(yGround + podH));
      drawBuildingTechAndSignage(ctx, bx, by, ac.tileW * (u1 - u0), ac.tileH * (v1 - v0), scaleH * 0.5, z, era, nightFactor, timeSec, {
        neonSign: true,
        seed,
      });
    }
    return;
  }

  if (style === 1) {
    // ------------------------------------------------------------------------
    // Variant 1: International Style Bronze/Obsidian Seagram Slab
    // ------------------------------------------------------------------------
    drawLotPaving(ac, 'travertine');

    // Recessed forecourt plaza along the front-left SW (or SE) street!
    const frontSW = facing.sw || !facing.se;
    const plazaDepth = mw === 1 && mh === 1 ? 0.32 : clamp(minDim * 0.34, 0.45, 1.15);
    const u0 = 0.12;
    const v0 = 0.12;
    const u1 = frontSW ? mw - 0.12 : mw - plazaDepth;
    const v1 = frontSW ? mh - plazaDepth : mh - 0.12;

    const lobbyH = (5.8 + minDim * 0.9) * z;
    const slabH = scaleH * 0.86;
    const slabFloors = Math.max(7, Math.round(slabH / (3.4 * z)));

    // 1. Recessed Golden-Lit Glass Pilotis Lobby
    drawIsoLotPrism(
      ctx,
      proj,
      u0 + 0.06,
      v0 + 0.06,
      u1 - 0.06,
      v1 - 0.06,
      lobbyH,
      z,
      '#1c1917',
      litWin || nightFactor > 0.14 ? '#fde68a' : '#bae6fd',
      litWin || nightFactor > 0.14 ? '#f59e0b' : '#0284c7',
      { yBaseOff: yGround, shadow: true }
    );

    // Slender dark-bronze Miesian pilotis columns
    const nPilotisU = Math.max(3, Math.round((u1 - u0) * 3));
    ctx.strokeStyle = '#1c1917';
    ctx.lineWidth = Math.max(0.9, 1.25 * z);
    ctx.beginPath();
    for (let i = 0; i <= nPilotisU; i++) {
      const u = u0 + ((u1 - u0) * i) / nPilotisU;
      const p0 = proj(u, v1, -yGround);
      const p1 = proj(u, v1, -(yGround + lobbyH));
      ctx.moveTo(p0[0], p0[1]);
      ctx.lineTo(p1[0], p1[1]);
    }
    const nPilotisV = Math.max(3, Math.round((v1 - v0) * 3));
    for (let j = 0; j <= nPilotisV; j++) {
      const v = v0 + ((v1 - v0) * j) / nPilotisV;
      const p0 = proj(u1, v, -yGround);
      const p1 = proj(u1, v, -(yGround + lobbyH));
      ctx.moveTo(p0[0], p0[1]);
      ctx.lineTo(p1[0], p1[1]);
    }
    ctx.stroke();

    // 2. Sleek Dark-Tinted Bronze/Obsidian Curtain-Wall Slab + Crisp Spandrels!
    drawIsoLotPrism(ctx, proj, u0, v0, u1, v1, slabH, z, '#292524', '#3b332b', '#141210', {
      yBaseOff: yGround + lobbyH,
      floors: slabFloors,
      winDensity: 4.2,
      litWin,
      nightFactor,
      seed: seed + 11,
      dayGlassL: '#57534e',
      dayGlassR: '#1c1917',
      spandrelCol: 'rgba(180, 130, 70, 0.45)',
      trimCol: '#78716c',
      parapetDeckCol: '#1c1917',
      windowPattern: 'office',
      season,
      shadow: false,
    });

    drawVerticalMullions(
      ctx,
      proj,
      u0,
      v0,
      u1,
      v1,
      yGround + lobbyH,
      slabH,
      z,
      'rgba(168, 162, 158, 0.42)',
      'rgba(87, 83, 78, 0.5)',
      5.5
    );

    // Louvered Bronze Mechanical Crown + Rooftop Helipad!
    const mechInsU = (u1 - u0) * 0.14;
    const mechInsV = (v1 - v0) * 0.14;
    const mechH = 3.8 * z;
    drawIsoLotPrism(
      ctx,
      proj,
      u0 + mechInsU,
      v0 + mechInsV,
      u1 - mechInsU,
      v1 - mechInsV,
      mechH,
      z,
      '#334155',
      '#44403c',
      '#1c1917',
      { yBaseOff: yGround + lobbyH + slabH, shadow: false, season }
    );
    drawLotRoofPenthouse(
      ctx,
      proj,
      u0 + mechInsU,
      v0 + mechInsV,
      u1 - mechInsU,
      v1 - mechInsV,
      yGround + lobbyH + slabH + mechH,
      z,
      nightFactor,
      'helipad'
    );
    if (era >= 3) {
      const [bx, by] = proj((u0 + u1) * 0.5, (v0 + v1) * 0.5, -(yGround + lobbyH));
      drawBuildingTechAndSignage(ctx, bx, by, ac.tileW * (u1 - u0), ac.tileH * (v1 - v0), slabH, z, era, nightFactor, timeSec, {
        neonSign: true,
        rooftopBillboard: era >= 4,
        seed,
      });
    }

    // 3. Recessed Plaza Twin Fountains (drawn in foreground after tower)!
    if (frontSW) {
      const fV = mh - plazaDepth * 0.46;
      const [f1x, f1y] = proj(mw * 0.3, fV, -yGround);
      const [f2x, f2y] = proj(mw * 0.72, fV, -yGround);
      const fScale = mw === 1 && mh === 1 ? z * 0.58 : z;
      drawFountain(ctx, f1x, f1y, fScale, timeSec, nightFactor);
      drawFountain(ctx, f2x, f2y, fScale, timeSec + 1.2, nightFactor);
      if (mw >= 2) {
        const [tx, ty] = proj(0.16, mh - 0.16, -yGround);
        drawMiniTree(ctx, tx, ty, 2.7, z, season, seed + 4);
      }
    } else {
      const fU = mw - plazaDepth * 0.46;
      const [f1x, f1y] = proj(fU, mh * 0.3, -yGround);
      const [f2x, f2y] = proj(fU, mh * 0.72, -yGround);
      const fScale = mw === 1 && mh === 1 ? z * 0.58 : z;
      drawFountain(ctx, f1x, f1y, fScale, timeSec, nightFactor);
      drawFountain(ctx, f2x, f2y, fScale, timeSec + 1.2, nightFactor);
    }
    return;
  }

  if (style === 2) {
    // ------------------------------------------------------------------------
    // Variant 2: Stepped Limestone & Bronze Steel Diagrid Tower (or Cyan Crystal Shard in glass_metropolis)
    // ------------------------------------------------------------------------
    const isGlass = ac.archTheme === 'glass_metropolis';
    drawLotPaving(ac, isGlass ? 'granite_dark' : 'travertine');

    const pad = mw === 1 && mh === 1 ? 0.12 : 0.18;
    const u0 = pad;
    const v0 = pad;
    const u1 = mw - pad;
    const v1 = mh - pad;
    const podH = (6.0 + minDim * 1.1) * z;

    // Granite podium base (with subtle stone plaza or glass pool)
    if (mw >= 2 && mh >= 2) {
      fillQuad(
        ctx,
        proj(0.08, mh - 0.24, -yGround),
        proj(mw - 0.08, mh - 0.24, -yGround),
        proj(mw - 0.08, mh - 0.08, -yGround),
        proj(0.08, mh - 0.08, -yGround),
        isGlass ? (nightFactor > 0.2 ? '#38bdf8' : '#0284c7') : '#5d6c66',
        '#e2e8f0',
        0.6 * z
      );
    }

    drawIsoLotPrism(ctx, proj, u0, v0, u1, v1, podH, z, isGlass ? '#cbd5e1' : '#dfd6c5', isGlass ? '#e2e8f0' : '#d5c7b0', isGlass ? '#64748b' : '#8c857b', {
      yBaseOff: yGround,
      floors: 1,
      arches: true,
      archFill: litWin ? '#fde68a' : isGlass ? '#0c4a6e' : '#26313d',
      litWin,
      nightFactor,
      seed,
    });

    // Main Lower Faceted Stepped Prism + Architectural Diagrid
    const lowH = scaleH * 0.56;
    const lowFloors = Math.max(5, Math.round(lowH / (3.8 * z)));
    drawIsoLotPrism(
      ctx,
      proj,
      u0 + 0.04,
      v0 + 0.04,
      u1 - 0.04,
      v1 - 0.04,
      lowH,
      z,
      isGlass ? '#e0f2fe' : '#4a5058',
      isGlass ? '#7dd3fc' : '#dfd6c5',
      isGlass ? '#0369a1' : '#6b655e',
      {
        yBaseOff: yGround + podH,
        floors: lowFloors,
        winDensity: 3.4,
        litWin,
        nightFactor,
        seed: seed + 13,
        dayGlassL: isGlass ? '#bae6fd' : '#334155',
        dayGlassR: isGlass ? '#0284c7' : '#1e293b',
        spandrelCol: isGlass ? 'rgba(248, 250, 252, 0.35)' : 'rgba(148, 140, 128, 0.32)',
        trimCol: isGlass ? '#f8fafc' : '#a89e8e',
        windowPattern: 'strips',
        season,
        shadow: false,
      }
    );
    if (isGlass) {
      drawDiagridBracing(ctx, proj, u0 + 0.04, v0 + 0.04, u1 - 0.04, v1 - 0.04, yGround + podH, lowH, z);
    }

    // Upper Asymmetric Stepped Prism Shaft
    const upU0 = u0 + 0.06;
    const upV0 = v0 + 0.06;
    const upU1 = u1 - (u1 - u0) * 0.24;
    const upV1 = v1 - (v1 - v0) * 0.18;
    const upH = scaleH * 0.38;
    const yMidTop = yGround + podH + lowH;

    // Sloped stone/glass shoulder facet over the stepped-back SE/SW quadrant
    fillQuad(
      ctx,
      proj(upU1, upV0, -(yMidTop + upH * 0.28)),
      proj(u1 - 0.04, v0 + 0.04, -yMidTop),
      proj(u1 - 0.04, v1 - 0.04, -yMidTop),
      proj(upU1, upV1, -(yMidTop + upH * 0.28)),
      season === 'Winter' ? '#cbd5e1' : isGlass ? '#38bdf8' : '#8c857b',
      isGlass ? '#f8fafc' : '#dfd6c5',
      0.85 * z
    );

    drawIsoLotPrism(
      ctx,
      proj,
      upU0,
      upV0,
      upU1,
      upV1,
      upH,
      z,
      isGlass ? '#f0f9ff' : '#4a5058',
      isGlass ? '#bae6fd' : '#dfd6c5',
      isGlass ? '#0284c7' : '#6b655e',
      {
        yBaseOff: yMidTop,
        floors: Math.max(4, Math.round(upH / (3.8 * z))),
        winDensity: 3.2,
        litWin,
        nightFactor,
        seed: seed + 31,
        dayGlassL: isGlass ? '#e0f2fe' : '#334155',
        dayGlassR: isGlass ? '#0369a1' : '#1e293b',
        trimCol: isGlass ? '#ffffff' : '#dfd6c5',
        windowPattern: 'strips',
        shadow: false,
      }
    );
    if (isGlass) {
      drawDiagridBracing(ctx, proj, upU0, upV0, upU1, upV1, yMidTop, upH, z);
    }

    // Angled Faceted Crown + Twin Pinnacle Masts
    const yCrownBase = -(yMidTop + upH);
    const crownH = (10 + minDim * 3.8) * z;
    const apexU = upU0 + (upU1 - upU0) * 0.28;
    const apexV = upV0 + (upV1 - upV0) * 0.28;
    const pApex = proj(apexU, apexV, yCrownBase - crownH);
    const cB = proj(upU0, upV0, yCrownBase);
    const cR = proj(upU1, upV0, yCrownBase);
    const cF = proj(upU1, upV1, yCrownBase);
    const cL = proj(upU0, upV1, yCrownBase);

    // Back facets
    ctx.beginPath();
    ctx.moveTo(cB[0], cB[1]);
    ctx.lineTo(cL[0], cL[1]);
    ctx.lineTo(pApex[0], pApex[1]);
    ctx.closePath();
    ctx.fillStyle = isGlass ? '#bae6fd' : '#c7bea8';
    ctx.fill();

    ctx.beginPath();
    ctx.moveTo(cB[0], cB[1]);
    ctx.lineTo(pApex[0], pApex[1]);
    ctx.lineTo(cR[0], cR[1]);
    ctx.closePath();
    ctx.fillStyle = isGlass ? '#0284c7' : '#6b655e';
    ctx.fill();

    // Visible sunlit SW crown blade
    ctx.beginPath();
    ctx.moveTo(cL[0], cL[1]);
    ctx.lineTo(cF[0], cF[1]);
    ctx.lineTo(pApex[0], pApex[1]);
    ctx.closePath();
    ctx.fillStyle =
      season === 'Winter'
        ? '#f8fafc'
        : isGlass
          ? litWin || nightFactor > 0.2 ? '#e0f2fe' : '#7dd3fc'
          : '#dfd6c5';
    ctx.fill();
    ctx.strokeStyle = isGlass ? '#ffffff' : '#ede3cf';
    ctx.lineWidth = Math.max(0.85, 1.15 * z);
    ctx.stroke();

    // Visible shaded SE crown blade
    ctx.beginPath();
    ctx.moveTo(cF[0], cF[1]);
    ctx.lineTo(cR[0], cR[1]);
    ctx.lineTo(pApex[0], pApex[1]);
    ctx.closePath();
    ctx.fillStyle = season === 'Winter' ? '#cbd5e1' : isGlass ? '#0369a1' : '#57534e';
    ctx.fill();
    ctx.strokeStyle = isGlass ? '#e2e8f0' : '#8c857b';
    ctx.lineWidth = Math.max(0.85, 1.15 * z);
    ctx.stroke();

    // Twin limestone/steel antenna masts
    ctx.strokeStyle = isGlass ? '#f8fafc' : '#cbd5e1';
    ctx.lineWidth = Math.max(0.95, 1.25 * z);
    ctx.beginPath();
    ctx.moveTo(pApex[0], pApex[1]);
    ctx.lineTo(pApex[0], pApex[1] - 9.0 * z);
    ctx.moveTo(pApex[0] + 2.4 * z, pApex[1] + 2.8 * z);
    ctx.lineTo(pApex[0] + 2.4 * z, pApex[1] - 5.5 * z);
    ctx.stroke();
    if (era >= 3 && ac.archTheme === 'glass_metropolis') {
      const [bx, by] = proj((u0 + u1) * 0.5, (v0 + v1) * 0.5, -(yGround + podH));
      drawBuildingTechAndSignage(ctx, bx, by, ac.tileW * (u1 - u0), ac.tileH * (v1 - v0), lowH, z, era, nightFactor, timeSec, {
        neonSign: true,
        seed,
      });
    }
    return;
  }

  // --------------------------------------------------------------------------
  // Variant 3: Twin/Triple Corporate Skyscraper & Podium Complex (SC3K Masonry/Steel vs Cyber Arcology)
  // --------------------------------------------------------------------------
  const isCyber = ac.archTheme === 'glass_metropolis';
  drawLotPaving(ac, isCyber ? 'eco_campus' : 'travertine');

  const podH = (6.2 + level * 1.1) * z;
  const towL1 = isCyber ? '#7dd3fc' : '#ede3cf';
  const towR1 = isCyber ? '#0369a1' : '#b5a890';
  const towL2 = isCyber ? '#93c5fd' : '#dfc6a0';
  const towR2 = isCyber ? '#1d4ed8' : '#9e8663';
  const towL3 = isCyber ? '#67e8f9' : '#7c8590';
  const towR3 = isCyber ? '#0e7490' : '#49515c';
  const podiumTop = isCyber ? '#dcfce7' : '#4a5058';

  if (mw === 1 && mh === 1) {
    drawIsoLotPrism(ctx, proj, 0.08, 0.08, 0.9, 0.88, podH, z, podiumTop, towL1, towR1, {
      yBaseOff: yGround,
      floors: 1,
      litWin,
      nightFactor,
      seed,
      trimCol: isCyber ? '#f8fafc' : '#b5a890',
    });

    const hBack = scaleH * 0.78;
    const hFront = scaleH * 0.6;
    drawIsoLotPrism(ctx, proj, 0.1, 0.1, 0.46, 0.56, hBack, z, '#4a5058', towL1, towR1, {
      yBaseOff: yGround + podH,
      floors: 6,
      litWin,
      nightFactor,
      seed: seed + 5,
      spandrelCol: isCyber ? '#f8fafc' : 'rgba(181, 168, 144, 0.45)',
      windowPattern: isCyber ? 'strips' : 'office',
      season,
      shadow: false,
    });
    drawLotRoofPenthouse(ctx, proj, 0.1, 0.1, 0.46, 0.56, yGround + podH + hBack, z, nightFactor, isCyber ? 'solar' : 'hvac');

    drawSkybridge(ctx, proj, 0.46, 0.26, 0.56, 0.48, yGround + podH + hFront * 0.58, 3.2 * z, z, litWin, nightFactor);

    drawIsoLotPrism(ctx, proj, 0.54, 0.24, 0.9, 0.84, hFront, z, '#4a5058', towL2, towR2, {
      yBaseOff: yGround + podH,
      floors: 5,
      litWin,
      nightFactor,
      seed: seed + 19,
      spandrelCol: isCyber ? '#f8fafc' : 'rgba(158, 134, 99, 0.45)',
      windowPattern: isCyber ? 'strips' : 'office',
      season,
      shadow: false,
    });
    if (era >= 3 && isCyber) {
      const [bx, by] = proj(0.72, 0.54, -(yGround + podH));
      drawBuildingTechAndSignage(ctx, bx, by, ac.tileW * 0.36, ac.tileH * 0.6, hFront, z, era, nightFactor, timeSec, {
        neonSign: true,
        rooftopBillboard: era >= 4,
        seed,
      });
    }
    const [tx, ty] = proj(0.24, 0.84, -yGround);
    drawMiniTree(ctx, tx, ty, 2.2, z, season, seed);
    return;
  }

  // Multi-tile (2x1..4x4): Podium Collaboration Atrium + Twin/Triple Asymmetric Towers + Skybridges + Courtyard!
  const isTriple = mw >= 3 && mh >= 3;

  // 1. Landscaped green lawn & courtyard water feature at front-south corner
  fillQuad(
    ctx,
    proj(mw * 0.42, mh * 0.52, -yGround),
    proj(mw - 0.1, mh * 0.52, -yGround),
    proj(mw - 0.1, mh - 0.1, -yGround),
    proj(mw * 0.42, mh - 0.1, -yGround),
    season === 'Winter' ? '#e2e8f0' : '#4d8b46',
    '#2f5e2b',
    0.55 * z
  );

  // 2. Granite / Limestone Podium Atrium (L-shaped / back-anchored)
  const atrU1 = mw - 0.14;
  const atrV1 = mh === 1 ? 0.86 : mh * 0.56;
  drawIsoLotPrism(ctx, proj, 0.1, 0.1, atrU1, atrV1, podH, z, podiumTop, towL1, towR1, {
    yBaseOff: yGround,
    floors: 2,
    winDensity: 3.4,
    litWin,
    nightFactor,
    seed,
    spandrelCol: isCyber ? '#f8fafc' : 'rgba(181, 168, 144, 0.45)',
    trimCol: isCyber ? '#f8fafc' : '#d6c8b2',
    parapetDeckCol: season === 'Winter' ? '#f1f5f9' : '#4a5058',
  });

  // 3. Tower A (Tallest Primary Back-North-West Tower)
  const aU0 = 0.14;
  const aV0 = 0.14;
  const aU1 = Math.min(mw * 0.44, 1.35);
  const aV1 = mh === 1 ? 0.82 : Math.min(mh * 0.48, 1.35);
  const hA = scaleH * 0.88;

  drawIsoLotPrism(ctx, proj, aU0, aV0, aU1, aV1, hA, z, '#4a5058', towL1, towR1, {
    yBaseOff: yGround + podH,
    floors: Math.max(7, Math.round(hA / (3.6 * z))),
    winDensity: 3.6,
    litWin,
    nightFactor,
    seed: seed + 11,
    spandrelCol: isCyber ? '#f8fafc' : 'rgba(181, 168, 144, 0.4)',
    trimCol: isCyber ? '#f8fafc' : '#d6c8b2',
    windowPattern: isCyber ? 'strips' : 'office',
    season,
    shadow: false,
  });

  // Cantilevered Sky-Box
  drawIsoLotPrism(
    ctx,
    proj,
    aU0 - 0.03,
    aV0 + (aV1 - aV0) * 0.25,
    aU1 + 0.08,
    aV1 + 0.06,
    4.6 * z,
    z,
    '#4a5058',
    litWin || nightFactor > 0.2 ? '#fef08a' : towL2,
    towR2,
    { yBaseOff: yGround + podH + hA * 0.64, shadow: false, trimCol: '#d6c8b2', season }
  );
  drawLotRoofPenthouse(ctx, proj, aU0, aV0, aU1, aV1, yGround + podH + hA, z, nightFactor, isCyber ? 'solar' : 'spire');

  // 4. Tower B (East / Front-Right Asymmetric Tower) + Upper Skybridge A -> B
  const bU0 = Math.max(aU1 + 0.22, mw * 0.56);
  const bV0 = 0.18;
  const bU1 = mw - 0.16;
  const bV1 = mh === 1 ? 0.84 : Math.min(mh * 0.52, 1.45);
  const hB = scaleH * 0.7;

  const br1V0 = Math.max(aV0 + 0.06, (Math.max(aV0, bV0) + Math.min(aV1, bV1)) * 0.5 - 0.14);
  const br1V1 = Math.min(Math.min(aV1, bV1) - 0.04, br1V0 + 0.28);
  drawSkybridge(
    ctx,
    proj,
    aU1,
    br1V0,
    bU0 + 0.02,
    Math.max(br1V0 + 0.14, br1V1),
    yGround + podH + hB * 0.62,
    4.0 * z,
    z,
    litWin,
    nightFactor
  );

  drawIsoLotPrism(ctx, proj, bU0, bV0, bU1, bV1, hB, z, '#4a5058', towL3, towR3, {
    yBaseOff: yGround + podH,
    floors: Math.max(6, Math.round(hB / (3.6 * z))),
    winDensity: 3.6,
    litWin,
    nightFactor,
    seed: seed + 23,
    spandrelCol: isCyber ? '#f8fafc' : 'rgba(148, 163, 184, 0.35)',
    trimCol: isCyber ? '#f8fafc' : '#9ca3af',
    windowPattern: isCyber ? 'strips' : 'office',
    season,
    shadow: false,
  });
  drawLotRoofPenthouse(ctx, proj, bU0, bV0, bU1, bV1, yGround + podH + hB, z, nightFactor, isCyber ? 'solar' : 'hvac');

  // 5. Triple-Tower Campus Wing C (South-West Tower) + Second Skybridge A -> C
  if (isTriple || mh >= 3) {
    const cU0 = 0.16;
    const cV0 = Math.max(aV1 + 0.24, mh * 0.58);
    const cU1 = Math.min(mw * 0.44, 1.32);
    const cV1 = mh - 0.16;
    const hC = scaleH * 0.56;

    drawIsoLotPrism(ctx, proj, 0.12, aV1, cU1 + 0.04, cV1 + 0.04, podH * 0.85, z, podiumTop, towL1, towR1, {
      yBaseOff: yGround,
      floors: 1,
      litWin,
      nightFactor,
      seed: seed + 31,
      trimCol: isCyber ? '#f8fafc' : '#d6c8b2',
    });

    const br2U0 = (aU0 + Math.min(aU1, cU1)) * 0.5 - 0.13;
    drawSkybridge(
      ctx,
      proj,
      br2U0,
      aV1,
      br2U0 + 0.26,
      cV0 + 0.02,
      yGround + podH + hC * 0.58,
      3.8 * z,
      z,
      litWin,
      nightFactor
    );

    drawIsoLotPrism(ctx, proj, cU0, cV0, cU1, cV1, hC, z, '#4a5058', towL2, towR2, {
      yBaseOff: yGround + podH * 0.85,
      floors: Math.max(5, Math.round(hC / (3.6 * z))),
      winDensity: 3.5,
      litWin,
      nightFactor,
      seed: seed + 37,
      spandrelCol: isCyber ? '#f8fafc' : 'rgba(158, 134, 99, 0.4)',
      trimCol: isCyber ? '#f8fafc' : '#d6c8b2',
      windowPattern: isCyber ? 'strips' : 'office',
      season,
      shadow: false,
    });
    drawLotRoofPenthouse(ctx, proj, cU0, cV0, cU1, cV1, yGround + podH * 0.85 + hC, z, nightFactor, isCyber ? 'solar' : 'hvac');
  }
  if (era >= 3 && isCyber) {
    const [bx, by] = proj((bU0 + bU1) * 0.5, (bV0 + bV1) * 0.5, -(yGround + podH));
    drawBuildingTechAndSignage(ctx, bx, by, ac.tileW * (bU1 - bU0), ac.tileH * (bV1 - bV0), hB, z, era, nightFactor, timeSec, {
      neonSign: true,
      rooftopBillboard: era >= 4,
      seed,
    });
  }

  // 6. Landscaped Courtyard Micro-Life (trees, fountain, café tables)!
  if (mh >= 2) {
    const courtU = mw * 0.68;
    const courtV = mh * 0.76;
    const [fx, fy] = proj(courtU, courtV, -yGround);
    drawFountain(ctx, fx, fy, z * 0.88, timeSec, nightFactor);

    const [t1x, t1y] = proj(mw - 0.22, mh * 0.64, -yGround);
    drawMiniTree(ctx, t1x, t1y, 2.9, z, season, seed + 2);
    const [t2x, t2y] = proj(mw * 0.52, mh - 0.2, -yGround);
    drawMiniTree(ctx, t2x, t2y, 2.7, z, season, seed + 8);

    drawParasolTable(ctx, proj, mw - 0.24, mh - 0.24, yGround, z, '#0ea5e9', '#f8fafc', nightFactor);
  }
}

// ============================================================================
// PUBLIC ENTRY POINT
// ============================================================================

export function renderCommercialArchitecture(ac: ArchLotContext): boolean {
  switch (ac.st) {
    case 'market':
      renderMarket(ac);
      return true;
    case 'tavern':
      renderTavern(ac);
      return true;
    case 'bank':
      renderBank(ac);
      return true;
    case 'emporium':
      renderEmporium(ac);
      return true;
    case 'office_tower':
      renderOfficeTower(ac);
      return true;
    default:
      return false;
  }
}
