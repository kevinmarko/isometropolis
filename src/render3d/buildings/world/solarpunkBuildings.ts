/**
 * Bespoke `living_pantheon` Solarpunk architectural style — 20 handcrafted procedural 3D buildings:
 *  - Low Density (D1, 4):
 *      buildSolarTimberCottage, buildSolarGreenhouseMarket, buildSolarBambooCafe, buildSolarEarthshipVilla
 *  - Medium Density (D2, 6):
 *      buildSolarHangingGardenBlock, buildSolarGeodesicHall, buildSolarBotanicArcade,
 *      buildSolarTerraceCommons, buildSolarTimberCoop, buildSolarWaterGardenLoft
 *  - High Density / Living Pantheon Towers (D3, 10):
 *      buildSolarVerticalForest, buildSolarPantheonDomeTower, buildSolarWindSpire,
 *      buildSolarHangingArcology, buildSolarHelixTimberTower, buildSolarLotusCrownTower,
 *      buildSolarSolarCanopyTower, buildSolarCascadingOasis, buildSolarBiophilicTwin,
 *      buildSolarEmeraldSpire
 *
 * Contract invariants upheld across 1x1, 2x2, and 3x3 lots:
 *  - Zero coplanar z-fighting (`2e-5` strict); slabs/balconies/trim offset >= 0.004.
 *  - Zero degenerate triangles (`a2 > 1e-8`).
 *  - Strict lot bounds: all vertices within `[-hu + 0.015, hu - 0.015]` × `[-hv + 0.015, hv - 0.015]`, `minY >= 0`.
 *  - Daytime glass realism via `dayGlassTint(..., 0.14)` routed to `f.b.g`; window emissives strictly
 *    in `0.148..0.194` (office/shop/conservatory) or `0.42..0.68` (residential); beacons/tiny lanterns `>= 1.1`.
 *  - Strict dark-lot invariant (`!on` -> zero emissive everywhere); powered lots always emit glow.
 *  - Every green/sedum roof, terrace, and sky-garden is framed with crisp cream limestone or honey spruce parapets.
 */
import type { GeoBatch, RGB, V3 } from '../../geoKit.ts';
import { rgb, shade } from '../../geoKit.ts';
import {
  FLOOR_H,
  Frame,
  Lot,
  detail,
  hash01,
  pad,
  plinth,
  windowedBlock,
} from '../kit.ts';
import {
  AMBER_LIT,
  COOL_LIT,
  Pt2,
  RED_BEACON,
  WARM_LIT,
  clampFloorCount,
  dayGlassTint,
  emitCurtainRingStack,
  emitLoft,
  emitSpireBeacon,
  emitStrut,
  lotMetrics,
  rectRing,
  regularRing,
} from './shared.ts';
import { solarGarden, windTurbine } from './dressing.ts';

// ------------------------------------------------------------------ SOLARPUNK PALETTE (all tones >22% lum)

const CREAM_LIME = rgb('#f0e9da');
const TRAVERTINE = rgb('#e3d6be');
const SANDSTONE_WARM = rgb('#d8c4a3');
const HONEY_CEDAR = rgb('#c88b4e');
const GLULAM_SPRUCE = rgb('#d6a264');
const BRONZE_WARM = rgb('#b79254');
const AQUA_GLASS = rgb('#5da4b0');
const TURQUOISE_WATER = rgb('#4eb2c2');
const CONSERVATORY_GLASS = rgb('#79b8c2');
const SOLAR_PV = rgb('#34526d');
const LEAF_EMERALD = rgb('#45784c');
const LEAF_SUNLIT = rgb('#5c8d58');
const LEAF_DEEP = rgb('#366341');
const SEDUM_MOSS = rgb('#4b7c50');
const TERRA_PLANTER = rgb('#c26b4a');
const BEACON_GOLD = rgb('#ffd466');

// ------------------------------------------------------------------ SHARED LOCAL HELPERS

/** Ground pad strictly inside `[-hu + 0.025, hu - 0.025]` × `[-hv + 0.025, hv - 0.025]` so `minY = 0`. */
function safePad(f: Frame, hu: number, hv: number, col: RGB): void {
  pad(f, -hu + 0.025, -hv + 0.025, hu - 0.025, hv - 0.025, col, 0, 0.01);
}

/** Non-overlapping 4-sided perimeter parapet frame around `[u0..u1] × [v0..v1]` at `y`. */
function emitParapetFrame(
  f: Frame,
  bat: GeoBatch,
  u0: number,
  v0: number,
  u1: number,
  v1: number,
  y: number,
  h: number,
  thick: number,
  col: RGB,
  topCol?: RGB
): void {
  const top = topCol ?? shade(col, 1.05);
  const t = Math.min(thick, (u1 - u0) * 0.22, (v1 - v0) * 0.22);
  if (t < 0.005 || h < 0.004) return;
  f.rbox(bat, u0, v1 - t, u1, v1, y, h, col, { top });
  f.rbox(bat, u0, v0, u1, v0 + t, y, h, col, { top });
  const iv0 = v0 + t + 0.003;
  const iv1 = v1 - t - 0.003;
  if (iv1 > iv0 + 0.005) {
    f.rbox(bat, u0, iv0, u0 + t, iv1, y, h, col, { top });
    f.rbox(bat, u1 - t, iv0, u1, iv1, y, h, col, { top });
  }
}

/**
 * Framed verdant Solarpunk roof garden / terrace deck: crisp cream-limestone or warm-spruce parapet
 * framing a raised sedum turf bed + lush multi-tone biophilic shrub mounds (strictly inset!).
 */
function emitFramedGardenDeck(
  f: Frame,
  u0: number,
  v0: number,
  u1: number,
  v1: number,
  y: number,
  frameCol: RGB,
  foliageCol: RGB,
  seed: number,
  parapetH = 0.024,
  thick = 0.018,
  dense = true
): void {
  const s = f.b.s;
  const du = u1 - u0;
  const dv = v1 - v0;
  if (du < 0.055 || dv < 0.055) return;
  const t = Math.min(thick, du * 0.22, dv * 0.22);
  emitParapetFrame(f, s, u0, v0, u1, v1, y + 0.002, parapetH, t, frameCol, shade(frameCol, 1.05));
  const gu0 = u0 + t + 0.004;
  const gu1 = u1 - t - 0.004;
  const gv0 = v0 + t + 0.004;
  const gv1 = v1 - t - 0.004;
  const spanU = gu1 - gu0;
  const spanV = gv1 - gv0;
  if (spanU < 0.02 || spanV < 0.02) return;
  const bedH = Math.min(0.012, parapetH * 0.55);
  f.rbox(s, gu0, gv0, gu1, gv1, y + 0.004, bedH, shade(foliageCol, 0.84), { top: foliageCol });
  const bedTop = y + 0.004 + bedH;

  // Lush multi-tone biophilic shrubs in near-only detail (framed turf bed stays in core for crisp far-LOD crowns)
  detail(f, () => {
    const maxR = Math.min(0.036, Math.min(spanU, spanV) * 0.34);
    if (maxR >= 0.012) {
      const n = dense ? Math.min(6, Math.max(2, Math.floor((spanU * spanV) / 0.015))) : Math.min(3, Math.max(1, Math.floor((spanU * spanV) / 0.025)));
      const placed: Array<[number, number, number]> = [];
      for (let i = 0; i < n; i++) {
        const r = Math.max(0.011, maxR * (0.62 + hash01(seed + i * 17, 7, 31) * 0.38));
        const padM = r + 0.004;
        if (spanU <= padM * 2 || spanV <= padM * 2) continue;
        const pu = gu0 + padM + hash01(seed + i * 23, 19, 53) * (spanU - padM * 2);
        const pv = gv0 + padM + hash01(seed + i * 37, 29, 61) * (spanV - padM * 2);
        if (placed.some(([qu, qv, qr]) => Math.hypot(pu - qu, pv - qv) < r + qr + 0.004)) continue;
        placed.push([pu, pv, r]);
        const c = i % 3 === 0 ? foliageCol : i % 3 === 1 ? LEAF_SUNLIT : LEAF_DEEP;
        f.dome(s, pu, bedTop + 0.002, pv, r, c, 6, 2, 1.12);
      }
    }
  });
}

/**
 * Cantilevered Solarpunk planter ledge (cream-limestone or cedar slab + raised coping + lush foliage domes).
 * Strictly bounded by `[u0..u1] × [v0..v1]` at height `y`.
 */
function emitPlanterBalcony(
  f: Frame,
  u0: number,
  v0: number,
  u1: number,
  v1: number,
  y: number,
  slabCol: RGB,
  foliageCol: RGB,
  seed: number
): void {
  const s = f.b.s;
  const du = u1 - u0;
  const dv = v1 - v0;
  if (du < 0.045 || dv < 0.028) return;
  // Cantilevered stone/timber deck slab
  f.rbox(s, u0, v0, u1, v1, y, 0.014, slabCol, { top: shade(slabCol, 1.05) });
  // Crisp raised planter lip
  const t = Math.min(0.009, du * 0.14, dv * 0.22);
  emitParapetFrame(f, s, u0, v0, u1, v1, y + 0.015, 0.016, t, shade(slabCol, 1.04));
  // Lush emerald foliage cluster mounds along the planter trough
  const iu0 = u0 + t + 0.004;
  const iu1 = u1 - t - 0.004;
  const iv0 = v0 + t + 0.004;
  const iv1 = v1 - t - 0.004;
  if (iu1 - iu0 > 0.018 && iv1 - iv0 > 0.010) {
    f.rbox(s, iu0, iv0, iu1, iv1, y + 0.016, 0.010, shade(foliageCol, 0.85), { top: foliageCol });
    detail(f, () => {
      const longAlongU = iu1 - iu0 >= iv1 - iv0;
      const count = Math.min(4, Math.max(1, Math.round(Math.max(iu1 - iu0, iv1 - iv0) / 0.055)));
      const rBase = Math.min(0.026, Math.min(iu1 - iu0, iv1 - iv0) * 0.44);
      if (rBase >= 0.009) {
        for (let i = 0; i < count; i++) {
          const frac = (i + 0.5) / count;
          const pu = longAlongU ? iu0 + frac * (iu1 - iu0) : (iu0 + iu1) * 0.5;
          const pv = longAlongU ? (iv0 + iv1) * 0.5 : iv0 + frac * (iv1 - iv0);
          const r = rBase * (0.85 + hash01(seed + i * 13, 11, 29) * 0.22);
          const c = i % 2 === 0 ? foliageCol : LEAF_SUNLIT;
          f.dome(s, pu, y + 0.027, pv, r, c, 6, 2, 1.18);
        }
      }
    });
  }
}

/** Watertight mono-pitch shed roof prism with zero degenerate triangles. */
function emitShedRoof(
  f: Frame,
  bat: GeoBatch,
  u0: number,
  v0: number,
  u1: number,
  v1: number,
  yLow: number,
  yHigh: number,
  highAtFront: boolean,
  roofCol: RGB,
  wallCol: RGB
): void {
  if (u1 - u0 < 0.02 || v1 - v0 < 0.02 || yHigh - yLow < 0.005) return;
  const yFront = highAtFront ? yHigh : yLow;
  const yBack = highAtFront ? yLow : yHigh;
  const sideCol = shade(wallCol, 0.94);

  f.quad(bat, [u0, yFront, v1], [u1, yFront, v1], [u1, yBack, v0], [u0, yBack, v0], roofCol);
  if (highAtFront) {
    f.quad(bat, [u0, yLow, v1], [u1, yLow, v1], [u1, yHigh, v1], [u0, yHigh, v1], wallCol);
    f.tri(bat, [u1, yLow, v1], [u1, yLow, v0], [u1, yHigh, v1], sideCol);
    f.tri(bat, [u0, yLow, v0], [u0, yLow, v1], [u0, yHigh, v1], sideCol);
  } else {
    f.quad(bat, [u1, yLow, v0], [u0, yLow, v0], [u0, yHigh, v0], [u1, yHigh, v0], wallCol);
    f.tri(bat, [u1, yLow, v1], [u1, yLow, v0], [u1, yHigh, v0], sideCol);
    f.tri(bat, [u0, yLow, v0], [u0, yLow, v1], [u0, yHigh, v0], sideCol);
  }
}

/** Framed sloped sedum roof with bright cream/spruce coping beams along all 4 sides. */
function emitFramedSlopedGreenRoof(
  f: Frame,
  u0: number,
  v0: number,
  u1: number,
  v1: number,
  yLow: number,
  yHigh: number,
  highAtFront: boolean,
  frameCol: RGB,
  sedumCol: RGB,
  wallCol: RGB
): void {
  const s = f.b.s;
  emitShedRoof(f, s, u0, v0, u1, v1, yLow, yHigh, highAtFront, sedumCol, wallCol);
  const yF = highAtFront ? yHigh : yLow;
  const yB = highAtFront ? yLow : yHigh;
  const rim = 0.012;
  const lift = 0.012;
  emitStrut(f, s, [u0 + rim * 0.5, yF + lift, v1 - rim * 0.3], [u0 + rim * 0.5, yB + lift, v0 + rim * 0.3], rim * 0.72, frameCol);
  emitStrut(f, s, [u1 - rim * 0.5, yF + lift, v1 - rim * 0.3], [u1 - rim * 0.5, yB + lift, v0 + rim * 0.3], rim * 0.72, frameCol);
  const iu0 = u0 + rim * 1.4;
  const iu1 = u1 - rim * 1.4;
  if (iu1 > iu0 + 0.02) {
    f.rbox(s, iu0, v1 - rim * 1.2, iu1, v1 - 0.002, yF + 0.004, lift + 0.004, frameCol, { top: shade(frameCol, 1.05) });
    f.rbox(s, iu0, v0 + 0.002, iu1, v0 + rim * 1.2, yB + 0.004, lift + 0.004, frameCol, { top: shade(frameCol, 1.05) });
  }
}

/** Warm timber solar pergola with corner posts, cross-beams, and angled photovoltaic canopy. */
function emitSolarPergola(
  f: Frame,
  u0: number,
  v0: number,
  u1: number,
  v1: number,
  y: number,
  h: number,
  timberCol: RGB,
  pvCol: RGB
): void {
  const s = f.b.s;
  const du = u1 - u0;
  const dv = v1 - v0;
  if (du < 0.08 || dv < 0.06) return;
  const postW = 0.013;
  for (const pu of [u0 + postW, u1 - postW]) {
    for (const pv of [v0 + postW, v1 - postW]) {
      f.box(s, pu, y + 0.002, pv, postW, h, postW, timberCol);
    }
  }
  const yTop = y + 0.002 + h;
  // Side rafters + angled solar louver strips
  f.rbox(s, u0 + 0.004, v0 + 0.004, u0 + postW * 1.6, v1 - 0.004, yTop, 0.010, timberCol);
  f.rbox(s, u1 - postW * 1.6, v0 + 0.004, u1 - 0.004, v1 - 0.004, yTop, 0.010, timberCol);
  const slats = 3;
  const slatD = (dv - 0.02) / slats;
  for (let i = 0; i < slats; i++) {
    const sv0 = v0 + 0.01 + i * slatD;
    const sv1 = sv0 + slatD * 0.72;
    f.quad(s, [u0, yTop + 0.012, sv1], [u1, yTop + 0.012, sv1], [u1, yTop + 0.024, sv0], [u0, yTop + 0.024, sv0], pvCol);
  }
}

