/**
 * Terrain chunk builder: faceted low-poly heightfield, terraced limestone cliffs,
 * dressed seawalls and diorama edge skirts. Water tiles are skipped (water3d draws them).
 */
import { MAP_SIZE, Season, Tile } from '../types.ts';
import type { ChunkBuildContext } from './chunkTypes.ts';
import { ELEV_UNIT, WATER_Y, hash01, isWaterTile, tileBaseY, tileCornerHeights } from './coords3d.ts';
import { GeoBatch, RGB, mix, rgb, shade, V3 } from './geoKit.ts';
import { computeRoadTileTopology, getBridgeSpanInfo, getRoadDeckHeightAt } from './roads/splines.ts';

const C = {
  grassA: rgb('#72b043'),
  grassB: rgb('#5c9a34'),
  grassC: rgb('#80bc4e'),
  fertile: rgb('#84bc4e'),
  forestFloor: rgb('#48842c'),
  hill: rgb('#69a63d'),
  sand: rgb('#e2cc98'),
  sandWet: rgb('#cab17a'),
  lava: rgb('#d9480f'),
  scorched: rgb('#4b4038'),
  rock: rgb('#bfa67a'),
  rockDark: rgb('#9c8258'),
  rockLight: rgb('#cfb98f'),
  earth: rgb('#755c38'),
  earthDark: rgb('#55402b'),
  paving: rgb('#c5bfb0'),
  pavingDark: rgb('#a6a092'),
  seawall: rgb('#9d9688'),
  seawallTop: rgb('#cfc8b8'),
  snow: rgb('#eef3f7'),
  autumn: rgb('#b8a548'),
  springTint: rgb('#86cc5a'),
  plaza: rgb('#d8d2c3'),
  farm: rgb('#c8b26a'),
};

const URBAN_GROUND = new Set<string>([
  'house', 'townhouse', 'villa', 'apartment', 'market', 'tavern', 'bank', 'emporium', 'office_tower',
  'town_hall', 'mayors_manor', 'grand_central', 'stock_exchange', 'hospital', 'school', 'university',
  'academy', 'fire_station', 'police_station', 'metro_station', 'train_station', 'transit_depot',
  'parking_garage', 'opera_house', 'stadium', 'pedestrian_street', 'shrine', 'workshop', 'warehouse',
  'factory', 'forge', 'power_plant', 'recycling_center', 'freight_depot', 'cargo_seaport', 'ferry_terminal',
  'quay', 'dock', 'substation', 'toll_booth', 'granary', 'barracks', 'amphitheater', 'mage_tower',
  'transit_portal', 'airdock', 'spaceport', 'botanical_dome',
]);

function seasonGrass(base: RGB, season: Season, h: number): RGB {
  if (season === 'Winter') return mix(base, C.snow, 0.82);
  if (season === 'Autumn') return mix(base, C.autumn, 0.45 + h * 0.1);
  if (season === 'Spring') return mix(base, C.springTint, 0.25);
  return base;
}

function groundColor(t: Tile, season: Season, steep: number, avgH: number): RGB {
  const v = hash01(t.x, t.y, 7);
  if (t.terrain === 'lava') return C.lava;
  if (t.terrain === 'scorched') return C.scorched;
  if (t.structure !== 'none' && URBAN_GROUND.has(t.structure)) return mix(C.paving, C.pavingDark, v * 0.5);
  if (t.structure === 'farm') return seasonGrass(mix(C.farm, C.grassA, (t.x + t.y) % 2 === 0 ? 0.15 : 0.45), season, 0);
  if (t.structure === 'park') return seasonGrass(mix(C.grassC, C.grassA, v * 0.4), season, 0);
  if (steep >= 1.35) {
    const band = Math.floor(avgH / (ELEV_UNIT * 0.5)) % 3;
    const rock = band === 0 ? C.rock : band === 1 ? C.rockLight : C.rockDark;
    return season === 'Winter' && steep < 2 ? mix(rock, C.snow, 0.4) : shade(rock, 0.94 + v * 0.1);
  }
  if (t.terrain === 'sand') return mix(C.sand, C.sandWet, v * 0.35);
  let base: RGB;
  if (t.terrain === 'forest') base = mix(C.forestFloor, C.grassB, v * 0.5);
  else if (t.terrain === 'fertile') base = mix(C.fertile, C.grassA, v * 0.5);
  else if (t.terrain === 'hill' || t.terrain === 'mountain') base = mix(C.hill, C.grassB, v * 0.6);
  else base = v < 0.33 ? C.grassA : v < 0.66 ? mix(C.grassA, C.grassB, 0.5) : mix(C.grassA, C.grassC, 0.6);
  if (steep >= 0.8) base = mix(base, C.rock, (steep - 0.8) * 0.9);
  // Subtle altitude brightening for terraced highlands
  base = shade(base, 1 + Math.min(0.04, avgH * 0.03));
  return seasonGrass(base, season, avgH);
}

