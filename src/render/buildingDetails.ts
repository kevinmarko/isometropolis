import { drawFestivalBunting, drawFestivalLantern } from './architecture/archPrimitives.ts';
import { viewStepToWorldDelta } from './isoMath.ts';
import { drawAtlasGlow } from './textureAtlas.ts';
import { CameraRotation, DeityAspectId, MAP_SIZE, Season, StructureType, Tile, WorldContext } from '../types.ts';
import type { StyleEra } from './styleEra.ts';

export type LotProjFn = (u: number, v: number, yLift?: number) => [number, number];

export interface RoadFacingInfo {
  sw: boolean;
  se: boolean;
  nw: boolean;
  ne: boolean;
  isCornerLot: boolean;
  frontCornerStreet: boolean;
  preferredSide: 'left' | 'right' | 'both';
}

function isStreetTile(t: Tile | undefined): boolean {
  if (!t) return false;
  return (
    t.structure === 'road' ||
    t.structure === 'pedestrian_street' ||
    t.structure === 'bridge' ||
    t.structure === 'drawbridge' ||
    t.structure === 'gate'
  );
}

export function getRoadFacingInfo(
  state: Pick<WorldContext, 'tiles'>,
  t: Tile,
  rawW = 1,
  rawH = 1,
  rotation: CameraRotation = 0
): RoadFacingInfo {
  const ox = t.multiTileOrigin ? t.multiTileOrigin.x : t.x;
  const oy = t.multiTileOrigin ? t.multiTileOrigin.y : t.y;
  let sw = false;
  let se = false;
  let nw = false;
  let ne = false;

  const stepSw = viewStepToWorldDelta(0, 1, rotation);
  const stepSe = viewStepToWorldDelta(1, 0, rotation);
  const stepNw = viewStepToWorldDelta(-1, 0, rotation);
  const stepNe = viewStepToWorldDelta(0, -1, rotation);

  const outsideFootprint = (nx: number, ny: number): boolean =>
    nx >= 0 &&
    nx < MAP_SIZE &&
    ny >= 0 &&
    ny < MAP_SIZE &&
    (nx < ox || nx >= ox + rawW || ny < oy || ny >= oy + rawH);

  for (let dy = 0; dy < rawH; dy++) {
    const y = oy + dy;
    if (y < 0 || y >= MAP_SIZE) continue;
    for (let dx = 0; dx < rawW; dx++) {
      const x = ox + dx;
      if (x < 0 || x >= MAP_SIZE) continue;
      if (!sw && outsideFootprint(x + stepSw.dx, y + stepSw.dy) && isStreetTile(state.tiles[y + stepSw.dy]?.[x + stepSw.dx])) {
        sw = true;
      }
      if (!se && outsideFootprint(x + stepSe.dx, y + stepSe.dy) && isStreetTile(state.tiles[y + stepSe.dy]?.[x + stepSe.dx])) {
        se = true;
      }
      if (!nw && outsideFootprint(x + stepNw.dx, y + stepNw.dy) && isStreetTile(state.tiles[y + stepNw.dy]?.[x + stepNw.dx])) {
        nw = true;
      }
      if (!ne && outsideFootprint(x + stepNe.dx, y + stepNe.dy) && isStreetTile(state.tiles[y + stepNe.dy]?.[x + stepNe.dx])) {
        ne = true;
      }
    }
  }

  const isCornerLot = (sw && se) || (sw && nw) || (se && ne) || (nw && ne);
  const frontCornerStreet = sw && se;
  const preferredSide: 'left' | 'right' | 'both' =
    sw && se
      ? 'both'
      : sw
        ? 'left'
        : se
          ? 'right'
          : nw && !ne
            ? 'left'
            : ne && !nw
              ? 'right'
              : (ox + oy) % 2 === 0
                ? 'left'
                : 'right';

  return { sw, se, nw, ne, isCornerLot, frontCornerStreet, preferredSide };
}