/**
 * Watertight faceted luminous glass geodesic dome in `f.b.g` with meridian bronze/timber structural ribs.
 * Uses `dayGlassTint(..., 0.14)` and stays in core geometry for full Far-LOD silhouette retention.
 */
function emitGeodesicDome(
  f: Frame,
  u: number,
  v: number,
  y: number,
  r: number,
  hScale: number,
  glassCol: RGB,
  ribCol: RGB,
  on: boolean,
  emis = 0.148,
  seg = 10,
  rings = 4
): number {
  const gCol = dayGlassTint(glassCol, WARM_LIT, on, 0.14);
  const eVal = on ? emis : 0;

  // Build explicit rings with decreasing-theta order -> outward normals, zero degenerate quads!
  // Uniform color & emissive across facets prevents per-color shader hash checkerboard patches at night.
  const ringPt = (i: number, j: number): V3 => {
    const a = -(i / seg) * Math.PI * 2;
    const phi = (j / rings) * (Math.PI * 0.5);
    const rr = Math.cos(phi) * r;
    return [u + Math.cos(a) * rr, y + Math.sin(phi) * r * hScale, v + Math.sin(a) * rr];
  };

  for (let j = 0; j < rings; j++) {
    for (let i = 0; i < seg; i++) {
      const iNext = (i + 1) % seg;
      if (j === rings - 1) {
        const apex: V3 = [u, y + r * hScale, v];
        f.tri(f.b.g, ringPt(i, j), ringPt(iNext, j), apex, gCol, eVal);
      } else {
        f.quad(f.b.g, ringPt(i, j), ringPt(iNext, j), ringPt(iNext, j + 1), ringPt(i, j + 1), gCol, eVal);
      }
    }
  }

  // Exterior thin geodesic bronze/glulam sub-ribs in near-only detail (glass dome stays in core for far LOD)
  detail(f, () => {
    const ribR = r * 1.026;
    const ribPt = (i: number, j: number): V3 => {
      const a = -(i / seg) * Math.PI * 2;
      const phi = (j / rings) * (Math.PI * 0.5);
      const rr = Math.cos(phi) * ribR;
      return [u + Math.cos(a) * rr, y + Math.sin(phi) * r * hScale + 0.004, v + Math.sin(a) * rr];
    };
    const step = seg >= 10 ? 2 : 1;
    for (let i = 0; i < seg; i += step) {
      for (let j = 0; j < rings; j++) {
        const a = ribPt(i, j);
        const b: V3 = j === rings - 1 ? [u, y + r * hScale + 0.005, v] : ribPt(i, j + 1);
        emitStrut(f, f.b.m, a, b, Math.min(0.007, r * 0.032), ribCol);
      }
    }
  });
  return y + r * hScale;
}

/** Chamfered octagonal slab ring (decreasing-theta order) bounded cleanly by `[-hw, hw] × [-hd, hd]`. */
function chamferRing(hw: number, hd: number, ch: number, cu = 0, cv = 0): Pt2[] {
  const c = Math.min(ch, hw * 0.4, hd * 0.4);
  return [
    [cu + hw, cv + hd - c],
    [cu + hw, cv - hd + c],
    [cu + hw - c, cv - hd],
    [cu - hw + c, cv - hd],
    [cu - hw, cv - hd + c],
    [cu - hw, cv + hd - c],
    [cu - hw + c, cv + hd],
    [cu + hw - c, cv + hd],
  ];
}

/** Warm bronze-and-timber Solarpunk garden lantern bollard (strictly dark when `!on`, `1.18` when `on`). */
function emitSolarLantern(f: Frame, u: number, v: number, y: number, h: number, on: boolean): void {
  detail(f, () => {
    const postH = Math.max(0.024, h - 0.022);
    f.box(f.b.m, u, y + 0.002, v, 0.010, postH, 0.010, BRONZE_WARM);
    if (on) {
      f.box(f.b.e, u, y + 0.002 + postH, v, 0.015, 0.016, 0.015, WARM_LIT, { e: 1.18 });
    } else {
      f.box(f.b.s, u, y + 0.002 + postH, v, 0.015, 0.016, 0.015, CREAM_LIME);
    }
    f.box(f.b.m, u, y + 0.002 + postH + 0.016, v, 0.020, 0.005, 0.020, BRONZE_WARM);
  });
}

// ================================================================== D1 LOW DENSITY (4 BUILDERS)

/**
 * 1. Biophilic Cedar & Green-Roof Eco-Cottage:
 * Warm honey-cedar timber walls on a cream limestone plinth, gently sloped bright-cream-framed
 * sedum living roof with rooftop photovoltaic strip, and a lush cedar planter trellis porch!
 */
export function buildSolarTimberCottage(lot: Lot): void {
  const { f, hu, hv } = lot;
  const m = lotMetrics(lot);
  const { u0, u1, v0, v1, w, d, boarded, on, lit, wc, seed } = m;
  const s = f.b.s;

  const cedar = wc(HONEY_CEDAR);
  const cream = wc(CREAM_LIME);
  const sedum = wc(SEDUM_MOSS);
  const pv = wc(SOLAR_PV);
  const glass = wc(AQUA_GLASS);

  safePad(f, hu, hv, wc(TRAVERTINE));

  const bu0 = u0 + Math.min(0.04, w * 0.05);
  const bu1 = u1 - Math.min(0.04, w * 0.05);
  const bv0 = v0 + 0.025;
  const bv1 = v1 - Math.min(0.13, d * 0.18);

  plinth(f, bu0, bv0, bu1, bv1, 0.012, 0.026, cream, 0.006);
  const floors = clampFloorCount(lot, 1, 2);
  const yTop = windowedBlock(
    f,
    bu0,
    bv0,
    bu1,
    bv1,
    0.040,
    floors,
    {
      wall: cedar,
      trim: cream,
      roof: sedum,
      lit,
      boarded,
      parapet: false,
      cornice: false,
      clutter: false,
      entrance: false,
    },
    seed
  );

  // Sloped framed sedum living roof (rises toward back -v) with crisp cream coping rails
  const rise = 0.095;
  emitFramedSlopedGreenRoof(f, bu0 - 0.010, bv0 - 0.008, bu1 + 0.010, bv1 + 0.008, yTop + 0.002, yTop + 0.002 + rise, false, cream, sedum, cedar);

  // Upper photovoltaic solar strip nestled cleanly near the high back edge of the sloped roof
  const pvV0 = bv0 + 0.024;
  const pvV1 = bv0 + Math.min(0.11, (bv1 - bv0) * 0.34);
  if (pvV1 > pvV0 + 0.03) {
    const t0 = (pvV0 - bv0) / (bv1 - bv0);
    const t1 = (pvV1 - bv0) / (bv1 - bv0);
    const yHigh = yTop + 0.002 + rise * (1 - t0) + 0.014;
    const yLow = yTop + 0.002 + rise * (1 - t1) + 0.014;
    f.quad(s, [bu0 + 0.03, yLow, pvV1], [bu1 - 0.03, yLow, pvV1], [bu1 - 0.03, yHigh, pvV0], [bu0 + 0.03, yHigh, pvV0], pv);
  }

  // Front biophilic cedar trellis pergola + terracotta planter & sunlit porch window
  const pv0 = bv1 + 0.006;
  const pv1 = Math.min(hv - 0.034, bv1 + Math.min(0.11, d * 0.16));
  const bw = bu1 - bu0;
  if (pv1 - pv0 > 0.04) {
    const pergH = Math.min(FLOOR_H * 0.92, yTop - 0.042);
    f.rbox(s, bu0 + 0.02, pv0, bu1 - 0.02, pv1, 0.012, 0.020, wc(GLULAM_SPRUCE));
    emitSolarPergola(f, bu0 + 0.03, pv0 + 0.004, bu1 - 0.03, pv1 - 0.004, 0.032, pergH, wc(GLULAM_SPRUCE), pv);
    // Glazed cottage sunroom front panel
    f.box(
      f.b.g,
      (bu0 + bu1) * 0.5,
      0.042 + pergH * 0.24,
      bv1 + 0.008,
      bw * 0.44,
      pergH * 0.60,
      0.008,
      dayGlassTint(boarded ? rgb('#27333d') : glass, WARM_LIT, on, 0.14),
      { e: on ? 0.62 : 0 }
    );
    // Flanking lush planter boxes
    emitPlanterBalcony(f, bu0 + 0.02, pv1 - 0.032, bu0 + bw * 0.30, pv1, 0.034, wc(TERRA_PLANTER), wc(LEAF_EMERALD), seed + 17);
  }

  emitSolarLantern(f, bu1 - 0.02, Math.min(hv - 0.034, v1 - 0.016), 0.010, 0.072, on);
  solarGarden(lot);
}

/**
 * 2. Arched Glass-Conservatory Farm Market:
 * Warm cream limestone base, vaulted glulam-timber-ribbed glass conservatory roof (`f.b.g` with
 * daytime sky sheen & warm night glow), exterior terracotta herb planters, and hanging market lanterns!
 */
export function buildSolarGreenhouseMarket(lot: Lot): void {
  const { f, hu, hv } = lot;
  const m = lotMetrics(lot);
  const { u0, u1, v0, v1, w, d, boarded, on, wc, seed } = m;
  const s = f.b.s;

  const lime = wc(CREAM_LIME);
  const timber = wc(GLULAM_SPRUCE);
  const glass = wc(CONSERVATORY_GLASS);
  const terra = wc(TERRA_PLANTER);
  const leaf = wc(LEAF_EMERALD);

  safePad(f, hu, hv, wc(TRAVERTINE));

  const bu0 = u0 + Math.min(0.04, w * 0.05);
  const bu1 = u1 - Math.min(0.04, w * 0.05);
  const bv0 = v0 + 0.03;
  const bv1 = v1 - Math.min(0.11, d * 0.15);
  const bw = bu1 - bu0;

  // 1. Cream limestone market knee-wall base & corner pilasters (confident street pavilion height)
  const kneeH = 0.10;
  f.rbox(s, bu0, bv0, bu1, bv1, 0.012, kneeH, lime, { top: shade(lime, 1.04) });

  // 2. Luminous glazed conservatory mid-walls (calibrated botanical emissive 0.150)
  const wallH = 0.17;
  const yWall = 0.012 + kneeH + 0.002;
  const gCol = dayGlassTint(boarded ? rgb('#27353d') : glass, AMBER_LIT, on, 0.14);
  f.rbox(f.b.g, bu0 + 0.008, bv0 + 0.008, bu1 - 0.008, bv1 - 0.008, yWall, wallH, gCol, { e: on ? 0.150 : 0 });

  // 3. Vaulted arched glass conservatory barrel roof running along u (`f.barrelU`)
  const ySpring = yWall + wallH + 0.002;
  const vaultRise = Math.min(0.145, (bv1 - bv0) * 0.34);
  f.barrelU(f.b.g, bu0 + 0.006, bu1 - 0.006, bv0 + 0.006, bv1 - 0.006, ySpring, vaultRise, gCol, 8, on ? 0.150 : 0, shade(gCol, 0.92));

  // 4. Exterior honey-glulam structural arch ribs straddling the glass vault (offset proud -> zero z-fighting!)
  const ribN = Math.max(4, Math.round(bw / 0.18) + 1);
  const vm = (bv0 + bv1) * 0.5;
  const rv = (bv1 - bv0) * 0.5 + 0.009;
  for (let i = 0; i < ribN; i++) {
    const ru = bu0 + (i / (ribN - 1)) * bw;
    // Vertical glulam side legs (stop 0.008 cleanly below the arched roof rib spring)
    f.box(s, ru, 0.012, bv1 + 0.009, 0.018, ySpring - 0.018, 0.016, timber);
    f.box(s, ru, 0.012, bv0 - 0.009, 0.018, ySpring - 0.018, 0.016, timber);
    // Arched glulam roof ribs following the barrel curve (thin sub-ribs in near-only detail)
    detail(f, () => {
      const seg = 6;
      for (let k = 0; k < seg; k++) {
        const a0 = (k / seg) * Math.PI;
        const a1 = ((k + 1) / seg) * Math.PI;
        const p0: V3 = [ru, ySpring + Math.sin(a0) * (vaultRise + 0.009), vm + Math.cos(a0) * rv];
        const p1: V3 = [ru, ySpring + Math.sin(a1) * (vaultRise + 0.009), vm + Math.cos(a1) * rv];
        emitStrut(f, s, p0, p1, 0.006, shade(timber, 1.04));
      }
    });
  }
  // Crisp bronze spine ridge beam atop vault (extends past end ribs -> zero coplanar end faces)
  f.rbox(f.b.m, bu0 - 0.012, vm - 0.009, bu1 + 0.012, vm + 0.009, ySpring + vaultRise + 0.014, 0.012, wc(BRONZE_WARM));

  // 5. Lush front terracotta herb planter boxes flanking the market entrance
  const pv0 = bv1 + 0.022;
  const pv1 = Math.min(hv - 0.032, bv1 + Math.min(0.092, d * 0.13));
  if (pv1 - pv0 > 0.035) {
    emitPlanterBalcony(f, bu0 + 0.01, pv0, bu0 + bw * 0.34, pv1, 0.012, terra, leaf, seed + 11);
    emitPlanterBalcony(f, bu1 - bw * 0.34, pv0, bu1 - 0.01, pv1, 0.012, terra, wc(LEAF_SUNLIT), seed + 23);
  }
  emitSolarLantern(f, -bw * 0.14, Math.min(hv - 0.034, bv1 + 0.048), 0.010, 0.072, on);
  emitSolarLantern(f, bw * 0.14, Math.min(hv - 0.034, bv1 + 0.048), 0.010, 0.072, on);
  solarGarden(lot);
  if (lot.hu < 0.9) windTurbine(lot.f, -lot.hu + 0.045, lot.hv - 0.05);
}

/**
 * 3. Pergola-Canopy Solar-Tile Garden Café:
 * Warm honey-timber & glass pavilion, deep cantilevered timber pergola overhang shading an outdoor
 * garden terrace, angled photovoltaic roof canopy framed in cream timber, and terracotta planters!
 */