/** Vertical wall between two ground edges (higher side a0/a1, lower side b0/b1). */
function emitWall(
  g: GeoBatch,
  p0: [number, number],
  p1: [number, number],
  hiA: number,
  hiB: number,
  loA: number,
  loB: number,
  facing: [number, number],
  kind: 'cliff' | 'seawall' | 'pad' | 'edge',
  tx: number,
  ty: number
): void {
  // Ensure wall faces `facing` (outward toward the low side)
  const dx = p1[0] - p0[0];
  const dz = p1[1] - p0[1];
  // Normal of quad (p0lo, p1lo, p1hi, p0hi) with our tri winding = (-dz, 0, dx)
  let a = p0, b = p1, ha = hiA, hb = hiB, la = loA, lb = loB;
  if (-dz * facing[0] + dx * facing[1] < 0) {
    a = p1; b = p0; ha = hiB; hb = hiA; la = loB; lb = loA;
  }
  if (ha < la - 1e-4 && hb < lb - 1e-4) return;
  if (ha < la) ha = la;
  if (hb < lb) hb = lb;
  const da = ha - la;
  const db = hb - lb;
  const total = Math.max(da, db);
  if (total <= 0.004) return;
  const emitSegment = (
    target: GeoBatch,
    ax: number,
    az: number,
    bx: number,
    bz: number,
    y0a: number,
    y1a: number,
    y0b: number,
    y1b: number,
    col: RGB
  ): void => {
    const hA = y1a - y0a;
    const hB = y1b - y0b;
    if (hA <= 1e-5 && hB <= 1e-5) return;
    const A0: V3 = [ax, y0a, az];
    const B0: V3 = [bx, y0b, bz];
    const B1: V3 = [bx, y1b, bz];
    const A1: V3 = [ax, y1a, az];
    if (hA <= 1e-5) target.tri(A0, B0, B1, col);
    else if (hB <= 1e-5) target.tri(A0, B0, A1, col);
    else target.quad(A0, B0, B1, A1, col);
  };
  if (kind === 'cliff' || kind === 'edge') {
    // Stratified limestone/earth bands
    const bandH = ELEV_UNIT * 0.42;
    const nb = Math.max(1, Math.ceil(total / bandH));
    for (let i = 0; i < nb; i++) {
      const f0 = i / nb, f1 = (i + 1) / nb;
      const y0a = la + da * f0, y1a = la + da * f1;
      const y0b = lb + db * f0, y1b = lb + db * f1;
      let col: RGB;
      if (kind === 'edge') {
        col = i === nb - 1 ? C.earth : mix(C.earthDark, C.rockDark, (i % 2) * 0.35);
      } else {
        const r = hash01(tx * 3 + i, ty * 5 + i, 11);
        col = i === nb - 1 && total < ELEV_UNIT * 1.4 ? C.earth : i % 3 === 0 ? C.rock : i % 3 === 1 ? C.rockLight : C.rockDark;
        col = shade(col, 0.92 + r * 0.14);
      }
      // Craggy horizontal offset per band for a chiselled look
      const jut = kind === 'cliff' ? (hash01(tx + i, ty - i, 3) - 0.5) * 0.04 : 0;
      const ox = facing[0] * jut, oz = facing[1] * jut;
      emitSegment(g, a[0] + ox, a[1] + oz, b[0] + ox, b[1] + oz, y0a, y1a, y0b, y1b, col);
    }
  } else {
    const col = kind === 'seawall' ? C.seawall : C.pavingDark;
    emitSegment(g, a[0], a[1], b[0], b[1], la, ha, lb, hb, col);
    if (kind === 'seawall') {
      // Masonry coping line
      const cop = 0.025;
      const c0a = Math.max(la, ha - cop);
      const c0b = Math.max(lb, hb - cop);
      emitSegment(
        g,
        a[0] + facing[0] * 0.012,
        a[1] + facing[1] * 0.012,
        b[0] + facing[0] * 0.012,
        b[1] + facing[1] * 0.012,
        c0a,
        ha,
        c0b,
        hb,
        C.seawallTop
      );
    }
  }
}