/**
 * Draws a street-oriented walkway, cobblestone stoop, or concrete driveway apron
 * linking a 1x1 building parcel out to its adjacent street edge(s).
 */
export function drawStreetWalkwayOrDrive(
  ctx: CanvasRenderingContext2D,
  sx: number,
  sy: number,
  w: number,
  h: number,
  z: number,
  facing: RoadFacingInfo,
  style: 'walkway' | 'driveway' | 'plaza_steps'
): void {
  if (z < 0.5) return;
  const hw = w * 0.5;
  const hh = h * 0.5;
  const cy = sy + hh;
  const fill =
    style === 'driveway'
      ? 'rgba(71, 85, 105, 0.78)'
      : style === 'plaza_steps'
        ? 'rgba(241, 245, 249, 0.85)'
        : 'rgba(214, 211, 209, 0.82)';
  const trim = style === 'driveway' ? '#cbd5e1' : '#94a3b8';

  const drawArm = (dx: number, dy: number) => {
    const ex = sx + (dx - dy) * hw * 0.46;
    const ey = cy + (dx + dy) * hh * 0.46;
    const sx0 = sx + (dx - dy) * hw * 0.14;
    const sy0 = cy + (dx + dy) * hh * 0.14;
    const perpX = -(dx + dy) * (style === 'driveway' ? 2.6 : 1.7) * z;
    const perpY = (dx - dy) * (style === 'driveway' ? 1.3 : 0.85) * z;

    ctx.fillStyle = fill;
    ctx.beginPath();
    ctx.moveTo(sx0 - perpX, sy0 - perpY);
    ctx.lineTo(ex - perpX, ey - perpY);
    ctx.lineTo(ex + perpX, ey + perpY);
    ctx.lineTo(sx0 + perpX, sy0 + perpY);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = trim;
    ctx.lineWidth = Math.max(0.5, 0.65 * z);
    ctx.stroke();
  };

  if (facing.sw) drawArm(0, 1);
  if (facing.se) drawArm(1, 0);
  if (!facing.sw && !facing.se) {
    if (facing.nw) drawArm(-1, 0);
    else if (facing.ne) drawArm(0, -1);
  }
}

/**
 * Adds SC3000 limestone belt courses, cornice trim, and corner quoins onto an isometric box.
 */
export function drawFacadeCoursesAndQuoins(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  w: number,
  h: number,
  height: number,
  z: number,
  opts: {
    beltCol?: string;
    quoinCol?: string;
    bands?: number;
    quoins?: boolean;
  } = {}
): void {
  if (z < 0.52 || w < 8 || height < 5 * z) return;
  const hw = w * 0.5;
  const hh = h * 0.5;
  const beltCol = opts.beltCol ?? 'rgba(241, 245, 249, 0.58)';
  const bands = opts.bands ?? 2;

  ctx.strokeStyle = beltCol;
  ctx.lineWidth = Math.max(0.7, 0.95 * z);
  ctx.beginPath();
  for (let b = 1; b <= bands; b++) {
    const frac = b === bands ? 0.94 : b / (bands + 1);
    const yLift = height * frac;
    ctx.moveTo(cx - hw, cy + hh - yLift);
    ctx.lineTo(cx, cy + h - yLift);
    ctx.lineTo(cx + hw, cy + hh - yLift);
  }
  ctx.stroke();

  if (opts.quoins && z >= 0.62) {
    ctx.fillStyle = opts.quoinCol ?? 'rgba(248, 250, 252, 0.65)';
    const steps = Math.min(7, Math.max(3, Math.floor(height / (2.4 * z))));
    for (let i = 0; i < steps; i += 2) {
      const y0 = cy + h - ((i + 0.8) / steps) * height;
      ctx.fillRect(cx - 1.1 * z, y0, 2.2 * z, 1.1 * z);
    }
  }
}

/**
 * Renders a chamfered/cylindrical corner bay turret + conical copper/slate cap on corner-lot buildings.
 */