export function buildSolarBambooCafe(lot: Lot): void {
  const { f, hu, hv } = lot;
  const m = lotMetrics(lot);
  const { u0, u1, v0, v1, w, d, boarded, on, wc, seed } = m;
  const s = f.b.s;

  const spruce = wc(GLULAM_SPRUCE);
  const cedar = wc(HONEY_CEDAR);
  const cream = wc(CREAM_LIME);
  const pv = wc(SOLAR_PV);
  const glass = wc(AQUA_GLASS);
  const terra = wc(TERRA_PLANTER);

  safePad(f, hu, hv, wc(SANDSTONE_WARM));

  const bu0 = u0 + Math.min(0.05, w * 0.06);
  const bu1 = u1 - Math.min(0.05, w * 0.06);
  const bv0 = v0 + 0.035;
  const bv1 = v1 - Math.min(0.17, d * 0.24);
  const bw = bu1 - bu0;

  // 1. Timber café deck + core pavilion base
  f.rbox(s, bu0 - 0.01, bv0, bu1 + 0.01, Math.min(hv - 0.032, v1 - 0.012), 0.012, 0.018, cedar, { top: spruce });
  const yDeck = 0.032;

  // 2. Wrap-around glazed garden café pavilion (confident pavilion height & calibrated warm glow `0.155`)
  const pavH = 0.26;
  const gCol = dayGlassTint(boarded ? rgb('#27333d') : glass, AMBER_LIT, on, 0.14);
  f.rbox(s, bu0, bv0, bu1, bv1, yDeck, 0.044, cream);
  f.rbox(f.b.g, bu0 + 0.008, bv0 + 0.008, bu1 - 0.008, bv1 - 0.008, yDeck + 0.046, pavH - 0.046, gCol, { e: on ? 0.155 : 0 });

  // Vertical bamboo/spruce mullions around pavilion (near-only detail)
  detail(f, () => {
    const cols = 4;
    for (let i = 0; i <= cols; i++) {
      const cu = bu0 + (i / cols) * bw;
      f.box(s, cu, yDeck + 0.044, bv1 + 0.005, 0.013, pavH - 0.042, 0.013, spruce);
      f.box(s, cu, yDeck + 0.044, bv0 - 0.005, 0.013, pavH - 0.042, 0.013, spruce);
    }
  });

  // 3. Sweeping cantilevered cream-trimmed photovoltaic solar-tile roof canopy extending over front patio!
  const canU0 = Math.max(-hu + 0.030, bu0 - 0.032);
  const canU1 = Math.min(hu - 0.030, bu1 + 0.032);
  const canV0 = Math.max(-hv + 0.030, bv0 - 0.022);
  const canV1 = Math.min(hv - 0.032, v1 - 0.018);
  const yCan = yDeck + pavH + 0.004;
  emitShedRoof(f, s, canU0, canV0, canU1, canV1, yCan, yCan + 0.095, true, pv, cream);
  // Crisp cream fascia edge beams framing the solar canopy
  emitStrut(f, s, [canU0 + 0.008, yCan + 0.099, canV1 - 0.006], [canU1 - 0.008, yCan + 0.099, canV1 - 0.006], 0.010, cream);
  // Front slim spruce pergola support columns carrying the deep overhang
  for (const cu of [canU0 + 0.028, (canU0 + canU1) * 0.5, canU1 - 0.028]) {
    f.box(s, cu, yDeck, canV1 - 0.022, 0.014, yCan + 0.088 - yDeck, 0.014, spruce);
  }

  // 4. Terracotta planters & garden seating on the shaded front café patio
  if (canV1 - bv1 > 0.06) {
    emitPlanterBalcony(f, canU0 + 0.016, canV1 - 0.048, canU0 + (canU1 - canU0) * 0.36, canV1 - 0.012, yDeck + 0.002, terra, wc(LEAF_EMERALD), seed + 13);
    emitPlanterBalcony(f, canU1 - (canU1 - canU0) * 0.36, canV1 - 0.048, canU1 - 0.016, canV1 - 0.012, yDeck + 0.002, terra, wc(LEAF_SUNLIT), seed + 29);
  }
  emitSolarLantern(f, 0, Math.min(hv - 0.034, canV1 - 0.022), yDeck, 0.066, on);
  solarGarden(lot);
}

/**
 * 4. Terraced Limestone & Planter Solar Villa (Earthship-inspired):
 * Stepped warm travertine volumes with deep sunlit conservatory glazing, a crisp cream-parapet
 * framed rooftop herb garden on the lower terrace, and an angled solar pergola atop the upper studio!
 */
export function buildSolarEarthshipVilla(lot: Lot): void {
  const { f, hu, hv } = lot;
  const m = lotMetrics(lot);
  const { u0, u1, v0, v1, w, d, boarded, on, lit, wc, seed } = m;
  const s = f.b.s;

  const trav = wc(TRAVERTINE);
  const cream = wc(CREAM_LIME);
  const spruce = wc(GLULAM_SPRUCE);
  const sedum = wc(SEDUM_MOSS);
  const pv = wc(SOLAR_PV);
  const glass = wc(AQUA_GLASS);

  safePad(f, hu, hv, wc(SANDSTONE_WARM));

  const bu0 = u0 + 0.025;
  const bu1 = u1 - 0.025;
  const bv0 = v0 + 0.025;
  const bv1 = v1 - 0.025;

  // 1. Broad stepped travertine ground story
  const y1 = windowedBlock(
    f,
    bu0,
    bv0,
    bu1,
    bv1,
    0.012,
    1,
    {
      wall: trav,
      trim: cream,
      roof: sedum,
      lit,
      boarded,
      parapet: false,
      cornice: false,
      clutter: false,
      entrance: false,
    },
    seed
  );

  // Deep south-facing earthship conservatory glazing band along +v front
  const bw = bu1 - bu0;
  f.rbox(
    f.b.g,
    bu0 + bw * 0.14,
    bv1 + 0.004,
    bu1 - bw * 0.14,
    bv1 + 0.012,
    0.034,
    y1 - 0.048,
    dayGlassTint(boarded ? rgb('#27333d') : glass, WARM_LIT, on, 0.14),
    { e: on ? 0.56 : 0 }
  );

  // 2. Setback upper travertine studio cube occupying the back-left quadrant
  const uSplit = bu0 + bw * 0.56;
  const vSplit = bv0 + (bv1 - bv0) * 0.56;
  const y2 = windowedBlock(
    f,
    bu0 + 0.012,
    bv0 + 0.012,
    uSplit,
    vSplit,
    y1 + 0.004,
    1,
    {
      wall: cream,
      trim: spruce,
      roof: sedum,
      lit,
      boarded,
      parapet: false,
      cornice: false,
      clutter: false,
      entrance: false,
    },
    seed + 19
  );

  // 3. Crisp cream-parapet framed rooftop herb gardens covering the exposed lower terraces!
  if (bv1 - vSplit > 0.12) {
    emitFramedGardenDeck(f, bu0 + 0.01, vSplit + 0.012, bu1 - 0.01, bv1 - 0.01, y1 + 0.002, cream, sedum, seed + 31, 0.024, 0.016, true);
  }
  if (bu1 - uSplit > 0.12) {
    emitFramedGardenDeck(f, uSplit + 0.012, bv0 + 0.01, bu1 - 0.01, vSplit + 0.004, y1 + 0.002, cream, wc(LEAF_SUNLIT), seed + 43, 0.024, 0.016, true);
  }

  // 4. Angled photovoltaic timber pergola crowning the upper studio deck
  emitParapetFrame(f, s, bu0 + 0.012, bv0 + 0.012, uSplit, vSplit, y2 + 0.002, 0.020, 0.014, cream);
  emitSolarPergola(f, bu0 + 0.030, bv0 + 0.030, uSplit - 0.018, vSplit - 0.018, y2 + 0.004, 0.068, spruce, pv);
  void w;
  void d;
  emitSolarLantern(f, bu1 - 0.03, bv1 - 0.03, y1 + 0.028, 0.058, on);
  solarGarden(lot);
  if (lot.hu < 0.9) windTurbine(lot.f, -lot.hu + 0.045, lot.hv - 0.05);
}

// ================================================================== D2 MEDIUM DENSITY (6 BUILDERS)

/**
 * 5. Cascading Hanging-Garden Timber Apartment:
 * Stepped cream-limestone & warm-spruce apartment block wrapped in cantilevered planter ledges
 * on every floor overflowing with lush multi-tone emerald foliage & crowned by a framed rooftop orchard!
 */
export function buildSolarHangingGardenBlock(lot: Lot): void {
  const { f, hu, hv } = lot;
  const m = lotMetrics(lot);
  const { u0, u1, v0, v1, boarded, on, wc, seed } = m;

  const cream = wc(CREAM_LIME);
  const spruce = wc(GLULAM_SPRUCE);
  const glass = wc(AQUA_GLASS);
  const leaf = wc(LEAF_EMERALD);

  safePad(f, hu, hv, wc(TRAVERTINE));

  const bu0 = u0 + 0.045;
  const bu1 = u1 - 0.045;
  const bv0 = v0 + 0.045;
  const bv1 = v1 - 0.055;
  const floors = clampFloorCount(lot, 4, 5);
  const blockH = floors * FLOOR_H + 0.04;

  // Watertight limestone & timber curtain apartment shell (`office: false`)
  const yTop = emitCurtainRingStack(
    f,
    () => rectRing(bu0, bv0, bu1, bv1),
    0.012,
    blockH,
    floors,
    cream,
    boarded ? rgb('#27353d') : glass,
    WARM_LIT,
    on,
    seed,
    cream,
    false
  );

  // Generous cantilevered hanging-garden planter balconies stepping rhythmically on every floor!
  const bw = bu1 - bu0;
  const balcDepth = Math.min(0.052, hv - 0.030 - bv1);
  const sideDepth = Math.min(0.040, hu - 0.030 - bu1);
  for (let fl = 1; fl < floors; fl++) {
    const by = 0.012 + fl * FLOOR_H + 0.008;
    const shift = fl % 2 === 0 ? 0.02 : bw * 0.22;
    const pLen = bw * 0.76;
    const pu0 = Math.max(bu0, bu0 + shift);
    const pu1 = Math.min(bu1, pu0 + pLen);
    if (balcDepth > 0.028) {
      emitPlanterBalcony(f, pu0, bv1 + 0.005, pu1, bv1 + balcDepth, by, fl % 2 === 0 ? cream : spruce, leaf, seed + fl * 17);
    }
    if (sideDepth > 0.028) {
      emitPlanterBalcony(f, bu1 + 0.005, bv0 + 0.06, bu1 + sideDepth, bv1 - 0.06, by, spruce, wc(LEAF_SUNLIT), seed + fl * 31);
    }
  }

  // Crisp bright cream-limestone framed rooftop orchard garden + solar pergola corner
  emitFramedGardenDeck(f, bu0, bv0, bu1, bv1, yTop + 0.002, cream, leaf, seed + 71, 0.028, 0.020, true);
  const pergU1 = bu0 + bw * 0.50;
  const pergV1 = bv0 + (bv1 - bv0) * 0.48;
  emitSolarPergola(f, bu0 + 0.026, bv0 + 0.026, pergU1, pergV1, yTop + 0.020, 0.066, spruce, wc(SOLAR_PV));
  solarGarden(lot);
  if (lot.hu < 0.9) windTurbine(lot.f, -lot.hu + 0.045, lot.hv - 0.05);
}

/**
 * 6. Glulam & Geodesic Skylight Atrium Hall:
 * Warm sandstone & glulam-timber civic hall with tall rhythmic exterior timber colonnade ribs,
 * luminous turquoise atrium bays, and a grand faceted glass-and-bronze geodesic skylight dome!
 */
export function buildSolarGeodesicHall(lot: Lot): void {
  const { f, hu, hv } = lot;
  const m = lotMetrics(lot);
  const { u0, u1, v0, v1, boarded, on, wc, seed } = m;
  const s = f.b.s;

  const sand = wc(SANDSTONE_WARM);
  const cream = wc(CREAM_LIME);
  const glulam = wc(GLULAM_SPRUCE);
  const bronze = wc(BRONZE_WARM);
  const glass = wc(CONSERVATORY_GLASS);
  const sedum = wc(SEDUM_MOSS);

  safePad(f, hu, hv, wc(TRAVERTINE));

  const bu0 = u0 + 0.032;
  const bu1 = u1 - 0.032;
  const bv0 = v0 + 0.032;
  const bv1 = v1 - 0.032;

  plinth(f, bu0, bv0, bu1, bv1, 0.012, 0.036, sand, 0.008);

  // Generous sunlit glass & sandstone atrium hall (`office: true`)
  const hallH = Math.max(0.38, 0.34 + Math.min(2, lot.level) * 0.07);
  const yHall = emitCurtainRingStack(
    f,
    () => rectRing(bu0, bv0, bu1, bv1),
    0.050,
    hallH,
    Math.max(3, Math.round(hallH / 0.11)),
    sand,
    boarded ? rgb('#27353d') : glass,
    COOL_LIT,
    on,
    seed,
    cream,
    true
  );

  // Exterior glulam portal ribs along front & back walls (offset proud by 0.012)
  const ribN = Math.max(4, Math.round((bu1 - bu0) / 0.18) + 1);
  for (let i = 0; i < ribN; i++) {
    const ru = bu0 + (i / (ribN - 1)) * (bu1 - bu0);
    f.box(s, ru, 0.050, bv1 + 0.012, 0.017, yHall - 0.048, 0.018, glulam);
    f.box(s, ru, 0.050, bv0 - 0.012, 0.017, yHall - 0.048, 0.018, glulam);
  }

  // Crisp cream-framed green sedum roof apron surrounding the central geodesic dome!
  emitFramedGardenDeck(f, bu0, bv0, bu1, bv1, yHall + 0.002, cream, sedum, seed + 19, 0.026, 0.018, false);

  // Grand luminous faceted glass-and-bronze geodesic skylight dome rising from a cream stone drum (far LOD!)
  const domeR = Math.min((bu1 - bu0) * 0.38, (bv1 - bv0) * 0.38);
  const cu = (bu0 + bu1) * 0.5;
  const cv = (bv0 + bv1) * 0.5;
  f.cyl(s, cu, yHall + 0.020, cv, domeR * 1.06, 0.028, cream, 12, domeR * 1.04, cream);
  const yApex = emitGeodesicDome(f, cu, cv, yHall + 0.050, domeR, 0.88, boarded ? rgb('#27353d') : glass, bronze, on, 0.148, 10, 4);
  emitSpireBeacon(f, cu, cv, yApex + 0.006, 0.009, 0.020, on, BEACON_GOLD);
  solarGarden(lot);
  if (lot.hu < 0.9) windTurbine(lot.f, -lot.hu + 0.045, lot.hv - 0.05);
}

/**
 * 7. Limestone Colonnade & Vine-Canopy Galleria:
 * Arched biophilic cream-limestone ground arcade with sunlit gallery glass, warm limestone & cedar
 * upper floors, overhead timber vine-trellis canopy, and a pitched glass rooftop conservatory!
 */
