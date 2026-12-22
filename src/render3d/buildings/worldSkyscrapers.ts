/**
 * Real-world architectural skyscrapers & landmark-caliber buildings for the four world styles:
 *   1. NYC (`nyc_brownstone`): Empire State Building, Chrysler Building, One World Trade Center, Flatiron Building
 *   2. Paris (`parisian_haussmann`): Tour First (La Défense), Grande Arche de la Défense, Tour Montparnasse, Galeries Lafayette Haussmann
 *   3. Tokyo (`tokyo_modern`): Tokyo Metropolitan Government Building No. 1, Mode Gakuen Cocoon Tower,
 *      Azabudai Hills Mori JP Tower, Roppongi Hills Mori Tower
 *   4. Nordic (`nordic_timber`): Turning Torso (Malmö), Karlatornet (Gothenburg), Mjøstårnet (Brumunddal),
 *      Oslo Barcode Waterfront Row
 *
 * Invariants:
 *  - Deterministic (reserved salts 461–469 only, never Math.random).
 *  - Strictly inside lot bounds [-hu + 0.02, hu - 0.02] × [-hv + 0.02, hv - 0.02], y >= 0.
 *  - Zero coplanar z-fighting: stacked tiers leave explicit vertical gaps (+0.002..+0.004) or inset radii,
 *    and exterior ribs/fins/diagrids sit cleanly proud of glazing.
 *  - Strict dark-lot invariant: when `lit === 0 || abandoned || damaged`, zero emissive triangles are emitted.
 *  - Far-LOD skyline integrity: main silhouettes, crowns, and spires stay outside `detail()`.
 */
import type { GeoBatch, RGB, V3 } from '../geoKit.ts';
import { mix, rgb, shade } from '../geoKit.ts';
import { AVIATION_BEACON_EMIS } from '../materials3d.ts';
import { emitCurtainRingStack, emitWindowedBand } from './world/shared.ts';
import {
  FLOOR_H,
  Frame,
  Lot,
  MARGIN,
  P,
  cornice,
  detail,
  domeOnDrum,
  lampPost,
  mansard,
  pad,
  plinth,
  weatherCol,
  windowedBlock,
} from './kit.ts';
import { paint, planterBox } from './civicKit.ts';

type Pt2 = [number, number];

// ------------------------------------------------------------------ Shared Palette Constants

const WARM_LIT = rgb('#ffe19c');
const COOL_LIT = rgb('#d9f2ff');
const AMBER_LIT = rgb('#ffbe66');
const RED_BEACON = rgb('#ff3b30');
const PLAZA_BRICK = rgb('#c08d70');
const IRON_DARK = rgb('#242a32');

// NYC palette
const ESB_LIMESTONE = rgb('#d7cfc0');
const ESB_LIMESTONE_TRIM = rgb('#e5dfd2');
const ESB_SPANDREL = rgb('#4a535e');
const CHRYSLER_BRICK = rgb('#e8e4da');
const CHRYSLER_DARK_BRICK = rgb('#5d6168');
const CHRYSLER_GRANITE = rgb('#2f3b38');
const NIROSTA_STEEL = rgb('#cfd7df');
const ONE_WTC_GLASS = rgb('#7cb0cc');
const ONE_WTC_GLASS_HI = rgb('#b9d9ea');
const ONE_WTC_STEEL = rgb('#c2cbd4');
const FLATIRON_STONE = rgb('#e6dcc8');
const FLATIRON_BASE = rgb('#d2c5ad');

// Paris palette
const PARIS_LIMESTONE = rgb('#e5dccb');
const PARIS_ZINC = rgb('#505f6e');
const TOUR_FIRST_GLASS = rgb('#88b7d4');
const TOUR_FIRST_FIN = rgb('#dbe4ec');
const ARCHE_MARBLE = rgb('#eceae4');
const ARCHE_GLASS = rgb('#52606e');
const MONTPARNASSE_GLASS = rgb('#2c282a');
const MONTPARNASSE_BRONZE = rgb('#463832');
const LAFAYETTE_GOLD = rgb('#c9a24a');
const LAFAYETTE_DOME = rgb('#3f788c');

// Tokyo palette
const TOCHO_LIGHT_GRANITE = rgb('#cfd2d6');
const TOCHO_DARK_GRANITE = rgb('#4e545c');
const TOCHO_GLASS = rgb('#3a4a5a');
const COCOON_GLASS = rgb('#467691');
const COCOON_DIAGRID = rgb('#eef2f6');
const AZABUDAI_GLASS = rgb('#8db4cc');
const AZABUDAI_SILVER = rgb('#cfd6de');
const AZABUDAI_GREEN = rgb('#4d7d44');
const MORI_CHAMPAGNE = rgb('#c2bcb2');
const MORI_GLASS = rgb('#5c7385');
const MORI_DARK = rgb('#3b434c');

// Nordic palette
const TORSO_WHITE = rgb('#edf0f3');
const TORSO_GLASS = rgb('#527894');
const TORSO_SPINE = rgb('#d8dfe6');
const KARLA_GLASS = rgb('#62849c');
const KARLA_CONCRETE = rgb('#cbd0d6');
const KARLA_BRONZE = rgb('#52463d');
const MJOSTA_TIMBER = rgb('#cfa065');
const MJOSTA_GLULAM = rgb('#9c6b3b');
const MJOSTA_GLASS = rgb('#4a667a');
const BARCODE_WHITE = rgb('#eceae4');
const BARCODE_SLATE = rgb('#323b45');
const BARCODE_CEDAR = rgb('#b67f4d');
const BARCODE_GLASS = rgb('#6789a3');

// ------------------------------------------------------------------ Shared Geometry Primitives

/** Compute safe skyscraper scale metrics for any 1×1..4×4 lot. */
function lotMetrics(lot: Lot): {
  u0: number;
  u1: number;
  v0: number;
  v1: number;
  w: number;
  d: number;
  rSafe: number;
  area: number;
  heightScale: number;
  boarded: boolean;
  on: boolean;
  lit: number;
  wc: (c: RGB) => RGB;
  seed: number;
} {
  const { hu, hv, abandoned, damaged } = lot;
  const boarded = abandoned || damaged;
  const lit = boarded ? 0 : lot.lit;
  const on = lit > 0;
  const u0 = -hu + MARGIN;
  const u1 = hu - MARGIN;
  const v0 = -hv + MARGIN;
  const v1 = hv - MARGIN;
  const w = Math.max(0.24, u1 - u0);
  const d = Math.max(0.24, v1 - v0);
  const rSafe = Math.max(0.14, Math.min(w, d) * 0.48);
  const area = lot.w * lot.h;
  // Natural skyline scaling: 1x1 ≈ 1.0–1.25, 2x2 ≈ 1.55–1.95, 3x3+ ≈ 2.15–2.65
  const footFactor = area >= 9 ? 1.85 : area >= 4 ? 1.45 : area >= 2 ? 1.18 : 1.0;
  const lvlFactor = 0.85 + Math.min(3, Math.max(0, lot.level - 1)) * 0.14;
  const heightScale = footFactor * lvlFactor;
  const wc = (c: RGB): RGB => weatherCol(lot, c);
  const seed = lot.tx * 97 + lot.ty * 53 + 461;
  return { u0, u1, v0, v1, w, d, rSafe, area, heightScale, boarded, on, lit, wc, seed };
}

/** Generate an N-gon ring ordered by decreasing theta so quads face outward and caps face +Y. */
function regularRing(n: number, ru: number, rv: number, rotRad = 0, cu = 0, cv = 0): Pt2[] {
  const pts: Pt2[] = [];
  for (let i = 0; i < n; i++) {
    const a = rotRad - (i / n) * Math.PI * 2;
    pts.push([cu + Math.cos(a) * ru, cv + Math.sin(a) * rv]);
  }
  return pts;
}

/** Emit a lofted frustum between two matching 2D rings (decreasing-theta order -> outward normals). */
function emitLoft(
  f: Frame,
  bat: GeoBatch,
  bot: readonly Pt2[],
  top: readonly Pt2[],
  y0: number,
  y1: number,
  sideCol: RGB,
  topCol?: RGB,
  e = 0,
  capTop = true
): void {
  const n = bot.length;
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    const b0 = bot[i];
    const b1 = bot[j];
    const t0 = top[i];
    const t1 = top[j];
    const c = shade(sideCol, i % 2 === 0 ? 1.0 : 0.94);
    f.quad(bat, [b0[0], y0, b0[1]], [b1[0], y0, b1[1]], [t1[0], y1, t1[1]], [t0[0], y1, t0[1]], c, e);
  }
  if (capTop && n >= 3) {
    let cu = 0;
    let cv = 0;
    for (let i = 0; i < n; i++) {
      cu += top[i][0];
      cv += top[i][1];
    }
    cu /= n;
    cv /= n;
    const cap = topCol ?? shade(sideCol, 1.06);
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      f.tri(bat, [cu, y1, cv], [top[i][0], y1, top[i][1]], [top[j][0], y1, top[j][1]], cap, e);
    }
  }
}

/** Emit a 3D strut (4-sided square-section beam) between two local points `a` and `b`. */
function emitStrut(f: Frame, bat: GeoBatch, a: V3, b: V3, halfThick: number, col: RGB, e = 0): void {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const dz = b[2] - a[2];
  const len = Math.hypot(dx, dy, dz);
  if (len < 1e-4) return;
  const tx = dx / len;
  const ty = dy / len;
  const tz = dz / len;
  // Pick a non-parallel up vector
  const refX = Math.abs(ty) < 0.9 ? 0 : 1;
  const refY = Math.abs(ty) < 0.9 ? 1 : 0;
  const refZ = 0;
  // u = normalize(t × ref)
  let ux = ty * refZ - tz * refY;
  let uy = tz * refX - tx * refZ;
  let uz = tx * refY - ty * refX;
  const uLen = Math.hypot(ux, uy, uz) || 1;
  ux = (ux / uLen) * halfThick;
  uy = (uy / uLen) * halfThick;
  uz = (uz / uLen) * halfThick;
  // v = normalize(t × u)
  let vx = ty * uz - tz * uy;
  let vy = tz * ux - tx * uz;
  let vz = tx * uy - ty * ux;
  const vLen = Math.hypot(vx, vy, vz) || 1;
  vx = (vx / vLen) * halfThick;
  vy = (vy / vLen) * halfThick;
  vz = (vz / vLen) * halfThick;

  const ring = (p: V3): V3[] => [
    [p[0] + ux + vx, p[1] + uy + vy, p[2] + uz + vz],
    [p[0] - ux + vx, p[1] - uy + vy, p[2] - uz + vz],
    [p[0] - ux - vx, p[1] - uy - vy, p[2] - uz - vz],
    [p[0] + ux - vx, p[1] + uy - vy, p[2] + uz - vz],
  ];
  const ra = ring(a);
  const rb = ring(b);
  for (let i = 0; i < 4; i++) {
    const j = (i + 1) % 4;
    f.quad(bat, ra[i], ra[j], rb[j], rb[i], shade(col, i % 2 === 0 ? 1.0 : 0.9), e);
  }
}