export function drawCornerTurret(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  h: number,
  height: number,
  z: number,
  wallLightCol: string,
  wallDarkCol: string,
  capLightCol: string,
  capDarkCol: string,
  litWin: boolean,
  snowCap = false
): void {
  if (z < 0.5) return;
  const tx = cx;
  const ty = cy + h + 0.6 * z;
  const rx = 2.6 * z;
  const ry = 1.35 * z;
  const tH = height * 1.06;

  // Left sunlit half of corner bay
  ctx.fillStyle = wallLightCol;
  ctx.beginPath();
  ctx.moveTo(tx - rx, ty - tH);
  ctx.lineTo(tx, ty + ry - tH);
  ctx.lineTo(tx, ty + ry);
  ctx.lineTo(tx - rx, ty);
  ctx.closePath();
  ctx.fill();

  // Right shaded half of corner bay
  ctx.fillStyle = wallDarkCol;
  ctx.beginPath();
  ctx.moveTo(tx, ty + ry - tH);
  ctx.lineTo(tx + rx, ty - tH);
  ctx.lineTo(tx + rx, ty);
  ctx.lineTo(tx, ty + ry);
  ctx.closePath();
  ctx.fill();

  // Turret windows
  const rows = Math.max(2, Math.min(5, Math.floor(tH / (3.4 * z))));
  ctx.fillStyle = litWin ? '#fde68a' : '#1e3a5f';
  for (let r = 0; r < rows; r++) {
    const wy = ty - ((r + 0.55) / rows) * (tH * 0.84) - 1.2 * z;
    ctx.fillRect(tx - 1.7 * z, wy, 1.1 * z, 1.3 * z);
    ctx.fillRect(tx + 0.6 * z, wy, 1.1 * z, 1.3 * z);
  }

  // Pointed conical/pyramidal corner spire
  const capTopY = ty - tH - 4.4 * z;
  ctx.fillStyle = capLightCol;
  ctx.beginPath();
  ctx.moveTo(tx - rx * 1.12, ty - tH);
  ctx.lineTo(tx, ty + ry * 1.12 - tH);
  ctx.lineTo(tx, capTopY);
  ctx.closePath();
  ctx.fill();

  ctx.fillStyle = capDarkCol;
  ctx.beginPath();
  ctx.moveTo(tx, ty + ry * 1.12 - tH);
  ctx.lineTo(tx + rx * 1.12, ty - tH);
  ctx.lineTo(tx, capTopY);
  ctx.closePath();
  ctx.fill();

  if (snowCap) {
    const eaveY = ty - tH;
    const sY = capTopY + (eaveY - capTopY) * 0.72;
    const sR = rx * 0.8;
    const sRy = ry * 0.8;
    ctx.fillStyle = 'rgba(248, 250, 252, 0.92)';
    ctx.beginPath();
    ctx.moveTo(tx - sR, sY);
    ctx.lineTo(tx, sY + sRy);
    ctx.lineTo(tx, capTopY);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = 'rgba(203, 213, 225, 0.88)';
    ctx.beginPath();
    ctx.moveTo(tx, sY + sRy);
    ctx.lineTo(tx + sR, sY);
    ctx.lineTo(tx, capTopY);
    ctx.closePath();
    ctx.fill();
  }

  ctx.strokeStyle = 'rgba(15, 23, 42, 0.5)';
  ctx.lineWidth = Math.max(0.6, 0.75 * z);
  ctx.beginPath();
  ctx.moveTo(tx - rx * 1.12, ty - tH);
  ctx.lineTo(tx, capTopY);
  ctx.lineTo(tx + rx * 1.12, ty - tH);
  ctx.stroke();
}

/**
 * Renders illuminated commercial blade/marquee signage at dusk/night and Age IV+ rooftop solar panels.
 */