export function buildSolarBotanicArcade(lot: Lot): void {
  const { f, hu, hv } = lot;
  const m = lotMetrics(lot);
  const { u0, u1, v0, v1, boarded, on, wc, seed } = m;
  const s = f.b.s;

  const cream = wc(CREAM_LIME);
  const trav = wc(TRAVERTINE);
  const cedar = wc(HONEY_CEDAR);
  const glass = wc(AQUA_GLASS);
  const leaf = wc(LEAF_EMERALD);

  safePad(f, hu, hv, wc(SANDSTONE_WARM));

  const bu0 = u0 + 0.025;
  const bu1 = u1 - 0.025;
  const bv0 = v0 + 0.025;
  const bv1 = v1 - 0.025;
  const bw = bu1 - bu0;

  // 1. Ground-level biophilic limestone colonnade arcade (+v recessed gallery shopfront)
  const arcH = FLOOR_H * 1.35;
  const colV = bv1 - 0.022;
  const colN = Math.max(4, Math.round(bw / 0.16) + 1);
  // Recessed warm-glowing glazed galleria behind colonnade (calibrated shop emissive 0.152)
  f.rbox(
    f.b.g,
    bu0 + 0.014,
    bv0 + 0.014,
    bu1 - 0.014,
    bv1 - 0.055,
    0.012,
    arcH,
    dayGlassTint(boarded ? rgb('#27353d') : glass, AMBER_LIT, on, 0.14),
    { e: on ? 0.152 : 0 }
  );
  // Limestone arcade piers + overhead entablature beam
  for (let i = 0; i < colN; i++) {
    const cu = bu0 + 0.018 + (i / (colN - 1)) * (bw - 0.036);
    f.box(s, cu, 0.012, colV, 0.024, arcH, 0.026, cream);
  }
  f.rbox(s, bu0 - 0.004, bv0 - 0.004, bu1 + 0.004, bv1 + 0.004, 0.012 + arcH + 0.002, 0.022, cream, { top: shade(cream, 1.04) });

  // 2. Upper limestone & cedar studio floors
  const yMid = 0.012 + arcH + 0.026;
  const upFloors = clampFloorCount(lot, 3, 4);
  const yTop = emitCurtainRingStack(
    f,
    () => rectRing(bu0 + 0.008, bv0 + 0.008, bu1 - 0.008, bv1 - 0.008),
    yMid,
    upFloors * FLOOR_H,
    upFloors,
    trav,
    boarded ? rgb('#27353d') : glass,
    WARM_LIT,
    on,
    seed + 13,
    cream,
    false
  );

  // Projecting vine-draped timber trellis canopy above the ground colonnade
  const trelV1 = Math.min(hv - 0.028, bv1 + 0.044);
  if (trelV1 > bv1 + 0.016) {
    f.rbox(s, bu0, bv1 + 0.004, bu1, trelV1, yMid - 0.006, 0.010, cedar);
    emitPlanterBalcony(f, bu0 + 0.015, bv1 + 0.006, bu1 - 0.015, trelV1 - 0.004, yMid + 0.006, cream, leaf, seed + 29);
  }

  // 3. Framed lush roof garden & central pitched glass botanic conservatory (far LOD!)
  emitFramedGardenDeck(f, bu0, bv0, bu1, bv1, yTop + 0.002, cream, leaf, seed + 41, 0.026, 0.018, false);
  const cu0 = bu0 + bw * 0.20;
  const cu1 = bu1 - bw * 0.20;
  const cv0 = bv0 + (bv1 - bv0) * 0.24;
  const cv1 = bv1 - (bv1 - bv0) * 0.24;
  if (cu1 - cu0 > 0.14 && cv1 - cv0 > 0.12) {
    const cH = 0.064;
    const gCol = dayGlassTint(boarded ? rgb('#27353d') : wc(CONSERVATORY_GLASS), WARM_LIT, on, 0.14);
    f.rbox(f.b.g, cu0, cv0, cu1, cv1, yTop + 0.018, cH, gCol, { e: on ? 0.152 : 0 });
    // Opaque cream-limestone/timber eaves cornice capping the flat glass box top cleanly
    f.rbox(s, cu0 - 0.004, cv0 - 0.004, cu1 + 0.004, cv1 + 0.004, yTop + 0.018 + cH + 0.002, 0.008, cream, { top: shade(cream, 1.04) });
    f.prismU(f.b.g, cu0, cu1, cv0, cv1, yTop + 0.018 + cH + 0.012, 0.056, gCol, shade(gCol, 0.92));
    f.rbox(f.b.m, cu0 - 0.004, (cv0 + cv1) * 0.5 - 0.006, cu1 + 0.004, (cv0 + cv1) * 0.5 + 0.006, yTop + 0.018 + cH + 0.068, 0.008, wc(BRONZE_WARM));
  }
  solarGarden(lot);
  if (lot.hu < 0.9) windTurbine(lot.f, -lot.hu + 0.045, lot.hv - 0.05);
}

/**
 * 8. Stepped Amphitheater-Roof Eco-Residence:
 * Dramatic 4-tier ziggurat eco-housing descending toward the street (+v), every step finished with
 * a crisp cream-limestone-framed lush green terrace park & crowned by a honey-spruce solar pergola!
 */
export function buildSolarTerraceCommons(lot: Lot): void {
  const { f, hu, hv } = lot;
  const m = lotMetrics(lot);
  const { u0, u1, v0, v1, boarded, on, wc, seed } = m;

  const cream = wc(CREAM_LIME);
  const trav = wc(TRAVERTINE);
  const spruce = wc(GLULAM_SPRUCE);
  const glass = wc(AQUA_GLASS);
  const leaf = wc(LEAF_EMERALD);
  const sunlit = wc(LEAF_SUNLIT);

  safePad(f, hu, hv, wc(SANDSTONE_WARM));

  const bu0 = u0 + 0.022;
  const bu1 = u1 - 0.022;
  const bv0 = v0 + 0.022;
  const bv1 = v1 - 0.022;
  const totalD = bv1 - bv0;

  // 4-tier descending ziggurat steps (tallest at back -v, stepping down cleanly toward street +v)
  const tiers = 4;
  const maxH = Math.max(0.58, 0.52 + Math.min(2, lot.level) * 0.08);
  const tierStepH = maxH / tiers;
  let yPrev = 0.012;
  let prevV1 = bv1;

  for (let i = 0; i < tiers; i++) {
    const vEnd = bv1 - i * (totalD * 0.21);
    const vStart = bv0;
    const uInset = i * 0.016;
    const tu0 = bu0 + uInset;
    const tu1 = bu1 - uInset;
    const yNext = emitCurtainRingStack(
      f,
      () => rectRing(tu0, vStart, tu1, vEnd),
      yPrev,
      tierStepH,
      2,
      i % 2 === 0 ? trav : cream,
      boarded ? rgb('#27353d') : glass,
      WARM_LIT,
      on,
      seed + i * 23,
      cream,
      false
    );

    // On every lower terrace step exposed in front of the next tier, add a crisp framed green park terrace!
    if (i > 0 && prevV1 - vEnd > 0.065) {
      const pu0 = bu0 + (i - 1) * 0.016;
      const pu1 = bu1 - (i - 1) * 0.016;
      emitFramedGardenDeck(f, pu0 + 0.006, vEnd + 0.010, pu1 - 0.006, prevV1 - 0.006, yPrev - 0.002, cream, i % 2 === 0 ? leaf : sunlit, seed + i * 37, 0.022, 0.015, true);
    }

    prevV1 = vEnd;
    yPrev = yNext + 0.004;
  }

  // Summit tier framed green roof + warm honey-spruce solar pergola (far LOD!)
  const topU0 = bu0 + (tiers - 1) * 0.016;
  const topU1 = bu1 - (tiers - 1) * 0.016;
  emitFramedGardenDeck(f, topU0, bv0, topU1, prevV1, yPrev - 0.002, cream, sunlit, seed + 91, 0.024, 0.016, false);
  emitSolarPergola(f, topU0 + 0.024, bv0 + 0.022, topU1 - 0.024, prevV1 - 0.022, yPrev + 0.014, 0.068, spruce, wc(SOLAR_PV));
  solarGarden(lot);
  if (lot.hu < 0.9) windTurbine(lot.f, -lot.hu + 0.045, lot.hv - 0.05);
}

/**
 * 9. Cross-Laminated Timber & Solar-Louver Block:
 * Honey-spruce CLT housing block wrapped in crisp vertical warm-cedar solar louver fins, recessed
 * corner glass wintergardens, a sculptural sloped timber wind-scoop monitor, and framed roof garden!
 */
export function buildSolarTimberCoop(lot: Lot): void {
  const { f, hu, hv } = lot;
  const m = lotMetrics(lot);
  const { u0, u1, v0, v1, boarded, on, wc, seed } = m;
  const s = f.b.s;

  const spruce = wc(GLULAM_SPRUCE);
  const cedar = wc(HONEY_CEDAR);
  const cream = wc(CREAM_LIME);
  const glass = wc(AQUA_GLASS);
  const sedum = wc(SEDUM_MOSS);

  safePad(f, hu, hv, wc(TRAVERTINE));

  const bu0 = u0 + 0.036;
  const bu1 = u1 - 0.036;
  const bv0 = v0 + 0.036;
  const bv1 = v1 - 0.036;
  const floors = clampFloorCount(lot, 4, 5);
  const bodyH = floors * FLOOR_H + 0.03;

  // Main CLT & glass residential block (`office: false`)
  const yTop = emitCurtainRingStack(
    f,
    () => rectRing(bu0, bv0, bu1, bv1),
    0.012,
    bodyH,
    floors,
    spruce,
    boarded ? rgb('#27353d') : glass,
    WARM_LIT,
    on,
    seed,
    cream,
    false
  );

  // Rhythmic vertical warm-cedar solar louver fins around front & side facades (near-only detail)
  detail(f, () => {
    const finN = Math.max(5, Math.round((bu1 - bu0) / 0.13));
    for (let i = 0; i <= finN; i++) {
      const fu = bu0 + (i / finN) * (bu1 - bu0);
      f.box(s, fu, 0.024, bv1 + 0.012, 0.011, yTop - 0.028, 0.018, cedar);
      f.box(s, fu, 0.024, bv0 - 0.012, 0.011, yTop - 0.028, 0.018, cedar);
    }
    const sideFins = Math.max(3, Math.round((bv1 - bv0) / 0.15));
    for (let i = 1; i < sideFins; i++) {
      const fv = bv0 + (i / sideFins) * (bv1 - bv0);
      f.box(s, bu1 + 0.012, 0.024, fv, 0.018, yTop - 0.028, 0.011, cedar);
      f.box(s, bu0 - 0.012, 0.024, fv, 0.018, yTop - 0.028, 0.011, cedar);
    }
  });

  // Crisp bright-cream framed rooftop garden deck
  emitFramedGardenDeck(f, bu0, bv0, bu1, bv1, yTop + 0.002, cream, sedum, seed + 29, 0.026, 0.018, true);

  // Sculptural sloped timber wind-scoop ventilation monitor rising cleanly on the back-right quadrant (far LOD!)
  const wu0 = (bu0 + bu1) * 0.5 - 0.02;
  const wu1 = bu1 - 0.032;
  const wv0 = bv0 + 0.032;
  const wv1 = (bv0 + bv1) * 0.5 + 0.02;
  if (wu1 - wu0 > 0.12 && wv1 - wv0 > 0.10) {
    const scoopBase = yTop + 0.020;
    f.rbox(s, wu0, wv0, wu1, wv1, scoopBase, 0.048, spruce);
    // Illuminated intake louver glazing facing +v
    f.quad(
      f.b.g,
      [wu0 + 0.014, scoopBase + 0.008, wv1 + 0.005],
      [wu1 - 0.014, scoopBase + 0.008, wv1 + 0.005],
      [wu1 - 0.014, scoopBase + 0.042, wv1 + 0.005],
      [wu0 + 0.014, scoopBase + 0.042, wv1 + 0.005],
      dayGlassTint(boarded ? rgb('#27353d') : glass, COOL_LIT, on, 0.14),
      on ? 0.154 : 0
    );
    emitShedRoof(f, s, wu0 - 0.008, wv0 - 0.006, wu1 + 0.008, wv1 + 0.008, scoopBase + 0.050, scoopBase + 0.128, true, cedar, spruce);
  }
  solarGarden(lot);
  if (lot.hu < 0.9) windTurbine(lot.f, -lot.hu + 0.045, lot.hv - 0.05);
}

/**
 * 10. Rooftop Pond & Glass-Pavilion Eco-Loft:
 * Warm limestone & cedar loft crowned by a crisp bright-limestone-framed reflective turquoise
 * rooftop water-garden basin beside a glowing honey-timber & glass rooftop tea pavilion!
 */
export function buildSolarWaterGardenLoft(lot: Lot): void {
  const { f, hu, hv } = lot;
  const m = lotMetrics(lot);
  const { u0, u1, v0, v1, boarded, on, wc, seed } = m;
  const s = f.b.s;

  const cream = wc(CREAM_LIME);
  const trav = wc(TRAVERTINE);
  const cedar = wc(HONEY_CEDAR);
  const water = wc(TURQUOISE_WATER);
  const glass = wc(CONSERVATORY_GLASS);
  const leaf = wc(LEAF_EMERALD);

  safePad(f, hu, hv, wc(SANDSTONE_WARM));

  const bu0 = u0 + 0.028;
  const bu1 = u1 - 0.028;
  const bv0 = v0 + 0.028;
  const bv1 = v1 - 0.028;
  const floors = clampFloorCount(lot, 4, 5);
  const bodyH = floors * FLOOR_H + 0.03;

  // Main limestone & cedar eco-loft block (`office: false`)
  const yTop = emitCurtainRingStack(
    f,
    () => rectRing(bu0, bv0, bu1, bv1),
    0.012,
    bodyH,
    floors,
    trav,
    boarded ? rgb('#27353d') : glass,
    WARM_LIT,
    on,
    seed,
    cream,
    false
  );

  // Crisp bright cream perimeter roof coping
  emitParapetFrame(f, s, bu0, bv0, bu1, bv1, yTop + 0.002, 0.028, 0.020, cream);
  const iu0 = bu0 + 0.026;
  const iu1 = bu1 - 0.026;
  const iv0 = bv0 + 0.026;
  const iv1 = bv1 - 0.026;
  const midU = (iu0 + iu1) * 0.5;

  // Left half: Framed reflective turquoise rooftop water-garden basin (`f.b.g`, zero z-fighting!)
  const poolU1 = midU - 0.014;
  if (poolU1 - iu0 > 0.12) {
    emitParapetFrame(f, s, iu0, iv0, poolU1, iv1, yTop + 0.004, 0.020, 0.014, cream);
    // Shimmering turquoise reflection pond surface inset cleanly inside limestone rim
    f.rbox(
      f.b.g,
      iu0 + 0.018,
      iv0 + 0.018,
      poolU1 - 0.018,
      iv1 - 0.018,
      yTop + 0.006,
      0.011,
      dayGlassTint(water, COOL_LIT, on, 0.10),
      { top: dayGlassTint(shade(water, 1.08), COOL_LIT, on, 0.10), e: 0 }
    );
    // Floating timber stepping stones & lily-pad foliage dot
    detail(f, () => {
      const pu = (iu0 + poolU1) * 0.5;
      const pv = (iv0 + iv1) * 0.5;
      f.box(s, pu, yTop + 0.019, pv - 0.03, 0.044, 0.006, 0.022, cedar);
      f.dome(s, pu - 0.02, yTop + 0.019, pv + 0.035, 0.018, leaf, 6, 2, 0.65);
    });
  }

  // Right half: Luminous honey-timber & glass rooftop tea pavilion + framed planter strip (far LOD!)
  const pavU0 = midU + 0.014;
  const pavV1 = iv0 + (iv1 - iv0) * 0.66;
  if (iu1 - pavU0 > 0.12 && pavV1 - iv0 > 0.12) {
    const pavH = 0.098;
    f.rbox(s, pavU0, iv0, iu1, pavV1, yTop + 0.004, 0.014, cedar);
    f.rbox(
      f.b.g,
      pavU0 + 0.010,
      iv0 + 0.010,
      iu1 - 0.010,
      pavV1 - 0.010,
      yTop + 0.020,
      pavH,
      dayGlassTint(boarded ? rgb('#27353d') : glass, WARM_LIT, on, 0.14),
      { e: on ? 0.58 : 0 }
    );
    // Overhanging warm timber pavilion roof slab
    f.rbox(s, pavU0 - 0.012, iv0 - 0.012, iu1 + 0.012, pavV1 + 0.012, yTop + 0.022 + pavH, 0.014, cedar, { top: cream });
  }
  if (iv1 - pavV1 > 0.065 && iu1 - pavU0 > 0.10) {
    emitFramedGardenDeck(f, pavU0, pavV1 + 0.012, iu1, iv1, yTop + 0.004, cream, wc(LEAF_SUNLIT), seed + 53, 0.020, 0.012, true);
  }
  solarGarden(lot);
  if (lot.hu < 0.9) windTurbine(lot.f, -lot.hu + 0.045, lot.hv - 0.05);
}

