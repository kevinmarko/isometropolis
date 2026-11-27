import { RoadFacingInfo } from '../buildingDetails.ts';
import { DeityAspectId, DistrictArchTheme, Season, StructureType } from '../../types.ts';
import type { StyleEra } from '../styleEra.ts';

export type LotProj = (u: number, v: number, yLift?: number) => [number, number];

export interface ArchLotContext {
  ctx: CanvasRenderingContext2D;
  st: StructureType;
  era: StyleEra;
  level: 1 | 2 | 3;
  season: Season;
  proj: LotProj;
  /** Rotated lot width in tiles (1..4) along +u (front-right SE screen edge) */
  mw: number;
  /** Rotated lot depth in tiles (1..4) along +v (front-left SW screen edge) */
  mh: number;
  /** Screen top vertex of the front-most tile diamond */
  sx: number;
  sy: number;
  tileW: number;
  tileH: number;
  z: number;
  nightFactor: number;
  timeSec: number;
  litWin: boolean;
  archStyle: number;
  seed: number;
  civColor: string;
  civAccent: string;
  smokeStrength: number;
  facing: RoadFacingInfo;
  sameZoneSW?: boolean;
  sameZoneSE?: boolean;
  sameZoneNW?: boolean;
  sameZoneNE?: boolean;
  deityAspect?: DeityAspectId | null;
  festivalActive?: boolean;
  drawbridgeOpen?: boolean;
  blockaded?: boolean;
  archTheme?: DistrictArchTheme;
  /** View-space neighbor flags (NE: dv=-1, SE: du=+1, SW: dv=+1, NW: du=-1) */
  waterConn?: { nw: boolean; ne: boolean; sw: boolean; se: boolean };
  railConn?: { nw: boolean; ne: boolean; sw: boolean; se: boolean };
}

export interface LotPrismOpts {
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
  quoins?: boolean;
  balconies?: boolean;
  season?: Season;
  snowCap?: boolean;
  windowPattern?: 'residential' | 'office' | 'checkerboard' | 'strips';
}

export function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