/** Near-only forecourt: a brick paving band round the lot edge and a planter in each corner. */
function dressPlaza(f: Frame, hu: number, hv: number, wc: (c: RGB) => RGB): void {
  const a = hu - 0.05, b = hv - 0.05, w = 0.065, y = 0.0125;
  const brick = wc(PLAZA_BRICK);
  paint(f, -a, b - w, a, b, y, brick);
  paint(f, -a, -b, a, -b + w, y, brick);
  paint(f, -a, -b + w, -a + w, b - w, y, brick);
  paint(f, a - w, -b + w, a, b - w, y, brick);
  detail(f, () => {
    // street trees on the two front corners and the side, planters behind
    for (const [su, sv, k] of [[-1, 1, 0.2], [1, 1, 0.6], [1, -1, 0.9]]) f.tree(su * (hu - 0.13), sv * (hv - 0.13), 0.5, k);
    for (const su of [-1, 1]) planterBox(f, su * (hu - 0.16), -(hv - 0.16), 0.01, 0.12, 0.08, wc(P.limestone[2]), wc(P.hedge));
  });
}

/** Add a lit or dark spire beacon cleanly above `y` (never emissive when `!on`). */
function emitSpireBeacon(f: Frame, u: number, v: number, y: number, r: number, h: number, on: boolean, col: RGB = RED_BEACON): void {
  if (on) {
    f.cyl(f.b.e, u, y + 0.002, v, r, h, col, 6, r * 0.85, col, AVIATION_BEACON_EMIS);
  } else {
    f.cyl(f.b.m, u, y + 0.002, v, r, h, IRON_DARK, 6, r * 0.85);
  }
}

// ================================================================== 1. NYC REAL-WORLD SKYSCRAPERS

/**
 * Empire State Building (Midtown Manhattan, NYC — 102 stories, 381m roof / 443.2m tip).
 * Broad 5-story Indiana limestone podium, dramatic Art Deco setbacks, recessed vertical steel spandrel bays,
 * 86th-floor observation deck, cylindrical mooring mast, aluminum lightning spire, and iconic uplighted crown.
 */
export function buildNycEmpireState(lot: Lot): void {
  const { f, hu, hv } = lot;
  const m = lotMetrics(lot);
  const { u0, u1, v0, v1, w, d, heightScale, boarded, on, lit, wc, seed } = m;
  const s = f.b.s;
  const met = f.b.m;

  const stone = wc(ESB_LIMESTONE);
  const trim = wc(ESB_LIMESTONE_TRIM);
  const spandrel = wc(ESB_SPANDREL);
  const roof = wc(rgb('#a8937c'));
  const steel = wc(NIROSTA_STEEL);

  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(P.concrete[1]), 0, 0.01);

  // 1. Broad 5-story Indiana limestone podium base
  const baseFl = Math.max(2, Math.round(2.5 * heightScale));
  const yBase = windowedBlock(
    f,
    u0,
    v0,
    u1,
    v1,
    0.012,
    baseFl,
    { wall: stone, trim, roof, lit, boarded, parapet: false, shop: true, office: true, piers: true },
    seed
  );
  cornice(f, u0, v0, u1, v1, yBase + 0.003, trim, 0.016, 0.014);

  // 2. Flanking lower setback shoulders (signature ESB 1916-zoning step-backs)
  const shU0 = u0 + w * 0.09;
  const shU1 = u1 - w * 0.09;
  const shV0 = v0 + d * 0.14;
  const shV1 = v1 - d * 0.14;
  const shFl = Math.max(3, Math.round(3.5 * heightScale));
  const yShoulder = windowedBlock(
    f,
    shU0,
    shV0,
    shU1,
    shV1,
    yBase + 0.022,
    shFl,
    { wall: shade(stone, 1.02), trim, roof, lit, boarded, parapet: false, office: true, piers: true },
    seed + 11
  );

  // 3. Tall monolithic main Art Deco shaft (classic H-notched / stepped rectangle)
  const tU0 = u0 + w * 0.19;
  const tU1 = u1 - w * 0.19;
  const tV0 = v0 + d * 0.22;
  const tV1 = v1 - d * 0.22;
  const mainFl = Math.max(6, Math.round(7.5 * heightScale));
  const yMain = windowedBlock(
    f,
    tU0,
    tV0,
    tU1,
    tV1,
    yShoulder + 0.004,
    mainFl,
    { wall: stone, trim, roof, lit, boarded, parapet: false, office: true, piers: true },
    seed + 23
  );

  // Signature stainless-steel vertical mullion ribs along the main shaft (proud of piers: true at +0.014)
  detail(f, () => {
    const shaftH = yMain - (yShoulder + 0.004);
    const spanU = tU1 - tU0;
    for (const frac of [-0.28, 0, 0.28]) {
      f.box(met, frac * spanU, yShoulder + 0.008, tV1 + 0.015, 0.011, shaftH - 0.01, 0.008, steel);
      f.box(met, frac * spanU, yShoulder + 0.008, tV0 - 0.015, 0.011, shaftH - 0.01, 0.008, steel);
    }
  });

  // 4. Upper 72nd–86th floor setback crown + observation deck collar
  const cU0 = u0 + w * 0.27;
  const cU1 = u1 - w * 0.27;
  const cV0 = v0 + d * 0.29;
  const cV1 = v1 - d * 0.29;
  const crownFl = Math.max(2, Math.round(2.5 * heightScale));
  const yCrown = windowedBlock(
    f,
    cU0,
    cV0,
    cU1,
    cV1,
    yMain + 0.004,
    crownFl,
    { wall: trim, trim: steel, roof, lit, boarded, parapet: false, office: true },
    seed + 37
  );

  // Iconic illuminated 86th-floor ESB Art Deco crown light band (strictly gated on `on`)
  const cw = cU1 - cU0;
  const cd = cV1 - cV0;
  f.rbox(s, cU0 + cw * 0.08, cV0 + cd * 0.08, cU1 - cw * 0.08, cV1 - cd * 0.08, yCrown + 0.004, 0.042, trim, { top: roof });
  if (on) {
    // Classic warm-white & gold ESB crown uplight collar
    f.rbox(f.b.e, cU0 + cw * 0.14, cV0 + cd * 0.14, cU1 - cw * 0.14, cV1 - cd * 0.14, yCrown + 0.050, 0.036, WARM_LIT, { e: 1.25 });
  } else {
    f.rbox(s, cU0 + cw * 0.14, cV0 + cd * 0.14, cU1 - cw * 0.14, cV1 - cd * 0.14, yCrown + 0.050, 0.036, spandrel);
  }

  // 5. Iconic silver-limestone cylindrical mooring mast + tall broadcast antenna spire (main batch for far LOD!)
  const mastR = Math.max(0.032, Math.min(cw, cd) * 0.24);
  const mastH = Math.max(0.14, 0.16 * heightScale);
  const yMastBase = yCrown + 0.090;
  f.cyl(met, 0, yMastBase, 0, mastR, mastH, steel, 10, mastR * 0.82, trim);
  if (on) {
    // Glowing 102nd-floor observatory ring near top of mooring mast
    f.cyl(f.b.e, 0, yMastBase + mastH + 0.003, 0, mastR * 0.78, 0.026, COOL_LIT, 10, mastR * 0.72, COOL_LIT, 1.35);
  } else {
    f.cyl(s, 0, yMastBase + mastH + 0.003, 0, mastR * 0.78, 0.026, spandrel, 10, mastR * 0.72);
  }
  const spireBase = yMastBase + mastH + 0.032;
  const spireH = Math.max(0.24, 0.28 * heightScale);
  f.cyl(met, 0, spireBase, 0, Math.max(0.012, mastR * 0.28), spireH * 0.45, steel, 8, Math.max(0.008, mastR * 0.18));
  f.cyl(met, 0, spireBase + spireH * 0.45 + 0.002, 0, Math.max(0.007, mastR * 0.16), spireH * 0.55, steel, 6, 0.003);
  emitSpireBeacon(f, 0, 0, spireBase + spireH + 0.004, 0.010, 0.022, on, RED_BEACON);
}

/**
 * Chrysler Building (Midtown East, NYC — 77 stories, 282m roof / 319m tip).
 * Dark granite base, bright white & grey Art Deco brick setbacks, 4 protruding steel corner gargoyles,
 * unmistakable 7-tier terraced Nirosta stainless-steel sunburst crown with glowing triangular windows, & needle spire.
 */
export function buildNycChrysler(lot: Lot): void {
  const { f, hu, hv } = lot;
  const m = lotMetrics(lot);
  const { u0, u1, v0, v1, w, d, heightScale, boarded, on, lit, wc, seed } = m;
  const s = f.b.s;
  const met = f.b.m;

  const granite = wc(CHRYSLER_GRANITE);
  const brick = wc(CHRYSLER_BRICK);
  const darkBrick = wc(CHRYSLER_DARK_BRICK);
  const steel = wc(NIROSTA_STEEL);
  const roof = wc(rgb('#98a8b4'));

  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(P.concrete[1]), 0, 0.01);

  // 1. Dark Shaston granite & marble base podium
  const baseFl = Math.max(2, Math.round(2.2 * heightScale));
  const yBase = windowedBlock(
    f,
    u0,
    v0,
    u1,
    v1,
    0.012,
    baseFl,
    { wall: granite, trim: brick, roof, lit, boarded, parapet: false, shop: true, office: true },
    seed
  );

  // 2. First white-brick Art Deco setback tier
  const mU0 = u0 + w * 0.10;
  const mU1 = u1 - w * 0.10;
  const mV0 = v0 + d * 0.10;
  const mV1 = v1 - d * 0.10;
  const midFl = Math.max(3, Math.round(3.6 * heightScale));
  const yMid = windowedBlock(
    f,
    mU0,
    mV0,
    mU1,
    mV1,
    yBase + 0.004,
    midFl,
    { wall: brick, trim: darkBrick, roof, lit, boarded, parapet: false, office: true },
    seed + 7
  );

  // 3. Slender central white-brick & dark-grey-spandrel tower shaft
  const tU0 = u0 + w * 0.21;
  const tU1 = u1 - w * 0.21;
  const tV0 = v0 + d * 0.21;
  const tV1 = v1 - d * 0.21;
  const shaftFl = Math.max(5, Math.round(6.2 * heightScale));
  const yShaft = windowedBlock(
    f,
    tU0,
    tV0,
    tU1,
    tV1,
    yMid + 0.004,
    shaftFl,
    { wall: brick, trim: darkBrick, roof: steel, lit, boarded, parapet: false, office: true },
    seed + 19
  );

  // Iconic 61st-floor steel Chrysler eagle gargoyles projecting from the 4 upper corners
  const tw = tU1 - tU0;
  const td = tV1 - tV0;
  detail(f, () => {
    const gy = yShaft - 0.03;
    for (const su of [-1, 1]) {
      for (const sv of [-1, 1]) {
        const gu = su * (tw * 0.5 + 0.022);
        const gv = sv * (td * 0.5 + 0.022);
        if (Math.abs(gu) < hu - 0.03 && Math.abs(gv) < hv - 0.03) {
          f.box(met, gu, gy, gv, 0.028, 0.018, 0.028, steel);
        }
      }
    }
  });

  // 4. Signature 6-tier terraced Nirosta stainless-steel sunburst crown!
  // Solid inner tapered steel core seals the 0.003 tier shadow reveals so nothing ever looks see-through.
  let curY = yShaft + 0.005;
  const tiers = 6;
  const tierTotalH = Math.max(0.28, 0.30 * heightScale);
  const baseRx = Math.max(0.08, tw * 0.48);
  const baseRz = Math.max(0.08, td * 0.48);
  f.cyl(s, 0, curY, 0, Math.min(baseRx, baseRz) * 0.72, tierTotalH * 0.95, shade(steel, 0.72), 8, 0.014);

  for (let i = 0; i < tiers; i++) {
    const frac = i / tiers;
    const nextFrac = (i + 1) / tiers;
    const th = (tierTotalH / tiers) * (1.12 - frac * 0.22);
    // Arch profile curve: broad below, curving sharply into the needle above
    const profileBot = Math.cos(frac * Math.PI * 0.45);
    const profileTop = Math.cos(nextFrac * Math.PI * 0.46);
    const ru0 = Math.max(0.022, baseRx * profileBot);
    const rv0 = Math.max(0.022, baseRz * profileBot);
    const ru1 = Math.max(0.016, baseRx * profileTop * 0.92);
    const rv1 = Math.max(0.016, baseRz * profileTop * 0.92);

    // 8-sided chamfered Nirosta steel arch drum
    const ringBot = regularRing(8, ru0, rv0, Math.PI / 8);
    const ringTop = regularRing(8, ru1, rv1, Math.PI / 8);
    emitLoft(f, met, ringBot, ringTop, curY, curY + th, shade(steel, 0.94 + frac * 0.10), steel, 0, true);

    // Glowing triangular sunburst window accents proudly offset just outside the steel arch (strictly gated on `on`)
    if (i < tiers - 1) {
      const winY0 = curY + th * 0.16;
      const winY1 = curY + th * 0.78;
      const winR = 1.035;
      for (let side = 0; side < 4; side++) {
        const ang = -side * (Math.PI / 2);
        const ca = Math.cos(ang);
        const sa = Math.sin(ang);
        const tu = -sa;
        const tv = ca;
        const distU = (ru0 + ru1) * 0.46 * winR;
        const distV = (rv0 + rv1) * 0.46 * winR;
        const baseU = ca * distU;
        const baseV = sa * distV;
        const span = Math.max(0.012, Math.min(ru0, rv0) * 0.24);
        const bat = on ? f.b.e : s;
        const col = on ? WARM_LIT : darkBrick;
        const eVal = on ? 1.35 : 0;
        // Central radiant sunburst triangle on each of the 4 facades
        f.tri(
          bat,
          [baseU - tu * span, winY0, baseV - tv * span],
          [baseU + tu * span, winY0, baseV + tv * span],
          [baseU * 0.94, winY1, baseV * 0.94],
          col,
          eVal
        );
      }
    }
    curY += th + 0.003;
  }

  // 5. Sleek stainless-steel Chrysler Vertex needle spire (main batch for far LOD!)
  const needleH = Math.max(0.24, 0.27 * heightScale);
  f.cyl(met, 0, curY, 0, 0.015, needleH, steel, 6, 0.0025);
  emitSpireBeacon(f, 0, 0, curY + needleH + 0.003, 0.008, 0.018, on, WARM_LIT);
}