// ================================================================== D3 LIVING PANTHEON SOLARPUNK TOWERS (10 BUILDERS)

/**
 * 11. Vertical Forest Mass-Timber Tower (Bosco Verticale inspired):
 * Warm cream-limestone & honey-cedar tower shaft ringed by dramatic staggered cantilevered planter
 * balconies teeming with multi-tone emerald & sunlit-leaf foliage, crowned by a framed sky-forest!
 */
export function buildSolarVerticalForest(lot: Lot): void {
  const { f, hu, hv } = lot;
  const m = lotMetrics(lot);
  const { heightScale, boarded, on, wc, seed } = m;

  const cream = wc(CREAM_LIME);
  const cedar = wc(HONEY_CEDAR);
  const glass = wc(AQUA_GLASS);
  const leaf = wc(LEAF_EMERALD);

  safePad(f, hu, hv, wc(TRAVERTINE));
  solarGarden(lot);

  const maxU = hu - 0.036;
  const maxV = hv - 0.036;
  const hw = maxU * 0.64;
  const hd = maxV * 0.62;

  // 1. Warm limestone & cedar biophilic podium (`office: false`)
  const podH = Math.max(0.15, 0.15 * heightScale);
  const yPod = emitCurtainRingStack(
    f,
    () => rectRing(-maxU * 0.92, -maxV * 0.90, maxU * 0.92, maxV * 0.90),
    0.012,
    podH,
    2,
    cream,
    boarded ? rgb('#27353d') : glass,
    WARM_LIT,
    on,
    seed,
    cream,
    false
  );

  // 2. Main mass-timber & cream-stone residential tower (`office: false`)
  const shaftH = Math.max(1.18, 1.38 * heightScale);
  const yTop = emitCurtainRingStack(
    f,
    () => rectRing(-hw, -hd, hw, hd),
    yPod + 0.004,
    shaftH,
    Math.max(11, Math.round(12 * heightScale)),
    cedar,
    boarded ? rgb('#27353d') : glass,
    WARM_LIT,
    on,
    seed + 17,
    cream,
    false
  );

  // 3. Signature Bosco Verticale staggered cantilevered limestone planter ledges on ALL 4 facades!
  const ledgeTiers = Math.max(6, Math.round(7 * heightScale));
  const outU = Math.min(0.068, maxU - hw - 0.006);
  const outV = Math.min(0.068, maxV - hd - 0.006);
  for (let i = 1; i <= ledgeTiers; i++) {
    const ly = yPod + 0.012 + (shaftH * i) / (ledgeTiers + 0.5);
    const even = i % 2 === 0;
    if (outV > 0.032) {
      // Front (+v) & Back (-v) staggered cantilevered forest balconies
      const uA = even ? -hw : -hw * 0.45;
      const uB = even ? hw * 0.55 : hw;
      emitPlanterBalcony(f, uA, hd + 0.005, uB, hd + outV, ly, cream, even ? leaf : wc(LEAF_SUNLIT), seed + i * 19);
      emitPlanterBalcony(f, -uB, -hd - outV, -uA, -hd - 0.005, ly, cream, even ? wc(LEAF_SUNLIT) : leaf, seed + i * 29);
    }
    if (outU > 0.032) {
      // Right (+u) & Left (-u) staggered cantilevered forest balconies
      const vA = even ? -hd * 0.50 : -hd;
      const vB = even ? hd : hd * 0.50;
      emitPlanterBalcony(f, hw + 0.005, vA, hw + outU, vB, ly, cream, even ? wc(LEAF_DEEP) : leaf, seed + i * 41);
      emitPlanterBalcony(f, -hw - outU, -vB, -hw - 0.005, -vA, ly, cream, leaf, seed + i * 53);
    }
  }

  // 4. Framed sky-forest roof deck + bronze lantern spire (far LOD!)
  emitFramedGardenDeck(f, -hw - 0.010, -hd - 0.010, hw + 0.010, hd + 0.010, yTop + 0.002, cream, leaf, seed + 83, 0.030, 0.020, true);
  emitSpireBeacon(f, 0, 0, yTop + 0.036, 0.010, 0.024, on, BEACON_GOLD);
}

/**
 * 12. Skylight-Oculus Pantheon Skyscraper:
 * Fluted cream-limestone & warm-glulam octagonal tower shaft rising from a colonnaded classical-
 * biophilic podium to a monumental sunlit glass-and-bronze Pantheon skylight dome & oculus!
 */
export function buildSolarPantheonDomeTower(lot: Lot): void {
  const { f, hu, hv } = lot;
  const m = lotMetrics(lot);
  const { heightScale, boarded, on, wc, seed } = m;
  const s = f.b.s;
  const met = f.b.m;

  const cream = wc(CREAM_LIME);
  const trav = wc(TRAVERTINE);
  const spruce = wc(GLULAM_SPRUCE);
  const bronze = wc(BRONZE_WARM);
  const glass = wc(CONSERVATORY_GLASS);
  const leaf = wc(LEAF_EMERALD);

  safePad(f, hu, hv, wc(SANDSTONE_WARM));
  solarGarden(lot);

  const maxR = Math.min(hu, hv) - 0.038;

  // 1. Grand colonnaded biophilic limestone podium with framed garden apron
  const podH = Math.max(0.18, 0.18 * heightScale);
  const podRing = chamferRing(maxR * 0.94, maxR * 0.94, maxR * 0.24);
  emitLoft(f, s, podRing, podRing, 0.012, 0.012 + podH, trav, cream, 0, true);
  // Classical exterior podium columns
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2 + Math.PI / 8;
    f.cyl(s, Math.cos(a) * maxR * 0.88, 0.012, Math.sin(a) * maxR * 0.88, 0.020, podH, cream, 6);
  }

  // 2. Fluted cream-limestone & aqua-glass octagonal Pantheon tower shaft (`office: true`)
  const shaftR = maxR * 0.72;
  const shaftH = Math.max(1.14, 1.34 * heightScale);
  const yShaft = emitCurtainRingStack(
    f,
    (t) => regularRing(8, shaftR * (1 - t * 0.08), shaftR * (1 - t * 0.08), Math.PI / 8),
    0.012 + podH + 0.004,
    shaftH,
    Math.max(11, Math.round(12 * heightScale)),
    cream,
    boarded ? rgb('#27353d') : glass,
    COOL_LIT,
    on,
    seed,
    cream,
    true
  );

  // Fluted vertical honey-glulam & limestone buttress ribs climbing the 8 corners (near-only detail)
  detail(f, () => {
    for (let i = 0; i < 8; i++) {
      const a = Math.PI / 8 - (i / 8) * Math.PI * 2;
      emitStrut(
        f,
        s,
        [Math.cos(a) * (shaftR + 0.010), 0.012 + podH + 0.008, Math.sin(a) * (shaftR + 0.010)],
        [Math.cos(a) * (shaftR * 0.92 + 0.010), yShaft + 0.004, Math.sin(a) * (shaftR * 0.92 + 0.010)],
        0.011,
        i % 2 === 0 ? spruce : cream
      );
    }
  });

  // 3. Classical-biophilic colonnaded drum + grand sunlit glass-and-bronze Pantheon skylight dome (far LOD!)
  const drumR = shaftR * 0.86;
  const drumH = Math.max(0.11, 0.12 * heightScale);
  f.cyl(s, 0, yShaft + 0.004, 0, drumR * 1.06, 0.024, cream, 12, drumR * 1.04, cream);
  // Recessed glowing clerestory drum ring
  const drumRing = regularRing(12, drumR * 0.92, drumR * 0.92, 0);
  emitLoft(
    f,
    f.b.g,
    drumRing,
    drumRing,
    yShaft + 0.030,
    yShaft + 0.030 + drumH,
    dayGlassTint(boarded ? rgb('#27353d') : glass, WARM_LIT, on, 0.14),
    cream,
    on ? 0.156 : 0,
    true
  );
  // Colonnade ring of slim cream stone columns around the drum + tiny planter ring accents (domes in near detail)
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    f.cyl(s, Math.cos(a) * drumR * 1.01, yShaft + 0.028, Math.sin(a) * drumR * 1.01, 0.011, drumH, cream, 6);
  }
  detail(f, () => {
    for (let i = 0; i < 12; i += 3) {
      const a = (i / 12) * Math.PI * 2;
      f.dome(s, Math.cos(a) * drumR * 0.98, yShaft + 0.028, Math.sin(a) * drumR * 0.98, 0.020, leaf, 5, 2, 0.9);
    }
  });
  const yDomeBase = yShaft + 0.030 + drumH + 0.004;
  f.cyl(s, 0, yDomeBase, 0, drumR * 1.04, 0.018, cream, 12);
  const yApex = emitGeodesicDome(f, 0, 0, yDomeBase + 0.020, drumR * 0.96, 0.96, boarded ? rgb('#27353d') : glass, bronze, on, 0.148, 12, 4);

  // Sculpted Pantheon oculus lantern ring + golden finial beacon
  f.cyl(met, 0, yApex - 0.008, 0, drumR * 0.24, 0.030, bronze, 10, drumR * 0.20, bronze);
  emitSpireBeacon(f, 0, 0, yApex + 0.024, 0.011, 0.028, on, BEACON_GOLD);
}

/**
 * 13. Split-Portal Wind-Turbine Eco-Skyscraper:
 * Twin tapered biophilic mass-timber & aqua-glass towers bridged high in the sky by a sculpted
 * wind-turbine portal housing a crisp 3-blade white turbine rotor and a framed sky-garden bridge!
 */
export function buildSolarWindSpire(lot: Lot): void {
  const { f, hu, hv } = lot;
  const m = lotMetrics(lot);
  const { heightScale, boarded, on, wc, seed } = m;
  const s = f.b.s;
  const met = f.b.m;

  const cream = wc(CREAM_LIME);
  const spruce = wc(GLULAM_SPRUCE);
  const glass = wc(AQUA_GLASS);
  const leaf = wc(LEAF_EMERALD);
  const white = rgb('#e4e8ed');

  safePad(f, hu, hv, wc(TRAVERTINE));
  solarGarden(lot);

  const maxU = hu - 0.036;
  const maxV = hv - 0.036;

  // 1. Shared biophilic limestone podium with framed garden plaza
  const podH = Math.max(0.14, 0.14 * heightScale);
  const yPod = emitCurtainRingStack(
    f,
    () => rectRing(-maxU, -maxV * 0.84, maxU, maxV * 0.84),
    0.012,
    podH,
    2,
    cream,
    boarded ? rgb('#27353d') : glass,
    COOL_LIT,
    on,
    seed,
    cream,
    true
  );

  // 2. Twin tapered mass-timber & aqua-glass towers separated by a clean central wind-portal void!
  const gap = Math.max(0.16, maxU * 0.56);
  const tw = Math.max(0.11, (maxU - gap * 0.5) * 0.92);
  const td = maxV * 0.62;
  const shaftH = Math.max(1.26, 1.48 * heightScale);

  const leftCu = -(gap * 0.5 + tw * 0.5);
  const rightCu = gap * 0.5 + tw * 0.5;

  const yLeft = emitCurtainRingStack(
    f,
    (t) => rectRing(leftCu - tw * (0.5 - t * 0.08), -td * (1 - t * 0.12), leftCu + tw * (0.5 - t * 0.08), td * (1 - t * 0.12)),
    yPod + 0.004,
    shaftH,
    Math.max(11, Math.round(13 * heightScale)),
    spruce,
    boarded ? rgb('#27353d') : glass,
    COOL_LIT,
    on,
    seed + 19,
    cream,
    true
  );
  const yRight = emitCurtainRingStack(
    f,
    (t) => rectRing(rightCu - tw * (0.5 - t * 0.08), -td * (1 - t * 0.12), rightCu + tw * (0.5 - t * 0.08), td * (1 - t * 0.12)),
    yPod + 0.004,
    shaftH,
    Math.max(11, Math.round(13 * heightScale)),
    spruce,
    boarded ? rgb('#27353d') : glass,
    COOL_LIT,
    on,
    seed + 37,
    cream,
    true
  );

  // Framed garden pocket at the base of the central wind canyon
  if (gap > 0.12) {
    emitFramedGardenDeck(f, -gap * 0.44, -td * 0.72, gap * 0.44, td * 0.72, yPod + 0.004, cream, leaf, seed + 51, 0.022, 0.014, true);
  }

  // 3. Sculpted Wind-Turbine Portal Bridge uniting the twin towers near 72% height (far LOD!)
  const yPortalBot = yPod + shaftH * 0.62;
  const portalH = Math.min(gap * 1.15, shaftH * 0.24);
  const yPortalMid = yPortalBot + portalH * 0.5;
  const yPortalTop = yPortalBot + portalH;
  const bridgeU0 = leftCu + tw * 0.36;
  const bridgeU1 = rightCu - tw * 0.36;

  // Lower & upper bridge beams framing the turbine opening
  f.rbox(s, bridgeU0, -td * 0.58, bridgeU1, td * 0.58, yPortalBot - 0.026, 0.024, cream, { top: spruce });
  f.rbox(s, bridgeU0, -td * 0.66, bridgeU1, td * 0.66, yPortalTop + 0.004, 0.028, cream, { top: cream });

  // Framed lush sky-garden deck perched atop the portal bridge!
  if (bridgeU1 - bridgeU0 > 0.10) {
    emitFramedGardenDeck(f, bridgeU0 + 0.008, -td * 0.60, bridgeU1 - 0.008, td * 0.60, yPortalTop + 0.034, cream, wc(LEAF_SUNLIT), seed + 67, 0.022, 0.014, true);
  }

  // Sculpted 3-blade horizontal-axis wind turbine centered cleanly inside the open sky portal!
  const turbR = Math.min(gap * 0.42, portalH * 0.42);
  if (turbR > 0.03) {
    // Support nacelle horizontal pod & hub
    f.hcylV(met, -td * 0.34, td * 0.34, 0, yPortalMid, Math.max(0.014, turbR * 0.16), white, 8);
    // Crisp 3-blade wind rotor facing +v
    for (let b = 0; b < 3; b++) {
      const a = Math.PI * 0.5 + (b * Math.PI * 2) / 3;
      const tipU = Math.cos(a) * turbR;
      const tipY = yPortalMid + Math.sin(a) * turbR;
      emitStrut(f, met, [0, yPortalMid, td * 0.12], [tipU, tipY, td * 0.12], Math.max(0.006, turbR * 0.08), white);
    }
    // Glowing subtle aerodynamic ring halo accent on the turbine portal frame (when powered)
    const ringSeg = 8;
    const ringR = turbR * 1.12;
    for (let i = 0; i < ringSeg; i++) {
      const a0 = (i / ringSeg) * Math.PI * 2;
      const a1 = ((i + 1) / ringSeg) * Math.PI * 2;
      emitStrut(
        f,
        met,
        [Math.cos(a0) * ringR, yPortalMid + Math.sin(a0) * ringR, 0],
        [Math.cos(a1) * ringR, yPortalMid + Math.sin(a1) * ringR, 0],
        0.007,
        wc(BRONZE_WARM)
      );
    }
  }

  // 4. Twin summit crowns & beacons (far LOD!)
  const topY = Math.max(yLeft, yRight);
  const topW = tw * 0.84;
  emitFramedGardenDeck(f, leftCu - topW * 0.5, -td * 0.86, leftCu + topW * 0.5, td * 0.86, yLeft + 0.002, cream, leaf, seed + 79, 0.024, 0.014, false);
  emitFramedGardenDeck(f, rightCu - topW * 0.5, -td * 0.86, rightCu + topW * 0.5, td * 0.86, yRight + 0.002, cream, leaf, seed + 89, 0.024, 0.014, false);
  emitSpireBeacon(f, leftCu, 0, topY + 0.032, 0.009, 0.024, on, BEACON_GOLD);
  emitSpireBeacon(f, rightCu, 0, topY + 0.032, 0.009, 0.024, on, BEACON_GOLD);
}

