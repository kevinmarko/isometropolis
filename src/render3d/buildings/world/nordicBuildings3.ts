/**
 * Extended Nordic architectural style (`nordic_timber`, batch 3) — 20 handcrafted procedural 3D buildings:
 *  - Low Density (D1, 4):
 *      buildNordicAarhusRowhouse, buildNordicStavangerWhiteHouse,
 *      buildNordicStockholmBakery, buildNordicHelsinkiWoodenVilla
 *  - Medium Density (D2, 6):
 *      buildNordicOsloBrickCourtyard, buildNordicCopenhagen8House, buildNordicStockholmWaterfront,
 *      buildNordicMalmoBo01Block, buildNordicTrondheimWharf, buildNordicUppsalaTimberHall
 *  - High Density / Real Nordic Skyscrapers (D3, 10):
 *      buildNordicBohrsTarn, buildNordicKineum, buildNordicGothiaEastTower, buildNordicStockholmOne,
 *      buildNordicLillaBommen, buildNordicLoisto, buildNordicLumoOne, buildNordicDomusVista,
 *      buildNordicHotelTorniTampere, buildNordicOsloKLP
 *
 * Contract invariants upheld across 1x1, 2x2, and 3x3 lots:
 *  - Zero coplanar z-fighting (`2e-5` strict); slabs/balconies/trim offset >= 0.004.
 *  - Zero degenerate triangles (`a2 > 1e-8`).
 *  - Strict lot bounds: all vertices within `[-hu + 0.015, hu - 0.015]` × `[-hv + 0.015, hv - 0.015]`, `minY >= 0`.
 *  - Daytime glass realism via `dayGlassTint(..., 0.14)` routed to `f.b.g`; window emissives strictly
 *    in `0.152..0.194` (office/shop) or `0.42..0.68` (residential); beacons/tiny lanterns `>= 1.1`.
 *  - Strict dark-lot invariant (`!on` -> zero emissive everywhere); powered lots always emit glow.
 *  - Every green/sedum roof is crisply framed with bright white, limestone, or warm spruce parapets.
 */
