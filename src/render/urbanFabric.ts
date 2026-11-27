import {
  drawFestivalArch,
  drawFestivalBunting,
  drawFestivalLantern,
  drawMiniTree,
  fillQuad,
  strokeLine,
} from './architecture/archPrimitives.ts';
import { getEffectiveRoadStyle, getStructureZoneCategory } from '../sim/constants.ts';
import { WorldState } from '../sim/engine.ts';
import {
  CameraRotation,
  CameraState,
  Coord,
  SurveyGridMode,
  TILE_H,
  Tile,
  ToolId,
} from '../types.ts';
import { inBounds, tileToScreenElevated, viewStepToWorldDelta } from './isoMath.ts';
import { drawAtlasGlow } from './textureAtlas.ts';
import { tileStyleEra } from './styleEra.ts';

function isoPt(
  sx: number,
  sy: number,
  w: number,
  h: number,
  u: number,
  v: number,
  yLift = 0
): [number, number] {
  return [sx + (u - v) * w * 0.5, sy + h * 0.5 + (u + v) * h * 0.5 + yLift];
}

export function getViewNeighbor(
  state: Pick<WorldState, 'tiles'>,
  tx: number,
  ty: number,
  du: number,
  dv: number,
  rot: CameraRotation
): Tile | undefined {
  const { dx, dy } = viewStepToWorldDelta(du, dv, rot);
  const nx = tx + dx;
  const ny = ty + dy;
  return inBounds(nx, ny) ? state.tiles[ny][nx] : undefined;
}

export function computeSurveyGridAlpha(
  gridMode: SurveyGridMode,
  activeTool: ToolId,
  t: Tile,
  hoverTile: Coord | null
): { alpha: number; isMajor4x4: boolean } {
  const isMajor4x4 = t.x % 4 === 0 || t.y % 4 === 0;
  if (gridMode === 'off') {
    return { alpha: 0, isMajor4x4 };
  }
  const isWater = t.terrain === 'water' || t.terrain === 'deep_water';
  if (gridMode === 'full') {
    return { alpha: isWater ? 0.06 : isMajor4x4 ? 0.34 : 0.2, isMajor4x4 };
  }

  // 'build' mode: clean organic landscape normally; crisp cursor halo when building/zoning!
  const isBuildOrZoneTool =
    activeTool !== 'inspect' && activeTool !== 'pan' && activeTool !== 'command_units';
  if (!isBuildOrZoneTool) {
    return { alpha: 0, isMajor4x4: false };
  }
  if (!hoverTile) {
    return { alpha: isWater ? 0.03 : 0.1, isMajor4x4 };
  }
  const dist = Math.hypot(t.x - hoverTile.x, t.y - hoverTile.y);
  if (dist > 14) return { alpha: 0, isMajor4x4: false };
  const falloff = Math.max(0, 1 - dist / 14);
  const base = isWater ? 0.08 : isMajor4x4 ? 0.44 : 0.24;
  return { alpha: base * falloff, isMajor4x4 };
}

function isUrbanStructure(t: Tile | undefined): boolean {
  if (!t) return false;
  const st = t.structure;
  return (
    st !== 'none' &&
    st !== 'ruins' &&
    st !== 'farm' &&
    st !== 'lumber_camp' &&
    st !== 'mine' &&
    st !== 'wall' &&
    st !== 'sea_fort' &&
    st !== 'dock' &&
    st !== 'bridge' &&
    st !== 'rail_bridge'
  );
}

function isStreetNeighbor(t: Tile | undefined): boolean {
  if (!t) return false;
  return (
    t.structure === 'road' ||
    t.structure === 'pedestrian_street' ||
    t.structure === 'bridge' ||
    t.structure === 'drawbridge' ||
    t.structure === 'gate'
  );
}

function isCanalWaterConn(t: Tile | undefined): boolean {
  if (!t) return false;
  return (
    t.terrain === 'water' ||
    t.terrain === 'deep_water' ||
    t.structure === 'canal' ||
    t.structure === 'drawbridge' ||
    t.structure === 'dock' ||
    t.structure === 'ferry_terminal' ||
    t.structure === 'cargo_seaport'
  );
}

/**
 * Renders cut-stone canal embankments, coping rims, mooring bollards, and shore
 * transitions aligned to adjacent water / canal / drawbridge / harbor tiles.
 */