/**
 * One World Trade Center (Lower Manhattan, NYC — 104 stories, 417m roof / 541.3m = 1,776 ft tip).
 * Cubic stainless-fin podium, unmistakable 8-isosceles-triangle faceted glass shaft rotating 45° from square base
 * to square roof, circular mechanical parapet communications ring, and tall silver-white spire with beacon.
 */
export function buildNycOneWtc(lot: Lot): void {
  const { f, hu, hv } = lot;
  const m = lotMetrics(lot);
  const { rSafe, heightScale, boarded, on, wc, seed } = m;
  const s = f.b.s;
  const met = f.b.m;

  const glass = wc(ONE_WTC_GLASS);
  const glassHi = wc(ONE_WTC_GLASS_HI);
  const steel = wc(ONE_WTC_STEEL);
  const podiumCol = wc(rgb('#6b7b8a'));

  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(P.concrete[2]), 0, 0.01);
  dressPlaza(f, hu, hv, wc);

  // Half-width of square base (rotated corners still stay inside rSafe * sqrt(2) <= min(hu,hv)-MARGIN)
  const halfBase = Math.max(0.14, rSafe * 0.88);
  const podiumH = Math.max(0.16, 0.17 * heightScale);

  // 1. Cubic stainless-glass-fin security podium
  f.rbox(s, -halfBase, -halfBase, halfBase, halfBase, 0.012, podiumH, podiumCol, { top: steel });
  // Vertical reflective glass fins around podium
  detail(f, () => {
    const fins = Math.max(4, Math.min(8, Math.round(halfBase * 18)));
    for (let i = 0; i < fins; i++) {
      const t = -halfBase * 0.86 + ((halfBase * 1.72) * i) / Math.max(1, fins - 1);
      f.box(met, t, 0.018, halfBase + 0.006, 0.009, podiumH - 0.014, 0.008, steel);
      f.box(met, t, 0.018, -halfBase - 0.006, 0.009, podiumH - 0.014, 0.008, steel);
      f.box(met, halfBase + 0.006, 0.018, t, 0.008, podiumH - 0.014, 0.009, steel);
      f.box(met, -halfBase - 0.006, 0.018, t, 0.008, podiumH - 0.014, 0.009, steel);
    }
  });

  // 2. Signature chamfered One WTC tapering 8-sided faceted glass shaft:
  // At t=0 (base): wide square aligned with axes (chamfer c = 0.94*r, flush with cubic podium).
  // At t=0.5 (midsection): crisp regular octagon (chamfer c ≈ 0.49*r).
  // At t=1.0 (roof): tapered 45°-rotated square (chamfer c = 0.04*r), creating 8 elongated isosceles triangles!
  const yShaft0 = 0.012 + podiumH + 0.004;
  const shaftH = Math.max(1.12, 1.32 * heightScale);
  const bands = Math.max(10, Math.min(18, Math.round(11 * heightScale)));

  const wtcRing = (t: number): Pt2[] => {
    const r = halfBase * (0.98 - t * 0.06);
    // Chamfer offset `c` sweeps smoothly from wide square (0.94*r) at base to tapered 45°-rotated square (0.04*r) at top
    const c = r * (0.94 - 0.90 * t);
    // 8 vertices ordered by decreasing theta -> outward normals!
    return [
      [r, c],
      [r, -c],
      [c, -r],
      [-c, -r],
      [-r, -c],
      [-r, c],
      [-c, r],
      [c, r],
    ];
  };

  const yRoof = emitCurtainRingStack(
    f,
    wtcRing,
    yShaft0,
    shaftH,
    bands,
    steel,
    boarded ? rgb('#2b333b') : mix(glass, glassHi, 0.35),
    COOL_LIT,
    on,
    seed,
    steel
  );

  // Diagonal chamfer-ridge stainless corner ribs highlighting the 8 iconic isosceles triangle edges!
  const botR = wtcRing(0);
  const topR = wtcRing(1);
  for (let i = 0; i < 8; i++) {
    emitStrut(
      f,
      met,
      [botR[i][0] * 1.015, yShaft0, botR[i][1] * 1.015],
      [topR[i][0] * 1.015, yRoof - 0.004, topR[i][1] * 1.015],
      0.008,
      steel
    );
  }

  // 3. Circular rooftop communications ring parapet + glowing sky-crown collar (fits cleanly inside rotated roof square)
  const ringR = halfBase * 0.46;
  f.cyl(met, 0, yRoof + 0.004, 0, ringR, 0.055, steel, 12, ringR, steel);
  if (on) {
    f.cyl(f.b.e, 0, yRoof + 0.062, 0, ringR * 0.86, 0.020, COOL_LIT, 12, ringR * 0.86, COOL_LIT, 1.3);
  }

  // 4. Monumental 1,776-ft white-silver broadcast spire + bright summit beacon (main batch for far LOD!)
  const spireBase = yRoof + (on ? 0.086 : 0.062);
  const spireH = Math.max(0.32, 0.38 * heightScale);
  f.cyl(met, 0, spireBase, 0, Math.max(0.016, ringR * 0.14), spireH * 0.5, steel, 8, Math.max(0.009, ringR * 0.09));
  f.cyl(met, 0, spireBase + spireH * 0.5 + 0.002, 0, Math.max(0.008, ringR * 0.08), spireH * 0.5, steel, 6, 0.003);
  emitSpireBeacon(f, 0, 0, spireBase + spireH + 0.004, 0.012, 0.026, on, COOL_LIT);
}

/**
 * Flatiron Building (Madison Square, NYC — 22 stories, 87m).
 * Unmistakable triangular wedge-plan Beaux-Arts pale limestone & glazed white terra-cotta tower
 * with rusticated base, tripartite stringcourses, clipped/rounded front prow, and bold overhanging cornice.
 */
export function buildNycFlatiron(lot: Lot): void {
  const { f, hu, hv } = lot;
  const m = lotMetrics(lot);
  const { u0, u1, v0, v1, w, d, heightScale, boarded, on, wc, seed } = m;
  const s = f.b.s;

  const stone = wc(FLATIRON_STONE);
  const baseStone = wc(FLATIRON_BASE);
  const trim = wc(shade(FLATIRON_STONE, 1.07));
  const roof = wc(rgb('#6f9e8c'));
  const glass = wc(rgb('#4d6272'));

  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(P.concrete[1]), 0, 0.01);
  dressPlaza(f, hu, hv, wc);

  // Wedge / Flatiron pentagon (clipped sharp nose pointing toward +v street front, broad rear base at v0)
  // Ordered decreasing-theta so outward normals & +Y cap are exact!
  const wedgeRing = (scale: number): Pt2[] => {
    const hw = w * 0.45 * scale;
    const prowW = Math.max(0.032, w * 0.085 * scale);
    const backV = v0 + d * (1 - scale) * 0.25;
    const frontV = v1 - d * (1 - scale) * 0.25;
    const shoulderV = backV + (frontV - backV) * 0.14;
    return [
      [prowW, frontV],
      [hw, shoulderV],
      [hw * 0.94, backV],
      [-hw * 0.94, backV],
      [-hw, shoulderV],
      [-prowW, frontV],
    ];
  };

  // Tripartite Greek-column Beaux-Arts proportions: Base (22%) + Fluted Shaft (62%) + Capital/Cornice (16%)
  const totalH = Math.max(0.78, 0.92 * heightScale);
  const baseH = totalH * 0.22;
  const shaftH = totalH * 0.62;
  const capH = totalH * 0.16;

  // 1. Rusticated limestone base
  const yBaseTop = emitCurtainRingStack(
    f,
    () => wedgeRing(0.98),
    0.012,
    baseH,
    Math.max(2, Math.round(2.5 * heightScale)),
    baseStone,
    boarded ? rgb('#2b3036') : glass,
    WARM_LIT,
    on,
    seed,
    baseStone
  );

  // Bold Beaux-Arts stone belt course between base & shaft
  emitLoft(f, s, wedgeRing(1.01), wedgeRing(1.01), yBaseTop + 0.002, yBaseTop + 0.020, trim, trim, 0, true);

  // 2. Tall glazed white terra-cotta wedge shaft
  const yShaftTop = emitCurtainRingStack(
    f,
    () => wedgeRing(0.96),
    yBaseTop + 0.023,
    shaftH,
    Math.max(6, Math.round(7 * heightScale)),
    stone,
    boarded ? rgb('#2b3036') : glass,
    WARM_LIT,
    on,
    seed + 13,
    stone
  );

  // Belt course between shaft & capital
  emitLoft(f, s, wedgeRing(1.0), wedgeRing(1.0), yShaftTop + 0.002, yShaftTop + 0.018, trim, trim, 0, true);

  // 3. Ornate Beaux-Arts capital arcade + dramatic overhanging classical cornice
  const yCapTop = emitCurtainRingStack(
    f,
    () => wedgeRing(0.95),
    yShaftTop + 0.021,
    capH,
    2,
    trim,
    boarded ? rgb('#2b3036') : glass,
    WARM_LIT,
    on,
    seed + 29,
    roof
  );
  // Signature overhanging Flatiron top cornice
  emitLoft(f, s, wedgeRing(0.97), wedgeRing(1.03), yCapTop + 0.003, yCapTop + 0.032, trim, roof, 0, true);

  detail(f, () => {
    if (!boarded) {
      lampPost(f, u1 - 0.05, v1 - 0.05, 0.01, 0.085, on);
      lampPost(f, u0 + 0.05, v1 - 0.05, 0.01, 0.085, on);
    }
  });
}