import type { GeoBatch, RGB } from '../../geoKit.ts';
import { rgb, shade } from '../../geoKit.ts';
import {
  FLOOR_H,
  Frame,
  Lot,
  P,
  awning,
  chimneyStack,
  detail,
  hash01,
  pad,
  pitchedRoof,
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
import { nordicPlaza, nordicYard } from './dressing.ts';

// ------------------------------------------------------------------ NORDIC PALETTE (all dark tones >22% lum)

const AARHUS_YELLOW = rgb('#e6c96c');
const HALF_TIMBER = rgb('#524034');
const DANISH_CLAY = rgb('#b95239');
const STAVANGER_WHITE = rgb('#f2efe8');
const SLATE_LIFTED = rgb('#65748a');
const GRANITE_LIGHT = rgb('#8a8e94');
const GRANITE_MID = rgb('#6c7178');
const SODERMALM_OCHRE = rgb('#d79a3d');
const BAKERY_AWNING = rgb('#2f6e49');
const KAPYLA_SAGE = rgb('#8ba689');
const KAPYLA_TERRA = rgb('#c4795d');
const TIN_ROOF = rgb('#76899a');
const OSLO_RED_BRICK = rgb('#a34a3c');
const CREAM_STONE = rgb('#e7dfd0');
const CPH_WHITE = rgb('#efece4');
const SPRUCE_WARM = rgb('#c88f52');
const CEDAR_BOX = rgb('#bc7a44');
const SEDUM_LUSH = rgb('#4b7c50');
const SEDUM_BRIGHT = rgb('#5c8d58');
const MALMO_BLUE = rgb('#567d96');
const MALMO_TERRA = rgb('#b55f46');
const SOLAR_PANEL = rgb('#344e68');
const TRONDHEIM_OCHRE = rgb('#d59236');
const TRONDHEIM_CRIMSON = rgb('#a63c33');
const TRONDHEIM_FJORD = rgb('#4a718f');
const DOCK_WOOD = rgb('#634e3d');
const GLULAM_HONEY = rgb('#c78c4e');
const FJORD_GLASS = rgb('#5c86a3');
const BOHRS_BRONZE = rgb('#b88c52');
const BOHRS_GLASS = rgb('#4b687e');
const KINEUM_STEEL = rgb('#e4e8ed');
const KINEUM_GLASS = rgb('#6b95b3');
const GOTHIA_GLASS = rgb('#79a4c2');
const GOTHIA_SILVER = rgb('#d9e0e7');
const STHLM_GLASS = rgb('#6d99ad');
const STHLM_FIN = rgb('#dfe5ea');
const LIPSTICK_RED = rgb('#b2453e');
const LIPSTICK_WHITE = rgb('#f2f1ec');
const LIPSTICK_GLASS = rgb('#4e6e85');
const LOISTO_WHITE = rgb('#e4e8ed');
const LOISTO_GLASS = rgb('#52748f');
const LUMO_TERRA = rgb('#ba6649');
const LUMO_GLASS = rgb('#55738a');
const DOMUS_CONCRETE = rgb('#d8d4cb');
const DOMUS_GLASS = rgb('#506d84');
const TORNI_CHARCOAL = rgb('#505865');
const TORNI_COPPER = rgb('#c47a4b');
const TORNI_GLASS = rgb('#537288');
const BARCODE_BRICK = rgb('#a44e3e');
const BARCODE_GLASS = rgb('#6189a4');

// ------------------------------------------------------------------ SHARED LOCAL HELPERS

/** Ground pad strictly inside `[-hu + 0.025, hu - 0.025]` × `[-hv + 0.025, hv - 0.025]` so `minY = 0`. */
function safePad(f: Frame, hu: number, hv: number, col: RGB): void {
  pad(f, -hu + 0.025, -hv + 0.025, hu - 0.025, hv - 0.025, col, 0, 0.01);
}

/** Non-overlapping 4-sided perimeter parapet frame around `[u0..u1] × [v0..v1]` at `y`. */
function emitRoofFrame(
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
 * Framed green/sedum roof bed: crisp bright white, limestone, or spruce parapet framing a raised
 * lush sedum turf tray inset inside the coping so it NEVER blends into surrounding grass terrain.
 */
function emitFramedGreenRoof(
  f: Frame,
  u0: number,
  v0: number,
  u1: number,
  v1: number,
  y: number,
  frameCol: RGB,
  sedumCol: RGB,
  seed: number,
  parapetH = 0.024,
  thick = 0.020
): void {
  const s = f.b.s;
  const du = u1 - u0;
  const dv = v1 - v0;
  if (du < 0.06 || dv < 0.06) return;
  const t = Math.min(thick, du * 0.2, dv * 0.2);
  emitRoofFrame(f, s, u0, v0, u1, v1, y + 0.002, parapetH, t, frameCol, shade(frameCol, 1.06));
  const gu0 = u0 + t + 0.004;
  const gu1 = u1 - t - 0.004;
  const gv0 = v0 + t + 0.004;
  const gv1 = v1 - t - 0.004;
  if (gu1 - gu0 > 0.02 && gv1 - gv0 > 0.02) {
    f.rbox(s, gu0, gv0, gu1, gv1, y + 0.004, Math.min(0.012, parapetH * 0.55), shade(sedumCol, 0.85), { top: sedumCol });
    const gTop = y + 0.004 + Math.min(0.012, parapetH * 0.55);
    detail(f, () => {
      const spanU = gu1 - gu0;
      const spanV = gv1 - gv0;
      const count = Math.min(5, Math.max(1, Math.floor((spanU * spanV) / 0.018)));
      for (let i = 0; i < count; i++) {
        const su = gu0 + 0.02 + hash01(seed + i * 19, 13, 41) * Math.max(0.005, spanU - 0.04);
        const sv = gv0 + 0.02 + hash01(seed + i * 29, 23, 47) * Math.max(0.005, spanV - 0.04);
        const r = Math.min(0.026, Math.min(spanU, spanV) * 0.24, 0.014 + hash01(seed + i, 37, 53) * 0.012);
        if (r >= 0.01) {
          f.dome(s, su, gTop + 0.002, sv, r, i % 2 === 0 ? sedumCol : shade(SEDUM_BRIGHT, 0.96), 6, 2, 1.05);
        }
      }
    });
  }
}

/**
 * Watertight mono-pitch (shed) roof prism spanning `[u0..u1] × [v0..v1]`, rising from `yLow`
 * to `yHigh` (sloping along `v` when `highAtFront` is true/false). Zero degenerate triangles.
 */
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

/**
 * Sloped sedum living roof framed along all 4 edges with crisp bright coping rails so the green
 * slope stands out crisply against terrain grass. Zero coplanar overlap.
 */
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
  // Left & right raised coping beams following the exact slope
  emitStrut(f, s, [u0 + rim * 0.5, yF + lift, v1 - rim * 0.3], [u0 + rim * 0.5, yB + lift, v0 + rim * 0.3], rim * 0.72, frameCol);
  emitStrut(f, s, [u1 - rim * 0.5, yF + lift, v1 - rim * 0.3], [u1 - rim * 0.5, yB + lift, v0 + rim * 0.3], rim * 0.72, frameCol);
  // Front & back horizontal coping bars inset cleanly between side beams
  const iu0 = u0 + rim * 1.4;
  const iu1 = u1 - rim * 1.4;
  if (iu1 > iu0 + 0.02) {
    f.rbox(s, iu0, v1 - rim * 1.2, iu1, v1 - 0.002, yF + 0.004, lift + 0.004, frameCol, { top: shade(frameCol, 1.05) });
    f.rbox(s, iu0, v0 + 0.002, iu1, v0 + rim * 1.2, yB + 0.004, lift + 0.004, frameCol, { top: shade(frameCol, 1.05) });
  }
}

/** Watertight pyramid cap over decreasing-theta ring `base` at `y0` converging to `[cu, y1, cv]`. */
function emitPyramidCap(
  f: Frame,
  bat: GeoBatch,
  base: readonly Pt2[],
  y0: number,
  y1: number,
  cu: number,
  cv: number,
  col: RGB,
  e = 0
): void {
  const n = base.length;
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    const c = shade(col, i % 2 === 0 ? 1.0 : 0.92);
    f.tri(bat, [base[i][0], y0, base[i][1]], [base[j][0], y0, base[j][1]], [cu, y1, cv], c, e);
  }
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

/**
 * 3-winged triangular star plan (Sthlm 01) in decreasing-theta order (9 vertices: 3 arm tips,
 * 3 concave waist indentations, strictly convex-safe per edge for watertight lofting).
 */
function triStarRing(rArm: number, rWaist: number, rotRad: number, cu = 0, cv = 0): Pt2[] {
  const pts: Pt2[] = [];
  const armHalfSpread = 0.24; // radians around each arm tip for crisp flat faceted wing tips
  for (let i = 0; i < 3; i++) {
    const aTip = rotRad - (i / 3) * Math.PI * 2;
    const aWaist = aTip - Math.PI / 3;
    pts.push([cu + Math.cos(aTip + armHalfSpread) * rArm, cv + Math.sin(aTip + armHalfSpread) * rArm]);
    pts.push([cu + Math.cos(aTip - armHalfSpread) * rArm, cv + Math.sin(aTip - armHalfSpread) * rArm]);
    pts.push([cu + Math.cos(aWaist) * rWaist, cv + Math.sin(aWaist) * rWaist]);
  }
  return pts;
}

/** Sleek Nordic dark-steel bollard lantern (strictly dark when `!on`, tiny warm beacon `1.18` when `on`). */
function emitNordicLantern(f: Frame, u: number, v: number, y: number, h: number, on: boolean): void {
  detail(f, () => {
    const postH = Math.max(0.025, h - 0.022);
    f.box(f.b.m, u, y + 0.002, v, 0.009, postH, 0.009, SLATE_LIFTED);
    if (on) {
      f.box(f.b.e, u, y + 0.002 + postH, v, 0.015, 0.016, 0.015, WARM_LIT, { e: 1.18 });
    } else {
      f.box(f.b.s, u, y + 0.002 + postH, v, 0.015, 0.016, 0.015, GRANITE_LIGHT);
    }
    f.box(f.b.m, u, y + 0.002 + postH + 0.016, v, 0.020, 0.005, 0.020, SLATE_LIFTED);
  });
}

/**
 * Custom glazed ground-floor shopfront band along +v (offset cleanly proud of the wall plane by `0.006`).
 * Uses `dayGlassTint(..., 0.14)` in `f.b.g` and shop emissive band `0.158` (never >= 0.90!).
 */
function emitShopfrontFaceV(
  f: Frame,
  u0: number,
  u1: number,
  vWall: number,
  y0: number,
  y1: number,
  glassCol: RGB,
  frameCol: RGB,
  on: boolean,
  bays: number
): void {
  const span = u1 - u0;
  if (span < 0.06 || y1 - y0 < 0.03) return;
  const n = Math.max(1, bays);
  const bw = span / n;
  const mullionW = Math.min(0.016, bw * 0.14);
  const vFace = vWall + 0.006;
  const gCol = dayGlassTint(glassCol, AMBER_LIT, on, 0.14);
  const eVal = on ? 0.158 : 0;
  for (let i = 0; i < n; i++) {
    const pu0 = u0 + i * bw + mullionW * 0.5;
    const pu1 = u0 + (i + 1) * bw - mullionW * 0.5;
    if (pu1 - pu0 > 0.015) {
      f.quad(f.b.g, [pu0, y0, vFace], [pu1, y0, vFace], [pu1, y1, vFace], [pu0, y1, vFace], gCol, eVal);
    }
    if (i < n - 1) {
      const mu = u0 + (i + 1) * bw;
      f.box(f.b.s, mu, y0, vWall + 0.005, mullionW, y1 - y0, 0.010, frameCol);
    }
  }
}

// ================================================================== D1 LOW DENSITY (4 BUILDERS)

/**
 * 1. Aarhus Half-Timber Yellow Rowhouse (Den Gamle By / Møllestien):
 * Warm Danish butter-yellow walls, crisp lifted dark-oak half-timber framing strips, granite plinth,
 * steep red clay-tile gable roof, timber front stoop, and Danish brick chimney.
 */
export function buildNordicAarhusRowhouse(lot: Lot): void {
  const { f, hu, hv } = lot;
  const m = lotMetrics(lot);
  const { u0, u1, v0, v1, w, d, boarded, on, lit, wc, seed } = m;
  const s = f.b.s;

  const yellow = wc(AARHUS_YELLOW);
  const timber = wc(HALF_TIMBER);
  const clay = wc(DANISH_CLAY);
  const white = wc(STAVANGER_WHITE);
  const stone = wc(GRANITE_MID);

  safePad(f, hu, hv, wc(P.paving));

  const bu0 = u0 + Math.min(0.03, w * 0.04);
  const bu1 = u1 - Math.min(0.03, w * 0.04);
  const bv0 = v0 + 0.03;
  const bv1 = v1 - Math.min(0.09, d * 0.13);

  plinth(f, bu0, bv0, bu1, bv1, 0.012, 0.026, stone, 0.005);
  const floors = clampFloorCount(lot, 2, 2);
  const yTop = windowedBlock(
    f,
    bu0,
    bv0,
    bu1,
    bv1,
    0.040,
    floors,
    {
      wall: yellow,
      trim: white,
      roof: clay,
      lit,
      boarded,
      parapet: false,
      cornice: false,
      bands: false,
      clutter: false,
      entrance: false,
    },
    seed
  );

  // Authentic Aarhus half-timber framing: proud corner posts, horizontal bressummer beam & vertical studs
  const wallH = yTop - 0.042;
  const bw = bu1 - bu0;
  for (const cu of [bu0, bu1]) {
    for (const cv of [bv0, bv1]) {
      f.box(s, cu + (cu < 0 ? -0.004 : 0.004), 0.042, cv + (cv < 0 ? -0.004 : 0.004), 0.016, wallH - 0.006, 0.016, timber);
    }
  }
  // Horizontal timber tie beams along front & back (offset proud of wall face by 0.007)
  const midY = 0.042 + wallH * 0.52;
  f.rbox(s, bu0 - 0.006, bv1 + 0.004, bu1 + 0.006, bv1 + 0.013, midY, 0.013, timber);
  f.rbox(s, bu0 - 0.006, bv0 - 0.013, bu1 + 0.006, bv0 - 0.004, midY, 0.013, timber);
  f.rbox(s, bu0 - 0.006, bv1 + 0.004, bu1 + 0.006, bv1 + 0.013, yTop - 0.014, 0.013, timber);
  // Vertical half-timber studs between window bays on front face (near-only detail)
  detail(f, () => {
    const studN = Math.max(2, Math.round(bw / 0.16));
    for (let i = 1; i < studN; i++) {
      const su = bu0 + (i / studN) * bw;
      f.box(s, su, 0.044, bv1 + 0.007, 0.011, wallH - 0.020, 0.008, timber);
    }
  });

  // Timber entry door + stone stoop on street front (+v)
  const doorU = bu0 + bw * 0.30;
  const stoopV1 = Math.min(hv - 0.032, bv1 + 0.068);
  if (stoopV1 > bv1 + 0.02) {
    f.rbox(s, doorU - 0.048, bv1 + 0.004, doorU + 0.048, stoopV1, 0.012, 0.022, stone, { top: shade(stone, 1.08) });
    f.box(s, doorU, 0.036, bv1 + 0.007, 0.056, Math.min(0.088, wallH * 0.72), 0.008, shade(timber, 0.92));
    // Transom glass fanlight above front door
    f.box(
      f.b.g,
      doorU,
      0.036 + Math.min(0.088, wallH * 0.72) + 0.004,
      bv1 + 0.009,
      0.046,
      0.022,
      0.006,
      dayGlassTint(wc(P.winDay), WARM_LIT, on, 0.14),
      { e: on ? 0.64 : 0 }
    );
  }

  // Steep Danish red clay-tile gable roof with crisp white eaves
  const roofH = Math.min(0.18, 0.13 + floors * 0.02);
  const roofTop = pitchedRoof(f, bu0, bv0, bu1, bv1, yTop + 0.002, roofH, clay, {
    kind: 'gable',
    ridgeU: true,
    overhang: 0.022,
    lit: boarded ? 0 : lit,
    seed,
    trim: white,
    gableWall: yellow,
  });

  // Red-brick chimney stack piercing the ridge
  chimneyStack(f, bu0 + bw * 0.72, (bv0 + bv1) * 0.5, roofTop - 0.04, 0.082, wc(OSLO_RED_BRICK));
  emitNordicLantern(f, bu1 - 0.025, Math.min(hv - 0.035, bv1 + 0.055), 0.010, 0.072, on);
  nordicYard(lot);
}

/**
 * 2. Old Stavanger White Clapboard Cottage (Gamle Stavanger):
 * Crisp white Norwegian timber siding, dark charcoal slate gable roof with bright white bargeboards,
 * welcoming front timber porch with pitched hood, and stone chimney.
 */
export function buildNordicStavangerWhiteHouse(lot: Lot): void {
  const { f, hu, hv } = lot;
  const m = lotMetrics(lot);
  const { u0, u1, v0, v1, w, d, boarded, on, lit, wc, seed } = m;
  const s = f.b.s;

  const white = wc(STAVANGER_WHITE);
  const trim = shade(white, 1.03);
  const slate = wc(rgb('#c4644a'));
  const stone = wc(GRANITE_LIGHT);

  safePad(f, hu, hv, wc(P.gravel));

  const bu0 = u0 + Math.min(0.04, w * 0.05);
  const bu1 = u1 - Math.min(0.04, w * 0.05);
  const bv0 = v0 + 0.025;
  const bv1 = v1 - Math.min(0.12, d * 0.17);

  plinth(f, bu0, bv0, bu1, bv1, 0.012, 0.028, stone, 0.006);
  const floors = clampFloorCount(lot, 2, 2);
  const yTop = windowedBlock(
    f,
    bu0,
    bv0,
    bu1,
    bv1,
    0.042,
    floors,
    {
      wall: white,
      trim: shade(white, 0.94),
      roof: slate,
      lit,
      boarded,
      parapet: false,
      cornice: false,
      clutter: false,
      entrance: false,
    },
    seed
  );

  // Subtle horizontal Norwegian clapboard corner boards
  const wallH = yTop - 0.044;
  for (const cu of [bu0, bu1]) {
    for (const cv of [bv0, bv1]) {
      f.box(s, cu + (cu < 0 ? -0.004 : 0.004), 0.044, cv + (cv < 0 ? -0.004 : 0.004), 0.017, wallH - 0.006, 0.017, trim);
    }
  }

  // Steep charcoal slate gable roof with bright white bargeboards & dormer
  const roofH = Math.min(0.18, 0.14 + floors * 0.018);
  const roofTop = pitchedRoof(f, bu0, bv0, bu1, bv1, yTop + 0.002, roofH, slate, {
    kind: 'gable',
    ridgeU: true,
    overhang: 0.024,
    lit: boarded ? 0 : lit,
    seed,
    trim: white,
    gableWall: white,
  });

  // Charming front timber veranda porch with white picket balustrade & pitched canopy hood
  const pw = Math.min(0.32, (bu1 - bu0) * 0.48);
  const pv0 = bv1 + 0.003;
  const pv1 = Math.min(hv - 0.038, bv1 + Math.min(0.10, d * 0.15));
  const porchH = Math.min(FLOOR_H * 0.92, wallH * 0.86);
  if (pv1 - pv0 > 0.036) {
    f.rbox(s, -pw * 0.5, pv0, pw * 0.5, pv1, 0.012, 0.026, stone, { top: wc(DOCK_WOOD) });
    // White corner porch posts & side picket rails
    f.box(s, -pw * 0.45, 0.040, pv1 - 0.012, 0.014, porchH, 0.014, white);
    f.box(s, pw * 0.45, 0.040, pv1 - 0.012, 0.014, porchH, 0.014, white);
    f.rbox(s, -pw * 0.48, pv0 + 0.004, -pw * 0.42, pv1 - 0.018, 0.040, 0.034, white);
    f.rbox(s, pw * 0.42, pv0 + 0.004, pw * 0.48, pv1 - 0.018, 0.040, 0.034, white);
    // Miniature white-trimmed porch gable roof
    f.gable(s, 0, 0.042 + porchH, (pv0 + pv1) * 0.5, pw + 0.022, pv1 - pv0 + 0.010, 0.052, slate, false, 0.008);
    // Warm glazed front porch door
    f.box(
      f.b.g,
      0,
      0.042 + porchH * 0.30,
      bv1 + 0.009,
      pw * 0.36,
      porchH * 0.54,
      0.008,
      dayGlassTint(wc(P.winDay), WARM_LIT, on, 0.14),
      { e: on ? 0.62 : 0 }
    );
  } else {
    f.box(
      f.b.g,
      0,
      0.055,
      bv1 + 0.009,
      0.06,
      0.05,
      0.008,
      dayGlassTint(wc(P.winDay), WARM_LIT, on, 0.14),
      { e: on ? 0.62 : 0 }
    );
  }

  chimneyStack(f, bu0 + (bu1 - bu0) * 0.28, (bv0 + bv1) * 0.5, roofTop - 0.035, 0.075, white);
  emitNordicLantern(f, bu0 + 0.02, Math.min(hv - 0.035, v1 - 0.015), 0.010, 0.074, on);
  nordicYard(lot);
}

/**
 * 3. Södermalm Ochre Timber Corner Bakery (Stockholm):
 * Rich Swedish ochre clapboard, custom warm-glowing bakery corner windows, forest-green canvas
 * awning, crisp white corner boards, steep dark-tin hipped roof, and brick chimney.
 */
export function buildNordicStockholmBakery(lot: Lot): void {
  const { f, hu, hv } = lot;
  const m = lotMetrics(lot);
  const { u0, u1, v0, v1, w, d, boarded, on, lit, wc, seed } = m;
  const s = f.b.s;

  const ochre = wc(SODERMALM_OCHRE);
  const white = wc(STAVANGER_WHITE);
  const awningCol = wc(BAKERY_AWNING);
  const roofCol = wc(TIN_ROOF);
  const stone = wc(GRANITE_MID);

  safePad(f, hu, hv, wc(P.paving));

  const bu0 = u0 + 0.025;
  const bu1 = u1 - Math.min(0.065, w * 0.09);
  const bv0 = v0 + 0.025;
  const bv1 = v1 - Math.min(0.085, d * 0.12);

  // Ground bakery plinth + main body
  plinth(f, bu0, bv0, bu1, bv1, 0.012, 0.026, stone, 0.005);
  const gH = FLOOR_H * 1.15;
  f.rbox(s, bu0, bv0, bu1, bv1, 0.040, gH, ochre, { top: shade(ochre, 0.92) });

  // Custom glazed bakery storefront on front (+v) and corner side (+u) — shop emissive 0.158
  const winY0 = 0.048;
  const winY1 = 0.040 + gH * 0.72;
  const bw = bu1 - bu0;
  const bd = bv1 - bv0;
  emitShopfrontFaceV(f, bu0 + 0.025, bu1 - 0.025, bv1, winY0, winY1, wc(FJORD_GLASS), white, on, Math.max(2, Math.round(bw / 0.18)));
  // Side (+u) bakery display window
  const gSideCol = dayGlassTint(wc(FJORD_GLASS), AMBER_LIT, on, 0.14);
  f.quad(
    f.b.g,
    [bu1 + 0.006, winY0, bv1 - 0.03],
    [bu1 + 0.006, winY0, bv0 + bd * 0.35],
    [bu1 + 0.006, winY1, bv0 + bd * 0.35],
    [bu1 + 0.006, winY1, bv1 - 0.03],
    gSideCol,
    on ? 0.158 : 0
  );

  // Forest-green sloped canvas bakery awnings on +v and +u
  if (!boarded) {
    const awDepth = Math.min(0.052, hv - 0.032 - bv1);
    if (awDepth > 0.022) {
      awning(f, 0, bu0 + 0.022, bu1 - 0.022, bv1, winY1 + 0.006, awDepth, awningCol, 0.022);
    }
    const awSide = Math.min(0.044, hu - 0.032 - bu1);
    if (awSide > 0.020) {
      awning(f, 1, bv0 + bd * 0.32, bv1 - 0.024, bu1, winY1 + 0.006, awSide, awningCol, 0.022);
    }
  }

  // Timber belt course + upper residential floor
  const yMid = 0.040 + gH + 0.002;
  f.rbox(s, bu0 - 0.008, bv0 - 0.008, bu1 + 0.008, bv1 + 0.008, yMid, 0.014, white);
  const upperFloors = clampFloorCount(lot, 1, 1);
  const yTop = windowedBlock(
    f,
    bu0,
    bv0,
    bu1,
    bv1,
    yMid + 0.016,
    upperFloors,
    {
      wall: ochre,
      trim: white,
      roof: roofCol,
      lit,
      boarded,
      parapet: false,
      cornice: false,
      bands: false,
      clutter: false,
      entrance: false,
    },
    seed + 7
  );

  // Steep hipped Nordic standing-seam roof + brick chimney
  const roofH = Math.min(0.155, Math.min(bw, bd) * 0.32 + 0.04);
  const roofTop = pitchedRoof(f, bu0, bv0, bu1, bv1, yTop + 0.002, roofH, roofCol, {
    kind: 'hip',
    overhang: 0.020,
    lit: boarded ? 0 : lit,
    seed,
    trim: white,
  });
  chimneyStack(f, bu0 + bw * 0.30, bv0 + bd * 0.45, roofTop - 0.03, 0.072, wc(OSLO_RED_BRICK));
  emitNordicLantern(f, Math.min(hu - 0.035, bu1 + 0.035), Math.min(hv - 0.035, bv1 + 0.045), 0.010, 0.074, on);
  nordicYard(lot);
}

/**
 * 4. Käpylä Wooden Garden Villa (Helsinki):
 * Muted sage or terracotta Finnish timber villa with glazed veranda conservatory porch,
 * pitched standing-seam tin roof, crisp white trim, and framed front herb planter.
 */
export function buildNordicHelsinkiWoodenVilla(lot: Lot): void {
  const { f, hu, hv } = lot;
  const m = lotMetrics(lot);
  const { u0, u1, v0, v1, w, d, boarded, on, lit, wc, seed } = m;
  const s = f.b.s;

  const wall = wc(lot.r(711) < 0.55 ? KAPYLA_SAGE : KAPYLA_TERRA);
  const white = wc(STAVANGER_WHITE);
  const tin = wc(TIN_ROOF);
  const stone = wc(GRANITE_LIGHT);

  safePad(f, hu, hv, wc(P.lawn));

  const bu0 = u0 + Math.min(0.05, w * 0.07);
  const bu1 = u1 - Math.min(0.05, w * 0.07);
  const bv0 = v0 + 0.03;
  const bv1 = v1 - Math.min(0.14, d * 0.19);

  plinth(f, bu0, bv0, bu1, bv1, 0.012, 0.028, stone, 0.005);
  const floors = clampFloorCount(lot, 2, 2);
  const yTop = windowedBlock(
    f,
    bu0,
    bv0,
    bu1,
    bv1,
    0.042,
    floors,
    {
      wall,
      trim: white,
      roof: tin,
      lit,
      boarded,
      parapet: false,
      cornice: false,
      clutter: false,
      entrance: false,
    },
    seed
  );

  // Steep Finnish pitched standing-seam tin roof
  const roofH = Math.min(0.17, 0.125 + floors * 0.02);
  const roofTop = pitchedRoof(f, bu0, bv0, bu1, bv1, yTop + 0.002, roofH, tin, {
    kind: 'gable',
    ridgeU: true,
    overhang: 0.022,
    lit: boarded ? 0 : lit,
    seed,
    trim: white,
    gableWall: wall,
  });

  // Glazed Finnish sunroom veranda projecting on +v front
  const vw = (bu1 - bu0) * 0.62;
  const vu0 = bu0 + 0.02;
  const vu1 = vu0 + vw;
  const vv0 = bv1 + 0.004;
  const vv1 = Math.min(hv - 0.038, bv1 + Math.min(0.115, d * 0.16));
  const vH = Math.min(FLOOR_H * 0.96, yTop - 0.045);
  if (vv1 - vv0 > 0.04 && vw > 0.14) {
    // Low timber knee-wall base
    const kneeH = 0.034;
    f.rbox(s, vu0, vv0, vu1, vv1, 0.012, kneeH, wall, { top: white });
    // Glazed sunroom conservatory body
    const gCol = dayGlassTint(wc(FJORD_GLASS), WARM_LIT, on, 0.14);
    f.rbox(f.b.g, vu0 + 0.008, vv0 + 0.004, vu1 - 0.008, vv1 - 0.006, 0.048, vH - kneeH, gCol, { e: on ? 0.58 : 0 });
    // Crisp white veranda corner & mid mullions
    const postN = 3;
    for (let i = 0; i <= postN; i++) {
      const pu = vu0 + (i / postN) * vw;
      f.box(s, pu, 0.046, vv1 - 0.004, 0.011, vH - kneeH + 0.004, 0.011, white);
    }
    // Sloped veranda tin roof canopy
    emitShedRoof(f, s, vu0 - 0.008, vv0, vu1 + 0.008, vv1 + 0.008, 0.048 + vH - kneeH + 0.004, 0.048 + vH - kneeH + 0.038, false, tin, white);
  }

  // Framed front garden planter box beside veranda
  const pu0 = vu1 + 0.025;
  const pu1 = Math.min(bu1, pu0 + 0.14);
  if (pu1 - pu0 > 0.05 && vv1 - vv0 > 0.04) {
    emitFramedGreenRoof(f, pu0, vv0 + 0.01, pu1, vv1 - 0.005, 0.012, white, wc(SEDUM_BRIGHT), seed + 19, 0.024, 0.012);
  }

  chimneyStack(f, bu0 + (bu1 - bu0) * 0.68, (bv0 + bv1) * 0.5, roofTop - 0.035, 0.078, wc(OSLO_RED_BRICK));
  emitNordicLantern(f, bu1 - 0.015, Math.min(hv - 0.035, v1 - 0.015), 0.010, 0.072, on);
  nordicYard(lot);
}

// ================================================================== D2 MEDIUM DENSITY (6 BUILDERS)

/**
 * 5. Grünerløkka Red-Brick Corner Block (Oslo):
 * Warm Nordic red-brick corner tenement with cream stone bandcourses, sculpted chamfered corner
 * turret bay (+u, +v), steep slate pitched roofs, and a crisp white-framed rear garden courtyard.
 */
export function buildNordicOsloBrickCourtyard(lot: Lot): void {
  const { f, hu, hv } = lot;
  const m = lotMetrics(lot);
  const { u0, u1, v0, v1, w, d, boarded, on, lit, wc, seed } = m;
  const s = f.b.s;

  const brick = wc(OSLO_RED_BRICK);
  const stone = wc(CREAM_STONE);
  const slate = wc(SLATE_LIFTED);
  const white = wc(STAVANGER_WHITE);

  safePad(f, hu, hv, wc(P.paving));

  const bu0 = u0 + 0.02;
  const bu1 = u1 - 0.02;
  const bv0 = v0 + 0.02;
  const bv1 = v1 - 0.02;
  const floors = clampFloorCount(lot, 4, 5);

  // L-shaped red-brick wings framing a rear-left courtyard pocket
  const frontDepth = Math.max(0.32, (bv1 - bv0) * 0.56);
  const rightWidth = Math.max(0.30, (bu1 - bu0) * 0.46);
  const frontV0 = bv1 - frontDepth;
  const wingU0 = bu1 - rightWidth;

  // Front wing (+v)
  const yFront = windowedBlock(
    f,
    bu0,
    frontV0,
    bu1,
    bv1,
    0.012,
    floors,
    {
      wall: brick,
      trim: stone,
      roof: slate,
      lit,
      boarded,
      parapet: false,
      cornice: true,
      clutter: false,
      entrance: true,
    },
    seed
  );

  // Cream stone horizontal bandcourses across front wing
  for (let fl = 1; fl < floors; fl++) {
    const by = 0.012 + fl * FLOOR_H + 0.008;
    f.rbox(s, bu0 - 0.008, frontV0 - 0.006, bu1 + 0.008, bv1 + 0.008, by, 0.011, stone);
  }

  // Rear-right perpendicular brick wing (inset slightly in Y so zero coplanar top/side with front wing)
  const backV1 = frontV0 - 0.004;
  let yRear = yFront;
  if (backV1 - bv0 > 0.16) {
    yRear = windowedBlock(
      f,
      wingU0,
      bv0,
      bu1,
      backV1,
      0.012,
      Math.max(3, floors - 1),
      {
        wall: shade(brick, 0.96),
        trim: stone,
        roof: slate,
        lit,
        boarded,
        parapet: false,
        cornice: true,
        clutter: false,
        entrance: false,
      },
      seed + 17
    );
    pitchedRoof(f, wingU0, bv0, bu1, backV1, yRear + 0.002, 0.115, slate, {
      kind: 'hip',
      overhang: 0.014,
      lit: boarded ? 0 : lit,
      seed: seed + 19,
      trim: stone,
    });
  }

  // Steep Oslo slate roof over main street wing
  const mainRoofH = Math.min(0.16, frontDepth * 0.34);
  pitchedRoof(f, bu0, frontV0, bu1, bv1, yFront + 0.002, mainRoofH, slate, {
    kind: 'hip',
    overhang: 0.016,
    lit: boarded ? 0 : lit,
    seed: seed + 5,
    trim: stone,
  });

  // Signature Grünerløkka chamfered corner bay turret at (+u, +v)
  const turR = Math.min(0.11, Math.min(w, d) * 0.13);
  const tu = bu1 - turR * 0.45;
  const tv = bv1 - turR * 0.45;
  const turBase = regularRing(8, turR, turR, Math.PI / 8, tu, tv);
  const turH = yFront - 0.012 + 0.065;
  emitLoft(f, s, turBase, turBase, 0.012, 0.012 + turH, brick, stone, 0, true);
  // Corner turret illuminated crown band + steep pointed slate spire cap
  const turCrown = regularRing(8, turR * 0.94, turR * 0.94, Math.PI / 8, tu, tv);
  emitLoft(
    f,
    f.b.g,
    turCrown,
    turCrown,
    0.012 + turH + 0.002,
    0.012 + turH + 0.044,
    dayGlassTint(wc(FJORD_GLASS), WARM_LIT, on, 0.14),
    stone,
    on ? 0.60 : 0,
    true
  );
  const spireBase = regularRing(8, turR * 1.04, turR * 1.04, Math.PI / 8, tu, tv);
  emitPyramidCap(f, s, spireBase, 0.012 + turH + 0.048, 0.012 + turH + 0.20, tu, tv, slate);

  // Crisp white-framed sedum courtyard garden in the rear-left pocket
  if (wingU0 - bu0 > 0.14 && backV1 - bv0 > 0.14) {
    emitFramedGreenRoof(f, bu0 + 0.012, bv0 + 0.012, wingU0 - 0.016, backV1 - 0.012, 0.012, white, wc(SEDUM_LUSH), seed + 31, 0.022, 0.014);
  }
  nordicYard(lot);
}

/**
 * 6. Ørestad Sloped-Green-Roof Terrace Block (Copenhagen BIG 8 House inspired):
 * Stepped descending white-plaster & warm-spruce contemporary Danish housing wing sweeping downward
 * toward the street, crowned with crisply white-framed lush sedum sloped living roofs!
 */
export function buildNordicCopenhagen8House(lot: Lot): void {
  const { f, hu, hv } = lot;
  const m = lotMetrics(lot);
  const { u0, u1, v0, v1, boarded, on, wc, seed } = m;
  const s = f.b.s;

  const white = wc(CPH_WHITE);
  const spruce = wc(SPRUCE_WARM);
  const sedum = wc(SEDUM_LUSH);
  const glass = wc(FJORD_GLASS);

  safePad(f, hu, hv, wc(P.concrete[2]));

  const bu0 = u0 + 0.02;
  const bu1 = u1 - 0.02;
  const bv0 = v0 + 0.02;
  const bv1 = v1 - 0.02;
  const steps = 3;
  const stepD = (bv1 - bv0 - 0.012) / steps;
  const topH = Math.max(0.56, 0.50 + Math.min(2, lot.level) * 0.09);

  for (let i = 0; i < steps; i++) {
    // Step 0 at back (-v, tallest) descending smoothly toward step 2 at front (+v, lowest)
    const sv0 = bv0 + i * (stepD + 0.004);
    const sv1 = sv0 + stepD - 0.002;
    const hHigh = topH * (1 - i * 0.24);
    const hLow = topH * (1 - (i + 1) * 0.22);
    const bodyH = Math.max(0.18, hLow);
    const slopeRise = Math.max(0.06, hHigh - bodyH);

    // Watertight curtain-wall facade tier (residential warm glow)
    const yTier = emitCurtainRingStack(
      f,
      () => rectRing(bu0, sv0, bu1, sv1),
      0.012,
      bodyH,
      Math.max(2, Math.round(bodyH / 0.11)),
      white,
      boarded ? rgb('#2b3540') : glass,
      WARM_LIT,
      on,
      seed + i * 29,
      white,
      false
    );

    // Warm spruce timber balcony soffit ribbon along front edge of each descending terrace
    f.rbox(s, bu0 - 0.006, sv1 - 0.016, bu1 + 0.006, sv1 + 0.008, yTier - 0.018, 0.016, spruce);

    // Iconic sloped sedum green roof framed with crisp bright white coping rails (high at back -v)
    emitFramedSlopedGreenRoof(
      f,
      bu0,
      sv0,
      bu1,
      sv1,
      yTier + 0.002,
      yTier + 0.002 + slopeRise,
      false,
      white,
      i % 2 === 0 ? sedum : wc(SEDUM_BRIGHT),
      white
    );

    // Sleek glazed terrace balustrade along the front lip of each step
    f.rbox(
      f.b.g,
      bu0 + 0.02,
      sv1 - 0.018,
      bu1 - 0.02,
      sv1 - 0.012,
      yTier + 0.020,
      0.022,
      dayGlassTint(glass, WARM_LIT, on, 0.12),
      { e: 0 }
    );
  }
  nordicYard(lot);
}

/**
 * 7. Hammarby Sjöstad Timber-Balcony Block (Stockholm):
 * Pale Nordic plaster residential block accented by projecting warm-cedar cantilevered balcony boxes,
 * recessed upper glass-and-timber penthouse, and a crisp bright-white-framed sedum roof garden!
 */
export function buildNordicStockholmWaterfront(lot: Lot): void {
  const { f, hu, hv } = lot;
  const m = lotMetrics(lot);
  const { u0, u1, v0, v1, w, d, boarded, on, lit, wc, seed } = m;
  const s = f.b.s;

  const plaster = wc(CPH_WHITE);
  const cedar = wc(CEDAR_BOX);
  const slate = wc(SLATE_LIFTED);
  const glass = wc(FJORD_GLASS);
  const sedum = wc(SEDUM_LUSH);

  safePad(f, hu, hv, wc(P.concrete[1]));

  const bu0 = u0 + 0.025;
  const bu1 = u1 - 0.045;
  const bv0 = v0 + 0.025;
  const bv1 = v1 - 0.055;
  const floors = clampFloorCount(lot, 4, 5);

  const yTop = windowedBlock(
    f,
    bu0,
    bv0,
    bu1,
    bv1,
    0.012,
    floors,
    {
      wall: plaster,
      trim: shade(plaster, 0.92),
      roof: slate,
      lit,
      boarded,
      parapet: false,
      cornice: false,
      clutter: false,
      entrance: true,
    },
    seed
  );

  // Projecting Hammarby Sjöstad warm-cedar balcony boxes staggered cleanly on +v and +u facades
  const bw = bu1 - bu0;
  const bd = bv1 - bv0;
  const balcD = Math.min(0.046, hv - 0.032 - bv1);
  const balcU = Math.min(0.040, hu - 0.032 - bu1);
  if (balcD > 0.024) {
    for (let fl = 1; fl < floors; fl++) {
      const by = 0.012 + fl * FLOOR_H + 0.008;
      const bW = Math.min(0.22, bw * 0.36);
      const uCenter = fl % 2 === 1 ? bu0 + bw * 0.28 : bu0 + bw * 0.72;
      // Cedar floor deck + side fins + slim steel handrail
      f.rbox(s, uCenter - bW * 0.5, bv1 + 0.005, uCenter + bW * 0.5, bv1 + balcD, by, 0.012, cedar);
      f.rbox(s, uCenter - bW * 0.5, bv1 + 0.005, uCenter - bW * 0.5 + 0.010, bv1 + balcD, by + 0.014, 0.034, cedar);
      f.rbox(s, uCenter + bW * 0.5 - 0.010, bv1 + 0.005, uCenter + bW * 0.5, bv1 + balcD, by + 0.014, 0.034, cedar);
      f.rbox(
        f.b.g,
        uCenter - bW * 0.5 + 0.012,
        bv1 + balcD - 0.006,
        uCenter + bW * 0.5 - 0.012,
        bv1 + balcD,
        by + 0.014,
        0.028,
        dayGlassTint(glass, WARM_LIT, on, 0.12),
        { e: 0 }
      );
    }
  }
  if (balcU > 0.024 && bd > 0.26) {
    for (let fl = 1; fl < floors; fl += 2) {
      const by = 0.012 + fl * FLOOR_H + 0.008;
      const vCenter = (bv0 + bv1) * 0.5;
      const bLen = Math.min(0.20, bd * 0.42);
      f.rbox(s, bu1 + 0.005, vCenter - bLen * 0.5, bu1 + balcU, vCenter + bLen * 0.5, by, 0.012, cedar);
      f.rbox(
        f.b.g,
        bu1 + balcU - 0.006,
        vCenter - bLen * 0.5 + 0.008,
        bu1 + balcU,
        vCenter + bLen * 0.5 - 0.008,
        by + 0.014,
        0.028,
        dayGlassTint(glass, WARM_LIT, on, 0.12),
        { e: 0 }
      );
    }
  }

  // Crisp bright white perimeter parapet + framed green sedum terrace on front roof half
  emitRoofFrame(f, s, bu0 - 0.004, bv0 - 0.004, bu1 + 0.004, bv1 + 0.004, yTop + 0.002, 0.024, 0.018, plaster);
  const splitV = bv0 + bd * 0.52;
  // Recessed glazed timber penthouse occupying back half of roof
  const pu0 = bu0 + 0.035;
  const pu1 = bu1 - 0.035;
  const pv0 = bv0 + 0.032;
  const pv1 = splitV;
  if (pu1 - pu0 > 0.14 && pv1 - pv0 > 0.12) {
    const pentH = FLOOR_H * 1.05;
    emitCurtainRingStack(
      f,
      () => rectRing(pu0, pv0, pu1, pv1),
      yTop + 0.004,
      pentH,
      2,
      cedar,
      boarded ? rgb('#2b3540') : glass,
      WARM_LIT,
      on,
      seed + 41,
      plaster,
      false
    );
    // Overhanging bright Nordic penthouse roof canopy
    f.rbox(s, pu0 - 0.014, pv0 - 0.014, pu1 + 0.014, pv1 + 0.018, yTop + 0.004 + pentH + 0.022, 0.014, plaster, { top: shade(plaster, 1.04) });
  }
  // Framed sedum living terrace on front half of roof
  if (bv1 - splitV > 0.10) {
    emitFramedGreenRoof(f, bu0 + 0.028, splitV + 0.014, bu1 - 0.028, bv1 - 0.026, yTop + 0.004, plaster, sedum, seed + 53, 0.018, 0.014);
  }
  void w;
  void d;
  nordicYard(lot);
}

/**
 * 8. Malmö Bo01 Colorful Eco-Townhouse Block (Western Harbour, Malmö):
 * Paired staggered contemporary Nordic eco-volumes (warm terracotta/cedar left volume + pale plaster
 * & fjord-blue timber right volume) with opposing slanted solar-panel roofs and a framed green deck.
 */
export function buildNordicMalmoBo01Block(lot: Lot): void {
  const { f, hu, hv } = lot;
  const m = lotMetrics(lot);
  const { u0, u1, v0, v1, boarded, on, lit, wc, seed } = m;
  const s = f.b.s;

  const terra = wc(MALMO_TERRA);
  const blue = wc(MALMO_BLUE);
  const white = wc(CPH_WHITE);
  const cedar = wc(SPRUCE_WARM);
  const solar = wc(SOLAR_PANEL);
  const sedum = wc(SEDUM_BRIGHT);

  safePad(f, hu, hv, wc(P.paving));

  const bu0 = u0 + 0.02;
  const bu1 = u1 - 0.02;
  const bv0 = v0 + 0.025;
  const bv1 = v1 - 0.025;
  const midU = (bu0 + bu1) * 0.5;

  // Left volume: terracotta & warm spruce (slightly taller, stepped forward)
  const lu0 = bu0;
  const lu1 = midU - 0.012;
  const lv0 = bv0 + 0.03;
  const lv1 = bv1;
  const leftFloors = clampFloorCount(lot, 4, 5);
  const yLeft = windowedBlock(
    f,
    lu0,
    lv0,
    lu1,
    lv1,
    0.012,
    leftFloors,
    {
      wall: terra,
      trim: cedar,
      roof: white,
      lit,
      boarded,
      parapet: false,
      cornice: false,
      clutter: false,
      entrance: true,
    },
    seed
  );
  // Slanted mono-pitch roof high at back (-v) with photovoltaic solar panel face
  const lRise = 0.095;
  emitShedRoof(f, s, lu0, lv0, lu1, lv1, yLeft + 0.002, yLeft + 0.002 + lRise, false, solar, terra);
  // Crisp bright spruce bargeboard edge trims on left solar roof
  emitStrut(f, s, [lu0 + 0.006, yLeft + 0.010, lv1 - 0.004], [lu0 + 0.006, yLeft + lRise + 0.010, lv0 + 0.004], 0.008, white);
  emitStrut(f, s, [lu1 - 0.006, yLeft + 0.010, lv1 - 0.004], [lu1 - 0.006, yLeft + lRise + 0.010, lv0 + 0.004], 0.008, white);

  // Right volume: fjord-blue & pale plaster (staggered slightly back, contrasting lower height)
  const ru0 = midU + 0.012;
  const ru1 = bu1;
  const rv0 = bv0;
  const rv1 = bv1 - 0.04;
  const rightFloors = Math.max(3, leftFloors - 1);
  const yRight = windowedBlock(
    f,
    ru0,
    rv0,
    ru1,
    rv1,
    0.012,
    rightFloors,
    {
      wall: blue,
      trim: white,
      roof: white,
      lit,
      boarded,
      parapet: false,
      cornice: false,
      clutter: false,
      entrance: false,
    },
    seed + 13
  );

  // Opposing framed green roof terrace on front half of right volume + sloped solar roof on back half
  const rSplitV = (rv0 + rv1) * 0.5;
  emitShedRoof(f, s, ru0, rv0, ru1, rSplitV - 0.004, yRight + 0.002, yRight + 0.075, true, solar, white);
  emitFramedGreenRoof(f, ru0, rSplitV + 0.006, ru1, rv1, yRight + 0.002, white, sedum, seed + 29, 0.022, 0.016);

  // Narrow timber sky-bridge link between the two volumes
  const linkY = 0.012 + FLOOR_H * 1.8;
  f.rbox(s, lu1 + 0.002, lv0 + 0.06, ru0 - 0.002, rv1 - 0.06, linkY, 0.020, cedar);
  emitNordicLantern(f, ru0 + 0.03, bv1 - 0.018, 0.010, 0.075, on);
  nordicYard(lot);
}

/**
 * 9. Trondheim Colorful Timber Wharf House (Bryggene along the Nidelva River):
 * Tall narrow ochre, crimson, or fjord-blue timber warehouse on a weathered stone-and-timber piling
 * wharf deck, with steep street-facing pitched gable (`ridgeU: false`) and cantilevered hoist dormer!
 */
export function buildNordicTrondheimWharf(lot: Lot): void {
  const { f, hu, hv } = lot;
  const m = lotMetrics(lot);
  const { u0, u1, v0, v1, w, d, boarded, on, lit, wc, seed } = m;
  const s = f.b.s;

  const hPick = lot.r(741);
  const wall = wc(hPick < 0.36 ? TRONDHEIM_OCHRE : hPick < 0.70 ? TRONDHEIM_CRIMSON : TRONDHEIM_FJORD);
  const white = wc(STAVANGER_WHITE);
  const dock = wc(DOCK_WOOD);
  const slate = wc(SLATE_LIFTED);
  const stone = wc(GRANITE_MID);

  // Timber dock deck pad
  safePad(f, hu, hv, dock);

  // Narrow tall Trondheim wharf footprint
  const insU = Math.min(0.08, w * 0.11);
  const bu0 = u0 + insU;
  const bu1 = u1 - insU;
  const bv0 = v0 + 0.02;
  const bv1 = v1 - Math.min(0.11, d * 0.15);

  // Stone foundation & front timber pilings supporting projecting wharf apron
  const pierH = 0.068;
  f.rbox(s, bu0, bv0, bu1, bv1 - 0.04, 0.012, pierH, stone, { top: shade(stone, 1.08) });
  const deckY = 0.012 + pierH;
  f.rbox(s, bu0 - 0.014, bv1 - 0.04, bu1 + 0.014, v1 - 0.012, deckY - 0.014, 0.016, shade(dock, 1.12));
  const pilingN = 4;
  for (let i = 0; i < pilingN; i++) {
    const pu = bu0 + ((bu1 - bu0) * i) / (pilingN - 1);
    f.cyl(s, pu, 0.012, v1 - 0.028, 0.014, pierH - 0.010, shade(dock, 0.85), 6);
  }

  // Tall 4-5 story timber wharf body
  const floors = clampFloorCount(lot, 4, 5);
  const yTop = windowedBlock(
    f,
    bu0,
    bv0,
    bu1,
    bv1,
    deckY + 0.004,
    floors,
    {
      wall,
      trim: white,
      roof: slate,
      lit,
      boarded,
      parapet: false,
      cornice: false,
      clutter: false,
      entrance: false,
    },
    seed
  );

  // Crisp white vertical corner battens
  const bodyH = yTop - (deckY + 0.004);
  for (const cu of [bu0, bu1]) {
    for (const cv of [bv0, bv1]) {
      f.box(s, cu + (cu < 0 ? -0.004 : 0.004), deckY + 0.006, cv + (cv < 0 ? -0.004 : 0.004), 0.016, bodyH - 0.004, 0.016, white);
    }
  }

  // Steep street-facing Trondheim gable roof (`ridgeU: false`)
  const roofH = Math.min(0.24, (bu1 - bu0) * 0.42);
  const roofTop = pitchedRoof(f, bu0, bv0, bu1, bv1, yTop + 0.002, roofH, slate, {
    kind: 'gable',
    ridgeU: false,
    overhang: 0.020,
    lit: boarded ? 0 : lit,
    seed,
    trim: white,
    gableWall: wall,
  });

  // Unmistakable cantilevered timber hoist dormer & hoist beam protruding from the front gable apex!
  const hoistW = Math.min(0.11, (bu1 - bu0) * 0.24);
  const hoistV0 = bv1 + 0.004;
  const hoistV1 = Math.min(hv - 0.032, bv1 + 0.072);
  const hoistY = yTop + roofH * 0.34;
  if (hoistV1 - hoistV0 > 0.025) {
    f.rbox(s, -hoistW * 0.5, hoistV0, hoistW * 0.5, hoistV1 - 0.014, hoistY, 0.070, wall);
    f.box(
      f.b.g,
      0,
      hoistY + 0.012,
      hoistV1 - 0.012,
      hoistW * 0.54,
      0.044,
      0.008,
      dayGlassTint(wc(FJORD_GLASS), WARM_LIT, on, 0.14),
      { e: on ? 0.58 : 0 }
    );
    f.gable(s, 0, hoistY + 0.072, (hoistV0 + hoistV1 - 0.014) * 0.5, hoistW + 0.02, hoistV1 - hoistV0, 0.036, slate, false, 0.006);
    // Projecting timber hoist beam above dormer
    f.rbox(s, -0.008, hoistV0, 0.008, hoistV1 + 0.010, hoistY + 0.098, 0.012, white);
  }
  void roofTop;
  emitNordicLantern(f, bu1 - 0.018, v1 - 0.028, deckY + 0.002, 0.070, on);
  nordicYard(lot);
}

/**
 * 10. Uppsala Glulam & Glass Civic Studio:
 * Exposed warm honey-glulam timber portal ribs stepping rhythmically outside generous glass walls,
 * stone plinth, butterfly / dual-sloped framed sedum green roof, and raised glowing clerestory skylight!
 */
export function buildNordicUppsalaTimberHall(lot: Lot): void {
  const { f, hu, hv } = lot;
  const m = lotMetrics(lot);
  const { u0, u1, v0, v1, boarded, on, wc, seed } = m;
  const s = f.b.s;

  const glulam = wc(GLULAM_HONEY);
  const spruceHi = shade(glulam, 1.12);
  const stone = wc(GRANITE_LIGHT);
  const glass = wc(FJORD_GLASS);
  const sedum = wc(SEDUM_LUSH);
  const white = wc(CPH_WHITE);

  safePad(f, hu, hv, wc(P.concrete[2]));

  const bu0 = u0 + 0.035;
  const bu1 = u1 - 0.035;
  const bv0 = v0 + 0.035;
  const bv1 = v1 - 0.035;

  plinth(f, bu0, bv0, bu1, bv1, 0.012, 0.034, stone, 0.008);

  // Generous glazed civic studio hall via watertight curtain ring stack (`office: true`)
  const hallH = Math.max(0.42, 0.36 + Math.min(2, lot.level) * 0.08);
  const yTop = emitCurtainRingStack(
    f,
    () => rectRing(bu0, bv0, bu1, bv1),
    0.048,
    hallH,
    Math.max(3, Math.round(hallH / 0.11)),
    glulam,
    boarded ? rgb('#27323d') : glass,
    COOL_LIT,
    on,
    seed,
    glulam,
    true
  );

  // Exposed exterior glulam portal ribs along +v and -v (offset proud by 0.014 -> zero z-fighting!)
  const ribN = Math.max(4, Math.round((bu1 - bu0) / 0.18) + 1);
  for (let i = 0; i < ribN; i++) {
    const ru = bu0 + (i / (ribN - 1)) * (bu1 - bu0);
    f.box(s, ru, 0.048, bv1 + 0.014, 0.018, yTop - 0.044, 0.020, glulam);
    f.box(s, ru, 0.048, bv0 - 0.014, 0.018, yTop - 0.044, 0.020, glulam);
  }

  // Sweeping sloped sedum green roof with bright spruce/white edge coping + glowing clerestory strip
  const midV = (bv0 + bv1) * 0.5;
  // Back wing slopes up toward -v; front wing slopes up toward +v (butterfly V-valley with central clerestory!)
  const rise = 0.095;
  emitFramedSlopedGreenRoof(f, bu0 - 0.012, bv0 - 0.010, bu1 + 0.012, midV - 0.024, yTop + 0.004, yTop + 0.004 + rise, false, white, sedum, glulam);
  emitFramedSlopedGreenRoof(f, bu0 - 0.012, midV + 0.024, bu1 + 0.012, bv1 + 0.010, yTop + 0.004, yTop + 0.004 + rise * 0.78, true, white, wc(SEDUM_BRIGHT), glulam);

  // Central illuminated clerestory skylight monitor running along the roof spine
  const clW = (bu1 - bu0) * 0.78;
  const cu0 = (bu0 + bu1) * 0.5 - clW * 0.5;
  const cu1 = cu0 + clW;
  f.rbox(
    f.b.g,
    cu0,
    midV - 0.020,
    cu1,
    midV + 0.020,
    yTop + 0.006,
    0.046,
    dayGlassTint(boarded ? rgb('#27323d') : glass, COOL_LIT, on, 0.14),
    { e: on ? 0.155 : 0 }
  );
  f.rbox(s, cu0 - 0.008, midV - 0.026, cu1 + 0.008, midV + 0.026, yTop + 0.054, 0.010, spruceHi, { top: spruceHi });
  nordicYard(lot);
}

// ================================================================== D3 REAL NORDIC SKYSCRAPERS (10 BUILDERS)

/**
 * 11. Bohrs Tårn (Carlsberg Byen, Copenhagen, 100 m):
 * Warm golden-bronze anodized aluminum gridded residential tower with crisp vertical fins rising
 * above a stepped historic Danish red-brick & glass podium!
 */
export function buildNordicBohrsTarn(lot: Lot): void {
  const { f, hu, hv } = lot;
  const m = lotMetrics(lot);
  const { heightScale, boarded, on, wc, seed } = m;
  const s = f.b.s;
  const met = f.b.m;

  const brick = wc(OSLO_RED_BRICK);
  const stone = wc(CREAM_STONE);
  const bronze = wc(BOHRS_BRONZE);
  const glass = wc(BOHRS_GLASS);

  safePad(f, hu, hv, wc(P.paving));
  nordicPlaza(lot.f, lot.hu, lot.hv);

  const maxU = hu - 0.036;
  const maxV = hv - 0.036;

  // 1. Stepped Carlsberg Byen Danish red-brick & glass podium
  const podH = Math.max(0.18, 0.17 * heightScale);
  const yPod = emitCurtainRingStack(
    f,
    () => rectRing(-maxU, -maxV, maxU, maxV),
    0.012,
    podH,
    Math.max(2, Math.round(podH / 0.10)),
    brick,
    boarded ? rgb('#252f38') : glass,
    WARM_LIT,
    on,
    seed,
    stone,
    false
  );
  // Crisp stone podium coping & framed green terrace strip along front podium roof
  emitRoofFrame(f, s, -maxU, -maxV, maxU, maxV, yPod + 0.002, 0.020, 0.018, stone);

  // 2. Iconic golden-bronze anodized aluminum gridded tower rising asymmetrically from podium
  const tw = maxU * 0.64;
  const td = maxV * 0.60;
  const tCu = -maxU * 0.10;
  const tCv = -maxV * 0.08;
  const shaftH = Math.max(1.05, 1.24 * heightScale);
  const yTower = emitCurtainRingStack(
    f,
    () => rectRing(tCu - tw, tCv - td, tCu + tw, tCv + td),
    yPod + 0.006,
    shaftH,
    Math.max(10, Math.round(11 * heightScale)),
    bronze,
    boarded ? rgb('#252f38') : glass,
    WARM_LIT,
    on,
    seed + 19,
    bronze,
    false
  );

  // Signature Bohrs Tårn vertical golden-bronze exterior aluminum fins (near-only) + horizontal belt ledges
  detail(f, () => {
    const finCount = 4;
    for (let i = 0; i <= finCount; i++) {
      const fu = tCu - tw + (i / finCount) * (tw * 2);
      f.box(met, fu, yPod + 0.010, tCv + td + 0.009, 0.012, yTower - yPod - 0.014, 0.010, bronze);
      f.box(met, fu, yPod + 0.010, tCv - td - 0.009, 0.012, yTower - yPod - 0.014, 0.010, bronze);
    }
  });
  for (let k = 1; k <= 3; k++) {
    const ly = yPod + 0.006 + (shaftH * k) / 4;
    f.rbox(met, tCu - tw - 0.012, tCv - td - 0.012, tCu + tw + 0.012, tCv + td + 0.012, ly, 0.012, shade(bronze, 1.08));
  }

  // 3. Recessed bronze-framed penthouse crown & rooftop beacon (far LOD!)
  const pw = tw * 0.72;
  const pd = td * 0.72;
  const pentH = Math.max(0.085, 0.095 * heightScale);
  const yPent = emitCurtainRingStack(
    f,
    () => rectRing(tCu - pw, tCv - pd, tCu + pw, tCv + pd),
    yTower + 0.004,
    pentH,
    2,
    shade(bronze, 1.08),
    boarded ? rgb('#252f38') : glass,
    WARM_LIT,
    on,
    seed + 37,
    bronze,
    false
  );
  emitSpireBeacon(f, tCu, tCv, yPent + 0.004, 0.009, 0.022, on, RED_BEACON);
}

/**
 * 12. Kineum (Gothenburg, 27 stories, 110 m):
 * Iconic crisp white-steel crisscrossing diamond-grid (diagrid) exoskeleton wrapping cool
 * silver-blue glass facades over a sculpted waterfront podium!
 */
export function buildNordicKineum(lot: Lot): void {
  const { f, hu, hv } = lot;
  const m = lotMetrics(lot);
  const { heightScale, boarded, on, wc, seed } = m;
  const met = f.b.m;

  const steel = wc(KINEUM_STEEL);
  const glass = wc(KINEUM_GLASS);

  safePad(f, hu, hv, wc(P.concrete[2]));
  nordicPlaza(lot.f, lot.hu, lot.hv);

  const maxU = hu - 0.040;
  const maxV = hv - 0.040;
  const hw = maxU * 0.72;
  const hd = maxV * 0.62;

  // 1. Wide modern glazed podium
  const podH = Math.max(0.14, 0.14 * heightScale);
  const yPod = emitCurtainRingStack(
    f,
    () => rectRing(-maxU, -maxV, maxU, maxV),
    0.012,
    podH,
    2,
    steel,
    boarded ? rgb('#26323e') : shade(glass, 0.92),
    COOL_LIT,
    on,
    seed,
    steel,
    true
  );

  // 2. Main Kineum cool silver-blue glass tower prism
  const shaftH = Math.max(1.12, 1.32 * heightScale);
  const yTop = emitCurtainRingStack(
    f,
    () => rectRing(-hw, -hd, hw, hd),
    yPod + 0.004,
    shaftH,
    Math.max(10, Math.round(11 * heightScale)),
    steel,
    boarded ? rgb('#26323e') : glass,
    COOL_LIT,
    on,
    seed + 17,
    steel,
    true
  );

  // 3. Unmistakable Kineum white-steel crisscrossing diamond diagrid exoskeleton (near-only to prevent far shimmer)
  detail(f, () => {
    const diagTiers = 5;
    const tierH = (yTop - (yPod + 0.008)) / diagTiers;
    const ou = hw + 0.012;
    const ov = hd + 0.012;
    const colsU = 2;
    const colsV = 2;
    const strutR = 0.0075;

    for (let t = 0; t < diagTiers; t++) {
      const ya = yPod + 0.008 + t * tierH;
      const yb = ya + tierH;
      // Front (+v) and Back (-v) X-braces
      for (const vSide of [ov, -ov]) {
        for (let c = 0; c < colsU; c++) {
          const ua = -hw + (c / colsU) * (hw * 2);
          const ub = -hw + ((c + 1) / colsU) * (hw * 2);
          emitStrut(f, met, [ua, ya, vSide], [ub, yb, vSide], strutR, steel);
          emitStrut(f, met, [ub, ya, vSide], [ua, yb, vSide], strutR, steel);
        }
      }
      // Right (+u) and Left (-u) X-braces
      for (const uSide of [ou, -ou]) {
        for (let c = 0; c < colsV; c++) {
          const va = -hd + (c / colsV) * (hd * 2);
          const vb = -hd + ((c + 1) / colsV) * (hd * 2);
          emitStrut(f, met, [uSide, ya, va], [uSide, yb, vb], strutR, steel);
          emitStrut(f, met, [uSide, ya, vb], [uSide, yb, va], strutR, steel);
        }
      }
    }
  });

  // 4. Crisp luminous white-framed rooftop sky-terrace crown (capped with opaque steel lid) & beacon (far LOD!)
  const crownH = 0.068;
  emitRoofFrame(f, met, -hw - 0.008, -hd - 0.008, hw + 0.008, hd + 0.008, yTop + 0.002, crownH, 0.018, steel);
  f.rbox(
    f.b.g,
    -hw * 0.72,
    -hd * 0.72,
    hw * 0.72,
    hd * 0.72,
    yTop + 0.004,
    crownH - 0.010,
    dayGlassTint(boarded ? rgb('#26323e') : glass, COOL_LIT, on, 0.14),
    { e: on ? 0.160 : 0 }
  );
  // Thin opaque silver-steel roof slab above the glazed rooftop lantern (+0.002 clearance -> flat roof never glows!)
  f.rbox(met, -hw * 0.76, -hd * 0.76, hw * 0.76, hd * 0.76, yTop + crownH - 0.004, 0.010, steel, { top: shade(steel, 0.96) });
  emitSpireBeacon(f, 0, 0, yTop + crownH + 0.008, 0.009, 0.022, on, RED_BEACON);
}

/**
 * 13. Gothia Towers (Gothenburg, 29 stories, 100 m):
 * Dramatic stepped triple-tier reflective silver-blue glass hotel skyscraper with crisp
 * champagne-silver aluminum horizontal spandrels and an illuminated sky-bar crown!
 */
export function buildNordicGothiaEastTower(lot: Lot): void {
  const { f, hu, hv } = lot;
  const m = lotMetrics(lot);
  const { heightScale, boarded, on, wc, seed } = m;
  const met = f.b.m;

  const glass = wc(GOTHIA_GLASS);
  const silver = wc(GOTHIA_SILVER);

  safePad(f, hu, hv, wc(P.concrete[1]));
  nordicPlaza(lot.f, lot.hu, lot.hv);

  const maxU = hu - 0.036;
  const maxV = hv - 0.036;

  // Stepped triple-tier overlapping reflective silver-blue hotel volumes (disjoint footprints -> zero z-fighting!)
  const totalU = maxU * 2;
  const uSplit1 = -maxU + totalU * 0.36;
  const uSplit2 = -maxU + totalU * 0.70;

  // Tier 1 (Left wing — mid height, warm hotel glow)
  const h1 = Math.max(0.82, 0.96 * heightScale);
  const y1 = emitCurtainRingStack(
    f,
    () => rectRing(-maxU, -maxV * 0.68, uSplit1 - 0.006, maxV * 0.68),
    0.012,
    h1,
    Math.max(8, Math.round(9 * heightScale)),
    silver,
    boarded ? rgb('#283642') : shade(glass, 0.95),
    WARM_LIT,
    on,
    seed,
    silver,
    false
  );
  emitRoofFrame(f, met, -maxU, -maxV * 0.68, uSplit1 - 0.006, maxV * 0.68, y1 + 0.002, 0.024, 0.014, silver);

  // Tier 2 (Center flagship tower — tallest, warm hotel glow)
  const h2 = Math.max(1.26, 1.48 * heightScale);
  const y2 = emitCurtainRingStack(
    f,
    () => rectRing(uSplit1 + 0.006, -maxV * 0.78, uSplit2 - 0.006, maxV * 0.78),
    0.012,
    h2,
    Math.max(11, Math.round(13 * heightScale)),
    silver,
    boarded ? rgb('#283642') : glass,
    WARM_LIT,
    on,
    seed + 23,
    silver,
    false
  );

  // Tier 3 (Right stepped hotel wing — dramatic secondary crown, warm hotel glow)
  const h3 = Math.max(1.04, 1.22 * heightScale);
  const y3 = emitCurtainRingStack(
    f,
    () => rectRing(uSplit2 + 0.006, -maxV * 0.62, maxU, maxV * 0.62),
    0.012,
    h3,
    Math.max(9, Math.round(10 * heightScale)),
    silver,
    boarded ? rgb('#283642') : shade(glass, 1.05),
    WARM_LIT,
    on,
    seed + 47,
    silver,
    false
  );
  emitRoofFrame(f, met, uSplit2 + 0.006, -maxV * 0.62, maxU, maxV * 0.62, y3 + 0.002, 0.024, 0.014, silver);

  // Illuminated Heaven 23 sky-bar glass crown atop the tallest central tier (far LOD!)
  const cu = (uSplit1 + uSplit2) * 0.5;
  const cw = (uSplit2 - uSplit1 - 0.024) * 0.44;
  const cd = maxV * 0.64;
  f.rbox(
    f.b.g,
    cu - cw,
    -cd,
    cu + cw,
    cd,
    y2 + 0.004,
    0.068,
    dayGlassTint(boarded ? rgb('#283642') : shade(glass, 1.1), WARM_LIT, on, 0.14),
    { e: on ? 0.162 : 0 }
  );
  f.rbox(met, cu - cw - 0.012, -cd - 0.012, cu + cw + 0.012, cd + 0.012, y2 + 0.074, 0.018, silver, { top: shade(silver, 1.05) });
  // Twin slim spire masts & beacon
  const mastH = Math.max(0.16, 0.20 * heightScale);
  f.cyl(met, cu, y2 + 0.094, -cd * 0.32, 0.010, mastH, silver, 6, 0.004);
  f.cyl(met, cu, y2 + 0.094, cd * 0.32, 0.008, mastH * 0.72, silver, 6, 0.004);
  emitSpireBeacon(f, cu, -cd * 0.32, y2 + 0.094 + mastH + 0.002, 0.009, 0.022, on, RED_BEACON);
}

/**
 * 14. Sthlm 01 (Hammarby Sjöstad, Stockholm, 27 stories, 102 m):
 * Unmistakable 3-winged triangular star-plan shimmering silver-teal glass skyscraper with crisp
 * pale-aluminum tapered wingtip fins and glowing triangular summit sky-bar crown!
 */
export function buildNordicStockholmOne(lot: Lot): void {
  const { f, hu, hv } = lot;
  const m = lotMetrics(lot);
  const { heightScale, boarded, on, wc, seed } = m;
  const met = f.b.m;

  const glass = wc(STHLM_GLASS);
  const finCol = wc(STHLM_FIN);
  const stone = wc(GRANITE_MID);

  safePad(f, hu, hv, wc(P.concrete[2]));
  nordicPlaza(lot.f, lot.hu, lot.hv);

  const rMax = Math.min(hu, hv) - 0.042;
  const rot = -Math.PI * 0.5;

  // 1. Sculpted hexagonal stone podium base
  const podH = Math.max(0.12, 0.12 * heightScale);
  const podRing = regularRing(6, rMax * 0.88, rMax * 0.88, rot, 0, 0);
  emitLoft(f, f.b.s, podRing, podRing, 0.012, 0.012 + podH, stone, finCol, 0, true);

  // 2. Signature 3-winged triangular star-plan glass shaft tapering gently toward the top!
  const shaftH = Math.max(1.22, 1.44 * heightScale);
  const yShaft = emitCurtainRingStack(
    f,
    (t) => triStarRing(rMax * (0.94 - t * 0.14), rMax * (0.44 - t * 0.06), rot, 0, 0),
    0.012 + podH + 0.004,
    shaftH,
    Math.max(11, Math.round(13 * heightScale)),
    finCol,
    boarded ? rgb('#25353c') : glass,
    COOL_LIT,
    on,
    seed,
    finCol,
    true
  );

  // 3. Three dramatic exterior pale-aluminum vertical spine fins accentuating the 3 star tips!
  for (let i = 0; i < 3; i++) {
    const aTip = rot - (i / 3) * Math.PI * 2;
    const r0 = rMax * 0.96;
    const r1 = rMax * 0.82;
    emitStrut(
      f,
      met,
      [Math.cos(aTip) * r0, 0.012 + podH + 0.008, Math.sin(aTip) * r0],
      [Math.cos(aTip) * r1, yShaft + 0.06, Math.sin(aTip) * r1],
      0.011,
      finCol
    );
  }

  // 4. Triangular sky-restaurant glass lantern crown & spire beacon (far LOD!)
  const crownBase = regularRing(3, rMax * 0.42, rMax * 0.42, rot, 0, 0);
  const crownTop = regularRing(3, rMax * 0.34, rMax * 0.34, rot, 0, 0);
  const crownH = Math.max(0.085, 0.095 * heightScale);
  emitLoft(
    f,
    f.b.g,
    crownBase,
    crownTop,
    yShaft + 0.004,
    yShaft + 0.004 + crownH,
    dayGlassTint(boarded ? rgb('#25353c') : shade(glass, 1.12), WARM_LIT, on, 0.14),
    finCol,
    on ? 0.162 : 0,
    true
  );
  const yCrownTop = yShaft + 0.004 + crownH;
  emitSpireBeacon(f, 0, 0, yCrownTop + 0.004, 0.010, 0.024, on, RED_BEACON);
}

/**
 * 15. Lilla Bommen ("Läppstiftet" / The Lipstick, Gothenburg, 22 stories, 86 m):
 * Unmistakable red-and-white horizontally striped chamfered tower tapering dramatically in its
 * upper third to a crisp white beveled viewing crown and red-and-white observation mast!
 */
export function buildNordicLillaBommen(lot: Lot): void {
  const { f, hu, hv } = lot;
  const m = lotMetrics(lot);
  const { heightScale, boarded, on, wc, seed } = m;
  const s = f.b.s;
  const met = f.b.m;

  const lipRed = wc(LIPSTICK_RED);
  const lipWhite = wc(LIPSTICK_WHITE);
  const glass = wc(LIPSTICK_GLASS);

  safePad(f, hu, hv, wc(P.paving));
  nordicPlaza(lot.f, lot.hu, lot.hv);

  const maxU = hu - 0.038;
  const maxV = hv - 0.038;
  const hw = maxU * 0.72;
  const hd = maxV * 0.68;
  const ch = Math.min(hw, hd) * 0.30;

  // 1. Red-and-white base podium
  const podH = Math.max(0.14, 0.14 * heightScale);
  const podRing = chamferRing(maxU * 0.90, maxV * 0.86, ch, 0, 0);
  emitLoft(f, s, podRing, podRing, 0.012, 0.012 + podH, lipRed, lipWhite, 0, true);

  // 2. Main red-and-white horizontally striped chamfered tower shaft
  const shaftH = Math.max(0.84, 0.98 * heightScale);
  const yShaft = emitCurtainRingStack(
    f,
    (t) => chamferRing(hw * (1 - t * 0.06), hd * (1 - t * 0.06), ch, 0, 0),
    0.012 + podH + 0.004,
    shaftH,
    Math.max(8, Math.round(9 * heightScale)),
    lipRed,
    boarded ? rgb('#27323c') : glass,
    COOL_LIT,
    on,
    seed,
    lipWhite,
    true
  );

  // Iconic crisp white horizontal exterior stripe bands alternating up the red tower!
  const stripes = 6;
  for (let i = 0; i < stripes; i++) {
    const t = (i + 0.5) / stripes;
    const sy = 0.012 + podH + 0.004 + t * shaftH;
    const scale = 1 - t * 0.06;
    const sr = chamferRing(hw * scale + 0.011, hd * scale + 0.011, ch, 0, 0);
    emitLoft(f, s, sr, sr, sy, sy + 0.022, i % 2 === 0 ? lipWhite : lipRed, lipWhite, 0, false);
  }

  // 3. Signature tapered crisp white "Lipstick" upper viewing crown (far LOD!)
  const upperH = Math.max(0.28, 0.34 * heightScale);
  const yUpper = emitCurtainRingStack(
    f,
    (t) => chamferRing(hw * (0.90 - t * 0.36), hd * (0.90 - t * 0.36), ch * (1 - t * 0.35), 0, 0),
    yShaft + 0.004,
    upperH,
    3,
    lipWhite,
    boarded ? rgb('#27323c') : shade(glass, 1.12),
    WARM_LIT,
    on,
    seed + 31,
    lipWhite,
    true
  );

  // Sloped lipstick-bevel white summit crown cap + Gothenburg red-and-white mast
  const tipW = hw * 0.52;
  const tipD = hd * 0.52;
  emitShedRoof(f, s, -tipW, -tipD, tipW, tipD, yUpper + 0.002, yUpper + 0.105, false, lipWhite, lipWhite);
  const mastBase = yUpper + 0.108;
  const mastH = Math.max(0.18, 0.22 * heightScale);
  f.cyl(met, 0, mastBase, -tipD * 0.35, 0.014, mastH * 0.55, lipRed, 6, 0.010);
  f.cyl(met, 0, mastBase + mastH * 0.55 + 0.002, -tipD * 0.35, 0.010, mastH * 0.45, lipWhite, 6, 0.004);
  emitSpireBeacon(f, 0, -tipD * 0.35, mastBase + mastH + 0.004, 0.010, 0.022, on, RED_BEACON);
}

/**
 * 16. Loisto Tower (Kalasatama, Helsinki, 32 stories, 124 m):
 * Crisp bright-white horizontal balcony-band Finnish residential skyscraper with recessed glass
 * corner wintergardens and glowing top-floor Nordic sky-sauna crown!
 */
export function buildNordicLoisto(lot: Lot): void {
  const { f, hu, hv } = lot;
  const m = lotMetrics(lot);
  const { heightScale, boarded, on, wc, seed } = m;
  const s = f.b.s;

  const white = wc(LOISTO_WHITE);
  const glass = wc(LOISTO_GLASS);
  const granite = wc(GRANITE_MID);

  safePad(f, hu, hv, wc(P.concrete[2]));
  nordicPlaza(lot.f, lot.hu, lot.hv);

  const maxU = hu - 0.038;
  const maxV = hv - 0.038;
  const hw = maxU * 0.68;
  const hd = maxV * 0.66;

  // 1. Clean Kalasatama stone-and-glass urban base
  const podH = Math.max(0.13, 0.13 * heightScale);
  const yPod = emitCurtainRingStack(
    f,
    () => rectRing(-maxU * 0.94, -maxV * 0.90, maxU * 0.94, maxV * 0.90),
    0.012,
    podH,
    2,
    granite,
    boarded ? rgb('#27323c') : glass,
    WARM_LIT,
    on,
    seed,
    white,
    false
  );

  // 2. Tall sleek Loisto residential shaft (`office: false`)
  const shaftH = Math.max(1.24, 1.46 * heightScale);
  const yTop = emitCurtainRingStack(
    f,
    () => rectRing(-hw, -hd, hw, hd),
    yPod + 0.004,
    shaftH,
    Math.max(12, Math.round(13 * heightScale)),
    white,
    boarded ? rgb('#27323c') : glass,
    WARM_LIT,
    on,
    seed + 23,
    white,
    false
  );

  // 3. Signature Loisto continuous crisp white cantilevered balcony slab ribbons every 2 floors!
  const slabN = Math.max(6, Math.round(7 * heightScale));
  const bw = hw + 0.022;
  const bd = hd + 0.022;
  for (let i = 1; i <= slabN; i++) {
    const sy = yPod + 0.008 + (shaftH * i) / (slabN + 0.4);
    f.rbox(s, -bw, -bd, bw, bd, sy, 0.014, white, { top: shade(white, 1.04) });
    // Corner recessed wintergarden glass guardrails between balcony bands (near-only detail)
    if (i < slabN) {
      const gh = Math.min(0.032, (shaftH / (slabN + 0.4)) * 0.28);
      detail(f, () => {
        f.rbox(
          f.b.g,
          bw - 0.010,
          bd - 0.09,
          bw - 0.003,
          bd - 0.004,
          sy + 0.016,
          gh,
          dayGlassTint(boarded ? rgb('#27323c') : glass, WARM_LIT, on, 0.14),
          { e: 0 }
        );
        f.rbox(
          f.b.g,
          -bw + 0.003,
          bd - 0.09,
          -bw + 0.010,
          bd - 0.004,
          sy + 0.016,
          gh,
          dayGlassTint(boarded ? rgb('#27323c') : glass, WARM_LIT, on, 0.14),
          { e: 0 }
        );
      });
    }
  }

  // 4. Illuminated Kalasatama sky-sauna pavilion & framed sedum roof pocket (far LOD!)
  emitRoofFrame(f, s, -hw - 0.008, -hd - 0.008, hw + 0.008, hd + 0.008, yTop + 0.002, 0.028, 0.018, white);
  const pavH = Math.max(0.085, 0.095 * heightScale);
  f.rbox(
    f.b.g,
    -hw * 0.56,
    -hd * 0.56,
    hw * 0.56,
    hd * 0.56,
    yTop + 0.006,
    pavH,
    dayGlassTint(boarded ? rgb('#27323c') : glass, WARM_LIT, on, 0.14),
    { e: on ? 0.58 : 0 }
  );
  f.rbox(s, -hw * 0.66, -hd * 0.66, hw * 0.66, hd * 0.66, yTop + 0.008 + pavH, 0.016, white, { top: shade(white, 1.04) });
  emitSpireBeacon(f, 0, 0, yTop + 0.026 + pavH, 0.009, 0.022, on, RED_BEACON);
}

/**
 * 17. Lumo One (Kalasatama, Helsinki, 31 stories, 120 m):
 * Warm terracotta-clad vertical-ribbed Finnish residential tower rising into a bright pale-stone
 * stepped top crown with a crisp white-framed sky terrace!
 */
export function buildNordicLumoOne(lot: Lot): void {
  const { f, hu, hv } = lot;
  const m = lotMetrics(lot);
  const { heightScale, boarded, on, wc, seed } = m;
  const s = f.b.s;

  const terra = wc(LUMO_TERRA);
  const glass = wc(LUMO_GLASS);
  const white = wc(CPH_WHITE);
  const sedum = wc(SEDUM_LUSH);

  safePad(f, hu, hv, wc(P.paving));
  nordicPlaza(lot.f, lot.hu, lot.hv);

  const maxU = hu - 0.038;
  const maxV = hv - 0.038;
  const hw = maxU * 0.66;
  const hd = maxV * 0.62;

  // 1. Warm terracotta base podium
  const podH = Math.max(0.14, 0.14 * heightScale);
  const yPod = emitCurtainRingStack(
    f,
    () => rectRing(-maxU * 0.92, -maxV * 0.88, maxU * 0.92, maxV * 0.88),
    0.012,
    podH,
    2,
    shade(terra, 0.92),
    boarded ? rgb('#27323c') : glass,
    WARM_LIT,
    on,
    seed,
    white,
    false
  );

  // 2. Main warm-terracotta slender residential tower
  const shaftH = Math.max(1.16, 1.38 * heightScale);
  const yShaft = emitCurtainRingStack(
    f,
    () => rectRing(-hw, -hd, hw, hd),
    yPod + 0.004,
    shaftH,
    Math.max(11, Math.round(12 * heightScale)),
    terra,
    boarded ? rgb('#27323c') : glass,
    WARM_LIT,
    on,
    seed + 29,
    white,
    false
  );

  // Signature Lumo One vertical terracotta ceramic fins around all 4 facades (near-only to prevent far shimmer)
  detail(f, () => {
    const ribN = 5;
    for (let i = 0; i < ribN; i++) {
      const ru = -hw + ((i + 0.5) / ribN) * (hw * 2);
      f.box(s, ru, yPod + 0.008, hd + 0.009, 0.013, yShaft - yPod - 0.012, 0.010, shade(terra, 1.06));
      f.box(s, ru, yPod + 0.008, -hd - 0.009, 0.013, yShaft - yPod - 0.012, 0.010, shade(terra, 1.06));
    }
    const sideRibs = 4;
    for (let i = 0; i < sideRibs; i++) {
      const rv = -hd + ((i + 0.5) / sideRibs) * (hd * 2);
      f.box(s, hw + 0.009, yPod + 0.008, rv, 0.010, yShaft - yPod - 0.012, 0.013, shade(terra, 1.04));
      f.box(s, -hw - 0.009, yPod + 0.008, rv, 0.010, yShaft - yPod - 0.012, 0.013, shade(terra, 1.04));
    }
  });

  // 3. Bright pale-stone stepped top crown & framed sky-garden pocket (far LOD!)
  const crownH = Math.max(0.20, 0.24 * heightScale);
  const yCrown = emitCurtainRingStack(
    f,
    () => rectRing(-hw * 0.88, -hd * 0.82, hw * 0.42, hd * 0.82),
    yShaft + 0.004,
    crownH,
    2,
    white,
    boarded ? rgb('#27323c') : glass,
    WARM_LIT,
    on,
    seed + 53,
    white,
    false
  );
  // Crisp white-framed sedum sky-terrace on the exposed right setback shoulder
  if (hw - hw * 0.42 > 0.08) {
    emitFramedGreenRoof(f, hw * 0.46, -hd * 0.78, hw - 0.01, hd * 0.78, yShaft + 0.004, white, sedum, seed + 61, 0.022, 0.014);
  }
  emitRoofFrame(f, s, -hw * 0.88, -hd * 0.82, hw * 0.42, hd * 0.82, yCrown + 0.002, 0.024, 0.016, white);
  emitSpireBeacon(f, -hw * 0.23, 0, yCrown + 0.028, 0.009, 0.022, on, RED_BEACON);
}

/**
 * 18. Domus Vista (Frederiksberg, Copenhagen, 30 stories, 102 m):
 * Clean Nordic modernist light-concrete & blue-grey glass slab skyscraper (wide along u, slender along v)
 * with rhythmic bright-white horizontal balcony ribbons and a setback rooftop penthouse!
 */
export function buildNordicDomusVista(lot: Lot): void {
  const { f, hu, hv } = lot;
  const m = lotMetrics(lot);
  const { heightScale, boarded, on, wc, seed } = m;
  const s = f.b.s;

  const conc = wc(DOMUS_CONCRETE);
  const white = wc(STAVANGER_WHITE);
  const glass = wc(DOMUS_GLASS);

  safePad(f, hu, hv, wc(P.concrete[1]));
  nordicPlaza(lot.f, lot.hu, lot.hv);

  const maxU = hu - 0.036;
  const maxV = hv - 0.036;
  const hw = maxU * 0.90;
  const hd = maxV * 0.42;

  // 1. Recessed glazed modernist ground arcade & columns
  const arcH = Math.max(0.11, 0.11 * heightScale);
  f.rbox(
    f.b.g,
    -hw * 0.90,
    -hd * 0.76,
    hw * 0.90,
    hd * 0.76,
    0.012,
    arcH,
    dayGlassTint(boarded ? rgb('#26323c') : glass, WARM_LIT, on, 0.14),
    { e: on ? 0.158 : 0 }
  );
  const colN = 5;
  for (let i = 0; i < colN; i++) {
    const cu = -hw * 0.92 + (i / (colN - 1)) * (hw * 1.84);
    f.box(s, cu, 0.012, hd * 0.92, 0.024, arcH + 0.004, 0.024, conc);
    f.box(s, cu, 0.012, -hd * 0.92, 0.024, arcH + 0.004, 0.024, conc);
  }
  f.rbox(s, -hw - 0.012, -hd - 0.012, hw + 0.012, hd + 0.012, 0.012 + arcH + 0.004, 0.020, conc, { top: white });

  // 2. Clean modernist light-concrete & glass slab tower (`office: false`)
  const yStart = 0.012 + arcH + 0.026;
  const shaftH = Math.max(1.06, 1.24 * heightScale);
  const yTop = emitCurtainRingStack(
    f,
    () => rectRing(-hw, -hd, hw, hd),
    yStart,
    shaftH,
    Math.max(10, Math.round(12 * heightScale)),
    conc,
    boarded ? rgb('#26323c') : glass,
    WARM_LIT,
    on,
    seed,
    conc,
    false
  );

  // Rhythmic horizontal white balcony bands along the broad front & back slab faces
  const bandN = Math.max(6, Math.round(7 * heightScale));
  for (let i = 1; i <= bandN; i++) {
    const by = yStart + (shaftH * i) / (bandN + 0.5);
    f.rbox(s, -hw * 0.88, hd + 0.006, hw * 0.88, hd + 0.024, by, 0.013, white);
    f.rbox(s, -hw * 0.88, -hd - 0.024, hw * 0.88, -hd - 0.006, by, 0.013, white);
  }
  // Solid modernist concrete shear end-walls framing the slab ends
  f.rbox(s, -hw - 0.012, -hd - 0.004, -hw - 0.004, hd + 0.004, yStart + 0.004, yTop - yStart - 0.008, shade(conc, 0.96));
  f.rbox(s, hw + 0.004, -hd - 0.004, hw + 0.012, hd + 0.004, yStart + 0.004, yTop - yStart - 0.008, shade(conc, 0.96));

  // 3. Crisp setback modernist rooftop penthouse & mechanical drum (far LOD!)
  emitRoofFrame(f, s, -hw, -hd, hw, hd, yTop + 0.002, 0.022, 0.016, white);
  const pH = Math.max(0.088, 0.10 * heightScale);
  const yPent = emitCurtainRingStack(
    f,
    () => rectRing(-hw * 0.58, -hd * 0.68, hw * 0.58, hd * 0.68),
    yTop + 0.004,
    pH,
    2,
    white,
    boarded ? rgb('#26323c') : glass,
    WARM_LIT,
    on,
    seed + 31,
    white,
    false
  );
  f.cyl(s, hw * 0.32, yPent + 0.002, 0, Math.min(0.045, hd * 0.35), 0.036, conc, 8);
  emitSpireBeacon(f, -hw * 0.25, 0, yPent + 0.004, 0.009, 0.022, on, RED_BEACON);
}

/**
 * 19. Hotel Torni Tampere (Tampere, Finland, 25 stories, 88 m):
 * Sleek lifted-charcoal (`#505865`) & warm-copper-accent faceted glass prism rocketing above a
 * historic Finnish red-brick locomotive depot base, crowned by the glowing Moro Sky Bar!
 */
export function buildNordicHotelTorniTampere(lot: Lot): void {
  const { f, hu, hv } = lot;
  const m = lotMetrics(lot);
  const { heightScale, boarded, on, lit, wc, seed } = m;
  const s = f.b.s;
  const met = f.b.m;

  const brick = wc(OSLO_RED_BRICK);
  const stone = wc(CREAM_STONE);
  const charcoal = wc(TORNI_CHARCOAL);
  const copper = wc(TORNI_COPPER);
  const glass = wc(TORNI_GLASS);

  safePad(f, hu, hv, wc(P.paving));
  nordicPlaza(lot.f, lot.hu, lot.hv);

  const maxU = hu - 0.056;
  const maxV = hv - 0.056;

  // 1. Historic red-brick railway depot wing along front/right base
  const depotH = Math.max(0.18, 0.18 * heightScale);
  const yDepot = windowedBlock(
    f,
    -maxU,
    -maxV,
    maxU,
    maxV,
    0.012,
    Math.max(2, Math.round(depotH / FLOOR_H)),
    {
      wall: brick,
      trim: stone,
      roof: charcoal,
      lit,
      boarded,
      parapet: false,
      cornice: true,
      corniceOut: 0.018,
      clutter: false,
      entrance: true,
    },
    seed
  );
  emitRoofFrame(f, s, -maxU, -maxV, maxU, maxV, yDepot + 0.002, 0.020, 0.016, stone);

  // 2. Sleek lifted-charcoal & warm-copper faceted glass tower prism rising from the brick depot!
  const hw = maxU * 0.62;
  const hd = maxV * 0.56;
  const ch = Math.min(hw, hd) * 0.24;
  const shaftH = Math.max(1.02, 1.20 * heightScale);
  const yTop = emitCurtainRingStack(
    f,
    () => chamferRing(hw, hd, ch, 0, -maxV * 0.08),
    yDepot + 0.006,
    shaftH,
    Math.max(10, Math.round(11 * heightScale)),
    charcoal,
    boarded ? rgb('#27303a') : glass,
    WARM_LIT,
    on,
    seed + 29,
    charcoal,
    false
  );

  // Signature warm copper accent vertical corner ribs (near-only) & sky-collar rim (offset proud by 0.010)
  detail(f, () => {
    const ribCorners: [number, number][] = [
      [-hw - 0.009, -maxV * 0.08 + hd * 0.52],
      [hw + 0.009, -maxV * 0.08 + hd * 0.52],
      [-hw - 0.009, -maxV * 0.08 - hd * 0.52],
      [hw + 0.009, -maxV * 0.08 - hd * 0.52],
    ];
    for (const [ru, rv] of ribCorners) {
      f.box(met, ru, yDepot + 0.010, rv, 0.014, yTop - yDepot - 0.014, 0.014, copper);
    }
  });
  const collarRing = chamferRing(hw + 0.014, hd + 0.014, ch, 0, -maxV * 0.08);
  emitLoft(f, met, collarRing, collarRing, yTop - 0.018, yTop + 0.004, copper, copper, 0, false);

  // 3. Illuminated copper-rimmed Moro Sky Bar glass pavilion crown & spire beacon (far LOD!)
  const barRing = chamferRing(hw * 0.78, hd * 0.78, ch * 0.8, 0, -maxV * 0.08);
  const barH = Math.max(0.085, 0.095 * heightScale);
  emitLoft(
    f,
    f.b.g,
    barRing,
    barRing,
    yTop + 0.006,
    yTop + 0.006 + barH,
    dayGlassTint(boarded ? rgb('#27303a') : shade(glass, 1.12), AMBER_LIT, on, 0.14),
    copper,
    on ? 0.162 : 0,
    true
  );
  const capRing = chamferRing(hw * 0.88, hd * 0.88, ch * 0.85, 0, -maxV * 0.08);
  emitLoft(f, met, capRing, capRing, yTop + 0.008 + barH, yTop + 0.026 + barH, copper, charcoal, 0, true);
  emitSpireBeacon(f, 0, -maxV * 0.08, yTop + 0.028 + barH, 0.009, 0.022, on, RED_BEACON);
}

/**
 * 20. Barcode Pixel Brick Tower (Oslo Bjørvika DNB / KLP inspired):
 * Unmistakable stepped pixelated Scandinavian cantilevered red-brick & cool-fjord-glass skyscraper
 * with crisp bright-white-framed sedum green roof pockets tucked into every terraced setback!
 */
export function buildNordicOsloKLP(lot: Lot): void {
  const { f, hu, hv } = lot;
  const m = lotMetrics(lot);
  const { heightScale, boarded, on, wc, seed } = m;
  const s = f.b.s;

  const brick = wc(BARCODE_BRICK);
  const brickLight = shade(brick, 1.10);
  const glass = wc(BARCODE_GLASS);
  const white = wc(CPH_WHITE);
  const sedum = wc(SEDUM_LUSH);

  safePad(f, hu, hv, wc(P.concrete[2]));
  nordicPlaza(lot.f, lot.hu, lot.hv);

  const maxU = hu - 0.036;
  const maxV = hv - 0.036;
  const hd = maxV * 0.66;

  // Pixelated 4-tier stepping volumes shifting asymmetrically along u & v (zero coplanar overlaps!)
  // Tier 1: Full-width Oslo Barcode brick-and-glass base block
  const h1 = Math.max(0.32, 0.36 * heightScale);
  const y1 = emitCurtainRingStack(
    f,
    () => rectRing(-maxU, -hd, maxU, hd),
    0.012,
    h1,
    Math.max(3, Math.round(3.5 * heightScale)),
    brick,
    boarded ? rgb('#27323c') : glass,
    COOL_LIT,
    on,
    seed,
    white,
    true
  );

  // Tier 2: Pixel shift right (+u) leaving a lush white-framed green terrace pocket on the left (-u)!
  const u2a = -maxU * 0.42;
  const u2b = maxU;
  const h2 = Math.max(0.32, 0.36 * heightScale);
  const y2 = emitCurtainRingStack(
    f,
    () => rectRing(u2a, -hd * 0.94, u2b, hd * 0.94),
    y1 + 0.004,
    h2,
    Math.max(3, Math.round(3.5 * heightScale)),
    brickLight,
    boarded ? rgb('#27323c') : shade(glass, 1.04),
    COOL_LIT,
    on,
    seed + 17,
    white,
    true
  );
  if (u2a - -maxU > 0.12) {
    emitFramedGreenRoof(f, -maxU + 0.006, -hd + 0.01, u2a - 0.012, hd - 0.01, y1 + 0.004, white, sedum, seed + 23, 0.022, 0.016);
  }

  // Tier 3: Pixel shift back left (-u) creating an iconic Oslo Barcode cantilevered pixel notch!
  const u3a = -maxU * 0.78;
  const u3b = maxU * 0.56;
  const h3 = Math.max(0.30, 0.35 * heightScale);
  const y3 = emitCurtainRingStack(
    f,
    () => rectRing(u3a, -hd * 0.88, u3b, hd * 0.88),
    y2 + 0.004,
    h3,
    Math.max(3, Math.round(3.5 * heightScale)),
    brick,
    boarded ? rgb('#27323c') : glass,
    WARM_LIT,
    on,
    seed + 37,
    white,
    true
  );
  if (u2b - u3b > 0.12) {
    emitFramedGreenRoof(f, u3b + 0.012, -hd * 0.92, u2b - 0.008, hd * 0.92, y2 + 0.004, white, wc(SEDUM_BRIGHT), seed + 41, 0.022, 0.016);
  }

  // Tier 4: Crown pixel tower rising at right-center with glowing penthouse glass & green terrace shoulder (far LOD!)
  const u4a = -maxU * 0.24;
  const u4b = maxU * 0.56;
  const h4 = Math.max(0.28, 0.34 * heightScale);
  const y4 = emitCurtainRingStack(
    f,
    () => rectRing(u4a, -hd * 0.80, u4b, hd * 0.80),
    y3 + 0.004,
    h4,
    Math.max(3, Math.round(3.2 * heightScale)),
    brickLight,
    boarded ? rgb('#27323c') : shade(glass, 1.08),
    COOL_LIT,
    on,
    seed + 53,
    white,
    true
  );
  if (u4a - u3a > 0.12) {
    emitFramedGreenRoof(f, u3a + 0.008, -hd * 0.84, u4a - 0.012, hd * 0.84, y3 + 0.004, white, sedum, seed + 61, 0.022, 0.016);
  }

  // Crisp bright white roof garden crown on top pixel & beacon
  emitFramedGreenRoof(f, u4a, -hd * 0.80, u4b, hd * 0.80, y4 + 0.002, white, wc(SEDUM_BRIGHT), seed + 71, 0.024, 0.018);
  const topCu = (u4a + u4b) * 0.5;
  emitSpireBeacon(f, topCu, 0, y4 + 0.028, 0.009, 0.022, on, RED_BEACON);
  void s;
}