export function drawBuildingTechAndSignage(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  w: number,
  h: number,
  height: number,
  z: number,
  era: StyleEra,
  nightFactor: number,
  timeSec: number,
  opts: {
    neonSign?: boolean;
    rooftopBillboard?: boolean;
    solarRoof?: boolean;
    seed?: number;
  }
): void {
  if (z < 0.5) return;
  const seed = opts.seed ?? 7;
  const neonPalette = ['#38bdf8', '#f43f5e', '#facc15', '#a855f7', '#34d399'];
  const signCol = neonPalette[seed % neonPalette.length];
  const altCol = neonPalette[(seed + 2) % neonPalette.length];

  if (opts.solarRoof && era >= 4 && w >= 12 * z) {
    const topY = cy - height + h * 0.42;
    for (const dx of [-2.8 * z, 2.2 * z]) {
      ctx.fillStyle = '#0369a1';
      ctx.strokeStyle = '#bae6fd';
      ctx.lineWidth = Math.max(0.55, 0.7 * z);
      ctx.beginPath();
      ctx.moveTo(cx + dx - 2.4 * z, topY);
      ctx.lineTo(cx + dx + 1.8 * z, topY - 1.1 * z);
      ctx.lineTo(cx + dx + 2.4 * z, topY + 0.8 * z);
      ctx.lineTo(cx + dx - 1.8 * z, topY + 1.9 * z);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    }
  }

  if (opts.neonSign && era >= 3) {
    const sy0 = cy + h * 0.72 - height * 0.62;
    const barH = Math.min(Math.max(4.5 * z, height * 0.4), 7.6 * z);
    const bx = cx + w * 0.24;
    const bw = 2.0 * z;

    // Bracket struts mounting blade sign to facade
    ctx.strokeStyle = '#1e293b';
    ctx.lineWidth = Math.max(0.7, 0.9 * z);
    ctx.beginPath();
    ctx.moveTo(bx - 1.4 * z, sy0 + 1.0 * z);
    ctx.lineTo(bx + 0.2 * z, sy0 + 1.0 * z);
    ctx.moveTo(bx - 1.4 * z, sy0 + barH - 1.0 * z);
    ctx.lineTo(bx + 0.2 * z, sy0 + barH - 1.0 * z);
    ctx.stroke();

    // Dual-layer high-luminance bloom so neon reads vividly through the night veil
    if (nightFactor > 0.18) {
      ctx.fillStyle = `${signCol}48`;
      ctx.beginPath();
      ctx.ellipse(bx + bw * 0.5, sy0 + barH * 0.5, 5.4 * z, barH * 0.95, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = `${signCol}70`;
      ctx.beginPath();
      ctx.ellipse(bx + bw * 0.5, sy0 + barH * 0.5, 2.8 * z, barH * 0.65, 0, 0, Math.PI * 2);
      ctx.fill();
    }

    // Dark backing housing + outer neon frame + blazing white inner tube
    ctx.fillStyle = '#0f172a';
    ctx.fillRect(bx - 0.2 * z, sy0 - 0.2 * z, bw + 0.4 * z, barH + 0.4 * z);
    ctx.save();
    ctx.globalAlpha = nightFactor > 0.18 ? 0.98 : 0.8;
    ctx.fillStyle = signCol;
    ctx.fillRect(bx, sy0, bw, barH);
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(bx + 0.48 * z, sy0 + 0.7 * z, 0.95 * z, Math.max(1.2 * z, barH - 1.4 * z));
    // Secondary accent marquee dot at crown of blade
    ctx.fillStyle = altCol;
    ctx.beginPath();
    ctx.arc(bx + bw * 0.5, sy0 - 0.9 * z, Math.max(0.45, 0.85 * z), 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  if (opts.rooftopBillboard && era >= 4) {
    const pulse = 0.86 + 0.14 * Math.sin(timeSec * 3.1 + seed);
    const topY = cy - height + h * 0.28;
    const dxIso = 5.4 * z;
    const dyIso = -2.7 * z; // Aligned along isometric NE/SW roof plane
    const boardH = 3.5 * z;
    const p0: [number, number] = [cx - dxIso * 0.5, topY + 0.6 * z];
    const p1: [number, number] = [cx + dxIso * 0.5, topY + 0.6 * z + dyIso];

    // Steel truss support legs & catwalk rail
    ctx.strokeStyle = '#475569';
    ctx.lineWidth = Math.max(0.75, 0.95 * z);
    ctx.beginPath();
    ctx.moveTo(p0[0] + 0.8 * z, p0[1] + 1.2 * z);
    ctx.lineTo(p0[0] + 0.8 * z, p0[1] - boardH - 0.8 * z);
    ctx.moveTo(p1[0] - 0.8 * z, p1[1] + 1.2 * z);
    ctx.lineTo(p1[0] - 0.8 * z, p1[1] - boardH - 0.8 * z);
    ctx.moveTo(p0[0] - 0.4 * z, p0[1] + 0.4 * z);
    ctx.lineTo(p1[0] + 0.4 * z, p1[1] + 0.4 * z);
    ctx.stroke();

    // Floodlight cones at night
    if (nightFactor > 0.2) {
      ctx.fillStyle = `rgba(254, 240, 138, ${(0.22 * nightFactor).toFixed(2)})`;
      for (const fx of [0.25, 0.75]) {
        const bx = p0[0] + (p1[0] - p0[0]) * fx;
        const by = p0[1] + (p1[1] - p0[1]) * fx;
        ctx.beginPath();
        ctx.moveTo(bx, by + 0.5 * z);
        ctx.lineTo(bx - 1.8 * z, by - boardH - 0.8 * z);
        ctx.lineTo(bx + 1.8 * z, by - boardH - 0.8 * z);
        ctx.closePath();
        ctx.fill();
      }
    }

    // Isometric angled billboard panel
    ctx.save();
    ctx.globalAlpha = nightFactor > 0.2 ? pulse : 0.92;
    ctx.beginPath();
    ctx.moveTo(p0[0], p0[1] - boardH - 0.6 * z);
    ctx.lineTo(p1[0], p1[1] - boardH - 0.6 * z);
    ctx.lineTo(p1[0], p1[1] - 0.6 * z);
    ctx.lineTo(p0[0], p0[1] - 0.6 * z);
    ctx.closePath();
    ctx.fillStyle = nightFactor > 0.2 ? '#090d16' : '#0f172a';
    ctx.fill();
    ctx.strokeStyle = nightFactor > 0.2 ? '#f8fafc' : '#cbd5e1';
    ctx.lineWidth = Math.max(0.65, 0.85 * z);
    ctx.stroke();

    // Animated multi-bar marquee graphics across the isometric billboard
    const barCount = 4;
    const animStep = Math.floor(timeSec * 2.4 + seed);
    for (let b = 0; b < barCount; b++) {
      const f0 = 0.1 + b * 0.21;
      const f1 = f0 + 0.14;
      const barFrac = 0.42 + 0.4 * Math.abs(Math.sin(timeSec * 2.2 + b * 1.1 + seed));
      const x0 = p0[0] + (p1[0] - p0[0]) * f0;
      const y0 = p0[1] + (p1[1] - p0[1]) * f0 - 1.1 * z;
      const x1 = p0[0] + (p1[0] - p0[0]) * f1;
      const y1 = p0[1] + (p1[1] - p0[1]) * f1 - 1.1 * z;
      const bh = boardH * 0.68 * barFrac;
      ctx.fillStyle = (b + animStep) % 3 === 0 ? '#ffffff' : b % 2 === 0 ? signCol : altCol;
      ctx.beginPath();
      ctx.moveTo(x0, y0);
      ctx.lineTo(x1, y1);
      ctx.lineTo(x1, y1 - bh);
      ctx.lineTo(x0, y0 - bh);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();
  }
}

/**
 * Adds striped parking bays with parked micro-cars, plaza benches, planters, and café umbrellas
 * onto multi-tile 2x1..3x3 complexes so large lots feel richly populated at street level.
 */
export function drawMultiTileLotMicroProps(
  ctx: CanvasRenderingContext2D,
  proj: LotProjFn,
  mw: number,
  mh: number,
  z: number,
  st: StructureType,
  nightFactor: number,
  bSeed: number,
  facing: RoadFacingInfo,
  opts?: {
    season?: Season;
    timeSec?: number;
    festivalActive?: boolean;
    deityAspect?: DeityAspectId | null;
  }
): void {
  if (z < 0.5) return;
  const season = opts?.season;
  const timeSec = opts?.timeSec ?? 0;

  const hasParking =
    st === 'warehouse' ||
    st === 'factory' ||
    st === 'workshop' ||
    st === 'hospital' ||
    st === 'emporium' ||
    st === 'market' ||
    st === 'office_tower' ||
    st === 'police_station' ||
    st === 'fire_station' ||
    st === 'train_station';

  if (hasParking) {
    // Place an asphalt parking strip along the outer street-facing apron (< 0.11 margin)
    // so it never collides with >= 0.12 perimeter building footprints.
    const alongSW = facing.sw || !facing.se;
    const edgeOffset = st === 'train_station' ? 0.085 : 0.11;
    const slots = Math.min(4, Math.max(2, (alongSW ? mw : mh) * 2));
    const carPalette = ['#ef4444', '#38bdf8', '#f59e0b', '#e2e8f0', '#10b981', '#6366f1'];

    for (let i = 0; i < slots; i++) {
      const tPos = 0.18 + (i / slots) * ((alongSW ? mw : mh) - 0.36);
      const u = alongSW ? tPos : mw - edgeOffset;
      const v = alongSW ? mh - edgeOffset : tPos;
      const [sx0, sy0] = proj(u, v);
      const [sx1, sy1] = alongSW ? proj(u + 0.16, v) : proj(u, v + 0.16);

      // White stall divider tick
      ctx.strokeStyle = 'rgba(248, 250, 252, 0.65)';
      ctx.lineWidth = Math.max(0.6, 0.75 * z);
      ctx.beginPath();
      ctx.moveTo(sx0, sy0);
      ctx.lineTo(sx0 - 2.0 * z, sy0 - 1.1 * z);
      ctx.stroke();

      // Deterministically park micro-cars in ~70% of stalls
      if (((bSeed + i * 13) % 10) < 7) {
        const cx = (sx0 + sx1) * 0.5;
        const cy = (sy0 + sy1) * 0.5 - 0.6 * z;
        const carCol =
          st === 'fire_station'
            ? '#dc2626'
            : st === 'police_station'
              ? '#1d4ed8'
              : st === 'hospital' && i === 0
                ? '#f8fafc'
                : carPalette[(bSeed + i * 7) % carPalette.length];
        ctx.fillStyle = 'rgba(15, 23, 42, 0.35)';
        ctx.fillRect(cx - 1.9 * z, cy + 0.4 * z, 3.8 * z, 1.5 * z);
        ctx.fillStyle = carCol;
        ctx.fillRect(cx - 1.8 * z, cy - 1.0 * z, 3.6 * z, 1.8 * z);
        ctx.fillStyle = '#bae6fd';
        ctx.fillRect(cx - 0.9 * z, cy - 1.6 * z, 1.8 * z, 0.9 * z);
        if (st === 'hospital' && i === 0) {
          ctx.fillStyle = '#dc2626';
          ctx.fillRect(cx - 0.5 * z, cy - 0.7 * z, 1.0 * z, 0.9 * z);
        } else if (nightFactor > 0.35 && i % 2 === 0) {
          ctx.fillStyle = '#fef08a';
          ctx.fillRect(cx + 1.5 * z, cy - 0.5 * z, 0.8 * z, 0.8 * z);
        }
      }
    }
  }

  const hasPlazaFurniture =
    st === 'university' ||
    st === 'academy' ||
    st === 'school' ||
    st === 'town_hall' ||
    st === 'bank' ||
    st === 'tavern' ||
    st === 'park' ||
    st === 'apartment' ||
    st === 'office_tower' ||
    st === 'train_station';

  if (hasPlazaFurniture && mw * mh >= 2) {
    // Ornate plaza lampposts + benches/café umbrellas at outer 0.09 plaza corners
    // (clear of >= 0.12 building footprints)
    const cornerPad = 0.09;
    const corners: [number, number][] = [
      [cornerPad, mh - cornerPad],
      [mw - cornerPad, cornerPad],
      [mw - cornerPad, mh - cornerPad],
    ];
    const lampPts: [number, number][] = [];
    for (let idx = 0; idx < corners.length; idx++) {
      const [cu, cv] = corners[idx];
      const [px, py] = proj(cu, cv);
      lampPts.push([px, py - 4.5 * z]);

      // Warm radial night glow pool under wrought-iron plaza lamp (cached atlas sprite)
      if (nightFactor > 0.2) {
        drawAtlasGlow(ctx, 'amber', px, py, 6.4 * z, 0.36 * nightFactor);
      }

      // Wrought-iron plaza lamp
      ctx.fillStyle = '#334155';
      ctx.fillRect(px - 0.5 * z, py - 4.5 * z, 1.0 * z, 4.5 * z);
      ctx.fillStyle = nightFactor > 0.2 ? '#fef08a' : '#f8fafc';
      ctx.beginPath();
      ctx.arc(px, py - 4.8 * z, (nightFactor > 0.2 ? 1.85 : 1.1) * z, 0, Math.PI * 2);
      ctx.fill();

      // Winter snow cap on lamp lantern dome
      if (season === 'Winter') {
        ctx.fillStyle = '#f8fafc';
        ctx.beginPath();
        ctx.arc(px, py - 5.3 * z, Math.max(0.45, 1.15 * z), Math.PI, 0);
        ctx.fill();
      }

      // Café umbrella on commercial/tavern/office plazas, wooden bench on civic/residential
      if ((st === 'tavern' || st === 'office_tower') && idx === 2) {
        ctx.fillStyle = idx % 2 === 0 ? '#e11d48' : '#0284c7';
        ctx.beginPath();
        ctx.arc(px - 3.2 * z, py - 2.6 * z, 2.5 * z, Math.PI, 0);
        ctx.fill();
        if (season === 'Winter') {
          ctx.fillStyle = '#f8fafc';
          ctx.beginPath();
          ctx.arc(px - 3.2 * z, py - 3.2 * z, 1.7 * z, Math.PI * 1.1, -Math.PI * 0.1);
          ctx.fill();
        }
        ctx.fillStyle = '#475569';
        ctx.fillRect(px - 3.5 * z, py - 2.6 * z, 0.6 * z, 2.5 * z);
      } else if (idx === 0) {
        ctx.fillStyle = '#78350f';
        ctx.fillRect(px + 1.6 * z, py - 1.2 * z, 3.0 * z, 1.1 * z);
        if (season === 'Winter') {
          ctx.fillStyle = '#f8fafc';
          ctx.fillRect(px + 1.6 * z, py - 1.45 * z, 3.0 * z, 0.45 * z);
        }
      }
    }

    if (opts?.festivalActive && lampPts.length >= 3) {
      const festColors = ['#f43f5e', '#facc15', '#38bdf8', '#34d399'];
      drawFestivalBunting(ctx, lampPts[0], lampPts[2], z, festColors, 2.8, bSeed);
      drawFestivalBunting(ctx, lampPts[2], lampPts[1], z, festColors, 2.8, bSeed + 3);
      drawFestivalLantern(ctx, lampPts[0][0], lampPts[0][1] + 0.5 * z, z * 0.8, '#f43f5e', nightFactor, timeSec, 0.3);
      drawFestivalLantern(ctx, lampPts[2][0], lampPts[2][1] + 0.5 * z, z * 0.8, '#facc15', nightFactor, timeSec, 1.6);
      drawFestivalLantern(ctx, lampPts[1][0], lampPts[1][1] + 0.5 * z, z * 0.8, '#38bdf8', nightFactor, timeSec, 2.9);
    }
  }
}