// ================================================================== 2. PARIS REAL-WORLD SKYSCRAPERS & ICONS

/**
 * Tour First (La Défense, Paris — 52 stories, 231m, France's tallest skyscraper).
 * Asymmetric tapering three-winged Y-star helical double-skin glass curtain-wall tower with
 * stepped wing heights, crisp silver-aluminum horizontal ribs, illuminated LED edge fins, & crown spire.
 */
export function buildParisTourFirst(lot: Lot): void {
  const { f, hu, hv } = lot;
  const m = lotMetrics(lot);
  const { rSafe, heightScale, boarded, on, wc, seed } = m;
  const met = f.b.m;

  const glass = wc(TOUR_FIRST_GLASS);
  const fin = wc(TOUR_FIRST_FIN);
  const darkSteel = wc(P.steelDark);

  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(P.concrete[2]), 0, 0.01);
  dressPlaza(f, hu, hv, wc);

  // Helper to build a single star-wing polygon extending along angle `ang`
  const makeWingRing = (ang: number, len: number, halfW: number, twist: number): Pt2[] => {
    const a = ang + twist;
    const ca = Math.cos(a);
    const sa = Math.sin(a);
    const pu = -sa;
    const pv = ca;
    const tipHalfW = halfW * 0.62;
    // Decreasing-theta order around wing rectangle from core to outer tip
    return [
      [ca * len + pu * tipHalfW, sa * len + pv * tipHalfW],
      [ca * len - pu * tipHalfW, sa * len - pv * tipHalfW],
      [ca * 0.02 - pu * halfW, sa * 0.02 - pv * halfW],
      [ca * 0.02 + pu * halfW, sa * 0.02 + pv * halfW],
    ];
  };

  // Central hexagonal structural core
  const coreR = Math.max(0.065, rSafe * 0.34);
  const baseH = Math.max(1.15, 1.38 * heightScale);
  const yCoreTop = emitCurtainRingStack(
    f,
    (t) => regularRing(6, coreR * (1 - t * 0.12), coreR * (1 - t * 0.12), Math.PI / 6),
    0.012,
    baseH * 1.04,
    Math.max(10, Math.round(11 * heightScale)),
    fin,
    boarded ? rgb('#2a323b') : shade(glass, 0.92),
    COOL_LIT,
    on,
    seed,
    fin
  );

  // Three asymmetric radiating Tour First wings (120° apart, stepped heights: 78%, 90%, 100%)
  const wingHeights = [baseH * 0.78, baseH * 0.91, baseH * 1.0];
  const wingLen = Math.max(0.14, rSafe * 0.94);
  const wingHalfW = Math.max(0.045, rSafe * 0.25);

  for (let wIdx = 0; wIdx < 3; wIdx++) {
    const ang = -wIdx * ((Math.PI * 2) / 3) + Math.PI / 6;
    const wh = wingHeights[wIdx];
    const bands = Math.max(7, Math.round((wh / FLOOR_H) * 0.75));
    const yWingTop = emitCurtainRingStack(
      f,
      (t) => makeWingRing(ang, wingLen * (1.0 - t * 0.16), wingHalfW * (1.0 - t * 0.10), t * 0.09),
      0.012,
      wh,
      bands,
      fin,
      boarded ? rgb('#2a323b') : shade(glass, 0.96 + wIdx * 0.03),
      COOL_LIT,
      on,
      seed + (wIdx + 1) * 19,
      fin
    );

    // Signature vertical illuminated white/cyan LED edge strips along each wing tip (gated on `on`)
    const tipAng = ang + 0.09;
    const tipDist = wingLen * 0.85 + 0.008;
    const tu = Math.cos(tipAng) * tipDist;
    const tv = Math.sin(tipAng) * tipDist;
    if (Math.abs(tu) < hu - 0.03 && Math.abs(tv) < hv - 0.03) {
      if (on) {
        f.box(f.b.e, tu, 0.06, tv, 0.012, wh - 0.06, 0.012, COOL_LIT, { e: 1.25 });
      } else {
        f.box(met, tu, 0.06, tv, 0.012, wh - 0.06, 0.012, darkSteel);
      }
    }
    // Crisp slanted aluminum crown fin atop the tallest wing
    if (wIdx === 2) {
      const spireH = Math.max(0.20, 0.24 * heightScale);
      f.cyl(met, 0, Math.max(yCoreTop, yWingTop) + 0.004, 0, 0.012, spireH, fin, 6, 0.003);
      emitSpireBeacon(f, 0, 0, Math.max(yCoreTop, yWingTop) + spireH + 0.006, 0.009, 0.018, on, COOL_LIT);
    }
  }
}

/**
 * La Grande Arche de la Défense (Paris — 35 stories, 110.9m × 112m × 108m hollow hypercube).
 * Monumental white Carrara marble & reflective grey-glass open-center triumphal cube-arch,
 * wide ceremonial stepped plinth, deep chamfered portal bevel, & suspended glass "Nuage" cloud canopy!
 */
export function buildParisGrandeArche(lot: Lot): void {
  const { f, hu, hv } = lot;
  const m = lotMetrics(lot);
  const { w, d, heightScale, boarded, on, wc, seed } = m;
  const s = f.b.s;
  const met = f.b.m;

  void ARCHE_MARBLE;
  const carraraBase = rgb('#f1eee7');
  const marble = wc(carraraBase);
  const marbleBright = wc(shade(carraraBase, 1.04));
  const marbleShade = wc(shade(carraraBase, 0.91));
  const glass = wc(ARCHE_GLASS);
  const skyDeckGlass = wc(rgb('#2a4664'));
  const canopyCol = wc(rgb('#d8e4ec'));
  const dayTint = (base: RGB, litTint: RGB, amt = 0.16): RGB => (on ? mix(base, litTint, amt) : base);

  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(P.concrete[2]), 0, 0.01);
  dressPlaza(f, hu, hv, wc);

  // Monumental near-cube proportions scaled to lot (taller cap so the iconic hollow hypercube reads boldly)
  const cubeW = Math.min(w * 0.92, d * 1.15);
  const cubeD = Math.min(d * 0.86, cubeW * 0.95);
  const cubeH = Math.max(0.84, Math.min(cubeW * 1.14, 1.12 * heightScale));
  const au0 = -cubeW * 0.5;
  const au1 = cubeW * 0.5;
  const av0 = -cubeD * 0.5;
  const av1 = cubeD * 0.5;

  // 1. Ceremonial stepped Carrara marble entrance stairs facing +v (stacked cleanly in Y with zero side coplanarity)
  const plinthH = 0.054;
  const stepH = plinthH / 3;
  for (let step = 0; step < 3; step++) {
    const frac = step / 3;
    const sv1 = Math.min(hv - 0.03, av1 + (1 - frac) * 0.08);
    const sy0 = 0.012 + step * stepH;
    f.rbox(s, au0 - 0.01, av0 - 0.01, au1 + 0.01, sv1, sy0, stepH - 0.001, shade(marble, 0.95 + frac * 0.05));
  }

  const yBase = 0.012 + plinthH + 0.004;
  const legW = cubeW * 0.19;
  const roofH = cubeH * 0.20;
  const legH = cubeH - roofH;
  const legBands = Math.max(6, Math.round((legH / FLOOR_H) * 0.8));

  // 2. Two slender monumental Carrara marble & smoked-glass office legs framing a bold open central void
  const rectRing = (x0: number, z0: number, x1: number, z1: number): Pt2[] => [
    [x1, z1],
    [x1, z0],
    [x0, z0],
    [x0, z1],
  ];

  // Left leg
  const yLegL = emitCurtainRingStack(
    f,
    () => rectRing(au0, av0, au0 + legW, av1),
    yBase,
    legH,
    legBands,
    marble,
    boarded ? rgb('#282e36') : glass,
    WARM_LIT,
    on,
    seed,
    marble
  );
  // Right leg
  const yLegR = emitCurtainRingStack(
    f,
    () => rectRing(au1 - legW, av0, au1, av1),
    yBase,
    legH,
    legBands,
    marble,
    boarded ? rgb('#282e36') : glass,
    WARM_LIT,
    on,
    seed + 17,
    marble
  );

  // Thick exterior Carrara marble chamfered portal frame ribs cleanly proud of front (+v) and back (-v) faces
  const yArchTop = Math.max(yLegL, yLegR);
  const frameT = Math.max(0.024, legW * 0.26);
  for (const sign of [1, -1]) {
    const fv = sign > 0 ? av1 + 0.009 : av0 - 0.009;
    f.box(s, au0 + frameT * 0.5, yBase, fv, frameT, legH, 0.010, marbleBright);
    f.box(s, au1 - frameT * 0.5, yBase, fv, frameT, legH, 0.010, marbleBright);
  }

  // 3. Thick sky-bridging luminous white Carrara marble roof slab spanning both legs
  const yRoof0 = yArchTop + 0.004;
  f.rbox(s, au0, av0, au1, av1, yRoof0, roofH, marble, { top: marbleShade });
  // Recessed dark-glass penthouse band on the roof slab's +v and -v brows (sleek in day, subtle office glow at night)
  const browH = roofH * 0.42;
  const browY = yRoof0 + roofH * 0.28;
  const browCol = dayTint(glass, WARM_LIT, 0.16);
  const browE = on ? 0.20 : 0;
  f.face(f.b.g, 0, av1, 0, 1, -(cubeW * 0.38), cubeW * 0.38, browY, browY + browH, browCol, browE, 0.005);
  f.face(f.b.g, 0, av0, 0, -1, -(cubeW * 0.38), cubeW * 0.38, browY, browY + browH, browCol, browE, 0.005);

  // Articulated rooftop promenade deck (yRoof0 + roofH): bright-white marble perimeter parapet framing
  // a recessed dark-blue glazed skylight/promenade grid (strictly non-coplanar +0.003 offset)
  const yDeck = yRoof0 + roofH;
  const parT = Math.max(0.022, Math.min(cubeW, cubeD) * 0.065);
  const parH = 0.028;
  f.rbox(s, au0, av1 - parT, au1, av1, yDeck + 0.003, parH, marbleBright);
  f.rbox(s, au0, av0, au1, av0 + parT, yDeck + 0.003, parH, marbleBright);
  f.rbox(s, au0, av0 + parT + 0.002, au0 + parT, av1 - parT - 0.002, yDeck + 0.003, parH, marbleBright);
  f.rbox(s, au1 - parT, av0 + parT + 0.002, au1, av1 - parT - 0.002, yDeck + 0.003, parH, marbleBright);

  const inU0 = au0 + parT + 0.014;
  const inU1 = au1 - parT - 0.014;
  const inV0 = av0 + parT + 0.014;
  const inV1 = av1 - parT - 0.014;
  const inW = inU1 - inU0;
  const inD = inV1 - inV0;
  if (inW > 0.08 && inD > 0.08) {
    const skyCol = dayTint(skyDeckGlass, COOL_LIT, 0.16);
    f.rbox(f.b.g, inU0, inV0, inU1, inV1, yDeck + 0.003, 0.010, skyCol, { top: skyCol, e: on ? 0.19 : 0 });
    // Promenade grid ribs (offset in Y between U-bars and V-bars so crossing ribs have zero coplanar faces!)
    const ribT = Math.max(0.010, Math.min(inW, inD) * 0.045);
    for (const frac of [-0.26, 0.26]) {
      f.box(met, 0, yDeck + 0.015, frac * inD, inW - 0.008, 0.007, ribT, marbleBright);
    }
    for (const frac of [-0.26, 0.26]) {
      f.box(met, frac * inW, yDeck + 0.016, 0, ribT, 0.009, inD - 0.008, marble);
    }
  }

  // 4. Signature suspended "Le Nuage" (The Cloud) cable-glass canopy floating inside the central arch!
  const voidW = cubeW - legW * 2;
  const cloudY = yBase + legH * 0.26;
  const cloudW = voidW * 0.74;
  const cloudD = cubeD * 0.68;
  f.rbox(f.b.g, -cloudW * 0.5, -cloudD * 0.5, cloudW * 0.5, cloudD * 0.5, cloudY, 0.016, canopyCol, { top: canopyCol });
  // Vertical exterior panoramic glass elevator shaft rising inside the void (sleek glass in day, cool night glow)
  const elevR = Math.max(0.018, voidW * 0.075);
  f.cyl(f.b.g, 0, yBase + 0.004, -cubeD * 0.08, elevR, legH - 0.008, dayTint(glass, COOL_LIT, 0.16), 6, elevR, undefined, on ? 0.21 : 0);
}