export function buildTerrainChunk(ctx: ChunkBuildContext): void {
  const { tiles, mesh, x0, y0, x1, y1, season } = ctx;
  const g = ctx.batches.ground;
  const walls = ctx.batches.solid;
  const N = MAP_SIZE;
  const EDGE_BOTTOM = -1.1;

  const isPrimaryDrawbridge = (tile: Tile | undefined): boolean => {
    if (!tile || tile.structure !== 'drawbridge') return false;
    const info = getBridgeSpanInfo(tiles, tile.x, tile.y);
    return !(info.latMax - info.latMin + 1 >= 2 && !info.isLatPrimary);
  };

  const isElevCanalOrDrawbridge = (tile: Tile | undefined): boolean =>
    Boolean(tile && tile.elevation > 0 && (tile.structure === 'canal' || isPrimaryDrawbridge(tile)));

  type WallBlock = { u0: number; u1: number; bot: number; top: number };

  const addTileMasonry = (
    blocks: WallBlock[],
    tile: Tile | undefined,
    eBit: 1 | 2 | 4 | 8,
    perp0Bit: 1 | 2 | 4 | 8,
    perp1Bit: 1 | 2 | 4 | 8
  ): void => {
    if (!tile) return;
    if (tile.structure === 'canal') {
      const bY = tileBaseY(tile);
      const topo = computeRoadTileTopology(tiles, tile.x, tile.y);
      const m = topo.canalMask;
      const mTop = bY + 0.055;
      const mBot = Math.min(WATER_Y - 0.15, bY - 0.15);
      if ((m & eBit) === 0) {
        blocks.push({ u0: 0, u1: 1, bot: mBot, top: mTop + 0.004 });
      } else {
        if ((m & perp0Bit) === 0) {
          blocks.push({ u0: 0, u1: 0.132, bot: mBot, top: mTop + 0.004 });
          blocks.push({ u0: 0.132, u1: 0.142, bot: mTop - 0.02, top: mTop + 0.004 });
        }
        if ((m & perp1Bit) === 0) {
          blocks.push({ u0: 0.868, u1: 1, bot: mBot, top: mTop + 0.004 });
          blocks.push({ u0: 0.858, u1: 0.868, bot: mTop - 0.02, top: mTop + 0.004 });
        }
      }
      return;
    }

    if (!isPrimaryDrawbridge(tile)) return;
    const bY = tileBaseY(tile);
    if (tile.elevation > 0) {
      const topo = computeRoadTileTopology(tiles, tile.x, tile.y);
      const m = topo.canalMask;
      const mTop = bY + 0.055;
      const mBot = bY - 0.15;
      if ((m & eBit) === 0) {
        blocks.push({ u0: 0, u1: 1, bot: mBot, top: mTop });
      } else {
        if ((m & perp0Bit) === 0) blocks.push({ u0: 0, u1: 0.122, bot: mBot, top: mTop });
        if ((m & perp1Bit) === 0) blocks.push({ u0: 0.878, u1: 1, bot: mBot, top: mTop });
      }
    }

    const info = getBridgeSpanInfo(tiles, tile.x, tile.y);
    const hasStart = info.indexInSpan === 0 || info.spanLen === 1;
    const hasEnd = info.indexInSpan === info.spanLen - 1 && info.spanLen > 1;
    const pierBot = tile.elevation > 0 ? bY - 0.12 : WATER_Y - 0.18;
    const pierTop = getRoadDeckHeightAt(mesh, tiles, tile.x + 0.5, tile.y + 0.5, 'bridge');
    const startBit: 1 | 2 | 4 | 8 = info.axis === 'EW' ? 8 : 1;
    const endBit: 1 | 2 | 4 | 8 = info.axis === 'EW' ? 2 : 4;
    if (eBit === startBit && hasStart) {
      blocks.push({ u0: 0, u1: 0.175, bot: pierBot, top: pierTop });
      blocks.push({ u0: 0.825, u1: 1, bot: pierBot, top: pierTop });
    } else if (eBit === endBit && hasEnd) {
      blocks.push({ u0: 0, u1: 0.175, bot: pierBot, top: pierTop });
      blocks.push({ u0: 0.825, u1: 1, bot: pierBot, top: pierTop });
    } else if (eBit !== startBit && eBit !== endBit) {
      if (hasStart) blocks.push({ u0: 0, u1: 0.185, bot: pierBot, top: pierTop });
      if (hasEnd) blocks.push({ u0: 0.815, u1: 1, bot: pierBot, top: pierTop });
    }

    // Closed road-deck soffit & curb end-caps on longitudinal span ends
    if (!tile.drawbridgeOpen && (eBit === startBit || eBit === endBit)) {
      const sx = eBit === 8 ? tile.x + 1e-4 : eBit === 2 ? tile.x + 1 - 1e-4 : tile.x + 0.5;
      const sz = eBit === 1 ? tile.y + 1e-4 : eBit === 4 ? tile.y + 1 - 1e-4 : tile.y + 0.5;
      const endY = getRoadDeckHeightAt(mesh, tiles, sx, sz, 'bridge');
      blocks.push({ u0: 0.098, u1: 0.902, bot: endY - 0.061, top: endY });
      blocks.push({ u0: 0.102, u1: 0.158, bot: endY - 0.005, top: endY + 0.055 });
      blocks.push({ u0: 0.842, u1: 0.898, bot: endY - 0.005, top: endY + 0.055 });
    }
  };

  const addNeighborOverhang = (
    blocks: WallBlock[],
    nt: Tile | undefined,
    atStart: boolean,
    edgeAxis: 'X_CONST' | 'Z_CONST',
    edgeCoord: number
  ): void => {
    if (!nt) return;
    if (nt.structure === 'canal') {
      const ntBit: 1 | 2 | 4 | 8 =
        edgeAxis === 'X_CONST' ? (nt.x === edgeCoord ? 8 : 2) : nt.y === edgeCoord ? 1 : 4;
      const topo = computeRoadTileTopology(tiles, nt.x, nt.y);
      if ((topo.canalMask & ntBit) === 0) {
        const mTop = tileBaseY(nt) + 0.055;
        if (atStart) blocks.push({ u0: 0, u1: 0.012, bot: mTop - 0.02, top: mTop + 0.004 });
        else blocks.push({ u0: 0.988, u1: 1, bot: mTop - 0.02, top: mTop + 0.004 });
      }
      return;
    }
    if (!isPrimaryDrawbridge(nt)) return;
    const info = getBridgeSpanInfo(tiles, nt.x, nt.y);
    const onAxisEnd =
      (edgeAxis === 'X_CONST' && info.axis === 'EW') ||
      (edgeAxis === 'Z_CONST' && info.axis === 'NS');
    if (!onAxisEnd) return;
    const isStartEdge = edgeAxis === 'X_CONST' ? nt.x === edgeCoord : nt.y === edgeCoord;
    const hasTower = isStartEdge
      ? info.indexInSpan === 0 || info.spanLen === 1
      : info.indexInSpan === info.spanLen - 1 && info.spanLen > 1;
    if (!hasTower) return;
    const bY = tileBaseY(nt);
    const pierBot = nt.elevation > 0 ? bY - 0.12 : WATER_Y - 0.18;
    const pierTop = getRoadDeckHeightAt(mesh, tiles, nt.x + 0.5, nt.y + 0.5, 'bridge');
    if (atStart) blocks.push({ u0: 0, u1: 0.015, bot: pierBot, top: pierTop });
    else blocks.push({ u0: 0.985, u1: 1, bot: pierBot, top: pierTop });
  };

  const emitClippedWall = (
    blocks: WallBlock[],
    p0: [number, number],
    p1: [number, number],
    hiA: number,
    hiB: number,
    loA: number,
    loB: number,
    facing: [number, number],
    kind: 'cliff' | 'seawall' | 'pad' | 'edge',
    hiX: number,
    hiY: number
  ): void => {
    if (blocks.length === 0) {
      emitWall(walls, p0, p1, hiA, hiB, loA, loB, facing, kind, hiX, hiY);
      return;
    }
    const cuts = [0, 1];
    const addCross = (a0: number, a1: number, b0: number, b1: number): void => {
      const d = (a1 - a0) - (b1 - b0);
      if (Math.abs(d) > 1e-6) {
        const u = (b0 - a0) / d;
        if (u > 0.001 && u < 0.999) cuts.push(u);
      }
    };
    addCross(hiA, hiB, loA, loB);
    for (const blk of blocks) {
      if (blk.u0 > 0.001 && blk.u0 < 0.999) cuts.push(blk.u0);
      if (blk.u1 > 0.001 && blk.u1 < 0.999) cuts.push(blk.u1);
      addCross(hiA, hiB, blk.bot - 0.002, blk.bot - 0.002);
      addCross(hiA, hiB, blk.top + 0.002, blk.top + 0.002);
      addCross(loA, loB, blk.bot - 0.002, blk.bot - 0.002);
      addCross(loA, loB, blk.top + 0.002, blk.top + 0.002);
    }
    cuts.sort((a, b) => a - b);

    for (let ci = 0; ci < cuts.length - 1; ci++) {
      const ua = cuts[ci];
      const ub = cuts[ci + 1];
      if (ub - ua < 0.002) continue;
      const um = (ua + ub) * 0.5;
      const active: Array<{ bot: number; top: number }> = [];
      for (const blk of blocks) {
        if (um >= blk.u0 && um <= blk.u1) {
          active.push({ bot: blk.bot, top: blk.top });
        }
      }
      const q0: [number, number] = [p0[0] + (p1[0] - p0[0]) * ua, p0[1] + (p1[1] - p0[1]) * ua];
      const q1: [number, number] = [p0[0] + (p1[0] - p0[0]) * ub, p0[1] + (p1[1] - p0[1]) * ub];
      const h0 = hiA + (hiB - hiA) * ua;
      const h1 = hiA + (hiB - hiA) * ub;
      const l0 = loA + (loB - loA) * ua;
      const l1 = loA + (loB - loA) * ub;

      if (active.length === 0) {
        if (h0 >= l0 - 1e-4 || h1 >= l1 - 1e-4) {
          emitWall(walls, q0, q1, Math.max(h0, l0), Math.max(h1, l1), l0, l1, facing, kind, hiX, hiY);
        }
        continue;
      }

      active.sort((a, b) => a.bot - b.bot);
      const merged: Array<{ bot: number; top: number }> = [active[0]];
      for (let ai = 1; ai < active.length; ai++) {
        const last = merged[merged.length - 1];
        if (active[ai].bot <= last.top + 0.004) {
          if (active[ai].top > last.top) last.top = active[ai].top;
        } else {
          merged.push({ bot: active[ai].bot, top: active[ai].top });
        }
      }

      let curLo0 = l0;
      let curLo1 = l1;
      for (const iv of merged) {
        const subHi0 = Math.min(h0, iv.bot - 0.002);
        const subHi1 = Math.min(h1, iv.bot - 0.002);
        if (subHi0 >= curLo0 - 1e-4 && subHi1 >= curLo1 - 1e-4 && Math.max(subHi0 - curLo0, subHi1 - curLo1) > 0.004) {
          emitWall(
            walls,
            q0,
            q1,
            Math.max(subHi0, curLo0),
            Math.max(subHi1, curLo1),
            curLo0,
            curLo1,
            facing,
            kind === 'seawall' ? 'pad' : kind,
            hiX,
            hiY
          );
        }
        curLo0 = Math.max(curLo0, iv.top + 0.002);
        curLo1 = Math.max(curLo1, iv.top + 0.002);
      }
      if (h0 >= curLo0 - 1e-4 && h1 >= curLo1 - 1e-4 && Math.max(h0 - curLo0, h1 - curLo1) > 0.004) {
        emitWall(walls, q0, q1, Math.max(h0, curLo0), Math.max(h1, curLo1), curLo0, curLo1, facing, kind, hiX, hiY);
      }
    }
  };

  for (let ty = y0; ty < y1; ty++) {
    for (let tx = x0; tx < x1; tx++) {
      const t = tiles[ty][tx];
      const water = isWaterTile(t);
      const canal0 = t.structure === 'canal' && t.elevation === 0;
      const waterLike = water || canal0;
      const elevCanal = isElevCanalOrDrawbridge(t);
      const skipGround = waterLike || t.structure === 'canal' || elevCanal;
      const [h00, h10, h11, h01] = tileCornerHeights(mesh, tiles, tx, ty);
      const baseY = tileBaseY(t);

      if (!skipGround) {
        const maxH = Math.max(h00, h10, h11, h01);
        const minH = Math.min(h00, h10, h11, h01);
        const steep = (maxH - minH) / ELEV_UNIT;
        const useDiag00_11 = Math.abs(h00 - h11) <= Math.abs(h10 - h01);
        const canStratify =
          steep >= 0.95 &&
          t.terrain !== 'sand' &&
          t.terrain !== 'lava' &&
          t.terrain !== 'scorched' &&
          !(t.structure !== 'none' && URBAN_GROUND.has(t.structure));

        if (canStratify) {
          const SUB = 4;
          const hAt = (fx: number, fz: number): number => {
            if (useDiag00_11) {
              if (fx <= fz) return h00 + (h01 - h00) * fz + (h11 - h01) * fx;
              return h00 + (h10 - h00) * fx + (h11 - h10) * fz;
            }
            if (fx + fz <= 1) return h00 + (h10 - h00) * fx + (h01 - h00) * fz;
            return h11 + (h01 - h11) * (1 - fx) + (h10 - h11) * (1 - fz);
          };
          const cliffTriColor = (va: V3, vb: V3, vc: V3, sx: number, sz: number, saltIdx: number): RGB => {
            const midH = (va[1] + vb[1] + vc[1]) / 3;
            const vSub = hash01(tx * 4 + sx, ty * 4 + sz, 31 + saltIdx);
            if (midH > maxH - ELEV_UNIT * 0.18 && steep < 1.9) {
              return seasonGrass(mix(C.grassB, C.grassA, vSub * 0.5), season, midH);
            }
            const jitterH = midH + (hash01(tx * 4 + sx, ty * 4 + sz, 41 + saltIdx) - 0.5) * ELEV_UNIT * 0.14;
            const band = Math.floor(Math.max(0, jitterH) / (ELEV_UNIT * 0.30)) % 3;
            const baseRock = band === 0 ? C.rockDark : band === 1 ? C.rock : C.rockLight;
            return shade(baseRock, 0.87 + vSub * 0.20);
          };
          for (let sz = 0; sz < SUB; sz++) {
            const fz0 = sz / SUB;
            const fz1 = (sz + 1) / SUB;
            for (let sx = 0; sx < SUB; sx++) {
              const fx0 = sx / SUB;
              const fx1 = (sx + 1) / SUB;
              const q00: V3 = [tx + fx0, hAt(fx0, fz0), ty + fz0];
              const q10: V3 = [tx + fx1, hAt(fx1, fz0), ty + fz0];
              const q11: V3 = [tx + fx1, hAt(fx1, fz1), ty + fz1];
              const q01: V3 = [tx + fx0, hAt(fx0, fz1), ty + fz1];
              if (useDiag00_11) {
                g.tri(q00, q01, q11, cliffTriColor(q00, q01, q11, sx, sz, 0));
                g.tri(q00, q11, q10, cliffTriColor(q00, q11, q10, sx, sz, 1));
              } else {
                g.tri(q00, q01, q10, cliffTriColor(q00, q01, q10, sx, sz, 0));
                g.tri(q10, q01, q11, cliffTriColor(q10, q01, q11, sx, sz, 1));
              }
            }
          }
        } else {
          const avg = (h00 + h10 + h11 + h01) / 4;
          const col = groundColor(t, season, steep, avg);
          const p00: V3 = [tx, h00, ty], p10: V3 = [tx + 1, h10, ty];
          const p11: V3 = [tx + 1, h11, ty + 1], p01: V3 = [tx, h01, ty + 1];
          // Split along the flatter diagonal for crisp facets
          const v = hash01(tx, ty, 21) * 0.06;
          const c1 = shade(col, 1.0 + v), c2 = shade(col, 0.97 + v);
          if (useDiag00_11) {
            g.tri(p00, p01, p11, c1);
            g.tri(p00, p11, p10, c2);
          } else {
            g.tri(p00, p01, p10, c1);
            g.tri(p10, p01, p11, c2);
          }
        }
      }

      // Walls toward +X / +Z neighbour
      const isPad = mesh.isPad[ty * N + tx] === 1 || elevCanal;
      const edgeX = (nx: number, ny: number, side: 'E' | 'S'): void => {
        const n = tiles[ny]?.[nx];
        if (!n) return;
        const nWater = isWaterTile(n);
        const nWaterLike = nWater || (n.structure === 'canal' && n.elevation === 0);
        const nElevCanal = isElevCanalOrDrawbridge(n);
        const [n00, n10, , n01] = tileCornerHeights(mesh, tiles, nx, ny);
        const nBaseY = tileBaseY(n);
        let aA: number, aB: number, bA: number, bB: number;
        let p0: [number, number], p1: [number, number];
        if (side === 'E') {
          aA = waterLike ? WATER_Y : elevCanal ? baseY : h10;
          aB = waterLike ? WATER_Y : elevCanal ? baseY : h11;
          bA = nWaterLike ? WATER_Y : nElevCanal ? nBaseY : n00;
          bB = nWaterLike ? WATER_Y : nElevCanal ? nBaseY : n01;
          p0 = [tx + 1, ty]; p1 = [tx + 1, ty + 1];
        } else {
          aA = waterLike ? WATER_Y : elevCanal ? baseY : h01;
          aB = waterLike ? WATER_Y : elevCanal ? baseY : h11;
          bA = nWaterLike ? WATER_Y : nElevCanal ? nBaseY : n00;
          bB = nWaterLike ? WATER_Y : nElevCanal ? nBaseY : n10;
          p0 = [tx, ty + 1]; p1 = [tx + 1, ty + 1];
        }
        if (waterLike && nWaterLike) return;
        const d0 = aA - bA, d1 = aB - bB;
        if (Math.abs(d0) < 0.01 && Math.abs(d1) < 0.01) return;
        const meHigher = d0 + d1 > 0;
        const hiTile = meHigher ? t : n;
        const loWater = meHigher ? nWaterLike : waterLike;
        const hiPad = meHigher ? isPad : mesh.isPad[ny * N + nx] === 1 || nElevCanal;
        const hiA = meHigher ? aA : bA, hiB = meHigher ? aB : bB;
        let loA = meHigher ? bA : aA, loB = meHigher ? bB : aB;
        if (loWater) { loA = WATER_Y - 0.12; loB = WATER_Y - 0.12; }
        const facing: [number, number] =
          side === 'E' ? (meHigher ? [1, 0] : [-1, 0]) : meHigher ? [0, 1] : [0, -1];
        const drop = Math.max(hiA - loA, hiB - loB) / ELEV_UNIT;
        const kind = loWater && hiPad ? 'seawall' : hiPad && drop < 1.6 ? 'pad' : 'cliff';

        const isCanalOrDrawbridge = (tile: Tile | undefined): boolean =>
          Boolean(tile && (tile.structure === 'canal' || isPrimaryDrawbridge(tile)));

        // Clip against M1 canal/drawbridge bank walls, tower piers & deck end-caps to prevent coplanar z-fighting
        const edgeBitT: 1 | 2 | 4 | 8 = side === 'E' ? 2 : 4;
        const edgeBitN: 1 | 2 | 4 | 8 = side === 'E' ? 8 : 1;
        const perp0Bit: 1 | 2 | 4 | 8 = side === 'E' ? 1 : 8;
        const perp1Bit: 1 | 2 | 4 | 8 = side === 'E' ? 4 : 2;
        const p0dx = side === 'E' ? 0 : -1;
        const p0dy = side === 'E' ? -1 : 0;
        const p1dx = side === 'E' ? 0 : 1;
        const p1dy = side === 'E' ? 1 : 0;
        const edgeAxis = side === 'E' ? 'X_CONST' : 'Z_CONST';
        const edgeCoord = side === 'E' ? nx : ny;

        const hasMasonry =
          isCanalOrDrawbridge(t) ||
          isCanalOrDrawbridge(n) ||
          isCanalOrDrawbridge(tiles[ty + p0dy]?.[tx + p0dx]) ||
          isCanalOrDrawbridge(tiles[ny + p0dy]?.[nx + p0dx]) ||
          isCanalOrDrawbridge(tiles[ty + p1dy]?.[tx + p1dx]) ||
          isCanalOrDrawbridge(tiles[ny + p1dy]?.[nx + p1dx]);

        if (!hasMasonry) {
          emitWall(walls, p0, p1, hiA, hiB, loA, loB, facing, kind, hiTile.x, hiTile.y);
          return;
        }

        const blocks: WallBlock[] = [];
        addTileMasonry(blocks, t, edgeBitT, perp0Bit, perp1Bit);
        addTileMasonry(blocks, n, edgeBitN, perp0Bit, perp1Bit);
        addNeighborOverhang(blocks, tiles[ty + p0dy]?.[tx + p0dx], true, edgeAxis, edgeCoord);
        addNeighborOverhang(blocks, tiles[ny + p0dy]?.[nx + p0dx], true, edgeAxis, edgeCoord);
        addNeighborOverhang(blocks, tiles[ty + p1dy]?.[tx + p1dx], false, edgeAxis, edgeCoord);
        addNeighborOverhang(blocks, tiles[ny + p1dy]?.[nx + p1dx], false, edgeAxis, edgeCoord);

        emitClippedWall(blocks, p0, p1, hiA, hiB, loA, loB, facing, kind, hiTile.x, hiTile.y);
      };
      if (tx + 1 < N) edgeX(tx + 1, ty, 'E');
      if (ty + 1 < N) edgeX(tx, ty + 1, 'S');

      // Diorama edge skirts at map borders (clipped against canal/drawbridge bank walls & piers)
      const b00 = waterLike ? WATER_Y : elevCanal ? baseY : h00;
      const b10 = waterLike ? WATER_Y : elevCanal ? baseY : h10;
      const b11 = waterLike ? WATER_Y : elevCanal ? baseY : h11;
      const b01 = waterLike ? WATER_Y : elevCanal ? baseY : h01;
      const emitBorder = (
        p0: [number, number],
        p1: [number, number],
        hiA: number,
        hiB: number,
        facing: [number, number],
        eBit: 1 | 2 | 4 | 8,
        perp0Bit: 1 | 2 | 4 | 8,
        perp1Bit: 1 | 2 | 4 | 8,
        p0dx: number,
        p0dy: number,
        p1dx: number,
        p1dy: number,
        edgeAxis: 'X_CONST' | 'Z_CONST',
        edgeCoord: number
      ): void => {
        const nt0 = tiles[ty + p0dy]?.[tx + p0dx];
        const nt1 = tiles[ty + p1dy]?.[tx + p1dx];
        const selfActive = t.structure === 'canal' || isPrimaryDrawbridge(t);
        const n0Active = Boolean(nt0 && (nt0.structure === 'canal' || isPrimaryDrawbridge(nt0)));
        const n1Active = Boolean(nt1 && (nt1.structure === 'canal' || isPrimaryDrawbridge(nt1)));
        if (!selfActive && !n0Active && !n1Active) {
          emitWall(walls, p0, p1, hiA, hiB, EDGE_BOTTOM, EDGE_BOTTOM, facing, 'edge', tx, ty);
          return;
        }
        const blocks: WallBlock[] = [];
        addTileMasonry(blocks, t, eBit, perp0Bit, perp1Bit);
        addNeighborOverhang(blocks, nt0, true, edgeAxis, edgeCoord);
        addNeighborOverhang(blocks, nt1, false, edgeAxis, edgeCoord);
        emitClippedWall(blocks, p0, p1, hiA, hiB, EDGE_BOTTOM, EDGE_BOTTOM, facing, 'edge', tx, ty);
      };
      if (tx === 0) emitBorder([0, ty], [0, ty + 1], b00, b01, [-1, 0], 8, 1, 4, 0, -1, 0, 1, 'X_CONST', 0);
      if (ty === 0) emitBorder([tx, 0], [tx + 1, 0], b00, b10, [0, -1], 1, 8, 2, -1, 0, 1, 0, 'Z_CONST', 0);
      if (tx === N - 1) emitBorder([N, ty], [N, ty + 1], b10, b11, [1, 0], 2, 1, 4, 0, -1, 0, 1, 'X_CONST', N);
      if (ty === N - 1) emitBorder([tx, N], [tx + 1, N], b01, b11, [0, 1], 4, 8, 2, -1, 0, 1, 0, 'Z_CONST', N);
    }
  }
}