/**
 * 14. Stepped Terraced Hanging-Garden Arcology:
 * Monumental 4-tier cascading limestone-and-timber pyramid arcology stepping gracefully inward at
 * every level, with crisp bright-cream-framed verdant garden terraces around every setback & a
 * glowing apex glass conservatory!
 */
export function buildSolarHangingArcology(lot: Lot): void {
  const { f, hu, hv } = lot;
  const m = lotMetrics(lot);
  const { heightScale, boarded, on, wc, seed } = m;
  const s = f.b.s;

  const cream = wc(CREAM_LIME);
  const trav = wc(TRAVERTINE);
  const spruce = wc(GLULAM_SPRUCE);
  const glass = wc(AQUA_GLASS);
  const leaf = wc(LEAF_EMERALD);
  const sunlit = wc(LEAF_SUNLIT);

  safePad(f, hu, hv, wc(SANDSTONE_WARM));
  solarGarden(lot);

  const maxU = hu - 0.036;
  const maxV = hv - 0.036;

  // 4 monumental cascading arcology pyramid tiers
  const tierScales = [0.96, 0.74, 0.54, 0.36];
  const tierWeights = [0.28, 0.26, 0.24, 0.22];
  const totalH = Math.max(1.22, 1.46 * heightScale);

  let yCur = 0.012;
  for (let i = 0; i < tierScales.length; i++) {
    const hw = maxU * tierScales[i];
    const hd = maxV * tierScales[i];
    const th = totalH * tierWeights[i];
    const yTop = emitCurtainRingStack(
      f,
      () => rectRing(-hw, -hd, hw, hd),
      yCur,
      th,
      Math.max(3, Math.round(th / 0.11)),
      i % 2 === 0 ? trav : spruce,
      boarded ? rgb('#27353d') : glass,
      WARM_LIT,
      on,
      seed + i * 29,
      cream,
      false
    );

    // Crisp cream parapet rim & lush framed terrace garden ring along the exposed setback shoulder!
    emitParapetFrame(f, s, -hw, -hd, hw, hd, yTop + 0.002, 0.024, 0.016, cream);
    if (i < tierScales.length - 1) {
      const nextHw = maxU * tierScales[i + 1];
      const nextHd = maxV * tierScales[i + 1];
      const stripD = hd - nextHd - 0.026;
      const stripW = hw - nextHw - 0.026;
      const fol = i % 2 === 0 ? leaf : sunlit;
      if (stripD > 0.030) {
        emitPlanterBalcony(f, -hw + 0.020, nextHd + 0.010, hw - 0.020, hd - 0.020, yTop + 0.004, cream, fol, seed + i * 41);
        emitPlanterBalcony(f, -hw + 0.020, -hd + 0.020, hw - 0.020, -nextHd - 0.010, yTop + 0.004, cream, fol, seed + i * 43);
      }
      if (stripW > 0.030) {
        emitPlanterBalcony(f, nextHw + 0.010, -nextHd, hw - 0.020, nextHd, yTop + 0.004, cream, sunlit, seed + i * 47);
        emitPlanterBalcony(f, -hw + 0.020, -nextHd, -nextHw - 0.010, nextHd, yTop + 0.004, cream, sunlit, seed + i * 53);
      }
    }
    yCur = yTop + 0.006;
  }

  // Glowing apex glass conservatory pyramid & golden beacon (far LOD!)
  const apexW = maxU * 0.28;
  const apexD = maxV * 0.28;
  const apexRing = rectRing(-apexW, -apexD, apexW, apexD);
  const apexH = Math.max(0.16, 0.19 * heightScale);
  const gCol = dayGlassTint(boarded ? rgb('#27353d') : wc(CONSERVATORY_GLASS), WARM_LIT, on, 0.14);
  for (let i = 0; i < 4; i++) {
    const j = (i + 1) % 4;
    f.tri(
      f.b.g,
      [apexRing[i][0], yCur + 0.004, apexRing[i][1]],
      [apexRing[j][0], yCur + 0.004, apexRing[j][1]],
      [0, yCur + 0.004 + apexH, 0],
      gCol,
      on ? 0.155 : 0
    );
  }
  detail(f, () => {
    for (let i = 0; i < 4; i++) {
      emitStrut(f, f.b.m, [apexRing[i][0] * 1.02, yCur + 0.004, apexRing[i][1] * 1.02], [0, yCur + 0.006 + apexH, 0], 0.008, wc(BRONZE_WARM));
    }
  });
  emitSpireBeacon(f, 0, 0, yCur + 0.008 + apexH, 0.010, 0.026, on, BEACON_GOLD);
}

/**
 * 15. Rotating Biophilic Timber-Fin Sky-Garden Tower (Helix):
 * Gently twisting chamfered glulam-timber & aqua-glass skyscraper accented by spiraling warm-spruce
 * structural fins and spiraling framed emerald sky-garden balconies climbing to a botanical crown!
 */
export function buildSolarHelixTimberTower(lot: Lot): void {
  const { f, hu, hv } = lot;
  const m = lotMetrics(lot);
  const { heightScale, boarded, on, wc, seed } = m;
  const s = f.b.s;

  const cream = wc(CREAM_LIME);
  const spruce = wc(GLULAM_SPRUCE);
  const cedar = wc(HONEY_CEDAR);
  const glass = wc(AQUA_GLASS);
  const leaf = wc(LEAF_EMERALD);

  safePad(f, hu, hv, wc(TRAVERTINE));
  solarGarden(lot);

  const maxR = Math.min(hu, hv) - 0.040;
  const baseR = maxR * 0.74;

  // 1. Sculpted 8-sided limestone podium
  const podH = Math.max(0.14, 0.14 * heightScale);
  const podRing = regularRing(8, maxR * 0.90, maxR * 0.90, Math.PI / 8);
  emitLoft(f, s, podRing, podRing, 0.012, 0.012 + podH, cream, spruce, 0, true);

  // 2. Gently twisting 4-sided chamfered/square helix tower shaft (`office: false`)
  const twistTotal = Math.PI * 0.45; // crisp 81-degree helical twist
  const shaftH = Math.max(1.24, 1.48 * heightScale);
  const yStart = 0.012 + podH + 0.004;
  const yTop = emitCurtainRingStack(
    f,
    (t) => regularRing(4, baseR * (1 - t * 0.14), baseR * (1 - t * 0.14), Math.PI * 0.25 + t * twistTotal),
    yStart,
    shaftH,
    Math.max(12, Math.round(14 * heightScale)),
    spruce,
    boarded ? rgb('#27353d') : glass,
    WARM_LIT,
    on,
    seed,
    cream,
    false
  );

  // 3. Spiraling exterior glulam corner fins (near-only) & sky-garden planter terraces following the exact twist!
  const segs = 8;
  for (let corner = 0; corner < 4; corner++) {
    for (let k = 0; k < segs; k++) {
      const t0 = k / segs;
      const t1 = (k + 1) / segs;
      const a0 = Math.PI * 0.25 + t0 * twistTotal - (corner / 4) * Math.PI * 2;
      const a1 = Math.PI * 0.25 + t1 * twistTotal - (corner / 4) * Math.PI * 2;
      const r0 = baseR * (1 - t0 * 0.14) + 0.014;
      const r1 = baseR * (1 - t1 * 0.14) + 0.014;
      detail(f, () => {
        emitStrut(
          f,
          s,
          [Math.cos(a0) * r0, yStart + t0 * shaftH, Math.sin(a0) * r0],
          [Math.cos(a1) * r1, yStart + t1 * shaftH, Math.sin(a1) * r1],
          0.011,
          corner % 2 === 0 ? cedar : cream
        );
      });
      // Lush framed sky-garden planter terrace pockets spiraling up alternating levels
      if (k > 0 && k < segs && (k + corner) % 2 === 0) {
        const aMid = a0 - Math.PI * 0.25;
        const rDeck = Math.min(maxR - 0.028, baseR * (1 - t0 * 0.14) * 0.78 + 0.032);
        const pu = Math.cos(aMid) * rDeck;
        const pv = Math.sin(aMid) * rDeck;
        const yDeck = yStart + t0 * shaftH;
        f.cyl(s, pu, yDeck, pv, 0.036, 0.014, cream, 6, 0.036, cream);
        detail(f, () => {
          f.dome(s, pu, yDeck + 0.015, pv, 0.028, k % 2 === 0 ? leaf : wc(LEAF_SUNLIT), 6, 2, 1.15);
        });
      }
    }
  }

  // 4. Helical botanical crown + framed multi-shrub rooftop sky-grove & light bronze/timber pergola ring (far LOD!)
  const topR = baseR * 0.86;
  const crownRot = Math.PI * 0.25 + twistTotal;
  const crownRing = regularRing(4, topR * 0.92, topR * 0.92, crownRot);
  emitLoft(
    f,
    f.b.g,
    crownRing,
    regularRing(4, topR * 0.78, topR * 0.78, crownRot),
    yTop + 0.004,
    yTop + 0.078,
    dayGlassTint(boarded ? rgb('#27353d') : wc(CONSERVATORY_GLASS), WARM_LIT, on, 0.14),
    cream,
    on ? 0.56 : 0,
    true
  );
  const yCrownTop = yTop + 0.078;
  const rGrove = topR * 0.54;
  const bronze = wc(BRONZE_WARM);
  // Crisp cream-limestone sky-grove terrace base + inset sage-emerald turf bed + octagonal parapet ring
  f.cyl(s, 0, yCrownTop + 0.002, 0, rGrove, 0.016, cream, 8, rGrove, cream);
  f.cyl(s, 0, yCrownTop + 0.020, 0, rGrove * 0.80, 0.008, wc(SEDUM_MOSS), 8, rGrove * 0.80, leaf);
  const parRing = regularRing(8, rGrove * 0.92, rGrove * 0.92, crownRot);
  for (let i = 0; i < 8; i++) {
    const j = (i + 1) % 8;
    emitStrut(f, s, [parRing[i][0], yCrownTop + 0.026, parRing[i][1]], [parRing[j][0], yCrownTop + 0.026, parRing[j][1]], 0.008, cream);
  }
  // 4 varied sage-emerald foliage domes nestled inside the framed sky-grove (near-only detail)
  detail(f, () => {
    const shrubColors = [leaf, wc(LEAF_SUNLIT), wc(LEAF_DEEP), wc(SEDUM_MOSS)];
    const shrubScale = [0.34, 0.28, 0.32, 0.26];
    const shrubH = [1.14, 0.96, 1.08, 1.02];
    const rOff = rGrove * 0.34;
    for (let i = 0; i < 4; i++) {
      const a = crownRot + (i * Math.PI) * 0.5 + 0.22;
      const sr = Math.max(0.014, rGrove * shrubScale[i]);
      f.dome(s, Math.cos(a) * rOff, yCrownTop + 0.030, Math.sin(a) * rOff, sr, shrubColors[i], 6, 2, shrubH[i]);
    }
  });
  // Light bronze/timber pergola ring crowning the sky-grove (core geometry for clean far-LOD silhouette)
  const rPerg = rGrove * 0.72;
  const pergH = Math.max(0.056, topR * 0.24);
  const yPergRing = yCrownTop + 0.020 + pergH + 0.006;
  for (let i = 0; i < 4; i++) {
    const a = crownRot + (i * Math.PI) * 0.5;
    f.cyl(f.b.m, Math.cos(a) * rPerg, yCrownTop + 0.020, Math.sin(a) * rPerg, 0.008, pergH, bronze, 6);
  }
  const pergRing = regularRing(8, rPerg, rPerg, crownRot);
  for (let i = 0; i < 8; i++) {
    const j = (i + 1) % 8;
    emitStrut(f, f.b.m, [pergRing[i][0], yPergRing, pergRing[i][1]], [pergRing[j][0], yPergRing, pergRing[j][1]], 0.008, bronze);
  }
  const hubR = Math.max(0.016, rGrove * 0.14);
  f.cyl(f.b.m, 0, yPergRing - 0.004, 0, hubR, 0.016, bronze, 8, hubR, bronze);
  for (let i = 0; i < 4; i++) {
    const a = crownRot + (i * Math.PI) * 0.5;
    emitStrut(
      f,
      s,
      [Math.cos(a) * (hubR + 0.003), yPergRing + 0.002, Math.sin(a) * (hubR + 0.003)],
      [Math.cos(a) * (rPerg - 0.008), yPergRing + 0.002, Math.sin(a) * (rPerg - 0.008)],
      0.0065,
      spruce
    );
  }
  emitSpireBeacon(f, 0, 0, yPergRing + 0.014, 0.010, 0.024, on, BEACON_GOLD);
}