/**
 * Tour Montparnasse (Paris — 59 stories, 210m).
 * Iconic dark bronze-anodized & smoked-glass faceted almond/lozenge monolith with crisp vertical fins,
 * signature horizontal mechanical belt band, and flat panoramic observation roof deck.
 */
export function buildParisTourMontparnasse(lot: Lot): void {
  const { f, hu, hv } = lot;
  const m = lotMetrics(lot);
  const { w, d, heightScale, boarded, on, wc, seed } = m;
  const s = f.b.s;
  const met = f.b.m;

  const glass = wc(MONTPARNASSE_GLASS);
  const bronze = wc(MONTPARNASSE_BRONZE);
  const roof = wc(rgb('#8d6b57'));

  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(P.concrete[1]), 0, 0.01);
  dressPlaza(f, hu, hv, wc);

  // Iconic elongated hexagonal almond / lozenge plan (long along u, tapered/pointed narrow ends)
  const hw = w * 0.44;
  const hd = Math.min(d * 0.33, hw * 0.72);
  const lozengeRing = (scale: number): Pt2[] => {
    const rx = hw * scale;
    const rz = hd * scale;
    const sx = rx * 0.74;
    // 6 vertices decreasing-theta -> outward normals
    return [
      [rx, 0],
      [sx, -rz],
      [-sx, -rz],
      [-rx, 0],
      [-sx, rz],
      [sx, rz],
    ];
  };

  // 1. Dark granite ground plinth
  const yPlinth = 0.012 + 0.08;
  emitLoft(f, s, lozengeRing(1.03), lozengeRing(1.01), 0.012, yPlinth, bronze, roof, 0, true);

  // 2. Lower 42 floors of sleek dark smoked-glass curtain wall
  const lowerH = Math.max(0.76, 0.92 * heightScale);
  const yMid = emitCurtainRingStack(
    f,
    () => lozengeRing(0.98),
    yPlinth + 0.004,
    lowerH,
    Math.max(8, Math.round(9 * heightScale)),
    bronze,
    boarded ? rgb('#1e2228') : glass,
    AMBER_LIT,
    on,
    seed,
    bronze
  );

  // 3. Signature dark anodized bronze mechanical louver belt (~floor 42)
  const beltH = 0.055;
  emitLoft(f, met, lozengeRing(0.995), lozengeRing(0.995), yMid + 0.003, yMid + 0.003 + beltH, shade(bronze, 0.78), bronze, 0, true);

  // 4. Upper 17 floors to the 56th-floor panoramic observation terrace
  const upperH = Math.max(0.32, 0.38 * heightScale);
  const yTop = emitCurtainRingStack(
    f,
    () => lozengeRing(0.98),
    yMid + 0.006 + beltH,
    upperH,
    Math.max(4, Math.round(4 * heightScale)),
    bronze,
    boarded ? rgb('#1e2228') : glass,
    WARM_LIT,
    on,
    seed + 23,
    roof
  );

  // Crisp vertical bronze structural ribs along the broad +v and -v faces (detail)
  detail(f, () => {
    const totalRibH = yTop - (yPlinth + 0.01);
    for (let i = -2; i <= 2; i++) {
      const ru = (i / 2.6) * hw * 0.74;
      f.box(met, ru, yPlinth + 0.008, hd * 0.995 + 0.006, 0.010, totalRibH, 0.008, bronze);
      f.box(met, ru, yPlinth + 0.008, -hd * 0.995 - 0.006, 0.010, totalRibH, 0.008, bronze);
    }
  });

  // 5. Flat panoramic sky-deck parapet + illuminated crown edge + slender mast (main batch for far LOD!)
  emitLoft(f, s, lozengeRing(1.0), lozengeRing(1.0), yTop + 0.003, yTop + 0.032, bronze, roof, 0, true);
  if (on) {
    emitLoft(f, f.b.e, lozengeRing(0.94), lozengeRing(0.94), yTop + 0.035, yTop + 0.050, WARM_LIT, WARM_LIT, 1.15, false);
  }
  f.cyl(met, 0, yTop + 0.035, 0, 0.010, 0.16 * heightScale, bronze, 6, 0.003);
  emitSpireBeacon(f, 0, 0, yTop + 0.035 + 0.16 * heightScale + 0.003, 0.008, 0.018, on, RED_BEACON);
}

/**
 * Galeries Lafayette Paris Haussmann (Flagship Boulevard Haussmann Emporium — 43m Neo-Byzantine cupola).
 * Grand cream Lutetian limestone corner department store with rusticated arched street gallery, gilded iron
 * balconies, steep blue-grey zinc mansard roof, and signature glowing stained-glass & iron cupola dome!
 */
export function buildParisGrandMagasin(lot: Lot): void {
  const { f, hu, hv } = lot;
  const m = lotMetrics(lot);
  const { u0, u1, v0, v1, w, d, heightScale, boarded, on, lit, wc, seed } = m;
  const s = f.b.s;
  const met = f.b.m;

  const limestone = wc(PARIS_LIMESTONE);
  const trim = wc(shade(PARIS_LIMESTONE, 1.07));
  const zinc = wc(PARIS_ZINC);
  const gold = wc(LAFAYETTE_GOLD);
  const domeCol = wc(LAFAYETTE_DOME);

  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(P.concrete[2]), 0, 0.01);

  // 1. Grand Belle Époque limestone facade (4–6 stories with ornate ground-floor display arcade)
  const floors = Math.max(4, Math.min(7, Math.round(4.2 * Math.min(1.5, heightScale))));
  const yWall = windowedBlock(
    f,
    u0,
    v0,
    u1,
    v1,
    0.012,
    floors,
    { wall: limestone, trim, roof: zinc, lit, boarded, parapet: false, shop: true, piers: true },
    seed
  );

  // Continuous gilded wrought-iron Majorelle balconies along floors 2 and top
  for (const bf of [1, floors - 1]) {
    const by = 0.012 + bf * FLOOR_H + 0.008;
    plinth(f, u0, v0, u1, v1, by, 0.012, trim, 0.018);
    detail(f, () => {
      f.box(met, 0, by + 0.012, v1 + 0.020, w + 0.016, 0.022, 0.007, gold);
      f.box(met, 0, by + 0.012, v0 - 0.020, w + 0.016, 0.022, 0.007, gold);
      f.box(met, u1 + 0.020, by + 0.012, 0, 0.007, 0.022, d + 0.016, gold);
      f.box(met, u0 - 0.020, by + 0.012, 0, 0.007, 0.022, d + 0.016, gold);
    });
  }

  // 2. Classic cornice + blue-grey Parisian zinc mansard attic roof
  cornice(f, u0, v0, u1, v1, yWall + 0.003, trim, 0.022, 0.020);
  const yMans = mansard(f, u0, v0, u1, v1, yWall + 0.026, 0.12, zinc, boarded ? 0 : lit, seed);

  // 3. Signature Galeries Lafayette Neo-Byzantine stained-glass cupola dome on windowed drum!
  const drumR = Math.max(0.11, Math.min(w, d) * 0.30);
  const drumH = Math.max(0.08, drumR * 0.55);
  const yDomeTop = domeOnDrum(f, 0, 0, yMans + 0.004, drumR, drumH, limestone, domeCol, true, boarded ? 0 : lit);

  // Glowing polychrome stained-glass skylight lantern crowning the cupola (strictly gated on `on`)
  if (on) {
    f.cyl(f.b.e, 0, yDomeTop + 0.003, 0, drumR * 0.24, 0.048, AMBER_LIT, 8, drumR * 0.18, WARM_LIT, 1.35);
  } else {
    f.cyl(s, 0, yDomeTop + 0.003, 0, drumR * 0.24, 0.048, zinc, 8, drumR * 0.18);
  }
  f.cyl(met, 0, yDomeTop + 0.054, 0, 0.012, 0.085, gold, 6, 0.003);

  detail(f, () => {
    if (!boarded) {
      lampPost(f, u0 + 0.05, hv - 0.04, 0.01, 0.085, on);
      lampPost(f, u1 - 0.05, hv - 0.04, 0.01, 0.085, on);
    }
  });
}

// ================================================================== 3. TOKYO REAL-WORLD SKYSCRAPERS

/**
 * Tokyo Metropolitan Government Building No. 1 (Nishi-Shinjuku, Tokyo — 48 stories, 243.4m).
 * Kenzo Tange's monumental gothic-cyberpunk masterpiece: wide light/dark granite circuit-board slab base
 * splitting symmetrically at floor 33 into twin cathedral-like stepped towers with observation crowns!
 */