export function drawCanalMasonryApron(
  ctx: CanvasRenderingContext2D,
  state: WorldState,
  t: Tile,
  sx: number,
  sy: number,
  tileW: number,
  tileH: number,
  z: number,
  rot: CameraRotation,
  nightFactor: number,
  timeSec: number
): void {
  if (t.terrain === 'lava' || z < 0.35) return;
  const nN = getViewNeighbor(state, t.x, t.y, 0, -1, rot);
  const nS = getViewNeighbor(state, t.x, t.y, 0, 1, rot);
  const nW = getViewNeighbor(state, t.x, t.y, -1, 0, rot);
  const nE = getViewNeighbor(state, t.x, t.y, 1, 0, rot);

  const connN = isCanalWaterConn(nN);
  const connS = isCanalWaterConn(nS);
  const connW = isCanalWaterConn(nW);
  const connE = isCanalWaterConn(nE);

  const isWinter = state.season === 'Winter';
  const sunlitCoping = isWinter ? '#e2e8f0' : '#cbd5e1';
  const shadedCoping = isWinter ? '#cbd5e1' : '#94a3b8';
  const sunlitWall = '#94a3b8';
  const shadedWall = '#475569';
  const wallDrop = 2.4 * z;
  const copingLift = -1.15 * z;

  const drawBankQuay = (
    u0: number,
    v0: number,
    u1: number,
    v1: number,
    inwardU: number,
    inwardV: number,
    sunlit: boolean
  ): void => {
    const aOut = isoPt(sx, sy, tileW, tileH, u0, v0, copingLift);
    const bOut = isoPt(sx, sy, tileW, tileH, u1, v1, copingLift);
    const bIn = isoPt(sx, sy, tileW, tileH, u1 + inwardU, v1 + inwardV, copingLift);
    const aIn = isoPt(sx, sy, tileW, tileH, u0 + inwardU, v0 + inwardV, copingLift);
    fillQuad(ctx, aOut, bOut, bIn, aIn, sunlit ? sunlitCoping : shadedCoping, '#334155', 0.55 * z);

    // Vertical cut-stone retaining face dropping toward the water channel
    const aBot = isoPt(sx, sy, tileW, tileH, u0 + inwardU, v0 + inwardV, wallDrop);
    const bBot = isoPt(sx, sy, tileW, tileH, u1 + inwardU, v1 + inwardV, wallDrop);
    fillQuad(ctx, aIn, bIn, bBot, aBot, sunlit ? sunlitWall : shadedWall, '#1e293b', 0.45 * z);

    if (z >= 0.72) {
      // Ashlar mortar joints along coping rim
      const midA = [(aIn[0] + bIn[0]) * 0.5, (aIn[1] + bIn[1]) * 0.5] as [number, number];
      const midOut = [(aOut[0] + bOut[0]) * 0.5, (aOut[1] + bOut[1]) * 0.5] as [number, number];
      strokeLine(ctx, midA, midOut, 'rgba(51, 65, 85, 0.45)', 0.65 * z);
    }
  };

  if (!connN) drawBankQuay(-0.5, -0.5, 0.5, -0.5, 0, 0.14, true);
  if (!connW) drawBankQuay(-0.5, -0.5, -0.5, 0.5, 0.14, 0, true);
  if (!connS) drawBankQuay(-0.5, 0.5, 0.5, 0.5, 0, -0.14, false);
  if (!connE) drawBankQuay(0.5, -0.5, 0.5, 0.5, -0.14, 0, false);

  // Drawbridge stone approach piers on street-connected axes
  if (t.structure === 'drawbridge') {
    const piers: Array<[number, number, boolean]> = [];
    if (isStreetNeighbor(nN)) piers.push([0, -0.44, true]);
    if (isStreetNeighbor(nS)) piers.push([0, 0.44, false]);
    if (isStreetNeighbor(nW)) piers.push([-0.44, 0, true]);
    if (isStreetNeighbor(nE)) piers.push([0.44, 0, false]);
    for (const [pu, pv, lit] of piers) {
      fillQuad(
        ctx,
        isoPt(sx, sy, tileW, tileH, pu - 0.14, pv - 0.14, -2.0 * z),
        isoPt(sx, sy, tileW, tileH, pu + 0.14, pv - 0.14, -2.0 * z),
        isoPt(sx, sy, tileW, tileH, pu + 0.14, pv + 0.14, -2.0 * z),
        isoPt(sx, sy, tileW, tileH, pu - 0.14, pv + 0.14, -2.0 * z),
        lit ? sunlitCoping : shadedCoping,
        '#334155',
        0.7 * z
      );
    }
  }

  // Mooring bollards & canal bank lanterns
  if (z >= 0.65) {
    const corners: Array<[number, number, boolean]> = [
      [-0.4, -0.4, !connN && !connW],
      [0.4, -0.4, !connN && !connE],
      [-0.4, 0.4, !connS && !connW],
      [0.4, 0.4, !connS && !connE],
    ];
    for (let i = 0; i < corners.length; i++) {
      const [cu, cv, hasBank] = corners[i];
      if (!hasBank) continue;
      const [bx, by] = isoPt(sx, sy, tileW, tileH, cu, cv, copingLift);
      ctx.fillStyle = '#1e293b';
      ctx.fillRect(bx - 0.85 * z, by - 1.6 * z, 1.7 * z, 1.8 * z);
      ctx.fillStyle = isWinter ? '#f8fafc' : '#94a3b8';
      ctx.fillRect(bx - 1.05 * z, by - 1.9 * z, 2.1 * z, 0.55 * z);
      if (nightFactor > 0.2 && (t.x + t.y + i) % 2 === 0) {
        const pulse = 0.85 + 0.15 * Math.sin(timeSec * 3.1 + t.x + i);
        const rad = Math.max(1.5, 5.2 * z * pulse);
        drawAtlasGlow(ctx, 'amber', bx, by - 1.5 * z, rad, 0.7 * nightFactor);
        ctx.fillStyle = '#fef9c3';
        ctx.beginPath();
        ctx.arc(bx, by - 2.1 * z, Math.max(0.5, 0.85 * z), 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }
}

/**
 * Renders festive street bunting, glowing hanging paper lanterns, and optional
 * decorative civic parade archways over streets/plazas during civ festivals.
 */
export function drawFestivalStreetDecor(
  ctx: CanvasRenderingContext2D,
  sx: number,
  sy: number,
  w: number,
  h: number,
  z: number,
  nightFactor: number,
  timeSec: number,
  civColor: string,
  civAccent: string,
  seed: number,
  drawArch = false
): void {
  if (z < 0.52) return;
  const sway = Math.sin(timeSec * 2.4 + seed * 0.7) * 0.7 * z;
  const pNW = isoPt(sx, sy, w, h, -0.36, -0.34, -8.5 * z);
  const pNE = isoPt(sx, sy, w, h, 0.36, -0.34, -8.5 * z);
  const pSW = isoPt(sx, sy, w, h, -0.36, 0.34, -8.5 * z);
  const pSE = isoPt(sx, sy, w, h, 0.36, 0.34, -8.5 * z);
  const palette = [civColor, civAccent, '#facc15', '#f43f5e', '#38bdf8'];

  // Corner festive poles
  for (const [pu, pv] of [
    [-0.36, -0.34],
    [0.36, 0.34],
  ] as const) {
    const base = isoPt(sx, sy, w, h, pu, pv);
    const top = isoPt(sx, sy, w, h, pu, pv, -8.8 * z);
    strokeLine(ctx, base, top, '#92400e', 1.0 * z);
  }

  // Diagonal overhead bunting + lanterns
  drawFestivalBunting(ctx, pNW, pSE, z, palette, 2.2 * z + sway * 0.4, seed);
  if (z >= 0.75) {
    drawFestivalBunting(ctx, pSW, pNE, z, palette, 1.8 * z - sway * 0.4, seed + 3);
  }

  for (let i = 1; i <= 2; i++) {
    const f = i / 3;
    const lx = pNW[0] + (pSE[0] - pNW[0]) * f;
    const ly = pNW[1] + (pSE[1] - pNW[1]) * f + Math.sin(f * Math.PI) * (2.2 * z) + 1.4 * z;
    drawFestivalLantern(ctx, lx, ly, z * 0.9, palette[(seed + i) % palette.length], nightFactor, timeSec, seed + i);
  }

  if (drawArch && z >= 0.65) {
    const aL = isoPt(sx, sy, w, h, -0.32, 0.32);
    const aR = isoPt(sx, sy, w, h, 0.32, -0.32);
    drawFestivalArch(ctx, aL, aR, 10.5 * z, z * 0.9, civColor, civAccent, nightFactor, timeSec);
  }
}

/**
 * Renders seamless context-matched ground planes under developed city lots (eliminating raw grass
 * seams between downtown buildings and curbs), rural hedgerows along farms, and automatic zero-cost
 * "Pocket Infill" (courtyards, café alleys, pocket parks, industrial yards) on enclosed 1x1 gap tiles.
 */
export function drawUrbanLotApronAndPocketInfill(
  ctx: CanvasRenderingContext2D,
  state: WorldState,
  t: Tile,
  sx: number,
  sy: number,
  tileW: number,
  tileH: number,
  z: number,
  rot: CameraRotation,
  nightFactor: number,
  timeSec: number
): void {
  if (t.terrain === 'lava') return;

  const st = t.structure;
  if (st === 'canal' || st === 'drawbridge') {
    drawCanalMasonryApron(ctx, state, t, sx, sy, tileW, tileH, z, rot, nightFactor, timeSec);
    return;
  }
  if (t.elevation <= 0) return;

  if (st === 'pedestrian_street' && t.ownerCivId !== null) {
    const civ = state.getCiv(t.ownerCivId);
    if (civ && (civ.festivalTimer ?? 0) > 0) {
      drawFestivalStreetDecor(
        ctx,
        sx,
        sy,
        tileW,
        tileH,
        z,
        nightFactor,
        timeSec,
        civ.color,
        civ.accentColor,
        t.x * 13 + t.y * 29,
        (t.x + t.y) % 5 === 0
      );
    }
  }

  const zCat = getStructureZoneCategory(st);
  const nN = getViewNeighbor(state, t.x, t.y, 0, -1, rot);
  const nS = getViewNeighbor(state, t.x, t.y, 0, 1, rot);
  const nW = getViewNeighbor(state, t.x, t.y, -1, 0, rot);
  const nE = getViewNeighbor(state, t.x, t.y, 1, 0, rot);

  // 1. Rural Farm Hedgerows & Dry-Stone Field Borders
  if (st === 'farm' && z >= 0.5) {
    const edges: Array<[Tile | undefined, [number, number], [number, number]]> = [
      [nN, isoPt(sx, sy, tileW, tileH, -0.48, -0.48), isoPt(sx, sy, tileW, tileH, 0.48, -0.48)],
      [nS, isoPt(sx, sy, tileW, tileH, -0.48, 0.48), isoPt(sx, sy, tileW, tileH, 0.48, 0.48)],
      [nW, isoPt(sx, sy, tileW, tileH, -0.48, -0.48), isoPt(sx, sy, tileW, tileH, -0.48, 0.48)],
      [nE, isoPt(sx, sy, tileW, tileH, 0.48, -0.48), isoPt(sx, sy, tileW, tileH, 0.48, 0.48)],
    ];
    const isStone = tileStyleEra(t.structureEra, t.x, t.y) >= 2;
    const hedgeCol = isStone
      ? state.season === 'Winter'
        ? '#94a3b8'
        : '#78716c'
      : state.season === 'Winter'
        ? '#64748b'
        : state.season === 'Autumn'
          ? (t.x + t.y) % 2 === 0
            ? '#b45309'
            : '#c2410c'
          : '#2f6f32';
    ctx.strokeStyle = hedgeCol;
    ctx.lineWidth = Math.max(1.1, 1.6 * z);
    for (const [nt, p0, p1] of edges) {
      if (!nt || nt.structure === 'farm') continue;
      ctx.beginPath();
      ctx.moveTo(p0[0], p0[1]);
      ctx.lineTo(p1[0], p1[1]);
      ctx.stroke();
      if (state.season === 'Winter') {
        ctx.strokeStyle = 'rgba(248, 250, 252, 0.85)';
        ctx.lineWidth = Math.max(0.6, 0.85 * z);
        ctx.beginPath();
        ctx.moveTo(p0[0], p0[1] - 0.7 * z);
        ctx.lineTo(p1[0], p1[1] - 0.7 * z);
        ctx.stroke();
        ctx.strokeStyle = hedgeCol;
        ctx.lineWidth = Math.max(1.1, 1.6 * z);
      } else if (!isStone && state.season === 'Spring' && z >= 0.75) {
        const mx = (p0[0] + p1[0]) * 0.5;
        const my = (p0[1] + p1[1]) * 0.5;
        ctx.fillStyle = '#fbcfe8';
        ctx.beginPath();
        ctx.arc(mx, my - 0.4 * z, Math.max(0.45, 0.7 * z), 0, Math.PI * 2);
        ctx.fill();
      }
    }
    return;
  }

  // 2. Seamless Urban Ground Aprons under Developed Buildings
  if (
    st !== 'none' &&
    st !== 'ruins' &&
    st !== 'road' &&
    st !== 'bridge' &&
    st !== 'rail_track' &&
    st !== 'rail_bridge' &&
    st !== 'pedestrian_street' &&
    st !== 'quay' &&
    st !== 'ferry_terminal' &&
    st !== 'cargo_seaport' &&
    st !== 'park' &&
    st !== 'wall' &&
    st !== 'gate' &&
    st !== 'aqueduct' &&
    st !== 'lumber_camp' &&
    st !== 'mine'
  ) {
    const isSuburbanHome = st === 'house' || st === 'villa' || st === 'mayors_manor';
    const isIndustrial =
      zCat === 'industrial' || st === 'power_plant' || st === 'recycling_center' || st === 'forge';

    let apronCol = state.season === 'Winter' ? 'rgba(226, 232, 240, 0.82)' : 'rgba(203, 213, 225, 0.76)';
    let trimCol = 'rgba(148, 163, 184, 0.42)';
    if (isSuburbanHome) {
      apronCol =
        state.season === 'Autumn'
          ? 'rgba(161, 98, 7, 0.36)'
          : state.season === 'Winter'
            ? 'rgba(226, 232, 240, 0.56)'
            : state.season === 'Spring'
              ? 'rgba(52, 168, 83, 0.44)'
              : 'rgba(52, 168, 83, 0.42)';
      trimCol =
        state.season === 'Winter'
          ? 'rgba(248, 250, 252, 0.65)'
          : state.season === 'Autumn'
            ? 'rgba(217, 119, 6, 0.44)'
            : state.season === 'Spring'
              ? 'rgba(251, 207, 232, 0.52)'
              : 'rgba(254, 243, 199, 0.48)';
    } else if (isIndustrial) {
      apronCol = 'rgba(100, 116, 139, 0.78)';
      trimCol = 'rgba(71, 85, 105, 0.55)';
    } else if (tileStyleEra(t.structureEra, t.x, t.y) <= 2) {
      apronCol = 'rgba(198, 182, 156, 0.76)';
      trimCol = 'rgba(140, 122, 98, 0.45)';
    } else if (zCat === 'commercial' || st === 'office_tower' || st === 'apartment') {
      apronCol = nightFactor > 0.3 ? 'rgba(148, 163, 184, 0.72)' : 'rgba(218, 225, 235, 0.84)';
      trimCol = 'rgba(148, 163, 184, 0.5)';
    }

    fillQuad(
      ctx,
      isoPt(sx, sy, tileW + 0.8, tileH + 0.8, -0.5, -0.5),
      isoPt(sx, sy, tileW + 0.8, tileH + 0.8, 0.5, -0.5),
      isoPt(sx, sy, tileW + 0.8, tileH + 0.8, 0.5, 0.5),
      isoPt(sx, sy, tileW + 0.8, tileH + 0.8, -0.5, 0.5),
      apronCol,
      trimCol,
      Math.max(0.5, 0.65 * z)
    );

    // Suburban backyard hedge / white picket fence on non-road edges of 1x1 homes
    if (isSuburbanHome && !t.multiTileOrigin && z >= 0.58) {
      const fenceCol = t.structure === 'villa' ? '#cbd5e1' : tileStyleEra(t.structureEra, t.x, t.y) >= 3 ? '#f8fafc' : '#92400e';
      ctx.strokeStyle = fenceCol;
      ctx.lineWidth = Math.max(0.8, 1.05 * z);
      if (!isStreetNeighbor(nS) && nS?.structure !== st) {
        const p0 = isoPt(sx, sy, tileW, tileH, -0.45, 0.45, -1.0 * z);
        const p1 = isoPt(sx, sy, tileW, tileH, 0.45, 0.45, -1.0 * z);
        ctx.beginPath();
        ctx.moveTo(p0[0], p0[1]);
        ctx.lineTo(p1[0], p1[1]);
        ctx.stroke();
      }
      if (!isStreetNeighbor(nE) && nE?.structure !== st) {
        const p0 = isoPt(sx, sy, tileW, tileH, 0.45, -0.45, -1.0 * z);
        const p1 = isoPt(sx, sy, tileW, tileH, 0.45, 0.45, -1.0 * z);
        ctx.beginPath();
        ctx.moveTo(p0[0], p0[1]);
        ctx.lineTo(p1[0], p1[1]);
        ctx.stroke();
      }
    }
    return;
  }

  // 3. Organic Pocket Infill on Unbuilt 1x1 Gap Tiles Surrounded by 3+ Urban Neighbors
  if (st === 'none' && t.zone === 'none' && t.elevation <= 2 && z >= 0.48) {
    const neighbors = [nN, nS, nW, nE];
    let urbanCount = 0;
    let comNeighbors = 0;
    let indNeighbors = 0;
    for (const nt of neighbors) {
      if (isUrbanStructure(nt) || isStreetNeighbor(nt)) {
        urbanCount++;
        if (nt) {
          const nc = getStructureZoneCategory(nt.structure);
          if (nc === 'commercial' || nt.structure === 'office_tower') comNeighbors++;
          else if (nc === 'industrial') indNeighbors++;
        }
      }
    }
    if (urbanCount < 3) return;

    const seed = (t.x * 17 + t.y * 31) % 7;
    if (indNeighbors >= 2) {
      // Industrial service alley: concrete pad + crates / pipe rack
      fillQuad(
        ctx,
        isoPt(sx, sy, tileW, tileH, -0.48, -0.48),
        isoPt(sx, sy, tileW, tileH, 0.48, -0.48),
        isoPt(sx, sy, tileW, tileH, 0.48, 0.48),
        isoPt(sx, sy, tileW, tileH, -0.48, 0.48),
        'rgba(100, 116, 139, 0.72)'
      );
      const [cx, cy] = isoPt(sx, sy, tileW, tileH, -0.1, 0.08);
      ctx.fillStyle = '#b45309';
      ctx.fillRect(cx - 3.2 * z, cy - 2.6 * z, 3.0 * z, 2.4 * z);
      ctx.fillStyle = '#0284c7';
      ctx.fillRect(cx + 0.6 * z, cy - 2.2 * z, 3.2 * z, 2.1 * z);
    } else if (comNeighbors >= 1) {
      // Cobblestone Café Courtyard & Bistro Umbrellas
      const cafePavCol =
        state.season === 'Winter' ? 'rgba(226, 232, 240, 0.86)' : 'rgba(214, 206, 194, 0.82)';
      fillQuad(
        ctx,
        isoPt(sx, sy, tileW, tileH, -0.48, -0.48),
        isoPt(sx, sy, tileW, tileH, 0.48, -0.48),
        isoPt(sx, sy, tileW, tileH, 0.48, 0.48),
        isoPt(sx, sy, tileW, tileH, -0.48, 0.48),
        cafePavCol,
        'rgba(148, 163, 184, 0.45)',
        0.6 * z
      );
      const umbrellaCols = ['#ef4444', '#0284c7', '#f59e0b', '#10b981'];
      for (let i = 0; i < 2; i++) {
        const [ux, uy] = isoPt(sx, sy, tileW, tileH, i === 0 ? -0.18 : 0.2, i === 0 ? 0.12 : -0.14);
        ctx.fillStyle = umbrellaCols[(seed + i) % umbrellaCols.length];
        ctx.beginPath();
        ctx.ellipse(ux, uy - 2.2 * z, Math.max(0.5, 2.8 * z), Math.max(0.4, 1.5 * z), 0, 0, Math.PI * 2);
        ctx.fill();
        if (state.season === 'Winter') {
          ctx.fillStyle = 'rgba(248, 250, 252, 0.88)';
          ctx.beginPath();
          ctx.ellipse(ux - 0.3 * z, uy - 2.5 * z, Math.max(0.4, 2.2 * z), Math.max(0.3, 0.9 * z), 0, 0, Math.PI * 2);
          ctx.fill();
        }
        if (nightFactor > 0.25) {
          ctx.fillStyle = 'rgba(253, 224, 71, 0.55)';
          ctx.beginPath();
          ctx.arc(ux, uy - 0.8 * z, Math.max(0.4, 1.1 * z), 0, Math.PI * 2);
          ctx.fill();
        }
      }
      if ((state.season === 'Spring' || state.season === 'Autumn') && z >= 0.72) {
        ctx.fillStyle = state.season === 'Spring' ? 'rgba(251, 207, 232, 0.85)' : 'rgba(217, 119, 6, 0.78)';
        for (let k = 0; k < 3; k++) {
          const [px, py] = isoPt(sx, sy, tileW, tileH, -0.25 + k * 0.22, 0.28 - k * 0.14);
          ctx.fillRect(px, py, 0.9 * z, 0.65 * z);
        }
      }
      const [tx, ty] = isoPt(sx, sy, tileW, tileH, -0.24, -0.22);
      drawMiniTree(ctx, tx, ty, 1.7, z, state.season, seed);
    } else {
      // Lush Pocket Park / Residential Courtyard Garden
      const pocketLawnCol =
        state.season === 'Winter'
          ? 'rgba(219, 230, 228, 0.58)'
          : state.season === 'Autumn'
            ? 'rgba(161, 98, 7, 0.38)'
            : state.season === 'Spring'
              ? 'rgba(74, 222, 128, 0.38)'
              : 'rgba(34, 197, 94, 0.34)';
      fillQuad(
        ctx,
        isoPt(sx, sy, tileW, tileH, -0.46, -0.46),
        isoPt(sx, sy, tileW, tileH, 0.46, -0.46),
        isoPt(sx, sy, tileW, tileH, 0.46, 0.46),
        isoPt(sx, sy, tileW, tileH, -0.46, 0.46),
        pocketLawnCol,
        'rgba(203, 213, 225, 0.55)',
        0.7 * z
      );
      // Criss-cross gravel garden path
      ctx.strokeStyle = state.season === 'Winter' ? 'rgba(241, 245, 249, 0.78)' : 'rgba(226, 232, 240, 0.65)';
      ctx.lineWidth = Math.max(0.8, 1.2 * z);
      const a0 = isoPt(sx, sy, tileW, tileH, -0.4, 0);
      const a1 = isoPt(sx, sy, tileW, tileH, 0.4, 0);
      const b0 = isoPt(sx, sy, tileW, tileH, 0, -0.4);
      const b1 = isoPt(sx, sy, tileW, tileH, 0, 0.4);
      ctx.beginPath();
      ctx.moveTo(a0[0], a0[1]);
      ctx.lineTo(a1[0], a1[1]);
      ctx.moveTo(b0[0], b0[1]);
      ctx.lineTo(b1[0], b1[1]);
      ctx.stroke();

      const [cx, cy] = isoPt(sx, sy, tileW, tileH, 0, 0);
      if (seed % 2 === 0) {
        // Mini courtyard basin
        ctx.fillStyle = '#cbd5e1';
        ctx.beginPath();
        ctx.ellipse(cx, cy, Math.max(0.5, 3.0 * z), Math.max(0.4, 1.5 * z), 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = state.season === 'Winter' ? '#bae6fd' : '#38bdf8';
        ctx.beginPath();
        ctx.ellipse(cx, cy - 0.2 * z, Math.max(0.4, 2.0 * z), Math.max(0.4, 1.0 * z), 0, 0, Math.PI * 2);
        ctx.fill();
      }
      if ((state.season === 'Autumn' || state.season === 'Spring') && z >= 0.7) {
        ctx.fillStyle = state.season === 'Autumn' ? '#d97706' : '#f9a8d4';
        for (let k = 0; k < 4; k++) {
          const [lx, ly] = isoPt(sx, sy, tileW, tileH, -0.28 + k * 0.18, (((k * 7 + seed) % 5) - 2) * 0.12);
          ctx.fillRect(lx, ly, 0.85 * z, 0.65 * z);
        }
      }
      const [t1x, t1y] = isoPt(sx, sy, tileW, tileH, -0.24, 0.22);
      const [t2x, t2y] = isoPt(sx, sy, tileW, tileH, 0.24, -0.22);
      drawMiniTree(ctx, t1x, t1y, 1.85, z, state.season, seed);
      drawMiniTree(ctx, t2x, t2y, 1.65, z, state.season, seed + 2);
      void timeSec;
    }
  }
}

/**
 * Enhances road geometry with Cul-de-Sac turnaround bulbs, swept 90° L-curve fillets,
 * 45° diagonal chamfers, Railroad Grade Crossings, Highway Overpasses, Curbside Bus Shelters,
 * and Mountain Tunnel Portals!
 */
export function drawRoadCurvesAndSpecialInfra(
  ctx: CanvasRenderingContext2D,
  state: WorldState,
  t: Tile,
  sx: number,
  sy: number,
  w: number,
  h: number,
  z: number,
  rot: CameraRotation,
  nN: boolean,
  nS: boolean,
  nW: boolean,
  nE: boolean,
  kCurb: number,
  kRoad: number,
  curbCol: string,
  roadColor: string,
  nightFactor: number,
  timeSec: number
): void {
  const armCount = (nN ? 1 : 0) + (nS ? 1 : 0) + (nW ? 1 : 0) + (nE ? 1 : 0);
  const style = getEffectiveRoadStyle(t);
  const cx = sx;
  const cy = sy + h * 0.5;

  // 1. Cul-de-Sac Circular Turnaround Bulb on 1-Arm Dead-End Streets
  if (armCount <= 1 && t.structure === 'road' && style !== 'highway') {
    const radX = Math.max(1.5, w * Math.min(0.36, kCurb * 1.28));
    const radY = radX * 0.5;
    ctx.fillStyle = curbCol;
    ctx.beginPath();
    ctx.ellipse(cx, cy, radX, radY, 0, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = roadColor;
    ctx.beginPath();
    ctx.ellipse(cx, cy, radX * 0.82, radY * 0.82, 0, 0, Math.PI * 2);
    ctx.fill();

    if ((style === 'tree_avenue' || style === 'bike_green' || t.level >= 2) && z >= 0.55) {
      ctx.fillStyle = '#cbd5e1';
      ctx.beginPath();
      ctx.ellipse(cx, cy, Math.max(0.6, radX * 0.28), Math.max(0.4, radY * 0.28), 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle =
        state.season === 'Winter'
          ? '#e2e8f0'
          : state.season === 'Autumn'
            ? '#b45309'
            : state.season === 'Spring'
              ? '#4ade80'
              : '#22c55e';
      ctx.beginPath();
      ctx.ellipse(cx, cy - 0.3 * z, Math.max(0.4, radX * 0.2), Math.max(0.4, radY * 0.2), 0, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // 2. Swept 90° L-Curve Fillets & 45° Diagonal Stair-Step Chamfer Smoothing
  const isBend = armCount === 2 && !((nN && nS) || (nW && nE));
  if (isBend && t.structure === 'road') {
    const du = nE ? 1 : -1;
    const dv = nS ? 1 : -1;
    // Inner elbow chamfer fills the harsh step and smoothly sweeps the curve!
    const pA = isoPt(sx, sy, w, h, du * 0.44, dv * kCurb * 0.85);
    const pB = isoPt(sx, sy, w, h, du * kCurb * 0.85, dv * 0.44);
    const pInner = isoPt(sx, sy, w, h, du * kCurb * 0.35, dv * kCurb * 0.35);
    fillQuad(ctx, pInner, pA, isoPt(sx, sy, w, h, du * 0.34, dv * 0.34), pB, curbCol);

    const rA = isoPt(sx, sy, w, h, du * 0.42, dv * kRoad * 0.82);
    const rB = isoPt(sx, sy, w, h, du * kRoad * 0.82, dv * 0.42);
    const rInner = isoPt(sx, sy, w, h, du * kRoad * 0.25, dv * kRoad * 0.25);
    fillQuad(ctx, rInner, rA, isoPt(sx, sy, w, h, du * 0.28, dv * 0.28), rB, roadColor);

    // Check if adjacent road tiles continue the diagonal stair-step -> extend 45° diagonal chamfer to tile edge!
    const ntU = getViewNeighbor(state, t.x, t.y, du, 0, rot);
    const ntV = getViewNeighbor(state, t.x, t.y, 0, dv, rot);
    if (ntU && ntV && isStreetNeighbor(ntU) && isStreetNeighbor(ntV)) {
      fillQuad(
        ctx,
        isoPt(sx, sy, w, h, du * 0.5, dv * 0.12),
        isoPt(sx, sy, w, h, du * 0.5, dv * 0.46),
        isoPt(sx, sy, w, h, du * 0.46, dv * 0.5),
        isoPt(sx, sy, w, h, du * 0.12, dv * 0.5),
        roadColor
      );
    }

    // Smooth curved yellow/white lane arc around the bend
    if (style !== 'dirt' && style !== 'cobble' && z >= 0.5) {
      const m1 = isoPt(sx, sy, w, h, du * 0.48, 0);
      const m2 = isoPt(sx, sy, w, h, 0, dv * 0.48);
      const ctrl = isoPt(sx, sy, w, h, du * 0.14, dv * 0.14);
      ctx.save();
      ctx.strokeStyle = style === 'highway' ? '#f8fafc' : '#fde047';
      ctx.lineWidth = Math.max(0.8, 1.05 * z);
      ctx.setLineDash([2.2 * z, 2.2 * z]);
      ctx.beginPath();
      ctx.moveTo(m1[0], m1[1]);
      ctx.quadraticCurveTo(ctrl[0], ctrl[1], m2[0], m2[1]);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.restore();
    }
  }

  // 3. Railroad Level Grade Crossing (Timber/Concrete Planks, Gleaming Rails & Flashing Crossing Gates!)
  if (t.hasRailCrossing && !t.hasOverpass) {
    const rN = Boolean(getViewNeighbor(state, t.x, t.y, 0, -1, rot)?.structure.startsWith('rail') || getViewNeighbor(state, t.x, t.y, 0, -1, rot)?.hasRailCrossing);
    const rS = Boolean(getViewNeighbor(state, t.x, t.y, 0, 1, rot)?.structure.startsWith('rail') || getViewNeighbor(state, t.x, t.y, 0, 1, rot)?.hasRailCrossing);
    const railAlongV = rN || rS || (!nN && !nS);

    // Timber/concrete grade apron
    if (railAlongV) {
      fillQuad(
        ctx,
        isoPt(sx, sy, w, h, -0.14, -0.5),
        isoPt(sx, sy, w, h, 0.14, -0.5),
        isoPt(sx, sy, w, h, 0.14, 0.5),
        isoPt(sx, sy, w, h, -0.14, 0.5),
        '#78350f'
      );
      ctx.strokeStyle = '#e2e8f0';
      ctx.lineWidth = Math.max(0.85, 1.1 * z);
      for (const ro of [-0.055, 0.055]) {
        const p0 = isoPt(sx, sy, w, h, ro, -0.5);
        const p1 = isoPt(sx, sy, w, h, ro, 0.5);
        ctx.beginPath();
        ctx.moveTo(p0[0], p0[1]);
        ctx.lineTo(p1[0], p1[1]);
        ctx.stroke();
      }
    } else {
      fillQuad(
        ctx,
        isoPt(sx, sy, w, h, -0.5, -0.14),
        isoPt(sx, sy, w, h, 0.5, -0.14),
        isoPt(sx, sy, w, h, 0.5, 0.14),
        isoPt(sx, sy, w, h, -0.5, 0.14),
        '#78350f'
      );
      ctx.strokeStyle = '#e2e8f0';
      ctx.lineWidth = Math.max(0.85, 1.1 * z);
      for (const ro of [-0.055, 0.055]) {
        const p0 = isoPt(sx, sy, w, h, -0.5, ro);
        const p1 = isoPt(sx, sy, w, h, 0.5, ro);
        ctx.beginPath();
        ctx.moveTo(p0[0], p0[1]);
        ctx.lineTo(p1[0], p1[1]);
        ctx.stroke();
      }
    }

    // Crossbuck post + alternating flashing red wig-wag signal!
    if (z >= 0.5) {
      const [gx, gy] = isoPt(sx, sy, w, h, -0.32, 0.32);
      ctx.strokeStyle = '#f8fafc';
      ctx.lineWidth = Math.max(0.8, 1.05 * z);
      ctx.beginPath();
      ctx.moveTo(gx, gy);
      ctx.lineTo(gx, gy - 5.8 * z);
      ctx.moveTo(gx - 1.6 * z, gy - 5.6 * z);
      ctx.lineTo(gx + 1.6 * z, gy - 3.8 * z);
      ctx.moveTo(gx + 1.6 * z, gy - 5.6 * z);
      ctx.lineTo(gx - 1.6 * z, gy - 3.8 * z);
      ctx.stroke();

      const blink = Math.floor(timeSec * 3.5 + t.x) % 2 === 0;
      ctx.fillStyle = blink ? '#ef4444' : '#7f1d1d';
      ctx.beginPath();
      ctx.arc(gx - 0.9 * z, gy - 3.2 * z, Math.max(0.45, 0.95 * z), 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = !blink ? '#ef4444' : '#7f1d1d';
      ctx.beginPath();
      ctx.arc(gx + 0.9 * z, gy - 3.2 * z, Math.max(0.45, 0.95 * z), 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // 4. Grade-Separated Highway Overpass Deck
  if (t.hasOverpass && z >= 0.45) {
    const deckLift = -5.2 * z;
    const spanAlongV = (nN && nS) || (!nW && !nE);
    // Concrete piers
    for (const [pu, pv] of [
      [-0.26, -0.26],
      [0.26, 0.26],
    ] as const) {
      const [px, py] = isoPt(sx, sy, w, h, pu, pv);
      ctx.fillStyle = '#64748b';
      ctx.fillRect(px - 1.3 * z, py + deckLift, 2.6 * z, -deckLift);
    }
    if (spanAlongV) {
      fillQuad(
        ctx,
        isoPt(sx, sy, w, h, -0.34, -0.5, deckLift),
        isoPt(sx, sy, w, h, 0.34, -0.5, deckLift),
        isoPt(sx, sy, w, h, 0.34, 0.5, deckLift),
        isoPt(sx, sy, w, h, -0.34, 0.5, deckLift),
        '#1e293b',
        '#cbd5e1',
        1.1 * z
      );
    } else {
      fillQuad(
        ctx,
        isoPt(sx, sy, w, h, -0.5, -0.34, deckLift),
        isoPt(sx, sy, w, h, 0.5, -0.34, deckLift),
        isoPt(sx, sy, w, h, 0.5, 0.34, deckLift),
        isoPt(sx, sy, w, h, -0.5, 0.34, deckLift),
        '#1e293b',
        '#cbd5e1',
        1.1 * z
      );
    }
  }

  // 5. Mountain Tunnel Stone/Concrete Portal Hood (View-Space Axis Aware)
  if (t.isTunnel && !t.tunnelTube && z >= 0.45) {
    const alongU = (nW || nE) && !(nN && nS);
    fillQuad(
      ctx,
      isoPt(sx, sy, w, h, -0.38, -0.38, -7.5 * z),
      isoPt(sx, sy, w, h, 0.38, -0.38, -7.5 * z),
      isoPt(sx, sy, w, h, 0.38, 0.38, -7.5 * z),
      isoPt(sx, sy, w, h, -0.38, 0.38, -7.5 * z),
      '#64748b',
      '#cbd5e1',
      0.9 * z
    );
    const pL = alongU ? isoPt(sx, sy, w, h, 0.38, -0.36) : isoPt(sx, sy, w, h, -0.36, 0.38);
    const pR = alongU ? isoPt(sx, sy, w, h, 0.38, 0.36) : isoPt(sx, sy, w, h, 0.36, 0.38);
    ctx.fillStyle = alongU ? '#334155' : '#475569';
    ctx.beginPath();
    ctx.moveTo(pL[0], pL[1]);
    ctx.lineTo(pL[0], pL[1] - 6.8 * z);
    ctx.lineTo(pR[0], pR[1] - 6.8 * z);
    ctx.lineTo(pR[0], pR[1]);
    ctx.closePath();
    ctx.fill();

    const mX = (pL[0] + pR[0]) * 0.5;
    const mY = (pL[1] + pR[1]) * 0.5;
    ctx.fillStyle = '#090d16';
    ctx.beginPath();
    ctx.ellipse(mX, mY - 1.2 * z, Math.max(0.8, 4.0 * z), Math.max(0.8, 3.6 * z), 0, Math.PI, 0);
    ctx.lineTo(mX + 4.0 * z, mY);
    ctx.lineTo(mX - 4.0 * z, mY);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = nightFactor > 0.2 ? '#fde047' : '#f59e0b';
    ctx.beginPath();
    ctx.arc(mX, mY - 4.2 * z, Math.max(0.4, 0.9 * z), 0, Math.PI * 2);
    ctx.fill();
  }

  // 6. Curbside Glass Bus Shelter
  if (t.hasBusStop && z >= 0.52) {
    const [bx, by] = isoPt(sx, sy, w, h, -0.34, 0.24);
    ctx.fillStyle = 'rgba(15, 23, 42, 0.72)';
    ctx.fillRect(bx - 2.4 * z, by - 3.6 * z, 4.8 * z, 3.2 * z);
    ctx.fillStyle = '#0ea5e9';
    ctx.fillRect(bx - 2.8 * z, by - 4.2 * z, 5.6 * z, 1.1 * z);
    if (state.season === 'Winter') {
      ctx.fillStyle = '#f8fafc';
      ctx.fillRect(bx - 2.7 * z, by - 4.55 * z, 5.4 * z, 0.65 * z);
    }
    ctx.fillStyle = nightFactor > 0.2 ? '#fef08a' : '#bae6fd';
    ctx.fillRect(bx - 1.9 * z, by - 3.0 * z, 3.8 * z, 2.0 * z);
    if (nightFactor > 0.2) {
      drawAtlasGlow(ctx, 'amber', bx, by - 1.8 * z, Math.max(1.5, 5.8 * z), 0.45 * nightFactor);
    }
  }

  // 7. Ornate Double-Arm Avenue Streetlamps & Plaza Lighting Halos
  if (
    t.structure === 'road' &&
    !t.isTunnel &&
    z >= 0.55 &&
    (style === 'tree_avenue' || (style === 'cobble' && t.level >= 2) || style === 'bus_tram') &&
    (t.x + t.y) % 2 === 0
  ) {
    const lampOffset = Math.min(0.41, kCurb + 0.08);
    const sidePairs: Array<[number, number]> =
      nW || nE ? [[-lampOffset * 0.4, -lampOffset], [lampOffset * 0.4, lampOffset]] : [[-lampOffset, -lampOffset * 0.4], [lampOffset, lampOffset * 0.4]];
    for (let i = 0; i < sidePairs.length; i++) {
      if (i === 1 && z < 0.85) continue;
      const [lu, lv] = sidePairs[i];
      const [lx, ly] = isoPt(sx, sy, w, h, lu, lv);
      const poleH = 6.2 * z;
      // Cast-iron post & base
      ctx.fillStyle = '#1e293b';
      ctx.fillRect(lx - 0.65 * z, ly - 0.9 * z, 1.3 * z, 1.0 * z);
      ctx.strokeStyle = '#334155';
      ctx.lineWidth = Math.max(0.7, 0.9 * z);
      ctx.beginPath();
      ctx.moveTo(lx, ly);
      ctx.lineTo(lx, ly - poleH);
      // Double arched scroll arms
      ctx.moveTo(lx - 1.5 * z, ly - poleH + 0.5 * z);
      ctx.quadraticCurveTo(lx, ly - poleH - 0.5 * z, lx + 1.5 * z, ly - poleH + 0.5 * z);
      ctx.stroke();

      const bLeftX = lx - 1.5 * z;
      const bRightX = lx + 1.5 * z;
      const bY = ly - poleH + 0.5 * z;

      if (nightFactor > 0.2) {
        const haloR = Math.max(2.0, 8.2 * z);
        drawAtlasGlow(ctx, 'amber', lx, ly, haloR, 0.42 * nightFactor);
        drawAtlasGlow(ctx, 'amber', lx, bY, Math.max(1.5, 4.8 * z), 0.65 * nightFactor);
      }

      ctx.fillStyle = nightFactor > 0.2 ? '#fef9c3' : '#e2e8f0';
      ctx.beginPath();
      ctx.arc(bLeftX, bY, Math.max(0.45, 0.72 * z), 0, Math.PI * 2);
      ctx.arc(bRightX, bY, Math.max(0.45, 0.72 * z), 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // 8. Civ Festival Street Bunting, Paper Lanterns & Parade Arches
  if (t.structure === 'road' && !t.isTunnel && t.ownerCivId !== null && style !== 'highway' && z >= 0.52) {
    const civ = state.getCiv(t.ownerCivId);
    if (civ && (civ.festivalTimer ?? 0) > 0) {
      drawFestivalStreetDecor(
        ctx,
        sx,
        sy,
        w,
        h,
        z,
        nightFactor,
        timeSec,
        civ.color,
        civ.accentColor,
        t.x * 19 + t.y * 37,
        (t.x + t.y) % 4 === 0
      );
    }
  }
}

/**
 * Renders continuous path-following Multi-Car Passenger/Freight Trains, Routed City Buses,
 * and Strolling Sidewalk Pedestrians so transit networks feel genuinely alive and connected!
 */
export function drawContinuousTransitAndPedestrians(
  ctx: CanvasRenderingContext2D,
  state: WorldState,
  cam: CameraState,
  vw: number,
  vh: number,
  nightFactor: number,
  timeSec: number
): void {
  const z = cam.zoom;
  if (z < 0.42) return;

  // 1. Continuous Multi-Car Trains & Routed City Buses along TransitLine paths
  for (let lIdx = 0; lIdx < state.transitLines.length; lIdx++) {
    const line = state.transitLines[lIdx];
    const path = line.path;
    if (!path || path.length < 3) continue;
    if (line.mode !== 'rail' && line.mode !== 'bus') continue;

    const maxSeg = path.length - 1;
    const speed = line.mode === 'rail' ? 2.4 : 1.75;
    const cycle = (((timeSec * speed) / maxSeg + lIdx * 0.37) % 2 + 2) % 2;
    const norm = cycle <= 1 ? cycle : 2 - cycle;
    const forward = cycle <= 1;
    const headFloat = norm * maxSeg;

    const samplePoint = (fIdx: number): { x: number; y: number; visible: boolean } => {
      const clamped = Math.max(0, Math.min(maxSeg - 0.001, fIdx));
      const i0 = Math.floor(clamped);
      const frac = clamped - i0;
      const p0 = path[i0];
      const p1 = path[Math.min(maxSeg, i0 + 1)];
      const e0 = state.tiles[p0.y]?.[p0.x]?.elevation ?? 1;
      const e1 = state.tiles[p1.y]?.[p1.x]?.elevation ?? 1;
      const s0 = tileToScreenElevated(p0.x, p0.y, e0, cam, vw, vh);
      const s1 = tileToScreenElevated(p1.x, p1.y, e1, cam, vw, vh);
      const sx = s0.x + (s1.x - s0.x) * frac;
      const sy = s0.y + (s1.y - s0.y) * frac + (TILE_H * z) / 2;
      const visible = sx >= -40 && sx <= vw + 40 && sy >= -40 && sy <= vh + 40;
      return { x: sx, y: sy, visible };
    };

    if (line.mode === 'rail') {
      // Locomotive + 2 Passenger/Freight Cars
      const cars = 3;
      for (let c = cars - 1; c >= 0; c--) {
        const offset = (forward ? -1 : 1) * c * 0.58;
        const pt = samplePoint(headFloat + offset);
        if (!pt.visible) continue;
        const ahead = samplePoint(headFloat + offset + (forward ? 0.25 : -0.25));
        const ang = Math.atan2(ahead.y - pt.y, ahead.x - pt.x);

        ctx.save();
        ctx.translate(pt.x, pt.y - 2.0 * z);
        ctx.rotate(ang);
        // Shadow
        ctx.fillStyle = 'rgba(15, 23, 42, 0.38)';
        ctx.fillRect(-4.2 * z, 0.8 * z, 8.4 * z, 2.6 * z);
        // Coach / Locomotive body
        ctx.fillStyle = c === 0 ? '#dc2626' : lIdx % 2 === 0 ? '#e2e8f0' : '#f59e0b';
        ctx.fillRect(-4.0 * z, -2.2 * z, 8.0 * z, 3.4 * z);
        ctx.fillStyle = c === 0 ? '#fde047' : '#38bdf8';
        ctx.fillRect(-2.8 * z, -1.6 * z, 5.6 * z, 1.2 * z);
        if (c === 0) {
          // Headlamp & directional forward light cone
          if (nightFactor > 0.2) {
            const coneLen = 19 * z;
            const beamGrad = ctx.createLinearGradient(4.0 * z, -0.5 * z, coneLen, -0.5 * z);
            beamGrad.addColorStop(0, `rgba(254, 249, 195, ${Math.min(0.95, 0.85 * nightFactor + 0.15)})`);
            beamGrad.addColorStop(0.45, `rgba(254, 240, 138, ${0.38 * nightFactor})`);
            beamGrad.addColorStop(1, 'rgba(254, 240, 138, 0)');
            ctx.fillStyle = beamGrad;
            ctx.beginPath();
            ctx.moveTo(4.0 * z, -1.2 * z);
            ctx.lineTo(coneLen, -5.2 * z);
            ctx.lineTo(coneLen, 4.2 * z);
            ctx.lineTo(4.0 * z, 0.2 * z);
            ctx.closePath();
            ctx.fill();
            ctx.fillStyle = '#ffffff';
          } else {
            ctx.fillStyle = '#fef08a';
          }
          ctx.beginPath();
          ctx.arc(4.2 * z, -0.5 * z, Math.max(0.5, 1.3 * z), 0, Math.PI * 2);
          ctx.fill();
        }
        if (c === cars - 1 && nightFactor > 0.2) {
          // Twin glowing red rear taillights on tail coach
          for (const tyOff of [-1.2 * z, 0.2 * z]) {
            ctx.fillStyle = `rgba(239, 68, 68, ${0.65 * nightFactor})`;
            ctx.beginPath();
            ctx.arc(-4.2 * z, tyOff, Math.max(0.8, 2.0 * z), 0, Math.PI * 2);
            ctx.fill();
            ctx.fillStyle = '#fecaca';
            ctx.beginPath();
            ctx.arc(-4.1 * z, tyOff, Math.max(0.4, 0.75 * z), 0, Math.PI * 2);
            ctx.fill();
          }
        }
        ctx.restore();
      }
    } else {
      // Routed City Bus / Articulated Coach
      const pt = samplePoint(headFloat);
      if (!pt.visible) continue;
      const ahead = samplePoint(headFloat + (forward ? 0.25 : -0.25));
      const ang = Math.atan2(ahead.y - pt.y, ahead.x - pt.x);

      ctx.save();
      ctx.translate(pt.x, pt.y - 1.5 * z);
      ctx.rotate(ang);
      ctx.fillStyle = 'rgba(15, 23, 42, 0.35)';
      ctx.fillRect(-3.4 * z, 0.7 * z, 6.8 * z, 2.2 * z);
      ctx.fillStyle = '#0284c7';
      ctx.fillRect(-3.2 * z, -1.9 * z, 6.4 * z, 2.9 * z);
      ctx.fillStyle = '#f8fafc';
      ctx.fillRect(-3.0 * z, -2.1 * z, 6.0 * z, 0.8 * z);
      ctx.fillStyle = nightFactor > 0.2 ? '#fde68a' : '#bae6fd';
      ctx.fillRect(-2.4 * z, -1.1 * z, 4.8 * z, 0.9 * z);
      if (nightFactor > 0.2) {
        // Forward headlight beam cone + dual headlights
        const coneLen = 14.5 * z;
        const beamGrad = ctx.createLinearGradient(3.2 * z, -0.45 * z, coneLen, -0.45 * z);
        beamGrad.addColorStop(0, `rgba(254, 249, 195, ${Math.min(0.92, 0.82 * nightFactor + 0.12)})`);
        beamGrad.addColorStop(0.5, `rgba(254, 240, 138, ${0.34 * nightFactor})`);
        beamGrad.addColorStop(1, 'rgba(254, 240, 138, 0)');
        ctx.fillStyle = beamGrad;
        ctx.beginPath();
        ctx.moveTo(3.2 * z, -1.1 * z);
        ctx.lineTo(coneLen, -4.4 * z);
        ctx.lineTo(coneLen, 3.5 * z);
        ctx.lineTo(3.2 * z, 0.2 * z);
        ctx.closePath();
        ctx.fill();

        ctx.fillStyle = '#ffffff';
        for (const hyOff of [-1.0 * z, 0.1 * z]) {
          ctx.beginPath();
          ctx.arc(3.2 * z, hyOff, Math.max(0.4, 0.72 * z), 0, Math.PI * 2);
          ctx.fill();
        }
        // Twin glowing red taillights
        for (const tyOff of [-1.0 * z, 0.1 * z]) {
          ctx.fillStyle = `rgba(239, 68, 68, ${0.65 * nightFactor})`;
          ctx.beginPath();
          ctx.arc(-3.3 * z, tyOff, Math.max(0.7, 1.7 * z), 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = '#fecaca';
          ctx.beginPath();
          ctx.arc(-3.2 * z, tyOff, Math.max(0.35, 0.65 * z), 0, Math.PI * 2);
          ctx.fill();
        }
      }
      ctx.restore();
    }
  }

  // Sidewalk pedestrians are now viewport-culled in microProps.ts (drawViewportMicroLife).
}