/**
 * 16. Petaled Glass-Conservatory Crown Skyscraper (Lotus Crown):
 * Sleek warm-travertine & turquoise-glass 8-sided tapered tower blossoming at the summit into
 * 8 angled petaled glass-and-bronze conservatory fins cradling a glowing botanical lantern!
 */
export function buildSolarLotusCrownTower(lot: Lot): void {
  const { f, hu, hv } = lot;
  const m = lotMetrics(lot);
  const { heightScale, boarded, on, wc, seed } = m;
  const s = f.b.s;
  const met = f.b.m;

  const trav = wc(TRAVERTINE);
  const cream = wc(CREAM_LIME);
  const bronze = wc(BRONZE_WARM);
  const glass = wc(AQUA_GLASS);
  const consGlass = wc(CONSERVATORY_GLASS);
  const leaf = wc(LEAF_EMERALD);

  safePad(f, hu, hv, wc(SANDSTONE_WARM));
  solarGarden(lot);

  const maxR = Math.min(hu, hv) - 0.040;
  const shaftR = maxR * 0.72;

  // 1. Sculpted 8-sided planted limestone podium
  const podH = Math.max(0.14, 0.14 * heightScale);
  const podRing = regularRing(8, maxR * 0.92, maxR * 0.92, Math.PI / 8);
  emitLoft(f, s, podRing, podRing, 0.012, 0.012 + podH, trav, cream, 0, true);
  // Crisp greenery ring accents around the podium perimeter (near-only detail)
  detail(f, () => {
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      f.dome(s, Math.cos(a) * maxR * 0.82, 0.012 + podH + 0.002, Math.sin(a) * maxR * 0.82, 0.026, i % 2 === 0 ? leaf : wc(LEAF_SUNLIT), 6, 2, 1.0);
    }
  });

  // 2. Graceful tapered 8-sided travertine & turquoise-glass shaft (`office: true`)
  const shaftH = Math.max(1.14, 1.34 * heightScale);
  const yShaft = emitCurtainRingStack(
    f,
    (t) => regularRing(8, shaftR * (1 - t * 0.14), shaftR * (1 - t * 0.14), Math.PI / 8),
    0.012 + podH + 0.004,
    shaftH,
    Math.max(11, Math.round(12 * heightScale)),
    cream,
    boarded ? rgb('#27353d') : glass,
    COOL_LIT,
    on,
    seed,
    cream,
    true
  );

  // 3. Sculpted inward-curving 8-petal Lotus Conservatory Crown (double-sided glass + solid bronze outer arch ribs, far LOD!)
  const topR = shaftR * 0.86;
  const collarRing = regularRing(8, topR * 1.03, topR * 1.03, Math.PI / 8);
  emitLoft(f, s, collarRing, collarRing, yShaft + 0.004, yShaft + 0.024, cream, cream, 0, true);

  const yCrownBase = yShaft + 0.028;
  const domeR = topR * 0.62;
  const domeH = domeR * 1.05;
  const petalH = Math.max(0.25, Math.max(0.28 * heightScale, domeH * 1.12));
  const gCol = dayGlassTint(boarded ? rgb('#27353d') : consGlass, WARM_LIT, on, 0.14);
  const eVal = on ? 0.152 : 0;

  // Radial shell thickness separates outer & inner glass skins cleanly (zero backface culling, zero coplanar z-fighting!)
  const shellThick = Math.max(0.014, topR * 0.038);
  const edgeRibHalf = Math.max(0.009, Math.min(0.014, topR * 0.030));
  const spineRibHalf = Math.max(0.007, Math.min(0.011, topR * 0.022));

  // Graceful inward-cradling lotus profile in each petal's local (t, rad, y) frame
  const r0 = topR * 0.94;
  const r1 = topR * 1.00;
  const r2 = topR * 0.78;
  const r3 = topR * 0.44;
  const w0 = topR * 0.24;
  const w1 = topR * 0.27;
  const w2 = topR * 0.16;
  const y0 = yCrownBase;
  const y1 = yCrownBase + petalH * 0.36;
  const y2 = yCrownBase + petalH * 0.72;
  const y3 = yCrownBase + petalH;

  for (let i = 0; i < 8; i++) {
    const aMid = -(i / 8) * Math.PI * 2;
    const rx = Math.cos(aMid);
    const rz = Math.sin(aMid);
    const tx = -rz;
    const tz = rx;
    // Right-handed petal frame: +t points to aMid + 90° (left when viewed from outside -> outward normal +r)
    const lp = (t: number, rad: number, y: number): V3 => [tx * t + rx * rad, y, tz * t + rz * rad];

    // Recessed glass petal strictly inside bronze edge ribs (gap >= 0.003 in local t -> zero coplanar overlap!)
    const g0 = Math.max(0.022, w0 - edgeRibHalf - 0.003);
    const g1 = Math.max(0.024, w1 - edgeRibHalf - 0.003);
    const g2 = Math.max(0.016, w2 - edgeRibHalf - 0.003);

    // Outer glass skin (outward-facing normal)
    const o0L = lp(g0, r0, y0);
    const o0R = lp(-g0, r0, y0);
    const o1L = lp(g1, r1, y1);
    const o1R = lp(-g1, r1, y1);
    const o2L = lp(g2, r2, y2);
    const o2R = lp(-g2, r2, y2);
    const oTip = lp(0, r3, y3 - 0.006);
    f.quad(f.b.g, o0L, o0R, o1R, o1L, gCol, eVal);
    f.quad(f.b.g, o1L, o1R, o2R, o2L, gCol, eVal);
    f.tri(f.b.g, o2L, o2R, oTip, gCol, eVal);

    // Inner glass skin (inward-facing reversed winding, parallel & offset inward by exact shellThick -> never culled!)
    const i0L = lp(g0, r0 - shellThick, y0);
    const i0R = lp(-g0, r0 - shellThick, y0);
    const i1L = lp(g1, r1 - shellThick, y1);
    const i1R = lp(-g1, r1 - shellThick, y1);
    const i2L = lp(g2, r2 - shellThick, y2);
    const i2R = lp(-g2, r2 - shellThick, y2);
    const iTip = lp(0, r3 - shellThick, y3 - 0.010);
    f.quad(f.b.g, i0R, i0L, i1L, i1R, gCol, eVal);
    f.quad(f.b.g, i1R, i1L, i2L, i2R, gCol, eVal);
    f.tri(f.b.g, i2R, i2L, iTip, gCol, eVal);

    // Solid sculpted bronze outer arch ribs framing each petal edge (tapered segments -> zero elbow coplanarity!)
    const rEdge = (r: number): number => r - shellThick * 0.5;
    const e0L = lp(w0, rEdge(r0), y0);
    const e1L = lp(w1, rEdge(r1), y1);
    const e2L = lp(w2, rEdge(r2), y2);
    const e0R = lp(-w0, rEdge(r0), y0);
    const e1R = lp(-w1, rEdge(r1), y1);
    const e2R = lp(-w2, rEdge(r2), y2);
    const eTip = lp(0, r3 + 0.004, y3 + 0.003);

    emitStrut(f, met, e0L, e1L, edgeRibHalf, bronze);
    emitStrut(f, met, e1L, e2L, edgeRibHalf * 0.90, bronze);
    emitStrut(f, met, e2L, eTip, edgeRibHalf * 0.78, bronze);
    emitStrut(f, met, e0R, e1R, edgeRibHalf, bronze);
    emitStrut(f, met, e1R, e2R, edgeRibHalf * 0.90, bronze);
    emitStrut(f, met, e2R, eTip, edgeRibHalf * 0.78, bronze);

    // Central exterior bronze spine arch rib running gracefully up the outer back of each petal (+0.006 clear of glass)
    const sOff = spineRibHalf + 0.006;
    const s0 = lp(0, r0 + sOff, y0);
    const s1 = lp(0, r1 + sOff, y1);
    const s2 = lp(0, r2 + sOff, y2);
    const sTip = lp(0, r3 + sOff, y3 + 0.005);
    emitStrut(f, met, s0, s1, spineRibHalf, shade(bronze, 1.06));
    emitStrut(f, met, s1, s2, spineRibHalf * 0.88, shade(bronze, 1.06));
    emitStrut(f, met, s2, sTip, spineRibHalf * 0.76, shade(bronze, 1.06));
  }

  // Luminous central botanical conservatory dome cradled inside the lotus petals!
  const yCenterApex = emitGeodesicDome(f, 0, 0, yCrownBase, domeR, 1.05, boarded ? rgb('#27353d') : consGlass, bronze, on, 0.148, 8, 3);
  emitSpireBeacon(f, 0, 0, Math.max(yCenterApex, y3) + 0.008, 0.010, 0.026, on, BEACON_GOLD);
}

/**
 * 17. Flared Photovoltaic-Canopy & Atrium Tower:
 * Mass-timber & aqua-glass tower with bold exterior glulam exoskeleton ribs, crowned by a sweeping
 * flared cantilevered photovoltaic solar canopy shading a crisp cream-framed sky-park atrium!
 */
export function buildSolarSolarCanopyTower(lot: Lot): void {
  const { f, hu, hv } = lot;
  const m = lotMetrics(lot);
  const { heightScale, boarded, on, wc, seed } = m;
  const s = f.b.s;
  const met = f.b.m;

  const cream = wc(CREAM_LIME);
  const spruce = wc(GLULAM_SPRUCE);
  const cedar = wc(HONEY_CEDAR);
  const pv = wc(SOLAR_PV);
  const glass = wc(AQUA_GLASS);
  const leaf = wc(LEAF_EMERALD);

  safePad(f, hu, hv, wc(TRAVERTINE));
  solarGarden(lot);

  const maxU = hu - 0.034;
  const maxV = hv - 0.034;
  const hw = maxU * 0.64;
  const hd = maxV * 0.58;

  // 1. Podium & main mass-timber glass tower shaft (`office: true`)
  const podH = Math.max(0.13, 0.13 * heightScale);
  const yPod = emitCurtainRingStack(
    f,
    () => rectRing(-maxU * 0.88, -maxV * 0.84, maxU * 0.88, maxV * 0.84),
    0.012,
    podH,
    2,
    cream,
    boarded ? rgb('#27353d') : glass,
    COOL_LIT,
    on,
    seed,
    cream,
    true
  );

  const shaftH = Math.max(1.16, 1.36 * heightScale);
  const yTop = emitCurtainRingStack(
    f,
    () => rectRing(-hw, -hd, hw, hd),
    yPod + 0.004,
    shaftH,
    Math.max(11, Math.round(12 * heightScale)),
    spruce,
    boarded ? rgb('#27353d') : glass,
    COOL_LIT,
    on,
    seed + 23,
    cream,
    true
  );

  // Bold vertical glulam exoskeleton columns along the tower shaft (offset proud by 0.012)
  for (const fu of [-hw * 0.85, 0, hw * 0.85]) {
    f.box(s, fu, yPod + 0.008, hd + 0.012, 0.016, yTop - yPod - 0.012, 0.018, cedar);
    f.box(s, fu, yPod + 0.008, -hd - 0.012, 0.016, yTop - yPod - 0.012, 0.018, cedar);
  }

  // 2. Crisp bright-cream framed open-air sky-park & recessed glowing glass sky-atrium!
  emitFramedGardenDeck(f, -hw, -hd, hw, hd, yTop + 0.002, cream, leaf, seed + 47, 0.026, 0.018, true);
  const atrH = Math.max(0.11, 0.13 * heightScale);
  f.rbox(
    f.b.g,
    -hw * 0.56,
    -hd * 0.52,
    hw * 0.56,
    hd * 0.52,
    yTop + 0.018,
    atrH,
    dayGlassTint(boarded ? rgb('#27353d') : wc(CONSERVATORY_GLASS), WARM_LIT, on, 0.14),
    { e: on ? 0.156 : 0 }
  );
  // Opaque limestone/spruce roof deck capping the glass sky-atrium cleanly below the solar canopy
  f.rbox(s, -hw * 0.58, -hd * 0.54, hw * 0.58, hd * 0.54, yTop + 0.018 + atrH + 0.002, 0.008, cream, { top: spruce });

  // 3. Dramatic sweeping cantilevered flared Photovoltaic Solar Canopy overhanging the sky-park! (far LOD!)
  const canHw = Math.min(maxU, hw * 1.44);
  const canHd = Math.min(maxV, hd * 1.44);
  const yCanBase = yTop + 0.018 + atrH + 0.012;
  const canRise = Math.max(0.085, 0.10 * heightScale);

  // Diagonal honey-glulam V-struts supporting the dramatic cantilevered solar wing
  for (const su of [-1, 1]) {
    for (const sv of [-1, 1]) {
      emitStrut(
        f,
        s,
        [su * hw * 0.72, yTop + 0.016, sv * hd * 0.72],
        [su * canHw * 0.86, yCanBase + (sv < 0 ? canRise * 0.82 : 0.010), sv * canHd * 0.86],
        0.012,
        cedar
      );
    }
  }
  // Sweeping sloped sapphire-teal photovoltaic canopy slab framed with crisp cream fascia edges
  emitShedRoof(f, s, -canHw, -canHd, canHw, canHd, yCanBase, yCanBase + canRise, false, pv, cream);
  emitStrut(f, met, [-canHw + 0.008, yCanBase + canRise + 0.006, -canHd + 0.006], [canHw - 0.008, yCanBase + canRise + 0.006, -canHd + 0.006], 0.010, wc(BRONZE_WARM));
  emitStrut(f, met, [-canHw + 0.008, yCanBase + 0.006, canHd - 0.006], [canHw - 0.008, yCanBase + 0.006, canHd - 0.006], 0.010, wc(BRONZE_WARM));

  emitSpireBeacon(f, 0, -canHd * 0.45, yCanBase + canRise + 0.010, 0.010, 0.024, on, BEACON_GOLD);
}

/**
 * 18. Asymmetric Green-Terrace Waterfall Tower (Cascading Oasis):
 * Stepped asymmetric cream-limestone & cedar slab volumes with lush framed green terraces at 3
 * staggered heights, bisected along the front facade by a luminous turquoise glass waterfall-atrium!
 */