export function buildTokyoMetroGov(lot: Lot): void {
  const { f, hu, hv } = lot;
  const m = lotMetrics(lot);
  const { w, d, heightScale, boarded, on, wc, seed } = m;
  const s = f.b.s;
  const met = f.b.m;

  const lightGranite = wc(TOCHO_LIGHT_GRANITE);
  const darkGranite = wc(TOCHO_DARK_GRANITE);
  const glass = wc(TOCHO_GLASS);

  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(P.concrete[1]), 0, 0.01);
  dressPlaza(f, hu, hv, wc);

  const rectRing = (x0: number, z0: number, x1: number, z1: number): Pt2[] => [
    [x1, z1],
    [x1, z0],
    [x0, z0],
    [x0, z1],
  ];

  // 1. Wide monumental Kenzo Tange lower slab (floors 1–32) with signature dark/light horizontal & vertical grid
  const bw = w * 0.94;
  const bd = Math.min(d * 0.72, bw * 0.80);
  const bu0 = -bw * 0.5;
  const bu1 = bw * 0.5;
  const bv0 = -bd * 0.5;
  const bv1 = bd * 0.5;

  const baseH = Math.max(0.74, 0.88 * heightScale);
  const ySplit = emitCurtainRingStack(
    f,
    () => rectRing(bu0, bv0, bu1, bv1),
    0.012,
    baseH,
    Math.max(8, Math.round(9 * heightScale)),
    lightGranite,
    boarded ? rgb('#232830') : glass,
    COOL_LIT,
    on,
    seed,
    lightGranite
  );

  // Iconic "microchip / Gothic buttress" dark-granite vertical grid piers on front & back faces
  detail(f, () => {
    const piers = 5;
    for (let i = 0; i < piers; i++) {
      const pu = bu0 + 0.04 + ((bw - 0.08) * i) / (piers - 1);
      f.box(s, pu, 0.016, bv1 + 0.007, 0.016, baseH - 0.01, 0.010, darkGranite);
      f.box(s, pu, 0.016, bv0 - 0.007, 0.016, baseH - 0.01, 0.010, darkGranite);
    }
  });

  // 2. Signature twin cathedral towers rising symmetrically from left & right ends of floor 33!
  const gap = Math.max(0.06, bw * 0.14);
  const towerW = (bw - gap) * 0.5;
  const towerD = bd * 0.92;
  const twinH = Math.max(0.46, 0.56 * heightScale);
  const twinBands = Math.max(5, Math.round(5.5 * heightScale));

  for (const side of [-1, 1]) {
    const tu0 = side < 0 ? bu0 : gap * 0.5;
    const tu1 = side < 0 ? -gap * 0.5 : bu1;
    const tv0 = -towerD * 0.5;
    const tv1 = towerD * 0.5;

    const yTwinTop = emitCurtainRingStack(
      f,
      () => rectRing(tu0, tv0, tu1, tv1),
      ySplit + 0.004,
      twinH,
      twinBands,
      lightGranite,
      boarded ? rgb('#232830') : glass,
      WARM_LIT,
      on,
      seed + (side < 0 ? 11 : 29),
      darkGranite
    );

    // 45th-floor Observatory glowing collar & recessed stepped Gothic crown cap
    const cu = (tu0 + tu1) * 0.5;
    const obsW = towerW * 0.84;
    const obsD = towerD * 0.84;
    if (on) {
      f.box(f.b.e, cu, yTwinTop + 0.004, 0, obsW, 0.028, obsD, COOL_LIT, { e: 1.25 });
    } else {
      f.box(s, cu, yTwinTop + 0.004, 0, obsW, 0.028, obsD, darkGranite);
    }
    // Iconic stepped cathedral pinnacle hood atop each twin tower
    f.box(s, cu, yTwinTop + 0.036, 0, obsW * 0.92, 0.048, obsD * 0.92, lightGranite, { top: darkGranite });
    f.box(s, cu, yTwinTop + 0.088, 0, obsW * 0.56, 0.045, obsD * 0.56, lightGranite, { top: darkGranite });
    f.cyl(met, cu, yTwinTop + 0.136, 0, 0.008, 0.09, darkGranite, 6, 0.003);
  }
}

/**
 * Mode Gakuen Cocoon Tower (Nishi-Shinjuku, Tokyo — 50 stories, 204m).
 * Tange Associates' sculptural elliptical tapering "cocoon" glass tower wrapped in a bold
 * crisscrossing white aluminum structural diagrid over deep teal-blue reflective glazing!
 */
export function buildTokyoCocoonTower(lot: Lot): void {
  const { f, hu, hv } = lot;
  const m = lotMetrics(lot);
  const { rSafe, heightScale, boarded, on, wc, seed } = m;
  const met = f.b.m;

  const glass = wc(COCOON_GLASS);
  const diagrid = wc(COCOON_DIAGRID);
  const baseDark = wc(rgb('#2f3b46'));

  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(P.concrete[2]), 0, 0.01);
  dressPlaza(f, hu, hv, wc);

  // Elliptical "cocoon" profile: slightly narrower at base, swelling around 35% height, tapering gracefully toward crown
  const maxRu = Math.max(0.12, rSafe * 0.84);
  const maxRv = Math.max(0.10, rSafe * 0.64);
  const cocoonProfile = (t: number): number => {
    // Smooth organic cocoon bulge peaking near t=0.35, tapering cleanly to 0.52 at the crown
    return 0.78 + 0.24 * Math.sin(t * Math.PI * 0.92) - 0.26 * t * t;
  };
  const cocoonRing = (t: number): Pt2[] => {
    const p = cocoonProfile(t);
    return regularRing(12, maxRu * p, maxRv * p, 0);
  };

  const totalH = Math.max(1.08, 1.32 * heightScale);
  const bands = Math.max(10, Math.min(16, Math.round(11 * heightScale)));

  // 1. Sleek elliptical glass cocoon body
  const yTop = emitCurtainRingStack(
    f,
    cocoonRing,
    0.012,
    totalH,
    bands,
    baseDark,
    boarded ? rgb('#232c35') : glass,
    COOL_LIT,
    on,
    seed,
    diagrid
  );

  // 2. Signature crisscrossing white aluminum Cocoon diagrid exoskeleton (clockwise & counter-clockwise helices!)
  const levels = 7;
  const ribs = 6;
  const ringPts = (t: number, scaleOut: number): Pt2[] => {
    const p = cocoonProfile(t) * scaleOut;
    return regularRing(ribs * 2, maxRu * p, maxRv * p, 0);
  };

  for (let lv = 0; lv < levels; lv++) {
    const t0 = lv / levels;
    const t1 = (lv + 1) / levels;
    const y0 = 0.014 + t0 * (yTop - 0.02);
    const y1 = 0.014 + t1 * (yTop - 0.02);
    const r0 = ringPts(t0, 1.07);
    const r1 = ringPts(t1, 1.07);
    const n = r0.length;

    for (let i = 0; i < n; i += 2) {
      // Forward diagonal helix strut
      const jFwd = (i + 2) % n;
      emitStrut(f, met, [r0[i][0], y0, r0[i][1]], [r1[jFwd][0], y1, r1[jFwd][1]], 0.0085, diagrid);
      // Reverse diagonal helix strut (creates the unmistakable white diamond cocoon web!)
      const jRev = (i + n - 2) % n;
      emitStrut(f, met, [r0[i][0], y0, r0[i][1]], [r1[jRev][0], y1, r1[jRev][1]], 0.0085, diagrid);
    }
  }

  // 3. Sculpted glowing crown rim atop the cocoon
  const topRing = cocoonRing(1.0);
  if (on) {
    emitLoft(f, f.b.e, topRing, topRing, yTop + 0.003, yTop + 0.026, COOL_LIT, COOL_LIT, 1.25, true);
  } else {
    emitLoft(f, met, topRing, topRing, yTop + 0.003, yTop + 0.026, diagrid, diagrid, 0, true);
  }
}

/**
 * Azabudai Hills Mori JP Tower (Minato, Tokyo — 64 stories, 332.5m, Japan's tallest skyscraper!).
 * Lush terraced Heatherwick-inspired green urban podium rising into Pelli Clarke & Partners' sleek
 * silver-blue vertical-channel glass tower blossoming into 4 gently sculpted lotus-petal crown leaves!
 */
export function buildTokyoAzabudaiTower(lot: Lot): void {
  const { f, hu, hv } = lot;
  const m = lotMetrics(lot);
  const { u0, u1, v0, v1, w, d, rSafe, heightScale, boarded, on, wc, seed } = m;
  const s = f.b.s;
  const met = f.b.m;

  const glass = wc(AZABUDAI_GLASS);
  const silver = wc(AZABUDAI_SILVER);
  const green = wc(AZABUDAI_GREEN);

  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(P.concrete[2]), 0, 0.01);
  dressPlaza(f, hu, hv, wc);

  // 1. Lush Heatherwick-inspired stepped green terraced podium ("modern urban village")
  const pH1 = 0.085;
  const pH2 = 0.075;
  f.rbox(s, u0, v0, u1, v1, 0.012, pH1, silver, { top: green });
  f.rbox(s, u0 + w * 0.08, v0 + d * 0.08, u1 - w * 0.08, v1 - d * 0.08, 0.012 + pH1 + 0.003, pH2, silver, { top: green });

  // 2. Main gently curved chamfered-square silver-glass shaft with subtle outward/inward curve
  const baseR = Math.max(0.13, rSafe * 0.78);
  const yShaft0 = 0.012 + pH1 + pH2 + 0.007;
  const shaftH = Math.max(1.12, 1.40 * heightScale);
  const bands = Math.max(11, Math.min(18, Math.round(12 * heightScale)));

  const azabudaiRing = (t: number): Pt2[] => {
    // Gentle organic swell at mid-height and taper toward lotus crown
    const scale = 1.0 + 0.05 * Math.sin(t * Math.PI) - 0.14 * t;
    const r = baseR * scale;
    const c = r * 0.72;
    return [
      [r, c * 0.55],
      [r, -c * 0.55],
      [c * 0.55, -r],
      [-c * 0.55, -r],
      [-r, -c * 0.55],
      [-r, c * 0.55],
      [-c * 0.55, r],
      [c * 0.55, r],
    ];
  };

  const yShaftTop = emitCurtainRingStack(
    f,
    azabudaiRing,
    yShaft0,
    shaftH,
    bands,
    silver,
    boarded ? rgb('#27313b') : glass,
    WARM_LIT,
    on,
    seed,
    silver
  );

  // Subtle vertical programmable-LED light channels along the 4 primary faces (strictly gated on `on`)
  const chanDist = baseR * 0.96 + 0.006;
  for (let side = 0; side < 4; side++) {
    const a = -side * (Math.PI / 2);
    const cu = Math.cos(a) * chanDist;
    const cv = Math.sin(a) * chanDist;
    if (on) {
      f.box(f.b.e, cu, yShaft0 + shaftH * 0.15, cv, 0.010, shaftH * 0.78, 0.010, WARM_LIT, { e: 1.15 });
    } else {
      f.box(met, cu, yShaft0 + shaftH * 0.15, cv, 0.010, shaftH * 0.78, 0.010, silver);
    }
  }

  // 3. Signature Azabudai Hills sculpted 4-petal lotus glass crown rising gracefully above the shaft!
  // Each petal is emitted with both outward & slightly inset inward faces so all 4 petals stay solid from any rotation.
  const petalH = Math.max(0.22, 0.25 * heightScale);
  const topR = baseR * 0.86;
  for (let p = 0; p < 4; p++) {
    const a = -p * (Math.PI / 2) + Math.PI / 4;
    const ca = Math.cos(a);
    const sa = Math.sin(a);
    const tu = -sa;
    const tv = ca;
    const r0 = topR * 0.88;
    const rMid = topR * 0.96; // gentle outward lotus flare
    const rTip = topR * 0.42; // inward taper at tip
    const hw0 = topR * 0.42;
    const hwMid = topR * 0.34;
    const y0 = yShaftTop + 0.004;
    const yMid = y0 + petalH * 0.55;
    const yTip = y0 + petalH;

    const pBat = on ? f.b.e : f.b.g;
    const pCol = on ? mix(glass, WARM_LIT, 0.55) : shade(glass, 1.08);
    const pBackCol = shade(pCol, 0.82);
    const pE = on ? 0.95 : 0;
    // Outer curved lotus petal
    f.quad(
      pBat,
      [ca * r0 - tu * hw0, y0, sa * r0 - tv * hw0],
      [ca * r0 + tu * hw0, y0, sa * r0 + tv * hw0],
      [ca * rMid + tu * hwMid, yMid, sa * rMid + tv * hwMid],
      [ca * rMid - tu * hwMid, yMid, sa * rMid - tv * hwMid],
      pCol,
      pE
    );
    f.tri(
      pBat,
      [ca * rMid - tu * hwMid, yMid, sa * rMid - tv * hwMid],
      [ca * rMid + tu * hwMid, yMid, sa * rMid + tv * hwMid],
      [ca * rTip, yTip, sa * rTip],
      shade(pCol, 1.06),
      pE
    );
    // Inset inner face (non-coplanar, reversed winding) so back-side petals are opaque too
    const inK = 0.92;
    f.quad(
      s,
      [ca * r0 * inK + tu * hw0 * inK, y0, sa * r0 * inK + tv * hw0 * inK],
      [ca * r0 * inK - tu * hw0 * inK, y0, sa * r0 * inK - tv * hw0 * inK],
      [ca * rMid * inK - tu * hwMid * inK, yMid, sa * rMid * inK - tv * hwMid * inK],
      [ca * rMid * inK + tu * hwMid * inK, yMid, sa * rMid * inK + tv * hwMid * inK],
      pBackCol
    );
    f.tri(
      s,
      [ca * rMid * inK + tu * hwMid * inK, yMid, sa * rMid * inK + tv * hwMid * inK],
      [ca * rMid * inK - tu * hwMid * inK, yMid, sa * rMid * inK - tv * hwMid * inK],
      [ca * rTip * inK, yTip - 0.004, sa * rTip * inK],
      pBackCol
    );
  }
  // Recessed inner sky-crown core
  f.cyl(met, 0, yShaftTop + 0.004, 0, topR * 0.44, petalH * 0.72, silver, 8, topR * 0.32);
}