export function makeLotProjector(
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

export function fillQuad(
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

export function strokeLine(
  ctx: CanvasRenderingContext2D,
  p0: [number, number],
  p1: [number, number],
  color: string,
  lineWidth = 1
): void {
  ctx.strokeStyle = color;
  ctx.lineWidth = lineWidth;
  ctx.beginPath();
  ctx.moveTo(p0[0], p0[1]);
  ctx.lineTo(p1[0], p1[1]);
  ctx.stroke();
}

export function drawDiamond(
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

export function drawIsoBox(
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

  ctx.beginPath();
  ctx.moveTo(cx - hw, cy + hh);
  ctx.lineTo(cx, cy + h);
  ctx.lineTo(cx, cy + h - height);
  ctx.lineTo(cx - hw, cy + hh - height);
  ctx.closePath();
  ctx.fillStyle = leftColor;
  ctx.fill();

  ctx.beginPath();
  ctx.moveTo(cx, cy + h);
  ctx.lineTo(cx + hw, cy + hh);
  ctx.lineTo(cx + hw, cy + hh - height);
  ctx.lineTo(cx, cy + h - height);
  ctx.closePath();
  ctx.fillStyle = rightColor;
  ctx.fill();

  ctx.beginPath();
  ctx.moveTo(cx, cy - height);
  ctx.lineTo(cx + hw, cy + hh - height);
  ctx.lineTo(cx, cy + h - height);
  ctx.lineTo(cx - hw, cy + hh - height);
  ctx.closePath();
  ctx.fillStyle = topColor;
  ctx.fill();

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

export function drawBuildingShadow(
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

export function drawPyramidRoof(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  w: number,
  h: number,
  wallH: number,
  roofH: number,
  lightCol: string,
  darkCol: string,
  outlineCol?: string,
  snowCap = false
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

  ctx.fillStyle = lightCol;
  ctx.beginPath();
  ctx.moveTo(wx, wy);
  ctx.lineTo(sxPt, syPt);
  ctx.lineTo(ax, ay);
  ctx.closePath();
  ctx.fill();

  ctx.fillStyle = darkCol;
  ctx.beginPath();
  ctx.moveTo(sxPt, syPt);
  ctx.lineTo(ex, ey);
  ctx.lineTo(ax, ay);
  ctx.closePath();
  ctx.fill();

  if (snowCap) {
    // Sunlit SW/NW snow slopes + shaded SE/NE snow drifts leaving subtle eave rim
    const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
    const sN: [number, number] = [lerp(ax, nx, 0.84), lerp(ay, ny, 0.84)];
    const sW: [number, number] = [lerp(ax, wx, 0.84), lerp(ay, wy, 0.84)];
    const sS: [number, number] = [lerp(ax, sxPt, 0.84), lerp(ay, syPt, 0.84)];
    const sE: [number, number] = [lerp(ax, ex, 0.84), lerp(ay, ey, 0.84)];

    ctx.fillStyle = 'rgba(248, 250, 252, 0.9)';
    ctx.beginPath();
    ctx.moveTo(sN[0], sN[1]);
    ctx.lineTo(sW[0], sW[1]);
    ctx.lineTo(sS[0], sS[1]);
    ctx.lineTo(ax, ay);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = 'rgba(203, 213, 225, 0.86)';
    ctx.beginPath();
    ctx.moveTo(sN[0], sN[1]);
    ctx.lineTo(ax, ay);
    ctx.lineTo(sS[0], sS[1]);
    ctx.lineTo(sE[0], sE[1]);
    ctx.closePath();
    ctx.fill();
  }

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
    ctx.strokeStyle = snowCap ? 'rgba(255, 255, 255, 0.72)' : 'rgba(255, 255, 255, 0.28)';
    ctx.lineWidth = 0.7;
    ctx.beginPath();
    ctx.moveTo(wx, wy);
    ctx.lineTo(ax, ay);
    ctx.stroke();
  }
}

export function drawIsoDome(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  w: number,
  h: number,
  wallH: number,
  domeR: number,
  domeCol: string,
  shadeCol: string,
  finialCol?: string,
  snowCap = false
): void {
  const r = Math.min(domeR, w * 0.46, h * 0.92);
  if (r < 1.8) return;
  const ry = r * 0.46;
  const drumH = Math.max(1.2, r * 0.26);
  const baseY = cy + h * 0.5 - wallH;
  const capY = baseY - drumH * 0.45;

  ctx.fillStyle = shadeCol;
  ctx.beginPath();
  ctx.ellipse(cx, baseY, r * 1.04, ry * 1.04, 0, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = domeCol;
  ctx.beginPath();
  ctx.arc(cx, capY, r, Math.PI, 0);
  ctx.ellipse(cx, capY, r, ry, 0, 0, Math.PI);
  ctx.closePath();
  ctx.fill();

  ctx.fillStyle = shadeCol;
  ctx.beginPath();
  ctx.moveTo(cx, capY - r);
  ctx.arc(cx, capY, r, -Math.PI * 0.5, 0);
  ctx.ellipse(cx, capY, r, ry, 0, 0, Math.PI * 0.45);
  ctx.quadraticCurveTo(cx + r * 0.28, capY - r * 0.35, cx, capY - r);
  ctx.closePath();
  ctx.fill();

  if (snowCap) {
    // Sunlit snow crown on upper dome + shaded snow drift on right crown
    ctx.fillStyle = 'rgba(248, 250, 252, 0.9)';
    ctx.beginPath();
    ctx.arc(cx, capY, r * 0.96, Math.PI * 1.15, Math.PI * 1.85);
    ctx.quadraticCurveTo(cx + r * 0.25, capY - r * 0.42, cx - r * 0.85, capY - r * 0.45);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = 'rgba(203, 213, 225, 0.85)';
    ctx.beginPath();
    ctx.arc(cx, capY, r * 0.95, -Math.PI * 0.48, -Math.PI * 0.14);
    ctx.quadraticCurveTo(cx + r * 0.35, capY - r * 0.48, cx, capY - r * 0.95);
    ctx.closePath();
    ctx.fill();
  }

  ctx.fillStyle = 'rgba(255, 255, 255, 0.42)';
  ctx.beginPath();
  ctx.ellipse(cx - r * 0.35, capY - r * 0.4, r * 0.22, r * 0.14, -0.45, 0, Math.PI * 2);
  ctx.fill();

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

export function drawIsoCylinder(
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

  ctx.fillStyle = leftCol;
  ctx.beginPath();
  ctx.moveTo(cx - rx, topY);
  ctx.lineTo(cx - rx, baseCenterY);
  ctx.ellipse(cx, baseCenterY, rx, ry, 0, Math.PI, 0, true);
  ctx.lineTo(cx + rx, topY);
  ctx.closePath();
  ctx.fill();

  ctx.fillStyle = rightCol;
  ctx.beginPath();
  ctx.moveTo(cx + rx * 0.12, topY);
  ctx.lineTo(cx + rx * 0.12, baseCenterY + ry * 0.98);
  ctx.ellipse(cx, baseCenterY, rx, ry, 0, Math.PI * 0.46, 0, true);
  ctx.lineTo(cx + rx, topY);
  ctx.closePath();
  ctx.fill();

  ctx.fillStyle = topCol;
  ctx.beginPath();
  ctx.ellipse(cx, topY, rx, ry, 0, 0, Math.PI * 2);
  ctx.fill();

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

export function drawSnowRoofOverlay(
  ctx: CanvasRenderingContext2D,
  proj: LotProj,
  u0: number,
  v0: number,
  u1: number,
  v1: number,
  yTop: number,
  z: number,
  opts: { insetU?: number; insetV?: number; eaveRim?: boolean } = {}
): void {
  const du = Math.max(0.08, u1 - u0);
  const dv = Math.max(0.08, v1 - v0);
  const insU = opts.insetU ?? Math.min(0.04, du * 0.08);
  const insV = opts.insetV ?? Math.min(0.04, dv * 0.08);
  const su0 = u0 + insU;
  const su1 = u1 - insU;
  const sv0 = v0 + insV;
  const sv1 = v1 - insV;
  if (su1 <= su0 || sv1 <= sv0) return;

  // Main sunlit-left snow blanket across top plane
  fillQuad(
    ctx,
    proj(su0, sv0, yTop - 0.15 * z),
    proj(su1, sv0, yTop - 0.15 * z),
    proj(su1, sv1, yTop - 0.15 * z),
    proj(su0, sv1, yTop - 0.15 * z),
    'rgba(248, 250, 252, 0.9)'
  );

  // Subtle shaded-right drift along the NE/SE leeward edge
  const driftU = su0 + (su1 - su0) * 0.56;
  fillQuad(
    ctx,
    proj(driftU, sv0, yTop - 0.15 * z),
    proj(su1, sv0, yTop - 0.15 * z),
    proj(su1, sv1, yTop - 0.15 * z),
    proj(driftU, sv1, yTop - 0.15 * z),
    'rgba(203, 213, 225, 0.72)'
  );

  if (opts.eaveRim !== false && z >= 0.48) {
    const eL = proj(u0, v1, yTop);
    const eF = proj(u1, v1, yTop);
    const eR = proj(u1, v0, yTop);
    strokeLine(ctx, eL, eF, 'rgba(248, 250, 252, 0.94)', Math.max(0.95, 1.3 * z));
    strokeLine(ctx, eF, eR, 'rgba(203, 213, 225, 0.88)', Math.max(0.85, 1.15 * z));
  }
}

export function drawIsoLotPrism(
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

  if (opts.shadow !== false && (opts.yBaseOff ?? 0) < 2 * z) {
    // 2-layer ground contact AO skirt + solar cast shadow
    fillQuad(
      ctx,
      proj(u0 - 0.04, v0 - 0.04, 0),
      proj(u1 + 0.05, v0 - 0.04, 0),
      proj(u1 + 0.05, v1 + 0.05, 0),
      proj(u0 - 0.04, v1 + 0.05, 0),
      'rgba(8, 14, 26, 0.22)'
    );
    const shOffU = clamp(heightPx * 0.022, 0.12, 0.55);
    const shOffV = clamp(heightPx * 0.012, 0.06, 0.32);
    const s1 = proj(u1, v0, 0);
    const s2 = proj(u1 + shOffU, v0 + shOffV, 0);
    const s3 = proj(u1 + shOffU, v1 + shOffV, 0);
    const s4 = proj(u1, v1, 0);
    fillQuad(ctx, s1, s2, s3, s4, `rgba(15, 23, 42, ${(0.22 + nightFactor * 0.08).toFixed(2)})`);
  }

  const isSkyRoof =
    topCol === '#e2e8f0' ||
    topCol === '#f1f5f9' ||
    topCol === '#f8fafc' ||
    topCol === '#dcfce7' ||
    topCol === '#e0f2fe' ||
    topCol === '#7dd3fc' ||
    topCol === '#bae6fd' ||
    topCol === '#a5f3fc' ||
    topCol === '#60a5fa' ||
    topCol === '#cbd5e1';
  const resolvedTopCol = isSkyRoof ? '#b8b2a6' : topCol;

  fillQuad(ctx, tL, tF, bF, bL, leftCol);
  fillQuad(ctx, tF, tR, bR, bF, rightCol);
  fillQuad(ctx, tB, tR, tF, tL, resolvedTopCol, opts.trimCol);

  // Subtle top cornice shadow band + ground contact darkening band for depth
  if (heightPx >= 7 * z && z >= 0.5) {
    const cornBand = Math.min(2.0 * z, heightPx * 0.08);
    fillQuad(
      ctx,
      tL,
      tF,
      [tF[0], tF[1] + cornBand],
      [tL[0], tL[1] + cornBand],
      'rgba(15, 23, 42, 0.14)'
    );
    fillQuad(
      ctx,
      tF,
      tR,
      [tR[0], tR[1] + cornBand],
      [tF[0], tF[1] + cornBand],
      'rgba(15, 23, 42, 0.22)'
    );
  }

  // Subtle NW crest highlight strip (key light 35 deg WNW)
  if (heightPx >= 4 * z && z >= 0.45) {
    ctx.strokeStyle = 'rgba(255, 250, 235, 0.34)';
    ctx.lineWidth = Math.max(0.55, 0.85 * z);
    ctx.beginPath();
    ctx.moveTo(tL[0], tL[1]);
    ctx.lineTo(tB[0], tB[1]);
    ctx.lineTo(tR[0], tR[1]);
    ctx.stroke();
  }

  ctx.strokeStyle = 'rgba(15, 23, 42, 0.44)';
  ctx.lineWidth = Math.max(0.75, 0.9 * z);
  ctx.beginPath();
  ctx.moveTo(tB[0], tB[1]);
  ctx.lineTo(tR[0], tR[1]);
  ctx.lineTo(bR[0], bR[1]);
  ctx.lineTo(bF[0], bF[1]);
  ctx.lineTo(bL[0], bL[1]);
  ctx.lineTo(tL[0], tL[1]);
  ctx.closePath();
  ctx.moveTo(tL[0], tL[1]);
  ctx.lineTo(tF[0], tF[1]);
  ctx.lineTo(tR[0], tR[1]);
  ctx.moveTo(tF[0], tF[1]);
  ctx.lineTo(bF[0], bF[1]);
  ctx.stroke();

  const du = Math.max(0.2, u1 - u0);
  const dv = Math.max(0.2, v1 - v0);

  const effectiveParapet =
    opts.parapetDeckCol ?? (isSkyRoof && du >= 0.42 && dv >= 0.42 ? '#4a5058' : undefined);
  if (effectiveParapet && du >= 0.42 && dv >= 0.42 && z >= 0.45) {
    const insU = Math.min(0.13, du * 0.14);
    const insV = Math.min(0.13, dv * 0.14);
    fillQuad(
      ctx,
      proj(u0 + insU, v0 + insV, yTop),
      proj(u1 - insU, v0 + insV, yTop),
      proj(u1 - insU, v1 - insV, yTop),
      proj(u0 + insU, v1 - insV, yTop),
      isSkyRoof && (opts.parapetDeckCol === '#cbd5e1' || opts.parapetDeckCol === '#86efac' || !opts.parapetDeckCol)
        ? '#4a5058'
        : effectiveParapet,
      'rgba(15, 23, 42, 0.35)',
      0.65
    );
  }

  const hasSnow = opts.snowCap ?? opts.season === 'Winter';
  if (hasSnow && du >= 0.18 && dv >= 0.18) {
    drawSnowRoofOverlay(ctx, proj, u0, v0, u1, v1, yTop, z, {
      insetU: opts.parapetDeckCol ? Math.min(0.11, du * 0.12) : Math.min(0.03, du * 0.07),
      insetV: opts.parapetDeckCol ? Math.min(0.11, dv * 0.12) : Math.min(0.03, dv * 0.07),
      eaveRim: true,
    });
  }

  if (opts.quoins && z >= 0.58 && heightPx >= 7 * z) {
    ctx.fillStyle = 'rgba(248, 250, 252, 0.65)';
    const steps = Math.min(8, Math.max(3, Math.floor(heightPx / (2.6 * z))));
    for (let i = 0; i < steps; i += 2) {
      const qy = yBase - ((i + 0.6) / steps) * heightPx;
      const qp = proj(u1, v1, qy);
      ctx.fillRect(qp[0] - 1.2 * z, qp[1] - 1.1 * z, 2.4 * z, 1.2 * z);
    }
  }

  const floors = opts.floors ?? 0;
  if (floors > 0 && heightPx >= 5.5 * z && z >= 0.45) {
    const density = opts.winDensity ?? 3.6;
    const colsL = Math.max(1, Math.round(du * density));
    const colsR = Math.max(1, Math.round(dv * density));
    const botPad = opts.arches || opts.awningCol ? 0.28 : 0.14;
    const topPad = 0.11;
    const usable = Math.max(0.25, 1 - topPad - botPad);

    if (opts.spandrelCol && floors >= 2) {
      ctx.strokeStyle = opts.spandrelCol;
      ctx.lineWidth = Math.max(0.55, 0.7 * z);
      ctx.beginPath();
      for (let f = 1; f < floors; f++) {
        const fy = yBase - heightPx * (botPad + (f / floors) * usable);
        const sL = proj(u0 + 0.02, v1, fy);
        const sF = proj(u1, v1, fy);
        const sR = proj(u1, v0 + 0.02, fy);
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
      // Recessed dark architectural slate-bronze daylight windows (replaces neon sky-blue glass)
      const isCyanDayGlass = (c?: string) =>
        c === '#bae6fd' || c === '#7dd3fc' || c === '#67e8f9' || c === '#a5f3fc' || c === '#e0f2fe' || c === '#38bdf8' || c === '#93c5fd';
      ctx.fillStyle = opts.dayGlassL && !isCyanDayGlass(opts.dayGlassL) ? opts.dayGlassL : '#2c3a47';
      ctx.beginPath();
      for (let f = 0; f < floors; f++) {
        const wBot = yBase - heightPx * (botPad + ((f + 0.18) / floors) * usable);
        const wTop = yBase - heightPx * (botPad + ((f + 0.78) / floors) * usable);
        for (let c = 0; c < colsL; c++) {
          pushWinL(u0 + ((c + 0.2) / colsL) * du, u0 + ((c + 0.8) / colsL) * du, wTop, wBot);
        }
      }
      ctx.fill();

      ctx.fillStyle = opts.dayGlassR && !isCyanDayGlass(opts.dayGlassR) ? opts.dayGlassR : '#1a2430';
      ctx.beginPath();
      for (let f = 0; f < floors; f++) {
        const wBot = yBase - heightPx * (botPad + ((f + 0.18) / floors) * usable);
        const wTop = yBase - heightPx * (botPad + ((f + 0.78) / floors) * usable);
        for (let c = 0; c < colsR; c++) {
          pushWinR(v0 + ((c + 0.2) / colsR) * dv, v0 + ((c + 0.8) / colsR) * dv, wTop, wBot);
        }
      }
      ctx.fill();
    } else {
      const pattern = opts.windowPattern ?? 'residential';
      // Warm multi-tone incandescent amber / honey / ivory room illumination (Plate 4)
      const warmCol = `rgba(253, 230, 138, ${clamp(0.84 + nightFactor * 0.16, 0.80, 0.98).toFixed(2)})`;
      const amberCol = `rgba(245, 158, 11, ${clamp(0.76 + nightFactor * 0.22, 0.74, 0.96).toFixed(2)})`;
      const ivoryCol = `rgba(254, 243, 199, ${clamp(0.74 + nightFactor * 0.24, 0.72, 0.95).toFixed(2)})`;
      const darkCol = '#18202c';

      if (pattern === 'strips') {
        for (const [bucket, col] of [
          [0, darkCol],
          [1, warmCol],
          [2, amberCol],
        ] as const) {
          ctx.fillStyle = col;
          ctx.beginPath();
          for (let f = 0; f < floors; f++) {
            const wBot = yBase - heightPx * (botPad + ((f + 0.18) / floors) * usable);
            const wTop = yBase - heightPx * (botPad + ((f + 0.78) / floors) * usable);
            const floorHash = ((seed * 19 + f * 31) >>> 0) % 5;
            const isTopCrown = f === floors - 1;
            const stripBucketL = isTopCrown ? 2 : floorHash === 0 ? 0 : floorHash <= 2 ? 2 : 1;
            const stripBucketR = isTopCrown ? 2 : floorHash === 1 ? 0 : floorHash <= 3 ? 2 : 1;

            if (stripBucketL === bucket) {
              pushWinL(u0 + du * 0.08, u1 - du * 0.08, wTop, wBot);
            }
            if (stripBucketR === bucket) {
              pushWinR(v0 + dv * 0.08, v1 - dv * 0.08, wTop, wBot);
            }
          }
          ctx.fill();
        }
      } else {
        for (const [bucket, col] of [
          [0, darkCol],
          [1, warmCol],
          [2, pattern === 'office' ? ivoryCol : amberCol],
        ] as const) {
          ctx.fillStyle = col;
          ctx.beginPath();
          for (let f = 0; f < floors; f++) {
            const wBot = yBase - heightPx * (botPad + ((f + 0.18) / floors) * usable);
            const wTop = yBase - heightPx * (botPad + ((f + 0.78) / floors) * usable);
            const floorLitCluster = ((seed * 13 + f * 29) >>> 0) % 4;
            for (let c = 0; c < colsL; c++) {
              let bL: number;
              if (pattern === 'checkerboard') {
                const chk = (f + c + (seed % 3)) % 3;
                const mask = ((seed * 17 + f * 11 + c * 7) >>> 0) % 5;
                bL = mask === 0 ? 0 : chk === 0 ? 2 : chk === 1 ? 1 : 0;
              } else if (pattern === 'office') {
                const spanHash = ((seed * 23 + f * 17 + Math.floor(c / 2) * 19) >>> 0) % 6;
                bL = floorLitCluster === 0 ? 0 : spanHash === 0 ? 0 : spanHash <= 3 ? 2 : 1;
              } else {
                const hL = ((seed * 31 + f * 17 + c * 13) >>> 0) % 7;
                bL = hL <= 1 ? 0 : hL === 2 ? 2 : 1;
              }
              if (bL === bucket) {
                pushWinL(u0 + ((c + 0.2) / colsL) * du, u0 + ((c + 0.8) / colsL) * du, wTop, wBot);
              }
            }
            for (let c = 0; c < colsR; c++) {
              let bR: number;
              if (pattern === 'checkerboard') {
                const chk = (f + c + 1 + (seed % 3)) % 3;
                const mask = ((seed * 19 + f * 13 + c * 11) >>> 0) % 5;
                bR = mask === 0 ? 0 : chk === 0 ? 2 : chk === 1 ? 1 : 0;
              } else if (pattern === 'office') {
                const spanHash = ((seed * 29 + f * 23 + Math.floor(c / 2) * 17 + 3) >>> 0) % 6;
                bR = floorLitCluster === 1 ? 0 : spanHash <= 1 ? 0 : spanHash <= 4 ? 2 : 1;
              } else {
                const hR = ((seed * 37 + f * 23 + c * 19 + 5) >>> 0) % 7;
                bR = hR <= 2 ? 0 : hR === 3 ? 2 : 1;
              }
              if (bR === bucket) {
                pushWinR(v0 + ((c + 0.2) / colsR) * dv, v0 + ((c + 0.8) / colsR) * dv, wTop, wBot);
              }
            }
          }
          ctx.fill();
        }
      }
    }

    if (opts.balconies && z >= 0.55 && floors >= 2) {
      ctx.strokeStyle = 'rgba(241, 245, 249, 0.72)';
      ctx.lineWidth = Math.max(0.65, 0.85 * z);
      ctx.beginPath();
      for (let f = 1; f < floors; f += 2) {
        const fy = yBase - heightPx * (botPad + ((f + 0.12) / floors) * usable);
        const b0 = proj(u0 + du * 0.18, v1 + 0.04, fy);
        const b1 = proj(u1 - du * 0.18, v1 + 0.04, fy);
        ctx.moveTo(b0[0], b0[1]);
        ctx.lineTo(b1[0], b1[1]);
      }
      ctx.stroke();
    }
  }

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

export function drawIsoLotGable(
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
    snowCap: false,
    shadow: opts.shadow,
  });
  const du = u1 - u0;
  const dv = v1 - v0;
  const yWall = -(opts.yBaseOff ?? 0) - wallH;
  const yRidge = yWall - roofH;
  const hasSnow = opts.snowCap ?? opts.season === 'Winter';

  if (du >= dv) {
    const vm = (v0 + v1) * 0.5;
    const r0 = proj(u0, vm, yRidge);
    const r1 = proj(u1, vm, yRidge);
    fillQuad(ctx, r0, r1, proj(u1, v1, yWall), proj(u0, v1, yWall), roofLightCol, 'rgba(15,23,42,0.45)', 0.8);
    fillQuad(ctx, proj(u0, v0, yWall), proj(u1, v0, yWall), r1, r0, roofDarkCol);

    if (hasSnow) {
      const insU = Math.min(0.03, du * 0.05);
      const eaveV = v1 - (v1 - vm) * 0.14;
      const backEaveV = v0 + (vm - v0) * 0.14;
      const yEaveSnow = yWall - roofH * 0.14;
      fillQuad(
        ctx,
        proj(u0 + insU, vm, yRidge - 0.25 * z),
        proj(u1 - insU, vm, yRidge - 0.25 * z),
        proj(u1 - insU, eaveV, yEaveSnow),
        proj(u0 + insU, eaveV, yEaveSnow),
        'rgba(248, 250, 252, 0.9)'
      );
      fillQuad(
        ctx,
        proj(u0 + insU, backEaveV, yEaveSnow),
        proj(u1 - insU, backEaveV, yEaveSnow),
        proj(u1 - insU, vm, yRidge - 0.25 * z),
        proj(u0 + insU, vm, yRidge - 0.25 * z),
        'rgba(203, 213, 225, 0.86)'
      );
      strokeLine(ctx, r0, r1, '#ffffff', Math.max(0.8, 1.05 * z));
      if (z >= 0.5) {
        strokeLine(ctx, proj(u0, v1, yWall), proj(u1, v1, yWall), '#f8fafc', Math.max(0.8, 1.1 * z));
      }
    }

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
    if (!hasSnow && z >= 0.6 && du >= 0.65) {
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

    if (hasSnow) {
      const insV = Math.min(0.03, dv * 0.05);
      const leftEaveU = u0 + (um - u0) * 0.14;
      const rightEaveU = u1 - (u1 - um) * 0.14;
      const yEaveSnow = yWall - roofH * 0.14;
      fillQuad(
        ctx,
        proj(leftEaveU, v0 + insV, yEaveSnow),
        proj(um, v0 + insV, yRidge - 0.25 * z),
        proj(um, v1 - insV, yRidge - 0.25 * z),
        proj(leftEaveU, v1 - insV, yEaveSnow),
        'rgba(248, 250, 252, 0.9)'
      );
      fillQuad(
        ctx,
        proj(um, v0 + insV, yRidge - 0.25 * z),
        proj(rightEaveU, v0 + insV, yEaveSnow),
        proj(rightEaveU, v1 - insV, yEaveSnow),
        proj(um, v1 - insV, yRidge - 0.25 * z),
        'rgba(203, 213, 225, 0.86)'
      );
      strokeLine(ctx, r0, r1, '#ffffff', Math.max(0.8, 1.05 * z));
      if (z >= 0.5) {
        strokeLine(ctx, proj(u1, v0, yWall), proj(u1, v1, yWall), '#cbd5e1', Math.max(0.8, 1.1 * z));
      }
    }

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
    if (!hasSnow && z >= 0.6 && dv >= 0.65) {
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
      { yBaseOff: (opts.yBaseOff ?? 0) + wallH + roofH * 0.45, shadow: false, snowCap: false }
    );
  }
}

export function drawIsoSawtoothBays(
  ctx: CanvasRenderingContext2D,
  proj: LotProj,
  u0: number,
  v0: number,
  u1: number,
  v1: number,
  bays: number,
  wallH: number,
  toothH: number,
  z: number,
  roofSlopeCol: string,
  skylightCol: string,
  wallLeftCol: string,
  wallRightCol: string,
  opts: LotPrismOpts = {},
  snowCap = false
): void {
  drawIsoLotPrism(ctx, proj, u0, v0, u1, v1, wallH, z, roofSlopeCol, wallLeftCol, wallRightCol, {
    ...opts,
    snowCap: false,
  });
  const yWall = -(opts.yBaseOff ?? 0) - wallH;
  const count = Math.max(1, bays);
  const stepU = (u1 - u0) / count;
  const hasSnow = snowCap || (opts.snowCap ?? opts.season === 'Winter');

  for (let i = 0; i < count; i++) {
    const bu0 = u0 + i * stepU + 0.02;
    const bu1 = u0 + (i + 1) * stepU - 0.02;
    const yPeak = yWall - toothH;
    // Asymmetric industrial north-light sawtooth roof: sloped slate/metal face + vertical glazed skylight face
    fillQuad(
      ctx,
      proj(bu0, v0, yWall),
      proj(bu1, v0, yPeak),
      proj(bu1, v1, yPeak),
      proj(bu0, v1, yWall),
      roofSlopeCol,
      'rgba(15, 23, 42, 0.42)',
      0.7
    );
    if (hasSnow) {
      const sU0 = bu0 + (bu1 - bu0) * 0.1;
      const ySnowLow = yWall - toothH * 0.1;
      fillQuad(
        ctx,
        proj(sU0, v0 + 0.02, ySnowLow),
        proj(bu1, v0 + 0.02, yPeak - 0.15 * z),
        proj(bu1, v1 - 0.02, yPeak - 0.15 * z),
        proj(sU0, v1 - 0.02, ySnowLow),
        'rgba(241, 245, 249, 0.88)'
      );
      strokeLine(ctx, proj(bu1, v0, yPeak), proj(bu1, v1, yPeak), '#ffffff', Math.max(0.7, 0.9 * z));
    }
    fillQuad(
      ctx,
      proj(bu1, v0, yPeak),
      proj(bu1, v0, yWall),
      proj(bu1, v1, yWall),
      proj(bu1, v1, yPeak),
      skylightCol,
      'rgba(15, 23, 42, 0.45)',
      0.7
    );
  }
}

export function drawLotRoofPenthouse(
  ctx: CanvasRenderingContext2D,
  proj: LotProj,
  u0: number,
  v0: number,
  u1: number,
  v1: number,
  roofY: number,
  z: number,
  nightFactor: number,
  kind: 'tank' | 'hvac' | 'helipad' | 'spire' | 'skylight' | 'solar'
): void {
  const cu = (u0 + u1) * 0.5;
  const cv = (v0 + v1) * 0.5;
  const du = Math.max(0.2, u1 - u0);
  const dv = Math.max(0.2, v1 - v0);

  if (kind === 'tank') {
    drawIsoLotPrism(
      ctx,
      proj,
      u0 + du * 0.14,
      v0 + dv * 0.14,
      u0 + du * 0.42,
      v0 + dv * 0.42,
      3.2 * z,
      z,
      '#cbd5e1',
      '#94a3b8',
      '#64748b',
      { yBaseOff: roofY, shadow: false }
    );
    const [tx, ty] = proj(u1 - du * 0.25, v1 - dv * 0.25, -roofY);
    ctx.fillStyle = '#8c5832';
    ctx.fillRect(tx - 2.1 * z, ty - 4.8 * z, 4.2 * z, 3.6 * z);
    ctx.fillStyle = '#334155';
    ctx.beginPath();
    ctx.moveTo(tx - 2.5 * z, ty - 4.8 * z);
    ctx.lineTo(tx, ty - 6.8 * z);
    ctx.lineTo(tx + 2.5 * z, ty - 4.8 * z);
    ctx.closePath();
    ctx.fill();
  } else if (kind === 'hvac') {
    drawIsoLotPrism(
      ctx,
      proj,
      cu - du * 0.22,
      cv - dv * 0.22,
      cu + du * 0.02,
      cv + dv * 0.02,
      2.3 * z,
      z,
      '#e2e8f0',
      '#cbd5e1',
      '#64748b',
      { yBaseOff: roofY, shadow: false }
    );
    drawIsoLotPrism(
      ctx,
      proj,
      cu + du * 0.08,
      cv + dv * 0.08,
      cu + du * 0.28,
      cv + dv * 0.28,
      1.9 * z,
      z,
      '#cbd5e1',
      '#94a3b8',
      '#475569',
      { yBaseOff: roofY, shadow: false }
    );
  } else if (kind === 'helipad') {
    const [hx, hy] = proj(cu, cv, -roofY);
    const rad = Math.max(4.5, Math.min(du, dv) * 7.5) * z;
    ctx.fillStyle = 'rgba(30, 41, 59, 0.85)';
    ctx.beginPath();
    ctx.ellipse(hx, hy, rad, rad * 0.5, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#facc15';
    ctx.lineWidth = Math.max(0.9, 1.25 * z);
    ctx.stroke();
    ctx.strokeStyle = '#f8fafc';
    ctx.beginPath();
    ctx.moveTo(hx - 2.2 * z, hy - 1.4 * z);
    ctx.lineTo(hx - 2.2 * z, hy + 1.4 * z);
    ctx.moveTo(hx + 2.2 * z, hy - 1.4 * z);
    ctx.lineTo(hx + 2.2 * z, hy + 1.4 * z);
    ctx.moveTo(hx - 2.2 * z, hy);
    ctx.lineTo(hx + 2.2 * z, hy);
    ctx.stroke();
  } else if (kind === 'skylight') {
    drawIsoLotGable(
      ctx,
      proj,
      u0 + du * 0.22,
      v0 + dv * 0.22,
      u1 - du * 0.22,
      v1 - dv * 0.22,
      1.2 * z,
      3.4 * z,
      z,
      nightFactor > 0.25 ? '#fde68a' : '#bae6fd',
      nightFactor > 0.25 ? '#f59e0b' : '#38bdf8',
      '#94a3b8',
      '#64748b',
      { yBaseOff: roofY, shadow: false }
    );
  } else if (kind === 'solar') {
    for (let i = 0; i < 2; i++) {
      const su0 = u0 + du * (0.18 + i * 0.36);
      const su1 = su0 + du * 0.28;
      fillQuad(
        ctx,
        proj(su0, v0 + dv * 0.2, -roofY - 1.2 * z),
        proj(su1, v0 + dv * 0.2, -roofY - 1.2 * z),
        proj(su1, v1 - dv * 0.2, -roofY - 0.3 * z),
        proj(su0, v1 - dv * 0.2, -roofY - 0.3 * z),
        '#0369a1',
        '#bae6fd',
        0.7 * z
      );
    }
  } else {
    drawIsoLotPrism(
      ctx,
      proj,
      cu - du * 0.18,
      cv - dv * 0.18,
      cu + du * 0.18,
      cv + dv * 0.18,
      4.2 * z,
      z,
      '#e2e8f0',
      '#94a3b8',
      '#475569',
      { yBaseOff: roofY, shadow: false }
    );
    const [sx0, sy0] = proj(cu, cv, -roofY - 4.2 * z);
    ctx.strokeStyle = '#e2e8f0';
    ctx.lineWidth = Math.max(0.9, 1.2 * z);
    ctx.beginPath();
    ctx.moveTo(sx0, sy0);
    ctx.lineTo(sx0, sy0 - 10.5 * z);
    ctx.stroke();
    ctx.fillStyle = nightFactor > 0.2 ? '#fb7185' : '#e11d48';
    ctx.beginPath();
    ctx.arc(sx0, sy0 - 11.0 * z, 1.35 * z, 0, Math.PI * 2);
    ctx.fill();
  }
}

export function drawFountain(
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

export function drawMiniTree(
  ctx: CanvasRenderingContext2D,
  tx: number,
  ty: number,
  r: number,
  z: number,
  season: string,
  variant: number
): void {
  const cr = r * z;
  ctx.fillStyle = 'rgba(10, 18, 12, 0.24)';
  ctx.beginPath();
  ctx.ellipse(tx + cr * 0.45, ty + 1.1 * z, cr * 0.95, cr * 0.44, 0.18, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = '#4a3222';
  ctx.fillRect(tx - 0.85 * z, ty - 2.4 * z, 1.7 * z, 3.4 * z);
  ctx.fillStyle = '#2d1c12';
  ctx.fillRect(tx, ty - 2.4 * z, 0.85 * z, 3.4 * z);

  if (Math.abs(variant) % 3 === 1) {
    const cDark = season === 'Winter' ? '#25423b' : season === 'Autumn' ? '#1f4428' : '#153a21';
    const cLight = season === 'Winter' ? '#4f7a6f' : season === 'Autumn' ? '#33693c' : '#286438';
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

      if (season === 'Winter') {
        const snowY = topY + (baseY - topY) * 0.48;
        const snowW = halfW * 0.52;
        ctx.beginPath();
        ctx.moveTo(tx, topY);
        ctx.lineTo(tx - snowW, snowY);
        ctx.lineTo(tx, snowY + snowW * 0.18);
        ctx.closePath();
        ctx.fillStyle = '#f8fafc';
        ctx.fill();

        ctx.beginPath();
        ctx.moveTo(tx, topY);
        ctx.lineTo(tx, snowY + snowW * 0.18);
        ctx.lineTo(tx + snowW, snowY);
        ctx.closePath();
        ctx.fillStyle = '#cbd5e1';
        ctx.fill();
      }
    }
    return;
  }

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

  const vIdx = Math.abs(variant) % palettes.length;
  const [cDeep, cDark, cMid, cHi, cTip] = palettes[vIdx];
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

  if (season === 'Winter') {
    ctx.fillStyle = 'rgba(248, 250, 252, 0.92)';
    ctx.beginPath();
    ctx.ellipse(tx - cr * 0.1, cy - cr * 0.56, Math.max(0.4, cr * 0.64), Math.max(0.3, cr * 0.34), -0.1, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = 'rgba(203, 213, 225, 0.85)';
    ctx.beginPath();
    ctx.ellipse(tx + cr * 0.26, cy - cr * 0.46, Math.max(0.35, cr * 0.42), Math.max(0.25, cr * 0.24), 0.15, 0, Math.PI * 2);
    ctx.fill();
  }
}

export function drawChimneySmoke(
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

export function drawBannerFlag(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  poleH: number,
  z: number,
  timeSec: number,
  color: string,
  seed = 0
): void {
  ctx.strokeStyle = '#cbd5e1';
  ctx.lineWidth = Math.max(0.75, 0.95 * z);
  ctx.beginPath();
  ctx.moveTo(x, y);
  ctx.lineTo(x, y - poleH);
  ctx.stroke();

  const wave = Math.sin(timeSec * 4.2 + seed) * 1.1 * z;
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(x, y - poleH);
  ctx.lineTo(x + 4.2 * z, y - poleH + 1.1 * z + wave);
  ctx.lineTo(x, y - poleH + 2.8 * z);
  ctx.closePath();
  ctx.fill();
}

export function drawGlowingBrazier(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  z: number,
  timeSec: number,
  flameCol = '#f97316'
): void {
  drawIsoCylinder(ctx, x, y, 2.0 * z, 1.0 * z, 2.2 * z, '#334155', '#64748b', '#1e293b');
  const flick = Math.sin(timeSec * 9.5 + x * 0.3) * 0.8 * z;
  ctx.fillStyle = flameCol;
  ctx.beginPath();
  ctx.moveTo(x - 1.5 * z, y - 2.2 * z);
  ctx.lineTo(x, y - 5.4 * z + flick);
  ctx.lineTo(x + 1.5 * z, y - 2.2 * z);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = '#fef08a';
  ctx.beginPath();
  ctx.arc(x, y - 3.0 * z, Math.max(0.5, 0.9 * z), 0, Math.PI * 2);
  ctx.fill();
}

export function drawFestivalLantern(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  z: number,
  color: string,
  nightFactor: number,
  timeSec = 0,
  phase = 0
): void {
  if (z < 0.45) return;
  const sway = Math.sin(timeSec * 2.8 + phase) * 0.45 * z;
  const lx = x + sway;
  const ly = y + 1.4 * z;

  if (nightFactor > 0.15) {
    ctx.fillStyle = `rgba(254, 240, 138, ${(0.28 + nightFactor * 0.38).toFixed(2)})`;
    ctx.beginPath();
    ctx.arc(lx, ly, Math.max(0.5, 3.2 * z), 0, Math.PI * 2);
    ctx.fill();
  }

  // Hanging cord
  strokeLine(ctx, [x, y], [lx, ly - 1.1 * z], '#334155', Math.max(0.5, 0.65 * z));

  // Paper lantern body
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.ellipse(lx, ly, Math.max(0.5, 1.35 * z), Math.max(0.6, 1.65 * z), 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = 'rgba(15, 23, 42, 0.45)';
  ctx.lineWidth = Math.max(0.45, 0.55 * z);
  ctx.stroke();

  // Warm inner core + dark caps
  ctx.fillStyle = nightFactor > 0.15 ? '#fef9c3' : 'rgba(254, 249, 195, 0.72)';
  ctx.beginPath();
  ctx.arc(lx, ly, Math.max(0.4, 0.75 * z), 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = '#1e293b';
  ctx.fillRect(lx - 0.75 * z, ly - 1.75 * z, 1.5 * z, 0.45 * z);
  ctx.fillRect(lx - 0.65 * z, ly + 1.4 * z, 1.3 * z, 0.4 * z);
}

export function drawFestivalBunting(
  ctx: CanvasRenderingContext2D,
  p0: [number, number],
  p1: [number, number],
  z: number,
  colors: readonly string[] = ['#f43f5e', '#facc15', '#38bdf8', '#34d399'],
  sagPx = 3.2,
  seed = 0
): void {
  if (z < 0.45) return;
  const dist = Math.hypot(p1[0] - p0[0], p1[1] - p0[1]);
  if (dist < 4) return;
  const mx = (p0[0] + p1[0]) * 0.5;
  const my = (p0[1] + p1[1]) * 0.5 + sagPx * z;

  ctx.strokeStyle = 'rgba(248, 250, 252, 0.85)';
  ctx.lineWidth = Math.max(0.55, 0.75 * z);
  ctx.beginPath();
  ctx.moveTo(p0[0], p0[1]);
  ctx.quadraticCurveTo(mx, my, p1[0], p1[1]);
  ctx.stroke();

  const flags = clamp(Math.floor(dist / (3.4 * z)), 3, 9);
  const flagDrop = 2.1 * z;
  for (let i = 0; i < flags; i++) {
    const t0 = (i + 0.15) / flags;
    const t1 = (i + 0.85) / flags;
    const tm = (t0 + t1) * 0.5;
    const bez = (t: number): [number, number] => {
      const omt = 1 - t;
      return [
        omt * omt * p0[0] + 2 * omt * t * mx + t * t * p1[0],
        omt * omt * p0[1] + 2 * omt * t * my + t * t * p1[1],
      ];
    };
    const a = bez(t0);
    const b = bez(t1);
    const m = bez(tm);
    ctx.fillStyle = colors[(i + Math.abs(seed)) % colors.length];
    ctx.beginPath();
    ctx.moveTo(a[0], a[1]);
    ctx.lineTo(b[0], b[1]);
    ctx.lineTo(m[0], m[1] + flagDrop);
    ctx.closePath();
    ctx.fill();
  }
}

export function drawFestivalArch(
  ctx: CanvasRenderingContext2D,
  pLeft: [number, number],
  pRight: [number, number],
  archH: number,
  z: number,
  primaryCol: string,
  accentCol: string,
  nightFactor: number,
  timeSec = 0
): void {
  if (z < 0.45) return;
  const lTop: [number, number] = [pLeft[0], pLeft[1] - archH];
  const rTop: [number, number] = [pRight[0], pRight[1] - archH];
  const mx = (lTop[0] + rTop[0]) * 0.5;
  const my = (lTop[1] + rTop[1]) * 0.5 - 3.6 * z;

  // Timber/gilded ceremonial pillars
  ctx.strokeStyle = '#f8fafc';
  ctx.lineWidth = Math.max(1.2, 1.6 * z);
  ctx.beginPath();
  ctx.moveTo(pLeft[0], pLeft[1]);
  ctx.lineTo(lTop[0], lTop[1]);
  ctx.moveTo(pRight[0], pRight[1]);
  ctx.lineTo(rTop[0], rTop[1]);
  ctx.stroke();

  // Pillar base blocks
  ctx.fillStyle = accentCol;
  ctx.fillRect(pLeft[0] - 1.2 * z, pLeft[1] - 1.5 * z, 2.4 * z, 1.6 * z);
  ctx.fillRect(pRight[0] - 1.2 * z, pRight[1] - 1.5 * z, 2.4 * z, 1.6 * z);

  // Curved garland arch beam
  ctx.strokeStyle = primaryCol;
  ctx.lineWidth = Math.max(1.6, 2.3 * z);
  ctx.beginPath();
  ctx.moveTo(lTop[0], lTop[1]);
  ctx.quadraticCurveTo(mx, my, rTop[0], rTop[1]);
  ctx.stroke();

  ctx.strokeStyle = accentCol;
  ctx.lineWidth = Math.max(0.7, 0.95 * z);
  ctx.beginPath();
  ctx.moveTo(lTop[0], lTop[1] - 1.1 * z);
  ctx.quadraticCurveTo(mx, my - 1.1 * z, rTop[0], rTop[1] - 1.1 * z);
  ctx.stroke();

  // Crest medallion at apex + hanging lanterns at pillar crowns
  const apexY = 0.25 * lTop[1] + 0.5 * my + 0.25 * rTop[1];
  ctx.fillStyle = '#fde047';
  ctx.beginPath();
  ctx.arc(mx, apexY, Math.max(0.6, 1.5 * z), 0, Math.PI * 2);
  ctx.fill();

  drawFestivalLantern(ctx, lTop[0], lTop[1] + 0.4 * z, z * 0.85, primaryCol, nightFactor, timeSec, 0.4);
  drawFestivalLantern(ctx, rTop[0], rTop[1] + 0.4 * z, z * 0.85, accentCol, nightFactor, timeSec, 1.9);
}

/**
 * Renders subtle district-wide architectural signature accents (Mediterranean terracotta eaves,
 * Art Deco brass spire ribs, modern glass sky sheen, or Pantheon marble/roof foliage).
 */
export function drawDistrictThemeAccent(
  ctx: CanvasRenderingContext2D,
  proj: LotProj,
  mw: number,
  mh: number,
  z: number,
  archTheme: DistrictArchTheme | undefined
): void {
  if (!archTheme || archTheme === 'auto_era' || z < 0.55) return;
  const pR = proj(mw - 0.08, 0.08);
  const pF = proj(mw - 0.08, mh - 0.08);
  const pL = proj(0.08, mh - 0.08);
  ctx.save();
  ctx.lineWidth = Math.max(0.8, 1.25 * z);
  if (archTheme === 'classical_mediterranean') {
    ctx.strokeStyle = 'rgba(217, 119, 6, 0.45)';
  } else if (archTheme === 'brick_art_deco') {
    ctx.strokeStyle = 'rgba(228, 184, 83, 0.55)';
  } else if (archTheme === 'glass_metropolis') {
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.48)';
  } else {
    ctx.strokeStyle = 'rgba(52, 211, 153, 0.52)';
  }
  ctx.beginPath();
  ctx.moveTo(pL[0], pL[1]);
  ctx.lineTo(pF[0], pF[1]);
  ctx.lineTo(pR[0], pR[1]);
  ctx.stroke();
  ctx.restore();
}