export function buildSolarCascadingOasis(lot: Lot): void {
  const { f, hu, hv } = lot;
  const m = lotMetrics(lot);
  const { heightScale, boarded, on, wc, seed } = m;
  const s = f.b.s;

  const cream = wc(CREAM_LIME);
  const trav = wc(TRAVERTINE);
  const cedar = wc(HONEY_CEDAR);
  const glass = wc(AQUA_GLASS);
  const water = wc(TURQUOISE_WATER);
  const leaf = wc(LEAF_EMERALD);

  safePad(f, hu, hv, wc(SANDSTONE_WARM));
  solarGarden(lot);

  const maxU = hu - 0.036;
  const maxV = hv - 0.036;

  // Ground-level framed turquoise reflection pool at front (+v) catching the facade waterfall!
  const poolV0 = maxV * 0.44;
  const poolV1 = maxV;
  emitParapetFrame(f, s, -maxU * 0.56, poolV0, maxU * 0.56, poolV1, 0.012, 0.022, 0.016, cream);
  f.rbox(
    f.b.g,
    -maxU * 0.56 + 0.020,
    poolV0 + 0.020,
    maxU * 0.56 - 0.020,
    poolV1 - 0.020,
    0.014,
    0.012,
    dayGlassTint(water, COOL_LIT, on, 0.12),
    { top: dayGlassTint(shade(water, 1.08), COOL_LIT, on, 0.12), e: 0 }
  );

  // Three staggered asymmetric cascading slab volumes (disjoint U/V footprints -> zero z-fighting!)
  // Left low-mid green terrace wing
  const h1 = Math.max(0.68, 0.80 * heightScale);
  const y1 = emitCurtainRingStack(
    f,
    () => rectRing(-maxU, -maxV * 0.78, -maxU * 0.16, maxV * 0.36),
    0.012,
    h1,
    Math.max(6, Math.round(7 * heightScale)),
    trav,
    boarded ? rgb('#27353d') : glass,
    WARM_LIT,
    on,
    seed,
    cream,
    false
  );
  emitFramedGardenDeck(f, -maxU, -maxV * 0.78, -maxU * 0.16, maxV * 0.36, y1 + 0.002, cream, leaf, seed + 19, 0.028, 0.018, true);

  // Right tall flagship limestone-and-cedar wing (`office: false` -> warm honey-timber night glow)
  const h2 = Math.max(1.26, 1.50 * heightScale);
  const y2 = emitCurtainRingStack(
    f,
    () => rectRing(maxU * 0.14, -maxV * 0.86, maxU, maxV * 0.36),
    0.012,
    h2,
    Math.max(11, Math.round(13 * heightScale)),
    cream,
    boarded ? rgb('#27353d') : glass,
    WARM_LIT,
    on,
    seed + 29,
    cream,
    false
  );

  // Mid setback crown wing on back-left rising to intermediate height
  const h3 = Math.max(0.38, 0.44 * heightScale);
  const y3 = emitCurtainRingStack(
    f,
    () => rectRing(-maxU * 0.86, -maxV * 0.74, -maxU * 0.16, -maxV * 0.08),
    y1 + 0.036,
    h3,
    Math.max(4, Math.round(4 * heightScale)),
    cedar,
    boarded ? rgb('#27353d') : glass,
    WARM_LIT,
    on,
    seed + 43,
    cream,
    false
  );
  emitFramedGardenDeck(f, -maxU * 0.86, -maxV * 0.74, -maxU * 0.16, -maxV * 0.08, y3 + 0.002, cream, wc(LEAF_SUNLIT), seed + 59, 0.026, 0.016, true);

  // Signature central turquoise vertical waterfall-atrium slot uniting the two wings (calibrated emissive 0.152)
  const wfU0 = -maxU * 0.14;
  const wfU1 = maxU * 0.12;
  const wfH = h2 * 0.92;
  f.rbox(
    f.b.g,
    wfU0,
    -maxV * 0.56,
    wfU1,
    maxV * 0.40,
    0.012,
    wfH,
    dayGlassTint(boarded ? rgb('#253942') : water, COOL_LIT, on, 0.14),
    { e: on ? 0.152 : 0 }
  );
  // Opaque cream-limestone cap slab atop the waterfall-atrium slot so its flat roof never glows at night
  f.rbox(s, wfU0, -maxV * 0.56, wfU1, maxV * 0.40, 0.012 + wfH + 0.002, 0.014, cream, { top: shade(cream, 1.04) });
  // Cascading horizontal timber-and-stone water-spill ledges across the vertical waterfall facade
  for (let k = 1; k <= 5; k++) {
    const sy = 0.012 + (wfH * k) / 6;
    f.rbox(s, wfU0 - 0.006, maxV * 0.40, wfU1 + 0.006, maxV * 0.44, sy, 0.012, cream);
  }

  // Summit framed sky-oasis garden & beacon atop flagship right wing (far LOD!)
  emitFramedGardenDeck(f, maxU * 0.14, -maxV * 0.86, maxU, maxV * 0.36, y2 + 0.002, cream, leaf, seed + 73, 0.028, 0.018, true);
  emitSpireBeacon(f, maxU * 0.57, -maxV * 0.25, y2 + 0.036, 0.010, 0.024, on, BEACON_GOLD);
}

/**
 * 19. Twin Mass-Timber Towers with Sky-Forest Bridge:
 * Paired honey-spruce & turquoise-glass towers of complementary heights rising from a planted
 * limestone podium, united high in the sky by a bold glulam-truss sky-forest bridge!
 */
export function buildSolarBiophilicTwin(lot: Lot): void {
  const { f, hu, hv } = lot;
  const m = lotMetrics(lot);
  const { heightScale, boarded, on, wc, seed } = m;
  const s = f.b.s;

  const cream = wc(CREAM_LIME);
  const spruce = wc(GLULAM_SPRUCE);
  const cedar = wc(HONEY_CEDAR);
  const glass = wc(AQUA_GLASS);
  const leaf = wc(LEAF_EMERALD);
  const sunlit = wc(LEAF_SUNLIT);

  safePad(f, hu, hv, wc(TRAVERTINE));
  solarGarden(lot);

  const maxU = hu - 0.036;
  const maxV = hv - 0.036;

  // 1. Broad limestone podium base (`office: false`)
  const podH = Math.max(0.14, 0.14 * heightScale);
  const yPod = emitCurtainRingStack(
    f,
    () => rectRing(-maxU, -maxV * 0.84, maxU, maxV * 0.84),
    0.012,
    podH,
    2,
    cream,
    boarded ? rgb('#27353d') : glass,
    WARM_LIT,
    on,
    seed,
    cream,
    false
  );

  // 2. Paired mass-timber towers (left slightly taller than right for lively skyline rhythm)
  const gap = Math.max(0.16, maxU * 0.50);
  const tw = Math.max(0.12, (maxU - gap * 0.5) * 0.94);
  const td = maxV * 0.62;
  const leftCu = -(gap * 0.5 + tw * 0.5);
  const rightCu = gap * 0.5 + tw * 0.5;

  const hLeft = Math.max(1.26, 1.48 * heightScale);
  const hRight = Math.max(1.06, 1.24 * heightScale);

  const yLeft = emitCurtainRingStack(
    f,
    () => rectRing(leftCu - tw * 0.5, -td, leftCu + tw * 0.5, td),
    yPod + 0.004,
    hLeft,
    Math.max(11, Math.round(13 * heightScale)),
    spruce,
    boarded ? rgb('#27353d') : glass,
    WARM_LIT,
    on,
    seed + 17,
    cream,
    false
  );
  const yRight = emitCurtainRingStack(
    f,
    () => rectRing(rightCu - tw * 0.5, -td, rightCu + tw * 0.5, td),
    yPod + 0.004,
    hRight,
    Math.max(9, Math.round(11 * heightScale)),
    cedar,
    boarded ? rgb('#27353d') : shade(glass, 1.04),
    WARM_LIT,
    on,
    seed + 37,
    cream,
    false
  );

  // 3. Bold cantilevered Glulam-Truss Sky-Forest Bridge uniting both towers at ~68% height (far LOD!)
  const brU0 = leftCu + tw * 0.5 + 0.004;
  const brU1 = rightCu - tw * 0.5 - 0.004;
  const brY = yPod + hRight * 0.66;
  const brH = Math.max(0.095, 0.11 * heightScale);

  // Lower structural deck + diagonal honey-glulam truss struts underneath
  f.rbox(s, brU0, -td * 0.72, brU1, td * 0.72, brY, 0.022, cream, { top: spruce });
  emitStrut(f, s, [brU0 + 0.004, brY - 0.08, td * 0.64], [(brU0 + brU1) * 0.5, brY, td * 0.64], 0.011, cedar);
  emitStrut(f, s, [brU1 - 0.004, brY - 0.08, td * 0.64], [(brU0 + brU1) * 0.5, brY, td * 0.64], 0.011, cedar);
  emitStrut(f, s, [brU0 + 0.004, brY - 0.08, -td * 0.64], [(brU0 + brU1) * 0.5, brY, -td * 0.64], 0.011, cedar);
  emitStrut(f, s, [brU1 - 0.004, brY - 0.08, -td * 0.64], [(brU0 + brU1) * 0.5, brY, -td * 0.64], 0.011, cedar);

  // Glazed sky-bridge observation gallery (calibrated emissive `0.158`)
  f.rbox(
    f.b.g,
    brU0 + 0.004,
    -td * 0.62,
    brU1 - 0.004,
    td * 0.62,
    brY + 0.024,
    brH,
    dayGlassTint(boarded ? rgb('#27353d') : wc(CONSERVATORY_GLASS), WARM_LIT, on, 0.14),
    { e: on ? 0.158 : 0 }
  );
  f.rbox(s, brU0, -td * 0.72, brU1, td * 0.72, brY + 0.026 + brH, 0.020, cream, { top: cream });

  // Crisp bright-cream framed Sky-Forest Park riding on top of the bridge!
  if (brU1 - brU0 > 0.10) {
    emitFramedGardenDeck(f, brU0 + 0.004, -td * 0.68, brU1 - 0.004, td * 0.68, brY + 0.048 + brH, cream, sunlit, seed + 61, 0.024, 0.014, true);
  }

  // 4. Framed green rooftops on both twin towers & golden crown beacons (far LOD!)
  emitFramedGardenDeck(f, leftCu - tw * 0.5, -td, leftCu + tw * 0.5, td, yLeft + 0.002, cream, leaf, seed + 71, 0.026, 0.016, true);
  emitFramedGardenDeck(f, rightCu - tw * 0.5, -td, rightCu + tw * 0.5, td, yRight + 0.002, cream, sunlit, seed + 83, 0.026, 0.016, true);
  emitSpireBeacon(f, leftCu, 0, yLeft + 0.034, 0.010, 0.024, on, BEACON_GOLD);
  emitSpireBeacon(f, rightCu, 0, yRight + 0.034, 0.009, 0.022, on, BEACON_GOLD);
}

/**
 * 20. Tapered Glulam-Diagrid & Botanical Dome Spire (Emerald Spire):
 * Monumental tapered chamfered-octagon skyscraper wrapped in a crisscrossing warm honey-glulam
 * diagrid exoskeleton, crowned by a luminous glass botanical conservatory dome & soaring bronze spire!
 */
export function buildSolarEmeraldSpire(lot: Lot): void {
  const { f, hu, hv } = lot;
  const m = lotMetrics(lot);
  const { heightScale, boarded, on, wc, seed } = m;
  const s = f.b.s;
  const met = f.b.m;

  const cream = wc(CREAM_LIME);
  const spruce = wc(GLULAM_SPRUCE);
  const cedar = wc(HONEY_CEDAR);
  const bronze = wc(BRONZE_WARM);
  const glass = wc(AQUA_GLASS);
  const consGlass = wc(CONSERVATORY_GLASS);
  const leaf = wc(LEAF_EMERALD);

  safePad(f, hu, hv, wc(TRAVERTINE));
  solarGarden(lot);

  const maxR = Math.min(hu, hv) - 0.038;
  const baseR = maxR * 0.78;

  // 1. Sculpted limestone podium with perimeter emerald foliage clusters (domes in near detail)
  const podH = Math.max(0.14, 0.14 * heightScale);
  const podRing = regularRing(8, maxR * 0.94, maxR * 0.94, Math.PI / 8);
  emitLoft(f, s, podRing, podRing, 0.012, 0.012 + podH, cream, spruce, 0, true);
  detail(f, () => {
    for (let i = 0; i < 8; i += 2) {
      const a = (i / 8) * Math.PI * 2;
      f.dome(s, Math.cos(a) * maxR * 0.84, 0.012 + podH + 0.002, Math.sin(a) * maxR * 0.84, 0.028, leaf, 6, 2, 1.0);
    }
  });

  // 2. Monumental tapered 8-sided aqua-glass tower shaft (`office: true`)
  const yStart = 0.012 + podH + 0.004;
  const shaftH = Math.max(1.26, 1.52 * heightScale);
  const yShaft = emitCurtainRingStack(
    f,
    (t) => regularRing(8, baseR * (1 - t * 0.30), baseR * (1 - t * 0.30), Math.PI / 8),
    yStart,
    shaftH,
    Math.max(12, Math.round(14 * heightScale)),
    spruce,
    boarded ? rgb('#27353d') : glass,
    COOL_LIT,
    on,
    seed,
    cream,
    true
  );

  // 3. Crisscrossing warm honey-glulam diagrid exoskeleton wrapping the tapered octagon (near-only detail)
  detail(f, () => {
    const diagTiers = 6;
    const tierH = shaftH / diagTiers;
    for (let t = 0; t < diagTiers; t++) {
      const f0 = t / diagTiers;
      const f1 = (t + 1) / diagTiers;
      const r0 = baseR * (1 - f0 * 0.30) + 0.014;
      const r1 = baseR * (1 - f1 * 0.30) + 0.014;
      const ya = yStart + t * tierH;
      const yb = ya + tierH;
      const ringA = regularRing(8, r0, r0, Math.PI / 8);
      const ringB = regularRing(8, r1, r1, Math.PI / 8);
      for (let i = 0; i < 8; i++) {
        const j = (i + 1) % 8;
        emitStrut(f, s, [ringA[i][0], ya, ringA[i][1]], [ringB[j][0], yb, ringB[j][1]], 0.008, cedar);
        emitStrut(f, s, [ringA[j][0], ya, ringA[j][1]], [ringB[i][0], yb, ringB[i][1]], 0.008, spruce);
      }
    }
  });

  // 4. Botanical glass dome conservatory crown + soaring bronze spire & beacon (far LOD!)
  const topR = baseR * 0.70;
  f.cyl(s, 0, yShaft + 0.004, 0, topR * 1.05, 0.024, cream, 12, topR * 1.02, cream);
  // Lush botanical crown foliage ring nestled inside the conservatory base (near-only detail)
  detail(f, () => {
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      f.dome(s, Math.cos(a) * topR * 0.62, yShaft + 0.028, Math.sin(a) * topR * 0.62, Math.max(0.020, topR * 0.24), i % 2 === 0 ? leaf : wc(LEAF_SUNLIT), 6, 2, 1.05);
    }
  });
  const yDomeApex = emitGeodesicDome(f, 0, 0, yShaft + 0.030, topR * 0.94, 1.12, boarded ? rgb('#27353d') : consGlass, bronze, on, 0.148, 10, 4);

  // Soaring bronze-and-spruce spire mast & golden summit beacon
  const mastH = Math.max(0.24, 0.30 * heightScale);
  f.cyl(met, 0, yDomeApex + 0.004, 0, 0.015, mastH * 0.55, bronze, 6, 0.009);
  f.cyl(met, 0, yDomeApex + 0.004 + mastH * 0.55 + 0.002, 0, 0.009, mastH * 0.45, cream, 6, 0.003);
  emitSpireBeacon(f, 0, 0, yDomeApex + 0.008 + mastH, 0.011, 0.026, on, RED_BEACON);
}