/**
 * Roppongi Hills Mori Tower (Minato, Tokyo — 54 stories, 238m).
 * Kohn Pedersen Fox's muscular champagne-grey & steel-glass corporate monolith with angular faceted
 * corner piers, recessed horizontal louver belts, flared cantilevered crown collar, & rooftop Sky Deck helipad!
 */
export function buildTokyoMoriTower(lot: Lot): void {
  const { f, hu, hv } = lot;
  const m = lotMetrics(lot);
  const { u1, v1, w, d, heightScale, boarded, on, wc, seed } = m;
  const s = f.b.s;
  const met = f.b.m;

  const champ = wc(MORI_CHAMPAGNE);
  const glass = wc(MORI_GLASS);
  const dark = wc(MORI_DARK);
  const roof = wc(rgb('#7891a3'));

  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(P.concrete[1]), 0, 0.01);
  dressPlaza(f, hu, hv, wc);

  const hw = w * 0.44;
  const hd = d * 0.44;
  const moriRing = (sx: number, sz: number): Pt2[] => {
    const rx = hw * sx;
    const rz = hd * sz;
    const cx = rx * 0.84;
    const cz = rz * 0.84;
    return [
      [rx, cz],
      [rx, -cz],
      [cx, -rz],
      [-cx, -rz],
      [-rx, -cz],
      [-rx, cz],
      [-cx, rz],
      [cx, rz],
    ];
  };

  // 1. Broad grand podium base
  const pH = 0.14 * heightScale;
  emitLoft(f, s, moriRing(1.02, 1.02), moriRing(1.0, 1.0), 0.012, 0.012 + pH, champ, roof, 0, true);

  // 2. Massive lower & upper Mori Tower corporate monolith split by signature recessed mechanical louver belt
  const lowerH = Math.max(0.58, 0.68 * heightScale);
  const yBelt0 = emitCurtainRingStack(
    f,
    () => moriRing(0.96, 0.96),
    0.012 + pH + 0.004,
    lowerH,
    Math.max(6, Math.round(7 * heightScale)),
    champ,
    boarded ? rgb('#272d34') : glass,
    WARM_LIT,
    on,
    seed,
    dark
  );

  // Recessed dark mechanical louver collar
  const beltH = 0.048;
  emitLoft(f, met, moriRing(0.92, 0.92), moriRing(0.92, 0.92), yBelt0 + 0.003, yBelt0 + 0.003 + beltH, dark, dark, 0, true);

  const upperH = Math.max(0.42, 0.48 * heightScale);
  const yCrown0 = emitCurtainRingStack(
    f,
    () => moriRing(0.96, 0.96),
    yBelt0 + 0.006 + beltH,
    upperH,
    Math.max(5, Math.round(5.5 * heightScale)),
    champ,
    boarded ? rgb('#272d34') : glass,
    COOL_LIT,
    on,
    seed + 23,
    dark
  );

  // 4 strong corner vertical steel blade fins (signature KPF faceted corner silhouette)
  detail(f, () => {
    const finH = yCrown0 - (0.012 + pH + 0.01);
    for (const su of [-1, 1]) {
      for (const sv of [-1, 1]) {
        const fu = su * hw * 0.91;
        const fv = sv * hd * 0.91;
        f.box(met, fu, 0.012 + pH + 0.008, fv, 0.024, finH, 0.024, champ);
      }
    }
  });

  // 3. Signature flared cantilevered Roppongi Hills Mori Art Museum crown collar!
  const yFlaredTop = yCrown0 + 0.004 + 0.085;
  emitLoft(f, s, moriRing(0.95, 0.95), moriRing(1.03, 1.03), yCrown0 + 0.004, yFlaredTop, champ, roof, 0, true);
  if (on) {
    emitLoft(f, f.b.e, moriRing(0.99, 0.99), moriRing(1.01, 1.01), yFlaredTop + 0.003, yFlaredTop + 0.022, WARM_LIT, WARM_LIT, 1.2, false);
  }

  // 4. Rooftop circular Tokyo City View Sky Deck & Helipad ring!
  const padR = Math.max(0.08, Math.min(hw, hd) * 0.56);
  const yPad = yFlaredTop + (on ? 0.026 : 0.006);
  f.cyl(s, 0, yPad, 0, padR, 0.020, dark, 12, padR, shade(champ, 0.88));
  if (on) {
    // Glowing yellow-amber helipad perimeter markers
    for (let k = 0; k < 4; k++) {
      const a = (k / 4) * Math.PI * 2 + Math.PI / 4;
      f.box(f.b.e, Math.cos(a) * padR * 0.82, yPad + 0.022, Math.sin(a) * padR * 0.82, 0.016, 0.012, 0.016, AMBER_LIT, { e: 1.3 });
    }
  }
  detail(f, () => {
    if (!boarded) lampPost(f, u1 - 0.05, v1 - 0.05, 0.01, 0.085, on);
  });
}

// ================================================================== 4. NORDIC REAL-WORLD SKYSCRAPERS & ICONS

/**
 * Turning Torso (Malmö, Sweden — 54 stories, 190m).
 * Santiago Calatrava's world-famous neo-futurist sculpture-tower: 9 stacked white aluminum & glass
 * pentagonal/trapezoidal cubes twisting a full 90° from base to summit, anchored by an unmistakable
 * external white-steel exoskeleton spine with diagonal bracing struts and slender sky spire!
 */
export function buildNordicTurningTorso(lot: Lot): void {
  const { f, hu, hv } = lot;
  const m = lotMetrics(lot);
  const { rSafe, heightScale, boarded, on, wc, seed } = m;
  const s = f.b.s;
  const met = f.b.m;

  const white = wc(TORSO_WHITE);
  const glass = wc(TORSO_GLASS);
  const spine = wc(TORSO_SPINE);

  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(P.concrete[2]), 0, 0.01);
  dressPlaza(f, hu, hv, wc);

  // Calatrava pentagonal cube cross-section (flat back at spine, pointed prow opposite) rotated by angle `rot`
  const rCube = Math.max(0.11, rSafe * 0.72);
  const torsoRing = (rot: number, scale = 1.0): Pt2[] => {
    const r = rCube * scale;
    // Asymmetric pentagonal "torso" plan in local coords, then rotated by `rot`
    const basePts: Pt2[] = [
      [r * 1.05, 0], // pointed prow tip
      [r * 0.32, -r * 0.86],
      [-r * 0.82, -r * 0.62],
      [-r * 0.82, r * 0.62],
      [r * 0.32, r * 0.86],
    ];
    const c = Math.cos(rot);
    const sn = Math.sin(rot);
    return basePts.map(([u, v]) => [u * c - v * sn, u * sn + v * c]);
  };

  // 9 stacked cubes twisting 90° (Math.PI / 2) total from bottom to top, separated by dark shadow reveal joints!
  const cubes = 9;
  const totalH = Math.max(1.12, 1.38 * heightScale);
  const stepH = totalH / cubes;
  const gapH = 0.012;
  const cubeH = Math.max(0.06, stepH - gapH);

  let yCur = 0.012;
  const spinePts: V3[] = [];

  for (let i = 0; i < cubes; i++) {
    const t = i / (cubes - 1);
    const rot = t * (Math.PI * 0.5);
    const rOuter = torsoRing(rot, 1.0);

    // Lower white aluminum fascia slab of cube (watertight flush join to glass band)
    const slabH = cubeH * 0.22;
    emitLoft(f, s, rOuter, rOuter, yCur, yCur + slabH, white, white, 0, false);

    // Mid-cube mullioned glazing band (flush shared edges at yCur+slabH and yCur+cubeH-slabH -> zero slits!)
    emitWindowedBand(
      f,
      rOuter,
      rOuter,
      yCur + slabH,
      yCur + cubeH - slabH,
      white,
      boarded ? rgb('#273038') : glass,
      WARM_LIT,
      on,
      i,
      cubes,
      seed + 11,
      i === 0
    );

    // Upper white aluminum fascia slab & solid roof cap of cube
    emitLoft(f, s, rOuter, rOuter, yCur + cubeH - slabH, yCur + cubeH, white, shade(white, 1.05), 0, true);

    // Solid shadow reveal neck joint continuously bridging gap to next twisted cube
    if (i < cubes - 1) {
      const rCore = regularRing(8, rCube * 0.72, rCube * 0.72, rot);
      emitLoft(f, s, rCore, rCore, yCur + cubeH - 0.004, yCur + stepH + 0.004, IRON_DARK, undefined, 0, false);
    }

    // Track spine anchor point along the twisting outer prow vertex (index 0)
    const prow = rOuter[0];
    const spineOut = 1.16;
    const spU = Math.max(-hu + 0.03, Math.min(hu - 0.03, prow[0] * spineOut));
    const spV = Math.max(-hv + 0.03, Math.min(hv - 0.03, prow[1] * spineOut));
    spinePts.push([spU, yCur + cubeH * 0.5, spV]);

    // Horizontal & diagonal white-steel stabilizer struts connecting each cube to the external spine!
    const anchor: V3 = [prow[0] * 0.96, yCur + cubeH * 0.5, prow[1] * 0.96];
    emitStrut(f, met, anchor, spinePts[i], 0.009, spine);

    yCur += stepH;
  }

  // Continuous external white-steel spine column sweeping up along the 90° twist!
  for (let i = 0; i < spinePts.length - 1; i++) {
    emitStrut(f, met, spinePts[i], spinePts[i + 1], 0.015, spine);
  }

  // Slender sky mast crowning the 9th cube (main batch for far LOD!)
  const yTop = yCur + 0.004;
  f.cyl(met, 0, yTop, 0, 0.012, 0.16 * heightScale, spine, 6, 0.003);
  emitSpireBeacon(f, 0, 0, yTop + 0.16 * heightScale + 0.003, 0.009, 0.018, on, COOL_LIT);
}

/**
 * Karlatornet (Gothenburg, Sweden — 74 stories, 246m, tallest skyscraper in the Nordic countries).
 * SOM's slender silver-concrete & Nordic-blue glass tower defined by its iconic mid-upper
 * twisting/cantilevered "waist notch" where the facade geometry shifts and steps diagonally ~2/3 up!
 */
export function buildNordicKarlatornet(lot: Lot): void {
  const { f, hu, hv } = lot;
  const m = lotMetrics(lot);
  const { rSafe, heightScale, boarded, on, wc, seed } = m;
  const s = f.b.s;
  const met = f.b.m;

  const concrete = wc(KARLA_CONCRETE);
  const glass = wc(KARLA_GLASS);
  const bronze = wc(KARLA_BRONZE);

  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(P.concrete[2]), 0, 0.01);
  dressPlaza(f, hu, hv, wc);

  const halfR = Math.max(0.11, rSafe * 0.66);
  const sqRing = (r: number, rot: number, offU = 0, offV = 0): Pt2[] => {
    const c = Math.cos(rot);
    const sn = Math.sin(rot);
    const corners: Pt2[] = [
      [r, r],
      [r, -r],
      [-r, -r],
      [-r, r],
    ];
    return corners.map(([u, v]) => [offU + u * c - v * sn, offV + u * sn + v * c]);
  };

  // 1. Sleek podium base
  const pH = 0.095;
  emitLoft(f, s, sqRing(halfR * 1.15, 0), sqRing(halfR * 1.15, 0), 0.012, 0.012 + pH, bronze, concrete, 0, true);

  // 2. Lower slender shaft (floors 1–46) rising straight & crisp
  const lowerH = Math.max(0.76, 0.94 * heightScale);
  const yTwist0 = emitCurtainRingStack(
    f,
    (t) => sqRing(halfR * (1.0 - t * 0.03), 0),
    0.012 + pH + 0.004,
    lowerH,
    Math.max(8, Math.round(9 * heightScale)),
    concrete,
    boarded ? rgb('#27313b') : glass,
    WARM_LIT,
    on,
    seed,
    concrete
  );

  // 3. Signature Karlatornet twisting/notched waist section (floors 47–58): twists smoothly 18° with dramatic corner cantilever!
  const twistH = Math.max(0.24, 0.28 * heightScale);
  const yUpper0 = emitCurtainRingStack(
    f,
    (t) => {
      const twist = Math.sin(t * Math.PI) * 0.32; // unmistakable geometric twist bulge at the waist!
      const bulge = 1.0 + 0.08 * Math.sin(t * Math.PI);
      return sqRing(halfR * 0.96 * bulge, twist);
    },
    yTwist0 + 0.004,
    twistH,
    4,
    bronze,
    boarded ? rgb('#27313b') : shade(glass, 1.08),
    COOL_LIT,
    on,
    seed + 17,
    concrete
  );

  // 4. Upper slender shaft (floors 59–74) emerging clean and offset above the twist!
  const upperH = Math.max(0.36, 0.44 * heightScale);
  const yTop = emitCurtainRingStack(
    f,
    (t) => sqRing(halfR * (0.94 - t * 0.06), 0.06 * (1 - t)),
    yUpper0 + 0.004,
    upperH,
    Math.max(5, Math.round(5.5 * heightScale)),
    concrete,
    boarded ? rgb('#27313b') : glass,
    WARM_LIT,
    on,
    seed + 31,
    concrete
  );

  // 5. Crisp Nordic illuminated sky-gallery crown frame
  const crownRing = sqRing(halfR * 0.88, 0);
  if (on) {
    emitLoft(f, f.b.e, crownRing, crownRing, yTop + 0.004, yTop + 0.034, COOL_LIT, COOL_LIT, 1.25, false);
  } else {
    emitLoft(f, s, crownRing, crownRing, yTop + 0.004, yTop + 0.034, bronze, bronze, 0, false);
  }
  emitLoft(f, s, sqRing(halfR * 0.90, 0), sqRing(halfR * 0.90, 0), yTop + 0.038, yTop + 0.056, concrete, concrete, 0, true);
  f.cyl(met, 0, yTop + 0.060, 0, 0.008, 0.09, bronze, 6, 0.003);
}

/**
 * Mjøstårnet (Brumunddal, Norway — 18 stories, 85.4m, iconic record-setting all-timber skyscraper!).
 * Warm golden Thermowood & spruce mass-timber shaft wrapped in bold exposed glulam diagonal cross-bracing
 * trusses and crowned by Mjøstårnet's unmistakable open-air glulam timber sky-pergola!
 */
export function buildNordicMjostarnet(lot: Lot): void {
  const { f, hu, hv } = lot;
  const m = lotMetrics(lot);
  const { w, d, heightScale, boarded, on, wc, seed } = m;
  const s = f.b.s;

  const timber = wc(MJOSTA_TIMBER);
  const glulam = wc(MJOSTA_GLULAM);
  const glass = wc(MJOSTA_GLASS);
  const roof = wc(P.lawn);

  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(P.concrete[2]), 0, 0.01);
  dressPlaza(f, hu, hv, wc);

  const tw = w * 0.62;
  const td = Math.min(d * 0.48, tw * 0.80);
  const tu0 = -tw * 0.5;
  const tu1 = tw * 0.5;
  const tv0 = -td * 0.5;
  const tv1 = td * 0.5;
  const rectRing = (x0: number, z0: number, x1: number, z1: number): Pt2[] => [
    [x1, z1],
    [x1, z0],
    [x0, z0],
    [x0, z1],
  ];

  // 1. Warm timber-and-glass mass-timber tower shaft (18 floors scaled naturally)
  const totalH = Math.max(0.92, 1.16 * heightScale);
  const yShaftTop = emitCurtainRingStack(
    f,
    () => rectRing(tu0, tv0, tu1, tv1),
    0.012,
    totalH,
    Math.max(8, Math.round(9 * heightScale)),
    timber,
    boarded ? rgb('#2b333a') : glass,
    WARM_LIT,
    on,
    seed,
    roof
  );

  // 2. Signature exterior exposed glulam timber corner columns & bold X-shaped diagonal cross-bracing trusses!
  const braceTiers = 4;
  const tierH = (yShaftTop - 0.02) / braceTiers;
  const padOut = 0.014;
  const cu0 = tu0 - padOut;
  const cu1 = tu1 + padOut;
  const cv0 = tv0 - padOut;
  const cv1 = tv1 + padOut;

  // Vertical corner glulam mega-columns
  for (const cu of [cu0, cu1]) {
    for (const cv of [cv0, cv1]) {
      f.box(s, cu, 0.014, cv, 0.022, yShaftTop - 0.014, 0.022, glulam);
    }
  }
  // X-diagonal glulam trusses across both broad faces (+v and -v)
  for (let b = 0; b < braceTiers; b++) {
    const y0 = 0.016 + b * tierH;
    const y1 = y0 + tierH;
    for (const fv of [cv1, cv0]) {
      emitStrut(f, s, [cu0, y0, fv], [cu1, y1, fv], 0.0095, glulam);
      emitStrut(f, s, [cu1, y0, fv], [cu0, y1, fv], 0.0095, glulam);
    }
    // Horizontal glulam spandrel tie beams terminating cleanly between corner columns
    const tieSpan = Math.max(0.04, cu1 - cu0 - 0.026);
    f.box(s, 0, y1 - 0.008, cv1, tieSpan, 0.015, 0.014, glulam);
    f.box(s, 0, y1 - 0.008, cv0, tieSpan, 0.015, 0.014, glulam);
  }

  // 3. Unmistakable Mjøstårnet open-air glulam timber sky-pergola crown!
  const pergH = Math.max(0.11, 0.12 * heightScale);
  const yPerg0 = yShaftTop + 0.004;
  for (const cu of [tu0 + 0.02, tu1 - 0.02]) {
    for (const cv of [tv0 + 0.02, tv1 - 0.02]) {
      f.box(s, cu, yPerg0, cv, 0.020, pergH, 0.020, glulam);
    }
  }
  // Slatted timber pergola top beams
  for (let i = 0; i < 4; i++) {
    const bu = tu0 + 0.02 + ((tw - 0.04) * i) / 3;
    f.box(s, bu, yPerg0 + pergH + 0.002, 0, 0.016, 0.018, td - 0.02, glulam);
  }
  f.box(s, 0, yPerg0 + pergH + 0.022, tv1 - 0.02, tw - 0.02, 0.016, 0.018, glulam);
  f.box(s, 0, yPerg0 + pergH + 0.022, tv0 + 0.02, tw - 0.02, 0.016, 0.018, glulam);

  if (on) {
    // Warm architectural uplight lantern inside the timber sky-pergola
    f.box(f.b.e, 0, yPerg0 + 0.012, 0, tw * 0.42, 0.022, td * 0.36, WARM_LIT, { e: 1.15 });
  }
}

/**
 * Oslo Barcode Project (Bjørvika Waterfront, Oslo — 12 to 22 stories, MVRDV / Snøhetta / Dark Arkitekter).
 * Iconic rhythmic row of 3 slender, sharply contrasting Scandinavian high-rise slices (white pixel ceramic,
 * dark fjord slate, warm Nordic cedar) separated by dramatic vertical sky-gaps and stepped roof profiles!
 */
export function buildNordicBarcodeRow(lot: Lot): void {
  const { f, hu, hv } = lot;
  const m = lotMetrics(lot);
  const { u0, u1, v0, v1, w, d, heightScale, boarded, on, wc, seed } = m;
  const s = f.b.s;

  const white = wc(BARCODE_WHITE);
  const slate = wc(BARCODE_SLATE);
  const cedar = wc(BARCODE_CEDAR);
  const glass = wc(BARCODE_GLASS);

  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(P.concrete[2]), 0, 0.01);
  dressPlaza(f, hu, hv, wc);

  const rectRing = (x0: number, z0: number, x1: number, z1: number): Pt2[] => [
    [x1, z1],
    [x1, z0],
    [x0, z0],
    [x0, z1],
  ];

  // 3 distinct razor-slim architectural slices separated by Oslo's signature vertical "barcode" light-slots!
  const slices = 3;
  const gapU = Math.max(0.045, w * 0.085);
  const sliceW = Math.max(0.08, (w - gapU * (slices - 1)) / slices);
  const sliceConfigs: Array<{ col: RGB; hFrac: number; depthFrac: number; vShift: number; litCol: RGB }> = [
    { col: white, hFrac: 0.96, depthFrac: 0.92, vShift: 0.02, litCol: COOL_LIT },
    { col: slate, hFrac: 1.14, depthFrac: 0.84, vShift: -0.02, litCol: WARM_LIT },
    { col: cedar, hFrac: 0.82, depthFrac: 0.90, vShift: 0.01, litCol: WARM_LIT },
  ];

  const baseH = Math.max(0.76, 0.94 * heightScale);
  const sliceTops: number[] = [];

  for (let i = 0; i < slices; i++) {
    const cfg = sliceConfigs[i];
    const su0 = u0 + i * (sliceW + gapU);
    const su1 = Math.min(u1, su0 + sliceW);
    const sd = d * cfg.depthFrac;
    const sv0 = Math.max(v0, -sd * 0.5 + cfg.vShift * d);
    const sv1 = Math.min(v1, sv0 + sd);
    const sh = baseH * cfg.hFrac;
    const bands = Math.max(6, Math.round((sh / FLOOR_H) * 0.82));

    const yTop = emitCurtainRingStack(
      f,
      () => rectRing(su0, sv0, su1, sv1),
      0.012,
      sh,
      bands,
      cfg.col,
      boarded ? rgb('#252d35') : glass,
      cfg.litCol,
      on,
      seed + i * 23,
      shade(cfg.col, 0.92)
    );
    sliceTops.push(yTop);

    // Signature cantilevered stepped "pixel" roof overhang on the tall center slate slice
    if (i === 1) {
      f.rbox(s, su0 - 0.008, sv0, su1 + 0.008, sv1, yTop + 0.003, 0.032, white, { top: white });
    }
  }

  // Slender glazed skybridge linking slice 0 and slice 1 across the barcode slot (Oslo DNB / Deloitte motif)
  const bridgeY = Math.min(sliceTops[0], sliceTops[1]) * 0.56;
  const brU0 = u0 + sliceW + 0.003;
  const brU1 = u0 + sliceW + gapU - 0.003;
  if (brU1 - brU0 > 0.015) {
    const brBat = on ? f.b.e : f.b.g;
    f.rbox(brBat, brU0, -d * 0.14, brU1, d * 0.14, bridgeY, 0.052, on ? WARM_LIT : glass, { e: on ? 0.9 : 0 });
  }
}
